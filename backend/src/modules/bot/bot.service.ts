import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { Bot, Context, InlineKeyboard, InputFile } from 'grammy';
import { Role, roleAllows, ROLE_LABEL, StaffRole } from '../../auth/roles';
import { StaffService } from '../../auth/staff.service';
import { formatSum } from '../../common/money';
import { localTimeStr, todayStr } from '../../common/time';
import { NotifyService } from '../../common/notify';
import { MenuDraft } from '../../database/entities';
import { BackupService } from '../backup/backup.module';
import { CustomersService } from '../customers/customers.module';
import { ExpensesService } from '../expenses/expenses.module';
import { DraftsService, SttService } from '../ai/ai.services';
import { ReportsService } from '../reports/reports.module';
import { HOME_NEW_BTN, show } from './nav';
import { StaffBot } from './staff.bot';

/** Buyruq → qaysi rollarga ko'rinadi va ishlaydi (admin va superadminga hammasi) */
const COMMANDS: { command: string; description: string; roles?: StaffRole[]; superOnly?: boolean }[] = [
  { command: 'start', description: 'Kassani ochish', roles: ['kassir', 'oshpaz'] },
  { command: 'hisobot', description: 'Bugungi hisobot' },
  { command: 'excel', description: 'Bugungi hisobot (Excel)' },
  { command: 'xarajat', description: 'Bugungi xarajatlar' },
  { command: 'qarz', description: 'Qarzdorlar (nasiya)', roles: ['kassir'] },
  { command: 'backup', description: 'Bazaning zaxira nusxasi' },
  { command: 'ishchi', description: "Ishchi qo'shish", superOnly: true },
  { command: 'ishchilar', description: "Ishchilar ro'yxati", superOnly: true },
  { command: 'yordam', description: 'Qanday ishlatiladi', roles: ['kassir', 'oshpaz'] },
];

interface VoiceJob {
  canceled: boolean;
}

@Injectable()
export class BotService implements OnModuleInit, OnModuleDestroy {
  private log = new Logger('Bot');
  bot?: Bot;
  private lastReportDay = '';
  /** Hozir tanilayotgan goloslar: "chat:xabar" → bekor qilinganmi */
  private voiceJobs = new Map<string, VoiceJob>();

  constructor(
    private drafts: DraftsService,
    private stt: SttService,
    private reports: ReportsService,
    private notify: NotifyService,
    private expenses: ExpensesService,
    private customers: CustomersService,
    private backup: BackupService,
    private staff: StaffService,
  ) {}

  private get webAppUrl() {
    return (process.env.WEBAPP_URL ?? '').replace(/\/$/, '');
  }

  async onModuleInit() {
    const token = process.env.BOT_TOKEN;
    if (!token || token.startsWith('123456:')) {
      this.log.warn('BOT_TOKEN sozlanmagan — bot ishga tushmadi (API baribir ishlaydi)');
      return;
    }
    await this.staff.load();
    const bot = new Bot(token);
    this.bot = bot;
    this.register(bot);
    this.notify.setSender({
      text: (id, html) => bot.api.sendMessage(id, html, { parse_mode: 'HTML' }),
      document: (id, file, filename, caption) =>
        bot.api.sendDocument(id, new InputFile(file, filename), caption ? { caption, parse_mode: 'HTML' } : {}),
    });

    bot.catch((err) => this.log.error(`Bot xatosi: ${err.message}`));

    try {
      // Begonalarga faqat /start ko'rinadi; har bir ishchiga o'z rolidagi buyruqlar
      await bot.api.setMyCommands([{ command: 'start', description: 'Boshlash' }]);
      for (const id of new Set([...this.staff.adminIds(), ...this.staff.list().map((x) => x.tgId)])) await this.syncCommands(id);
      if (this.webAppUrl.startsWith('https://')) {
        await bot.api.setChatMenuButton({
          menu_button: { type: 'web_app', text: '🧾 Kassa', web_app: { url: this.webAppUrl } },
        });
      }
    } catch (e) {
      this.log.error(`Bot sozlashda xato: ${(e as Error).message}`);
      return;
    }

    // Long polling. Await qilinmaydi — server ishga tushishini to'smasligi uchun.
    bot.start({ drop_pending_updates: true, onStart: (me) => this.log.log(`🤖 @${me.username} ishga tushdi`) }).catch((e) =>
      this.log.error(`Bot to'xtadi: ${e.message}`),
    );
  }

  async onModuleDestroy() {
    await this.bot?.stop();
  }

  // ------------------------------------------------------------------ handlers
  private register(bot: Bot) {
    // Ruxsat tekshiruvi — hamma handlerdan oldin
    bot.use(async (ctx, next) => {
      const id = ctx.from?.id;
      if (!id) return;
      const role = this.staff.roleOf(id);
      if (!role) {
        if (ctx.message) {
          await ctx.reply(
            `⛔️ Sizga ruxsat berilmagan.\n\nSizning Telegram ID: <code>${id}</code>\nShu raqamni oshxona rahbariga yuboring — sizni qo'shib qo'yadi.`,
            { parse_mode: 'HTML' },
          );
        }
        return;
      }
      this.staff.touch(ctx.from!);

      // Buyruq bu rolga tegishli emasmi?
      const name = /^\/([a-z]+)/.exec(ctx.message?.text ?? '')?.[1];
      const cmd = COMMANDS.find((c) => c.command === name);
      if (cmd && !this.canRun(role, cmd)) {
        await ctx.reply("⛔️ Bu buyruq sizning rolingizga ochiq emas.");
        return;
      }
      // Tugmalar: menyu qoralamasi — admin/oshpaz, xarajat va hisobot — faqat admin
      const cb = ctx.callbackQuery?.data ?? '';
      if ((cb.startsWith('draft:') && !roleAllows(role, ['oshpaz'])) || (/^(exp|rep):/.test(cb) && !roleAllows(role))) {
        await ctx.answerCallbackQuery({ text: "Sizga ruxsat yo'q", show_alert: true });
        return;
      }
      await next();
    });
    new StaffBot(bot, this.staff, (id) => this.syncCommands(id)).register();

    bot.command('start', (ctx) => this.start(ctx));
    bot.callbackQuery(['home', 'home:new'], async (ctx) => {
      await ctx.answerCallbackQuery();
      await this.home(ctx, ctx.callbackQuery.data === 'home');
    });
    bot.command(['yordam', 'help'], (ctx) => this.help(ctx));
    bot.command('hisobot', async (ctx) => {
      await ctx.reply(await this.reports.summaryText(), { parse_mode: 'HTML', reply_markup: this.homeKb() });
    });
    bot.command('excel', async (ctx) => {
      await this.sendExcel(ctx.from!.id, todayStr(), todayStr(), this.homeKb());
    });

    bot.callbackQuery('rep:text', async (ctx) => {
      await ctx.answerCallbackQuery();
      await ctx.reply(await this.reports.summaryText(), { parse_mode: 'HTML', reply_markup: this.homeKb() });
    });
    bot.callbackQuery('rep:excel', async (ctx) => {
      await ctx.answerCallbackQuery();
      await show(
        ctx,
        true,
        '📥 <b>Excel hisobot</b>\n\nQaysi davr uchun?',
        new InlineKeyboard().text('Bugun', 'rep:x:1').text('7 kun', 'rep:x:7').text('Shu oy', 'rep:x:month').row().text('⬅️ Orqaga', 'home'),
      );
    });
    bot.callbackQuery(/^rep:x:(1|7|month)$/, async (ctx) => {
      await ctx.answerCallbackQuery({ text: 'Tayyorlanyapti...' });
      const to = todayStr();
      const from = ctx.match[1] === 'month' ? `${to.slice(0, 7)}-01` : ctx.match[1] === '7' ? todayStr(new Date(Date.now() - 6 * 86_400_000)) : to;
      await this.sendExcel(ctx.from.id, from, to, this.homeKb());
    });

    bot.command('xarajat', (ctx) => this.expensesToday(ctx));
    bot.command('qarz', (ctx) => this.debtors(ctx));
    bot.command('backup', async (ctx) => {
      const b = await this.backup.create();
      this.backup.saveLocal(b.filename, b.buffer);
      await ctx.replyWithDocument(new InputFile(b.buffer, b.filename), { caption: this.backup.caption(b.counts), parse_mode: 'HTML', reply_markup: this.homeKb() });
    });
    bot.callbackQuery(/^exp:undo:([0-9a-f-]{36})$/, async (ctx) => {
      const r = await this.expenses.removeBatch(ctx.match[1]);
      await ctx.editMessageReplyMarkup();
      await ctx.answerCallbackQuery({ text: `${r.deleted} ta xarajat o'chirildi` });
      await ctx.reply(`↩️ ${r.deleted} ta xarajat bekor qilindi.`, { reply_markup: this.homeKb() });
    });

    bot.on(['message:voice', 'message:audio'], (ctx) => {
      // Await qilinmaydi: ovozni tanish uzoq davom etadi, bot shu payt boshqalarga javob berib tursin
      this.onVoice(ctx).catch((e) => this.log.error(`Golos xatosi: ${(e as Error).message}`));
    });
    bot.on('message:text', (ctx) => this.onText(ctx));
    bot.callbackQuery('voice:cancel', async (ctx) => {
      const job = this.voiceJobs.get(`${ctx.chat?.id}:${ctx.callbackQuery.message?.message_id}`);
      if (!job) {
        // Javob allaqachon tayyor — pastdagi ro'yxatning o'z "Bekor qilish" tugmasi bor
        await ctx.answerCallbackQuery({ text: 'Kech qoldi, javob tayyor' });
        await ctx.editMessageReplyMarkup().catch(() => {});
        return;
      }
      job.canceled = true;
      await ctx.answerCallbackQuery({ text: 'Bekor qilindi' });
      await ctx.editMessageText('❌ Golos bekor qilindi.', { reply_markup: this.homeKb() });
    });

    bot.callbackQuery(/^draft:apply:(\d+)$/, async (ctx) => {
      const id = Number(ctx.match[1]);
      try {
        const r = await this.drafts.apply(id);
        await ctx.editMessageReplyMarkup();
        await ctx.answerCallbackQuery({ text: 'Saqlandi ✅' });
        await ctx.reply(
          `✅ Menyu yangilandi: ${r.created} ta yangi, ${r.updated} ta yangilandi.` +
            (r.replaceToday ? '\n⭐ Bugungi menyu almashtirildi.' : ''),
          { reply_markup: this.openKb().row().text(...HOME_NEW_BTN) },
        );
      } catch (e) {
        await ctx.answerCallbackQuery({ text: (e as Error).message, show_alert: true });
      }
    });
    bot.callbackQuery(/^draft:cancel:(\d+)$/, async (ctx) => {
      await this.drafts.cancel(Number(ctx.match[1]));
      await ctx.editMessageReplyMarkup({ reply_markup: this.homeKb() });
      await ctx.answerCallbackQuery({ text: 'Bekor qilindi' });
    });
  }

  private canRun(role: Role, c: (typeof COMMANDS)[number]) {
    return c.superOnly ? role === 'superadmin' : roleAllows(role, c.roles);
  }

  /** Buyruqlar ro'yxatini rolga moslash. Odam botni hali ochmagan bo'lsa Telegram xato beradi — /start da qayta qilinadi. */
  private async syncCommands(id: number) {
    if (!this.bot) return;
    const scope = { type: 'chat' as const, chat_id: id };
    const role = this.staff.roleOf(id);
    try {
      if (!role) await this.bot.api.deleteMyCommands({ scope });
      else {
        const list = COMMANDS.filter((c) => this.canRun(role, c)).map(({ command, description }) => ({ command, description }));
        await this.bot.api.setMyCommands(list, { scope });
      }
    } catch (e) {
      this.log.debug(`Buyruqlar ${id}: ${(e as Error).message}`);
    }
  }

  /**
   * INLINE tugma bo'lishi shart: pastdagi klaviatura (Keyboard.webApp) orqali ochilgan ilovaga
   * Telegram initData bermaydi — server foydalanuvchini tanimay 401 qaytaradi.
   */
  private openKb() {
    const kb = new InlineKeyboard();
    if (this.webAppUrl.startsWith('https://')) kb.webApp('🧾 Kassani ochish', this.webAppUrl);
    return kb;
  }

  private homeKb() {
    return new InlineKeyboard().text(...HOME_NEW_BTN);
  }

  private async start(ctx: Context) {
    const id = ctx.from!.id;
    await this.syncCommands(id);

    // Eski versiyadan qolgan pastki "Kassani ochish" klaviaturasini olib tashlaymiz (u 401 berardi)
    await ctx.reply(`Assalomu alaykum, ${escapeHtml(ctx.from?.first_name ?? '')}! 👋`, {
      parse_mode: 'HTML',
      reply_markup: { remove_keyboard: true },
    });
    await this.home(ctx);
    if (this.staff.isSuper(id) && !this.webAppUrl.startsWith('https://')) {
      await ctx.reply("⚠️ WEBAPP_URL https:// bilan sozlanmagan — Kassa tugmasi chiqmaydi. .env ni tekshiring.");
    }
  }

  /** Bosh menyu. edit — tugma bosilgan xabarning o'zida ochiladi */
  private async home(ctx: Context, edit = false) {
    const role = this.staff.roleOf(ctx.from!.id)!;
    const menu = roleAllows(role, ['oshpaz']);
    const kb = this.openKb();
    if (roleAllows(role)) kb.row().text('📊 Bugungi hisobot', 'rep:text').text('📥 Excel', 'rep:excel');
    if (role === 'superadmin') kb.row().text("➕ Ishchi qo'shish", 'staff:add').text('👥 Ishchilar', 'staff:list');
    await show(
      ctx,
      edit,
      `Rolingiz: <b>${ROLE_LABEL[role]}</b>\n\n` +
        `🧾 <b>Kassa</b> — pastdagi tugma orqali oching.` +
        (menu
          ? `\n🎤 <b>Menyu qo'shish</b> — mikrofonni bosib turib gapiring va yuboring:\n` +
            `<i>"Bugungi menyu: qozon kabob 35 ming, sho'rva 30 ming, kompot 5 ming"</i>\nAI o'zi turlarga ajratadi.`
          : '') +
        (roleAllows(role) ? `\n📊 /hisobot — bugungi tushum` : ''),
      kb,
    );
  }

  private async help(ctx: Context) {
    const role = this.staff.roleOf(ctx.from!.id)!;
    const parts: string[] = [];
    if (roleAllows(role, ['oshpaz'])) {
      parts.push(
        `🎤 <b>Menyu:</b> mikrofonni bosib turib ayting: <i>"Bugungi menyu osh 35 ming, lag'mon 30 ming"</i>. Matn bilan yozsa ham bo'ladi.\nBot ro'yxatni ko'rsatadi — ✅ bosing yoki ✏️ bilan tuzating.`,
      );
    }
    if (roleAllows(role, ['kassir'])) {
      parts.push(`🧾 <b>Sotuv:</b> kassani oching, ovqatni bosing → 💵 Naqd yoki 💳 Karta.`);
      parts.push(`📒 <b>Nasiya:</b> kassada "📒 Nasiya" tugmasi. Qarzdorlar — /qarz`);
    }
    if (roleAllows(role)) {
      parts.push(`💸 <b>Xarajat:</b> <i>"Xarajat: go'sht 1.2 mln, guruch 300 ming, gaz 50000"</i>. Ro'yxat — /xarajat`);
      parts.push(`📊 Kun oxirida — /hisobot\n💾 /backup — bazaning nusxasi (har kecha avtomatik ham keladi)`);
    }
    if (role === 'superadmin') parts.push(`👥 <b>Ishchilar:</b> qo'shish — /ishchi, ro'yxat — /ishchilar`);
    await ctx.reply(`<b>Qanday ishlatiladi</b>\n\n${parts.join('\n\n')}`, {
      parse_mode: 'HTML',
      reply_markup: this.openKb().row().text(...HOME_NEW_BTN),
    });
  }

  private async onVoice(ctx: Context) {
    if (!roleAllows(this.staff.roleOf(ctx.from!.id)!, ['oshpaz'])) return this.help(ctx);
    if (!this.stt.enabled) {
      await ctx.reply("🎤 Ovoz hozircha o'chirilgan (OPENAI_API_KEY yo'q). Menyuni matn bilan yozing: \"Osh 35 ming, sho'rva 30 ming\"");
      return;
    }
    const kb = new InlineKeyboard().text('❌ Bekor qilish', 'voice:cancel');
    const wait = await ctx.reply('🎧 Eshityapman... 1 daqiqagacha kuting', { reply_markup: kb });
    const job: VoiceJob = { canceled: false };
    const key = `${ctx.chat!.id}:${wait.message_id}`;
    this.voiceJobs.set(key, job);
    try {
      const file = await ctx.getFile();
      const url = `https://api.telegram.org/file/bot${process.env.BOT_TOKEN}/${file.file_path}`;
      const audio = Buffer.from(await (await fetch(url)).arrayBuffer());
      const text = await this.stt.transcribe(audio, file.file_path?.split('/').pop() || 'voice.ogg');
      if (job.canceled) return;
      // Xarajat darhol saqlanadi va o'zining "↩ Bekor qilish" tugmasi bor; menyuda AI hali ajratadi
      const expense = EXPENSE_RE.test(text);
      if (expense) this.voiceJobs.delete(key);
      await ctx.api.editMessageText(ctx.chat!.id, wait.message_id, `🗣 <i>${escapeHtml(text)}</i>`, {
        parse_mode: 'HTML',
        reply_markup: expense ? undefined : kb,
      });
      // Golos bilan xarajat ham aytish mumkin: "Xarajat: go'sht 1.2 mln"
      await this.handleText(ctx, text, job);
      if (!expense && !job.canceled) await ctx.api.editMessageReplyMarkup(ctx.chat!.id, wait.message_id).catch(() => {});
    } catch (e) {
      if (job.canceled) return;
      await ctx.api.editMessageText(ctx.chat!.id, wait.message_id, `❌ ${(e as Error).message}`);
    } finally {
      this.voiceJobs.delete(key);
    }
  }

  private async onText(ctx: Context) {
    const text = ctx.message?.text ?? '';
    if (text.startsWith('/')) return;
    await this.handleText(ctx, text);
  }

  /** Yozilgan yoki golosdan olingan matn: xarajatmi, menyumi */
  private async handleText(ctx: Context, text: string, job?: VoiceJob) {
    const role = this.staff.roleOf(ctx.from!.id)!;
    if (!roleAllows(role, ['oshpaz'])) return this.help(ctx);
    if (EXPENSE_RE.test(text)) {
      if (!roleAllows(role)) {
        await ctx.reply('⛔️ Xarajatni faqat admin yozadi.');
        return;
      }
      await this.saveExpenses(ctx, text);
      return;
    }
    // Raqam bo'lmagan matn — menyu emas, yordam ko'rsatamiz
    if (!/\d|ming/i.test(text)) {
      await this.help(ctx);
      return;
    }
    await this.makeDraft(ctx, text, job);
  }

  private async makeDraft(ctx: Context, text: string, job?: VoiceJob) {
    let draft: MenuDraft;
    try {
      draft = await this.drafts.createFromText(text, ctx.from!.id);
    } catch (e) {
      if (!job?.canceled) await ctx.reply(`🤔 ${(e as Error).message}`);
      return;
    }
    if (job?.canceled) {
      await this.drafts.cancel(draft.id);
      return;
    }
    const lines = draft.items.map(
      (i, n) =>
        `${n + 1}. <b>${escapeHtml(i.name)}</b> — ${formatSum(i.price)} so'm` +
        `  <i>(${escapeHtml(i.categoryName)}${i.matchId ? ', narx yangilanadi' : ', yangi'})</i>`,
    );
    const kb = new InlineKeyboard().text('✅ Saqlash', `draft:apply:${draft.id}`);
    if (this.webAppUrl.startsWith('https://')) kb.webApp('✏️ Tahrirlash', `${this.webAppUrl}/?draft=${draft.id}`);
    kb.row().text('❌ Bekor qilish', `draft:cancel:${draft.id}`);

    await ctx.reply(
      `📝 <b>Topildi (${draft.items.length} ta):</b>\n\n${lines.join('\n')}` +
        (draft.replaceToday ? `\n\n⭐ Bular <b>bugungi menyu</b> bo'ladi (eskilari olib tashlanadi).` : ''),
      { parse_mode: 'HTML', reply_markup: kb },
    );
  }

  private async saveExpenses(ctx: Context, text: string) {
    try {
      const r = await this.expenses.createFromText(text, ctx.from!.id);
      const lines = r.items.map((e) => `• ${escapeHtml(e.name)} — ${formatSum(e.amount)}`);
      await ctx.reply(`💸 <b>Xarajat saqlandi (${r.items.length} ta):</b>\n${lines.join('\n')}\n\nJami: <b>${formatSum(r.total)}</b> so'm`, {
        parse_mode: 'HTML',
        reply_markup: new InlineKeyboard().text('↩ Bekor qilish', `exp:undo:${r.batch}`).text(...HOME_NEW_BTN),
      });
    } catch (e) {
      await ctx.reply(`🤔 ${(e as Error).message}`);
    }
  }

  private async expensesToday(ctx: Context) {
    const r = await this.expenses.list();
    if (!r.items.length) {
      await ctx.reply(`Bugun xarajat yozilmagan.\n\nYozish uchun: <i>"Xarajat: go'sht 1.2 mln, guruch 300 ming"</i>`, {
        parse_mode: 'HTML',
        reply_markup: this.homeKb(),
      });
      return;
    }
    const lines = [...r.items].reverse().map((e) => `• ${localTimeStr(e.spentAt)} ${escapeHtml(e.name)} — ${formatSum(e.amount)}`);
    await ctx.reply(`💸 <b>Bugungi xarajatlar:</b>\n${lines.join('\n')}\n\nJami: <b>${formatSum(r.total)}</b> so'm`, {
      parse_mode: 'HTML',
      reply_markup: this.homeKb(),
    });
  }

  private async debtors(ctx: Context) {
    const r = await this.customers.list();
    const owing = r.customers.filter((c) => c.debt > 0);
    if (!owing.length) {
      await ctx.reply('📒 Qarzdorlar yo\'q ✅', { reply_markup: this.homeKb() });
      return;
    }
    const lines = owing.slice(0, 40).map((c) => `• ${escapeHtml(c.name)}${c.phone ? ` (${escapeHtml(c.phone)})` : ''} — <b>${formatSum(c.debt)}</b>`);
    await ctx.reply(`📒 <b>Qarzdorlar (${owing.length}):</b>\n${lines.join('\n')}\n\nJami qarz: <b>${formatSum(r.totalDebt)}</b> so'm`, {
      parse_mode: 'HTML',
      reply_markup: this.openKb().row().text(...HOME_NEW_BTN),
    });
  }

  // ------------------------------------------------------------------ public
  async sendExcel(chatId: number, from = todayStr(), to = from, kb?: InlineKeyboard) {
    if (!this.bot) throw new Error('Bot ishlamayapti');
    const buf = await this.reports.excel(from, to);
    const name = from === to ? `hisobot_${from}.xlsx` : `hisobot_${from}_${to}.xlsx`;
    await this.bot.api.sendDocument(chatId, new InputFile(buf, name), {
      caption: fitCaption(await this.reports.summaryText(from, to)),
      parse_mode: 'HTML',
      reply_markup: kb,
    });
  }

  async sendReportText(chatId: number, from = todayStr(), to = from) {
    if (!this.bot) throw new Error('Bot ishlamayapti');
    await this.bot.api.sendMessage(chatId, await this.reports.summaryText(from, to), { parse_mode: 'HTML' });
  }

  /** Har daqiqa tekshiradi: REPORT_TIME bo'lsa — kunlik hisobotni yuboradi */
  @Cron('0 * * * * *')
  async dailyReport() {
    if (!this.bot) return;
    const target = process.env.REPORT_TIME || '16:00';
    const now = new Date();
    if (localTimeStr(now) !== target) return;
    const day = todayStr(now);
    if (this.lastReportDay === day) return;
    this.lastReportDay = day;

    for (const id of this.notify.ownerIds()) {
      try {
        await this.sendExcel(id, day);
      } catch (e) {
        this.log.error(`Hisobot ${id} ga yuborilmadi: ${(e as Error).message}`);
      }
    }
  }
}

/**
 * Telegram fayl izohiga 1024 belgidan ortig'ini qabul qilmaydi (400 "caption is too long").
 * Haftalik/oylik hisobotda ovqatlar ro'yxati uzun — sig'maganini qisqartiramiz, to'liq ro'yxat fayl ichida.
 * Har qatorda teglar yopilgan, shuning uchun qatorlab kesish HTML'ni buzmaydi.
 */
export function fitCaption(html: string, max = 1024): string {
  if (html.length <= max) return html;
  const tail = "… to'liq ro'yxat Excel ichida";
  const out: string[] = [];
  let len = tail.length;
  for (const line of html.split('\n')) {
    len += line.length + 1;
    if (len > max) break;
    out.push(line);
  }
  return [...out, tail].join('\n');
}

const EXPENSE_RE = /^\s*(bugungi\s+)?(xarajat|harajat|rasxod|расход)/i;

function escapeHtml(s: string) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
