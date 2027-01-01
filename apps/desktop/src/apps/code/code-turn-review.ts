import type { DiffRow } from './code-view';

/**
 * The files of one project a turn changed, as paths inside the project (`code/<project>/src/a.ts` → `src/a.ts`), in the
 * order the turn changed them. Files kept already (`kept` says so) are left out: they are the person's now.
 */
export function turnCodeFiles(files: readonly string[], project: string, kept: (path: string) => boolean = () => false): string[] {
  const prefix = `code/${project}/`;
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of files) {
    const f = raw.replace(/\\/g, '/');
    if (!f.startsWith(prefix) || kept(f)) continue;
    const path = f.slice(prefix.length);
    if (path && !seen.has(path)) { seen.add(path); out.push(path); }
  }
  return out;
}

/** Lines added and removed. */
export function lineCounts(rows: readonly DiffRow[]): { added: number; removed: number } {
  let added = 0;
  let removed = 0;
  for (const r of rows) { if (r.kind === 'add') added++; else if (r.kind === 'del') removed++; }
  return { added, removed };
}

/** A diff shown short: its changes with `context` unchanged lines around each, and how many lines each fold hides. */
export type FoldedRow = { row: DiffRow } | { hidden: number };

export function foldRows(rows: readonly DiffRow[], context = 3): FoldedRow[] {
  const near = new Array<boolean>(rows.length).fill(false);
  rows.forEach((r, i) => {
    if (r.kind === 'same') return;
    for (let k = Math.max(0, i - context); k <= Math.min(rows.length - 1, i + context); k++) near[k] = true;
  });
  const out: FoldedRow[] = [];
  let hidden = 0;
  rows.forEach((r, i) => {
    if (near[i]) {
      if (hidden > 0) { out.push({ hidden }); hidden = 0; }
      out.push({ row: r });
    } else hidden++;
  });
  if (hidden > 0) out.push({ hidden });
  return out;
}
