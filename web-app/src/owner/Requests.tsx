import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, type AdminRequestFilter, type RequestStatus } from '../api';
import { useI18n, type Key } from '../i18n';
import { useCategories } from '../lib/catalog';
import { fmtDateTime } from '../lib/format';
import { useAsync } from '../lib/hooks';
import { Button, Empty, ErrorState, ListSkeleton, SelectInput, StatusBadge, TextInput, useAction } from '../ui';
import { Panel, ReqLink, useCatName } from './bits';

const STATUSES: RequestStatus[] = ['OPEN', 'ACCEPTED', 'IN_PROGRESS', 'COMPLETED', 'CLOSED', 'UNMATCHED', 'EXPIRED', 'CANCELLED', 'DISPUTED'];

/** O3: filters, search, CSV export. */
export default function Requests() {
  const { t, name, place } = useI18n();
  const nav = useNavigate();
  const run = useAction();
  const catName = useCatName();
  const { categories } = useCategories();
  const [f, setF] = useState<AdminRequestFilter>({ status: '', categoryId: '', from: '', to: '', q: '' });
  const { data, error, loading, reload } = useAsync(() => api.admin.requests(f), [JSON.stringify(f)]);
  const set = (x: Partial<AdminRequestFilter>) => setF({ ...f, ...x });

  const exportCsv = async () => {
    const csv = await run(() => api.admin.exportCsv(f));
    if (!csv) return;
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    const a = document.createElement('a');
    a.href = url; a.download = `requests-${new Date().toISOString().slice(0, 10)}.csv`; a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <Panel id="rq" title={`03 · ${t('o.req.title')}`} right={data ? t('o.req.count', { n: data.length }) : ''} flush>
      <div className="filters">
        <TextInput label={t('common.search')} placeholder={t('o.req.search')} value={f.q} onChange={(e) => set({ q: e.target.value })} style={{ minWidth: 230 }} />
        <SelectInput label={t('o.req.status')} value={f.status} onChange={(e) => set({ status: e.target.value as RequestStatus })}>
          <option value="">{t('common.all')}</option>
          {STATUSES.map((s) => <option key={s} value={s}>{t(`status.${s}` as Key)}</option>)}
        </SelectInput>
        <SelectInput label={t('o.req.category')} value={f.categoryId} onChange={(e) => set({ categoryId: e.target.value })}>
          <option value="">{t('common.all')}</option>
          {categories.map((c) => <option key={c.id} value={c.id}>{name(c)}</option>)}
        </SelectInput>
        <TextInput label={t('o.req.from')} type="date" value={f.from} onChange={(e) => set({ from: e.target.value })} />
        <TextInput label={t('o.req.to')} type="date" value={f.to} onChange={(e) => set({ to: e.target.value })} />
        <Button variant="secondary" icon="download" onClick={exportCsv}>{t('o.req.export')}</Button>
      </div>
      {error ? <div style={{ padding: 14 }}><ErrorState error={error} onRetry={reload} /></div> : loading && !data ? <div style={{ padding: 14 }}><ListSkeleton n={6} h={40} /></div> : !data?.length ? <Empty glyph="🗂️" title={t('o.req.empty')} /> : (
        <div className="tbl-wrap">
          <table className="tbl">
            <thead><tr>{(['id', 'created', 'category', 'customer', 'area', 'when', 'radius', 'notified', 'status', 'worker'] as const).map((k) => <th key={k} className={k === 'radius' || k === 'notified' ? 'num' : ''}>{t(`o.req.col.${k}` as Key)}</th>)}</tr></thead>
            <tbody>
              {data.map((r) => (
                <tr key={r.id} className="click" tabIndex={0} onClick={() => nav(`/o/requests/${r.id}`)} onKeyDown={(e) => e.key === 'Enter' && nav(`/o/requests/${r.id}`)}>
                  <td onClick={(e) => e.stopPropagation()}><ReqLink id={r.id} /></td>
                  <td className="muted" style={{ whiteSpace: 'nowrap' }}>{fmtDateTime(r.createdAt)}</td>
                  <td>{catName(r.categoryId)}</td>
                  <td>{r.customerName}</td>
                  <td>{place(r.area)}</td>
                  <td>{t(`urgency.short.${r.urgency}`)}</td>
                  <td className="num">{t('common.km', { n: r.radiusKm })}</td>
                  <td className="num">{r.notified}</td>
                  <td><StatusBadge status={r.status} /></td>
                  <td>{r.workerName ?? <span className="faint">—</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}
