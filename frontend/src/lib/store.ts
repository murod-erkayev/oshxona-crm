import { useSyncExternalStore } from 'react';
import { api, ApiError, Category, Customer, MenuItem, OrderPayload, Role } from './api';
import { lineTotal } from './money';

/**
 * Ilova holati:
 *  - menyu (localStorage'da keshlanadi — internet yo'q bo'lsa ham kassa ochiladi)
 *  - cheklar navbati (offline-first: chek avval telefonga yoziladi, keyin fonda serverga)
 */

const MENU_KEY = 'ok_menu_v1';
const QUEUE_KEY = 'ok_queue_v1';
const TODAY_KEY = 'ok_today_v1';
const ROLE_KEY = 'ok_role_v1';
const CUSTOMERS_KEY = 'ok_customers_v1';
interface QueuedOrder {
  order: OrderPayload;
}

interface State {
  /** Faqat ko'rinish uchun — haqiqiy ruxsatni server tekshiradi. null — hali noma'lum */
  role: Role | null;
  categories: Category[];
  items: MenuItem[];
  loaded: boolean;
  queue: QueuedOrder[];
  online: boolean;
  syncing: boolean;
  lastError: string | null;
  /** Shu qurilmadagi bugungi savdo (tezkor ko'rsatkich uchun) */
  today: { date: string; total: number; count: number };
}

function read<T>(key: string, fallback: T): T {
  try {
    const v = localStorage.getItem(key);
    return v ? (JSON.parse(v) as T) : fallback;
  } catch {
    return fallback;
  }
}
function write(key: string, v: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(v));
  } catch {
    /* storage to'lgan yoki yopiq — e'tiborsiz */
  }
}

const cachedMenu = read<{ categories: Category[]; items: MenuItem[] } | null>(MENU_KEY, null);
const todayKey = new Date().toDateString();
const savedToday = read(TODAY_KEY, { date: todayKey, total: 0, count: 0 });

let state: State = {
  role: read<Role | null>(ROLE_KEY, null),
  categories: cachedMenu?.categories ?? [],
  items: cachedMenu?.items ?? [],
  loaded: !!cachedMenu,
  queue: read<QueuedOrder[]>(QUEUE_KEY, []),
  online: navigator.onLine,
  syncing: false,
  lastError: null,
  today: savedToday.date === todayKey ? savedToday : { date: todayKey, total: 0, count: 0 },
};

const listeners = new Set<() => void>();
function set(patch: Partial<State>) {
  state = { ...state, ...patch };
  if (patch.queue) write(QUEUE_KEY, state.queue);
  if (patch.today) write(TODAY_KEY, state.today);
  if (patch.categories || patch.items) write(MENU_KEY, { categories: state.categories, items: state.items });
  listeners.forEach((l) => l());
}

export function useStore<T>(sel: (s: State) => T): T {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => sel(state),
  );
}
export const getState = () => state;

// ------------------------------------------------------------------ Rol
export async function loadRole() {
  try {
    const { role } = await api.me();
    write(ROLE_KEY, role);
    set({ role });
  } catch (e) {
    if (e instanceof ApiError && (e.status === 401 || e.status === 403)) throw e;
    // Internet yo'q va rol hali noma'lum — kassa baribir ochilsin
    if (!state.role) set({ role: 'kassir' });
  }
}
export const isAdmin = (r: Role | null) => r === 'admin' || r === 'superadmin';

// ------------------------------------------------------------------ Menyu
export async function loadMenu() {
  try {
    const d = await api.bootstrap();
    set({ categories: d.categories, items: d.items, loaded: true, lastError: null });
  } catch (e) {
    set({ loaded: true, lastError: (e as Error).message });
    throw e;
  }
}

export function upsertItem(item: MenuItem) {
  const items = state.items.some((i) => i.id === item.id)
    ? state.items.map((i) => (i.id === item.id ? item : i))
    : [...state.items, item];
  set({ items: items.filter((i) => !i.archived) });
}
export function removeItem(id: number) {
  set({ items: state.items.filter((i) => i.id !== id) });
}
export function setItems(items: MenuItem[]) {
  set({ items: items.filter((i) => !i.archived) });
}
export function setCategories(categories: Category[]) {
  set({ categories });
}

// ------------------------------------------------------------------ Mijozlar (nasiya)
/** Internet yo'q bo'lsa ham nasiyaga yozish uchun — oxirgi ro'yxat keshlanadi */
export function cachedCustomers(): Customer[] {
  return read<Customer[]>(CUSTOMERS_KEY, []);
}
export async function loadCustomers(): Promise<Customer[]> {
  try {
    const r = await api.customers();
    write(CUSTOMERS_KEY, r.customers);
    return r.customers;
  } catch {
    return cachedCustomers();
  }
}

// ------------------------------------------------------------------ Cheklar navbati
export function enqueueOrder(order: OrderPayload) {
  const total = order.items.reduce((s, i) => s + lineTotal(i.price, i.halfPrice, i.qty), 0);
  set({
    queue: [...state.queue, { order }],
    today: { ...state.today, total: state.today.total + total, count: state.today.count + 1 },
  });
  void flush();
}

/** Shu telefonda urilgan bugungi chek bekor qilindi */
export function uncountToday(total: number) {
  const t = state.today;
  set({ today: { ...t, total: Math.max(0, t.total - total), count: Math.max(0, t.count - 1) } });
}

let flushing = false;
export async function flush() {
  if (flushing) return;
  const ready = state.queue.map((q) => q.order);
  if (!ready.length) return;
  flushing = true;
  let ok = false;
  set({ syncing: true });
  try {
    const r = await api.syncOrders(ready);
    const done = new Set([...r.saved, ...r.skipped]);
    set({ queue: state.queue.filter((q) => !done.has(q.order.id)), online: true, lastError: null });
    ok = true;
    // Porsiyasi hisoblanadigan ovqat sotilgan bo'lsa — qoldiqni serverdan yangilaymiz
    const tracked = new Set(state.items.filter((i) => i.stock !== null).map((i) => i.id));
    if (r.saved.length && ready.some((o) => o.items.some((i) => i.menuItemId && tracked.has(i.menuItemId)))) {
      loadMenu().catch(() => undefined);
    }
  } catch (e) {
    set({ lastError: (e as Error).message });
  } finally {
    flushing = false;
    set({ syncing: false });
    // Yuborish paytida yangi chek urilgan bo'lsa — kutmasdan uni ham yuboramiz
    if (ok && state.queue.length) void flush();
  }
}

// Fonda: har 5 soniyada va internet qaytganda
setInterval(flush, 5000);
window.addEventListener('online', () => {
  set({ online: true });
  flush();
});
window.addEventListener('offline', () => set({ online: false }));
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') flush();
});
