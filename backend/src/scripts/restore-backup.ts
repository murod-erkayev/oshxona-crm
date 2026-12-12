/**
 * Backup'dan bazani tiklash.
 *
 *   npm run backup:restore -- backups/oshxona_2026-12-10_2330.json.gz          — faqat tekshiradi (nima bor)
 *   npm run backup:restore -- backups/oshxona_2026-12-10_2330.json.gz --force  — bazani TO'LIQ almashtiradi
 *
 * DIQQAT: --force bilan barcha jadvallar tozalanadi va backup'dagi ma'lumot yoziladi.
 * Ulanish .env dan (DB_HOST, DB_PORT, DB_NAME...). Jadvallar yo'q bo'lsa — yaratiladi.
 */
import 'dotenv/config';
import { readFileSync } from 'fs';
import { DataSource } from 'typeorm';
import { gunzipSync } from 'zlib';
import { ENTITIES } from '../database/entities';
import type { BackupFile } from '../modules/backup/backup.module';

const TABLES = ['categories', 'menu_items', 'customers', 'orders', 'order_items', 'debt_payments', 'expenses', 'shifts', 'menu_drafts', 'staff'];
const CHUNK = 500;

async function main() {
  const file = process.argv.slice(2).find((a) => !a.startsWith('--'));
  const force = process.argv.includes('--force');
  if (!file) throw new Error('Fayl ko\'rsatilmagan. Masalan: npm run backup:restore -- backups/oshxona_....json.gz --force');

  const raw = readFileSync(file);
  const data = JSON.parse((file.endsWith('.gz') ? gunzipSync(raw) : raw).toString('utf8')) as BackupFile;
  if (data.app !== 'oshxona-kassa' || data.version !== 1) throw new Error('Bu oshxona-kassa backup fayli emas');

  console.log(`📦 Backup: ${data.createdAt}`);
  for (const t of TABLES) console.log(`   ${t.padEnd(14)} ${data.tables[t]?.length ?? 0}`);
  if (!force) {
    console.log('\nTekshiruv tugadi. Bazani almashtirish uchun oxiriga --force qo\'shing (hozirgi ma\'lumot o\'chadi!).');
    return;
  }

  const ds = new DataSource({
    type: 'postgres',
    host: process.env.DB_HOST ?? 'localhost',
    port: Number(process.env.DB_PORT ?? 5432),
    username: process.env.DB_USER ?? 'oshxona',
    password: process.env.DB_PASS ?? 'oshxona',
    database: process.env.DB_NAME ?? 'oshxona',
    entities: ENTITIES,
    synchronize: true, // bo'sh bazada jadvallarni yaratish uchun
  });
  await ds.initialize();
  try {
    await ds.transaction(async (m) => {
      // Eski backup'da yo'q jadvalga (masalan staff) tegmaymiz — ishchilar ro'yxati o'chib ketmasin
      const present = TABLES.filter((t) => data.tables[t]);
      await m.query(`TRUNCATE TABLE ${present.map((t) => `"${t}"`).join(', ')} RESTART IDENTITY CASCADE`);
      for (const t of present) {
        const rows = data.tables[t] ?? [];
        if (!rows.length) continue;
        const cols = Object.keys(rows[0]);
        for (let i = 0; i < rows.length; i += CHUNK) {
          const part = rows.slice(i, i + CHUNK);
          const params: unknown[] = [];
          const values = part.map((r) => {
            const ph = cols.map((c) => {
              const v = r[c];
              params.push(v !== null && typeof v === 'object' ? JSON.stringify(v) : v);
              return `$${params.length}`;
            });
            return `(${ph.join(', ')})`;
          });
          await m.query(`INSERT INTO "${t}" (${cols.map((c) => `"${c}"`).join(', ')}) VALUES ${values.join(', ')}`, params);
        }
        // Avto-raqam (id) keyingi qiymatini to'g'rilash
        if (cols.includes('id') && t !== 'orders') {
          await m.query(`SELECT setval(pg_get_serial_sequence('"${t}"', 'id'), (SELECT COALESCE(MAX(id), 1) FROM "${t}"))`);
        }
      }
    });
    console.log('\n✅ Baza tiklandi. Backend\'ni qayta ishga tushiring.');
  } finally {
    await ds.destroy();
  }
}

main().catch((e: unknown) => {
  console.error('❌', e instanceof Error ? e.message : e);
  process.exitCode = 1;
});
