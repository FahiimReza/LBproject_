import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, type Address } from '../api';
import { useI18n } from '../i18n';
import { formatPhone } from '../lib/phone';
import { useInstall } from '../lib/hooks';
import { Badge, Button, ConfirmSheet, Icon, LangSwitch, ListSkeleton, TextInput, useAction } from '../ui';
import { AddressSheet } from './AddressSheet';
import { DemoNote } from './Welcome';
import { useMe } from './shared';

/** C11: profile and saved addresses. */
export default function Profile() {
  const { t, place } = useI18n();
  const nav = useNavigate();
  const run = useAction();
  const { me, loading, reload } = useMe();
  const { canInstall, install } = useInstall();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [adding, setAdding] = useState<Address | 'new' | null>(null);
  const [del, setDel] = useState<Address | null>(null);
  const [out, setOut] = useState(false);
  useEffect(() => { if (me) { setName(me.fullName); setEmail(me.email ?? ''); } }, [me]);
  if (loading && !me) return <ListSkeleton n={3} h={110} />;
  if (!me) return null;
  const dirty = name !== me.fullName || email !== (me.email ?? '');

  return (
    <div className="stack">
      <h1>{t('c.profile.title')}</h1>
      <section className="card stack">
        <h2 style={{ fontSize: '1.05rem' }}>{t('c.profile.details')}</h2>
        <TextInput label={t('c.signup.name')} value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" />
        <TextInput label={t('c.signup.email')} optional type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
        <TextInput label={t('c.profile.phone')} value={formatPhone(me.phone)} disabled readOnly />
        <Button block disabled={!dirty || name.trim().length < 2} onClick={() => void run(() => api.customer.updateMe({ fullName: name, email }), t('common.saved')).then(reload)}>{t('common.save')}</Button>
      </section>

      <section className="card stack-sm">
        <div className="row between"><h2 style={{ fontSize: '1.05rem' }}>{t('c.profile.addresses')}</h2><Button size="sm" variant="secondary" icon="plus" onClick={() => setAdding('new')}>{t('c.profile.addAddress')}</Button></div>
        {me.addresses.length === 0 && <p className="muted small">{t('c.profile.noAddresses')}</p>}
        {me.addresses.map((a) => (
          <div key={a.id} className="worker-pill" style={{ alignItems: 'flex-start' }}>
            <div style={{ minWidth: 0 }}>
              <div className="strong">{a.label} {a.isDefault && <Badge tone="ok" plain>{t('c.profile.default')}</Badge>}</div>
              <div className="small muted">{a.line1}, {place(a.area)}</div>
              {!a.isDefault && <button className="btn ghost sm" style={{ paddingLeft: 0 }} onClick={() => void run(() => api.customer.saveAddress({ ...a, isDefault: true })).then(reload)}>{t('c.profile.makeDefault')}</button>}
            </div>
            <div className="row" style={{ gap: 0 }}>
              <button className="icon-btn" aria-label={t('common.edit')} onClick={() => setAdding(a)}><Icon name="note" size={18} /></button>
              <button className="icon-btn" aria-label={t('common.delete')} onClick={() => setDel(a)}><Icon name="x" size={18} /></button>
            </div>
          </div>
        ))}
      </section>

      <section className="card stack">
        <h2 style={{ fontSize: '1.05rem' }}>{t('c.profile.app')}</h2>
        <div><div className="strong small" style={{ marginBottom: 8 }}>{t('common.language')}</div><LangSwitch /></div>
        {canInstall && <div className="stack-sm"><p className="muted small">{t('common.installHint')}</p><Button variant="secondary" icon="download" onClick={install}>{t('common.install')}</Button></div>}
        <DemoNote />
        <Button variant="danger-outline" block icon="logout" onClick={() => setOut(true)}>{t('common.signOut')}</Button>
      </section>

      {adding && (
        <AddressSheet key={adding === 'new' ? 'new' : adding.id} open onClose={() => setAdding(null)} onlyNew initial={adding === 'new' ? undefined : adding} title={adding === 'new' ? t('c.profile.addAddress') : t('c.profile.editAddress')}
          onPick={async (a) => { await run(() => api.customer.saveAddress({ ...(adding === 'new' ? {} : { id: adding.id, isDefault: adding.isDefault }), label: a.label ?? 'Home', line1: a.line1, area: a.area, city: a.city, lat: a.lat, lon: a.lon, isDefault: adding === 'new' ? !me.addresses.length : adding.isDefault }), t('common.saved')); await reload(); }} />
      )}
      <ConfirmSheet open={!!del} title={t('c.profile.deleteAddr')} body={del ? `${del.label} · ${del.line1}` : ''} confirmLabel={t('common.delete')} danger onClose={() => setDel(null)} onConfirm={async () => { if (del) await run(() => api.customer.deleteAddress(del.id)); setDel(null); await reload(); }} />
      <ConfirmSheet open={out} title={t('c.profile.signOutTitle')} confirmLabel={t('common.signOut')} onClose={() => setOut(false)} onConfirm={async () => { await api.auth.logout('customer'); nav('/c/welcome', { replace: true }); }} />
    </div>
  );
}
