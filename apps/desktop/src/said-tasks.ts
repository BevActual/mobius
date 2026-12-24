import type { TaskItem, TaskRepeat } from '@mobius/shared';
import { dueLabel, parseWhenAndTime } from './tasks-view';

/** One thing to do, read from a line of someone's words. */
export interface SaidTask { text: string; due: string | null; time?: string; repeat?: TaskRepeat }

/** What the Tasks app takes as one task's words. */
const MOST_WORDS = 500;
/** What starts a line of a list: a bullet, a number or a letter, a checkbox, and any quote marks before them. */
const MARK = /^(?:>\s*)*(?:(?:[-*+•◦▪‣–—]|\d{1,3}[.)]|[a-z][.)])\s+)?(?:(?:\[([ xX]?)\]|([☐☑☒✓✔✅]))\s*)?/u;
const DONE = /^[xX☑☒✓✔✅]$/u;

/**
 * The tasks in some words, one for each line that has any: "- [ ] Call Ruth by January 7" is "Call Ruth", due that day.
 * The marks of a list are left out, and so are lines already ticked. A day, a time and a repeat are read as in Tasks' own
 * add field; a line that says none keeps its words as they are.
 */
export function tasksSaid(text: string, now: Date): SaidTask[] {
  const out: SaidTask[] = [];
  for (const line of text.split(/\r\n|[\r\n\u2028\u2029]/)) {
    const flat = line.replace(/\s+/g, ' ').trim();
    const mark = MARK.exec(flat);
    if (DONE.test(mark?.[1] ?? '') || DONE.test(mark?.[2] ?? '')) continue;
    const words = flat.slice(mark?.[0].length ?? 0).trim().slice(0, MOST_WORDS);
    // A rule (---) or an empty box is not something to do.
    if (!/[\p{L}\p{N}]/u.test(words)) continue;
    // "by January 7." ends a sentence: the stop is not part of the day.
    const said = parseWhenAndTime(words.replace(/[.,;!]+$/, ''), now);
    out.push(said ? { text: said.text, due: said.due, ...(said.time ? { time: said.time } : {}), ...(said.repeat ? { repeat: said.repeat } : {}) } : { text: words, due: null });
  }
  return out;
}

/** The tasks of `list` that `added` became, last line first, so taking one out never moves the ones still to go. Of two
 *  that say the same, the later one: a new task goes below the ones there. One ticked off since is left where it is. */
export function addedIn(list: readonly TaskItem[], added: readonly SaidTask[]): TaskItem[] {
  const taken = new Set<number>();
  const found: TaskItem[] = [];
  for (const a of [...added].reverse()) {
    const words = a.text.replace(/\s+/g, ' ').trim();
    const task = [...list].reverse().find((t) => !t.done && !taken.has(t.line) && t.text === words && (t.due ?? null) === a.due);
    if (task) { taken.add(task.line); found.push(task); }
  }
  return found.sort((a, b) => b.line - a.line);
}

/** What the notice says: "Added to Inbox, due Thursday", "Added 3 tasks to Inbox". `asked`: how many there were to add. */
export function madeWords(list: string, added: readonly SaidTask[], asked: number, now: Date): string {
  if (added.length < asked) return `Added ${added.length} of ${asked} tasks to ${list}`;
  if (added.length > 1) return `Added ${added.length} tasks to ${list}`;
  const due = added[0]?.due;
  return due ? `Added to ${list}, due ${dueLabel(due, now).text.replace(/^(Today|Tomorrow)$/, (w) => w.toLowerCase())}` : `Added to ${list}`;
}
