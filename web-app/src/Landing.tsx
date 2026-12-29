import { Link } from 'react-router-dom';
import { api } from './api';
import { useI18n } from './i18n';
import { useInstall } from './lib/hooks';
import { Button, Icon, LangSwitch } from './ui';

/** Demo entry: pick which app to open. In production each app would have its own address. */
export default function Landing() {
  const { t } = useI18n();
  const { canInstall, install } = useInstall();
  const apps = [
    { to: '/c', glyph: '🏠', title: t('role.customer'), sub: t('landing.customer') },
    { to: '/w', glyph: '🛠️', title: t('role.worker'), sub: t('landing.worker') },
    { to: '/o', glyph: '🖥️', title: t('role.owner'), sub: t('landing.owner') },
  ];
  return (
    <>
      <header className="app-header"><h1>{t('app.name')}</h1></header>
      <main className="landing stack-lg">
        <div className="page-title"><h1>{t('app.tagline')}</h1><p>{t('landing.intro')}</p></div>
        <div className="stack-sm"><div className="strong small">{t('common.language')}</div><LangSwitch /></div>
        <div className="list">
          {apps.map((a) => (
            <Link key={a.to} to={a.to} className="card role-card"><span className="glyph" aria-hidden="true">{a.glyph}</span><span className="grow"><span className="strong" style={{ display: 'block', fontSize: '1.1rem' }}>{a.title}</span><span className="muted small">{a.sub}</span></span><Icon name="chevR" /></Link>
          ))}
        </div>
        {api.demo && (
          <div className="card flat stack-sm small">
            <div className="strong">{t('common.demo.title')}</div>
            <div className="mono">{t('landing.demoCustomer', { customer: api.demo.hints.customerPhone, worker: api.demo.hints.workerPhone, otp: api.demo.hints.otp })}</div>
            <div className="mono">{t('landing.demoOwner', { email: api.demo.hints.ownerEmail, password: api.demo.hints.ownerPassword, totp: api.demo.hints.ownerTotp })}</div>
          </div>
        )}
        {canInstall && <Button variant="secondary" icon="download" onClick={install}>{t('common.install')}</Button>}
      </main>
    </>
  );
}
