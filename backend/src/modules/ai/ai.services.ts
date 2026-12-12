import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { DraftItem, MenuDraft, MenuItem } from '../../database/entities';
import { CategoriesService } from '../categories/categories.module';
import { MenuService } from '../menu/menu.module';

// =====================================================================
// 1) STT — ovozni matnga aylantirish (OpenAI Whisper)
// =====================================================================
@Injectable()
export class SttService {
  private log = new Logger('STT');

  get enabled() {
    return !!process.env.OPENAI_API_KEY || !!process.env.GEMINI_API_KEY;
  }

  /** OpenAI kaliti bo'lsa — Whisper, bo'lmasa — Gemini (audio'ni ham tushunadi) */
  async transcribe(audio: Buffer, filename = 'voice.ogg'): Promise<string> {
    if (!this.enabled) throw new BadRequestException('OPENAI_API_KEY yoki GEMINI_API_KEY sozlanmagan — ovoz ishlamaydi');
    if (!process.env.OPENAI_API_KEY) return this.transcribeGemini(audio, filename);
    const form = new FormData();
    form.append('file', new Blob([new Uint8Array(audio)]), filename);
    form.append('model', process.env.STT_MODEL || 'whisper-1');
    form.append('language', 'uz');
    // Model so'zlarni to'g'ri yozishi uchun kontekst beramiz
    form.append('prompt', "Oshxona menyusi: osh, lag'mon, sho'rva, qozon kabob, manti, somsa, choy. Narxlar: 35 ming, 30 ming so'm.");

    const res = await fetch('https://api.openai.com/v1/audio/transcriptions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}` },
      body: form,
      signal: AbortSignal.timeout(AI_TIMEOUT_MS),
    }).catch((e) => {
      this.log.error(`STT xato: ${(e as Error).message}`);
      throw new BadRequestException("Ovozni tanib bo'lmadi. Qayta urinib ko'ring");
    });
    if (!res.ok) {
      const t = await res.text();
      this.log.error(`STT xato ${res.status}: ${t}`);
      throw new BadRequestException("Ovozni tanib bo'lmadi");
    }
    const data = (await res.json()) as { text: string };
    return data.text.trim();
  }

  private async transcribeGemini(audio: Buffer, filename: string): Promise<string> {
    const ext = filename.split('.').pop()?.toLowerCase() ?? 'ogg';
    const mime = ({ ogg: 'audio/ogg', oga: 'audio/ogg', mp3: 'audio/mp3', m4a: 'audio/mp4', wav: 'audio/wav' } as Record<string, string>)[ext] ?? 'audio/ogg';
    try {
      const text = await gemini(
        [
          { text: "Bu oshxona kassiri yuborgan o'zbekcha ovozli xabar (menyu yoki xarajatlar). Aytilgan so'zlarni o'zbek lotin yozuvida aniq yozib ber. Narxlarni raqam bilan yoz (\"o'ttiz besh ming\" → \"35 ming\"). Faqat matnni qaytar, izoh qo'shma. Agar gap eshitilmasa, hech narsa o'ylab topma — faqat BOSH deb yoz." },
          { inline_data: { mime_type: mime, data: audio.toString('base64') } },
        ],
        { temperature: 0, model: process.env.GEMINI_STT_MODEL || 'gemini-3.5-flash-lite', timeoutMs: STT_TIMEOUT_MS },
      );
      if (!/^\W*BOSH\W*$/.test(text)) return text.trim();
    } catch (e) {
      this.log.error(`Gemini STT xato: ${(e as Error).message}`);
      throw new BadRequestException("Ovozni tanib bo'lmadi. Qayta urinib ko'ring");
    }
    throw new BadRequestException("Gap eshitilmadi. Mikrofonga yaqinroq gapiring");
  }
}

// =====================================================================
// Gemini (Google AI Studio) — bitta yordamchi: matn yoki audio → matn
// =====================================================================
/** Javob kelmasa kassir cheksiz kutib qolmasin */
const AI_TIMEOUT_MS = 30_000;
/** Gemini ovozga 40 soniyagacha javob beradi (o'lchangan). nginx standart 60 s dan oshmasin. */
const STT_TIMEOUT_MS = 52_000;

type GeminiPart = { text: string } | { inline_data: { mime_type: string; data: string } };

export async function gemini(
  parts: GeminiPart[],
  opts: { system?: string; json?: boolean; temperature?: number; model?: string; timeoutMs?: number } = {},
): Promise<string> {
  const model = opts.model || process.env.GEMINI_MODEL || 'gemini-3.5-flash';
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
    method: 'POST',
    headers: { 'x-goog-api-key': process.env.GEMINI_API_KEY ?? '', 'content-type': 'application/json' },
    body: JSON.stringify({
      ...(opts.system ? { systemInstruction: { parts: [{ text: opts.system }] } } : {}),
      contents: [{ role: 'user', parts }],
      generationConfig: {
        temperature: opts.temperature ?? 0,
        ...(opts.json ? { responseMimeType: 'application/json' } : {}),
        // Gemini 3 standart holatda uzoq "o'ylaydi" (ovozda 50 soniyagacha). Bu vazifaga kerak emas.
        ...(/^gemini-3/.test(model) ? { thinkingConfig: { thinkingLevel: 'minimal' } } : {}),
      },
    }),
    signal: AbortSignal.timeout(opts.timeoutMs ?? AI_TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`Gemini ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const data = (await res.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
  const text = data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('') ?? '';
  if (!text) throw new Error("Gemini bo'sh javob qaytardi");
  return text;
}

// =====================================================================
// 2) Parser — matndan menyu ro'yxatini ajratish (Claude yoki oddiy regex)
// =====================================================================
export interface ParseResult {
  replaceToday: boolean;
  items: DraftItem[];
}

@Injectable()
export class MenuParserService {
  private log = new Logger('MenuParser');

  /** Qaysi AI ishlatiladi: Gemini → Claude → oddiy regex */
  static provider(): 'gemini' | 'claude' | 'simple' {
    if (process.env.GEMINI_API_KEY) return 'gemini';
    if (process.env.ANTHROPIC_API_KEY) return 'claude';
    return 'simple';
  }

  async parse(text: string, categoryNames: string[]): Promise<ParseResult> {
    if (process.env.GEMINI_API_KEY) {
      try {
        return await this.parseWithGemini(text, categoryNames);
      } catch (e) {
        this.log.warn(`Gemini xato, keyingi parserga o'tildi: ${(e as Error).message}`);
      }
    }
    if (process.env.ANTHROPIC_API_KEY) {
      try {
        return await this.parseWithClaude(text, categoryNames);
      } catch (e) {
        this.log.warn(`Claude xato, oddiy parserga o'tildi: ${(e as Error).message}`);
      }
    }
    return this.parseSimple(text, categoryNames);
  }

  private async parseWithGemini(text: string, categoryNames: string[]): Promise<ParseResult> {
    const raw = await gemini([{ text }], { system: systemPrompt(categoryNames), json: true });
    return normalizeParsed(raw);
  }

  private async parseWithClaude(text: string, categoryNames: string[]): Promise<ParseResult> {
    const system = systemPrompt(categoryNames);

    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'x-api-key': process.env.ANTHROPIC_API_KEY!,
        'anthropic-version': '2023-06-01',
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        model: process.env.ANTHROPIC_MODEL || 'claude-haiku-5-5',
        max_tokens: 1500,
        system,
        messages: [{ role: 'user', content: text }],
      }),
      signal: AbortSignal.timeout(AI_TIMEOUT_MS),
    });
    if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
    const data = (await res.json()) as { content: { type: string; text?: string }[] };
    const raw = data.content.find((c) => c.type === 'text')?.text ?? '';
    return normalizeParsed(raw);
  }

  /**
   * API kalitsiz ishlaydigan oddiy parser.
   * "Osh 35 ming, sho'rva 30000, choy 3 ming" kabi yozuvlarni tushunadi.
   */
  parseSimple(text: string, categoryNames: string[]): ParseResult {
    const replaceToday = /bugun/i.test(text);
    const cleaned = text.replace(/bugungi menyu|bugungi|bugun|menyu|:/gi, ' ');
    const parts = cleaned.split(/[,;\n]+|\s+va\s+|\s+yana\s+/i).map((s) => s.trim()).filter(Boolean);
    const items: DraftItem[] = [];

    for (const p of parts) {
      const m = p.match(/^(.*?)[\s\-–—]*(\d[\d\s.]*)\s*(ming|минг|k|so'm|сум|som)?\s*$/i);
      if (!m) continue;
      let name = m[1].replace(/\b(narxi|porsiyasi|porsasi|porsiya|porsa)\b/gi, '').trim();
      if (!name) continue;
      let price = Number(m[2].replace(/[\s.]/g, ''));
      if (/ming|минг|k/i.test(m[3] ?? '') || price < 1000) price *= 1000;
      name = name.charAt(0).toUpperCase() + name.slice(1);
      items.push({ name, price, categoryName: this.guessCategory(name, categoryNames), halfPrice: null });
    }
    return { replaceToday, items };
  }

  private guessCategory(name: string, cats: string[]): string {
    const n = name.toLowerCase();
    const pick = (re: RegExp, fallback: string) => cats.find((c) => re.test(c.toLowerCase())) ?? fallback;
    if (/sho.?rva|shorva|mastava|moshxo|suyuq|kurza|chuchvara/.test(n)) return pick(/suyuq/, 'Suyuq');
    if (/choy|suv|kompot|sharbat|cola|kola|fanta|ayron|qahva|kofe/.test(n)) return pick(/ichimlik|choy/, 'Ichimlik');
    if (/non|somsa|patir/.test(n)) return pick(/non|somsa/, 'Non / Somsa');
    if (/go.?sht|guruch|salat|qo.?shimcha/.test(n)) return pick(/qo.?shimcha/, "Qo'shimcha");
    return pick(/quyuq/, 'Quyuq');
  }
}

/** Claude va Gemini uchun umumiy ko'rsatma */
function systemPrompt(categoryNames: string[]): string {
  return `Sen oshxona kassasi uchun yordamchisan. Foydalanuvchi o'zbek tilida (lotin yoki kirill, og'zaki, xatolar bilan) menyu aytadi.
Vazifang: ovqatlar ro'yxatini JSON ko'rinishida qaytarish.

Qoidalar:
- Narx so'mda butun son. "35 ming" = 35000, "o'ttiz besh ming" = 35000, "35" (kontekstda ming nazarda tutilsa) = 35000, "3 yarim ming" = 3500.
- Agar "yarim porsiya X" yoki "yarimtasi X" deyilsa — halfPrice ga yoz.
- categoryName: mavjud kategoriyalardan eng mosini tanla: ${JSON.stringify(categoryNames)}.
  Suyuq ovqatlar (sho'rva, mastava, moshxo'rda, chuchvara sho'rva) -> suyuq kategoriya; quyuq (osh, lag'mon, kabob, manti...) -> quyuq; choy/suv/kompot/sharbat -> ichimlik; non/somsa -> non/somsa.
  Mos kategoriya bo'lmasa — yangi qisqa nom o'ylab top.
- Ovqat nomini to'g'ri o'zbek lotin imlosida, bosh harf bilan yoz ("qozonkabob" -> "Qozon kabob", "shorva" -> "Sho'rva", "lagmon" -> "Lag'mon").
- "porsiya", "porsasi", "narxi" kabi so'zlarni nomga qo'shma.
- replaceToday: agar matnda "bugungi menyu", "bugun", "bugunga" kabi so'z bo'lsa true, aks holda false.
- Faqat JSON qaytar, boshqa hech narsa yozma.

Format:
{"replaceToday": true, "items": [{"name": "Qozon kabob", "price": 35000, "categoryName": "Quyuq", "halfPrice": null}]}`;
}

/** AI javobidan JSON'ni ajratib, tekshirib, tozalash */
function normalizeParsed(raw: string): ParseResult {
  const json = raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1);
  const parsed = JSON.parse(json) as ParseResult;
  return {
    replaceToday: !!parsed.replaceToday,
    items: (parsed.items ?? [])
      .filter((i) => i && i.name && Number(i.price) > 0)
      .map((i) => ({
        name: String(i.name).trim().slice(0, 80),
        price: Math.round(Number(i.price)),
        categoryName: String(i.categoryName || 'Boshqa').trim().slice(0, 64),
        halfPrice: i.halfPrice ? Math.round(Number(i.halfPrice)) : null,
      })),
  };
}

// =====================================================================
// 3) Qoralamalar — AI natijasini tasdiqlashdan oldin saqlash
// =====================================================================
@Injectable()
export class DraftsService {
  constructor(
    @InjectRepository(MenuDraft) private drafts: Repository<MenuDraft>,
    @InjectRepository(MenuItem) private items: Repository<MenuItem>,
    private parser: MenuParserService,
    private menu: MenuService,
    private cats: CategoriesService,
  ) {}

  async createFromText(text: string, userId: number): Promise<MenuDraft> {
    const categories = await this.cats.list();
    const parsed = await this.parser.parse(text, categories.map((c) => c.name));
    if (!parsed.items.length) throw new BadRequestException("Matndan birorta ham ovqat topilmadi. Masalan: \"Osh 35 ming, sho'rva 30 ming\"");

    for (const it of parsed.items) {
      const match = await this.menu.findSimilar(it.name);
      it.matchId = match?.id ?? null;
      it.isToday = true;
      if (match) it.name = match.name; // mavjud nomni saqlaymiz
    }
    return this.drafts.save(
      this.drafts.create({ sourceText: text, items: parsed.items, replaceToday: parsed.replaceToday, createdBy: userId }),
    );
  }

  async get(id: number) {
    const d = await this.drafts.findOneBy({ id });
    if (!d) throw new NotFoundException('Qoralama topilmadi');
    return d;
  }

  async cancel(id: number) {
    await this.drafts.update(id, { status: 'canceled' });
    return { ok: true };
  }

  /**
   * Qoralamani qo'llash: mavjud ovqat narxini yangilash yoki yangisini yaratish.
   * items berilsa — foydalanuvchi tahrirlagan versiya ishlatiladi.
   */
  async apply(id: number, items?: DraftItem[], replaceToday?: boolean) {
    const d = await this.get(id);
    if (d.status !== 'pending') throw new BadRequestException('Bu qoralama allaqachon ishlatilgan');
    const list = items ?? d.items;
    const replace = replaceToday ?? d.replaceToday;
    const touched: number[] = [];
    let created = 0;
    let updated = 0;

    for (const it of list) {
      const cat = await this.cats.findOrCreate(it.categoryName || 'Boshqa');
      if (it.matchId) {
        await this.menu.update(it.matchId, {
          price: it.price,
          halfPrice: it.halfPrice ?? undefined,
          categoryId: cat.id,
          isToday: it.isToday ?? true,
        });
        await this.items.update(it.matchId, { archived: false });
        touched.push(it.matchId);
        updated++;
      } else {
        const m = await this.menu.create({
          name: it.name,
          price: it.price,
          halfPrice: it.halfPrice ?? null,
          categoryId: cat.id,
          isToday: it.isToday ?? true,
        });
        touched.push(m.id);
        created++;
      }
    }

    if (replace) {
      const todayIds = list.map((_, i) => touched[i]).filter((_, i) => list[i].isToday !== false);
      await this.menu.setToday(todayIds);
    }
    d.status = 'applied';
    d.items = list;
    await this.drafts.save(d);
    return { created, updated, replaceToday: replace };
  }
}
