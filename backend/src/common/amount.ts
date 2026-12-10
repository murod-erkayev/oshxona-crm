/**
 * "Go'sht 1.2 mln, guruch 300 ming, gaz 50000, sabzavot 150k" → [{name, amount}]
 * Xarajatlar uchun (bot va WebApp). Menyu uchun alohida parser bor (ai.services.ts).
 */
export interface NamedAmount {
  name: string;
  amount: number;
}

const PREFIX = /^\s*(bugungi\s+)?(xarajat(lar)?|harajat(lar)?|rasxod|расход(ы)?)\s*[:\-–—]?\s*/i;

export function parseAmount(num: string, unit = ''): number {
  const u = unit.toLowerCase();
  const decimal = Number(num.replace(/\s/g, '').replace(',', '.'));
  if (/^(mln|million|млн)/.test(u)) return Math.round(decimal * 1_000_000);
  if (/^(ming|минг|k|к)$/.test(u)) return Math.round(decimal * 1000);
  // Birliksiz: "1 200 000", "1.200.000", "50000". Kichik son (< 1000) — ming deb olinadi: "gaz 50" = 50 000
  const plain = Number(num.replace(/[\s.,]/g, ''));
  return plain < 1000 ? plain * 1000 : plain;
}

export function parseAmountList(text: string): NamedAmount[] {
  const body = text.replace(PREFIX, '');
  const parts = body.split(/[;\n]+|,(?!\d)|\s+va\s+/i).map((s) => s.trim()).filter(Boolean);
  const out: NamedAmount[] = [];
  for (const p of parts) {
    const m = p.match(/^(.*?)[\s:\-–—=]*(\d[\d\s.,]*?)\s*(mln|million|млн|ming|минг|k|к|so'm|som|сум)?\.?\s*$/i);
    if (!m) continue;
    const name = m[1].replace(/[\s:\-–—=]+$/, '').trim();
    const amount = parseAmount(m[2], m[3] ?? '');
    if (!name || !amount || amount < 0) continue;
    out.push({ name: (name.charAt(0).toUpperCase() + name.slice(1)).slice(0, 80), amount });
  }
  return out;
}
