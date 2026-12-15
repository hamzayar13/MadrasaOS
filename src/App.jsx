import { createContext, useContext, useEffect, useState } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { api, isDemo, uploadAttendance } from './lib/api';
import { flushAttendance, pendingAttendance } from './lib/offline';
import { can } from './lib/utils';
import { useT } from './lib/i18n';
import { useToast } from './components/ui';
import Layout from './components/Layout';
import Login from './pages/Login';
import Dashboard from './pages/Dashboard';
import Students from './pages/Students';
import Attendance from './pages/Attendance';
import Hifz from './pages/Hifz';
import Fees from './pages/Fees';
import Funds from './pages/Funds';
import Reports from './pages/Reports';
import Ask from './pages/Ask';
import Announcements from './pages/Announcements';
import Staff from './pages/Staff';
import ImportRegister from './pages/ImportRegister';
import ParentPortal from './pages/ParentPortal';
import More from './pages/More';
import Planned from './pages/Planned';

const AuthCtx = createContext(null);
export const useAuth = () => useContext(AuthCtx);

// Which pages each role may open (same rules as the database).
const PAGES = [
  { path: '/students', element: <Students />, need: null },
  { path: '/attendance', element: <Attendance />, need: 'attendance' },
  { path: '/hifz', element: <Hifz />, need: 'hifz' },
  { path: '/fees', element: <Fees />, need: 'fees' },
  { path: '/funds', element: <Funds />, need: 'funds' },
  { path: '/reports', element: <Reports />, need: 'reports' },
  { path: '/ask', element: <Ask />, need: null },
  { path: '/announcements', element: <Announcements />, need: null },
  { path: '/staff', element: <Staff />, need: 'staff' },
  { path: '/import', element: <ImportRegister />, need: 'importRegister' },
  { path: '/more', element: <More />, need: null },
  { path: '/planned', element: <Planned />, need: null },
];

export default function App() {
  const location = useLocation();
  const t = useT();
  const toast = useToast();
  const [session, setSession] = useState(undefined); // undefined = still checking

  useEffect(() => {
    api.getSession().then(setSession).catch(() => setSession(null));
  }, []);

  // Offline attendance: upload anything saved on this device, now and whenever the connection returns.
  useEffect(() => {
    if (isDemo || !session) return;
    const flush = () =>
      flushAttendance(uploadAttendance)
        .then((n) => n && toast(t('Uploaded attendance saved offline ({n})', { n })))
        .catch((e) => toast(e.message, 'bad'));
    if (pendingAttendance().length) flush();
    window.addEventListener('online', flush);
    return () => window.removeEventListener('online', flush);
  }, [session, t, toast]);

  const auth = {
    session,
    signIn: async (email, password) => setSession(await api.signIn(email, password)),
    signOut: async () => {
      await api.signOut();
      setSession(null);
    },
  };

  // Pages that work without signing in.
  if (location.pathname.startsWith('/p/')) {
    return (
      <Routes>
        <Route path="/p/:token" element={<ParentPortal />} />
      </Routes>
    );
  }

  if (session === undefined) return <div className="loading full">{t('Loading…')}</div>;

  const role = session?.user.role;
  return (
    <AuthCtx.Provider value={auth}>
      {!session ? (
        <Routes>
          <Route path="*" element={<Login />} />
        </Routes>
      ) : (
        <Layout>
          <Routes>
            <Route path="/" element={<Dashboard />} />
            {PAGES.filter((p) => !p.need || can(role, p.need)).map((p) => (
              <Route key={p.path} path={p.path} element={p.element} />
            ))}
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Layout>
      )}
    </AuthCtx.Provider>
  );
}
