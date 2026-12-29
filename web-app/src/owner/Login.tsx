import { useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { api } from '../api';
import { useI18n } from '../i18n';
import { Button, LangSwitch, TextInput } from '../ui';

/** O1: email + password + 2FA. */
export default function Login() {
  const { t, err } = useI18n();
  const nav = useNavigate();
  const h = api.demo?.hints;
  const [email, setEmail] = useState(h?.ownerEmail ?? '');
  const [password, setPassword] = useState(h?.ownerPassword ?? '');
  const [totp, setTotp] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  if (api.auth.current('owner')) return <Navigate to="/o/dashboard" replace />;
  const go = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setMsg('');
    try { await api.auth.ownerLogin(email, password, totp); nav('/o/dashboard', { replace: true }); } catch (x) { setMsg(err(x)); } finally { setBusy(false); }
  };
  return (
    <div className="theme-owner login-wrap">
      <form className="panel login-panel" onSubmit={go}>
        <header><b>{t('o.brand')}</b><span className="right">O1</span></header>
        <div className="body stack">
          <div><h1 style={{ fontSize: '1.3rem' }}>{t('o.login.title')}</h1><p className="muted small" style={{ marginTop: 4 }}>{t('o.login.sub')}</p></div>
          <TextInput label={t('o.login.email')} type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} />
          <TextInput label={t('o.login.password')} type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
          <TextInput label={t('o.login.totp')} inputMode="numeric" autoComplete="one-time-code" maxLength={6} error={msg} value={totp} onChange={(e) => setTotp(e.target.value.replace(/\D/g, ''))} />
          <Button type="submit" block loading={busy} disabled={(totp.length !== 0 && totp.length !== 6) || !email || !password}>{t('o.login.go')}</Button>
          <LangSwitch />
          {h && <p className="xs muted mono">{t('o.login.demo', { email: h.ownerEmail, password: h.ownerPassword, totp: h.ownerTotp })}</p>}
        </div>
      </form>
    </div>
  );
}
