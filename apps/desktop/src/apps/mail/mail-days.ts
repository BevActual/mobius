/** Deadlines in an email ("could you send the headcount by Wednesday?"): the words to underline, and the task they ask for. */
import { calendarPrefs, isoDay } from '../../common/time/calendar-view';
import { daysSaid, taskSaid, type SaidDay } from '../../common/time/days-said';
import { lengthSaid, saidTimes, type SaidTime } from '../../common/time/said-times';

export type MailMark = { from: number; to: number } & ({ time: SaidTime } | { day: SaidDay });

/** The times and the deadlines said in `text`, in order. A day with a clock time is a time first; a deadline gone by is nothing to do. */
export function marksIn(text: string, said: Date, now: Date = new Date()): MailMark[] {
  const times: MailMark[] = saidTimes(text, said, now, { after: true, length: lengthSaid(text) ?? calendarPrefs().length }).map((time) => ({ from: time.from, to: time.to, time }));
  const days: MailMark[] = daysSaid(text, said).filter((d) => d.due >= isoDay(now) && !times.some((t) => d.from < t.to && t.from < d.to)).map((day) => ({ from: day.from, to: day.to, day }));
  return [...times, ...days].sort((a, b) => a.from - b.from);
}

/** What a deadline is about: the sentence it stands in, without the day. Mail breaks its lines anywhere, so only an empty line ends a sentence that has no stop. */
export function askedBy(text: string, day: Pick<SaidDay, 'from' | 'to'>, said: Date): string {
  const before = text.slice(0, day.from), after = text.slice(day.to);
  const start = [...before.matchAll(/[.!?…:]["'”’)]*\s+|\n\s*\n/g)].reduce((_, m) => m.index + m[0].length, 0);
  const end = /[.!?…](?=["'”’)]*(?:\s|$))|\n\s*\n/.exec(after);
  const sentence = text.slice(start, day.to + (end ? end.index + (end[0].trim() ? end[0].length : 0) : after.length));
  // "by Monday evening?": the part of the day goes with the day, when that is all there is after it.
  const cut = day.from - start, rest = text.slice(day.to, start + sentence.length);
  const flat = AFTER_DAY.test(rest) ? `${sentence.slice(0, cut).replace(/[\s,]+$/, '')}${/\?/.test(rest) ? '?' : ''}` : sentence;
  return toDo(taskSaid(flat, said)[0]?.text.replace(/[.,;:]+$/, '') ?? '');
}
const AFTER_DAY = /^(?:['’]s)?(?:\s+(?:morning|afternoon|evening|night|at the latest|latest|if (?:you can|possible)|please|end of day|EOD))*[\s,]*[.!?…"'”’)]*\s*$/i;

const OPENING = /^(?:(?:and|also|so|but|then|hi|hello)\b[,\s]+)*(?:please,?\s+)?(?:(?:could|can|would|will) you|(?:I|we) (?:need|want|would like) you to)\s+(?:(?:please|kindly|maybe|possibly|also|be able to)\s+)*(?=\p{L})/iu;
const PLEASE = /^(?:(?:and|also|so|but|then)\b[,\s]+)*(?:please|kindly),?\s+(?:also\s+)?(?=\p{L})/iu;
/**
 * What a sentence asks for, as a task is written: "And could you send me the deck?" is "Send the deck". A sentence that
 * asks in no such way keeps its words.
 */
export function toDo(sentence: string): string {
  const open = OPENING.exec(sentence) ?? PLEASE.exec(sentence);
  const rest = open && sentence.slice(open[0].length);
  // "Would you mind sending…" and "Could you not…" are not a thing to do once cut.
  if (!rest || /^(?:mind|not|like|rather|have been|be)\b/i.test(rest)) return sentence;
  const words = rest.replace(/^(send|give|get|bring|show|forward|email|mail|pass) (?:me|us|over to me) (?=(?:the|a|an|your|this|that|these|those|some|any|all|both|its?|\d)\b)/i, '$1 ').replace(/(?:,?\s+please)?[\s?!.]*$/i, '');
  return words ? words[0]!.toUpperCase() + words.slice(1) : sentence;
}

/** A task about the whole email: its subject, and the first deadline still to come in it. */
export function taskAbout(subject: string, text: string, said: Date, now: Date = new Date()): { words: string; due: string | null } {
  return {
    words: subject.replace(/^(?:\s*(?:re|fwd?|aw|sv)\s*:\s*)+/i, '').trim(),
    due: daysSaid(text, said).find((d) => d.due >= isoDay(now))?.due ?? null,
  };
}
