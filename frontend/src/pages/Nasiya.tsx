import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, Customer, CustomerHistoryRow } from '../lib/api';
import { fmt, parseSum } from '../lib/money';
import { flush, isAdmin, useStore } from '../lib/store';
import { alertDialog, haptic } from '../lib/tg';
import { ReasonSheet } from '../components/ReasonSheet';
import { useBack } from '../lib/back';
import { Icon } from '../components/Icon';

const dt = (iso: string) => {
  const d = new Date(iso);
  return `${d.toLocaleDateString('uz-UZ', { day: '2-digit', month: '2-digit' })} ${d.toLocaleTimeString('uz-UZ', { hour: '2-digit', minute: '2-digit' })}`;
};

/** Qarz daftari: kim qancha qarz, to'lov qabul qilish, tarix */
export function Nasiya() {
  const [data, setData] = useState<{ customers: Customer[]; totalDebt: number } | null>(null);
  const [q, setQ] = useState('');
  const [onlyDebt, setOnlyDebt] = useState(true);
  const [openId, setOpenId] = useState<number | null>(null);
  const [adding, setAdding] = useState(false);
  const [err, setErr] = useState('');

  const load = useCallback(async () => {
    setErr('');
    try {
      await flush();
      setData(await api.customers());
    } catch (e) {
      setErr((e as Error).message);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const shown = useMemo(() => {
    const n = q.trim().toLowerCase();
    return (data?.customers ?? [])
      .filter((c) => !onlyDebt || c.debt > 0 || n)
      .filter((c) => !n || c.name.toLowerCase().includes(n) || (c.phone ?? '').includes(n));
  }, [data, q, onlyDebt]);

  return (
    <div className="page">
      <div className="stat big debt-total">
        <small><Icon n="book" /> Jami qarz</small>
        {fmt(data?.totalDebt ?? 0)}
        <small>{data ? `${data.customers.filter((c) => c.debt > 0).length} ta qarzdor` : ''}</small>
      </div>

      {err && <p className="warn">{err}</p>}

      <div className="search-row">
        <input className="input" placeholder="Ism yoki telefon" value={q} onChange={(e) => setQ(e.target.value)} />
        <button className="btn btn-primary" onClick={() => setAdding(true)} aria-label="Yangi mijoz"><Icon n="plus" /></button>
      </div>
      <div className="chips">
        <button className={`chip ${onlyDebt ? 'active' : ''}`} onClick={() => setOnlyDebt(true)}>Qarzdorlar</button>
        <button className={`chip ${!onlyDebt ? 'active' : ''}`} onClick={() => setOnlyDebt(false)}>Hamma mijozlar</button>
      </div>

      {data && !shown.length && (
        <p className="empty">{onlyDebt ? "Qarzdorlar yo'q" : "Mijoz yo'q. Kassada «Nasiya» bosilganda qo'shiladi."}</p>
      )}

      <div className="receipts">
        {shown.map((c) => (
          <button key={c.id} className="receipt-row" onClick={() => setOpenId(c.id)}>
            <div className="receipt-items">
              <b>{c.name}</b>
              <br />
              <small className="muted">
                {c.phone ?? ''}
                {c.lastOrderAt ? `${c.phone ? ' · ' : ''}oxirgi: ${dt(c.lastOrderAt)}` : ''}
              </small>
            </div>
            <div className="receipt-sum">
              <b className={c.debt > 0 ? 'debt-red' : ''}>{fmt(c.debt)}</b>
              <small className="muted">{c.debt > 0 ? 'qarz' : c.debt < 0 ? 'avans' : "qarzi yo'q"}</small>
            </div>
          </button>
        ))}
      </div>

      {openId !== null && <CustomerSheet id={openId} onClose={() => { setOpenId(null); load(); }} />}
      {adding && <NewCustomer onClose={() => setAdding(false)} onSaved={() => { setAdding(false); load(); }} />}
    </div>
  );
}

function CustomerSheet({ id, onClose }: { id: number; onClose: () => void }) {
  useBack(onClose);
  const [d, setD] = useState<{ customer: Customer; debt: number; history: CustomerHistoryRow[] } | null>(null);
  const [amount, setAmount] = useState('');
  const [busy, setBusy] = useState(false);
  const [cancelRow, setCancelRow] = useState<CustomerHistoryRow | null>(null);
  const [edit, setEdit] = useState(false);
  const admin = isAdmin(useStore((s) => s.role));

  const load = useCallback(() => api.customer(id).then(setD).catch((e) => alertDialog(e.message)), [id]);
  useEffect(() => {
    load();
  }, [load]);

  const pay = async (method: 'cash' | 'card') => {
    const sum = parseSum(amount);
    if (!sum) return;
    setBusy(true);
    try {
      await api.payDebt(id, sum, method);
      haptic.success();
      setAmount('');
      await load();
    } catch (e) {
      alertDialog((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const cancelPayment = async (reason: string) => {
    if (!cancelRow) return;
    await api.cancelPayment(Number(cancelRow.id), reason);
    setCancelRow(null);
    await load();
  };

  if (!d) return null;
  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet sheet-tall" onClick={(e) => e.stopPropagation()}>
        <div className="receipt-head">
          <h3><Icon n="book" /> {d.customer.name}</h3>
          {admin && <button className="link" onClick={() => setEdit(true)} aria-label="Tahrirlash"><Icon n="edit" /></button>}
        </div>
        {d.customer.phone && (
          <p className="muted"><Icon n="phone" /> <a href={`tel:${d.customer.phone}`}>{d.customer.phone}</a></p>
        )}

        <div className="stat big">
          <small>{d.debt >= 0 ? 'Qarz' : 'Avans (ortiqcha to\'lagan)'}</small>
          <span className={d.debt > 0 ? 'debt-red' : ''}>{fmt(Math.abs(d.debt))} so'm</span>
        </div>

        <label className="lbl">To'lov qabul qilish</label>
        <div className="search-row">
          <input
            className="input input-big"
            inputMode="numeric"
            placeholder="Summa"
            value={amount}
            onChange={(e) => setAmount(e.target.value ? fmt(parseSum(e.target.value)) : '')}
          />
          {d.debt > 0 && <button className="btn" onClick={() => setAmount(fmt(d.debt))}>Hammasi</button>}
        </div>
        <div className="pay-row">
          <button className="pay pay-cash" disabled={!amount || busy} onClick={() => pay('cash')}><Icon n="cash" /> Naqd</button>
          <button className="pay pay-card" disabled={!amount || busy} onClick={() => pay('card')}><Icon n="card" /> Karta</button>
        </div>

        <h3 className="history-title">Tarix</h3>
        {!d.history.length && <p className="muted">Hali yozuv yo'q</p>}
        {d.history.map((h) => (
          <div key={`${h.kind}${h.id}`} className={`history-row ${h.canceled ? 'canceled' : ''}`}>
            <div className="history-main">
              <small className="muted">{dt(h.at)}</small>
              <span>{h.kind === 'order' ? h.text : `To'lov · ${h.text}`}</span>
              {h.canceled && <small className="muted">bekor: {h.cancelReason}</small>}
            </div>
            <div className="history-sum">
              <b className={h.kind === 'order' ? 'debt-red' : 'paid-green'}>{h.kind === 'order' ? '+' : '−'}{fmt(h.amount)}</b>
              {admin && h.kind === 'payment' && !h.canceled && (
                <button className="link small" onClick={() => setCancelRow(h)}>bekor</button>
              )}
            </div>
          </div>
        ))}

        <button className="link center" onClick={onClose}>Yopish</button>
      </div>

      {cancelRow && (
        <ReasonSheet title={`To'lov bekor qilinsinmi? (${fmt(cancelRow.amount)})`} onSubmit={cancelPayment} onClose={() => setCancelRow(null)} />
      )}
      {edit && (
        <NewCustomer
          customer={d.customer}
          onClose={() => setEdit(false)}
          onSaved={() => { setEdit(false); load(); }}
        />
      )}
    </div>
  );
}

function NewCustomer({ customer, onClose, onSaved }: { customer?: Customer; onClose: () => void; onSaved: () => void }) {
  useBack(onClose);
  const [name, setName] = useState(customer?.name ?? '');
  const [phone, setPhone] = useState(customer?.phone ?? '');
  const [busy, setBusy] = useState(false);

  const save = async () => {
    setBusy(true);
    try {
      if (customer) await api.updateCustomer(customer.id, { name: name.trim(), phone: phone.trim() || null });
      else await api.createCustomer({ name: name.trim(), phone: phone.trim() || undefined });
      onSaved();
    } catch (e) {
      alertDialog((e as Error).message);
      setBusy(false);
    }
  };

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" onClick={(e) => e.stopPropagation()}>
        <h3>{customer ? 'Mijozni tahrirlash' : 'Yangi mijoz'}</h3>
        <label className="lbl">Ism</label>
        <input className="input" autoFocus maxLength={80} value={name} onChange={(e) => setName(e.target.value)} placeholder="Masalan: Akmal aka (do'kon)" />
        <label className="lbl">Telefon (ixtiyoriy)</label>
        <input className="input" inputMode="tel" maxLength={20} value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+998..." />
        <div className="row-btns">
          <button className="btn" onClick={onClose}>Bekor</button>
          <button className="btn btn-primary" disabled={busy || !name.trim()} onClick={save}>Saqlash</button>
        </div>
      </div>
    </div>
  );
}
