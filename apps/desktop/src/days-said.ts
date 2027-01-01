import { quotedIn } from './said-times';
import { tasksSaid, type SaidTask } from './said-tasks';
import { parseWhenAndTime } from './apps/tasks/tasks-view';
import { isoDay, localDate } from './apps/calendar/calendar-view';

/** A deadline said in running text, and where its words stand ("by Tuesday"). */
export interface SaidDay { from: number; to: number; /** `YYYY-MM-DD`. */ due: string; time?: string }

const LEAD = /(?<![\p{L}\p{N}])(?:(?:due|needed|no later than|not later than)(?:\s+(?:by|on|before))?|by|before)(?:[^\S\n]+|[^\S\n]*\n[^\S\n]*)(?=\S)/giu;
/** The longest a day runs after its lead: "the end of next month at 10:30 am" is eight words. */
const MOST_WORDS = 8;
/** As long as a task made from someone's message gets; the message itself is a click away. */
const MOST = 200;

/**
 * The deadlines said anywhere in `text`, written on the day `said`: "a quote by Monday, December 28?", "due Jan 6",
 * "before Friday" (the day before is the last that will do). Only a day with such a word in front counts: one that is
 * just mentioned is no deadline. Quoted mail says nothing new, so it is passed over.
 */
export function daysSaid(text: string, said: Date): SaidDay[] {
  const inQuote = quotedIn(text);
  const out: SaidDay[] = [];
  for (const lead of text.matchAll(LEAD)) {
    const from = lead.index;
    if (inQuote(from) || out.some((d) => from < d.to)) continue;
    const start = from + lead[0].length;
    // To the end of the paragraph, at most, as mail breaks its lines anywhere; the longest run of words that is wholly a day, a time or both is the one meant.
    const rest = text.slice(start, start + 80).split(/\n\s*\n/)[0]!;
    const ends = [...rest.matchAll(/[\p{L}\p{N}]+(?:['’]s (?=eve|day)|[/:-][\p{N}]+)*/giu)].slice(0, MOST_WORDS).map((w) => w.index + w[0].length);
    for (const end of ends.reverse()) {
      if (/^[\p{L}\p{N}/-]/u.test(rest.slice(end))) continue;
      const got = parseWhenAndTime(`x by ${rest.slice(0, end).replace(/\s+/g, ' ')}`, said);
      if (got?.text !== 'x' || got.repeat) continue;
      let due = got.due;
      if (/before\s+$/i.test(lead[0]) && !got.time) {
        const day = localDate(due);
        due = isoDay(new Date(day.getFullYear(), day.getMonth(), day.getDate() - 1));
        if (due < isoDay(said)) break;
      }
      out.push({ from, to: start + end, due, ...(got.time ? { time: got.time } : {}) });
      break;
    }
  }
  return out;
}

const LISTED = /^\s*(?:(?:[-*+•◦▪‣–—]|\d{1,3}[.)])\s+|(?:\[[ xX]?\]|[☐☑☒✓✔✅]))/u;
const cut = (words: string): string => (words.length <= MOST ? words : `${words.slice(0, MOST - 1).replace(/\s+\S*$/, '')}…`);

/**
 * What a message asks for, as tasks: one, unless some of its lines are a list, which are one each. Its day is read from
 * `said`, the day it was written, so "by Tuesday" is the Tuesday that was meant.
 */
export function taskSaid(text: string, said: Date): SaidTask[] {
  const listed = text.split(/\r?\n/).filter((l) => LISTED.test(l));
  if (listed.length > 1) return tasksSaid(listed.join('\n'), said);
  const flat = text.replace(LISTED, '').replace(/\s+/g, ' ').trim();
  if (!/[\p{L}\p{N}]/u.test(flat)) return [];
  const end = /[\s.,;:!?…]*$/.exec(flat)!;
  const day = daysSaid(flat, said)[0];
  const last = parseWhenAndTime(flat.slice(0, end.index), said);
  // A deadline in the middle leaves the sentence whole; one that ends it comes off, and the question stays a question.
  if (last && (!day || day.to === end.index)) return [{ text: cut(last.text + end[0].replace(/[^!?]/g, '')), due: last.due, ...(last.time ? { time: last.time } : {}), ...(last.repeat ? { repeat: last.repeat } : {}) }];
  return [{ text: cut(flat), due: day?.due ?? null, ...(day?.time ? { time: day.time } : {}) }];
}
