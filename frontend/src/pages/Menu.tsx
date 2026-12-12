import { useState } from 'react';
import { api, Category, Draft, MenuItem } from '../lib/api';
import { fmt } from '../lib/money';
import { setCategories, setItems, upsertItem, useStore } from '../lib/store';
import { alertDialog, confirmDialog, haptic } from '../lib/tg';
import { ItemForm } from '../components/ItemForm';
import { VoiceButton } from '../components/VoiceButton';
import { DraftEditor } from '../components/DraftEditor';
import { useBack } from '../lib/back';
import { Icon } from '../components/Icon';

export function Menu() {
  const categories = useStore((s) => s.categories);
  const items = useStore((s) => s.items);
  const [edit, setEdit] = useState<{ item?: MenuItem; categoryId?: number } | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [cats, setCats] = useState(false);
  const [archived, setArchived] = useState<MenuItem[] | null>(null);

  const toggleToday = async (m: MenuItem) => {
    haptic.select();
    upsertItem({ ...m, isToday: !m.isToday }); // darhol ko'rsatamiz
    try {
      upsertItem(await api.updateItem(m.id, { isToday: !m.isToday }));
    } catch (e) {
      upsertItem(m);
      alertDialog((e as Error).message);
    }
  };

  const clearToday = async () => {
    if (!(await confirmDialog('Bugungi menyu tozalansinmi? (ovqatlar o\'chmaydi)'))) return;
    setItems(await api.setToday([]));
  };

  const showArchived = async () => setArchived(await api.archived().then((l) => l.filter((i) => i.archived)));

  return (
    <div className="page">
      <AiBox onDraft={setDraft} />

      <div className="section-head">
        <h2>Menyu</h2>
        <div className="row-btns compact">
          <button className="btn" onClick={() => setCats(true)}><Icon n="layers" /> Turlar</button>
          <button className="btn btn-primary" onClick={() => setEdit({})}><Icon n="plus" /> Ovqat</button>
        </div>
      </div>

      {items.some((i) => i.isToday) && (
        <div className="today-strip">
          <span><Icon n="star" fill /> Bugun: {items.filter((i) => i.isToday).map((i) => i.name).join(', ')}</span>
          <button className="link" onClick={clearToday}>tozalash</button>
        </div>
      )}

      {categories.map((c) => {
        const list = items.filter((i) => i.categoryId === c.id);
        return (
          <div key={c.id} className="cat-block">
            <div className="cat-title">
              {c.icon} {c.name} <span className="muted">({list.length})</span>
              <button className="link" onClick={() => setEdit({ categoryId: c.id })}>+ qo'shish</button>
            </div>
            {list.map((m) => (
              <div key={m.id} className="menu-row">
                <button className={`star ${m.isToday ? 'on' : ''}`} onClick={() => toggleToday(m)}>
                  <Icon n="star" size={24} fill={m.isToday} />
                </button>
                {m.photoUrl ? <img src={m.photoUrl} alt="" /> : null}
                <div className="menu-row-main" onClick={() => setEdit({ item: m })}>
                  <div>{m.name}</div>
                  <small className="muted">
                    {m.halfPrice ? `½: ${fmt(m.halfPrice)}` : ''}
                    {m.stock !== null ? `  ·  ${m.stock} ta qoldi` : ''}
                  </small>
                </div>
                <div className="menu-row-price" onClick={() => setEdit({ item: m })}>{fmt(m.price)}</div>
              </div>
            ))}
          </div>
        );
      })}

      <button className="link center" onClick={showArchived}><Icon n="trash" /> O'chirilgan ovqatlar</button>
      {archived && (
        <div className="cat-block">
          {!archived.length && <p className="muted">Bo'sh</p>}
          {archived.map((m) => (
            <div key={m.id} className="menu-row">
              <div className="menu-row-main">{m.name}</div>
              <button
                className="btn"
                onClick={async () => {
                  await api.restoreItem(m.id);
                  upsertItem({ ...m, archived: false });
                  setArchived(archived.filter((a) => a.id !== m.id));
                }}
              >
                Qaytarish
              </button>
            </div>
          ))}
        </div>
      )}

      {edit && <ItemForm item={edit.item} defaultCategoryId={edit.categoryId} onClose={() => setEdit(null)} />}
      {draft && <DraftEditor draftId={draft.id} initial={draft} onClose={() => setDraft(null)} />}
      {cats && <CategoryManager onClose={() => setCats(false)} />}
    </div>
  );
}

/** "Osh 35 ming, sho'rva 30 ming" — yozib yuborsa AI ajratib beradi */
function AiBox({ onDraft }: { onDraft: (d: Draft) => void }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);

  const go = async () => {
    setBusy(true);
    try {
      onDraft(await api.parseMenu(text));
      setText('');
    } catch (e) {
      alertDialog((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="ai-box">
      <div className="ai-title">Golos bilan qo'shish</div>
      <VoiceButton onDraft={onDraft} />
      <textarea
        className="input"
        rows={2}
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder="Bugungi menyu: qozon kabob 35 ming, sho'rva 30 ming, kompot 5 ming"
      />
      <div className="ai-foot">
        <small className="muted">Yoki yozib yuboring. AI turlarga o'zi ajratadi</small>
        <button className="btn btn-primary" disabled={busy || text.trim().length < 3} onClick={go}>
          {busy ? '...' : 'Ajratish'}
        </button>
      </div>
    </div>
  );
}

function CategoryManager({ onClose }: { onClose: () => void }) {
  useBack(onClose);
  const categories = useStore((s) => s.categories);
  const items = useStore((s) => s.items);
  const [name, setName] = useState('');
  const [icon, setIcon] = useState('');

  const add = async () => {
    try {
      const c = await api.createCategory(name.trim(), icon.trim() || undefined);
      setCategories([...categories, c]);
      setName('');
      setIcon('');
    } catch (e) {
      alertDialog((e as Error).message);
    }
  };

  const rename = async (c: Category, n: string) => {
    if (!n.trim() || n === c.name) return;
    const u = await api.updateCategory(c.id, { name: n.trim() });
    setCategories(categories.map((x) => (x.id === c.id ? u : x)));
  };

  const move = async (i: number, d: -1 | 1) => {
    const list = [...categories];
    const j = i + d;
    if (j < 0 || j >= list.length) return;
    [list[i], list[j]] = [list[j], list[i]];
    setCategories(list);
    await api.reorderCategories(list.map((c) => c.id));
  };

  const del = async (c: Category) => {
    if (!(await confirmDialog(`"${c.name}" o'chirilsinmi?`))) return;
    try {
      await api.deleteCategory(c.id);
      setCategories(categories.filter((x) => x.id !== c.id));
    } catch (e) {
      alertDialog((e as Error).message);
    }
  };

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" onClick={(e) => e.stopPropagation()}>
        <h3><Icon n="layers" /> Ovqat turlari</h3>
        {categories.map((c, i) => (
          <div key={c.id} className="cat-edit">
            <span className="cat-icon">{c.icon || '•'}</span>
            <input className="input" defaultValue={c.name} onBlur={(e) => rename(c, e.target.value)} />
            <small className="muted">{items.filter((x) => x.categoryId === c.id).length}</small>
            <button className="icon-btn" onClick={() => move(i, -1)}><Icon n="up" /></button>
            <button className="icon-btn" onClick={() => move(i, 1)}><Icon n="down" /></button>
            <button className="icon-btn" onClick={() => del(c)} aria-label="O'chirish"><Icon n="trash" /></button>
          </div>
        ))}
        <div className="cat-edit">
          <input className="input cat-icon-input" placeholder="🍲" value={icon} onChange={(e) => setIcon(e.target.value)} maxLength={4} />
          <input className="input" placeholder="Yangi tur nomi" value={name} onChange={(e) => setName(e.target.value)} />
          <button className="btn btn-primary" disabled={!name.trim()} onClick={add}>+</button>
        </div>
        <div className="row-btns">
          <button className="btn" onClick={onClose}>Yopish</button>
        </div>
      </div>
    </div>
  );
}
