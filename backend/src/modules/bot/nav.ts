import { Context, InlineKeyboard } from 'grammy';

/** Shu xabarning o'zini bosh menyuga aylantiradi */
export const HOME_BTN = ['🏠 Bosh menyu', 'home'] as const;
/** Hisobot, xarajat kabi xabarlar uchun: xabar joyida qoladi, bosh menyu pastdan yangi xabar bo'lib chiqadi */
export const HOME_NEW_BTN = ['🏠 Bosh menyu', 'home:new'] as const;

/** Oynani ko'rsatish: edit — tugma bosilgan xabarning o'zida, bo'lmasa yangi xabar */
export async function show(ctx: Context, edit: boolean, text: string, kb: InlineKeyboard): Promise<void> {
  const opts = { parse_mode: 'HTML' as const, reply_markup: kb };
  if (edit) {
    try {
      await ctx.editMessageText(text, opts);
      return;
    } catch (e) {
      // Tugma ikki marta bosilgan — oyna allaqachon shu holatda
      if ((e as Error).message.includes('message is not modified')) return;
      // Xabar juda eski yoki o'chirilgan — yangisini yuboramiz
    }
  }
  await ctx.reply(text, opts);
}
