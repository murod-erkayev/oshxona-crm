import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { Category, MenuItem } from './entities';

/**
 * Birinchi ishga tushganda ilova bo'sh ochilmasligi uchun
 * odatiy kategoriyalar va ovqatlarni qo'shadi. Narxlarni oshxona o'zi to'g'rilaydi.
 */
export const DEFAULTS: { name: string; icon: string; items: [string, number, boolean?][] }[] = [
  { name: 'Quyuq', icon: '🍛', items: [['Osh', 35000, true], ['Lag\'mon', 30000, true], ['Qozon kabob', 35000], ['Manti', 30000], ['Kavurma lag\'mon', 32000]] },
  { name: 'Suyuq', icon: '🍲', items: [['Sho\'rva', 30000, true], ['Mastava', 25000], ['Moshxo\'rda', 25000]] },
  { name: 'Ichimlik', icon: '🫖', items: [['Ko\'k choy', 3000], ['Qora choy', 3000], ['Limonli choy', 5000], ['Suv 0.5', 4000], ['Kompot', 5000]] },
  { name: 'Non / Somsa', icon: '🫓', items: [['Non', 4000], ['Somsa', 7000]] },
  { name: 'Qo\'shimcha', icon: '➕', items: [['Go\'sht', 15000], ['Guruch', 10000], ['Salat', 8000]] },
];

export async function seedDefaultMenu(ds: DataSource): Promise<void> {
  const catRepo = ds.getRepository(Category);
  if ((await catRepo.count()) > 0) return;

  let cSort = 0;
  for (const c of DEFAULTS) {
    const cat = await catRepo.save(catRepo.create({ name: c.name, icon: c.icon, sort: cSort++ }));
    let iSort = 0;
    for (const [name, price, isToday] of c.items) {
      await ds.getRepository(MenuItem).save({
        categoryId: cat.id,
        name,
        price,
        isToday: !!isToday,
        sort: iSort++,
      });
    }
  }
}

@Injectable()
export class SeedService implements OnApplicationBootstrap {
  private readonly log = new Logger('Seed');
  constructor(private ds: DataSource) {}

  async onApplicationBootstrap() {
    if ((await this.ds.getRepository(Category).count()) > 0) return;
    await seedDefaultMenu(this.ds);
    this.log.log('Boshlang\'ich menyu qo\'shildi ✅');
  }
}
