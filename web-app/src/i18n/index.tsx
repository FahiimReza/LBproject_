import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { ApiError, type EventMsg } from '../api/types';
import { common } from './en/common';
import { customer } from './en/customer';
import { worker } from './en/worker';
import { owner } from './en/owner';
import { common_bn } from './bn/common';
import { customer_bn } from './bn/customer';
import { worker_bn } from './bn/worker';
import { owner_bn } from './bn/owner';
import { areaBn } from '../lib/areas';
import { skillBn } from '../lib/skills';
import { setFormatLang } from '../lib/format';

/**
 * All user-visible text goes through t(). English (./en) is the source of the keys; Bangla (./bn) must have every one of them
 * (the type below and i18n.test.ts both enforce it). Bangla is the default language; the choice is remembered in localStorage.
 */
export const en = { ...common, ...customer, ...worker, ...owner };
export type Key = keyof typeof en;
export type Lang = 'en' | 'bn';
type Vars = Record<string, string | number>;

export const bn: Record<Key, string> = { ...common_bn, ...customer_bn, ...worker_bn, ...owner_bn };
export const LANG_KEY = 'lb.lang';
export const DEFAULT_LANG: Lang = 'bn';

export function storedLang(): Lang {
  try {
    const v = localStorage.getItem(LANG_KEY);
    return v === 'en' || v === 'bn' ? v : DEFAULT_LANG;
  } catch {
    return DEFAULT_LANG;
  }
}

function format(s: string, vars?: Vars): string {
  return vars ? s.replace(/\{(\w+)\}/g, (_, k: string) => String(vars[k] ?? `{${k}}`)) : s;
}

export function translate(lang: Lang, key: Key, vars?: Vars): string {
  const dict: Partial<Record<Key, string>> = lang === 'bn' ? bn : en;
  const one = `${key}_one` as Key;
  const k = vars?.n === 1 && one in en ? one : key;
  return format(dict[k] ?? en[k] ?? key, vars);
}

interface Ctx {
  lang: Lang;
  setLang: (l: Lang) => void;
  t: (key: Key, vars?: Vars) => string;
  /** Pick the right-language name of a catalogue item (categories come from the API with both names). */
  name: (c: { nameEn: string; nameBn: string }) => string;
  /** Turn an ApiError (or anything) into a friendly sentence. */
  err: (e: unknown) => string;
  /** A place name (an area of Dhaka) in the current language; unknown names are shown as they are. */
  place: (name: string | undefined | null) => string;
  /** A skill chip label in the current language; skills the worker typed themselves are shown as typed. */
  skill: (name: string) => string;
  /** The distance band the API sends ("2-5 km") in the current language. */
  band: (b: string) => string;
  /** A spoken language the worker ticked (stored as 'Bangla' | 'English' | 'Hindi/Urdu'). */
  spoken: (l: string) => string;
  /** A feed line (EventMsg) in the current language. */
  ev: (m: EventMsg) => string;
  /** An audit-log action code (CUSTOMER_BLOCKED) as a label; codes without one are shown as they are. */
  actionLabel: (code: string) => string;
}
const I18n = createContext<Ctx | null>(null);

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(storedLang);
  setFormatLang(lang);
  const setLang = useCallback((l: Lang) => {
    setLangState(l);
    try { localStorage.setItem(LANG_KEY, l); } catch { /* private mode: the choice lasts until the tab closes */ }
  }, []);
  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);
  const value = useMemo<Ctx>(() => {
    const t = (key: Key, vars?: Vars) => translate(lang, key, vars);
    return {
      lang, setLang, t,
      name: (c) => (lang === 'bn' && c.nameBn ? c.nameBn : c.nameEn),
      place: (n) => (n ? (lang === 'bn' ? areaBn(n) : n) : ""),
      skill: (n) => (lang === 'bn' ? skillBn(n) : n),
      actionLabel: (code) => { const k = `o.act.${code}` as Key; return k in en ? t(k) : code; },
      ev: (m) => {
        const category = lang === 'bn' ? (m.categoryBn || m.categoryEn || '') : (m.categoryEn ?? '').toLowerCase();
        return t(m.key as Key, { ...m.vars, category, area: lang === 'bn' ? areaBn(m.area ?? '') : (m.area ?? '') });
      },
      spoken: (l) => { const k = `common.lang.${l}` as Key; return k in en ? t(k) : l; },
      band: (b) => (lang === 'bn' ? b.replace(/\s*km$/i, ' কিমি') : b),
      err: (e) => {
        if (e instanceof ApiError) {
          const k = (`err.${e.code}`) as Key;
          if (k in en) return t(k);
          const a = (`auth.${e.code}`) as Key;
          if (a in en) return t(a);
        }
        if (e instanceof TypeError) return t('err.NETWORK'); // fetch() rejects with a TypeError when the network is down
        return t('common.error');
      },
    };
  }, [lang, setLang]);
  return <I18n.Provider value={value}>{children}</I18n.Provider>;
}

export function useI18n(): Ctx {
  const c = useContext(I18n);
  if (!c) throw new Error('I18nProvider missing');
  return c;
}
