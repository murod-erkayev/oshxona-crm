/**
 * Toshkent vaqti bo'yicha kun chegaralari.
 * Server UTC'da ishlasa ham "bugun" Toshkent kuniga to'g'ri keladi.
 */
export function tzOffsetMs(): number {
  return Number(process.env.TZ_OFFSET_MINUTES ?? 300) * 60_000;
}

/** "2026-12-10" -> o'sha kunning [boshlanishi, tugashi) UTC Date'larda */
export function dayRange(dateStr: string): [Date, Date] {
  const [y, m, d] = dateStr.split('-').map(Number);
  const start = new Date(Date.UTC(y, m - 1, d) - tzOffsetMs());
  const end = new Date(start.getTime() + 24 * 3600_000);
  return [start, end];
}

/** Hozirgi mahalliy sana "YYYY-MM-DD" */
export function todayStr(now = new Date()): string {
  return new Date(now.getTime() + tzOffsetMs()).toISOString().slice(0, 10);
}

/** from..to (ikkalasi ham kiradi) oralig'i */
export function rangeOf(from: string, to: string): [Date, Date] {
  return [dayRange(from)[0], dayRange(to)[1]];
}

export function localHour(d: Date): number {
  return new Date(d.getTime() + tzOffsetMs()).getUTCHours();
}

export function localTimeStr(d: Date): string {
  return new Date(d.getTime() + tzOffsetMs()).toISOString().slice(11, 16);
}
