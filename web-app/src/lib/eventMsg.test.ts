import { describe, expect, it } from 'vitest';
import { translate, type Key } from '../i18n';
import { msg, msgEnglish } from './eventMsg';

const draw = (lang: 'en' | 'bn', m: { key: string; vars?: Record<string, string | number>; categoryEn?: string; categoryBn?: string; area?: string }) =>
  translate(lang, m.key as Key, { ...m.vars, category: lang === 'bn' ? (m.categoryBn ?? m.categoryEn ?? '') : (m.categoryEn ?? '').toLowerCase(), area: m.area ?? '' });

describe('owner feed lines', () => {
  const cat = { categoryEn: 'Plumber', categoryBn: 'প্লাম্বার', area: 'Gulshan 2' };
  const lines = [
    msg('ev.createdFrom', { name: 'Nusrat' }, cat), msg('ev.created', undefined, cat), msg('ev.acceptedIn', { name: 'Rahim' }, cat), msg('ev.acceptedAnon', undefined, cat),
    msg('ev.noWorker', undefined, cat), msg('ev.expiring', undefined, cat), msg('ev.expiredReq', undefined, cat), msg('ev.cancelledReq', undefined, cat),
    msg('ev.completedBy', { name: 'Rahim' }, cat), msg('ev.completedAnon', undefined, cat), msg('ev.waitingApproval', { name: 'Rahim' }), msg('ev.workerWaiting'),
  ];
  it.each(lines.map((m) => [m.key, m] as const))('%s reads in both languages with nothing left unfilled', (_key, m) => {
    for (const lang of ['en', 'bn'] as const) expect(draw(lang, m)).not.toMatch(/[{}]/);
    expect(msgEnglish(m)).not.toMatch(/[{}]/);
    expect(draw('bn', m)).toMatch(/[\u0980-\u09FF]/);
  });
  it('keeps the old English wording', () => {
    expect(msgEnglish(msg('ev.createdFrom', { name: 'Nusrat' }, cat))).toBe('New plumber request in Gulshan 2 from Nusrat');
    expect(msgEnglish(msg('ev.acceptedIn', { name: 'Rahim' }, cat))).toBe('Rahim accepted plumber in Gulshan 2');
    expect(msgEnglish(msg('ev.acceptedAnon', undefined, cat))).toBe('A worker accepted plumber in Gulshan 2');
  });
  it('picks the singular for one worker', () => {
    expect(msgEnglish(msg('ev.widened', { km: 15, n: 1 }))).toBe('Radius widened to 15 km, 1 more worker notified');
    expect(msgEnglish(msg('ev.widened', { km: 15, n: 3 }))).toBe('Radius widened to 15 km, 3 more workers notified');
  });
});
