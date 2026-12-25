import { useEffect, useState } from 'react';
import type { PageAsk, SitePermissionAsk, SitePermissionKind } from '@mobius/shared';

const THING: Record<Exclude<SitePermissionKind, 'notifications'>, string> = { camera: 'camera', microphone: 'microphone', screen: 'screen', location: 'location' };

const and = (items: string[]) => (items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`);

/** The site as a person reads it: its host, with the port when it has one (`meet.example.com`, `127.0.0.1:8080`). */
export function siteName(origin: string): string {
  try {
    return new URL(origin).host || origin;
  } catch {
    return origin;
  }
}

/** What a site wants, as a sentence ending: "use your camera and microphone", "show notifications", or both. */
export function wants(kinds: SitePermissionKind[]): string {
  const uses = kinds.filter((k): k is Exclude<SitePermissionKind, 'notifications'> => k !== 'notifications').map((k) => THING[k]);
  const parts: string[] = [];
  if (uses.length > 0) parts.push(`use your ${and(uses)}`);
  if (kinds.includes('notifications')) parts.push('show notifications');
  return parts.join(' and ');
}

/** The kinds a site kept, as a short line for Settings: "Camera allowed · Location blocked". */
export function keptLine(kinds: Partial<Record<SitePermissionKind, boolean>>): string {
  const label: Record<SitePermissionKind, string> = { camera: 'Camera', microphone: 'Microphone', screen: 'Screen', location: 'Location', notifications: 'Notifications' };
  return (Object.keys(label) as SitePermissionKind[]).filter((k) => kinds[k] !== undefined).map((k) => `${label[k]} ${kinds[k] ? 'allowed' : 'blocked'}`).join(' · ');
}

/** The requests waiting for an answer, kept up to date from the host. Empty outside the app. */
export function useSitePermissionsWaiting(): SitePermissionAsk[] {
  const api = window.mobius.sitePermissions;
  const [waiting, setWaiting] = useState<SitePermissionAsk[]>([]);
  useEffect(() => {
    if (!api) return undefined;
    let live = true;
    void api.waiting().then((w) => { if (live) setWaiting(w); }).catch(() => {});
    const off = api.onWaiting((w) => setWaiting(w));
    return () => { live = false; off(); };
  }, [api]);
  return waiting;
}

/** What pages are asking in a box of their own (alert, confirm, prompt, leave, sign in), from the host. Empty outside the app. */
export function usePageAsksWaiting(): PageAsk[] {
  const api = window.mobius.sitePermissions;
  const [waiting, setWaiting] = useState<PageAsk[]>([]);
  useEffect(() => {
    if (!api?.pageAsks || !api.onPageAsks) return undefined;
    let live = true;
    void api.pageAsks().then((w) => { if (live) setWaiting(w); }).catch(() => {});
    const off = api.onPageAsks((w) => setWaiting(w));
    return () => { live = false; off(); };
  }, [api]);
  return waiting;
}

/** The words a page ask leads with: who asks and what about, as the strip's text says it. */
export function pageAskLine(ask: PageAsk): string {
  switch (ask.kind) {
    case 'leave': return ask.reload ? 'Reload this page? Changes you made may not be saved.' : 'Leave this page? Changes you made may not be saved.';
    case 'signIn': return ask.proxy ? `The proxy ${ask.site} wants you to sign in` : `Sign in to ${ask.site}`;
    default: return ask.message ? `${ask.site} says: ${ask.message}` : `${ask.site} says`;
  }
}
