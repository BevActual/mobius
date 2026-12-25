import type { TaskItem } from '@mobius/shared';
import { tasksSaid } from '../../common/time/said-tasks';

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

/** The note with the box of these words ticked or cleared; null when it is so already. Two lines that say the same are
 *  both left: ticking the wrong one is worse than ticking none. */
export function withBox(text: string, words: string, done: boolean, now: Date): string | null {
  const [box, second] = boxesIn(text, now).filter((b) => b.words === words);
  if (!box || second || box.done === done) return null;
  const lines = text.split('\n');
  lines[box.line] = lines[box.line]!.replace(BOX, (_, before: string, _mark: string, after: string, rest: string) => `${before}${done ? 'x' : ' '}${after}${rest}`);
  return lines.join('\n');
}

export interface Ticked { words: string; done: boolean }

/** The only one of each words there is; those there are two of are left out. */
function lone<T>(all: readonly T[], words: (one: T) => string): Map<string, T> {
  const out = new Map<string, T | null>();
  for (const one of all) out.set(words(one), out.has(words(one)) ? null : one);
  return new Map([...out].flatMap(([key, one]) => (one === null ? [] : [[key, one] as const])));
}

/** The boxes ticked or cleared between two texts of one note. One that was not there before was not ticked. */
export function boxesTicked(before: string, after: string, now: Date): Ticked[] {
  const was = lone(boxesIn(before, now), (b) => b.words);
  return [...lone(boxesIn(after, now), (b) => b.words)].flatMap(([words, { done }]) => ((was.get(words)?.done ?? done) === done ? [] : [{ words, done }]));
}

export interface NoteTask { list: string; task: TaskItem; note: string }
/** The tasks made from notes, each the only one its note has of those words, whatever list it is in. */
export function noteTasks(all: Record<string, TaskItem[]>): Map<string, NoteTask> {
  const made = Object.entries(all).flatMap(([list, tasks]) => tasks.flatMap((task) => (task.from?.kind === 'note' ? [{ list, task, note: task.from.id }] : [])));
  return lone(made, (m) => noteTaskKey(m.note, m.task.text));
}
export const noteTaskKey = (note: string, words: string): string => `${note}\n${words}`;

/** The tasks made from notes that were ticked off or opened again between two readings of the lists. One that repeats
 *  is never done: ticked, it moves to its next day, and its line is open for the next time. */
export function tasksTicked(before: Record<string, TaskItem[]>, after: Record<string, TaskItem[]>): (Ticked & { note: string })[] {
  const was = noteTasks(before);
  return [...noteTasks(after)].flatMap(([key, { task, note }]) => {
    const had = was.get(key)?.task;
    return !had || had.done === task.done || (task.repeat && task.done) ? [] : [{ note, words: task.text, done: task.done }];
  });
}
