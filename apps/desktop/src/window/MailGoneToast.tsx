import { useEffect, useState } from 'react';
import { MAIL_GONE, goneWords, type MailGone } from '../apps/mail/mail-gone';
import { UndoToast } from '../ui';

const SHOWN_MS = 5000;

/** Says that a message has gone, in whatever app the person is by then. One that couldn't be sent stays until it is seen to. */
export function MailGoneToast({ onDraft }: { onDraft: (id: string) => void }) {
  const [said, setSaid] = useState<readonly MailGone[]>([]);
  useEffect(() => {
    // One that failed is never covered by one that went.
    const add = (gone: MailGone) => setSaid((all) => [...all.filter((g) => g.problem && g.id !== gone.id), gone].sort((a, b) => Number(Boolean(b.problem)) - Number(Boolean(a.problem))));
    const here = (e: Event) => add((e as CustomEvent<MailGone>).detail);
    window.addEventListener(MAIL_GONE, here);
    const off = window.mobius?.mail?.onGone?.(add);
    return () => { window.removeEventListener(MAIL_GONE, here); off?.(); };
  }, []);
  const now = said[0];
  const away = (one: MailGone) => setSaid((all) => all.filter((g) => g !== one));
  useEffect(() => {
    if (!now || now.problem) return undefined;
    const t = window.setTimeout(() => away(now), SHOWN_MS);
    return () => window.clearTimeout(t);
  }, [now]);
  if (!now) return null;
  return <UndoToast key={now.id} text={goneWords(now)} {...(now.problem ? { undoLabel: 'Open draft', onUndo: () => { away(now); onDraft(now.id); } } : {})} onDismiss={() => away(now)} />;
}
