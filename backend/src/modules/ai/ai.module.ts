import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Module,
  Param,
  ParseIntPipe,
  Post,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Type } from 'class-transformer';
import { IsArray, IsBoolean, IsInt, IsOptional, IsString, Length, Min, ValidateNested } from 'class-validator';
import { TgUser } from '../../auth/telegram-auth';
import { Roles } from '../../auth/roles';
import { CurrentUser, TgAuthGuard } from '../../auth/tg-auth.guard';
import { MenuDraft, MenuItem } from '../../database/entities';
import { CategoriesModule } from '../categories/categories.module';
import { MenuModule } from '../menu/menu.module';
import { DraftsService, MenuParserService, SttService } from './ai.services';

export class ParseDto {
  @IsString() @Length(2, 3000) text!: string;
}

export class DraftItemDto {
  @IsString() @Length(1, 80) name!: string;
  @Type(() => Number) @IsInt() @Min(0) price!: number;
  @IsString() @Length(1, 64) categoryName!: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) halfPrice?: number | null;
  @IsOptional() @Type(() => Number) @IsInt() matchId?: number | null;
  @IsOptional() @IsBoolean() isToday?: boolean;
}

export class ApplyDto {
  @IsOptional() @IsArray() @ValidateNested({ each: true }) @Type(() => DraftItemDto) items?: DraftItemDto[];
  @IsOptional() @IsBoolean() replaceToday?: boolean;
}

@Controller('ai')
@UseGuards(TgAuthGuard)
@Roles('oshpaz')
export class AiController {
  constructor(private drafts: DraftsService, private stt: SttService) {}

  @Get('status')
  status() {
    const provider = MenuParserService.provider();
    return { stt: this.stt.enabled, llm: provider !== 'simple', provider };
  }

  /** Yozma matndan qoralama (WebApp ichidagi "AI bilan qo'shish") */
  @Post('parse')
  parse(@Body() dto: ParseDto, @CurrentUser() u: TgUser) {
    return this.drafts.createFromText(dto.text, u.id);
  }

  /** WebApp'da mikrofonni bosib turib yozilgan ovoz → matn → qoralama. Fayl saqlanmaydi. */
  @Post('voice')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 5 * 1024 * 1024 } }))
  async voice(@UploadedFile() file: Express.Multer.File | undefined, @CurrentUser() u: TgUser) {
    if (!file?.buffer?.length) throw new BadRequestException('Ovoz kelmadi');
    const text = await this.stt.transcribe(file.buffer, 'voice.wav');
    return this.drafts.createFromText(text, u.id);
  }

  @Get('drafts/:id') get(@Param('id', ParseIntPipe) id: number) { return this.drafts.get(id); }
  @Post('drafts/:id/apply') apply(@Param('id', ParseIntPipe) id: number, @Body() dto: ApplyDto) {
    return this.drafts.apply(id, dto.items, dto.replaceToday);
  }
  @Post('drafts/:id/cancel') cancel(@Param('id', ParseIntPipe) id: number) { return this.drafts.cancel(id); }
}

@Module({
  imports: [TypeOrmModule.forFeature([MenuDraft, MenuItem]), MenuModule, CategoriesModule],
  controllers: [AiController],
  providers: [SttService, MenuParserService, DraftsService],
  exports: [SttService, DraftsService],
})
export class AiModule {}
