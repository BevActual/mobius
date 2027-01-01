import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { botOfConversation, MAIN_BOT_ID } from '@mobius/shared';
import type { ThreadsLook } from '../../mobius/ConversationMenu';
import { readItemChats } from '../../mobius/itemChats';
import { hereOf } from '../../mobius/surface';
import { besideNow } from './desk-motion';
import type { WithRequests } from '../useRequests';
import { firstWords, threadGroups, thingsIn, type ThreadThing } from './desk-threads';

/** How the thread in hand shows on the Desk: not at all, over it as an answer to what was just asked, or as a page. */
export type ThreadShape = 'none' | 'card' | 'page';

export interface DeskThreadState {
  shape: ThreadShape;
  things: ThreadThing[];
  /** The person's own agent it is with; null for Mobius itself. */
  agent: string | null;
  look: ThreadsLook;
  /** What is asked next is answered on the Desk. */
  askHere(words: string): void;
  /** The answer on the Desk becomes a page. */
  open: () => void;
  /** Back to a clear Desk; a thread still working goes on, and says so under Needs you when it is done. */
  close: () => void;
}

/**
 * The one thread in hand while the Desk is on. It is asked on the Desk, opens as a page, and comes along beside the
 * work when something is opened from it, until the person puts it away.
 */
export function useDeskThread(w: WithRequests, on: boolean, newKeys?: string): DeskThreadState {
  const { inAgent, inActivity, inChanges, inAgents, settingsOpen, split, conversation, homeTab, handoffs, openRight, setChatOpen, workProjects, space, surface, incoming, turnMarks, chatOpen, archive, bots, botIds } = w;
  const { items, busy, conversation: id } = conversation.state;
  const begun = items.length > 0;
  const here = on && inAgent && !settingsOpen && !inActivity && !inChanges && !inAgents && (!begun || !split);
  const [asked, setAsked] = useState<string | null>(null), said = useRef('');
  const shape: ThreadShape = !here ? 'none' : asked === id ? 'card' : begun ? 'page' : 'none';

  // Something to ask about, handed over from elsewhere: its message box opens on the Desk.
  const token = useRef(incoming?.token);
  useLayoutEffect(() => {
    if (token.current === incoming?.token) return;
    token.current = incoming?.token;
    if (here && !begun) setAsked(id);
  }, [incoming?.token]); // eslint-disable-line react-hooks/exhaustive-deps

  // A new thread with one of the person's agents opens its message box, named, so it is clear who is asked.
  const owner = botOfConversation(id, botIds), agent = owner === MAIN_BOT_ID ? null : bots.bots.find((b) => b.id === owner)?.name ?? null;
  useLayoutEffect(() => { if (here && agent && !begun) setAsked(id); }, [here, agent, begun, id]);

  // Gone from the Desk to a thing: the thread comes along beside it. A Desk with nothing begun has put it away.
  const had = useRef(false);
  useEffect(() => {
    if (here) { had.current = begun; if (!begun) setChatOpen(false); return; }
    setAsked(null);
    if (had.current && begun && !inAgent && !settingsOpen) openRight();
    if (!settingsOpen) had.current = false;
  }, [here, begun, inAgent, settingsOpen]); // eslint-disable-line react-hooks/exhaustive-deps

  useLayoutEffect(() => { if (chatOpen && !here) besideNow(); }, [chatOpen, here]);

  const things = useMemo(() => (shape === 'none' ? [] : thingsIn(items, turnMarks.files)), [shape, items, turnMarks.files]);
  const place = hereOf(surface);
  const look: ThreadsLook = {
    groups: (query) => {
      const own = place && !inAgent ? readItemChats().items[place.key] : undefined;
      return threadGroups(conversation.list, workProjects, space, query, own && own.id !== id ? own : null, archive.archived);
    },
    until: firstWords(items),
    ...(newKeys ? { newKeys } : {}),
  };
  return {
    shape, things, look, agent,
    askHere: (words) => { said.current = words; setAsked(id); },
    open: () => setAsked(null),
    close: () => {
      // Put away before what was asked is drawn: the thread goes on by itself all the same, and the Desk gets a new one.
      const going = !busy && conversation.isSending();
      if (busy || going) handoffs.start(id, conversation.list.find((c) => c.id === id)?.title || firstWords(items) || said.current || 'Background task');
      setAsked(null);
      if (going) conversation.startFresh();
      homeTab.current();
    },
  };
}
