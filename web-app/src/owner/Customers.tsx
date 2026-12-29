import { useState } from 'react';
import { api } from '../api';
import { useI18n } from '../i18n';
import { fmtDate, fmtDateTime } from '../lib/format';
import { formatPhone } from '../lib/phone';
import { useAsync } from '../lib/hooks';
import { Badge, Button, ErrorState, ListSkeleton, Sheet, StatusBadge, TextInput, useAction } from '../ui';
import { Panel, ReqLink, useCatName } from './bits';

/** O6: customer details, history, block. */
export default function Customers() {
  const { t, place } = useI18n();
  const run = useAction();
  const catName = useCatName();
  const { data, error, loading, reload } = useAsync(() => api.admin.customers(), []);
  const [sel, setSel] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const detail = useAsync(() => (sel ? api.admin.customer(sel) : Promise.resolve(null)), [sel]);
  const rows = (data ?? []).filter((c) => !q || `${c.fullName} ${c.phone}`.toLowerCase().includes(q.toLowerCase()));
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (loading && !data) return <ListSkeleton n={5} h={46} />;
  const d = detail.data;
  return (
    <Panel id="cs" title={`07 · ${t('o.c.title')}`} right={`${rows.length}`} flush>
      <div className="filters"><TextInput label={t('common.search')} placeholder={t('o.c.search')} value={q} onChange={(e) => setQ(e.target.value)} style={{ minWidth: 260 }} /></div>
      <div className="tbl-wrap"><table className="tbl">
        <thead><tr><th>{t('o.c.col.name')}</th><th>{t('o.c.col.phone')}</th><th>{t('o.c.col.email')}</th><th>{t('o.c.col.joined')}</th><th className="num">{t('o.c.col.requests')}</th><th>{t('o.c.col.state')}</th></tr></thead>
        <tbody>{rows.map((c) => (
          <tr key={c.id} className="click" tabIndex={0} onClick={() => setSel(c.id)} onKeyDown={(e) => e.key === 'Enter' && setSel(c.id)}>
            <td className="strong">{c.fullName}</td><td className="mono">{formatPhone(c.phone)}</td><td className="muted">{c.email ?? '—'}</td><td className="muted">{fmtDate(c.createdAt)}</td><td className="num">{c.requestCount}</td>
            <td>{c.blocked ? <Badge tone="danger">{t('o.c.blocked')}</Badge> : <Badge tone="ok">{t('o.c.ok')}</Badge>}</td>
          </tr>
        ))}</tbody>
      </table></div>
      <Sheet open={!!sel} onClose={() => setSel(null)} title={d?.fullName ?? '…'}
        footer={d && <div className="actions-row">{api.capabilities.customerBlocking && <Button variant={d.blocked ? 'primary' : 'danger-outline'} onClick={async () => { await run(() => api.admin.setCustomerBlocked(d.id, !d.blocked)); await detail.reload(); await reload(); }}>{d.blocked ? t('o.c.unblock') : t('o.c.block')}</Button>}<Button variant="secondary" onClick={() => setSel(null)}>{t('common.close')}</Button></div>}>
        {d && (
          <div className="stack">
            <dl className="kv"><dt>{t('o.c.col.phone')}</dt><dd className="mono">{formatPhone(d.phone)}</dd><dt>{t('o.c.col.email')}</dt><dd>{d.email ?? '—'}</dd><dt>{t('o.c.col.joined')}</dt><dd>{fmtDate(d.createdAt)}</dd></dl>
            <div className="stack-sm"><div className="strong small">{t('o.c.addresses')}</div>{d.addresses.map((a) => <div key={a.id} className="worker-pill" style={{ marginTop: 0 }}><span><span className="strong">{a.label}</span> · {a.line1}, {place(a.area)}</span></div>)}</div>
            <div className="stack-sm"><div className="strong small">{t('o.c.history')}</div>
              {d.requests.slice(0, 8).map((r) => <div key={r.id} className="worker-pill" style={{ marginTop: 0 }}><span><ReqLink id={r.id} /> · {catName(r.categoryId)} <span className="xs muted">{fmtDateTime(r.createdAt)}</span></span><StatusBadge status={r.status} /></div>)}
            </div>
          </div>
        )}
      </Sheet>
    </Panel>
  );
}
