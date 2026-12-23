import type { MenuEntry } from './Menu';

/**
 * The one-row bar's tools as plain logic: every tool of the app in front, by group. The bar itself shows a few; the open
 * file's name holds what is done to the whole file, and Ctrl+K finds any of them by name.
 */
export interface ToolList { label: string; entries: readonly MenuEntry[] }

export interface BarNow {
  app: string;
  /** Every tool there is now, for Ctrl+K. */
  tools: readonly ToolList[];
  /** What the open file's (or place's) name offers. */
  name: readonly MenuEntry[];
}

/** The app's own tools, then the shell's without those the app lists already; a group left empty goes. */
export function onceEach(own: readonly ToolList[], shell: readonly ToolList[]): ToolList[] {
  const name = (e: MenuEntry) => e.label.toLowerCase().replace(/…$/, '');
  const seen = new Set(own.flatMap((g) => g.entries.map(name)));
  return [...own, ...shell.map((g) => ({ ...g, entries: g.entries.filter((e) => !seen.has(name(e))) }))].filter((g) => g.entries.length > 0);
}

/** The tools whose words all start a word of the label or its group, best first (the label's own words before the group's). */
export function findTools(groups: readonly ToolList[], words: string): { group: string; entry: MenuEntry }[] {
  const split = (s: string) => s.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const asked = split(words);
  if (asked.length === 0) return [];
  return groups.flatMap((g) => g.entries.filter((e) => !e.disabled).map((entry) => {
    const own = split(entry.label), group = split(g.label);
    const inOwn = asked.filter((w) => own.some((h) => h.startsWith(w))).length;
    const fits = inOwn > 0 && asked.every((w) => [...own, ...group].some((h) => h.startsWith(w)));
    return { group: g.label, entry, score: fits ? inOwn * 2 + (own[0]?.startsWith(asked[0]!) ? 1 : 0) : 0 };
  })).filter((x) => x.score > 0).sort((a, b) => b.score - a.score).map(({ group, entry }) => ({ group, entry }));
}

/**
 * Which tools stand folded behind the bar's » when it is short of room: from the end, whole tools, until what is left
 * fits. `sizes` are the tools' widths in order, `room` what there is for them, `more` the width of the » itself.
 */
export function foldFrom(sizes: readonly number[], room: number, more: number): number {
  let left = sizes.reduce((sum, n) => sum + n, 0);
  if (left <= room) return sizes.length;
  let keep = sizes.length;
  while (keep > 0 && left + more > room) left -= sizes[--keep]!;
  return keep;
}

// ---- What the bar shows now, for the file's name and Ctrl+K. The app in front draws its own bar and the shell a bare one
// for when it draws none; the last that is not bare counts.
const bars = new Map<symbol, { now: BarNow; bare: boolean }>();
const heard = new Set<() => void>();
/** The row that takes the open document out into its own window, or back: straight after Duplicate, else at the end. */
export function withWindowRow(entries: readonly MenuEntry[], row: MenuEntry | undefined): MenuEntry[] {
  if (!row) return [...entries];
  const at = entries.findIndex((e) => e.label === 'Duplicate');
  return at < 0 ? [...entries, { ...row, separated: entries.length > 0 }] : [...entries.slice(0, at + 1), row, ...entries.slice(at + 1)];
}

const NOTHING: BarNow = { app: '', tools: [], name: [] };
let current = NOTHING;
const settle = () => {
  const all = [...bars.values()];
  current = (all.findLast((b) => !b.bare) ?? all.at(-1))?.now ?? NOTHING;
  heard.forEach((h) => h());
};
export function setBar(id: symbol, now: BarNow, bare: boolean): void { bars.set(id, { now, bare }); settle(); }
export function dropBar(id: symbol): void { bars.delete(id); settle(); }
export const barNow = (): BarNow => current;
export const onBar = (h: () => void): (() => void) => { heard.add(h); return () => { heard.delete(h); }; };
