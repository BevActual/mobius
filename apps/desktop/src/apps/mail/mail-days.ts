/** Deadlines in an email ("could you send the headcount by Wednesday?"): the words to underline, and the task they ask for. */
import { isoDay } from '../../common/time/calendar-view';
import { daysSaid, taskSaid, type SaidDay } from '../../common/time/days-said';
import { saidTimes, type SaidTime } from '../../common/time/said-times';

export type MailMark = { from: number; to: number } & ({ time: SaidTime } | { day: SaidDay });

/** The times and the deadlines said in `text`, in order. A day with a clock time is a time first; a deadline gone by is nothing to do. */
export function marksIn(text: string, said: Date, now: Date = new Date()): MailMark[] {
  const times: MailMark[] = saidTimes(text, said, now).map((time) => ({ from: time.from, to: time.to, time }));
  const days: MailMark[] = daysSaid(text, said).filter((d) => d.due >= isoDay(now) && !times.some((t) => d.from < t.to && t.from < d.to)).map((day) => ({ from: day.from, to: day.to, day }));
  return [...times, ...days].sort((a, b) => a.from - b.from);
}

/** What a deadline is about: the sentence it stands in, without the day. Mail breaks its lines anywhere, so only an empty line ends a sentence that has no stop. */
export function askedBy(text: string, day: Pick<SaidDay, 'from' | 'to'>, said: Date): string {
  const before = text.slice(0, day.from), after = text.slice(day.to);
  const start = [...before.matchAll(/[.!?…:]["'”’)]*\s+|\n\s*\n/g)].reduce((_, m) => m.index + m[0].length, 0);
  const end = /[.!?…](?=["'”’)]*(?:\s|$))|\n\s*\n/.exec(after);
  const sentence = text.slice(start, day.to + (end ? end.index + (end[0].trim() ? end[0].length : 0) : after.length));
  return taskSaid(sentence, said)[0]?.text.replace(/[.,;:]+$/, '') ?? '';
}

/** A task about the whole email: its subject, and the first deadline still to come in it. */
export function taskAbout(subject: string, text: string, said: Date, now: Date = new Date()): { words: string; due: string | null } {
  return {
    words: subject.replace(/^(?:\s*(?:re|fwd?|aw|sv)\s*:\s*)+/i, '').trim(),
    due: daysSaid(text, said).find((d) => d.due >= isoDay(now))?.due ?? null,
  };
}
