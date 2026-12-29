import { translate, type Key } from '../i18n';
import type { EventMsg } from '../api/types';

/** Build a feed line. `key` is an `ev.*` key; `vars` fill its {placeholders}; the category and area are looked up in the viewer's language. */
export function msg(key: Key, vars?: EventMsg['vars'], extra?: Pick<EventMsg, 'categoryEn' | 'categoryBn' | 'area'>): EventMsg {
  return { key, vars, ...extra };
}

/** The same line in English: what a log or an old browser tab shows. */
export function msgEnglish(m: EventMsg): string {
  return translate('en', m.key as Key, { ...m.vars, category: (m.categoryEn ?? '').toLowerCase(), area: m.area ?? '' }).replace(/\s+/g, ' ').trim();
}
