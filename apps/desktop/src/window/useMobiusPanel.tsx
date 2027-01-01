// The main window, part 9: Mobius's panel, asking it, comments, and the picture that stands in for a web page under a menu.
import { shellStandsDown } from '../ui/keyboardClaim';
import { useCallback, useRef, useEffect, useState } from 'react';
import type { ContextItem } from '@mobius/shared';
import { appName } from '../apps';
import { useMorphIn } from '../common/basics/motion';
import { Resizer } from '../common/basics/Resizer';
import { useAutoHide } from './useAutoHide';
import { useCommentThreads, useOpenComments, useSuggestions } from '../common/pages/Comments';
import type { Side } from '../common/basics/resize';
import { RESEARCH_FOLDER } from '../apps/docs/research/Research';
import { titleFor, startingPage, researchChoices, researchPrompt } from '../apps/docs/research/research-format';
import { ownTab } from '../apps/browser/Browser';
import { setChatMode } from '../mobius/chat-mode';
import { expandSlash } from '../apps/store/skill-format';
import type { SendOptions } from '../composer/Composer';
import { pageOf as workPageOf } from './work-tabs';
import { addressOf } from '../apps/browser/web-address';
import { pressIs } from '../ui/PanelLayout';
import { useAnyMenuOpen, useTipOverPage } from '../ui';
import { checkedLast } from '../common/work/checked-last';
import { type NoteSort, noteSort } from '../common/library/note-sort';
import { MOBIUS_KEYS } from './parts';
import type { WithSpaces } from './useSpaces';
import type { Later } from './later';

/** How long a menu waits for the web page's picture before the page goes without one, in ms. */
const PICTURE_WAIT = 200;
/** How long the picture stays once the page is asked back, in ms: the page is drawn over it before it goes. */
const PICTURE_STAY = 120;
/** Once what was just drawn is on the screen: two frames, or a moment in a window that draws none. */
const onceDrawn = () => new Promise<void>((done) => { requestAnimationFrame(() => requestAnimationFrame(() => done())); setTimeout(done, 60); });

export function useMobiusPanel(w: WithSpaces, later: Later) {
  const {
    setSideMode,    hides, setLearnOpen, setChatOpen, conversation, openApp, docs, setToast, chatBeforeBrowser, work, setWork, inAgent,
    handoffs, rightOpen, app, hideRight, skills, spaceInfo, spaceChat, projects, setFocusToken, hasRight, chatOpen,
    inSheets, sheets, inMail, mail, inNotes, notes, inDocs, inTasks, tasks, inCalendar, inBrowser, active, place,
    rightDock, rightFloating, rightWidth, setHovering, setDrag, appearance, shows, drag, hovering, splitDrag,
    learnOpen,
  } = w;
  // The Mobius button (toolbar): show or hide Mobius beside the work.
  // An app bringing one of its panel tabs forward (useShowPanelTab) opens the right panel without moving focus.
  const openRight = useCallback(() => { hides.current += 1; setLearnOpen(false); setChatOpen(true); }, []);
  // A step waiting for the person's answer brings Mobius in front of an app's panel tab too (kept until the next one,
  // so answering it does not move the panel again).
  const waitingNow = conversation.state.items.filter((item) => 'status' in item && item.status === 'waiting').map((item) => ('requestId' in item ? String(item.requestId) : '?')).join(',');
  const lastWaiting = useRef('');
  if (waitingNow) lastWaiting.current = waitingNow;
  // What the message box sends. "In the background": the panel steps aside while Mobius works, and the result lands
  // in Home's Inbox, so the person carries on with their own work.
  // Research mode: the question becomes a Doc in Docs' Research folder, opened beside Mobius, which fills it with a
  // cited report from the web.
  const startResearch = async (question: string, items: ContextItem[], options: SendOptions) => {
    const title = titleFor(question);
    openApp('docs');
    const book = docs.notebooks.find((n) => n.name === RESEARCH_FOLDER)?.name ?? (await docs.createNotebook(RESEARCH_FOLDER));
    const path = book ? await docs.createPage(book, title, startingPage(question)) : null;
    if (!path) { setToast('Mobius could not make the report’s document.'); return; }
    // Mobius beside the report: its approvals (searches, pages to read) are where they can be answered. Opened whatever
    // was showing before, as Home (where the Agent page is Mobius) gives way to Docs, and not put back as it was when
    // leaving the Browser (that would close it again on the way to Docs).
    chatBeforeBrowser.current = null;
    setChatOpen(true);
    // One report per question: the next message goes back to Agent (Research is chosen again for another).
    setChatMode('agent');
    const { depth, scope } = researchChoices();
    void conversation.send(researchPrompt(question, depth, `docs/${path}`, 'doc', scope), items, Object.keys(options).length > 0 ? options : undefined);
  };
  // A new tab at Home (the list's +, Ctrl+T with the tabs on): set where sendAsked's parts are known.
  const homeTab = useRef<() => void>(() => {});
  // The Home tab an address was typed in, and the Browser's id for the page opened from it (once the Browser says):
  // the page's tab takes the Home tab's place in the list.
  const homeBecoming = useRef<{ home: string; page: string | null } | null>(null);
  const homeBecame = () => {
    const becoming = homeBecoming.current;
    if (!becoming || becoming.page === null) return;
    const { home, page } = becoming;
    const tab = work.tabs.find((t) => workPageOf(t) === page);
    if (!tab) return;
    homeBecoming.current = null;
    setWork((w) => {
      const at = w.tabs.findIndex((t) => t.id === home);
      const moving = w.tabs.find((t) => t.id === tab.id);
      if (at < 0 || !moving) return w;
      const rest = w.tabs.filter((t) => t.id !== home && t.id !== moving.id);
      rest.splice(Math.min(at, rest.length), 0, moving);
      return { ...w, tabs: rest };
    });
  };
  const homeBecameSoon = useRef(homeBecame);
  homeBecameSoon.current = homeBecame;
  const sendAsked = (text: string, items: ContextItem[], options?: SendOptions) => {
    const { background: away, research: researching, ...rest } = options ?? {};
    // A new tab's first message that is plainly a web address opens the page, as a browser's new tab would.
    const url = inAgent && conversation.state.items.length === 0 && items.length === 0 && !away && !researching ? addressOf(text) : null;
    if (url) {
      const here = work.tabs.find((t) => t.id === work.active);
      // Its chat is empty (this is its first message), so nothing is lost when the page takes its place.
      const becoming = here && here.app === 'agent' && !here.pinned ? { home: here.id, page: null as string | null } : null;
      homeBecoming.current = becoming;
      void window.mobius.browser.open(url).then((id) => {
        ownTab(id);
        if (becoming && homeBecoming.current === becoming) { becoming.page = id; homeBecameSoon.current(); }
      });
      openApp('browser');
      return;
    }
    if (researching && text.trim()) { void startResearch(text.trim(), items, rest); return; }
    if (away) {
      handoffs.start(conversation.state.conversation, (text.trim().split('\n')[0] ?? '').slice(0, 80) || 'Background task');
      if (rightOpen && app !== 'agent') {
        hideRight();
        // The focus goes to the pill that now says what Mobius is doing, not to the page.
        setTimeout(() => document.querySelector<HTMLElement>('.working-pill-open, .one-ask')?.focus(), 400);
      }
    }
    const go = () => void conversation.send(expandSlash(text, skills.names), items, Object.keys(rest).length > 0 ? rest : undefined);
    // Spaces (docs/design/spaces.md): a chat begun on the Desk or beside the space's work while a space shows is that
    // space's thread from its first message, so the space's rules and memory are the ones Mobius works by. The
    // message box says so before it is sent.
    const thread = conversation.state.conversation;
    if (spaceInfo && spaceChat && !projects.list.some((p) => p.threads.includes(thread))) void projects.addThread(spaceInfo.id, thread).then(go, go);
    else go();
  };
  homeTab.current = () => { later.current.closeSettings(); setSideMode('sessions'); conversation.newConversation(); openApp('agent'); setFocusToken((n) => n + 1); };
  const toggleMobius = () => { if (rightOpen) { hideRight(); } else { hides.current += 1; setLearnOpen(false); setChatOpen(true); setFocusToken((n) => n + 1); } };
  // Ctrl+Shift+M (Cmd on macOS) shows and hides Mobius beside the work, as its button does.
  const mobiusKey = useRef<(() => void) | null>(null);
  mobiusKey.current = hasRight ? toggleMobius : null;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || !mobiusKey.current || !pressIs(MOBIUS_KEYS, event, window.mobius.platform === 'darwin')) return;
      event.preventDefault();
      mobiusKey.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  useEffect(() => { if (chatOpen) hides.current += 1; }, [chatOpen]);
  const rightFromEdge = useRef(false);
  // The floating agent panel came out because the pointer reached the edge (not the toolbar button or a shortcut).
  const [peeked, setPeeked] = useState(false);
  useEffect(() => { if (!chatOpen) setPeeked(false); }, [chatOpen]);
  // Comments: on anything in the open document, in comment mode (the button, or C).
  const [commenting, setCommenting] = useState(false);
  const [commentFocus, setCommentFocus] = useState<string | null>(null);
  // Notes (marked): Move checked items to the bottom, in the Notes menu.
  const [checkedLastOn, setCheckedLastOn] = useState(checkedLast);
  const [notesSort, setNotesSort] = useState<NoteSort>(noteSort);
  // With no workbook, note or document open there is nothing to comment on, so C is left alone.
  const commentDoc = (inSheets && !sheets.data) || (inNotes && !notes.page) || (inDocs && !docs.page) ? null : inSheets && sheets.data ? `${sheets.data.workbook}/${sheets.data.sheet}` : inMail && mail.open ? mail.open.id : inNotes && notes.page ? notes.page.path : inDocs && docs.page ? docs.page.path : inTasks ? (tasks.view.kind === 'list' ? tasks.view.name : tasks.view.id) : inCalendar ? 'calendar' : inBrowser ? (active?.url ?? null) : place || appName(app);
  const commentThreads = useCommentThreads(app, commentDoc);
  const openComments = useOpenComments(app);
  const openSuggestions = useSuggestions(app);
  // Comment mode is for the document it was turned on in, never for the next one opened.
  useEffect(() => { setCommenting(false); }, [app, commentDoc]);
  const commentDocNow = useRef(commentDoc);
  commentDocNow.current = commentDoc;
  // Mail (marked): in Mail, C writes a new message (as in Gmail and Superhuman); comments there are on the button.
  const commentKeyApp = useRef(app);
  commentKeyApp.current = app;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== 'c' || event.ctrlKey || event.metaKey || event.altKey) return;
      if (shellStandsDown(event) || commentKeyApp.current === 'mail' || !commentDocNow.current) return;
      const t = event.target as HTMLElement | null;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      if (document.querySelector('dialog[open]:not([data-leaving])')) return;
      event.preventDefault();
      setCommenting((on) => !on);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  useMorphIn(rightDock, rightOpen);
  useAutoHide(rightFloating, rightOpen, hideRight, rightDock, rightFromEdge);
  // Switching to floating while the pointer and keyboard are elsewhere puts the sidebar away.
  const wasFloating = useRef(rightFloating);
  useEffect(() => {
    const dock = rightDock.current;
    if (!wasFloating.current && rightFloating && (!dock || (!dock.matches(':hover') && !dock.contains(document.activeElement)))) setChatOpen(false);
    wasFloating.current = rightFloating;
  }, [rightFloating]);
  const resizer = (side: Side, label: string) => (
    <Resizer side={side} width={rightWidth} label={label} onHover={setHovering}
      onDrag={(width) => setDrag(width === null ? null : { side, width })}
      onCommit={(width) => void appearance.set({ rightWidth: width })} />
  );
  // The native page is drawn above everything in the window. To draw over it, put a picture of it in its place first.
  const floatingShown = rightFloating && rightOpen;
  // The selection menu drops over the page, so the page's picture stands in for it while the menu is open.
  const [selectionMenu, setSelectionMenu] = useState(false);
  // A menu from the toolbar is open: the web page shows as a picture under it, as under the other menus.
  const [menuOpen, setMenuOpen] = useState(false);
  // Browser: the address bar's suggestions are open, so the page is covered by a picture of it.
  const [addressSuggesting, setAddressSuggesting] = useState(false);
  // A menu over the page waits for the page's picture too, but not for long: a slow picture left a toolbar menu drawn
  // under the page, cut off at its top edge. Put away before its picture was taken, the page gave Windows a black one.
  // Hovers and drags wait for as long as it takes, so the page never flashes.
  // Any menu (Panels, an app's own, a row's) is open: the page steps aside, as it does for the menu bar.
  const anyMenu = useAnyMenuOpen();
  // A tooltip that falls over the page (one under the top bar): the page's picture stands in for it, as for a hover.
  const tipOverPage = useTipOverPage();
  const needCover = shows('browser') && (floatingShown || drag !== null || hovering || splitDrag !== null || selectionMenu || menuOpen || anyMenu || addressSuggesting || tipOverPage);
  const [cover, setCover] = useState<{ url: string | null; /** It is on the screen, so the page can go from over it. */ drawn: boolean } | null>(null);
  const menuOver = shows('browser') && (menuOpen || anyMenu || selectionMenu || addressSuggesting);
  const [menuOverPage, setMenuOverPage] = useState(false);
  const putAway = useRef(false);
  putAway.current = menuOverPage;
  useEffect(() => {
    if (!menuOver) { setMenuOverPage(false); return undefined; }
    const wait = window.setTimeout(() => setMenuOverPage(true), PICTURE_WAIT);
    return () => window.clearTimeout(wait);
  }, [menuOver]);
  useEffect(() => {
    // The page comes back over its picture, then the picture goes: without either, the window's grey shows for a frame.
    if (!needCover) {
      setCover((was) => was && { ...was, drawn: false });
      const gone = window.setTimeout(() => setCover(null), PICTURE_STAY);
      return () => window.clearTimeout(gone);
    }
    let live = true;
    void (async () => {
      const url = await window.mobius.browser.snapshot().catch(() => null);
      if (url) { const picture = new Image(); picture.src = url; await picture.decode().catch(() => undefined); }
      if (!live) return;
      if (!url || putAway.current) { setCover({ url: null, drawn: true }); return; }
      setCover({ url, drawn: false });
      await onceDrawn();
      if (live) setCover({ url, drawn: true });
    })();
    return () => { live = false; };
  }, [needCover]);
  const rightAttached = (!rightFloating && rightOpen) || learnOpen;
  const layout = {
    '--col-right': rightAttached ? `${rightWidth}px` : '0px',
    '--pad-right': rightAttached ? '0px' : '8px',
    '--right-w': `${rightWidth}px`,
  } as React.CSSProperties;
  return {
    openRight, lastWaiting, homeTab, homeBecame, sendAsked, toggleMobius, rightFromEdge, peeked, setPeeked, commenting,
    setCommenting, commentFocus, setCommentFocus, checkedLastOn, setCheckedLastOn, notesSort, setNotesSort, commentDoc,
    commentThreads, openComments, openSuggestions, resizer, selectionMenu, setSelectionMenu, setMenuOpen,
    setAddressSuggesting, cover, menuOverPage, layout,
  };
}

/** What the main window has once this part has run: everything before it, and its own. */
export type WithMobiusPanel = WithSpaces & ReturnType<typeof useMobiusPanel>;
