import { Controller, Get, Injectable, Logger, Module, Res, UseGuards } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import type { Response } from 'express';
import { mkdirSync, readdirSync, unlinkSync, writeFileSync } from 'fs';
import { join, resolve } from 'path';
import { DataSource } from 'typeorm';
import { gzipSync } from 'zlib';
import { TgAuthGuard } from '../../auth/tg-auth.guard';
import { NotifyService } from '../../common/notify';
import { localTimeStr, todayStr } from '../../common/time';

/** Tiklash tartibi muhim: avval bog'liq bo'lmagan jadvallar (FK). Restore skripti ham shu ro'yxatni ishlatadi. */
export const BACKUP_TABLES = [
  'categories',
  'menu_items',
  'customers',
  'orders',
  'order_items',
  'debt_payments',
  'expenses',
  'shifts',
  'menu_drafts',
  'staff',
] as const;

export interface BackupFile {
  app: 'oshxona-kassa';
  version: 1;
  createdAt: string;
  tables: Record<string, Record<string, unknown>[]>;
}

/**
 * Har kecha BACKUP_TIME da (standart 23:30, Toshkent) butun bazani JSON.gz qilib:
 *  - BACKUP_DIR (./backups) ga saqlaydi, oxirgi BACKUP_KEEP (14) tasini qoldiradi;
 *  - egasiga Telegram'da fayl qilib yuboradi.
 * Tiklash: npm run backup:restore -- <fayl> --force
 */
@Injectable()
export class BackupService {
  private log = new Logger('Backup');
  private lastDay = '';
  private dir = resolve(process.env.BACKUP_DIR ?? './backups');

  constructor(private ds: DataSource, private notify: NotifyService) {}

  async create(): Promise<{ filename: string; buffer: Buffer; counts: Record<string, number> }> {
    const data: BackupFile = { app: 'oshxona-kassa', version: 1, createdAt: new Date().toISOString(), tables: {} };
    const counts: Record<string, number> = {};
    // Bitta tranzaksiyada (REPEATABLE READ) — barcha jadvallar bir lahzadagi holatda
    await this.ds.transaction('REPEATABLE READ', async (m) => {
      for (const t of BACKUP_TABLES) {
        data.tables[t] = await m.query(`SELECT * FROM "${t}"`);
        counts[t] = data.tables[t].length;
      }
    });
    const now = new Date();
    const filename = `oshxona_${todayStr(now)}_${localTimeStr(now).replace(':', '')}.json.gz`;
    return { filename, buffer: gzipSync(JSON.stringify(data)), counts };
  }

  saveLocal(filename: string, buffer: Buffer) {
    mkdirSync(this.dir, { recursive: true });
    writeFileSync(join(this.dir, filename), buffer);
    const keep = Number(process.env.BACKUP_KEEP ?? 14);
    const files = readdirSync(this.dir).filter((f) => /^oshxona_.*\.json\.gz$/.test(f)).sort();
    for (const f of files.slice(0, Math.max(0, files.length - keep))) unlinkSync(join(this.dir, f));
    return join(this.dir, filename);
  }

  caption(counts: Record<string, number>) {
    return `💾 <b>Backup</b> ${todayStr()} ${localTimeStr(new Date())}\n🧾 Cheklar: ${counts.orders} · 🍽 Menyu: ${counts.menu_items} · 📒 Mijozlar: ${counts.customers} · 💸 Xarajatlar: ${counts.expenses}\n\nTiklash: <code>npm run backup:restore -- fayl.json.gz --force</code>`;
  }

  async run(): Promise<{ path: string; sent: number }> {
    const b = await this.create();
    const path = this.saveLocal(b.filename, b.buffer);
    const sent = await this.notify.documentToOwners(b.buffer, b.filename, this.caption(b.counts));
    this.log.log(`💾 ${b.filename} saqlandi (${Math.round(b.buffer.length / 1024)} KB), botga: ${sent}`);
    return { path, sent };
  }

  @Cron('30 * * * * *')
  async nightly() {
    const target = process.env.BACKUP_TIME || '23:30';
    const now = new Date();
    if (localTimeStr(now) !== target) return;
    const day = todayStr(now);
    if (this.lastDay === day) return;
    this.lastDay = day;
    try {
      await this.run();
    } catch (e) {
      this.log.error(`Backup xatosi: ${(e as Error).message}`);
      this.notify.owners(`❌ Backup olinmadi: ${(e as Error).message}`);
    }
  }
}

@Controller('backup')
@UseGuards(TgAuthGuard)
export class BackupController {
  constructor(private s: BackupService) {}

  /** Brauzer/WebApp'dan yuklab olish */
  @Get()
  async download(@Res() res: Response) {
    const b = await this.s.create();
    res.setHeader('Content-Type', 'application/gzip');
    res.setHeader('Content-Disposition', `attachment; filename="${b.filename}"`);
    res.send(b.buffer);
  }
}

@Module({
  controllers: [BackupController],
  providers: [BackupService],
  exports: [BackupService],
})
export class BackupModule {}
