/* Telegram WebApp SDK uchun yupqa qobiq. Telegram tashqarisida (brauzerda) ham xato bermaydi. */

interface TgWebApp {
  initData: string;
  initDataUnsafe: { user?: { id: number; first_name?: string }; start_param?: string };
  version: string;
  colorScheme: 'light' | 'dark';
  ready(): void;
  expand(): void;
  disableVerticalSwipes?: () => void;
  enableClosingConfirmation(): void;
  disableClosingConfirmation(): void;
  setHeaderColor?: (c: string) => void;
  showAlert(msg: string, cb?: () => void): void;
  showConfirm(msg: string, cb: (ok: boolean) => void): void;
  close(): void;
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
