/** One line of a comparison: kept, added by the change, or removed by it. */
export interface DiffLine { kind: 'same' | 'added' | 'removed'; text: string }

/**
 * Lines that differ between two texts, by longest common subsequence. Notes are small, so the simple table is fine;
 * past a few thousand lines each side it falls back to showing everything as replaced.
 */
export function diffLines(before: string, after: string): DiffLine[] {
  // Lines both end with are kept as they are first, so a page that grew at the end shows only the new lines,
  // not its old last line (often blank) matched early and a copy of it "added" at the end.
  // Windows line breaks (\r\n) and plain ones compare alike: a file saved again with the other kind is not a change
  // to every line, so a rewrite that changed one paragraph shows only that paragraph.
  const allA = before.split(/\r?\n/);
  const allB = after.split(/\r?\n/);
  let tail = 0;
  while (tail < allA.length && tail < allB.length && allA[allA.length - 1 - tail] === allB[allB.length - 1 - tail]) tail++;
  const kept = allA.slice(allA.length - tail).map((text) => ({ kind: 'same' as const, text }));
  return [...diffBody(allA.slice(0, allA.length - tail), allB.slice(0, allB.length - tail)), ...kept];
}

function diffBody(a: string[], b: string[]): DiffLine[] {
  if (a.length * b.length > 4_000_000) return [...a.map((text) => ({ kind: 'removed' as const, text })), ...b.map((text) => ({ kind: 'added' as const, text }))];
  const table: Uint32Array[] = Array.from({ length: a.length + 1 }, () => new Uint32Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      table[i]![j] = a[i] === b[j] ? table[i + 1]![j + 1]! + 1 : Math.max(table[i + 1]![j]!, table[i]![j + 1]!);
    }
  }
  const out: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { out.push({ kind: 'same', text: a[i]! }); i++; j++; }
    else if (table[i + 1]![j]! >= table[i]![j + 1]!) out.push({ kind: 'removed', text: a[i++]! });
    else out.push({ kind: 'added', text: b[j++]! });
  }
  while (i < a.length) out.push({ kind: 'removed', text: a[i++]! });
  while (j < b.length) out.push({ kind: 'added', text: b[j++]! });
  return out;
}

/** How many lines were added and removed. */
export const diffCounts = (lines: readonly DiffLine[]) => ({
  added: lines.filter((l) => l.kind === 'added').length,
  removed: lines.filter((l) => l.kind === 'removed').length,
});

/** Which change each line belongs to: runs of added and removed lines next to each other make one change; kept lines none. */
export function changeGroups(lines: readonly DiffLine[]): (number | null)[] {
  let group = -1;
  let inChange = false;
  return lines.map((line) => {
    if (line.kind === 'same') { inChange = false; return null; }
    if (!inChange) { group++; inChange = true; }
    return group;
  });
}

/** The text with one change put back as it was and every other change kept. */
export function undoGroup(lines: readonly DiffLine[], group: number): string {
  const groups = changeGroups(lines);
  return lines
    .filter((line, i) => line.kind === 'same' || (groups[i] === group ? line.kind === 'removed' : line.kind === 'added'))
    .map((line) => line.text)
    .join('\n');
}

/**
 * The changes again after the person typed in the page: `lines` is what Mobius changed as it stood, `now` the page's
 * text since. What they typed inside a change is theirs to keep or discard with it; what they typed anywhere else is
 * taken as if it had always been there, so it is never drawn as Mobius's and Discard never takes it away.
 */
export function carryEdits(lines: readonly DiffLine[], now: string): DiffLine[] {
  // Where each line of the page before the typing is in `lines`; the words Mobius took out are in between.
  const shown = lines.flatMap((l, i) => (l.kind === 'removed' ? [] : [i]));
  const before = shown.map((i) => lines[i]!.text);
  const after = now.split(/\r?\n/);
  // Only what differs is compared: a key pressed touches one line of a long page.
  let head = 0;
  while (head < before.length && head < after.length && before[head] === after[head]) head++;
  let tail = 0;
  while (tail < before.length - head && tail < after.length - head && before[before.length - 1 - tail] === after[after.length - 1 - tail]) tail++;
  if (head === before.length && head === after.length) return [...lines];
  const typed = diffBody(before.slice(head, before.length - tail), after.slice(head, after.length - tail));

  const out: DiffLine[] = [];
  let at = 0; // the next of `lines` to put out
  const upTo = (end: number) => { while (at < end) out.push(lines[at++]!); };
  upTo(head < shown.length ? shown[head]! : lines.length);
  let line = head; // the next line of the page before the typing
  for (let i = 0; i < typed.length;) {
    if (typed[i]!.kind === 'same') { upTo(shown[line]! + 1); line++; i++; continue; }
    const gone: number[] = [];
    const put: string[] = [];
    for (; i < typed.length && typed[i]!.kind !== 'same'; i++) if (typed[i]!.kind === 'removed') gone.push(shown[line++]!); else put.push(typed[i]!.text);
    // Between two lines of one change with nothing taken away, it is inside that change too.
    const last = at - 1;
    const next = gone.length ? gone[0]! : shown[line] ?? lines.length;
    const inside = gone.some((g) => lines[g]!.kind === 'added') || (gone.length === 0 && lines[last]?.kind === 'added' && lines[next]?.kind === 'added' && lines.slice(last, next).every((l) => l.kind !== 'same'));
    if (gone.length === 0) { out.push(...put.map((text) => ({ kind: inside ? 'added' as const : 'same' as const, text }))); continue; }
    upTo(gone[0]!);
    // The lines of the page they replaced: Mobius's own go, the person's are taken out by them, or with the change.
    const end = gone[gone.length - 1]! + 1;
    for (; at < end; at++) if (lines[at]!.kind === 'removed' || (inside && lines[at]!.kind === 'same')) out.push({ kind: 'removed', text: lines[at]!.text });
    out.push(...put.map((text) => ({ kind: inside ? 'added' as const : 'same' as const, text })));
  }
  upTo(lines.length);
  // A change typed back to the words it replaced is no change.
  const groups = changeGroups(out);
  const settled = new Set<number>();
  for (const g of new Set(groups)) {
    if (g === null) continue;
    const words = (kind: DiffLine['kind']) => out.filter((l, i) => groups[i] === g && l.kind === kind).map((l) => l.text).join('\n');
    if (out.some((l, i) => groups[i] === g && l.kind === 'removed') && words('removed') === words('added')) settled.add(g);
  }
  return settled.size === 0 ? out : out.flatMap((l, i) => (groups[i] !== null && settled.has(groups[i]!) ? (l.kind === 'removed' ? [] : [{ kind: 'same' as const, text: l.text }]) : [l]));
}

/** The page before Mobius's change, as a comparison says it was. */
export const beforeOf = (lines: readonly DiffLine[]): string => lines.filter((l) => l.kind !== 'added').map((l) => l.text).join('\n');
