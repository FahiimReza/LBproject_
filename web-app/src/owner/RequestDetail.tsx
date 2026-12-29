import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../api';
import { useI18n } from '../i18n';
import { fmtDateTime, fmtLong, fmtTime } from '../lib/format';
import { formatPhone } from '../lib/phone';
import { useAsync } from '../lib/hooks';
import { Banner, Button, DispatchBadge, ErrorState, Icon, ListSkeleton, SelectInput, Sheet, Stars, StatusBadge, TextArea, Timeline, useAction } from '../ui';
import { MapView, type MapPin } from '../ui/MapView';
import { Panel, useCatName } from './bits';

type Dlg = null | 'assign' | 'redispatch' | 'cancel';

/** O4: the "money screen" for the owner. Everything: customer, address, map, dispatch table, timeline, actions. */
export default function RequestDetail() {
  const { id = '' } = useParams();
  const { t, place, ev } = useI18n();
  const run = useAction();
  const catName = useCatName();
  const { data: r, error, loading, reload, setData } = useAsync(() => api.admin.request(id), [id], { pollMs: 6000 });
  const [dlg, setDlg] = useState<Dlg>(null);
  const [workerId, setWorkerId] = useState('');
  const [radius, setRadius] = useState(15);
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const cands = useAsync(() => (dlg === 'assign' ? api.admin.eligibleWorkers(id) : Promise.resolve([])), [dlg, id], { live: false });
  const workers = useAsync(() => api.admin.workers(), []);
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (loading && !r) return <ListSkeleton n={4} h={140} />;
  if (!r) return null;
  const terminal = ['CLOSED', 'CANCELLED'].includes(r.status);
  const canRedispatch = ['OPEN', 'UNMATCHED', 'EXPIRED'].includes(r.status);
  const canAssign = !['COMPLETED', 'CLOSED', 'CANCELLED'].includes(r.status);

  const apply = async (fn: () => Promise<typeof r>, then?: () => void) => {
    const next = await run(fn, t('o.rd.done'));
    if (next) { setData(next); then?.(); }
  };
  const pins: MapPin[] = r.dispatches.map((d): MapPin | null => {
    const w = workers.data?.find((x) => x.userId === d.workerId);
    return w?.base ? { id: d.workerId, point: w.base, tone: d.status === 'ACCEPTED' ? ('ok' as const) : ('muted' as const), label: d.workerName.split(' ')[0] } : null;
  }).filter((p): p is MapPin => !!p);

  return (
    <div className="stack">
      <div className="row between wrap">
        <div className="row"><Link to="/o/requests" className="btn ghost sm"><Icon name="chevL" size={16} /> {t('o.rd.back')}</Link><span className="id mono" style={{ color: 'var(--primary-600)', fontSize: '1.05rem' }}>{r.id.toUpperCase()}</span><StatusBadge status={r.status} /></div>
        <div className="actions-row">
          {canAssign && <Button variant="secondary" icon="user" onClick={() => { setWorkerId(''); setDlg('assign'); }}>{t('o.rd.assign')}</Button>}
          {canRedispatch && <Button variant="secondary" icon="refresh" onClick={() => { setRadius(Math.min(20, Math.max(r.radiusKm + 5, 10))); setDlg('redispatch'); }}>{t('o.rd.redispatch')}</Button>}
          {!terminal && <Button variant="danger-outline" icon="x" onClick={() => { setReason(''); setDlg('cancel'); }}>{t('o.rd.cancel')}</Button>}
        </div>
      </div>
      {r.reported && <Banner tone="danger">{t('o.rd.reported')}</Banner>}

      <div className="grid two">
        <div className="stack">
          <Panel id="cu" title={`01 · ${t('o.rd.customer')}`}>
            <div className="drawer-grid">
              <dl className="kv" style={{ alignContent: 'start' }}>
                <dt>{t('o.c.col.name')}</dt><dd><Link to="/o/customers">{r.customerName}</Link></dd>
                <dt>{t('o.rd.phone')}</dt><dd className="mono">{formatPhone(r.customerPhone)}</dd>
                {r.customerEmail && <><dt>{t('o.rd.email')}</dt><dd>{r.customerEmail}</dd></>}
                <dt>{t('o.rd.address')}</dt><dd>{r.address.line1}, {place(r.address.area)}, {place(r.address.city)}</dd>
                <dt>{t('o.rd.radius')}</dt><dd>{t('common.km', { n: r.radiusKm })}</dd>
              </dl>
              <MapView center={{ lat: r.address.lat, lon: r.address.lon }} radiusKm={r.radiusKm} pins={pins} height={210} />
            </div>
          </Panel>
          <Panel id="job" title={`02 · ${t('o.rd.job')}`}>
            <div className="stack-sm">
              <div className="strong">{catName(r.categoryId)}</div>
              <p>{r.description}</p>
              {r.photos.length > 0 && <div className="photos">{r.photos.map((p, i) => <div className="ph" key={i}><img src={p} alt="" /></div>)}</div>}
              <dl className="kv">
                <dt>{t('o.rd.when')}</dt><dd>{t(`urgency.${r.urgency}`)}{r.scheduledAt ? ` · ${fmtLong(r.scheduledAt)}` : ''}</dd>
                <dt>{t('o.req.col.created')}</dt><dd>{fmtDateTime(r.createdAt)}</dd>
                <dt>{t('o.rd.expires')}</dt><dd>{fmtDateTime(r.expiresAt)}</dd>
                <dt>{t('o.rd.assigned')}</dt><dd>{r.workerName ? <>{r.workerName} · <span className="mono">{formatPhone(r.assignedWorkerPhone ?? '')}</span></> : <span className="muted">{t('o.rd.none')}</span>}</dd>
                {r.review && <><dt>{t('o.rd.review')}</dt><dd><Stars value={r.review.rating} /> {r.review.comment && <span className="muted">“{r.review.comment}”</span>}</dd></>}
              </dl>
            </div>
          </Panel>
          <Panel id="dp" title={`03 · ${t('o.rd.dispatch')}`} right={<span className="xs">{t('o.rd.dispatchSub')}</span>} flush>
            {r.dispatches.length === 0 ? <div className="empty">{t('o.rd.dispatchEmpty')}</div> : (
              <div className="tbl-wrap"><table className="tbl">
                <thead><tr><th>{t('o.rd.col.worker')}</th><th className="num">{t('o.rd.col.distance')}</th><th>{t('o.rd.col.notified')}</th><th>{t('o.rd.col.answer')}</th><th>{t('o.rd.col.status')}</th></tr></thead>
                <tbody>{r.dispatches.map((d) => (
                  <tr key={d.workerId}><td><div className="strong">{d.workerName}</div><div className="xs muted mono">{formatPhone(d.workerPhone)}</div></td><td className="num">{t('common.km', { n: d.distanceKm.toFixed(1) })}</td><td className="mono">{fmtTime(d.notifiedAt)}</td><td className="mono">{d.respondedAt ? fmtTime(d.respondedAt) : '—'}</td><td><DispatchBadge status={d.status} /></td></tr>
                ))}</tbody>
              </table></div>
            )}
          </Panel>
        </div>

        <div className="stack">
          <Panel id="tl" title={`04 · ${t('o.rd.timeline')}`}>
            <Timeline items={r.timeline.map((e) => ({ id: e.id, when: `${fmtDateTime(e.at)} · ${e.actor}`, node: <>{e.to && <StatusBadge status={e.to} />} {e.msg && ev(e.msg)} {e.note}</> }))} />
          </Panel>
          <Panel id="nt" title={`05 · ${t('o.rd.notes')}`}>
            <div className="stack-sm">
              {r.notes.length === 0 && <p className="muted small">{t('o.rd.noteNone')}</p>}
              {r.notes.map((n) => <div key={n.id} className="worker-pill" style={{ display: 'block' }}><div>{n.text}</div><div className="xs muted">{fmtDateTime(n.at)} · {n.author}</div></div>)}
              <TextArea label={t('o.rd.noteAdd')} placeholder={t('o.rd.notePh')} value={note} onChange={(e) => setNote(e.target.value)} style={{ minHeight: 70 }} />
              <Button size="sm" disabled={!note.trim()} onClick={() => void apply(() => api.admin.addNote(r.id, note.trim()), () => setNote(''))}>{t('o.rd.noteAdd')}</Button>
            </div>
          </Panel>
        </div>
      </div>

      <Sheet open={dlg === 'assign'} onClose={() => setDlg(null)} title={t('o.rd.assign')} footer={<><Button block disabled={!workerId} onClick={() => void apply(() => api.admin.assign(r.id, workerId), () => setDlg(null))}>{t('o.rd.assignGo')}</Button><Button block variant="secondary" onClick={() => setDlg(null)}>{t('common.cancel')}</Button></>}>
        <p className="muted small">{t('o.rd.assignSub')}</p>
        <SelectInput label={t('o.rd.assignPick')} value={workerId} onChange={(e) => setWorkerId(e.target.value)}>
          <option value="">…</option>
          {(cands.data ?? []).map((c) => <option key={c.workerId} value={c.workerId}>{c.name} · {t('common.km', { n: c.distanceKm })}</option>)}
        </SelectInput>
      </Sheet>
      <Sheet open={dlg === 'redispatch'} onClose={() => setDlg(null)} title={t('o.rd.redispatch')} footer={<><Button block onClick={() => void apply(() => api.admin.redispatch(r.id, radius), () => setDlg(null))}>{t('o.rd.redispatchGo')}</Button><Button block variant="secondary" onClick={() => setDlg(null)}>{t('common.cancel')}</Button></>}>
        <p className="muted small">{t('o.rd.redispatchSub')}</p>
        <SelectInput label={t('o.rd.redispatchRadius')} value={radius} onChange={(e) => setRadius(Number(e.target.value))}>{[5, 10, 15, 20].map((k) => <option key={k} value={k}>{t('common.km', { n: k })}</option>)}</SelectInput>
      </Sheet>
      <Sheet open={dlg === 'cancel'} onClose={() => setDlg(null)} title={t('o.rd.cancel')} footer={<><Button block variant="danger" disabled={reason.trim().length < 3} onClick={() => void apply(() => api.admin.cancel(r.id, reason.trim()), () => setDlg(null))}>{t('o.rd.cancelGo')}</Button><Button block variant="secondary" onClick={() => setDlg(null)}>{t('common.cancel')}</Button></>}>
        <p className="muted small">{t('o.rd.cancelSub')}</p>
        <TextArea label={t('o.rd.cancelReason')} value={reason} onChange={(e) => setReason(e.target.value)} />
      </Sheet>
    </div>
  );
}
