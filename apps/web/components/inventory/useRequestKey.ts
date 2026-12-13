import { useCallback, useRef } from 'react';

const newKey = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;

/** NFR-01: the same request sent again keeps its Idempotency-Key; a changed request gets a new one. */
export function useRequestKey(): (what: unknown) => string {
  const last = useRef<{ what: string; key: string } | null>(null);
  return useCallback((what) => {
    const text = JSON.stringify(what);
    if (last.current?.what !== text) last.current = { what: text, key: newKey() };
    return last.current.key;
  }, []);
}
