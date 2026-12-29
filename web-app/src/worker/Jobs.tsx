import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api, type Job } from '../api';
import { useI18n } from '../i18n';
import { useCategories } from '../lib/catalog';
import { fmtDateTime } from '../lib/format';
import { useAsync } from '../lib/hooks';
import { Empty, ErrorState, Icon, ListSkeleton, Segmented, Stars, StatusBadge } from '../ui';

function JobRow({ j }: { j: Job }) {
  const { t, name, place } = useI18n();
  const { byId } = useCategories();
  const cat = byId.get(j.categoryId);
  return (
    <Link to={`/w/jobs/${j.id}`} className="card job-card stack-sm">
      <div className="row between" style={{ alignItems: 'flex-start' }}>
        <div className="row" style={{ minWidth: 0 }}><span className="avatar" aria-hidden="true" style={{ fontSize: '1.4rem' }}>{cat?.icon}</span><div style={{ minWidth: 0 }}><div className="strong truncate">{j.customerName}</div><div className="xs muted">{cat ? name(cat) : ''} · {fmtDateTime(j.acceptedAt)}</div></div></div>
        <StatusBadge status={j.status} />
      </div>
      <div className="row between small"><span className="row" style={{ gap: 6 }}><Icon name="pin" size={14} /> {place(j.address.area)}</span>{j.review ? <Stars value={j.review.rating} /> : <span className="faint">{['COMPLETED', 'CLOSED'].includes(j.status) ? t('w.jobs.noReview') : ''}</span>}</div>
    </Link>
  );
}

/** W7: current job and history with ratings. */
export default function Jobs() {
  const { t } = useI18n();
  const jobs = useAsync(() => api.worker.jobs(), []);
  const profile = useAsync(() => api.worker.profile(), []);
  const [tab, setTab] = useState<'active' | 'history'>('active');
  const all = jobs.data ?? [];
  const list = all.filter((j) => (tab === 'active') === (j.status === 'ACCEPTED' || j.status === 'IN_PROGRESS'));
  return (
    <div className="stack">
      <h1>{t('w.jobs.title')}</h1>
      <Segmented value={tab} onChange={setTab} label={t('w.jobs.title')} options={[{ value: 'active', label: t('w.jobs.active') }, { value: 'history', label: t('w.jobs.history') }]} />
      {tab === 'history' && profile.data && (
        <div className="card row between"><div><div className="strong">{t('w.jobs.ratings')}</div><div className="xs muted">{t('w.jobs.ratingsCount', { n: profile.data.ratingCount })}</div></div><Stars value={profile.data.ratingAvg} /></div>
      )}
      {jobs.error ? <ErrorState error={jobs.error} onRetry={jobs.reload} /> : jobs.loading && !jobs.data ? <ListSkeleton /> : list.length === 0 ? (
        <Empty glyph={tab === 'active' ? '🛠️' : '🗂️'} title={tab === 'active' ? t('w.jobs.emptyActive') : t('w.jobs.emptyHistory')}>{tab === 'active' ? t('w.jobs.emptyActiveSub') : undefined}</Empty>
      ) : <div className="list">{list.map((j) => <JobRow key={j.id} j={j} />)}</div>}
    </div>
  );
}
