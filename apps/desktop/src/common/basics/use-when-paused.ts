import { useEffect, useRef, useState } from 'react';

/** How long typing rests before what is counted from the page is counted again, and the longest it waits. */
export const PAUSE_MS = 250;
export const LONGEST_MS = 1000;

/**
 * `value` as it was when it last stopped changing, for what is read out of a whole page as you type (its words, its
 * tags). It follows at the latest a second behind, and at once when `key` says another page is open.
 */
export function useWhenPaused<T>(value: T, key: unknown): T {
  const [shown, setShown] = useState({ value, key });
  const behindSince = useRef<number | null>(null);
  // Another page: never a moment of the last one's.
  const now = shown.key === key ? shown : { value, key };
  if (now !== shown) setShown(now);
  const settled = Object.is(now.value, value);
  useEffect(() => {
    if (settled) { behindSince.current = null; return undefined; }
    behindSince.current ??= Date.now();
    const wait = Math.max(0, Math.min(PAUSE_MS, behindSince.current + LONGEST_MS - Date.now()));
    const t = window.setTimeout(() => { behindSince.current = null; setShown({ value, key }); }, wait);
    return () => window.clearTimeout(t);
  }, [value, key, settled]);
  return now.value;
}
