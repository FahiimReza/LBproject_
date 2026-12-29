import { useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { api } from '../api';
import { useI18n } from '../i18n';
import { formatPhone, normalizeBdPhone } from '../lib/phone';
import { MobileShell } from '../ui/MobileShell';
import { Button, Icon, LangSwitch, TextInput, useAction } from '../ui';
import { DemoNote } from '../customer/Welcome';

/** W1 step 1: welcome + phone OTP. New numbers continue to the onboarding wizard. */
export default function Login() {
  const { t, err } = useI18n();
  const nav = useNavigate();
  const run = useAction();
  const [phone, setPhone] = useState(api.demo?.hints.workerPhone ?? '');
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(false);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  if (api.auth.current('worker')) return <Navigate to="/w/home" replace />;
  const e164 = normalizeBdPhone(phone);

  const send = async () => {
    if (!e164) return setMsg(t('auth.phoneInvalid'));
    setMsg(''); setBusy(true);
    const r = await run(() => api.auth.requestOtp(phone));
    setBusy(false);
    if (r) setSent(true);
  };
  const verify = async () => {
    setMsg(''); setBusy(true);
    try { await api.auth.verifyOtp(phone, code, 'worker'); nav('/w/home', { replace: true }); } catch (e) { setMsg(err(e)); } finally { setBusy(false); }
  };
  const points = [['w.welcome.p1', 'w.welcome.p1b', 'lock'], ['w.welcome.p2', 'w.welcome.p2b', 'check'], ['w.welcome.p3', 'w.welcome.p3b', 'phone']] as const;

  return (
    <MobileShell title={t('w.title')} others={[{ href: '/c', label: 'w.switch.customer' }, { href: '/o', label: 'w.switch.owner' }]}>
      <div className="stack-lg">
        <div className="page-title" style={{ marginTop: 14 }}><h1>{t('w.welcome.title')}</h1><p>{t('w.welcome.sub')}</p></div>
        <section className="card stack" aria-live="polite">
          <h2>{t('w.login.title')}</h2>
          {!sent ? (
            <>
              <TextInput label={t('auth.phone')} hint={t('auth.phoneHint')} error={msg} inputMode="tel" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && void send()} />
              <Button block loading={busy} onClick={send}>{t('auth.sendCode')}</Button>
            </>
          ) : (
            <>
              <p className="muted small">{t('auth.codeSent', { phone: e164 ? formatPhone(e164) : phone })}</p>
              <TextInput label={t('auth.codeHint')} className="otp" error={msg} inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} onKeyDown={(e) => e.key === 'Enter' && code.length === 6 && void verify()} autoFocus />
              <Button block loading={busy} disabled={code.length !== 6} onClick={verify}>{t('auth.verify')}</Button>
              <Button block variant="ghost" onClick={() => { setSent(false); setCode(''); setMsg(''); }}>{t('auth.changeNumber')}</Button>
            </>
          )}
        </section>
        <ul className="list" style={{ listStyle: 'none', padding: 0, margin: 0 }}>
          {points.map(([a, b, icon]) => (
            <li key={a} className="row" style={{ alignItems: 'flex-start' }}><span className="avatar sm" aria-hidden="true"><Icon name={icon} size={16} /></span><div><div className="strong">{t(a)}</div><div className="muted small">{t(b)}</div></div></li>
          ))}
        </ul>
        <div className="stack-sm"><div className="strong small">{t('c.welcome.lang')}</div><LangSwitch /></div>
        <DemoNote app="worker" />
      </div>
    </MobileShell>
  );
}
