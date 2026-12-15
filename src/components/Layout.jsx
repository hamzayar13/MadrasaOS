import { useEffect, useState } from 'react';
import { NavLink } from 'react-router-dom';
import { useAuth } from '../App';
import { api, isDemo } from '../lib/api';
import { pendingAttendance } from '../lib/offline';
import { MADRASA_NAME, ROLES, hijriDate, todayISO, weekdayDate } from '../lib/utils';
import { MOBILE_MAIN, groupsFor, navFor } from '../lib/nav';
import { LangSwitch, useLang, useT } from '../lib/i18n';
import { Icon, Logo } from './ui';

export { NAV, navFor } from '../lib/nav';

function useOfflineQueue() {
  const [pending, setPending] = useState(() => pendingAttendance().length);
  const [online, setOnline] = useState(() => navigator.onLine);
  useEffect(() => {
    const update = () => {
      setPending(pendingAttendance().length);
      setOnline(navigator.onLine);
    };
    window.addEventListener('madrasaos-offline-change', update);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      window.removeEventListener('madrasaos-offline-change', update);
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, []);
  return { pending, online };
}

export default function Layout({ children }) {
  const t = useT();
  useLang(); // re-render the dates when the language changes
  const { session, signOut } = useAuth();
  const role = session.user.role;
  const groups = groupsFor(role);
  const items = navFor(role);
  const { pending, online } = useOfflineQueue();
  const today = todayISO();
  const initials = session.user.name
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0])
    .join('')
    .toUpperCase();

  async function reset() {
    if (!confirm(t('Reset all demo data back to the sample data? Your demo changes will be lost.'))) return;
    await api.resetDemo();
    location.reload();
  }

  const mobileCols = Math.min(items.length, MOBILE_MAIN) + (items.length > MOBILE_MAIN ? 1 : 0);

  return (
    <div className="shell">
      <aside className="side">
        <div className="brand">
          <Logo size={30} />
          <div>
            <b>MadrasaOS</b>
            <small>{t('Office')}</small>
          </div>
        </div>
        <nav className="side-nav" aria-label={t('Main')}>
          {groups.map((g) => (
            <div key={g.label || 'top'} className="nav-group">
              {g.label && <p className="nav-label">{t(g.label)}</p>}
              {g.items.map((n) => (
                <NavLink key={n.to} to={n.to} end={n.to === '/'}>
                  <Icon name={n.icon} size={18} /> {t(n.label)}
                </NavLink>
              ))}
            </div>
          ))}
        </nav>
        <div className="side-foot">
          <div className="who">
            <span className="initials" aria-hidden="true">
              {initials}
            </span>
            <div>
              <b>{session.user.name}</b>
              <small>{t(ROLES[role])}</small>
            </div>
          </div>
          {isDemo && (
            <button className="side-btn" onClick={reset}>
              <Icon name="refresh" size={16} /> {t('Reset demo data')}
            </button>
          )}
          <button className="side-btn" onClick={signOut}>
            <Icon name="logout" size={16} /> {t('Sign out')}
          </button>
        </div>
      </aside>

      <div className="work">
        <header className="appbar">
          <span className="mobile-only">
            <Logo size={28} />
          </span>
          <div className="appbar-title">
            <b>{MADRASA_NAME}</b>
            <small className="mobile-only">
              <span>{weekdayDate(today)}</span>
              <span>{hijriDate(today)}</span>
            </small>
          </div>
          <div className="appbar-date desktop-only" aria-label={t('Today')}>
            <b>{weekdayDate(today)}</b>
            <small>{hijriDate(today)}</small>
          </div>
          <div className="top-actions">
            <LangSwitch className="btn s sm" />
            <button className="icon-btn mobile-only" onClick={signOut} aria-label={t('Sign out')}>
              <Icon name="logout" />
            </button>
          </div>
        </header>

        <main className="main">
          {isDemo && (
            <div className="demo-bar">
              {t('Demo mode: sample data, saved in this browser only.')}
              <button className="link-btn mobile-only" onClick={reset}>
                {t('Reset')}
              </button>
            </div>
          )}
          {(!online || pending > 0) && (
            <div className="note warn" role="status">
              <Icon name="wifi" size={18} />
              <span>
                {!online && t('No internet. Attendance you save is kept on this device.')} {pending > 0 && t('{n} attendance saves waiting to upload.', { n: pending })}
              </span>
            </div>
          )}
          {children}
        </main>
      </div>

      <nav className="bottom-nav" aria-label={t('Main')} style={{ gridTemplateColumns: `repeat(${mobileCols}, 1fr)` }}>
        {items.slice(0, MOBILE_MAIN).map((n) => (
          <NavLink key={n.to} to={n.to} end={n.to === '/'}>
            <Icon name={n.icon} size={22} />
            <span>{t(n.label)}</span>
          </NavLink>
        ))}
        {items.length > MOBILE_MAIN && (
          <NavLink to="/more">
            <Icon name="grid" size={22} />
            <span>{t('More')}</span>
          </NavLink>
        )}
      </nav>
    </div>
  );
}
