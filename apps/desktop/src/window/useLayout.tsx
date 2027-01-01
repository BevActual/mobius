// The main window, part 6: the panels at the sides, how wide they are, and which of them show.
import { useRef, useEffect, useState, type ReactNode, useMemo, useLayoutEffect, useCallback } from 'react';
import type { AppId } from '../apps';
import { switchIn, morphOut } from '../common/basics/motion';
import type { Side } from '../common/basics/resize';
import { fitDocks } from './dock-fit';
import type { PanelSpec } from '../ui';
import { nest, smartView } from '../common/time/tasks-view';
import { appOfTurn, appOfTool } from '../mobius/activity';
import { asksForSheet } from './shortcut-sheet';
import { hearTyping, inAWord } from '../common/basics/typed-just-now';
import { useWorkingLook } from '../mobius/working-look';
import { useWideWindow } from '../common/basics/wide-window';
import { deskList, OWN_LIST, useWindowWidth, ALONE, WORK_WINDOW } from './parts';
import type { WithWorkTabs } from './useWorkTabs';

export function useLayout(w: WithWorkTabs) {
  const {
    inTasks, tasks, activity, conversation, 
    photos, books, 
    databases, mail, chatOpen, app, setChatOpen, panes,
    turnMarks, sideMode, appearance, split, inBrowser, inMail, inMessages, inCode, inDesign, inWhiteboard,
    inPublish, inMotion, inCad, inThreeD, inRooms, inCircuits, inPlay, inNotebook, inMoney, inHealth, inLab, inMaps, inForms, inCards, inType, inViews, inResearch,
    inReader, inDatabase, inTerminal, inFiles, inWiki, inPhoto, inPaint, inMusic, inVideo, inSkills, inNotes, inDocs,
    inSheets, inSlides, inCalendar, shows, inActivity, inChanges, miniOpen, settingsOpen, openHere,
  } = w;
  // A list counts its tasks as it shows them: subtasks sit under their task and are not counted on their own.
  const tasksHere = inTasks ? (tasks.view.kind === 'list' ? nest(tasks.all[tasks.view.name] ?? []).map((n) => n.task) : smartView(tasks.view.id, tasks.all, new Date()).map((x) => x.task)) : [];
  const tasksOpen = tasksHere.filter((t) => !t.done).length;
  const tasksDone = tasksHere.length - tasksOpen;
  // A count under an app in the hub, or nothing when there are none ("0 workbooks" says less than a blank line).
  // Browser (marked, panel look): Mobius closes on going to the Browser, so the page has the room, and comes back as it
  // was on leaving. A window that opens on a page (a link from outside) keeps Mobius as the start-up choice says.
  const chatBeforeBrowser = useRef<boolean | null>(null);
  const chatOpenNow = useRef(chatOpen);
  chatOpenNow.current = chatOpen;
  const firstApp = useRef(true);
  const appBefore = useRef(app);
  useEffect(() => {
    const from = appBefore.current;
    appBefore.current = app;
    if (firstApp.current) { firstApp.current = false; return; }
    // Browser and Store (a place, marked) open with Mobius closed; it comes back as it was on leaving. Coming from the
    // Agent app, where the conversation filled the window and the panel had no place, the panel is left as it was in
    // the Browser before, so going back there restores it.
    // With the Desk on, the thread in hand comes along to a page too (docs/design/desk.md).
    const threadComes = conversation.state.items.length > 0;
    if (app === 'browser' || app === 'reader' || app === 'skills') { if (chatBeforeBrowser.current === null && from !== 'agent' && !threadComes) { chatBeforeBrowser.current = chatOpenNow.current; setChatOpen(false); } }
    else if (chatBeforeBrowser.current !== null) { if (chatBeforeBrowser.current) setChatOpen(true); chatBeforeBrowser.current = null; }
  }, [app]);
  // Learn (shell/learn-view): lessons beside the page, in the slot Mobius uses when pinned beside. One at a time.
  const [learnOpen, setLearnOpen] = useState(false);
  // The "?" sheet, and the app's own menu as the toolbar last had it, so the sheet lists the app's own keys too.
  const [sheetOpen, setSheetOpen] = useState(false);
  const look = useWorkingLook();
  // Polish pilot, the glow look: the shimmering caption keys off the root; the app Mobius is working in, when it is
  // on screen, gets a band of colour travelling round its edge (styles.css, .stage[data-mobius-here]).
  useEffect(() => {
    const root = document.documentElement;
    if (look === 'glow') root.dataset.workingLook = 'glow';
    else delete root.dataset.workingLook;
  }, [look]);
  // Where it is at work: the app of the step running now, or between steps the app this turn last worked in.
  const busyIn = activity && !activity.paused ? activity.app ?? appOfTurn(conversation.state) : null;
  const onScreen = (id: AppId | null) => !!id && (panes[0] === id || panes[1] === id);
  // The glow is one signal from start to review: travelling while Mobius works in the app, amber and still while it
  // needs you, then (the turn over, its changes not yet kept) Mobius's dashed edge, after one last pass of colour.
  const reviewIn = !activity && turnMarks.files.some((f) => onScreen(appOfTool('files.write', { path: f })));
  const mobiusHere: 'working' | 'needs' | 'review' | undefined = look !== 'glow' ? undefined
    : onScreen(busyIn) ? (activity?.needsYou ? 'needs' : 'working')
      : reviewIn ? 'review' : undefined;
  // Working in an app that is not on screen: a line at the title row's end says what and where, and goes there.
  const workingElsewhere = busyIn && !onScreen(busyIn) ? busyIn : null;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const el = event.target instanceof HTMLElement ? event.target : null;
      const typing = !!el && (['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName) || el.isContentEditable);
      if (event.defaultPrevented || !asksForSheet(event, typing) || inAWord()) return;
      event.preventDefault();
      setSheetOpen(true);
    };
    window.addEventListener('keydown', onKey);
    const unheard = hearTyping();
    return () => { unheard(); window.removeEventListener('keydown', onKey); };
  }, []);
  const learnFrom = useRef<HTMLElement | null>(null);
  const [focusToken, setFocusToken] = useState(0);
  // Talk from anywhere: each press starts or stops Talk mode in the Mobius panel.
  const [talkToken, setTalkToken] = useState(0);
  const [launcherOpen, setLauncherOpen] = useState(false);
  // What is being typed in the Browser's address bar. Words for Mobius go through startWithMobius (useAsking.tsx).
  const [addressDraft, setAddressDraft] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const address = useRef<HTMLInputElement>(null);
  const opener = useRef<HTMLElement | null>(null);

  // Where the sidebars sit and how wide they are. A floating one hides until asked for, and draws over the window.
  // Each own-list app's panel, made once: its body is drawn from the latest render through the ref.
  const ownListRef = useRef<(id: AppId) => ReactNode>(() => null);
  // Activity's list filters its page (which is the region named Activity), so the panel is named for that.
  const homeListName = sideMode === 'activity' ? 'Filter' : sideMode === 'bots' ? 'Agents' : sideMode === 'changes' ? 'Changes' : 'Threads';
  // Mail (marked): below about 1200px wide, Mailboxes starts hidden so the list and the message keep their room; the
  // Panels menu (or the top bar) brings it back, and a choice made there is kept.
  const roomy = useWideWindow(1200);
  // Every other app's list does the same while Mobius is docked beside it, so the page keeps a readable column (at
  // 1024 wide, Notes had about 370px). Home is the chat itself and keeps its list. A choice made in the Panels menu is
  // kept, as for Mail.
  const mobiusDocked = chatOpen && appearance.value.rightSidebar !== 'floating';
  // The Browser in half the window (beside Code's preview, say) starts without its tabs, so the page has the pane's room;
  // they open over it, also for someone who keeps them at the side.
  const listShown = (id: string): boolean => (id === 'agent' ? true : id === 'browser' && split ? false : id === 'mail' || id === 'calendar' ? roomy : roomy || !mobiusDocked);
  // With the Desk on, these apps have no side bar: their list opens over the page, from the file's name (docs/design/desk.md).
  // Messages keeps its conversations beside the open one: going from one to the next is the work.
  const deskNow = !ALONE && !WORK_WINDOW;
  // Where there are many places of one's own to go between, the list stands at the left and folds away (Andrew, 31 December
  // 2026, docs/design/apps-and-the-desk.md): Finance's are its accounts. Photo's albums only while no photo is open; one table needs no list.
  const manyTables = databases.list.reduce((sum, d) => sum + d.tables.length, 0) > 1;
  // The Browser's tabs stand like the others' lists, and Reader's are the same list; beside another app they open over the page.
  const tabsHere = (id: string): boolean => id === 'browser' || id === 'reader';
  const stands = (id: string): boolean => (tabsHere(id) && !split) || id === 'messages' || id === 'tasks' || id === 'files' || id === 'code' || (id === 'money' && Boolean(books.page)) || (id === 'photo' && (photos.browsing || !photos.open)) || (id === 'database' && manyTables);
  const openIn: Partial<Record<string, string>> = { [app]: openHere, mail: JSON.stringify(mail.view), photo: `${photos.album ?? ''}|${photos.open?.path ?? ''}|${photos.browsing}` };
  const ownListPanels = useMemo(() => Object.fromEntries(Object.entries(OWN_LIST).map(([id, name]) => [id, [
    { id: 'list', name: id === 'agent' ? homeListName : name, dock: 'left', shown: listShown(id), render: () => ownListRef.current(id as AppId) },
  ].map((p): PanelSpec => (id !== 'agent' ? { ...p, dock: 'left', name: id === 'money' && books.page ? 'Accounts' : deskList(id as AppId, name), ...(id === 'messages' ? {} : { over: openIn[id] ?? '' }), ...(tabsHere(id) && split ? { tight: true } : {}), ...(stands(id) ? { stands: true } : id === 'notes' || tabsHere(id) ? { small: true } : {}) } : p as PanelSpec))])) as Partial<Record<AppId, PanelSpec[]>>, [homeListName, roomy, mobiusDocked, split, deskNow, app, openHere, openIn.mail, openIn.photo, manyTables, Boolean(books.page)]); // eslint-disable-line react-hooks/exhaustive-deps
  // The agent panel sits beside the Browser and Notes; the Agent app is the conversation itself.
  // With the Agent app open in a pane, the conversation is already on screen.
  const hasRight = (inBrowser || inMail || inMessages || inCode || inDesign || inWhiteboard || inPublish || inMotion || inCad || inThreeD || inRooms || inCircuits || inPlay || inNotebook || inMoney || inHealth || inLab || inMaps || inForms || inCards || inType || app === 'pdf' || app === 'contacts' || app === 'media' || inViews || inResearch || inReader || inDatabase || inTerminal || inFiles || inWiki || inPhoto || inPaint || inMusic || inVideo || inSkills || inNotes || inDocs || inSheets || inSlides || inTasks || inCalendar) && !shows('agent')
    || ((inActivity || inChanges) && !split); // Activity and Changes (marked): its page fills the stage, so Mobius sits beside it as in every app
  const rightFloating = appearance.value.rightSidebar === 'floating';
  const rightOpen = hasRight && chatOpen && !learnOpen;
  useEffect(() => { if (rightOpen && miniOpen) void window.mobius.float.close(); }, [rightOpen]); // eslint-disable-line react-hooks/exhaustive-deps
  // Learn (shell/learn-view): Mobius opening beside the page takes the slot back from Learn.
  useEffect(() => { if (learnOpen && chatOpen && hasRight) setLearnOpen(false); }, [chatOpen]); // eslint-disable-line react-hooks/exhaustive-deps
  const [drag, setDrag] = useState<{ side: Side; width: number } | null>(null);
  const [hovering, setHovering] = useState(false);
  // A narrow window draws the docks narrower than saved, so the content keeps room for its toolbar (dock-fit.ts).
  const windowWidth = useWindowWidth();
  const fitted = fitDocks(windowWidth, appearance.value.rightWidth, (!rightFloating && rightOpen) || learnOpen);
  const rightWidth = drag?.side === 'right' ? drag.width : fitted.right;
  const rightDock = useRef<HTMLDivElement>(null);
  // Mobius beside the page goes back toward where it is asked from (its corner) before it is put away.
  // An app opened from the switcher, All apps or the launcher settles out of the tile or row that was clicked; one
  // opened from the keyboard only lifts out of a dim (switchIn).
  // Settings opening or closing is a change of place too.
  const shownApp = useRef(`${app}|${settingsOpen}`);
  useLayoutEffect(() => {
    const now = `${app}|${settingsOpen}`;
    if (shownApp.current === now) return;
    shownApp.current = now;
    const stage = document.querySelector<HTMLElement>('.stage');
    if (stage) switchIn(stage);
  }, [app, settingsOpen]);
  // Shown again while it was on its way out (a shortcut, Mobius in the sidebar), it stays: a hide
  // still finishing would otherwise close it, since chatOpen never went false and the effect below does not run.
  const hides = useRef(0);
  const hideRight = useCallback(() => { const mine = ++hides.current; void morphOut(document.querySelector<HTMLElement>('.dock.right > .chat'), 'right').then(() => { if (hides.current === mine) setChatOpen(false); }); }, []);
  return {
    tasksDone, chatBeforeBrowser, learnOpen, setLearnOpen, sheetOpen, setSheetOpen, look, busyIn,
    mobiusHere, workingElsewhere, learnFrom, focusToken, setFocusToken, talkToken, setTalkToken,
    launcherOpen, setLauncherOpen, addressDraft, setAddressDraft, notice, setNotice, address, opener, ownListRef,
    ownListPanels, hasRight, rightFloating, rightOpen, drag,
    setDrag, hovering, setHovering, windowWidth, rightWidth, rightDock, hides, hideRight,
  };
}

/** What the main window has once this part has run: everything before it, and its own. */
export type WithLayout = WithWorkTabs & ReturnType<typeof useLayout>;
