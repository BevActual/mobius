import { useEffect, useRef } from 'react';
import type { AppId } from '../../apps';
import type { WithOpening } from '../useOpening';
import { settingsAgain } from '../../settings/settings-place';
import { SPACE_KEY } from '../parts';
import type { WorkItem } from '../work-tabs';
import { growInto, leaveFor } from './desk-motion';
import { noteReply, noteUsed, thingOf } from './desk-view';

/** Where the person was before Home: the tab, the chat beside it when one had begun, and the space. */
interface Place { tab: WorkItem; chat: string | null; space: string; /** Whether the chat was showing beside the tab. */ open: boolean }
/** Activity, Changes and Agents have no tab: which of them it was. */
type Beside = WithOpening['sideMode'];
/** The lists and grids the arrows move in. Words being written are left out: put back at another place in them, what is typed next would land there. */
const HOLDS = ':is([role="grid"], [role="row"], [role="listbox"], [role="option"], [role="tree"], [role="treeitem"], [role="list"], [role="listitem"])[tabindex]';
/** The same one when its app is drawn again: by its role, and its file or name. */
const foundBy = (el: HTMLElement): string => {
  const by = ['data-path', 'data-id', 'aria-label'].find((a) => el.getAttribute(a));
  return `[role="${el.getAttribute('role')}"]${by ? `[${by}="${CSS.escape(el.getAttribute(by)!)}"]` : ''}[tabindex]`;
};

/**
 * Stepping back to the Desk (or to Home, while the Desk is off) and forward again. One key does both, so pressing it
 * twice changes nothing: the same tab, the same chat beside it, the same space.
 */
export function useDeskStep(w: WithOpening) {
  const { inAgent, inActivity, inChanges, inAgents, settingsOpen, app, conversation, work, chooseWork, goToWork, homeTab, space, setSpaceChosen, chatOpen, setChatOpen, sideMode, setSideMode, openApp, setSettingsOpen } = w;
  const begun = conversation.state.items.length > 0;
  const home = inAgent && !settingsOpen && !inActivity && !inChanges && !inAgents && !begun;
  const place = useRef<Place | { side: Beside } | null>(null);
  // Settings lies over the place the person was in, so it is opened again over that same place.
  const inSettings = useRef(false);
  useEffect(() => { if (!home) inSettings.current = false; }, [home, settingsOpen]);
  useEffect(() => {
    if (!settingsOpen && (inActivity || inChanges || inAgents)) { place.current = { side: sideMode }; return; }
    const tab = work.tabs.find((t) => t.id === work.active);
    // Going into an app, Home's tab is still the chosen one for a moment: that is not where the person is.
    if (home || settingsOpen || !tab || (tab.app === 'agent') !== inAgent) return;
    place.current = { tab, chat: begun ? conversation.state.conversation : null, space, open: chatOpen };
    noteUsed(thingOf(tab).key);
    if (tab.app === 'mail') noteReply(space);
  }, [home, inAgent, inActivity, inChanges, inAgents, sideMode, settingsOpen, work, begun, conversation.state.conversation, space, chatOpen]);

  // What had the keys in each app last, and what it lay in: a cell being typed in is gone on the way back, its grid is not.
  const keys = useRef(new Map<AppId, string[]>()).current;
  useEffect(() => {
    const heard = (e: FocusEvent) => {
      const el = e.target instanceof HTMLElement ? e.target : null, body = el?.closest('.pane-body');
      if (!el || !body || el.closest('.one-bar, .dk-back')) return;
      const at: string[] = [];
      for (let x: HTMLElement | null = el; x && x !== body; x = x.parentElement) if (x.matches(HOLDS)) at.push(foundBy(x));
      keys.set(app, at);
    };
    document.addEventListener('focusin', heard);
    return () => document.removeEventListener('focusin', heard);
  }, [app, keys]);
  // Back in that app, the keys go where they were, unless it has put them somewhere itself.
  const wasHome = useRef(home);
  useEffect(() => {
    const back = wasHome.current && !home && !settingsOpen && !inAgent;
    wasHome.current = home;
    if (!back) return;
    const t = window.setTimeout(() => {
      if (document.activeElement && document.activeElement !== document.body) return;
      const seen = (el: HTMLElement) => el.checkVisibility({ visibilityProperty: true });
      for (const by of keys.get(app) ?? []) {
        const el = [...document.querySelectorAll<HTMLElement>(`.pane-body ${by}`)].find(seen);
        if (el) { el.focus({ preventScroll: true }); return; }
      }
    }, 80);
    return () => window.clearTimeout(t);
  }, [home, app, inAgent, settingsOpen, keys]);

  /** On the way to the Desk and not there yet: a second press in that moment stays. */
  const going = useRef<(() => void) | null>(null);
  const stepBack = () => {
    inSettings.current = settingsOpen;
    const tab = work.tabs.find((t) => t.id === work.active);
    // What is being typed is taken in first, as it is when the button is pressed instead of the keys.
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    let turned = false;
    going.current = () => { turned = true; going.current = null; };
    leaveFor(tab && !settingsOpen ? thingOf(tab).key : null, app === 'browser', () => { if (!turned) { going.current = null; homeTab.current(); } });
  };
  /** Back to where the person was; says whether there was somewhere. */
  const stepForward = (): boolean => {
    const over = inSettings.current, went = goBack();
    if (over) { settingsAgain(); setSettingsOpen(true); }
    return went || over;
  };
  const goBack = (): boolean => {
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
  const stepDesk = useRef(() => { if (going.current) going.current(); else if (now.current.home) now.current.stepForward(); else now.current.stepBack(); }).current;
  return { stepDesk, stepForward };
}
