/** Being told when something waits. The phone's own maker passes the message on; it is empty, and always shows the same words. */
import type { Link } from './link';

interface Told { key: string; on: boolean }
const bytesOf = (key: string) => Uint8Array.from(atob(key.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

/** Whether this browser can be told at all. On an iPhone only the page on the Home Screen can. */
export const canBeTold = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

/** Whether to offer it: it can be, the person hasn't said no, and it isn't on already. Puts a changed address right. */
export async function offerToTell(link: Link): Promise<boolean> {
  if (!canBeTold() || Notification.permission === 'denied') return false;
  const now = await link.ask<Told>({ kind: 'notify' });
  if (Notification.permission !== 'granted') return true;
  const has = await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription();
  if (!has) return true;
  if (!now.on) return true;
  await link.ask({ kind: 'notify', endpoint: has.endpoint });
  return false;
}

/** Turns it on. Called from a press, or the phone doesn't ask its person. */
export async function beTold(link: Link): Promise<boolean> {
  if ((await Notification.requestPermission()) !== 'granted') return false;
  const { key } = await link.ask<Told>({ kind: 'notify' });
  const { pushManager } = await navigator.serviceWorker.ready;
  // One made for another computer has another key, and can't be used by this one.
  await (await pushManager.getSubscription())?.unsubscribe();
  const made = await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytesOf(key) });
  await link.ask({ kind: 'notify', endpoint: made.endpoint });
  return true;
}
