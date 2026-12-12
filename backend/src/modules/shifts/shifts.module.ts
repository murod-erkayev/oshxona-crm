import { Body, Controller, Get, Injectable, Module, Post, UseGuards } from '@nestjs/common';
import { InjectRepository, TypeOrmModule } from '@nestjs/typeorm';
import { Type } from 'class-transformer';
import { IsInt, Min } from 'class-validator';
import { In, MoreThanOrEqual, Repository } from 'typeorm';
import { TgUser } from '../../auth/telegram-auth';
import { Roles } from '../../auth/roles';
import { CurrentUser, TgAuthGuard } from '../../auth/tg-auth.guard';
import { dayRange, todayStr } from '../../common/time';
import { DebtPayment, Order, Shift } from '../../database/entities';

export class CloseShiftDto {
  @Type(() => Number) @IsInt() @Min(0) countedCash!: number;
}

/**
 * Smena = oxirgi yopilgan smenadan (yoki bugun 00:00 dan) hozirgacha.
 * Yopishda kassir kassadagi naqd pulni sanab kiritadi, tizim farqni ko'rsatadi.
 */
@Injectable()
export class ShiftsService {
  constructor(
    @InjectRepository(Shift) private shifts: Repository<Shift>,
    @InjectRepository(Order) private orders: Repository<Order>,
    @InjectRepository(DebtPayment) private payments: Repository<DebtPayment>,
  ) {}

  private async openedAt(): Promise<Date> {
    const last = await this.shifts.findOne({ where: {}, order: { closedAt: 'DESC' } });
    const dayStart = dayRange(todayStr())[0];
    return last && last.closedAt > dayStart ? last.closedAt : dayStart;
  }

  async current() {
    const openedAt = await this.openedAt();
    const [list, paid] = await Promise.all([
      this.orders.find({ where: { createdAt: MoreThanOrEqual(openedAt), canceled: false, paymentType: In(['cash', 'card', 'debt']) } }),
      this.payments.find({ where: { paidAt: MoreThanOrEqual(openedAt), canceled: false } }),
    ]);
    const sumOf = (pt: string) => list.filter((o) => o.paymentType === pt).reduce((s, o) => s + o.total, 0);
    // Kassadagi naqd = naqd savdo + naqd qaytarilgan qarzlar. Nasiya cheklari kassaga pul olib kelmaydi.
    const debtCash = paid.filter((p) => p.method === 'cash').reduce((s, p) => s + p.amount, 0);
    const debtCard = paid.filter((p) => p.method === 'card').reduce((s, p) => s + p.amount, 0);
    return {
      openedAt,
      expectedCash: sumOf('cash') + debtCash,
      cardTotal: sumOf('card') + debtCard,
      debtSales: sumOf('debt'),
      debtCash,
      ordersCount: list.length,
    };
  }

  async close(countedCash: number, user: TgUser) {
    const cur = await this.current();
    const shift = await this.shifts.save(
      this.shifts.create({
        openedAt: cur.openedAt,
        closedAt: new Date(),
        expectedCash: cur.expectedCash,
        countedCash,
        cardTotal: cur.cardTotal,
        ordersCount: cur.ordersCount,
        closedBy: user.id,
      }),
    );
    return { ...shift, diff: countedCash - cur.expectedCash };
  }

  history() {
    return this.shifts.find({ order: { closedAt: 'DESC' }, take: 30 });
  }
}

@Controller('shifts')
@UseGuards(TgAuthGuard)
@Roles('kassir')
export class ShiftsController {
  constructor(private s: ShiftsService) {}

  @Get('current') current() { return this.s.current(); }
  @Get() history() { return this.s.history(); }
  @Post('close') close(@Body() dto: CloseShiftDto, @CurrentUser() u: TgUser) { return this.s.close(dto.countedCash, u); }
}

@Module({
  imports: [TypeOrmModule.forFeature([Shift, Order, DebtPayment])],
  controllers: [ShiftsController],
  providers: [ShiftsService],
  exports: [ShiftsService],
})
export class ShiftsModule {}
