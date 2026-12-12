/* Telegram WebApp SDK uchun yupqa qobiq. Telegram tashqarisida (brauzerda) ham xato bermaydi. */

interface TgWebApp {
  initData: string;
  initDataUnsafe: { user?: { id: number; first_name?: string }; start_param?: string };
  version: string;
  colorScheme: 'light' | 'dark';
  ready(): void;
  expand(): void;
  disableVerticalSwipes?: () => void;
  /** Bot API 8.0+ */
  isVersionAtLeast?: (v: string) => boolean;
  isFullscreen?: boolean;
  requestFullscreen?: () => void;
  enableClosingConfirmation(): void;
  disableClosingConfirmation(): void;
  onEvent?: (event: 'themeChanged', cb: () => void) => void;
  setHeaderColor?: (c: string) => void;
  showAlert(msg: string, cb?: () => void): void;
  showConfirm(msg: string, cb: (ok: boolean) => void): void;
  close(): void;
  /** Tepadagi "← Orqaga" tugmasi */
  BackButton?: { show(): void; hide(): void; onClick(cb: () => void): void };
  HapticFeedback?: {
    impactOccurred(style: 'light' | 'medium' | 'heavy' | 'rigid' | 'soft'): void;
    notificationOccurred(type: 'error' | 'success' | 'warning'): void;
    selectionChanged(): void;
  };
}

declare global {
  interface Window {
    Telegram?: { WebApp: TgWebApp };
  }
}

export const tg: TgWebApp | undefined = window.Telegram?.WebApp;
export const insideTelegram = !!tg?.initData;

export function initTelegram() {
  if (!tg) return;
  tg.ready();
  tg.expand();
  // Kassir tez-tez pastga suradi — ilova yopilib ketmasligi uchun
  tg.disableVerticalSwipes?.();
  // BotFather'dagi "Fullscreen" faqat Main App (Open App) ga ta'sir qiladi. Menyu tugmasi va
  // xabardagi tugmadan ochilganda to'liq ekranni ilovaning o'zi so'rashi kerak.
  if (insideTelegram && tg.isVersionAtLeast?.('8.0') && !tg.isFullscreen) {
    try {
      tg.requestFullscreen?.();
    } catch {
      /* qo'llamaydigan klient — oddiy oynada qoladi */
    }
  }
}

export const haptic = {
  tap: () => tg?.HapticFeedback?.impactOccurred('light'),
  medium: () => tg?.HapticFeedback?.impactOccurred('medium'),
  success: () => tg?.HapticFeedback?.notificationOccurred('success'),
  error: () => tg?.HapticFeedback?.notificationOccurred('error'),
  select: () => tg?.HapticFeedback?.selectionChanged(),
};

export function confirmDialog(msg: string): Promise<boolean> {
  return new Promise((resolve) => {
    if (tg && insideTelegram) tg.showConfirm(msg, resolve);
    else resolve(window.confirm(msg));
  });
}

export function alertDialog(msg: string) {
  if (tg && insideTelegram) tg.showAlert(msg);
  else window.alert(msg);
}

/** Bot "✏️ Tahrirlash" tugmasidan ?draft=ID bilan ochiladi */
export function startDraftId(): number | null {
  const q = new URLSearchParams(location.search).get('draft');
  const sp = tg?.initDataUnsafe?.start_param?.match(/^draft_(\d+)$/)?.[1];
  const v = Number(q ?? sp);
  return v > 0 ? v : null;
}
