import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, type GeoPoint } from '../api';
import { en, bn, useI18n } from '../i18n';
import { useCategories } from '../lib/catalog';
import { useAsync, useInstall } from '../lib/hooks';
import { Avatar, Badge, Button, Check, ConfirmSheet, LangSwitch, ListSkeleton, SelectInput, Sheet, Stars, useAction } from '../ui';
import { LocationPicker } from '../ui/LocationPicker';
import { DemoNote } from '../customer/Welcome';

/** W8: services, radius, availability hours, notification settings. */
export default function Profile() {
  const { t, name, place, skill } = useI18n();
  const nav = useNavigate();
  const run = useAction();
  const { byId } = useCategories();
  const { canInstall, install } = useInstall();
  const { data: p, reload } = useAsync(() => api.worker.profile(), []);
  const [radius, setRadius] = useState(10);
  const [baseOpen, setBaseOpen] = useState(false);
  const [pin, setPin] = useState<GeoPoint | null>(null);
  const [area, setArea] = useState<string | undefined>();
  const [out, setOut] = useState(false);
  useEffect(() => { if (p) { setRadius(p.serviceRadiusKm); setPin(p.base ?? null); setArea(p.baseArea); } }, [p]);
  if (!p) return <ListSkeleton n={3} h={120} />;
  const save = (x: Parameters<typeof api.worker.saveProfile>[0]) => run(() => api.worker.saveProfile(x), t('w.profile.saved')).then(reload);
  const hours = ['w.profile.hours1', 'w.profile.hours2', 'w.profile.hours3', 'w.profile.hours4'] as const;
  // The hours are stored as the English text (so a worker who switches language still sees their choice selected) and shown in the current language.
  const hoursKey = hours.find((k) => en[k] === p?.hours || bn[k] === p?.hours);

  return (
    <div className="stack">
      <section className="card stack">
        <div className="row"><Avatar name={p.displayName} src={p.photo} size="lg" /><div className="grow"><h1 style={{ fontSize: '1.25rem' }}>{p.displayName}</h1><Stars value={p.ratingAvg} count={p.ratingCount} /><div className="xs muted">{t('w.profile.member', { n: p.completedJobs, r: p.ratingAvg ? p.ratingAvg.toFixed(1) : '–' })}</div></div></div>
        <div className="row between"><span className="small muted">{t('w.profile.status')}</span><Badge tone={p.status === 'ACTIVE' ? 'ok' : 'warn'}>{t(`w.status.${p.status}`)}</Badge></div>
      </section>

      <section className="card stack-sm">
        <h2 style={{ fontSize: '1.05rem' }}>{t('w.profile.services')}</h2>
        {p.services.map((s) => { const c = byId.get(s.categoryId); return <div key={s.categoryId} className="worker-pill"><span><span className="strong">{c?.icon} {c ? name(c) : ''}</span><br /><span className="xs muted">{s.skills.map(skill).join(' · ') || '—'}</span></span><span className="xs muted">{t('common.yrs', { n: s.yearsExperience })}</span></div>; })}
      </section>

      <section className="card stack">
        <div className="row between"><label htmlFor="rad" className="strong">{t('w.profile.radius')}</label><span className="badge info plain">{t('common.km', { n: radius })}</span></div>
        <input id="rad" type="range" min={1} max={20} value={radius} onChange={(e) => setRadius(Number(e.target.value))} onPointerUp={() => radius !== p.serviceRadiusKm && void save({ serviceRadiusKm: radius })} onKeyUp={() => radius !== p.serviceRadiusKm && void save({ serviceRadiusKm: radius })} aria-valuetext={t('common.km', { n: radius })} />
        <div className="xs muted">{t('w.ob.radiusHint')}</div>
        <div className="row between"><div><div className="strong small">{t('w.ob.base')}</div><div className="small muted">{place(p.baseArea)}</div></div><Button size="sm" variant="secondary" onClick={() => setBaseOpen(true)}>{t('w.profile.editBase')}</Button></div>
        <SelectInput label={t('w.profile.hours')} value={hoursKey ?? ''} onChange={(e) => void save({ hours: en[e.target.value as typeof hours[number]] })}>
          {!hoursKey && <option value="">{p.hours}</option>}
          {hours.map((k) => <option key={k} value={k}>{t(k)}</option>)}
        </SelectInput>
      </section>

      <section className="card stack">
        <h2 style={{ fontSize: '1.05rem' }}>{t('w.profile.notify')}</h2>
        <Check checked={p.notifyPush} onChange={(v) => void save({ notifyPush: v })}>{t('w.profile.push')}</Check>
        <Check checked={p.notifySms} onChange={(v) => void save({ notifySms: v })}>{t('w.profile.sms')}</Check>
        <div><div className="strong small" style={{ marginBottom: 8 }}>{t('common.language')}</div><LangSwitch /></div>
        {canInstall && <div className="stack-sm"><p className="muted small">{t('common.installHint')}</p><Button variant="secondary" icon="download" onClick={install}>{t('common.install')}</Button></div>}
        <DemoNote app="worker" />
        <Button block variant="danger-outline" icon="logout" onClick={() => setOut(true)}>{t('common.signOut')}</Button>
      </section>

      <Sheet open={baseOpen} onClose={() => setBaseOpen(false)} title={t('w.profile.editBase')} footer={<><Button block onClick={async () => { if (pin) await save({ base: pin, baseArea: area }); setBaseOpen(false); }}>{t('common.save')}</Button><Button block variant="secondary" onClick={() => setBaseOpen(false)}>{t('common.cancel')}</Button></>}>
        <LocationPicker value={pin} area={area} radiusKm={radius} onChange={(pt, a) => { setPin(pt); if (a) setArea(a); }} height={200} />
      </Sheet>
      <ConfirmSheet open={out} title={t('w.profile.signOutTitle')} confirmLabel={t('common.signOut')} onClose={() => setOut(false)} onConfirm={async () => { await api.auth.logout('worker'); nav('/w/welcome', { replace: true }); }} />
    </div>
  );
}
