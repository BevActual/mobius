import { useRef } from 'react';

/** True when two lists hold the same rows, compared by what `key` gives for each. */
export function sameRows<T>(a: readonly T[] | undefined, b: readonly T[] | undefined, key: (row: T) => readonly unknown[]): boolean {
  if (a === b) return true;
  if (!a || !b || a.length !== b.length) return false;
  return a.every((row, i) => {
    const x = key(row), y = key(b[i]!);
    return x.length === y.length && x.every((v, j) => Object.is(v, y[j]));
  });
}

/**
 * The list from the last draw while its rows read the same, so a component that works something out from it (the
 * launcher's list) does not do so again on every draw. Rows carry their actions as closures that read the latest
 * state through a ref, so the kept rows still act on what is current.
 */
export function useSame<T>(rows: readonly T[] | undefined, key: (row: T) => readonly unknown[]): readonly T[] | undefined {
  const kept = useRef(rows);
  if (!sameRows(kept.current, rows, key)) kept.current = rows;
  return kept.current;
}
