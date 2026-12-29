import { describe, expect, it } from 'vitest';
import { bn, en, translate, type Key } from './index';
import { areaBn } from '../lib/areas';
import { AREAS } from '../lib/areas';
import { SKILLS, skillBn } from '../lib/skills';

const enKeys = Object.keys(en) as Key[];
const bnKeys = Object.keys(bn);
const vars = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe('Bangla and English have the same text', () => {
  it('has no key missing from Bangla', () => {
    expect(enKeys.filter((k) => !(k in bn))).toEqual([]);
  });
  it('has no key in Bangla that English does not have', () => {
    expect(bnKeys.filter((k) => !(k in en))).toEqual([]);
  });
  it('has no empty Bangla text', () => {
    expect(enKeys.filter((k) => !bn[k].trim())).toEqual([]);
  });
  it('uses the same {placeholders} in both languages', () => {
    const bad = enKeys.filter((k) => JSON.stringify(vars(en[k])) !== JSON.stringify(vars(bn[k])));
    expect(bad).toEqual([]);
  });
  it('is really Bangla: every text with letters has at least one Bangla character, except names that are meant to stay Latin', () => {
    const latinOk = new Set(['app.name', 'c.title', 'common.langEn', 'common.langBn', 'o.brand']);
    const notBangla = enKeys.filter((k) => /[A-Za-z]{3,}/.test(en[k]) && !/[\u0980-\u09FF]/.test(bn[k]) && !latinOk.has(k));
    expect(notBangla).toEqual([]);
  });
  it('has Bangla for every area and every suggested skill', () => {
    expect(AREAS.filter((a) => areaBn(a.name) === a.name).map((a) => a.name)).toEqual([]);
    expect(Object.values(SKILLS).flat().filter((s) => skillBn(s) === s)).toEqual([]);
  });
});

describe('translate()', () => {
  it('uses the language asked for and fills in {placeholders}', () => {
    expect(translate('en', 'common.km', { n: 10 })).toBe('10 km');
    expect(translate('bn', 'common.km', { n: 10 })).toBe('10 কিমি');
  });
  it('picks the _one text when n is 1', () => {
    expect(translate('en', 'c.cat.within', { n: 1, km: 10 })).toBe('1 worker within 10 km');
    expect(translate('en', 'c.cat.within', { n: 3, km: 10 })).toBe('3 workers within 10 km');
  });
});
