import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { useI18n } from '../i18n';
import { useAsync } from '../lib/hooks';
import { Empty, ErrorState, ListSkeleton, Segmented, LinkButton } from '../ui';
import { RequestCard } from './shared';

const ACTIVE = ['OPEN', 'ACCEPTED', 'IN_PROGRESS', 'COMPLETED', 'UNMATCHED', 'EXPIRED'];

/** C10: history and status. */
export default function Requests() {
  const { t } = useI18n();
  const { data, error, loading, reload } = useAsync(() => api.customer.requests(), []);
  const [tab, setTab] = useState<'active' | 'past'>('active');
  const list = (data ?? []).filter((r) => (tab === 'active') === ACTIVE.includes(r.status));
  return (
    <div className="stack">
      <h1>{t('c.list.title')}</h1>
      <Segmented value={tab} onChange={setTab} label={t('c.list.title')} options={[{ value: 'active', label: t('c.list.active') }, { value: 'past', label: t('c.list.past') }]} />
      {error ? <ErrorState error={error} onRetry={reload} /> : loading && !data ? <ListSkeleton /> : list.length === 0 ? (
        <Empty glyph={tab === 'active' ? '📝' : '🗂️'} title={tab === 'active' ? t('c.list.emptyActive') : t('c.list.emptyPast')} action={tab === 'active' ? <LinkButton href="/c/home">{t('c.list.new')}</LinkButton> : undefined}>{tab === 'active' ? t('c.list.emptyActiveSub') : undefined}</Empty>
      ) : (
        <div className="list">{list.map((r) => <RequestCard key={r.id} r={r} />)}</div>
      )}
      <Link to="/c/home" className="sr-only">{t('c.tab.home')}</Link>
    </div>
  );
}
