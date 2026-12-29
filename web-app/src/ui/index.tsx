import { createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import { useI18n, type Key } from '../i18n';
import type { DispatchStatus, RequestStatus } from '../api/types';
import { initials, mmss } from '../lib/format';
import { useNow } from '../lib/hooks';
import { Icon, type IconName } from './Icon';

export { Icon };
export type { IconName };

// ---------------------------------------------------------------- buttons
interface BtnProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger' | 'danger-outline';
  size?: 'sm' | 'md' | 'lg';
  block?: boolean;
  loading?: boolean;
  icon?: IconName;
}
export function Button({ variant = 'primary', size = 'md', block, loading, icon, className = '', children, disabled, type = 'button', ...rest }: BtnProps) {
  const cls = ['btn', variant === 'primary' ? '' : variant, size === 'md' ? '' : size, block ? 'block' : '', loading ? 'is-loading' : '', className].filter(Boolean).join(' ');
  return (
    <button type={type} className={cls} disabled={disabled || loading} aria-busy={loading || undefined} {...rest}>
      {loading ? <span className="spin" aria-hidden="true" /> : icon ? <Icon name={icon} size={18} /> : null}
      {children}
    </button>
  );
}

export function LinkButton({ href, children, variant = 'primary', size = 'md', block, icon, ...rest }: { href: string; children: ReactNode; variant?: BtnProps['variant']; size?: BtnProps['size']; block?: boolean; icon?: IconName } & React.AnchorHTMLAttributes<HTMLAnchorElement>) {
  const cls = ['btn', variant === 'primary' ? '' : variant, size === 'md' ? '' : size, block ? 'block' : ''].filter(Boolean).join(' ');
  return (
    <a className={cls} href={href} {...rest}>
      {icon && <Icon name={icon} size={18} />}
      {children}
    </a>
  );
}

// ---------------------------------------------------------------- form fields
interface FieldProps { label: ReactNode; hint?: ReactNode; error?: ReactNode; optional?: boolean; children: (id: string, describedBy: string | undefined) => ReactNode }
export function Field({ label, hint, error, optional, children }: FieldProps) {
  const id = useId();
  const { t } = useI18n();
  const d = error ? `${id}-e` : hint ? `${id}-h` : undefined;
  return (
    <div className="field">
      <label className="label" htmlFor={id}>
        {label}
        {optional && <span className="faint" style={{ fontWeight: 400 }}> · {t('common.optional')}</span>}
      </label>
      {children(id, d)}
      {error ? <div className="err" id={`${id}-e`} role="alert">{error}</div> : hint ? <div className="hint" id={`${id}-h`}>{hint}</div> : null}
    </div>
  );
}

type FieldExtras = { label: ReactNode; hint?: ReactNode; error?: ReactNode; optional?: boolean };
export function TextInput({ label, hint, error, optional, className = '', ...rest }: FieldExtras & InputHTMLAttributes<HTMLInputElement>) {
  return <Field label={label} hint={hint} error={error} optional={optional}>{(id, d) => <input id={id} aria-describedby={d} aria-invalid={!!error || undefined} className={`input ${error ? 'invalid' : ''} ${className}`} {...rest} />}</Field>;
}
export function TextArea({ label, hint, error, optional, className = '', ...rest }: FieldExtras & TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <Field label={label} hint={hint} error={error} optional={optional}>{(id, d) => <textarea id={id} aria-describedby={d} aria-invalid={!!error || undefined} className={`textarea ${error ? 'invalid' : ''} ${className}`} {...rest} />}</Field>;
}
export function SelectInput({ label, hint, error, optional, children, ...rest }: FieldExtras & SelectHTMLAttributes<HTMLSelectElement>) {
  return <Field label={label} hint={hint} error={error} optional={optional}>{(id, d) => <select id={id} aria-describedby={d} aria-invalid={!!error || undefined} className={`select ${error ? 'invalid' : ''}`} {...rest}>{children}</select>}</Field>;
}

export function Check({ checked, onChange, children }: { checked: boolean; onChange: (v: boolean) => void; children: ReactNode }) {
  return (
    <label className="check">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>{children}</span>
    </label>
  );
}

export function Segmented<T extends string>({ value, onChange, options, label }: { value: T; onChange: (v: T) => void; options: { value: T; label: ReactNode }[]; label: string }) {
  return (
    <div className="seg" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" aria-pressed={value === o.value} onClick={() => onChange(o.value)}>{o.label}</button>
      ))}
    </div>
  );
}

export function Chip({ on, onClick, children, size, icon }: { on?: boolean; onClick?: () => void; children: ReactNode; size?: 'sm'; icon?: ReactNode }) {
  return (
    <button type="button" className={`chip ${size ?? ''}`} aria-pressed={on} onClick={onClick}>
      {icon}
      {children}
    </button>
  );
}

// ---------------------------------------------------------------- display bits
const TONE: Record<RequestStatus, string> = { OPEN: 'info', ACCEPTED: 'ok', IN_PROGRESS: 'ok', COMPLETED: 'warn', CLOSED: '', UNMATCHED: 'warn', EXPIRED: 'warn', CANCELLED: '', DISPUTED: 'danger' };
export function StatusBadge({ status }: { status: RequestStatus }) {
  const { t } = useI18n();
  return <span className={`badge ${TONE[status]}`}>{t(`status.${status}` as Key)}</span>;
}
const DTONE: Record<DispatchStatus, string> = { NOTIFIED: 'info', VIEWED: 'info', ACCEPTED: 'ok', DECLINED: '', EXPIRED: '', LOST: 'warn', CANCELLED: '' };
export function DispatchBadge({ status }: { status: DispatchStatus }) {
  const { t } = useI18n();
  return <span className={`badge ${DTONE[status]}`}>{t(`dispatch.${status}` as Key)}</span>;
}
export function Badge({ tone = '', children, plain }: { tone?: '' | 'info' | 'ok' | 'warn' | 'danger'; children: ReactNode; plain?: boolean }) {
  return <span className={`badge ${tone} ${plain ? 'plain' : ''}`}>{children}</span>;
}

export function Stars({ value, count }: { value: number; count?: number }) {
  const { t } = useI18n();
  return (
    <span className="stars" role="img" aria-label={t('common.starsOf5', { n: value.toFixed(1) })}>
      {[1, 2, 3, 4, 5].map((i) => <Icon key={i} name="star" style={{ opacity: value >= i - 0.25 ? 1 : value >= i - 0.75 ? 0.55 : 0.2 }} />)}
      <span style={{ color: 'var(--ink)', fontWeight: 700, fontSize: '0.85rem', marginLeft: 6 }}>{value > 0 ? value.toFixed(1) : '–'}</span>
      {count !== undefined && <span className="muted xs" style={{ marginLeft: 4 }}>({count})</span>}
    </span>
  );
}
export function StarInput({ value, onChange, label }: { value: number; onChange: (v: number) => void; label: string }) {
  return (
    <div className="stars star-input" role="radiogroup" aria-label={label}>
      {[1, 2, 3, 4, 5].map((i) => (
        <button key={i} type="button" role="radio" aria-checked={value === i} aria-label={`${i}`} className={value >= i ? 'on' : ''} onClick={() => onChange(i)}>
          <Icon name="star" size={38} />
        </button>
      ))}
    </div>
  );
}

export function Avatar({ name, src, size }: { name: string; src?: string; size?: 'sm' | 'lg' }) {
  return <span className={`avatar ${size ?? ''}`}>{src ? <img src={src} alt="" /> : initials(name)}</span>;
}

export function Banner({ tone = 'info', icon, children }: { tone?: 'info' | 'warn' | 'danger' | 'ok'; icon?: IconName; children: ReactNode }) {
  return (
    <div className={`banner ${tone === 'info' ? '' : tone}`} role={tone === 'danger' ? 'alert' : undefined}>
      <Icon name={icon ?? (tone === 'ok' ? 'check' : tone === 'info' ? 'info' : 'alert')} size={18} />
      <div>{children}</div>
    </div>
  );
}

export function Empty({ glyph, title, children, action }: { glyph?: string; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="empty">
      {glyph && <div className="glyph" aria-hidden="true">{glyph}</div>}
      <h3>{title}</h3>
      {children && <p className="small">{children}</p>}
      {action && <div style={{ marginTop: 14 }}>{action}</div>}
    </div>
  );
}

export function Skeleton({ h = 20, w = '100%', r }: { h?: number; w?: number | string; r?: number }) {
  return <div className="skeleton" style={{ height: h, width: w, borderRadius: r }} aria-hidden="true" />;
}
export function ListSkeleton({ n = 3, h = 96 }: { n?: number; h?: number }) {
  const { t } = useI18n();
  return <div className="list" role="status" aria-label={t('common.loading')}>{Array.from({ length: n }, (_, i) => <Skeleton key={i} h={h} r={16} />)}</div>;
}
export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const { t, err } = useI18n();
  return (
    <div className="card danger stack-sm" role="alert">
      <div className="strong">{err(error)}</div>
      {onRetry && <Button size="sm" variant="secondary" icon="refresh" onClick={onRetry}>{t('common.retry')}</Button>}
    </div>
  );
}

export function Countdown({ to, onDone, label }: { to: string; onDone?: () => void; label?: string }) {
  const now = useNow(1000);
  const left = Date.parse(to) - now;
  const fired = useRef(false);
  useEffect(() => { if (left <= 0 && !fired.current) { fired.current = true; onDone?.(); } if (left > 0) fired.current = false; }, [left, onDone]);
  return <span className="mono" aria-label={label}>{mmss(left)}</span>;
}

export function Timeline({ items }: { items: { id: string; when: string; node: ReactNode }[] }) {
  return (
    <ol className="timeline">
      {items.map((i) => (
        <li key={i.id}>
          <div>{i.node}</div>
          <div className="when">{i.when}</div>
        </li>
      ))}
    </ol>
  );
}

// ---------------------------------------------------------------- sheet
export function Sheet({ open, onClose, title, children, footer }: { open: boolean; onClose: () => void; title: string; children: ReactNode; footer?: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const id = useId();
  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    ref.current?.focus();
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', k);
    return () => { document.removeEventListener('keydown', k); prev?.focus?.(); };
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="sheet" role="dialog" aria-modal="true" aria-labelledby={id} tabIndex={-1} ref={ref}>
        <div className="grab" />
        <h2 id={id} style={{ marginBottom: 12 }}>{title}</h2>
        <div className="stack">{children}</div>
        {footer && <div className="col" style={{ marginTop: 18 }}>{footer}</div>}
      </div>
    </div>
  );
}

export function ConfirmSheet({ open, title, body, confirmLabel, danger, onConfirm, onClose, children }: { open: boolean; title: string; body?: ReactNode; confirmLabel: string; danger?: boolean; onConfirm: () => Promise<void> | void; onClose: () => void; children?: ReactNode }) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  return (
    <Sheet open={open} onClose={onClose} title={title}
      footer={<>
        <Button block variant={danger ? 'danger' : 'primary'} loading={busy} onClick={async () => { setBusy(true); try { await onConfirm(); } finally { setBusy(false); } }}>{confirmLabel}</Button>
        <Button block variant="secondary" onClick={onClose}>{t('common.cancel')}</Button>
      </>}>
      {body && <p className="muted">{body}</p>}
      {children}
    </Sheet>
  );
}

// ---------------------------------------------------------------- toast
interface ToastItem { id: number; text: string; tone: '' | 'err' | 'ok' }
const ToastCtx = createContext<(text: string, tone?: ToastItem['tone']) => void>(() => {});
export const useToast = () => useContext(ToastCtx);
export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const push = useCallback((text: string, tone: ToastItem['tone'] = '') => {
    const id = Date.now() + Math.random();
    setItems((s) => [...s.slice(-2), { id, text, tone }]);
    setTimeout(() => setItems((s) => s.filter((x) => x.id !== id)), 4200);
  }, []);
  const v = useMemo(() => push, [push]);
  return (
    <ToastCtx.Provider value={v}>
      {children}
      <div className="toasts" aria-live="polite" role="status">
        {items.map((i) => <div key={i.id} className={`toast ${i.tone}`}>{i.text}</div>)}
      </div>
    </ToastCtx.Provider>
  );
}

/** Run an async action, show a friendly toast on failure. */
export function useAction() {
  const toast = useToast();
  const { err } = useI18n();
  return useCallback(async <T,>(fn: () => Promise<T>, okMsg?: string): Promise<T | undefined> => {
    try {
      const v = await fn();
      if (okMsg) toast(okMsg, 'ok');
      return v;
    } catch (e) {
      toast(err(e), 'err');
      return undefined;
    }
  }, [toast, err]);
}

/** The language switch. Bangla is the default; the choice is remembered (see i18n). Used on every app's sign-in and profile screens. */
export function LangSwitch() {
  const { lang, setLang, t } = useI18n();
  return (
    <div className="chips" role="group" aria-label={t('common.langSwitch')}>
      <Chip on={lang === 'bn'} onClick={() => setLang('bn')}>{t('common.langBn')}</Chip>
      <Chip on={lang === 'en'} onClick={() => setLang('en')}>{t('common.langEn')}</Chip>
    </div>
  );
}
