import { diffLines } from '../../editor/line-diff';

/** Words of one block of a page that are not in the real one: from and to, in characters. */
export interface WordMark { block: number; from: number; to: number }

/** Where `now` differs from `was`: one stretch of whole words, or null when nothing is left to mark (words only taken out). */
export function changedWords(was: string, now: string): { from: number; to: number } | null {
  const cut = (text: string) => [...text.matchAll(/\S+/g)].map((m) => ({ word: m[0], from: m.index, to: m.index + m[0].length }));
  const a = cut(was), b = cut(now);
  let start = 0;
  while (start < a.length && start < b.length && a[start]!.word === b[start]!.word) start += 1;
  let end = 0;
  while (end < a.length - start && end < b.length - start && a[a.length - 1 - end]!.word === b[b.length - 1 - end]!.word) end += 1;
  const first = b[start], last = b[b.length - 1 - end];
  return first && last && last.to > first.from ? { from: first.from, to: last.to } : null;
}

/** The words of a page's blocks (paragraphs, headings, cells) that differ from the real page's, to mark where they stand. */
export function wordMarks(real: readonly string[], now: readonly string[]): WordMark[] {
  const line = (t: string) => t.replace(/\s/g, ' ');
  const marks: WordMark[] = [];
  let block = 0;
  let gone: string[] = [];
  for (const l of diffLines(real.map(line).join('\n'), now.map(line).join('\n'))) {
    if (l.kind === 'removed') { gone.push(l.text); continue; }
    if (l.kind === 'added') {
      const at = changedWords(gone.shift() ?? '', l.text);
      if (at) marks.push({ block, ...at });
    } else {
      gone = [];
    }
    block += 1;
  }
  return marks;
}
