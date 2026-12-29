import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api';
import { useI18n } from '../i18n';
import { fmtTime, timeAgo } from '../lib/format';
import { useAsync, useNow } from '../lib/hooks';
import { Badge, Empty, ListSkeleton, StatusBadge } from '../ui';
import { MapView, type MapPin } from '../ui/MapView';
import { Metric, Panel, ReqLink, useCatName } from './bits';

/** O2: counts, map, live feed, requests that need a decision. */
export default function Dashboard() {
  const { t, place, ev } = useI18n();
  const nav = useNavigate();
  const catName = useCatName();
  useNow(15000);
  const stats = useAsync(() => api.admin.stats(), [], { pollMs: 10000 });
  const feed = useAsync(() => api.admin.liveFeed(), [], { pollMs: 10000 });
  const reqs = useAsync(() => api.admin.requests({}), []);
  const workers = useAsync(() => api.admin.workers(), []);
  const s = stats.data;
  const active = (reqs.data ?? []).filter((r) => r.status === 'OPEN' || r.status === 'UNMATCHED' || r.status === 'EXPIRED');
  const attention = (reqs.data ?? []).filter((r) => r.status === 'UNMATCHED' || r.status === 'EXPIRED' || r.status === 'DISPUTED' || (r.status === 'OPEN' && r.notified === 0)).slice(0, 6);
  const seenArea = new Set<string>();
  const lbl = (area: string) => (seenArea.has(area) ? undefined : (seenArea.add(area), place(area)));
  const pins: MapPin[] = [
    ...(workers.data ?? []).filter((w) => w.status === 'ACTIVE' && w.isAvailable && w.base).slice(0, 60).map((w) => ({ id: `w${w.userId}`, point: w.base!, tone: 'muted' as const })),
    ...active.filter((r) => r.status === 'OPEN').map((r) => ({ id: r.id, point: r.point, tone: 'accent' as const, label: lbl(r.area) })),
    ...active.filter((r) => r.status !== 'OPEN').map((r) => ({ id: r.id, point: r.point, tone: 'danger' as const, label: lbl(r.area) })),
  ];

  return (
    <div className="stack">
      <div className="metrics">
        <Metric label={t('o.m.open')} value={s?.counts.open ?? '–'} />
        <Metric label={t('o.m.acceptedToday')} value={s?.counts.acceptedToday ?? '–'} />
        <Metric label={t('o.m.unmatched')} value={s?.counts.unmatched ?? '–'} alert={!!s?.counts.unmatched} />
        <Metric label={t('o.m.expiring')} value={s?.counts.expiring ?? '–'} alert={!!s?.counts.expiring} />
        <Metric label={t('o.m.available')} value={s?.supply.availableNow ?? '–'} />
        <Metric label={t('o.m.pending')} value={s?.supply.pendingApproval ?? '–'} />
      </div>

      <div className="grid two">
        <div className="stack">
          <Panel id="map" title={`02 · ${t('o.dash.map')}`}>
            <MapView pins={pins} height={340} ariaLabel={t('o.dash.map')} />
            <div className="row wrap small muted" style={{ marginTop: 10, gap: 18 }}>
              <span><span style={{ color: 'var(--accent)' }}>●</span> {t('o.dash.openReq')}</span>
              <span><span style={{ color: 'var(--danger)' }}>●</span> {t('o.dash.stuckReq')}</span>
              <span><span style={{ color: '#64748b' }}>●</span> {t('o.dash.legendWorker')}</span>
            </div>
          </Panel>
          <Panel id="att" title={`03 · ${t('o.dash.attention')}`} flush>
            {!reqs.data ? <div style={{ padding: 14 }}><ListSkeleton n={2} h={44} /></div> : attention.length === 0 ? <div className="empty">{t('o.dash.attentionNone')}</div> : (
              <div className="tbl-wrap"><table className="tbl"><tbody>
                {attention.map((r) => (
                  <tr key={r.id} className="click" tabIndex={0} onClick={() => nav(`/o/requests/${r.id}`)} onKeyDown={(e) => e.key === 'Enter' && nav(`/o/requests/${r.id}`)}>
                    <td><ReqLink id={r.id} /></td><td>{catName(r.categoryId)}</td><td>{place(r.area)}</td><td className="muted">{timeAgo(r.createdAt, t)}</td><td><StatusBadge status={r.status} /></td>
                  </tr>
                ))}
              </tbody></table></div>
            )}
          </Panel>
        </div>
        <Panel id="feed" title={`01 · ${t('o.dash.feed')}`} right={<Badge plain tone="ok">{t('o.dash.live')}</Badge>} flush scroll>
          {!feed.data ? <div style={{ padding: 14 }}><ListSkeleton n={4} h={40} /></div> : feed.data.length === 0 ? <Empty title={t('o.dash.noFeed')} /> : (
            <ul className="feed">
              {feed.data.map((e) => (
                <li key={e.id}>
                  <span className="ts">{fmtTime(e.at)}</span>
                  <span><span className={`kind ${e.kind}`}>{t(`o.ev.${e.kind}`)}</span>{e.msg ? ev(e.msg) : e.text}</span>
                  {e.requestId ? <Link to={`/o/requests/${e.requestId}`}>{e.requestId.toUpperCase()}</Link> : <Link to="/o/workers">→</Link>}
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </div>
  );
}
