import { useState } from 'react';
import { api, MenuItem, resizeImage } from '../lib/api';
import { fmt, parseSum } from '../lib/money';
import { removeItem, upsertItem, useStore } from '../lib/store';
import { alertDialog, confirmDialog, haptic } from '../lib/tg';
import { useBack } from '../lib/back';
import { Icon } from './Icon';

/** Ovqat qo'shish / tahrirlash. Majburiy: nomi, narxi, kategoriya. Qolgani ixtiyoriy. */
export function ItemForm({ item, defaultCategoryId, onClose }: { item?: MenuItem; defaultCategoryId?: number; onClose: () => void }) {
  useBack(onClose);
  const categories = useStore((s) => s.categories);
  const [name, setName] = useState(item?.name ?? '');
  const [price, setPrice] = useState(item ? fmt(item.price) : '');
  const [categoryId, setCategoryId] = useState(item?.categoryId ?? defaultCategoryId ?? categories[0]?.id);
  const [halfPrice, setHalfPrice] = useState(item?.halfPrice ? fmt(item.halfPrice) : '');
  const [stock, setStock] = useState(item?.stock != null ? String(item.stock) : '');
  const [isToday, setIsToday] = useState(item?.isToday ?? false);
  const [photoUrl, setPhotoUrl] = useState<string | null>(item?.photoUrl ?? null);
  const [more, setMore] = useState(!!(item?.halfPrice || item?.stock != null || item?.photoUrl));
  const [busy, setBusy] = useState(false);

  const valid = name.trim() && parseSum(price) > 0 && categoryId;

  const save = async () => {
    if (!valid) return;
    setBusy(true);
    const data = {
      name: name.trim(),
      price: parseSum(price),
      categoryId,
      halfPrice: halfPrice ? parseSum(halfPrice) : null,
      stock: stock === '' ? null : Number(stock),
      isToday,
      photoUrl,
    };
    try {
      const saved = item ? await api.updateItem(item.id, data) : await api.createItem(data);
      upsertItem(saved);
      haptic.success();
      onClose();
    } catch (e) {
      alertDialog((e as Error).message);
      setBusy(false);
    }
  };

  const archive = async () => {
    if (!item || !(await confirmDialog(`"${item.name}" menyudan olib tashlansinmi? (Hisobotlarda saqlanib qoladi)`))) return;
    await api.archiveItem(item.id);
    removeItem(item.id);
    onClose();
  };

  const onPhoto = async (f?: File) => {
    if (!f) return;
    setBusy(true);
    try {
      const blob = await resizeImage(f);
      const r = await api.upload(blob);
      setPhotoUrl(r.url);
    } catch (e) {
      alertDialog((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" onClick={(e) => e.stopPropagation()}>
        <h3>{item ? 'Tahrirlash' : 'Yangi ovqat'}</h3>

        <label className="lbl">Nomi</label>
        <input className="input" autoFocus={!item} value={name} onChange={(e) => setName(e.target.value)} placeholder="Masalan: Qozon kabob" maxLength={80} />

        <label className="lbl">Narxi (so'm)</label>
        <input
          className="input input-big"
          inputMode="numeric"
          value={price}
          onChange={(e) => setPrice(e.target.value ? fmt(parseSum(e.target.value)) : '')}
          placeholder="35 000"
        />

        <label className="lbl">Turi</label>
        <div className="chips">
          {categories.map((c) => (
            <button key={c.id} className={`chip ${categoryId === c.id ? 'active' : ''}`} onClick={() => setCategoryId(c.id)}>
              {c.icon} {c.name}
            </button>
          ))}
        </div>

        <label className="check">
          <input type="checkbox" checked={isToday} onChange={(e) => setIsToday(e.target.checked)} />
          <Icon n="star" /> Bugungi menyuda
        </label>

        {!more ? (
          <button className="link" onClick={() => setMore(true)}>+ Rasm, yarim porsiya narxi, soni</button>
        ) : (
          <>
            <label className="lbl">Rasm (ixtiyoriy)</label>
            <div className="photo-row">
              {photoUrl ? <img src={photoUrl} alt="" /> : <div className="photo-empty"><Icon n="camera" size={26} /></div>}
              <label className="btn">
                {photoUrl ? 'Almashtirish' : 'Rasm tanlash'}
                <input type="file" accept="image/*" hidden onChange={(e) => onPhoto(e.target.files?.[0])} />
              </label>
              {photoUrl && <button className="btn" onClick={() => setPhotoUrl(null)}>O'chirish</button>}
            </div>

            <label className="lbl">Yarim porsiya narxi (bo'sh = yarmi: {fmt(Math.round(parseSum(price) / 2))})</label>
            <input
              className="input"
              inputMode="numeric"
              value={halfPrice}
              onChange={(e) => setHalfPrice(e.target.value ? fmt(parseSum(e.target.value)) : '')}
              placeholder="ixtiyoriy"
            />

            <label className="lbl">Bugun nechta porsiya tayyor (ixtiyoriy)</label>
            <input className="input" inputMode="numeric" value={stock} onChange={(e) => setStock(e.target.value.replace(/\D/g, ''))} placeholder="cheksiz" />
          </>
        )}

        <div className="row-btns">
          {item && <button className="btn btn-danger" onClick={archive}>O'chirish</button>}
          <button className="btn" onClick={onClose}>Bekor</button>
          <button className="btn btn-primary" disabled={!valid || busy} onClick={save}>Saqlash</button>
        </div>
      </div>
    </div>
  );
}
