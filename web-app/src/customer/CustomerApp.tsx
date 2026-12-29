import { Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom';
import { api } from '../api';
import { useI18n } from '../i18n';
import { MobileShell, type Tab } from '../ui/MobileShell';
import { useAsync } from '../lib/hooks';
import Welcome from './Welcome';
import Signup from './Signup';
import Home from './Home';
import Category from './Category';
import NewRequest from './NewRequest';
import RequestDetail from './RequestDetail';
import Requests from './Requests';
import Profile from './Profile';

const OTHERS = [{ href: '/w', label: 'c.switch.worker' as const }, { href: '/o', label: 'c.switch.owner' as const }];

function Guard() {
  const s = api.auth.current('customer');
  if (!s) return <Navigate to="/c/welcome" replace />;
  return <Outlet />;
}

function TabsLayout() {
  const { t } = useI18n();
  const loc = useLocation();
  const { data } = useAsync(() => api.customer.requests(), []);
  const active = (data ?? []).filter((r) => ['OPEN', 'ACCEPTED', 'IN_PROGRESS', 'COMPLETED', 'UNMATCHED', 'EXPIRED'].includes(r.status)).length;
  const tabs: Tab[] = [
    { to: '/c/home', icon: 'home', label: 'c.tab.home' },
    { to: '/c/requests', icon: 'list', label: 'c.tab.requests', count: active },
    { to: '/c/profile', icon: 'user', label: 'c.tab.profile' },
  ];
  const detail = /^\/c\/(category|new|requests\/)/.test(loc.pathname);
  return (
    <MobileShell title={t('c.title')} tabs={detail ? undefined : tabs} others={OTHERS} back={detail ? true : undefined}>
      <Outlet />
    </MobileShell>
  );
}

export default function CustomerApp() {
  return (
    <Routes>
      <Route path="welcome" element={<Welcome />} />
      <Route path="signup" element={<Signup />} />
      <Route element={<Guard />}>
        <Route element={<TabsLayout />}>
          <Route path="home" element={<Home />} />
          <Route path="category/:id" element={<Category />} />
          <Route path="new" element={<NewRequest />} />
          <Route path="requests" element={<Requests />} />
          <Route path="requests/:id" element={<RequestDetail />} />
          <Route path="profile" element={<Profile />} />
        </Route>
      </Route>
      <Route path="*" element={<Navigate to={api.auth.current('customer') ? '/c/home' : '/c/welcome'} replace />} />
    </Routes>
  );
}
