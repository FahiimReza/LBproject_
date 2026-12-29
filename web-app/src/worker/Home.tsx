import { Link } from 'react-router-dom';
import { api } from '../api';
import { useI18n } from '../i18n';
import { useCategories } from '../lib/catalog';
import { useAsync } from '../lib/hooks';
import { Button, ListSkeleton, Stars, StatusBadge, useAction } from '../ui';
import { OfferCard } from './OfferCard';

/** W6: big Available toggle + today's summary. */
export default function Home() {
  const { t, place } = useI18n();
  const run = useAction();
  const { byId } = useCategories();
  const profile = useAsync(() => api.worker.profile(), []);
  const offers = useAsync(() => api.worker.offers(), [], { pollMs: 5000 });
  const jobs = useAsync(() => api.worker.jobs(), []);
  const p = profile.data;
  if (!p) return <ListSkeleton n={3} h={120} />;
  const open = (offers.data ?? []).filter((o) => o.status === 'NOTIFIED' || o.status === 'VIEWED');
  const current = (jobs.data ?? []).find((j) => j.status === 'ACCEPTED' || j.status === 'IN_PROGRESS');
  const toggle = (v: boolean) => void run(() => api.worker.setAvailable(v)).then(profile.reload);

  return (
    <div className="stack">
      <div className="page-title" style={{ margin: 0 }}><h1>{t('w.home.hello', { name: p.displayName.split(' ')[0] })}</h1></div>

      <section className={`card avail-hero stack-sm ${p.isAvailable ? 'on' : ''}`}>
        <label className="row between" style={{ cursor: 'pointer', textAlign: 'left' }}>
          <span><span className="strong" style={{ fontSize: '1.25rem', display: 'block' }}>{p.isAvailable ? t('w.home.avail') : t('w.home.unavail')}</span><span className="muted small">{p.isAvailable ? t('w.home.availSub', { n: p.serviceRadiusKm }) : t('w.home.unavailSub')}</span></span>
          <span className="switch"><input type="checkbox" role="switch" checked={p.isAvailable} onChange={(e) => toggle(e.target.checked)} aria-label={t('w.home.avail')} /><span /></span>
        </label>
      </section>

      <div className="stat-row">
        <div className="stat"><b>{open.length}</b><span>{t('w.home.offers')}</span></div>
        <div className="stat"><b>{p.completedJobs}</b><span>{t('w.home.done')}</span></div>
        <div className="stat"><b>{p.ratingAvg ? p.ratingAvg.toFixed(1) : '–'}</b><span>{t('w.home.rating')}</span></div>
      </div>

      {current && (
        <section className="stack-sm">
          <h2>{t('w.home.current')}</h2>
          <Link to={`/w/jobs/${current.id}`} className="card job-card stack-sm">
            <div className="row between"><div className="row"><span className="avatar" aria-hidden="true">{byId.get(current.categoryId)?.icon}</span><div><div className="strong">{current.customerName}</div><div className="xs muted">{place(current.address.area)}</div></div></div><StatusBadge status={current.status} /></div>
            <div className="btn secondary sm" style={{ alignSelf: 'flex-start' }}>{t('w.home.openJob')}</div>
          </Link>
        </section>
      )}

      <section className="stack-sm">
        <div className="row between"><h2>{t('w.offers.title')}</h2>{open.length > 1 && <Link to="/w/offers" className="small strong">{t('w.home.seeOffers')} ({open.length})</Link>}</div>
        {open.length ? <OfferCard o={open[0]} onChanged={offers.reload} /> : (
          <div className="card center stack-sm"><div style={{ fontSize: '2rem' }} aria-hidden="true">📭</div><div className="strong">{t('w.home.noOffers')}</div><p className="muted small">{t('w.home.noOffersSub')}</p>{!p.isAvailable && <Button onClick={() => toggle(true)}>{t('w.offers.goAvail')}</Button>}{api.demo && <Button variant="secondary" onClick={() => void run(() => api.demo!.simulateCustomerRequest()).then(offers.reload)}>{t('w.offers.demoSend')}</Button>}</div>
        )}
      </section>
      <div className="center"><Stars value={p.ratingAvg} count={p.ratingCount} /></div>
    </div>
  );
}
