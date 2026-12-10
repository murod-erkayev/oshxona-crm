import 'dotenv/config';
import { randomUUID } from 'crypto';
import { DataSource } from 'typeorm';
import { lineTotal } from '../common/money';
import { dayRange, todayStr } from '../common/time';
import { Category, ENTITIES, MenuItem, Order, OrderItem, PaymentType } from './entities';
import { seedDefaultMenu } from './seed.service';

const DEMO_ORDER_COUNT = 1000;
const DEMO_DAYS = 30;
const DEMO_CASHIER_ID = 1000000000;

const dataSource = new DataSource({
  type: 'postgres',
  host: process.env.DB_HOST ?? 'localhost',
  port: Number(process.env.DB_PORT ?? 5432),
  username: process.env.DB_USER ?? 'oshxona',
  password: process.env.DB_PASS ?? 'oshxona',
  database: process.env.DB_NAME ?? 'oshxona',
  entities: ENTITIES,
  synchronize: process.env.DB_SYNC === 'true',
});

function randomInt(max: number): number {
  return Math.floor(Math.random() * max);
}

function orderTimestamp(dayOffset: number, now: Date): Date {
  const date = new Date(Date.UTC(
    Number(todayStr().slice(0, 4)),
    Number(todayStr().slice(5, 7)) - 1,
    Number(todayStr().slice(8, 10)) - dayOffset,
  ));
  const dateStr = date.toISOString().slice(0, 10);
  const dayStart = dayRange(dateStr)[0];
  const startMinute = 9 * 60;
  const endMinute = dayOffset === 0
    ? Math.max(startMinute + 1, Math.min(22 * 60, Math.floor((now.getTime() - dayStart.getTime()) / 60_000)))
    : 22 * 60;
  return new Date(dayStart.getTime() + (startMinute + randomInt(endMinute - startMinute)) * 60_000);
}

async function seedDemoData(): Promise<void> {
  await dataSource.initialize();
  try {
    const orderRepo = dataSource.getRepository(Order);
    const existingOrders = await orderRepo.count();
    if (existingOrders > 0) {
      throw new Error(`Bazada ${existingOrders} ta chek bor. Demo ma'lumotlar faqat bo'sh order jadvaliga qo'shiladi; mavjud ma'lumot o'zgartirilmadi.`);
    }

    if ((await dataSource.getRepository(Category).count()) === 0) {
      await seedDefaultMenu(dataSource);
    }
    const menuItems = await dataSource.getRepository(MenuItem).find({
      where: { archived: false },
      order: { id: 'ASC' },
    });
    if (!menuItems.length) {
      throw new Error('Faol menyu topilmadi. Avval backendni bir marta ishga tushirib, boshlang\'ich menyu yarating.');
    }

    const now = new Date();
    const canceledIds: string[] = [];
    const orders: Order[] = Array.from({ length: DEMO_ORDER_COUNT }, (_, index) => {
      const dayOffset = index < 40 ? 0 : 1 + ((index - 40) % (DEMO_DAYS - 1));
      const createdAt = orderTimestamp(dayOffset, now);
      const canceled = index % 29 === 0;
      const paymentType: PaymentType = index % 2 === 0 ? 'cash' : 'card';
      const itemCount = Math.min(menuItems.length, 1 + randomInt(4));
      const selected = new Set<number>();
      while (selected.size < itemCount) selected.add(randomInt(menuItems.length));

      const items = [...selected].map((menuIndex) => {
        const menuItem = menuItems[menuIndex];
        const qty = [0.5, 1, 1.5, 2][randomInt(4)];
        return dataSource.getRepository(OrderItem).create({
          menuItemId: menuItem.id,
          name: menuItem.name,
          price: menuItem.price,
          halfPrice: menuItem.halfPrice,
          qty,
          lineTotal: lineTotal(menuItem.price, menuItem.halfPrice, qty),
        });
      });
      const order = orderRepo.create({
        id: randomUUID(),
        paymentType,
        total: items.reduce((sum, item) => sum + item.lineTotal, 0),
        note: index % 17 === 0 ? 'Demo chek' : null,
        createdBy: DEMO_CASHIER_ID,
        createdAt,
        canceled,
        canceledAt: canceled ? new Date(Math.min(now.getTime(), createdAt.getTime() + 15 * 60_000)) : null,
        items,
      });
      if (canceled) canceledIds.push(order.id);
      return order;
    });

    await dataSource.transaction(async (manager) => {
      await manager.save(Order, orders, { chunk: 100 });
    });
    console.log(`Demo ma'lumotlar qo'shildi: ${orders.length} ta chek (${canceledIds.length} bekor qilingan), ${DEMO_DAYS} kun.`);
  } finally {
    await dataSource.destroy();
  }
}

seedDemoData().catch((error: unknown) => {
  console.error('Demo ma\'lumotlarini yaratib bo\'lmadi:', error);
  process.exitCode = 1;
});
