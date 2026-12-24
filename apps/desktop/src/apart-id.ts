/**
 * Ids for new things kept in an app's lists (a sticky note, a track, a wall). They are counted, so they stay short to
 * read: `s3`. Counting alone gives two people who add something at the same moment one id for two things, and what
 * points at it (an arrow, a group, automation) then points at the wrong one. So while this workspace syncs with other
 * computers, each id ends in a few letters of its own: `s3kqzw`.
 */
let apart = false;

export function keepIdsApart(on: boolean): void {
  apart = on;
}

/** Whether this workspace syncs with other computers now. */
export const syncing = (): boolean => apart;

/** Keeps ids apart while sync with a Mobius server is on, from the window's start. */
export function followSync(): void {
  const sync = window.mobius?.serverSync;
  void sync?.status().then((s) => keepIdsApart(s.on), () => undefined);
  sync?.onChanged((s) => keepIdsApart(s.on));
}

function tail(): string {
  if (!apart) return '';
  return Array.from(crypto.getRandomValues(new Uint8Array(4)), (b) => String.fromCharCode(97 + (b % 26))).join('');
}

/** An id `used` does not have: `prefix`, then a number counted up from `from`. */
export function apartId(prefix: string, from: number, used: { has(id: string): boolean }): string {
  for (let n = from; ; n++) {
    const id = `${prefix}${n}${tail()}`;
    if (!used.has(id)) return id;
  }
}
