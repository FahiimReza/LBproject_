import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useI18n } from '../i18n';
import { useCategories } from '../lib/catalog';

export function Panel({ title, right, children, flush, scroll, id }: { title: string; right?: ReactNode; children: ReactNode; flush?: boolean; scroll?: boolean; id?: string }) {
  return (
    <section className="panel" aria-labelledby={id}>
      <header><b id={id}>{title}</b>{right && <span className="right">{right}</span>}</header>
      <div className={`body ${flush ? 'flush' : ''} ${scroll ? 'scroll' : ''}`}>{children}</div>
    </section>
  );
}

export function Metric({ label, value, alert }: { label: string; value: ReactNode; alert?: boolean }) {
  return <div className={`metric ${alert ? 'alert' : ''}`}><span>{label}</span><b>{value}</b></div>;
}

export function ReqLink({ id }: { id: string }) {
  return <Link className="id" to={`/o/requests/${id}`}>{id.toUpperCase()}</Link>;
}

export function useCatName() {
  const { name } = useI18n();
  const { byId } = useCategories();
  return (id: string) => { const c = byId.get(id); return c ? name(c) : id; };
}
