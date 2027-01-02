import type { MailContent } from '@mobius/shared';
import { linesOf, plainly, type Parcel } from '../../common/between/handing';
import { tasksSaid, withoutMark, type SaidTask } from '../../common/time/said-tasks';
import { daysSaid } from '../../common/time/days-said';
import { askedBy, toDo } from './mail-days';
import { formatWith } from '../../common/time/dates';

/** Mail made to fit a screen of 80 letters breaks its lines somewhere between here and there. */
const NARROWEST = 60, WIDEST = 80;

/**
 * The lines of some words picked in a message, for another app. Plain mail breaks a long line in two by itself: such a
 * piece goes back onto the line before it. One was broken when its next word would not have fitted, as wide as the
 * message's (`whole`) widest line.
 */
export const pickedLines = (picked: string, whole: string): string[] => linesOf(unbroken(picked, whole).join('\n'));

function unbroken(picked: string, whole: string): string[] {
  const widest = Math.max(0, ...whole.split(/\r?\n/).map((l) => l.trimEnd().length).filter((n) => n <= WIDEST));
  if (widest < NARROWEST) return picked.split(/\r?\n/);
  const out: string[] = [];
  let before = '';
  // The first line may be picked from its middle: how long it was is known from the message.
  const first = picked.split(/\r?\n/, 1)[0]!;
  const full = whole.split(/\r?\n/).find((l) => first.trim() && l.trimEnd().endsWith(first.trimEnd())) ?? first;
  for (const [i, line] of picked.split(/\r?\n/).entries()) {
    const word = /^\s*(\S+)/.exec(line)?.[1] ?? '';
    const isNew = !word || !before.trim() || /^\s*(?:[-*+•>]|\d{1,3}[.)]|\[)/.test(line) || before.length + 1 + word.length <= widest || before.length > WIDEST;
    if (isNew) out.push(line); else out[out.length - 1] = `${out.at(-1)!.trimEnd()} ${line.trim()}`;
    before = (i === 0 ? full : line).trimEnd();
  }
  return out;
}

/**
 * What picked lines ask for, a task each. Where some of them are a list, the others only say what it is ("Please bring:"),
 * and so does a line that ends with a colon. `written` is the email's own day, whose "Monday" is meant.
 */
export function tasksIn(picked: string, whole: string, written: Date): SaidTask[] {
  const lines = unbroken(picked, whole), listed = lines.filter((l) => l.trim() !== withoutMark(l));
  return (listed.length > 1 ? listed : lines.filter((l) => !/:\s*$/.test(l))).flatMap((l) => tasksSaid(l, written)).map((t) => {
    // A deadline in a question ("could you send it by Monday evening?") is read as it is when it is pressed in the email.
    const day = t.due || /[.!?]\s+\S/.test(t.text) ? undefined : daysSaid(t.text, written)[0];
    return day ? { ...t, text: askedBy(t.text, day, written) || t.text, due: day.due, ...(day.time ? { time: day.time } : {}) } : { ...t, text: toDo(t.text) };
  });
}

type Content = Pick<MailContent, 'id' | 'subject' | 'dateMs' | 'text' | 'from'>;
/** What something made of an email is from: the email, whose "tomorrow" is the day after it was written. */
export const fromMail = (m: Content): Parcel['from'] => {
  const title = m.subject.trim() || '(no subject)';
  return { title, with: { kind: 'mail', id: m.id, title }, written: m.dateMs };
};
/** The line before what an email answers, and all under it. */
const ANSWERED = /^(?:>.*|.*\bwrote:|-{2,} ?Original Message ?-{2,}.*)\s*$/m;
/** A whole email for a page: its subject as a heading, who wrote it and when, then its words without what it answers. */
export function mailParcel(m: Content): Parcel {
  const from = fromMail(m), cut = m.text.search(ANSWERED);
  const own = (cut > 0 && m.text.slice(0, cut).trim() ? m.text.slice(0, cut) : m.text).trim();
  const lines = unbroken(own, m.text).map((l) => plainly(l.trimEnd()));
  // A line's end is kept where the next one is not a list's or an empty one.
  const body = lines.map((l, i) => (l.trim() && lines[i + 1]?.trim() && !/^\s*(?:[-+•]|\d{1,3}[.)])\s/.test(lines[i + 1]!) ? `${l}  ` : l)).join('\n');
  const day = formatWith(new Date(m.dateMs), { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
  return { from, words: `## ${plainly(from.title)}\n\n*From ${plainly(m.from.name || m.from.email)}, ${day}*\n\n${body}` };
}
