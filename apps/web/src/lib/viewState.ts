import { useCallback, useState } from 'react';

/**
 * Per-screen UI state (filters, tabs, zoom) kept in memory for the life of the page, like the prototype's
 * S.ui — so coming back to a screen keeps its filters. Never written to browser storage.
 */
const store = new Map<string, unknown>();
export function useViewState<T extends object>(key: string, init: T): [T, (patch: Partial<T>) => void] {
  const [v, setV] = useState<T>(() => ({ ...init, ...((store.get(key) as Partial<T>) ?? {}) }));
  const set = useCallback(
    (patch: Partial<T>) =>
      setV((cur) => {
        const next = { ...cur, ...patch };
        store.set(key, next);
        return next;
      }),
    [key],
  );
  return [v, set];
}
/** Test hook: forget all remembered screen state. */
export const resetViewState = () => store.clear();
