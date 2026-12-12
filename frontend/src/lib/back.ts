import { useEffect, useRef } from 'react';
import { tg } from './tg';

type Entry = { run: () => void };

/** Ochiq oynalar, eng ustkisi oxirida. "Orqaga" faqat eng ustkisini yopadi. */
const stack: Entry[] = [];
let wired = false;

function sync() {
  const btn = tg?.BackButton;
  if (!btn) return;
  if (!wired) {
    btn.onClick(() => stack[stack.length - 1]?.run());
    wired = true;
  }
  if (stack.length) btn.show();
  else btn.hide();
}

/**
 * Telegram'ning tepadagi "← Orqaga" tugmasi (Android'da telefonning orqaga tugmasi ham).
 * active=false — tugma bu oynaga tegishli emas. base — bo'limlar uchun: ochiq oynalardan keyin ishlaydi.
 */
export function useBack(onBack: () => void, active = true, base = false) {
  const ref = useRef(onBack);
  ref.current = onBack;
  useEffect(() => {
    if (!active) return;
    const entry: Entry = { run: () => ref.current() };
    if (base) stack.unshift(entry);
    else stack.push(entry);
    sync();
    return () => {
      stack.splice(stack.indexOf(entry), 1);
      sync();
    };
  }, [active, base]);
}
