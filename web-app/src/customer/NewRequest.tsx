import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { api, type AddressSnapshot, type Urgency } from '../api';
import { useI18n } from '../i18n';
import { useCategories } from '../lib/catalog';
import { fileToThumb, fmtLong, toDateInput } from '../lib/format';
import { useAsync } from '../lib/hooks';
import { Banner, Button, Chip, Icon, Segmented, TextArea, TextInput, useAction } from '../ui';
import { AddressSheet } from './AddressSheet';
import { RADIUS_OPTIONS_KM } from '../lib/geo';
import { useMe } from './shared';

/** C5 + C6 as one screen, like the original employer PWA: 1. describe -> check -> 2. confirm and post. */
export default function NewRequest() {
  const { t, name, place } = useI18n();
  const nav = useNavigate();
  const run = useAction();
  const loc = useLocation();
  const [sp] = useSearchParams();
  const { categories, byId } = useCategories();
  const { me, defaultAddress } = useMe();

  const [catId, setCatId] = useState(sp.get('cat') ?? '');
  const [desc, setDesc] = useState<string>((loc.state as { description?: string } | null)?.description ?? '');
  const [photos, setPhotos] = useState<string[]>([]);
  const [urgency, setUrgency] = useState<Urgency>('ASAP');
  const [when, setWhen] = useState('');
  const [addr, setAddr] = useState<AddressSnapshot | null>(null);
  const [radius, setRadius] = useState(Number(sp.get('r')) || 10);
  const [preview, setPreview] = useState(false);
  const [problem, setProblem] = useState('');
  const [pickOpen, setPickOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const key = useRef(`${Date.now()}-${Math.random().toString(36).slice(2)}`);
  const unclear = !sp.get('cat') && !catId;

  useEffect(() => { if (!addr && defaultAddress) setAddr(defaultAddress); }, [defaultAddress, addr]);

  const point = addr ? { lat: addr.lat, lon: addr.lon } : null;
  const avail = useAsync(() => (point && catId ? api.catalog.availability(catId, point, radius) : Promise.resolve(null)), [catId, point?.lat, point?.lon, radius]);
  const counts = avail.data?.buckets ?? [];
  const nearby = avail.data?.totalWorkers ?? 0;
  const cat = byId.get(catId);
  const minWhen = useMemo(() => toDateInput(new Date()) + 'T00:00', []);

  const check = () => {
    if (!catId) return setProblem(t('c.new.fixKind'));
    if (desc.trim().length < 8) return setProblem(t('c.new.fixDesc'));
    if (!addr) return setProblem(t('c.new.fixAddr'));
    if (urgency === 'SCHEDULED' && (!when || Date.parse(when) < Date.now())) return setProblem(t('c.new.fixWhen'));
    setProblem('');
    setPreview(true);
    setTimeout(() => document.getElementById('confirm-card')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
  };
  const post = async () => {
    if (!addr) return;
    setBusy(true);
    const r = await run(() => api.customer.createRequest({ categoryId: catId, description: desc, photos, urgency, scheduledAt: urgency === 'SCHEDULED' ? new Date(when).toISOString() : undefined, address: { line1: addr.line1, area: addr.area, city: addr.city, lat: addr.lat, lon: addr.lon }, radiusKm: radius }, key.current), t('c.new.posted'));
    setBusy(false);
    if (r) nav(`/c/requests/${r.id}`, { replace: true });
  };
  const addPhotos = async (files: FileList | null) => {
    if (!files) return;
    const thumbs = await Promise.all([...files].slice(0, 3 - photos.length).map((f) => fileToThumb(f).catch(() => '')));
    setPhotos((p) => [...p, ...thumbs.filter(Boolean)].slice(0, 3));
  };
  const invalidate = () => setPreview(false);

  return (
    <div className="stack">
      <section className="card" aria-labelledby="s1">
        <h2 id="s1" className="step-title"><span className="n">1.</span> {t('c.new.s1')}</h2>
        <div className="stack">
          <div>
            <div className="strong small" style={{ marginBottom: 8 }} id="kind">{t('c.new.kind')}</div>
            {unclear && <div className="status-box" role="status" style={{ marginBottom: 10, color: 'var(--warn)', fontWeight: 700 }}>{t('c.new.clarify')}</div>}
            <div className="chips" role="group" aria-labelledby="kind">
              {categories.map((c) => <Chip key={c.id} on={c.id === catId} onClick={() => { setCatId(c.id); invalidate(); }} icon={<span aria-hidden="true">{c.icon}</span>}>{name(c)}</Chip>)}
            </div>
          </div>

          <TextArea label={t('c.new.desc')} hint={t('c.new.descHint')} placeholder={t('c.new.descPh')} value={desc} onChange={(e) => { setDesc(e.target.value); invalidate(); }} />

          <div>
            <div className="strong small" style={{ marginBottom: 8 }}>{t('c.new.photos')} <span className="faint" style={{ fontWeight: 400 }}>· {t('common.optional')}</span></div>
            <div className="photos">
              {photos.map((p, i) => (
                <div className="ph" key={i}><img src={p} alt="" /><button type="button" aria-label={t('common.remove')} onClick={() => setPhotos(photos.filter((_, j) => j !== i))}><Icon name="x" size={14} /></button></div>
              ))}
              {photos.length < 3 && (
                <label className="photo-add" aria-label={t('c.new.addPhoto')}>
                  <Icon name="camera" size={24} />
                  <input type="file" accept="image/*" multiple hidden onChange={(e) => void addPhotos(e.target.files)} />
                </label>
              )}
            </div>
          </div>

          <div className="stack-sm">
            <div className="strong small">{t('c.new.when')}</div>
            <Segmented<Urgency> label={t('c.new.when')} value={urgency} onChange={(v) => { setUrgency(v); invalidate(); }} options={[{ value: 'ASAP', label: t('urgency.short.ASAP') }, { value: 'TODAY', label: t('urgency.short.TODAY') }, { value: 'SCHEDULED', label: t('urgency.SCHEDULED') }]} />
            {urgency === 'SCHEDULED' && <TextInput label={t('c.new.scheduleAt')} type="datetime-local" min={minWhen} value={when} onChange={(e) => { setWhen(e.target.value); invalidate(); }} />}
          </div>

          <div>
            <div className="strong small" style={{ marginBottom: 8 }}>{t('c.new.where')}</div>
            <div className="worker-pill" style={{ marginTop: 0 }}>
              <span className="row" style={{ minWidth: 0 }}><Icon name="pin" size={18} /><span style={{ minWidth: 0 }}>{addr ? <><span className="strong">{addr.line1}</span><br /><span className="small muted">{place(addr.area)}, {place(addr.city)}</span></> : <span className="muted">…</span>}</span></span>
              <Button size="sm" variant="secondary" onClick={() => setPickOpen(true)}>{t('c.new.change')}</Button>
            </div>
          </div>

          <div>
            <div className="strong small" style={{ marginBottom: 8 }} id="rad">{t('c.new.radius')}</div>
            <div className="chips" role="group" aria-labelledby="rad">
              {RADIUS_OPTIONS_KM.map((k) => (
                <Chip key={k} on={k === radius} onClick={() => { setRadius(k); invalidate(); }}>{t('common.km', { n: k })}</Chip>
              ))}
            </div>
          </div>

          {problem && <div className="status-box" role="alert" style={{ color: 'var(--danger)', fontWeight: 700 }}>{problem}</div>}
          <Button block size="lg" onClick={check} disabled={!me}>{t('c.new.check')}</Button>
          {preview && <div className="status-box" role="status">{t('c.new.checked')}</div>}
        </div>
      </section>

      {preview && addr && (
        <section className="card" id="confirm-card" aria-labelledby="s2">
          <h2 id="s2" className="step-title"><span className="n">2.</span> {t('c.new.s2')}</h2>
          <div className="sum">
            <p><strong>{t('c.new.sumKind')}:</strong> {cat?.icon} {cat && name(cat)}</p>
            <p><strong>{t('c.new.sumWhat')}:</strong> {desc.trim()}</p>
            <p><strong>{t('c.new.sumWhen')}:</strong> {urgency === 'SCHEDULED' && when ? fmtLong(new Date(when).toISOString()) : t(`urgency.${urgency}`)}</p>
            <p><strong>{t('c.new.sumWhere')}:</strong> {addr.line1}, {place(addr.area)}</p>
            <p><strong>{t('c.new.sumRadius')}:</strong> {t('common.km', { n: radius })} <span className="muted small">({t('common.straightLine')})</span></p>
            <p><strong>{t('c.new.sumWorkers')}:</strong> <span className={`badge ${nearby > 0 ? 'ok' : 'warn'}`}>{nearby}</span></p>
          </div>
          {counts.length > 0 && (
            <div style={{ marginTop: 8 }}>
              {counts.filter((b) => b.upToKm <= radius).map((b) => <div className="worker-pill" key={b.upToKm}><span>{t('c.cat.bucketRow', { km: b.upToKm })}</span><span className="strong mono">{b.count}</span></div>)}
            </div>
          )}
          {nearby === 0 && (
            <div className="stack-sm" style={{ marginTop: 14 }}>
              <div className="status-box" style={{ color: 'var(--warn)', fontWeight: 700 }} role="status">{t('c.new.zero', { km: radius })}</div>
              {radius < RADIUS_OPTIONS_KM[RADIUS_OPTIONS_KM.length - 1] && <Button variant="secondary" onClick={() => { setRadius(RADIUS_OPTIONS_KM.find((k) => k > radius)!); invalidate(); }}>{t('c.new.widen', { km: RADIUS_OPTIONS_KM.find((k) => k > radius)! })}</Button>}
            </div>
          )}
          <div style={{ marginTop: 14 }}><Banner icon="lock">{t('c.new.privacy')}</Banner></div>
          <div className="stack-sm" style={{ marginTop: 16 }}>
            <Button block size="lg" loading={busy} onClick={post}>{busy ? t('c.new.posting') : t('c.new.post')}</Button>
            <Button block variant="secondary" onClick={() => { setPreview(false); window.scrollTo({ top: 0, behavior: 'smooth' }); }}>{t('c.new.edit')}</Button>
          </div>
        </section>
      )}

      <AddressSheet open={pickOpen} onClose={() => setPickOpen(false)} saved={me?.addresses} onPick={(a) => { setAddr(a); invalidate(); }} />
    </div>
  );
}
