import { Link } from 'react-router-dom';
import { api } from '../api';
import { useI18n } from '../i18n';
import { MobileShell } from '../ui/MobileShell';
import { Button, Icon, LangSwitch, LinkButton } from '../ui';
import { Navigate } from 'react-router-dom';

export default function Welcome() {
  const { t } = useI18n();
  if (api.auth.current('customer')) return <Navigate to="/c/home" replace />;
  const steps = [
    ['c.welcome.step1', 'c.welcome.step1b', 'note'],
    ['c.welcome.step2', 'c.welcome.step2b', 'bell'],
    ['c.welcome.step3', 'c.welcome.step3b', 'check'],
  ] as const;
  return (
    <MobileShell title={t('c.title')} others={[{ href: '/w', label: 'c.switch.worker' }, { href: '/o', label: 'c.switch.owner' }]}>
      <div className="stack-lg">
        <div className="page-title" style={{ marginTop: 14 }}>
          <h1>{t('c.welcome.title')}</h1>
          <p>{t('c.welcome.sub')}</p>
        </div>
        <ol className="list" style={{ listStyle: 'none', padding: 0, margin: 0 }}>
          {steps.map(([a, b, icon], i) => (
            <li key={a} className="card row" style={{ alignItems: 'flex-start' }}>
              <span className="avatar" aria-hidden="true"><Icon name={icon} /></span>
              <div>
                <div className="strong">{i + 1}. {t(a)}</div>
                <div className="muted small">{t(b)}</div>
              </div>
            </li>
          ))}
        </ol>
        <div className="stack-sm">
          <div className="strong small">{t('c.welcome.lang')}</div>
          <LangSwitch />
        </div>
        <LinkButton href="/c/signup" block size="lg">{t('c.welcome.start')}</LinkButton>
        <DemoNote />
        <Link to="/" className="small muted center" style={{ display: 'block' }}>LBproject</Link>
      </div>
    </MobileShell>
  );
}

export function DemoNote({ app = 'customer' }: { app?: 'customer' | 'worker' }) {
  const { t, lang } = useI18n();
  if (!api.demo) return null;
  const h = api.demo.hints;
  return (
    <div className="banner">
      <Icon name="info" size={18} />
      <div>
        <strong>{t('common.demo.title')}{lang === 'bn' ? '।' : '.'}</strong> {t('common.demo.body', { otp: h.otp })} <span className="mono">{app === 'customer' ? h.customerPhone : h.workerPhone}</span>
        <div style={{ marginTop: 8 }}><Button size="sm" variant="secondary" onClick={() => void api.demo!.reset().then(() => location.reload())}>{t('common.demo.reset')}</Button></div>
      </div>
    </div>
  );
}
