import type { WatchTold } from '@mobius/shared';
import { appForFile, openFile } from '../between/open-file';
import type { HubTarget } from '../work/search-hub';
import { targetOfTold } from './watches';

/** Opens the list of what Mobius watches for, over the Desk. */
export const WATCHING = 'mobius:watching';

export interface ToldWays { openTarget(target: HubTarget): void; composeTo(email: string): void; openChangedFile(path: string): void; setToast(said: string): void }

/** Opens what a told one is about, from Needs you and from its notification, and takes it away as read. */
export async function openTold(t: WatchTold, w: ToldWays): Promise<void> {
  const api = window.mobius.watches, file = t.open?.file, target = targetOfTold(t);
  if (t.blind) window.dispatchEvent(new Event(WATCHING));
  else if (t.open?.from) w.composeTo(t.open.from); // No answer came: a new message to them is begun.
  else if (target) w.openTarget(target);
  else if (file?.startsWith('files/')) w.openChangedFile(file);
  else if (file && appForFile(file)) {
    const got = await api?.file(t.id).catch(() => null);
    if (!got?.ok) { w.setToast(got?.error ?? 'That file could not be opened.'); return; }
    openFile({ name: got.name, base64: got.base64, from: `watch:${file}:${got.base64.length}`, into: 'From Files', first: 'This is a copy. The file that came stays as it is.' });
  } else if (file) { const r = await api?.show(t.id).catch(() => null); if (r && !r.ok) w.setToast(r.error); }
  await api?.read(t.id).catch(() => undefined);
}

/** A notification of one was clicked (`told`, its id): it opens as from Needs you. One Mobius can't see any more, or that was read since, is on the Desk. */
export async function openToldNotice(id: string, w: ToldWays, desk: () => void): Promise<void> {
  const t = (await window.mobius.watches?.list().catch(() => null))?.told.find((x) => x.id === id);
  if (t && !t.blind) await openTold(t, w); else desk();
}
