import { useEffect, useState } from 'react';
import { tg } from './tg';

/**
 * Yorug' / tungi ko'rinish. Standart — Telegram (telefon) qanday bo'lsa shunday.
 * Tugma bilan boshqasi tanlansa shu telefonda eslab qolinadi; yana Telegram'nikiga qaytarilsa tanlov o'chadi.
 */
export type Scheme = 'light' | 'dark';
const KEY = 'oshxona.theme';

const systemScheme = (): Scheme =>
  tg?.initData ? tg.colorScheme : window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';

function picked(): Scheme | null {
  try {
    const v = localStorage.getItem(KEY);
    return v === 'light' || v === 'dark' ? v : null;
  } catch {
    return null;
  }
}

export const currentScheme = (): Scheme => picked() ?? systemScheme();

export function applyTheme() {
  const scheme = currentScheme();
  const root = document.documentElement;
  root.dataset.theme = scheme;
  // Telegram ranglaridan farq qilsa (yoki Telegram'siz brauzerda) o'z ranglarimiz ishlaydi
  root.dataset.own = String(!tg?.initData || scheme !== tg.colorScheme);
  if (tg?.isVersionAtLeast?.('6.9')) {
    const bg = getComputedStyle(root).getPropertyValue('--bg').trim();
    // Tepadagi soat/batareya yozuvi fonga mos rangda chiqishi uchun
    if (/^#[0-9a-f]{6}$/i.test(bg)) tg.setHeaderColor?.(bg);
  }
}

export function initTheme() {
  applyTheme();
  tg?.onEvent?.('themeChanged', applyTheme);
  window.matchMedia?.('(prefers-color-scheme: dark)').addEventListener?.('change', applyTheme);
}

export function useTheme(): [Scheme, () => void] {
  const [scheme, setScheme] = useState<Scheme>(currentScheme);
  useEffect(() => {
    const o = new MutationObserver(() => setScheme(currentScheme()));
    o.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => o.disconnect();
  }, []);
  const toggle = () => {
    const next: Scheme = currentScheme() === 'dark' ? 'light' : 'dark';
    try {
      if (next === systemScheme()) localStorage.removeItem(KEY);
      else localStorage.setItem(KEY, next);
    } catch {
      /* xotira yopiq — tanlov saqlanmaydi */
    }
    applyTheme();
  };
  return [scheme, toggle];
}
