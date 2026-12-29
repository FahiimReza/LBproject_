import { useState } from 'react';
import { api, type AdminWorkerRow } from '../api';
import { useI18n, type Key } from '../i18n';
import { useCategories } from '../lib/catalog';
import { fmtDate } from '../lib/format';
import { formatPhone } from '../lib/phone';
import { useAsync } from '../lib/hooks';
import { Avatar, Badge, Button, Empty, ErrorState, Icon, ListSkeleton, Sheet, Stars, TextArea, TextInput, useAction } from '../ui';
import { MapView } from '../ui/MapView';
import { Panel } from './bits';

const tone = (s: string) => (s === 'ACTIVE' ? 'ok' : s === 'PENDING' ? 'warn' : s === 'DRAFT' ? '' : 'danger') as '' | 'ok' | 'warn' | 'danger';

/** O5: approval queue, documents, ratings, suspend. */
export default function Workers() {
  const { t, name, place } = useI18n();
  const run = useAction();
  const { byId } = useCategories();
  const { data, error, loading, reload } = useAsync(() => api.admin.workers(), []);
  const [sel, setSel] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState('');
  const [q, setQ] = useState('');
  const w: AdminWorkerRow | undefined = data?.find((x) => x.userId === sel);
  const queue = (data ?? []).filter((x) => x.status === 'PENDING');
  const rows = (data ?? []).filter((x) => !q || `${x.displayName} ${x.phone} ${x.baseArea} ${place(x.baseArea)}`.toLowerCase().includes(q.toLowerCase()));
  const svc = (x: AdminWorkerRow) => x.services.map((s) => byId.get(s.categoryId)).filter(Boolean).map((c) => name(c!)).join(', ');
  const act = async (fn: () => Promise<void>, msg?: string) => { await run(fn, msg); await reload(); };

  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (loading && !data) return <ListSkeleton n={5} h={50} />;
  return (
    <div className="stack">
      <Panel id="q" title={`05 · ${t('o.w.queue')}`} right={`${queue.length}`} flush>
        {queue.length === 0 ? <div className="empty">{t('o.w.queueEmpty')}</div> : (
          <div className="tbl-wrap"><table className="tbl"><tbody>
            {queue.map((x) => (
              <tr key={x.userId}>
                <td><div className="row"><Avatar name={x.displayName} src={x.photo} size="sm" /><div><div className="strong">{x.displayName}</div><div className="xs muted mono">{formatPhone(x.phone)}</div></div></div></td>
                <td>{svc(x)}</td><td>{place(x.baseArea)} · {t('common.km', { n: x.serviceRadiusKm })}</td><td>{x.documents.length ? t('o.w.docsCount', { n: x.documents.length }) : <span className="faint">{t('o.w.docsNone')}</span>}</td>
                <td style={{ textAlign: 'right' }}><div className="actions-row" style={{ justifyContent: 'flex-end' }}><Button size="sm" variant="secondary" onClick={() => setSel(x.userId)}>{t('common.edit')}…</Button><Button size="sm" icon="check" onClick={() => void act(() => api.admin.approveWorker(x.userId), t('o.w.approved'))}>{t('o.w.approve')}</Button></div></td>
              </tr>
            ))}
          </tbody></table></div>
        )}
      </Panel>

      <Panel id="all" title={`06 · ${t('o.w.all')}`} right={`${rows.length}`} flush>
        <div className="filters"><TextInput label={t('common.search')} placeholder={t('o.w.search')} value={q} onChange={(e) => setQ(e.target.value)} style={{ minWidth: 260 }} /></div>
        {rows.length === 0 ? <Empty title="—" /> : (
          <div className="tbl-wrap"><table className="tbl">
            <thead><tr><th>{t('o.w.col.name')}</th><th>{t('o.w.col.services')}</th><th>{t('o.w.col.base')}</th><th className="num">{t('o.w.col.radius')}</th><th>{t('o.w.col.rating')}</th><th className="num">{t('o.w.col.jobs')}</th><th>{t('o.w.col.status')}</th><th>{t('o.w.col.avail')}</th></tr></thead>
            <tbody>{rows.map((x) => (
              <tr key={x.userId} className="click" tabIndex={0} onClick={() => setSel(x.userId)} onKeyDown={(e) => e.key === 'Enter' && setSel(x.userId)}>
                <td><div className="row"><Avatar name={x.displayName} src={x.photo} size="sm" /><div><div className="strong">{x.displayName}</div><div className="xs muted mono">{formatPhone(x.phone)}</div></div></div></td>
                <td className="small">{svc(x)}</td><td>{place(x.baseArea)}</td><td className="num">{t('common.km', { n: x.serviceRadiusKm })}</td>
                <td>{x.ratingCount ? <Stars value={x.ratingAvg} count={x.ratingCount} /> : <span className="faint">—</span>}</td>
                <td className="num">{x.jobsTotal}</td>
                <td><Badge tone={tone(x.status)}>{t(`w.status.${x.status}` as Key)}</Badge></td>
                <td>{x.status === 'ACTIVE' ? (x.isAvailable ? <Badge tone="ok">{t('common.yes')}</Badge> : <Badge>{t('common.no')}</Badge>) : <span className="faint">—</span>}</td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
      </Panel>

      <Sheet open={!!w} onClose={() => { setSel(null); setRejecting(false); }} title={w?.displayName ?? ''}
        footer={w && (rejecting ? (<><Button block variant="danger" disabled={reason.trim().length < 3} onClick={async () => { await act(() => api.admin.rejectWorker(w.userId, reason.trim())); setRejecting(false); setSel(null); setReason(''); }}>{t('o.w.rejectGo')}</Button><Button block variant="secondary" onClick={() => setRejecting(false)}>{t('common.cancel')}</Button></>) : (
          <div className="actions-row">
            {(w.status === 'PENDING' || w.status === 'REJECTED') && <Button icon="check" onClick={async () => { await act(() => api.admin.approveWorker(w.userId), t('o.w.approved')); setSel(null); }}>{t('o.w.approve')}</Button>}
            {w.status === 'PENDING' && <Button variant="danger-outline" onClick={() => setRejecting(true)}>{t('o.w.reject')}</Button>}
            {w.status === 'ACTIVE' && <Button variant="danger-outline" onClick={async () => { await act(() => api.admin.suspendWorker(w.userId)); setSel(null); }}>{t('o.w.suspend')}</Button>}
            {w.status === 'SUSPENDED' && <Button onClick={async () => { await act(() => api.admin.reinstateWorker(w.userId)); setSel(null); }}>{t('o.w.reinstate')}</Button>}
            <Button variant="secondary" onClick={() => setSel(null)}>{t('common.close')}</Button>
          </div>
        ))}>
        {w && (
          <div className="stack">
            <div className="row"><Avatar name={w.displayName} src={w.photo} size="lg" /><div><Badge tone={tone(w.status)}>{t(`w.status.${w.status}` as Key)}</Badge><div className="mono small" style={{ marginTop: 4 }}>{formatPhone(w.phone)}</div>{w.ratingCount > 0 && <Stars value={w.ratingAvg} count={w.ratingCount} />}</div></div>
            {w.bio && <p className="muted">{w.bio}</p>}
            <dl className="kv">
              <dt>{t('o.w.col.services')}</dt><dd>{w.services.map((s) => `${byId.get(s.categoryId) ? name(byId.get(s.categoryId)!) : s.categoryId} (${s.skills.join(', ') || '—'}; ${t('common.yrs', { n: s.yearsExperience })})`).join(' · ')}</dd>
              <dt>{t('o.w.col.base')}</dt><dd>{place(w.baseArea)} · {t('common.km', { n: w.serviceRadiusKm })}</dd>
              <dt>{t('o.w.private')}</dt><dd><Icon name="lock" size={14} /> {w.privateAddress || '—'}</dd>
              <dt>{t('o.w.joined')}</dt><dd>{fmtDate(w.createdAt)}</dd>
            </dl>
            {w.base && <MapView center={w.base} radiusKm={w.serviceRadiusKm} height={170} />}
            <div className="stack-sm"><div className="strong small">{t('o.w.docs')}</div>
              {w.documents.length === 0 && <p className="muted small">{t('o.w.docsNone')}</p>}
              {w.documents.map((d) => <div key={d.id} className="worker-pill" style={{ marginTop: 0 }}><span className="row"><Icon name="file" size={18} />{d.type} · {d.filename}</span><Badge tone={d.status === 'APPROVED' ? 'ok' : 'warn'}>{d.status === 'APPROVED' ? t('o.w.docApproved') : t('o.w.docPending')}</Badge></div>)}
            </div>
            {rejecting && <TextArea label={t('o.w.rejectReason')} value={reason} onChange={(e) => setReason(e.target.value)} />}
          </div>
        )}
      </Sheet>
    </div>
  );
}
