import { useEffect, useRef } from 'react';
import type { WithOpening } from '../useOpening';
import { SPACE_KEY } from '../parts';
import { growInto, leaving } from './desk-motion';
import { thingOf } from './desk-view';

/** Where the person was before Home: the tab, the chat beside it when one had begun, and the space. */
interface Place { tab: string; chat: string | null; space: string }

/**
 * Stepping back to the Desk (or to Home, while the Desk is off) and forward again. One key does both, so pressing it
 * twice changes nothing: the same tab, the same chat beside it, the same space.
 */
export function useDeskStep(w: WithOpening) {
  const { inAgent, inActivity, inChanges, inAgents, settingsOpen, conversation, work, chooseWork, homeTab, space, setSpaceChosen } = w;
  const begun = conversation.state.items.length > 0;
  const home = inAgent && !settingsOpen && !inActivity && !inChanges && !inAgents && !begun;
  const place = useRef<Place | null>(null);
  useEffect(() => {
    if (!home && !settingsOpen && work.active) place.current = { tab: work.active, chat: begun ? conversation.state.conversation : null, space };
  }, [home, settingsOpen, work.active, begun, conversation.state.conversation, space]);

  const stepBack = () => {
    const tab = work.tabs.find((t) => t.id === work.active);
    leaving(tab && !settingsOpen ? thingOf(tab).key : null);
    homeTab.current();
  };
  /** Back to where the person was; says whether there was somewhere. */
  const stepForward = (): boolean => {
    const was = place.current, tab = was && work.tabs.find((t) => t.id === was.tab);
    if (!was || !tab) return false;
    growInto(thingOf(tab).key);
    if (was.space !== space) { setSpaceChosen(was.space); try { localStorage.setItem(SPACE_KEY, was.space); } catch { /* kept while Mobius is open */ } }
    if (tab.app !== 'agent' && was.chat) conversation.select(was.chat);
    chooseWork(tab.id);
    return true;
  };
  const now = useRef({ home, stepBack, stepForward });
  now.current = { home, stepBack, stepForward };
  /** The key: to the Desk from anywhere, and from the Desk back again. */
  const stepDesk = useRef(() => { if (now.current.home) now.current.stepForward(); else now.current.stepBack(); }).current;
  return { stepDesk, stepForward };
}
