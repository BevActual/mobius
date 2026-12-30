// The main window, part 5: the open work: a tab for each thing open, moving between them, closing and reopening.
import { useRef, useEffect, useState } from 'react';
import { type AppId, appName, findApp } from '../apps';
import { mailPlace } from '../apps/mail/Mail';
import { databasePlace } from '../apps/database/Database';
import { setupOpens } from './setup/setup-steps';
import { hostOf } from '../apps/browser/browser-view';
import { abilitiesTitle } from '../apps/store/Extensions';
import { filesTitle } from '../apps/files/Files';
import { kindInfo } from '../apps/notes/knowledge/knowledge-page';
import { albumTitle } from '../apps/photo/usePhotos';
import { photoName } from '../apps/photo/photo-view';
import { pageRef as workPageRef, type WorkItem, showing as workShowing, onTheWay as workOnTheWay, GOING_MS, type Going, pagesKept as workPagesKept, withPages as workWithPages, withoutUnused, withoutLookedAt, PREVIEW_APPS as workPreviewApps, settled as workSettled, pageOf as workPageOf, closed as workClosed, closedBut as workClosedBut, inSpace as workInSpace, projectOf as workProjectOf, stepped as workStepped, sentAway as workSentAway, backHome as workBackHome, awayShows as workAwayShows, awayTab as workAwayTab } from './work-tabs';
import { ALONE_APPS } from '../common/work/work-window';
import { loadBar } from '../ui/toolbarTabs';
import { channelLabel } from '../apps/messages/messages-view';
import { smartName } from '../common/time/tasks-view';
import { targetOfRef } from '../common/work/search-hub';
import { deckTitle, liveTitle } from '../common/library/notes-state';
import { sayWorkGone } from '../common/library/useNotes';
import { WORK_WINDOW, ALONE } from './parts';
import type { WithMobiusState } from './useMobiusState';
import type { Later } from './later';
import { deskOn } from './desk/desk-on';

export function useWorkTabs(w: WithMobiusState, later: Later) {
  const {
    publish, motion, cad, scenes, homes, circuits, nbooks, books, formsList, decks, faces, pdfs, app, settingsOpen, inBrowser,
    active, inActivity, inChanges, inAgents, agentView, shownAgent, inAgent, conversation, projects, inNotes, inDocs,
    inSlides, slides, inSheets, sheets, inSkills, skills, extPlace, storeItemOpen, inVideo, video, inMusic, songs,
    inPhoto, photos, inPaint, paint, inDesign, designs, inWhiteboard, boards, inViews, views, inResearch, research,
    askingResearch, inReader, reading, inDatabase, databases, inTerminal, terminal, inCode, code, inMail, mail,
    inMessages, chatSpaceSetup, chat, inTasks, inCalendar, inFiles, files, inWiki, wikiPlace, wiki, docs, notes, tasks,
    setWork, browser, work, inPublish, openApp, preferences, settings,
  } = w;
  // The apps whose one file fills the window: its name is where you are, and it has a tab of its own to go back to.
  const filed: Partial<Record<AppId, typeof publish>> = { publish, motion, cad, scene: scenes, rooms: homes, circuits, notebook: nbooks, money: books, forms: formsList, cards: decks, type: faces, pdf: pdfs };
  const filedPage = filed[app]?.page;
  // The toolbar has the same parts in every app: where you are, a line about it, then that app's own controls.
  const place = settingsOpen ? 'Settings' : inBrowser ? (active?.title || appName(app)) : inActivity ? 'Activity' : inChanges ? 'Changes' : inAgents ? (agentView?.kind === 'new' ? 'New agent' : shownAgent?.name ?? 'Agents') : inAgent ? (conversation.list.find((c) => c.id === conversation.id)?.title || (projects.list.some((p) => p.threads.includes(conversation.id)) ? `New thread in ${projects.list.find((p) => p.threads.includes(conversation.id))!.name}` : '' /* Home's start page: the Go button already says Home. */)) : inNotes ? appName(app) /* Notes (marked, panel look): its notebook in grey beside it; the page's title is its first line */ : inDocs ? appName(app) /* Docs (marked, panel look): the document's title in grey beside it */ : inSlides && slides.page ? deckTitle(slides.text, slides.page.path, slides.page.title || appName(app)) : inSheets && sheets.data ? sheets.data.workbook : inSkills && skills.open ? `/${skills.open.name}` : inSkills ? abilitiesTitle(extPlace === 'apps' ? storeItemOpen : null) : inVideo && video.project ? video.project : inMusic && songs.page ? songs.page.title : inPhoto && photos.browsing ? (photos.album ? albumTitle(photos.album) : appName(app)) : inPhoto && photos.open ? photoName(photos.open.path) /* Photo thread: a copy says so */ : inPaint && paint.open ? paint.open.name : inDesign && designs.page ? designs.page.title : inWhiteboard && boards.page ? boards.page.title : filedPage ? (filedPage.title || appName(app)) : inViews && views.page ? views.page.title : inResearch && research.page && !askingResearch ? liveTitle(research.text, research.page.title || appName(app)) : inReader && reading.page ? (reading.page.title || appName(app)) : inDatabase && databases.open ? databasePlace(databases) : inTerminal ? (terminal.cwd ? `~/${terminal.cwd}` : 'Terminal') : inCode ? (code.open?.path.split('/').pop() ?? code.project ?? appName(app)) : inMail ? (mail.accounts.length === 0 ? 'Inbox' /* no account: no split to name yet */ : mailPlace(mail.view)) : inMessages ? (chatSpaceSetup ? 'Mobius space' : chat.channel ? channelLabel(chat.channel) : '') /* Messages: the open conversation */ : inTasks ? appName(app) /* Tasks: the list is in grey beside it */ : inCalendar ? appName(app) /* Calendar: its range is in grey beside it */ : inFiles ? filesTitle(files) /* Files: the open folder */ : inWiki ? (wikiPlace.kind === 'shared' ? 'Suggested changes' : wikiPlace.kind === 'recent' ? 'Recent changes' : wikiPlace.kind === 'graph' ? 'Graph' : wikiPlace.kind === 'of' ? (kindInfo(wikiPlace.of)?.plural ?? 'Pages') : wikiPlace.kind === 'wanted' ? 'Wanted pages' : wikiPlace.kind === 'drafts' ? 'New pages' : wiki.page ? liveTitle(wiki.text, wiki.page.title || appName(app)) : appName(app)): inBrowser ? appName(app) : '';
  // The tab of what is showing: the document's own name where the title row keeps that in grey (Docs, Notes, Tasks).
  const workLabel = inDocs && docs.page ? liveTitle(docs.text, docs.page.title || appName(app)) : inNotes && notes.page ? liveTitle(notes.text, notes.page.title || appName(app))
    : inTasks ? (tasks.view.kind === 'list' ? tasks.view.name : smartName(tasks.view.id)) : inCode && code.project ? (code.folders.length > 1 ? `${code.folders[0]!.name} +${code.folders.length - 1}` : code.project) /* Code: one tab per project (or folders open together), its files in the app */ : inDatabase && databases.open ? databases.open.split('/').pop()! : inAgent && !place ? 'Home' : place || appName(app);
  // The thing itself, where the app can say: its tab then goes back to it, not to whatever the app shows by then.
  const pageRef = (of: AppId, page: { path: string; title: string } | null | undefined) => (page ? JSON.stringify({ app: of, path: page.path, title: page.title }) : '');
  const workRef = inBrowser ? (active ? workPageRef(active) : '') : inAgent && !inAgents ? (place && conversation.id ? JSON.stringify({ app: 'agent', conversation: conversation.id }) : '') : inDocs ? pageRef('docs', docs.page) : inNotes ? pageRef('notes', notes.page) : inSlides ? pageRef('slides', slides.page) : inDesign ? pageRef('design', designs.page) : inWhiteboard ? pageRef('board', boards.page)
    : filed[app] ? pageRef(app, filedPage) : inSheets && sheets.data ? JSON.stringify({ app: 'sheets', workbook: sheets.data.workbook, sheet: sheets.data.sheet }) : inSheets ? '' : inTasks ? (tasks.view.kind === 'list' ? JSON.stringify({ app: 'tasks', list: tasks.view.name }) : '') : inCode ? (code.project ? JSON.stringify({ app: 'code', project: code.folders[0]?.name ?? code.project }) : '') 
    : inMusic ? pageRef('studio', songs.page) : inResearch ? (askingResearch ? '' : pageRef('research', research.page)) : inReader ? pageRef('reader', reading.page) : inViews ? pageRef('views', views.page)
    : inPhoto ? (photos.open && !photos.browsing ? JSON.stringify({ app: 'photo', path: photos.open.path }) : '') : inPaint ? (paint.open ? JSON.stringify({ app: 'canvas', path: `${paint.open.name}.ora` }) : '')
    : inVideo ? (video.project ? JSON.stringify({ app: 'video', project: video.project }) : '') : inDatabase ? (databases.open ? JSON.stringify({ app: 'database', name: databases.open }) : '') : undefined; // undefined: this app cannot say
  // A document chosen while another of its app shows gets a tab of its own, as long as the one showing is still there:
  // a document moved, renamed or deleted leaves its tab to what its app shows next. Notes looks through its notes in one
  // temporary tab (work-tabs.ts PREVIEW_APPS); Tasks moves about in one tab.
  // Only a move inside the app counts: the app said it showed this tab's document just before. Going to a tab of
  // another document, the app shows the one it had for a moment first, and that is not a choice.
  const workStill = useRef<(tab: WorkItem) => boolean>(() => false);
  workStill.current = (tab) => {
    let ref: { path?: unknown; workbook?: unknown; project?: unknown; name?: unknown };
    try { ref = JSON.parse(tab.ref) as typeof ref; } catch { return false; }
    if (tab.app === 'sheets') return typeof ref.workbook === 'string' && sheets.workbooks.some((w) => w.name === ref.workbook);
    if (tab.app === 'code') { return code.projects.some((p) => p.name === ref.project); }
    if (tab.app === 'video') return video.projects.some((p) => p.name === ref.project);
    if (tab.app === 'database') return databases.list.some((d) => d.name === ref.name);
    if (tab.app === 'canvas') return paint.list.some((p) => `${p.name}.ora` === ref.path);
    if (tab.app === 'photo') return photos.albums.some((a) => a.photos.some((p) => p.path === ref.path));
    const pages = tab.app === 'docs' ? docs.notebooks : tab.app === 'notes' ? notes.notebooks : tab.app === 'slides' ? slides.notebooks : tab.app === 'design' ? designs.notebooks : tab.app === 'board' ? boards.notebooks : tab.app === 'studio' ? songs.notebooks : tab.app === 'research' ? research.notebooks : tab.app === 'reader' ? reading.notebooks : tab.app === 'views' ? views.notebooks : filed[tab.app as AppId]?.notebooks ?? null;
    return !!pages && typeof ref.path === 'string' && pages.some((nb) => nb.pages.some((pg) => pg.path === ref.path));
  };
  // The Browser always holds a page, an empty one to begin with: until the Browser has been opened, that one is no work
  // of the person's and has no tab. Setup covers the window, so what shows under it has not been opened.
  const browserOpened = useRef(false);
  if (app === 'browser' && preferences.loaded && settings !== null && !setupOpens({ loaded: true, setupDone: preferences.value.setupDone === true }, settings)) browserOpened.current = true;
  const browserIsOpened = browserOpened.current;
  /** What each app has open, by its file where it has one: a list opened over the page closes once this changes. */
  const openHere = (filedPage ?? (inDocs ? docs.page : inNotes ? notes.page : inSlides ? slides.page : inDesign ? designs.page : inWhiteboard ? boards.page : inViews ? views.page : inResearch ? research.page : inReader ? reading.page : inMusic ? songs.page : null))?.path ?? (inMail || inCalendar || inPhoto || inTerminal ? '' : workLabel);
  // Documents in windows of their own (docs/design/work-tabs.md): their tabs stay here, marked, until the window closes.
  const windowsGone = useRef(new Set<string>());
  /** Brings forward the window a thing is in, when it is in one of its own. */
  const windowForward = (of: string, ref: string): boolean => {
    const tab = workAwayTab(work, of, ref);
    if (!tab?.away || windowsGone.current.has(tab.away)) return false;
    void window.mobius.windows?.front?.(tab.away).catch(() => undefined);
    return true;
  };
  const windowForwardNow = useRef(windowForward);
  windowForwardNow.current = windowForward;
  useEffect(() => {
    if (WORK_WINDOW) return undefined;
    const closed = window.mobius.windows?.onClosed?.(({ id }) => { windowsGone.current.add(id); setWork((w) => workBackHome(w, id)); });
    const shows = window.mobius.windows?.onShows?.(({ id, ref, label }) => setWork((w) => workAwayShows(w, id, ref, label)));
    return () => { closed?.(); shows?.(); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const lastShown = useRef<{ app: string; ref: string | undefined }>({ app: '', ref: undefined });
  // A thing opened as itself has its tab at once, while its app reads it.
  const going = useRef<Going | null>(null);
  const hadIn = useRef<Record<string, string>>({});
  const [goingOver, setGoingOver] = useState(0);
  const goTo = (of: string, ref: string) => { going.current = { app: of, ref, had: hadIn.current[of], until: Date.now() + GOING_MS }; };
  useEffect(() => {
    if (settingsOpen || (app === 'browser' && !browserIsOpened)) return undefined;
    const way = going.current;
    // Still coming: the tab waits for it, and is settled by what is showing once the time is up.
    if (way && workOnTheWay(way, app, workRef, Date.now())) {
      const wait = window.setTimeout(() => setGoingOver((n) => n + 1), way.until - Date.now());
      return () => window.clearTimeout(wait);
    }
    if (way && way.app === app) going.current = null;
    if (workRef) hadIn.current[app] = workRef;
    const before = lastShown.current;
    lastShown.current = { app, ref: workRef };
    setWork((w) => withoutLookedAt(workShowing(w, app, workLabel, workRef, (tab) => workStill.current(tab), before, deskOn() ? later.current.space : undefined)));
    // Chosen in its app's own list while it is in a window of its own: that window comes forward, and it is put away here.
    if (workRef && (app === 'docs' || app === 'notes') && windowForwardNow.current(app, workRef)) {
      const path = (app === 'docs' ? docs : notes).page?.path;
      if (path) void (app === 'docs' ? docs : notes).putAway(path);
    }
    return undefined;
  }, [app, workLabel, workRef, settingsOpen, browserIsOpened, goingOver]);
  // This window holds one document: its tab in the main window follows its name and where it is kept.
  useEffect(() => { if (ALONE && app === ALONE && workRef) void window.mobius.windows?.shows?.({ app, ref: workRef, label: workLabel }).catch(() => undefined); }, [app, workRef, workLabel]);
  // The Browser's pages are work tabs too: each page open has one, named as the page is. The Browser gives its pages
  // new ids each time Mobius starts, so the tabs kept from last time wait until the pages are read, and a page that
  // comes back at the address it had takes its tab's name (until it loads), space and pin.
  const listedPages = browserIsOpened ? browser.tabs : withoutUnused(browser.tabs);
  const pagesKey = listedPages.map((t) => `${t.id}\u0000${t.title}\u0000${t.url}\u0000${t.pinned ? 1 : 0}`).join('\u0001');
  const pagesBefore = useRef<ReturnType<typeof workPagesKept> | null | undefined>(undefined);
  useEffect(() => {
    if (browser.tabs.length === 0 && pagesBefore.current === undefined) return;
    if (pagesBefore.current === undefined) {
      pagesBefore.current = workPagesKept(work);
      // Only while the pages are coming back: a page opened later at one of those addresses is a new page.
      window.setTimeout(() => { pagesBefore.current = null; }, 15_000);
    }
    const before = pagesBefore.current ?? undefined;
    setWork((w) => workWithPages(w, listedPages.map((t) => ({ id: t.id, url: t.url, label: t.title || hostOf(t.url) || 'New tab', titled: !!t.title && t.title !== t.url, ...(t.pinned ? { pinned: true } : {}) })), before));
  }, [pagesKey]); // eslint-disable-line react-hooks/exhaustive-deps
  // A page opened from a new tab's message box takes that tab's place in the list, once that page's own tab is there.
  // Only that page: the Browser may first show the page it had before (the PC check, 15 December 2026).
  useEffect(() => { later.current.homeBecame(); }, [work]); // eslint-disable-line react-hooks/exhaustive-deps
  const chooseWork = (id: string) => {
    const tab = work.tabs.find((t) => t.id === id);
    if (!tab) return;
    if (tab.away && windowForward(tab.app, tab.ref)) return;
    // Chosen, a tab is the person's; a temporary one (Notes) stays temporary until it is typed in or pinned.
    setWork((w) => ({ ...(workPreviewApps.has(tab.app) ? w : workSettled(w, id)), active: id }));
    goToWork(tab);
  };
  // Written in, the document the app opened on its own is the person's: its tab stays when another is chosen.
  const writing = (inDocs && docs.status === 'unsaved') || (inNotes && notes.status === 'unsaved') || (inCode && code.dirty) || (inSlides && slides.status === 'unsaved') || (inDesign && designs.status === 'unsaved') || (inWhiteboard && boards.status === 'unsaved') || (inPublish && publish.status === 'unsaved') || (inMusic && songs.status === 'unsaved') || (inPhoto && !photos.saved) || (inPaint && !paint.saved) || (inVideo && !video.saved);
  useEffect(() => { if (writing && work.active && work.tabs.some((t) => t.id === work.active && t.passing)) setWork((w) => (w.active ? workSettled(w, w.active) : w)); }, [writing, work]);
  // The tabs closed last, newest at the end, for Reopen closed tab.
  const [closedWork, setClosedWork] = useState<WorkItem[]>([]);
  const goToWork = (tab: Pick<WorkItem, 'app' | 'ref' | 'label'>) => {
    // A page: the Browser shows it (opening its address again would make a second page).
    const page = workPageOf(tab);
    // (A page kept from the last run waits for its page to come back: the Browser has no page by that number.)
    if (page !== null) { later.current.closeSettings(); openApp('browser'); if (!page.startsWith('was:')) window.mobius.browser.activate(page); return; }
    const target = tab.ref ? targetOfRef(tab.ref) : null;
    if (target) later.current.openTarget(target, tab.label); else openApp(tab.app as AppId);
  };
  // A work window opens on the tab it was made for, once.
  const openedHere = useRef(false);
  useEffect(() => {
    if (openedHere.current || !WORK_WINDOW?.open) return;
    openedHere.current = true;
    const first = WORK_WINDOW.open;
    if (!findApp(first.app)) return;
    if (first.ref) goToWork({ app: first.app as AppId, ref: first.ref, label: first.label ?? '' }); else openApp(first.app as AppId);
  });
  const goToWorkNow = useRef(goToWork);
  goToWorkNow.current = goToWork;
  const workNow = useRef(work);
  workNow.current = work;
  // A tab taken out into a window of its own: it opens there and goes from here, as a browser's tab dragged out does.
  const workInWindow = (id: string) => {
    const tab = work.tabs.find((t) => t.id === id);
    const windows = window.mobius.windows;
    // A Browser page is drawn in the main window only, so its tab stays here.
    if (!tab || !windows || workPageOf(tab) !== null) return;
    const title = tab.label || appName(tab.app as AppId);
    // A document goes alone, and its icon stays here with a mark; any other tab goes with the whole interface.
    const path = ALONE_APPS.has(tab.app) && tab.ref && windows.front ? targetOfRef(tab.ref) : null;
    if (path && 'path' in path && (tab.app === 'docs' || tab.app === 'notes')) {
      if (windowForward(tab.app, tab.ref)) return;
      const store = tab.app === 'docs' ? docs : notes;
      // What was typed is written first, so the window opens on it.
      void (store.page?.path === path.path ? store.flush() : Promise.resolve(true)).then(async (saved) => {
        if (!saved) return;
        const made = await windows.open({ app: tab.app, ref: tab.ref, label: tab.label, alone: true }, title);
        if (!made.id) return;
        const { state, next } = workSentAway(workNow.current, id, made.id);
        const showing = workNow.current.active === id;
        setWork(state);
        if (showing) { if (next) goToWorkNow.current(next); else { setWork(workShowing(state, 'agent', 'Home')); openApp('agent'); } }
        // The next one of the same app takes its place on screen; otherwise it is put away, so it is open once.
        if (next?.app !== tab.app || !showing) await store.putAway(path.path);
      }).catch(() => undefined);
      return;
    }
    void windows.open({ app: tab.app, ...(tab.ref ? { ref: tab.ref } : {}), label: tab.label }, title).then((made) => { if (made.id) closeWork(id); }).catch(() => undefined);
  };
  // From a work window: the tab goes back to the main window (which opens it and comes forward), and this one closes.
  const workToMain = (id: string) => {
    const tab = work.tabs.find((t) => t.id === id);
    if (!tab) return;
    void window.mobius.windows?.back?.({ app: tab.app, ...(tab.ref ? { ref: tab.ref } : {}), label: tab.label }).catch(() => undefined);
  };
  // In the main window: a tab sent back from a work window opens here.
  useEffect(() => {
    if (WORK_WINDOW) return undefined;
    return window.mobius.windows?.onBack?.((back) => {
      if (!findApp(back.app)) return;
      if (back.from) { windowsGone.current.add(back.from); setWork((w) => workBackHome(w, back.from!)); }
      later.current.closeSettings();
      if (back.ref) goToWorkNow.current({ app: back.app as AppId, ref: back.ref, label: back.label ?? '' });
      else openApp(back.app as AppId);
    });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const reopenWork = () => {
    const last = closedWork.at(-1);
    if (!last) return false;
    setClosedWork((c) => c.slice(0, -1));
    later.current.closeSettings();
    if (last.ref) goToWork(last); else { setWork((w) => workShowing(w, last.app, last.label)); openApp(last.app as AppId); }
    return true;
  };
  const sayGone = (tab: WorkItem) => { const to = tab.ref && !tab.away ? targetOfRef(tab.ref) : null; if (to && 'path' in to) sayWorkGone({ app: tab.app, path: String(to.path) }); };
  const closeWork = (id: string) => {
    const gone = work.tabs.find((t) => t.id === id);
    if (gone?.away) void window.mobius.windows?.close?.(gone.away).catch(() => undefined);
    // A page's tab closes the page, which the Browser keeps for its own Reopen closed tab.
    const page = gone ? workPageOf(gone) : null;
    if (page !== null) window.mobius.browser.close(page);
    else if (gone) { setClosedWork((c) => [...c.slice(-9), gone]); sayGone(gone); }
    const { state, next } = workClosed(work, id);
    setWork(state);
    if (id !== work.active) return;
    // The last tab closed leaves Home, as a browser's last tab leaves its start page.
    if (!next) { setWork(workShowing(state, 'agent', 'Home')); openApp('agent'); return; }
    goToWork(next);
  };
  // Every other tab closed, or those after one: that tab is shown when the one showing went with them.
  const closeWorkBut = (id: string, after: boolean) => {
    const state = workClosedBut(work, id, after);
    // The pages among them close in the Browser too.
    for (const t of work.tabs) { const page = workPageOf(t); if (page !== null && !state.tabs.some((x) => x.id === t.id)) window.mobius.browser.close(page); else if (page === null && !state.tabs.some((x) => x.id === t.id)) sayGone(t); }
    setWork(state);
    if (state.active === null) { setWork(workShowing(state, 'agent', 'Home')); openApp('agent'); }
    if (state.active !== work.active) chooseWork(id);
  };
  // Ctrl+Tab and the close key, when the tabs are shown (the bar's switch, read as the key is pressed).
  const workKeys = useRef<{ step: (by: 1 | -1) => boolean; close: () => boolean; reopen: () => boolean }>({ step: () => false, close: () => false, reopen: () => false });
  workKeys.current = {
    // In the Browser too: its pages are tabs in the row (Browser.tsx leaves Ctrl+Tab alone while the row is on).
    // Ctrl+Tab goes down the list as it is shown: at the left, the space's tabs, those under no space first and then
    // each space's under its name (as the list draws them).
    step: (by) => {
      const bar = loadBar();
      if (!bar.work) return false;
      const listed = bar.workAt === 'left' ? workInSpace(work.tabs, later.current.workProjects, later.current.space, work.active) : work.tabs;
      const of = (t: WorkItem) => workProjectOf(t, later.current.workProjects);
      const among = bar.workAt === 'left' && later.current.workProjects.length > 0 ? [...listed.filter((t) => of(t) === null), ...later.current.workProjects.flatMap((p) => listed.filter((t) => of(t) === p.id))] : listed;
      const to = workStepped(work, by, among);
      if (to) chooseWork(to.id);
      return true;
    },
    close: () => { if (!loadBar().work || !work.active) return false; closeWork(work.active); return true; },
    reopen: () => loadBar().work && app !== 'browser' && reopenWork(),
  };
  return {
    filed, place, chooseWork, closedWork, goToWork, workInWindow, workToMain, reopenWork, closeWork, closeWorkBut,
    workKeys, windowForward, openHere, goTo,
  };
}

/** What the main window has once this part has run: everything before it, and its own. */
export type WithWorkTabs = WithMobiusState & ReturnType<typeof useWorkTabs>;
