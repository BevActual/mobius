/**
 * Discard, once the person has typed since: only what Mobius's turn changed goes back, and what they typed stays.
 * Each works from three versions: `before` the turn, `after` it (as Mobius left it), and `now`.
 */
type Grid = readonly (readonly string[])[];
const at = (g: Grid, r: number, c: number) => g[r]?.[c] ?? '';

/** The cells Mobius changed that are still as it left them. */
export function stillChanged(before: Grid, after: Grid, now: Grid): { row: number; col: number; text: string }[] {
  const out: { row: number; col: number; text: string }[] = [];
  for (let row = 0; row < Math.max(before.length, after.length); row++) {
    for (let col = 0; col < Math.max(before[row]?.length ?? 0, after[row]?.length ?? 0); col++) {
      const text = at(before, row, col);
      const left = at(after, row, col);
      if (text !== left && at(now, row, col) === left) out.push({ row, col, text });
    }
  }
  return out;
}

const across = (g: Grid): string[][] => Array.from({ length: g.reduce((n, r) => Math.max(n, r.length), 0) }, (_, c) => g.map((_row, r) => at(g, r, c)));

/** Whether lines of `a` are found on other lines of `b`: rows added, taken out or sorted, so a cell is no longer where it was. */
function linesMoved(a: Grid, b: Grid): boolean {
  const name = (line: readonly string[] | undefined) => line?.find((t) => t !== '') ?? '';
  const whole = (line: readonly string[] | undefined) => { const l = [...(line ?? [])]; while (l.length && l.at(-1) === '') l.pop(); return l.length ? JSON.stringify(l) : ''; };
  return [name, whole].some((key) => {
    const was = a.map(key);
    const is = b.map(key);
    const arrived = new Set(is.filter((k, i) => k !== '' && k !== was[i]));
    return was.some((k, i) => k !== '' && k !== is[i] && arrived.has(k));
  });
}

/** The cells to write to take Mobius's change out of a sheet, or null when its rows or columns have moved since. */
export function cellsBack(before: Grid, after: Grid, now: Grid): { row: number; col: number; text: string }[] | null {
  if (linesMoved(after, now) || linesMoved(across(after), across(now))) return null;
  return stillChanged(before, after, now);
}

/** The pairs of equal items two lists have in the same order (their longest common run of them). */
function matches(a: readonly string[], b: readonly string[]): [number, number][] {
  const long = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) long[i]![j] = a[i] === b[j] ? long[i + 1]![j + 1]! + 1 : Math.max(long[i + 1]![j]!, long[i]![j + 1]!);
  const out: [number, number][] = [];
  for (let i = 0, j = 0; i < a.length && j < b.length;) {
    if (a[i] === b[j]) out.push([i++, j++]);
    else if (long[i + 1]![j]! >= long[i]![j + 1]!) i++; else j++;
  }
  return out;
}

/** A list of slides with Mobius's change taken out; `stays` counts the ones it changed that were edited since, left as they are. */
export function listBack<T>(before: readonly T[], after: readonly T[], now: readonly T[], key: (item: T) => string): { items: T[]; stays: number } {
  const [was, left, is] = [before.map(key), after.map(key), now.map(key)];
  const place = new Map(matches(left, is));
  const edits: { from: number; to: number; items: readonly T[] }[] = [];
  let stays = 0;
  // Mobius's own edits: the stretches of `after` that are not in `before`, with what was there instead.
  const back = (a0: number, a1: number, b0: number, b1: number) => {
    if (a0 === a1 && b0 === b1) return;
    if (a1 - a0 === b1 - b0 && a1 - a0 > 1) { for (let i = 0; i < a1 - a0; i++) back(a0 + i, a0 + i + 1, b0 + i, b0 + i + 1); return; }
    const items = before.slice(b0, b1);
    if (a0 === a1) {
      // Slides it took out go back beside the neighbor they had.
      const prev = place.get(a0 - 1);
      const from = a0 === 0 ? 0 : prev !== undefined ? prev + 1 : place.get(a0) ?? Math.min(a0, now.length);
      edits.push({ from, to: from, items });
      return;
    }
    const from = place.get(a0);
    const whole = from !== undefined && Array.from({ length: a1 - a0 }, (_, i) => place.get(a0 + i) === from + i).every(Boolean);
    if (whole) edits.push({ from, to: from + a1 - a0, items });
    else if (a1 - a0 === 1 || items.length > 0) stays += a1 - a0;
    else for (let i = a0; i < a1; i++) back(i, i + 1, b0, b0);
  };
  let [a, b] = [0, 0];
  for (const [i, j] of [...matches(left, was), [left.length, was.length] as [number, number]]) { back(a, i, b, j); a = i + 1; b = j + 1; }
  const items = [...now];
  for (const e of edits.sort((x, y) => y.from - x.from || y.to - x.to)) items.splice(e.from, e.to - e.from, ...e.items);
  return { items, stays };
}
