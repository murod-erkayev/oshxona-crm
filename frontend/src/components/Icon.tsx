import type { ReactNode } from 'react';

/** Bitta uslubdagi chiziqli ikonlar (24×24). Rangi atrofdagi yozuvdan olinadi. */
const P = {
  // bo'limlar
  kassa: <><path d="M4 10h16v10H4z" /><path d="M7 10V4h10v6" /><path d="M10 7h4M8 14h.01M12 14h.01M16 14h.01M8 17h8" /></>,
  receipt: <><path d="M5 3v18l2.5-1.6L10 21l2-1.6 2 1.6 2.5-1.6L19 21V3l-2.5 1.6L14 3l-2 1.6L10 3 7.500 4.6z" /><path d="M9 9.500h6M9 13.500h6" /></>,
  book: <><path d="M6 3h12a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H6z" /><path d="M9 3v18M4 7h3M4 12h3M4 17h3M12.500 8h3.500M12.500 12h3.500" /></>,
  menu: <><path d="M6 3v5a2.500 2.500 0 0 0 5 0V3M8.500 3v18" /><path d="M17.500 21v-7H15V7c0-2.500 1.200-4 2.500-4z" /></>,
  chart: <><path d="M4 4v16h16" /><path d="M8.500 16v-4M12.500 16V8M16.500 16v-6" /></>,
  lock: <><rect x="5" y="11" width="14" height="9" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3M12 15v1.500" /></>,
  // to'lov
  cash: <><rect x="3" y="6" width="18" height="12" rx="2" /><circle cx="12" cy="12" r="2.500" /><path d="M6.500 12h.01M17.500 12h.01" /></>,
  card: <><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M3 10h18M7 15h3" /></>,
  wallet: <><path d="M18 7V5a1 1 0 0 0-1-1H6a2 2 0 0 0 0 4h13a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H6a2 2 0 0 1-2-2V6" /><path d="M16 14h.01" /></>,
  // amallar
  plus: <path d="M12 5v14M5 12h14" />,
  x: <path d="M6 6l12 12M18 6L6 18" />,
  check: <path d="M5 12.500l4.500 4.500L19 7.500" />,
  trash: <><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13" /><path d="M10 11v5M14 11v5" /></>,
  undo: <><path d="M8 5L4 9l4 4" /><path d="M4 9h10a5 5 0 0 1 0 10h-3" /></>,
  calc: <><rect x="5" y="3" width="14" height="18" rx="2" /><path d="M8.500 7h7M8.500 12h.01M12 12h.01M15.500 12h.01M8.500 16.500h.01M12 16.500h.01M15.500 16.500h.01" /></>,
  bookmark: <path d="M7 4h10v16l-5-4-5 4z" />,
  edit: <><path d="M4 20l1-4L16 5l3 3L8 19z" /><path d="M14 7l3 3" /></>,
  back: <path d="M9 4L4.500 8.500 9 13M5 8.500h9a5 5 0 0 1 0 10h-3" />,
  left: <path d="M15 5l-7 7 7 7" />,
  right: <path d="M9 5l7 7-7 7" />,
  up: <path d="M12 19V5M6 11l6-6 6 6" />,
  down: <path d="M12 5v14M6 13l6 6 6-6" />,
  inbox: <path d="M12 4v10M8 10.500l4 4 4-4M4 15v4h16v-4" />,
  search: <><circle cx="11" cy="11" r="6" /><path d="M15.500 15.500L20 20" /></>,
  mic: <><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5.500 11.500a6.500 6.500 0 0 0 13 0M12 18v3" /></>,
  erase: <><path d="M9 5h11v14H9l-6-7z" /><path d="M12 9.500l5 5M17 9.500l-5 5" /></>,
  // ma'lumot
  star: <path d="M12 3.500l2.600 5.400 5.900.8-4.300 4.100 1 5.900L12 16.900l-5.200 2.800 1-5.900-4.300-4.100 5.900-.8z" />,
  calendar: <><rect x="4" y="5" width="16" height="15" rx="2" /><path d="M4 10h16M8 3v4M16 3v4" /></>,
  clock: <><circle cx="12" cy="12" r="8.500" /><path d="M12 7v5l3.500 2" /></>,
  user: <><circle cx="12" cy="8" r="4" /><path d="M4.500 20.500c.8-4 3.700-6 7.500-6s6.700 2 7.500 6" /></>,
  phone: <path d="M6 3h3l2 5-2.500 1.500a11 11 0 0 0 6 6L16 13l5 2v3a3 3 0 0 1-3 3A15 15 0 0 1 3 6a3 3 0 0 1 3-3z" />,
  note: <><path d="M6 3h8l4 4v14H6z" /><path d="M14 3v4h4M9 12h6M9 16h6" /></>,
  table: <><rect x="4" y="4" width="16" height="16" rx="2" /><path d="M4 9.500h16M4 15h16M10 9.500V20" /></>,
  box: <><path d="M4 8l8-4 8 4v8l-8 4-8-4z" /><path d="M4 8l8 4 8-4M12 12v8" /></>,
  layers: <><path d="M12 4l8 4-8 4-8-4z" /><path d="M4 12l8 4 8-4M4 16l8 4 8-4" /></>,
  camera: <><path d="M4 8h4l1.500-3h5L16 8h4v11H4z" /><circle cx="12" cy="13" r="3" /></>,
  sun: <><circle cx="12" cy="12" r="4" /><path d="M12 2.500v2M12 19.500v2M2.500 12h2M19.500 12h2M5.300 5.300l1.400 1.400M17.300 17.300l1.400 1.400M18.700 5.300l-1.400 1.400M6.700 17.300l-1.400 1.400" /></>,
  moon: <path d="M20 14.500A8.500 8.500 0 0 1 9.500 4 8.500 8.500 0 1 0 20 14.500z" />,
} satisfies Record<string, ReactNode>;

export type IconName = keyof typeof P;

export function Icon({ n, size, fill }: { n: IconName; size?: number; fill?: boolean }) {
  return (
    <svg
      className="ic"
      viewBox="0 0 24 24"
      style={size ? { width: size, height: size } : undefined}
      fill={fill ? 'currentColor' : 'none'}
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {P[n]}
    </svg>
  );
}

export const PAY_META = {
  cash: { icon: 'cash', name: 'Naqd' },
  card: { icon: 'card', name: 'Karta' },
  debt: { icon: 'book', name: 'Nasiya' },
} as const;

export function PayLabel({ type }: { type: keyof typeof PAY_META }) {
  return <><Icon n={PAY_META[type].icon} /> {PAY_META[type].name}</>;
}
