import { useEffect, useState } from 'react';
import { api, type AdminSettings, type Category } from '../api';
import { useI18n } from '../i18n';
import { useAsync } from '../lib/hooks';
import { Button, Chip, Check, ErrorState, ListSkeleton, TextInput, useAction } from '../ui';
import { Panel } from './bits';

function CategoryRow({ c, onSaved }: { c: Category; onSaved: () => void }) {
  const { t } = useI18n();
  const run = useAction();
  const [en, setEn] = useState(c.nameEn);
  const [bn, setBn] = useState(c.nameBn);
  const [active, setActive] = useState(c.active);
  const dirty = en !== c.nameEn || bn !== c.nameBn || active !== c.active;
  return (
    <tr>
      <td style={{ fontSize: '1.3rem' }}>{c.icon}</td>
      <td><input className="input" aria-label={t('o.s.catName')} value={en} onChange={(e) => setEn(e.target.value)} /></td>
      <td><input className="input" aria-label={t('o.s.catNameBn')} value={bn} onChange={(e) => setBn(e.target.value)} lang="bn" /></td>
      <td><Check checked={active} onChange={setActive}>{t('o.s.catActive')}</Check></td>
      <td><Button size="sm" disabled={!dirty} onClick={() => void run(() => api.admin.saveCategory({ id: c.id, nameEn: en, nameBn: bn, active }), t('o.s.saved')).then(onSaved)}>{t('o.s.catSave')}</Button></td>
    </tr>
  );
}

/** O7: radius options, dispatch window, max notified, areas, categories. */
export default function Settings() {
  const { t } = useI18n();
  const run = useAction();
  const { data, error, reload } = useAsync(() => api.admin.settings(), [], { live: false });
  const cats = useAsync(() => api.admin.categories(), [], { live: false });
  const [s, setS] = useState<AdminSettings | null>(null);
  useEffect(() => { if (data) setS(data); }, [data]);
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!s) return <ListSkeleton n={3} h={140} />;
  const toggleR = (k: number) => setS({ ...s, radiusOptionsKm: s.radiusOptionsKm.includes(k) ? s.radiusOptionsKm.filter((x) => x !== k) : [...s.radiusOptionsKm, k].sort((a, b) => a - b) });
  const num = (k: keyof AdminSettings) => (e: React.ChangeEvent<HTMLInputElement>) => setS({ ...s, [k]: Number(e.target.value) });
  return (
    <div className="stack">
      <div className="grid">
        <Panel id="ds" title={`08 · ${t('o.s.dispatch')}`}>
          <div className="stack">
            <div><div className="strong small" style={{ marginBottom: 8 }}>{t('o.s.radii')}</div><div className="chips">{[1, 3, 5, 10, 15, 20].map((k) => <Chip key={k} on={s.radiusOptionsKm.includes(k)} onClick={() => toggleR(k)}>{t('common.km', { n: k })}</Chip>)}</div></div>
            <div className="grid three">
              <TextInput label={t('o.s.winAsap')} type="number" min={1} max={240} value={s.windowAsapMinutes} onChange={num('windowAsapMinutes')} />
              <TextInput label={t('o.s.winToday')} type="number" min={1} max={720} value={s.windowTodayMinutes} onChange={num('windowTodayMinutes')} />
              <TextInput label={t('o.s.winSched')} type="number" min={1} max={2880} value={s.windowScheduledMinutes} onChange={num('windowScheduledMinutes')} />
            </div>
            <p className="xs muted">{t('o.s.windowHint')}</p>
            <div className="grid even">
              <TextInput label={t('o.s.max')} type="number" min={1} max={100} value={s.maxNotified} onChange={num('maxNotified')} />
              <TextInput label={t('o.s.maxOpen')} type="number" min={1} max={20} value={s.maxOpenPerCustomer} onChange={num('maxOpenPerCustomer')} />
            </div>
            <Button onClick={() => void run(() => api.admin.saveSettings(s), t('o.s.saved')).then(reload)}>{t('o.s.save')}</Button>
          </div>
        </Panel>
      </div>
      {api.capabilities.categoryAdmin && <Panel id="ct" title={`10 · ${t('o.s.cats')}`} flush>
        <div className="tbl-wrap"><table className="tbl">
          <thead><tr><th /><th>{t('o.s.catName')}</th><th>{t('o.s.catNameBn')}</th><th>{t('o.s.catActive')}</th><th /></tr></thead>
          <tbody>{(cats.data ?? []).map((c) => <CategoryRow key={`${c.id}${c.nameEn}${c.nameBn}${c.active}`} c={c} onSaved={cats.reload} />)}</tbody>
        </table></div>
      </Panel>}
    </div>
  );
}
