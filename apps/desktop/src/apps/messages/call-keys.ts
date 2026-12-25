import type { MessagesCallKey } from '@mobius/shared';

/**
 * End-to-end keys for a team call (docs/design/mobius-team-chat.md, "Calls"). Each person in a call has their own key:
 * it is made on this computer, sent into the room's encrypted chat (callKey), and read back by everyone else
 * (callKeys). When someone leaves, everyone still in the call makes a new key, so the person who left can't listen on.
 * The call server only ever carries sealed audio and video.
 */

/** A new key for this computer: 32 random bytes, base64. */
export function newCallKey(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}

/** A base64 key as bytes. */
export function keyBytes(key: string): Uint8Array {
  const s = atob(key);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i += 1) out[i] = s.charCodeAt(i);
  return out;
}

/**
 * The keys to give the call: each other person's newest key, where it is not the one already given. `applied` is
 * identity -> key as last given; `me` is this computer's own identity, whose key is given when it is made.
 */
export function keysToApply(keys: readonly MessagesCallKey[], applied: ReadonlyMap<string, string>, me: string): MessagesCallKey[] {
  const newest = new Map<string, MessagesCallKey>();
  for (const k of keys) {
    if (!k.identity || !k.key || k.identity === me) continue;
    const had = newest.get(k.identity);
    if (!had || k.at > had.at) newest.set(k.identity, k);
  }
  return [...newest.values()].filter((k) => applied.get(k.identity) !== k.key);
}

/** Whether anyone in `before` is gone from `now`: then this computer makes a new key. */
export function someoneLeft(before: ReadonlySet<string>, now: ReadonlySet<string>): boolean {
  for (const id of before) if (!now.has(id)) return true;
  return false;
}

/** Whether anyone in `now` wasn't in `before`: then their key is read at once rather than at the next look. */
export function someoneCame(before: ReadonlySet<string>, now: ReadonlySet<string>): boolean {
  for (const id of now) if (!before.has(id)) return true;
  return false;
}

/** How long a call has run, as the bar shows it: 0:42, 12:05, 1:02:09. */
export function callTime(ms: number): string {
  const all = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(all / 3600);
  const m = Math.floor((all % 3600) / 60);
  const s = all % 60;
  const two = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${two(m)}:${two(s)}` : `${m}:${two(s)}`;
}
