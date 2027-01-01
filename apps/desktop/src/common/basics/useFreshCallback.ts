import { useMemo, useRef } from 'react';

/** Made out here, so what it keeps alive is `latest` alone and not everything in the component that uses it. */
const caller = <A extends unknown[], R>(latest: { readonly current: (...args: A) => R }) => (...args: A): R => latest.current(...args);

/**
 * `useCallback` for a component that is always there and draws often. It changes when `deps` change, as useCallback's
 * does, but holds only the newest draw of the component.
 *
 * Every function made in one draw shares that draw's variables. With two or more plain useCallbacks that change at
 * different times, each kept function holds an earlier draw, whose variables hold an earlier function, and so on back:
 * no draw is ever let go. In the launcher that kept about 0.05 MB for every app switch (docs/developers/speed.md).
 */
export function useFreshCallback<A extends unknown[], R>(fn: (...args: A) => R, deps: readonly unknown[]): (...args: A) => R {
  const latest = useRef(fn);
  latest.current = fn;
  return useMemo(() => caller(latest), deps);
}
