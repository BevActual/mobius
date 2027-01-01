import { isNotesFailure, type MailMessage } from '@mobius/shared';

/** What Mail knows around a sender, read from all mail: earlier messages from them, and when you last wrote. */
export interface SenderMail { earlier: number; wrote: number | null }
export const NO_SENDER_MAIL: SenderMail = { earlier: 0, wrote: null };
/** How long a message waits for it before it is shown, so that it doesn't push the message down after. */
const WAIT_MS = 200;

const known = new Map<string, SenderMail>();
const keyOf = (email: string, id: string) => `${email.trim().toLowerCase()} ${id}`;
/** As it was found last, for the first frame. */
export const senderMailNow = (email: string, id: string): SenderMail => known.get(keyOf(email, id)) ?? NO_SENDER_MAIL;

export function senderMail(all: readonly MailMessage[], email: string, id: string): SenderMail {
  const who = email.trim().toLowerCase(), self = all.find((m) => m.id === id);
  return {
    earlier: all.filter((m) => m.id !== id && m.box === 'inbox' && m.from.email.toLowerCase() === who && (!self || m.dateMs < self.dateMs)).length,
    wrote: all.filter((m) => m.box === 'sent' && m.to.some((p) => p.email.toLowerCase() === who)).reduce<number | null>((at, m) => (at === null || m.dateMs > at ? m.dateMs : at), null),
  };
}

export async function findSenderMail(email: string, id: string): Promise<SenderMail> {
  const who = email.trim().toLowerCase(), all = who ? await window.mobius.mail?.list('all', 'all', who).catch(() => null) : null;
  if (!all || isNotesFailure(all)) return senderMailNow(email, id);
  const found = senderMail(all, email, id);
  known.set(keyOf(email, id), found);
  if (known.size > 200) known.delete(known.keys().next().value!);
  return found;
}

/** Found before the message is shown, unless that takes too long. */
export const senderMailSoon = (email: string, id: string): Promise<unknown> =>
  known.has(keyOf(email, id)) ? Promise.resolve() : Promise.race([findSenderMail(email, id), new Promise((done) => { window.setTimeout(done, WAIT_MS); })]);
