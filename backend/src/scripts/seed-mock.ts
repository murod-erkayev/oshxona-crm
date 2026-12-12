/**
 * Mock ma'lumotlar: kengaytirilgan menyu + oxirgi 30 kunga ~1000 ta chek.
 *
 *   npm run seed:mock            — cheklar bo'lsa ogohlantirib to'xtaydi
 *   npm run seed:mock -- --reset — avval orders/order_items ni tozalaydi
 *
 * createdBy = MOCK_TG_ID yoki ALLOWED_TG_IDS dagi birinchi ID.
 */
import 'dotenv/config';
import { randomUUID } from 'crypto';
import { DataSource, EntityManager } from 'typeorm';
import { lineTotal } from '../common/money';
import { dayRange, todayStr } from '../common/time';
import { Category, Customer, DebtPayment, ENTITIES, Expense, MenuItem, Order, OrderItem, PaymentType } from '../database/entities';
import { seedDefaultMenu } from '../database/seed.service';

const ORDER_COUNT = 1000;
const DAYS = 30;
const CANCELED_COUNT = 20; // ~2%

// [nom, narx, yarim porsiya narxi]
type Dish = [string, number, number | null];
const MENU: { name: string; icon: string; items: Dish[] }[] = [
  {
    name: 'Quyuq', icon: '🍛', items: [
      ['Osh', 35000, 20000], ["Lag'mon", 30000, 17000], ["Kavurma lag'mon", 33000, 18000],
      ['Qozon kabob', 38000, 21000], ['Manti', 30000, null], ['Norin', 32000, 18000], ['Dimlama', 32000, null],
    ],
  },
  {
    name: 'Suyuq', icon: '🍲', items: [
      ["Sho'rva", 30000, 17000], ['Mastava', 25000, 14000], ["Moshxo'rda", 25000, 14000],
      ['Chuchvara', 28000, 15000], ['Ugra osh', 25000, null],
    ],
  },
  {
    name: 'Ichimlik', icon: '🫖', items: [
      ["Ko'k choy", 3000, null], ['Qora choy', 3000, null], ['Limonli choy', 6000, null],
      ['Kompot', 5000, null], ['Suv 0.5', 4000, null], ['Ayron', 6000, null], ['Gazli suv 1L', 9000, null],
    ],
  },
  {
    name: 'Non / Somsa', icon: '🫓', items: [
      ['Non', 4000, null], ['Patir non', 6000, null], ['Somsa', 8000, null],
      ["Ko'k somsa", 7000, null], ['Qovoq somsa', 7000, null],
    ],
  },
  {
    name: "Qo'shimcha", icon: '➕', items: [
      ["Go'sht", 15000, null], ['Guruch', 10000, null], ['Salat', 8000, null],
      ['Achchiq-chuchuk', 8000, null], ['Qatiq', 5000, null], ['Tuxum', 3000, null],
    ],
  },
];
const TODAY_DISHES = ['Osh', "Lag'mon", "Sho'rva"];
const DEBT_SHARE = 0.03; // ~3% cheklar nasiya
const CUSTOMERS: [string, string | null][] = [
  ["Akmal aka (do'kon)", '+998901234567'], ['Zavod ishchilari', null], ['Rustam', '+998935554433'],
  ['Dilshod (taksi)', null], ['Ofis 3-qavat', '+998712001122'], ['Shahzod', null],
];
// [nom, min, max (ming so'm), necha kunda bir marta]
const EXPENSES: [string, number, number, number][] = [
  ["Go'sht", 350, 600, 1], ['Guruch', 100, 200, 1], ['Sabzavot', 80, 160, 1], ["Yog'", 60, 120, 2],
  ['Non (sotib olingan)', 40, 80, 1], ['Gaz', 40, 70, 3], ['Ish haqi', 1000, 1400, 7], ['Svet', 150, 250, 15],
];

// ------------------------------------------------------------------ yordamchilar
const rnd = Math.random;
const randInt = (min: number, max: number) => min + Math.floor(rnd() * (max - min + 1));
const pick = <T>(arr: T[]): T => arr[Math.floor(rnd() * arr.length)];
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

function lineQty(): number {
  const r = rnd();
  if (r < 0.15) return 1.5;
  if (r < 0.175) return 0.5;
  if (r < 0.2) return 2;
  return 1;
}

/** Toshkent vaqtidagi daqiqa (kun boshidan): 70% tushlik, 15% ertalab, 15% kechki */
function localMinute(): number {
  const r = rnd();
  if (r < 0.7) return randInt(11 * 60 + 30, 14 * 60 + 29);
  if (r < 0.85) return randInt(8 * 60, 10 * 60 + 59);
  return randInt(15 * 60, 17 * 60 + 59);
}

/** dayOffset kun oldingi Toshkent sanasi "YYYY-MM-DD" */
function dateStrAgo(dayOffset: number, now: Date): string {
  return todayStr(new Date(now.getTime() - dayOffset * 24 * 3600_000));
}

function createdAtFor(now: Date): Date {
  for (;;) {
    const day = dateStrAgo(randInt(0, DAYS - 1), now);
    const t = new Date(dayRange(day)[0].getTime() + localMinute() * 60_000 + randInt(0, 59) * 1000);
    if (t <= now) return t; // bugungi kun uchun kelajak vaqt bo'lmasin
  }
}

function parseArgs() {
  return { reset: process.argv.includes('--reset') };
}

function cashierId(): number {
  const raw = process.env.MOCK_TG_ID || (process.env.SUPER_ADMIN_IDS || process.env.ALLOWED_TG_IDS || '').split(',')[0];
  const id = Number(raw?.trim());
  if (!id) throw new Error("Telegram ID topilmadi: .env da SUPER_ADMIN_IDS yoki MOCK_TG_ID ni to'ldiring.");
  return id;
}

// ------------------------------------------------------------------ menyu
async function upsertMenu(m: EntityManager): Promise<MenuItem[]> {
  const catRepo = m.getRepository(Category);
  const itemRepo = m.getRepository(MenuItem);
  const allItems = await itemRepo.find();
  let created = 0;
  let updated = 0;

  for (const [ci, c] of MENU.entries()) {
    let cat = (await catRepo.find()).find((x) => norm(x.name) === norm(c.name));
    if (!cat) cat = await catRepo.save(catRepo.create({ name: c.name, icon: c.icon, sort: 100 + ci }));

    for (const [ii, [name, price, halfPrice]] of c.items.entries()) {
      const found = allItems.find((x) => norm(x.name) === norm(name));
      if (found) {
        Object.assign(found, { price, halfPrice, categoryId: cat.id, archived: false });
        await itemRepo.save(found);
        updated++;
      } else {
        allItems.push(await itemRepo.save(itemRepo.create({ name, price, halfPrice, categoryId: cat.id, sort: ii })));
        created++;
      }
    }
  }

  // Bugungi menyu: aynan 3 ta ovqat
  await itemRepo.update({ isToday: true }, { isToday: false });
  for (const name of TODAY_DISHES) {
    const it = allItems.find((x) => norm(x.name) === norm(name));
    if (it) await itemRepo.update(it.id, { isToday: true });
  }
  console.log(`🍽  Menyu: ${created} ta yangi, ${updated} ta yangilandi. Bugungi: ${TODAY_DISHES.join(', ')}`);
  return itemRepo.find({ where: { archived: false }, relations: { category: true } });
}

// ------------------------------------------------------------------ cheklar
function buildOrders(menu: MenuItem[], customers: Customer[], createdBy: number, now: Date): Order[] {
  const byCat = (re: RegExp) => menu.filter((i) => re.test(i.category.name.toLowerCase()));
  const mains = byCat(/quyuq|suyuq/);
  const teas = menu.filter((i) => /choy/i.test(i.name));
  const bread = menu.filter((i) => /^non$|patir/i.test(i.name));
  const extras = byCat(/qo.?shimcha|ichimlik|somsa/);
  if (!mains.length || !teas.length || !bread.length) throw new Error('Menyuda asosiy ovqat/non/choy topilmadi');

  const canceledIdx = new Set<number>();
  while (canceledIdx.size < CANCELED_COUNT) canceledIdx.add(randInt(0, ORDER_COUNT - 1));

  const line = (mi: MenuItem, qty = lineQty()) => {
    const o = new OrderItem();
    Object.assign(o, {
      menuItemId: mi.id, name: mi.name, price: mi.price, halfPrice: mi.halfPrice, qty,
      lineTotal: lineTotal(mi.price, mi.halfPrice, qty),
    });
    return o;
  };

  const orders: Order[] = [];
  for (let n = 0; n < ORDER_COUNT; n++) {
    let items: OrderItem[];
    const r = rnd();
    if (r < 0.05) {
      // Kalkulyatordan erkin summa
      const price = randInt(40, 70) * 1000;
      const o = new OrderItem();
      Object.assign(o, { menuItemId: null, name: 'Aralash', price, halfPrice: null, qty: 1, lineTotal: lineTotal(price, null, 1) });
      items = [o];
    } else if (r < 0.65) {
      // Klassika: ovqat + non + choy (+ ba'zan qo'shimcha)
      items = [line(pick(mains)), line(pick(bread)), line(pick(teas))];
      if (rnd() < 0.3) items.push(line(pick(extras)));
    } else {
      // Tasodifiy 1–4 xil ovqat
      const count = randInt(1, 4);
      const chosen = new Set<MenuItem>();
      chosen.add(pick(mains));
      while (chosen.size < count) chosen.add(pick(menu));
      items = [...chosen].map((mi) => line(mi));
    }

    const createdAt = createdAtFor(now);
    const canceled = canceledIdx.has(n);
    const pr = rnd();
    const paymentType: PaymentType = pr < DEBT_SHARE ? 'debt' : pr < DEBT_SHARE + 0.6 * (1 - DEBT_SHARE) ? 'cash' : 'card';
    const order = new Order();
    Object.assign(order, {
      id: randomUUID(),
      paymentType,
      customerId: paymentType === 'debt' ? pick(customers).id : null,
      total: items.reduce((s, i) => s + i.lineTotal, 0),
      note: null,
      createdBy,
      createdAt,
      canceled,
      canceledAt: canceled ? new Date(Math.min(now.getTime(), createdAt.getTime() + randInt(1, 10) * 60_000)) : null,
      cancelReason: canceled ? pick(['Xato kiritildi', 'Ikki marta urildi', 'Mijoz qaytardi', "To'lov turi xato"]) : null,
      canceledBy: canceled ? createdBy : null,
      items,
    });
    orders.push(order);
  }
  return orders;
}

/** Har bir qarzdor qarzining ~40–80% ini 1–3 marta qaytargan */
function buildPayments(orders: Order[], createdBy: number, now: Date): DebtPayment[] {
  const byCustomer = new Map<number, Order[]>();
  for (const o of orders) if (o.customerId && !o.canceled) byCustomer.set(o.customerId, [...(byCustomer.get(o.customerId) ?? []), o]);
  const out: DebtPayment[] = [];
  for (const [customerId, list] of byCustomer) {
    const debt = list.reduce((s, o) => s + o.total, 0);
    let left = Math.round((debt * (0.4 + rnd() * 0.4)) / 1000) * 1000;
    const first = Math.min(...list.map((o) => o.createdAt.getTime()));
    for (let k = randInt(1, 3); k > 0 && left > 0; k--) {
      const amount = k === 1 ? left : Math.round(left / 2 / 1000) * 1000;
      left -= amount;
      const p = new DebtPayment();
      Object.assign(p, {
        customerId, amount, createdBy, canceled: false, note: null, cancelReason: null,
        method: rnd() < 0.75 ? 'cash' : 'card',
        paidAt: new Date(first + rnd() * (now.getTime() - first)),
      });
      out.push(p);
    }
  }
  return out;
}

function buildExpenses(createdBy: number, now: Date): Expense[] {
  const out: Expense[] = [];
  for (let day = DAYS - 1; day >= 0; day--) {
    const date = dateStrAgo(day, now);
    for (const [name, min, max, every] of EXPENSES) {
      if (day % every !== 0) continue;
      const spentAt = new Date(dayRange(date)[0].getTime() + randInt(7 * 60, 9 * 60) * 60_000);
      if (spentAt > now) continue;
      const e = new Expense();
      Object.assign(e, { name, amount: randInt(min, max) * 1000, spentAt, createdBy, batch: null });
      out.push(e);
    }
  }
  return out;
}

// ------------------------------------------------------------------ main
async function main() {
  const { reset } = parseArgs();
  const createdBy = cashierId();
  const ds = new DataSource({
    type: 'postgres',
    host: process.env.DB_HOST ?? 'localhost',
    port: Number(process.env.DB_PORT ?? 5432),
    username: process.env.DB_USER ?? 'oshxona',
    password: process.env.DB_PASS ?? 'oshxona',
    database: process.env.DB_NAME ?? 'oshxona',
    entities: ENTITIES,
    synchronize: process.env.DB_SYNC === 'true',
  });
  await ds.initialize();

  try {
    const existing = await ds.getRepository(Order).count();
    if (existing > 0 && !reset) {
      console.warn(`⚠️  Bazada allaqachon ${existing} ta chek bor — dublikat bo'lmasligi uchun to'xtatildi.`);
      console.warn('   Qayta yaratish uchun: npm run seed:mock -- --reset  (cheklar, nasiya mijozlari/to\'lovlari va xarajatlar TO\'LIQ tozalanadi)');
      process.exitCode = 2;
      return;
    }

    if ((await ds.getRepository(Category).count()) === 0) await seedDefaultMenu(ds);
    const now = new Date();
    await ds.transaction(async (m) => {
      if (reset) {
        await m.query('TRUNCATE TABLE order_items, orders, debt_payments, expenses, customers RESTART IDENTITY');
        console.log(`🧹 ${existing} ta chek, nasiya va xarajatlar o'chirildi (--reset)`);
      }
      const menu = await upsertMenu(m);
      const customers = await m.getRepository(Customer).save(CUSTOMERS.map(([name, phone]) => m.create(Customer, { name, phone })));
      const orders = buildOrders(menu, customers, createdBy, now);
      await m.save(Order, orders, { chunk: 100 });
      const payments = buildPayments(orders, createdBy, now);
      await m.save(DebtPayment, payments);
      const expenses = buildExpenses(createdBy, now);
      await m.save(Expense, expenses, { chunk: 100 });

      const active = orders.filter((o) => !o.canceled);
      const sum = (pt: PaymentType) => active.filter((o) => o.paymentType === pt).reduce((s, o) => s + o.total, 0);
      const lines = orders.flatMap((o) => o.items);
      console.log(`🧾 ${orders.length} ta chek yaratildi (${orders.length - active.length} bekor), ${lines.length} qator`);
      console.log(`   Davr: ${dateStrAgo(DAYS - 1, now)} — ${todayStr(now)}`);
      const exp = expenses.reduce((s, e) => s + e.amount, 0);
      const total = sum('cash') + sum('card') + sum('debt');
      console.log(`   Savdo: ${total}  naqd: ${sum('cash')}  karta: ${sum('card')}  nasiya: ${sum('debt')}`);
      console.log(`   Xarajat: ${exp} (${expenses.length} ta)  foyda: ${total - exp}`);
      console.log(`   Nasiya: ${customers.length} mijoz, ${payments.length} ta qaytarish (${payments.reduce((s, p) => s + p.amount, 0)})`);
      console.log(`   qty=1.5: ${lines.filter((l) => l.qty === 1.5).length}, Aralash: ${lines.filter((l) => !l.menuItemId).length}`);
    });
  } finally {
    await ds.destroy();
  }
}

main().catch((e: unknown) => {
  console.error('❌ Mock data yaratilmadi:', e instanceof Error ? e.message : e);
  process.exitCode = 1;
});
