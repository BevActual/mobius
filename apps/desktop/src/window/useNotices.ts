import { useEffect, useRef } from 'react';
import { noticeOf, type PreferencesSettings } from '@mobius/shared';
import { conversationKey, messagesPrefs } from '../apps/messages/messages-prefs';
import { WORK_WINDOW } from './parts';
import { mailSaid, messagesSaid } from './notices';

/** Services are asked this often for new messages, and only while Mobius is in the background. Mail comes by itself. */
const LOOK_MS = 60_000;

/** New mail and new messages, told by the system while Mobius is in the background (Settings, Notifications, By app). */
export function useNotices(preferences: PreferencesSettings): void {
  const now = useRef(preferences);
  now.current = preferences;
  useEffect(() => {
    const api = window.mobius.mail, tell = window.mobius.notices?.remind;
    // Said once: by the main window.
    if (!api || !tell || WORK_WINDOW) return undefined;
    let known: Set<string> | null = null, running = Promise.resolve();
    const look = async () => {
      const inbox = await api.list('inbox', 'all', '').catch(() => null);
      if (!Array.isArray(inbox)) return;
      const before = known;
      known = new Set(inbox.map((m) => m.id));
      const { mailNoticesFrom } = now.current;
      if (document.hasFocus() || noticeOf(now.current, 'mail') === 'off' || !before) return;
      const book = mailNoticesFrom === 'everyone' ? null : await window.mobius.contacts?.list().catch(() => null);
      const people = mailNoticesFrom === 'everyone' ? null : new Set((Array.isArray(book) ? book : []).flatMap((c) => c.emails.map((e) => e.value.trim().toLowerCase())));
      const said = mailSaid(inbox, before, people);
      if (said) void tell(said.title, said.body, 'mail', said.open).catch(() => undefined);
    };
    // One after another, or two that cross would both call the same mail new.
    const again = () => { running = running.then(look, look); };
    again();
    return api.onChanged(again);
  }, []);
  useEffect(() => {
    const api = window.mobius.messages, tell = window.mobius.notices?.remind;
    if (!api || !tell || WORK_WINDOW) return undefined;
    let gone = false, busy = false;
    const before = new Map<string, { unread: number; mentions: number }>();
    const look = async () => {
      // In front, Messages keeps itself up to date; what it shows then is not news a minute later.
      if (busy || noticeOf(now.current, 'messages') === 'off') return;
      if (document.hasFocus()) { before.clear(); return; }
      busy = true;
      try {
        const accounts = await api.accounts();
        if (!Array.isArray(accounts)) return;
        const all = (await Promise.all(accounts.map((a) => api.channels(a.id).catch(() => null)))).flatMap((got) => (Array.isArray(got) ? got : []));
        if (gone) return;
        const said = messagesSaid(all, before, messagesPrefs().muted, now.current.messagesNoticesFrom === 'direct');
        for (const c of all) before.set(conversationKey(c.account, c.id), { unread: c.unread, mentions: c.mentions });
        if (said && !document.hasFocus()) void tell(said.title, said.body, 'messages', said.open).catch(() => undefined);
      } catch { /* looked at again in a minute */ } finally { busy = false; }
    };
    const off = [api.onChanged(() => void look())];
    const blur = () => void look();
    window.addEventListener('blur', blur);
    const timer = window.setInterval(() => void look(), LOOK_MS);
    return () => { gone = true; window.clearInterval(timer); window.removeEventListener('blur', blur); for (const stop of off) stop?.(); };
  }, []);
}
