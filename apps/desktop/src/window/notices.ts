import type { ChatChannel, MailMessage } from '@mobius/shared';
import { conversationKey } from '../apps/messages/messages-prefs';

/** A notice says who wrote, never what: it can show on a lock screen. */
export interface Said { title: string; body: string }

const names = (all: readonly string[]): string => {
  const one = [...new Set(all.map((n) => n.trim()).filter(Boolean))];
  return one.length <= 2 ? one.join(' and ') : `${one.slice(0, 2).join(', ')} and ${one.length - 2} more`;
};

/** What came to the inbox since `known`, from the people worth telling about. Nothing the first time it is looked at. */
export function mailSaid(inbox: readonly MailMessage[], known: ReadonlySet<string> | null, people: ReadonlySet<string> | null): Said | null {
  if (!known) return null;
  const fresh = inbox.filter((m) => !m.seen && !m.archived && !m.trashed && !known.has(m.id) && (!people || people.has(m.from.email.trim().toLowerCase())));
  if (fresh.length === 0) return null;
  const who = names(fresh.map((m) => m.from.name || m.from.email));
  return fresh.length === 1 ? { title: who, body: 'New mail' } : { title: `${fresh.length} new emails`, body: `From ${who}` };
}

/** The conversations with more unread than `before` had; `direct` keeps those to the person alone and those that name them. */
export function messagesSaid(now: readonly ChatChannel[], before: ReadonlyMap<string, { unread: number; mentions: number }>, muted: readonly string[], direct: boolean): Said | null {
  const more = now.filter((c) => {
    const key = conversationKey(c.account, c.id), was = before.get(key);
    if (!was || muted.includes(key) || c.said?.me) return false;
    return direct && c.kind !== 'direct' ? c.mentions > was.mentions : c.unread > was.unread;
  });
  if (more.length === 0) return null;
  const who = names(more.map((c) => c.name));
  return { title: more.length === 1 ? who : 'New messages', body: more.length === 1 ? 'New message' : `In ${who}` };
}
