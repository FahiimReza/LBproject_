import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, type GeoPoint, type WorkerProfile, type WorkerService } from '../api';
import { useI18n } from '../i18n';
import { useCategories } from '../lib/catalog';
import { fileToThumb } from '../lib/format';
import { DHAKA_CENTER } from '../lib/geo';
import { SKILLS } from '../lib/skills';
import { useAsync } from '../lib/hooks';
import { Avatar, Banner, Button, Chip, Icon, ListSkeleton, TextArea, TextInput, useAction } from '../ui';
import { LocationPicker } from '../ui/LocationPicker';
import { MapView } from '../ui/MapView';

const TOTAL = 6;

/** W1: onboarding wizard. Every step is saved as you go, so closing the app loses nothing. */
export default function Onboarding() {
  const { t, name, err, place, skill, spoken } = useI18n();
  const nav = useNavigate();
  const run = useAction();
  const { categories, byId } = useCategories();
  const { data: loaded } = useAsync(() => api.worker.profile(), [], { live: false });
  const [p, setP] = useState<WorkerProfile | null>(null);
  const [step, setStep] = useState(1);
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const [skillText, setSkillText] = useState<Record<string, string>>({});
  useEffect(() => { if (loaded && !p) { setP({ ...loaded, base: loaded.base ?? DHAKA_CENTER, baseArea: loaded.baseArea ?? 'Gulshan 2' }); } }, [loaded, p]);
  if (!p) return <ListSkeleton n={2} h={160} />;

  const patch = (x: Partial<WorkerProfile>) => setP({ ...p, ...x });
  const save = async (x: Partial<WorkerProfile>) => {
    const { userId: _u, phone: _p, status: _s, documents: _d, ...rest } = { ...p, ...x };
    void _u; void _p; void _s; void _d;
    await api.worker.saveProfile(rest);
  };
  const toggleService = (id: string) => {
    const has = p.services.some((s) => s.categoryId === id);
    patch({ services: has ? p.services.filter((s) => s.categoryId !== id) : [...p.services, { categoryId: id, skills: [], yearsExperience: Math.max(1, p.yearsExperience) }] });
  };
  const setSvc = (id: string, x: Partial<WorkerService>) => patch({ services: p.services.map((s) => (s.categoryId === id ? { ...s, ...x } : s)) });
  const toggleSkill = (id: string, skill: string) => { const s = p.services.find((q) => q.categoryId === id)!; setSvc(id, { skills: s.skills.includes(skill) ? s.skills.filter((k) => k !== skill) : [...s.skills, skill] }); };

  const validate = (): string => {
    if (step === 1 && p.displayName.trim().length < 2) return t('w.ob.fixName');
    if (step === 2 && !p.services.length) return t('w.ob.fixServices');
    if (step === 3 && !p.base) return t('w.ob.fixBase');
    if (step === 4 && !p.privateAddress.trim()) return t('w.ob.fixAddr');
    return '';
  };
  const next = async () => {
    const v = validate();
    if (v) return setProblem(v);
    setProblem(''); setBusy(true);
    try { await save({}); setStep((s) => s + 1); window.scrollTo({ top: 0 }); } catch (e) { setProblem(err(e)); } finally { setBusy(false); }
  };
  const submit = async () => {
    setBusy(true);
    try { await save({}); await api.worker.submit(); nav('/w/pending', { replace: true }); } catch (e) { setProblem(err(e)); } finally { setBusy(false); }
  };
  const pickDoc = async (type: 'NID' | 'CERT', f: File | undefined) => { if (f) { const r = await run(() => api.worker.addDocument(type, f)); if (r) patch({ documents: r.documents }); } };
  const docs = (type: 'NID' | 'CERT') => p.documents.filter((d) => d.type === type);

  return (
    <div className="stack">
      <div>
        <div className="wizard-progress" aria-hidden="true">{Array.from({ length: TOTAL }, (_, i) => <i key={i} className={i < step ? 'on' : ''} />)}</div>
        <div className="xs muted" role="status">{t('w.ob.step', { n: step, total: TOTAL })}</div>
      </div>
      <section className="card stack" aria-labelledby="st">
        <h2 id="st">{t(`w.ob.s${step}` as 'w.ob.s1')}</h2>

        {step === 1 && (
          <>
            <div className="row">
              <Avatar name={p.displayName || '?'} src={p.photo} size="lg" />
              <label className="btn secondary sm" style={{ cursor: 'pointer' }}>
                <Icon name="camera" size={16} /> {p.photo ? t('w.ob.photoChange') : t('w.ob.photoAdd')}
                <input type="file" accept="image/*" hidden onChange={async (e) => { const f = e.target.files?.[0]; if (f) patch({ photo: await fileToThumb(f, 256, 0.75).catch(() => undefined) }); }} />
              </label>
            </div>
            <TextInput label={t('w.ob.name')} placeholder={t('w.ob.namePh')} value={p.displayName} onChange={(e) => patch({ displayName: e.target.value })} autoComplete="name" />
            <TextInput label={t('w.ob.years')} type="number" inputMode="numeric" min={0} max={60} value={p.yearsExperience} onChange={(e) => patch({ yearsExperience: Math.max(0, Math.min(60, Number(e.target.value) || 0)) })} />
            <TextArea label={t('w.ob.bio')} optional placeholder={t('w.ob.bioPh')} value={p.bio} onChange={(e) => patch({ bio: e.target.value })} />
            <div><div className="strong small" style={{ marginBottom: 8 }}>{t('w.ob.langs')}</div><div className="chips">{['Bangla', 'English', 'Hindi/Urdu'].map((l) => <Chip key={l} on={p.languages.includes(l)} onClick={() => patch({ languages: p.languages.includes(l) ? p.languages.filter((x) => x !== l) : [...p.languages, l] })}>{spoken(l)}</Chip>)}</div></div>
          </>
        )}

        {step === 2 && (
          <>
            <p className="muted small">{t('w.ob.servicesHint')}</p>
            <div className="chips" role="group" aria-label={t('w.ob.services')}>{categories.map((c) => <Chip key={c.id} on={p.services.some((s) => s.categoryId === c.id)} onClick={() => toggleService(c.id)} icon={<span aria-hidden="true">{c.icon}</span>}>{name(c)}</Chip>)}</div>
            {p.services.map((s) => {
              const c = byId.get(s.categoryId);
              const custom = s.skills.filter((k) => !(SKILLS[s.categoryId] ?? []).includes(k));
              return (
                <div key={s.categoryId} className="card flat stack-sm">
                  <div className="strong">{c?.icon} {c ? t('w.ob.skillsFor', { name: name(c) }) : ''}</div>
                  <div className="chips">{[...(SKILLS[s.categoryId] ?? []), ...custom].map((k) => <Chip size="sm" key={k} on={s.skills.includes(k)} onClick={() => toggleSkill(s.categoryId, k)}>{skill(k)}</Chip>)}</div>
                  <div className="search-row">
                    <input className="input" aria-label={t('w.ob.skillAdd')} placeholder={t('w.ob.skillAdd')} value={skillText[s.categoryId] ?? ''} onChange={(e) => setSkillText({ ...skillText, [s.categoryId]: e.target.value })} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); const v = (skillText[s.categoryId] ?? '').trim(); if (v && !s.skills.includes(v)) { setSvc(s.categoryId, { skills: [...s.skills, v] }); setSkillText({ ...skillText, [s.categoryId]: '' }); } } }} />
                    <Button variant="secondary" onClick={() => { const v = (skillText[s.categoryId] ?? '').trim(); if (v && !s.skills.includes(v)) { setSvc(s.categoryId, { skills: [...s.skills, v] }); setSkillText({ ...skillText, [s.categoryId]: '' }); } }}>{t('w.ob.skillAddBtn')}</Button>
                  </div>
                  <TextInput label={t('w.ob.yearsIn')} type="number" inputMode="numeric" min={0} max={60} value={s.yearsExperience} onChange={(e) => setSvc(s.categoryId, { yearsExperience: Math.max(0, Math.min(60, Number(e.target.value) || 0)) })} />
                </div>
              );
            })}
          </>
        )}

        {step === 3 && (
          <>
            <p className="muted small">{t('w.ob.baseSub')}</p>
            <LocationPicker value={p.base ?? null} area={p.baseArea} radiusKm={p.serviceRadiusKm} onChange={(pt: GeoPoint, a) => patch({ base: pt, baseArea: a ?? p.baseArea })} />
            <div>
              <div className="row between"><label htmlFor="rr" className="strong small">{t('w.ob.radius')}</label><span className="badge info plain">{t('w.ob.radiusVal', { n: p.serviceRadiusKm })}</span></div>
              <input id="rr" type="range" min={1} max={20} step={1} value={p.serviceRadiusKm} onChange={(e) => patch({ serviceRadiusKm: Number(e.target.value) })} aria-valuetext={t('w.ob.radiusVal', { n: p.serviceRadiusKm })} />
              <div className="xs muted">{t('w.ob.radiusHint')}</div>
            </div>
          </>
        )}

        {step === 4 && (
          <>
            <p className="muted small">{t('w.ob.privateSub')}</p>
            <Banner tone="ok" icon="lock">{t('w.ob.privateNote')}</Banner>
            <TextArea label={t('w.ob.privateLabel')} placeholder={t('w.ob.privatePh')} value={p.privateAddress} onChange={(e) => patch({ privateAddress: e.target.value })} />
          </>
        )}

        {step === 5 && (
          <>
            <p className="muted small">{t('w.ob.docsSub')}</p>
            {(['NID', 'CERT'] as const).map((type) => (
              <div key={type} className="card flat stack-sm">
                <div className="row between"><div className="strong">{type === 'NID' ? t('w.ob.nid') : t('w.ob.cert')}</div><span className="xs muted">{t('w.ob.optional')}</span></div>
                {docs(type).map((d) => <div key={d.id} className="worker-pill" style={{ marginTop: 0 }}><span className="row" style={{ minWidth: 0 }}><Icon name="file" size={18} /><span className="truncate">{d.filename}</span></span>{api.capabilities.documentRemoval && <button className="icon-btn" aria-label={t('common.remove')} onClick={async () => { const r = await run(() => api.worker.removeDocument(d.id)); if (r) patch({ documents: r.documents }); }}><Icon name="x" size={18} /></button>}</div>)}
                <label className="btn secondary sm" style={{ cursor: 'pointer', alignSelf: 'flex-start' }}><Icon name="file" size={16} /> {docs(type).length ? t('w.ob.replace') : t('w.ob.upload')}<input type="file" accept="image/*,application/pdf" hidden onChange={(e) => void pickDoc(type, e.target.files?.[0])} /></label>
              </div>
            ))}
          </>
        )}

        {step === 6 && (
          <>
            <p className="muted small">{t('w.ob.reviewSub')}</p>
            <div className="row"><Avatar name={p.displayName} src={p.photo} /><div><div className="strong">{p.displayName}</div><div className="small muted">{t('common.yrs', { n: p.yearsExperience })} · {p.languages.map(spoken).join(', ')}</div></div></div>
            <dl className="kv">
              <dt>{t('w.profile.services')}</dt><dd>{p.services.map((s) => byId.get(s.categoryId)).filter(Boolean).map((c) => name(c!)).join(', ')}</dd>
              <dt>{t('w.ob.base')}</dt><dd>{place(p.baseArea)}</dd>
              <dt>{t('w.profile.radius')}</dt><dd>{t('common.km', { n: p.serviceRadiusKm })}</dd>
              <dt>{t('w.ob.private')}</dt><dd>{p.privateAddress} <span className="xs muted">({t('w.ob.privateNote')})</span></dd>
              <dt>{t('w.ob.docs')}</dt><dd>{p.documents.length ? p.documents.map((d) => d.filename).join(', ') : '—'}</dd>
            </dl>
            {p.base && <MapView center={p.base} radiusKm={p.serviceRadiusKm} height={180} />}
          </>
        )}

        {problem && <div className="status-box" role="alert" style={{ color: 'var(--danger)', fontWeight: 700 }}>{problem}</div>}
        <div className="row">
          {step > 1 && <Button variant="secondary" onClick={() => { setProblem(''); setStep(step - 1); window.scrollTo({ top: 0 }); }}>{t('common.back')}</Button>}
          {step < TOTAL ? <Button block loading={busy} onClick={next}>{t('common.next')}</Button> : <Button block size="lg" loading={busy} onClick={submit}>{busy ? t('w.ob.submitting') : t('w.ob.submit')}</Button>}
        </div>
      </section>
    </div>
  );
}
