import { useEffect, useRef } from 'react';
import type { WithOpening } from '../useOpening';
import { SPACE_KEY } from '../parts';
import type { WorkItem } from '../work-tabs';
import { growInto, leaving } from './desk-motion';
import { noteReply, noteUsed, thingOf } from './desk-view';

/** Where the person was before Home: the tab, the chat beside it when one had begun, and the space. */
interface Place { tab: WorkItem; chat: string | null; space: string; /** Whether the chat was showing beside the tab. */ open: boolean }
/** Activity, Changes and Agents have no tab: which of them it was. */
type Beside = WithOpening['sideMode'];

/**
 * Stepping back to the Desk (or to Home, while the Desk is off) and forward again. One key does both, so pressing it
 * twice changes nothing: the same tab, the same chat beside it, the same space.
 */
export function useDeskStep(w: WithOpening) {
  const { inAgent, inActivity, inChanges, inAgents, settingsOpen, conversation, work, chooseWork, goToWork, homeTab, space, setSpaceChosen, chatOpen, setChatOpen, sideMode, setSideMode, openApp } = w;
  const begun = conversation.state.items.length > 0;
  const home = inAgent && !settingsOpen && !inActivity && !inChanges && !inAgents && !begun;
  const place = useRef<Place | { side: Beside } | null>(null);
  useEffect(() => {
    if (!settingsOpen && (inActivity || inChanges || inAgents)) { place.current = { side: sideMode }; return; }
    const tab = work.tabs.find((t) => t.id === work.active);
    // Going into an app, Home's tab is still the chosen one for a moment: that is not where the person is.
    if (home || settingsOpen || !tab || (tab.app === 'agent') !== inAgent) return;
    place.current = { tab, chat: begun ? conversation.state.conversation : null, space, open: chatOpen };
    noteUsed(thingOf(tab).key);
    if (tab.app === 'mail') noteReply(space);
  }, [home, inAgent, inActivity, inChanges, inAgents, sideMode, settingsOpen, work, begun, conversation.state.conversation, space, chatOpen]);

  const stepBack = () => {
    const tab = work.tabs.find((t) => t.id === work.active);
    leaving(tab && !settingsOpen ? thingOf(tab).key : null);
    // What is being typed is taken in first, as it is when the button is pressed instead of the keys.
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    homeTab.current();
  };
  /** Back to where the person was; says whether there was somewhere. */
  const stepForward = (): boolean => {
    const was = place.current;
    if (!was) return false;
    if ('side' in was) { setSideMode(was.side); openApp('agent'); return true; }
    // An app with nothing open in it has no tab once it is left: it is opened again as it was.
    const kept = work.tabs.find((t) => t.id === was.tab.id), tab = kept ?? was.tab;
    if (!kept && tab.ref) return false;
    growInto(thingOf(tab).key);
    if (was.space !== space) { setSpaceChosen(was.space); try { localStorage.setItem(SPACE_KEY, was.space); } catch { /* kept while Mobius is open */ } }
    if (tab.app !== 'agent' && was.chat) conversation.select(was.chat);
    if (kept) chooseWork(kept.id); else goToWork(tab);
    if (tab.app !== 'agent' && was.open) setChatOpen(true);
    return true;
  };
  const now = useRef({ home, stepBack, stepForward });
  now.current = { home, stepBack, stepForward };
  /** The key: to the Desk from anywhere, and from the Desk back again. */
  const stepDesk = useRef(() => { if (now.current.home) now.current.stepForward(); else now.current.stepBack(); }).current;
  return { stepDesk, stepForward };
}
