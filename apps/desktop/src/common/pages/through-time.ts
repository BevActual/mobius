/**
 * What changed from one version of a page to the next: which words came in, which went, and where, block by block, so
 * the page itself can show it as you slide back through time. Works on the text of the page's blocks.
 */
import { diffLines } from '../../editor/line-diff';

/** One block of the later version that is not as it was. */
export interface BlockChange {
  block: number;
  /** The words that came in, as offsets in the block's text. */
  added: { from: number; to: number }[];
  /** The words that went, each at the offset where it stood. */
  gone: { at: number; text: string }[];
  /** All of it is new: no block before it was like it. */
  whole: boolean;
}
export interface PageChange {
  blocks: BlockChange[];
  /** Whole blocks that went, each before the block now at that index (or after the last). */
  gone: { before: number; text: string }[];
}

const wordsOf = (text: string) => text.match(/\s+|[\p{L}\p{N}'’]+|[^\s\p{L}\p{N}]/gu) ?? [];
/** The words in common, in order, as pairs of indexes; blocks past this many words are taken as wholly changed. */
const MOST = 1200;
function common(a: readonly string[], b: readonly string[]): [number, number][] {
  const w = b.length + 1;
  const t = new Uint16Array((a.length + 1) * w);
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) t[i * w + j] = a[i] === b[j] ? t[(i + 1) * w + j + 1]! + 1 : Math.max(t[(i + 1) * w + j]!, t[i * w + j + 1]!);
  const out: [number, number][] = [];
  for (let i = 0, j = 0; i < a.length && j < b.length;) {
    if (a[i] === b[j]) { out.push([i, j]); i++; j++; } else if (t[(i + 1) * w + j]! >= t[i * w + j + 1]!) i++; else j++;
  }
  return out;
}

/** How one block's words became another's; null when they have too little in common to be the same block. */
export function wordChange(was: string, now: string): Omit<BlockChange, 'block' | 'whole'> | null {
  const a = wordsOf(was), b = wordsOf(now);
  if (a.length > MOST || b.length > MOST) return null;
  const same = common(a, b);
  const said = (l: readonly string[]) => l.filter((x) => /[\p{L}\p{N}]/u.test(x)).length;
  if (said(same.map(([i]) => a[i]!)) * 2.5 < Math.min(said(a), said(b)) || said(same.map(([i]) => a[i]!)) === 0) return null;
  const added: { from: number; to: number }[] = [];
  const gone: { at: number; text: string }[] = [];
  let i = 0, j = 0, at = 0;
  for (const [si, sj] of [...same, [a.length, b.length] as [number, number]]) {
    const left = a.slice(i, si).join('');
    const came = b.slice(j, sj).join('');
    if (left.trim()) gone.push({ at, text: left });
    if (came.trim()) added.push({ from: at, to: at + came.length });
    at += came.length + (b[sj]?.length ?? 0);
    i = si + 1; j = sj + 1;
  }
  // A space alone between two new runs is part of them: one highlight rather than a word at a time.
  const joined: { from: number; to: number }[] = [];
  for (const r of added) {
    const last = joined.at(-1);
    if (last && !now.slice(last.to, r.from).trim() && !gone.some((g) => g.at === r.from)) last.to = r.to;
    else joined.push({ ...r });
  }
  return { added: joined, gone };
}

/** What changed on the page from the blocks it had to the blocks it has. */
export function pageChange(was: readonly string[], now: readonly string[]): PageChange {
  const line = (t: string) => t.replace(/\n/g, ' ');
  const out: PageChange = { blocks: [], gone: [] };
  // An empty page is one empty block to the line compare, not none.
  const lines = diffLines(was.map(line).join('\n'), now.map(line).join('\n'));
  let n = 0;
  let left: string[] = [];
  let came: number[] = [];
  const settle = () => {
    const rest = came.filter((i) => now[i]!.trim());
    let from = 0;
    for (const text of left) {
      if (!text.trim()) continue;
      const hit = rest.findIndex((i, k) => k >= from && wordChange(text, line(now[i]!)) !== null);
      if (hit < 0) { out.gone.push({ before: rest[from] ?? n, text }); continue; }
      for (const i of rest.slice(from, hit)) out.blocks.push({ block: i, added: [{ from: 0, to: now[i]!.length }], gone: [], whole: true });
      out.blocks.push({ block: rest[hit]!, ...wordChange(text, line(now[rest[hit]!]!))!, whole: false });
      from = hit + 1;
    }
    for (const i of rest.slice(from)) out.blocks.push({ block: i, added: [{ from: 0, to: now[i]!.length }], gone: [], whole: true });
    left = []; came = [];
  };
  for (const l of lines) {
    if (l.kind === 'removed') left.push(l.text);
    else if (l.kind === 'added') came.push(n++);
    else { settle(); n++; }
  }
  settle();
  return out;
}

/** One block of the page: the part of the page it is in (a table's cells and a list's rows are in one), and whether it is a heading. */
export interface PageBlock { text: string; part: number; heading?: boolean }

/** What happened, in a few words: "added “Schedule”", "changed 2 parts and took out one". */
export function changeWords(c: PageChange, now: readonly PageBlock[]): string {
  const parts = (l: readonly BlockChange[]) => [...new Set(l.map((b) => now[b.block]?.part ?? -1))];
  const many = (n: number) => (n === 1 ? 'a paragraph' : `${n} paragraphs`);
  const whole = c.blocks.filter((b) => b.whole);
  const added = parts(whole);
  const changed = parts(c.blocks.filter((b) => !b.whole)).filter((p) => !added.includes(p));
  // A new heading names what came with it better than a count does.
  const heading = whole.map((b) => now[b.block]).find((b) => b?.heading)?.text.trim();
  const did = [
    heading ? `added “${heading.length > 28 ? `${heading.slice(0, 27).trim()}…` : heading}”` : added.length && `added ${many(added.length)}`,
    changed.length && `changed ${many(changed.length)}`,
    c.gone.length && `took out ${many(c.gone.length)}`,
  ].filter((p): p is string => !!p);
  if (!did.length) return 'changed how it looks';
  return did.length === 1 ? did[0]! : `${did.slice(0, -1).join(', ')} and ${did.at(-1)}`;
}
