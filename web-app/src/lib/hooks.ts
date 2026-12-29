import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api';

/** Fetch on mount / when deps change, and again whenever the API says something changed (SSE/push stand-in). */
export function useAsync<T>(fn: () => Promise<T>, deps: unknown[], opts: { live?: boolean; pollMs?: number } = {}) {
  const { live = true, pollMs } = opts;
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(true);
  const fnRef = useRef(fn);
  fnRef.current = fn;
  const seq = useRef(0);

  const load = useCallback(async (silent = false) => {
    const n = ++seq.current;
    if (!silent) setLoading(true);
    try {
      const v = await fnRef.current();
      if (n === seq.current) { setData(v); setError(null); }
    } catch (e) {
      if (n === seq.current) setError(e);
    } finally {
      if (n === seq.current) setLoading(false);
    }
  }, []);

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { void load(); }, deps);
  useEffect(() => (live ? api.subscribe(() => void load(true)) : undefined), [live, load]);
  useEffect(() => {
    if (!pollMs) return;
    const id = setInterval(() => void load(true), pollMs);
    return () => clearInterval(id);
  }, [pollMs, load]);

  return { data, error, loading, reload: () => load(false), setData };
}

export function useNow(intervalMs = 1000): number {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}

export function useOnline(): boolean {
  const [on, setOn] = useState(navigator.onLine);
  useEffect(() => {
    const a = () => setOn(true);
    const b = () => setOn(false);
    window.addEventListener('online', a);
    window.addEventListener('offline', b);
    return () => { window.removeEventListener('online', a); window.removeEventListener('offline', b); };
  }, []);
  return on;
}

interface BIPEvent extends Event { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> }
let deferred: BIPEvent | null = null;
const subs = new Set<() => void>();
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferred = e as BIPEvent; subs.forEach((s) => s()); });
  window.addEventListener('appinstalled', () => { deferred = null; subs.forEach((s) => s()); });
}
export function useInstall() {
  const [, force] = useState(0);
  useEffect(() => { const s = () => force((n) => n + 1); subs.add(s); return () => void subs.delete(s); }, []);
  return {
    canInstall: !!deferred,
    install: async () => { if (deferred) { await deferred.prompt(); deferred = null; force((n) => n + 1); } },
  };
}
