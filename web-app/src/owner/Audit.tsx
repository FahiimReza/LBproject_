import { api } from '../api';
import { useI18n } from '../i18n';
import { fmtDateTime } from '../lib/format';
import { useAsync } from '../lib/hooks';
import { Empty, ErrorState, ListSkeleton } from '../ui';
import { Panel } from './bits';

/** O9: every owner action. */
export default function Audit() {
  const { t, actionLabel } = useI18n();
  const { data, error, reload } = useAsync(() => api.admin.audit(), []);
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!data) return <ListSkeleton n={5} h={44} />;
  return (
    <Panel id="au" title={`14 · ${t('o.a.title')}`} right={<span className="xs">{t('o.a.sub')}</span>} flush>
      {data.length === 0 ? <Empty glyph="🧾" title={t('o.a.empty')} /> : (
        <div className="tbl-wrap"><table className="tbl">
          <thead><tr><th>{t('o.a.col.when')}</th><th>{t('o.a.col.actor')}</th><th>{t('o.a.col.action')}</th><th>{t('o.a.col.target')}</th><th>{t('o.a.col.detail')}</th></tr></thead>
          <tbody>{data.map((a) => <tr key={a.id}><td className="mono muted" style={{ whiteSpace: 'nowrap' }}>{fmtDateTime(a.at)}</td><td>{a.actor}</td><td><span className="id">{actionLabel(a.action)}</span></td><td>{a.target.startsWith('req-') ? a.target.toUpperCase() : a.target}</td><td className="muted">{a.detail ?? '—'}</td></tr>)}</tbody>
        </table></div>
      )}
    </Panel>
  );
}
