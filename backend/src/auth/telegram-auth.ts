import { createHmac, timingSafeEqual } from 'crypto';
import type { Role } from './roles';

export interface TgUser {
  id: number;
  first_name?: string;
  last_name?: string;
  username?: string;
  /** Guard qo'yadi */
  role?: Role;
}

/**
 * Telegram WebApp initData'ni tekshirish.
 * https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app
 *
 * secret = HMAC_SHA256(key="WebAppData", data=BOT_TOKEN)
 * hash   = HMAC_SHA256(key=secret, data=data_check_string)
 */
export function validateInitData(initData: string, botToken: string, maxAgeSec = 24 * 3600): TgUser | null {
  const params = new URLSearchParams(initData);
  const hash = params.get('hash');
  if (!hash) return null;
  params.delete('hash');

  const dataCheckString = [...params.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}=${v}`)
    .join('\n');

  const secret = createHmac('sha256', 'WebAppData').update(botToken).digest();
  const calc = createHmac('sha256', secret).update(dataCheckString).digest('hex');

  const a = Buffer.from(calc, 'hex');
  const b = Buffer.from(hash, 'hex');
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;

  const authDate = Number(params.get('auth_date') ?? 0);
  if (!authDate || Date.now() / 1000 - authDate > maxAgeSec) return null;

  try {
    return JSON.parse(params.get('user') ?? 'null');
  } catch {
    return null;
  }
}

function idList(raw?: string): number[] {
  return (raw ?? '')
    .split(',')
    .map((s) => Number(s.trim()))
    .filter(Boolean);
}

export function allowedIds(): number[] {
  return idList(process.env.ALLOWED_TG_IDS);
}

/** Tizim egasi. SUPER_ADMIN_IDS bo'sh bo'lsa — ALLOWED_TG_IDS dagi birinchi ID. */
export function superAdminIds(): number[] {
  const ids = idList(process.env.SUPER_ADMIN_IDS);
  return ids.length ? ids : allowedIds().slice(0, 1);
}

/** 401 sababini log uchun tushuntirish (maxfiy qiymatlarsiz: faqat maydon nomlari va vaqt) */
export function explainInitData(initData: string, botToken: string): string {
  const params = new URLSearchParams(initData);
  const keys = [...params.keys()].sort().join(',');
  const hash = params.get('hash');
  if (!hash) return `hash yo'q (maydonlar: ${keys || "bo'sh"})`;
  params.delete('hash');
  const dcs = [...params.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => `${k}=${v}`).join('\n');
  const secret = createHmac('sha256', 'WebAppData').update(botToken).digest();
  const ok = createHmac('sha256', secret).update(dcs).digest('hex') === hash;
  const age = Math.round(Date.now() / 1000 - Number(params.get('auth_date') ?? 0));
  return `imzo ${ok ? 'TOGRI' : 'XATO'}, auth_date ${age}s oldin, maydonlar: ${keys}`;
}
