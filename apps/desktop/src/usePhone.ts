import { useEffect, useRef } from 'react';
import type { Ready } from './foresight';

/** Answers the phones the person connected, in the main window alone (docs/design/phone.md). Its code loads with the first question. */
export function usePhone(active: boolean, onMoved: (to: Ready['work']['type']) => void): void {
  const moved = useRef(onMoved);
  moved.current = onMoved;
  useEffect(() => {
    const phone = window.mobius.phone;
    if (!active || !phone) return undefined;
    const code = () => import('./phone-answers');
    let once: ReturnType<Awaited<ReturnType<typeof code>>['onceEach']> | undefined;
    return phone.onAsked(({ id, phone: name, ask }) => {
      void code().then(async ({ answerPhone, onceEach }) => {
        once ??= onceEach();
        await phone.answer(id, await once(name, ask, () => answerPhone(ask, () => phone.body(id), window.mobius, (to) => moved.current(to))));
      }).catch(() => phone.answer(id, { error: 'Something went wrong on your computer.' })).catch(() => undefined);
    });
  }, [active]);
}
