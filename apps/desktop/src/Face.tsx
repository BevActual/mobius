/**
 * Someone's face wherever they turn up: their photo from the address book, else their initials on a colour that is
 * always theirs. Contacts and Messages draw people with it, so a person looks the same in both.
 */
import { useSyncExternalStore, useState } from 'react';
import { isNotesFailure } from '@mobius/shared';
import { initialsOf } from './apps/contacts/contacts-logic';

/** The colour someone keeps everywhere, from their name. */
export const hueOf = (name: string) => [...name].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) % 360, 7);

let photos: ReadonlyMap<string, string> = new Map();
let readAt = 0;
const heard = new Set<() => void>();
/** The address book's photos by name, read again at most once a minute. */
function readPhotos() {
  if (Date.now() - readAt < 60_000) return;
  readAt = Date.now();
  void window.mobius?.contacts?.list?.().then((list) => {
    if (isNotesFailure(list)) return;
    photos = new Map(list.filter((c) => c.photo).map((c) => [c.name.trim().toLowerCase(), c.photo]));
    heard.forEach((f) => f());
  }).catch(() => undefined);
}
const listen = (f: () => void) => { heard.add(f); readPhotos(); return () => { heard.delete(f); }; };

export function Face({ name, photo, size = 32, className }: { name: string; /** Their photo, where it is known; the address book is asked otherwise. */ photo?: string; size?: number; className?: string }) {
  const known = useSyncExternalStore(listen, () => photos);
  const [broken, setBroken] = useState('');
  const src = photo ?? known.get(name.trim().toLowerCase()) ?? '';
  const hue = hueOf(name);
  const cls = className ? `face ${className}` : 'face';
  return src && broken !== src
    ? <img className={cls} data-person={name} src={src} alt="" width={size} height={size} onError={() => setBroken(src)} />
    : <span className={cls} data-person={name} aria-hidden="true" style={{ width: size, height: size, fontSize: size * 0.38, background: `oklch(0.9 0.05 ${hue})`, color: `oklch(0.38 0.08 ${hue})` }}>{initialsOf(name)}</span>;
}
