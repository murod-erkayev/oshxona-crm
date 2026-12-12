import { useState } from 'react';
import { fmt } from '../lib/money';
import { haptic } from '../lib/tg';
import { useBack } from '../lib/back';
import { Icon } from './Icon';

/**
 * Kalkulyator: menyuda yo'q narsa yoki aralash ovqat uchun.
 * "35000+15000+3000" kabi qo'shib hisoblaydi, natijani savatga bitta qator qilib qo'shadi.
 */
export function Numpad({ onDone, onClose }: { onDone: (sum: number, name: string) => void; onClose: () => void }) {
  useBack(onClose);
  const [expr, setExpr] = useState('');
  const [name, setName] = useState('');

  const parts = expr.split('+').filter(Boolean).map(Number);
  const total = parts.reduce((s, n) => s + n, 0);

  const press = (k: string) => {
    haptic.tap();
    if (k === 'C') return setExpr('');
    if (k === '⌫') return setExpr((e) => e.slice(0, -1));
    if (k === '+') return setExpr((e) => (e && !e.endsWith('+') ? e + '+' : e));
    setExpr((e) => {
      const last = e.split('+').pop() ?? '';
      if ((last + k).replace(/^0+/, '').length > 9) return e;
      if (last === '' && (k === '0' || k === '000')) return e;
      return e + k;
    });
  };

  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '000', '0', '⌫'];

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet numpad" onClick={(e) => e.stopPropagation()}>
        <div className="numpad-display">
          <div className="numpad-expr">{expr ? expr.split('+').map((p) => (p ? fmt(Number(p)) : '')).join(' + ') : 'Summani kiriting'}</div>
          <div className="numpad-total">{fmt(total)} <small>so'm</small></div>
        </div>
        <input
          className="input"
          placeholder="Izoh (ixtiyoriy): masalan, Aralash osh"
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={60}
        />
        <div className="numpad-grid">
          {keys.map((k) => (
            <button key={k} className="key" onClick={() => press(k)}>
              {k === '⌫' ? <Icon n="erase" size={26} /> : k}
            </button>
          ))}
          <button className="key key-muted" onClick={() => press('C')}>C</button>
          <button className="key key-muted" onClick={() => press('+')}>+</button>
          <button
            className="key key-primary"
            disabled={total <= 0}
            onClick={() => {
              haptic.medium();
              onDone(total, name.trim() || 'Boshqa');
            }}
          >
            Qo'shish
          </button>
        </div>
      </div>
    </div>
  );
}
