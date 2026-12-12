import { useCallback, useEffect, useState } from 'react';
import { api, Expense, ShiftCurrent, Summary } from '../lib/api';
import { fmt, fmtQty, localDate, parseSum } from '../lib/money';
import { flush, useStore } from '../lib/store';
import { BarChart, dayBars, hourBars, PayShare } from '../components/Charts';
import { alertDialog, confirmDialog, haptic } from '../lib/tg';
import { Icon } from '../components/Icon';

type Range = 'today' | 'yesterday' | 'week' | 'month' | 'custom';

function rangeDates(r: Range, cf: string, ct: string): [string, string] {
  const d = new Date();
  const back = (n: number) => localDate(new Date(d.getTime() - n * 86400000));
  switch (r) {
    case 'today': return [back(0), back(0)];
    case 'yesterday': return [back(1), back(1)];
    case 'week': return [back(6), back(0)];
    case 'month': return [localDate(new Date(d.getFullYear(), d.getMonth(), 1)), back(0)];
    default: return [cf, ct];
  }
}

export function Reports() {
  const pending = useStore((s) => s.queue.length);
  const [range, setRange] = useState<Range>('today');
  const [cf, setCf] = useState(localDate());
  const [ct, setCt] = useState(localDate());
  const [s, setS] = useState<Summary | null>(null);
  const [err, setErr] = useState('');
  const [from, to] = rangeDates(range, cf, ct);

  const load = useCallback(async () => {
    setErr('');
    try {
      await flush();
      setS(await api.summary(from, to));
    } catch (e) {
      setErr((e as Error).message);
    }
  }, [from, to]);

  useEffect(() => {
    load();
  }, [load]);

  const send = async (kind: 'excel' | 'text') => {
    try {
      await api.sendReport(from, to, kind);
      haptic.success();
      alertDialog('Botga yuborildi ✅');
    } catch (e) {
      alertDialog((e as Error).message);
    }
  };

  const downloadBackup = async () => {
    try {
      const { blob, name } = await api.backupBlob();
      const url = URL.createObjectURL(blob);
      const el = document.createElement('a');
      el.href = url;
      el.download = name;
      el.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      alertDialog(`${(e as Error).message}. Telegram ichida /backup buyrug'idan foydalaning.`);
    }
  };

  const days = s ? dayBars(s) : [];
  const maxItem = Math.max(1, ...(s?.items.map((i) => i.sum) ?? []));

  return (
    <div className="page">
      <div className="chips">
        {([['today', 'Bugun'], ['yesterday', 'Kecha'], ['week', '7 kun'], ['month', 'Shu oy'], ['custom', 'Sana']] as [Range, string][]).map(([k, l]) => (
          <button key={k} className={`chip ${range === k ? 'active' : ''}`} onClick={() => setRange(k)}>{l}</button>
        ))}
      </div>
      {range === 'custom' && (
        <div className="date-row">
          <input type="date" className="input" value={cf} onChange={(e) => setCf(e.target.value)} />
          <span>—</span>
          <input type="date" className="input" value={ct} onChange={(e) => setCt(e.target.value)} />
        </div>
      )}

      {pending > 0 && <p className="warn"><Icon n="clock" /> {pending} ta chek hali serverga yuborilmagan (internetni tekshiring)</p>}
      {err && <p className="warn">{err}</p>}

      {s && (
        <>
          <div className="stats">
            <div className="stat big">
              <small>Savdo</small>
              {fmt(s.total)}
              {s.prev.changePct !== null && (
                <small className={s.prev.changePct >= 0 ? 'paid-green' : 'debt-red'}>
                  <Icon n={s.prev.changePct >= 0 ? 'up' : 'down'} /> {s.prev.changePct > 0 ? '+' : ''}{s.prev.changePct}% — {s.prev.label}ga nisbatan ({fmt(s.prev.total)})
                </small>
              )}
            </div>
            <div className="stat"><small><Icon n="cash" /> Naqd</small>{fmt(s.cash)}</div>
            <div className="stat"><small><Icon n="card" /> Karta</small>{fmt(s.card)}</div>
            {s.debt > 0 && <div className="stat"><small><Icon n="book" /> Nasiya</small>{fmt(s.debt)}</div>}
            {s.debtPaid.cash + s.debtPaid.card > 0 && (
              <div className="stat"><small><Icon n="inbox" /> Qarz qaytdi</small>{fmt(s.debtPaid.cash + s.debtPaid.card)}</div>
            )}
            <div className="stat"><small><Icon n="wallet" /> Xarajat</small>{fmt(s.expenses)}</div>
            <div className={`stat ${s.profit >= 0 ? 'profit-pos' : 'profit-neg'}`}><small><Icon n="chart" /> Foyda</small>{fmt(s.profit)}</div>
            <div className="stat"><small><Icon n="receipt" /> Cheklar</small>{s.ordersCount}</div>
            <div className="stat"><small><Icon n="calc" /> O'rtacha chek</small>{fmt(s.avgCheck)}</div>
          </div>

          {s.canceledCount > 0 && (
            <p className="warn">
              <Icon n="undo" /> Bekor qilingan: <b>{s.canceledCount} ta — {fmt(s.canceledSum)} so'm</b>
              {s.canceledBy?.map((c) => (
                <span className="cancel-who" key={c.name}><Icon n="user" /> {c.name}: {c.count} ta — {fmt(c.sum)}</span>
              ))}
            </p>
          )}

          <div className="row-btns">
            <button className="btn" onClick={() => send('text')}><Icon n="note" /> Botga matn</button>
            <button className="btn btn-primary" onClick={() => send('excel')}><Icon n="table" /> Excel botga</button>
          </div>

          {s.from !== s.to && s.total > 0 && (
            <div className="card">
              <h3>{days.length && days[0].title.includes('–') ? "Haftalar bo'yicha" : "Kunlar bo'yicha"}</h3>
              <BarChart key={`d${from}${to}`} bars={days} bestLabel="Eng ko'p" />
            </div>
          )}

          <PayShare s={s} />

          {s.byHour.length > 0 && (
            <div className="card">
              <h3>Soatlar bo'yicha</h3>
              <BarChart key={`h${from}${to}`} bars={hourBars(s)} bestLabel="Eng gavjum" />
            </div>
          )}

          <div className="card">
            <h3>Ovqatlar</h3>
            {!s.items.length && <p className="muted">Sotuv yo'q</p>}
            <table className="tbl">
              <tbody>
                {s.items.map((i) => (
                  <tr key={i.name}>
                    <td>
                      {i.name}
                      <i className="item-bar" style={{ width: `${(i.sum / maxItem) * 100}%` }} />
                    </td>
                    <td className="num">{fmtQty(i.qty)}</td>
                    <td className="num">{fmt(i.sum)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <ExpensesCard from={from} to={to} onChanged={load} />

          {range === 'today' && s.stock.length > 0 && (
            <div className="card">
              <h3><Icon n="box" /> Porsiya qoldig'i</h3>
              <table className="tbl">
                <tbody>
                  {s.stock.map((x) => (
                    <tr key={x.name}>
                      <td>{x.name}</td>
                      <td className={`num ${x.stock <= 0 ? 'debt-red' : ''}`}>{x.stock <= 0 ? 'tugadi' : `${x.stock} porsiya`}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {range === 'today' && <ShiftBox onClosed={load} />}
          <button className="btn wide" onClick={downloadBackup}><Icon n="inbox" /> Backup yuklab olish</button>
          <p className="muted center-note">Har bir chekni ko'rish — pastdagi «Cheklar» bo'limida</p>

        </>
      )}
    </div>
  );
}

/** Kassir uchun: hisobotsiz, faqat smenani yopish */
export function ShiftPage() {
  return (
    <div className="page">
      <ShiftBox startOpen onClosed={() => undefined} />
    </div>
  );
}

/** Kun oxirida: kassadagi naqdni sanab kiritish, tizim bilan solishtirish */
function ShiftBox({ onClosed, startOpen = false }: { onClosed: () => void; startOpen?: boolean }) {
  const [cur, setCur] = useState<ShiftCurrent | null>(null);
  const [counted, setCounted] = useState('');
  const [open, setOpen] = useState(startOpen);

  useEffect(() => {
    if (open) api.currentShift().then(setCur).catch((e) => alertDialog(e.message));
  }, [open]);

  const close = async () => {
    let r;
    try {
      await flush(); // navbatdagi cheklar hisobga kirsin
      r = await api.closeShift(parseSum(counted));
    } catch (e) {
      return alertDialog((e as Error).message);
    }
    const msg =
      r.diff === 0 ? '✅ Kassa to\'g\'ri!' : r.diff > 0 ? `⚠️ Ortiqcha: +${fmt(r.diff)} so'm` : `⚠️ Kam: ${fmt(r.diff)} so'm`;
    alertDialog(`Smena yopildi.\n${msg}`);
    setOpen(false);
    setCounted('');
    onClosed();
  };

  if (!open) return <button className="btn wide" onClick={() => setOpen(true)}><Icon n="lock" /> Smenani yopish</button>;

  return (
    <div className="card">
      <h3><Icon n="lock" /> Smenani yopish</h3>
      {cur && (
        <p className="muted">
          Tizim bo'yicha kassada naqd: <b>{fmt(cur.expectedCash)}</b><br />
          Karta: {fmt(cur.cardTotal)} · Cheklar: {cur.ordersCount}
          {cur.debtCash > 0 && <><br />Naqdda qaytarilgan qarz: {fmt(cur.debtCash)} (hisobga kirgan)</>}
          {cur.debtSales > 0 && <><br />Nasiyaga: {fmt(cur.debtSales)} (kassaga tushmagan)</>}
        </p>
      )}
      <label className="lbl">Kassadagi naqd pulni sanab yozing</label>
      <input className="input input-big" inputMode="numeric" value={counted} onChange={(e) => setCounted(e.target.value ? fmt(parseSum(e.target.value)) : '')} />
      <div className="row-btns">
        <button className="btn" onClick={() => setOpen(false)}>Bekor</button>
        <button className="btn btn-primary" disabled={!counted} onClick={close}>Yopish</button>
      </div>
    </div>
  );
}

/** Xarajatlar: bitta qatorda bir nechtasini yozish mumkin — "Go'sht 1.2 mln, guruch 300 ming" */
function ExpensesCard({ from, to, onChanged }: { from: string; to: string; onChanged: () => void }) {
  const [list, setList] = useState<{ total: number; items: Expense[] } | null>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const single = from === to;
  const today = from === localDate() && single;

  const load = useCallback(() => api.expenses(from, to).then(setList).catch(() => setList(null)), [from, to]);
  useEffect(() => {
    load();
  }, [load]);

  const add = async () => {
    setBusy(true);
    try {
      await api.addExpensesText(text);
      haptic.success();
      setText('');
      await load();
      onChanged();
    } catch (e) {
      alertDialog((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const remove = async (e: Expense) => {
    if (!(await confirmDialog(`"${e.name} — ${fmt(e.amount)}" o'chirilsinmi?`))) return;
    await api.deleteExpense(e.id);
    await load();
    onChanged();
  };

  // Ko'p kunlik davrda — nom bo'yicha guruhlab ko'rsatamiz
  const grouped = new Map<string, { name: string; amount: number }>();
  for (const e of list?.items ?? []) {
    const g = grouped.get(e.name.toLowerCase()) ?? { name: e.name, amount: 0 };
    g.amount += e.amount;
    grouped.set(e.name.toLowerCase(), g);
  }

  return (
    <div className="card">
      <h3><Icon n="wallet" /> Xarajatlar {list ? `— ${fmt(list.total)}` : ''}</h3>
      {today && (
        <div className="search-row">
          <input className="input" placeholder="Go'sht 1.2 mln, guruch 300 ming, gaz 50000" value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && text.trim() && add()} />
          <button className="btn btn-primary" disabled={busy || !text.trim()} onClick={add} aria-label="Qo'shish"><Icon n="plus" /></button>
        </div>
      )}
      {list && !list.items.length && <p className="muted">Xarajat yozilmagan{today ? '. Botga ham yozish mumkin: «Xarajat: go\'sht 1.2 mln»' : ''}</p>}
      <table className="tbl">
        <tbody>
          {single
            ? list?.items.map((e) => (
                <tr key={e.id}>
                  <td>{e.name}<br /><small className="muted">{new Date(e.spentAt).toLocaleTimeString('uz-UZ', { hour: '2-digit', minute: '2-digit' })}</small></td>
                  <td className="num">{fmt(e.amount)}</td>
                  <td className="num"><button className="link small" onClick={() => remove(e)} aria-label="O'chirish"><Icon n="x" /></button></td>
                </tr>
              ))
            : [...grouped.values()].sort((a, b) => b.amount - a.amount).map((g) => (
                <tr key={g.name}>
                  <td>{g.name}</td>
                  <td className="num">{fmt(g.amount)}</td>
                </tr>
              ))}
        </tbody>
      </table>
    </div>
  );
}
