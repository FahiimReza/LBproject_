import { api } from '../api';
import { useI18n } from '../i18n';
import { fmtDate } from '../lib/format';
import { useAsync } from '../lib/hooks';
import { ErrorState, ListSkeleton } from '../ui';
import { MapView, type MapHeat } from '../ui/MapView';
import { Metric, Panel, useCatName } from './bits';

function DayChart({ data }: { data: { date: string; count: number }[] }) {
  const { t } = useI18n();
  const W = 640, H = 200, padL = 28, padB = 24, padT = 10;
  const max = Math.max(4, ...data.map((d) => d.count));
  const bw = (W - padL) / data.length;
  const ticks = [0, Math.round(max / 2), max];
  return (
    <svg className="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={t('o.r.perDay')} style={{ width: '100%', height: 'auto' }}>
      {ticks.map((tk) => { const y = padT + (H - padB - padT) * (1 - tk / max); return <g key={tk}><line x1={padL} x2={W} y1={y} y2={y} stroke="var(--line)" /><text x={padL - 6} y={y + 3} textAnchor="end">{tk}</text></g>; })}
      {data.map((d, i) => {
        const h = (H - padB - padT) * (d.count / max);
        return (
          <g key={d.date}>
            <rect x={padL + i * bw + 5} y={H - padB - h} width={bw - 10} height={h} fill="var(--primary)"><title>{`${fmtDate(d.date + 'T12:00:00')}: ${d.count}`}</title></rect>
            {i % 2 === 0 && <text x={padL + i * bw + bw / 2} y={H - 8} textAnchor="middle">{fmtDate(d.date + 'T12:00:00')}</text>}
          </g>
        );
      })}
    </svg>
  );
}

/** O8: demand per category and day, acceptance, and the unmet-demand map. */
export default function Reports() {
  const { t, place } = useI18n();
  const catName = useCatName();
  const { data: s, error, reload } = useAsync(() => api.admin.stats(), [], { pollMs: 15000 });
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!s) return <ListSkeleton n={3} h={160} />;
  const maxCat = Math.max(1, ...s.perCategory.map((c) => c.count));
  const heat: MapHeat[] = s.unmet.map((u) => ({ point: { lat: u.lat, lon: u.lon }, weight: u.count, label: String(u.count) }));
  return (
    <div className="stack">
      <div className="metrics">
        <Metric label={t('o.r.acceptance')} value={`${Math.round(s.acceptanceRate * 100)}%`} />
        <Metric label={t('o.r.tta')} value={s.medianTimeToAcceptMin === null ? '–' : t('o.r.min', { n: s.medianTimeToAcceptMin })} />
        <Metric label={t('o.r.expiry')} value={`${Math.round(s.expiryRate * 100)}%`} alert={s.expiryRate > 0.2} />
        <Metric label={t('o.r.availW')} value={`${s.supply.availableNow}/${s.supply.activeWorkers}`} />
      </div>
      <div className="grid even">
        <Panel id="pd" title={`11 · ${t('o.r.perDay')}`}><DayChart data={s.perDay} /></Panel>
        <Panel id="pc" title={`12 · ${t('o.r.perCat')}`}>
          <div className="hbars">{s.perCategory.map((c) => <div key={c.categoryId} className="hbar"><span className="truncate">{catName(c.categoryId)}</span><span className="track"><span className="fill" style={{ display: 'block', width: `${(c.count / maxCat) * 100}%` }} /></span><span className="v">{c.count}</span></div>)}</div>
        </Panel>
      </div>
      <Panel id="um" title={`13 · ${t('o.r.unmet')}`} right={<span className="xs">{t('o.r.unmetSub')}</span>}>
        {s.unmet.length === 0 ? <p className="muted">{t('o.r.unmetNone')}</p> : (
          <div className="grid even">
            <MapView heat={heat} height={300} ariaLabel={t('o.r.unmet')} />
            <table className="tbl"><thead><tr><th>{t('o.r.area')}</th><th className="num">{t('o.r.count')}</th></tr></thead><tbody>{s.unmet.map((u) => <tr key={u.area}><td>{place(u.area)}</td><td className="num">{u.count}</td></tr>)}</tbody></table>
          </div>
        )}
      </Panel>
    </div>
  );
}
