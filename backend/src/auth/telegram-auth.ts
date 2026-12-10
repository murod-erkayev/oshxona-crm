import { createHmac, timingSafeEqual } from 'crypto';

export interface TgUser {
  id: number;
  first_name?: string;
  last_name?: string;
  username?: string;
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

export function allowedIds(): number[] {
  return (process.env.ALLOWED_TG_IDS ?? '')
    .split(',')
    .map((s) => Number(s.trim()))
    .filter(Boolean);
}

export function isAllowed(id: number): boolean {
  return allowedIds().includes(id);
}
