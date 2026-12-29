import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api';
import type { GeoPoint } from '../api/types';
import { useI18n } from '../i18n';
import { DHAKA_CENTER } from '../lib/geo';
import { normalizeBdPhone, formatPhone } from '../lib/phone';
import { MobileShell } from '../ui/MobileShell';
import { Button, TextInput, useAction, Banner } from '../ui';
import { LocationPicker } from '../ui/LocationPicker';

type Step = 'phone' | 'otp' | 'name' | 'address';

/** C2: phone -> OTP -> name (+ optional email) -> address with map pin. */
export default function Signup() {
  const { t, err } = useI18n();
  const nav = useNavigate();
  const run = useAction();
  const demoHint = api.demo?.hints;
  const [step, setStep] = useState<Step>('phone');
  const [phone, setPhone] = useState(demoHint?.customerPhone ?? '');
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [line1, setLine1] = useState('');
  const [pin, setPin] = useState<GeoPoint | null>(DHAKA_CENTER);
  const [area, setArea] = useState<string | undefined>('Gulshan 2');
  const [errMsg, setErrMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const e164 = normalizeBdPhone(phone);
  const stepIndex = ['phone', 'otp', 'name', 'address'].indexOf(step);

  const sendCode = async () => {
    if (!e164) return setErrMsg(t('auth.phoneInvalid'));
    setErrMsg(''); setBusy(true);
    const r = await run(() => api.auth.requestOtp(phone));
    setBusy(false);
    if (r) setStep('otp');
  };
  const verify = async () => {
    setErrMsg(''); setBusy(true);
    try {
      const r = await api.auth.verifyOtp(phone, code, 'customer');
      const me = await api.customer.me();
      setName(me.fullName); setEmail(me.email ?? '');
      if (!me.fullName) setStep('name');
      else if (!me.addresses.length) setStep('address');
      else nav('/c/home', { replace: true });
      void r;
    } catch (e) { setErrMsg(err(e)); } finally { setBusy(false); }
  };
  const saveName = async () => {
    setErrMsg(''); setBusy(true);
    try { await api.customer.updateMe({ fullName: name, email }); setStep('address'); } catch (e) { setErrMsg(err(e)); } finally { setBusy(false); }
  };
  const saveAddress = async () => {
    if (!pin || !line1.trim()) return setErrMsg(t('err.ADDRESS_REQUIRED'));
    setErrMsg(''); setBusy(true);
    try {
      await api.customer.saveAddress({ label: 'Home', line1: line1.trim(), area: area ?? 'Dhaka', city: 'Dhaka', lat: pin.lat, lon: pin.lon, isDefault: true });
      nav('/c/home', { replace: true });
    } catch (e) { setErrMsg(err(e)); } finally { setBusy(false); }
  };

  return (
    <MobileShell title={t('c.signup.title')} back={step === 'phone' ? '/c/welcome' : undefined} others={[]}>
      <div className="wizard-progress" aria-hidden="true">{[0, 1, 2, 3].map((i) => <i key={i} className={i <= stepIndex ? 'on' : ''} />)}</div>
      <section className="card stack" aria-live="polite">
        {step === 'phone' && (
          <>
            <div><h2>{t('c.signup.phoneTitle')}</h2><p className="muted small" style={{ marginTop: 4 }}>{t('c.signup.phoneSub')}</p></div>
            <TextInput label={t('auth.phone')} hint={t('auth.phoneHint')} error={errMsg} inputMode="tel" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && void sendCode()} />
            <Button block loading={busy} onClick={sendCode}>{t('auth.sendCode')}</Button>
            {demoHint && <Banner>{t('common.demo.body', { otp: demoHint.otp })}</Banner>}
          </>
        )}
        {step === 'otp' && (
          <>
            <div><h2>{t('auth.code')}</h2><p className="muted small" style={{ marginTop: 4 }}>{t('auth.codeSent', { phone: e164 ? formatPhone(e164) : phone })}</p></div>
            <TextInput label={t('auth.codeHint')} className="otp" error={errMsg} inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} onKeyDown={(e) => e.key === 'Enter' && code.length === 6 && void verify()} autoFocus />
            <Button block loading={busy} disabled={code.length !== 6} onClick={verify}>{t('auth.verify')}</Button>
            <Button block variant="ghost" onClick={() => { setStep('phone'); setCode(''); setErrMsg(''); }}>{t('auth.changeNumber')}</Button>
            {demoHint && <Banner>{t('common.demo.body', { otp: demoHint.otp })}</Banner>}
          </>
        )}
        {step === 'name' && (
          <>
            <h2>{t('c.signup.nameTitle')}</h2>
            <TextInput label={t('c.signup.name')} placeholder={t('c.signup.namePh')} autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} autoFocus />
            <TextInput label={t('c.signup.email')} optional hint={t('c.signup.emailHint')} type="email" autoComplete="email" error={errMsg} value={email} onChange={(e) => setEmail(e.target.value)} />
            <Button block loading={busy} disabled={name.trim().length < 2} onClick={saveName}>{t('common.continue')}</Button>
          </>
        )}
        {step === 'address' && (
          <>
            <div><h2>{t('c.signup.addrTitle')}</h2><p className="muted small" style={{ marginTop: 4 }}>{t('c.signup.addrSub')}</p></div>
            <LocationPicker value={pin} area={area} onChange={(p, a) => { setPin(p); if (a) setArea(a); }} />
            <TextInput label={t('c.signup.line1')} placeholder={t('c.signup.line1Ph')} error={errMsg} value={line1} onChange={(e) => setLine1(e.target.value)} />
            <Button block loading={busy} onClick={saveAddress}>{t('c.signup.finish')}</Button>
          </>
        )}
      </section>
    </MobileShell>
  );
}
