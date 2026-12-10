/** backend/src/common/money.ts bilan bir xil formula */
export function lineTotal(price: number, halfPrice: number | null | undefined, qty: number): number {
  const whole = Math.floor(qty + 1e-9);
  const hasHalf = qty - whole > 0.25;
  const half = halfPrice ?? Math.round(price / 2);
  return whole * price + (hasHalf ? half : 0);
}

export function fmt(n: number): string {
  return Math.round(n)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
}

export function fmtQty(q: number): string {
  return q % 1 ? q.toFixed(1).replace('.', ',') : String(q);
}

/** "35 000" -> 35000 */
export function parseSum(s: string): number {
  return Number(s.replace(/\D/g, '')) || 0;
}

export function uuid(): string {
  if (crypto.randomUUID) return crypto.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}

/** Mahalliy sana "YYYY-MM-DD" */
export function localDate(d = new Date()): string {
  const z = new Date(d.getTime() - d.getTimezoneOffset() * 60000);
  return z.toISOString().slice(0, 10);
}
