// The main window, part 4: what Mobius is told of the screen, and what it is doing now (the tray, the marks on what it changed).
import { plainText } from '../apps/code/terminal/terminal-ansi';
import { useState, useCallback, useRef, useEffect, useLayoutEffect, useMemo } from 'react';
import type { NoteComment } from '@mobius/shared';
import { commentsOutline } from '../common/pages/NoteComments';
import type { AppId } from '../apps';
import { type SurfaceState, databaseOutline, tasksContext } from '../mobius/surface';
import { trayShown, type TrayShown } from './tray';
import { useAgentSettings } from '../mobius/useAgentSettings';
import { saveAll } from '../common/basics/saveBeforeQuit';
import { SyncGlyph } from '../apps/files/Sync';
import { pairFor } from '../apps/files/sync-view';
import { writeCut } from '../common/media/cut-format';
import { editsPathFor } from '../apps/photo/photo-edit';
import { sheetContext } from '../apps/sheets/sheets-view';
import { saveViewStateNow } from './view-state-carry';
import { channelLabel, chatItem, catchUpAsk } from '../apps/messages/messages-view';
import { activityOf } from '../mobius/activity';
import { mobiusWorks } from '../common/basics/arrive';
import { useLiveMarks } from '../common/work/liveMarks';
import { useTurnChanges } from '../mobius/useTurnChanges';
import { cardWords, keyOf } from '../common/people/contacts-logic';
import { libraryWords } from '../apps/media/media-format';
import { deckTitle, liveTitle } from '../common/library/notes-state';
import { notebookText, albumSheet, WORK_WINDOW } from './parts';
import type { WithOpenApp } from './useOpenApp';

export function useMobiusState(w: WithOpenApp) {
  const {
    conversation, browser, bookmarks, docs, settingsOpen, app, inNotes, notes, inDocs, inSlides, slides, inDesign,
    designs, inMusic, songs, inWhiteboard, boards, inPublish, publish, inMotion, motion, inCad, cad, inThreeD, scenes,
    inRooms, homes, inCircuits, circuits, inNotebook, nbooks, inMoney, books, inHealth, health, inMaps, maps, inForms, formsList, inCards, decks, inType, faces, inViews,
    views, inResearch, research, askingResearch, inReader, reading, inTerminal, lastTerminal, inDatabase, databases,
    inTasks, tasks, inMessages, chatSpaceSetup, chat, inFiles, files, inMail, mail, inVideo, video, inPhoto, photos,
    inCode, code, inPaint, paint, inSheets, sheets, contacts, media, showBeside, openApp, liveOn, setOpened,
  } = w;
  const needsYou = conversation.list.reduce((sum, c) => sum + c.waiting, 0);
  const { settings, save: saveSettings, reload: reloadSettings } = useAgentSettings();
  const active = browser.tabs.find((tab) => tab.active);
  // The start page's own title says it is there even where its loading never reports done (WebKitGTK).
  const onStartPage = active !== undefined && active.url === '' && (!active.loading || active.title === 'New tab');
  const saved = active !== undefined && bookmarks.some((b) => b.url === active.url);
  // The open document's open comments go with it to Mobius, so it knows they are there.
  const [docComments, setDocComments] = useState<{ page: string; outline: string }>({ page: '', outline: '' });
  const docsPath = docs.page?.path ?? '';
  const onDocComments = useCallback((comments: NoteComment[]) => {
    const outline = commentsOutline(comments, `docs/${docsPath}`);
    setDocComments((was) => (was.page === docsPath && was.outline === outline ? was : { page: docsPath, outline }));
  }, [docsPath]);
  // Settings covers the app: what the app has open is not on screen, so Mobius neither sees nor attaches it.
  const library = useMemo(() => (app === 'media' && media.items.length > 0 ? { text: libraryWords(media.library, media.items, media.playing?.title) } : null), [app, media.library, media.items, media.playing?.title]);
  // Only one card open, not a pick of several or a page of duplicates or suggestions.
  const card = app === 'contacts' && contacts.picked.size < 2 && contacts.place !== 'duplicates' && contacts.place !== 'suggested' ? contacts.people?.find((c) => keyOf(c) === contacts.chosen) : undefined;
  const surface: SurfaceState = settingsOpen ? { app, hasPage: false, note: null, settings: true } : {
    app,
    hasPage: active !== undefined && /^https?:/.test(active.url),
    pages: browser.tabs.filter((t) => /^https?:/.test(t.url)).length,
    note: inNotes && notes.page ? { path: notes.page.path, title: notes.page.title, text: notes.text } : inDocs && docs.page ? { path: docs.page.path, title: liveTitle(docs.text, docs.page.title), text: docs.text, folder: 'docs', ...(docComments.page === docs.page.path && docComments.outline ? { extra: docComments.outline } : {}) } : inSlides && slides.page ? { path: slides.page.path, title: deckTitle(slides.text, slides.page.path, slides.page.title), text: slides.text, folder: 'slides' } : inDesign && designs.page ? { path: designs.page.path, title: designs.page.title, text: designs.text, folder: 'designs' } : inMusic && songs.page ? { path: songs.page.path, title: songs.page.title, text: songs.text, folder: 'studio' } : inWhiteboard && boards.page ? { path: boards.page.path, title: boards.page.title, text: boards.text, folder: 'boards' } : inPublish && publish.page ? { path: publish.page.path, title: publish.page.title, text: publish.text, folder: 'publish' } : inMotion && motion.page ? { path: motion.page.path, title: motion.page.title, text: motion.text, folder: 'motion' } : inCad && cad.page ? { path: cad.page.path, title: cad.page.title, text: cad.text, folder: 'cad' } : inThreeD && scenes.page ? { path: scenes.page.path, title: scenes.page.title, text: scenes.text, folder: 'scene' } : inRooms && homes.page ? { path: homes.page.path, title: homes.page.title, text: homes.text, folder: 'rooms' } : inCircuits && circuits.page ? { path: circuits.page.path, title: circuits.page.title, text: circuits.text, folder: 'circuits' } : inNotebook && nbooks.page ? { path: nbooks.page.path, title: nbooks.page.title, text: notebookText(nbooks.text), folder: 'notebooks' } : inMoney && books.page ? { path: books.page.path, title: books.page.title, text: books.text, folder: 'money' } : inHealth && health.page ? { path: health.page.path, title: health.page.title, text: health.text, folder: 'health' } : inMaps && maps.page ? { path: maps.page.path, title: maps.page.title, text: maps.text, folder: 'maps' } : inForms && formsList.page ? { path: formsList.page.path, title: formsList.page.title, text: formsList.text, folder: 'forms' } : inCards && decks.page ? { path: decks.page.path, title: decks.page.title, text: decks.text, folder: 'cards' } : inType && faces.page ? { path: faces.page.path, title: faces.page.title, text: faces.text, folder: 'type' } : inViews && views.page ? { path: views.page.path, title: views.page.title, text: views.text, folder: 'views' } : inResearch && research.page && !askingResearch ? { path: research.page.path, title: liveTitle(research.text, research.page.title), text: research.text, folder: 'research' } : inReader && reading.page ? { path: reading.page.path, title: reading.page.title, text: reading.text, folder: 'reading' } : inTerminal && lastTerminal ? { path: lastTerminal.cwd || '~', title: `Terminal: ${lastTerminal.command}`.slice(0, 120), text: `$ ${lastTerminal.command}   (in ~/${lastTerminal.cwd})\n${plainText(lastTerminal.result!.output).slice(-20_000)}\n${lastTerminal.result!.passed ? 'Exit code 0' : `Exit code ${lastTerminal.result!.code ?? 'none'}${lastTerminal.result!.timedOut ? ' (stopped: too long)' : ''}`}`, folder: 'terminal' } : inDatabase && databases.open ? { path: `${databases.open}.${databases.list.find((d) => d.name === databases.open)?.list ? 'list.json' : 'sqlite'}`, title: databases.open, text: databaseOutline(databases.open, databases.list.find((d) => d.name === databases.open)?.tables ?? [], databases.list.find((d) => d.name === databases.open)?.list), folder: 'databases' } : null,
    tasks: inTasks ? tasksContext(tasks) : null,
    person: card ? { key: keyOf(card), name: card.name, text: cardWords(card) } : null,
    library,
    chat: inMessages && !chatSpaceSetup && chat.account && chat.channel && !chat.channel.encrypted && chat.messages.length > 0 ? { id: `${chat.account.id}/${chat.channel.id}`, title: channelLabel(chat.channel), item: chatItem(chat.account, chat.channel, chat.messages), catchUp: catchUpAsk(chat.channel, chat.unreadAtOpen) } : null,
    folder: inFiles && files.place.kind === 'folder' && files.place.path !== '' ? files.place.path : null,
    mail: inMail && mail.open ? { id: mail.open.id, title: `Email: ${mail.open.subject || '(no subject)'}`, text: `From: ${mail.open.from.name} <${mail.open.from.email}>\nSubject: ${mail.open.subject}\nDate: ${mail.open.dateMs ? new Date(mail.open.dateMs).toString() : ''}\n\n${mail.open.text}` } : null,
    cut: inVideo && video.project ? { title: `Video: ${video.project}`, source: `video/${video.project}/cut.json`, text: `Clips in video/${video.project}/ (never change them):\n${video.clips.map((c) => `- ${c.name}${c.kind === 'audio' ? ' (sound)' : ''}: ${video.lengthOf(c.name) ?? '?'} s`).join('\n') || '(none yet)'}\n\nThe cut, video/${video.project}/cut.json:\n${writeCut(video.cut)}` } : null,
    album: inPhoto && (photos.browsing || !photos.open) && photos.album && !photos.album.startsWith('.') ? { name: photos.album, photos: photos.albums.find((x) => x.name === photos.album)?.photos.length ?? 0, sheet: () => albumSheet(photos.read, photos.albums.find((x) => x.name === photos.album)?.photos ?? []) } : null,
    // Only a photo open in the editor goes along: the grid of an album attaches none, though one was open before.
    photo: inPhoto && photos.open && !photos.browsing ? { title: `Photo: ${photos.open.path}`, source: `photos/${editsPathFor(photos.open.path)}`, picture: photos.open.dataUrl, text: `The photo: ${photos.described}\nThe picture itself is attached when your model reads pictures. Change only its edits file, photos/${editsPathFor(photos.open.path)}, keeping the format below.\n\n${JSON.stringify(photos.edits, null, 1)}` } : null,
    code: inCode && code.open && code.project && code.open.text !== null ? { title: `${code.project} › ${code.open.path}`, source: `code/${code.project}/${code.open.path}`, text: `${code.draft}${code.tests.last && !code.tests.last.passed ? `\n\n--- Last test run (${code.tests.command ?? ''}) failed:\n${code.tests.last.output.slice(-4000)}` : ''}`, failing: code.tests.last !== null && !code.tests.last.passed } : null,
    picture: inPaint && paint.open ? { title: `Picture: ${paint.open.name}`, source: `canvas/${paint.open.name}.ora`, text: `The picture ${paint.open.name} in Paint, ${paint.open.width} × ${paint.open.height} pixels. Its layers, top first:\n${paint.layers.map((l) => `- ${l.name}${l.adjust ? ' (adjustment)' : l.text ? ` (text "${l.text.text.slice(0, 80)}")` : ''}${l.visible ? '' : ', hidden'}${l.proposed ? ', added by you and not kept yet' : ''}`).join('\n')}\nAdd to it with paint.add_layers (picture: "${paint.open.name}"); never write the .ora file itself.` } : null,
    sheet: inSheets && sheets.data ? { title: `${sheets.data.workbook} › ${sheets.data.sheet}`, source: `sheets/${sheets.data.workbook}/${sheets.data.sheet}.csv`, text: sheetContext(sheets.data) } : null,
  };
  // I'll Drive: a proposed plan's steps become a task list of their own, named after the conversation, shown beside it.
  const driveTasks = useCallback(async (steps: string[]) => {
    const title = conversation.list.find((c) => c.id === conversation.id)?.title?.trim() || 'Plan';
    const list = await tasks.createList(title.slice(0, 60));
    if (!list) return 'The task list could not be made.';
    for (const step of steps) {
      if (!(await tasks.add(list, step, null))) return 'Not every step could be added to Tasks.';
    }
    // Beside the conversation in the Agent app; elsewhere Tasks opens, with the agent panel still at hand.
    if (!showBeside('tasks')) openApp('tasks');
    return null;
  }, [conversation.list, conversation.id, tasks, showBeside, openApp]);
  // The print in the menu bar or notification area follows what the agent is doing, even with the window away.
  // "Done" shows when work ended while the window was in the background, until you come back to it.
  const [finishedAway, setFinishedAway] = useState(false);
  const wasWorking = useRef(false);
  useEffect(() => {
    const working = conversation.list.some((c) => c.activity !== 'idle');
    if (wasWorking.current && !working && !document.hasFocus()) setFinishedAway(true);
    wasWorking.current = working;
  }, [conversation.list]);
  useEffect(() => {
    const back = () => setFinishedAway(false);
    window.addEventListener('focus', back);
    return () => window.removeEventListener('focus', back);
  }, []);
  const trayNow = { ...trayShown(conversation.list, finishedAway), live: liveOn };
  const trayKey = JSON.stringify(trayNow);
  // The tray is the main window's: a work window neither draws it nor answers it.
  useEffect(() => { if (!WORK_WINDOW) void window.mobius.tray?.set(JSON.parse(trayKey) as TrayShown).catch(() => undefined); }, [trayKey]);
  const selectConversation = conversation.select;
  useEffect(() => (WORK_WINDOW ? undefined : window.mobius.tray)?.onOpenConversation((id) => { openApp('agent'); selectConversation(id); }), [openApp, selectConversation]);
  const workingNow = useRef<string[]>([]);
  workingNow.current = conversation.list.filter((c) => c.activity === 'working').map((c) => c.id);
  useEffect(() => (WORK_WINDOW ? undefined : window.mobius.tray)?.onStopAll(() => { for (const id of workingNow.current) void window.mobius.agent.cancel(id); }), []);
  // The tray's Quit while Mobius is working asks first: quitting would stop that work part way.
  const [quitAsk, setQuitAsk] = useState(0);
  useEffect(() => (WORK_WINDOW ? undefined : window.mobius.tray)?.onQuitAsk?.((working) => setQuitAsk(Math.max(1, working))), []);
  const workingTitles = conversation.list.filter((c) => c.activity === 'working').map((c) => c.title || 'Untitled');
  // Quitting: write what is still being typed first, then let Mobius go (it waits up to 3 s for this).
  // The window's view state copy (open tabs, layout) is written too, so it carries over to another web engine.
  useEffect(() => window.mobius.tray?.onQuitting(() => { void Promise.allSettled([saveAll(), WORK_WINDOW ? Promise.resolve() : saveViewStateNow()]).finally(() => void window.mobius.tray?.savedForQuit().catch(() => undefined)); }), []);
  // A work window closing: what is still being typed is written, then it goes.
  useEffect(() => (WORK_WINDOW ? window.mobius.windows?.onClosing?.(() => { void saveAll().finally(() => void window.mobius.windows?.leave?.().catch(() => undefined)); }) : undefined), []);
  const activity = activityOf(conversation.state);
  // While Mobius works, its colour moves (tokens.css :root[data-mobius-working]); waiting on you or paused, it rests.
  const mobiusWorking = !!activity && !activity.needsYou && !activity.paused;
  useEffect(() => {
    const root = document.documentElement;
    if (mobiusWorking) root.dataset.mobiusWorking = '';
    else delete root.dataset.mobiusWorking;
  }, [mobiusWorking]);
  // Any conversation's work counts: what it makes can turn up in the app in view (arrive.ts).
  const anyWorking = mobiusWorking || conversation.list.some((c) => c.activity === 'working');
  useLayoutEffect(() => mobiusWorks(anyWorking), [anyWorking]);
  const callsDone = useMemo(() => conversation.state.items.filter((item) => item.kind === 'tool' && item.status === 'done').length, [conversation.state.items]);
  const marksReading = useRef(false);
  const turnMarks = useTurnChanges(conversation.state.conversation, conversation.state.busy, callsDone, marksReading);
  // Tasks, Calendar and Sheets draw the running turn's changes as each call lands; the other apps when the turn ends.
  // Notes and Docs (marked): a folder Files syncs with a drive shows the sync glyph after its name.
  const syncedIn = (app: string) => (folder: string) => {
    const pair = pairFor(files.sync.pairs, `${app}/${folder}`);
    return pair ? <SyncGlyph line={files.sync.line(pair)} drive={files.sync.driveName(pair.drive)} /> : null;
  };
  const liveMarks = useLiveMarks(conversation.state.conversation, conversation.state.busy, turnMarks);
  /** The views Mobius changed in its last turn and that wait for Keep. */
  const viewMarks = useMemo(() => new Set(turnMarks.files.filter((f) => f.startsWith('views/')).map((f) => f.slice('views/'.length))), [turnMarks.files]);
  // An app Mobius changed things in loads, so its changes show there when the turn ends, even if it was never opened.
  useEffect(() => {
    const touched: AppId[] = [];
    const add = (id: AppId, set: ReadonlySet<string>) => { if (set.size > 0) touched.push(id); };
    add('slides', turnMarks.slides); add('design', turnMarks.designs); add('board', turnMarks.boards); add('research', turnMarks.research);
    add('reader', turnMarks.reading); add('database', turnMarks.databases); add('photo', turnMarks.photos); add('studio', turnMarks.songs);
    add('video', turnMarks.video); add('sheets', turnMarks.sheets); add('code', turnMarks.code); add('views', viewMarks);
    if (touched.length > 0) setOpened((was) => (touched.every((id) => was.has(id)) ? was : new Set([...was, ...touched])));
  }, [turnMarks, viewMarks]);
  // A page the agent opens while you talk to it in the Agent app shows in the browser beside the conversation.
  // Pages opened in earlier turns, or in a conversation just switched to, are already seen.
  const seenPages = useRef<{ conversation: string; calls: Set<string> } | null>(null);
  useEffect(() => {
    const { conversation: id, items } = conversation.state;
    const opened = items.flatMap((item) => (item.kind === 'tool' && item.name === 'browser.open' && item.status === 'done' ? [item.callId] : []));
    if (seenPages.current?.conversation !== id) { seenPages.current = { conversation: id, calls: new Set(opened) }; return; }
    const fresh = opened.filter((call) => !seenPages.current!.calls.has(call));
    fresh.forEach((call) => seenPages.current!.calls.add(call));
    if (fresh.length > 0) showBeside('browser');
  }, [conversation.state, showBeside]);
  return {
    needsYou, settings, saveSettings, reloadSettings, active, onStartPage, saved, onDocComments, surface, driveTasks,
    quitAsk, setQuitAsk, workingTitles, activity, marksReading, turnMarks, syncedIn, liveMarks, viewMarks,
  };
}

/** What the main window has once this part has run: everything before it, and its own. */
export type WithMobiusState = WithOpenApp & ReturnType<typeof useMobiusState>;
