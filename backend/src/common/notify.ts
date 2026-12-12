import { Global, Injectable, Logger, Module } from '@nestjs/common';
import { StaffService } from '../auth/staff.service';

/** Bot ishga tushganda o'zini shu yerga ulaydi. Bot bo'lmasa — xabarlar jimgina o'tkazib yuboriladi. */
export interface NotifySender {
  text(chatId: number, html: string): Promise<unknown>;
  document(chatId: number, file: Buffer, filename: string, captionHtml?: string): Promise<unknown>;
}

/**
 * Egasiga (REPORT_CHAT_IDS, bo'sh bo'lsa superadmin va adminlar) Telegram xabarlari:
 * bekor qilingan cheklar, porsiya tugashi, backup.
 * Har qanday moduldan chaqiriladi; bot modulga bog'liqlik (circular import) kerak emas.
 */
@Injectable()
export class NotifyService {
  private log = new Logger('Notify');
  private sender?: NotifySender;

  constructor(private staff: StaffService) {}

  setSender(s: NotifySender) {
    this.sender = s;
  }

  get enabled() {
    return !!this.sender;
  }

  ownerIds(): number[] {
    const ids = (process.env.REPORT_CHAT_IDS || '')
      .split(',')
      .map((s) => Number(s.trim()))
      .filter(Boolean);
    return ids.length ? ids : this.staff.adminIds();
  }

  /** Fonda yuboradi, xato bo'lsa faqat log — asosiy amalni to'xtatmaydi */
  owners(html: string, exceptId?: number) {
    if (!this.sender) return;
    for (const id of this.ownerIds()) {
      if (id === exceptId) continue;
      this.sender.text(id, html).catch((e) => this.log.warn(`${id} ga xabar ketmadi: ${(e as Error).message}`));
    }
  }

  async documentToOwners(file: Buffer, filename: string, captionHtml?: string) {
    if (!this.sender) return 0;
    let sent = 0;
    for (const id of this.ownerIds()) {
      try {
        await this.sender.document(id, file, filename, captionHtml);
        sent++;
      } catch (e) {
        this.log.warn(`${id} ga fayl ketmadi: ${(e as Error).message}`);
      }
    }
    return sent;
  }

  async document(chatId: number, file: Buffer, filename: string, captionHtml?: string) {
    if (!this.sender) throw new Error('Bot ishlamayapti');
    await this.sender.document(chatId, file, filename, captionHtml);
  }
}

@Global()
@Module({ providers: [NotifyService], exports: [NotifyService] })
export class NotifyModule {}

export function escapeHtml(s: string) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** Foydalanuvchi nomi xabarlar uchun: "Ali (@ali, 12345)" */
export function whoHtml(u: { id: number; first_name?: string; username?: string }) {
  const name = escapeHtml(u.first_name || 'Kassir');
  return `${name}${u.username ? ` (@${escapeHtml(u.username)})` : ''} <code>${u.id}</code>`;
}
