import { NavLink, useNavigate } from 'react-router-dom';
import type { ReactNode } from 'react';
import { useI18n, type Key } from '../i18n';
import { useOnline } from '../lib/hooks';
import { Icon, type IconName } from './Icon';

export interface Tab { to: string; icon: IconName; label: Key; count?: number }

/** Header + bottom tabs for the customer and worker apps. Mirrors the original PWAs: teal bar, role pills. */
export function MobileShell({ title, back, tabs, others, children, right }: { title: string; back?: string | boolean; tabs?: Tab[]; others: { href: string; label: Key }[]; children: ReactNode; right?: ReactNode }) {
  const { t } = useI18n();
  const nav = useNavigate();
  const online = useOnline();
  return (
    <>
      <header className="app-header">
        <h1>
          {back && (
            <button className="back" aria-label={t('common.back')} onClick={() => (typeof back === 'string' ? nav(back) : nav(-1))}>
              <Icon name="chevL" size={20} />
            </button>
          )}
          <span className="truncate">{title}</span>
        </h1>
        <nav aria-label={t('common.language')}>
          {right}
          {others.map((o) => <a key={o.href} className="pill-link" href={o.href}>{t(o.label)}</a>)}
        </nav>
      </header>
      {!online && <div className="offline-bar" role="status">{t('common.offline')}</div>}
      <main className="app-main">{children}</main>
      {tabs && (
        <nav className="tabbar" aria-label={t('common.mainNav')}>
          <ul>
            {tabs.map((tab) => (
              <li key={tab.to}>
                <NavLink to={tab.to}>
                  <Icon name={tab.icon} size={22} />
                  {t(tab.label)}
                  {!!tab.count && <span className="count" aria-label={`${tab.count}`}>{tab.count}</span>}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
      )}
    </>
  );
}
