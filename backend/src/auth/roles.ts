import { SetMetadata } from '@nestjs/common';

/** superadmin .env dan (SUPER_ADMIN_IDS), qolganlari botdan qo'shiladi va `staff` jadvalida turadi */
export type Role = 'superadmin' | 'admin' | 'kassir' | 'oshpaz';
export type StaffRole = Exclude<Role, 'superadmin'>;

export const STAFF_ROLES: StaffRole[] = ['admin', 'kassir', 'oshpaz'];

export const ROLE_LABEL: Record<Role, string> = {
  superadmin: '⭐ Super admin',
  admin: '👑 Admin',
  kassir: '🧾 Kassir',
  oshpaz: '👨‍🍳 Oshpaz',
};

export const ROLE_HINT: Record<StaffRole, string> = {
  admin: "hamma narsa ko'rinadi: kassa, cheklar, menyu, hisobot, xarajat",
  kassir: 'kassa, cheklar, nasiya va smenani yopish',
  oshpaz: "menyu va porsiyalar (golos bilan ham qo'sha oladi)",
};

export const ROLES_KEY = 'roles';
/**
 * Endpoint'ni qaysi rollar ishlata oladi. Admin va superadmin hamma joyga kiradi.
 * Yozilmasa — FAQAT admin (yangi endpoint tasodifan ochiq qolmasligi uchun).
 */
export const Roles = (...roles: StaffRole[]) => SetMetadata(ROLES_KEY, roles);

export function roleAllows(role: Role, allowed: readonly StaffRole[] = []): boolean {
  return role === 'superadmin' || role === 'admin' || allowed.includes(role);
}
