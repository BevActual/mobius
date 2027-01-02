// The main window, part 10: opening things: the launcher, Settings, links, and whatever a search or Mobius points at.
import { useState, useRef, useCallback, useEffect } from 'react';
import { type AppId, noteRecentItem } from '../apps';
import { feeds as readerFeeds } from '../apps/browser/reader/ReaderFeeds';
import { openOnChanges } from './open-on-changes';
import { toolTarget } from '../common/work/actions';
import { opened as workOpened } from './work-tabs';
import { placeIn, sameUrl, type WebLink, WEB_LINK_EVENT } from '../common/between/web-link';
import { type Beside, besideUrlOk, BESIDE_EVENT } from '../common/between/beside';
import { type HubTarget, targetApp, targetLabel, type LauncherSources } from '../common/work/search-hub';
import { type LauncherAbout, selectionNow } from '../launcher/launcher-ask';
import { useClipboardHistory } from '../launcher/launcher-clipboard';
import { useSystemSearch } from '../launcher/launcher-system';
import { saveByMobius, followPane } from './split';
import { landOnItem } from '../apps/whiteboard/board-landing';
import { type EmailFile, EMAIL_FILE_EVENT } from '../common/between/email-file';
import { appForFile, bringIn, openFile, type OpenFile, OPEN_FILE_EVENT } from '../common/between/open-file';
import { MOST_BYTES } from '../common/between/file-out';
import { ownerOf } from '../review/review-view';
import { appOf, thingOf } from '../things';
import { takeFilePastes } from '../common/between/file-paste';
import { OPEN_SOURCE_EVENT } from '../mobius/second-look';
import { type OpenPdf, OPEN_PDF_EVENT } from '../common/pages/save-pdf';
import { ALL_APPS, focusTaskRow, WORK_WINDOW, ALONE } from './parts';
import type { WithMobiusPanel } from './useMobiusPanel';
import type { Later } from './later';

export function useOpening(w: WithMobiusPanel, later: Later) {
  const {
    launcherOpen, opener, setLauncherOpen, setSettingsOpen, openApp, browser, panesNow, splitByMobius, setPanes, views,
    code, setExtPlace, skills, conversation, setWork, notes, docs, slides, sheets, mail, tasks, designs, boards,
    publish, motion, cad, scenes, homes, circuits, games, nbooks, books, health, lab, maps, formsList, decks, faces, pdfs, databases, reading,
    setAskingResearch, research, songs, photos, paint, video, recorder, calendar, contacts, chat, setShowEvent, turnMarks, liveMarks, app, split, panes,
    following, setFocused, windowForward, setToast,
  } = w;
  // The launcher's key pressed again while it is open switches it between its start and All apps.
  const [launcherAgain, setLauncherAgain] = useState(0);
  const [launcherAbout, setLauncherAbout] = useState<LauncherAbout | undefined>(undefined);
  const clipboardHistory = useClipboardHistory();
  const systemSearch = useSystemSearch(launcherOpen);
  const launcherShown = useRef(launcherOpen);
  launcherShown.current = launcherOpen;
  // By its key it opens as the field alone; from the app's icon in the bar, with your day and your apps under it.
  const [launcherWhole, setLauncherWhole] = useState(false);
  const openLauncher = useCallback((whole = false) => {
    if (launcherShown.current) { setLauncherAgain((n) => n + 1); return; }
    setLauncherWhole(whole);
    opener.current = document.activeElement as HTMLElement | null;
    // About this: what is selected in the open app goes with the launcher, for its AI commands.
    setLauncherAbout(selectionNow());
    launcherShown.current = true;
    setLauncherOpen(true);
  }, []);
  // All apps, from a menu: the Desk's own where the Desk is on screen (DeskBar), else the launcher, open on its apps.
  const [launcherApps, setLauncherApps] = useState(0);
  const openAllApps = useCallback(() => {
    if (!window.dispatchEvent(new Event(ALL_APPS, { cancelable: true }))) return;
    if (!launcherShown.current) openLauncher(true);
    setLauncherApps((n) => n + 1);
  }, [openLauncher]);
  // Ctrl+O in Notes: the launcher, narrowed to Notes.
  const [launcherScope, setLauncherScope] = useState<{ app: AppId; n: number } | undefined>(undefined);
  const openLauncherIn = useCallback((scopeApp: AppId) => {
    setLauncherScope((s) => ({ app: scopeApp, n: (s?.n ?? 0) + 1 }));
    if (launcherShown.current) return;
    opener.current = document.activeElement as HTMLElement | null;
    setLauncherAbout(undefined);
    setLauncherOpen(true);
  }, []);
  const [taskFocus, setTaskFocus] = useState(0);
  const closeLauncher = useCallback(() => {
    // At once, not at the next render: the launcher's key pressed right after it closes opens it again rather than
    // being taken for a second press while it is open.
    launcherShown.current = false;
    setLauncherOpen(false);
    queueMicrotask(() => opener.current?.focus?.());
  }, []);
  const openSettings = useCallback(() => setSettingsOpen(true), []);
  /** A web page in the browser: the tab it is already open in, at the place the link names, or a new one. */
  const showPage = (url: string) => {
    openApp('browser');
    const tab = browser.tabs.find((t) => sameUrl(t.url, url));
    if (!tab) { void window.mobius.browser.open(url); return; }
    window.mobius.browser.activate(tab.id);
    const place = placeIn(tab.url, url);
    if (place) void window.mobius.browser.navigate(tab.id, place);
  };
  // A web link clicked in an app (Notes): shown in its tab, or a new one; in the background with Ctrl.
  const showPageNow = useRef(showPage);
  showPageNow.current = showPage;
  const tabsNow = useRef(browser.tabs);
  tabsNow.current = browser.tabs;
  useEffect(() => {
    const on = (event: Event) => {
      const { url, background } = (event as CustomEvent<WebLink>).detail;
      if (!background) { showPageNow.current(url); return; }
      if (!tabsNow.current.some((t) => sameUrl(t.url, url))) void window.mobius.browser.open(url);
    };
    window.addEventListener(WEB_LINK_EVENT, on);
    return () => window.removeEventListener(WEB_LINK_EVENT, on);
  }, []);
  // Links from other programs, with Mobius as the default browser: the ones that started it, then any opened since.
  useEffect(() => {
    const links = window.mobius.defaultBrowser;
    if (!links) return;
    void links.takeLinks().then((list) => list.forEach((url) => showPageNow.current(url)), () => {});
    return links.onLinks((list) => list.forEach((url) => showPageNow.current(url)));
  }, []);
  // Open beside (beside.ts): an app shows the Browser in the other pane at a page (Code's preview), keeping the keyboard.
  useEffect(() => {
    const on = (event: Event) => {
      const what = (event as CustomEvent<Beside>).detail;
      if (what?.app !== 'browser' || !besideUrlOk(what.url)) return;
      const { panes: [a, b], focused: f } = panesNow.current;
      const here = f === 1 && b !== null ? b : a;
      if (here !== 'browser') {
        splitByMobius.current = false;
        saveByMobius(false);
        setPanes(f === 1 && b !== null ? ['browser', b] : [a, 'browser']);
      }
      const tab = tabsNow.current.find((t) => sameUrl(t.url, what.url));
      if (tab) window.mobius.browser.activate(tab.id); else void window.mobius.browser.open(what.url);
    };
    window.addEventListener(BESIDE_EVENT, on);
    return () => window.removeEventListener(BESIDE_EVENT, on);
  }, []);
  /** A file no app keeps (in Downloads, copied from a drive): a copy goes into the app that works on its kind. */
  const openOutside = async (path: string) => {
    const name = path.slice(path.lastIndexOf('/') + 1), app = appForFile(name)?.name;
    const got = await window.mobius.files?.copyOut?.(path, MOST_BYTES).catch(() => null);
    if (!got?.ok) { setToast(`${name} could not be opened${got ? `: ${got.error}` : ''}.`); return; }
    // Named by what is in it too, so a newer file saved under the same name opens as itself and not as the older copy.
    const inside = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(got.base64)));
    const mark = Array.from(inside.slice(0, 8), (b) => b.toString(16).padStart(2, '0')).join('');
    openFile({ name, base64: got.base64, from: `files:${path}:${mark}`, into: 'From Files', first: `This is a copy in ${app}. The file in ${path.split('/').at(-2) ?? 'Files'} stays as it is.` });
  };
  /** A file opened in its app, from Files or from Review. */
  const openChangedFile = (path: string) => {
    if (!ownerOf(path) && appForFile(path) && window.mobius.files?.copyOut) { void openOutside(path); return; }
    const [top, ...rest] = path.split('/');
    const inner = rest.join('/');
    const title = (rest.at(-1) ?? '').replace(/\.(md|json|csv|sqlite|pdf)$/i, '');
    if (top === 'views') { openApp('views'); void views.open(inner, title); }
    else if (thingOf(path)?.page) {
      openTarget({ app: appOf(path), path: inner, title } as HubTarget);
    } else if (top === 'sheets') openTarget({ app: 'sheets', workbook: rest[0] ?? '', sheet: title });
    else if (top === 'tasks') openTarget({ app: 'tasks', list: title });
    else if (top === 'photos') openTarget({ app: 'photo', path: inner.replace(/\.edits\.json$/i, '') });
    else if (top === 'canvas') { openTarget({ app: 'canvas', path: inner }); }
    else if (top === 'recordings') openTarget({ app: 'recorder', name: rest[0] ?? '' });
    else if (top === 'video') openTarget({ app: 'video', project: rest[0] ?? '' });
    else if (top === 'databases') openTarget({ app: 'database', name: title });
    else if (top === 'code') { openApp('code'); void code.openProject(rest[0] ?? '', rest.slice(1).join('/') || null); }
    else if (top === 'skills') { openApp('skills'); setExtPlace('skills'); void skills.openSkill(rest[0] ?? ''); }
    else if (top === 'calendar') openApp('calendar');
    // A saved web page opens as a Browser tab the agent may read, being the person's own file.
    else if (top === 'pages' && /\.html?$/i.test(path)) { openApp('browser'); void window.mobius.browser.openPage?.(path); }
  };
  /** Open something found in Search in the app it belongs to. */
  const openTarget = (target: HubTarget, label?: string) => {
    // Kept for the launcher's Recent, which opens it again the same way (targetOfRef).
    const recentApp = targetApp(target);
    const name = label ?? (target.app === 'agent' ? conversation.list.find((c) => c.id === target.conversation)?.title ?? '' : targetLabel(target));
    if (recentApp) noteRecentItem({ app: recentApp, ref: JSON.stringify(target), label: name });
    const ref = JSON.stringify(target);
    // A window that holds one document opens nothing else: the main window does, and comes forward.
    if (ALONE && WORK_WINDOW?.open?.ref !== ref) { void window.mobius.windows?.send?.({ app: recentApp ?? 'agent', ref, label: name }).catch(() => undefined); return; }
    // In a window of its own already: that window comes forward.
    if (recentApp && windowForward(recentApp, ref)) return;
    // Opened as itself: it has a tab of its own (work tabs).
    if (recentApp) setWork((w) => workOpened(w, { app: recentApp, ref: JSON.stringify(target), label: name }));
    if (target.app === 'agent') { conversation.select(target.conversation); openApp('agent'); }
    else if (target.app === 'notes') { openApp('notes'); void notes.open(target.path, target.title); }
    else if (target.app === 'docs') { openApp('docs'); void docs.open(target.path, target.title); }
    else if (target.app === 'slides') { openApp('slides'); void slides.open(target.path, target.title); }
    else if (target.app === 'sheets') { openApp('sheets'); void sheets.open(target.workbook, target.sheet); }
    else if (target.app === 'mail') { openApp('mail'); mail.setView({ kind: 'box', box: target.id.split('/')[1] === 'sent' ? 'sent' : 'inbox', category: 'all' }); void mail.read(target.id); }
    else if (target.app === 'tasks') { tasks.setView({ kind: 'list', name: target.list }); openApp('tasks'); if (target.task) focusTaskRow(target.task); }
    else if (target.app === 'design') { openApp('design'); void designs.open(target.path, target.title); }
    else if (target.app === 'board') { openApp('board'); if (target.item) landOnItem(target.path, target.item); void boards.open(target.path, target.title); }
    else if (target.app === 'publish') { openApp('publish'); void publish.open(target.path, target.title); }
    else if (target.app === 'motion') { openApp('motion'); void motion.open(target.path, target.title); }
    else if (target.app === 'cad') { openApp('cad'); void cad.open(target.path, target.title); }
    else if (target.app === 'scene') { openApp('scene'); void scenes.open(target.path, target.title); }
    else if (target.app === 'play') { openApp('play'); void games.open(target.path, target.title); }
    else if (target.app === 'circuits') { openApp('circuits'); void circuits.open(target.path, target.title); }
    else if (target.app === 'rooms') { openApp('rooms'); void homes.open(target.path, target.title); }
    else if (target.app === 'notebook') { openApp('notebook'); void nbooks.open(target.path, target.title); }
    else if (target.app === 'lab') { openApp('lab'); void lab.open(target.path, target.title); }
    else if (target.app === 'health') { openApp('health'); void health.open(target.path, target.title); }
    else if (target.app === 'maps') { openApp('maps'); void maps.open(target.path, target.title); }
    else if (target.app === 'money') { openApp('money'); void books.open(target.path, target.title); }
    else if (target.app === 'forms') { openApp('forms'); void formsList.open(target.path, target.title); }
    else if (target.app === 'cards') { openApp('cards'); void decks.open(target.path, target.title); }
    else if (target.app === 'type') { openApp('type'); void faces.open(target.path, target.title); }
    else if (target.app === 'pdf') { openApp('pdf'); void pdfs.open(target.path, target.title); }
    else if (target.app === 'database') { openApp('database'); void databases.choose(target.name); }
    else if (target.app === 'reader') { readerFeeds.show(null); openApp('reader'); void reading.open(target.path, target.title); }
    else if (target.app === 'research') { setAskingResearch(false); openApp('research'); void research.open(target.path, target.title); }
    else if (target.app === 'studio') { openApp('studio'); void songs.open(target.path, target.title); }
    else if (target.app === 'photo') { openApp('photo'); void photos.openPhoto(target.path); }
    else if (target.app === 'canvas') { openApp('canvas'); void paint.openPicture(target.path.replace(/\.ora$/i, '')); }
    else if (target.app === 'views') { openApp('views'); void views.open(target.path, target.title); }
    else if (target.app === 'recorder') { openApp('recorder'); recorder.openRecording(target.name || null); }
    else if (target.app === 'video') { openApp('video'); void video.open(target.project); }
    // Folders open together have one tab, named for the first: it goes back to the one last worked in.
    else if (target.app === 'code') { openApp('code'); if (code.folders.length < 2 || code.folders[0]!.name !== target.project) void code.openProject(code.lastWorkedIn(target.project)); }
    else if (target.app === 'calendar') { openApp('calendar'); if (target.date) { const day = new Date(`${target.date}T12:00:00`); if (!Number.isNaN(day.getTime())) calendar.setAnchor(day); if (target.event) { const id = target.event, date = target.date; setShowEvent((was) => ({ id, date, n: (was?.n ?? 0) + 1 })); } } }
    // Among everyone, so the list beside the card holds them whatever was picked or searched for there before.
    else if (target.app === 'contacts') { openApp('contacts'); contacts.setPlace('all'); contacts.setQuery(''); contacts.setChosen(target.person); }
    else if (target.app === 'messages') { openApp('messages'); chat.choose({ account: target.account, channel: target.channel, ...(target.message ? { message: target.message } : {}) }); }
    else if (target.app === 'open') openApp(target.id);
    else showPage(target.url);
  };
  /** What the launcher finds in as you type: the same things Search lists, by name. */
  const launcherSources = (): LauncherSources => ({
    conversations: conversation.list, notebooks: notes.notebooks, tasks: tasks.all, docFolders: docs.notebooks, deckFolders: slides.notebooks, workbooks: sheets.workbooks,
    designFolders: designs.notebooks, boardFolders: boards.notebooks, researchFolders: research.notebooks, readingFolders: reading.notebooks, databases: databases.list.map((d) => ({ name: d.name, modified: d.modified })),
    songFolders: songs.notebooks, albums: photos.albums, videoProjects: video.projects.map((p) => p.name), recordings: recorder.all, codeProjects: code.projects.map((p) => ({ name: p.name, modified: (p as { modified?: number }).modified ?? 0 })),
  });
  // An app opened while the last turn's changes in it wait for Keep opens on them (once for each set of changes).
  const openedOnChanges = useRef(new Set<string>());
  // The person typed in the open item (or took over) while this turn ran: it stays open, with their cursor in it.
  const tookOver = useRef(false);
  const turnSeen = useRef(conversation.state.turn);
  useEffect(() => {
    const { turn, control } = conversation.state;
    // By the turn, not by busy: busy can come on once more as a turn ends.
    if (turn !== null && turn !== turnSeen.current) { turnSeen.current = turn; tookOver.current = false; }
    if (control) tookOver.current = true;
  }, [conversation.state.turn, conversation.state.control]);
  const openTargetNow = useRef(openTarget);
  openTargetNow.current = openTarget;
  // An app's notice was clicked: what it is about opens, in the main window.
  useEffect(() => (WORK_WINDOW ? undefined : window.mobius.notices?.onOpen((open) => { later.current.closeSettings(); if ('told' in open) return; openTargetNow.current(open as HubTarget); })), []);
  // Save to PDFs from Docs, Notes, Sheets or Slides: the PDF it made opens in the PDF app.
  useEffect(() => {
    const on = (e: Event) => {
      const what = (e as CustomEvent<OpenPdf>).detail;
      if (what?.path) { later.current.closeSettings(); openTargetNow.current({ app: 'pdf', path: what.path, title: what.title }); }
    };
    window.addEventListener(OPEN_PDF_EVENT, on);
    return () => window.removeEventListener(OPEN_PDF_EVENT, on);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // Email from Share: the file is on a new message, for the person to write and send.
  const emailNow = useRef<(what: EmailFile) => Promise<void>>(async () => undefined);
  emailNow.current = async ({ file, title, files, handed }) => {
    if ((files?.length || handed) && mail.accounts.length > 0) {
      const problem = await mail.composeWithWork(files ?? [], handed && { ...handed, title });
      later.current.closeSettings();
      if (problem) { setToast(problem); return; }
      openApp('mail');
      return;
    }
    if (!file) { later.current.closeSettings(); openApp('mail'); setToast(handed ? 'Add a mail account here, then choose “Use in…” again.' : 'Add a mail account here, then choose Email again.'); return; }
    const problem = await mail.composeWith(file, title);
    later.current.closeSettings();
    openApp('mail');
    if (problem) setToast(problem);
  };
  useEffect(() => {
    const on = (e: Event) => void emailNow.current((e as CustomEvent<EmailFile>).detail);
    window.addEventListener(EMAIL_FILE_EVENT, on);
    return () => window.removeEventListener(EMAIL_FILE_EVENT, on);
  }, []);
  // An attachment opened from an email or a chat: put in the app that works on its kind, and opened there.
  const openFileNow = useRef<(file: OpenFile) => Promise<void>>(async () => undefined);
  openFileNow.current = async (file) => {
    const got = await bringIn(file);
    if ('problem' in got) { setToast(got.problem); return; }
    const lists = { docs, slides, sheets, pdf: pdfs, photo: photos } as const;
    if (got.target.app in lists) await lists[got.target.app as keyof typeof lists].refresh();
    openTargetNow.current(got.target);
    if (got.note) setToast(got.note);
  };
  useEffect(() => {
    const on = (e: Event) => void openFileNow.current((e as CustomEvent<OpenFile>).detail);
    window.addEventListener(OPEN_FILE_EVENT, on);
    return () => window.removeEventListener(OPEN_FILE_EVENT, on);
  }, []);
  // A file copied in Files is pasted into any app as the file itself (file-paste.ts).
  useEffect(() => takeFilePastes(setToast), []); // eslint-disable-line react-hooks/exhaustive-deps
  // Second look opens the place that says something else.
  useEffect(() => {
    const on = (e: Event) => openTarget((e as CustomEvent<HubTarget>).detail);
    window.addEventListener(OPEN_SOURCE_EVENT, on);
    return () => window.removeEventListener(OPEN_SOURCE_EVENT, on);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (conversation.state.busy) return;
    const showing: Partial<Record<AppId, boolean>> = {
      notes: !!notes.page && turnMarks.notes.has(notes.page.path),
      docs: !!docs.page && turnMarks.docs.has(docs.page.path),
      slides: !!slides.page && liveMarks.slides.has(slides.page.path),
      sheets: !!sheets.data && turnMarks.sheets.has(sheets.data.workbook),
      tasks: tasks.view.kind === 'list' && turnMarks.lists.has(tasks.view.name),
    };
    // Only apps that can tell whether a change is already on screen. Any other (Code reopening its whole project) would
    // reload what is open in the middle of its review and lose the change being shown.
    const now = showing[app];
    if (now === undefined) return;
    const target = openOnChanges(app, turnMarks.files, now || tookOver.current, openedOnChanges.current);
    if (target) openTargetNow.current(target);
    // Only on coming to an app or when a turn's changes arrive, not as its item changes.
  }, [app, turnMarks, conversation.state.busy]); // eslint-disable-line react-hooks/exhaustive-deps
  // Follow along: with the conversation in one pane of a split, the other shows each thing Mobius finishes working on.
  // The conversation keeps the focus, so typing goes on there.
  const followed = useRef(new Set<string>());
  useEffect(() => {
    const last = conversation.state.items.findLast((i) => i.kind === 'tool' && i.status === 'done');
    if (!last || last.kind !== 'tool' || followed.current.has(last.callId)) return;
    followed.current.add(last.callId);
    if (!conversation.state.busy) return;
    const target = toolTarget(last.name, last.args);
    const follow = split ? followPane(panes, target) : null;
    if (!follow || !target) return;
    const chat: 0 | 1 = follow.pane === 0 ? 1 : 0;
    panesNow.current = { panes, focused: follow.pane };
    following.current = true;
    try { openTargetNow.current(target); } finally { following.current = false; }
    panesNow.current = { panes: panesNow.current.panes, focused: chat };
    setFocused(chat);
  }, [conversation.state.items]);
  return {
    launcherAgain, launcherAbout, clipboardHistory, systemSearch, openLauncher, launcherWhole, launcherScope, openLauncherIn,
    taskFocus, setTaskFocus, launcherApps, openAllApps, closeLauncher, openSettings, showPage, openChangedFile, openTarget,
    launcherSources,
  };
}

/** What the main window has once this part has run: everything before it, and its own. */
export type WithOpening = WithMobiusPanel & ReturnType<typeof useOpening>;
