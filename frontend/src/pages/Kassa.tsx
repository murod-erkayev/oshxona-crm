import { useEffect, useMemo, useRef, useState } from 'react';
import { api, Customer, MenuItem, PaymentType } from '../lib/api';
import { fmt, fmtQty, lineTotal, uuid } from '../lib/money';
import { enqueueOrder, isAdmin, setCategories, upsertItem, useStore } from '../lib/store';
import { alertDialog, haptic, tg } from '../lib/tg';
import { Numpad } from '../components/Numpad';
import { CustomerPicker } from '../components/CustomerPicker';
import { useBack } from '../lib/back';

interface CartLine {
  key: string;
  menuItemId: number | null;
  name: string;
  price: number;
  halfPrice: number | null;
  qty: number;
}

/** To'lov tugmasi bosilgan, kassir hali "Ha" demagan */
interface Confirm {
  pay: PaymentType;
  customer?: Customer;
}

const PAY_NAME: Record<PaymentType, string> = { cash: 'Naqd', card: 'Karta', debt: 'Nasiya' };

const PAY_ICON: Record<PaymentType, string> = { cash: '💵', card: '💳', debt: '📒' };

const TODAY_TAB = -1;

export function Kassa() {
  const categories = useStore((s) => s.categories);
  const items = useStore((s) => s.items);
  const admin = isAdmin(useStore((s) => s.role));
  const [tab, setTab] = useState<number>(TODAY_TAB);
  const [cart, setCart] = useState<CartLine[]>([]);
  const [numpad, setNumpad] = useState(false);
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [saved, setSaved] = useState('');
  const [saveTpl, setSaveTpl] = useState(false);
  const [picker, setPicker] = useState(false);
  const savedTimer = useRef<number>();
  useBack(() => setConfirm(null), !!confirm);

  const todayItems = useMemo(() => items.filter((i) => i.isToday), [items]);
  // Bugungi menyu bo'sh bo'lsa — birinchi kategoriyani ochamiz
  useEffect(() => {
    if (tab === TODAY_TAB && !todayItems.length && categories.length) setTab(categories[0].id);
  }, [todayItems.length, categories, tab]);

  const visible = tab === TODAY_TAB ? todayItems : items.filter((i) => i.categoryId === tab);
  const qtyOf = useMemo(() => {
    const m = new Map<number, number>();
    cart.forEach((l) => l.menuItemId && m.set(l.menuItemId, (m.get(l.menuItemId) ?? 0) + l.qty));
    return m;
  }, [cart]);
  const total = cart.reduce((s, l) => s + lineTotal(l.price, l.halfPrice, l.qty), 0);

  // Savat bo'sh bo'lmasa — tasodifan yopib qo'ymaslik uchun
  useEffect(() => {
    if (cart.length) tg?.enableClosingConfirmation();
    else tg?.disableClosingConfirmation();
  }, [cart.length]);

  // ---------------------------------------------------------------- amallar
  const add = (m: MenuItem, step = 1) => {
    haptic.tap();
    setCart((c) => {
      const i = c.findIndex((l) => l.menuItemId === m.id);
      if (i >= 0) return c.map((l, k) => (k === i ? { ...l, qty: l.qty + step } : l));
      return [...c, { key: `m${m.id}`, menuItemId: m.id, name: m.name, price: m.price, halfPrice: m.halfPrice, qty: step }];
    });
  };

  const change = (key: string, delta: number) => {
    haptic.select();
    setCart((c) => c.map((l) => (l.key === key ? { ...l, qty: l.qty + delta } : l)).filter((l) => l.qty > 0));
  };

  const addCustom = (sum: number, name: string) => {
    setCart((c) => [...c, { key: uuid(), menuItemId: null, name, price: sum, halfPrice: null, qty: 1 }]);
    setNumpad(false);
  };

  const pay = (pay: PaymentType, customer?: Customer) => {
    if (!cart.length) return;
    if (pay === 'debt' && !customer) return setPicker(true);
    setPicker(false);
    haptic.medium();
    setConfirm({ pay, customer });
  };

  const commit = () => {
    if (!confirm || !cart.length) return;
    const { pay, customer } = confirm;
    enqueueOrder({
      id: uuid(),
      paymentType: pay,
      customerId: customer?.id ?? null,
      createdAt: new Date().toISOString(),
      items: cart.map(({ menuItemId, name, price, halfPrice, qty }) => ({ menuItemId, name, price, halfPrice, qty })),
    });
    haptic.success();
    setConfirm(null);
    setCart([]);
    setSaved(`${fmt(total)} · ${PAY_NAME[pay]}${customer ? ` · ${customer.name}` : ''}`);
    window.clearTimeout(savedTimer.current);
    savedTimer.current = window.setTimeout(() => setSaved(''), 1500);
  };

  // Uzoq bosish = yarim porsiya qo'shish
  const press = useLongPress();

  // ---------------------------------------------------------------- render
  return (
    <div className="kassa">
      <div className="tabs">
        {todayItems.length > 0 && (
          <button className={`tab ${tab === TODAY_TAB ? 'active' : ''}`} onClick={() => setTab(TODAY_TAB)}>
            ⭐ Bugun
          </button>
        )}
        {categories.map((c) => (
          <button key={c.id} className={`tab ${tab === c.id ? 'active' : ''}`} onClick={() => setTab(c.id)}>
            {c.icon ? `${c.icon} ` : ''}
            {c.name}
          </button>
        ))}
      </div>

      <div className={`grid ${tab === TODAY_TAB ? 'grid-big' : ''}`}>
        {visible.map((m) => {
          const q = qtyOf.get(m.id);
          const soldOut = m.stock !== null && m.stock <= 0;
          return (
            <button
              key={m.id}
              className={`tile ${q ? 'in-cart' : ''} ${soldOut ? 'sold-out' : ''}`}
              {...press(() => add(m, 1), () => add(m, 0.5))}
            >
              {m.photoUrl && <img src={m.photoUrl} alt="" loading="lazy" />}
              <span className="tile-name">{m.name}</span>
              <span className="tile-price">{fmt(m.price)}</span>
              {m.stock !== null && <span className="tile-stock">{m.stock} qoldi</span>}
              {q ? <span className="badge">{fmtQty(q)}</span> : null}
            </button>
          );
        })}
        {!visible.length && <div className="empty">Bu bo'limda ovqat yo'q. "Menyu" bo'limidan qo'shing.</div>}
      </div>

      {/* ------------------------------------------------ savat */}
      <div className="cart">
        {cart.length > 0 && (
          <div className="cart-lines">
            {cart.map((l) => (
              <div className="line" key={l.key}>
                <div className="line-name">
                  {l.name}
                  <small>{fmt(lineTotal(l.price, l.halfPrice, l.qty))}</small>
                </div>
                <div className="stepper">
                  <button onClick={() => change(l.key, -0.5)}>−½</button>
                  <span>{fmtQty(l.qty)}</span>
                  <button onClick={() => change(l.key, 0.5)}>+½</button>
                  <button className="plus1" onClick={() => change(l.key, 1)}>+1</button>
                </div>
              </div>
            ))}
          </div>
        )}

        <div className="cart-bar">
          <button className="icon-btn" onClick={() => setNumpad(true)} title="Kalkulyator">🧮</button>
          {admin && cart.length > 1 && (
            <button className="icon-btn" onClick={() => setSaveTpl(true)} title="Shablon qilib saqlash">📌</button>
          )}
          {cart.length > 0 && (
            <button className="icon-btn" onClick={() => { haptic.medium(); setCart([]); }} title="Tozalash">🗑</button>
          )}
          <div className="cart-total">
            <small>Jami</small>
            {fmt(total)}
          </div>
        </div>
        <div className="pay-row">
          <button className="pay pay-cash" disabled={!cart.length} onClick={() => pay('cash')}>💵 NAQD</button>
          <button className="pay pay-card" disabled={!cart.length} onClick={() => pay('card')}>💳 KARTA</button>
          <button className="pay pay-debt" disabled={!cart.length} onClick={() => pay('debt')}>📒<small>NASIYA</small></button>
        </div>
      </div>

      {saved && <div className="toast" role="status">✅ {saved}</div>}

      {confirm && (
        <div className="sheet-backdrop confirm-backdrop" onClick={() => setConfirm(null)}>
          <div className="confirm" role="dialog" aria-modal="true" aria-label="To'lovni tasdiqlash" onClick={(e) => e.stopPropagation()}>
            <span className={`confirm-pay ${confirm.pay}`}>{PAY_ICON[confirm.pay]} {PAY_NAME[confirm.pay]}</span>
            <div className="confirm-sum">{fmt(total)} <small>so'm</small></div>
            {confirm.customer && <div className="confirm-customer">{confirm.customer.name} qarziga yoziladi</div>}
            <ul className="confirm-items">
              {cart.map((l) => (
                <li key={l.key}>
                  <span>{l.name} × {fmtQty(l.qty)}</span>
                  <b>{fmt(lineTotal(l.price, l.halfPrice, l.qty))}</b>
                </li>
              ))}
            </ul>
            <h3>Tasdiqlaysizmi?</h3>
            <div className="confirm-btns">
              <button className="confirm-no" onClick={() => setConfirm(null)}>Yo'q</button>
              <button className={`confirm-yes ${confirm.pay}`} autoFocus onClick={commit}>Ha, saqlash</button>
            </div>
          </div>
        </div>
      )}

      {picker && <CustomerPicker total={total} onPick={(c) => pay('debt', c)} onClose={() => setPicker(false)} />}
      {numpad && <Numpad onDone={addCustom} onClose={() => setNumpad(false)} />}
      {saveTpl && (
        <SaveTemplate
          lines={cart}
          total={total}
          onClose={() => setSaveTpl(false)}
          onSaved={(m) => {
            upsertItem(m);
            setCart([{ key: `m${m.id}`, menuItemId: m.id, name: m.name, price: m.price, halfPrice: null, qty: 1 }]);
            setSaveTpl(false);
          }}
        />
      )}
    </div>
  );
}

/** Savatdagi aralash ovqatni bitta tugmaga aylantirish: "Osh + sho'rva — 62 000" */
function SaveTemplate({ lines, total, onClose, onSaved }: { lines: CartLine[]; total: number; onClose: () => void; onSaved: (m: MenuItem) => void }) {
  useBack(onClose);
  const categories = useStore((s) => s.categories);
  const [name, setName] = useState(lines.map((l) => l.name).join(' + ').slice(0, 80));
  const [busy, setBusy] = useState(false);

  const save = async () => {
    setBusy(true);
    try {
      let cat = categories.find((c) => /aralash/i.test(c.name));
      if (!cat) cat = await api.createCategory('Aralash', '🍱');
      const m = await api.createItem({ name, price: total, categoryId: cat.id });
      if (!categories.some((c) => c.id === cat!.id)) setCategories([...categories, cat]);
      haptic.success();
      onSaved(m);
    } catch (e) {
      alertDialog((e as Error).message);
      setBusy(false);
    }
  };

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" onClick={(e) => e.stopPropagation()}>
        <h3>📌 Shablon qilib saqlash</h3>
        <p className="muted">Keyingi safar bitta bosish bilan qo'shiladi. Narxi: <b>{fmt(total)}</b></p>
        <input className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} />
        <div className="row-btns">
          <button className="btn" onClick={onClose}>Bekor</button>
          <button className="btn btn-primary" disabled={busy || !name.trim()} onClick={save}>Saqlash</button>
        </div>
      </div>
    </div>
  );
}

/** Oddiy bosish va uzoq bosishni (450ms) ajratadi */
function useLongPress() {
  const timer = useRef<number>();
  const fired = useRef(false);
  return (onTap: () => void, onLong: () => void) => ({
    onPointerDown: () => {
      fired.current = false;
      timer.current = window.setTimeout(() => {
        fired.current = true;
        onLong();
      }, 450);
    },
    onPointerUp: () => {
      window.clearTimeout(timer.current);
      if (!fired.current) onTap();
    },
    onPointerLeave: () => window.clearTimeout(timer.current),
    onPointerCancel: () => window.clearTimeout(timer.current),
    onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
  });
}
