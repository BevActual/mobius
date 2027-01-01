import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { ChatChannel, ChatMessage, FoundEntry } from '@mobius/shared';
import { shownName } from '../../common/library/files-view';
import type { PickedAsk } from './FreeFor';
import { asksForFile, offerFor, waiting, type Offer } from './messages-do';
import { messagePieces, plainText } from './messages-text';
import { myName } from './messages-view';

const wordsOf = (m: ChatMessage) => plainText(messagePieces(m.text));
/** The most recent files a message's words are held against. */
const RECENT = 300;

/** What stands under the messages that wait on the person (messages-do.ts), by message id. */
export function useOffers(list: readonly ChatMessage[], kind: ChatChannel['kind'] | null, { on, files }: { on: boolean; /** Files can be sent here. */ files: boolean }): ReadonlyMap<string, Offer> {
  const asking = useMemo(() => (on && kind ? waiting(list, kind, myName(list)) : []), [on, kind, list]);
  const wants = files && asking.some((m) => asksForFile(m.text));
  const [recent, setRecent] = useState<readonly FoundEntry[]>([]);
  useEffect(() => {
    if (!wants) return undefined;
    let live = true;
    void window.mobius.files?.recent?.(RECENT).then((got) => { if (live && 'entries' in got) setRecent(got.entries); }).catch(() => undefined);
    return () => { live = false; };
  }, [wants]);
  return useMemo(() => new Map(asking.flatMap((m) => { if (m.call) return []; /* A call carries its own. */ const o = offerFor(wordsOf(m), new Date(m.at), wants ? recent : []); return o ? [[m.id, o] as const] : []; })), [asking, wants, recent]);
}

const Chip = ({ icon, title, onPress, children }: { icon: ReactNode; title: string; onPress: (at: () => DOMRect) => void; children: ReactNode }) => {
  const me = useRef<HTMLButtonElement>(null);
  return <button ref={me} type="button" title={title} onClick={() => { const at = me.current!.getBoundingClientRect(); onPress(() => me.current?.getBoundingClientRect() ?? at); }}><svg viewBox="0 0 20 20" aria-hidden="true">{icon}</svg><span>{children}</span></button>;
};

/** The buttons themselves: one or two, soft, under the message. */
export function Offers({ m, offer, onAsk, onTask, onFile }: { m: ChatMessage; offer: Offer; onAsk?: (p: PickedAsk) => void; onTask?: (task: NonNullable<Offer['task']>) => void; onFile: (file: FoundEntry) => void }) {
  const { ask, task, file } = offer;
  const chips = [
    file && <Chip key="file" title="Asks before it is sent" onPress={() => onFile(file)} icon={<path d="M12.500 6 7.400 11.100a1.600 1.600 0 0 0 2.300 2.300l5-5a3.200 3.200 0 0 0-4.500-4.500l-5 5a4.800 4.800 0 0 0 6.800 6.800l4-4" />}>Send {shownName(file)}…</Chip>,
    ask && onAsk && <Chip key="ask" title="Looks at your calendar" onPress={(where) => onAsk({ ask, who: m.author.name, where })} icon={<><circle cx="10" cy="10" r="6.500" /><path d="M10 6.500V10l2.500 1.500" /></>}>See if you’re free</Chip>,
    task && onTask && <Chip key="task" title={task.text} onPress={() => onTask(task)} icon={<><rect x="3.500" y="4.500" width="13" height="12" rx="2.500" /><path d="M3.500 8.500h13M7 2.800v3M13 2.800v3" /></>}>{task.label}</Chip>,
  ].filter(Boolean).slice(0, 2);
  return chips.length ? <div className="messages-offers" role="group" aria-label={`For ${m.author.name}’s message`}>{chips}</div> : null;
}
