import { useState } from 'react';
import type { GeoPoint } from '../api/types';
import { useI18n } from '../i18n';
import { AREAS } from '../lib/areas';
import { MapView, type MapPin } from './MapView';
import { Button, Icon, SelectInput, TextInput } from './index';

/** Area + draggable pin + latitude/longitude fields. Replace the area select with Places Autocomplete once the key exists. */
export function LocationPicker({ value, area, onChange, radiusKm, pins, height = 240 }: { value: GeoPoint | null; area?: string; onChange: (p: GeoPoint, area?: string) => void; radiusKm?: number; pins?: MapPin[]; height?: number }) {
  const { t, place } = useI18n();
  const [locating, setLocating] = useState(false);
  const [denied, setDenied] = useState(false);
  const [latStr, setLatStr] = useState<string | null>(null);
  const [lonStr, setLonStr] = useState<string | null>(null);

  const locate = () => {
    if (!navigator.geolocation) return setDenied(true);
    setLocating(true);
    setDenied(false);
    navigator.geolocation.getCurrentPosition(
      (pos) => { setLocating(false); onChange({ lat: +pos.coords.latitude.toFixed(5), lon: +pos.coords.longitude.toFixed(5) }); },
      () => { setLocating(false); setDenied(true); },
      { enableHighAccuracy: true, timeout: 8000 },
    );
  };
  const commitCoord = (which: 'lat' | 'lon', s: string) => {
    const n = Number(s);
    if (Number.isFinite(n) && value) {
      const next = { ...value, [which]: n } as GeoPoint;
      if (Math.abs(next.lat) <= 90 && Math.abs(next.lon) <= 180) onChange(next);
    }
    which === 'lat' ? setLatStr(null) : setLonStr(null);
  };

  return (
    <div className="stack-sm">
      <SelectInput
        label={t('map.area')}
        value={area ?? ''}
        onChange={(e) => {
          const a = AREAS.find((x) => x.name === e.target.value);
          if (a) onChange({ lat: a.lat, lon: a.lon }, a.name);
        }}
      >
        <option value="" disabled>{t('map.pickArea')}</option>
        {AREAS.map((a) => <option key={a.name} value={a.name}>{place(a.name)}</option>)}
      </SelectInput>
      <MapView center={value} radiusKm={radiusKm} pins={pins} onChange={(p) => onChange(p, area)} height={height} />
      <div className="small muted">{t('map.dragHint')}</div>
      <div className="row wrap">
        <Button size="sm" variant="secondary" loading={locating} onClick={locate}><Icon name="pin" size={16} /> {locating ? t('map.locating') : t('map.useMyLocation')}</Button>
      </div>
      {denied && <div className="small" style={{ color: 'var(--warn)' }} role="status">{t('map.locationDenied')}</div>}
      <details>
        <summary className="small muted" style={{ cursor: 'pointer', minHeight: 32 }}>{t('map.coords')}</summary>
        <div className="coords" style={{ marginTop: 8 }}>
          <TextInput label={t('map.lat')} inputMode="decimal" value={latStr ?? (value ? String(value.lat) : '')} onChange={(e) => setLatStr(e.target.value)} onBlur={(e) => commitCoord('lat', e.target.value)} />
          <TextInput label={t('map.lon')} inputMode="decimal" value={lonStr ?? (value ? String(value.lon) : '')} onChange={(e) => setLonStr(e.target.value)} onBlur={(e) => commitCoord('lon', e.target.value)} />
        </div>
      </details>
    </div>
  );
}
