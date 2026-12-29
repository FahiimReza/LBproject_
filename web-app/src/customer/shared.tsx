import { Link } from 'react-router-dom';
import { api, type Address, type CustomerRequest } from '../api';
import { useI18n } from '../i18n';
import { useCategories } from '../lib/catalog';
import { fmtDateTime, timeAgo } from '../lib/format';
import { useAsync } from '../lib/hooks';
import { Badge, Icon, StatusBadge } from '../ui';

export function useMe() {
  const r = useAsync(() => api.customer.me(), []);
  const def: Address | undefined = r.data?.addresses.find((a) => a.isDefault) ?? r.data?.addresses[0];
  return { ...r, me: r.data, defaultAddress: def };
}

export function RequestCard({ r }: { r: CustomerRequest }) {
  const { t, name, place } = useI18n();
  const { byId } = useCategories();
  const cat = byId.get(r.categoryId);
  return (
    <Link to={`/c/requests/${r.id}`} className="card job-card stack-sm" aria-label={`${cat ? name(cat) : ''} ${t(`status.${r.status}`)}`}>
      <div className="row between" style={{ alignItems: 'flex-start' }}>
        <div className="row" style={{ minWidth: 0 }}>
          <span className="avatar" aria-hidden="true" style={{ fontSize: '1.4rem' }}>{cat?.icon ?? '🛠️'}</span>
          <div style={{ minWidth: 0 }}>
            <div className="strong truncate">{cat ? name(cat) : '…'}</div>
            <div className="xs muted">{r.status === 'OPEN' || r.status === 'ACCEPTED' ? timeAgo(r.createdAt, t) : fmtDateTime(r.createdAt)} · {place(r.address.area)}</div>
          </div>
        </div>
        <StatusBadge status={r.status} />
      </div>
      <p className="small muted" style={{ display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{r.description}</p>
      <div className="row between small">
        {r.worker ? <span className="row" style={{ gap: 6 }}><Icon name="user" size={16} /> {r.worker.name}</span> : <Badge plain>{t(`urgency.short.${r.urgency}`)} · {t('common.km', { n: r.radiusKm })}</Badge>}
        <span className="row" style={{ color: 'var(--primary)', gap: 2, fontWeight: 700 }}><Icon name="chevR" size={18} /></span>
      </div>
    </Link>
  );
}
