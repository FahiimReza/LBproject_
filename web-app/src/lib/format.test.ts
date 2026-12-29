import { afterEach, describe, expect, it } from 'vitest';
import { fmtDateTime, fmtTime, periodBn, setFormatLang, timeAgo } from './format';
import { translate } from '../i18n';

afterEach(() => setFormatLang('bn'));

describe('dates follow the language', () => {
  const at = new Date(2026, 11, 28, 13, 22).toISOString();
  it('puts the part of the day before the time in Bangla and keeps Latin digits', () => {
    setFormatLang('bn');
    expect(fmtTime(at)).toBe('দুপুর 1:22');
    expect(fmtDateTime(at)).toMatch(/^28 ডিসেম্বর|^28 ডিসে/);
    expect(fmtDateTime(at)).toContain('দুপুর 1:22');
    expect(fmtDateTime(at)).not.toMatch(/[AP]M/);
  });
  it('keeps the usual English format in English', () => {
    setFormatLang('en');
    expect(fmtTime(at)).toMatch(/1:22\s?pm/i);
  });
  it('names the part of the day', () => {
    expect([5, 9, 13, 16, 19, 22, 2].map(periodBn)).toEqual(['ভোর', 'সকাল', 'দুপুর', 'বিকেল', 'সন্ধ্যা', 'রাত', 'রাত']);
  });
});

describe('timeAgo', () => {
  const now = Date.parse('2026-12-28T12:00:00Z');
  const t = (lang: 'en' | 'bn') => (k: Parameters<typeof translate>[1], v?: { n: number }) => translate(lang, k, v);
  it('speaks both languages', () => {
    expect(timeAgo('2026-12-28T11:55:00Z', t('en'), now)).toBe('5 min ago');
    expect(timeAgo('2026-12-28T11:55:00Z', t('bn'), now)).toBe('5 মিনিট আগে');
    expect(timeAgo('2026-12-28T11:59:50Z', t('bn'), now)).toBe('এইমাত্র');
    expect(timeAgo('2026-12-28T08:00:00Z', t('bn'), now)).toBe('4 ঘণ্টা আগে');
  });
});
