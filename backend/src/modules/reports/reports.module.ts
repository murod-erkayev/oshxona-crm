import { Controller, Get, Injectable, Module, Query, UseGuards } from '@nestjs/common';
import { InjectRepository, TypeOrmModule } from '@nestjs/typeorm';
import ExcelJS from 'exceljs';
import { Between, IsNull, Not, Repository } from 'typeorm';
import { TgAuthGuard } from '../../auth/tg-auth.guard';
import { formatSum } from '../../common/money';
import { escapeHtml } from '../../common/notify';
import { localHour, localTimeStr, rangeOf, todayStr } from '../../common/time';
import { DebtPayment, Expense, MenuItem, Order } from '../../database/entities';
import { ExpensesModule, ExpensesService } from '../expenses/expenses.module';
import { StaffService } from '../../auth/staff.service';

const WEEKDAYS = ['yakshanba', 'dushanba', 'seshanba', 'chorshanba', 'payshanba', 'juma', 'shanba'];
const PAY_NAME: Record<string, string> = { cash: 'Naqd', card: 'Karta', debt: 'Nasiya' };

export interface Summary {
  from: string;
  to: string;
  /** Savdo: naqd + karta + nasiya */
  total: number;
  cash: number;
  card: number;
  debt: number;
  ordersCount: number;
  canceledCount: number;
  canceledSum: number;
  /** Kim nechta chekni bekor qilgan */
  canceledBy: { name: string; count: number; sum: number }[];
  avgCheck: number;
  /** Davrda qaytarilgan qarzlar (kassaga tushgan pul) */
  debtPaid: { cash: number; card: number };
  expenses: number;
  /** Savdo − xarajat */
  profit: number;
  expenseItems: { name: string; amount: number }[];
  /** Oldingi davr bilan taqqoslash (bir kun bo'lsa — o'tgan haftaning shu kuni) */
  prev: { from: string; to: string; total: number; label: string; changePct: number | null };
  /** Porsiyasi belgilangan ovqatlarning hozirgi qoldig'i */
  stock: { name: string; stock: number }[];
  items: { name: string; qty: number; sum: number }[];
  byHour: { hour: number; sum: number; count: number }[];
  byDay: { date: string; sum: number; count: number }[];
}

const addDays = (d: string, n: number) => new Date(new Date(`${d}T00:00:00Z`).getTime() + n * 86400000).toISOString().slice(0, 10);
const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000) + 1;

@Injectable()
export class ReportsService {
  constructor(
    @InjectRepository(Order) private orders: Repository<Order>,
    @InjectRepository(DebtPayment) private payments: Repository<DebtPayment>,
    @InjectRepository(MenuItem) private menu: Repository<MenuItem>,
    private expensesSvc: ExpensesService,
    private staff: StaffService,
  ) {}

  private load(from: string, to: string) {
    const [a, b] = rangeOf(from, to);
    return this.orders.find({
      where: { createdAt: Between(a, b) },
      relations: { items: true, customer: true },
      order: { createdAt: 'ASC' },
    });
  }

  private async salesTotal(from: string, to: string): Promise<number> {
    const [a, b] = rangeOf(from, to);
    const r = await this.orders
      .createQueryBuilder('o')
      .select('COALESCE(SUM(o.total), 0)', 's')
      .where('o.createdAt >= :a AND o.createdAt < :b AND NOT o.canceled', { a, b })
      .getRawOne<{ s: string }>();
    return Number(r?.s ?? 0);
  }

  private prevRange(from: string, to: string): { from: string; to: string; label: string } {
    if (from === to) {
      const p = addDays(from, -7);
      return { from: p, to: p, label: `o'tgan ${WEEKDAYS[new Date(`${p}T00:00:00Z`).getUTCDay()]}` };
    }
    const n = daysBetween(from, to);
    return { from: addDays(from, -n), to: addDays(from, -1), label: `oldingi ${n} kun` };
  }

  async summary(from = todayStr(), to = from): Promise<Summary> {
    const [a, b] = rangeOf(from, to);
    const pr = this.prevRange(from, to);
    const [all, paid, expenseList, prevTotal, stockItems] = await Promise.all([
      this.load(from, to),
      this.payments.find({ where: { paidAt: Between(a, b), canceled: false } }),
      this.expensesSvc.list(from, to),
      this.salesTotal(pr.from, pr.to),
      this.menu.find({ where: { stock: Not(IsNull()), archived: false }, order: { stock: 'ASC' } }),
    ]);
    const active = all.filter((o) => !o.canceled);
    const canceled = all.filter((o) => o.canceled);

    const items = new Map<string, { name: string; qty: number; sum: number }>();
    const hours = new Map<number, { hour: number; sum: number; count: number }>();
    const days = new Map<string, { date: string; sum: number; count: number }>();
    const byPay = { cash: 0, card: 0, debt: 0 };

    for (const o of active) {
      byPay[o.paymentType] = (byPay[o.paymentType] ?? 0) + o.total;

      for (const i of o.items) {
        const row = items.get(i.name) ?? { name: i.name, qty: 0, sum: 0 };
        row.qty += Number(i.qty);
        row.sum += i.lineTotal;
        items.set(i.name, row);
      }

      const h = localHour(o.createdAt);
      const hr = hours.get(h) ?? { hour: h, sum: 0, count: 0 };
      hr.sum += o.total;
      hr.count++;
      hours.set(h, hr);

      const d = todayStr(o.createdAt);
      const dr = days.get(d) ?? { date: d, sum: 0, count: 0 };
      dr.sum += o.total;
      dr.count++;
      days.set(d, dr);
    }

    const who = new Map<string, { name: string; count: number; sum: number }>();
    for (const o of canceled) {
      const name = this.staff.nameOf(o.canceledBy) ?? "noma'lum";
      const w = who.get(name) ?? { name, count: 0, sum: 0 };
      w.count++;
      w.sum += o.total;
      who.set(name, w);
    }

    const expenseItems = new Map<string, { name: string; amount: number }>();
    for (const e of expenseList.items) {
      const row = expenseItems.get(e.name.toLowerCase()) ?? { name: e.name, amount: 0 };
      row.amount += e.amount;
      expenseItems.set(e.name.toLowerCase(), row);
    }

    const total = byPay.cash + byPay.card + byPay.debt;
    return {
      from,
      to,
      total,
      cash: byPay.cash,
      card: byPay.card,
      debt: byPay.debt,
      ordersCount: active.length,
      canceledCount: canceled.length,
      canceledSum: canceled.reduce((s, o) => s + o.total, 0),
      canceledBy: [...who.values()].sort((x, y) => y.sum - x.sum),
      avgCheck: active.length ? Math.round(total / active.length) : 0,
      debtPaid: {
        cash: paid.filter((p) => p.method === 'cash').reduce((s, p) => s + p.amount, 0),
        card: paid.filter((p) => p.method === 'card').reduce((s, p) => s + p.amount, 0),
      },
      expenses: expenseList.total,
      profit: total - expenseList.total,
      expenseItems: [...expenseItems.values()].sort((x, y) => y.amount - x.amount),
      prev: { ...pr, total: prevTotal, changePct: prevTotal ? Math.round(((total - prevTotal) / prevTotal) * 100) : null },
      stock: stockItems.map((m) => ({ name: m.name, stock: m.stock! })),
      items: [...items.values()].sort((x, y) => y.sum - x.sum),
      byHour: [...hours.values()].sort((x, y) => x.hour - y.hour),
      byDay: [...days.values()].sort((x, y) => x.date.localeCompare(y.date)),
    };
  }

  /** Telegram'ga yuborish uchun matn */
  async summaryText(from = todayStr(), to = from): Promise<string> {
    const s = await this.summary(from, to);
    const period = from === to ? from : `${from} — ${to}`;
    const change =
      s.prev.changePct === null ? '' : `  (${s.prev.changePct >= 0 ? '📈 +' : '📉 '}${s.prev.changePct}% — ${s.prev.label}ga nisbatan)`;
    const lines = [
      `📊 <b>Hisobot: ${period}</b>`,
      ``,
      `💰 Savdo: <b>${formatSum(s.total)}</b> so'm${change}`,
      `💵 Naqd: ${formatSum(s.cash)}`,
      `💳 Karta: ${formatSum(s.card)}`,
    ];
    if (s.debt) lines.push(`📒 Nasiya: ${formatSum(s.debt)}`);
    if (s.debtPaid.cash + s.debtPaid.card) {
      lines.push(`📥 Qarz qaytarildi: ${formatSum(s.debtPaid.cash + s.debtPaid.card)} (naqd ${formatSum(s.debtPaid.cash)})`);
    }
    lines.push(`🧾 Cheklar: ${s.ordersCount}  (o'rtacha ${formatSum(s.avgCheck)})`);
    if (s.expenses) {
      lines.push(``, `💸 Xarajat: ${formatSum(s.expenses)}`, `${s.profit >= 0 ? '🟢' : '🔴'} <b>Foyda: ${formatSum(s.profit)}</b> so'm`);
    }
    if (s.canceledCount) {
      lines.push(``, `↩️ Bekor qilingan: <b>${s.canceledCount} ta — ${formatSum(s.canceledSum)}</b> so'm`);
      for (const w of s.canceledBy.slice(0, 5)) lines.push(`   👤 ${escapeHtml(w.name)}: ${w.count} ta — ${formatSum(w.sum)}`);
    }
    if (from === to && from === todayStr() && s.stock.length) {
      lines.push(``, `📦 Qoldiq: ${s.stock.map((x) => `${escapeHtml(x.name)} ${x.stock}`).join(', ')}`);
    }
    if (s.items.length) {
      lines.push('', '<b>Sotilgan ovqatlar:</b>');
      for (const i of s.items.slice(0, 25)) {
        lines.push(`• ${escapeHtml(i.name)} — ${i.qty % 1 ? i.qty.toFixed(1) : i.qty} ta — ${formatSum(i.sum)}`);
      }
    }
    return lines.join('\n');
  }

  async excel(from = todayStr(), to = from): Promise<Buffer> {
    const s = await this.summary(from, to);
    const all = await this.load(from, to);
    const orders = all.filter((o) => !o.canceled);
    const expenses = (await this.expensesSvc.list(from, to)).items;
    const wb = new ExcelJS.Workbook();

    const sum = wb.addWorksheet('Umumiy');
    sum.columns = [{ width: 28 }, { width: 18 }];
    sum.addRows([
      ['Davr', from === to ? from : `${from} — ${to}`],
      ['Savdo (jami)', s.total],
      ['Naqd', s.cash],
      ['Karta', s.card],
      ['Nasiya', s.debt],
      ['Xarajat', s.expenses],
      ['Foyda', s.profit],
      ['Qarz qaytarildi (naqd)', s.debtPaid.cash],
      ['Qarz qaytarildi (karta)', s.debtPaid.card],
      ['Cheklar soni', s.ordersCount],
      ["O'rtacha chek", s.avgCheck],
      ['Bekor qilingan (soni)', s.canceledCount],
      ['Bekor qilingan (summa)', s.canceledSum],
      [`Taqqoslash: ${s.prev.label}`, s.prev.total],
    ]);
    sum.getColumn(1).font = { bold: true };

    const it = wb.addWorksheet('Ovqatlar');
    it.columns = [
      { header: 'Ovqat', key: 'name', width: 30 },
      { header: 'Soni (porsiya)', key: 'qty', width: 16 },
      { header: 'Summa', key: 'sum', width: 16 },
    ];
    it.addRows(s.items);
    it.getRow(1).font = { bold: true };

    if (s.byDay.length > 1) {
      const dd = wb.addWorksheet('Kunlar');
      dd.columns = [
        { header: 'Sana', key: 'date', width: 14 },
        { header: 'Cheklar', key: 'count', width: 10 },
        { header: 'Summa', key: 'sum', width: 16 },
      ];
      dd.addRows(s.byDay);
      dd.getRow(1).font = { bold: true };
    }

    const ch = wb.addWorksheet('Cheklar');
    ch.columns = [
      { header: 'Sana', key: 'date', width: 12 },
      { header: 'Vaqt', key: 'time', width: 8 },
      { header: "To'lov", key: 'pay', width: 22 },
      { header: 'Tarkibi', key: 'items', width: 60 },
      { header: 'Summa', key: 'total', width: 14 },
    ];
    for (const o of orders) {
      ch.addRow({
        date: todayStr(o.createdAt),
        time: localTimeStr(o.createdAt),
        pay: PAY_NAME[o.paymentType] + (o.customer ? ` (${o.customer.name})` : ''),
        items: o.items.map((i) => `${i.name} x${Number(i.qty)}`).join(', '),
        total: o.total,
      });
    }
    ch.getRow(1).font = { bold: true };

    if (expenses.length) {
      const ex = wb.addWorksheet('Xarajatlar');
      ex.columns = [
        { header: 'Sana', key: 'date', width: 12 },
        { header: 'Vaqt', key: 'time', width: 8 },
        { header: 'Nima', key: 'name', width: 30 },
        { header: 'Summa', key: 'amount', width: 14 },
      ];
      for (const e of [...expenses].reverse()) {
        ex.addRow({ date: todayStr(e.spentAt), time: localTimeStr(e.spentAt), name: e.name, amount: e.amount });
      }
      ex.getRow(1).font = { bold: true };
    }

    const canceled = all.filter((o) => o.canceled);
    if (canceled.length) {
      const cc = wb.addWorksheet('Bekor qilinganlar');
      cc.columns = [
        { header: 'Sana', key: 'date', width: 12 },
        { header: 'Chek vaqti', key: 'time', width: 10 },
        { header: 'Bekor vaqti', key: 'ctime', width: 11 },
        { header: "To'lov", key: 'pay', width: 10 },
        { header: 'Tarkibi', key: 'items', width: 44 },
        { header: 'Summa', key: 'total', width: 14 },
        { header: 'Sabab', key: 'reason', width: 30 },
        { header: 'Kim bekor qilgan', key: 'by', width: 24 },
      ];
      for (const o of canceled) {
        cc.addRow({
          date: todayStr(o.createdAt),
          time: localTimeStr(o.createdAt),
          ctime: o.canceledAt ? localTimeStr(o.canceledAt) : '',
          pay: PAY_NAME[o.paymentType],
          items: o.items.map((i) => `${i.name} x${Number(i.qty)}`).join(', '),
          total: o.total,
          reason: o.cancelReason ?? '',
          by: this.staff.nameOf(o.canceledBy) ?? '',
        });
      }
      cc.getRow(1).font = { bold: true };
    }

    for (const ws of wb.worksheets) {
      ws.eachRow((row) => row.eachCell((c) => { if (typeof c.value === 'number') c.numFmt = '#,##0'; }));
    }
    return Buffer.from(await wb.xlsx.writeBuffer());
  }
}

@Controller('reports')
@UseGuards(TgAuthGuard)
export class ReportsController {
  constructor(private s: ReportsService) {}

  @Get('summary')
  summary(@Query('from') from?: string, @Query('to') to?: string) {
    return this.s.summary(from || todayStr(), to || from || todayStr());
  }
}

@Module({
  imports: [TypeOrmModule.forFeature([Order, DebtPayment, MenuItem, Expense]), ExpensesModule],
  controllers: [ReportsController],
  providers: [ReportsService],
  exports: [ReportsService],
})
export class ReportsModule {}
