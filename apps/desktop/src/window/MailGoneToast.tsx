import { useEffect, useState } from 'react';
import { MAIL_GONE, goneWords, serverWords, type MailGone } from '../apps/mail/mail-gone';
import { Button, Dialog, UndoToast } from '../ui';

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
  const [details, setDetails] = useState(false);
  const away = (one: MailGone) => setSaid((all) => all.filter((g) => g !== one));
  useEffect(() => {
    if (!now || now.problem) return undefined;
    const t = window.setTimeout(() => away(now), SHOWN_MS);
    return () => window.clearTimeout(t);
  }, [now]);
  if (!now) return null;
  const raw = serverWords(now.problem);
  const toDraft = () => { setDetails(false); away(now); onDraft(now.id); };
  if (details && raw) {
    return (
      <Dialog open onOpenChange={(o) => { if (!o) setDetails(false); }} title="What the mail server said" description={goneWords(now)}
        actions={<><Button onClick={() => setDetails(false)}>Close</Button><Button kind="primary" onClick={toDraft}>Open draft</Button></>}>
        <p className="mail-gone-said">{raw}</p>
      </Dialog>
    );
  }
  // The server's own words are a press away; the line itself says it plainly.
  return <UndoToast key={now.id} text={goneWords(now)} {...(raw ? { onOpen: toDraft, undoLabel: 'Details', onUndo: () => setDetails(true) } : now.problem ? { undoLabel: 'Open draft', onUndo: toDraft } : {})} onDismiss={() => away(now)} />;
}
