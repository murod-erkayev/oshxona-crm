import { useEffect, useState } from 'react';
import { ApiError } from './lib/api';
import { fmt } from './lib/money';
import { loadMenu, useStore } from './lib/store';
import { startDraftId } from './lib/tg';
import { Cheklar } from './pages/Cheklar';
import { Kassa } from './pages/Kassa';
import { Menu } from './pages/Menu';
import { Nasiya } from './pages/Nasiya';
import { Reports } from './pages/Reports';
import { DraftEditor } from './components/DraftEditor';

type Tab = 'kassa' | 'cheklar' | 'nasiya' | 'menu' | 'reports';

export function App() {
  const [tab, setTab] = useState<Tab>('kassa');
  const [authErr, setAuthErr] = useState('');
  const [draftId, setDraftId] = useState<number | null>(startDraftId());
  const loaded = useStore((s) => s.loaded);
  const pending = useStore((s) => s.queue.length);
  const online = useStore((s) => s.online);
  const today = useStore((s) => s.today);

  useEffect(() => {
    loadMenu().catch((e) => {
      if (e instanceof ApiError && (e.status === 401 || e.status === 403)) setAuthErr(e.message);
    });
  }, []);

  useEffect(() => {
    if (draftId) setTab('menu');
  }, [draftId]);

  if (authErr) {
    return (
      <div className="center-screen">
        <div className="big-emoji">🔒</div>
        <p>{authErr}</p>
        <p className="muted">Ilovani Telegram bot orqali oching.</p>
      </div>
    );
  }

  if (!loaded) return <div className="center-screen">Yuklanmoqda...</div>;

  return (
    <div className="app">
      <header className="topbar">
        <span className="today-sum">Bugun: <b>{fmt(today.total)}</b> · {today.count} chek</span>
        <span className={`sync ${!online ? 'off' : pending ? 'wait' : 'ok'}`}>
          {!online ? '● offline' : pending ? `● ${pending} kutmoqda` : '● saqlandi'}
        </span>
      </header>

      <main className="content">
        {tab === 'kassa' && <Kassa />}
        {tab === 'cheklar' && <Cheklar />}
        {tab === 'nasiya' && <Nasiya />}
        {tab === 'menu' && <Menu />}
        {tab === 'reports' && <Reports />}
      </main>

      <nav className="bottom-nav">
        <button className={tab === 'kassa' ? 'active' : ''} onClick={() => setTab('kassa')}>🧾<span>Kassa</span></button>
        <button className={tab === 'cheklar' ? 'active' : ''} onClick={() => setTab('cheklar')}>📋<span>Cheklar</span></button>
        <button className={tab === 'nasiya' ? 'active' : ''} onClick={() => setTab('nasiya')}>📒<span>Nasiya</span></button>
        <button className={tab === 'menu' ? 'active' : ''} onClick={() => setTab('menu')}>🍽<span>Menyu</span></button>
        <button className={tab === 'reports' ? 'active' : ''} onClick={() => setTab('reports')}>📊<span>Hisobot</span></button>
      </nav>

      {draftId && (
        <DraftEditor
          draftId={draftId}
          onClose={() => {
            setDraftId(null);
            history.replaceState(null, '', location.pathname);
          }}
        />
      )}
    </div>
  );
}
