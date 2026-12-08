// Motion helpers that stay class-based (the CSP forbids inline styles).
import { useRef } from 'react';

/**
 * The keys that were not in the list the last time it rendered, so a live list can mark rows
 * that just arrived (motion-flash). Nothing counts as new on the first render, after `scope`
 * changes (a new filter), or when every row changed at once, so only real arrivals glow. A key
 * stays new while it is listed, so the glow survives re-renders until it has played.
 */
export function useNewKeys<K>(keys: readonly K[], scope = ''): ReadonlySet<K> {
  const seen = useRef<{ keys: Set<K>; scope: string } | undefined>(undefined);
  const fresh = useRef<Set<K>>(new Set());
  const previous = seen.current;
  const current = new Set(keys);
  if (previous === undefined || previous.scope !== scope || previous.keys.size === 0) {
    fresh.current = new Set();
  } else {
    const added = keys.filter((key) => !previous.keys.has(key));
    fresh.current =
      added.length === keys.length
        ? new Set()
        : new Set([...added, ...[...fresh.current].filter((key) => current.has(key))]);
  }
  seen.current = { keys: current, scope };
  return fresh.current;
}
