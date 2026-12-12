import { useEffect, useRef, useState } from 'react';
import { api, Draft, DraftItem } from '../lib/api';
import { fmt, parseSum } from '../lib/money';
import { loadMenu, useStore } from '../lib/store';
import { alertDialog, haptic } from '../lib/tg';
import { useBack } from '../lib/back';
import { Icon } from './Icon';

/**
 * AI topgan ro'yxatni tasdiqlash. Hech narsa avtomatik saqlanmaydi —
 * kassir ko'radi, kerak bo'lsa tuzatadi, keyin "Saqlash".
 */
export function DraftEditor({ draftId, initial, onClose }: { draftId: number; initial?: Draft; onClose: () => void }) {
  useBack(onClose);
  const categories = useStore((s) => s.categories);
  const [draft, setDraft] = useState<Draft | null>(initial ?? null);
  const [items, setItems] = useState<DraftItem[]>(initial?.items ?? []);
  const [replaceToday, setReplaceToday] = useState(initial?.replaceToday ?? false);
  const [busy, setBusy] = useState(false);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    if (initial) return;
    api
      .draft(draftId)
      .then((d) => {
        setDraft(d);
        setItems(d.items);
        setReplaceToday(d.replaceToday);
      })
      .catch((e) => {
        alertDialog(e.message);
        closeRef.current();
      });
  }, [draftId, initial]);

  const patch = (i: number, p: Partial<DraftItem>) => setItems((list) => list.map((it, k) => (k === i ? { ...it, ...p } : it)));

  const save = async () => {
    setBusy(true);
    try {
      const r = await api.applyDraft(draftId, items, replaceToday);
      await loadMenu();
      haptic.success();
      alertDialog(`✅ Saqlandi: ${r.created} ta yangi, ${r.updated} ta yangilandi`);
      onClose();
    } catch (e) {
      alertDialog((e as Error).message);
      setBusy(false);
    }
  };

  const cancel = async () => {
    await api.cancelDraft(draftId).catch(() => {});
    onClose();
  };

  const catNames = [...new Set([...categories.map((c) => c.name), ...items.map((i) => i.categoryName)])];

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet sheet-tall" onClick={(e) => e.stopPropagation()}>
        <h3><Icon n="note" /> Tekshiring va saqlang</h3>
        {!draft && <p className="muted">Yuklanmoqda...</p>}
        {draft?.status && draft.status !== 'pending' && (
          <p className="warn">Bu ro'yxat allaqachon {draft.status === 'applied' ? 'saqlangan' : 'bekor qilingan'}.</p>
        )}
        {draft && <p className="muted source"><Icon n="mic" /> {draft.sourceText}</p>}

        {items.map((it, i) => (
          <div className="draft-row" key={i}>
            <div className="draft-top">
              <input className="input" value={it.name} onChange={(e) => patch(i, { name: e.target.value })} />
              <button className="icon-btn" onClick={() => setItems((l) => l.filter((_, k) => k !== i))} aria-label="O'chirish"><Icon n="x" /></button>
            </div>
            <div className="draft-bottom">
              <input
                className="input"
                inputMode="numeric"
                value={fmt(it.price)}
                onChange={(e) => patch(i, { price: parseSum(e.target.value) })}
              />
              <select className="input" value={it.categoryName} onChange={(e) => patch(i, { categoryName: e.target.value })}>
                {catNames.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </div>
            <div className="draft-meta">
              <span className={it.matchId ? 'tag' : 'tag tag-new'}>{it.matchId ? 'narx yangilanadi' : 'yangi ovqat'}</span>
              <label className="check small">
                <input type="checkbox" checked={it.isToday !== false} onChange={(e) => patch(i, { isToday: e.target.checked })} />
                <Icon n="star" /> bugun
              </label>
            </div>
          </div>
        ))}

        <button
          className="link"
          onClick={() => setItems((l) => [...l, { name: '', price: 0, categoryName: catNames[0] ?? 'Quyuq', isToday: true, matchId: null }])}
        >
          + Qator qo'shish
        </button>

        <label className="check">
          <input type="checkbox" checked={replaceToday} onChange={(e) => setReplaceToday(e.target.checked)} />
          <span>Bugungi menyuni shular bilan <b>almashtirish</b> (eskilari bugungidan olinadi)</span>
        </label>

        <div className="row-btns">
          <button className="btn" onClick={cancel}>Bekor</button>
          <button
            className="btn btn-primary"
            disabled={busy || !items.length || items.some((i) => !i.name.trim() || i.price <= 0) || draft?.status !== 'pending'}
            onClick={save}
          >
            <Icon n="check" /> Saqlash ({items.length})
          </button>
        </div>
      </div>
    </div>
  );
}
