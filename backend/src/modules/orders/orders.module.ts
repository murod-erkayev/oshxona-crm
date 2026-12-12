import {
  Body,
  Controller,
  Get,
  Injectable,
  Module,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { InjectRepository, TypeOrmModule } from '@nestjs/typeorm';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsDateString,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Max,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { Between, DataSource, In, IsNull, Not, Repository } from 'typeorm';
import { TgUser } from '../../auth/telegram-auth';
import { Roles } from '../../auth/roles';
import { CurrentUser, TgAuthGuard } from '../../auth/tg-auth.guard';
import { formatSum, lineTotal } from '../../common/money';
import { escapeHtml, NotifyService, whoHtml } from '../../common/notify';
import { dayRange, localTimeStr, todayStr } from '../../common/time';
import { Customer, MenuItem, Order, OrderItem } from '../../database/entities';
import { StaffService } from '../../auth/staff.service';

export const PAY_LABEL: Record<string, string> = { cash: '💵 naqd', card: '💳 karta', debt: '📒 nasiya' };

// ---------------------------------------------------------------- DTO
export class OrderItemDto {
  @IsOptional() @Type(() => Number) @IsInt() menuItemId?: number | null;
  @IsString() @Length(1, 80) name!: string;
  @Type(() => Number) @IsInt() @Min(0) price!: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) halfPrice?: number | null;
  @Type(() => Number) @IsNumber() @Min(0.5) @Max(999) qty!: number;
}

export class OrderDto {
  @IsUUID() id!: string;
  @IsIn(['cash', 'card', 'debt']) paymentType!: 'cash' | 'card' | 'debt';
  /** Nasiya bo'lsa majburiy */
  @ValidateIf((o: OrderDto) => o.paymentType === 'debt') @Type(() => Number) @IsInt() customerId?: number | null;
  @IsDateString() createdAt!: string;
  @IsOptional() @IsString() @Length(0, 200) note?: string;
  @IsArray() @ArrayMinSize(1) @ValidateNested({ each: true }) @Type(() => OrderItemDto) items!: OrderItemDto[];
}

export class CancelDto {
  @IsString() @Length(2, 200, { message: 'Bekor qilish sababini yozing (kamida 2 harf)' }) reason!: string;
}

export class SyncDto {
  @IsArray() @ArrayMaxSize(500) @ValidateNested({ each: true }) @Type(() => OrderDto) orders!: OrderDto[];
}

// ---------------------------------------------------------------- Service
@Injectable()
export class OrdersService {
  constructor(
    private ds: DataSource,
    @InjectRepository(Order) private repo: Repository<Order>,
    @InjectRepository(MenuItem) private menu: Repository<MenuItem>,
    private notify: NotifyService,
    private staff: StaffService,
  ) {}

  /**
   * Offline navbatdan kelgan cheklarni saqlash.
   * Idempotent: shu id bilan chek bor bo'lsa — qayta yozilmaydi.
   * Summalar serverda qayta hisoblanadi (client faqat narx nusxasini yuboradi).
   */
  async sync(dtos: OrderDto[], user: TgUser) {
    if (!dtos.length) return { saved: [], skipped: [] };
    const existing = await this.repo.find({ where: { id: In(dtos.map((d) => d.id)) }, select: ['id'] });
    const have = new Set(existing.map((e) => e.id));
    const saved: string[] = [];

    // Porsiya ogohlantirishi uchun: sotuvdan oldingi qoldiq
    const itemIds = [...new Set(dtos.flatMap((d) => d.items.map((i) => i.menuItemId)).filter((x): x is number => !!x))];
    const stockBefore = await this.stockOf(itemIds);

    // Mavjud bo'lmagan mijoz bilan kelgan nasiya chekini ham yo'qotmaymiz — izoh bilan saqlaymiz
    const customerIds = [...new Set(dtos.map((d) => d.customerId).filter((x): x is number => !!x))];
    const knownCustomers = new Set(
      customerIds.length ? (await this.ds.getRepository(Customer).findBy({ id: In(customerIds) })).map((c) => c.id) : [],
    );

    await this.ds.transaction(async (m) => {
      for (const d of dtos) {
        if (have.has(d.id)) continue;
        const items = d.items.map((i) =>
          m.create(OrderItem, {
            menuItemId: i.menuItemId ?? null,
            name: i.name,
            price: i.price,
            halfPrice: i.halfPrice ?? null,
            qty: Math.round(i.qty * 2) / 2, // faqat 0.5 qadam
            lineTotal: lineTotal(i.price, i.halfPrice, Math.round(i.qty * 2) / 2),
          }),
        );
        const order = m.create(Order, {
          id: d.id,
          paymentType: d.paymentType,
          createdAt: new Date(d.createdAt),
          note: d.note ?? null,
          createdBy: user.id,
          total: items.reduce((s, i) => s + i.lineTotal, 0),
          customerId: d.paymentType === 'debt' && d.customerId && knownCustomers.has(d.customerId) ? d.customerId : null,
          items,
        });
        if (d.paymentType === 'debt' && !order.customerId) order.note = `${order.note ?? ''} [mijoz topilmadi: ${d.customerId}]`.trim();
        await m.save(order);
        await this.adjustStock(m.getRepository(MenuItem), items, -1);
        saved.push(d.id);
      }
    });

    if (saved.length) this.stockAlerts(stockBefore, await this.stockOf(itemIds));
    return { saved, skipped: [...have] };
  }

  async cancel(id: string, reason: string, user: TgUser) {
    const o = await this.ds.transaction(async (m) => {
      const o = await m.findOne(Order, { where: { id }, relations: { items: true, customer: true } });
      if (!o) throw new NotFoundException('Chek topilmadi');
      if (o.canceled) return null;
      o.canceled = true;
      o.canceledAt = new Date();
      o.cancelReason = reason.trim();
      o.canceledBy = user.id;
      await m.save(o);
      await this.adjustStock(m.getRepository(MenuItem), o.items, +1);
      return o;
    });
    if (!o) return this.repo.findOne({ where: { id }, relations: { items: true, customer: true } });

    // Egasiga darhol xabar — pul yo'qolishining eng ko'p yo'li shu
    const mins = Math.round((o.canceledAt!.getTime() - o.createdAt.getTime()) / 60000);
    this.notify.owners(
      [
        `⚠️ <b>Chek bekor qilindi</b>`,
        `💰 ${formatSum(o.total)} so'm · ${PAY_LABEL[o.paymentType] ?? o.paymentType}${o.customer ? ` (${escapeHtml(o.customer.name)})` : ''}`,
        `🕐 Chek: ${todayStr(o.createdAt)} ${localTimeStr(o.createdAt)} · bekor: ${localTimeStr(o.canceledAt!)}${mins > 0 ? ` (${mins} daq. keyin)` : ''}`,
        `🍽 ${escapeHtml(o.items.map((i) => `${i.name} ×${Number(i.qty)}`).join(', '))}`,
        `👤 ${whoHtml(user)}`,
        `📝 Sabab: <i>${escapeHtml(o.cancelReason ?? '')}</i>`,
      ].join('\n'),
      user.id,
    );
    return o;
  }

  /** Kunlik cheklar ro'yxati (oxirgisi birinchi) */
  async list(date = todayStr()) {
    const [from, to] = dayRange(date);
    const rows = await this.repo.find({
      where: { createdAt: Between(from, to) },
      relations: { items: true, customer: true },
      order: { createdAt: 'DESC' },
    });
    return rows.map((o) => ({ ...o, createdByName: this.staff.nameOf(o.createdBy), canceledByName: this.staff.nameOf(o.canceledBy) }));
  }

  private async stockOf(ids: number[]): Promise<Map<number, MenuItem>> {
    if (!ids.length) return new Map();
    const rows = await this.menu.find({ where: { id: In(ids), stock: Not(IsNull()) } });
    return new Map(rows.map((r) => [r.id, r]));
  }

  /** Qoldiq LOW_STOCK dan pastga tushsa yoki tugasa — egasiga xabar */
  private stockAlerts(before: Map<number, MenuItem>, after: Map<number, MenuItem>) {
    const low = Number(process.env.LOW_STOCK ?? 10);
    for (const [id, a] of after) {
      const b = before.get(id)?.stock;
      if (b == null || a.stock == null) continue;
      if (b > 0 && a.stock <= 0) this.notify.owners(`⛔️ <b>${escapeHtml(a.name)}</b> tugadi!`);
      else if (b > low && a.stock <= low) this.notify.owners(`⚠️ <b>${escapeHtml(a.name)}</b>: ${a.stock} porsiya qoldi`);
    }
  }

  /** stock (tayyorlangan porsiya) belgilangan ovqatlarning qoldig'ini yangilash */
  private async adjustStock(repo: Repository<MenuItem>, items: OrderItem[], sign: 1 | -1) {
    for (const i of items) {
      if (!i.menuItemId) continue;
      await repo
        .createQueryBuilder()
        .update(MenuItem)
        .set({ stock: () => `GREATEST(0, stock + (${sign} * ${Number(i.qty)}))::int` })
        .where('id = :id AND stock IS NOT NULL', { id: i.menuItemId })
        .execute();
    }
  }
}

// ---------------------------------------------------------------- Controller
@Controller('orders')
@UseGuards(TgAuthGuard)
@Roles('kassir')
export class OrdersController {
  constructor(private s: OrdersService) {}

  @Post('sync') sync(@Body() dto: SyncDto, @CurrentUser() user: TgUser) { return this.s.sync(dto.orders, user); }
  @Get() list(@Query('date') date?: string) { return this.s.list(date); }
  /** Kassir ham qila oladi: sabab majburiy, kim qilgani yoziladi va adminlarga darhol xabar boradi */
  @Post(':id/cancel') cancel(@Param('id', ParseUUIDPipe) id: string, @Body() dto: CancelDto, @CurrentUser() u: TgUser) {
    return this.s.cancel(id, dto.reason, u);
  }
}

@Module({
  imports: [TypeOrmModule.forFeature([Order, OrderItem, MenuItem])],
  controllers: [OrdersController],
  providers: [OrdersService],
  exports: [OrdersService],
})
export class OrdersModule {}
