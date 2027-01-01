/**
 * The people used lately, first in the list (docs/design/contacts-app.md): written to, met, in a chat with, or reached
 * from their card here. Anything older than its limit is not lately, so with nothing recent there is no such list.
 */
import { useEffect, useRef, useState } from 'react';
import { isNotesFailure, type CalendarEvent, type Contact } from '@mobius/shared';
import { keyOf, type Correspondent } from '../../common/people/contacts-logic';
import { localDate } from '../../common/time/calendar-view';
import { plain, readChats, readEvents, type DirectChat } from './between';

const DAY = 86_400_000;
const USED = 'mobius.contacts.used';
/** How many are shown, and for how many days someone counts as used lately. */
export const LATELY = 5;
const DAYS = 45;

export function usedAt(): Record<string, number> {
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(USED) ?? '{}');
    return kept && typeof kept === 'object' && !Array.isArray(kept) ? Object.fromEntries(Object.entries(kept).filter((e): e is [string, number] => typeof e[1] === 'number')) : {};
  } catch { return {}; }
}
/** Someone was called, written to or invited from their card: a call leaves no other trace here. */
export function noteUsed(p: Contact, now = Date.now()): void {
  const kept = Object.entries({ ...usedAt(), [keyOf(p)]: now }).sort((a, b) => b[1] - a[1]).slice(0, 50);
  try { localStorage.setItem(USED, JSON.stringify(Object.fromEntries(kept))); } catch { /* No room: the list goes by mail, meetings and chats. */ }
}

/** Their keys, the newest first. */
export function latelyOf(people: readonly Contact[], from: { wrote: readonly Correspondent[]; events: readonly CalendarEvent[]; chats: readonly DirectChat[]; used: Readonly<Record<string, number>> }, now: Date): string[] {
  const last = new Map<string, number>();
  const byEmail = new Map<string, number>();
  const see = (at: Map<string, number>, key: string, ms: number) => { if (ms <= now.getTime() && ms > now.getTime() - DAYS * DAY && ms > (at.get(key) ?? 0)) at.set(key, ms); };
  for (const c of from.wrote) see(byEmail, c.email.trim().toLowerCase(), c.lastMs);
  for (const e of from.events) for (const p of [...(e.attendees ?? []), ...(e.organizer ? [e.organizer] : [])]) see(byEmail, p.email.trim().toLowerCase(), localDate(e.start).getTime());
  for (const p of people) {
    const key = keyOf(p);
    for (const e of p.emails) see(last, key, byEmail.get(e.value.trim().toLowerCase()) ?? 0);
    see(last, key, from.used[key] ?? 0);
  }
  // A chat has only a name, so it counts for someone whose whole name nobody else here has.
  const named = new Map<string, Contact | null>();
  if (from.chats.length) for (const p of people) { const n = plain(p.name); if (n.includes(' ')) named.set(n, named.has(n) ? null : p); }
  for (const c of from.chats) { const p = named.get(plain(c.name)); if (p) see(last, keyOf(p), c.last); }
  return [...last].sort((a, b) => b[1] - a[1]).slice(0, LATELY).map(([k]) => k);
}

let was: string[] | null = null;
/**
 * Who was used lately; null until it is known, which is never waited for longer than a moment. It is read when Contacts
 * opens or someone is added, not on each press or each new email, so nobody moves under the pointer.
 */
export function useLately(people: readonly Contact[] | null, on: boolean): string[] | null {
  const [found, setFound] = useState<string[] | null>(was);
  const now = useRef(people);
  now.current = people;
  const ready = people !== null;
  const count = people?.length ?? 0;
  useEffect(() => {
    if (!on || !ready) return undefined;
    let live = true;
    const wait = window.setTimeout(() => { if (live) setFound((f) => f ?? []); }, 400);
    const at = new Date(), used = usedAt();
    const wrote = window.mobius.mail?.correspondents?.().then((l) => (isNotesFailure(l) ? [] : l)).catch(() => []) ?? Promise.resolve([]);
    // Chats may be asked of a service far away: they count when they are there in time, and else the next time.
    const chatsNow = Promise.race([readChats(), new Promise<DirectChat[]>((done) => { window.setTimeout(() => done([]), 300); })]);
    void Promise.all([wrote, readEvents(at), chatsNow]).then(([w, events, chats]) => {
      if (!live) return;
      const of = (c: readonly DirectChat[]) => latelyOf(now.current ?? [], { wrote: w, events, chats: c, used }, at);
      setFound(of(chats));
      void readChats().then((all) => { was = of(all); });
    });
    return () => { live = false; window.clearTimeout(wait); };
  }, [on, ready, count]);
  return on ? found : [];
}
