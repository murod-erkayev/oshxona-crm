import {
  BadRequestException,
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
  UseGuards,
} from '@nestjs/common';
import { InjectRepository, TypeOrmModule } from '@nestjs/typeorm';
import { IsArray, IsInt, IsOptional, IsString, Length } from 'class-validator';
import { Repository } from 'typeorm';
import { Roles } from '../../auth/roles';
import { TgAuthGuard } from '../../auth/tg-auth.guard';
import { Category, MenuItem } from '../../database/entities';

// ---------------------------------------------------------------- DTO
export class CategoryDto {
  @IsString() @Length(1, 64) name!: string;
  @IsOptional() @IsString() @Length(0, 8) icon?: string | null;
}
export class UpdateCategoryDto {
  @IsOptional() @IsString() @Length(1, 64) name?: string;
  @IsOptional() @IsString() @Length(0, 8) icon?: string | null;
}
export class ReorderDto {
  @IsArray() @IsInt({ each: true }) ids!: number[];
}

// ---------------------------------------------------------------- Service
@Injectable()
export class CategoriesService {
  constructor(
    @InjectRepository(Category) private repo: Repository<Category>,
    @InjectRepository(MenuItem) private items: Repository<MenuItem>,
  ) {}

  list() {
    return this.repo.find({ order: { sort: 'ASC', id: 'ASC' } });
  }

  async create(dto: CategoryDto) {
    const max = await this.repo.maximum('sort');
    return this.repo.save(this.repo.create({ name: dto.name.trim(), icon: dto.icon || null, sort: (max ?? 0) + 1 }));
  }

  /** Nom bo'yicha topadi, yo'q bo'lsa yaratadi (AI qoralamalari uchun) */
  async findOrCreate(name: string): Promise<Category> {
    const n = name.trim();
    const found = await this.repo.createQueryBuilder('c').where('LOWER(c.name) = LOWER(:n)', { n }).getOne();
    return found ?? this.create({ name: n });
  }

  async update(id: number, dto: UpdateCategoryDto) {
    const c = await this.repo.findOneBy({ id });
    if (!c) throw new NotFoundException();
    if (dto.name !== undefined) c.name = dto.name.trim();
    if (dto.icon !== undefined) c.icon = dto.icon || null;
    return this.repo.save(c);
  }

  async reorder(ids: number[]) {
    await this.repo.manager.transaction(async (m) => {
      for (let i = 0; i < ids.length; i++) await m.update(Category, { id: ids[i] }, { sort: i });
    });
    return this.list();
  }

  async remove(id: number) {
    const active = await this.items.countBy({ categoryId: id, archived: false });
    if (active > 0) throw new BadRequestException(`Bu kategoriyada ${active} ta ovqat bor. Avval ularni ko'chiring yoki o'chiring.`);
    // Arxivdagi ovqatlarni "Boshqa" ga o'tkazamiz, aks holda FK xato beradi
    const archived = await this.items.countBy({ categoryId: id });
    if (archived > 0) {
      const other = await this.findOrCreate('Boshqa');
      if (other.id === id) throw new BadRequestException("Bu kategoriyani o'chirib bo'lmaydi");
      await this.items.update({ categoryId: id }, { categoryId: other.id });
    }
    await this.repo.delete(id);
    return { ok: true };
  }
}

// ---------------------------------------------------------------- Controller
@Controller('categories')
@UseGuards(TgAuthGuard)
@Roles('oshpaz')
export class CategoriesController {
  constructor(private s: CategoriesService) {}

  @Get() list() { return this.s.list(); }
  @Post() create(@Body() dto: CategoryDto) { return this.s.create(dto); }
  @Post('reorder') reorder(@Body() dto: ReorderDto) { return this.s.reorder(dto.ids); }
  @Patch(':id') update(@Param('id', ParseIntPipe) id: number, @Body() dto: UpdateCategoryDto) { return this.s.update(id, dto); }
  @Delete(':id') remove(@Param('id', ParseIntPipe) id: number) { return this.s.remove(id); }
}

@Module({
  imports: [TypeOrmModule.forFeature([Category, MenuItem])],
  controllers: [CategoriesController],
  providers: [CategoriesService],
  exports: [CategoriesService],
})
export class CategoriesModule {}
