import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api } from '../api';
import { useI18n } from '../i18n';
import { useCategories } from '../lib/catalog';
import { useAsync } from '../lib/hooks';
import { Banner, Button, Chip, ErrorState, Skeleton } from '../ui';
import { MapView } from '../ui/MapView';
import { RADIUS_OPTIONS_KM as RADII } from '../lib/geo';
import { useMe } from './shared';

/** C4: "12 plumbers within 10 km", radius chips and a map with the circle. */
export default function Category() {
  const { id = '' } = useParams();
  const [sp, setSp] = useSearchParams();
  const { t, name, place } = useI18n();
  const nav = useNavigate();
  const { byId } = useCategories();
  const { defaultAddress, loading: meLoading } = useMe();
  const cat = byId.get(id);
  const point = defaultAddress ? { lat: defaultAddress.lat, lon: defaultAddress.lon } : null;
  const radius = Number(sp.get('r')) || 10;
  const avail = useAsync(() => (point ? api.catalog.availability(id, point, radius) : Promise.resolve(null)), [id, point?.lat, point?.lon, radius]);
  const buckets = avail.data?.buckets ?? [];
  const count = avail.data?.totalWorkers ?? 0;

  if (avail.error) return <ErrorState error={avail.error} onRetry={avail.reload} />;
  return (
    <div className="stack">
      <div className="row">
        <span className="avatar lg" aria-hidden="true" style={{ fontSize: '2rem' }}>{cat?.icon}</span>
        <div>
          <h1>{cat ? name(cat) : <Skeleton h={28} w={160} />}</h1>
          {defaultAddress && <p className="muted small">{t('c.cat.from', { area: place(defaultAddress.area) })}</p>}
        </div>
      </div>

      {!meLoading && !point && <Banner tone="warn"><Link to="/c/profile">{t('c.home.noAddress')}</Link></Banner>}

      <section className="card stack" aria-live="polite">
        {avail.loading && !avail.data ? <Skeleton h={34} /> : (
          <div>
            <div style={{ fontSize: '1.4rem', fontWeight: 700 }} data-testid="avail-count">{count > 0 ? t('c.cat.within', { n: count, km: radius }) : t('c.cat.none', { km: radius })}</div>
            {count === 0 && <p className="muted small">{t('c.cat.noneSub')}</p>}
          </div>
        )}
        <div>
          <div className="strong small" style={{ marginBottom: 8 }} id="rl">{t('c.cat.radius')}</div>
          <div className="chips" role="group" aria-labelledby="rl">
            {RADII.map((k) => (
              <Chip key={k} on={k === radius} onClick={() => setSp({ r: String(k) }, { replace: true })}>{t('common.km', { n: k })}</Chip>
            ))}
          </div>
        </div>
        <MapView center={point} radiusKm={radius} height={230} ariaLabel={t('map.radiusCircle', { n: radius })} />
        <p className="xs muted">{t('c.cat.note')}</p>
      </section>

      {buckets.length > 0 && (
        <section className="card flat stack-sm">
          <div className="strong small">{t('c.cat.buckets')}</div>
          {buckets.filter((b) => b.upToKm <= radius).map((b) => (
            <div key={b.upToKm} className="worker-pill" style={{ marginTop: 0 }}>
              <span>{t('c.cat.bucketRow', { km: b.upToKm })}</span>
              <span className="strong mono">{b.count}</span>
            </div>
          ))}
        </section>
      )}

      <Button block size="lg" disabled={!point} onClick={() => nav(`/c/new?cat=${id}&r=${radius}`)}>{t('c.cat.request', { name: cat ? name(cat).toLowerCase() : '' })}</Button>
    </div>
  );
}
