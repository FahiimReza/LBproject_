import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, type Offer } from '../api';
import { useI18n } from '../i18n';
import { useCategories } from '../lib/catalog';
import { fmtLong } from '../lib/format';
import { Badge, Button, Countdown, Icon, useAction, useToast } from '../ui';
import { MapView } from '../ui/MapView';

/** W3: one offer. Category, description, distance band, blurred map, countdown, Accept / Decline. */
export function OfferCard({ o, onChanged }: { o: Offer; onChanged: () => void }) {
  const { t, name, err, place, band } = useI18n();
  const nav = useNavigate();
  const run = useAction();
  const toast = useToast();
  const { byId } = useCategories();
  const [busy, setBusy] = useState<'accept' | 'decline' | null>(null);
  const cat = byId.get(o.categoryId);
  const live = o.status === 'NOTIFIED' || o.status === 'VIEWED';
  const lost = o.status === 'LOST';

  const accept = async () => {
    setBusy('accept');
    try {
      const job = await api.worker.accept(o.id);
      toast(t('w.offers.accepted'), 'ok');
      nav(`/w/jobs/${job.id}`);
    } catch (e) {
      // A lost race is normal, not an error page: say so calmly and refresh the list.
      const code = (e as { code?: string }).code;
      toast(code === 'OFFER_TAKEN' ? t('w.offers.taken') : err(e), code === 'OFFER_TAKEN' ? '' : 'err');
      onChanged();
    } finally { setBusy(null); }
  };
  const decline = async () => { setBusy('decline'); await run(() => api.worker.decline(o.id), t('w.offers.declined')); setBusy(null); onChanged(); };

  return (
    <article className={`card offer ${live ? '' : 'dim'}`} aria-label={cat ? name(cat) : ''} onMouseEnter={() => o.status === 'NOTIFIED' && void api.worker.markViewed(o.id)}>
      <div className="top stack-sm">
        <div className="row between" style={{ alignItems: 'flex-start' }}>
          <div className="row"><span className="avatar" style={{ fontSize: '1.4rem' }} aria-hidden="true">{cat?.icon}</span><div><div className="strong" style={{ fontSize: '1.1rem' }}>{cat ? name(cat) : ''}</div><div className="xs muted">{o.area ? place(o.area) : t('w.offers.nearYou', { band: band(o.distanceBand) })}</div></div></div>
          {live ? <span className="timer"><Icon name="clock" size={14} /> {t('w.offers.expires')} <Countdown to={o.expiresAt} onDone={onChanged} /></span> : lost ? <Badge tone="warn">{t('w.offers.taken')}</Badge> : <Badge plain>{t('w.offers.expired')}</Badge>}
        </div>
        <p>{o.description}</p>
        <div className="chips">
          <Badge tone={o.urgency === 'ASAP' ? 'warn' : 'info'} plain>{o.scheduledAt ? fmtLong(o.scheduledAt) : t(`urgency.${o.urgency}`)}</Badge>
          <Badge plain><Icon name="pin" size={12} /> {t('w.offers.band', { band: band(o.distanceBand) })}</Badge>
          {o.photoCount > 0 && <Badge plain><Icon name="camera" size={12} /> {t('w.offers.photos', { n: o.photoCount })}</Badge>}
        </div>
        {live && <MapView center={o.blurred} approximate height={140} ariaLabel={t('map.approx')} />}
        {live && <p className="xs muted">{t('w.offers.approx')}</p>}
        {lost && <p className="small muted">{t('w.offers.takenSub')}</p>}
      </div>
      {live && (
        <div className="actions">
          <Button variant="secondary" size="lg" loading={busy === 'decline'} disabled={busy === 'accept'} onClick={decline}>{t('w.offers.decline')}</Button>
          <Button size="lg" icon="check" loading={busy === 'accept'} disabled={busy === 'decline'} onClick={accept}>{t('w.offers.accept')}</Button>
        </div>
      )}
    </article>
  );
}
