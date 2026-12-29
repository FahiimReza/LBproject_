import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { api } from '../api';
import { useI18n } from '../i18n';
import { useCategories } from '../lib/catalog';
import { fmtLong, fmtTime } from '../lib/format';
import { navigateUrl } from '../lib/geo';
import { formatPhone } from '../lib/phone';
import { useAsync } from '../lib/hooks';
import { Banner, Button, ConfirmSheet, ErrorState, Icon, ListSkeleton, Sheet, Stars, StatusBadge, useAction } from '../ui';
import { MapView } from '../ui/MapView';

/** W4 (exact details after accept) + W5 (Arrived/Start -> Done). */
export default function JobDetail() {
  const { id = '' } = useParams();
  const { t, name, place } = useI18n();
  const nav = useNavigate();
  const run = useAction();
  const { byId } = useCategories();
  const { data: j, error, loading, reload } = useAsync(() => api.worker.job(id), [id], { pollMs: 6000 });
  const [doneOpen, setDoneOpen] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [reason, setReason] = useState('w.job.reason1');
  const [busy, setBusy] = useState(false);
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (loading && !j) return <ListSkeleton n={3} h={130} />;
  if (!j) return null;
  const cat = byId.get(j.categoryId);
  const steps = [
    { label: t('w.job.stepAccepted'), done: true },
    { label: t('w.job.stepStarted'), done: ['IN_PROGRESS', 'COMPLETED', 'CLOSED', 'DISPUTED'].includes(j.status) },
    { label: t('w.job.stepDone'), done: ['COMPLETED', 'CLOSED'].includes(j.status) },
  ];
  const active = j.status === 'ACCEPTED' || j.status === 'IN_PROGRESS';

  return (
    <div className="stack">
      <div className="row between"><div className="row"><span className="avatar" aria-hidden="true" style={{ fontSize: '1.4rem' }}>{cat?.icon}</span><h1 style={{ fontSize: '1.25rem' }}>{cat ? name(cat) : t('w.job.title')}</h1></div><StatusBadge status={j.status} /></div>

      <ol className="wizard-progress" style={{ listStyle: 'none', padding: 0, margin: 0 }} aria-label={t('common.progress')}>
        {steps.map((s) => <li key={s.label} style={{ flex: 1 }}><i className={s.done ? 'on' : ''} style={{ display: 'block', height: 5, borderRadius: 3, background: s.done ? 'var(--primary)' : 'var(--line-strong)' }} /><span className={`xs ${s.done ? 'strong' : 'muted'}`}>{s.label}</span></li>)}
      </ol>

      {j.status === 'COMPLETED' && <Banner tone="ok">{t('w.job.waitConfirm')}</Banner>}
      {j.status === 'DISPUTED' && <Banner tone="warn">{t('w.job.disputed')}</Banner>}

      <section className="card stack" aria-labelledby="cu">
        <h2 id="cu" style={{ fontSize: '1rem' }}>{t('w.job.customer')}</h2>
        <div className="row"><span className="avatar"><Icon name="user" /></span><div className="grow"><div className="strong">{j.customerName}</div><div className="small muted mono">{formatPhone(j.customerPhone)}</div></div></div>
        <a className="btn block lg" href={`tel:${j.customerPhone}`}><Icon name="phone" size={20} /> {t('w.job.call', { name: j.customerName.split(' ')[0] })}</a>
      </section>

      <section className="card stack" aria-labelledby="ad">
        <h2 id="ad" style={{ fontSize: '1rem' }}>{t('w.job.address')}</h2>
        <div><div className="strong">{j.address.line1}</div><div className="muted">{place(j.address.area)}, {place(j.address.city)}</div><div className="xs muted">{t('w.job.distance', { km: j.distanceKm })}</div></div>
        <MapView center={{ lat: j.address.lat, lon: j.address.lon }} height={190} />
        <a className="btn secondary block" href={navigateUrl(j.address)} target="_blank" rel="noopener noreferrer"><Icon name="nav" size={18} /> {t('w.job.navigate')} <Icon name="ext" size={14} /></a>
      </section>

      <section className="card stack-sm" aria-labelledby="wh">
        <h2 id="wh" style={{ fontSize: '1rem' }}>{t('w.job.what')}</h2>
        <p>{j.description}</p>
        {j.photos.length > 0 && <div className="photos">{j.photos.map((p, i) => <div className="ph" key={i}><img src={p} alt="" /></div>)}</div>}
        <div className="xs muted">{t(`urgency.${j.urgency}`)}{j.scheduledAt ? ` · ${fmtLong(j.scheduledAt)}` : ''} · {t('w.job.stepAccepted')} {fmtTime(j.acceptedAt)}</div>
      </section>

      {j.review && <section className="card stack-sm"><div className="strong">{t('w.job.review')}</div><Stars value={j.review.rating} />{j.review.comment && <p className="muted">“{j.review.comment}”</p>}</section>}

      {active && (
        <div className="stack-sm">
          {j.status === 'ACCEPTED' ? (
            <Button block size="lg" loading={busy} onClick={async () => { setBusy(true); await run(() => api.worker.start(j.id)); setBusy(false); await reload(); }}>{t('w.job.start')}</Button>
          ) : (
            <Button block size="lg" onClick={() => setDoneOpen(true)} icon="check">{t('w.job.complete')}</Button>
          )}
          <Button block variant="ghost" onClick={() => setCancelOpen(true)}>{t('w.job.cancel')}</Button>
        </div>
      )}

      <ConfirmSheet open={doneOpen} title={t('w.job.completeTitle')} body={t('w.job.completeBody')} confirmLabel={t('w.job.complete')} onClose={() => setDoneOpen(false)} onConfirm={async () => { await run(() => api.worker.complete(j.id)); setDoneOpen(false); await reload(); }} />
      <Sheet open={cancelOpen} onClose={() => setCancelOpen(false)} title={t('w.job.cancelTitle')} footer={<><Button block variant="danger" onClick={async () => { await run(() => api.worker.cancelJob(j.id, t(reason as 'w.job.reason1')), t('w.job.cancelled')); setCancelOpen(false); nav('/w/jobs', { replace: true }); }}>{t('w.job.cancelYes')}</Button><Button block variant="secondary" onClick={() => setCancelOpen(false)}>{t('common.cancel')}</Button></>}>
        <p className="muted small">{t('w.job.cancelBody')}</p>
        <div className="stack-sm" role="radiogroup" aria-label={t('w.job.cancelReason')}>
          {(['w.job.reason1', 'w.job.reason2', 'w.job.reason3', 'w.job.reason4'] as const).map((k) => (
            <label key={k} className="check worker-pill" style={{ marginTop: 0 }}><input type="radio" name="reason" checked={reason === k} onChange={() => setReason(k)} /><span>{t(k)}</span></label>
          ))}
        </div>
      </Sheet>
    </div>
  );
}
