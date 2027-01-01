import { useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { ConversationMenu } from '../../mobius/ConversationMenu';
import { botFromConversation } from '../../apps/home/bot-view';
import { Confirm, Menu, type MenuEntry } from '../../ui';
import type { MadeCard } from '@mobius/shared';
import { ShownAbove } from '../../common/made/made-data';
import { DeskAbout, type AboutCard } from './DeskAbout';
import { DeskBack } from './DeskBack';
import { Dots } from './DeskParts';
import { ThingCard } from './DeskOverview';
import { useGrowing } from './desk-glide';
import { growFrom, moveOn, type Places } from './desk-motion';
import type { DeskThing } from './desk-view';
import type { DeskWindow } from './DeskLayer';
import { firstWords } from './desk-threads';
import type { DeskThreadState } from './useDeskThread';

/** The bar of a thread opened as a page: back to the space, the thread's name with every other under it, a new one, and the space it is in: that space's rules count in it. */
export function ThreadBar({ w, thread, back }: { w: DeskWindow; thread: DeskThreadState; back: { waiting: number; menu: readonly MenuEntry[]; keys?: string; findKeys?: string } }) {
  const { conversation, homeTab, workProjects, projects, archive } = w, put = archive.archived.includes(conversation.id);
  const inside = workProjects.find((p) => p.threads?.includes(conversation.id));
  const info = conversation.list.find((c) => c.id === conversation.id), [deleting, setDeleting] = useState(false);
  // The New agent page opens filled in from the thread.
  const makeAgent = async () => {
    const first = (await window.mobius.agent.history(conversation.id).catch(() => [])).find((m) => m.role === 'user');
    w.setAgentView({ kind: 'new', draft: botFromConversation(info?.title ?? '', first?.role === 'user' ? first.text : null) });
    w.setSideMode('bots');
  };
  const moves: MenuEntry[] = conversation.state.items.length === 0 ? [] : [
    ...workProjects.filter((p) => p !== inside).map((p) => ({ label: `Put in ${p.name}`, run: () => void projects.addThread(p.id, conversation.id) })),
    ...(inside ? [{ label: `Take out of ${inside.name}`, separated: workProjects.length > 1, run: () => void projects.removeThread(inside.id, conversation.id) }] : []),
    ...(info ? [...(archive.archive ? [{ label: put ? 'Bring back' : 'Archive', separated: workProjects.length > 0, run: () => archive.archive?.(conversation.id, !put) }] : []), { label: 'Make into an agent', run: () => void makeAgent() }, { label: 'Delete…', danger: true, separated: true, run: () => setDeleting(true) }] : []),
  ];
  return (
    <div className="dk-thread-bar">
      <DeskBack w={w} {...back} />
      <ConversationMenu asTitle conversations={conversation.list} active={conversation.id} onSelect={conversation.select} onNew={() => homeTab.current()} look={thread.look} />
      <button type="button" className="dk-round" aria-label="New thread" title={`New thread${thread.look.newKeys ? ` (${thread.look.newKeys})` : ''}`} onClick={() => homeTab.current()}>
        <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M15.500 10.500v4a1.500 1.500 0 0 1-1.500 1.500H6a1.500 1.500 0 0 1-1.500-1.500V6.500A1.500 1.500 0 0 1 6 5h4M9 11.500l.4-2 5.800-5.800 1.600 1.600L11 11.100z" /></svg>
      </button>
      {moves.length > 0 && <Menu label="More for this thread" align="end" entries={moves} trigger={<button type="button" className="dk-round" aria-label="More for this thread" title="More for this thread"><Dots /></button>} />}
      <Confirm open={deleting} title={`Delete “${info?.title.trim() || 'New thread'}”?`} description="The thread goes. What was made in it stays where it is." action="Delete thread" permanent
        onConfirm={() => { const id = conversation.id; setDeleting(false); homeTab.current(); void conversation.remove(id).then((error) => { if (error) w.setToast(error); }); }} onCancel={() => setDeleting(false)} />
    </div>
  );
}

/**
 * The thread itself, one message box and one list of messages whichever way it shows: over the Desk where it was asked,
 * or as a page with what it is about beside it.
 */
export function DeskThread({ w, thread, panel, open, from, about, onPut }: { /** The card the answer grew out of. */ about: AboutCard | null; /** Takes its changed version. */ onPut: (card: MadeCard) => void; w: DeskWindow; thread: DeskThreadState; panel: ReactNode; open: (t: DeskThing) => void; /** Where the Desk's cards stood when the answer became a page. */ from: RefObject<Places | null> }) {
  const { shape, things } = thread;
  const box = useRef<HTMLElement>(null), beside = useRef<HTMLElement>(null), was = useRef<{ shape: string; at: DOMRect | null }>({ shape, at: null });
  useLayoutEffect(() => {
    if (was.current.shape === 'card' && shape === 'page') { growFrom(box.current, was.current.at); moveOn(beside.current, from.current ?? new Map()); }
    from.current = null;
    // Opened from a row or a card: the keys are in its message box, which could not take them while it was out of sight.
    if (was.current.shape === 'none' && shape !== 'none') w.setFocusToken((n) => n + 1);
    was.current = { shape, at: null };
  }, [shape, from]); // eslint-disable-line react-hooks/exhaustive-deps
  useGrowing(box, shape === 'card');
  const { items, busy } = w.conversation.state, [left, setLeft] = useState<string | null>(null);
  // Its name once it has one of its own: until then it is the question right under it.
  const name = w.conversation.list.find((c) => c.id === w.conversation.id)?.title ?? '';
  return (
    <div className="dk-hand" data-shape={shape} hidden={shape === 'none'}>
      <section ref={box} className="dk-thread" data-about={about ? '' : undefined} data-begun={items.length > 0 || undefined} aria-label={shape === 'card' ? 'Your answer' : 'Thread'}>
        {shape === 'card' && (
          // The card grows upwards while an answer comes in: a press that began on a button stays that button's.
          <header className="dk-thread-head" onPointerDown={(e) => (e.target as Element).closest('button')?.setPointerCapture(e.pointerId)}>
            <b hidden={about !== null}>{thread.agent ?? (firstWords(w.conversation.state.items).startsWith(name.replace(/(…|\.\.\.)$/, '').trim()) ? '' : name)}</b>
            <button type="button" className="dk-round" aria-label="Open as a page" title="Open as a page" onClick={() => { was.current.at = box.current!.getBoundingClientRect(); thread.open(); w.setFocusToken((n) => n + 1); }}>
              <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M12 4.500h3.500V8M15.500 4.500l-4.500 4.500M8 15.500H4.500V12M4.500 15.500 9 11" /></svg>
            </button>
            <button type="button" className="dk-round" aria-label="Close" title="Close (Esc)" onClick={thread.close}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="m5.500 5.500 9 9M14.500 5.500l-9 9" /></svg></button>
          </header>
        )}
        {about && <DeskAbout key={about.key} about={about} items={items} busy={busy} left={left} onLeave={setLeft} onPut={onPut} />}
        <ShownAbove.Provider value={about?.put ? about.title : null}>{panel}</ShownAbove.Provider>
      </section>
      {shape === 'page' && things.length > 0 && (
        <aside ref={beside} className="dk-beside" aria-label="In this thread">
          <h2 data-fades>In this thread</h2>
          <div className="dk-beside-cards">{things.map(({ thing, changed }) => <ThingCard key={thing.key} thing={thing} w={w} open={() => open(thing)} mark={changed ? <span className="dk-changed">Changed</span> : undefined} />)}</div>
        </aside>
      )}
    </div>
  );
}
