import type { Lang } from '../i18n';

/**
 * Dates follow the language. Bangla uses Bangla month and weekday names but keeps Latin digits (`-u-nu-latn`), like the phone numbers,
 * prices and distances everywhere else in the app, so a number never changes script halfway through a line.
 */
let lang: Lang = 'bn';
export function setFormatLang(l: Lang) { lang = l; }
const loc = () => (lang === 'bn' ? 'bn-BD-u-nu-latn' : 'en-GB');
/** Bangla says the part of the day before the time: "সকাল 10:30", "বিকেল 4:05". */
export function periodBn(hour: number): string {
  if (hour >= 4 && hour < 6) return 'ভোর';
  if (hour >= 6 && hour < 12) return 'সকাল';
  if (hour >= 12 && hour < 15) return 'দুপুর';
  if (hour >= 15 && hour < 18) return 'বিকেল';
  if (hour >= 18 && hour < 20) return 'সন্ধ্যা';
  return 'রাত';
}
const fmt = (o: Intl.DateTimeFormatOptions) => (iso: string) => {
  const d = new Date(iso);
  const f = new Intl.DateTimeFormat(loc(), o);
  if (lang !== 'bn' || !o.hour) return f.format(d);
  const parts = f.formatToParts(d);
  const out: string[] = [];
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i]!;
    if (p.type === 'dayPeriod') continue;
    if (p.type === 'literal' && parts[i + 1]?.type === 'dayPeriod') continue; // the space before AM/PM
    if (p.type === 'hour') out.push(`${periodBn(d.getHours())} `);
    out.push(p.value);
  }
  return out.join('');
};

export const fmtDateTime = fmt({ day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true });
export const fmtDate = fmt({ day: 'numeric', month: 'short' });
export const fmtTime = fmt({ hour: 'numeric', minute: '2-digit', hour12: true });
export const fmtLong = fmt({ weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true });

/** "5 min ago" in the current language. `t` is useI18n().t. */
export function timeAgo(iso: string, t: (key: 'common.justNow' | 'common.minAgo' | 'common.hourAgo' | 'common.dayAgo', vars?: { n: number }) => string, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - Date.parse(iso)) / 1000));
  if (s < 45) return t('common.justNow');
  const m = Math.round(s / 60);
  if (m < 60) return t('common.minAgo', { n: m });
  const h = Math.round(m / 60);
  if (h < 24) return t('common.hourAgo', { n: h });
  return t('common.dayAgo', { n: Math.round(h / 24) });
}

export function mmss(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

export const initials = (name: string) =>
  name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]!.toUpperCase()).join('') || '?';

/** Local yyyy-mm-dd for <input type="date">. */
export const toDateInput = (dt: Date) => `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;

/** Downscale a picked image to a small JPEG data URL so it fits in localStorage / a request body. */
export function fileToThumb(file: File, max = 640, quality = 0.7): Promise<string> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * k);
      c.height = Math.round(img.height * k);
      c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL('image/jpeg', quality));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('image')); };
    img.src = url;
  });
}
