/**
 * What Mobius can offer under a message that asks for something: a look at whether you are free, a task for its day, the
 * file it asks for. All of it is read from the words on this computer, without asking a model, and nothing is done until
 * it is pressed. A wrong offer is worse than none, so only the newest unanswered messages to you get one.
 */
import type { ChatChannel, ChatMessage, FoundEntry } from '@mobius/shared';
import { isoDay, localDate } from '../../common/time/calendar-view';
import { daysSaid, type SaidDay } from '../../common/time/days-said';
import { dueLabel, timeWords } from '../../common/time/tasks-view';
import { formatWith } from '../../common/time/dates';
import { saidAsks, type SaidAsk } from '../../common/time/said-asks';
import { offered } from '../../common/between/file-out';
import { shownName } from '../../common/library/files-view';
import { taskAt } from './FreeFor';
import { mentionParts } from './messages-view';

/** How old a message may be and still be asking, and how many at once get an offer. */
const FRESH = 3 * 86_400_000;
const MOST = 2;

export interface Offer { ask?: SaidAsk; /** A task for the day its deadline is, and what the button says. */ task?: { text: string; due: string; time?: string; label: string }; file?: FoundEntry }

/** The messages still waiting on the person: to them (alone with someone, or named), fresh, and nothing said since. */
export function waiting(list: readonly ChatMessage[], kind: ChatChannel['kind'], me: string | null, now = Date.now()): ChatMessage[] {
  let mine = -1;
  list.forEach((m, i) => { if (m.author.me) mine = i; });
  return list.slice(mine + 1)
    .filter((m) => !m.mobius && !m.file && now - m.at < FRESH && (kind === 'direct' || mentionParts(m.text, me).mine))
    .slice(-MOST);
}

/** "Task for Thursday": it says a reminder only where Tasks gives one, which takes a time. */
export function dayWords(day: SaidDay, now: Date): string {
  const near = dueLabel(day.due, now).text;
  const on = /^(?:Today|Tomorrow)$/.test(near) ? near.toLowerCase() : (localDate(day.due).getTime() - now.getTime()) / 86_400_000 < 6 ? formatWith(localDate(day.due), { weekday: 'long' }) : near;
  return day.time ? `Remind me ${on} at ${timeWords(day.time, now)}` : `Task for ${on}`;
}

const SENDS = /\b(?:send|share|attach|forward|bring|upload|post)\b/i;
/** What says nothing about which file is meant. */
const PLAIN = new Set(['untitled', 'note', 'notes', 'page', 'sheet', 'sheets', 'file', 'files', 'photo', 'picture', 'image', 'document', 'doc', 'deck', 'slides', 'new', 'copy', 'a', 'an', 'the', 'of', 'for', 'and', 'to', 'in', 'on']);
const wordsIn = (text: string) => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

/** Whether its words ask for something to be sent. */
export const asksForFile = (text: string): boolean => SENDS.test(text);

/** The file a message asks for by name: every word of its name is in the message, and at least one says which. The longest name wins, then the newest. */
export function fileAsked(text: string, recent: readonly FoundEntry[]): FoundEntry | undefined {
  if (!asksForFile(text)) return undefined;
  const said = new Set(wordsIn(text));
  let best: { entry: FoundEntry; words: number } | undefined;
  for (const entry of offered(recent, 'any')) {
    const name = wordsIn(shownName(entry).replace(/\.[a-z0-9]{1,5}$/i, ''));
    const telling = name.filter((w) => !PLAIN.has(w) && w.length > 2 && !SENDS.test(w));
    if (telling.length === 0 || !name.every((w) => said.has(w))) continue;
    if (!best || name.length > best.words) best = { entry, words: name.length };
  }
  return best?.entry;
}

/** What to offer under one message; null when its words ask for nothing Mobius can help with. */
export function offerFor(text: string, sent: Date, recent: readonly FoundEntry[], now = new Date()): Offer | null {
  // "By Thursday at 3pm" is when something is due, not an hour of yours that is asked for.
  const day = daysSaid(text, sent).find((d) => d.due >= isoDay(now));
  const ask = saidAsks(text, sent, now).find((a) => !(day && day.from < a.to && day.to > a.from));
  const file = fileAsked(text, recent);
  if (!ask && !day && !file) return null;
  return {
    ...(ask ? { ask } : {}),
    ...(day ? { task: { text: taskAt(text, text.slice(day.from, day.to), day.due, sent), due: day.due, ...(day.time ? { time: day.time } : {}), label: dayWords(day, now) } } : {}),
    ...(file ? { file } : {}),
  };
}
