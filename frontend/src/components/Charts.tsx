import { useState } from 'react';
import type { Summary } from '../lib/api';
import { fmt } from '../lib/money';

export interface Bar {
  key: string;
  /** O'q ostidagi qisqa yozuv */
  label: string;
  /** Bosilganda tepada chiqadigan to'liq nom */
  title: string;
  sum: number;
  count: number;
}

const WEEKDAYS = ['yakshanba', 'dushanba', 'seshanba', 'chorshanba', 'payshanba', 'juma', 'shanba'];
const DAY = 86_400_000;
const dm = (iso: string) => `${iso.slice(8)}.${iso.slice(5, 7)}`;

/** 1 843 000 → "1,8 mln" */
export function short(n: number): string {
  if (n >= 1e6) return `${(n / 1e6).toFixed(1).replace('.', ',').replace(',0', '')} mln`;
  if (n >= 1e3) return `${Math.round(n / 1e3)} ming`;
  return String(Math.round(n));
}

/** Sotuv bo'lmagan kunlar ham (0) ko'rinsin. 31 kundan uzun davr — haftalab. */
export function dayBars(s: Summary): Bar[] {
  const byDate = new Map(s.byDay.map((d) => [d.date, d]));
  const start = Date.parse(`${s.from}T00:00:00Z`);
  const n = Math.round((Date.parse(`${s.to}T00:00:00Z`) - start) / DAY) + 1;
  const days = Array.from({ length: Math.max(0, n) }, (_, i) => new Date(start + i * DAY).toISOString().slice(0, 10));
  if (n <= 31) {
    return days.map((d) => ({
      key: d,
      label: n <= 7 ? dm(d) : String(Number(d.slice(8))),
      title: `${dm(d)}, ${WEEKDAYS[new Date(`${d}T00:00:00Z`).getUTCDay()]}`,
      sum: byDate.get(d)?.sum ?? 0,
      count: byDate.get(d)?.count ?? 0,
    }));
  }
  const weeks: Bar[] = [];
  for (let i = 0; i < days.length; i += 7) {
    const w = days.slice(i, i + 7);
    weeks.push({
      key: w[0],
      label: dm(w[0]),
      title: `${dm(w[0])} – ${dm(w[w.length - 1])}`,
      sum: w.reduce((a, d) => a + (byDate.get(d)?.sum ?? 0), 0),
      count: w.reduce((a, d) => a + (byDate.get(d)?.count ?? 0), 0),
    });
  }
  return weeks;
}

export function hourBars(s: Summary): Bar[] {
  if (!s.byHour.length) return [];
  const m = new Map(s.byHour.map((h) => [h.hour, h]));
  const from = s.byHour[0].hour;
  const to = s.byHour[s.byHour.length - 1].hour;
  return Array.from({ length: to - from + 1 }, (_, i) => {
    const h = from + i;
    return { key: String(h), label: String(h), title: `${h}:00 – ${h + 1}:00`, sum: m.get(h)?.sum ?? 0, count: m.get(h)?.count ?? 0 };
  });
}

/** Ustunli chart. Ustunni bosish — summasi tepada; bosilmagan bo'lsa eng yuqorisi ko'rinadi. */
export function BarChart({ bars, bestLabel }: { bars: Bar[]; bestLabel: string }) {
  const [picked, setPicked] = useState<string | null>(null);
  const max = Math.max(0, ...bars.map((b) => b.sum));
  if (!max) return null;
  const best = bars.find((b) => b.sum === max)!;
  const sel = bars.find((b) => b.key === picked) ?? null;
  const shown = sel ?? best;
  const step = Math.ceil(bars.length / 8);

  return (
    <div className="chart">
      <div className="chart-read" aria-live="polite">
        <small>{sel ? sel.title : `${bestLabel}: ${best.title}`}</small>
        <b>{fmt(shown.sum)}</b> <small>so'm · {shown.count} chek</small>
      </div>
      <div className="chart-plot">
        <span className="chart-max">{short(max)}</span>
        {bars.map((b) => (
          <button
            key={b.key}
            className={`chart-col ${b.key === shown.key ? 'on' : ''}`}
            aria-label={`${b.title}: ${fmt(b.sum)} so'm, ${b.count} chek`}
            aria-pressed={b.key === picked}
            onClick={() => setPicked(b.key)}
            onPointerEnter={(e) => e.pointerType === 'mouse' && setPicked(b.key)}
          >
            <i style={{ height: `${(b.sum / max) * 100}%` }} />
          </button>
        ))}
      </div>
      <div className="chart-axis" aria-hidden="true">
        {bars.map((b, i) => (
          <small key={b.key}>{i % step === 0 ? b.label : ''}</small>
        ))}
      </div>
    </div>
  );
}

/** Naqd / karta / nasiya ulushi */
export function PayShare({ s }: { s: Summary }) {
  const parts = [
    { id: 'cash', name: 'Naqd', sum: s.cash },
    { id: 'card', name: 'Karta', sum: s.card },
    { id: 'debt', name: 'Nasiya', sum: s.debt },
  ].filter((p) => p.sum > 0);
  const total = parts.reduce((a, p) => a + p.sum, 0);
  if (parts.length < 2) return null;
  return (
    <div className="card">
      <h3>To'lov turlari</h3>
      <div className="share" aria-hidden="true">
        {parts.map((p) => <i key={p.id} className={p.id} style={{ flexGrow: p.sum }} />)}
      </div>
      <div className="share-legend">
        {parts.map((p) => (
          <span key={p.id}><i className={p.id} />{p.name} <b>{Math.round((p.sum / total) * 100)}%</b></span>
        ))}
      </div>
    </div>
  );
}
