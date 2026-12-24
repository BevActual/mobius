import type { TaskItem } from '@mobius/shared';
import { tasksSaid } from './said-tasks';

/**
 * A task made from a line of a note and that line's checkbox, ticked together (useNoteTicks.ts). Nothing is written in
 * the note for it: the task keeps which note it came from, and its line is found by the words the task was made of.
 */

/** A checkbox line of Markdown: what stands before the mark, the mark, and the words. */
const BOX = /^((?:\s*>)*\s*(?:[-*+]|\d{1,9}[.)])\s+\[)([ xX])(\]\s+)([^\n]*)$/;

/** A line's words as the page shows them, which is what a task was made of. */
const shown = (md: string): string => md
  .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
  .replace(/<\/?[a-z][^>]*>/gi, '')
  .replace(/(?<!\\)(?:\*+|~~|==|`+|(?<!\w)_+|_+(?!\w))/g, '')
  .replace(/\\([\\`*_{}[\]()#+\-.!~=<>|$&])/g, '$1');

export interface NoteBox { /** Which line of the text. */ line: number; /** The words its task has. */ words: string; done: boolean }

/** The checkbox lines of a note, by the words a task made of each has. Those inside a code block are not boxes. */
export function boxesIn(text: string, now: Date): NoteBox[] {
  const out: NoteBox[] = [];
  let fence = '';
  text.split('\n').forEach((line, at) => {
    const mark = /^\s*(`{3,}|~{3,})/.exec(line)?.[1];
    if (mark && (!fence || mark.startsWith(fence))) { fence = fence ? '' : mark; return; }
    const box = fence ? null : BOX.exec(line);
    const words = box ? tasksSaid(shown(box[4]!), now)[0]?.text : undefined;
    if (box && words) out.push({ line: at, words, done: box[2] !== ' ' });
  });
  return out;
}

/** The note with the first box of these words ticked or cleared; null when none needs it. */
export function withBox(text: string, words: string, done: boolean, now: Date): string | null {
  const box = boxesIn(text, now).find((b) => b.words === words && b.done !== done);
  if (!box) return null;
  const lines = text.split('\n');
  lines[box.line] = lines[box.line]!.replace(BOX, (_, before: string, _mark: string, after: string, rest: string) => `${before}${done ? 'x' : ' '}${after}${rest}`);
  return lines.join('\n');
}

export interface Ticked { words: string; done: boolean }

/** The boxes ticked or cleared between two texts of one note. One that was not there before was not ticked. */
export function boxesTicked(before: string, after: string, now: Date): Ticked[] {
  const count = (boxes: NoteBox[]) => {
    const all = new Map<string, { of: number; done: number }>();
    for (const b of boxes) { const c = all.get(b.words) ?? { of: 0, done: 0 }; all.set(b.words, { of: c.of + 1, done: c.done + (b.done ? 1 : 0) }); }
    return all;
  };
  const was = count(boxesIn(before, now));
  return [...count(boxesIn(after, now))].flatMap(([words, is]) => {
    const had = was.get(words);
    return had && had.of === is.of && had.done !== is.done ? [{ words, done: is.done > had.done }] : [];
  });
}

/** The tasks made from notes that were ticked off or opened again between two readings of the lists. */
export function tasksTicked(before: Record<string, TaskItem[]>, after: Record<string, TaskItem[]>): (Ticked & { note: string })[] {
  const out: (Ticked & { note: string })[] = [];
  for (const [list, tasks] of Object.entries(after)) {
    const had = before[list];
    if (!had || had === tasks) continue;
    for (const t of tasks) {
      if (t.from?.kind !== 'note') continue;
      const same = (x: TaskItem) => x.text === t.text && x.from?.kind === 'note' && x.from.id === t.from!.id;
      // Two that say the same can't be told apart once their lines move: only a change of how many are done counts.
      if (tasks.find(same) !== t) continue;
      const [was, is] = [had.filter(same), tasks.filter(same)];
      const by = is.filter((x) => x.done).length - was.filter((x) => x.done).length;
      if (was.length === is.length && by !== 0) out.push({ note: t.from.id, words: t.text, done: by > 0 });
    }
  }
  return out;
}
