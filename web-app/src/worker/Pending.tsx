import { useNavigate } from 'react-router-dom';
import { api } from '../api';
import { useI18n } from '../i18n';
import { useAsync } from '../lib/hooks';
import { Button, ListSkeleton } from '../ui';

/** W2: pending approval (also shows rejected / suspended). */
export default function Pending() {
  const { t } = useI18n();
  const nav = useNavigate();
  const { data: p, reload } = useAsync(() => api.worker.profile(), [], { pollMs: 5000 });
  if (!p) return <ListSkeleton n={1} h={200} />;
  const rejected = p.status === 'REJECTED';
  const suspended = p.status === 'SUSPENDED';
  return (
    <div className="stack">
      <section className="card center stack">
        <div style={{ fontSize: '2.6rem' }} aria-hidden="true">{suspended ? '⛔' : rejected ? '📝' : '⏳'}</div>
        <h1>{suspended ? t('w.pending.suspended') : rejected ? t('w.pending.rejected') : t('w.pending.title')}</h1>
        <p className="muted">{suspended ? t('w.pending.suspendedSub') : rejected ? t('w.pending.rejectedSub', { reason: p.rejectionReason ?? '—' }) : t('w.pending.sub')}</p>
        {rejected ? <Button block onClick={() => nav('/w/onboarding')}>{t('w.pending.edit')}</Button> : !suspended && <Button block variant="secondary" icon="refresh" onClick={reload}>{t('w.pending.refresh')}</Button>}
        <Button block variant="ghost" icon="logout" onClick={async () => { await api.auth.logout('worker'); nav('/w/welcome', { replace: true }); }}>{t('common.signOut')}</Button>
      </section>
    </div>
  );
}
