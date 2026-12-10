import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { Bot, Context, InlineKeyboard, InputFile, Keyboard } from 'grammy';
import { isAllowed } from '../../auth/telegram-auth';
import { formatSum } from '../../common/money';
import { localTimeStr, todayStr } from '../../common/time';
import { NotifyService } from '../../common/notify';
import { MenuDraft } from '../../database/entities';
import { BackupService } from '../backup/backup.module';
import { CustomersService } from '../customers/customers.module';
import { ExpensesService } from '../expenses/expenses.module';
import { DraftsService, SttService } from '../ai/ai.services';
import { ReportsService } from '../reports/reports.module';

@Injectable()
export class BotService implements OnModuleInit, OnModuleDestroy {
  private log = new Logger('Bot');
  bot?: Bot;
  private lastReportDay = '';

  constructor(
    private drafts: DraftsService,
    private stt: SttService,
    private reports: ReportsService,
    private notify: NotifyService,
    private expenses: ExpensesService,
    private customers: CustomersService,
    private backup: BackupService,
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
      await bot.api.setMyCommands([
        { command: 'start', description: 'Kassani ochish' },
        { command: 'hisobot', description: 'Bugungi hisobot' },
        { command: 'excel', description: 'Bugungi hisobot (Excel)' },
        { command: 'xarajat', description: 'Bugungi xarajatlar' },
        { command: 'qarz', description: 'Qarzdorlar (nasiya)' },
        { command: 'backup', description: 'Bazaning zaxira nusxasi' },
        { command: 'yordam', description: 'Qanday ishlatiladi' },
      ]);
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
      if (!isAllowed(id)) {
        if (ctx.message) {
          await ctx.reply(
            `⛔️ Sizga ruxsat berilmagan.\n\nSizning Telegram ID: <code>${id}</code>\nShu raqamni administratorga yuboring.`,
            { parse_mode: 'HTML' },
          );
        }
        return;
      }
      await next();
    });

    bot.command('start', (ctx) => this.start(ctx));
    bot.command(['yordam', 'help'], (ctx) => this.help(ctx));
    bot.command('hisobot', async (ctx) => {
      await ctx.reply(await this.reports.summaryText(), { parse_mode: 'HTML' });
    });
    bot.command('excel', async (ctx) => {
      await this.sendExcel(ctx.from!.id);
    });

    bot.command('xarajat', (ctx) => this.expensesToday(ctx));
    bot.command('qarz', (ctx) => this.debtors(ctx));
    bot.command('backup', async (ctx) => {
      const b = await this.backup.create();
      this.backup.saveLocal(b.filename, b.buffer);
      await ctx.replyWithDocument(new InputFile(b.buffer, b.filename), { caption: this.backup.caption(b.counts), parse_mode: 'HTML' });
    });
    bot.callbackQuery(/^exp:undo:([0-9a-f-]{36})$/, async (ctx) => {
      const r = await this.expenses.removeBatch(ctx.match[1]);
      await ctx.editMessageReplyMarkup();
      await ctx.answerCallbackQuery({ text: `${r.deleted} ta xarajat o'chirildi` });
      await ctx.reply(`↩️ ${r.deleted} ta xarajat bekor qilindi.`);
    });

    bot.on(['message:voice', 'message:audio'], (ctx) => this.onVoice(ctx));
    bot.on('message:text', (ctx) => this.onText(ctx));

    bot.callbackQuery(/^draft:apply:(\d+)$/, async (ctx) => {
      const id = Number(ctx.match[1]);
      try {
        const r = await this.drafts.apply(id);
        await ctx.editMessageReplyMarkup();
        await ctx.answerCallbackQuery({ text: 'Saqlandi ✅' });
        await ctx.reply(
          `✅ Menyu yangilandi: ${r.created} ta yangi, ${r.updated} ta yangilandi.` +
            (r.replaceToday ? '\n⭐ Bugungi menyu almashtirildi.' : ''),
          { reply_markup: this.openKb() },
        );
      } catch (e) {
        await ctx.answerCallbackQuery({ text: (e as Error).message, show_alert: true });
      }
    });
    bot.callbackQuery(/^draft:cancel:(\d+)$/, async (ctx) => {
      await this.drafts.cancel(Number(ctx.match[1]));
      await ctx.editMessageReplyMarkup();
      await ctx.answerCallbackQuery({ text: 'Bekor qilindi' });
    });
  }

  private openKb() {
    return this.webAppUrl.startsWith('https://')
      ? new Keyboard().webApp('🧾 Kassani ochish', this.webAppUrl).resized()
      : undefined;
  }

  private async start(ctx: Context) {
    const name = ctx.from?.first_name ?? '';
    await ctx.reply(
      `Assalomu alaykum, ${name}! 👋\n\n` +
        `🧾 <b>Kassa</b> — pastdagi tugma orqali oching.\n` +
        `🎤 <b>Menyu qo'shish</b> — shu yerga ovozli xabar yuboring:\n` +
        `<i>"Bugungi menyu: qozon kabob 35 ming, sho'rva 30 ming, kompot 5 ming"</i>\n\n` +
        `📊 /hisobot — bugungi tushum`,
      { parse_mode: 'HTML', reply_markup: this.openKb() },
    );
    if (!this.webAppUrl.startsWith('https://')) {
      await ctx.reply("⚠️ WEBAPP_URL https:// bilan sozlanmagan — Kassa tugmasi chiqmaydi. .env ni tekshiring.");
    }
  }

  private async help(ctx: Context) {
    await ctx.reply(
      `<b>Qanday ishlatiladi:</b>\n\n` +
        `1️⃣ Ertalab ovoz yuboring: <i>"Bugungi menyu osh 35 ming, lag'mon 30 ming, sho'rva 28 ming"</i>\n` +
        `2️⃣ Bot ro'yxatni ko'rsatadi — ✅ bosing yoki ✏️ bilan tuzating\n` +
        `3️⃣ Kassani oching: ovqatni bosing → 💵 Naqd yoki 💳 Karta\n` +
        `4️⃣ Kun oxirida /hisobot\n\n` +
        `💸 <b>Xarajat:</b> <i>"Xarajat: go'sht 1.2 mln, guruch 300 ming, gaz 50000"</i> — /xarajat\n` +
        `📒 <b>Nasiya:</b> kassada "📒 Nasiya" tugmasi — /qarz\n` +
        `💾 /backup — bazaning nusxasi (har kecha avtomatik ham keladi)\n\n` +
        `Ovoz o'rniga matn ham yozsangiz bo'ladi.`,
      { parse_mode: 'HTML' },
    );
  }

  private async onVoice(ctx: Context) {
    if (!this.stt.enabled) {
      await ctx.reply("🎤 Ovoz hozircha o'chirilgan (OPENAI_API_KEY yo'q). Menyuni matn bilan yozing: \"Osh 35 ming, sho'rva 30 ming\"");
      return;
    }
    const wait = await ctx.reply('🎧 Eshityapman...');
    try {
      const file = await ctx.getFile();
      const url = `https://api.telegram.org/file/bot${process.env.BOT_TOKEN}/${file.file_path}`;
      const audio = Buffer.from(await (await fetch(url)).arrayBuffer());
      const text = await this.stt.transcribe(audio, file.file_path?.split('/').pop() || 'voice.ogg');
      await ctx.api.editMessageText(ctx.chat!.id, wait.message_id, `🗣 <i>${escapeHtml(text)}</i>`, { parse_mode: 'HTML' });
      await this.makeDraft(ctx, text);
    } catch (e) {
      await ctx.api.editMessageText(ctx.chat!.id, wait.message_id, `❌ ${(e as Error).message}`);
    }
  }

  private async onText(ctx: Context) {
    const text = ctx.message?.text ?? '';
    if (text.startsWith('/')) return;
    if (EXPENSE_RE.test(text)) {
      await this.saveExpenses(ctx, text);
      return;
    }
    // Raqam bo'lmagan matn — menyu emas, yordam ko'rsatamiz
    if (!/\d|ming/i.test(text)) {
      await this.help(ctx);
      return;
    }
    await this.makeDraft(ctx, text);
  }

  private async makeDraft(ctx: Context, text: string) {
    let draft: MenuDraft;
    try {
      draft = await this.drafts.createFromText(text, ctx.from!.id);
    } catch (e) {
      await ctx.reply(`🤔 ${(e as Error).message}`);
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
        reply_markup: new InlineKeyboard().text('↩ Bekor qilish', `exp:undo:${r.batch}`),
      });
    } catch (e) {
      await ctx.reply(`🤔 ${(e as Error).message}`);
    }
  }

  private async expensesToday(ctx: Context) {
    const r = await this.expenses.list();
    if (!r.items.length) {
      await ctx.reply(`Bugun xarajat yozilmagan.\n\nYozish uchun: <i>"Xarajat: go'sht 1.2 mln, guruch 300 ming"</i>`, { parse_mode: 'HTML' });
      return;
    }
    const lines = [...r.items].reverse().map((e) => `• ${localTimeStr(e.spentAt)} ${escapeHtml(e.name)} — ${formatSum(e.amount)}`);
    await ctx.reply(`💸 <b>Bugungi xarajatlar:</b>\n${lines.join('\n')}\n\nJami: <b>${formatSum(r.total)}</b> so'm`, { parse_mode: 'HTML' });
  }

  private async debtors(ctx: Context) {
    const r = await this.customers.list();
    const owing = r.customers.filter((c) => c.debt > 0);
    if (!owing.length) {
      await ctx.reply('📒 Qarzdorlar yo\'q ✅');
      return;
    }
    const lines = owing.slice(0, 40).map((c) => `• ${escapeHtml(c.name)}${c.phone ? ` (${escapeHtml(c.phone)})` : ''} — <b>${formatSum(c.debt)}</b>`);
    await ctx.reply(`📒 <b>Qarzdorlar (${owing.length}):</b>\n${lines.join('\n')}\n\nJami qarz: <b>${formatSum(r.totalDebt)}</b> so'm`, {
      parse_mode: 'HTML',
      reply_markup: this.openKb(),
    });
  }

  // ------------------------------------------------------------------ public
  async sendExcel(chatId: number, from = todayStr(), to = from) {
    if (!this.bot) throw new Error('Bot ishlamayapti');
    const buf = await this.reports.excel(from, to);
    const name = from === to ? `hisobot_${from}.xlsx` : `hisobot_${from}_${to}.xlsx`;
    await this.bot.api.sendDocument(chatId, new InputFile(buf, name), {
      caption: await this.reports.summaryText(from, to),
      parse_mode: 'HTML',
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

const EXPENSE_RE = /^\s*(bugungi\s+)?(xarajat|harajat|rasxod|расход)/i;

function escapeHtml(s: string) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
