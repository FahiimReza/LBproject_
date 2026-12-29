import { api } from '../api';
import { useI18n } from '../i18n';
import { useAsync } from '../lib/hooks';
import { Banner, Button, Empty, ErrorState, ListSkeleton, useAction } from '../ui';
import { OfferCard } from './OfferCard';

/** W3: offers inbox. */
export default function Offers() {
  const { t } = useI18n();
  const run = useAction();
  const offers = useAsync(() => api.worker.offers(), [], { pollMs: 5000 });
  const profile = useAsync(() => api.worker.profile(), []);
  const list = offers.data ?? [];
  const open = list.filter((o) => o.status === 'NOTIFIED' || o.status === 'VIEWED');
  const past = list.filter((o) => !(o.status === 'NOTIFIED' || o.status === 'VIEWED'));
  return (
    <div className="stack">
      <div className="page-title" style={{ margin: 0 }}><h1>{t('w.offers.title')}</h1><p className="small">{t('w.offers.sub')}</p></div>
      {profile.data && !profile.data.isAvailable && (
        <Banner tone="warn"><div>{t('w.offers.unavail')}<div style={{ marginTop: 8 }}><Button size="sm" onClick={() => void run(() => api.worker.setAvailable(true)).then(profile.reload)}>{t('w.offers.goAvail')}</Button></div></div></Banner>
      )}
      {offers.error ? <ErrorState error={offers.error} onRetry={offers.reload} /> : offers.loading && !offers.data ? <ListSkeleton h={260} /> : (
        <>
          {open.length === 0 && <Empty glyph="📭" title={t('w.offers.empty')} action={api.demo ? <Button variant="secondary" onClick={() => void run(() => api.demo!.simulateCustomerRequest()).then(offers.reload)}>{t('w.offers.demoSend')}</Button> : undefined}>{t('w.offers.emptySub')}</Empty>}
          <div className="list">{open.map((o) => <OfferCard key={o.id} o={o} onChanged={offers.reload} />)}</div>
          {past.length > 0 && <><div className="hr-label">{t('w.offers.past')}</div><div className="list">{past.map((o) => <OfferCard key={o.id} o={o} onChanged={offers.reload} />)}</div></>}
        </>
      )}
    </div>
  );
}
