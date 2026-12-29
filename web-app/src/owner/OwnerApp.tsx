import { useEffect, useState } from 'react';
import { Navigate, NavLink, Outlet, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { api } from '../api';
import { useI18n, type Key } from '../i18n';
import { useAsync } from '../lib/hooks';
import { Icon, LangSwitch, type IconName } from '../ui';
import Login from './Login';
import Dashboard from './Dashboard';
import Requests from './Requests';
import RequestDetail from './RequestDetail';
import Workers from './Workers';
import Customers from './Customers';
import Settings from './Settings';
import Reports from './Reports';
import Audit from './Audit';

const NAV: { to: string; icon: IconName; label: Key }[] = [
  { to: '/o/dashboard', icon: 'grid', label: 'o.nav.dashboard' },
  { to: '/o/requests', icon: 'list', label: 'o.nav.requests' },
  { to: '/o/workers', icon: 'tool', label: 'o.nav.workers' },
  { to: '/o/customers', icon: 'users', label: 'o.nav.customers' },
  { to: '/o/reports', icon: 'chart', label: 'o.nav.reports' },
  { to: '/o/settings', icon: 'settings', label: 'o.nav.settings' },
  ...(api.capabilities.audit ? [{ to: '/o/audit', icon: 'shield', label: 'o.nav.audit' as const }] : []),
];

function Shell() {
  const { t } = useI18n();
  const nav = useNavigate();
  const loc = useLocation();
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [loc.pathname]);
  const stats = useAsync(() => api.admin.stats(), [], { pollMs: 10000 });
  if (!api.auth.current('owner')) return <Navigate to="/o/login" replace />;
  const current = NAV.find((n) => loc.pathname.startsWith(n.to));
  return (
    <div className="theme-owner owner-shell">
      <aside className={`owner-side ${open ? 'open' : ''}`} aria-label={t('o.navAria')}>
        <div className="owner-brand"><i />{t('o.brand')}</div>
        <nav className="owner-nav">
          {NAV.map((n) => (
            <NavLink key={n.to} to={n.to}>
              <Icon name={n.icon} size={18} />{t(n.label)}
              {n.to === '/o/workers' && !!stats.data?.supply.pendingApproval && <span className="count">{stats.data.supply.pendingApproval}</span>}
              {n.to === '/o/requests' && !!stats.data?.counts.unmatched && <span className="count">{stats.data.counts.unmatched}</span>}
            </NavLink>
          ))}
        </nav>
        <div className="spacer" />
        <div style={{ padding: '0 4px' }}><LangSwitch /></div>
        <a className="small-link" href="/c">{t('o.switch.customer')}</a>
        <a className="small-link" href="/w">{t('o.switch.worker')}</a>
        <button className="btn secondary sm" onClick={async () => { await api.auth.logout('owner'); nav('/o/login', { replace: true }); }}><Icon name="logout" size={16} /> {t('common.signOut')}</button>
      </aside>
      <div className="owner-main">
        <div className="owner-top">
          <h1>
            <button className="icon-btn menu-btn" aria-label={t('common.menu')} onClick={() => setOpen(!open)}><Icon name="menu" /></button>
            {current ? t(current.label) : t('o.brand')}
          </h1>
          <span className="state">{t('o.dash.live')}</span>
        </div>
        <Outlet context={{ stats }} />
      </div>
    </div>
  );
}

export default function OwnerApp() {
  return (
    <Routes>
      <Route path="login" element={<Login />} />
      <Route element={<Shell />}>
        <Route path="dashboard" element={<Dashboard />} />
        <Route path="requests" element={<Requests />} />
        <Route path="requests/:id" element={<RequestDetail />} />
        <Route path="workers" element={<Workers />} />
        <Route path="customers" element={<Customers />} />
        <Route path="reports" element={<Reports />} />
        <Route path="settings" element={<Settings />} />
        {api.capabilities.audit && <Route path="audit" element={<Audit />} />}
      </Route>
      <Route path="*" element={<Navigate to={api.auth.current('owner') ? '/o/dashboard' : '/o/login'} replace />} />
    </Routes>
  );
}
