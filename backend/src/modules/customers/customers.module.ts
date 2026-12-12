import {
  Body,
  Controller,
  Get,
  Injectable,
  Module,
  NotFoundException,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { InjectRepository, TypeOrmModule } from '@nestjs/typeorm';
import { Type } from 'class-transformer';
import { IsBoolean, IsIn, IsInt, IsOptional, IsString, Length, Max, Min } from 'class-validator';
import { DataSource, Repository } from 'typeorm';
import { TgUser } from '../../auth/telegram-auth';
import { Roles } from '../../auth/roles';
import { CurrentUser, TgAuthGuard } from '../../auth/tg-auth.guard';
import { formatSum } from '../../common/money';
import { escapeHtml, NotifyService, whoHtml } from '../../common/notify';
import { Customer, DebtPayment, Order } from '../../database/entities';

// ---------------------------------------------------------------- DTO
export class CustomerDto {
  @IsString() @Length(1, 80) name!: string;
  @IsOptional() @IsString() @Length(0, 20) phone?: string | null;
  @IsOptional() @IsString() @Length(0, 200) note?: string | null;
}

export class UpdateCustomerDto {
  @IsOptional() @IsString() @Length(1, 80) name?: string;
  @IsOptional() @IsString() @Length(0, 20) phone?: string | null;
  @IsOptional() @IsString() @Length(0, 200) note?: string | null;
  @IsOptional() @IsBoolean() archived?: boolean;
}

export class PaymentDto {
  @Type(() => Number) @IsInt() @Min(1) @Max(1_000_000_000) amount!: number;
  @IsIn(['cash', 'card']) method!: 'cash' | 'card';
  @IsOptional() @IsString() @Length(0, 200) note?: string;
}

export class CancelPaymentDto {
  @IsString() @Length(2, 200, { message: 'Bekor qilish sababini yozing' }) reason!: string;
}

export interface CustomerWithDebt extends Customer {
  debt: number;
  lastOrderAt: Date | null;
}

// ---------------------------------------------------------------- Service
@Injectable()
export class CustomersService {
  constructor(
    private ds: DataSource,
    @InjectRepository(Customer) private repo: Repository<Customer>,
    @InjectRepository(DebtPayment) private payments: Repository<DebtPayment>,
    @InjectRepository(Order) private orders: Repository<Order>,
    private notify: NotifyService,
  ) {}

  /** Qarz = bekor qilinmagan nasiya cheklari − bekor qilinmagan to'lovlar */
  async list(includeArchived = false): Promise<{ customers: CustomerWithDebt[]; totalDebt: number }> {
    const rows: (Customer & { debt: string; lastOrderAt: Date | null })[] = await this.ds.query(
      `SELECT c.*, COALESCE(o.s, 0) - COALESCE(p.s, 0) AS debt, o.last AS "lastOrderAt"
         FROM customers c
         LEFT JOIN (SELECT "customerId", SUM(total) s, MAX("createdAt") last FROM orders
                     WHERE "paymentType" = 'debt' AND NOT canceled GROUP BY 1) o ON o."customerId" = c.id
         LEFT JOIN (SELECT "customerId", SUM(amount) s FROM debt_payments WHERE NOT canceled GROUP BY 1) p ON p."customerId" = c.id
        WHERE $1 OR NOT c.archived
        ORDER BY debt DESC, c.name ASC`,
      [includeArchived],
    );
    const customers = rows.map((r) => ({ ...r, debt: Number(r.debt) }));
    return { customers, totalDebt: customers.reduce((s, c) => s + Math.max(0, c.debt), 0) };
  }

  async debtOf(id: number): Promise<number> {
    const [r] = await this.ds.query(
      `SELECT (SELECT COALESCE(SUM(total), 0) FROM orders WHERE "customerId" = $1 AND "paymentType" = 'debt' AND NOT canceled)
            - (SELECT COALESCE(SUM(amount), 0) FROM debt_payments WHERE "customerId" = $1 AND NOT canceled) AS debt`,
      [id],
    );
    return Number(r.debt);
  }

  async get(id: number) {
    const customer = await this.repo.findOneBy({ id });
    if (!customer) throw new NotFoundException('Mijoz topilmadi');
    const [orders, payments, debt] = await Promise.all([
      this.orders.find({ where: { customerId: id }, relations: { items: true }, order: { createdAt: 'DESC' }, take: 200 }),
      this.payments.find({ where: { customerId: id }, order: { paidAt: 'DESC' }, take: 200 }),
      this.debtOf(id),
    ]);
    const history = [
      ...orders.map((o) => ({
        kind: 'order' as const,
        id: o.id,
        at: o.createdAt,
        amount: o.total,
        canceled: o.canceled,
        cancelReason: o.cancelReason,
        text: o.items.map((i) => `${i.name}${Number(i.qty) !== 1 ? ` ×${Number(i.qty)}` : ''}`).join(', '),
      })),
      ...payments.map((p) => ({
        kind: 'payment' as const,
        id: String(p.id),
        at: p.paidAt,
        amount: p.amount,
        canceled: p.canceled,
        cancelReason: p.cancelReason,
        text: (p.method === 'cash' ? '💵 Naqd' : '💳 Karta') + (p.note ? ` · ${p.note}` : ''),
      })),
    ].sort((a, b) => b.at.getTime() - a.at.getTime());
    return { customer, debt, history };
  }

  async create(dto: CustomerDto) {
    return this.repo.save(this.repo.create({ name: dto.name.trim(), phone: dto.phone?.trim() || null, note: dto.note?.trim() || null }));
  }

  async update(id: number, dto: UpdateCustomerDto) {
    const c = await this.repo.findOneBy({ id });
    if (!c) throw new NotFoundException('Mijoz topilmadi');
    if (dto.name !== undefined) c.name = dto.name.trim();
    if (dto.phone !== undefined) c.phone = dto.phone?.trim() || null;
    if (dto.note !== undefined) c.note = dto.note?.trim() || null;
    if (dto.archived !== undefined) c.archived = dto.archived;
    return this.repo.save(c);
  }

  async pay(id: number, dto: PaymentDto, user: TgUser) {
    const c = await this.repo.findOneBy({ id });
    if (!c) throw new NotFoundException('Mijoz topilmadi');
    const p = await this.payments.save(
      this.payments.create({ customerId: id, amount: dto.amount, method: dto.method, note: dto.note?.trim() || null, createdBy: user.id }),
    );
    return { payment: p, debt: await this.debtOf(id) };
  }

  async cancelPayment(paymentId: number, reason: string, user: TgUser) {
    const p = await this.payments.findOne({ where: { id: paymentId }, relations: { customer: true } });
    if (!p) throw new NotFoundException("To'lov topilmadi");
    if (!p.canceled) {
      p.canceled = true;
      p.cancelReason = reason.trim();
      await this.payments.save(p);
      this.notify.owners(
        `⚠️ <b>Qarz to'lovi bekor qilindi</b>\n` +
          `📒 ${escapeHtml(p.customer.name)} · ${formatSum(p.amount)} so'm (${p.method === 'cash' ? 'naqd' : 'karta'})\n` +
          `👤 ${whoHtml(user)}\n📝 Sabab: <i>${escapeHtml(p.cancelReason ?? '')}</i>`,
        user.id,
      );
    }
    return { payment: p, debt: await this.debtOf(p.customerId) };
  }
}

// ---------------------------------------------------------------- Controller
@Controller('customers')
@UseGuards(TgAuthGuard)
export class CustomersController {
  constructor(private s: CustomersService) {}

  @Roles('kassir') @Get() list(@Query('archived') archived?: string) { return this.s.list(archived === 'true'); }
  @Roles('kassir') @Post() create(@Body() dto: CustomerDto) { return this.s.create(dto); }
  @Roles('kassir') @Get(':id') get(@Param('id', ParseIntPipe) id: number) { return this.s.get(id); }
  @Patch(':id') update(@Param('id', ParseIntPipe) id: number, @Body() dto: UpdateCustomerDto) { return this.s.update(id, dto); }
  @Roles('kassir') @Post(':id/payments') pay(@Param('id', ParseIntPipe) id: number, @Body() dto: PaymentDto, @CurrentUser() u: TgUser) {
    return this.s.pay(id, dto, u);
  }
  @Post('payments/:pid/cancel') cancelPayment(
    @Param('pid', ParseIntPipe) pid: number,
    @Body() dto: CancelPaymentDto,
    @CurrentUser() u: TgUser,
  ) {
    return this.s.cancelPayment(pid, dto.reason, u);
  }
}

@Module({
  imports: [TypeOrmModule.forFeature([Customer, DebtPayment, Order])],
  controllers: [CustomersController],
  providers: [CustomersService],
  exports: [CustomersService],
})
export class CustomersModule {}
