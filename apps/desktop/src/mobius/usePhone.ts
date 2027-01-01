import { useEffect, useRef } from 'react';
import type { ConversationInfo } from '@mobius/shared';
import { useForesightState } from '../apps/home/foresight';
import { useWatches } from '../common/watch/watches';
import type { Moved } from './phone-apps';

interface About { conversations: readonly ConversationInfo[]; foresight: boolean; onMoved: (to: Moved) => void }

/** Whether something waits that didn't a moment ago. */
export const newlyWaiting = (was: ReadonlySet<string>, now: readonly string[]): boolean => now.some((k) => !was.has(k));

/** Answers the phones the person connected, and has them told when something new waits, in the main window alone
 * (docs/design/phone.md). The code that answers loads with the first question. */
export function usePhone(active: boolean, about: About): void {
  const latest = useRef(about);
  latest.current = about;
  useEffect(() => {
    const phone = window.mobius.phone;
    if (!active || !phone) return undefined;
    const code = () => import('./phone-answers');
    let once: ReturnType<Awaited<ReturnType<typeof code>>['onceEach']> | undefined;
    return phone.onAsked(({ id, phone: name, ask }) => {
      void code().then(async ({ answerPhone, onceEach }) => {
        once ??= onceEach();
        await phone.answer(id, await once(name, ask, () => answerPhone(ask, () => phone.body(id), window.mobius, { moved: (to) => latest.current.onMoved(to), foresight: latest.current.foresight })));
      }).catch(() => phone.answer(id, { error: 'Something went wrong on your computer.' })).catch(() => undefined);
    });
  }, [active]);

  const { ready } = useForesightState(), { told, ready: read } = useWatches();
  const keys = [...told.map((t) => `told:${t.id}`), ...about.conversations.filter((c) => c.waiting > 0).map((c) => `chat:${c.id}`), ...(about.foresight ? ready.map((r) => `ready:${r.id}`) : [])].join('\n');
  const known = useRef<ReadonlySet<string> | null>(null);
  useEffect(() => {
    if (!active || !read) return;
    const now = keys ? keys.split('\n') : [], was = known.current;
    known.current = new Set(now);
    // What waited already when Mobius opened isn't news, and someone looking at Mobius sees it here.
    if (was && newlyWaiting(was, now) && !document.hasFocus()) void window.mobius.phone?.tell().catch(() => undefined);
  }, [active, keys, read]);
}
