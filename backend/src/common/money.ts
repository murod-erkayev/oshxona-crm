/**
 * Qator summasini hisoblash. Frontend'da ham aynan shu formula ishlatiladi
 * (frontend/src/lib/money.ts) — ikkalasi bir xil bo'lishi shart.
 *
 * qty = 1.5, price = 30 000, halfPrice = 18 000  ->  30 000 + 18 000 = 48 000
 * qty = 1.5, price = 30 000, halfPrice = null    ->  30 000 + 15 000 = 45 000
 */
export function lineTotal(price: number, halfPrice: number | null | undefined, qty: number): number {
  const whole = Math.floor(qty + 1e-9);
  const hasHalf = qty - whole > 0.25;
  const half = halfPrice ?? Math.round(price / 2);
  return whole * price + (hasHalf ? half : 0);
}

export function formatSum(n: number): string {
  return Math.round(n)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
}
