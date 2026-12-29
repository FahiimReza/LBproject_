import { useState } from 'react';
import type { Address, AddressSnapshot, GeoPoint } from '../api/types';
import { useI18n } from '../i18n';
import { DHAKA_CENTER } from '../lib/geo';
import { Button, Sheet, TextInput } from '../ui';
import { LocationPicker } from '../ui/LocationPicker';

/** Pick or define a place. Used by the request form, and (with `onlyNew`) for saving addresses in the profile. */
export function AddressSheet({ open, onClose, saved, onPick, initial, onlyNew, title }: {
  open: boolean; onClose: () => void; saved?: Address[]; onPick: (a: AddressSnapshot & { label?: string }) => void | Promise<void>; initial?: Address; onlyNew?: boolean; title?: string;
}) {
  const { t, place } = useI18n();
  const [custom, setCustom] = useState(!!onlyNew || !saved?.length);
  const [pin, setPin] = useState<GeoPoint | null>(initial ? { lat: initial.lat, lon: initial.lon } : DHAKA_CENTER);
  const [area, setArea] = useState<string | undefined>(initial?.area ?? 'Gulshan 2');
  const [line1, setLine1] = useState(initial?.line1 ?? '');
  const [label, setLabel] = useState(initial?.label ?? '');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  return (
    <Sheet open={open} onClose={onClose} title={title ?? t('c.new.pickAddr')}>
      {!onlyNew && !!saved?.length && (
        <div className="stack-sm">
          <div className="strong small">{t('c.new.savedAddr')}</div>
          {saved.map((a) => (
            <button key={a.id} type="button" className="worker-pill" style={{ width: '100%', textAlign: 'left', cursor: 'pointer', font: 'inherit' }} onClick={() => { void onPick({ line1: a.line1, area: a.area, city: a.city, lat: a.lat, lon: a.lon, label: a.label }); onClose(); }}>
              <span><span className="strong">{a.label}</span><br /><span className="small muted">{a.line1}, {place(a.area)}</span></span>
            </button>
          ))}
          {!custom && <Button variant="secondary" block onClick={() => setCustom(true)}>{t('c.new.otherPlace')}</Button>}
        </div>
      )}
      {custom && (
        <div className="stack">
          {onlyNew && <TextInput label={t('c.profile.addrLabel')} placeholder={t('c.profile.addrLabelPh')} value={label} onChange={(e) => setLabel(e.target.value)} />}
          <LocationPicker value={pin} area={area} onChange={(p, a) => { setPin(p); if (a) setArea(a); }} height={200} />
          <TextInput label={t('c.signup.line1')} placeholder={t('c.signup.line1Ph')} error={err} value={line1} onChange={(e) => setLine1(e.target.value)} />
          <Button block loading={busy} onClick={async () => {
            if (!pin || !line1.trim()) return setErr(t('err.ADDRESS_REQUIRED'));
            setBusy(true);
            try { await onPick({ line1: line1.trim(), area: area ?? 'Dhaka', city: 'Dhaka', lat: pin.lat, lon: pin.lon, label: label.trim() || undefined }); onClose(); } finally { setBusy(false); }
          }}>{t('c.new.useThis')}</Button>
        </div>
      )}
    </Sheet>
  );
}
