import {
  Body,
  Controller,
  Delete,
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
import { IsArray, IsBoolean, IsInt, IsOptional, IsString, Length, Max, Min } from 'class-validator';
import { In, Repository } from 'typeorm';
import { Roles } from '../../auth/roles';
import { TgAuthGuard } from '../../auth/tg-auth.guard';
import { Category, MenuItem } from '../../database/entities';

// ---------------------------------------------------------------- DTO
export class MenuItemDto {
  @IsString() @Length(1, 80) name!: string;
  @Type(() => Number) @IsInt() @Min(0) @Max(100_000_000) price!: number;
  @Type(() => Number) @IsInt() categoryId!: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) halfPrice?: number | null;
  @IsOptional() @IsString() photoUrl?: string | null;
  @IsOptional() @IsBoolean() isToday?: boolean;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) stock?: number | null;
}

export class UpdateMenuItemDto {
  @IsOptional() @IsString() @Length(1, 80) name?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(100_000_000) price?: number;
  @IsOptional() @Type(() => Number) @IsInt() categoryId?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) halfPrice?: number | null;
  @IsOptional() @IsString() photoUrl?: string | null;
  @IsOptional() @IsBoolean() isToday?: boolean;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) stock?: number | null;
}

export class TodayDto {
  @IsArray() @IsInt({ each: true }) ids!: number[];
}

export class ReorderItemsDto {
  @IsArray() @IsInt({ each: true }) ids!: number[];
}

// ---------------------------------------------------------------- Service
@Injectable()
export class MenuService {
  constructor(
    @InjectRepository(MenuItem) private repo: Repository<MenuItem>,
    @InjectRepository(Category) private cats: Repository<Category>,
  ) {}

  list(includeArchived = false) {
    return this.repo.find({
      where: includeArchived ? {} : { archived: false },
      order: { sort: 'ASC', id: 'ASC' },
    });
  }

  /** Kassa uchun bitta so'rovda hammasi: kategoriyalar + faol ovqatlar */
  async bootstrap() {
    const [categories, items] = await Promise.all([
      this.cats.find({ order: { sort: 'ASC', id: 'ASC' } }),
      this.list(),
    ]);
    return { categories, items, version: Date.now() };
  }

  async create(dto: MenuItemDto) {
    const max = await this.repo.maximum('sort', { categoryId: dto.categoryId });
    return this.repo.save(
      this.repo.create({
        name: dto.name.trim(),
        price: dto.price,
        categoryId: dto.categoryId,
        halfPrice: dto.halfPrice ?? null,
        photoUrl: dto.photoUrl ?? null,
        isToday: dto.isToday ?? false,
        stock: dto.stock ?? null,
        sort: (max ?? 0) + 1,
      }),
    );
  }

  async update(id: number, dto: UpdateMenuItemDto) {
    const m = await this.repo.findOneBy({ id });
    if (!m) throw new NotFoundException();
    Object.assign(m, { ...dto, name: dto.name?.trim() ?? m.name });
    return this.repo.save(m);
  }

  async archive(id: number) {
    await this.repo.update(id, { archived: true, isToday: false });
    return { ok: true };
  }

  async restore(id: number) {
    await this.repo.update(id, { archived: false });
    return { ok: true };
  }

  /** Bugungi menyuni to'liq almashtirish */
  async setToday(ids: number[]) {
    await this.repo.manager.transaction(async (m) => {
      await m.update(MenuItem, { isToday: true }, { isToday: false });
      if (ids.length) await m.update(MenuItem, { id: In(ids) }, { isToday: true });
    });
    return this.list();
  }

  async reorder(ids: number[]) {
    await this.repo.manager.transaction(async (m) => {
      for (let i = 0; i < ids.length; i++) await m.update(MenuItem, { id: ids[i] }, { sort: i });
    });
    return { ok: true };
  }

  /** AI qoralama uchun: nomi o'xshash ovqatni topish */
  async findSimilar(name: string): Promise<MenuItem | null> {
    const norm = (s: string) =>
      s.toLowerCase().replace(/[^a-zа-яёўқғҳ0-9]/g, ''); // "Qozon kabob" == "qozonkabob"
    const target = norm(name);
    const all = await this.repo.find({ where: { archived: false } });
    return (
      all.find((m) => norm(m.name) === target) ??
      // "Sho'rva" ~ "Sho'rva porsiya" — faqat boshlanishi bo'yicha va kamida 5 harf (aks holda "osh" ~ "go'sht")
      all.find((m) => {
        const n = norm(m.name);
        return Math.min(n.length, target.length) >= 5 && (n.startsWith(target) || target.startsWith(n));
      }) ??
      null
    );
  }
}

// ---------------------------------------------------------------- Controller
@Controller('menu')
@UseGuards(TgAuthGuard)
@Roles('oshpaz')
export class MenuController {
  constructor(private s: MenuService) {}

  @Roles('kassir', 'oshpaz') @Get('bootstrap') bootstrap() { return this.s.bootstrap(); }
  @Get() list(@Query('archived') archived?: string) { return this.s.list(archived === 'true'); }
  @Post() create(@Body() dto: MenuItemDto) { return this.s.create(dto); }
  @Post('today') setToday(@Body() dto: TodayDto) { return this.s.setToday(dto.ids); }
  @Post('reorder') reorder(@Body() dto: ReorderItemsDto) { return this.s.reorder(dto.ids); }
  @Patch(':id') update(@Param('id', ParseIntPipe) id: number, @Body() dto: UpdateMenuItemDto) { return this.s.update(id, dto); }
  @Post(':id/restore') restore(@Param('id', ParseIntPipe) id: number) { return this.s.restore(id); }
  @Delete(':id') archive(@Param('id', ParseIntPipe) id: number) { return this.s.archive(id); }
}

@Module({
  imports: [TypeOrmModule.forFeature([MenuItem, Category])],
  controllers: [MenuController],
  providers: [MenuService],
  exports: [MenuService],
})
export class MenuModule {}
