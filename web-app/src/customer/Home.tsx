import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api';
import { useI18n } from '../i18n';
import { useCategories } from '../lib/catalog';
import { useAsync } from '../lib/hooks';
import { Button, Banner, ListSkeleton, Skeleton } from '../ui';
import { RequestCard, useMe } from './shared';

/** C3: search box + category grid + the active request, if any. */
export default function Home() {
  const { t, name, place } = useI18n();
  const nav = useNavigate();
  const { me, defaultAddress, loading: meLoading } = useMe();
  const { categories, loading } = useCategories();
  const reqs = useAsync(() => api.customer.requests(), []);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const active = (reqs.data ?? []).filter((r) => ['OPEN', 'ACCEPTED', 'IN_PROGRESS', 'COMPLETED'].includes(r.status));

  const go = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    setBusy(true);
    const { categoryId } = await api.catalog.suggest(text);
    setBusy(false);
    nav(categoryId ? `/c/new?cat=${categoryId}` : '/c/new', { state: { description: text.trim() } });
  };

  return (
    <div className="stack-lg">
      <div className="page-title" style={{ margin: '4px 0 0' }}>
        <h1>{me?.fullName ? t('c.home.hello', { name: me.fullName.split(' ')[0] }) : t('c.home.helloGeneric')}</h1>
        {defaultAddress && <p className="small">{place(defaultAddress.area)}, {place(defaultAddress.city)}</p>}
      </div>

      <form className="card" onSubmit={go} aria-labelledby="q">
        <label id="q" htmlFor="qi" className="strong" style={{ display: 'block', marginBottom: 8 }}>{t('c.home.search')}</label>
        <div className="search-row">
          <input id="qi" className="input" value={text} onChange={(e) => setText(e.target.value)} placeholder={t('c.home.searchPh')} enterKeyHint="search" />
          <Button type="submit" loading={busy} disabled={!text.trim()} aria-label={t('c.home.searchGo')}>{t('common.search')}</Button>
        </div>
      </form>

      {!meLoading && me && !me.addresses.length && <Banner tone="warn"><Link to="/c/profile">{t('c.home.noAddress')}</Link></Banner>}

      {active.length > 0 && (
        <section className="stack-sm">
          <h2>{t('c.home.active')}</h2>
          {active.slice(0, 2).map((r) => <RequestCard key={r.id} r={r} />)}
        </section>
      )}

      <section className="stack-sm">
        <h2>{t('c.home.popular')}</h2>
        {loading ? (
          <div className="cat-grid">{Array.from({ length: 9 }, (_, i) => <Skeleton key={i} h={96} r={14} />)}</div>
        ) : (
          <div className="cat-grid">
            {categories.map((c) => (
              <Link key={c.id} to={`/c/category/${c.id}`} className="cat-tile">
                <span className="emoji" aria-hidden="true">{c.icon}</span>
                {name(c)}
              </Link>
            ))}
          </div>
        )}
      </section>
      {reqs.loading && !reqs.data && <ListSkeleton n={1} h={80} />}
      <p className="xs muted center">{t('c.home.note')}</p>
    </div>
  );
}
