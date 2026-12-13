import { useEffect, useState } from 'react';
import { api, getToken, setToken, isOwner } from './lib';
import { BookingForm, Checkout, RoomModal, RoomForm } from './parts';
import { Dashboard, CalendarView, Reservations, RoomsView } from './views';
import { ReportsView } from './reports';
import Backup from './Backup';

// [menu name, screen, icon]
const TABS = {
  dash: ['Dashboard', Dashboard, '🏠'], cal: ['Calendar', CalendarView, '📅'],
  res: ['Reservations', Reservations, '📋'], rooms: ['Rooms', RoomsView, '🛏️'], rep: ['Reports', ReportsView, '📊'],
};
const THEMES = [['auto', '🖥️', 'Auto'], ['light', '☀️', 'Light'], ['dark', '🌙', 'Dark']];

// Light or dark mode: follows the device, or stays on the choice made with the theme button.
function useTheme() {
  const [mode, setMode] = useState(() => { try { return localStorage.getItem('lodgedesk_theme') || 'auto'; } catch { return 'auto'; } });
  useEffect(() => {
    const d = document.documentElement;
    if (mode === 'auto') d.removeAttribute('data-theme'); else d.setAttribute('data-theme', mode);
    try { mode === 'auto' ? localStorage.removeItem('lodgedesk_theme') : localStorage.setItem('lodgedesk_theme', mode); } catch { /* storage unavailable */ }
  }, [mode]);
  return [mode, () => setMode(m => THEMES[(THEMES.findIndex(t => t[0] === m) + 1) % THEMES.length][0])];
}
function ThemeButton({ mode, next }) {
  const t = THEMES.find(x => x[0] === mode);
  return <button className="btn ghost sm" onClick={next} title="Switch between automatic, light and dark">{t[1]} {t[2]}</button>;
}
// The logo; if the image can't load, the lodge name is shown instead so it is never empty.
function Brand() {
  const [ok, setOk] = useState(true);
  return ok ? <img src="/logo.png" alt="Jade Mountain View" onError={() => setOk(false)} /> : <span className="brand-text">Jade Mountain View</span>;
}

function Login({ done, mode, nextMode }) {
  const [f, setF] = useState({ email: '', password: '' }), [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  const go = async e => {
    e.preventDefault(); setBusy(true); setErr('');
    try { const r = await api('/auth/login', { method: 'POST', body: f }); setToken(r.token); done(); }
    catch (x) { setErr(x.message); setBusy(false); }
  };
  return (
    <div className="login">
      <div className="login-theme"><ThemeButton mode={mode} next={nextMode} /></div>
      <form className="card" onSubmit={go}>
        <div className="login-brand"><Brand /></div>
        <h2 style={{ textAlign: 'center' }}>Staff login</h2>
        <label>Email<input type="email" required autoComplete="username" value={f.email} onChange={e => setF({ ...f, email: e.target.value })} /></label>
        <label>Password<input type="password" required autoComplete="current-password" value={f.password} onChange={e => setF({ ...f, password: e.target.value })} /></label>
        <p className="err">{err}</p><button className="btn" disabled={busy}>{busy ? 'Signing in...' : 'Log in'}</button>
      </form>
    </div>
  );
}

export default function App() {
  const [authed, setAuthed] = useState(!!getToken());
  const [tab, setTab] = useState('dash'), [tick, setTick] = useState(0), [m, setM] = useState(null), [t, setT] = useState(null), [menu, setMenu] = useState(false);
  const [mode, nextMode] = useTheme();
  if (!authed) return <Login done={() => setAuthed(true)} mode={mode} nextMode={nextMode} />;

  const toast = (msg, bad) => { setT({ msg, bad }); setTimeout(() => setT(null), 2800); };
  const ctx = {
    tick, toast, bump: () => setTick(x => x + 1), open: setM, close: () => setM(null),
    run: async (fn, msg) => { try { await fn(); toast(msg); ctx.bump(); } catch (e) { toast(e.message, true); } },
  };
  const View = TABS[tab][1], tabs = Object.entries(TABS).filter(([k]) => k !== 'rep' || isOwner());
  const go = k => { setTab(k); setMenu(false); window.scrollTo(0, 0); };
  const newBooking = () => { setMenu(false); setM({ type: 'booking' }); };
  return (
    <div className="app">
      <div className={'scrim' + (menu ? ' show' : '')} onClick={() => setMenu(false)} />
      <aside className={'side' + (menu ? ' open' : '')}>
        <div className="sbrand"><Brand /><small>{new Date().toLocaleDateString('en', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</small></div>
        <button className="btn newbtn" onClick={newBooking}>+ New booking</button>
        <nav>{tabs.map(([k, [label, , icon]]) => <button key={k} className={tab === k ? 'on' : ''} onClick={() => go(k)}><span className="ico">{icon}</span>{label}</button>)}</nav>
        <div className="foot"><ThemeButton mode={mode} next={nextMode} /><button className="btn ghost sm" onClick={() => { setToken(); setAuthed(false); }}>Log out</button></div>
      </aside>
      <div className="main">
        <div className="mbar">
          <button className="btn ghost sm" aria-label="Open the menu" onClick={() => setMenu(true)}>☰ Menu</button>
          <span className="grow"><Brand /></span>
          <button className="btn sm" onClick={newBooking}>+ New</button>
        </div>
        <div className="wrap">
          <View ctx={ctx} />
          {tab === 'rooms' && <Backup ctx={ctx} />}
        </div>
      </div>
      {m?.type === 'booking' && <BookingForm key={m.b?._id || 'new'} b={m.b} pre={m.pre} ctx={ctx} />}
      {m?.type === 'out' && <Checkout b={m.b} ctx={ctx} />}
      {m?.type === 'room' && <RoomModal key={m.r._id} r={m.r} ctx={ctx} />}
      {m?.type === 'roomform' && <RoomForm key={m.r?._id || 'new'} r={m.r} ctx={ctx} />}
      {t && <div className={'toast' + (t.bad ? ' bad' : '')}>{t.msg}</div>}
    </div>
  );
}
