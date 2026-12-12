import { Global, Injectable, Logger, Module, OnModuleInit } from '@nestjs/common';
import { InjectRepository, TypeOrmModule } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Staff } from '../database/entities';
import { Role, StaffRole } from './roles';
import { allowedIds, superAdminIds } from './telegram-auth';

/**
 * Kim qaysi rolda. Har so'rovda bazaga bormaslik uchun ro'yxat xotirada turadi —
 * o'zgarishlar faqat shu servis orqali bo'ladi, shuning uchun kesh doim to'g'ri.
 */
@Injectable()
export class StaffService implements OnModuleInit {
  private log = new Logger('Staff');
  private byId = new Map<number, Staff>();
  private loading?: Promise<void>;

  constructor(@InjectRepository(Staff) private repo: Repository<Staff>) {}

  onModuleInit() {
    return this.load();
  }

  load(): Promise<void> {
    return (this.loading ??= this.doLoad());
  }

  private async doLoad() {
    if (!superAdminIds().length) this.log.warn("SUPER_ADMIN_IDS ham, ALLOWED_TG_IDS ham bo'sh — hech kim kira olmaydi");
    for (const s of await this.repo.find()) this.byId.set(s.tgId, s);
    // Eski usul: ALLOWED_TG_IDS dagilar admin edi. Bazada yo'qlarini bir marta ko'chiramiz.
    // Botdan o'chirilganlar active=false bo'lib qoladi, shuning uchun qayta kirib qolmaydi.
    for (const id of allowedIds()) {
      if (!this.byId.has(id) && !superAdminIds().includes(id)) await this.set(id, 'admin', superAdminIds()[0] ?? 0);
    }
  }

  isSuper(id: number): boolean {
    return superAdminIds().includes(id);
  }

  roleOf(id: number): Role | null {
    if (this.isSuper(id)) return 'superadmin';
    const s = this.byId.get(id);
    return s?.active ? s.role : null;
  }

  get(id: number): Staff | null {
    const s = this.byId.get(id);
    return s?.active ? s : null;
  }

  /** Chek va hisobotda "kim" uchun. O'chirilgan ishchining ismi ham chiqadi */
  nameOf(id: number | null | undefined): string | null {
    if (!id) return null;
    const s = this.byId.get(id);
    if (this.isSuper(id)) return s?.name || 'Super admin';
    return s ? `${s.name || `ID ${id}`} (${s.role})` : `ID ${id}`;
  }

  list(): Staff[] {
    return [...this.byId.values()].filter((s) => s.active).sort((a, b) => a.role.localeCompare(b.role) || a.name.localeCompare(b.name));
  }

  /** Superadmin va adminlar — hisobot, backup va ogohlantirishlar shularga boradi */
  adminIds(): number[] {
    return [...new Set([...superAdminIds(), ...this.list().filter((s) => s.role === 'admin').map((s) => s.tgId)])];
  }

  /** Qo'shish yoki rolini o'zgartirish */
  async set(tgId: number, role: StaffRole, addedBy: number, name?: string): Promise<Staff> {
    const old = this.byId.get(tgId);
    const row = {
      tgId,
      role,
      active: true,
      addedBy,
      name: (name || old?.name || '').slice(0, 80),
    };
    await this.repo.upsert(row, ['tgId']);
    const saved = { ...old, ...row } as Staff;
    this.byId.set(tgId, saved);
    return saved;
  }

  async remove(tgId: number): Promise<void> {
    const s = this.byId.get(tgId);
    if (!s) return;
    await this.repo.update({ tgId }, { active: false });
    s.active = false;
  }

  /** Ishchi birinchi marta kirganda ismini Telegram'dan olib qo'yamiz */
  touch(u: { id: number; first_name?: string; last_name?: string }) {
    const s = this.byId.get(u.id);
    if (!s || s.name || !u.first_name) return;
    s.name = [u.first_name, u.last_name].filter(Boolean).join(' ').slice(0, 80);
    this.repo.update({ tgId: u.id }, { name: s.name }).catch((e) => this.log.warn(`Ism saqlanmadi: ${(e as Error).message}`));
  }
}

@Global()
@Module({ imports: [TypeOrmModule.forFeature([Staff])], providers: [StaffService], exports: [StaffService] })
export class StaffModule {}
