import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Injectable,
  Module,
  Param,
  ParseIntPipe,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { InjectRepository, TypeOrmModule } from '@nestjs/typeorm';
import { Type } from 'class-transformer';
import { IsDateString, IsInt, IsOptional, IsString, Length, Max, Min } from 'class-validator';
import { randomUUID } from 'crypto';
import { Between, Repository } from 'typeorm';
import { TgUser } from '../../auth/telegram-auth';
import { CurrentUser, TgAuthGuard } from '../../auth/tg-auth.guard';
import { parseAmountList } from '../../common/amount';
import { rangeOf, todayStr } from '../../common/time';
import { Expense } from '../../database/entities';

export class ExpenseDto {
  @IsString() @Length(1, 80) name!: string;
  @Type(() => Number) @IsInt() @Min(1) @Max(1_000_000_000) amount!: number;
  @IsOptional() @IsDateString() spentAt?: string;
}

export class ExpenseTextDto {
  @IsString() @Length(2, 2000) text!: string;
  @IsOptional() @IsDateString() spentAt?: string;
}

@Injectable()
export class ExpensesService {
  constructor(@InjectRepository(Expense) private repo: Repository<Expense>) {}

  async list(from = todayStr(), to = from) {
    const [a, b] = rangeOf(from, to);
    const items = await this.repo.find({ where: { spentAt: Between(a, b) }, order: { spentAt: 'DESC', id: 'DESC' } });
    return { from, to, total: items.reduce((s, e) => s + e.amount, 0), items };
  }

  async total(from: string, to: string): Promise<number> {
    const [a, b] = rangeOf(from, to);
    const r = await this.repo
      .createQueryBuilder('e')
      .select('COALESCE(SUM(e.amount), 0)', 's')
      .where('e.spentAt >= :a AND e.spentAt < :b', { a, b })
      .getRawOne<{ s: string }>();
    return Number(r?.s ?? 0);
  }

  async create(dto: ExpenseDto, user: TgUser) {
    return this.repo.save(
      this.repo.create({
        name: dto.name.trim(),
        amount: dto.amount,
        spentAt: dto.spentAt ? new Date(dto.spentAt) : new Date(),
        createdBy: user.id,
      }),
    );
  }

  /** "Go'sht 1.2 mln, guruch 300 ming" — darhol saqlanadi, "↩ Bekor qilish" batch bo'yicha o'chiradi */
  async createFromText(text: string, userId: number, spentAt?: string) {
    const parsed = parseAmountList(text);
    if (!parsed.length) throw new BadRequestException('Xarajat topilmadi. Masalan: "Go\'sht 1.2 mln, guruch 300 ming, gaz 50000"');
    const batch = randomUUID();
    const at = spentAt ? new Date(spentAt) : new Date();
    const items = await this.repo.save(parsed.map((p) => this.repo.create({ ...p, spentAt: at, batch, createdBy: userId })));
    return { batch, total: items.reduce((s, e) => s + e.amount, 0), items };
  }

  async remove(id: number) {
    await this.repo.delete(id);
    return { ok: true };
  }

  async removeBatch(batch: string) {
    const r = await this.repo.delete({ batch });
    return { deleted: r.affected ?? 0 };
  }
}

@Controller('expenses')
@UseGuards(TgAuthGuard)
export class ExpensesController {
  constructor(private s: ExpensesService) {}

  @Get() list(@Query('from') from?: string, @Query('to') to?: string) {
    return this.s.list(from || todayStr(), to || from || todayStr());
  }
  @Post() create(@Body() dto: ExpenseDto, @CurrentUser() u: TgUser) { return this.s.create(dto, u); }
  @Post('text') text(@Body() dto: ExpenseTextDto, @CurrentUser() u: TgUser) { return this.s.createFromText(dto.text, u.id, dto.spentAt); }
  @Delete(':id') remove(@Param('id', ParseIntPipe) id: number) { return this.s.remove(id); }
}

@Module({
  imports: [TypeOrmModule.forFeature([Expense])],
  controllers: [ExpensesController],
  providers: [ExpensesService],
  exports: [ExpensesService],
})
export class ExpensesModule {}
