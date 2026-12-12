import { useEffect, useState } from 'react';
import { ApiError, Role } from './lib/api';
import { fmt } from './lib/money';
import { isAdmin, loadMenu, loadRole, useStore } from './lib/store';
import { startDraftId } from './lib/tg';
import { useTheme } from './lib/theme';
import { Cheklar } from './pages/Cheklar';
import { Kassa } from './pages/Kassa';
import { Menu } from './pages/Menu';
import { Nasiya } from './pages/Nasiya';
import { Reports, ShiftPage } from './pages/Reports';
import { DraftEditor } from './components/DraftEditor';
import { useBack } from './lib/back';
import { Icon, IconName } from './components/Icon';

type Tab = 'kassa' | 'cheklar' | 'nasiya' | 'menu' | 'reports' | 'smena';

const TABS: { id: Tab; icon: IconName; label: string; show: (r: Role | null) => boolean }[] = [
  { id: 'kassa', icon: 'kassa', label: 'Kassa', show: (r) => r !== 'oshpaz' },
  { id: 'cheklar', icon: 'receipt', label: 'Cheklar', show: (r) => r !== 'oshpaz' },
  { id: 'nasiya', icon: 'book', label: 'Nasiya', show: (r) => r !== 'oshpaz' },
  { id: 'smena', icon: 'lock', label: 'Smena', show: (r) => r === 'kassir' },
  { id: 'menu', icon: 'menu', label: 'Menyu', show: (r) => r !== 'kassir' },
  { id: 'reports', icon: 'chart', label: 'Hisobot', show: isAdmin },
];

export function App() {
  const role = useStore((s) => s.role);
  const [scheme, toggleTheme] = useTheme();
  const [picked, setTab] = useState<Tab>('kassa');
  const tabs = TABS.filter((t) => t.show(role));
  // Rol serverdan kelib o'zgarsa — ruxsat yo'q bo'limda qolib ketmaymiz
  const tab = tabs.some((t) => t.id === picked) ? picked : tabs[0].id;
  // Boshqa bo'limda "orqaga" — birinchi bo'limga (Kassa) qaytaradi
  useBack(() => setTab(tabs[0].id), tab !== tabs[0].id, true);
  const [authErr, setAuthErr] = useState<ApiError | null>(null);
  const [draftId, setDraftId] = useState<number | null>(startDraftId());
  const loaded = useStore((s) => s.loaded);
  const pending = useStore((s) => s.queue.length);
  const online = useStore((s) => s.online);
  const today = useStore((s) => s.today);

  useEffect(() => {
    Promise.all([loadRole(), loadMenu()]).catch((e) => {
      if (e instanceof ApiError && (e.status === 401 || e.status === 403)) setAuthErr(e);
    });
  }, []);

  useEffect(() => {
    if (draftId) setTab('menu');
  }, [draftId]);

  if (authErr) {
    return (
      <div className="center-screen">
        <div className="big-emoji"><Icon n="lock" size={56} /></div>
        <p>{authErr.message}</p>
        <p className="muted">
          {authErr.status === 403 ? "Shu ID raqamni oshxona rahbariga yuboring, sizni qo'shib qo'yadi." : 'Ilovani Telegram bot orqali oching.'}
        </p>
      </div>
    );
  }

  if (!loaded || !role) return <div className="center-screen">Yuklanmoqda...</div>;

  return (
    <div className="app">
      <header className="topbar">
        {role === 'oshpaz' ? <b>Oshxona menyusi</b> : <span className="today-sum">Bugun: <b>{fmt(today.total)}</b> · {today.count} chek</span>}
        <span className={`sync ${!online ? 'off' : pending ? 'wait' : 'ok'}`}>
          {!online ? '● offline' : pending ? `● ${pending} kutmoqda` : '● saqlandi'}
        </span>
        <button className="theme-btn" onClick={toggleTheme} aria-label={scheme === 'dark' ? "Yorug' rejim" : 'Tungi rejim'}>
          <Icon n={scheme === 'dark' ? 'sun' : 'moon'} size={20} />
        </button>
      </header>

      <main className="content">
        {tab === 'kassa' && <Kassa />}
        {tab === 'cheklar' && <Cheklar />}
        {tab === 'nasiya' && <Nasiya />}
        {tab === 'menu' && <Menu />}
        {tab === 'smena' && <ShiftPage />}
        {tab === 'reports' && <Reports />}
      </main>

      <nav className="bottom-nav">
        {tabs.map((t) => (
          <button key={t.id} className={tab === t.id ? 'active' : ''} onClick={() => setTab(t.id)}><Icon n={t.icon} size={24} /><span>{t.label}</span></button>
        ))}
      </nav>

      {draftId && role !== 'kassir' && (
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
