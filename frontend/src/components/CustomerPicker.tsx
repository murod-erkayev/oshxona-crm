import { useEffect, useMemo, useState } from 'react';
import { api, Customer } from '../lib/api';
import { fmt } from '../lib/money';
import { cachedCustomers, loadCustomers } from '../lib/store';
import { alertDialog } from '../lib/tg';
import { useBack } from '../lib/back';
import { Icon } from './Icon';

/** Kassada "📒 Nasiya" bosilganda: kimning hisobiga yoziladi */
export function CustomerPicker({ total, onPick, onClose }: { total: number; onPick: (c: Customer) => void; onClose: () => void }) {
  useBack(onClose);
  const [list, setList] = useState<Customer[]>(cachedCustomers());
  const [q, setQ] = useState('');
  const [adding, setAdding] = useState(false);
  const [phone, setPhone] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    loadCustomers().then(setList);
  }, []);

  const shown = useMemo(() => {
    const n = q.trim().toLowerCase();
    return n ? list.filter((c) => c.name.toLowerCase().includes(n) || (c.phone ?? '').includes(n)) : list;
  }, [list, q]);

  const create = async () => {
    setBusy(true);
    try {
      const c = await api.createCustomer({ name: q.trim(), phone: phone.trim() || undefined });
      onPick({ ...c, debt: 0, lastOrderAt: null });
    } catch (e) {
      alertDialog(`Mijoz qo'shilmadi (internet?): ${(e as Error).message}`);
      setBusy(false);
    }
  };

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet sheet-tall" onClick={(e) => e.stopPropagation()}>
        <h3><Icon n="book" /> Nasiyaga yozish — {fmt(total)} so'm</h3>
        <input className="input" autoFocus placeholder="Ism yoki telefon..." value={q} onChange={(e) => { setQ(e.target.value); setAdding(false); }} />

        <div className="picker-list">
          {shown.map((c) => (
            <button key={c.id} className="picker-row" onClick={() => onPick(c)}>
              <span>
                <b>{c.name}</b>
                {c.phone && <small className="muted"> · {c.phone}</small>}
              </span>
              <span className={c.debt > 0 ? 'debt-red' : 'muted'}>{c.debt > 0 ? `qarz ${fmt(c.debt)}` : "qarzi yo'q"}</span>
            </button>
          ))}
          {!shown.length && !q && <p className="muted">Hali mijoz yo'q. Ismini yozib qo'shing.</p>}
        </div>

        {q.trim() && !adding && !list.some((c) => c.name.toLowerCase() === q.trim().toLowerCase()) && (
          <button className="btn wide" onClick={() => setAdding(true)}><Icon n="plus" /> Yangi mijoz: «{q.trim()}»</button>
        )}
        {adding && (
          <div className="card">
            <label className="lbl">Telefon (ixtiyoriy)</label>
            <input className="input" inputMode="tel" placeholder="+998..." value={phone} onChange={(e) => setPhone(e.target.value)} />
            <button className="btn btn-primary wide" disabled={busy} onClick={create}>Qo'shish va nasiyaga yozish</button>
          </div>
        )}
        <button className="link center" onClick={onClose}>Bekor</button>
      </div>
    </div>
  );
}
