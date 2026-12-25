import { changeGroups, lineDiff } from './code-view';

/**
 * Format selection: the file formatted as a whole (by its formatter or language server), with only the changes that
 * touch lines `fromLine` to `toLine` (from 0, in the text as it is) kept, so the rest of the file stays as it was.
 * A run of changed lines where as many lines came out as went in is taken line by line (a formatter mostly rewrites
 * lines in place); otherwise the run is one change, kept when any of its lines is chosen. Lines only added count as
 * the line they are added before.
 */
export function formatLines(before: string, formatted: string, fromLine: number, toLine: number): string {
  if (before === formatted) return before;
  const rows = lineDiff(before, formatted);
  const chosen = (first: number, last: number) => last >= fromLine && first <= toLine;
  const out: string[] = [];
  let old = 0;
  let i = 0;
  for (const [s, e] of changeGroups(rows)) {
    for (; i < s; i++) { out.push(rows[i]!.text); old++; }
    const part = rows.slice(s, e + 1);
    const dels = part.filter((r) => r.kind === 'del').map((r) => r.text);
    const adds = part.filter((r) => r.kind === 'add').map((r) => r.text);
    if (dels.length === adds.length) {
      dels.forEach((d, k) => out.push(chosen(old + k, old + k) ? adds[k]! : d));
    } else {
      const last = old + Math.max(0, dels.length - 1);
      out.push(...(chosen(old, last) ? adds : dels));
    }
    old += dels.length;
    i = e + 1;
  }
  for (; i < rows.length; i++) out.push(rows[i]!.text);
  return out.join('\n') + (before.endsWith('\n') && out.length > 0 ? '\n' : '');
}
