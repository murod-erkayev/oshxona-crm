import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, ServerOrder } from '../lib/api';
import { fmt, fmtQty, localDate } from '../lib/money';
import { flush, uncountToday, useStore } from '../lib/store';
import { alertDialog, haptic, tg } from '../lib/tg';
import { Icon, PayLabel } from '../components/Icon';
import { ReasonSheet } from '../components/ReasonSheet';
import { useBack } from '../lib/back';

type Filter = 'all' | 'cash' | 'card' | 'debt' | 'canceled';

const time = (iso: string) => new Date(iso).toLocaleTimeString('uz-UZ', { hour: '2-digit', minute: '2-digit' });
const shiftDate = (d: string, days: number) => localDate(new Date(new Date(`${d}T12:00:00`).getTime() + days * 86400000));

function dayLabel(d: string): string {
  const today = localDate();
  if (d === today) return 'Bugun';
  if (d === shiftDate(today, -1)) return 'Kecha';
  const [y, m, dd] = d.split('-');
  return `${dd}.${m}.${y}`;
}

/** Kunlik cheklar: qaysi ovqat, qaysi vaqtda, qanday to'lov bilan sotilgan */
export function Cheklar() {
  const pending = useStore((s) => s.queue.length);
  const todayCount = useStore((s) => s.today.count);
  const [date, setDate] = useState(localDate());
  const [filter, setFilter] = useState<Filter>('all');
  const [orders, setOrders] = useState<ServerOrder[] | null>(null);
  const [open, setOpen] = useState<ServerOrder | null>(null);
  const [canceling, setCanceling] = useState<ServerOrder | null>(null);
  const [err, setErr] = useState('');
  const isToday = date === localDate();

  const load = useCallback(async () => {
    setErr('');
    try {
      await flush();
      setOrders(await api.orders(date));
    } catch (e) {
      setErr((e as Error).message);
    }
  }, [date]);

  useEffect(() => {
    load();
  }, [load, todayCount]);

  // Chek raqami — kun ichidagi tartib bo'yicha (birinchi chek = #1)
  const numbered = useMemo(() => {
    const asc = [...(orders ?? [])].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    const no = new Map(asc.map((o, i) => [o.id, i + 1]));
    return (orders ?? []).map((o) => ({ ...o, no: no.get(o.id)! }));
  }, [orders]);

  const active = numbered.filter((o) => !o.canceled);
  const cash = active.filter((o) => o.paymentType === 'cash').reduce((s, o) => s + o.total, 0);
  const card = active.filter((o) => o.paymentType === 'card').reduce((s, o) => s + o.total, 0);
  const debt = active.filter((o) => o.paymentType === 'debt').reduce((s, o) => s + o.total, 0);
  const canceledCount = numbered.length - active.length;
  const shown = numbered.filter((o) => filter === 'all' || (filter === 'canceled' ? o.canceled : o.paymentType === filter));

  const cancel = async (o: ServerOrder, reason: string) => {
    try {
      await api.cancelOrder(o.id, reason);
      haptic.success();
      // Tepadagi "Bugun" — shu telefonda urilgan cheklar
      if (isToday && o.createdBy === tg?.initDataUnsafe.user?.id) uncountToday(o.total);
      setCanceling(null);
      setOpen(null);
      load();
    } catch (e) {
      alertDialog((e as Error).message);
    }
  };

  return (
    <div className="page">
      <div className="day-nav">
        <button className="icon-btn" onClick={() => setDate(shiftDate(date, -1))} aria-label="Oldingi kun"><Icon n="left" /></button>
        <label className="day-label">
          {dayLabel(date)}
          <input type="date" value={date} max={localDate()} onChange={(e) => e.target.value && setDate(e.target.value)} />
        </label>
        <button className="icon-btn" disabled={isToday} onClick={() => setDate(shiftDate(date, 1))} aria-label="Keyingi kun"><Icon n="right" /></button>
      </div>

      {pending > 0 && <p className="warn"><Icon n="clock" /> {pending} ta chek hali serverga yuborilmagan</p>}
      {err && <p className="warn">{err}</p>}

      <div className="mini-stats">
        <div><small><Icon n="receipt" /> Cheklar</small><b>{active.length}</b></div>
        <div><small><Icon n="cash" /> Naqd</small><b>{fmt(cash)}</b></div>
        <div><small><Icon n="card" /> Karta</small><b>{fmt(card)}</b></div>
        {debt > 0 && <div><small><Icon n="book" /> Nasiya</small><b>{fmt(debt)}</b></div>}
      </div>

      <div className="chips">
        {(['all', 'cash', 'card', 'debt', 'canceled'] as Filter[]).map((k) => (
          <button key={k} className={`chip ${filter === k ? 'active' : ''}`} onClick={() => setFilter(k)}>
            {k === 'all' ? 'Hammasi' : k === 'canceled' ? <><Icon n="undo" /> Bekor{canceledCount ? ` (${canceledCount})` : ''}</> : <PayLabel type={k} />}
          </button>
        ))}
      </div>

      {!orders && !err && <p className="muted">Yuklanmoqda...</p>}
      {orders && !shown.length && <p className="empty">{filter === 'canceled' ? "Bekor qilingan chek yo'q" : "Bu kunda chek yo'q"}</p>}

      <div className="receipts">
        {shown.map((o) => (
          <button key={o.id} className={`receipt-row ${o.canceled ? 'canceled' : ''}`} onClick={() => setOpen(o)}>
            <div className="receipt-time">
              <b>{time(o.createdAt)}</b>
              <small>#{o.no}</small>
            </div>
            <div className="receipt-items">
              {o.customer && <b className="debt-name">{o.customer.name}: </b>}
              {o.items.map((i) => `${i.name}${Number(i.qty) !== 1 ? ` ×${fmtQty(Number(i.qty))}` : ''}`).join(', ')}
              {o.canceled && <small className="cancel-who"><Icon n="user" /> {o.canceledByName ?? "noma'lum"}{o.cancelReason ? ` · ${o.cancelReason}` : ''}</small>}
            </div>
            <div className={`receipt-sum ${o.paymentType}`}>
              <b>{fmt(o.total)}</b>
              <small>{o.canceled ? 'bekor' : <PayLabel type={o.paymentType} />}</small>
            </div>
          </button>
        ))}
      </div>

      {open && (
        <ReceiptSheet
          order={open}
          no={numbered.find((o) => o.id === open.id)?.no ?? 0}
          onCancel={() => setCanceling(open)}
          onClose={() => setOpen(null)}
        />
      )}
      {canceling && (
        <ReasonSheet
          title={`Chek bekor qilinsinmi? (${fmt(canceling.total)} so'm)`}
          onSubmit={(r) => cancel(canceling, r)}
          onClose={() => setCanceling(null)}
        />
      )}
    </div>
  );
}

function ReceiptSheet({ order: o, no, onCancel, onClose }: { order: ServerOrder; no: number; onCancel: () => void; onClose: () => void }) {
  useBack(onClose);
  const d = new Date(o.createdAt);
  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" onClick={(e) => e.stopPropagation()}>
        <div className="receipt-head">
          <h3>Chek #{no}</h3>
          {o.canceled && <span className="tag tag-danger">bekor qilingan</span>}
        </div>
        <div className="receipt-meta">
          <span><Icon n="calendar" /> {d.toLocaleDateString('uz-UZ')}</span>
          <span><Icon n="clock" /> {d.toLocaleTimeString('uz-UZ', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</span>
          <span className={`pay-tag ${o.paymentType}`}><PayLabel type={o.paymentType} />{o.customer ? ` · ${o.customer.name}` : ''}</span>
          {o.createdByName && <span><Icon n="user" /> {o.createdByName}</span>}
        </div>
        {o.canceled && (
          <p className="warn">
            <Icon n="undo" /> Bekor qilingan{o.canceledAt ? ` ${time(o.canceledAt)} da` : ''}
            <br />Kim: <b>{o.canceledByName ?? "noma'lum"}</b>
            {o.cancelReason ? <><br />Sabab: <b>{o.cancelReason}</b></> : null}
          </p>
        )}

        <table className="tbl receipt-tbl">
          <tbody>
            {o.items.map((i, n) => (
              <tr key={n}>
                <td>
                  {i.name}
                  <br />
                  <small className="muted">{fmtQty(Number(i.qty))} × {fmt(i.price)}{Number(i.qty) % 1 ? ` (yarim: ${fmt(i.halfPrice ?? Math.round(i.price / 2))})` : ''}</small>
                </td>
                <td className="num"><b>{fmt(i.lineTotal)}</b></td>
              </tr>
            ))}
            <tr className="receipt-total">
              <td>Jami</td>
              <td className="num">{fmt(o.total)} so'm</td>
            </tr>
          </tbody>
        </table>
        {o.note && <p className="muted"><Icon n="note" /> {o.note}</p>}

        <div className="row-btns">
          <button className="btn" onClick={onClose}>Yopish</button>
          {!o.canceled && <button className="btn btn-danger" onClick={onCancel}><Icon n="undo" /> Bekor qilish</button>}
        </div>
      </div>
    </div>
  );
}
