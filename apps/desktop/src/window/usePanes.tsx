// The main window, part 2: which apps are on screen: the panes, the split and going to an app.
import { useState, useMemo, useEffect, useRef, useCallback } from 'react';
import { settleBindings, botOfConversation } from '@mobius/shared';
import type { AppId } from '../apps';
import { useActivityFeed } from '../apps/home/ActivityApp';
import { useSchedules } from '../apps/home/AgentPage';
import type { EventFor } from '../common/time/calendar-view';
import { setShellBindings } from '../common/basics/early-keys';
import { type ExtensionPlace, useStoreItem } from '../apps/store/Extensions';
import { deskMet, firstOnDesk, loadPanes, savePanes, loadByMobius, leavesSplit, saveByMobius, loadShare, companionFor } from './split';
import { useNarrowWindow, WORK_WINDOW, ALONE } from './parts';
import { deskOn, useDeskOn } from './desk/desk-on';
import type { WithAppData } from './useAppData';

export function usePanes(w: WithAppData) {
  const {
    preferences, conversation, setChatOpen, appearance, startedUp, tasks, setOpened, sideMode, agentView, bots, botIds,
    agentRun, setAgentRun,
  } = w;
  const [firstDesk] = useState(() => !WORK_WINDOW && deskOn() && firstOnDesk());
  const [eventToken, setEventToken] = useState(0);
  const [meetWith, setMeetWith] = useState<EventFor>({ who: '', n: 0 });
  // An event to open in Calendar, from the Inbox's Answer: its id and day, and a count so the same one opens again.
  const [showEvent, setShowEvent] = useState<{ id: string; date: string; n: number } | null>(null);
  // A saved shortcut on a key Mobius keeps for itself (Little Mobius was Ctrl+Shift+M) goes back to its usual keys.
  const bindings = useMemo(() => settleBindings(preferences.value.keybindings), [preferences.value.keybindings]);
  useEffect(() => { if (preferences.loaded) setShellBindings(bindings); }, [bindings, preferences.loaded]);
  // Clicking a notification brings Mobius forward; show the conversation it was about.
  useEffect(() => window.mobius.app.onOpenConversation((id) => { conversation.select(id); setChatOpen(true); }), [conversation.select]);
  // Once the saved choices are known, apply the ones that only matter at start-up, once.
  useEffect(() => {
    if (!appearance.loaded || startedUp.current) return;
    startedUp.current = true;
    // The Mobius panel starts closed in every app (Andrew, 24 November 2026); the Mobius icon, its key or a Mobius
    // action opens it. Home is the conversation itself.
    if (!appearance.value.resumeLast || firstDesk) conversation.startFresh();
  }, [appearance.loaded, appearance.value, conversation]);
  const [settingsOpen, setSettingsOpen] = useState(false);
  // Settings is an app of its own: its sections fill the sidebar, its page's name the title row.
  const [settingsSlot, setSettingsSlot] = useState<HTMLDivElement | null>(null);
  const [settingsTitle, setSettingsTitle] = useState('Settings');
  // Split view: up to two apps side by side. `app` is the focused pane's app, so the toolbar and sidebar follow it.
  // A narrow window has room for one pane, so the other folds away until the window is wide again.
  const narrow = useNarrowWindow(980);
  const [panes, setPanes] = useState<readonly [AppId, AppId | null]>(() => (ALONE ? [ALONE as AppId, null] : firstDesk ? ['agent', null] : loadPanes()));
  useEffect(() => { if (!WORK_WINDOW) deskMet(); }, []);
  // What is on screen here is not what the main window opens on next time.
  useEffect(() => { if (!WORK_WINDOW) savePanes(panes); }, [panes]);
  const [focused, setFocused] = useState<0 | 1>(0);
  const app: AppId = (focused === 1 ? panes[1] : null) ?? panes[0];
  // Task lists are ordinary files: one added or changed by another program while Tasks was not showing is read when
  // Tasks comes on screen (the v0.1.30 try on the PC found a new list missing until opened from Home).
  const tasksShown = app === 'tasks' || panes.includes('tasks');
  useEffect(() => { if (tasksShown) void tasks.refresh(); }, [tasksShown]); // eslint-disable-line react-hooks/exhaustive-deps
  conversation.sentFrom.current = app;
  const split = panes[1] !== null && !narrow;
  const other: AppId | null = split ? (focused === 0 ? panes[1] : panes[0]) : null;
  useEffect(() => {
    setOpened((was) => (was.has(app) && (other === null || was.has(other)) ? was : new Set([...was, app, ...(other ? [other] : [])])));
  }, [app, other]);
  const panesNow = useRef({ panes, focused });
  panesNow.current = { panes, focused };
  // Whether Mobius opened the second pane itself, beside the conversation, rather than the person choosing a split.
  const splitByMobius = useRef(loadByMobius(panes));
  // Set while follow-along opens what Mobius just worked on in the pane beside the conversation: that is Mobius's split
  // carrying on, not the person leaving it.
  const following = useRef(false);
  // Set while the person opens an app from the sidebar (the rail).
  const fromSidebar = useRef(false);
  /** Open an app in the focused pane. If the other pane already shows it, go there instead. */
  // With the Desk on, a thread is a page of the Desk or the panel beside an app, never a pane: the Desk has the window
  // to itself, and a split it was opened from comes back with either of its apps.
  const underDesk = useRef<readonly [AppId, AppId] | null>(null);
  const setApp = useCallback((id: AppId) => {
    const { panes: [a, b], focused: f } = panesNow.current;
    if (deskOn() && !WORK_WINDOW) {
      const kept = underDesk.current;
      if (id === 'agent') {
        if (b !== null && a !== 'agent' && b !== 'agent') underDesk.current = [a, b];
        setPanes(['agent', null]);
        setFocused(0);
        return;
      }
      if ((f === 0 ? a : b) === 'agent') {
        underDesk.current = null;
        setPanes(kept?.includes(id) ? kept : [id, null]);
        setFocused(kept?.[1] === id ? 1 : 0);
        return;
      }
    }
    // Leaving a split Mobius opened beside the conversation goes to the app alone, with Mobius in its panel again.
    if (!following.current && leavesSplit([a, b], splitByMobius.current, id, fromSidebar.current)) {
      splitByMobius.current = false;
      saveByMobius(false);
      setPanes([id, null]);
      setFocused(0);
      return;
    }
    if (b !== null && (f === 0 ? b : a) === id) { setFocused(f === 0 ? 1 : 0); return; }
    // The conversation stays in a split the person chose: another app goes in the other pane, which then has the focus.
    if (b !== null && (f === 0 ? a : b) === 'agent' && id !== 'agent') {
      setPanes(f === 0 ? [a, id] : [id, b]);
      setFocused(f === 0 ? 1 : 0);
      return;
    }
    setPanes(f === 0 ? [id, b] : [a, id]);
  }, []);
  // The Desk just chosen, or Mobius opened again on a split it left beside the conversation.
  const desk = useDeskOn() && !WORK_WINDOW;
  useEffect(() => {
    if (desk && panesNow.current.panes[1] !== null && panesNow.current.panes.includes('agent')) { setPanes((p) => [p[panesNow.current.focused] ?? p[0], null]); setFocused(0); }
  }, [desk]);
  const [share, setShare] = useState(loadShare);
  // The floating Mobius: the conversation in its own window, kept above other apps.
  const [miniOpen, setMiniOpen] = useState(false);
  // Mobius Live (talking while it works) is on in the Mobius panel: the panel stays, out of sight if closed.
  const [liveOn, setLiveOn] = useState(false);
  useEffect(() => window.mobius.float?.onChange(setMiniOpen), []);
  const [splitDrag, setSplitDrag] = useState<number | null>(null);
  const openSplit = useCallback(() => {
    if (ALONE) return;
    const { panes: [a], focused: f } = panesNow.current;
    const here = f === 1 ? panesNow.current.panes[1] ?? a : a;
    splitByMobius.current = false;
    saveByMobius(false);
    setPanes([here, companionFor(here)]);
    setFocused(0);
  }, []);
  const closePane = useCallback((index: 0 | 1) => {
    const { panes: [a, b] } = panesNow.current;
    splitByMobius.current = false;
    saveByMobius(false);
    setPanes([index === 0 ? (b ?? a) : a, null]);
    setFocused(0);
  }, []);
  const choosePane = useCallback((index: 0 | 1, id: AppId) => {
    const { panes: [a, b] } = panesNow.current;
    if (b === null) return;
    splitByMobius.current = false;
    saveByMobius(false);
    // Choosing what the other pane shows swaps them, so the same app is never open twice.
    if (index === 0) setPanes(id === b ? [b, a] : [id, b]);
    else setPanes(id === a ? [b, a] : [a, id]);
    setFocused(index);
  }, []);
  const swapPanes = useCallback(() => {
    const { panes: [a, b], focused: f } = panesNow.current;
    if (b === null) return;
    setPanes([b, a]);
    setFocused(f === 0 ? 1 : 0);
  }, []);
  const [finding, setFinding] = useState(0);
  const [findOpen, setFindOpen] = useState(false);
  const openFind = useCallback(() => { setFindOpen(true); setFinding((n) => n + 1); }, []);
  const inBrowser = app === 'browser';
  const inAgent = app === 'agent';
  // Activity: one of Mobius's own apps, shown in the Agent app's place with its own sidebar and page.
  const inActivity = inAgent && sideMode === 'activity';
  // Agents app (marked): the agent whose page is open, if any.
  const inAgents = inAgent && sideMode === 'bots';
  // Changes (folded in from the Review app): everything Mobius changed, by turn, to open or put back.
  const inChanges = inAgent && sideMode === 'changes';
  const shownAgent = inAgents && agentView?.kind !== 'new' ? bots.bots.find((b) => b.id === (agentView?.kind === 'show' ? agentView.id : botOfConversation(conversation.id, botIds))) ?? null : null;
  const agentSchedulesList = useSchedules();
  useEffect(() => {
    // Run now: once the agent's new session is the open one, send it the agent's instructions.
    if (!agentRun || botOfConversation(conversation.id, botIds) !== agentRun.bot || conversation.state.items.length > 0 || conversation.state.busy) return;
    const run = agentRun;
    setAgentRun(null);
    void conversation.send(run.text, []);
  }, [agentRun, conversation, botIds]);
  const activityFeed = useActivityFeed(conversation.list, inActivity && !settingsOpen);
  const inNotes = app === 'notes';
  const inDocs = app === 'docs';
  const inSlides = app === 'slides';
  const inSheets = app === 'sheets';
  const inMail = app === 'mail';
  const inMessages = app === 'messages';
  const inCode = app === 'code';
  const inDesign = app === 'design';
  const inWhiteboard = app === 'board';
  const inPublish = app === 'publish';
  const inMotion = app === 'motion';
  const inCad = app === 'cad';
  const inThreeD = app === 'scene';
  const inRooms = app === 'rooms';
  const inCircuits = app === 'circuits';
  const inNotebook = app === 'notebook';
  const inMoney = app === 'money';
  const inHealth = app === 'health';
  const inMaps = app === 'maps';
  const inForms = app === 'forms';
  const inCards = app === 'cards';
  const inType = app === 'type';
  const inViews = app === 'views';
  const inResearch = app === 'research';
  const inReader = app === 'reader';
  const inWiki = app === 'wiki';
  const inDatabase = app === 'database';
  const inTerminal = app === 'terminal';
  const inFiles = app === 'files';
  const inPhoto = app === 'photo';
  const inPaint = app === 'canvas';
  const inMusic = app === 'studio';
  const inVideo = app === 'video';
  const inSkills = app === 'skills';
  const [extPlace, setExtPlace] = useState<ExtensionPlace>('apps');
  const storeItemOpen = useStoreItem(); // Store (marked): the app whose page is open in Apps
  const inTasks = app === 'tasks';
  const inCalendar = app === 'calendar';
  // Where Search looks: shared by its sidebar's scopes and the page's own.
  /** Shown in either pane, focused or not. */
  const shows = (id: AppId) => app === id || other === id;
  // Apps the agent (or another app) changed while you were elsewhere: a dot on them in the launcher until opened.
  const [changed, setChanged] = useState<ReadonlySet<AppId>>(new Set());
  /** Those of them that Mobius changed, not new mail or a file saved elsewhere: Home and the Desk say so in words. */
  const [mobiusChanged, setMobiusChanged] = useState<ReadonlySet<AppId>>(new Set());
  const here = useRef({ app, other, narrow });
  here.current = { app, other, narrow };
  useEffect(() => {
    const seen = (s: ReadonlySet<AppId>) => (s.has(app) || (other && s.has(other)) ? new Set([...s].filter((id) => id !== app && id !== other)) : s);
    setChanged(seen);
    setMobiusChanged(seen);
  }, [app, other]);
  /**
   * The agent made or changed something while you talk to it in the Agent app: show it in the second pane, beside the
   * conversation, without taking focus away from it. A pane you chose for something else is never replaced.
   */
  const showBeside = useCallback((id: AppId): boolean => {
    const { panes: [a, b], focused: f } = panesNow.current;
    // On the Desk what was changed is marked, and stands beside the thread as a card.
    if (here.current.narrow || deskOn()) return false;
    const focusedApp = f === 1 && b !== null ? b : a;
    const otherApp = f === 1 ? a : b;
    if (focusedApp !== 'agent') return false;
    if (otherApp === id) return true;
    if (otherApp !== null) return false;
    splitByMobius.current = true;
    saveByMobius(true);
    setPanes([a, id]);
    return true;
  }, []);
  return {
    eventToken, setEventToken, meetWith, setMeetWith, showEvent, setShowEvent, bindings, settingsOpen, setSettingsOpen,
    settingsSlot, setSettingsSlot, settingsTitle, setSettingsTitle, narrow, panes, setPanes, focused, setFocused, app,
    split, other, panesNow, splitByMobius, following, setApp, share, setShare, miniOpen, liveOn, setLiveOn, splitDrag,
    setSplitDrag, openSplit, closePane, choosePane, swapPanes, finding, findOpen, setFindOpen, openFind, inBrowser,
    inAgent, inActivity, inAgents, inChanges, shownAgent, agentSchedulesList, activityFeed, inNotes, inDocs, inSlides,
    inSheets, inMail, inMessages, inCode, inDesign, inWhiteboard, inPublish, inMotion, inCad, inThreeD, inRooms, inCircuits,
    inNotebook, inMoney, inHealth, inMaps, inForms, inCards, inType, inViews, inResearch, inReader, inWiki, inDatabase, inTerminal,
    inFiles, inPhoto, inPaint, inMusic, inVideo, inSkills, extPlace, setExtPlace, storeItemOpen, inTasks, inCalendar,
    shows, changed, setChanged, mobiusChanged, setMobiusChanged, here, showBeside,
  };
}

/** What the main window has once this part has run: everything before it, and its own. */
export type WithPanes = WithAppData & ReturnType<typeof usePanes>;
