import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, type CustomerRequest } from '../api';
import { useI18n } from '../i18n';
import { useCategories } from '../lib/catalog';
import { fmtDateTime, timeAgo } from '../lib/format';
import { RADIUS_OPTIONS_KM } from '../lib/geo';
import { useAsync } from '../lib/hooks';
import { Avatar, Badge, Banner, Button, Chip, ConfirmSheet, Countdown, ErrorState, Icon, ListSkeleton, Sheet, StarInput, Stars, StatusBadge, TextArea, useAction } from '../ui';
import { MapView } from '../ui/MapView';

const SUPPORT_PHONE = (import.meta.env.VITE_SUPPORT_PHONE as string | undefined) ?? '+8801700000000';

/** C7 waiting, C8 accepted, C9 completed. One route, driven by the request status (live). */
export default function RequestDetail() {
  const { id = '' } = useParams();
  const { t, name, place } = useI18n();
  const nav = useNavigate();
  const run = useAction();
  const { byId } = useCategories();
  const { data: r, error, loading, reload } = useAsync(() => api.customer.request(id), [id], { pollMs: 5000 });
  const [cancelOpen, setCancelOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [reportText, setReportText] = useState('');
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);

  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (loading && !r) return <ListSkeleton n={3} h={120} />;
  if (!r) return null;
  const cat = byId.get(r.categoryId);
  const widen = r.status === 'OPEN' || r.status === 'UNMATCHED' ? RADIUS_OPTIONS_KM.filter((k) => k > r.radiusKm) : [];

  const expand = (km: number) => run(() => api.customer.expandRadius(r.id, km)).then(() => reload());
  const doCancel = async () => { await run(() => api.customer.cancel(r.id), t('c.req.cancelled')); setCancelOpen(false); await reload(); };
  const submitReview = async () => {
    setBusy(true);
    await run(async () => {
      if (r.status === 'COMPLETED') await api.customer.confirmComplete(r.id);
      if (rating > 0) await api.customer.review(r.id, { rating, comment });
    }, t('c.req.thanks'));
    setBusy(false);
    await reload();
  };
  const sendReport = async () => { await run(() => api.customer.report(r.id, reportText), t('c.req.reported')); setReportOpen(false); await reload(); };

  return (
    <div className="stack">
      <div className="row between wrap">
        <div className="row" style={{ minWidth: 0 }}>
          <span className="avatar" aria-hidden="true" style={{ fontSize: '1.4rem' }}>{cat?.icon}</span>
          <div style={{ minWidth: 0 }}><h1 className="truncate" style={{ fontSize: '1.25rem' }}>{cat ? name(cat) : ''}</h1><div className="xs muted">{t('c.req.id')} {r.id.toUpperCase()}</div></div>
        </div>
        <StatusBadge status={r.status} />
      </div>

      {r.status === 'OPEN' && <Waiting r={r} onExpired={reload} onExpand={expand} widen={widen} onCancel={() => setCancelOpen(true)} />}

      {(r.status === 'ACCEPTED' || r.status === 'IN_PROGRESS') && r.worker && (
        <section className="card stack" aria-labelledby="wk">
          <h2 id="wk" className="sr-only">{t('c.req.worker')}</h2>
          <div className="row"><Avatar name={r.worker.name} src={r.worker.photo} size="lg" /><div className="grow"><div className="strong" style={{ fontSize: '1.15rem' }}>{t('c.req.accepted', { name: r.worker.name })}</div><Stars value={r.worker.rating} count={r.worker.ratingCount} /><div className="xs muted">{t('c.req.jobs', { n: r.worker.completedJobs })}</div></div></div>
          <div className="status-box" role="status">
            {r.status === 'IN_PROGRESS' ? t('c.req.started') : r.worker.etaMin ? t('c.req.eta', { n: r.worker.etaMin }) : t('c.req.acceptedSub', { when: timeAgo(r.acceptedAt ?? r.createdAt, t) })}
          </div>
          <a className="btn block lg" href={`tel:${r.worker.phone}`}><Icon name="phone" size={20} /> {t('c.req.callWorker', { name: r.worker.name.split(' ')[0] })}</a>
          <div className="row">
            <Button variant="danger-outline" block onClick={() => setCancelOpen(true)}>{t('c.req.cancel')}</Button>
            <Button variant="secondary" block onClick={() => setReportOpen(true)}>{t('c.req.report')}</Button>
          </div>
        </section>
      )}

      {(r.status === 'COMPLETED' || (r.status === 'CLOSED' && !r.review)) && r.worker && (
        <section className="card stack" aria-labelledby="done">
          <div><h2 id="done">{r.status === 'COMPLETED' ? t('c.req.doneTitle') : t('c.req.closedTitle')}</h2><p className="muted small" style={{ marginTop: 4 }}>{t('c.req.doneSub')}</p></div>
          <div className="row"><Avatar name={r.worker.name} src={r.worker.photo} /><div><div className="strong">{r.worker.name}</div><Stars value={r.worker.rating} count={r.worker.ratingCount} /></div></div>
          <div><div className="strong small" id="rt" style={{ marginBottom: 6 }}>{t('c.req.rate')}</div><StarInput value={rating} onChange={setRating} label={t('c.req.rate')} /></div>
          <TextArea label={t('c.req.comment')} optional placeholder={t('c.req.commentPh')} value={comment} onChange={(e) => setComment(e.target.value)} />
          <Button block size="lg" loading={busy} disabled={r.status === 'COMPLETED' ? false : rating === 0} onClick={submitReview}>{r.status === 'COMPLETED' ? t('c.req.confirmDone') : t('common.save')}</Button>
          <Button block variant="ghost" onClick={() => setReportOpen(true)}>{t('c.req.report')}</Button>
        </section>
      )}

      {r.status === 'CLOSED' && r.review && (
        <section className="card stack-sm">
          <h2>{t('c.req.closedTitle')}</h2>
          {r.worker && <div className="row"><Avatar name={r.worker.name} src={r.worker.photo} /><div className="strong">{r.worker.name}</div></div>}
          <div className="strong small">{t('c.req.yourReview')}</div>
          <Stars value={r.review.rating} />
          {r.review.comment && <p className="muted">“{r.review.comment}”</p>}
        </section>
      )}

      {(r.status === 'UNMATCHED' || r.status === 'EXPIRED') && (
        <section className="card stack" aria-labelledby="none">
          <div className="center"><div style={{ fontSize: '2.2rem' }} aria-hidden="true">🔍</div><h2 id="none">{t('c.req.noneTitle')}</h2><p className="muted small" style={{ marginTop: 6 }}>{t('c.req.noneSub')}</p></div>
          {widen.length > 0 && (<div className="stack-sm"><div className="strong small">{t('c.req.expand')}</div><div className="chips">{widen.map((k) => <Chip key={k} onClick={() => void expand(k)}>{t('c.req.expandTo', { km: k })}</Chip>)}</div><p className="xs muted">{t('c.req.expandNote')}</p></div>)}
          {r.status === 'EXPIRED' && <Button onClick={() => nav(`/c/new?cat=${r.categoryId}&r=${r.radiusKm}`, { state: { description: r.description } })}>{t('c.req.repost')}</Button>}
          <a className="btn secondary block" href={`tel:${SUPPORT_PHONE}`}><Icon name="phone" size={18} /> {t('c.req.contact')}</a>
          <Button variant="danger-outline" block onClick={() => setCancelOpen(true)}>{t('c.req.cancel')}</Button>
        </section>
      )}

      {r.status === 'CANCELLED' && (
        <section className="card center stack-sm"><h2>{t('c.req.cancelledTitle')}</h2>{r.cancelReason && <p className="muted small">{r.cancelReason}</p>}<Button onClick={() => nav(`/c/new?cat=${r.categoryId}&r=${r.radiusKm}`, { state: { description: r.description } })}>{t('c.req.repost')}</Button></section>
      )}

      {r.status === 'DISPUTED' && <Banner tone="warn">{t('c.req.disputed')} <a href={`tel:${SUPPORT_PHONE}`}>{t('c.req.contact')}</a></Banner>}

      <section className="card stack-sm" aria-labelledby="det">
        <h2 id="det" style={{ fontSize: '1rem' }}>{t('c.req.details')}</h2>
        <p>{r.description}</p>
        {r.photos.length > 0 && <div className="photos">{r.photos.map((p, i) => <div className="ph" key={i}><img src={p} alt="" /></div>)}</div>}
        <dl className="kv">
          <dt>{t('c.new.sumWhen')}</dt><dd>{t(`urgency.${r.urgency}`)}{r.scheduledAt ? ` · ${fmtDateTime(r.scheduledAt)}` : ''}</dd>
          <dt>{t('c.new.sumWhere')}</dt><dd>{r.address.line1}, {place(r.address.area)}</dd>
          <dt>{t('c.new.sumRadius')}</dt><dd>{t('common.km', { n: r.radiusKm })}</dd>
          <dt>{t('c.req.posted')}</dt><dd>{fmtDateTime(r.createdAt)}</dd>
        </dl>
        {['OPEN', 'UNMATCHED', 'EXPIRED'].includes(r.status) && <MapView center={{ lat: r.address.lat, lon: r.address.lon }} radiusKm={r.radiusKm} height={180} />}
      </section>

      {api.demo && r.status === 'OPEN' && (
        <section className="demo-card stack-sm">
          <h3>{t('c.req.demo')}</h3>
          <Button block variant="secondary" onClick={() => void run(() => api.demo!.simulateAccept(r.id)).then(reload)}>{t('c.req.demoAccept')}</Button>
          <Button block variant="secondary" onClick={() => void run(() => api.demo!.simulateDeclineAll(r.id)).then(reload)}>{t('c.req.demoDecline')}</Button>
        </section>
      )}

      <ConfirmSheet open={cancelOpen} title={t('c.req.cancelTitle')} body={t('c.req.cancelBody')} confirmLabel={t('c.req.cancelYes')} danger onConfirm={doCancel} onClose={() => setCancelOpen(false)} />
      <Sheet open={reportOpen} onClose={() => setReportOpen(false)} title={t('c.req.reportTitle')} footer={<><Button block disabled={reportText.trim().length < 5} onClick={sendReport}>{t('c.req.reportSend')}</Button><Button block variant="secondary" onClick={() => setReportOpen(false)}>{t('common.cancel')}</Button></>}>
        <p className="muted small">{t('c.req.reportBody')}</p>
        <TextArea label={t('c.req.reportPh')} value={reportText} onChange={(e) => setReportText(e.target.value)} />
      </Sheet>
      <Link to="/c/requests" className="small center" style={{ display: 'block' }}>{t('c.tab.requests')}</Link>
    </div>
  );
}

function Waiting({ r, onExpired, onExpand, widen, onCancel }: { r: CustomerRequest; onExpired: () => void; onExpand: (km: number) => void; widen: number[]; onCancel: () => void }) {
  const { t } = useI18n();
  return (
    <section className="card stack center" aria-labelledby="wt">
      <div className="radar" aria-hidden="true"><i /><i /><i /><b><Icon name="bell" size={26} /></b></div>
      <div><h2 id="wt">{t('c.req.waitTitle', { n: r.notifiedCount })}</h2><p className="muted small" style={{ marginTop: 4 }}>{t('c.req.waitSub')}</p></div>
      <div><div className="xs muted">{t('c.req.expiresIn')}</div><div className="big-timer"><Countdown to={r.expiresAt} onDone={onExpired} /></div></div>
      {widen.length > 0 && (
        <div className="stack-sm" style={{ textAlign: 'left' }}>
          <div className="strong small">{t('c.req.expand')}</div>
          <div className="chips">{widen.map((k) => <Chip key={k} onClick={() => onExpand(k)}>{t('c.req.expandTo', { km: k })}</Chip>)}</div>
          <p className="xs muted">{t('c.req.expandNote')}</p>
        </div>
      )}
      <Badge tone="info" plain>{t('c.req.live')}</Badge>
      <Button variant="danger-outline" block onClick={onCancel}>{t('c.req.cancel')}</Button>
    </section>
  );
}
