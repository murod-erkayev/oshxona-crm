import { tg } from './tg';

// ------------------------------------------------------------------ Turlar
export type Role = 'superadmin' | 'admin' | 'kassir' | 'oshpaz';

export interface Category {
  id: number;
  name: string;
  icon: string | null;
  sort: number;
}

export interface MenuItem {
  id: number;
  categoryId: number;
  name: string;
  price: number;
  halfPrice: number | null;
  photoUrl: string | null;
  isToday: boolean;
  stock: number | null;
  archived: boolean;
  sort: number;
}

export interface OrderLine {
  menuItemId: number | null;
  name: string;
  price: number;
  halfPrice: number | null;
  qty: number;
}

export type PaymentType = 'cash' | 'card' | 'debt';

export interface OrderPayload {
  id: string;
  paymentType: PaymentType;
  /** Nasiya bo'lsa majburiy */
  customerId?: number | null;
  createdAt: string;
  note?: string;
  items: OrderLine[];
}

export interface ServerOrder extends Omit<OrderPayload, 'items'> {
  total: number;
  canceled: boolean;
  canceledAt: string | null;
  cancelReason: string | null;
  createdBy: number;
  createdByName: string | null;
  canceledByName: string | null;
  customer: { id: number; name: string } | null;
  items: (OrderLine & { lineTotal: number })[];
}

export interface Summary {
  from: string;
  to: string;
  total: number;
  cash: number;
  card: number;
  debt: number;
  ordersCount: number;
  canceledCount: number;
  canceledSum: number;
  canceledBy?: { name: string; count: number; sum: number }[];
  avgCheck: number;
  debtPaid: { cash: number; card: number };
  expenses: number;
  profit: number;
  expenseItems: { name: string; amount: number }[];
  prev: { from: string; to: string; total: number; label: string; changePct: number | null };
  stock: { name: string; stock: number }[];
  items: { name: string; qty: number; sum: number }[];
  byHour: { hour: number; sum: number; count: number }[];
  byDay: { date: string; sum: number; count: number }[];
}

export interface Customer {
  id: number;
  name: string;
  phone: string | null;
  note: string | null;
  archived: boolean;
  debt: number;
  lastOrderAt: string | null;
}

export interface CustomerHistoryRow {
  kind: 'order' | 'payment';
  id: string;
  at: string;
  amount: number;
  canceled: boolean;
  cancelReason: string | null;
  text: string;
}

export interface Expense {
  id: number;
  name: string;
  amount: number;
  spentAt: string;
  batch: string | null;
}

export interface ShiftCurrent {
  openedAt: string;
  expectedCash: number;
  cardTotal: number;
  debtSales: number;
  debtCash: number;
  ordersCount: number;
}

export interface DraftItem {
  name: string;
  price: number;
  categoryName: string;
  halfPrice?: number | null;
  matchId?: number | null;
  isToday?: boolean;
}

export interface Draft {
  id: number;
  sourceText: string;
  items: DraftItem[];
  replaceToday: boolean;
  status: 'pending' | 'applied' | 'canceled';
}

// ------------------------------------------------------------------ fetch
export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

async function req<T>(method: string, url: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = { Authorization: `tma ${tg?.initData ?? ''}` };
  let payload: BodyInit | undefined;
  if (body instanceof FormData) payload = body;
  else if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  const res = await fetch(`/api${url}`, { method, headers, body: payload });
  if (!res.ok) {
    let msg = `Xato ${res.status}`;
    try {
      const j = await res.json();
      msg = Array.isArray(j.message) ? j.message.join(', ') : j.message || msg;
    } catch {
      /* empty */
    }
    throw new ApiError(res.status, msg);
  }
  return res.json() as Promise<T>;
}

export const api = {
  me: () => req<{ id: number; first_name?: string; role: Role }>('GET', '/me'),

  bootstrap: () => req<{ categories: Category[]; items: MenuItem[] }>('GET', '/menu/bootstrap'),
  archived: () => req<MenuItem[]>('GET', '/menu?archived=true'),
  createItem: (d: Partial<MenuItem>) => req<MenuItem>('POST', '/menu', d),
  updateItem: (id: number, d: Partial<MenuItem>) => req<MenuItem>('PATCH', `/menu/${id}`, d),
  archiveItem: (id: number) => req('DELETE', `/menu/${id}`),
  restoreItem: (id: number) => req('POST', `/menu/${id}/restore`),
  setToday: (ids: number[]) => req<MenuItem[]>('POST', '/menu/today', { ids }),

  createCategory: (name: string, icon?: string) => req<Category>('POST', '/categories', { name, icon }),
  updateCategory: (id: number, d: Partial<Category>) => req<Category>('PATCH', `/categories/${id}`, d),
  deleteCategory: (id: number) => req('DELETE', `/categories/${id}`),
  reorderCategories: (ids: number[]) => req<Category[]>('POST', '/categories/reorder', { ids }),

  syncOrders: (orders: OrderPayload[]) => req<{ saved: string[]; skipped: string[] }>('POST', '/orders/sync', { orders }),
  orders: (date: string) => req<ServerOrder[]>('GET', `/orders?date=${date}`),
  cancelOrder: (id: string, reason: string) => req<ServerOrder>('POST', `/orders/${id}/cancel`, { reason }),

  customers: () => req<{ customers: Customer[]; totalDebt: number }>('GET', '/customers'),
  customer: (id: number) => req<{ customer: Customer; debt: number; history: CustomerHistoryRow[] }>('GET', `/customers/${id}`),
  createCustomer: (d: { name: string; phone?: string }) => req<Customer>('POST', '/customers', d),
  updateCustomer: (id: number, d: Partial<Pick<Customer, 'name' | 'phone' | 'note' | 'archived'>>) => req<Customer>('PATCH', `/customers/${id}`, d),
  payDebt: (id: number, amount: number, method: 'cash' | 'card') =>
    req<{ debt: number }>('POST', `/customers/${id}/payments`, { amount, method }),
  cancelPayment: (pid: number, reason: string) => req<{ debt: number }>('POST', `/customers/payments/${pid}/cancel`, { reason }),

  expenses: (from: string, to: string) => req<{ total: number; items: Expense[] }>('GET', `/expenses?from=${from}&to=${to}`),
  addExpensesText: (text: string) => req<{ total: number; items: Expense[] }>('POST', '/expenses/text', { text }),
  deleteExpense: (id: number) => req('DELETE', `/expenses/${id}`),

  summary: (from: string, to: string) => req<Summary>('GET', `/reports/summary?from=${from}&to=${to}`),
  sendReport: (from: string, to: string, kind: 'excel' | 'text') => req('POST', '/bot/send-report', { from, to, kind }),

  currentShift: () => req<ShiftCurrent>('GET', '/shifts/current'),
  closeShift: (countedCash: number) => req<{ diff: number; expectedCash: number }>('POST', '/shifts/close', { countedCash }),

  aiStatus: () => req<{ stt: boolean; llm: boolean }>('GET', '/ai/status'),
  parseMenu: (text: string) => req<Draft>('POST', '/ai/parse', { text }),
  parseVoice: (wav: Blob) => {
    const f = new FormData();
    f.append('file', wav, 'voice.wav');
    return req<Draft>('POST', '/ai/voice', f);
  },
  draft: (id: number) => req<Draft>('GET', `/ai/drafts/${id}`),
  applyDraft: (id: number, items: DraftItem[], replaceToday: boolean) =>
    req<{ created: number; updated: number }>('POST', `/ai/drafts/${id}/apply`, { items, replaceToday }),
  cancelDraft: (id: number) => req('POST', `/ai/drafts/${id}/cancel`),

  /** Backup faylini yuklab olish (brauzerda) */
  backupBlob: async () => {
    const res = await fetch('/api/backup', { headers: { Authorization: `tma ${tg?.initData ?? ''}` } });
    if (!res.ok) throw new ApiError(res.status, `Backup xato ${res.status}`);
    const name = res.headers.get('Content-Disposition')?.match(/filename="(.+)"/)?.[1] ?? 'oshxona-backup.json.gz';
    return { blob: await res.blob(), name };
  },

  upload: (file: Blob) => {
    const f = new FormData();
    f.append('file', file, 'photo.jpg');
    return req<{ url: string }>('POST', '/uploads', f);
  },
};

/** Rasmni yuklashdan oldin kichraytirish (telefon kamerasi 4-5 MB beradi) */
export async function resizeImage(file: File, max = 600): Promise<Blob> {
  const img = await createImageBitmap(file);
  const scale = Math.min(1, max / Math.max(img.width, img.height));
  const c = document.createElement('canvas');
  c.width = Math.round(img.width * scale);
  c.height = Math.round(img.height * scale);
  c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
  return new Promise((r) => c.toBlob((b) => r(b!), 'image/jpeg', 0.82));
}
