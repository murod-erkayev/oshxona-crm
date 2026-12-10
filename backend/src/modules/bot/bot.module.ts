import { BadRequestException, Body, Controller, Module, Post, UseGuards } from '@nestjs/common';
import { IsDateString, IsIn, IsOptional } from 'class-validator';
import { TgUser } from '../../auth/telegram-auth';
import { CurrentUser, TgAuthGuard } from '../../auth/tg-auth.guard';
import { AiModule } from '../ai/ai.module';
import { BackupModule } from '../backup/backup.module';
import { CustomersModule } from '../customers/customers.module';
import { ExpensesModule } from '../expenses/expenses.module';
import { ReportsModule } from '../reports/reports.module';
import { BotService } from './bot.service';

export class SendReportDto {
  @IsOptional() @IsDateString() from?: string;
  @IsOptional() @IsDateString() to?: string;
  @IsOptional() @IsIn(['excel', 'text']) kind?: 'excel' | 'text';
}

/** WebApp ichidan "Excel'ni botga yuborish" — Telegram ichida fayl yuklash shundan ishonchli */
@Controller('bot')
@UseGuards(TgAuthGuard)
export class BotController {
  constructor(private bot: BotService) {}

  @Post('send-report')
  async send(@Body() dto: SendReportDto, @CurrentUser() u: TgUser) {
    try {
      if (dto.kind === 'text') await this.bot.sendReportText(u.id, dto.from, dto.to ?? dto.from);
      else await this.bot.sendExcel(u.id, dto.from, dto.to ?? dto.from);
      return { ok: true };
    } catch (e) {
      throw new BadRequestException((e as Error).message);
    }
  }
}

@Module({
  imports: [AiModule, ReportsModule, ExpensesModule, CustomersModule, BackupModule],
  controllers: [BotController],
  providers: [BotService],
})
export class BotModule {}
