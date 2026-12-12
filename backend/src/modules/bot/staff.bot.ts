import { Bot, Context, InlineKeyboard } from 'grammy';
import { ROLE_HINT, ROLE_LABEL, STAFF_ROLES, StaffRole } from '../../auth/roles';
import { StaffService } from '../../auth/staff.service';
import { escapeHtml } from '../../common/notify';
import { HOME_BTN, show } from './nav';

/**
 * Superadmin uchun ishchilarni boshqarish:
 *   /start → ➕ Ishchi qo'shish → Telegram ID → rol tugmasi → tamom.
 *   👥 Ishchilar → ishchini tanlash → rolini o'zgartirish yoki o'chirish.
 * Har oynada ⬅️ Orqaga / 🏠 Bosh menyu bor, hammasi bitta xabarning o'zida almashadi.
 */
export class StaffBot {
  /** Kimdan Telegram ID kutyapmiz */
  private waiting = new Set<number>();
  /** Forward/kontaktdan kelgan ism — rol tanlanguncha */
  private names = new Map<number, string>();

  constructor(
    private bot: Bot,
    private staff: StaffService,
    /** Rol o'zgarganda (null — o'chirilganda): buyruqlar ro'yxatini yangilash */
    private onChange: (id: number) => Promise<void>,
  ) {}

  register() {
    const b = this.bot.filter((ctx) => !!ctx.from && this.staff.isSuper(ctx.from.id));

    // Istalgan boshqa tugma bosilsa — ID kutish tugaydi (keyingi xabar ID deb olinmasin)
    b.on('callback_query:data', async (ctx, next) => {
      this.waiting.delete(ctx.from.id);
      await next();
    });

    b.command('ishchi', (ctx) => this.ask(ctx));
    b.command('ishchilar', (ctx) => this.list(ctx));
    b.callbackQuery('staff:add', async (ctx) => {
      await ctx.answerCallbackQuery();
      await this.ask(ctx, true);
    });
    b.callbackQuery('staff:list', async (ctx) => {
      await ctx.answerCallbackQuery();
      await this.list(ctx, true);
    });
    // Eski xabarlarda qolgan "Bekor qilish" tugmasi uchun
    b.callbackQuery('staff:cancel', async (ctx) => {
      await ctx.answerCallbackQuery({ text: 'Bekor qilindi' });
      await this.list(ctx, true);
    });
    b.callbackQuery(/^staff:role:(\d+):(admin|kassir|oshpaz)$/, (ctx) => this.setRole(ctx, Number(ctx.match[1]), ctx.match[2] as StaffRole));
    b.callbackQuery(/^staff:view:(\d+)$/, async (ctx) => {
      await ctx.answerCallbackQuery();
      await this.view(ctx, Number(ctx.match[1]));
    });
    b.callbackQuery(/^staff:del:(\d+)$/, async (ctx) => {
      const id = Number(ctx.match[1]);
      await ctx.answerCallbackQuery();
      await show(ctx, true, `${this.title(id)} o'chirilsinmi?\n\nU botga va kassaga kira olmay qoladi. Eski cheklari saqlanadi.`,
        new InlineKeyboard().text("🗑 Ha, o'chirilsin", `staff:delyes:${id}`).row().text('⬅️ Orqaga', `staff:view:${id}`).text(...HOME_BTN),
      );
    });
    b.callbackQuery(/^staff:delyes:(\d+)$/, async (ctx) => {
      const id = Number(ctx.match[1]);
      await this.staff.remove(id);
      await this.onChange(id);
      await ctx.answerCallbackQuery({ text: "O'chirildi" });
      await this.list(ctx, true);
    });

    // ID kutilayotgan payt kelgan xabar. Buyruq kelsa — kutish bekor bo'ladi va buyruq ishlaydi.
    b.on('message', async (ctx, next) => {
      if (!this.waiting.has(ctx.from.id)) return next();
      if (ctx.message.text?.startsWith('/')) {
        this.waiting.delete(ctx.from.id);
        return next();
      }
      await this.receiveId(ctx);
    });
  }

  private async ask(ctx: Context, edit = false) {
    this.waiting.add(ctx.from!.id);
    await show(
      ctx,
      edit,
      `👤 Ishchining <b>Telegram ID</b> raqamini yuboring.\n\n` +
        `ID ni bilish: ishchi shu botga /start bosadi — bot unga ID raqamini yozadi, sizga yuboradi.\n` +
        `Yoki uning istalgan xabarini shu yerga <b>forward</b> qiling.`,
      this.backKb(),
    );
  }

  private backKb() {
    return new InlineKeyboard().text('⬅️ Orqaga', 'staff:list').text(...HOME_BTN);
  }

  private async receiveId(ctx: Context) {
    const msg = ctx.message!;
    const origin = msg.forward_origin;
    let id = 0;
    let name = '';
    if (origin?.type === 'user') {
      id = origin.sender_user.id;
      name = [origin.sender_user.first_name, origin.sender_user.last_name].filter(Boolean).join(' ');
    } else if (origin) {
      await ctx.reply("🤔 Bu odam forward'da profilini yashirgan. U botga /start bossin va chiqqan ID raqamini yuboring.", { reply_markup: this.backKb() });
      return;
    } else if (msg.contact?.user_id) {
      id = msg.contact.user_id;
      name = [msg.contact.first_name, msg.contact.last_name].filter(Boolean).join(' ');
    } else {
      id = Number(/^\s*(\d{5,15})\s*$/.exec(msg.text ?? '')?.[1] ?? 0);
    }

    if (!id) {
      await ctx.reply('🤔 Telegram ID faqat raqamdan iborat, masalan: <code>123456789</code>\nQayta yuboring.', { parse_mode: 'HTML', reply_markup: this.backKb() });
      return;
    }
    if (this.staff.isSuper(id)) {
      await ctx.reply('⭐ Bu super admin, unga rol kerak emas. Boshqa ID yuboring.', { reply_markup: this.backKb() });
      return;
    }
    this.waiting.delete(ctx.from!.id);
    name ||= await this.lookupName(id);
    if (name) this.names.set(id, name);

    const now = this.staff.get(id);
    await ctx.reply(
      `👤 ${this.title(id)}\n${now ? `Hozirgi roli: <b>${ROLE_LABEL[now.role]}</b>\n` : ''}\n<b>Roli kim?</b>\n` +
        STAFF_ROLES.map((r) => `${ROLE_LABEL[r]} — ${ROLE_HINT[r]}`).join('\n'),
      { parse_mode: 'HTML', reply_markup: this.roleKb(id).text('⬅️ Orqaga', 'staff:add').text(...HOME_BTN) },
    );
  }

  private async setRole(ctx: Context, id: number, role: StaffRole) {
    if (this.staff.isSuper(id)) return void (await ctx.answerCallbackQuery({ text: 'Super admin roli o\'zgarmaydi' }));
    const before = this.staff.get(id)?.role;
    await this.staff.set(id, role, ctx.from!.id, this.names.get(id));
    this.names.delete(id);
    await this.onChange(id);
    await ctx.answerCallbackQuery({ text: 'Saqlandi ✅' });

    let told = true;
    if (before !== role) {
      told = await this.bot.api
        .sendMessage(id, `🎉 Siz oshxona kassasiga qo'shildingiz.\nRolingiz: <b>${ROLE_LABEL[role]}</b>\n\nBoshlash uchun /start bosing.`, { parse_mode: 'HTML' })
        .then(() => true, () => false);
    }
    await ctx.editMessageText(
      `✅ ${this.title(id)} — <b>${ROLE_LABEL[role]}</b>` +
        (told ? '' : `\n\n⚠️ Unga xabar yetmadi: hali botni ochmagan. Botga kirib /start bosishini ayting.`),
      { parse_mode: 'HTML', reply_markup: new InlineKeyboard().text("➕ Yana qo'shish", 'staff:add').text('👥 Ishchilar', 'staff:list').row().text(...HOME_BTN) },
    );
  }

  private async list(ctx: Context, edit = false) {
    const all = this.staff.list();
    const kb = new InlineKeyboard();
    for (const s of all) kb.text(`${ROLE_LABEL[s.role]} · ${s.name || s.tgId}`, `staff:view:${s.tgId}`).row();
    kb.text("➕ Ishchi qo'shish", 'staff:add').row().text('⬅️ Orqaga', 'home');
    const text = all.length ? `👥 <b>Ishchilar (${all.length})</b>\nO'zgartirish uchun ustiga bosing.` : "👥 Hali ishchi yo'q.";
    await show(ctx, edit, text, kb);
  }

  private async view(ctx: Context, id: number) {
    const s = this.staff.get(id);
    if (!s) return this.list(ctx, true);
    await show(
      ctx,
      true,
      `👤 ${this.title(id)}\nRoli: <b>${ROLE_LABEL[s.role]}</b>\n\nRolini o'zgartirish:`,
      this.roleKb(id).text("🗑 O'chirish", `staff:del:${id}`).row().text('⬅️ Orqaga', 'staff:list').text(...HOME_BTN),
    );
  }

  private roleKb(id: number) {
    const kb = new InlineKeyboard();
    for (const r of STAFF_ROLES) kb.text(ROLE_LABEL[r], `staff:role:${id}:${r}`);
    return kb.row();
  }

  private title(id: number) {
    const name = this.names.get(id) || this.staff.get(id)?.name;
    return name ? `<b>${escapeHtml(name)}</b> (<code>${id}</code>)` : `<code>${id}</code>`;
  }

  /** Odam botni ochgan bo'lsa Telegram ismini beradi, bo'lmasa — bo'sh */
  private async lookupName(id: number): Promise<string> {
    try {
      const c = await this.bot.api.getChat(id);
      return c.type === 'private' ? [c.first_name, c.last_name].filter(Boolean).join(' ') : '';
    } catch {
      return '';
    }
  }
}
