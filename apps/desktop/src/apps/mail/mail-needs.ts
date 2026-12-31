import type { MailCategory, MailDraft, MailMessage, MailPerson } from '@mobius/shared';
import { threadKey, threads, type Thread } from './mail-threads';

/**
 * The inbox as one list, with the Desk on (docs/design/mail.md, One list): what needs an answer first, then the other
 * mail, then what is folded into a row each. An email needs an answer when that is known, never guessed: a kept Get to
 * zero plan said so and nothing was sent in its conversation since, or a reply to it is written and not sent.
 */

/** Whether the inbox is shown so now, for its name in the bar. */
export const oneList = { on: false };

/** When something was last sent in each conversation, by its key. */
export function sentIn(sent: readonly MailMessage[]): ReadonlyMap<string, number> {
  const last = new Map<string, number>();
  for (const m of sent) { const key = threadKey(m); last.set(key, Math.max(last.get(key) ?? 0, m.dateMs)); }
  return last;
}

/** The reply written to a conversation and not sent, one of yours before one of Mobius's. One left to Send later is finished. */
export function readyFor(t: Pick<Thread, 'messages'>, drafts: readonly MailDraft[]): MailDraft | undefined {
  const mine = drafts.filter((d) => d.replyTo && !d.sendAtMs && t.messages.some((m) => m.id === d.replyTo));
  return mine.find((d) => d.by === 'you') ?? mine[0];
}

export function needsAnswer(t: Thread, drafts: readonly MailDraft[], sent: ReadonlyMap<string, number>): boolean {
  return readyFor(t, drafts) !== undefined || t.messages.some((m) => m.needsReply === true && m.dateMs > (sent.get(t.key) ?? 0));
}

/** What the list shows: the other mail, with what needs an answer from anywhere in the inbox, newest first. */
export function withAsks(shown: readonly MailMessage[], inbox: readonly MailMessage[], drafts: readonly MailDraft[], sent: ReadonlyMap<string, number>): MailMessage[] {
  const there = new Set(shown.map((m) => m.id));
  const more = threads(inbox).filter((t) => needsAnswer(t, drafts, sent)).flatMap((t) => t.messages).filter((m) => !there.has(m.id));
  return more.length === 0 ? [...shown] : [...shown, ...more].sort((a, b) => b.dateMs - a.dateMs);
}

/** What needs an answer before the rest, each in the order it came; `asks` is how many do. */
export function asksFirst(rows: readonly Thread[], drafts: readonly MailDraft[], sent: ReadonlyMap<string, number>): { rows: Thread[]; asks: number } {
  const asks = rows.filter((t) => needsAnswer(t, drafts, sent));
  return { rows: [...asks, ...rows.filter((t) => !asks.includes(t))], asks: asks.length };
}

/** Mail folded into one row: one of the inbox's own splits, or a label. */
export interface Folded { split?: string; label?: MailCategory; faces: MailPerson[]; unread: number }

const about = (list: readonly MailMessage[]): Pick<Folded, 'faces' | 'unread'> => {
  const faces: MailPerson[] = [];
  for (const m of list) if (faces.length < 3 && !faces.some((p) => p.email === m.from.email)) faces.push(m.from);
  return { faces, unread: list.filter((m) => !m.seen).length };
};

/** The rows at the list's end. An own split always has one, a label only while it holds mail. `found` is each split's mail. */
export function foldedOf(inbox: readonly MailMessage[], splits: readonly { name: string }[], found: readonly (readonly MailMessage[])[]): Folded[] {
  const taken = new Set<string>();
  const own = splits.map((s, i): Folded => {
    const list = (found[i] ?? []).filter((m) => !taken.has(m.id));
    for (const m of list) taken.add(m.id);
    return { split: s.name, ...about(list) };
  });
  const labels = (['transactions', 'updates'] as const).map((label): Folded & { some: boolean } => {
    const list = inbox.filter((m) => m.category === label && !taken.has(m.id));
    return { label, ...about(list), some: list.length > 0 };
  }).filter((f) => f.some).map(({ some: _some, ...f }) => f);
  return [...own, ...labels];
}
