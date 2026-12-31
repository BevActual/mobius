import { NOTE_SORTS, type NoteSort } from '../common/library/note-sort';
import type { AppId } from '../apps';
import { templateName } from '../common/pages/docs-view';

/**
 * Mobius's menus as plain data: File, Edit, View, Go, the open app's own menu, Window and Help. One definition, shown as
 * menus in the window's toolbar (Windows and Linux) and meant for the menu bar on macOS.
 */
export type MenuItem =
  | { kind: 'item'; id: string; label: string; keys?: string; disabled?: boolean; checked?: boolean; run: () => void }
  | { kind: 'separator' };
export interface Menu { id: string; label: string; items: MenuItem[] }

const item = (id: string, label: string, run: () => void, extra: { keys?: string; disabled?: boolean; checked?: boolean } = {}): MenuItem => ({ kind: 'item', id, label, run, ...extra });
const separator: MenuItem = { kind: 'separator' };

/** What the menus can do, and what is true now. Everything here already exists in the app; the menus only gather it. */
export interface MenuContext {
  app: AppId;
  /** A place (Settings, Store) is showing, not an app: there is no app menu. */
  place?: boolean;
  apps: readonly { id: AppId; name: string }[];
  keys: { newTab?: string; closeTab?: string; settings?: string; find?: string; launcher?: string; splitView?: string; littleMobius?: string; address?: string };
  state: {
    commenting: boolean;
    split: boolean;
    canSplit: boolean;
    miniOpen: boolean;
    /** Today's piece is beside the work (docs/design/pieces.md). */
    todayBeside: boolean;
    /** Polish pilot: the living trefoil in place of the dot matrix while Mobius works. */
    trefoil: boolean;
    /** The one-row bar and the look that comes with it, in the apps that have it (new-look.ts). */
    newLook: boolean;
    /** Polish pilot: the glow round the app Mobius works in, and the shimmering caption. */
    glow: boolean;
    zoom: number;
    browser: { hasPage: boolean; canBack: boolean; canForward: boolean; bookmarked: boolean; pinned: boolean };
    notes: { hasPage: boolean; locked: 'locked' | 'open' | null; anyOpenLocked: boolean; pinned: boolean; changed: boolean; checkedLast: boolean; sort: NoteSort; isTemplate: boolean; templates: readonly { name: string }[] };
    docs: { hasPage: boolean; isTemplate: boolean; templates: readonly { path: string; title: string }[] };
    tasks: { inList: boolean; done: number };
    calendar: { mode: 'day' | 'week' | 'month' | 'year' | 'agenda'; weekends?: boolean; weekNumbers?: boolean };
    agent: { busy: boolean };
  };
  do: {
    create: Record<'conversation' | 'tab' | 'note' | 'task', () => void>;
    closeTab: () => void;
    settings: () => void;
    shortcuts: () => void;
    /** The "?" sheet: every shortcut of the open app at a glance. */
    shortcutSheet: () => void;
    learn: () => void;
    setup: () => void;
    profiles: () => void;
    about: () => void;
    edit: (command: 'undo' | 'redo' | 'cut' | 'copy' | 'paste' | 'selectAll') => void;
    find: () => void;
    toggleComments: () => void;
    toggleSplit: () => void;
    toggleMini: () => void;
    toggleTodayBeside: () => void;
    toggleTrefoil: () => void;
    toggleNewLook: () => void;
    toggleGlow: () => void;
    zoom: (zoom: number) => void;
    open: (app: AppId) => void;
    allApps: () => void;
    launcher: () => void;
    browser: { back: () => void; forward: () => void; reload: () => void; address: () => void; bookmark: () => void; pin: () => void; reopen: () => void; nextSpace: () => void; previousSpace: () => void; selection: () => void; saveToReader: () => void; print: () => void; savePdf: () => void; capture: () => void };
    notes: { open: () => void; newNotebook: () => void; today: () => void; pin: () => void; duplicate: () => void; changes: () => void; history: () => void; attachments: () => void; lock: () => void; removeLock: () => void; lockNow: () => void; clip: () => void; markdown: () => void; checkedLast: () => void; sortBy: (by: NoteSort) => void; fromTemplate: (name: string) => void; saveAsTemplate: () => void; editTemplates: () => void };
    tasks: { newList: () => void; clearDone: () => void; today: () => void; scheduled: () => void };
    docs: { newDocument: () => void; newFolder: () => void; fromTemplate: (path: string, title: string) => void; saveAsTemplate: () => void; openWord?: () => void };
    video: { newProject: () => void; showFolder: () => void };
    recorder: { record: () => void; screenshot: () => void };
    music: { newSong: () => void; firstPage: () => void; play: () => void };
    photo: { newAlbum: () => void; export: () => void };
    paint: { newPicture: () => void; exportPng: () => void };
    design: { newDesign: () => void; newFolder: () => void };
    whiteboard: { newBoard: () => void; newFolder: () => void; newSticky: () => void };
    research: { newResearch: () => void; newFolder: () => void };
    reader: { newList: () => void };
    database: { newDatabase: () => void; importCsv: () => void; newTable: () => void; exportCsv: () => void; exportXlsx: () => void };
    terminal: { clear: () => void };
    code: { newProject: () => void; openFolder?: () => void; addFolder?: () => void; cloneRepo?: () => void; newFile: () => void; save: () => void; runTests: () => void; runTask: () => void; snippets?: () => void; zen?: () => void };
    sheets: { newWorkbook: () => void; newSheet: () => void; insertRow: () => void; openExcel?: () => void; exportExcel?: () => void; print?: () => void; savePdf?: () => void };
    mail: { newMessage: () => void; getMail: () => void };
    slides: { newDeck: () => void; openPowerPoint?: () => void; exportPowerPoint?: () => void; print?: () => void; savePdf?: () => void };
    calendar: { newEvent: () => void; quickEvent: () => void; newCalendar: () => void; today: () => void; mode: (mode: 'day' | 'week' | 'month' | 'year' | 'agenda') => void; weekends?: () => void; weekNumbers?: () => void; viewSettings?: () => void; importIcs?: () => void; print?: () => void };
    agent: { stop: () => void };
  };
}

/** Stop is always Command-period (Control-period elsewhere), as in the design; it is not rebound. */
export const STOP_KEYS = 'mod+.';

/** The zoom steps View offers, within what appearance allows. */
export const ZOOM_STEPS = [0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2] as const;
/** The next step up (or down) from `zoom`, even when it sits between steps; at either end it stays. */
export const nextZoom = (zoom: number, step: 1 | -1): number =>
  step === 1 ? ZOOM_STEPS.find((z) => z > zoom + 1e-9) ?? ZOOM_STEPS.at(-1)! : [...ZOOM_STEPS].reverse().find((z) => z < zoom - 1e-9) ?? ZOOM_STEPS[0];

export function buildMenus(c: MenuContext): Menu[] {
  const { state: s, do: d, keys } = c;
  const file: Menu = { id: 'file', label: 'File', items: [
    item('new-conversation', 'New chat', d.create.conversation),
    item('new-tab', 'New tab', d.create.tab, { keys: keys.newTab }),
    item('new-note', 'New note', d.create.note),
    item('new-task', 'New task', d.create.task),
    separator,
    item('close-tab', 'Close tab', d.closeTab, { keys: keys.closeTab, disabled: c.app !== 'browser' || !s.browser.hasPage }),
    separator,
    item('profiles', 'Profiles…', d.profiles),
    item('settings', 'Settings…', d.settings, { keys: keys.settings }),
  ] };
  const edit: Menu = { id: 'edit', label: 'Edit', items: [
    item('undo', 'Undo', () => d.edit('undo'), { keys: 'mod+z' }),
    item('redo', 'Redo', () => d.edit('redo'), { keys: 'mod+shift+z' }),
    separator,
    item('cut', 'Cut', () => d.edit('cut'), { keys: 'mod+x' }),
    item('copy', 'Copy', () => d.edit('copy'), { keys: 'mod+c' }),
    item('paste', 'Paste', () => d.edit('paste'), { keys: 'mod+v' }),
    item('select-all', 'Select all', () => d.edit('selectAll'), { keys: 'mod+a' }),
    separator,
    item('find', 'Find on page…', d.find, { keys: keys.find, disabled: c.app !== 'browser' || !s.browser.hasPage }),
  ] };
  const view: Menu = { id: 'view', label: 'View', items: [
    // The open app's own panels (Mailboxes, Sections, Tabs...) and Mobius are listed at the end by their own names, with
    // their real state: never a generic "Sidebar" or "Agent panel" (docs/design/guide.md, Naming panels).
    item('comments', 'Comments', d.toggleComments, { keys: 'c', checked: s.commenting }),
    separator,
    // Notes: Sort notes by, as Apple Notes, in View (docs/design/notes.md, Sorting): one of three, the chosen one ticked.
    ...(c.app === 'notes' && !c.place ? [...NOTE_SORTS.map((o) => item(`sort-${o.id}`, `Sort notes by ${o.label.toLowerCase()}`, () => d.notes.sortBy(o.id), { checked: s.notes.sort === o.id })), separator] : []),
    item('zoom-in', 'Zoom in', () => d.zoom(nextZoom(s.zoom, 1)), { disabled: s.zoom >= ZOOM_STEPS.at(-1)! }),
    item('zoom-out', 'Zoom out', () => d.zoom(nextZoom(s.zoom, -1)), { disabled: s.zoom <= ZOOM_STEPS[0] }),
    item('zoom-reset', 'Actual size', () => d.zoom(1), { disabled: s.zoom === 1 }),
    separator,
    item('new-look', 'New look', d.toggleNewLook, { checked: s.newLook }),
    item('trefoil', 'Living trefoil (preview)', d.toggleTrefoil, { checked: s.trefoil }),
    item('glow', 'Glow and shimmer (preview)', d.toggleGlow, { checked: s.glow }),
  ] };
  const go: Menu = { id: 'go', label: 'Go', items: [
    // Settings and Store are places, not apps: after the apps, on their own.
    ...c.apps.filter((a) => a.id !== 'skills').map((a) => item(`go-${a.id}`, a.name, () => d.open(a.id), { checked: !c.place && a.id === c.app })),
    separator,
    item('go-settings', 'Settings…', d.settings, { keys: keys.settings, checked: !!c.place }),
    item('go-store', 'Store…', () => d.open('skills'), { checked: !c.place && c.app === 'skills' }),
    separator,
    item('all-apps', 'All apps…', d.allApps),
    item('launcher', 'Find apps, pages and commands…', d.launcher, { keys: keys.launcher }),
  ] };
  const window: Menu = { id: 'window', label: 'Window', items: [
    item('split', 'Split view', d.toggleSplit, { keys: keys.splitView, checked: s.split, disabled: !s.canSplit && !s.split }),
    item('mini', 'Floating Mobius', d.toggleMini, { keys: keys.littleMobius, checked: s.miniOpen }),
    item('today-beside', 'Today beside the work', d.toggleTodayBeside, { checked: s.todayBeside }),
  ] };
  const help: Menu = { id: 'help', label: 'Help', items: [
    item('learn', 'Mobius Guide', d.learn),
    item('setup', 'Set up Mobius', d.setup),
    // No keys here: "?" as a menu accelerator (macOS) would be taken from every text field. The sheet names it.
    item('shortcut-sheet', 'Shortcuts at a glance', d.shortcutSheet),
    item('shortcuts', 'Change keyboard shortcuts…', d.shortcuts),
    item('about', 'About Mobius', d.about),
  ] };
  const own = c.place ? null : appMenu(c);
  return [file, edit, view, go, ...(own ? [own] : []), window, help];
}

/**
 * The File menu in the window's title row (Windows and Linux; macOS has the whole menu bar): making and closing things,
 * the places that are not apps, then Keyboard shortcuts and Help at its foot. Edit's commands are on their keys, the
 * right-click menu and the pinned Undo and Redo; View is a tab; Go is the app icon; Window is in View.
 */
export function buildFileMenu(c: MenuContext): Menu {
  const { state: s, do: d, keys } = c;
  return { id: 'file', label: 'File', items: [
    item('new-conversation', 'New chat', d.create.conversation),
    item('new-tab', 'New tab', d.create.tab, { keys: keys.newTab }),
    item('new-note', 'New note', d.create.note),
    item('new-task', 'New task', d.create.task),
    separator,
    item('launcher', 'Open…', d.launcher, { keys: keys.launcher }),
    item('all-apps', 'All apps…', d.allApps),
    item('close-tab', 'Close tab', d.closeTab, { keys: keys.closeTab, disabled: c.app !== 'browser' || !s.browser.hasPage }),
    separator,
    item('go-store', 'Store…', () => d.open('skills')),
    item('profiles', 'Profiles…', d.profiles),
    item('settings', 'Settings…', d.settings, { keys: keys.settings }),
    separator,
    item('shortcut-sheet', 'Keyboard shortcuts', d.shortcutSheet),
    item('shortcuts', 'Change keyboard shortcuts…', d.shortcuts),
    item('learn', 'Guide', d.learn),
    item('setup', 'Set up Mobius', d.setup),
    item('about', 'About Mobius', d.about),
  ] };
}

/**
 * The app's own menu, in its Home tab until the app's round gives it tabs of its own: what was the app's menu in the
 * title row, with the Notes sort order (once in View) and the Browser's Find.
 */
export function buildHomeMenu(c: MenuContext): Menu | null {
  if (c.place) return null;
  const own = appMenu(c);
  if (!own) return null;
  const { state: s, do: d } = c;
  if (c.app === 'notes') return { ...own, items: [...own.items, separator, ...NOTE_SORTS.map((o) => item(`sort-${o.id}`, `Sort notes by ${o.label.toLowerCase()}`, () => d.notes.sortBy(o.id), { checked: s.notes.sort === o.id }))] };
  if (c.app === 'browser' || c.app === 'reader') return { ...own, items: [...own.items, separator, item('find', 'Find on page…', d.find, { keys: c.keys.find, disabled: !s.browser.hasPage })] };
  return own;
}

/** The open app's own menu: what that app does, all in one place. */
function appMenu(c: MenuContext): Menu | null {
  const { state: s, do: d, keys } = c;
  switch (c.app) {
    case 'browser':
    case 'reader': // Reader is the Browser's reader mode: one Browser menu, with its reading lists at the end.
      return { id: 'app', label: 'Browser', items: [
        item('back', 'Back', d.browser.back, { keys: 'alt+left', disabled: !s.browser.canBack }),
        item('forward', 'Forward', d.browser.forward, { keys: 'alt+right', disabled: !s.browser.canForward }),
        item('reload', 'Reload', d.browser.reload, { keys: 'mod+r', disabled: !s.browser.hasPage }),
        item('address', 'Go to the address bar', d.browser.address, { keys: keys.address }),
        separator,
        item('bookmark', s.browser.bookmarked ? 'Remove bookmark' : 'Bookmark this page', d.browser.bookmark, { keys: 'mod+d', disabled: !s.browser.hasPage }),
        item('pin-page', s.browser.pinned ? 'Unpin' : 'Pin', d.browser.pin, { disabled: !s.browser.hasPage }),
        item('reopen', 'Reopen closed tab', d.browser.reopen, { keys: 'mod+shift+t' }),
        item('next-space', 'Next space', d.browser.nextSpace, { keys: 'mod+alt+right' }),
        item('previous-space', 'Previous space', d.browser.previousSpace, { keys: 'mod+alt+left' }),
        separator,
        item('selection', 'Selected text…', d.browser.selection, { disabled: !s.browser.hasPage }),
        item('save-to-reader', 'Save page to Read later', d.browser.saveToReader, { disabled: !s.browser.hasPage }),
        item('print', 'Print…', d.browser.print, { keys: 'mod+p', disabled: !s.browser.hasPage }),
        item('save-pdf', 'Save as PDF', d.browser.savePdf, { disabled: !s.browser.hasPage }),
        item('capture-page', 'Save a picture of the page', d.browser.capture, { disabled: !s.browser.hasPage }),
        item('new-list', 'New reading list', d.reader.newList),
      ] };
    case 'notes':
      return { id: 'app', label: 'Notes', items: [
        item('new-page', 'New note', c.do.create.note, { keys: 'mod+n' }),
        item('open-note', 'Open note…', d.notes.open, { keys: 'mod+o' }),
        item('today-note', 'Today’s note', d.notes.today),
        item('new-notebook', 'New notebook', d.notes.newNotebook),
        separator,
        // A new note from a template: the Meeting and Project kept here, then the notes in Templates (docs/design/notes.md).
        ...s.notes.templates.slice(0, 12).map((t) => item(`note-template-${t.name}`, `New from ${t.name}`, () => d.notes.fromTemplate(t.name))),
        item('save-note-template', 'Save as template', d.notes.saveAsTemplate, { disabled: !s.notes.hasPage || s.notes.isTemplate }),
        item('edit-note-templates', 'Edit templates…', d.notes.editTemplates),
        separator,
        item('changes', 'Show what the agent changed', d.notes.changes, { disabled: !s.notes.changed }),
        item('pin-note', s.notes.pinned ? 'Unpin' : 'Pin', d.notes.pin, { disabled: !s.notes.hasPage }),
        item('duplicate-note', 'Duplicate', d.notes.duplicate, { disabled: !s.notes.hasPage }),
        separator,
        item('history', 'Version history…', d.notes.history, { disabled: !s.notes.hasPage }),
        item('note-attachments', 'View attachments…', d.notes.attachments),
        // A note locked with a password (note-lock.ts), as Apple Notes locks one.
        s.notes.locked ? item('remove-lock', 'Remove lock', d.notes.removeLock, { disabled: s.notes.locked !== 'open' }) : item('lock-note', 'Lock note…', d.notes.lock, { disabled: !s.notes.hasPage }),
        item('lock-now', 'Lock now', d.notes.lockNow, { disabled: !s.notes.anyOpenLocked }),
        item('clip-page', 'Clip a web page…', d.notes.clip, { disabled: !s.notes.hasPage }),
        item('show-markdown', 'Show Markdown', d.notes.markdown, { disabled: !s.notes.hasPage }),
        separator,
        // A note option, not a text style (panel look review): Apple Notes' Sort checked items, kept for every note.
        item('checked-last', 'Move checked items to the bottom', d.notes.checkedLast, { checked: s.notes.checkedLast }),
      ] };
    case 'tasks':
      return { id: 'app', label: 'Tasks', items: [
        item('new-task-here', 'New task', c.do.create.task),
        item('new-list', 'New list', d.tasks.newList),
        separator,
        item('today', 'Today', d.tasks.today),
        item('scheduled', 'Upcoming', d.tasks.scheduled),
        separator,
        item('clear-done', s.tasks.done > 0 ? `Clear ${s.tasks.done} completed` : 'Clear completed', d.tasks.clearDone, { disabled: !s.tasks.inList || s.tasks.done === 0 }),
      ] };
    case 'slides':
      return { id: 'app', label: 'Slides', items: [
        item('new-deck', 'New deck', d.slides.newDeck),
        // Apps lead: PowerPoint decks in and out.
        ...(d.slides.openPowerPoint ? [separator, item('open-pptx', 'Open a PowerPoint file…', d.slides.openPowerPoint)] : []),
        ...(d.slides.exportPowerPoint ? [item('export-pptx', 'Export as PowerPoint (.pptx)', d.slides.exportPowerPoint)] : []),
        ...(d.slides.print ? [separator, item('print', 'Print or save as PDF…', d.slides.print, { keys: 'mod+p' })] : []),
        ...(d.slides.savePdf ? [item('save-pdf', 'Save to PDFs', d.slides.savePdf)] : []),
      ] };
    case 'mail':
      return { id: 'app', label: 'Mail', items: [
        item('new-message', 'New message', d.mail.newMessage),
        item('get-mail', 'Check for mail', d.mail.getMail),
      ] };
    case 'video':
      return { id: 'app', label: 'Video', items: [
        item('new-video-project', 'New project', d.video.newProject),
        item('show-footage', 'Show folder', d.video.showFolder),
      ] };
    case 'recorder':
      return { id: 'app', label: 'Recorder', items: [
        item('record', 'Record…', d.recorder.record),
        item('take-screenshot', 'Screenshot…', d.recorder.screenshot),
      ] };
    case 'studio':
      return { id: 'app', label: 'Music', items: [
        item('new-song', 'New song', d.music.newSong),
        item('song-first-page', 'Start from a groove', d.music.firstPage),
        item('play-song', 'Play or stop', d.music.play),
      ] };
    case 'canvas':
      return { id: 'app', label: 'Paint', items: [
        item('new-picture', 'New picture…', d.paint.newPicture, { keys: 'mod+n' }),
        item('export-picture', 'Export to Photo', d.paint.exportPng),
      ] };
    case 'photo':
      return { id: 'app', label: 'Photo', items: [
        item('new-album', 'New album', d.photo.newAlbum),
        item('export-photo', 'Export…', d.photo.export),
      ] };
    case 'design':
      return { id: 'app', label: 'Design', items: [
        item('new-design', 'New design', d.design.newDesign),
        item('new-folder', 'New folder', d.design.newFolder),
      ] };
    case 'terminal':
      return { id: 'app', label: 'Terminal', items: [
        item('clear-terminal', 'Clear', d.terminal.clear),
      ] };
    case 'database':
      return { id: 'app', label: 'Database', items: [
        item('new-database', 'New database', d.database.newDatabase),
        item('new-table', 'New table', d.database.newTable),
        separator,
        item('import-csv', 'Import a CSV file…', d.database.importCsv),
        item('export-table-csv', 'Export table as CSV', d.database.exportCsv),
        item('export-table-xlsx', 'Export table as Excel (.xlsx)', d.database.exportXlsx),
      ] };
    case 'research':
      return { id: 'app', label: 'Research', items: [
        item('new-research', 'New research', d.research.newResearch),
        item('new-folder', 'New folder', d.research.newFolder),
      ] };
    case 'board':
      return { id: 'app', label: 'Whiteboard', items: [
        item('new-board', 'New board', d.whiteboard.newBoard),
        item('new-folder', 'New folder', d.whiteboard.newFolder),
        separator,
        item('new-sticky', 'New sticky note', d.whiteboard.newSticky),
      ] };
    case 'code':
      return { id: 'app', label: 'Code', items: [
        item('new-project', 'New project', d.code.newProject),
        ...(d.code.openFolder ? [item('open-folder', 'Open folder…', d.code.openFolder)] : []),
        ...(d.code.addFolder ? [item('add-folder', 'Add folder to this project…', d.code.addFolder)] : []),
        ...(d.code.cloneRepo ? [item('clone-repo', 'Clone repository…', d.code.cloneRepo)] : []),
        item('new-file', 'New file', d.code.newFile),
        separator,
        item('save-file', 'Save', d.code.save),
        item('run-tests', 'Run tests', d.code.runTests),
        item('run-task', 'Run task…', d.code.runTask, { keys: 'Ctrl+Shift+B' }),
        ...(d.code.snippets ? [separator, item('snippets', 'Project snippets', d.code.snippets)] : []),
        ...(d.code.zen ? [separator, item('zen-mode', 'Zen mode', d.code.zen)] : []),
      ] };
    case 'sheets':
      return { id: 'app', label: 'Sheets', items: [
        item('new-workbook', 'New workbook', d.sheets.newWorkbook),
        item('new-sheet', 'New sheet', d.sheets.newSheet),
        // Apps lead: Excel workbooks in and out.
        ...(d.sheets.openExcel ? [separator, item('open-excel', 'Open an Excel file…', d.sheets.openExcel)] : []),
        ...(d.sheets.exportExcel ? [item('export-excel', 'Export as Excel (.xlsx)', d.sheets.exportExcel)] : []),
        ...(d.sheets.print ? [separator, item('print', 'Print or save as PDF…', d.sheets.print, { keys: 'mod+p' })] : []),
        ...(d.sheets.savePdf ? [item('save-pdf', 'Save to PDFs', d.sheets.savePdf)] : []),
      ] };
    case 'docs':
      return { id: 'app', label: 'Docs', items: [
        item('new-document', 'New document', d.docs.newDocument),
        item('new-folder', 'New folder', d.docs.newFolder),
        ...(d.docs.openWord ? [item('open-word', 'Open a Word file…', d.docs.openWord)] : []),
        // Apps lead: templates are the documents in the Templates folder.
        ...(s.docs.templates.length ? [separator, ...s.docs.templates.slice(0, 12).map((t) => item(`template-${t.path}`, `New from ${templateName(t.title)}`, () => d.docs.fromTemplate(t.path, t.title)))] : []),
        separator,
        item('save-template', 'Save as template', d.docs.saveAsTemplate, { disabled: !s.docs.hasPage || s.docs.isTemplate }),
      ] };
    case 'calendar':
      return { id: 'app', label: 'Calendar', items: [
        item('new-event', 'New event', d.calendar.newEvent, { keys: 'mod+n' }),
        item('quick-event', 'Quick event…', d.calendar.quickEvent, { keys: 'q' }),
        item('new-calendar', 'New calendar', d.calendar.newCalendar),
        ...(d.calendar.importIcs ? [item('import-ics', 'Import .ics file…', d.calendar.importIcs)] : []),
        ...(d.calendar.print ? [item('print', 'Print…', d.calendar.print, { keys: 'mod+p' })] : []),
        separator,
        item('show-today', 'Go to today', d.calendar.today, { keys: 't' }),
        separator,
        item('day', 'Day', () => d.calendar.mode('day'), { keys: 'd', checked: s.calendar.mode === 'day' }),
        item('week', 'Week', () => d.calendar.mode('week'), { keys: 'w', checked: s.calendar.mode === 'week' }),
        item('month', 'Month', () => d.calendar.mode('month'), { keys: 'm', checked: s.calendar.mode === 'month' }),
        item('year', 'Year', () => d.calendar.mode('year'), { keys: 'y', checked: s.calendar.mode === 'year' }),
        item('agenda', 'Agenda', () => d.calendar.mode('agenda'), { keys: 'a', checked: s.calendar.mode === 'agenda' }),
        ...(d.calendar.weekends && d.calendar.weekNumbers && d.calendar.viewSettings ? [
          separator,
          item('show-weekends', 'Show weekends', d.calendar.weekends, { checked: s.calendar.weekends !== false }),
          item('week-numbers', 'Week numbers', d.calendar.weekNumbers, { checked: s.calendar.weekNumbers === true }),
          item('calendar-view-settings', 'Week and time zone…', d.calendar.viewSettings),
        ] : []),
      ] };
    case 'agent':
      return { id: 'app', label: 'Conversation', items: [
        item('new-conversation-here', 'New chat', c.do.create.conversation),
        item('stop', 'Stop', d.agent.stop, { keys: STOP_KEYS, disabled: !s.agent.busy }),
      ] };
    default:
      return null;
  }
}

/** The menus as plain data for the macOS menu bar: everything but what each item runs. */
export function menusAsData(menus: Menu[]) {
  return menus.map((m) => ({
    id: m.id,
    label: m.label,
    items: m.items.map((i) => (i.kind === 'separator' ? { kind: 'separator' as const } : { kind: 'item' as const, id: i.id, label: i.label, ...(i.keys ? { keys: i.keys } : {}), ...(i.disabled ? { disabled: true } : {}), ...(i.checked !== undefined ? { checked: i.checked } : {}) })),
  }));
}

/** The item with this id, for a choice made in the menu bar. */
export function findItem(menus: Menu[], id: string) {
  for (const m of menus) for (const i of m.items) if (i.kind === 'item' && i.id === id) return i;
  return undefined;
}
