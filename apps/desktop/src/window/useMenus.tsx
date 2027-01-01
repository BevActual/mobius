// The main window, part 14: the menus, and what the launcher finds and runs.
import { setAppReflexes } from '../mobius/app-reflex';
import { useCallback, useRef, useEffect } from 'react';
import { type MenuContext, buildMenus, buildFileMenu, buildOwnMenu, menusAsData, findItem } from './menus';
import { sendCommand } from '../common/basics/commands';
import { isNotesFailure, describeCombo, MAX_CONTEXT_ITEM_CHARS, parseLaunchChoice } from '@mobius/shared';
import { APPS, isListed, isAvailable, appName, type AppId, findApp } from '../apps';
import { hereOf } from '../mobius/surface';
import { shelfNow } from './desk/desk-shelf';
import { DECK_STARTS, DOC_STARTS, SHEET_STARTS } from '../common/library/starts';
import type { FoundItem } from '../launcher/Launcher';
import { putAway, showPiece, showTarget } from '../common/between/pieces';
import { DEFAULT_FOLDER } from '../apps/docs/Docs';
import { folderForNew, isTemplate, templatesIn, fillTemplate, TEMPLATES_FOLDER, templateName } from '../common/pages/docs-view';
import { CODE_RUN_TASK_EVENT, CODE_SNIPPETS_EVENT, CODE_ZEN_EVENT } from '../apps/code/Code';
import { RESEARCH_FOLDER } from '../apps/docs/research/Research';
import { saveToReader } from '../apps/browser/reader/Reader';
import { stepSpace, pageOutput } from '../apps/browser/Browser';
import { pickFile, readFile } from '../common/library/note-files';
import { calendarPrefs, setCalendarPrefs } from '../common/time/calendar-view';
import { DEFAULT_LIST_NAME } from '../common/time/tasks-view';
import { type HubTarget, launcherFind, targetApp, targetOfRef } from '../common/work/search-hub';
import { type LauncherCommand, sourceCommands, findInSources } from '../launcher/launcher-sources';
import { showSlideWith } from '../apps/slides/slides-view';
import { useDailyLauncherSources, useMoreLauncherSources } from '../launcher/app-launcher';
import { useNoteQuickOpen, recentNotes } from '../apps/notes/note-quick-open';
import { setCheckedLast } from '../common/work/checked-last';
import { setNoteSort } from '../common/library/note-sort';
import { noteTemplates, templatesNotebook, savedTemplates, KEPT_NOTE_TEMPLATES } from '../apps/notes/note-templates';
import { setWorkingLook } from '../mobius/working-look';
import type { WithAsking } from './useAsking';
import { SPACE_KEY } from './parts';

export function useMenus(w: WithAsking) {
  const {
    workProjects, space, setSpaceChosen, app, settingsOpen, bindings, commenting, split, narrow, miniOpen, openPieces, look, appearance, active,
    saved, pagePinned, notes, pinnedNotes, turnMarks, checkedLastOn, notesSort, docs, tasks, tasksDone, calendar,
    conversation, createActions, openSettings, openInSpace, openSettingsAt, setSheetOpen, openLearn, setSetup, edit, openFind,
    setCommenting, toggleSplit, toggleMini, closeSettings, openApp, openAllApps, openLauncher, toAddress, togglePin,
    browser, newTab, setSelectionMenu, reading, setToast, terminal, databases, setCheckedLastOn, setNotesSort, mail,
    slides, exportDeck, video, recorder, paint, songs, photos, code, sheets, exportWorkbook, setSideMode, opener, openTarget, openChangedFile, files,
    chat, wiki, setWikiPlace, openRemembered, used, openLauncherIn, launcherOpen, launcherSources, ownApp, hasRight,
    openRight, setFocusToken, setIncoming, settings, setChatOpen, setTalkToken, homeTab, startTaskNow, widgetsForWindow, sendAsked,
  } = w;
  const menuContext: MenuContext = {
    app,
    place: settingsOpen,
    apps: APPS.filter((a) => isListed(a) && isAvailable(a.id)),
    keys: bindings,
    state: {
      commenting, split, canSplit: !narrow, miniOpen, todayBeside: openPieces.some((p) => p.kind === 'calendar.day'), trefoil: look === 'trefoil', glow: look === 'glow',
      zoom: appearance.value.zoom,
      browser: { hasPage: active !== undefined && /^https?:/.test(active.url), canBack: active?.canGoBack ?? false, canForward: active?.canGoForward ?? false, bookmarked: saved, pinned: pagePinned },
      notes: { hasPage: notes.page !== null, locked: notes.lock && notes.page && notes.lock.path === notes.page.path ? notes.lock.state : null, anyOpenLocked: notes.lock?.state === 'open', pinned: notes.page !== null && pinnedNotes.has(notes.page.path), changed: notes.page !== null && turnMarks.notes.has(notes.page.path), checkedLast: checkedLastOn, sort: notesSort, isTemplate: isTemplate(notes.page?.path), templates: noteTemplates(notes.notebooks) },
      docs: { hasPage: docs.page !== null, isTemplate: isTemplate(docs.page?.path), templates: templatesIn(docs.notebooks) },
      tasks: { inList: tasks.view.kind === 'list', done: tasksDone },
      calendar: { mode: calendar.mode, weekends: calendarPrefs().weekends, weekNumbers: calendarPrefs().weekNumbers },
      agent: { busy: conversation.state.busy },
    },
    do: {
      create: { conversation: createActions[0]!.run, note: createActions[1]!.run, task: createActions.find((a) => a.id === 'task')!.run, tab: createActions.find((a) => a.id === 'tab')!.run },
      closeTab: () => { if (active) window.mobius.browser.close(active.id); },
      settings: openSettings,
      shortcuts: () => openSettingsAt('keyboard'),
      shortcutSheet: () => setSheetOpen(true),
      learn: openLearn,
      setup: () => setSetup('open'),
      profiles: () => openSettingsAt('profiles'),
      about: () => openSettingsAt('about'),
      edit,
      find: openFind,
      toggleComments: () => setCommenting((on) => !on),
      toggleSplit,
      toggleMini,
      toggleTrefoil: () => setWorkingLook(look === 'trefoil' ? 'matrix' : 'trefoil'),
      toggleGlow: () => setWorkingLook(look === 'glow' ? 'matrix' : 'glow'),
      toggleTodayBeside: () => { if (openPieces.some((p) => p.kind === 'calendar.day')) putAway('calendar.day', 'today'); else showPiece('calendar.day', 'today'); },
      zoom: (zoom) => void appearance.set({ zoom }),
      open: (id) => { closeSettings(); openApp(id); },
      allApps: openAllApps,
      launcher: () => openLauncher(),
      browser: {
        back: () => { if (active) window.mobius.browser.back(active.id); },
        forward: () => { if (active) window.mobius.browser.forward(active.id); },
        reload: () => { if (active) window.mobius.browser.reload(active.id); },
        address: () => toAddress(true),
        bookmark: () => void window.mobius.bookmarks.toggle(),
        pin: () => { if (active) togglePin({ kind: 'page', id: active.url, title: active.title || active.url }); },
        reopen: () => void window.mobius.browser.reopenClosed?.(),
        nextSpace: () => stepSpace(1, browser.tabs, newTab),
        previousSpace: () => stepSpace(-1, browser.tabs, newTab),
        selection: () => setSelectionMenu(true),
        saveToReader: () => { if (active) void saveToReader(reading, active.url).then((done) => setToast(done.ok ? 'Saved to Read later' : done.message)); },
        print: () => pageOutput('print', active, setToast),
        savePdf: () => pageOutput('pdf', active, setToast),
        capture: () => pageOutput('picture', active, setToast),
      },
      terminal: {
        clear: () => terminal.clear(),
      },
      database: {
        newDatabase: () => sendCommand('new-database'),
        newTable: () => sendCommand('new-table'),
        exportCsv: () => { if (databases.open && databases.table) void databases.exportTable(databases.open, databases.table, 'csv'); },
        exportXlsx: () => { if (databases.open && databases.table) void databases.exportTable(databases.open, databases.table, 'xlsx'); },
        importCsv: () => (document.querySelector<HTMLInputElement>('.db-side input[type="file"]'))?.click(),
      },
      reader: {
        newList: () => sendCommand('new-folder'),
      },
      notes: {
        open: () => sendCommand('open-note'),
        newNotebook: () => sendCommand('new-notebook'),
        today: () => createActions.find((a) => a.id === 'today-note')!.run(),
        pin: () => { if (notes.page) togglePin({ kind: 'note', id: notes.page.path, title: notes.page.title || notes.page.path }); },
        changes: () => sendCommand('show-changes'),
        // Notes: the page's less-used controls live here, not in a second ⋯ in the toolbar.
        history: () => sendCommand('show-history'),
        attachments: () => sendCommand('show-attachments'),
        lock: () => sendCommand('lock-note'),
        removeLock: () => sendCommand('remove-lock'),
        lockNow: () => sendCommand('lock-now'),
        clip: () => sendCommand('clip-page'),
        markdown: () => sendCommand('show-markdown'),
        checkedLast: () => { setCheckedLast(!checkedLastOn); setCheckedLastOn(!checkedLastOn); },
        sortBy: (by) => { setNoteSort(by); setNotesSort(by); },
        // A new note from a template, in the notebook open now (never Templates itself), dated where it says {{date}}.
        fromTemplate: (name) => { const t = noteTemplates(notes.notebooks).find((x) => x.name === name); if (!t) return; closeSettings(); openApp('notes'); void (async () => {
          const read = t.path ? await window.mobius.notes?.read(t.path).catch(() => null) : null;
          const content = t.content ?? (read && 'content' in read ? read.content : null);
          if (content === null) { setToast('The template could not be read.'); return; }
          const book = folderForNew(notes.page?.path, notes.notebooks) ?? (await notes.createNotebook('Notes'));
          const now = new Date();
          const made = book ? await notes.createPage(book, fillTemplate(t.title, now), fillTemplate(content, now)) : null;
          if (!made) setToast(`${t.name} could not be started${book ? ` in ${book}` : ''}.`);
        })(); },
        // The Templates notebook, with the kept Meeting and Project put in it to change, and its first template opened.
        editTemplates: () => { closeSettings(); openApp('notes'); void (async () => {
          const book = templatesNotebook(notes.notebooks) ?? (await notes.createNotebook(TEMPLATES_FOLDER));
          if (!book) return;
          const saved = savedTemplates(notes.notebooks);
          for (const t of KEPT_NOTE_TEMPLATES) {
            if (!saved.some((s) => s.name.toLocaleLowerCase() === t.name.toLocaleLowerCase())) await notes.createPage(book, t.name, t.content);
          }
          const open = saved[0];
          if (open?.path) await notes.open(open.path, open.title);
        })(); },
        // The open note copied into Templates (made if missing), where New from lists it. The note itself stays open.
        duplicate: () => { if (notes.page) void notes.duplicate(notes.page.path); },
        saveAsTemplate: () => { const page = notes.page; if (!page || isTemplate(page.path)) return; void (async () => {
          const text = notes.text;
          const book = templatesNotebook(notes.notebooks) ?? (await notes.createNotebook(TEMPLATES_FOLDER));
          const api = window.mobius.notes, made = book ? await api?.createPage(book, page.title).catch(() => null) : null;
          const kept = api && made && !isNotesFailure(made) ? await api.save(made.path, text, made.modified).then((r) => (isNotesFailure(r) && r.conflict ? api.save(made.path, text, null) : r)).catch(() => null) : null;
          await notes.refresh();
          setToast(!kept || isNotesFailure(kept) ? `${page.title} could not be saved as a template.` : `Saved as a template. New from ${templateName(page.title)} is under the note's name.`);
        })(); },
      },
      tasks: {
        newList: () => sendCommand('new-list'),
        clearDone: () => { if (tasks.view.kind === 'list') void tasks.clearDone(tasks.view.name); },
        today: () => tasks.setView({ kind: 'smart', id: 'today' }),
        scheduled: () => tasks.setView({ kind: 'smart', id: 'scheduled' }),
      },
      mail: {
        newMessage: () => createActions.find((a) => a.id === 'message')!.run(),
        getMail: () => void mail.sync(),
      },
      slides: {
        newDeck: () => createActions.find((a) => a.id === 'deck')!.run(),
        ...(slides.page ? { print: () => sendCommand('print'), savePdf: () => sendCommand('save-pdf') } : {}),
        // Apps lead: a PowerPoint file opens as a new deck, in the folder open now; the open deck saves as one to Exports.
        ...(window.mobius.slides?.importPptx ? { openPowerPoint: () => pickFile('.pptx,application/vnd.openxmlformats-officedocument.presentationml.presentation', (file) => { closeSettings(); openApp('slides'); void (async () => {
          const importPptx = window.mobius.slides?.importPptx;
          if (!importPptx) return;
          const folder = slides.page?.path.split('/')[0] ?? slides.notebooks[0]?.name ?? 'Presentations';
          const data = (await readFile(file).catch(() => '')).replace(/^data:[^,]*,/, '');
          const made = data ? await importPptx(folder, file.name, data).catch(() => null) : null;
          if (!made || 'ok' in made) { setToast(made && 'message' in made ? `${file.name} could not be opened: ${made.message}.` : `${file.name} could not be opened.`); return; }
          await slides.open(made.path, made.title);
          setToast(`Opened ${file.name} as a deck of ${made.slides} slide${made.slides === 1 ? '' : 's'}.`);
        })(); }) } : {}),
        ...(exportDeck ? { exportPowerPoint: exportDeck } : {}),
      },
      video: {
        newProject: () => void video.createProject('Project'),
        showFolder: () => void video.showFolder(),
      },
      recorder: {
        record: () => recorder.setChoosing('record'),
        screenshot: () => recorder.setChoosing('screenshot'),
      },
      music: {
        newSong: () => createActions.find((a) => a.id === 'song')!.run(),
        // Music's first page: the open song is saved and put away, and opens again next time.
        firstPage: () => { if (songs.page) void songs.putAway(songs.page.path); },
        play: () => (document.querySelector<HTMLButtonElement>('.ui-transport > button'))?.click(), // Music (marked): the toolbar Transport's Play
      },
      paint: {
        newPicture: () => sendCommand('new-picture'),
        exportPng: () => void paint.exportPicture('png'),
      },
      photo: {
        newAlbum: () => void photos.createAlbum('Album'),
        export: () => (document.querySelector<HTMLButtonElement>('.photo-head .btn.primary'))?.click(),
      },
      design: {
        newDesign: () => createActions.find((a) => a.id === 'design')!.run(),
        newFolder: () => sendCommand('new-folder'),
      },
      research: {
        newResearch: () => createActions.find((a) => a.id === 'research')!.run(),
        newFolder: () => sendCommand('new-folder'),
      },
      whiteboard: {
        newBoard: () => createActions.find((a) => a.id === 'board')!.run(),
        newFolder: () => sendCommand('new-folder'),
        newSticky: () => sendCommand('new-sticky'),
      },
      code: {
        newProject: () => sendCommand('new-project'),
        openFolder: () => void code.openFolder(),
        ...(code.project ? { addFolder: () => void code.addFolder() } : {}),
        cloneRepo: () => sendCommand('clone-repo'),
        newFile: () => sendCommand('new-file'),
        save: () => void code.save(),
        runTests: () => void code.runTests(),
        runTask: () => window.dispatchEvent(new Event(CODE_RUN_TASK_EVENT)),
        snippets: () => window.dispatchEvent(new Event(CODE_SNIPPETS_EVENT)),
        zen: () => window.dispatchEvent(new Event(CODE_ZEN_EVENT)),
      },
      sheets: {
        newWorkbook: () => createActions.find((a) => a.id === 'workbook')!.run(),
        newSheet: () => { if (sheets.data) void sheets.addSheet(`Sheet ${sheets.data.sheets.length + 1}`); },
        insertRow: () => void sheets.shift('row', 0, true),
        ...(sheets.data ? { print: () => sendCommand('print'), savePdf: () => sendCommand('save-pdf') } : {}),
        // Apps lead: an Excel file opens as a new workbook; the open workbook saves as one to Exports.
        ...(window.mobius.sheets?.importXlsx ? { openExcel: () => pickFile('.xlsx,.xlsm,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', (file) => { closeSettings(); openApp('sheets'); void (async () => {
          const data = (await readFile(file).catch(() => '')).replace(/^data:[^,]*,/, '');
          const made = data ? await sheets.importXlsx(file.name, data) : 'it could not be read';
          if (typeof made === 'string') { setToast(`${file.name} could not be opened: ${made}.`); return; }
          setToast(made.cut ? `Opened ${file.name}. It was bigger than a workbook holds (10,000 rows, 200 columns a sheet), so only part came in.` : `Opened ${file.name} as a workbook.`);
        })(); }) } : {}),
        ...(exportWorkbook ? { exportExcel: exportWorkbook } : {}),
      },
      docs: {
        newDocument: () => createActions.find((a) => a.id === 'doc')!.run(),
        newFolder: () => sendCommand('new-folder'),
        // Apps lead: a Word file opens as a new document, in the folder open now, its pictures kept with it.
        ...(window.mobius.docs?.importDocx ? { openWord: () => pickFile('.docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document', (file) => { closeSettings(); openApp('docs'); void (async () => {
          const importDocx = window.mobius.docs?.importDocx;
          if (!importDocx) return;
          const here = docs.page && !isTemplate(docs.page.path) ? docs.page.path.split('/')[0] : undefined;
          const folder = here ?? docs.notebooks.find((n) => !isTemplate(`${n.name}/`))?.name ?? DEFAULT_FOLDER;
          const data = (await readFile(file).catch(() => '')).replace(/^data:[^,]*,/, '');
          const made = data ? await importDocx(folder, file.name, data).catch(() => null) : null;
          if (!made || 'ok' in made) { setToast(made && 'message' in made ? `${file.name} could not be opened: ${made.message}.` : `${file.name} could not be opened.`); return; }
          await docs.open(made.path, made.title);
          setToast(made.comments ? `Opened ${file.name} as a document, with ${made.comments === 1 ? 'its comment' : `its ${made.comments} comments`}.` : `Opened ${file.name} as a document.`);
        })(); }) } : {}),
        // Apps lead: a new document starts as a copy of the template, in the folder open now (never Templates itself).
        fromTemplate: (path, title) => { closeSettings(); openApp('docs'); void (async () => {
          const read = await window.mobius.docs?.read(path).catch(() => null);
          if (!read || 'ok' in read) { setToast('The template could not be read.'); return; }
          const here = docs.page && !isTemplate(docs.page.path) ? docs.page.path.split('/')[0] : undefined;
          const folder = here ?? docs.notebooks.find((n) => !isTemplate(`${n.name}/`))?.name ?? (await docs.createNotebook(DEFAULT_FOLDER));
          // Named as its first line reads once filled: "Weekly update, {{date}}" makes "Weekly update, Thursday, 19 November 2026".
          const now = new Date();
          const made = folder ? await docs.createPage(folder, fillTemplate(title, now), fillTemplate(read.content, now)) : null;
          if (!made) setToast(`${templateName(title)} could not be started${folder ? ` in ${folder}` : ''}.`);
        })(); },
        // Opens the copy in Templates: what is changed there is what new documents start with.
        saveAsTemplate: () => { const page = docs.page; if (!page || isTemplate(page.path)) return; void (async () => {
          const text = docs.text;
          const folder = docs.notebooks.find((n) => isTemplate(`${n.name}/`))?.name ?? (await docs.createNotebook(TEMPLATES_FOLDER));
          if (folder && await docs.createPage(folder, page.title, text)) setToast(`Saved as a template. New from ${page.title} is under the document's name.`);
        })(); },
      },
      calendar: {
        newEvent: () => createActions.find((a) => a.id === 'event')!.run(),
        quickEvent: () => sendCommand('quick-event'),
        newCalendar: () => sendCommand('new-calendar'),
        today: () => calendar.setAnchor(new Date()),
        mode: (mode) => calendar.setMode(mode),
        weekends: () => setCalendarPrefs({ weekends: !calendarPrefs().weekends }),
        weekNumbers: () => setCalendarPrefs({ weekNumbers: !calendarPrefs().weekNumbers }),
        viewSettings: () => sendCommand('calendar-view-settings'),
        importIcs: () => sendCommand('calendar-import'),
        print: () => sendCommand('calendar-print'),
      },
      agent: { stop: conversation.stop },
    },
  };
  const menus = buildMenus(menuContext);
  const fileMenu = buildFileMenu(menuContext);
  const ownMenu = buildOwnMenu(menuContext);
  // The launcher finds every menu command by name. Going to apps is already there, and editing needs the place you
  // were typing in, so those are left out.
  const launcherCommands: LauncherCommand[] = menus.flatMap((m) => m.items.flatMap((i) => (i.kind === 'item' && !i.disabled && !i.id.startsWith('go-') && !['undo', 'redo', 'cut', 'copy', 'paste', 'select-all', 'launcher', 'all-apps'].includes(i.id)
    ? [{ id: `${m.id}-${i.id}`, label: i.label.replace(/…$/, ''), ...(i.id === 'setup' ? { also: 'setup start over first run onboarding' } : {}), detail: [m.label, i.keys ? describeCombo(i.keys, window.mobius.platform) : ''].filter(Boolean).join(' · '), run: i.run }]
    : [])));
  // And everything you can start (New document, New deck…), wherever you are: the menus only hold the open app's.
  for (const a of createActions) if (!launcherCommands.some((c) => c.label === a.label)) launcherCommands.push({ id: `new-${a.id}`, label: a.label, detail: appName(a.app), run: a.run });
  // Activity: Mobius's own app, found by name.
  // Agents app (marked): it is a side of the Agent app, so it is found here by name.
  launcherCommands.push({ id: 'open-agents', label: 'Agents', detail: 'Your named agents', run: () => { closeSettings(); setSideMode('bots'); openApp('agent'); } });
  // What a new document, workbook or deck can start from, by name ("Invoice"): the Desk is where work begins.
  for (const [app, one, starts] of [['docs', 'document', DOC_STARTS], ['sheets', 'workbook', SHEET_STARTS], ['slides', 'deck', DECK_STARTS]] as const) for (const s of starts) launcherCommands.push({ id: `start-${app}-${s.id}`, label: s.name, detail: `New ${one}`, run: () => w.startFrom(app, s.id) });
  // A space by its name, on the Desk, and a new one: before there is any, this is where one is made.
  if (w.projects.available) launcherCommands.push({ id: 'new-space', label: 'New space', detail: 'Keeps one job’s things and threads together', run: () => { closeSettings(); w.setSpaceSheet('new'); } });
  if (space) launcherCommands.push({ id: 'space-desk', label: 'Desk', detail: 'Everything, from every space', run: () => { setSpaceChosen(''); try { localStorage.setItem(SPACE_KEY, ''); } catch { /* kept while Mobius is open */ } homeTab.current(); } });
  for (const p of workProjects) launcherCommands.push({ id: `space-${p.id}`, label: p.name, detail: 'Space', run: () => { setSpaceChosen(p.id); try { localStorage.setItem(SPACE_KEY, p.id); } catch { /* kept while Mobius is open */ } homeTab.current(); } });
  launcherCommands.push({ id: 'all-apps', label: 'All apps', detail: 'Every app, A to Z', run: openAllApps });
  launcherCommands.push({ id: 'open-activity', label: 'Activity', detail: 'What Mobius did, and what needs you', run: () => { closeSettings(); setSideMode('activity'); openApp('agent'); } });
  // Apps lead: Mail, Calendar, Tasks, Notes, Docs and Files take part in the launcher (app-launcher.ts).
  /** Ctrl+K's Show here, for what has a piece. */
  const withShow = (target: HubTarget, title?: string) => { const show = showTarget(target, title); return show ? { show } : {}; };
  const composeTo = (email: string) => { opener.current = null; closeSettings(); openApp('mail'); mail.compose(); mail.setEditing((e) => (e ? { ...e, to: email } : e)); };
  useDailyLauncherSources({
    openPath: (path) => { opener.current = null; closeSettings(); openChangedFile(path); },
    showPath: (path) => { opener.current = null; closeSettings(); files.reveal(path); openApp('files'); },
    openTarget: (target, label) => { opener.current = null; closeSettings(); openTarget(target, label); },
    composeTo,
    tasksView: (id) => { opener.current = null; closeSettings(); tasks.setView({ kind: 'smart', id }); openApp('tasks'); },
    calendarToday: () => { opener.current = null; closeSettings(); calendar.setAnchor(new Date()); openApp('calendar'); },
    filesTrash: () => { opener.current = null; closeSettings(); files.setPlace({ kind: 'trash' }); openApp('files'); },
    taskList: () => tasks.lists.find((l) => l.name === DEFAULT_LIST_NAME && !l.account)?.name ?? tasks.lists.find((l) => !l.account)?.name ?? tasks.lists[0]?.name ?? DEFAULT_LIST_NAME,
    calendarInto: () => { const writable = calendar.calendars.filter((c) => !calendar.readOnly(c)); return writable.find((c) => !calendar.hidden.has(c)) ?? writable[0] ?? 'Calendar'; },
    addEvent: (into, event) => { void window.mobius.calendar?.add(into, event).then((made) => setToast(!isNotesFailure(made) ? `Added to ${into}` : 'The event could not be added.')); },
    addTask: (list, text, due, time, repeat) => { void tasks.add(list, text, due, time || repeat ? { ...(time ? { time } : {}), ...(repeat ? { repeat } : {}) } : undefined).then((ok) => setToast(ok ? `Added to ${list}` : 'The task could not be added.')); },
  });
  // Apps lead: Messages and Knowledge take part too (app-launcher.ts).
  useMoreLauncherSources({
    openChannel: (account, channel) => { opener.current = null; closeSettings(); openApp('messages'); chat.choose({ account, channel }); },
    knowledge: () => wiki.notebooks,
    openPage: (path, title) => { opener.current = null; closeSettings(); setWikiPlace({ kind: 'page' }); openApp('wiki'); void wiki.open(path, title); },
    howIWork: () => { opener.current = null; openRemembered(); },
    lookAcross: (kind) => { opener.current = null; closeSettings(); setWikiPlace({ kind }); openApp('wiki'); },
    loaded: (id) => used(id) || (id === 'reader' && used('browser')),
    openMade: (id, path, title) => { opener.current = null; closeSettings(); openTarget({ app: id, path, title }, title); },
  });
  // And what each app registered with the launcher (launcher-sources.ts).
  const allCommands = sourceCommands(launcherCommands);
  // What the launcher does, the same from Ctrl+K and from the launcher's own window over other apps.
  // Ctrl+O in Notes opens the launcher narrowed to Notes: the notes edited last, and New note “…” when nothing matches.
  const openNotesLauncher = useCallback(() => openLauncherIn('notes'), [openLauncherIn]);
  useNoteQuickOpen(app === 'notes' && !settingsOpen && !launcherOpen, openNotesLauncher);
  const launcherRecentIn = (scopeApp: AppId): FoundItem[] => (scopeApp !== 'notes' ? [] : recentNotes(notes.notebooks, notes.page?.path).map((n) => ({
    id: n.path, app: 'notes', label: n.title, detail: n.notebook, run: () => { opener.current = null; closeSettings(); openTarget({ app: 'notes', path: n.path, title: n.title }, n.title); },
  })));
  const launcherMakeIn = (scopeApp: AppId, text: string): FoundItem | null => {
    if (scopeApp !== 'notes' || !text) return null;
    const into = folderForNew(notes.page?.path, notes.notebooks);
    return {
      id: 'new-note', app: 'notes', label: `New note “${text.length > 60 ? `${text.slice(0, 59)}…` : text}”`, detail: into ?? 'Notes',
      run: () => { opener.current = null; closeSettings(); openApp('notes'); void (async () => { const nb = into ?? (await notes.createNotebook('Notes')); if (nb) await notes.createPage(nb, text); })(); },
    };
  };
  const launch = {
    // Everything found in your apps: what Mobius already holds, then what each app's own source finds.
    find: (query: string) => findInSources(query, launcherFind(launcherSources(), query).slice(0, 8).map((r) => ({ id: r.key, app: targetApp(r.target) ?? (r.target.app === 'calendar' ? 'calendar' : 'agent'), label: r.title, detail: r.where, run: () => { opener.current = null; closeSettings(); openTarget(r.target, r.title); }, ...withShow(r.target, r.title) }))),
    commands: allCommands,
    /** A file close in meaning, at the line that fits. */
    openFile: (path: string, says?: string) => { opener.current = null; closeSettings(); if (says && path.startsWith('slides/')) showSlideWith(path.slice(7), says); openChangedFile(path); },
    /** 'shelf' where the app has nothing to open, and the Desk shows what it can start from instead. */
    openApp: (id: AppId): 'shelf' | undefined => {
      opener.current = null; closeSettings(); if (id === 'agent') setSideMode('sessions');
      // Research is a mode now: "Research" opens its reports, in Docs' Research folder (earlier ones are still found by name).
      if (id === 'research') { openApp('docs'); const latest = docs.notebooks.find((n) => n.name === RESEARCH_FOLDER)?.pages.slice().sort((a, b) => b.modified - a.modified)[0]; if (latest) void docs.open(latest.path, latest.title); return undefined; }
      if (!openInSpace(id)) openApp(id);
      return shelfNow() === id ? 'shelf' : undefined;
    },
    activateTab: (id: string) => { openApp('browser'); window.mobius.browser.activate(id); },
    newTab,
    openRecent: (item: { app: AppId; ref: string; label: string }) => { opener.current = null; closeSettings(); const target = targetOfRef(item.ref); if (target) openTarget(target, item.label); else openApp(item.app); },
    places: { home: () => { closeSettings(); setSideMode('sessions'); openApp('agent'); }, activity: ownApp('activity'), changes: ownApp('changes'), abilities: ownApp('extensions'), settings: () => openSettings() },
    openMobius: () => { closeSettings(); if (hasRight) openRight(); else openApp('agent'); setFocusToken((n) => n + 1); },
    // Mobius opens with the thing chosen attached, as an item is from inside its app; the person says what to ask.
    askAbout: (item: { app?: AppId; label: string; detail?: string }) => {
      closeSettings();
      if (hasRight) openRight(); else openApp('agent');
      const where = item.app ? appName(item.app) : 'Mobius';
      const text = [`${item.label}, in ${where}.`, item.detail ? `Details: ${item.detail}` : ''].filter(Boolean).join('\n');
      setIncoming({ token: Date.now(), item: { kind: 'file', title: item.label.slice(0, 120), source: where, text: text.slice(0, MAX_CONTEXT_ITEM_CHARS) } });
      setFocusToken((n) => n + 1);
    },
    ask: settings?.configured ? (question: string) => {
      setChatOpen(true); setFocusToken((n) => n + 1);
      // With the Desk on, what is open goes along, as it does from the thread's own message box.
      const here = app !== 'agent' ? hereOf(w.surface) : null;
      sendAsked(question, here ? [here.item] : []);
    } : undefined,
  };
  // Plain commands typed or said to Mobius run these at once, without the model (app-reflex.ts).
  setAppReflexes({ commands: allCommands, openApp: launch.openApp });
  const launchNow = useRef(launch);
  const openThing = useRef((target: HubTarget) => { closeSettings(); openTarget(target); });
  openThing.current = (target) => { closeSettings(); openTarget(target); };
  const foundForWindow = useRef(new Map<string, () => void>());
  launchNow.current = launch;
  // Chosen in the launcher's own window: Mobius has come forward, and opens it here.
  useEffect(() => window.mobius.float?.onLaunch((value) => {
    const chosen = parseLaunchChoice(value);
    const l = launchNow.current;
    if (!chosen) return;
    if (chosen.kind === 'app') { if (findApp(chosen.app)) l.openApp(chosen.app as AppId); }
    else if (chosen.kind === 'recent') { if (findApp(chosen.app)) l.openRecent({ app: chosen.app as AppId, ref: chosen.ref, label: chosen.label }); }
    else if (chosen.kind === 'place') l.places[chosen.place]();
    else if (chosen.kind === 'tab') l.activateTab(chosen.id);
    else if (chosen.kind === 'new-tab') homeTab.current();
    else if (chosen.kind === 'mobius') l.openMobius();
    else if (chosen.kind === 'live') { setChatOpen(true); setTalkToken((n) => n + 1); }
    else if (chosen.kind === 'ask-about') l.askAbout({ ...(findApp(chosen.app) ? { app: chosen.app as AppId } : {}), label: chosen.label, ...(chosen.detail ? { detail: chosen.detail } : {}) });
    else if (chosen.kind === 'ask') { if (chosen.text.trim() && l.ask) l.ask(chosen.text); else l.openMobius(); }
    else if (chosen.kind === 'task') startTaskNow.current(chosen.text);
    else if (chosen.kind === 'found') foundForWindow.current.get(chosen.id)?.();
    else if (chosen.kind === 'open') openThing.current(chosen.target as HubTarget);
    else if (chosen.kind === 'command') l.commands.find((c) => c.id === chosen.id)?.run();
  }), []);
  // The launcher's own window asks what is found for its words; it gets them as plain rows, and opens one by its id.
  useEffect(() => window.mobius.float?.onFind(async (query) => {
    const l = launchNow.current;
    const items = query.trim() ? await l.find(query.trim()) : [];
    // With nothing typed, the widgets too, from what the apps hold now; each opened by its id like a found item.
    const widgets = query.trim() ? [] : widgetsForWindow.current();
    foundForWindow.current = new Map([...items.map((item) => [`${item.app}:${item.id}`, item.run] as const), ...widgets.map((w) => [`widget:${w.id}`, w.run] as const)]);
    return {
      items: items.map((item) => ({ id: `${item.app}:${item.id}`, app: item.app, label: item.label, ...(item.detail ? { detail: item.detail } : {}) })),
      commands: l.commands.map((c) => ({ id: c.id, label: c.label, ...(c.detail ? { detail: c.detail } : {}) })),
      ...(widgets.length ? { widgets: widgets.map(({ run: _run, target: _target, ...w }) => w) } : {}),
    };
  }), []);
  // On macOS the menus go in the system menu bar; elsewhere they are drawn in the toolbar.
  const nativeMenus = window.mobius.platform === 'darwin' && window.mobius.menu !== undefined;
  const menusNow = useRef(menus);
  menusNow.current = menus;
  const menuData = JSON.stringify(menusAsData(menus));
  useEffect(() => { if (nativeMenus) void window.mobius.menu?.set(JSON.parse(menuData) as ReturnType<typeof menusAsData>).catch(() => undefined); }, [nativeMenus, menuData]);
  useEffect(() => window.mobius.menu?.onSelect((id) => {
    const item = findItem(menusNow.current, id);
    if (item && !item.disabled) item.run();
  }), []);
  return {
    menuContext, menus, fileMenu, ownMenu, composeTo, allCommands, launcherRecentIn, launcherMakeIn, launch,
    nativeMenus,
  };
}

/** What the main window has once this part has run: everything before it, and its own. */
export type WithMenus = WithAsking & ReturnType<typeof useMenus>;
