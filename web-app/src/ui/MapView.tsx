import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState, type PointerEvent as RPointerEvent, type ReactElement } from 'react';
import type { GeoPoint } from '../api/types';
import { useI18n } from '../i18n';
import { haversineKm } from '../lib/geo';

export interface MapPin {
  id: string;
  point: GeoPoint;
  label?: string;
  tone?: 'primary' | 'accent' | 'muted' | 'danger' | 'ok';
}
export interface MapHeat {
  point: GeoPoint;
  weight: number;
  label?: string;
}
export interface MapViewProps {
  /** The main pin (draggable when `onChange` is given). */
  center?: GeoPoint | null;
  radiusKm?: number;
  pins?: MapPin[];
  heat?: MapHeat[];
  onChange?: (p: GeoPoint) => void;
  height?: number;
  /** Show the main pin as a rough area (blurred) rather than an exact spot. */
  approximate?: boolean;
  ariaLabel?: string;
}

export const MAPS_KEY: string = (import.meta.env.VITE_GOOGLE_MAPS_KEY as string | undefined) ?? '';
const GoogleMapView = lazy(() => import('./GoogleMapView'));

/**
 * The only map component in the app. With VITE_GOOGLE_MAPS_KEY set it renders Google Maps (lazy-loaded);
 * without a key it renders a schematic placeholder with the same behaviour (radius circle, pins, a draggable
 * pin), so every flow works today and nothing else changes when the key arrives.
 */
export function MapView(props: MapViewProps) {
  if (MAPS_KEY) {
    return (
      <Suspense fallback={<div className="map skeleton" style={{ height: props.height ?? 240 }} />}>
        <GoogleMapView {...props} />
      </Suspense>
    );
  }
  return <PlaceholderMap {...props} />;
}

const KM_LAT = 111.32;

const TONES: Record<NonNullable<MapPin['tone']>, string> = { primary: 'var(--primary)', accent: 'var(--accent)', muted: '#64748b', danger: 'var(--danger)', ok: 'var(--ok)' };

function PlaceholderMap({ center, radiusKm, pins = [], heat = [], onChange, height = 240, approximate, ariaLabel }: MapViewProps) {
  const { t } = useI18n();
  const H = height;
  const boxRef = useRef<HTMLDivElement>(null);
  const [W, setW] = useState(400);
  useLayoutEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    setW(Math.max(160, Math.round(el.clientWidth)));
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => setW(Math.max(160, Math.round(el.clientWidth))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const svgRef = useRef<SVGSVGElement>(null);
  const dragging = useRef(false);
  const [view, setView] = useState<GeoPoint>(center ?? pins[0]?.point ?? heat[0]?.point ?? { lat: 23.79, lon: 90.41 });

  // Fit: the biggest of the radius, the farthest pin or heat point from the view centre.
  const anchor = center ?? view;
  const extent = Math.max(
    radiusKm ?? 0,
    ...pins.map((p) => haversineKm(view, p.point)),
    ...heat.map((p) => haversineKm(view, p.point)),
    center ? haversineKm(view, center) : 0,
    1.5,
  );
  const px = (Math.min(W, H) / 2) * 0.8 / extent;
  const kmLon = KM_LAT * Math.cos((view.lat * Math.PI) / 180);
  const toXY = (p: GeoPoint) => ({ x: W / 2 + (p.lon - view.lon) * kmLon * px, y: H / 2 - (p.lat - view.lat) * KM_LAT * px });
  const toGeo = (x: number, y: number): GeoPoint => ({ lat: +(view.lat - (y - H / 2) / (KM_LAT * px)).toFixed(5), lon: +(view.lon + (x - W / 2) / (kmLon * px)).toFixed(5) });

  // Re-centre the view when the pin is moved from outside (area select, arrows, typed coordinates).
  useEffect(() => {
    if (!center || dragging.current) return;
    const { x, y } = toXY(center);
    if (x < 30 || x > W - 30 || y < 30 || y > H - 30) setView(center);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [center?.lat, center?.lon]);

  const eventToGeo = (e: RPointerEvent) => {
    const svg = svgRef.current!;
    const pt = svg.createSVGPoint();
    pt.x = e.clientX; pt.y = e.clientY;
    const m = svg.getScreenCTM()!.inverse();
    const q = pt.matrixTransform(m);
    return toGeo(Math.max(8, Math.min(W - 8, q.x)), Math.max(8, Math.min(H - 8, q.y)));
  };
  const down = (e: RPointerEvent) => { if (!onChange) return; dragging.current = true; (e.currentTarget as Element).setPointerCapture?.(e.pointerId); onChange(eventToGeo(e)); };
  const move = (e: RPointerEvent) => { if (dragging.current && onChange) onChange(eventToGeo(e)); };
  const up = () => { dragging.current = false; };

  const c = center ? toXY(center) : null;
  const rpx = radiusKm ? radiusKm * px : 0;
  const gridStep = extent > 12 ? 5 : extent > 5 ? 2 : 1;
  const gridLines: ReactElement[] = [];
  const spanKm = Math.max(W, H) / px / 2 + gridStep;
  for (let k = -Math.ceil(spanKm / gridStep) * gridStep; k <= spanKm; k += gridStep) {
    const gx = W / 2 + (Math.round(view.lon * kmLon / gridStep) * gridStep - view.lon * kmLon + k) * px;
    const gy = H / 2 + (Math.round(view.lat * KM_LAT / gridStep) * gridStep - view.lat * KM_LAT + k) * px;
    gridLines.push(<line key={`v${k}`} x1={gx} y1={0} x2={gx} y2={H} />, <line key={`h${k}`} x1={0} y1={gy} x2={W} y2={gy} />);
  }
  const nudge = (dLat: number, dLon: number) => center && onChange?.({ lat: +(center.lat + dLat).toFixed(5), lon: +(center.lon + dLon).toFixed(5) });
  const step = 0.25;
  const label = ariaLabel ?? t('map.placeholder');

  return (
    <div className="map" ref={boxRef} style={{ height, cursor: onChange ? 'crosshair' : 'default' }}>
      <svg ref={svgRef} width={W} height={H} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
        <rect width={W} height={H} fill="#e8f0ec" />
        {/* schematic water + roads so it reads as a map, not an empty box */}
        <path d={`M0 ${H * 0.82} C ${W * 0.25} ${H * 0.7}, ${W * 0.5} ${H * 0.95}, ${W} ${H * 0.78} L ${W} ${H} L 0 ${H} Z`} fill="#cfe3ee" />
        <g stroke="#d3ddd7" strokeWidth="1">{gridLines}</g>
        <g stroke="#fff" strokeWidth="5" fill="none" strokeLinecap="round" opacity="0.9">
          <path d={`M-10 ${H * 0.35} L ${W * 0.45} ${H * 0.4} L ${W + 10} ${H * 0.2}`} />
          <path d={`M${W * 0.3} -10 L ${W * 0.38} ${H * 0.5} L ${W * 0.3} ${H + 10}`} />
          <path d={`M${W * 0.75} -10 L ${W * 0.65} ${H * 0.6} L ${W * 0.8} ${H + 10}`} />
        </g>
        {heat.map((h, i) => {
          const { x, y } = toXY(h.point);
          return <circle key={i} cx={x} cy={y} r={14 + h.weight * 5} fill="var(--danger)" opacity="0.28" stroke="var(--danger)" strokeOpacity="0.6" />;
        })}
        {c && radiusKm ? <circle cx={c.x} cy={c.y} r={rpx} fill="var(--primary)" fillOpacity="0.1" stroke="var(--primary)" strokeWidth="2" strokeDasharray="6 4" /> : null}
        {c && approximate ? <circle cx={c.x} cy={c.y} r={Math.max(14, 0.25 * px)} fill="var(--primary)" fillOpacity="0.25" stroke="var(--primary)" strokeWidth="2" /> : null}
        {pins.map((p) => {
          const { x, y } = toXY(p.point);
          return (
            <g key={p.id} transform={`translate(${x} ${y})`}>
              <circle r={6} fill={TONES[p.tone ?? 'muted']} stroke="#fff" strokeWidth="2" />
              {p.label && <text y={-10} textAnchor="middle" fontSize="11" fontWeight="700" fill="#0f172a" stroke="#fff" strokeWidth="3" paintOrder="stroke">{p.label}</text>}
            </g>
          );
        })}
        {heat.map((h, i) => {
          const { x, y } = toXY(h.point);
          return h.label ? <text key={`l${i}`} x={x} y={y + 4} textAnchor="middle" fontSize="12" fontWeight="700" fill="#7f1d1d">{h.label}</text> : null;
        })}
        {c && !approximate && (
          <g transform={`translate(${c.x} ${c.y})`} style={{ cursor: onChange ? 'grab' : 'default' }}>
            <ellipse cy="2" rx="7" ry="3" fill="#000" opacity="0.2" />
            <path d="M0 0 C -14 -16 -14 -34 0 -34 C 14 -34 14 -16 0 0 Z" fill="var(--primary)" stroke="#fff" strokeWidth="2" />
            <circle cy="-23" r="5" fill="#fff" />
          </g>
        )}
      </svg>
      <span className="map-note">{approximate && center ? t('map.approx') : t('map.placeholder')}</span>
      {onChange && center && (
        <div className="map-controls">
          <button type="button" className="n" aria-label={t('map.north')} onClick={() => nudge(step / KM_LAT, 0)}>↑</button>
          <button type="button" className="w" aria-label={t('map.west')} onClick={() => nudge(0, -step / (KM_LAT * Math.cos((center.lat * Math.PI) / 180)))}>←</button>
          <button type="button" className="e" aria-label={t('map.east')} onClick={() => nudge(0, step / (KM_LAT * Math.cos((center.lat * Math.PI) / 180)))}>→</button>
          <button type="button" className="s" aria-label={t('map.south')} onClick={() => nudge(-step / KM_LAT, 0)}>↓</button>
        </div>
      )}
      <span className="sr-only">{anchor.lat}, {anchor.lon}</span>
    </div>
  );
}
