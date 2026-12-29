import { useMemo } from 'react';
import { api, type Category } from '../api';
import { useAsync } from './hooks';

/** Categories with both names; the UI picks the language via useI18n().name(). */
export function useCategories() {
  const { data, loading, error, reload } = useAsync(() => api.catalog.categories(), []);
  const byId = useMemo(() => new Map((data ?? []).map((c) => [c.id, c] as const)), [data]);
  return { categories: data ?? ([] as Category[]), byId, loading, error, reload };
}
