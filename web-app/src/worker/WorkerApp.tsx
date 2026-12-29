import { useEffect, useRef } from 'react';
import { Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom';
import { api } from '../api';
import { useI18n } from '../i18n';
import { useAsync } from '../lib/hooks';
import { MobileShell, type Tab } from '../ui/MobileShell';
import { ListSkeleton, useToast } from '../ui';
import Login from './Login';
import Onboarding from './Onboarding';
import Pending from './Pending';
import Home from './Home';
import Offers from './Offers';
import Jobs from './Jobs';
import JobDetail from './JobDetail';
import Profile from './Profile';

const OTHERS = [{ href: '/c', label: 'w.switch.customer' as const }, { href: '/o', label: 'w.switch.owner' as const }];

/** Sends the worker to the right place for their approval status (W1 -> W2 -> W6). */
function Gate() {
  const { t } = useI18n();
  const toast = useToast();
  const loc = useLocation();
  const session = api.auth.current('worker');
  const { data: profile } = useAsync(() => api.worker.profile(), [session?.userId]);
  const offers = useAsync(() => api.worker.offers(), [session?.userId], { pollMs: 8000 });
  const seen = useRef<Set<string> | null>(null);

  // "Push" stand-in: toast when a brand new offer arrives while the app is open.
  useEffect(() => {
    if (!offers.data) return;
    const live = offers.data.filter((o) => o.status === 'NOTIFIED');
    if (seen.current === null) { seen.current = new Set(offers.data.map((o) => o.id)); return; }
    const fresh = live.filter((o) => !seen.current!.has(o.id));
    offers.data.forEach((o) => seen.current!.add(o.id));
    if (fresh.length) toast(t('w.home.newOffer'), 'ok');
  }, [offers.data, toast, t]);

  if (!session) return <Navigate to="/w/welcome" replace />;
  if (!profile) return <MobileShell title={t('w.title')} others={OTHERS}><ListSkeleton n={3} /></MobileShell>;

  const p = loc.pathname;
  const onboarding = p.startsWith('/w/onboarding');
  const pending = p.startsWith('/w/pending');
  if (profile.status === 'DRAFT' && !onboarding) return <Navigate to="/w/onboarding" replace />;
  if ((profile.status === 'PENDING' || profile.status === 'SUSPENDED' || profile.status === 'REJECTED') && !pending && !onboarding) return <Navigate to="/w/pending" replace />;
  if (profile.status === 'ACTIVE' && (onboarding || pending)) return <Navigate to="/w/home" replace />;

  const fresh = (offers.data ?? []).filter((o) => o.status === 'NOTIFIED' || o.status === 'VIEWED').length;
  const tabs: Tab[] = [
    { to: '/w/home', icon: 'home', label: 'w.tab.home' },
    { to: '/w/offers', icon: 'bell', label: 'w.tab.offers', count: fresh },
    { to: '/w/jobs', icon: 'briefcase', label: 'w.tab.jobs' },
    { to: '/w/profile', icon: 'user', label: 'w.tab.profile' },
  ];
  const showTabs = profile.status === 'ACTIVE' && !/^\/w\/jobs\/./.test(p);
  const back = /^\/w\/jobs\/./.test(p) ? '/w/jobs' : undefined;
  return (
    <MobileShell title={onboarding ? t('w.ob.title') : t('w.title')} tabs={showTabs ? tabs : undefined} others={OTHERS} back={back}>
      <Outlet />
    </MobileShell>
  );
}

export default function WorkerApp() {
  return (
    <Routes>
      <Route path="welcome" element={<Login />} />
      <Route element={<Gate />}>
        <Route path="onboarding" element={<Onboarding />} />
        <Route path="pending" element={<Pending />} />
        <Route path="home" element={<Home />} />
        <Route path="offers" element={<Offers />} />
        <Route path="jobs" element={<Jobs />} />
        <Route path="jobs/:id" element={<JobDetail />} />
        <Route path="profile" element={<Profile />} />
      </Route>
      <Route path="*" element={<Navigate to={api.auth.current('worker') ? '/w/home' : '/w/welcome'} replace />} />
    </Routes>
  );
}
