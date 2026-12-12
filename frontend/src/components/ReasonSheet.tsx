import { useState } from 'react';
import { useBack } from '../lib/back';
import { Icon } from './Icon';

const QUICK = ['Xato kiritildi', 'Ikki marta urildi', 'Mijoz qaytardi', "To'lov turi xato"];

/** Bekor qilish sababini so'rash. Sabab majburiy — egasiga botda boradi. */
export function ReasonSheet({
  title,
  onSubmit,
  onClose,
}: {
  title: string;
  onSubmit: (reason: string) => Promise<void> | void;
  onClose: () => void;
}) {
  useBack(onClose);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const ok = reason.trim().length >= 2;

  const submit = async () => {
    if (!ok) return;
    setBusy(true);
    try {
      await onSubmit(reason.trim());
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" onClick={(e) => e.stopPropagation()}>
        <h3>{title}</h3>
        <p className="muted">Sababni tanlang yoki yozing. Bu haqda egasiga xabar boradi.</p>
        <div className="chips">
          {QUICK.map((q) => (
            <button key={q} className={`chip ${reason === q ? 'active' : ''}`} onClick={() => setReason(q)}>{q}</button>
          ))}
        </div>
        <input className="input" placeholder="Sabab..." maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} />
        <div className="row-btns">
          <button className="btn" onClick={onClose}>Orqaga</button>
          <button className="btn btn-danger-fill" disabled={!ok || busy} onClick={submit}><Icon n="undo" /> Bekor qilish</button>
        </div>
      </div>
    </div>
  );
}
