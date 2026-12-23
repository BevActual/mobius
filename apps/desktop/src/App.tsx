import { AppBoundary, Boundary } from './AppBoundary';
import { setAppReflexes } from './app-reflex';
import { shellStandsDown } from './ui/keyboardClaim';
import { plainText } from './terminal-ansi';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { MenuBar } from './MenuBar';
import { PointRing } from './PointRing';
import { buildFileMenu, buildHomeMenu, buildMenus, nextZoom, ZOOM_STEPS, type Menu, type MenuContext, type MenuItem, findItem, menusAsData } from './menus';
import { sendCommand } from './commands';
import { isNotesFailure, type SettingByMobius, MAIN_BOT_ID, parseLaunchChoice, withSteps, conversationIdFor, MAX_CONTEXT_ITEM_CHARS, MAX_FAVOURITES, type Favourite, actionForPress, describeCombo, FIXED_KEYS, settleBindings, botOfConversation, type ContextItem, type KeyPress, type MailContent, type NoteComment, type CalendarEvent, type CalendarMeeting, type UsageRow, type CodeCheck } from '@mobius/shared';
import { MEETINGS_NOTEBOOK, meetingNote } from './note-insert';
import { citeWhenOpen, listForSource, noteForSource, pageForSource } from './note-sources';
import { ClaimSources } from './RichText';
import { commentsOutline } from './NoteComments';
import { rememberTitles } from './ReviewStrip';
import { appName, askAbout, findApp, homeApp, isAvailable, isInstalled, isListed, setInstalledApps, type AppId, noteOpened, noteRecentItem, recentItems, APPS, COMPACT_APPS } from './apps';
import { databaseOutline, DEBUG_TEST, isStarter, noteContext, sheetItem, suggestionsFor, tasksContext, type SurfaceState } from './surface';
import { trayShown, type TrayShown } from './tray';
import { ChatPanel } from './ChatPanel';
import { morphOut, switchIn, useMorphIn } from './motion';
import { ConversationSidebar, type SideMode } from './ConversationSidebar';
import { HomeBar } from './HomeBar';
import { ActivityPage, ActivitySidebar, activitySub, useActivityFeed } from './ActivityApp';
import { AgentPage, agentWhen, useSchedules, type AgentView } from './AgentPage';
import { useFreshCallback } from './useFreshCallback';
import { useBookmarks } from './useBookmarks';
import { useArchive } from './useArchive';
import { useBots } from './useBots';
import { useDownloads } from './useDownloads';
import { GoButton, Launcher, pinnedApps, type FoundItem } from './Launcher';
import { Resizer } from './Resizer';
import { useAutoHide } from './useAutoHide';
import { UpdateNotice } from './UpdateNotice';
import { pressOf, setShellBindings, takeEarlyKeys } from './early-keys';
import { CommentButton, CommentLayer, CommentsGroup, useCommentThreads, useOpenComments, useSuggestions } from './Comments';
import type { Side } from './resize';
import { useAgentSettings } from './useAgentSettings';
import { useBrowser } from './useBrowser';
import { useAppearance } from './useAppearance';
import { usePreferences } from './usePreferences';
import { useConversation } from './useConversation';
import { SettingsPage } from './settings/SettingsPage';
import { useCoreStatus } from './useCoreStatus';
import { PAGES_MOVED, useNotes, type PagesMoved } from './useNotes';
import { followed as spaceFollowed, type PageMoved } from './space-follow';
import { saveAll, saveTyped } from './saveBeforeQuit';
import { NotesSidebar } from './NotesSidebar';
import { TasksGlance, TasksListPiece, TasksPage, TasksSidebar } from './Tasks';
import { CalendarDayPiece } from './Calendar';
import { NotePiece } from './NotePiece';
import { PIECE_APP, pieceFitsBeside, pieceKey, showTarget, pieceName, piecePanelId, putAway, putAwayMobius, showPiece, usePieces, workOpenIn, workToShow, type MobiusWork, type OpenPiece } from './pieces';
import { CalendarGlance, CalendarPage, CalendarSidebar } from './Calendar';
import { setLanguage } from './i18n';
import { DEFAULT_FOLDER, DocEditor, DocsSidebar, type WritingTool } from './Docs';
import { fillTemplate, isTemplate, TEMPLATES_FOLDER, templateName, templatesIn } from './docs-view';
import { SheetGrid, SheetsGlance, SheetsSidebar } from './Sheets';
import { MailPage, MailSidebar, MailThreadPiece, mailPlace } from './Mail';
import { MessagesPage, MessagesSidebar, useRailChoice } from './Messages';
import { useMessages } from './useMessages';
import { SlidesEditor, SlidesSidebar, deckForPowerPoint, type SlidesTool } from './Slides';
import { useMail } from './useMail';
import { useSheets } from './useSheets';
import { useCode } from './useCode';
import { CODE_RUN_TASK_EVENT, CODE_SNIPPETS_EVENT, CODE_ZEN_EVENT, CodeEditor, CodeGlance, CodeSidebar } from './Code';
// Creative apps load on first open (lazy-apps.tsx).
import { DesignEditor, DesignSidebar } from './lazy-apps';
import { CanvasBoard, CanvasSidebar } from './lazy-apps';
import { PublishSidebar, PublishView } from './lazy-apps';
import { MotionSidebar, MotionView } from './lazy-apps';
import { ModelSidebar, ModelView } from './lazy-apps';
import { CardsSidebar, CardsView, PdfSidebar, PdfView, TypeSidebar, TypeView, MediaSidebar, MediaView, PasswordsSidebar, PasswordsView, FormsSidebar, FormsView, MoneySidebar, MoneyView, NotebookSidebar, NotebookView, RoomsSidebar, RoomsView, SceneSidebar, SceneView } from './lazy-apps';
import { notebookOutline, parseNotebook } from './code-notebook';
import { PinnedView, ViewPage, newView, usePinnedView } from './Views';
import type { TileTarget } from './views-data';
import { RESEARCH_FOLDER, ResearchPage, ResearchSidebar } from './Research';
import { researchChoices, researchPrompt, researchSteps, startingPage, titleFor } from './research-format';
import { ReaderPage, readerSub, saveToReader } from './Reader';
import { FeedsSection, feeds as readerFeeds } from './ReaderFeeds';
import { parseArticle, READING_LIST } from './reader-format';
import { DatabasePage, DatabaseSidebar, databasePlace, databaseSub } from './Database';
import { useDatabases } from './useDatabases';
import { TerminalPage, TerminalPanel, TerminalSidebar } from './Terminal';
import { useTerminal, type TerminalEntry } from './useTerminal';
import { terminalFixPrompt } from './code-mobius';
import { ReviewPage, ReviewSidebar, useReview } from './Review';
import { BrowserChrome, BrowserPage, BrowserSidebar, followSpace, keepSpaces, ownTab, pageOutput, stepSpace, watchSpace } from './Browser';
import { OPEN_BOOKMARKS_MANAGER } from './BookmarksBar';
import { pickFile, readFile } from './note-files';
import { hostOf } from './browser-view';
import { PhotoEditor, PhotoSidebar } from './lazy-apps';
import { StudioEditor, StudioSidebar, StudioSub } from './lazy-apps';
import { VideoEditor, VideoSidebar } from './lazy-apps';
import { SkillEditor } from './Skills';
// Abilities (marked): the toolbar's title, grey line and controls, the skills list, and New skill.
import { AbilitiesSub, abilitiesTitle, ExtensionsPage, ExtensionsSidebar, openStoreItem, requestNewSkill, SkillList, SkillsToolbar, useStoreItem, type ExtensionPlace } from './Extensions';
import { FilePiece, FilesCrumbs, FilesPage, FilesSidebar, filesSub, filesTitle, useFiles } from './Files';
import { SyncGlyph } from './Sync';
import { pairFor } from './sync-view';
import { setChatMode } from './chat-mode';
import { MailActions } from './MailPlan';
import { memoryPage, SideThreads, useProjects, SpaceOverview, SpaceTools } from './Projects';
import { FromMobius } from './KnowledgeDrafts';
import { NotesList } from './NotesList';
import { KindPages, WantedPages, PageGraph, RecentChanges, SharedQueue, WikiPage, useLearnedMemory, useWikiIncoming, type WikiPlace } from './Wiki';
import { kindInfo } from './knowledge-page';
import { useSkills } from './useSkills';
import { expandSlash } from './skill-format';
import { useVideo } from './useVideo';
import { writeCut } from './cut-format';
import { albumTitle, usePhotos } from './usePhotos';
import { photoName } from './photo-view';
import { usePaint } from './usePaint';
import { PaintEditor, PaintSidebar } from './lazy-apps';
import { editsPathFor } from './photo-edit';
import { sheetContext } from './sheets-view';
import { openOnChanges } from './open-on-changes';
import { changeTarget, toolTarget } from './actions';
import { calendarPrefs, eventsOn, hiddenCalendars as calendarHidden, isoDay, rangeLabel as calendarRange, setCalendarPrefs } from './calendar-view';
import { Desk } from './Desk';
import { answerOf, doneText, readRuns, useBackgroundRuns, type BackgroundDone } from './background';
import { progressText, STARTING, useTaskProgress } from './task-progress';
import type { CodeTaskRow } from './CodeTasks';
import { CODE_TASK_ITEM, codeTaskOf, codeTaskPrompt, codeTaskStep, codeTaskText, fixCiPrompt, useCodeTasks, type CodeTask } from './code-task';
import { keepTurn } from './ReviewStrip';
import { BRIEF_TITLE, BRIEF_TOOLS, useMorningBrief } from './brief';
import { checkInTitle, useCheckIns } from './checkins';
import { ASSIGN_EVENT, setAssignAgents, type Assignment } from './assign';
import { START_BRANCH_EVENT } from './code-branch';
import { ABILITY_ITEM, abilityAsk, jobSteps, markSaved } from './ability-offer';
import { AskHere, inlineAnswer, pickedNow, plainAnswer, type Picked } from './AskHere';
import { hereOf, withSelection } from './surface';
import { NEW_LOOK_APPS, NO_UNDO_APPS, setNewLook, useNewLook } from './new-look';
import { AskBox, type AskOffer } from './AskBox';
import { itemChatFor, useItemChats } from './itemChats';
import type { SendOptions } from './composer/Composer';
import { inboxItems } from './inbox';
import { EDGE_W, fitDocks } from './dock-fit';
import { changedWords, putBack } from './settings-by-mobius';
import { deskAppRows, restOfToday } from './desk-apps';
import { launcherWidgets, onWidgetsChanged, readWidgets, type LauncherWidget } from './launcher-widgets';
import { useSame } from './use-same';
import { dayOf } from './settings/usage-data';
import { useCardsDue } from './cards-due';
import { type Guest } from './guest-pages';
import { CARDS_WORDS, FORMS_WORDS, PDF_WORDS, PUBLISH_WORDS } from './guest-words';
import { useMedia } from './media-state';
import { usePasswords } from './passwords-state';
import { useContacts } from './contacts-state';
import { ContactsSidebar, ContactsView } from './ContactsApp';
import { agoLabel } from './desk-view';
import { APP_ICONS, type OwnApp } from './Rail';
import { workWindow } from './work-window';
import { grouped as workGrouped, inSpace as workInSpace, keepable as workKeepable, keptAs as workKeptAs, keptClosed as workKeptClosed, joined as workJoined, spaceTab as workSpaceTab, projectOf as workProjectOf, type WorkProject, closed as workClosed, closedBut as workClosedBut, kept as workKept, marksOf as workMarksOf, moved as workMoved, opened as workOpened, pageOf as workPageOf, pageRef as workPageRef, pinned as workPinned, settled as workSettled, pagesKept as workPagesKept, withPages as workWithPages, restored as workRestored, showing as workShowing, PREVIEW_APPS as workPreviewApps, stepped as workStepped, type WorkItem, type WorkState } from './work-tabs';
import { useMobiusStepAside } from './ui/PanelTabs';
import { Confirm } from './ui/Dialog';
import { setRegion } from './dates';
import { quitWords } from './quit-ask';
import { SidebarHead } from './SidebarHead';
import { WEB_LINK_EVENT, sameUrl, type WebLink } from './web-link';
import { readFallbacks, searchUrl } from './launcher-fallbacks';
import { readQuicklinks } from './launcher-commands';
import { saveViewStateNow } from './view-state-carry';
import { addressOf } from './web-address';
import { BESIDE_EVENT, besideUrlOk, type Beside } from './beside';
import { PieceResults } from './PieceResult';
import { PanelsListed, ShellPanelsContext, pressIs } from './ui/PanelLayout';
import { calendarDay, meetingKey, meetingStarting, OFFER_SHOWN_MS } from './meeting-start';
import { alertDue, alertSaid } from './calendar-alerts';
import { Peek } from './Peek';
import { BIRTHDAYS, birthdayAlert, birthdayEvents } from './birthday-events';
import { reminderDue, reminderSaid, type TaskReminder } from './task-reminders';
import { stopReading } from './useSpeech';
import { DiscardWhy } from './DiscardWhy';
import { OPEN_SPEAKING_SETTINGS, SHOW_TOOLS, UndoToast, AppFrame, BAR_ICONS, OneBarEnd, OneBarTools, OneTool, oneBarNow, findTools, InspectorDock, PanelLayout, TooltipLayer, useTipOverPage, usePanelEntries, type PanelsOfApp, type ShellPanel, type MenuEntry, useAnyMenuOpen, type AppMenuState, type PanelSpec } from './ui';
import { BAR_CHANGED, loadBar } from './ui/toolbarTabs';
import { SideHeadMenu } from './SideHeadMenu';
import { AppHub, type HubAction } from './AppHub';
import { SERVICE_NAMES, catchUpAsk, channelLabel, chatItem, isSpaceAccount } from './messages-view';
import { joinCall } from './messages-call';
import { DEFAULT_LIST_NAME, nest, smartName, smartView } from './tasks-view';
import type { HubFilter } from './search-hub';
import { activityOf, appOfTool, appOfTurn } from './activity';
import { WorkingPill } from './WorkingPill';
import { usePauseOnTyping } from './pauseOnTyping';
import { findInSources, sourceCommands, useLauncherSource, type LauncherCommand } from './launcher-sources';
import { useDailyLauncherSources, useMoreLauncherSources } from './app-launcher';
import { askInline, selectionNow, type LauncherAbout } from './launcher-ask';
import { useClipboardHistory } from './launcher-clipboard';
import type { SearchHit } from './settings/manifest';
import { useSystemSearch } from './launcher-system';
import { TasksGoal, TasksGoalOffer } from './tasks-goal';
import { NewSpace, SpaceSettings } from './space-settings';
import { comingUp, spaceOnHome } from './projects-view';
import { SpaceCards } from './SpaceCards';
import { launcherFind, targetApp, targetLabel, targetOfRef, type HubTarget, type LauncherSources } from './search-hub';
import { useTasks } from './useTasks';
import { useCalendar } from './useCalendar';
import { useLiveMarks } from './liveMarks';
import { contactSheet } from './picture';

import { useTurnChanges } from './useTurnChanges';
import { NoteEditor, type SelectionAction } from './NoteEditor';
import { recentNotes, useNoteQuickOpen } from './note-quick-open';
import { findTodayNote, JOURNAL, liveTitle, statusText, todayNoteTitle } from './notes-state';
import { checkedLast, setCheckedLast } from './checked-last';
import { noteSort, setNoteSort, type NoteSort } from './note-sort';
import { dailyTemplate, KEPT_NOTE_TEMPLATES, noteTemplates, savedTemplates, templateBody, templatesNotebook } from './note-templates';
import { Pane, SplitDivider } from './SplitView';
import { type ClipPage, type WebSelectionAction } from './SelectionMenu';
import { LearnPanel } from './LearnPanel'; // Learn (shell/learn-view)
import { LESSONS } from './learn'; // Learn (shell/learn-view)
import { Setup } from './Setup';
import { setupOpens } from './setup-steps';
import { clipToNotes } from './clip';
import { loadPanes, savePanes, loadByMobius, saveByMobius, leavesSplit, companionFor, followPane, loadShare, saveShare } from './split';
import { TRY_ANOTHER_ASK, TryAnotherContext, TurnRunningContext } from './ReviewBar';
import { MobiusMark } from './MobiusMark';
import { ShortcutSheet } from './ShortcutSheet';
import { asksForSheet, shortcutSheet } from './shortcut-sheet';
import { setWorkingLook, useWorkingLook } from './working-look';
import { OPEN_PDF_EVENT, type OpenPdf } from './save-pdf';

/** Focuses a task's row once its list shows (opened from Ctrl+K), trying for a moment while the list renders. */
function focusTaskRow(text: string, tries = 20): void {
  const row = document.querySelector<HTMLElement>(`.tasks-page .task-line[aria-label="${CSS.escape(text)}"]`);
  if (row) { row.focus(); row.scrollIntoView({ block: 'nearest' }); return; }
  if (tries > 0) window.setTimeout(() => focusTaskRow(text, tries - 1), 50);
}

const CORE_LABEL = { starting: 'Starting core…', ready: 'Core ready', restarting: 'Restarting core…', failed: 'Core unavailable' } as const;

const NOTICES: Record<string, string> = {
  ask: 'Set up a model in Mobius to ask questions.',
  blocked: 'Mobius only opens web addresses (http or https).',
};

/** The key that shows and hides Mobius beside the work. */
/** Shows and hides Mobius beside the work: a key Mobius keeps for itself (FIXED_KEYS), which no shortcut can take. */
const MOBIUS_KEYS = 'mod+shift+m';
/** Where the work tabs are kept between one opening of Mobius and the next. */
const WORK_KEY = 'mobius.work.tabs';
const MOVED_KEY = 'mobius.projects.moved';
const SPACE_KEY = 'mobius.work.space';
/** This window, when it is a work window (a tab taken out): its tabs are its own and last while it is open. */
const WORK_WINDOW = workWindow();

/** The toolbar's Mobius button. Pressed means Mobius is in front: while it has stepped aside for the inspector (a window
 * with room for only one of the two) it shows not pressed, and a press brings it forward instead of closing it. */
function MobiusButton({ open, toggle }: { open: boolean; toggle: () => void }) {
  const { aside, bringForward } = useMobiusStepAside();
  const front = open && !aside;
  return (
    <button type="button" className="strip-btn strip-mobius" data-mobius-face aria-pressed={front} aria-label={front ? 'Hide Mobius' : 'Show Mobius'} title={`${front ? 'Hide Mobius' : 'Ask Mobius, beside the work'} (${describeCombo(MOBIUS_KEYS, window.mobius.platform)})`}
      onClick={open && aside ? bringForward : toggle}>
      <MobiusMark size={18} />
    </button>
  );
}

/** True while the window is narrower than `width` pixels. */
function useNarrowWindow(width: number): boolean {
  const query = `(max-width: ${width - 1}px)`;
  const [narrow, setNarrow] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const list = window.matchMedia(query);
    const on = () => setNarrow(list.matches);
    list.addEventListener('change', on);
    return () => list.removeEventListener('change', on);
  }, [query]);
  return narrow;
}

/** The window's width, kept current as it is resized. */
function useWindowWidth(): number {
  const [width, setWidth] = useState(() => window.innerWidth);
  useEffect(() => {
    const on = () => setWidth(window.innerWidth);
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, []);
  return width;
}

/** A button's tooltip with its shortcut after it, when it has one. */
const withKeys = (text: string, binding: string) => (binding ? `${text} (${describeCombo(binding, window.mobius.platform)})` : text);

/** Who is using a tab while a task runs, as the tab says it. */

/** An album's photos as one numbered picture, for Make these match to look at (the first twenty, as shot). */
async function albumSheet(read: (path: string) => Promise<unknown> | undefined, list: readonly { path: string }[]): Promise<string | null> {
  const got = await Promise.all(list.slice(0, 20).map((p) => Promise.resolve(read(p.path)).catch(() => null)));
  return contactSheet(got.flatMap((g) => (g && typeof g === 'object' && 'dataUrl' in g && typeof g.dataUrl === 'string' ? [g.dataUrl] : [])));
}

/**
 * Apps that own their list as a left panel of their own (docs/design/panel-layouts.md, "Default layout per app"): the
 * shell draws no list for them, and the panel is shown, hidden and sized per app like any other. The name is the
 * panel's header. Home's list is named for what it shows: chats, agents or activity.
 */
const NO_PANELS: readonly PanelSpec[] = [];
/** A kind of thing in a list that keeps several kinds: its app's glyph, in the row's ink. */
const sideIcon = (id: AppId) => <svg className="side-kind" viewBox="0 0 20 20" aria-hidden="true">{id === 'pdf' ? <path d="M5 2.500h7l3.500 3.500v11.500H5zM12 2.500V6h3.500M8 14.500c3-1.200 3.200-5.500 2-5.500s0 4 3 4.500" /> : id === 'publish' ? <><rect x="3.500" y="4" width="13" height="12.500" rx="1.500" /><path d="M3.500 8h13M8.500 8v8.500" /></> : APP_ICONS[id]}</svg>;
const OWN_LIST: Partial<Record<AppId, string>> = {
  agent: 'Chats', mail: 'Mailboxes', contacts: 'Address book', messages: 'Conversations', calendar: 'Calendars', tasks: 'Lists', notes: 'Notebooks', cards: 'Notebooks', docs: 'Documents', pdf: 'Documents', publish: 'Documents', files: 'Places',
  reader: 'Library', research: 'Reports', wiki: 'Notebooks', views: 'Tables',
  skills: 'Store', sheets: 'Workbooks', database: 'Tables', forms: 'Tables', code: 'Explorer', terminal: 'Sessions', board: 'Boards', motion: 'Animations', cad: 'Parts', scene: 'Scenes', rooms: 'Homes', notebook: 'Notebooks', money: 'Books', type: 'Typefaces', media: 'Shelves', passwords: 'Vaults',
  photo: 'Albums', canvas: 'Pictures', studio: 'Songs', video: 'Videos', design: 'Designs', slides: 'Decks', browser: 'Tabs',
};
/** What a thing kept in another app's list is, said after its folder in the bar. */
const KIND_NAME: Partial<Record<AppId, string>> = { cards: 'Study cards', pdf: 'PDF', publish: 'Page layout', forms: 'Form', wiki: 'Page' };
/** Apps that lay out panels of their own already: their list is handed to them, as one more of their panels. */
const LIST_HANDED: readonly AppId[] = ['design', 'slides', 'research', 'tasks', 'video', 'code', 'studio', 'database', 'messages', 'photo', 'canvas', 'scene', 'cad'];

/** Whether the window is at least this wide, kept up to date as it is resized. */
function useWideWindow(min: number): boolean {
  const [wide, setWide] = useState(() => window.innerWidth >= min);
  useEffect(() => {
    const on = () => setWide(window.innerWidth >= min);
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, [min]);
  return wide;
}

/** A ⋯-menu or toolbar row as a menu bar item. */
const entryItems = (entries: MenuEntry[], prefix: string): MenuItem[] => entries.flatMap((e, i): MenuItem[] => [
  ...(e.separated && i > 0 ? [{ kind: 'separator' as const }] : []),
  { kind: 'item', id: `${prefix}-${i}`, label: e.label, run: e.run, ...(e.keys ? { keys: e.keys } : {}), ...(e.disabled ? { disabled: true } : {}), ...(e.checked !== undefined ? { checked: e.checked } : {}) },
]);

/** A menu's rows as the one-row bar lists them (the file name's menu, and Ctrl+K). */
const moreEntries = (items: readonly MenuItem[]): MenuEntry[] => {
  let line = false;
  return items.flatMap((i) => {
    if (i.kind === 'separator') { line = true; return []; }
    const row: MenuEntry = { label: i.label, run: i.run, ...(i.keys ? { keys: describeCombo(i.keys, window.mobius.platform) } : {}), ...(i.disabled ? { disabled: true } : {}), ...(i.checked !== undefined ? { checked: i.checked } : {}), ...(line ? { separated: true } : {}) };
    line = false;
    return [row];
  });
};

/** The shell's menus with the open app's own commands in its menu (`AppMenu`). */
function withAppMenu(base: Menu[], own: AppMenuState | null): Menu[] {
  if (!own) return base;
  const extra = entryItems(own.entries, 'own');
  const window = Math.max(0, base.findIndex((m) => m.id === 'window'));
  return base.some((m) => m.id === 'app')
    ? base.map((m) => (m.id === 'app' ? { ...m, items: [...extra, { kind: 'separator' as const }, ...m.items] } : m))
    : [...base.slice(0, window), { id: 'app', label: own.label, items: extra }, ...base.slice(window)];
}

/**
 * The View tab's tools, the same in every app (docs/design/guide.md, Toolbars and tabs): the panels (each with a tick
 * when shown and its key, then Reset layout), Zoom, the Window group and the previews. The shell adds the Bar group.
 */
function ViewTools({ panels, shell, c, onOpenChange }: { panels: PanelsOfApp | null; shell: ShellPanel[]; c: MenuContext; onOpenChange: (open: boolean) => void }) {
  const rows = usePanelEntries({ app: panels, shell, describeKeys: (keys) => describeCombo(keys, window.mobius.platform) });
  const { state: s, do: d } = c;
  const toggle = (label: string, on: boolean, run: () => void, title?: string) => (
    <button type="button" className="strip-btn bar-text-btn" aria-pressed={on} onClick={run} {...(title ? { title } : {})}>{label}</button>
  );
  return <>
    <div className="bar-view-group" role="group" aria-label="Panels" data-name="Panels" data-priority="keep">
      <MenuBar menus={[{ id: 'panels', label: 'Panels', items: entryItems(rows, 'panel') }]} compact={false} label="Panels" onOpenChange={onOpenChange} />
    </div>
    <div className="bar-view-group" role="group" aria-label="Zoom" data-name="Zoom" data-priority="keep">
      <button type="button" className="strip-btn" aria-label="Zoom out" title="Zoom out" disabled={s.zoom <= ZOOM_STEPS[0]} onClick={() => d.zoom(nextZoom(s.zoom, -1))}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 10h10" /></svg></button>
      <button type="button" className="strip-btn bar-zoom" aria-label="Actual size" title="Actual size" disabled={s.zoom === 1} onClick={() => d.zoom(1)}>{Math.round(s.zoom * 100)}%</button>
      <button type="button" className="strip-btn" aria-label="Zoom in" title="Zoom in" disabled={s.zoom >= ZOOM_STEPS.at(-1)!} onClick={() => d.zoom(nextZoom(s.zoom, 1))}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 10h10M10 5v10" /></svg></button>
    </div>
    <div className="bar-view-group" role="group" aria-label="Window" data-name="Window" data-priority="normal">
      {toggle('Split view', s.split, d.toggleSplit, c.keys.splitView ? `Split view (${describeCombo(c.keys.splitView, window.mobius.platform)})` : undefined)}
      {toggle('Little Mobius', s.miniOpen, d.toggleMini)}
      {toggle('Today beside the work', s.todayBeside, d.toggleTodayBeside)}
    </div>
    <div className="bar-view-group" role="group" aria-label="Preview" data-name="Preview" data-priority="low">
      {toggle('New look', s.newLook, d.toggleNewLook, 'One row of tools, Ask in a small box and comments beside their words')}
      {toggle('Living trefoil', s.trefoil, d.toggleTrefoil, 'The living trefoil while Mobius works (preview)')}
      {toggle('Glow and shimmer', s.glow, d.toggleGlow, 'The glow round the app Mobius works in (preview)')}
    </div>
  </>;
}

/** An open notebook as Mobius reads it: its cells and a short account of what they gave, without figures. */
const notebookText = (text: string) => { const nb = parseNotebook(text); return nb ? notebookOutline(nb) : text; };

export function App() {
  const browser = useBrowser();
  const coreStatus = useCoreStatus();
  const bots = useBots();
  const botIds = useMemo(() => bots.bots.map((bot) => bot.id), [bots.bots]);
  const conversation = useConversation(coreStatus, botIds);
  // Work handed to Mobius in the background: it lands in Home's Inbox when done.
  const handoffs = useBackgroundRuns(conversation.list);
  const codeTasks = useCodeTasks();
  const archive = useArchive(conversation.list);
  const [sideMode, setSideMode] = useState<SideMode>('sessions');
  // Agents app (marked): which agent's page shows while the sidebar is on Agents (null: the one you talk to), and a
  // Run now waiting for its new session to open before it sends the agent's instructions.
  const [agentView, setAgentView] = useState<AgentView | null>(null);
  const [agentRun, setAgentRun] = useState<{ bot: string; text: string } | null>(null);
  const appearance = useAppearance();
  const newLook = useNewLook();
  const downloads = useDownloads();
  const preferences = usePreferences();
  // The apps added from Abilities decide what opens, what the switcher lists and what loads.
  setInstalledApps(preferences.value.installedApps);
  // Settings › General's week start and clock, for every date the apps write (dates.ts).
  setRegion(preferences.value);
  // Mobius's own words, in the language chosen (English for now): set once it changes, not on every draw.
  const language = preferences.value.language;
  useEffect(() => setLanguage(language), [language]);
  const bookmarks = useBookmarks();
  const notes = useNotes();
  const docs = useNotes('docs');
  // Apps load when they are first opened, not at start: an app never opened reads nothing (Abilities).
  const [opened, setOpened] = useState<ReadonlySet<AppId>>(() => new Set(loadPanes().filter((id): id is AppId => id !== null)));
  const used = (id: AppId) => opened.has(id) && isInstalled(id);
  const slides = useNotes('slides', used('slides'));
  const designs = useNotes('designs', used('design'));
  const boards = useNotes('boards', used('board'));
  const publish = useNotes('publish', used('publish'));
  const motion = useNotes('motion', used('motion'));
  const cad = useNotes('cad', used('cad'));
  const scenes = useNotes('scene', used('scene'));
  const homes = useNotes('rooms', used('rooms'));
  const nbooks = useNotes('notebooks', used('notebook'));
  const books = useNotes('money', used('money'));
  const formsList = useNotes('forms', used('forms') || used('database') || used('views')); // Database's list has them too.
  const decks = useNotes('cards', used('cards') || used('notes')); // Notes' list has the decks too.
  const cardsDue = useCardsDue(decks.notebooks, used('cards') || used('notes'));
  const faces = useNotes('type', used('type'));
  const pdfs = useNotes('pdf', used('pdf'));
  const contacts = useContacts(used('contacts'));
  const media = useMedia(used('media'));
  // Passwords: nothing from it is ever put in front of Mobius (no page context, no Ask box).
  const pw = usePasswords(used('passwords'));
  const views = useNotes('views', used('views') || used('database') || used('forms')); // Database's sidebar lists them too.
  const research = useNotes('research', used('research'));
  const reading = useNotes('reading', used('reader') || used('browser')); // The Browser's Read later lists it too.
  // Changes are named by the pages' titles as they are now, not the file names they were made with.
  useEffect(() => { rememberTitles('notes', notes.notebooks); }, [notes.notebooks]);
  useEffect(() => { rememberTitles('docs', docs.notebooks); }, [docs.notebooks]);
  useEffect(() => { rememberTitles('slides', slides.notebooks); }, [slides.notebooks]);
  useEffect(() => { rememberTitles('research', research.notebooks); }, [research.notebooks]);
  useEffect(() => { rememberTitles('reading', reading.notebooks); }, [reading.notebooks]);
  const wiki = useNotes('wiki');
  const wikiIncoming = useWikiIncoming();
  const learnedMemory = useLearnedMemory();
  const projects = useProjects();
  const [wikiPlace, setWikiPlace] = useState<WikiPlace>({ kind: 'page' });
  const databases = useDatabases(used('database') || used('views') || used('forms'));
  const terminal = useTerminal();
  const review = useReview(conversation.list, conversation.state.busy);
  const files = useFiles(conversation.state.conversation, conversation.state.busy);
  const [terminalFocus, setTerminalFocus] = useState(0);
  const lastTerminal = [...terminal.entries].reverse().find((e) => e.result !== null) ?? null;
  /** New research was chosen: the Research app shows its question form. */
  const [askingResearch, setAskingResearch] = useState(false);
  const photos = usePhotos(used('photo'));
  const paint = usePaint(used('canvas'));
  const songs = useNotes('songs', used('studio'));
  const video = useVideo(used('video'));
  const skills = useSkills();
  const sheets = useSheets(used('sheets'));
  const code = useCode(used('code'));
  conversation.codeOpen.current = code.project ? { project: code.project, beside: code.folders.map((f) => f.name).filter((n) => n !== code.project) } : undefined;
  const mail = useMail();
  const chat = useMessages(used('messages'));
  // Messages: while the rail's Mobius space is chosen and none of its channels is open, the page is the space's set-up.
  const chatRail = useRailChoice();
  const chatSpaceSetup = chatRail === 'space' && !!window.mobius.space && !(chat.account && isSpaceAccount(chat.account));
  const tasks = useTasks();
  const calendar = useCalendar();
  // The Inbox's invitations come from their own read of the next 30 days: Calendar's events are only the days on its
  // screen, so an invitation for next week was missed from Day view. Read again whenever Calendar's events or its files change.
  const [ahead, setAhead] = useState<CalendarEvent[]>([]);
  // The person's own addresses, to find the invitations they are on: their mail accounts and calendar sign-ins.
  const myAddresses = [...mail.accounts.map((a) => a.email), ...calendar.accounts.map((a) => a.username).filter((u) => u.includes('@'))];
  const [calendarFiles, setCalendarFiles] = useState(0);
  useEffect(() => window.mobius.calendar?.onChanged(() => setCalendarFiles((n) => n + 1)), []);
  const calendarKey = calendar.events.map((e) => `${e.id}|${e.start}|${e.attendees?.map((a) => a.status).join(',') ?? ''}`).join(';');
  useEffect(() => {
    const api = window.mobius.calendar;
    if (!api) return;
    let on = true;
    const to = new Date();
    to.setDate(to.getDate() + 30);
    void api.events(isoDay(new Date()), isoDay(to)).then((got) => { if (on && Array.isArray(got)) setAhead(got); });
    return () => { on = false; };
  }, [calendarKey, calendarFiles]);
  const [eventToken, setEventToken] = useState(0);
  const [meetWith, setMeetWith] = useState({ who: '', n: 0 });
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
    if (!appearance.value.resumeLast) conversation.startFresh();
  }, [appearance.loaded, appearance.value, conversation]);
  const [settingsOpen, setSettingsOpen] = useState(false);
  // Settings is an app of its own: its sections fill the sidebar, its page's name the title row.
  const [settingsSlot, setSettingsSlot] = useState<HTMLDivElement | null>(null);
  const [settingsTitle, setSettingsTitle] = useState('Settings');
  // Split view: up to two apps side by side. `app` is the focused pane's app, so the toolbar and sidebar follow it.
  // A narrow window has room for one pane, so the other folds away until the window is wide again.
  const narrow = useNarrowWindow(980);
  const [panes, setPanes] = useState<readonly [AppId, AppId | null]>(loadPanes);
  useEffect(() => savePanes(panes), [panes]);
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
  const setApp = useCallback((id: AppId) => {
    const { panes: [a, b], focused: f } = panesNow.current;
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
  const [share, setShare] = useState(loadShare);
  // Little Mobius: the conversation in a small window of its own, kept above other apps.
  const [miniOpen, setMiniOpen] = useState(false);
  // Mobius Live (talking while it works) is on in the Mobius panel: the panel stays, out of sight if closed.
  const [liveOn, setLiveOn] = useState(false);
  useEffect(() => window.mobius.mini?.onChange(setMiniOpen), []);
  const [splitDrag, setSplitDrag] = useState<number | null>(null);
  const openSplit = useCallback(() => {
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
  const inCanvas = app === 'board';
  const inPublish = app === 'publish';
  const inMotion = app === 'motion';
  const inModel = app === 'cad';
  const inScene = app === 'scene';
  const inRooms = app === 'rooms';
  const inNotebook = app === 'notebook';
  const inMoney = app === 'money';
  const inForms = app === 'forms';
  const inCards = app === 'cards';
  const inType = app === 'type';
  const inPdf = app === 'pdf';
  const inViews = app === 'views';
  const inResearch = app === 'research';
  const inReader = app === 'reader';
  const inWiki = app === 'wiki';
  const inDatabase = app === 'database';
  const inTerminal = app === 'terminal';
  const inFiles = app === 'files';
  const inPhoto = app === 'photo';
  const inPaint = app === 'canvas';
  const inStudio = app === 'studio';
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
  const here = useRef({ app, other, narrow });
  here.current = { app, other, narrow };
  useEffect(() => { setChanged((s) => { if (!s.has(app)) return s; const n = new Set(s); n.delete(app); return n; }); }, [app]);
  useEffect(() => { if (other) setChanged((s) => { if (!s.has(other)) return s; const n = new Set(s); n.delete(other); return n; }); }, [other]);
  /**
   * The agent made or changed something while you talk to it in the Agent app: show it in the second pane, beside the
   * conversation, without taking focus away from it. A pane you chose for something else is never replaced.
   */
  const showBeside = useCallback((id: AppId): boolean => {
    const { panes: [a, b], focused: f } = panesNow.current;
    if (here.current.narrow) return false;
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
  const notesNow = useRef(notes);
  notesNow.current = notes;
  const docsNow = useRef(docs);
  docsNow.current = docs;
  const slidesNow = useRef(slides);
  slidesNow.current = slides;
  const calendarNow = useRef(calendar);
  calendarNow.current = calendar;
  const sheetsNow = useRef(sheets);
  sheetsNow.current = sheets;
  const designsNow = useRef(designs);
  designsNow.current = designs;
  const boardsNow = useRef(boards);
  boardsNow.current = boards;
  const publishNow = useRef(publish);
  publishNow.current = publish;
  const motionNow = useRef(motion);
  motionNow.current = motion;
  const cadNow = useRef(cad);
  cadNow.current = cad;
  const scenesNow = useRef(scenes);
  scenesNow.current = scenes;
  const homesNow = useRef(homes);
  homesNow.current = homes;
  const nbooksNow = useRef(nbooks);
  nbooksNow.current = nbooks;
  const booksNow = useRef(books);
  booksNow.current = books;
  const formsNow = useRef(formsList);
  formsNow.current = formsList;
  const decksNow = useRef(decks);
  decksNow.current = decks;
  const facesNow = useRef(faces);
  facesNow.current = faces;
  const viewsNow = useRef(views);
  viewsNow.current = views;
  const researchNow = useRef(research);
  researchNow.current = research;
  const readingNow = useRef(reading);
  readingNow.current = reading;
  const databasesNow = useRef(databases);
  databasesNow.current = databases;
  const tasksNow = useRef(tasks);
  tasksNow.current = tasks;
  useEffect(() => {
    const visible = (id: AppId) => here.current.app === id || here.current.other === id;
    const mark = (id: AppId) => { if (!visible(id)) setChanged((s) => new Set(s).add(id)); };
    const offNotes = window.mobius.notes?.onChanged((c) => {
      if (c.by === 'person' || c.by === 'undo') return;
      if (c.by === 'assistant' && c.path && showBeside('notes')) { void notesNow.current.open(c.path); return; }
      mark('notes');
    });
    const offTasks = window.mobius.tasks?.onChanged((c) => {
      if (c.by === 'person' || c.by === 'undo') return;
      if (c.by === 'assistant' && c.list && showBeside('tasks')) { tasksNow.current.setView({ kind: 'list', name: c.list }); return; }
      mark('tasks');
    });
    const offDesigns = window.mobius.designs?.onChanged((c) => {
      if (c.by === 'person' || c.by === 'undo') return;
      if (c.by === 'assistant' && c.path && showBeside('design')) { void designsNow.current.open(c.path); return; }
      mark('design');
    });
    const offBoards = window.mobius.boards?.onChanged((c) => {
      if (c.by === 'person' || c.by === 'undo') return;
      if (c.by === 'assistant' && c.path && showBeside('board')) { void boardsNow.current.open(c.path); return; }
      mark('board');
    });
    const offPublish = window.mobius.publish?.onChanged((c) => {
      if (c.by === 'person' || c.by === 'undo') return;
      if (c.by === 'assistant' && c.path && showBeside('publish')) { void publishNow.current.open(c.path); return; }
      mark('publish');
    });
    const offMotion = window.mobius.motion?.onChanged((c) => {
      if (c.by === 'person' || c.by === 'undo') return;
      if (c.by === 'assistant' && c.path && showBeside('motion')) { void motionNow.current.open(c.path); return; }
      mark('motion');
    });
    const offCad = window.mobius.cad?.onChanged((c) => {
      if (c.by === 'person' || c.by === 'undo') return;
      if (c.by === 'assistant' && c.path && showBeside('cad')) { void cadNow.current.open(c.path); return; }
      mark('cad');
    });
    const offScene = window.mobius.scene?.onChanged((c) => {
      if (c.by === 'person' || c.by === 'undo') return;
      if (c.by === 'assistant' && c.path && showBeside('scene')) { void scenesNow.current.open(c.path); return; }
      mark('scene');
    });
    const offRooms = window.mobius.rooms?.onChanged((c) => {
      if (c.by === 'person' || c.by === 'undo') return;
      if (c.by === 'assistant' && c.path && showBeside('rooms')) { void homesNow.current.open(c.path); return; }
      mark('rooms');
    });
    const offNotebooks = window.mobius.notebooks?.onChanged((c) => {
      if (c.by === 'person' || c.by === 'undo') return;
      if (c.by === 'assistant' && c.path && showBeside('notebook')) { void nbooksNow.current.open(c.path); return; }
      mark('notebook');
    });
    const offMoney = window.mobius.money?.onChanged((c) => {
      if (c.by === 'person' || c.by === 'undo') return;
      // A year's transactions (`<book> files/<year>.csv`) changed: the book they belong to.
      const book = c.path?.replace(/ files\/[^/]*$/, '.json');
      if (c.by === 'assistant' && book && showBeside('money')) { void booksNow.current.open(book); return; }
      mark('money');
    });
    const offForms = window.mobius.forms?.onChanged((c) => {
      if (c.by === 'person' || c.by === 'undo') return;
      // The answers file (`<form> files/answers.csv`) changed: the form it belongs to.
      const form = c.path?.replace(/ files\/[^/]*$/, '.json');
      if (c.by === 'assistant' && form && showBeside('forms')) { void formsNow.current.open(form); return; }
      mark('forms');
    });
    const offCards = window.mobius.cards?.onChanged((c) => {
      if (c.by === 'person' || c.by === 'undo') return;
      // The review history (`<deck> files/reviews.csv`) changed: the deck it belongs to.
      const deck = c.path?.replace(/ files\/[^/]*$/, '.json');
      if (c.by === 'assistant' && deck && showBeside('cards')) { void decksNow.current.open(deck); return; }
      mark('cards');
    });
    const offPdf = window.mobius.pdf?.onChanged((c) => {
      if (c.by === 'person' || c.by === 'undo') return;
      mark('pdf');
    });
    const offType = window.mobius.type?.onChanged((c) => {
      if (c.by === 'person' || c.by === 'undo') return;
      // A file exported beside a typeface (`<family> files/…`) changed: the typeface it belongs to.
      const face = c.path?.replace(/ files\/.*$/, '.json');
      if (c.by === 'assistant' && face && showBeside('type')) { void facesNow.current.open(face); return; }
      mark('type');
    });
    const offViews = window.mobius.views?.onChanged((c) => {
      if (c.by === 'person' || c.by === 'undo') return;
      if (c.by === 'assistant' && c.path && showBeside('views')) { void viewsNow.current.open(c.path); return; }
      mark('views');
    });
    const offResearch = window.mobius.research?.onChanged((c) => {
      if (c.by === 'person' || c.by === 'undo') return;
      if (c.by === 'assistant' && c.path && showBeside('research')) { void researchNow.current.open(c.path); return; }
      mark('research');
    });
    const offDatabases = window.mobius.databases?.onChanged((c) => {
      if (c.by === 'person' || c.by === 'undo') return;
      if (c.by === 'assistant' && c.name && showBeside('database')) { if (databasesNow.current.open !== c.name) void databasesNow.current.choose(c.name); return; }
      mark('database');
    });
    const offReading = window.mobius.reading?.onChanged((c) => {
      if (c.by === 'person' || c.by === 'undo') return;
      if (c.by === 'assistant' && c.path && showBeside('reader')) { void readingNow.current.open(c.path); return; }
      mark('reader');
    });
    const offDocs = window.mobius.docs?.onChanged((c) => {
      if (c.by === 'person' || c.by === 'undo') return;
      if (c.by === 'assistant' && c.path && showBeside('docs')) { void docsNow.current.open(c.path); return; }
      mark('docs');
    });
    const offSlides = window.mobius.slides?.onChanged((c) => {
      if (c.by === 'person' || c.by === 'undo') return;
      if (c.by === 'assistant' && c.path && showBeside('slides')) { void slidesNow.current.open(c.path); return; }
      mark('slides');
    });
    const offSheets = window.mobius.sheets?.onChanged((c) => {
      if (c.by === 'person' || c.by === 'undo') return;
      if (c.by === 'assistant' && c.workbook && showBeside('sheets')) {
        const { workbook } = c;
        if (sheetsNow.current.data?.workbook !== workbook) void sheetsNow.current.refresh().then((list) => { const first = list.find((w) => w.name === workbook)?.sheets[0]; if (first) void sheetsNow.current.open(workbook, first); });
        return;
      }
      mark('sheets');
    });
    const offMail = window.mobius.mail?.onChanged((c) => {
      if (c.by === 'assistant') { if (!showBeside('mail')) mark('mail'); return; }
      if (c.by === 'another app') mark('mail');
    });
    const offCalendar = window.mobius.calendar?.onChanged((c) => {
      if (c.by === 'person' || c.by === 'undo') return;
      // Beside the chat a week is too narrow to read (titles cut mid-word), so Mobius's changes show on today's Day view.
      if (c.by === 'assistant' && showBeside('calendar')) { calendarNow.current.showDay(new Date()); return; }
      mark('calendar');
    });
    return () => { offNotes?.(); offTasks?.(); offDocs?.(); offSheets?.(); offSlides?.(); offMail?.(); offCalendar?.(); offDesigns?.(); offBoards?.(); offPublish?.(); offMotion?.(); offCad?.(); offScene?.(); offRooms?.(); offNotebooks?.(); offMoney?.(); offForms?.(); offCards?.(); offType?.(); offPdf?.(); offViews?.(); offResearch?.(); offReading?.(); offDatabases?.(); };
  }, [showBeside]);
  // Work tabs (docs/design/work-tabs.md): a tab for each thing open, kept for the next time Mobius opens.
  const [work, setWork] = useState<WorkState>(() => { try { return workRestored(WORK_WINDOW ? null : localStorage.getItem(WORK_KEY), (id) => !!findApp(id)); } catch { return workRestored(null, () => false); } });
  useEffect(() => { if (WORK_WINDOW) return; try { localStorage.setItem(WORK_KEY, workKept(work)); } catch { /* a full or closed store: the tabs last while Mobius is open */ } }, [work]);
  // The space (a project) the list at the left is showing; '' is Everything (docs/design/spaces.md).
  const [spaceChosen, setSpaceChosen] = useState(() => { try { return (WORK_WINDOW ? null : localStorage.getItem(SPACE_KEY)) ?? ''; } catch { return ''; } });
  // Going to an app leaves Settings (from the launcher, a shortcut or a link), so the app chosen is the one showing.
  // An app not added yet opens its page in Store, where it can be added.
  const openApp = useCallback((id: AppId) => {
    if (isAvailable(id)) { setApp(id); setSettingsOpen(false); }
    else if (findApp(id)?.available) { setExtPlace('apps'); openStoreItem(id); setApp('skills'); setSettingsOpen(false); }
  }, []);
  // An event's team call: Join Call opens Messages in its conversation and joins.
  const joinTeamCall = useCallback((m: CalendarMeeting, name: string) => {
    openApp('messages');
    chat.choose({ account: m.account, channel: m.room });
    void joinCall(m.account, m.room, name);
  }, [chat, openApp]);
  /**
   * Design's Open as React in Code: the component file goes in the open Code project (a new one named after the design
   * when none is open), under src/design/, never over a file that is there, and opens in Code.
   */
  const openDesignInCode = async (file: string, text: string, design: string): Promise<string | null> => {
    const api = window.mobius.code;
    if (!api) return 'Code is not available.';
    const project = code.project ?? (await code.createProject(design));
    if (!project) return 'A Code project could not be made for it.';
    const stem = file.replace(/\.tsx$/, '');
    let path = `src/design/${file}`;
    for (let k = 2; k < 100; k++) {
      const there = await api.read(project, path);
      if (isNotesFailure(there)) break;
      path = `src/design/${stem}${k}.tsx`;
    }
    const done = await api.save(project, path, text, null);
    if (isNotesFailure(done)) return done.message;
    if (code.project === project) { await code.reload(); await code.openFile(path, project); } else await code.openProject(project, path);
    openApp('code');
    return null;
  };
  // However an app was opened (the sidebar, the hub, a shortcut, a pinned item), it goes to the top of Recent.
  useEffect(() => noteOpened(app), [app]);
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
  const surface: SurfaceState = settingsOpen ? { app, hasPage: false, note: null, settings: true } : {
    app,
    hasPage: active !== undefined && /^https?:/.test(active.url),
    pages: browser.tabs.filter((t) => /^https?:/.test(t.url)).length,
    note: inNotes && notes.page ? { path: notes.page.path, title: notes.page.title, text: notes.text } : inDocs && docs.page ? { path: docs.page.path, title: liveTitle(docs.text, docs.page.title), text: docs.text, folder: 'docs', ...(docComments.page === docs.page.path && docComments.outline ? { extra: docComments.outline } : {}) } : inSlides && slides.page ? { path: slides.page.path, title: slides.page.title, text: slides.text, folder: 'slides' } : inDesign && designs.page ? { path: designs.page.path, title: designs.page.title, text: designs.text, folder: 'designs' } : inStudio && songs.page ? { path: songs.page.path, title: songs.page.title, text: songs.text, folder: 'studio' } : inCanvas && boards.page ? { path: boards.page.path, title: boards.page.title, text: boards.text, folder: 'boards' } : inPublish && publish.page ? { path: publish.page.path, title: publish.page.title, text: publish.text, folder: 'publish' } : inMotion && motion.page ? { path: motion.page.path, title: motion.page.title, text: motion.text, folder: 'motion' } : inModel && cad.page ? { path: cad.page.path, title: cad.page.title, text: cad.text, folder: 'cad' } : inScene && scenes.page ? { path: scenes.page.path, title: scenes.page.title, text: scenes.text, folder: 'scene' } : inRooms && homes.page ? { path: homes.page.path, title: homes.page.title, text: homes.text, folder: 'rooms' } : inNotebook && nbooks.page ? { path: nbooks.page.path, title: nbooks.page.title, text: notebookText(nbooks.text), folder: 'notebooks' } : inMoney && books.page ? { path: books.page.path, title: books.page.title, text: books.text, folder: 'money' } : inForms && formsList.page ? { path: formsList.page.path, title: formsList.page.title, text: formsList.text, folder: 'forms' } : inCards && decks.page ? { path: decks.page.path, title: decks.page.title, text: decks.text, folder: 'cards' } : inType && faces.page ? { path: faces.page.path, title: faces.page.title, text: faces.text, folder: 'type' } : inViews && views.page ? { path: views.page.path, title: views.page.title, text: views.text, folder: 'views' } : inResearch && research.page && !askingResearch ? { path: research.page.path, title: liveTitle(research.text, research.page.title), text: research.text, folder: 'research' } : inReader && reading.page ? { path: reading.page.path, title: reading.page.title, text: reading.text, folder: 'reading' } : inTerminal && lastTerminal ? { path: lastTerminal.cwd || '~', title: `Terminal: ${lastTerminal.command}`.slice(0, 120), text: `$ ${lastTerminal.command}   (in ~/${lastTerminal.cwd})\n${plainText(lastTerminal.result!.output).slice(-20_000)}\n${lastTerminal.result!.passed ? 'Exit code 0' : `Exit code ${lastTerminal.result!.code ?? 'none'}${lastTerminal.result!.timedOut ? ' (stopped: too long)' : ''}`}`, folder: 'terminal' } : inDatabase && databases.open ? { path: `${databases.open}.${databases.list.find((d) => d.name === databases.open)?.list ? 'list.json' : 'sqlite'}`, title: databases.open, text: databaseOutline(databases.open, databases.list.find((d) => d.name === databases.open)?.tables ?? [], databases.list.find((d) => d.name === databases.open)?.list), folder: 'databases' } : null,
    tasks: inTasks ? tasksContext(tasks) : null,
    chat: inMessages && !chatSpaceSetup && chat.account && chat.channel && !chat.channel.encrypted && chat.messages.length > 0 ? { id: `${chat.account.id}/${chat.channel.id}`, title: channelLabel(chat.channel), item: chatItem(chat.account, chat.channel, chat.messages), catchUp: catchUpAsk(chat.channel, chat.unreadAtOpen) } : null,
    folder: inFiles && files.place.kind === 'folder' && files.place.path !== '' ? files.place.path : null,
    mail: inMail && mail.open ? { id: mail.open.id, title: `Email: ${mail.open.subject || '(no subject)'}`, text: `From: ${mail.open.from.name} <${mail.open.from.email}>\nSubject: ${mail.open.subject}\nDate: ${mail.open.dateMs ? new Date(mail.open.dateMs).toString() : ''}\n\n${mail.open.text}` } : null,
    cut: inVideo && video.project ? { title: `Video: ${video.project}`, source: `video/${video.project}/cut.json`, text: `Clips in video/${video.project}/ (never change them):\n${video.clips.map((c) => `- ${c.name}${c.kind === 'audio' ? ' (sound)' : ''}: ${video.lengthOf(c.name) ?? '?'} s`).join('\n') || '(none yet)'}\n\nThe cut, video/${video.project}/cut.json:\n${writeCut(video.cut)}` } : null,
    album: inPhoto && (photos.browsing || !photos.open) && photos.album && !photos.album.startsWith('.') ? { name: photos.album, photos: photos.albums.find((x) => x.name === photos.album)?.photos.length ?? 0, sheet: () => albumSheet(photos.read, photos.albums.find((x) => x.name === photos.album)?.photos ?? []) } : null,
    // Only a photo open in the editor goes along: the grid of an album attaches none, though one was open before.
    photo: inPhoto && photos.open && !photos.browsing ? { title: `Photo: ${photos.open.path}`, source: `photos/${editsPathFor(photos.open.path)}`, picture: photos.open.dataUrl, text: `The photo: ${photos.described}\nThe picture itself is attached when your model reads pictures. Change only its edits file, photos/${editsPathFor(photos.open.path)}, keeping the format below.\n\n${JSON.stringify(photos.edits, null, 1)}` } : null,
    code: inCode && code.open && code.project && code.open.text !== null ? { title: `${code.project} › ${code.open.path}`, source: `code/${code.project}/${code.open.path}`, text: `${code.draft}${code.tests.last && !code.tests.last.passed ? `\n\n--- Last test run (${code.tests.command ?? ''}) failed:\n${code.tests.last.output.slice(-4000)}` : ''}`, failing: code.tests.last !== null && !code.tests.last.passed } : null,
    picture: inPaint && paint.open ? { title: `Picture: ${paint.open.name}`, source: `canvas/${paint.open.name}.ora`, text: `The picture ${paint.open.name} in Canvas, ${paint.open.width} × ${paint.open.height} pixels. Its layers, top first:\n${paint.layers.map((l) => `- ${l.name}${l.adjust ? ' (adjustment)' : l.text ? ` (text "${l.text.text.slice(0, 80)}")` : ''}${l.visible ? '' : ', hidden'}${l.proposed ? ', added by you and not kept yet' : ''}`).join('\n')}\nAdd to it with paint.add_layers (picture: "${paint.open.name}"); never write the .ora file itself.` } : null,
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
  useEffect(() => { void window.mobius.tray?.set(JSON.parse(trayKey) as TrayShown).catch(() => undefined); }, [trayKey]);
  const selectConversation = conversation.select;
  useEffect(() => window.mobius.tray?.onOpenConversation((id) => { openApp('agent'); selectConversation(id); }), [openApp, selectConversation]);
  const workingNow = useRef<string[]>([]);
  workingNow.current = conversation.list.filter((c) => c.activity === 'working').map((c) => c.id);
  useEffect(() => window.mobius.tray?.onStopAll(() => { for (const id of workingNow.current) void window.mobius.agent.cancel(id); }), []);
  // The tray's Quit while Mobius is working asks first: quitting would stop that work part way.
  const [quitAsk, setQuitAsk] = useState(0);
  useEffect(() => window.mobius.tray?.onQuitAsk?.((working) => setQuitAsk(Math.max(1, working))), []);
  const workingTitles = conversation.list.filter((c) => c.activity === 'working').map((c) => c.title || 'Untitled');
  // Quitting: write what is still being typed first, then let Mobius go (it waits up to 3 s for this).
  // The window's view state copy (open tabs, layout) is written too, so it carries over to another web engine.
  useEffect(() => window.mobius.tray?.onQuitting(() => { void Promise.allSettled([saveAll(), WORK_WINDOW ? Promise.resolve() : saveViewStateNow()]).finally(() => void window.mobius.tray?.savedForQuit().catch(() => undefined)); }), []);
  const activity = activityOf(conversation.state);
  // While Mobius works, its colour moves (tokens.css :root[data-mobius-working]); waiting on you or paused, it rests.
  const mobiusWorking = !!activity && !activity.needsYou && !activity.paused;
  useEffect(() => {
    const root = document.documentElement;
    if (mobiusWorking) root.dataset.mobiusWorking = '';
    else delete root.dataset.mobiusWorking;
  }, [mobiusWorking]);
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
  // The apps whose one file fills the window: its name is where you are, and it has a tab of its own to go back to.
  const filed: Partial<Record<AppId, typeof publish>> = { publish, motion, cad, scene: scenes, rooms: homes, notebook: nbooks, money: books, forms: formsList, cards: decks, type: faces, pdf: pdfs };
  const filedPage = filed[app]?.page;
  // The toolbar has the same parts in every app: where you are, a line about it, then that app's own controls.
  const place = settingsOpen ? 'Settings' : inBrowser ? (active?.title || appName(app)) : inActivity ? 'Activity' : inChanges ? 'Changes' : inAgents ? (agentView?.kind === 'new' ? 'New agent' : shownAgent?.name ?? 'Agents') : inAgent ? (conversation.list.find((c) => c.id === conversation.id)?.title || (projects.list.some((p) => p.threads.includes(conversation.id)) ? `New thread in ${projects.list.find((p) => p.threads.includes(conversation.id))!.name}` : '' /* Home's start page: the Go button already says Home. */)) : inNotes ? appName(app) /* Notes (marked, panel look): its notebook in grey beside it; the page's title is its first line */ : inDocs ? appName(app) /* Docs (marked, panel look): the document's title in grey beside it */ : inSlides && slides.page ? (slides.page.title || appName(app)) : inSheets && sheets.data ? sheets.data.workbook : inSkills && skills.open ? `/${skills.open.name}` : inSkills ? abilitiesTitle(extPlace === 'apps' ? storeItemOpen : null) : inVideo && video.project ? video.project : inStudio && songs.page ? songs.page.title : inPhoto && photos.browsing ? (photos.album ? albumTitle(photos.album) : appName(app)) : inPhoto && photos.open ? photoName(photos.open.path) /* Photo thread: a copy says so */ : inPaint && paint.open ? paint.open.name : inDesign && designs.page ? designs.page.title : inCanvas && boards.page ? boards.page.title : filedPage ? (filedPage.title || appName(app)) : inViews && views.page ? views.page.title : inResearch && research.page && !askingResearch ? liveTitle(research.text, research.page.title || appName(app)) : inReader && reading.page ? (reading.page.title || appName(app)) : inDatabase && databases.open ? databasePlace(databases) : inTerminal ? (terminal.cwd ? `~/${terminal.cwd}` : 'Terminal') : inCode ? (code.open?.path.split('/').pop() ?? code.project ?? appName(app)) : inMail ? (mail.accounts.length === 0 ? 'Inbox' /* no account: no split to name yet */ : mailPlace(mail.view)) : inMessages ? (chatSpaceSetup ? 'Mobius space' : chat.channel ? channelLabel(chat.channel) : '') /* Messages: the open conversation */ : inTasks ? appName(app) /* Tasks: the list is in grey beside it */ : inCalendar ? appName(app) /* Calendar: its range is in grey beside it */ : inFiles ? filesTitle(files) /* Files: the open folder */ : inWiki ? (wikiPlace.kind === 'shared' ? 'Suggested changes' : wikiPlace.kind === 'recent' ? 'Recent changes' : wikiPlace.kind === 'graph' ? 'Graph' : wikiPlace.kind === 'of' ? (kindInfo(wikiPlace.of)?.plural ?? 'Pages') : wikiPlace.kind === 'wanted' ? 'Wanted pages' : wikiPlace.kind === 'drafts' ? 'New pages' : wiki.page ? liveTitle(wiki.text, wiki.page.title || appName(app)) : appName(app)): inBrowser ? appName(app) : '';
  // The tab of what is showing: the document's own name where the title row keeps that in grey (Docs, Notes, Tasks).
  const workLabel = inDocs && docs.page ? liveTitle(docs.text, docs.page.title || appName(app)) : inNotes && notes.page ? liveTitle(notes.text, notes.page.title || appName(app))
    : inTasks ? (tasks.view.kind === 'list' ? tasks.view.name : smartName(tasks.view.id)) : inCode && code.project ? (code.folders.length > 1 ? `${code.folders[0]!.name} +${code.folders.length - 1}` : code.project) /* Code: one tab per project (or folders open together), its files in the app */ : inAgent && !place ? 'Home' : place || appName(app);
  // The thing itself, where the app can say: its tab then goes back to it, not to whatever the app shows by then.
  const pageRef = (of: AppId, page: { path: string; title: string } | null | undefined) => (page ? JSON.stringify({ app: of, path: page.path, title: page.title }) : '');
  const workRef = inBrowser ? (active ? workPageRef(active) : '') : inAgent && !inAgents ? (place && conversation.id ? JSON.stringify({ app: 'agent', conversation: conversation.id }) : '') : inDocs ? pageRef('docs', docs.page) : inNotes ? pageRef('notes', notes.page) : inSlides ? pageRef('slides', slides.page) : inDesign ? pageRef('design', designs.page) : inCanvas ? pageRef('board', boards.page)
    : filed[app] ? pageRef(app, filedPage) : inSheets && sheets.data ? JSON.stringify({ app: 'sheets', workbook: sheets.data.workbook, sheet: sheets.data.sheet }) : inSheets ? '' : inTasks ? (tasks.view.kind === 'list' ? JSON.stringify({ app: 'tasks', list: tasks.view.name }) : '') : inCode ? (code.project ? JSON.stringify({ app: 'code', project: code.folders[0]?.name ?? code.project }) : '') : undefined; // undefined: this app cannot say
  // A document chosen while another of its app shows gets a tab of its own, as long as the one showing is still there:
  // a document moved, renamed or deleted leaves its tab to what its app shows next. Notes looks through its notes in one
  // temporary tab (work-tabs.ts PREVIEW_APPS); Tasks moves about in one tab.
  // Only a move inside the app counts: the app said it showed this tab's document just before. Going to a tab of
  // another document, the app shows the one it had for a moment first, and that is not a choice.
  const workStill = useRef<(tab: WorkItem) => boolean>(() => false);
  workStill.current = (tab) => {
    let ref: { path?: unknown; workbook?: unknown };
    try { ref = JSON.parse(tab.ref) as typeof ref; } catch { return false; }
    if (tab.app === 'sheets') return typeof ref.workbook === 'string' && sheets.workbooks.some((w) => w.name === ref.workbook);
    if (tab.app === 'code') { const project = (ref as { project?: unknown }).project; return typeof project === 'string' && code.projects.some((p) => p.name === project); }
    const pages = tab.app === 'docs' ? docs.notebooks : tab.app === 'notes' ? notes.notebooks : tab.app === 'slides' ? slides.notebooks : tab.app === 'design' ? designs.notebooks : tab.app === 'board' ? boards.notebooks : filed[tab.app as AppId]?.notebooks ?? null;
    return !!pages && typeof ref.path === 'string' && pages.some((nb) => nb.pages.some((pg) => pg.path === ref.path));
  };
  const lastShown = useRef<{ app: string; ref: string | undefined }>({ app: '', ref: undefined });
  useEffect(() => {
    if (settingsOpen) return;
    const before = lastShown.current;
    lastShown.current = { app, ref: workRef };
    setWork((w) => workShowing(w, app, workLabel, workRef, (tab) => workStill.current(tab), before));
  }, [app, workLabel, workRef, settingsOpen]);
  // The Browser's pages are work tabs too: each page open has one, named as the page is. The Browser gives its pages
  // new ids each time Mobius starts, so the tabs kept from last time wait until the pages are read, and a page that
  // comes back at the address it had takes its tab's name (until it loads), space and pin.
  const pagesKey = browser.tabs.map((t) => `${t.id}\u0000${t.title}\u0000${t.url}\u0000${t.pinned ? 1 : 0}`).join('\u0001');
  const pagesBefore = useRef<ReturnType<typeof workPagesKept> | null | undefined>(undefined);
  useEffect(() => {
    if (browser.tabs.length === 0 && pagesBefore.current === undefined) return;
    if (pagesBefore.current === undefined) {
      pagesBefore.current = workPagesKept(work);
      // Only while the pages are coming back: a page opened later at one of those addresses is a new page.
      window.setTimeout(() => { pagesBefore.current = null; }, 15_000);
    }
    const before = pagesBefore.current ?? undefined;
    setWork((w) => workWithPages(w, browser.tabs.map((t) => ({ id: t.id, url: t.url, label: t.title || hostOf(t.url) || 'New tab', titled: !!t.title && t.title !== t.url, ...(t.pinned ? { pinned: true } : {}) })), before));
  }, [pagesKey]); // eslint-disable-line react-hooks/exhaustive-deps
  // A page opened from a new tab's message box takes that tab's place in the list, once that page's own tab is there.
  // Only that page: the Browser may first show the page it had before (the PC check, 15 December 2026).
  useEffect(() => { homeBecame(); }, [work]); // eslint-disable-line react-hooks/exhaustive-deps
  const chooseWork = (id: string) => {
    const tab = work.tabs.find((t) => t.id === id);
    if (!tab) return;
    // Chosen, a tab is the person's; a temporary one (Notes) stays temporary until it is typed in or pinned.
    setWork((w) => ({ ...(workPreviewApps.has(tab.app) ? w : workSettled(w, id)), active: id }));
    goToWork(tab);
  };
  // Written in, the document the app opened on its own is the person's: its tab stays when another is chosen.
  const writing = (inDocs && docs.status === 'unsaved') || (inNotes && notes.status === 'unsaved') || (inCode && code.dirty) || (inSlides && slides.status === 'unsaved') || (inDesign && designs.status === 'unsaved') || (inCanvas && boards.status === 'unsaved') || (inPublish && publish.status === 'unsaved');
  useEffect(() => { if (writing && work.active && work.tabs.some((t) => t.id === work.active && t.passing)) setWork((w) => (w.active ? workSettled(w, w.active) : w)); }, [writing, work]);
  // The tabs closed last, newest at the end, for Reopen Closed Tab.
  const [closedWork, setClosedWork] = useState<WorkItem[]>([]);
  const goToWork = (tab: Pick<WorkItem, 'app' | 'ref' | 'label'>) => {
    // A page: the Browser shows it (opening its address again would make a second page).
    const page = workPageOf(tab);
    // (A page kept from the last run waits for its page to come back: the Browser has no page by that number.)
    if (page !== null) { closeSettings(); openApp('browser'); if (!page.startsWith('was:')) window.mobius.browser.activate(page); return; }
    const target = tab.ref ? targetOfRef(tab.ref) : null;
    if (target) openTarget(target, tab.label); else openApp(tab.app as AppId);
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
  // A tab taken out into a window of its own: it opens there and goes from here, as a browser's tab dragged out does.
  const workInWindow = (id: string) => {
    const tab = work.tabs.find((t) => t.id === id);
    const windows = window.mobius.windows;
    // A Browser page is drawn in the main window only, so its tab stays here.
    if (!tab || !windows || workPageOf(tab) !== null) return;
    void windows.open({ app: tab.app, ...(tab.ref ? { ref: tab.ref } : {}), label: tab.label }, tab.label || appName(tab.app as AppId)).then((made) => { if (made.id) closeWork(id); }).catch(() => undefined);
  };
  const goToWorkNow = useRef(goToWork);
  goToWorkNow.current = goToWork;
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
      closeSettings();
      if (back.ref) goToWorkNow.current({ app: back.app as AppId, ref: back.ref, label: back.label ?? '' });
      else openApp(back.app as AppId);
    });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const reopenWork = () => {
    const last = closedWork.at(-1);
    if (!last) return false;
    setClosedWork((c) => c.slice(0, -1));
    closeSettings();
    if (last.ref) goToWork(last); else { setWork((w) => workShowing(w, last.app, last.label)); openApp(last.app as AppId); }
    return true;
  };
  const closeWork = (id: string) => {
    const gone = work.tabs.find((t) => t.id === id);
    // A page's tab closes the page, which the Browser keeps for its own Reopen Closed Tab.
    const page = gone ? workPageOf(gone) : null;
    if (page !== null) window.mobius.browser.close(page);
    else if (gone) setClosedWork((c) => [...c.slice(-9), gone]);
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
    for (const t of work.tabs) { const page = workPageOf(t); if (page !== null && !state.tabs.some((x) => x.id === t.id)) window.mobius.browser.close(page); }
    setWork(state);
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
      const listed = bar.workAt === 'left' ? workInSpace(work.tabs, workProjects, space, work.active) : work.tabs;
      const of = (t: WorkItem) => workProjectOf(t, workProjects);
      const among = bar.workAt === 'left' && workProjects.length > 0 ? [...listed.filter((t) => of(t) === null), ...workProjects.flatMap((p) => listed.filter((t) => of(t) === p.id))] : listed;
      const to = workStepped(work, by, among);
      if (to) chooseWork(to.id);
      return true;
    },
    close: () => { if (!loadBar().work || !work.active) return false; closeWork(work.active); return true; },
    reopen: () => loadBar().work && app !== 'browser' && reopenWork(),
  };
  // A list counts its tasks as it shows them: subtasks sit under their task and are not counted on their own.
  const tasksHere = inTasks ? (tasks.view.kind === 'list' ? nest(tasks.all[tasks.view.name] ?? []).map((n) => n.task) : smartView(tasks.view.id, tasks.all, new Date()).map((x) => x.task)) : [];
  const tasksOpen = tasksHere.filter((t) => !t.done).length;
  const tasksDone = tasksHere.length - tasksOpen;
  const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
  // A count under an app in the hub, or nothing when there are none ("0 workbooks" says less than a blank line).
  const some = (n: number, one: string, after = '') => (n === 0 ? '' : plural(n, one) + after);
  const dueToday = smartView('today', tasks.all, new Date()).length;
  const openTasks = tasks.lists.reduce((sum, l) => sum + l.open, 0);
  const pages = notes.notebooks.reduce((sum, nb) => sum + nb.pages.length, 0);
  const eventsToday = eventsOn(calendar.events, new Date()).length;
  const hubStatus: Partial<Record<AppId, string>> = {
    agent: activity ? activity.label : needsYou > 0 ? `${needsYou} waiting for you` : some(conversation.list.length, 'conversation'),
    browser: some(browser.tabs.length, 'tab', ' open'),
    notes: some(pages, 'page'),
    docs: some(docs.notebooks.reduce((sum, nb) => sum + nb.pages.length, 0), 'document'),
    sheets: some(sheets.workbooks.length, 'workbook'),
    slides: some(slides.notebooks.reduce((sum, nb) => sum + nb.pages.length, 0), 'deck'),
    code: some(code.projects.length, 'project'),
    video: some(video.projects.length, 'project'),
    skills: some(skills.list.length, 'skill'),
    studio: some(songs.notebooks.reduce((sum, nb) => sum + nb.pages.length, 0), 'song'),
    photo: some(photos.albums.reduce((sum, a) => sum + a.photos.length, 0), 'photo'),
    canvas: some(paint.list.length, 'picture'),
    design: some(designs.notebooks.reduce((sum, nb) => sum + nb.pages.length, 0), 'design'),
    board: some(boards.notebooks.reduce((sum, nb) => sum + nb.pages.length, 0), 'board'),
    publish: some(publish.notebooks.reduce((sum, nb) => sum + nb.pages.length, 0), 'publication'),
    motion: some(motion.notebooks.reduce((sum, nb) => sum + nb.pages.length, 0), 'animation'),
    cad: some(cad.notebooks.reduce((sum, nb) => sum + nb.pages.length, 0), 'part'),
    scene: some(scenes.notebooks.reduce((sum, nb) => sum + nb.pages.length, 0), 'scene'),
    rooms: some(homes.notebooks.reduce((sum, nb) => sum + nb.pages.length, 0), 'home'),
    notebook: some(nbooks.notebooks.reduce((sum, nb) => sum + nb.pages.length, 0), 'notebook'),
    money: some(books.notebooks.reduce((sum, nb) => sum + nb.pages.length, 0), 'book'),
    forms: some(formsList.notebooks.reduce((sum, nb) => sum + nb.pages.length, 0), 'form'),
    cards: some(decks.notebooks.reduce((sum, nb) => sum + nb.pages.length, 0), 'deck'),
    type: some(faces.notebooks.reduce((sum, nb) => sum + nb.pages.length, 0), 'typeface'),
    pdf: some(pdfs.notebooks.reduce((sum, nb) => sum + nb.pages.length, 0), 'PDF'),
    views: some(views.notebooks.reduce((sum, nb) => sum + nb.pages.length, 0), 'dashboard'),
    database: some(databases.list.length, 'database'),
    terminal: terminal.processes.some((p) => p.running) ? `${plural(terminal.processes.filter((p) => p.running).length, 'command')} running` : 'Your workspace',
    research: some(research.notebooks.reduce((sum, nb) => sum + nb.pages.length, 0), 'report'),
    reader: some(reading.notebooks.filter((nb) => nb.name !== 'Archive').reduce((sum, nb) => sum + nb.pages.length, 0), 'article', ' to read'),
    mail: mail.accounts.length === 0 ? 'Add an account' : mail.counts.all > 0 ? `${mail.counts.all} unread` : 'All read',
    tasks: dueToday > 0 ? `${dueToday} due today` : openTasks > 0 ? `${openTasks} to do` : 'All done',
    calendar: eventsToday > 0 ? `${plural(eventsToday, 'event')} today` : 'Nothing today',
  };
  const startedUp = useRef(false);
  // Mobius sits in the right panel, beside the work, in every app (docs/design: five zones). The sidebar is always the
  // app's own; it no longer turns into Mobius.
  const [chatOpen, setChatOpen] = useState(false);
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
    if (app === 'browser' || app === 'reader' || app === 'skills') { if (chatBeforeBrowser.current === null && from !== 'agent') { chatBeforeBrowser.current = chatOpenNow.current; setChatOpen(false); } }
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
  const sheetOwn = useRef<AppMenuState | null>(null);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const el = event.target instanceof HTMLElement ? event.target : null;
      const typing = !!el && (['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName) || el.isContentEditable);
      if (event.defaultPrevented || !asksForSheet(event, typing)) return;
      event.preventDefault();
      setSheetOpen(true);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  const learnFrom = useRef<HTMLElement | null>(null);
  const [focusToken, setFocusToken] = useState(0);
  // Talk from anywhere: each press starts or stops Talk mode in the Mobius panel.
  const [talkToken, setTalkToken] = useState(0);
  const [launcherOpen, setLauncherOpen] = useState(false);
  const [draft, setDraft] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const address = useRef<HTMLInputElement>(null);
  const opener = useRef<HTMLElement | null>(null);

  // Where the sidebars sit and how wide they are. A floating one hides until asked for, and draws over the window.
  // Each own-list app's panel, made once: its body is drawn from the latest render through the ref.
  const ownListRef = useRef<(id: AppId) => ReactNode>(() => null);
  // Activity's list filters its page (which is the region named Activity), so the panel is named for that.
  const homeListName = sideMode === 'activity' ? 'Filter' : sideMode === 'bots' ? 'Agents' : sideMode === 'changes' ? 'Changes' : 'Chats';
  // Mail (marked): below about 1200px wide, Mailboxes starts hidden so the list and the message keep their room; the
  // Panels menu (or the top bar) brings it back, and a choice made there is kept.
  const roomy = useWideWindow(1200);
  // Every other app's list does the same while Mobius is docked beside it, so the page keeps a readable column (at
  // 1024 wide, Notes had about 370px). Home is the chat itself and keeps its list. A choice made in the Panels menu is
  // kept, as for Mail.
  const mobiusDocked = chatOpen && appearance.value.rightSidebar !== 'floating';
  // The Browser in half the window (beside Code's preview, say) starts without its tabs, so the page has the pane's room;
  // the Panels menu brings them back, and that choice is kept.
  // With the list of open work at the left, the Browser's own list would show the same pages again (the first try on a
  // PC, finding 13): it starts hidden, and shown it keeps only what is saved. Without that list it is the Tabs as before.
  const [barNow, setBarNow] = useState(loadBar);
  useEffect(() => { const read = () => setBarNow(loadBar()); window.addEventListener(BAR_CHANGED, read); return () => window.removeEventListener(BAR_CHANGED, read); }, []);
  const workBeside = barNow.work && barNow.workAt === 'left' && barNow.side;
  // In Docs, Notes and Sheets with something open, the open work at the left is how you go between files: their own
  // list starts tucked away (two lists stacked squeezed each other at 1300 px), and "All documents" at the foot of the
  // open work brings it back. Mail, Calendar and Tasks keep theirs: there the list is the work.
  // On the one-row bar the open work is one row of icons, so the list has the rest of the panel and stays.
  const tucked = (id: string): boolean => workBeside && !(newLook && NEW_LOOK_APPS.has(id as AppId)) && ((id === 'docs' && Boolean(docs.page)) || (id === 'notes' && Boolean(notes.page)) || (id === 'sheets' && Boolean(sheets.data)));
  const [listAsked, setListAsked] = useState(0);
  const listShown = (id: string): boolean => (id === 'agent' ? true : id === 'browser' && (split || (workBeside && !newLook)) ? false : tucked(id) ? false : id === 'mail' || id === 'calendar' ? roomy : roomy || !mobiusDocked);
  const tuckedNow = { docs: tucked('docs'), notes: tucked('notes'), sheets: tucked('sheets') };
  const ownListPanels = useMemo(() => Object.fromEntries(Object.entries(OWN_LIST).map(([id, name]) => [id, [
    { id: 'list', name: id === 'agent' ? homeListName : id === 'browser' && workBeside && !newLook ? 'Saved' : name, dock: 'left', shown: listShown(id), ...(id in tuckedNow ? { reveal: listAsked } : {}), render: () => ownListRef.current(id as AppId) },
  ] satisfies PanelSpec[]])) as Partial<Record<AppId, PanelSpec[]>>, [homeListName, roomy, mobiusDocked, split, workBeside, newLook, tuckedNow.docs, tuckedNow.notes, tuckedNow.sheets, listAsked]); // eslint-disable-line react-hooks/exhaustive-deps
  // The agent panel sits beside the Browser and Notes; the Agent app is the conversation itself.
  // With the Agent app open in a pane, the conversation is already on screen.
  const hasRight = (inBrowser || inMail || inMessages || inCode || inDesign || inCanvas || inPublish || inMotion || inModel || inScene || inRooms || inNotebook || inMoney || inForms || inCards || inType || app === 'pdf' || inViews || inResearch || inReader || inDatabase || inTerminal || inFiles || inWiki || inPhoto || inPaint || inStudio || inVideo || inSkills || inNotes || inDocs || inSheets || inSlides || inTasks || inCalendar) && !shows('agent')
    || ((inActivity || inChanges) && !split); // Activity and Changes (marked): its page fills the stage, so Mobius sits beside it as in every app
  const rightFloating = appearance.value.rightSidebar === 'floating';
  const rightOpen = hasRight && chatOpen && !learnOpen;
  // Mobius's suggestion in the tool row (docs/design/guide.md): while its panel is closed, the first thing it offers
  // for what is open (a brief of this document, a deck from it), taken with a click or Ctrl+Enter, which opens the panel
  // and runs it as its chip would; × hides it for that item.
  const [taking, setTaking] = useState<{ label: string; n: number } | null>(null);
  const [notNow, setNotNow] = useState<string | null>(null);
  const barOffer = useMemo(() => {
    if (rightOpen || !hasRight || settings?.configured !== true || conversation.state.busy) return null;
    const first = suggestionsFor(surface).find((s) => !isStarter(s) && s.attach);
    const here = `${app}:${surface.note?.path ?? ''}`;
    return first && notNow !== `${here}:${first.label}` ? { label: first.label, here } : null;
  }, [rightOpen, hasRight, settings?.configured, conversation.state.busy, surface, app, notNow]);
  useEffect(() => { if (rightOpen && miniOpen) void window.mobius.mini.close(); }, [rightOpen]); // eslint-disable-line react-hooks/exhaustive-deps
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
  // Mobius's own apps: Agents and Activity (views of the Agent app), Abilities, and Settings.
  const ownApps: OwnApp[] = [
            { id: 'bots', name: 'Agents', current: !settingsOpen && app === 'agent' && sideMode === 'bots', run: () => { closeSettings(); setSideMode('bots'); openApp('agent'); } },
            { id: 'activity', name: 'Activity', current: !settingsOpen && app === 'agent' && sideMode === 'activity', run: () => { closeSettings(); setSideMode('activity'); openApp('agent'); } },
            { id: 'changes', name: 'Changes', current: !settingsOpen && app === 'agent' && sideMode === 'changes', run: () => { closeSettings(); setSideMode('changes'); openApp('agent'); } },
            { id: 'extensions', name: 'Store', current: !settingsOpen && app === 'skills', run: () => { closeSettings(); openApp('skills'); } },
            { id: 'settings', name: 'Settings', current: settingsOpen, run: () => (settingsOpen ? closeSettings() : openSettings()) },
  ];
  const ownApp = (id: OwnApp['id']) => () => ownApps.find((o) => o.id === id)?.run();
  // What waits, per app, for the launcher's dots and the Go button's: answers Mobius needs, and apps it changed.
  const waiting: Partial<Record<AppId, number>> = { ...Object.fromEntries([...changed].map((id) => [id, 1])), ...(needsYou > 0 ? { agent: needsYou } : {}) };
  // The empty launcher's home: what waits for an answer, and the named agents at work now.
  const launcherHome = launcherOpen ? {
    waiting: [
      ...conversation.list.filter((c) => c.waiting > 0).map((c) => ({ id: c.id, label: c.title || 'Untitled chat', detail: 'Needs your answer', app: 'agent' as AppId, run: () => { conversation.select(c.id); launch.openMobius(); } })),
      ...[...changed].map((a) => ({ id: `changed-${a}`, label: `Changes in ${appName(a)}`, detail: 'Not kept yet', app: a, run: () => launch.openApp(a) })),
    ],
    agents: conversation.list.filter((c) => c.activity === 'working' && botOfConversation(c.id, botIds) !== MAIN_BOT_ID).map((c) => {
      const bot = bots.bots.find((b) => b.id === botOfConversation(c.id, botIds));
      return { id: c.id, name: bot?.name ?? 'Agent', state: 'working' as const, detail: c.title || undefined, run: () => { closeSettings(); conversation.select(c.id); setSideMode('bots'); openApp('agent'); } };
    }),
  } : undefined;
  // The launcher's widgets (launcher-widgets.ts): chosen in Settings › Launcher, read from what the apps hold as it opens.
  const [widgetChoices, setWidgetChoices] = useState(readWidgets);
  useEffect(() => onWidgetsChanged(() => setWidgetChoices(readWidgets())), []);
  const [usageToday, setUsageToday] = useState<UsageRow[] | undefined>(undefined);
  // Today's model calls, read again as each one is recorded (for the launcher here and the one over other apps).
  const usageWidgetOn = widgetChoices.some((c) => c.id === 'usage' && c.on);
  useEffect(() => {
    const api = window.mobius.usage;
    if (!api || !usageWidgetOn) return undefined;
    let live = true;
    const load = () => { const day = dayOf(new Date()); void api.query({ from: day, to: day }).then((rows) => { if (live) setUsageToday(rows); }, () => undefined); };
    load();
    const off = api.onChange(load);
    return () => { live = false; off(); };
  }, [usageWidgetOn]);
  // What a widget or task row does when chosen, read at that moment: the rows themselves stay the same objects from
  // one draw to the next, since the launcher's list is worked out again whenever they change (an app switch draws the
  // shell many times while the launcher is still closing).
  const runWidget = useRef<(w: LauncherWidget) => void>(() => undefined);
  runWidget.current = (w) => { closeSettings(); if (w.id === 'usage') { setSettingsSection('usage'); setSettingsOpen(true); } else if (w.target) openTarget(w.target); else openApp(w.app); };
  const widgetRows = () => launcherWidgets(widgetChoices, { events: calendar.events.filter((e) => !calendar.hidden.has(e.calendar)), dueToday: smartView('today', tasks.all, new Date()), mail: mail.messages, unread: mail.counts.all, usage: usageToday }, new Date())
    .map((w) => ({ ...w, run: () => runWidget.current(w) }));
  const launcherWidgetRows = useSame(launcherOpen ? widgetRows() : undefined, (w) => [w.id, w.title, w.value, w.detail, w.quiet, w.target ? JSON.stringify(w.target) : '']);
  const widgetsForWindow = useRef(widgetRows);
  widgetsForWindow.current = widgetRows;
  // Tasks handed to Mobius in the background (Start a task in the launcher, Assign to Mobius): live progress for the
  // launcher's Tasks and the Inbox's Working rows. Briefs, check-ins and the person's own agents are listed elsewhere.
  const taskRuns = handoffs.runs.filter((r) => !r.kind && botOfConversation(r.conversation, botIds) === MAIN_BOT_ID);
  const runningTasks = taskRuns.filter((r) => conversation.list.some((c) => c.id === r.conversation && (c.activity === 'working' || c.waiting > 0)));
  const taskProgress = useTaskProgress(runningTasks.map((r) => r.conversation));
  const openTask = useRef<(id: string | null) => void>(() => undefined);
  openTask.current = (id) => { if (id === null) { launch.places.home(); return; } conversation.select(id); launch.openMobius(); };
  const launcherTasks = useSame(launcherOpen ? [
    // One waiting on an answer is already under Waiting for you.
    ...runningTasks.filter((r) => !conversation.list.some((c) => c.id === r.conversation && c.waiting > 0)).reverse().map((r) => {
      const c = conversation.list.find((x) => x.id === r.conversation);
      const needs = (c?.waiting ?? 0) > 0 || c?.activity === 'needs_you' || taskProgress[r.conversation]?.needsYou === true;
      return { id: r.conversation, label: r.ask, detail: needs ? 'Needs you' : progressText(taskProgress[r.conversation] ?? STARTING), state: needs ? 'needs-you' as const : 'working' as const, run: () => openTask.current(r.conversation) };
    }),
    ...handoffs.done.filter((d) => !d.kind && botOfConversation(d.conversation, botIds) === MAIN_BOT_ID).slice().reverse().map((d) => ({ id: d.conversation, label: d.ask, detail: doneText(d.files, d), state: d.failed || d.stopped ? 'failed' as const : 'done' as const, run: () => openTask.current(null) })),
  ] : undefined, (t) => [t.id, t.label, t.detail, t.state]);
  // Start a task from the launcher: its own chat, run in the background like Assign to Mobius; it lands in the Inbox.
  const startTask = (text: string) => {
    const ask = text.trim();
    if (!ask) return;
    if (!settings?.configured) { setToast('Choose a model in Settings first, then Mobius can take tasks.'); return; }
    const title = (ask.split('\n')[0] ?? ask).slice(0, 80);
    // In Code, with a project that is a repository open: the task gets a worktree of its own (code-task.ts).
    const base = taskInCode();
    if (base && window.mobius.code?.taskWorktree) {
      void (async () => {
        const made = await window.mobius.code!.taskWorktree!(base, title).catch((e: unknown) => ({ ok: false as const, message: String(e) }));
        if (!made.ok) { setToast(`Mobius could not make a worktree for it: ${made.message}`); return; }
        const task: CodeTask = { project: made.project, base, branch: made.branch, title };
        codeTasks.put(task);
        void code.reload();
        const result = await conversation.assign(codeTaskPrompt(ask, task), [], 'code');
        if ('error' in result) { setToast(`Mobius could not start it: ${result.error}`); return; }
        handoffs.start(result.id, title, undefined, undefined, `${CODE_TASK_ITEM}${task.project}`);
        setToast(`Started on ${task.branch}, in a worktree of ${base}. It will be on Home to review when done.`);
      })();
      return;
    }
    void conversation.assign(ask, [], 'home').then((result) => {
      if ('error' in result) { setToast(`Mobius could not start it: ${result.error}`); return; }
      handoffs.start(result.id, title);
      setToast('Started. Its progress is in the launcher, and it will be on Home when done.');
    });
  };
  // The Code project a task started now works in: the open one, when it is a git repository and not a task's own worktree.
  const taskInCode = (): string | null => (app === 'code' && code.project && code.git?.repo && !codeTasks.tasks[code.project] ? code.project : null);
  // A code task's review in the Inbox: Commit (keeping what it changed), Open a PR, Fix CI, Remove.
  const [codeChecks, setCodeChecks] = useState<Record<string, CodeCheck[]>>({});
  const [codeBusy, setCodeBusy] = useState<string | null>(null);
  const codeReview = (run: BackgroundDone): { text: string; acts: ReactNode } | null => {
    const wt = codeTaskOf(run.item);
    const task = wt ? codeTasks.tasks[wt] : undefined;
    if (!task) return null;
    const unkept = run.files.length;
    const step = codeTaskStep(task, unkept);
    const checks = codeChecks[task.project];
    const busy = codeBusy === task.project;
    const act = (label: string, title: string, run: () => Promise<void>, primary = false, disabled = false) => (
      <button type="button" className="desk-act" data-primary={primary || undefined} disabled={busy || disabled} title={title} aria-label={`${label}: ${task.title}`}
        onClick={() => { setCodeBusy(task.project); void run().finally(() => setCodeBusy(null)); }}>{label}</button>
    );
    const say = (failed: { message: string } | null, ok: string) => setToast(failed ? failed.message : ok);
    const readChecks = async () => {
      const got = await window.mobius.code?.prChecks?.(task.project);
      if (got && !isNotesFailure(got)) setCodeChecks((was) => ({ ...was, [task.project]: got.checks }));
      else if (got) setToast(got.message);
    };
    const remove = act('Remove', 'Take the worktree away; what it committed stays on its branch', async () => {
      const gone = await window.mobius.code?.removeWorktree?.(task.project);
      if (gone && isNotesFailure(gone)) { setToast(gone.message); return; }
      codeTasks.forget(task.project);
      handoffs.drop(run.conversation);
      void code.reload();
    });
    const acts = step === 'commit'
      ? <>{act('Commit', `Keep what it changed and commit it on ${task.branch}`, async () => {
        if (run.turn) keepTurn(run.turn);
        const made = await window.mobius.code?.commit(task.project, task.title);
        if (!made) return;
        if (isNotesFailure(made)) { setToast(made.message); return; }
        // A fix for a pull request already open goes straight up to it, so its checks run again.
        if (task.pr) {
          const pushed = await window.mobius.code?.push(task.project);
          if (pushed && isNotesFailure(pushed)) { codeTasks.put({ ...task, commit: made.commit }); setToast(`Committed, but it could not be pushed: ${pushed.message}`); return; }
        }
        codeTasks.put({ ...task, commit: made.commit });
        setToast(task.pr ? `Committed ${made.commit} and pushed it to the pull request.` : `Committed ${made.commit} on ${task.branch}.`);
      }, true, unkept === 0 && !!task.commit)}{remove}</>
      : step === 'pr'
        ? <>{act('Open a PR', `Push ${task.branch} and open a pull request`, async () => {
          const text = await answerOf(run.conversation);
          const made = await window.mobius.code?.prCreate?.(task.project, task.title, `${text ? `${text}\n\n` : ''}Made by Mobius in the background from: “${run.ask}”.`);
          if (!made) return;
          if (isNotesFailure(made)) { setToast(made.message); return; }
          codeTasks.put({ ...task, pr: { number: made.number, url: made.url } });
          say(null, made.number ? `Pull request #${made.number} is open.` : 'The pull request is open.');
        }, true)}{remove}</>
        : <>
          {act('View PR', 'Open the pull request in the Browser', async () => { if (task.pr?.url) showPage(task.pr.url); })}
          {checks?.some((c) => c.state === 'fail')
            ? act('Fix CI', 'Ask Mobius to fix the failing checks, in the same worktree', async () => {
              const failing = checks.filter((c) => c.state === 'fail');
              const result = await conversation.assign(fixCiPrompt(task, failing), [], 'code');
              if ('error' in result) { setToast(`Mobius could not start it: ${result.error}`); return; }
              handoffs.drop(run.conversation);
              codeTasks.put({ ...task, commit: undefined, fixes: (task.fixes ?? 0) + 1 });
              setCodeChecks((was) => { const next = { ...was }; delete next[task.project]; return next; });
              handoffs.start(result.id, `Fix CI: ${task.title}`.slice(0, 80), undefined, undefined, run.item);
              setToast('Mobius is fixing the checks. It will be on Home to commit and push.');
            }, true)
            : act(checks ? 'Check again' : 'Checks', 'Read the pull request\'s checks', readChecks)}
          {remove}
        </>;
    return { text: codeTaskText(task, unkept, checks), acts };
  };
  // Code's Background tasks panel: the open project's tasks (or, in a task's worktree, its project's), side by side.
  const codeBase = code.project ? (codeTasks.tasks[code.project]?.base ?? code.project) : null;
  const codeTaskRows: CodeTaskRow[] = codeBase ? Object.values(codeTasks.tasks).filter((t) => t.base === codeBase).map((t): CodeTaskRow => {
    const run = [...handoffs.runs].reverse().find((r) => codeTaskOf(r.item) === t.project);
    const chat = conversation.list.find((c) => c.id === run?.conversation);
    const onChat = run ? () => openTask.current(run.conversation) : undefined;
    const base = { project: t.project, title: t.title, branch: t.branch, ...(onChat ? { onChat } : {}) };
    if (run && chat && (chat.activity === 'working' || chat.waiting > 0 || chat.activity === 'needs_you')) {
      const needs = chat.waiting > 0 || chat.activity === 'needs_you' || taskProgress[run.conversation]?.needsYou === true;
      return { ...base, state: needs ? 'needs-you' : 'working', detail: needs ? 'Needs you: open its chat' : progressText(taskProgress[run.conversation] ?? STARTING) };
    }
    const done = handoffs.done.find((d) => codeTaskOf(d.item) === t.project);
    const review = done ? codeReview(done) : null;
    return { ...base, state: done && (done.failed || done.stopped) ? 'failed' : 'done', detail: review?.text ?? codeTaskText(t, 0), ...(review ? { acts: review.acts } : {}) };
  }).reverse() : [];
  const codeTaskWhy = !code.project ? 'Open a project first.' : !code.git?.repo ? 'This project isn’t a Git repository, so a task can’t have a branch of its own.' : codeTasks.tasks[code.project] ? `This is a task’s worktree: start tasks from ${codeTasks.tasks[code.project]!.base}.` : undefined;
  const startTaskNow = useRef(startTask);
  startTaskNow.current = startTask;
  const onStartTask = useCallback((text: string) => startTaskNow.current(text), []);
  const waitingTotal = Object.values(waiting).reduce((sum, n) => sum + (n ?? 0), 0);
  const pageIcons = new Map(browser.tabs.filter((t) => t.icon).map((t) => [t.id, t.icon!]));
  // Where Mobius is, tab by tab: the document it changed carries the mark, not every tab of its app.
  // Projects, as the list of open work at the left groups its tabs.
  const workProjects = useMemo<WorkProject[]>(() => projects.list.map((p) => ({ id: p.id, name: p.name, threads: p.threads, ...(p.list ? { list: p.list } : {}), ...(p.links ? { links: p.links } : {}), ...(p.items ? { items: p.items } : {}) })), [projects.list]);
  // A space that has gone (its project deleted) is Everything again.
  const space = workProjects.some((p) => p.id === spaceChosen) ? spaceChosen : '';
  // A tab opened while a space shows at the left is the space's. What was open before the space was chosen stays where it was.
  const knownWork = useRef<Set<string> | null>(null);
  useEffect(() => {
    const known = knownWork.current, bar = loadBar();
    knownWork.current = new Set(work.tabs.map((t) => t.id));
    if (!known || !space || !bar.work || bar.workAt !== 'left') return;
    const next = workJoined(work, known, space, workProjects);
    if (next !== work) setWork(next);
  }, [work, space, workProjects]);
  // The tab each space showed last, to come back to it.
  const lastInSpace = useRef<Record<string, string>>({});
  useEffect(() => {
    const tab = work.tabs.find((t) => t.id === work.active);
    if (tab && space && workProjectOf(tab, workProjects) === space) lastInSpace.current[space] = tab.id;
  }, [work, space, workProjects]);
  // The Projects app is retired (its projects are spaces): Home says once where its parts went, until Got it.
  const [movedSeen, setMovedSeen] = useState(() => { try { return localStorage.getItem(MOVED_KEY) === '1'; } catch { return true; } });
  const seeMoved = () => { setMovedSeen(true); try { localStorage.setItem(MOVED_KEY, '1'); } catch { /* shown again next start */ } };
  const chooseSpace = (id: string) => {
    setSpaceChosen(id);
    try { localStorage.setItem(SPACE_KEY, id); } catch { /* kept while Mobius is open */ }
    const to = id ? workSpaceTab(work.tabs, workProjects, id, lastInSpace.current[id]) : null;
    if (to && to.id !== work.active) chooseWork(to.id);
  };
  // The Browser keeps a space of tabs for each of the window's spaces: it follows the window's choice (once the
  // projects are read, so that a start does not take it for Everything), and a space chosen in its own panel is the
  // window's choice too, without leaving the page on screen.
  const spaceName = workProjects.find((p) => p.id === space)?.name ?? '';
  const projectsRead = projects.list.length > 0 || !spaceChosen;
  // A chosen space whose project is gone is forgotten, once there are projects to check it against.
  useEffect(() => { if (spaceChosen && projects.list.length > 0 && !projects.list.some((p) => p.id === spaceChosen)) { setSpaceChosen(''); try { localStorage.setItem(SPACE_KEY, ''); } catch { /* kept while Mobius is open */ } } }, [spaceChosen, projects.list]);
  useEffect(() => { if (projects.read) keepSpaces(projects.list.map((p) => p.id)); }, [projects.read, projects.list]);
  useEffect(() => { if (projectsRead) followSpace(space ? { id: space, name: spaceName } : null); }, [space, spaceName, projectsRead]);
  const known = useRef(workProjects);
  known.current = workProjects;
  useEffect(() => {
    watchSpace((project) => {
      const id = known.current.some((p) => p.id === project) ? project : '';
      setSpaceChosen(id);
      try { localStorage.setItem(SPACE_KEY, id); } catch { /* kept while Mobius is open */ }
    });
    return () => watchSpace(null);
  }, []);
  // New space and Space settings, asked from the switcher. A space just made is the one the window goes to.
  const [spaceSheet, setSpaceSheet] = useState<'new' | 'settings' | null>(null);
  const spaceWanted = useRef<{ name: string; had: ReadonlySet<string> } | null>(null);
  useEffect(() => {
    const want = spaceWanted.current;
    const made = want && projects.list.find((p) => p.name === want.name && !want.had.has(p.id));
    if (made) { spaceWanted.current = null; chooseSpace(made.id); }
  }, [projects.list]); // eslint-disable-line react-hooks/exhaustive-deps
  const makeSpace = async (name: string) => {
    // Someone making spaces knows them: the note about where Projects went is not for them.
    seeMoved();
    spaceWanted.current = { name, had: new Set(projects.list.map((p) => p.id)) };
    const ok = await projects.create(name);
    if (!ok) spaceWanted.current = null;
    return ok;
  };
  // A tab put in a space: the tab is listed there at once, and its thing is kept by the space, so that it is the
  // space's when the tab is closed (a document, a note, a sheet; a Browser page is kept as a link). Taken out, both go.
  const setWorkGroup = (id: string, group: string) => {
    const tab = work.tabs.find((t) => t.id === id);
    if (!tab) return;
    const was = workProjects.find((p) => p.id === workProjectOf(tab, workProjects));
    setWork((w) => workGrouped(w, id, group));
    if (group) {
      const page = workPageOf(tab) !== null ? (() => { try { return (JSON.parse(tab.ref) as { url?: unknown }).url; } catch { return null; } })() : null;
      if (typeof page === 'string' && /^https?:/.test(page)) void projects.addLink(group, tab.label, page);
      else if (workKeepable(tab)) void projects.addItem(group, tab.app, tab.ref, tab.label || appName(tab.app as AppId));
    } else if (was) {
      const kept = workKeptAs(was, tab);
      if (kept) void projects.removeItem(was.id, kept.id);
    }
  };
  // A space's things follow their documents (docs/design/spaces.md): one the person moves, or whose folder is renamed,
  // is held at its new place, and one whose title changed is listed under it. Kept in place in the space's list.
  const pagesMoved = useRef<Partial<Record<string, PageMoved[]>>>({});
  const [movedCount, setMovedCount] = useState(0);
  useEffect(() => {
    const app: Record<string, string> = { notes: 'notes', docs: 'docs', slides: 'slides', designs: 'design', boards: 'board', publish: 'publish', motion: 'motion', cad: 'cad', scene: 'scene', rooms: 'rooms', notebooks: 'notebook', money: 'money', forms: 'forms', cards: 'cards', type: 'type', pdf: 'pdf' };
    const heard = (e: Event) => {
      const { kind, from, to } = (e as CustomEvent<PagesMoved>).detail;
      const id = app[kind];
      if (!id) return;
      pagesMoved.current[id] = [...(pagesMoved.current[id] ?? []), { from, to }];
      setMovedCount((n) => n + 1);
    };
    window.addEventListener(PAGES_MOVED, heard);
    return () => window.removeEventListener(PAGES_MOVED, heard);
  }, []);
  useEffect(() => {
    if (!projects.editItem || projects.list.length === 0) return;
    const lists: Array<[string, typeof docs.notebooks]> = [['docs', docs.notebooks], ['notes', notes.notebooks], ['slides', slides.notebooks], ['design', designs.notebooks], ['board', boards.notebooks], ...Object.entries(filed).map(([id, kept]): [string, typeof docs.notebooks] => [id, kept.notebooks])];
    for (const [id, books] of lists) {
      const moves = pagesMoved.current[id] ?? [];
      const pages = books.flatMap((nb) => nb.pages.map((pg) => ({ path: pg.path, title: pg.title })));
      if (pages.length === 0 && moves.length === 0) continue;
      for (const p of projects.list) for (const f of spaceFollowed(p.items ?? [], id, pages, moves)) void projects.editItem(p.id, f.id, f.ref, f.label);
      pagesMoved.current[id] = [];
    }
  }, [projects.list, docs.notebooks, notes.notebooks, slides.notebooks, designs.notebooks, boards.notebooks, ...Object.values(filed).map((kept) => kept.notebooks), movedCount]); // eslint-disable-line react-hooks/exhaustive-deps
  const spaceNow = workProjects.find((p) => p.id === space) ?? null;
  const spaceInfo = projects.list.find((p) => p.id === space) ?? null;
  // An app's list in a space: narrowed to what the space holds, and a page's menu adds it or takes it out.
  const listSpace = (kind: 'docs' | 'notes' | 'slides' | 'sheets') => {
    if (!spaceInfo) return null;
    const mine = (spaceInfo.items ?? []).filter((i) => i.app === kind).map((i) => ({ id: i.id, path: (() => { try { const r = JSON.parse(i.ref) as { path?: unknown; workbook?: unknown }; return String((kind === 'sheets' ? r.workbook : r.path) ?? ''); } catch { return ''; } })() }));
    return {
      name: spaceInfo.name,
      holds: (path: string) => mine.some((i) => i.path === path),
      // A workbook is held whole (a tab's reference names the sheet too; things are compared without it).
      add: (path: string, title: string) => void projects.addItem(spaceInfo.id, kind, JSON.stringify(kind === 'sheets' ? { app: kind, workbook: path } : { app: kind, path, title }), title || 'Untitled'),
      // Taken out: its tab, when it has one in this space, leaves the space with it (or the space would take it back).
      remove: (path: string) => {
        const i = mine.find((k) => k.path === path);
        if (!i) return;
        const item = (spaceInfo.items ?? []).find((k) => k.id === i.id);
        const tab = item && work.tabs.find((t) => t.group === spaceInfo.id && workKeptAs({ id: spaceInfo.id, name: spaceInfo.name, threads: [], items: [item] }, t));
        if (tab) setWork((w) => workGrouped(w, tab.id, ''));
        void projects.removeItem(spaceInfo.id, i.id);
      },
    };
  };
  // What is opened in a space is the space's (docs/design/spaces.md): the thing in a tab of the space is held by it,
  // so it is still listed there once its tab is closed. Taking it out is the tab's menu, or its list's.
  const spaceTabNow = work.tabs.find((t) => t.id === work.active);
  const spaceHolds = spaceNow && spaceTabNow ? workKeptAs(spaceNow, spaceTabNow) !== null : true;
  useEffect(() => {
    if (!spaceNow || !spaceTabNow || spaceHolds || spaceTabNow.passing || spaceTabNow.group !== spaceNow.id || !workKeepable(spaceTabNow)) return;
    void projects.addItem(spaceNow.id, spaceTabNow.app, spaceTabNow.ref, spaceTabNow.label || appName(spaceTabNow.app as AppId));
  }, [spaceNow?.id, spaceTabNow?.id, spaceTabNow?.ref, spaceTabNow?.group, spaceTabNow?.passing, spaceHolds]); // eslint-disable-line react-hooks/exhaustive-deps
  // A chat with Mobius not begun yet, on Home or beside the space's work: its first message makes it the space's
  // thread. Not beside a tab from outside the space (the one the list offers to add): that work is not the space's.
  const shownWork = work.tabs.find((t) => t.id === work.active);
  const spaceWork = app === 'agent' || !shownWork || workInSpace([shownWork], workProjects, space, null).length > 0;
  const spaceChat = spaceInfo !== null && spaceWork && !settingsOpen && conversation.state.items.length === 0 && botOfConversation(conversation.state.conversation, botIds) === MAIN_BOT_ID;
  const spaceKept = useMemo(() => (spaceNow ? workKeptClosed(spaceNow, work.tabs) : []), [spaceNow, work.tabs]);
  const workListed = useMemo(() => new Set(workInSpace(work.tabs, workProjects, space, work.active).map((t) => t.id)), [work, workProjects, space]);
  const workMarks = workMarksOf(work, { busyIn, files: turnMarks.files, waiting: (id) => !!waiting[id as AppId] });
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
    // Spaces (docs/design/spaces.md): a chat begun on Home or beside the space's work while a space shows is that
    // space's thread from its first message, so the space's rules and memory are the ones Mobius works by. The
    // message box says so before it is sent.
    const thread = conversation.state.conversation;
    if (spaceInfo && spaceChat && !projects.list.some((p) => p.threads.includes(thread))) void projects.addThread(spaceInfo.id, thread).then(go, go);
    else go();
  };
  homeTab.current = () => { closeSettings(); conversation.newConversation(); openApp('agent'); setFocusToken((n) => n + 1); };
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
  const commentDoc = inSheets && sheets.data ? `${sheets.data.workbook}/${sheets.data.sheet}` : inMail && mail.open ? mail.open.id : inNotes && notes.page ? notes.page.path : inDocs && docs.page ? docs.page.path : inTasks ? (tasks.view.kind === 'list' ? tasks.view.name : tasks.view.id) : inCalendar ? 'calendar' : inBrowser ? (active?.url ?? null) : place || appName(app);
  const commentThreads = useCommentThreads(app, commentDoc);
  const openComments = useOpenComments(app);
  const openSuggestions = useSuggestions(app);
  useEffect(() => { setCommenting(false); }, [app]);
  // Mail (marked): in Mail, C writes a new message (as in Gmail and Superhuman); comments there are on the button.
  const commentKeyApp = useRef(app);
  commentKeyApp.current = app;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== 'c' || event.ctrlKey || event.metaKey || event.altKey) return;
      if (shellStandsDown(event) || commentKeyApp.current === 'mail') return;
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
  // A menu over the page puts the page away at once, not when its picture arrives: a slow picture left a toolbar menu
  // drawn under the page, cut off at its top edge. Hovers and drags wait for the picture, so the page never flashes.
  // Any menu (Panels, an app's own, a row's) is open: the page steps aside, as it does for the menu bar.
  const anyMenu = useAnyMenuOpen();
  // A tooltip that falls over the page (one under the top bar): the page's picture stands in for it, as for a hover.
  const tipOverPage = useTipOverPage();
  const needCover = shows('browser') && (floatingShown || drag !== null || hovering || splitDrag !== null || selectionMenu || menuOpen || anyMenu || addressSuggesting || tipOverPage);
  const [cover, setCover] = useState<{ url: string | null } | null>(null);
  const menuOverPage = shows('browser') && (menuOpen || anyMenu || selectionMenu || addressSuggesting);
  useEffect(() => {
    if (!needCover) { setCover(null); return undefined; }
    let live = true;
    void window.mobius.browser.snapshot().then((url) => { if (live) setCover({ url }); });
    return () => { live = false; };
  }, [needCover]);
  const rightAttached = (!rightFloating && rightOpen) || learnOpen;
  const layout = {
    '--col-right': rightAttached ? `${rightWidth}px` : '0px',
    '--pad-right': rightAttached ? '0px' : '8px',
    '--right-w': `${rightWidth}px`,
  } as React.CSSProperties;

  // The launcher's key pressed again while it is open switches it between its start and All apps.
  const [launcherAgain, setLauncherAgain] = useState(0);
  const [launcherAbout, setLauncherAbout] = useState<LauncherAbout | undefined>(undefined);
  const clipboardHistory = useClipboardHistory();
  const systemSearch = useSystemSearch(launcherOpen);
  const launcherShown = useRef(launcherOpen);
  launcherShown.current = launcherOpen;
  const openLauncher = useCallback(() => {
    if (launcherShown.current) { setLauncherAgain((n) => n + 1); return; }
    opener.current = document.activeElement as HTMLElement | null;
    // About this: what is selected in the open app goes with the launcher, for its AI commands.
    setLauncherAbout(selectionNow());
    launcherShown.current = true;
    setLauncherOpen(true);
  }, []);
  // Ctrl+O in Notes: the launcher, narrowed to Notes.
  const [launcherScope, setLauncherScope] = useState<{ app: AppId; n: number } | undefined>(undefined);
  const openLauncherIn = useCallback((scopeApp: AppId) => {
    setLauncherScope((s) => ({ app: scopeApp, n: (s?.n ?? 0) + 1 }));
    if (launcherShown.current) return;
    opener.current = document.activeElement as HTMLElement | null;
    setLauncherAbout(undefined);
    setLauncherOpen(true);
  }, []);
  const [hubOpen, setHubOpen] = useState(false);
  const [settingsSection, setSettingsSection] = useState<'connections' | 'advanced' | 'layout' | 'profiles' | 'keyboard' | 'about' | 'schedules' | 'voice' | 'safety' | 'mail' | 'calendar' | 'messages' | 'browser' | 'usage' | 'launcher' | undefined>(undefined);
  const [taskFocus, setTaskFocus] = useState(0);
  const openHub = useCallback(() => { opener.current = document.activeElement as HTMLElement | null; setHubOpen(true); }, []);
  const closeHub = useCallback((restore = true) => { setHubOpen(false); if (restore) queueMicrotask(() => opener.current?.focus?.()); }, []);
  const closeLauncher = useCallback(() => {
    // At once, not at the next render: the launcher's key pressed right after it closes opens it again rather than
    // being taken for a second press while it is open.
    launcherShown.current = false;
    setLauncherOpen(false);
    queueMicrotask(() => opener.current?.focus?.());
  }, []);
  const openSettings = useCallback(() => setSettingsOpen(true), []);
  /** A web page in the browser: the tab it is already open in, or a new one. */
  const showPage = (url: string) => {
    openApp('browser');
    const tab = browser.tabs.find((t) => sameUrl(t.url, url));
    if (tab) window.mobius.browser.activate(tab.id); else void window.mobius.browser.open(url);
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
  /** Open something found in Search in the app it belongs to. */
  /** A file Mobius changed, opened in its app (from Review). */
  const openChangedFile = (path: string) => {
    const [top, ...rest] = path.split('/');
    const inner = rest.join('/');
    const title = (rest.at(-1) ?? '').replace(/\.(md|json|csv|sqlite|pdf)$/i, '');
    if (top === 'views') { openApp('views'); void views.open(inner, title); }
    else if (top === 'notes' || top === 'docs' || top === 'slides' || top === 'designs' || top === 'boards' || top === 'publish' || top === 'motion' || top === 'cad' || top === 'scene' || top === 'rooms' || top === 'notebooks' || top === 'money' || top === 'forms' || top === 'cards' || top === 'type' || top === 'pdf' || top === 'research' || top === 'reading' || top === 'studio') {
      const app = ({ notes: 'notes', docs: 'docs', slides: 'slides', designs: 'design', boards: 'board', publish: 'publish', motion: 'motion', cad: 'cad', scene: 'scene', rooms: 'rooms', notebooks: 'notebook', money: 'money', forms: 'forms', cards: 'cards', type: 'type', pdf: 'pdf', research: 'research', reading: 'reader', studio: 'studio' } as const)[top];
      openTarget({ app, path: inner, title });
    } else if (top === 'sheets') openTarget({ app: 'sheets', workbook: rest[0] ?? '', sheet: title });
    else if (top === 'tasks') openTarget({ app: 'tasks', list: title });
    else if (top === 'photos') openTarget({ app: 'photo', path: inner.replace(/\.edits\.json$/i, '') });
    else if (top === 'video') openTarget({ app: 'video', project: rest[0] ?? '' });
    else if (top === 'databases') openTarget({ app: 'database', name: title });
    else if (top === 'code') { openApp('code'); void code.openProject(rest[0] ?? '', rest.slice(1).join('/') || null); }
    else if (top === 'skills') { openApp('skills'); setExtPlace('skills'); void skills.openSkill(rest[0] ?? ''); }
    else if (top === 'calendar') openApp('calendar');
    // A saved web page opens as a Browser tab the agent may read, being the person's own file.
    else if (top === 'pages' && /\.html?$/i.test(path)) { openApp('browser'); void window.mobius.browser.openPage?.(path); }
  };
  const openTarget = (target: HubTarget, label?: string) => {
    // Kept for the launcher's Recent, which opens it again the same way (targetOfRef).
    const recentApp = targetApp(target);
    const name = label ?? (target.app === 'agent' ? conversation.list.find((c) => c.id === target.conversation)?.title ?? '' : targetLabel(target));
    if (recentApp) noteRecentItem({ app: recentApp, ref: JSON.stringify(target), label: name });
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
    else if (target.app === 'board') { openApp('board'); void boards.open(target.path, target.title); }
    else if (target.app === 'publish') { openApp('publish'); void publish.open(target.path, target.title); }
    else if (target.app === 'motion') { openApp('motion'); void motion.open(target.path, target.title); }
    else if (target.app === 'cad') { openApp('cad'); void cad.open(target.path, target.title); }
    else if (target.app === 'scene') { openApp('scene'); void scenes.open(target.path, target.title); }
    else if (target.app === 'rooms') { openApp('rooms'); void homes.open(target.path, target.title); }
    else if (target.app === 'notebook') { openApp('notebook'); void nbooks.open(target.path, target.title); }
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
    else if (target.app === 'video') { openApp('video'); void video.open(target.project); }
    // Folders open together have one tab, named for the first: it goes back to the one last worked in.
    else if (target.app === 'code') { openApp('code'); if (code.folders.length < 2 || code.folders[0]!.name !== target.project) void code.openProject(code.lastWorkedIn(target.project)); }
    else if (target.app === 'calendar') { openApp('calendar'); if (target.date) { const day = new Date(`${target.date}T12:00:00`); if (!Number.isNaN(day.getTime())) calendar.setAnchor(day); if (target.event) { const id = target.event, date = target.date; setShowEvent((was) => ({ id, date, n: (was?.n ?? 0) + 1 })); } } }
    else if (target.app === 'open') openApp(target.id);
    else showPage(target.url);
  };
  /** What the launcher finds in as you type: the same things Search lists, by name. */
  const launcherSources = (): LauncherSources => ({
    conversations: conversation.list, notebooks: notes.notebooks, tasks: tasks.all, docFolders: docs.notebooks, deckFolders: slides.notebooks, workbooks: sheets.workbooks,
    designFolders: designs.notebooks, boardFolders: boards.notebooks, researchFolders: research.notebooks, readingFolders: reading.notebooks, databases: databases.list.map((d) => ({ name: d.name, modified: d.modified })),
    songFolders: songs.notebooks, albums: photos.albums, videoProjects: video.projects.map((p) => p.name), codeProjects: code.projects.map((p) => ({ name: p.name, modified: (p as { modified?: number }).modified ?? 0 })),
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
  // Save to PDFs from Docs, Notes, Sheets or Slides: the PDF it made opens in the PDF app.
  useEffect(() => {
    const on = (e: Event) => {
      const what = (e as CustomEvent<OpenPdf>).detail;
      if (what?.path) { closeSettings(); openTargetNow.current({ app: 'pdf', path: what.path, title: what.title }); }
    };
    window.addEventListener(OPEN_PDF_EVENT, on);
    return () => window.removeEventListener(OPEN_PDF_EVENT, on);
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
  }, [conversation.state.items]); // eslint-disable-line react-hooks/exhaustive-deps
  // However Settings closes, the next opening starts at its first page again.
  const closeSettings = useCallback(() => { setSettingsOpen(false); setSettingsSection(undefined); }, []);
  // The Browser's address: its tools come back first when the View tab is showing, where they are hidden.
  const toAddress = useCallback((select: boolean) => {
    window.dispatchEvent(new Event(SHOW_TOOLS));
    // Find stands in the address's place while it is open.
    setFindOpen(false);
    // The tools show a frame or two after they are asked for, so it is tried until the box can take the cursor.
    const go = (tries: number) => {
      address.current?.focus();
      if (document.activeElement === address.current) { if (select) address.current?.select(); return; }
      if (tries > 0) requestAnimationFrame(() => go(tries - 1));
    };
    go(12);
  }, []);
  const newTab = useCallback(() => {
    // The person's own new tab: Air Traffic Control leaves it in the space they are in.
    void window.mobius.browser.open().then((id) => { ownTab(id); toAddress(false); });
  }, [toAddress]);
  // One kind of new tab (Andrew, 15 December 2026: "a new browser tab [should] just be like a new tab with the rest of
  // our apps"): with the work tabs on, Ctrl+T and New tab open Home, the same as the list's +, in the Browser too. An
  // address typed in Home's box opens the page in that tab (sendAsked). With the tabs off, Ctrl+T is the Browser's.
  const anyNewTab = useCallback(() => { if (loadBar().work) homeTab.current(); else newTab(); }, [newTab]);
  // The same as the toolbar's split and Little Mobius buttons, for their shortcuts.
  const toggleSplit = useCallback(() => {
    if (narrow) return;
    if (split) closePane(focused === 0 ? 1 : 0); else openSplit();
  }, [narrow, split, focused, closePane, openSplit]);
  // Little Mobius never sits over the open panel: opening it puts the panel away, and opening the panel closes it.
  const toggleMini = useCallback(() => { if (miniOpen) void window.mobius.mini.close(); else { setChatOpen(false); void window.mobius.mini.open(); } }, [miniOpen]);

  useEffect(
    () =>
      window.mobius.window.onShortcut((shortcut) => {
        if (shortcut === 'launcher') openLauncher();
        else if (shortcut === 'address') toAddress(true);
        else if (shortcut === 'new-tab') anyNewTab();
        else if (shortcut === 'close-tab' && active) window.mobius.browser.close(active.id);
        else if (shortcut === 'settings') openSettings();
        else if (shortcut === 'find') openFind();
        else if (shortcut === 'split-view') toggleSplit();
        else if (shortcut === 'little-mobius') toggleMini();
        else if (shortcut === 'quick-entry') { setSettingsOpen(false); setLauncherOpen(false); setChatOpen(true); setFocusToken((n) => n + 1); }
        else if (shortcut === 'talk') { setChatOpen(true); setTalkToken((n) => n + 1); }
        else if (shortcut === 'live-card') void window.mobius.liveBar?.card?.();
      }),
    [openLauncher, openSettings, openFind, anyNewTab, active, toggleSplit, toggleMini],
  );

  // The same shortcuts when the shell itself has the keyboard (pages are handled by the main process). Until the saved
  // shortcuts are known, presses are kept rather than answered (the defaults would answer keys the person may have given to
  // something else), then answered with the saved ones: a shortcut pressed as the window opens still works.
  const newIn = useRef<(id: AppId) => HubAction | undefined>(() => undefined);
  const keysReady = preferences.loaded;
  useEffect(() => {
    if (keysReady) document.documentElement.dataset.keysReady = 'true';
  }, [keysReady]);
  useEffect(() => {
    if (!keysReady) return;
    const answer = (press: KeyPress, claim: () => void) => {
      const plainMod = (press.ctrl || press.meta) && !press.alt && !press.shift;
      // Ctrl+1 to Ctrl+9 open the pinned apps, in the launcher's order.
      const digit = plainMod && /^Digit[1-9]$/.test(press.code) ? Number(press.code.slice(5)) : 0;
      const pinnedApp = digit ? pinnedApps(appearance.value.sidebarApps)[digit - 1] : undefined;
      if (pinnedApp) { claim(); closeSettings(); openApp(pinnedApp); return; }
      // Ctrl+Tab goes along the work tabs, with Shift back, when they are shown.
      if (press.ctrl && !press.alt && !press.meta && press.code === 'Tab' && workKeys.current.step(press.shift ? -1 : 1)) { claim(); return; }
      // Ctrl+Shift+T opens the work tab closed last again (in the Browser it is the page closed last, as before).
      if (press.ctrl && press.shift && !press.alt && !press.meta && press.code === 'KeyT' && workKeys.current.reopen()) { claim(); return; }
      const action = actionForPress(bindings, press);
      if (action === 'launcher') { claim(); openLauncher(); }
      else if (action === 'address') { claim(); toAddress(true); }
      else if (action === 'newTab') { claim(); anyNewTab(); }
      else if (action === 'closeTab' && app === 'browser' && active) { claim(); window.mobius.browser.close(active.id); }
      // Outside the Browser the close key closes the work tab showing, when the tabs are shown.
      else if (action === 'closeTab' && app !== 'browser' && workKeys.current.close()) claim();
      else if (action === 'closeTab' && active) { claim(); window.mobius.browser.close(active.id); }
      else if (action === 'settings') { claim(); openSettings(); }
      else if (action === 'find' && app === 'browser') { claim(); openFind(); }
      else if (action === 'splitView') { claim(); toggleSplit(); }
      else if (action === 'littleMobius') { claim(); toggleMini(); }
      // New (Cmd-N, Ctrl-N elsewhere) is fixed too: it presses the open left panel's New, or the one-row bar's, whatever that makes there.
      else if (action === null && (press.ctrl || press.meta) && !press.alt && !press.shift && press.code === 'KeyN') {
        // The app's own panel, in the pane being worked in when two apps are side by side.
        const within: ParentNode = document.activeElement?.closest('.pane') ?? document;
        const NEW = '.app-side .side-new > .side-new-row, .app-side .app-side-new';
        const create = app === 'calendar' ? null : within.querySelector<HTMLButtonElement>(NEW) ?? document.querySelector<HTMLButtonElement>(NEW) ?? document.querySelector<HTMLButtonElement>('.one-group[data-new] > .one-tool');
        if (create && !create.disabled) { claim(); create.click(); }
        // Calendar's Add takes an event in words (Q); this key opens the event itself, as it always has.
        else if (app === 'calendar') { claim(); setEventToken((n) => n + 1); }
        // With the app's list put away there is no New to press: the app's new thing is made as the launcher makes it.
        else if (!create && newIn.current(app)) { claim(); newIn.current(app)!.run(); }
      }
      // Stop is fixed (Cmd-period, Ctrl-period elsewhere) unless that press was given to something else.
      else if (action === null && (press.ctrl || press.meta) && !press.alt && !press.shift && press.code === 'Period' && conversation.state.busy) { claim(); void conversation.stop(); }
    };
    const onKey = (event: KeyboardEvent) => { if (!event.defaultPrevented && !shellStandsDown(event)) answer(pressOf(event), () => event.preventDefault()); };
    window.addEventListener('keydown', onKey);
    for (const press of takeEarlyKeys(performance.now())) answer(press, () => undefined);
    return () => window.removeEventListener('keydown', onKey);
  }, [keysReady, bindings, openLauncher, openSettings, openFind, app, anyNewTab, active, toggleSplit, toggleMini, conversation, appearance.value.sidebarApps, closeSettings, openApp]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!active) return;
    const typed = draft ?? active.url;
    // Going somewhere from reader mode leaves it, for the page.
    if (inReader) openApp('browser');
    // An address the person typed is theirs: Air Traffic Control never moves the tab for it.
    ownTab(active.id);
    let outcome = await window.mobius.browser.navigate(active.id, typed);
    // Words that aren't an address: a web search with the person's engine, as other browsers do, unless they chose to
    // ask Mobius (Settings › Launcher › Fallbacks); with no model set up yet, the notice then says how.
    const words = readFallbacks(readQuicklinks());
    if (outcome === 'ask' && words.addressWords !== 'ask') {
      outcome = await window.mobius.browser.navigate(active.id, searchUrl(words, typed));
    }
    if (outcome === 'ask' && settings?.configured && !conversation.state.busy) {
      // A question is for the agent, not the web.
      setChatOpen(true);
      setNotice('');
      setDraft(null);
      address.current?.blur();
      void conversation.send(typed.trim());
      return;
    }
    if (outcome === 'ask') setChatOpen(true);
    setNotice(NOTICES[outcome] ?? '');
    if (outcome === 'navigated') { setDraft(null); address.current?.blur(); }
  };

  // Apps lead: the open workbook saved as an Excel file to Exports, from the App menu and Sheets' Share.
  const exportWorkbook = window.mobius.sheets?.exportXlsx && sheets.data ? () => { const workbook = sheets.data?.workbook; if (!workbook) return; void (async () => {
    const saved = await window.mobius.sheets?.exportXlsx?.(workbook).catch(() => null);
    setToast(saved && !('ok' in saved) ? `Saved to Exports/${saved.name}` : `${workbook} could not be exported${saved && 'message' in saved ? `: ${saved.message}` : ''}.`);
  })(); } : null;
  const sheetShares: MenuEntry[] = sheets.data ? [
    ...(exportWorkbook ? [{ label: 'Export as Excel', run: exportWorkbook }] : []),
    { label: 'Save as PDF', run: () => sendCommand('save-pdf') }, { label: 'Print', keys: 'Ctrl+P', separated: true, run: () => sendCommand('print') },
  ] : [];
  const exportDeck = window.mobius.slides?.exportPptx && slides.page ? () => { const page = slides.page; if (!page) return; void (async () => {
    await slides.flush?.();
    const deck = await deckForPowerPoint(slides.text, page.title, page.path);
    const saved = await window.mobius.slides?.exportPptx?.(page.path, deck).catch(() => null);
    setToast(saved && !('ok' in saved) ? `Saved to Exports/${saved.name}` : `${page.title} could not be exported${saved && 'message' in saved ? `: ${saved.message}` : ''}.`);
  })(); } : null;
  const deckShares: MenuEntry[] = slides.page ? [
    ...(exportDeck ? [{ label: 'Export as PowerPoint', run: exportDeck }] : []),
    { label: 'Save as PDF', run: () => sendCommand('save-pdf') }, { label: 'Print', keys: 'Ctrl+P', separated: true, run: () => sendCommand('print') },
  ] : [];
  const createActions: HubAction[] = [
    { id: 'conversation', label: 'New chat', app: 'agent', run: () => { closeSettings(); conversation.newConversation(); openApp('agent'); setFocusToken((n) => n + 1); } },
    { id: 'note', label: 'New note', app: 'notes', run: () => { closeSettings(); openApp('notes'); void (async () => { const nb = notes.page?.path.split('/')[0] ?? notes.notebooks[0]?.name ?? (await notes.createNotebook('Notes')); if (nb) await notes.createPage(nb); })(); } },
    // Notes: today's dated page in the Journal notebook, opened if it was made already, otherwise made.
    { id: 'today-note', label: 'Today’s note', app: 'notes', run: () => { closeSettings(); openApp('notes'); void (async () => {
      const made = findTodayNote(notes.notebooks);
      if (made) { await notes.open(made.path, made.title); return; }
      const book = notes.notebooks.some((nb) => nb.name === JOURNAL) ? JOURNAL : await notes.createNotebook(JOURNAL);
      // From the saved Daily template when there is one, under the day's own heading, so it is found again today.
      const daily = dailyTemplate(notes.notebooks);
      const kept = daily?.path ? await window.mobius.notes?.read(daily.path).catch(() => null) : null;
      const body = kept && 'content' in kept ? fillTemplate(templateBody(kept.content), new Date()) : '';
      if (book) await notes.createPage(book, todayNoteTitle(), `# ${todayNoteTitle()}\n\n${body}`);
    })(); } },
    { id: 'task', label: 'New task', app: 'tasks', run: () => { closeSettings(); tasks.setView({ kind: 'list', name: 'Inbox' }); openApp('tasks'); setTaskFocus((n) => n + 1); } },
    { id: 'tab', label: 'New tab', app: 'browser', keys: 'mod+t', run: () => { closeSettings(); if (loadBar().work) homeTab.current(); else { openApp('browser'); newTab(); } } },
    { id: 'doc', label: 'New document', app: 'docs', run: () => { closeSettings(); openApp('docs'); void (async () => { const folder = docs.page?.path.split('/')[0] ?? docs.notebooks[0]?.name ?? (await docs.createNotebook(DEFAULT_FOLDER)); if (folder) await docs.createPage(folder); })(); } },
    { id: 'message', label: 'New message', app: 'mail', run: () => { closeSettings(); openApp('mail'); mail.compose(); } },
    { id: 'deck', label: 'New deck', app: 'slides', run: () => { closeSettings(); openApp('slides'); void (async () => { const folder = slides.page?.path.split('/')[0] ?? slides.notebooks[0]?.name ?? (await slides.createNotebook('Presentations')); if (folder) await slides.createPage(folder, 'Untitled deck'); })(); } },
    { id: 'design', label: 'New design', app: 'design', run: () => { closeSettings(); openApp('design'); void (async () => { const folder = designs.page?.path.split('/')[0] ?? designs.notebooks[0]?.name ?? (await designs.createNotebook('Designs')); if (folder) await designs.createPage(folder, 'Untitled design'); })(); } },
    { id: 'picture', label: 'New picture', app: 'canvas', run: () => { closeSettings(); openApp('canvas'); window.setTimeout(() => sendCommand('new-picture'), 0); } },
    { id: 'view', label: 'New dashboard', app: 'views', run: () => { closeSettings(); openApp('views'); newView(views); } },
    { id: 'board', label: 'New board', app: 'board', run: () => { closeSettings(); openApp('board'); void (async () => { const folder = boards.page?.path.split('/')[0] ?? boards.notebooks[0]?.name ?? (await boards.createNotebook('Boards')); if (folder) await boards.createPage(folder, 'Untitled board'); })(); } },
    { id: 'publication', label: 'New publication', app: 'publish', run: () => { closeSettings(); openApp('publish'); void (async () => { const folder = publish.page?.path.split('/')[0] ?? publish.notebooks[0]?.name ?? (await publish.createNotebook('Publications')); if (folder) await publish.createPage(folder, 'Untitled publication'); })(); } },
    { id: 'animation', label: 'New animation', app: 'motion', run: () => { closeSettings(); openApp('motion'); void (async () => { const folder = motion.page?.path.split('/')[0] ?? motion.notebooks[0]?.name ?? (await motion.createNotebook('Animations')); if (folder) await motion.createPage(folder, 'Untitled animation'); })(); } },
    { id: 'part', label: 'New part', app: 'cad', run: () => { closeSettings(); openApp('cad'); void (async () => { const folder = cad.page?.path.split('/')[0] ?? cad.notebooks[0]?.name ?? (await cad.createNotebook('Parts')); if (folder) await cad.createPage(folder, 'Untitled part'); })(); } },
    { id: 'scene', label: 'New scene', app: 'scene', run: () => { closeSettings(); openApp('scene'); void (async () => { const folder = scenes.page?.path.split('/')[0] ?? scenes.notebooks[0]?.name ?? (await scenes.createNotebook('Scenes')); if (folder) await scenes.createPage(folder, 'Untitled scene'); })(); } },
    { id: 'home', label: 'New home', app: 'rooms', run: () => { closeSettings(); openApp('rooms'); void (async () => { const folder = homes.page?.path.split('/')[0] ?? homes.notebooks[0]?.name ?? (await homes.createNotebook('Homes')); if (folder) await homes.createPage(folder, 'Untitled home'); })(); } },
    { id: 'notebook', label: 'New notebook', app: 'notebook', run: () => { closeSettings(); openApp('notebook'); void (async () => { const folder = nbooks.page?.path.split('/')[0] ?? nbooks.notebooks[0]?.name ?? (await nbooks.createNotebook('Notebooks')); if (folder) await nbooks.createPage(folder, 'Untitled notebook'); })(); } },
    { id: 'face-type', label: 'New typeface', app: 'type', run: () => { closeSettings(); openApp('type'); void (async () => { const folder = faces.page?.path.split('/')[0] ?? faces.notebooks[0]?.name ?? (await faces.createNotebook('Fonts')); if (folder) await faces.createPage(folder, 'Untitled typeface'); })(); } },
    { id: 'deck-cards', label: 'New deck of cards', app: 'cards', run: () => { closeSettings(); openApp('cards'); void (async () => { const folder = decks.page?.path.split('/')[0] ?? decks.notebooks[0]?.name ?? (await decks.createNotebook('Cards')); if (folder) await decks.createPage(folder, 'Untitled deck'); })(); } },
    { id: 'form', label: 'New form', app: 'forms', run: () => { closeSettings(); openApp('forms'); void (async () => { const folder = formsList.page?.path.split('/')[0] ?? formsList.notebooks[0]?.name ?? (await formsList.createNotebook('Forms')); if (folder) await formsList.createPage(folder, 'Untitled form'); })(); } },
    { id: 'money-book', label: 'New money book', app: 'money', run: () => { closeSettings(); openApp('money'); void (async () => { const folder = books.page?.path.split('/')[0] ?? books.notebooks[0]?.name ?? (await books.createNotebook('Money')); if (folder) await books.createPage(folder, 'Household'); })(); } },
    { id: 'command', label: 'New command', app: 'terminal', run: () => { closeSettings(); openApp('terminal'); setTerminalFocus((n) => n + 1); } },
    { id: 'database', label: 'New database', app: 'database', run: () => { closeSettings(); openApp('database'); window.setTimeout(() => sendCommand('new-database'), 0); } },
    { id: 'article', label: 'Save a link', app: 'reader', run: () => { closeSettings(); openApp('reader'); window.setTimeout(() => sendCommand('save-link'), 0); } },
    { id: 'research', label: 'New research', app: 'research', run: () => { closeSettings(); openApp('research'); setAskingResearch(true); } },
    { id: 'song', label: 'New song', app: 'studio', run: () => { closeSettings(); openApp('studio'); void (async () => { const folder = songs.page?.path.split('/')[0] ?? songs.notebooks[0]?.name ?? (await songs.createNotebook('Songs')); if (folder) await songs.createPage(folder, 'Untitled song'); })(); } },
    { id: 'workbook', label: 'New workbook', app: 'sheets', run: () => { closeSettings(); openApp('sheets'); void sheets.createWorkbook('Workbook'); } },
    { id: 'skill', label: 'New skill', app: 'skills', run: () => { closeSettings(); openApp('skills'); setExtPlace('skills'); skills.close(); requestNewSkill(); } },
    { id: 'event', label: 'New event', app: 'calendar', run: () => { closeSettings(); openApp('calendar'); setEventToken((n) => n + 1); } },
  ];
  /** The one thing worth starting in the app you are in: the panel's New button changes with it. */
  // The open app's New, or none: an app with nothing to make from here (Projects, Photo, Files, Review...) shows no Create,
  // rather than one that starts a conversation.
  const createFor = (id: AppId): HubAction | undefined => createActions.find((a) => a.app === id);
  newIn.current = createFor;
  // These apps' own sidebar lists start with their New row, so the head's New is left out.
  const createInList: readonly AppId[] = ['notes', 'docs', 'slides', 'design', 'board', 'publish', 'motion', 'cad', 'scene', 'rooms', 'notebook', 'money', 'forms', 'cards', 'type', 'pdf', 'views', 'research', 'reader', 'studio', 'tasks', 'mail', 'sheets', 'browser', 'skills' /* Store: New skill is in the Skills page's header */, 'canvas' /* Paint: + in its Pictures list */, 'calendar' /* Calendar: New event is in its tool row */];
  // Study cards in Notes' list, PDFs and page layouts in Docs' (guest-pages.ts): each keeps its own screen and tools.
  const guest = (id: AppId, state: typeof decks, words: Guest['words'], more: Partial<Guest> = {}): Guest => ({ app: id, state, words, icon: sideIcon(id), showing: app === id, enter: () => openApp(id), ...more });
  const inNotesList = [guest('cards', decks, CARDS_WORDS, { count: (path) => cardsDue?.of.get(path) })];
  const formsGuest = guest('forms', formsList, FORMS_WORDS);
  const inDocsList = [guest('pdf', pdfs, PDF_WORDS), guest('publish', publish, PUBLISH_WORDS)];
  // An app's own list (OWN_LIST): the same list as before, under the panel's header, with New and the pinned items.
  // Read later (Reader folded into the Browser): the Reading list's articles, newest first.
  // Finished ones (the Archive) are found by searching the panel.
  const readLater = reading.notebooks.flatMap((nb) => nb.pages.map((pg) => ({ path: pg.path, title: pg.title, modified: pg.modified, done: nb.name !== READING_LIST })))
    .sort((x, y) => Number(x.done) - Number(y.done) || y.modified - x.modified).map(({ path, title, done }) => ({ path, title, done }));
  const ownListBody = (id: AppId): ReactNode => {
    const browserSidebar = <BrowserSidebar tabs={browser.tabs} pin={null} onNewTab={newTab} onAsk={surface.hasPage ? () => { openRight(); setFocusToken((n) => n + 1); } : undefined} downloads={downloads} pinnedPages={pinnedPages} onPinPage={(t) => togglePin({ kind: 'page', id: t.url, title: t.title || t.url })} onOpenBookmark={(url) => { if (active) void window.mobius.browser.navigate(active.id, url); else void window.mobius.browser.open(url); }} readLater={readLater} reading={inReader ? (reading.page?.path ?? null) : null} onRead={(a) => { readerFeeds.show(null); openApp('reader'); void reading.open(a.path, a.title); }} onShowTab={inReader ? () => openApp('browser') : undefined} split={browser.split ?? null} onSay={setNotice} feeds={<FeedsSection inReader={inReader} onShow={() => openApp('reader')} />} beside={workBeside && !newLook} one={newLook} />;
    const list = (() => {
      switch (id) {
        case 'agent':
          return inActivity ? <ActivitySidebar feed={activityFeed} conversations={conversation.list} pin={null} /> : inChanges ? <ReviewSidebar review={review} pin={null} /> : (
            <ConversationSidebar
              conversations={conversation.list}
              active={conversation.id}
              canStartNew={conversation.state.items.length > 0 || conversation.state.busy}
              onNew={() => conversation.newConversation()}
              bots={bots.bots}
              archived={archive.archived}
              {...(archive.archive ? { onArchive: archive.archive } : {})}
              mode={sideMode}
              onMode={setSideMode}
              agentView={agentView}
              onShowAgent={setAgentView}
              onNewWithBot={(bot) => conversation.newConversation(bot)}
              onMoveBot={bots.move}
              onRemoveBot={async (bot) => {
                const wasHere = botOfConversation(conversation.id, botIds) === bot;
                const result = await bots.remove(bot);
                if (result.ok && wasHere) conversation.startFresh(MAIN_BOT_ID);
                if (result.ok && agentView?.kind === 'show' && agentView.id === bot) setAgentView(null);
                void conversation.refresh();
                return result;
              }}
              onSelect={conversation.select}
              onOpenSchedules={() => openSettingsAt('schedules')}
              onDelete={conversation.remove}
            />
          );
        case 'notes':
        case 'cards':
        case 'wiki':
          return <NotesList wiki={wiki} showing={inWiki} place={wikiPlace} onPlace={(place) => { setWikiPlace(place); openApp('wiki'); }} onEnter={() => { setWikiPlace({ kind: 'page' }); openApp('wiki'); }} incoming={wikiIncoming} pageIcon={sideIcon('wiki')} guests={inNotesList} icon={sideIcon('notes')} onHost={() => openApp('notes')} folder="notes" space={listSpace('notes')} synced={syncedIn('notes')} notes={notes} sort={notesSort} tags pin={null} changed={liveMarks.notes} pinned={pinnedNotes} onPin={(path, title) => togglePin({ kind: 'note', id: path, title })} starts={startsFor('notes')} onStart={startWithMobius} />;
        case 'files':
          return <FilesSidebar files={files} pin={null} />;
        case 'mail':
          return <MailSidebar mail={mail} pin={null} starts={startsFor('mail')} onStart={startWithMobius} />;
        case 'messages':
          return <MessagesSidebar messages={chat} pin={null} />;
        case 'docs':
        case 'pdf':
        case 'publish':
          return <DocsSidebar guests={inDocsList} icon={sideIcon('docs')} onHost={() => openApp('docs')} space={listSpace('docs')} synced={syncedIn('docs')} docs={docs} pin={null} changed={liveMarks.docs} starts={startsFor('docs')} onStart={startWithMobius} />;
        case 'calendar':
          return <CalendarSidebar calendar={calendar} pin={null} changed={liveMarks.calendars} review={liveMarks.calendars.size > 0 ? { conversation: conversation.state.conversation, calendars: [...liveMarks.calendars] } : null} onNew={createFor('calendar')!.run} starts={startsFor('calendar')} onStart={startWithMobius} />;
        case 'tasks':
          return <TasksSidebar tasks={tasks} pin={null} changed={liveMarks.lists} pinned={pinnedLists} onPin={(name) => togglePin({ kind: 'list', id: name, title: name })} starts={startsFor('tasks')} onStart={startWithMobius} />;
        case 'skills':
          return <ExtensionsSidebar place={extPlace} onPlace={setExtPlace} skills={skills} pin={null} changed={liveMarks.skills} />
        case 'video':
          return <VideoSidebar video={video} pin={null} changed={liveMarks.video} />
        case 'studio':
          return <StudioSidebar songs={songs} pin={null} changed={liveMarks.songs} starts={startsFor('studio')} onStart={startWithMobius} />
        case 'photo':
          return <PhotoSidebar photos={photos} pin={null} changed={liveMarks.photos} />
        case 'canvas':
          return <PaintSidebar paint={paint} />
        case 'terminal':
          return <TerminalSidebar term={terminal} pin={null} />
        case 'database':
        case 'views':
        case 'forms':
          // Views are Database's pages (fold-in): dashboards listed under the databases.
          return <DatabaseSidebar db={databases} pin={null} changed={liveMarks.databases} forms={formsGuest} onDatabase={inViews || inForms ? () => openApp('database') : undefined}
            views={{ pages: views.notebooks.flatMap((nb) => nb.pages), current: inViews ? (views.page?.path ?? null) : null, changed: viewMarks, onOpen: (path, title) => { openApp('views'); void views.open(path, title); }, onNew: () => { openApp('views'); newView(views); } }} />
        case 'reader':
          // Reader is the Browser's reader mode (fold-in, 2026-11-22): the same tabs panel, with the article current in Read later.
          return browserSidebar;
        case 'research':
          return <ResearchSidebar research={research} pin={null} changed={liveMarks.research} starts={startsFor('research')} onStart={startWithMobius} />
        case 'board':
          return <CanvasSidebar boards={boards} pin={null} changed={liveMarks.boards} starts={startsFor('board')} onStart={startWithMobius} />
        case 'motion':
          return <MotionSidebar motion={motion} pin={null} starts={startsFor('motion')} onStart={startWithMobius} />
        case 'cad':
          return <ModelSidebar cad={cad} pin={null} starts={startsFor('cad')} onStart={startWithMobius} />
        case 'scene':
          return <SceneSidebar scene={scenes} pin={null} starts={startsFor('scene')} onStart={startWithMobius} />
        case 'rooms':
          return <RoomsSidebar rooms={homes} pin={null} starts={startsFor('rooms')} onStart={startWithMobius} />;
        case 'notebook':
          return <NotebookSidebar notebooks={nbooks} pin={null} starts={startsFor('notebook')} onStart={startWithMobius} />;
        case 'media':
          return <MediaSidebar media={media} />;
        case 'passwords':
          return <PasswordsSidebar pw={pw} />;
        case 'type':
          return <TypeSidebar faces={faces} pin={null} starts={startsFor('type')} onStart={startWithMobius} />;
        case 'contacts':
          return <ContactsSidebar c={contacts} />;
        case 'money':
          return <MoneySidebar books={books} pin={null} starts={startsFor('money')} onStart={startWithMobius} />;
        case 'code':
          return <CodeSidebar code={code} pin={null} changed={liveMarks.code} starts={startsFor('code')} onStart={startWithMobius} onReview={(prompt, item) => { if (!shows('agent')) setChatOpen(true); void conversation.send(prompt, [item], { ask: true }); }} />
        case 'sheets':
          return <SheetsSidebar space={listSpace('sheets')} sheets={sheets} pin={null} changed={liveMarks.sheets} starts={startsFor('sheets')} onStart={startWithMobius} />
        case 'design':
          return <DesignSidebar designs={designs} pin={null} changed={liveMarks.designs} starts={startsFor('design')} onStart={startWithMobius} />
        case 'slides':
          return <SlidesSidebar space={listSpace('slides')} slides={slides} pin={null} changed={liveMarks.slides} starts={startsFor('slides')} onStart={startWithMobius} />
        case 'browser':
          return browserSidebar;
        default:
          return null;
      }
    })();
    return (
      <SidebarHead
        create={(id === 'agent' && (inActivity || inAgents)) || createInList.includes(id) ? undefined : createFor(id)}
        favourites={favourites}
        onOpenFavourite={openFavourite}
        onUnpin={togglePin}
        onReorderFavourites={(next) => void appearance.set({ favourites: next })}
        currentFavourite={currentFavourite}
      >
        {list}
        <CommentsGroup threads={openComments} onOpen={(t) => { if (t.doc === commentDoc) setCommentFocus(t.id); }} />
      </SidebarHead>
    );
  };
  ownListRef.current = ownListBody;
  // Pieces (docs/design/pieces.md): the shell's panels, in every app's right dock until put away. Each body is drawn
  // from the latest render through the ref, as the lists are.
  const openPieces = usePieces();
  /** Calendar at a day, with an event open (as the Inbox's Answer does). */
  const openCalendarAt = (date: string, event?: string) => {
    openApp('calendar');
    const day = new Date(`${date}T12:00:00`);
    if (Number.isNaN(day.getTime())) return;
    calendar.showDay(day);
    if (event) setShowEvent((was) => ({ id: event, date, n: (was?.n ?? 0) + 1 }));
  };
  const pieceBody = (p: OpenPiece): ReactNode => (p.kind === 'tasks.list' ? <TasksListPiece tasks={tasks} list={p.item} />
    : p.kind === 'calendar.day' ? <CalendarDayPiece calendar={calendar} day={p.item} onDay={(day) => showPiece('calendar.day', day, p.by)} onOpen={(date, event) => openCalendarAt(date, event)} />
    : p.kind === 'mail.thread' ? <MailThreadPiece mail={mail} id={p.item} onGone={() => putAway(p.kind, p.item)} />
    : p.kind === 'notes.page' ? <NotePiece path={p.item} onGone={() => putAway(p.kind, p.item)} />
    : p.kind === 'docs.page' ? <NotePiece store="docs" path={p.item} onGone={() => putAway(p.kind, p.item)} />
    : p.kind === 'files.file' ? <FilePiece path={p.item} /> : null);
  const pieceBodyRef = useRef(pieceBody);
  pieceBodyRef.current = pieceBody;
  const openPieceInApp = (p: OpenPiece) => {
    openApp(PIECE_APP[p.kind].app);
    if (p.kind === 'tasks.list') tasks.setView({ kind: 'list', name: p.item });
    if (p.kind === 'mail.thread') void mail.read(p.item);
    if (p.kind === 'notes.page') void notes.open(p.item, p.title);
    if (p.kind === 'docs.page') void docs.open(p.item, p.title);
    if (p.kind === 'files.file') files.reveal(p.item);
    if (p.kind === 'calendar.day') calendar.showDay(p.item === 'today' ? new Date() : new Date(`${p.item}T12:00:00`));
  };
  const openPieceRef = useRef(openPieceInApp);
  openPieceRef.current = openPieceInApp;
  const piecePanels = useMemo<readonly PanelSpec[]>(() => openPieces.map((p) => {
    const from = PIECE_APP[p.kind].name;
    const name = pieceName(p);
    return {
      id: piecePanelId(p),
      name,
      label: `${name}, from ${from}`,
      dock: 'right',
      shown: true,
      min: { width: 260 },
      mobius: p.by === 'mobius',
      hideLabel: `Put away ${name}`,
      onHide: () => putAway(p.kind, p.item),
      actions: <button type="button" title={`Open ${name} in ${from}`} onClick={() => openPieceRef.current(p)}>Open in {from}</button>,
      // Using a piece Mobius brought makes it the person's: it stays when Mobius's work is done.
      render: () => (
        <div className="piece-body" onPointerDownCapture={(e) => { if (p.by === 'mobius' && !(e.target instanceof Element && e.target.closest('.review-btn'))) showPiece(p.kind, p.item, 'you', p.title); }}>
          {pieceBodyRef.current(p)}
        </div>
      ),
    } satisfies PanelSpec;
  }), [openPieces]);
  // A conversation open in Mail on screen is not shown again in its piece beside it.
  const mailOnScreen = app === 'mail' || (split && panes.includes('mail'));
  // Nor is the list open in Tasks on screen.
  const tasksOnScreen = app === 'tasks' || (split && panes.includes('tasks'));
  // Nor the page open in Notes on screen.
  const notesOnScreen = app === 'notes' || (split && panes.includes('notes'));
  const docsOnScreen = app === 'docs' || (split && panes.includes('docs'));
  // How wide the page is beside the Mobius dock decides where a piece Mobius brings goes (pieces.ts, PIECE_ROOM).
  const piecesAsCards = !pieceFitsBeside(windowWidth - EDGE_W - (rightOpen && !rightFloating ? rightWidth : 0));
  const shownPieces = useMemo(() => {
    const same = new Set<string>();
    if (mailOnScreen && mail.open) same.add(piecePanelId({ kind: 'mail.thread', item: mail.open.id }));
    if (tasksOnScreen && tasks.view.kind === 'list') same.add(piecePanelId({ kind: 'tasks.list', item: tasks.view.name }));
    if (notesOnScreen && notes.page) same.add(piecePanelId({ kind: 'notes.page', item: notes.page.path }));
    if (docsOnScreen && docs.page) same.add(piecePanelId({ kind: 'docs.page', item: docs.page.path }));
    // A narrow window has no room for a piece beside the page and Mobius: the ones Mobius brought go under its reply.
    if (piecesAsCards) for (const p of piecePanels) if (p.mobius) same.add(p.id);
    return same.size === 0 ? piecePanels : piecePanels.filter((p) => !same.has(p.id));
  }, [piecePanels, mailOnScreen, mail.open, tasksOnScreen, tasks.view, notesOnScreen, notes.page, docsOnScreen, docs.page, piecesAsCards]);
  const pieceCards = piecesAsCards ? (
    <PieceResults pieces={openPieces.filter((p) => p.by === 'mobius')} body={(p) => pieceBodyRef.current(p)}
      onOpen={(p) => openPieceRef.current(p)} onBeside={(p) => showPiece(p.kind, p.item, 'you', p.title)} onPutAway={(p) => putAway(p.kind, p.item)} />
  ) : null;
  // Mobius brings up the piece it works in (docs/design/pieces.md, round 3): the first list, day or conversation a turn
  // changes comes beside the work, once a turn, unless its app is on screen. The pill says so first. A piece Mobius
  // brought goes when its work is kept or discarded, unless the person used it; Esc puts Mobius's pieces away.
  const mobiusWork = useMemo<MobiusWork>(() => ({
    lists: liveMarks.lists,
    days: new Map(calendar.suggestions.map((s) => [s.id, s.start.slice(0, 10)])),
    drafts: new Map(mail.drafts.filter((d) => d.by === 'mobius' && d.replyTo).map((d) => [d.id, { replyTo: d.replyTo!, title: d.subject }])),
  }), [liveMarks.lists, calendar.suggestions, mail.drafts]);
  const workNow = useRef(mobiusWork);
  workNow.current = mobiusWork;
  const turnWork = useRef<{ before: MobiusWork; brought: boolean } | null>(null);
  const broughtPieces = useRef(new Set<string>());
  const [bringing, setBringing] = useState<string | null>(null);
  const turnBusy = conversation.state.busy;
  useEffect(() => { if (turnBusy) turnWork.current = { before: workNow.current, brought: false }; }, [turnBusy, conversation.state.conversation]);
  const piecesAsCardsRef = useRef(piecesAsCards);
  piecesAsCardsRef.current = piecesAsCards;
  const onScreenRef = useRef<(a: AppId) => boolean>(() => false);
  onScreenRef.current = (a) => app === a || (split && panes.includes(a));
  useEffect(() => {
    const turn = turnWork.current;
    if (!turn || turn.brought) return;
    const next = workToShow(turn.before, mobiusWork);
    if (!next) return;
    turn.brought = true;
    const from = PIECE_APP[next.kind];
    if (onScreenRef.current(from.app)) return;
    if (!openPieces.some((p) => pieceKey(p) === pieceKey(next) && p.by === 'you')) broughtPieces.current.add(pieceKey(next));
    showPiece(next.kind, next.item, 'mobius', next.title);
    // Under the reply it needs no notice: it comes where the person is already looking.
    if (!piecesAsCardsRef.current) setBringing(`Showing ${pieceName(next)}, from ${from.name}`);
  }, [mobiusWork]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!bringing) return undefined;
    const t = setTimeout(() => setBringing(null), 4000);
    return () => clearTimeout(t);
  }, [bringing]);
  useEffect(() => {
    if (turnBusy || broughtPieces.current.size === 0) return undefined;
    // A moment's grace: the turn's marks settle as it ends.
    const t = setTimeout(() => {
      putAwayMobius((p) => broughtPieces.current.has(pieceKey(p)) && !workOpenIn(p, workNow.current));
      for (const key of [...broughtPieces.current]) if (!openPiecesRef.current.some((p) => pieceKey(p) === key && p.by === 'mobius')) broughtPieces.current.delete(key);
    }, 800);
    return () => clearTimeout(t);
  }, [turnBusy, mobiusWork]);
  // Mobius's show tools: the person asked to see it, so it is theirs and stays (no dashed edge, not put away). Only for
  // the conversation open here; background work never brings pieces.
  const openConversation = useRef(conversation.state.conversation);
  openConversation.current = conversation.state.conversation;
  useEffect(() => window.mobius.pieces?.onShow((s) => {
    if (s.conversation !== openConversation.current) return;
    showPiece(s.kind, s.item, 'you', s.title);
  }), []);
  // A piece whose thing is gone (a list deleted, a message removed) puts itself away rather than say so.
  useEffect(() => {
    // Not while a turn runs, nor for a list Mobius is making: the lists catch up a moment later.
    if (!tasks.available || !tasks.loaded || turnBusy) return;
    for (const p of openPieces) {
      if (p.kind === 'tasks.list' && !liveMarks.lists.has(p.item) && !tasks.lists.some((l) => l.name === p.item)) putAway(p.kind, p.item);
    }
  }, [openPieces, tasks.available, tasks.loaded, tasks.lists, turnBusy, liveMarks.lists]);
  const openPiecesRef = useRef(openPieces);
  openPiecesRef.current = openPieces;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;
      const at = e.target instanceof Element ? e.target : null;
      if (at?.closest('input, textarea, select, [contenteditable="true"], [role="dialog"], [role="menu"], [role="listbox"]')) return;
      putAwayMobius();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  const settingsPanels = useMemo<readonly PanelSpec[]>(() => [
    // Settings' Sections panel: always there, as in System Settings. Hidden, it left only the page that was open and no
    // way to another.
    { id: 'list', name: 'Sections', dock: 'left', shown: true, fixed: true, render: () => <div ref={setSettingsSlot} className="settings-side" /> },
  ], []);
  const listFor = (id: AppId): readonly PanelSpec[] => (settingsOpen ? NO_PANELS : ownListPanels[id] ?? NO_PANELS);
  const withOwnList = (id: AppId, content: ReactNode): ReactNode => {
    const panels = ownListPanels[id];
    return panels && !LIST_HANDED.includes(id) ? <PanelLayout app={homeApp(id)} panels={settingsOpen ? NO_PANELS : panels} away={settingsOpen}>{content}</PanelLayout> : content;
  };
  // A short message about something done without the agent, such as a task made from a selection.
  const [toast, setToast] = useState<string | null>(null);
  // Settings Mobius changed because the person asked: said once, with Undo, wherever they are.
  const [settingsChanged, setSettingsChanged] = useState<readonly SettingByMobius[] | null>(null);
  useEffect(() => window.mobius.settingsByMobius?.onChanged((changes) => { if (changes.length > 0) setSettingsChanged(changes); }), []);
  useEffect(() => { if (!settingsChanged) return undefined; const t = window.setTimeout(() => setSettingsChanged(null), 12_000); return () => window.clearTimeout(t); }, [settingsChanged]);
  useEffect(() => { if (!toast) return undefined; const t = window.setTimeout(() => setToast(null), 2600); return () => window.clearTimeout(t); }, [toast]);
  // Chats live on items: opening a note, document, sheet or list shows its own chat; elsewhere, the general one. Not
  // while the Agent page is on screen (alone or in split view), where the person picks the chat. Not
  // while the open chat's changes wait for Keep: going to look at them must not take them away.
  useItemChats(hereOf(surface), app !== 'agent' && other !== 'agent' && !settingsOpen, { id: conversation.state.conversation, empty: conversation.state.items.length === 0, count: conversation.state.items.length, busy: conversation.state.busy, waiting: turnMarks.files.length > 0, sending: conversation.isSending }, marksReading, conversation.select);
  // Ask from anywhere: Ctrl+Shift+J with something chosen in the open app asks about it there, in a card by it.
  const [askHere, setAskHere] = useState<{ picked: Picked; back: Element | null; range: Range | null; chat: string } | null>(null);
  // The card asks in the item's own chat (so opening the item later shows it), unless that chat is busy right now.
  const askChatFor = useRef<() => string>(() => conversationIdFor(MAIN_BOT_ID, crypto.randomUUID()));
  askChatFor.current = () => {
    const here = hereOf(surface);
    const fresh = () => conversationIdFor(MAIN_BOT_ID, crypto.randomUUID());
    if (!here) return fresh();
    const id = itemChatFor(here);
    return id === conversation.state.conversation && conversation.state.busy ? fresh() : id;
  };
  // Opens the card on what is chosen now (the key, or an app's own Ask Mobius button); false when nothing is chosen.
  const askHereNow = useRef<() => boolean>(() => false);
  askHereNow.current = () => {
    const picked = pickedNow();
    if (!picked) return false;
    const selection = document.getSelection();
    setAskHere({ picked, back: document.activeElement, range: selection && selection.rangeCount > 0 ? selection.getRangeAt(0).cloneRange() : null, chat: askChatFor.current() });
    return true;
  };
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || !pressIs('mod+shift+j', event, window.mobius.platform === 'darwin')) return;
      // Open already: the key takes the keyboard back to its question.
      const open = document.querySelector<HTMLElement>('.ask-here input');
      if (open) { event.preventDefault(); open.focus(); return; }
      if (askHereNow.current()) event.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  // Words chosen inside one paragraph take the answer as one line; across paragraphs, its paragraphs stay.
  const fitAnswer = (markdown: string, range: Range): string => {
    const block = (n: Node) => (n instanceof Element ? n : n.parentElement)?.closest('p, li, h1, h2, h3, h4, h5, h6, td, th, blockquote, pre') ?? null;
    const at = block(range.startContainer);
    if (!at || at !== block(range.endContainer)) return plainAnswer(markdown);
    const after = range.endContainer.nodeType === Node.TEXT_NODE ? (range.endContainer.textContent ?? '').slice(range.endOffset) : '';
    return inlineAnswer(markdown, after);
  };
  // `replace`: the answer takes the place of the chosen words, typed in as the person's own (one Undo takes it back).
  const askHereWas = useRef<{ range: Range | null; back: Element | null; replace?: string | undefined } | null>(null);
  const askHereOpen = useRef(askHere);
  askHereOpen.current = askHere;
  const closeAskHere = useCallback((replace?: string) => {
    const was = askHereOpen.current;
    if (was) askHereWas.current = { range: was.range, back: was.back, replace };
    setAskHere(null);
  }, []);
  // The keyboard goes back to where it was, with the words still chosen, as the card goes: its key pressed again at once
  // asks about the same words.
  useLayoutEffect(() => {
    const was = askHereWas.current;
    if (askHere || !was) return;
    askHereWas.current = null;
    const { range, back, replace } = was;
    const backThere = () => {
      if (back instanceof HTMLElement && back.isConnected) back.focus();
      if (range) { const s = document.getSelection(); s?.removeAllRanges(); s?.addRange(range); }
    };
    backThere();
    if (replace && range) window.setTimeout(() => { backThere(); document.execCommand('insertText', false, fitAnswer(replace, range)); }, 0);
  }, [askHere]); // eslint-disable-line react-hooks/exhaustive-deps
  // Assign to Mobius, from an item's own menu in any app: the work runs in a chat of its own, in the background, and
  // lands in Home's Inbox; the open chat and the panel stay as they are.
  /** Jobs whose Save as Ability was pressed and whose Ability run is not listed yet. */
  const savingAbility = useRef(new Set<string>());
  const assignNow = useRef<(a: Assignment) => void>(() => undefined);
  assignNow.current = (a: Assignment) => {
    // Assigned again while Mobius is still on it: said, not started twice (two runs, two Inbox rows).
    const who = a.bot?.name ?? 'Mobius';
    const key = a.item ?? a.title;
    const already = handoffs.runs.find((r) => (r.item ?? r.ask) === key && conversation.list.some((c) => c.id === r.conversation && (c.activity === 'working' || c.activity === 'needs_you')));
    if (already) {
      const on = botOfConversation(already.conversation, botIds);
      const busy = on === MAIN_BOT_ID ? 'Mobius' : (bots.bots.find((b) => b.id === on)?.name ?? 'An agent');
      setToast(`${busy} is already working on ${a.title}${/[.!?…]$/.test(a.title) ? '' : '.'}`);
      return;
    }
    void conversation.assign(a.ask, a.context ?? [], a.app, a.bot ? { bot: a.bot.id } : {}).then((result) => {
      if ('error' in result) { setToast(`${who} could not take it: ${result.error}`); return; }
      handoffs.start(result.id, a.title, undefined, undefined, key);
      if (!a.quiet) setToast(`Assigned to ${who}. It will be on Home when done.`);
    });
  };
  // An agent that started on its own (mail came from someone it looks out for): its run lands in the Inbox like any
  // other handed off.
  // Item menus offer the person's own agents beside Mobius (assign.ts).
  useEffect(() => setAssignAgents(bots.bots), [bots.bots]);
  useEffect(() => window.mobius.bots.onStarted?.((run) => handoffs.start(run.conversation, run.title)) ?? (() => undefined), [handoffs.start]);
  // The morning brief: once each morning, asked in its own chat in Ask mode, so it only reads; it lands in the Inbox.
  useMorningBrief(preferences.value.morningBrief, preferences.loaded, async (text) => {
    const result = await conversation.assign(text, [], 'home', { ask: true, tools: BRIEF_TOOLS });
    if ('error' in result) return false;
    handoffs.start(result.id, BRIEF_TITLE, 'brief');
    return true;
  });
  // Check-ins: the first time each day the person stays in Mail, Tasks, Calendar or Notes, Mobius looks there (Ask
  // mode, that app's tools only) and leaves a few suggestions in the Inbox. Not while Settings is open.
  useCheckIns(settingsOpen ? '' : app, preferences.value.checkInApps, preferences.loaded, async (where, text) => {
    const result = await conversation.assign(text, [], where, { ask: true, tools: [where] });
    if ('error' in result) return false;
    handoffs.start(result.id, checkInTitle(where), 'check-in', where);
    return true;
  });
  useEffect(() => {
    const onAssign = (event: Event) => { const a = (event as CustomEvent<Assignment>).detail; if (a && typeof a.ask === 'string' && a.ask.trim()) assignNow.current(a); };
    window.addEventListener(ASSIGN_EVENT, onAssign);
    return () => window.removeEventListener(ASSIGN_EVENT, onAssign);
  }, []);
  // A task starts its branch (Tasks' Start a branch in Code): Code opens, and its Changes offers the name.
  useEffect(() => {
    const onBranch = () => openApp('code');
    window.addEventListener(START_BRANCH_EVENT, onBranch);
    return () => window.removeEventListener(START_BRANCH_EVENT, onBranch);
  }, [openApp]);
  // Starting to type in the app Mobius is working in pauses it; the pill (or the panel) resumes it.
  const stageNode = useCallback(() => document.querySelector<HTMLElement>('.stage'), []);
  usePauseOnTyping(stageNode, activity, appOfTurn(conversation.state), app, conversation.takeOver, setToast);
  // What the person typed while they had control is written before Mobius goes on, so it counts as theirs.
  const handBack = useCallback(async (note?: string) => { await saveTyped(); return conversation.handBack(note); }, [conversation.handBack]); // eslint-disable-line react-hooks/exhaustive-deps
  const [incoming, setIncoming] = useState<{ token: number; item?: ContextItem; text?: string } | null>(null);
  /** A start from an app's New row: its words go in the message box, for the person to finish and send. */
  const startWithMobius = (prompt: string) => { if (!shows('agent')) setChatOpen(true); setIncoming({ token: Date.now(), text: prompt }); };
  // Mail (marked): a Triage action sends its turn in Mail's Triage mode, whatever the composer's mode.
  // Triage from Mail's panel action: the composer switches to Triage too, so the next turns stay in it until changed.
  // Code's Glance: Find the cause sends the failing test, with the open file and its output, to Mobius.
  const debugTest = () => { if (!shows('agent')) setChatOpen(true); void conversation.send(withSteps('Find the cause of the failing test', DEBUG_TEST), surface.code ? [sheetItem(surface.code)] : []); };
  // Design: a question about the open design with pictures for Mobius to look at (a screenshot to rebuild as layers).
  const askAboutDesign = (label: string, prompt: string, images: string[]) => { if (!shows('agent')) setChatOpen(true); void conversation.send(withSteps(label, prompt), surface.note ? [noteContext(surface.note)] : [], images.length ? { images } : undefined); };
  const triageMail = (prompt: string) => { if (!shows('agent')) setChatOpen(true); setChatMode('triage'); void conversation.send(prompt, [], { mode: 'triage' }); };
  /** Mobius's starts for the open app: the suggestions that need nothing attached. */
  const startsFor = (id: AppId) => suggestionsFor({ ...surface, settings: false, app: id }).filter((s) => !s.attach).slice(0, 2);
  // Pinned favourites: notes and task lists one click away in the sidebar.
  const favourites = appearance.value.favourites ?? [];
  const pinnedNotes = useMemo(() => new Set(favourites.filter((f) => f.kind === 'note').map((f) => f.id)), [favourites]);
  const pagePinned = active !== undefined && favourites.some((f) => f.kind === 'page' && f.id === active.url);
  // Browser: the pages pinned to the sidebar, for the tab menu's Pin to the sidebar.
  const pinnedPages = useMemo(() => new Set(favourites.filter((f) => f.kind === 'page').map((f) => f.id)), [favourites]);
  const pinnedLists = useMemo(() => new Set(favourites.filter((f) => f.kind === 'list').map((f) => f.id)), [favourites]);
  const togglePin = (fav: Favourite) => {
    const has = favourites.some((f) => f.kind === fav.kind && f.id === fav.id);
    if (!has && favourites.length >= MAX_FAVOURITES) { setToast(`You can pin ${MAX_FAVOURITES} items. Unpin one first.`); return; }
    void appearance.set({ favourites: has ? favourites.filter((f) => !(f.kind === fav.kind && f.id === fav.id)) : [...favourites, { ...fav, title: fav.title.slice(0, 120) || fav.id.slice(0, 120) }] });
  };
  const openFavourite = (fav: Favourite) => {
    closeSettings();
    if (fav.kind === 'note') { openApp('notes'); void notes.open(fav.id, fav.title); }
    else if (fav.kind === 'list') { openApp('tasks'); tasks.setView({ kind: 'list', name: fav.id }); }
    else {
      // A page already open in a tab is shown there; otherwise it opens in a new one.
      showPage(fav.id);
    }
  };
  const currentFavourite = inBrowser && active ? `page:${active.url}` : inNotes && notes.page ? `note:${notes.page.path}` : inTasks && tasks.view.kind === 'list' ? `list:${tasks.view.name}` : null;

  // Everything the menus can do is already here; they gather it in one place.
  const edit = (command: 'undo' | 'redo' | 'cut' | 'copy' | 'paste' | 'selectAll') => {
    if (command === 'paste') {
      void navigator.clipboard?.readText().then((text) => document.execCommand('insertText', false, text)).catch(() => document.execCommand('paste'));
      return;
    }
    // Canvas, Design, Slides and Photo keep their own history: what the menu's Undo means there, outside a text field.
    // Tasks: Undo puts back the task just deleted or ticked off.
    const typing = document.activeElement instanceof HTMLInputElement || document.activeElement instanceof HTMLTextAreaElement || (document.activeElement as HTMLElement | null)?.isContentEditable;
    if ((command === 'undo' || command === 'redo') && (inCanvas || inPublish || inMotion || inModel || inScene || inRooms || inNotebook || inMoney || inForms || inCards || inType || inDesign || inSlides || inPhoto || ((inTasks || inFiles) && command === 'undo')) && !typing) { sendCommand(command); return; }
    document.execCommand(command);
  };
  // Setup (docs/getting-started/first-run.md): by itself for someone new, or from the Mobius menu and the launcher. `away` while an
  // account is being connected in Settings.
  const [setup, setSetup] = useState<'closed' | 'open' | 'away'>('closed');
  const setupAsked = useRef(false);
  const newPerson = setupOpens({ loaded: preferences.loaded, setupDone: preferences.value.setupDone === true }, settings);
  useEffect(() => { if (newPerson && !setupAsked.current) { setupAsked.current = true; setSetup('open'); } }, [newPerson]);
  const finishSetup = () => {
    setSetup('closed');
    closeSettings();
    if (preferences.value.setupDone) return;
    void preferences.set({ setupDone: true });
    // A new person starts at Home, not on the Browser's empty page. Setup run again leaves them where they were.
    openApp('agent');
    // The empty page the Browser opened with goes: nothing was opened in it.
    const only = browser.tabs.length === 1 ? browser.tabs[0]! : null;
    if (only && (!only.url || only.url === 'about:blank')) window.mobius.browser.close(only.id);
  };
  // Learn (shell/learn-view): opening it unpins Mobius from beside; closing puts focus back where it was.
  const openLearn = () => {
    learnFrom.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (chatOpen) setChatOpen(false);
    setLearnOpen(true);
  };
  const closeLearn = () => { setLearnOpen(false); if (learnFrom.current?.isConnected) learnFrom.current.focus(); };
  // A setting found in the launcher: Settings opens at it, its row marked, on an app's own page when it is on one.
  const [settingHit, setSettingHit] = useState<(SearchHit & { n: number }) | null>(null);
  useEffect(() => { if (settingsSection !== undefined || !settingsOpen) setSettingHit(null); }, [settingsSection, settingsOpen]);
  // Kept the same across renders: the launcher's list is worked out again whenever this changes, and an app switch renders
  // the shell many times while the launcher is still closing.
  const openSettingHit = useCallback((hit: SearchHit) => { setSettingsSection(undefined); setSettingHit((was) => ({ ...hit, n: (was?.n ?? 0) + 1 })); setSettingsOpen(true); }, []);
  const openSettingsAt = (section: 'connections' | 'keyboard' | 'about' | 'schedules' | 'profiles' | 'voice' | 'safety' | 'mail' | 'calendar' | 'messages' | 'browser') => { setSettingHit(null); setSettingsSection(section); setSettingsOpen(true); };
  // What Mobius remembers about the person: the facts to keep, change or forget.
  const openRemembered = () => openSettingHit({ section: 'memory', subpage: 'memory', row: 'remembered', label: 'What Mobius remembers', description: '', where: 'What Mobius remembers' });
  // Where who listens is chosen: a page of its own under Voice.
  const openListening = () => openSettingHit({ section: 'voice', subpage: 'listening', row: 'listen-with', label: 'Listen with', description: '', where: 'Voice › Listening' });
  // Ctrl+Shift+O, or the bookmarks bar's Edit: the bookmarks manager, in Settings › Browser › Bookmarks.
  useEffect(() => {
    const open = () => openSettingHit({ section: 'browser', subpage: 'bookmarks', row: 'saved-pages', label: 'Bookmarks', description: '', where: 'Browser › Bookmarks' });
    window.addEventListener(OPEN_BOOKMARKS_MANAGER, open);
    return () => window.removeEventListener(OPEN_BOOKMARKS_MANAGER, open);
  }, [openSettingHit]);
  // An app's Listen button, when speaking isn't set up: Settings, Voice, at Speaking.
  useEffect(() => {
    const open = () => { setSettingsSection('voice'); setSettingsOpen(true); };
    window.addEventListener(OPEN_SPEAKING_SETTINGS, open);
    return () => window.removeEventListener(OPEN_SPEAKING_SETTINGS, open);
  }, [setSettingsOpen]);
  // Views (Database's dashboards): what their tiles read, and where a tile leads. Home shows the pinned one.
  const homeView = usePinnedView();
  const viewApps = { tasks: tasks.all, events: calendar.events, calendars: calendar.calendars, mail: { messages: mail.messages, unread: mail.counts.all, accounts: mail.accounts.length }, notes: notes.notebooks, conversations: conversation.list };
  const openViewTarget = (t: TileTarget) => {
    if (t.kind === 'app') openApp(t.app);
    else if (t.kind === 'note') openTarget({ app: 'notes', path: t.path, title: t.title });
    else if (t.kind === 'conversation') openTarget({ app: 'agent', conversation: t.id });
    else if (t.kind === 'table') { openApp('database'); void databases.choose(t.database, t.table); }
    else openSettingsAt('schedules');
  };
  // A terminal block, beside the message box for a question about it.
  // Fix with Mobius on a command that failed in the Terminal: what it printed goes as the message's attachment.
  const fixTerminal = (e: TerminalEntry) => {
    if (!e.result || conversation.state.busy) return;
    const { prompt, item } = terminalFixPrompt(e.command, e.cwd, e.result.code, plainText(e.result.output));
    if (!shows('agent')) setChatOpen(true);
    void conversation.send(prompt, [item]);
  };
  const askAboutTerminal = (title: string, text: string) => { if (!shows('agent')) setChatOpen(true); setIncoming({ token: Date.now(), item: { kind: 'file', title, source: `terminal/${terminal.cwd || '~'}`, text } }); };
  // Going to another app, tab or Settings stops a page being read aloud (Mobius's replies read on).
  useEffect(() => { stopReading(); }, [app, active?.id, settingsOpen]);
  const menuContext: MenuContext = {
    app,
    place: settingsOpen,
    apps: APPS.filter((a) => isListed(a) && isAvailable(a.id)),
    keys: bindings,
    state: {
      commenting, split, canSplit: !narrow, miniOpen, todayBeside: openPieces.some((p) => p.kind === 'calendar.day'), trefoil: look === 'trefoil', newLook, glow: look === 'glow',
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
      toggleNewLook: () => setNewLook(!newLook),
      toggleTrefoil: () => setWorkingLook(look === 'trefoil' ? 'matrix' : 'trefoil'),
      toggleGlow: () => setWorkingLook(look === 'glow' ? 'matrix' : 'glow'),
      toggleTodayBeside: () => { if (openPieces.some((p) => p.kind === 'calendar.day')) putAway('calendar.day', 'today'); else showPiece('calendar.day', 'today'); },
      zoom: (zoom) => void appearance.set({ zoom }),
      open: (id) => { closeSettings(); openApp(id); },
      allApps: openHub,
      launcher: openLauncher,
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
          const here = notes.page && !isTemplate(notes.page.path) ? notes.page.path.split('/')[0] : undefined;
          const book = here ?? notes.notebooks.find((n) => !isTemplate(`${n.name}/`))?.name ?? (await notes.createNotebook('Notes'));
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
        // The open note copied into Templates (made if missing), where New from lists it.
        duplicate: () => { if (notes.page) void notes.duplicate(notes.page.path); },
        saveAsTemplate: () => { const page = notes.page; if (!page || isTemplate(page.path)) return; void (async () => {
          const text = notes.text;
          const book = templatesNotebook(notes.notebooks) ?? (await notes.createNotebook(TEMPLATES_FOLDER));
          if (book && await notes.createPage(book, page.title, text)) setToast(`Saved as a template. New from ${templateName(page.title)} is under the note's name.`);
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
      studio: {
        newSong: () => createActions.find((a) => a.id === 'song')!.run(),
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
      canvas: {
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
  const homeMenu = buildHomeMenu(menuContext);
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
  launcherCommands.push({ id: 'all-apps', label: 'All apps', detail: 'Every app, with what is happening in it', run: openHub });
  launcherCommands.push({ id: 'open-activity', label: 'Activity', detail: 'What Mobius did, and what needs you', run: () => { closeSettings(); setSideMode('activity'); openApp('agent'); } });
  // Apps lead: Mail, Calendar, Tasks, Notes, Docs and Files take part in the launcher (app-launcher.ts).
  /** Ctrl+K's Show here, for what has a piece. */
  const withShow = (target: HubTarget, title?: string) => { const show = showTarget(target, title); return show ? { show } : {}; };
  const composeTo = (email: string) => { opener.current = null; closeSettings(); openApp('mail'); mail.compose(); mail.setEditing((e) => (e ? { ...e, to: email } : e)); };
  useDailyLauncherSources({
    openTarget: (target, label) => { opener.current = null; closeSettings(); openTarget(target, label); },
    composeTo,
    tasksView: (id) => { opener.current = null; closeSettings(); tasks.setView({ kind: 'smart', id }); openApp('tasks'); },
    calendarToday: () => { opener.current = null; closeSettings(); calendar.setAnchor(new Date()); openApp('calendar'); },
    filesTrash: () => { opener.current = null; closeSettings(); files.setPlace({ kind: 'trash' }); openApp('files'); },
    taskList: () => tasks.lists.find((l) => l.name === DEFAULT_LIST_NAME && !l.account)?.name ?? tasks.lists.find((l) => !l.account)?.name ?? tasks.lists[0]?.name ?? DEFAULT_LIST_NAME,
    calendarInto: () => { const writable = calendar.calendars.filter((c) => !calendar.readOnly(c)); return writable.find((c) => !calendar.hidden.has(c)) ?? writable[0] ?? 'Calendar'; },
    addEvent: (into, event) => { void calendar.add(into, event).then((ok) => setToast(ok ? `Added to ${into}` : 'The event could not be added.')); },
    addTask: (list, text, due, time) => { void tasks.add(list, text, due, time ? { time } : undefined).then((ok) => setToast(ok ? `Added to ${list}` : 'The task could not be added.')); },
  });
  // Apps lead: Messages and Knowledge take part too (app-launcher.ts).
  useMoreLauncherSources({
    openChannel: (account, channel) => { opener.current = null; closeSettings(); openApp('messages'); chat.choose({ account, channel }); },
    knowledge: () => wiki.notebooks,
    openPage: (path, title) => { opener.current = null; closeSettings(); setWikiPlace({ kind: 'page' }); openApp('wiki'); void wiki.open(path, title); },
    howIWork: () => { opener.current = null; openRemembered(); },
    lookAcross: (kind) => { opener.current = null; closeSettings(); setWikiPlace({ kind }); openApp('wiki'); },
    loaded: (id) => used(id),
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
    const into = notes.page?.path.split('/')[0] ?? notes.notebooks[0]?.name;
    return {
      id: 'new-note', app: 'notes', label: `New note “${text.length > 60 ? `${text.slice(0, 59)}…` : text}”`, detail: into ?? 'Notes',
      run: () => { opener.current = null; closeSettings(); openApp('notes'); void (async () => { const nb = into ?? (await notes.createNotebook('Notes')); if (nb) await notes.createPage(nb, text); })(); },
    };
  };
  const launch = {
    // Everything found in your apps: what Mobius already holds, then what each app's own source finds.
    find: (query: string) => findInSources(query, launcherFind(launcherSources(), query).slice(0, 8).map((r) => ({ id: r.key, app: targetApp(r.target) ?? (r.target.app === 'calendar' ? 'calendar' : 'agent'), label: r.title, detail: r.where, run: () => { opener.current = null; closeSettings(); openTarget(r.target, r.title); }, ...withShow(r.target, r.title) }))),
    commands: allCommands,
    openApp: (id: AppId) => {
      opener.current = null; closeSettings(); if (id === 'agent') setSideMode('sessions');
      // Research is a mode now: "Research" opens its reports, in Docs' Research folder (earlier ones are still found by name).
      if (id === 'research') { openApp('docs'); const latest = docs.notebooks.find((n) => n.name === RESEARCH_FOLDER)?.pages.slice().sort((a, b) => b.modified - a.modified)[0]; if (latest) void docs.open(latest.path, latest.title); return; }
      openApp(id);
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
    ask: settings?.configured ? (question: string) => { setChatOpen(true); setFocusToken((n) => n + 1); void conversation.send(question, []); } : undefined,
  };
  // Plain commands typed or said to Mobius run these at once, without the model (app-reflex.ts).
  setAppReflexes({ commands: allCommands, openApp: launch.openApp });
  const launchNow = useRef(launch);
  const foundForWindow = useRef(new Map<string, () => void>());
  launchNow.current = launch;
  // Chosen in the launcher's own window: Mobius has come forward, and opens it here.
  useEffect(() => window.mobius.launcherWindow?.onLaunch((value) => {
    const chosen = parseLaunchChoice(value);
    const l = launchNow.current;
    if (!chosen) return;
    if (chosen.kind === 'app') { if (findApp(chosen.app)) l.openApp(chosen.app as AppId); }
    else if (chosen.kind === 'recent') { if (findApp(chosen.app)) l.openRecent({ app: chosen.app as AppId, ref: chosen.ref, label: chosen.label }); }
    else if (chosen.kind === 'place') l.places[chosen.place]();
    else if (chosen.kind === 'tab') l.activateTab(chosen.id);
    else if (chosen.kind === 'new-tab') { if (loadBar().work) homeTab.current(); else l.newTab(); }
    else if (chosen.kind === 'mobius') l.openMobius();
    else if (chosen.kind === 'ask-about') l.askAbout({ ...(findApp(chosen.app) ? { app: chosen.app as AppId } : {}), label: chosen.label, ...(chosen.detail ? { detail: chosen.detail } : {}) });
    else if (chosen.kind === 'ask') { if (chosen.text.trim() && l.ask) l.ask(chosen.text); else l.openMobius(); }
    else if (chosen.kind === 'task') startTaskNow.current(chosen.text);
    else if (chosen.kind === 'found') foundForWindow.current.get(chosen.id)?.();
    else if (chosen.kind === 'command') l.commands.find((c) => c.id === chosen.id)?.run();
  }), []);
  // The launcher's own window asks what is found for its words; it gets them as plain rows, and opens one by its id.
  useEffect(() => window.mobius.launcherWindow?.onFind?.(async (query) => {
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
  /** On-canvas actions for the web: what to do with the text selected on the page. */
  // Where Save to Notes puts web text: the chosen page while it exists, otherwise Clippings.
  const clipPages = useMemo<ClipPage[]>(() => notes.notebooks.flatMap((nb) => nb.pages.map((pg) => ({ path: pg.path, title: pg.title, notebook: nb.name }))), [notes.notebooks]);
  const clipTarget = clipPages.find((pg) => pg.path === appearance.value.clippingsPage);
  const clipText = async (target: string) => {
    setSelectionMenu(false);
    const result = await window.mobius.context.selection().catch(() => ({ ok: false as const, error: 'The selection could not be read.' }));
    if (!result.ok) { setNotice(result.error); return; }
    const saved = await clipToNotes(result.item, target);
    const name = clipPages.find((pg) => pg.path === (saved.ok ? saved.path : ''))?.title ?? 'Clippings';
    setNotice(saved.ok ? `Saved to ${name} in Notes` : saved.error);
  };
  const clipToPage = (path: string) => {
    void appearance.set({ clippingsPage: path });
    void clipText(path);
  };
  const webSelection = async (action: WebSelectionAction) => {
    if (action === 'clip') { await clipText(clipTarget?.path ?? ''); return; }
    setSelectionMenu(false);
    const result = await window.mobius.context.selection().catch(() => ({ ok: false as const, error: 'The selection could not be read.' }));
    if (!result.ok) { setNotice(result.error); return; }
    const { item } = result;
    if (action === 'task') {
      const list = tasks.lists[0]?.name;
      if (!list) { setNotice('Make a task list first, in Tasks.'); return; }
      const words = item.text.replace(/\s+/g, ' ').trim().slice(0, 200);
      const ok = await tasks.add(list, words, null);
      setNotice(ok ? `Added to ${list}` : 'The task could not be added.');
      return;
    }
    const ready = settings?.configured === true && coreStatus === 'ready' && !conversation.state.busy;
    if (!shows('agent')) setChatOpen(true);
    if (action === 'ask' || !ready) { setIncoming({ token: Date.now(), item }); return; }
    void conversation.send(action === 'summarise' ? 'Summarize the attached text from this page in a few lines.' : 'Explain the attached text from this page in plain words.', [item]);
  };
  /** Docs' writing tools: a request to the agent about the selection (or the whole document), changes made in place. */
  /** A new thread kept in a space, and open. */
  const threadIn = (space: string) => { const id = conversationIdFor(MAIN_BOT_ID, crypto.randomUUID()); void projects.addThread(space, id).then((ok) => { if (ok) { conversation.select(id); openApp('agent'); } }); };
  // Settings has it from every app: opening it must not change the window's frame.
  const onOneBar = newLook && (settingsOpen || NEW_LOOK_APPS.has(app)) && !split && other === null;
  // The open app's own tools, by name (the one-row bar shows only a few of them).
  const findTool = useFreshCallback((query: string) => (onOneBar && query.trim().length >= 2 ? findTools(oneBarNow().tools, query).slice(0, 5).map(({ group, entry }) => ({ id: `tool-${group}-${entry.label}`, app, label: entry.label.replace(/…$/, ''), detail: entry.keys ? `${group} · ${entry.keys}` : group, run: entry.run })) : []), [onOneBar, app]);
  /** A question from the Ask box, with the open document and the words chosen in it; the answer and its steps show in the box. */
  const askFromBox = (question: string, words: string | null) => {
    const here = hereOf(surface);
    void conversation.send(question, here ? [words ? withSelection(here.item, words) : here.item] : []);
  };
  const askOffers = (words: string | null): AskOffer[] => {
    // Every other app offers what Mobius's panel offers for what is open, asked and answered in the box.
    if (app !== 'docs') return suggestionsFor(surface).filter((s) => !isStarter(s) && !s.box).slice(0, 4).map((s) => ({ label: s.label, run: () => {
      const here = hereOf(surface);
      void conversation.send(withSteps(s.label, s.prompt), s.attach && here ? [here.item] : []);
    } }));
    const tool = (label: string, id: WritingTool): AskOffer => ({ label, run: (w) => onWritingTool(id, w) });
    return words
      ? [tool('Make it shorter', 'shorter'), tool('Make it friendlier', 'friendlier'), tool('Check the spelling', 'proofread'), { label: 'Turn it into tasks', run: (w) => askFromBox(withSteps('Turn it into tasks', 'Turn the selected words into tasks: one task for each thing to do, in my task list. Do not change the document.'), w) }]
      : [tool('Check the spelling', 'proofread'), tool('Make it shorter', 'shorter'), tool('Sum it up', 'summarise'), { label: 'What is missing?', run: () => askFromBox(withSteps('What is missing?', 'What is missing from this document, or unclear in it? A few short points. Do not change it.'), null) }];
  };
  const onWritingTool = (tool: WritingTool, selection: string | null) => {
    const page = docs.page;
    if (!page) return;
    const title = liveTitle(docs.text, page.title || appName('docs')).slice(0, 120) || 'Document';
    const where = `docs/${page.path}`;
    const item: ContextItem = { kind: 'file', title: selection && tool !== 'comment' ? `${title} (selection)` : title, source: where, text: (tool === 'comment' ? docs.text : selection ?? docs.text).slice(0, MAX_CONTEXT_ITEM_CHARS) };
    const what = selection ? `the attached passage from my document "${title}"` : `my document "${title}"`;
    const inPlace = `Make the changes in the document itself (${where}) with files.edit, change nothing else, and keep it Markdown.`;
    const prompt = {
      proofread: `Proofread ${what}: fix spelling, grammar and punctuation only. ${inPlace}`,
      friendlier: `Rewrite ${what} so it reads friendlier and warmer, keeping its meaning and my voice. ${inPlace}`,
      shorter: `Make ${what} about half as long, with the same meaning, by cutting what it can do without: keep my own words and phrases where they stay, and do not reword what you keep. ${inPlace}`,
      summarise: `Summarize ${what} in a few short lines. Do not change the document.`,
      comment: `Answer this comment on "${title}" with comments.reply (page ${where}; its id is in brackets, or find it with comments.list):\n${selection ?? ''}\nIf it asks for a change, make it with files.edit and say in the reply what you changed.`,
    }[tool];
    const ready = settings?.configured === true && coreStatus === 'ready' && !conversation.state.busy;
    // On the one-row bar the steps show in the Ask box and the change in the page: the panel opens only when it has to.
    if (!shows('agent') && (!onOneBar || !ready)) setChatOpen(true);
    if (!ready) { setIncoming({ token: Date.now(), item }); return; }
    // In the Ask box the short name of what was asked is its title; the steps go with it.
    const label = { proofread: 'Check the spelling', friendlier: 'Make it friendlier', shorter: 'Make it shorter', summarise: 'Sum it up', comment: 'Answer a comment' }[tool];
    void conversation.send(onOneBar ? withSteps(label, prompt) : prompt, [item]);
  };
  /** Slides' Ask Mobius menu: a request about the deck; the slides it changes come back dashed to keep or discard. */
  const onSlidesTool = (tool: SlidesTool, slide: number) => {
    const page = slides.page;
    if (!page) return;
    const where = `slides/${page.path}`;
    const item: ContextItem = { kind: 'file', title: page.title || 'Deck', source: where, text: slides.text.slice(0, MAX_CONTEXT_ITEM_CHARS) };
    const inPlace = `Make the changes in the deck itself (${where}) with files.edit, keeping its format: slides split by a line ---, ### kicker, ## title, - bullets, Notes: then presenter notes.`;
    if (tool === 'from-doc') {
      if (!shows('agent')) setChatOpen(true);
      setDraft(`Add slides to the deck "${page.title}" (${where}) made from my document `);
      return;
    }
    const prompt = {
      notes: `Write short presenter notes for each slide of the deck "${page.title}" that has none, in my voice. Change only the notes. ${inPlace}`,
      tighten: `Make the titles and bullets of the deck "${page.title}" shorter and clearer, keeping what they say. ${inPlace}`,
      rehearse: `Rehearse the deck "${page.title}" with me: I will say what I would say on slide ${slide + 1}; tell me what to keep, cut or add, one slide at a time. Do not change the deck.`,
      'from-doc': '',
    }[tool];
    const ready = settings?.configured === true && coreStatus === 'ready' && !conversation.state.busy;
    if (!shows('agent')) setChatOpen(true);
    if (!ready) { setIncoming({ token: Date.now(), item }); return; }
    void conversation.send(prompt, [item]);
  };
  /** Mail's "Draft a reply with Mobius": the agent reads the message and suggests a reply, which waits for the person. */
  const onDraftReply = (m: MailContent) => {
    const ready = settings?.configured === true && coreStatus === 'ready' && !conversation.state.busy;
    if (!shows('agent')) setChatOpen(true);
    const prompt = `Read the email "${m.subject}" (mail.read with id ${m.id}) and suggest a short reply with mail.draft (replyTo: ${m.id}), in my voice. Look at my calendar first if it is about a time. Do not send anything.`;
    if (!ready) { setDraft(prompt); return; }
    void conversation.send(prompt, []);
  };
  /** Research: a question or a follow-up for the agent, with the open report attached for a follow-up. */
  // Knowledge's requests to Mobius: Check against sources (the open page attached) and Suggest pages (nothing attached).
  const askWiki = (prompt: string, attach: boolean) => {
    const ready = settings?.configured === true && coreStatus === 'ready' && !conversation.state.busy;
    if (!shows('agent')) setChatOpen(true);
    if (!ready || (attach && !wiki.page)) { setDraft(prompt); return; }
    void conversation.send(prompt, attach && wiki.page ? [noteContext({ path: wiki.page.path, title: liveTitle(wiki.text, wiki.page.title), text: wiki.text, folder: 'wiki' })] : []);
  };
  const onResearch = (prompt: string, attach: boolean) => {
    const ready = settings?.configured === true && coreStatus === 'ready' && !conversation.state.busy;
    if (!shows('agent')) setChatOpen(true);
    if (!ready) { setDraft(prompt); return; }
    const page = research.page;
    void conversation.send(prompt, attach && page ? [noteContext({ path: page.path, title: liveTitle(research.text, page.title), text: research.text, folder: 'research' })] : []);
  };
  /** On-canvas actions: what to do with text selected in a note. */
  // Calendar's Record meeting: the event's page in the Meetings notebook (made the first time), opened, and listening.
  const [meetingToken, setMeetingToken] = useState(0);
  const recordMeeting = async (event: CalendarEvent) => {
    const page = meetingNote(event);
    openApp('notes');
    const book = notes.notebooks.find((n) => n.name === MEETINGS_NOTEBOOK)?.name ?? (await notes.createNotebook(MEETINGS_NOTEBOOK));
    if (!book) return;
    const there = notes.notebooks.find((n) => n.name === book)?.pages.find((p) => p.title === page.title);
    const opened = there ? (await notes.open(there.path, there.title), there.path) : await notes.createPage(book, page.title, page.content);
    if (opened) setMeetingToken(Date.now());
  };
  // The nudge when a meeting on the calendar starts: "{Meeting} is starting" in the pill at the foot of the app, with
  // Record, gone by itself after a minute. It never takes focus. Each time of a meeting is offered once.
  const [starting, setStarting] = useState<CalendarEvent | null>(null);
  const offered = useRef(new Set<string>());
  // An event's alert, when it comes: "{Event} in 10 minutes" in the same pill, with Open (docs/design/calendar.md).
  const [alerting, setAlerting] = useState<{ event: CalendarEvent; said: string } | null>(null);
  const alerted = useRef(new Set<string>());
  useEffect(() => {
    const api = window.mobius.calendar;
    if (!api) return;
    let gone = false;
    const look = async () => {
      const now = new Date();
      // Today and tomorrow: an alert a day before, or an all-day event's the day before, is for tomorrow's events.
      const got = await api.events(calendarDay(now), calendarDay(new Date(now.getTime() + 86_400_000))).catch(() => null);
      if (gone || !Array.isArray(got)) return;
      // Birthdays from Contacts (birthday-events.ts) remind too, unless Birthdays is hidden or its reminder is off.
      const people = calendarHidden().has(BIRTHDAYS) ? null : await window.mobius.contacts?.list().catch(() => null);
      if (Array.isArray(people)) got.push(...birthdayEvents(people, calendarDay(now), calendarDay(new Date(now.getTime() + 86_400_000)), birthdayAlert()));
      const next = meetingStarting(got.filter((e) => e.start.slice(0, 10) === calendarDay(now)), now, offered.current);
      if (next) { offered.current.add(meetingKey(next)); setStarting(next); }
      const due = alertDue(got, now, alerted.current);
      if (due) {
        alerted.current.add(meetingKey(due));
        const said = alertSaid(due, now);
        setAlerting({ event: due, said });
        // In the background, the system says it too (the pill is for when the window is in front).
        void window.mobius.notices?.remind(said, due.location?.trim() || 'Calendar').catch(() => undefined);
      }
    };
    void look();
    const timer = window.setInterval(() => void look(), 30_000);
    return () => { gone = true; window.clearInterval(timer); };
  }, []);
  useEffect(() => {
    if (!starting) return;
    const timer = window.setTimeout(() => setStarting(null), OFFER_SHOWN_MS);
    return () => window.clearTimeout(timer);
  }, [starting]);
  // A task's reminder at its time (task-reminders.ts): the same pill, with Open, and the system's notice in the background.
  const [reminding, setReminding] = useState<TaskReminder | null>(null);
  const reminded = useRef(new Set<string>());
  const allTasks = useRef(tasks.all);
  allTasks.current = tasks.all;
  // Looked at every 30 seconds, and again whenever the tasks change (one set for now reminds at once).
  useEffect(() => {
    const look = () => {
      const due = reminderDue(allTasks.current, new Date(), reminded.current);
      if (!due) return;
      reminded.current.add(due.key);
      setReminding(due);
      const said = reminderSaid(due);
      void window.mobius.notices?.remind(said.title, said.body).catch(() => undefined);
    };
    look();
    const timer = window.setInterval(look, 30_000);
    return () => window.clearInterval(timer);
  }, [tasks.all]);
  useEffect(() => {
    if (!reminding) return;
    const timer = window.setTimeout(() => setReminding(null), OFFER_SHOWN_MS);
    return () => window.clearTimeout(timer);
  }, [reminding]);
  useEffect(() => {
    if (!alerting) return;
    const timer = window.setTimeout(() => setAlerting(null), OFFER_SHOWN_MS);
    return () => window.clearTimeout(timer);
  }, [alerting]);
  const onNoteSelection = (action: SelectionAction, text: string) => {
    const page = notes.page;
    if (!page) return;
    const title = liveTitle(notes.text, page.title || appName('notes')).slice(0, 120) || 'Note';
    const item: ContextItem = { kind: 'note', title, source: page.path, text: text.slice(0, MAX_CONTEXT_ITEM_CHARS) };
    if (action === 'task') {
      const list = tasks.lists[0]?.name;
      if (!list) { setToast('Make a task list first, in Tasks.'); return; }
      const words = text.replace(/\s+/g, ' ').trim().slice(0, 200);
      void tasks.add(list, words, null).then((ok) => setToast(ok ? `Added to ${list}` : 'The task could not be added.'));
      return;
    }
    const ready = settings?.configured === true && coreStatus === 'ready' && !conversation.state.busy;
    if (!shows('agent')) setChatOpen(true);
    if (action === 'ask' || !ready) { setIncoming({ token: Date.now(), item }); return; }
    const prompt = action === 'rewrite'
      ? `Rewrite the attached passage from my note "${title}" so it reads more clearly, keeping its meaning. Make the change in the note itself (${page.path}) and change nothing else.`
      : `Summarize the attached passage from my note "${title}" in a few lines.`;
    void conversation.send(prompt, [item]);
  };

  /** What one pane draws for an app. Each app is on screen at most once, so its state is never split in two. */
  const paneContent = (id: AppId): ReactNode => {
    switch (id) {
      case 'browser':
        return (
          <>
            {cover?.url && <img className="page-cover" src={cover.url} alt="" data-testid="page-cover" />}
            <BrowserPage onStartPage={onStartPage} hidden={launcherOpen || hubOpen || settingsOpen || menuOverPage || cover !== null || onStartPage} onOpen={(url) => { if (active) void window.mobius.browser.navigate(active.id, url); }} onRead={(path, title) => { openApp('reader'); void reading.open(path, title); }} split={browser.split ?? null} tabs={browser.tabs} peek={browser.peek ?? null} />
          </>
        );
      case 'notes':
        return <NoteEditor notes={notes} autoFocus={app === 'notes'} onSelection={onNoteSelection} onAsk={startWithMobius} recordToken={meetingToken} review={notes.page && liveMarks.notes.has(notes.page.path) ? { conversation: conversation.state.conversation } : null} working={conversation.state.busy} />;
      case 'tasks':
        return <TasksPage goal={(list, done, total) => { const p = projects.list.find((x) => x.list === list); return p ? <TasksGoal project={p} projects={projects} done={done} total={total} /> : spaceInfo && !spaceInfo.list ? <TasksGoalOffer space={spaceInfo.name} onUse={() => void projects.setDetails(spaceInfo.id, { list })} /> : null; }} tasks={tasks} listPanels={listFor('tasks')} focusToken={taskFocus} onAsk={startWithMobius} review={tasks.view.kind === 'list' && liveMarks.lists.has(tasks.view.name) ? { conversation: conversation.state.conversation } : null} working={conversation.state.busy} />;
      case 'docs':
        return <DocEditor docs={docs} inFrame autoFocus={app === 'docs'} review={docs.page && liveMarks.docs.has(docs.page.path) ? { conversation: conversation.state.conversation } : null} onTool={onWritingTool} onAsk={startWithMobius} onComments={onDocComments} busy={conversation.state.busy} />;
      case 'slides':
        return <SlidesEditor slides={slides} share={deckShares} listPanels={listFor('slides')} review={slides.page && liveMarks.slides.has(slides.page.path) ? { conversation: conversation.state.conversation } : null} onTool={onSlidesTool} busy={conversation.state.busy} />;
      case 'skills':
        if (extPlace !== 'skills') return <ExtensionsPage place={extPlace} onOpenApp={openApp} onAdjust={openSettingsAt} />;
        return <>
          <SkillsToolbar skills={skills} onRun={(name) => { openApp('agent'); void conversation.send(expandSlash(`/${name}`, skills.names), []); }} />
          {skills.open ? <SkillEditor skills={skills} review={liveMarks.skills.has(skills.open.name) ? { conversation: conversation.state.conversation } : null} /> : <SkillList skills={skills} />}
        </>;
      case 'video':
        return <VideoEditor video={video} listPanels={listFor('video')} onOpenVoice={openListening} review={video.project && liveMarks.video.has(video.project) ? { conversation: conversation.state.conversation } : null} />;
      case 'studio':
        return <StudioEditor songs={songs} listPanels={listFor('studio')} review={songs.page && liveMarks.songs.has(songs.page.path) ? { conversation: conversation.state.conversation } : null} working={conversation.state.busy} />;
      case 'photo':
        return <PhotoEditor photos={photos} listPanels={listFor('photo')} onEditInPaint={async (pixels, source, name) => { if (await paint.createFrom(name, pixels, source)) openApp('canvas'); }} review={photos.open && liveMarks.photos.has(photos.open.path) ? { conversation: conversation.state.conversation } : null} working={conversation.state.busy} changed={liveMarks.photos} />;
      case 'canvas':
        return <PaintEditor paint={paint} listPanels={listFor('canvas')} />;
      case 'design':
        return <DesignEditor designs={designs} listPanels={listFor('design')} onOpenInCode={openDesignInCode} onAskMobius={askAboutDesign} review={designs.page && liveMarks.designs.has(designs.page.path) ? { conversation: conversation.state.conversation } : null} />;
      case 'files':
        return <FilesPage files={files} onOpenFile={openChangedFile} onAsk={startWithMobius} />;
      case 'terminal':
        // Terminal alone (Ctrl+K, New command): the terminal folded into Code, opened by itself.
        return <TerminalPage term={terminal} focusToken={terminalFocus} onAsk={askAboutTerminal} onFix={fixTerminal} />;
      case 'database':
        return <DatabasePage db={databases} listPanels={listFor('database')} review={databases.open && liveMarks.databases.has(databases.open) ? { conversation: conversation.state.conversation } : null} />;
      case 'wiki':
        if (wikiPlace.kind === 'shared') return <SharedQueue incoming={wikiIncoming} />;
        if (wikiPlace.kind === 'drafts') return <FromMobius wiki={wiki} busy={conversation.state.busy} onAsk={(prompt) => askWiki(prompt, false)} onOpen={(path, title) => { setWikiPlace({ kind: 'page' }); void wiki.open(path, title); }} />;
        if (wikiPlace.kind === 'wanted') return <WantedPages wiki={wiki} busy={conversation.state.busy} onAsk={(prompt) => askWiki(prompt, false)} onOpen={() => setWikiPlace({ kind: 'page' })} />;
        if (wikiPlace.kind === 'of') return <KindPages wiki={wiki} of={wikiPlace.of} onOpen={(path, title) => { setWikiPlace({ kind: 'page' }); void wiki.open(path, title); }} />;
        if (wikiPlace.kind === 'recent') return <RecentChanges wiki={wiki} onOpen={(path, title) => { setWikiPlace({ kind: 'page' }); void wiki.open(path, title); }} />;
        if (wikiPlace.kind === 'graph') return <PageGraph wiki={wiki} onOpen={(path, title) => { setWikiPlace({ kind: 'page' }); void wiki.open(path, title); }} />;
        // With no page open: the pages, newest first, rather than an empty editor.
        if (!wiki.page) return <RecentChanges wiki={wiki} onOpen={(path, title) => { setWikiPlace({ kind: 'page' }); void wiki.open(path, title); }} />;
        return <WikiPage wiki={wiki} autoFocus={app === 'wiki'} busy={conversation.state.busy} onAsk={(prompt) => askWiki(prompt, true)} />;
      case 'reader':
        return <ReaderPage reading={reading} onAsk={startWithMobius} tab={active ? { url: active.url, title: active.title } : null} review={reading.page && liveMarks.reading.has(reading.page.path) ? { conversation: conversation.state.conversation } : null} />;
      case 'research':
        return <ResearchPage research={research} listPanels={listFor('research')} steps={research.page ? researchSteps(conversation.state.items, `research/${research.page.path}`) : []} busy={conversation.state.busy} asking={askingResearch} onAskDone={() => setAskingResearch(false)} onAsk={onResearch} review={research.page && liveMarks.research.has(research.page.path) ? { conversation: conversation.state.conversation } : null} />;
      case 'views':
        return (
          <ViewPage
            views={views}
            apps={viewApps}
            databases={databases.list}
            review={views.page && viewMarks.has(views.page.path) ? { conversation: conversation.state.conversation } : null}
            onOpen={openViewTarget}
          />
        );
      case 'cad':
        return <ModelView cad={cad} listPanels={listFor('cad')} onAsk={(prompt) => {
          const ready = settings?.configured === true && coreStatus === 'ready' && !conversation.state.busy;
          // Mobius comes in front of the Inspector, which shares its dock.
          if (!shows('agent')) { openRight(); setFocusToken((n) => n + 1); }
          if (!ready || !cad.page) { setDraft(prompt); return; }
          void conversation.send(prompt, [noteContext({ path: cad.page.path, title: cad.page.title, text: cad.text, folder: 'cad' })]);
        }} />;
      case 'scene':
        return <SceneView scene={scenes} listPanels={listFor('scene')} onAsk={(prompt) => {
          const ready = settings?.configured === true && coreStatus === 'ready' && !conversation.state.busy;
          // Mobius comes in front of the Inspector, which shares its dock.
          if (!shows('agent')) { openRight(); setFocusToken((n) => n + 1); }
          if (!ready || !scenes.page) { setDraft(prompt); return; }
          void conversation.send(prompt, [noteContext({ path: scenes.page.path, title: scenes.page.title, text: scenes.text, folder: 'scene' })]);
        }} />;
      case 'rooms':
        return <RoomsView rooms={homes} onOpenScene={(path, title) => openTarget({ app: 'scene', path, title })} onAsk={(prompt) => {
          const ready = settings?.configured === true && coreStatus === 'ready' && !conversation.state.busy;
          if (!shows('agent')) { openRight(); setFocusToken((n) => n + 1); }
          if (!ready || !homes.page) { setDraft(prompt); return; }
          void conversation.send(prompt, [noteContext({ path: homes.page.path, title: homes.page.title, text: homes.text, folder: 'rooms' })]);
        }} />;
      case 'notebook':
        return <NotebookView notebooks={nbooks} onAsk={(prompt) => {
          const ready = settings?.configured === true && coreStatus === 'ready' && !conversation.state.busy;
          if (!shows('agent')) { openRight(); setFocusToken((n) => n + 1); }
          if (!ready || !nbooks.page) { setDraft(prompt); return; }
          void conversation.send(prompt, [noteContext({ path: nbooks.page.path, title: nbooks.page.title, text: notebookText(nbooks.text), folder: 'notebooks' })]);
        }} />;
      case 'passwords':
        return <PasswordsView pw={pw} />;
      case 'media':
        return <MediaView media={media} onAsk={(prompt, catalogue) => {
          const ready = settings?.configured === true && coreStatus === 'ready' && !conversation.state.busy;
          if (!shows('agent')) { openRight(); setFocusToken((n) => n + 1); }
          if (!ready) { setDraft(prompt); return; }
          const library = { kind: 'file' as const, title: 'Media library', source: 'media/library.json', text: JSON.stringify(media.library).slice(0, MAX_CONTEXT_ITEM_CHARS) };
          void conversation.send(prompt, [library, { kind: 'file', title: 'Media files', source: 'media/files', text: catalogue }]);
        }} />;
      case 'cards':
        return <CardsView decks={decks} onAsk={(prompt) => {
          const ready = settings?.configured === true && coreStatus === 'ready' && !conversation.state.busy;
          if (!shows('agent')) { openRight(); setFocusToken((n) => n + 1); }
          if (!ready || !decks.page) { setDraft(prompt); return; }
          void conversation.send(prompt, [noteContext({ path: decks.page.path, title: decks.page.title, text: decks.text, folder: 'cards' })]);
        }} />;
      case 'contacts':
        return <ContactsView c={contacts} onMeet={(who) => { openApp('calendar'); setMeetWith((m) => ({ who, n: m.n + 1 })); }} onEmail={(to) => { openApp('mail'); mail.compose(); mail.setEditing((e) => (e ? { ...e, to } : e)); }} onOpenMail={(id, subject) => openTarget({ app: 'mail', id }, subject)} onOpenEvent={(e) => openTarget({ app: 'calendar', date: e.start.slice(0, 10), event: e.id }, e.title)} />;
      case 'pdf':
        return <PdfView pdfs={pdfs} onAsk={(prompt, text) => {
          const ready = settings?.configured === true && coreStatus === 'ready' && !conversation.state.busy;
          // The chat opens beside the PDF, as for any app's ask (the right dock alone may hold no chat).
          if (!shows('agent')) { setChatOpen(true); setFocusToken((n) => n + 1); }
          if (!ready || !pdfs.page) { setDraft(prompt); return; }
          void conversation.send(prompt, [{ kind: 'file', title: pdfs.page.title, source: `pdf/${pdfs.page.path}`, text: text.slice(0, MAX_CONTEXT_ITEM_CHARS) }]);
        }} />;
      case 'type':
        return <TypeView faces={faces} onAsk={(prompt) => {
          const ready = settings?.configured === true && coreStatus === 'ready' && !conversation.state.busy;
          if (!shows('agent')) { openRight(); setFocusToken((n) => n + 1); }
          if (!ready || !faces.page) { setDraft(prompt); return; }
          void conversation.send(prompt, [noteContext({ path: faces.page.path, title: faces.page.title, text: faces.text, folder: 'type' })]);
        }} />;
      case 'forms':
        return <FormsView forms={formsList} onAsk={(prompt) => {
          const ready = settings?.configured === true && coreStatus === 'ready' && !conversation.state.busy;
          if (!shows('agent')) { openRight(); setFocusToken((n) => n + 1); }
          if (!ready || !formsList.page) { setDraft(prompt); return; }
          void conversation.send(prompt, [noteContext({ path: formsList.page.path, title: formsList.page.title, text: formsList.text, folder: 'forms' })]);
        }} />;
      case 'money':
        return <MoneyView books={books} onAsk={(prompt) => {
          const ready = settings?.configured === true && coreStatus === 'ready' && !conversation.state.busy;
          if (!shows('agent')) { openRight(); setFocusToken((n) => n + 1); }
          if (!ready || !books.page) { setDraft(prompt); return; }
          void conversation.send(prompt, [noteContext({ path: books.page.path, title: books.page.title, text: books.text, folder: 'money' })]);
        }} />;
      case 'motion':
        return <MotionView motion={motion} onAsk={(prompt) => {
          const ready = settings?.configured === true && coreStatus === 'ready' && !conversation.state.busy;
          // Mobius comes in front of the Inspector, which shares its dock.
          if (!shows('agent')) { openRight(); setFocusToken((n) => n + 1); }
          if (!ready || !motion.page) { setDraft(prompt); return; }
          void conversation.send(prompt, [noteContext({ path: motion.page.path, title: motion.page.title, text: motion.text, folder: 'motion' })]);
        }} />;
      case 'publish':
        return <PublishView publish={publish} onAsk={(prompt) => {
          const ready = settings?.configured === true && coreStatus === 'ready' && !conversation.state.busy;
          // Mobius comes in front of the Inspector, which shares its dock.
          if (!shows('agent')) { openRight(); setFocusToken((n) => n + 1); }
          if (!ready || !publish.page) { setDraft(prompt); return; }
          void conversation.send(prompt, [noteContext({ path: publish.page.path, title: publish.page.title, text: publish.text, folder: 'publish' })]);
        }} />;
      case 'board':
        return <CanvasBoard boards={boards} review={boards.page && liveMarks.boards.has(boards.page.path) ? { conversation: conversation.state.conversation } : null} onAsk={(prompt, send) => {
          const ready = settings?.configured === true && coreStatus === 'ready' && !conversation.state.busy;
          if (!shows('agent')) { openRight(); setFocusToken((n) => n + 1); }
          if (!send || !ready || !boards.page) { setDraft(prompt); return; }
          void conversation.send(prompt, [noteContext({ path: boards.page.path, title: boards.page.title, text: boards.text, folder: 'boards' })]);
        }} />;
      case 'code':
        return <CodeEditor code={code} busy={conversation.state.busy} onAsk={(prompt) => { if (!shows('agent')) setChatOpen(true); void conversation.send(prompt, surface.code ? [sheetItem(surface.code)] : []); }} onDraft={startWithMobius} listPanels={listFor('code')} background={{ rows: codeTaskRows, start: onStartTask, open: (p) => void code.openProject(p), ...(codeTaskWhy ? { why: codeTaskWhy } : {}) }} terminal={(t) => <TerminalPanel term={terminal} onAsk={askAboutTerminal} onFix={fixTerminal} {...t} />} review={code.open && code.project && liveMarks.code.has(`${code.project}/${code.open.path}`) ? { conversation: conversation.state.conversation, settled: !conversation.state.busy } : null} />;
      case 'mail':
        return <MailPage onOpen={openTarget} mail={mail} onDraftReply={onDraftReply} today={restOfToday(calendar.events.filter((e) => !calendar.hidden.has(e.calendar)), new Date())} onEvent={(e) => openTarget({ app: 'calendar', date: e.start.slice(0, 10), event: e.id })} />;
      case 'messages':
        return <MessagesPage messages={chat} listPanels={listFor('messages')} onAddAccount={() => openSettingsAt('messages')} />;
      case 'sheets':
        return <SheetGrid sheets={sheets} share={sheetShares} onAsk={() => { askHereNow.current(); }} review={sheets.data && liveMarks.sheets.has(sheets.data.workbook) ? { conversation: conversation.state.conversation } : null} working={conversation.state.busy} />;
      case 'calendar':
        return <CalendarPage onOpen={openTarget} calendar={calendar} newToken={eventToken} meetWith={meetWith} show={showEvent} me={myAddresses} onJoinCall={joinTeamCall} onMeeting={(event) => void recordMeeting(event)} review={liveMarks.calendars.size > 0 ? { conversation: conversation.state.conversation, calendars: [...liveMarks.calendars] } : null} working={conversation.state.busy} />; // Calendar app: what Mobius's last turn changed
      case 'agent':
        // Agents app (marked): while the sidebar is on Agents, the main area is the chosen agent's page.
        if (inAgents) {
          return (
            <AgentPage
              view={agentView ?? { kind: 'show', id: botOfConversation(conversation.id, botIds) }}
              bots={bots.bots}
              loading={!bots.loaded}
              conversations={conversation.list}
              onShow={setAgentView}
              onCreate={bots.create}
              onUpdate={bots.update}
              onNewSession={(id) => { conversation.newConversation(id); setAgentView(null); setSideMode('sessions'); }}
              onOpenSession={(id) => { conversation.select(id); setSideMode('sessions'); }}
              onOpenSafety={() => openSettingsAt('safety')}
              onOpenSchedules={() => openSettingsAt('schedules')}
            />
          );
        }
        if (inChanges) return <ReviewPage review={review} onOpenFile={openChangedFile} onOpenConversation={(id) => { conversation.select(id); setSideMode('sessions'); }} />;
        if (inActivity) return <ActivityPage feed={activityFeed} conversations={conversation.list} active={conversation.id} onOpenConversation={(id) => { conversation.select(id); setSideMode('sessions'); }} onOpenApp={openApp} onOpenSchedules={() => openSettingsAt('schedules')} />;
        return (
          <ChatPanel
            surface={surface}
            onOpenItem={openTarget}
            variant="full"
            {...(chatAgent ? { hint: `Message ${chatAgent}` } : spaceChat && spaceInfo ? { hint: `Message Mobius in ${spaceInfo.name}` } : {})}
            spaceRules={spaceChat && spaceInfo ? { name: spaceInfo.name, rules: spaceInfo.rules } : null}
            desk={(starters) => (
              <Desk
                starters={starters}
                // Tasks due are under Today, each with Done and Later, so In your apps does not say them again.
                rows={deskAppRows({ tabs: browser.tabs, mail: mail.messages, unread: mail.counts.all, dueToday: [], events: calendar.events, notes: notes.notebooks, docs: docs.notebooks, ...(cardsDue ? { cards: cardsDue } : {}) }, new Date())}
                today={restOfToday(calendar.events.filter((e) => !calendar.hidden.has(e.calendar)), new Date())}
                onOpenTarget={openTarget}
                changed={changed}
                activity={activity}
                progress={Object.fromEntries(Object.entries(taskProgress).filter(([id]) => id !== conversation.state.conversation).map(([id, p]) => [id, progressText(p)]))}
                conversations={conversation.list}
                onOpenApp={openApp}
                onOpenConversation={conversation.select}
                onOpenSchedules={() => openSettingsAt('schedules')}
                opened={recentItems(12)}
                onOpenRecent={launch.openRecent}
                suggested={{ count: mail.counts.suggested, onOpen: () => { openApp('mail'); mail.setView({ kind: 'drafts', only: 'mobius' }); } }}
                {...(!movedSeen && projects.list.length > 0 ? { moved: { spaces: projects.list.length, onShow: () => chooseSpace(projects.list[0]!.id), onDismiss: seeMoved } } : {})}
                {...(spaceInfo ? { space: {
                  info: spaceOnHome(spaceInfo, conversation.list, new Date()),
                  cards: <SpaceCards key={spaceInfo.id} project={spaceInfo} conversations={conversation.list}
                    onOpenThing={(id) => { const i = spaceInfo.items?.find((k) => k.id === id); if (i) goToWork(i); }}
                    onOpenMade={(path) => { const target = changeTarget(path); if (target) openTarget(target); }} />,
                  coming: comingUp(spaceInfo, tasks.all[spaceInfo.list ?? ''] ?? [], ahead.filter((e) => !calendar.hidden.has(e.calendar)), new Date()),
                  more: <SpaceOverview projects={projects} project={spaceInfo} conversations={conversation.list} incoming={wikiIncoming}
                    onForget={(id) => void conversation.remove(id)}
                    onOpenThread={(id) => { conversation.select(id); openApp('agent'); }}
                    onNewThread={threadIn}
                    onOpenMemory={(p) => { setWikiPlace({ kind: 'page' }); openApp('wiki'); void wiki.open(memoryPage(p), p.name); }}
                    onOpenLink={(url) => openTarget({ app: 'browser', url })} />,
                  tools: <SpaceTools key={spaceInfo.id} project={spaceInfo} onSettings={() => setSpaceSheet('settings')}
                    onOpenFiles={() => { files.setPlace({ kind: 'folder', path: `projects/${spaceInfo.name}` }); openApp('files'); }}
                    onOpenMemory={() => { setWikiPlace({ kind: 'page' }); openApp('wiki'); void wiki.open(memoryPage(spaceInfo), spaceInfo.name); }}
                    onOpenList={(list) => openTarget({ app: 'tasks', list })} />,
                  onLeave: () => chooseSpace(''),
                } } : {})}
                pinned={homeView && <PinnedView path={homeView} apps={viewApps} onOpen={openViewTarget} onOpenView={(path, title) => { openApp('views'); void views.open(path, title); }} />}
                inbox={{
                  items: inboxItems({ dueToday: smartView('today', tasks.all, new Date()), projects: projects.list, suggested: wikiIncoming.waiting, learned: learnedMemory, mail: mail.messages, events: ahead.filter((e) => !calendar.hidden.has(e.calendar)), me: myAddresses }, new Date()),
                  onOpen: (item) => {
                    if (item.target) openTarget(item.target);
                    // An update due: its Tasks list, where Details posts one; a space without a list shows its Home.
                    else if (item.project) { const p = projects.list.find((x) => x.id === item.project); if (p?.list) openTarget({ app: 'tasks', list: p.list }); else if (p) chooseSpace(p.id); }
                    else if (item.kind === 'suggested') { setWikiPlace({ kind: 'shared' }); openApp('wiki'); }
                    else if (item.kind === 'learned') openRemembered();
                  },
                  onDone: async (item) => (item.task ? tasks.complete(item.task.list, item.task.task) : true),
                }}
                background={{
                  items: handoffs.done,
                  by: (run) => { const on = botOfConversation(run.conversation, botIds); return on === MAIN_BOT_ID ? undefined : bots.bots.find((b) => b.id === on)?.name; },
                  onOpen: (run) => {
                    // An Ability's run opened in its chat: the new Ability waits there for Keep, and its row is gone, so the
                    // job it came from counts as saved; otherwise that job's row would offer Save again meanwhile.
                    if (run.item?.startsWith(ABILITY_ITEM) && !run.failed && !run.stopped) markSaved(run.item.slice(ABILITY_ITEM.length));
                    // A code task's row stays: its review (Commit, Open a PR, Fix CI) goes on from there.
                    if (!codeTaskOf(run.item)) handoffs.drop(run.conversation);
                    conversation.select(run.conversation); openRight(); setFocusToken((n) => n + 1);
                  },
                  // Keeping an Ability's run is what saves its job: from then on, that job offers it no more.
                  onKeep: (run) => { if (run.item?.startsWith(ABILITY_ITEM)) markSaved(run.item.slice(ABILITY_ITEM.length)); handoffs.keep(run); },
                  // Save as Ability: Mobius writes it from the job's own steps, in a chat of its own; the new Ability
                  // lands in the Inbox to Keep, like any change.
                  onSaveAbility: (run) => void (async () => {
                    // Held before anything is awaited, so a second press starts nothing; once its run is listed, that
                    // run hides the offer until it fails, is stopped, or is kept.
                    const listed = readRuns().some((x) => x.item === `${ABILITY_ITEM}${run.conversation}` && !x.stopped && conversation.list.find((c) => c.id === x.conversation)?.activity !== 'failed');
                    if (savingAbility.current.has(run.conversation) || listed) return;
                    savingAbility.current.add(run.conversation);
                    try {
                      const job = jobSteps(await window.mobius.agent.history(run.conversation).catch(() => []));
                      const result = await conversation.assign(abilityAsk(run.ask, job), [], 'skills', { tools: ['skills', 'files'] });
                      if ('error' in result) { setToast(`Mobius could not save it: ${result.error}`); return; }
                      handoffs.start(result.id, `Ability from ${run.ask}`, undefined, undefined, `${ABILITY_ITEM}${run.conversation}`);
                      setToast('Mobius is writing it as an Ability. It will be on Home to keep.');
                    } finally { savingAbility.current.delete(run.conversation); }
                  })(),
                  onDone: (run) => handoffs.drop(run.conversation),
                  review: codeReview,
                }}
                // First run: once a model answers, mail and calendar are what make its answers about the person's own day.
                {...(settings?.configured && (mail.accounts.length === 0 || calendar.accounts.length === 0) ? { connect: { mail: mail.accounts.length === 0, calendar: calendar.accounts.length === 0, onMail: () => openSettingsAt('mail'), onCalendar: () => openSettingsAt('calendar') } } : {})}
              />
            )}
            state={conversation.state}
            settings={settings}
            coreReady={coreStatus === 'ready'}
            onSend={sendAsked}
            onDrive={driveTasks}
            onStop={conversation.stop}
            onTakeOver={conversation.takeOver}
            onSteer={conversation.steer}
            appCard={<>{pieceCards}{app === 'sheets' && <SheetsGlance />}{app === 'tasks' && <TasksGlance tasks={tasks} />}{app === 'calendar' && <CalendarGlance calendar={calendar} />}{app === 'code' && <CodeGlance tests={code.tests} onDebug={debugTest} />}{inMail ? <MailActions open={mail.open} unread={mail.messages.filter((m) => !m.seen).length} onTriage={triageMail} onChanged={() => void mail.refresh()} /> : <SideThreads projects={projects} conversation={conversation.state.conversation} bots={bots.bots} onOpen={(id) => { conversation.select(id); openApp('agent'); }} />}</>}
            onOpenMail={(id) => { openApp('mail'); void mail.read(id); }}
            onHandBack={handBack}
            onAnswer={conversation.answer}
            onReply={conversation.reply}
            onSaveSettings={saveSettings}
            onSetup={() => setSetup('open')}
            focusToken={focusToken}
            talkToken={talkToken}
            incoming={incoming}
            onShowTab={(tab) => { openApp('browser'); window.mobius.browser.activate(tab); }}
            conversations={conversation.list}
            activeConversation={conversation.id}
            onNewConversation={() => conversation.newConversation()}
            onSelectConversation={conversation.select}
            onOpenSettings={(section) => (section ? openSettingsAt(section) : openSettings())}
            onOpenAbilities={() => { closeSettings(); openApp('skills'); }}
            onRetry={conversation.retry}
            onEdit={conversation.edit}
            onDetails={conversation.toolDetails}
            effort={preferences.value.reasoningEffort}
            onEffort={(reasoningEffort) => void preferences.set({ reasoningEffort })}
            onModelChanged={() => void reloadSettings()}
          />
        );
      default:
        return null;
    }
  };

  // What the agent's message box suggests asking about where the person is ("Ask about your mail"). With nothing
  // particular to point at, it keeps its own "Message Mobius".
  const asked = settingsOpen ? 'Ask about settings' : askAbout(app, !!surface.note || (inBrowser && surface.hasPage) || (inSheets && !!sheets.data) || (inPhoto && !!photos.open) || (inVideo && !!video.project) || (inCode && !!code.open));
  // In one of the person's own agents' chats, the box names that agent instead ("Message Handy").
  const chatBot = botOfConversation(conversation.id, botIds);
  const chatAgent = chatBot === MAIN_BOT_ID ? undefined : bots.bots.find((b) => b.id === chatBot)?.name;
  const askHint = chatAgent ? `Message ${chatAgent}` : asked === 'Ask Mobius' ? undefined : asked;
  // The agent's panel: beside the page, or in the sidebar.
  const chatPanel = (pinned: React.ReactNode) => (
          <ChatPanel
              onLive={setLiveOn}
              floatLive
              liveBar={rightOpen ? null : { onShow: () => { openRight(); setFocusToken((n) => n + 1); } }}
              takeFocus={!(rightFloating && peeked)}
              surface={surface}
              take={taking}
              onOpenItem={openTarget}
            state={conversation.state}
            settings={settings}
            coreReady={coreStatus === 'ready'}
            onSend={sendAsked}
            onDrive={driveTasks}
            onStop={conversation.stop}
            onTakeOver={conversation.takeOver}
            onSteer={conversation.steer}
            appCard={<>{pieceCards}{app === 'sheets' && <SheetsGlance />}{app === 'tasks' && <TasksGlance tasks={tasks} />}{app === 'calendar' && <CalendarGlance calendar={calendar} />}{app === 'code' && <CodeGlance tests={code.tests} onDebug={debugTest} />}{inMail ? <MailActions open={mail.open} unread={mail.messages.filter((m) => !m.seen).length} onTriage={triageMail} onChanged={() => void mail.refresh()} /> : <SideThreads projects={projects} conversation={conversation.state.conversation} bots={bots.bots} onOpen={(id) => { conversation.select(id); openApp('agent'); }} />}</>}
            onOpenMail={(id) => { openApp('mail'); void mail.read(id); }}
            onHandBack={handBack}
            onAnswer={conversation.answer}
              onReply={conversation.reply}
            onSaveSettings={saveSettings}
            onSetup={() => setSetup('open')}
            focusToken={focusToken}
            talkToken={talkToken}
            incoming={incoming}
            onShowTab={(tab) => { openApp('browser'); window.mobius.browser.activate(tab); }}
            conversations={conversation.list}
            activeConversation={conversation.id}
            onNewConversation={() => conversation.newConversation()}
            onSelectConversation={conversation.select}
            onOpenSettings={(section) => (section ? openSettingsAt(section) : openSettings())}
            onOpenAbilities={() => { closeSettings(); openApp('skills'); }}
            onRetry={conversation.retry}
            onEdit={conversation.edit}
            onDetails={conversation.toolDetails}
              effort={preferences.value.reasoningEffort}
              onEffort={(reasoningEffort) => void preferences.set({ reasoningEffort })}
              onModelChanged={() => void reloadSettings()}
            pin={pinned}
            place={settingsOpen ? 'Settings' : appName(app)}
            onPlace={openHub}
            menuItems={rightOpen ? [{ label: rightFloating ? 'Dock Mobius' : 'Float Mobius', onSelect: () => void appearance.set({ rightSidebar: rightFloating ? 'attached' : 'floating' }) }] : undefined}
            onHide={hideRight}
            {...(window.mobius.mini ? { onPopOut: toggleMini } : {})}
            onOpenVoice={(at) => (at === 'listening' ? openListening() : openSettingsAt('voice'))}
            // In a space, a chat not begun yet says where it will be kept, after what it suggests asking about.
            {...(spaceChat && spaceInfo ? { hint: askHint ? `${askHint}, in ${spaceInfo.name}` : `Message Mobius in ${spaceInfo.name}` } : askHint ? { hint: askHint } : {})}
            spaceRules={spaceChat && spaceInfo ? { name: spaceInfo.name, rules: spaceInfo.rules } : null}
          />
  );
  // The browser's own controls: back, forward, reload and the address, in the toolbar's middle (five zones).
  const browserChrome = (
    <BrowserChrome
      {...(onOneBar ? { one: { app, onFind: openFind, tabs: browser.tabs, split: browser.split ?? null } } : {})}
      active={active}
      saved={saved}
      selectionMenu={selectionMenu}
      setSelectionMenu={setSelectionMenu}
      selectionReady={cover !== null}
      onSelection={(action) => void webSelection(action)}
      clipTo={clipTarget?.title ?? 'Clippings'}
      clipPages={clipPages}
      onClipTo={clipToPage}
      address={address}
      draft={draft}
      setDraft={setDraft}
      notice={notice}
      setNotice={setNotice}
      onSubmit={submit}
      onSuggesting={setAddressSuggesting}
      findOpen={findOpen}
      finding={finding}
      onCloseFind={() => setFindOpen(false)}
      reading={inReader}
      shownUrl={inReader && reading.page ? parseArticle(reading.text).url : null}
      onRead={() => { if (inReader) { openApp('browser'); return; } if (!active) return; void saveToReader(reading, active.url).then((done) => { if (!done.ok) { setToast(done.message); return; } openApp('reader'); void reading.open(done.path, active.title); }); }}
    />
  );
  // Mobius, the one panel the shell owns: in the View menu (or the Panels button on macOS).
  const shellPanels: ShellPanel[] = hasRight ? [{ name: 'Mobius', shown: chatOpen, toggle: () => setChatOpen((open) => !open) }] : [];
  // Try another, from any review bar: Mobius is told its change was put back and asked to do it differently.
  const tryAnother = settings?.configured && !conversation.state.busy
    ? () => { if (!shows('agent')) setChatOpen(true); void conversation.send(TRY_ANOTHER_ASK, []); }
    : null;

  // A fact Mobius took from something the person wrote ("Notes · <title>", "Docs · <title>", "Knowledge · <title>",
  // "Slides · <title>", "Tasks · <list>") opens it from its card. A note's lines are tinted for a moment when it shows.
  const claimSource = (source: string, words: string) => {
    const note = noteForSource(source, notes.notebooks);
    if (note) return { label: 'Open note', open: () => { citeWhenOpen(note.page.path, words); openTarget({ app: 'notes', path: note.page.path, title: note.page.title }); } };
    const doc = pageForSource(source, 'Docs', docs.notebooks);
    if (doc) return { label: 'Open document', open: () => openTarget({ app: 'docs', path: doc.page.path, title: doc.page.title }) };
    const deck = pageForSource(source, 'Slides', slides.notebooks);
    if (deck) return { label: 'Open deck', open: () => openTarget({ app: 'slides', path: deck.page.path, title: deck.page.title }) };
    const page = pageForSource(source, 'Knowledge', wiki.notebooks);
    if (page) return { label: 'Open page', open: () => { closeSettings(); setWikiPlace({ kind: 'page' }); openApp('wiki'); void wiki.open(page.page.path, page.page.title); } };
    const list = listForSource(source, tasks.lists.map((l) => l.name));
    if (list) return { label: 'Open list', open: () => openTarget({ app: 'tasks', list }) };
    return null;
  };

  return (
    <TryAnotherContext.Provider value={tryAnother}>
    <ClaimSources.Provider value={claimSource}>
    <AppFrame
      openRight={openRight}
      mobiusAsked={`${focusToken}:${incoming?.token ?? 0}:${lastWaiting.current}`}
      data={{ 'data-keys-ready': keysReady || undefined, 'data-platform': window.mobius.platform, 'data-app': app === 'reader' ? app : homeApp(app), 'data-density': COMPACT_APPS.has(app) && !settingsOpen ? 'compact' : undefined, 'data-settings': settingsOpen || undefined, 'data-chat': rightOpen ? 'open' : 'closed' }}
      toolbar={{
        app: settingsOpen ? 'settings' : app,
        appControls: !settingsOpen,
        // Settings has no tools of its own: the title row only, with the Mobius button in it.
        plain: settingsOpen,
        // The one-row bar: the app's own tools, Ask, and the shell's tools for Ctrl+K.
        ...(onOneBar ? {
          one: {
            ask: hasRight ? <AskBox name={inDocs && docs.page ? liveTitle(docs.text, docs.page.title || appName('docs')) : inMail && mail.open ? mail.open.subject || 'this message' : place || appName(app)} items={conversation.state.items} busy={conversation.state.busy && !liveOn} activity={activity} offers={askOffers} onAsk={askFromBox} onStop={conversation.stop} onResume={() => handBack()}
              panelOpen={rightOpen} onPanel={(on) => { if (on) { openRight(); setFocusToken((n) => n + 1); } else hideRight(); }}
              ready={settings?.configured === true && coreStatus === 'ready'}
              setUp={settings?.configured === true ? 'Mobius is starting…' : <>Mobius has no model yet. <button type="button" className="link-btn" onClick={openSettings}>Choose one</button></>} /> : undefined,
            // The app's own menu is under what is open's name; Ctrl+K finds these too (useOneBarCommands).
            name: homeMenu && !settingsOpen ? moreEntries(homeMenu.items) : [],
            more: [...['view', 'window'].flatMap((id) => { const m = menus.find((x) => x.id === id); return m ? [{ label: m.label, entries: moreEntries(m.items) }] : []; }), ...(projects.available ? [{ label: 'Spaces', entries: [{ label: 'New Space…', run: () => setSpaceSheet('new') }] }] : [])],
            panels: shellPanels,
          },
        } : {}),
        altKeys: window.mobius.platform !== 'darwin',
        // File, in the title row (macOS: in the system menu bar with the rest).
        ...(nativeMenus ? {} : { file: <MenuBar menus={[fileMenu]} compact={false} onOpenChange={setMenuOpen} /> }),
        // Mobius at work somewhere other than what is open: a line at the title row's end that goes there.
        working: workingElsewhere && activity ? (
          <button type="button" className="mobius-working" data-needs-you={activity.needsYou || undefined} onClick={() => openApp(workingElsewhere)} title={`Go to ${appName(workingElsewhere)}, where Mobius is working`}>
            <span className="mobius-ring" aria-hidden="true" />
            <span>Mobius · {activity.needsYou ? `needs you in ${appName(workingElsewhere)}` : `${activity.label.charAt(0).toLowerCase()}${activity.label.slice(1)} in ${appName(workingElsewhere)}`}</span>
          </button>
        ) : undefined,
        work: {
          tabs: work.tabs.map((t) => ({ id: t.id, label: t.label || appName(t.app as AppId), app: appName(homeApp(t.app as AppId)), ...(t.pinned ? { pinned: true } : {}), ...(t.passing && workPreviewApps.has(t.app) ? { preview: true } : {}), ...(workProjectOf(t, workProjects) ? { group: workProjectOf(t, workProjects)! } : {}), ...(workListed.has(t.id) ? {} : { apart: true }), ...(workMarks.get(t.id) ? { mark: workMarks.get(t.id)!.mark, mobius: workMarks.get(t.id)!.own } : {}), tile: <svg className="work-tab-icon" viewBox="0 0 20 20" aria-hidden="true" data-app={homeApp(t.app as AppId)}>{APP_ICONS[homeApp(t.app as AppId)]}</svg>, icon: pageIcons.get(workPageOf(t) ?? '') ? <img className="work-tab-icon work-tab-favicon" src={pageIcons.get(workPageOf(t) ?? '')!} alt="" /> : <svg className="work-tab-icon" viewBox="0 0 20 20" aria-hidden="true" data-app={t.app}>{APP_ICONS[t.app as AppId]}</svg> })),
          active: work.active ?? '',
          choose: chooseWork,
          close: closeWork,
          // + is a new tab at Home: what was open lately, what waits, Mobius to ask, and an address to go to.
          add: () => homeTab.current(),
          move: (id, to) => setWork((w) => workMoved(w, id, to)),
          closeBut: closeWorkBut,
          pin: (id, on) => {
            setWork((w) => workPinned(w, id, on));
            // A page's pin is the Browser's too, so its own list and the open work never disagree.
            const tab = work.tabs.find((t) => t.id === id);
            const page = tab ? workPageOf(tab) : null;
            if (page !== null) window.mobius.browser.pin?.(page, on);
          },
          ...(projects.available ? { newSpace: () => setSpaceSheet('new'), spaceSettings: () => setSpaceSheet('settings'), setSpace: chooseSpace } : {}),
          manageProfiles: () => openSettingsAt('profiles'),
          ...(workProjects.length > 0 ? { groups: workProjects, setGroup: setWorkGroup, space, setSpace: chooseSpace, kept: spaceKept.map((i) => ({ id: i.id, label: i.label, app: appName(i.app as AppId), icon: <svg className="work-tab-icon" viewBox="0 0 20 20" aria-hidden="true" data-app={i.app}>{APP_ICONS[i.app as AppId]}</svg> })), openKept: (id: string) => { const i = spaceKept.find((k) => k.id === id); if (i) goToWork(i); }, removeKept: (id: string) => { if (spaceNow) void projects.removeItem(spaceNow.id, id); } } : {}),
          ...(closedWork.length > 0 ? { reopen: () => { reopenWork(); } } : {}),
          ...(window.mobius.windows ? { openInWindow: workInWindow } : {}),
          ...(WORK_WINDOW && window.mobius.windows?.back ? { toMain: workToMain } : {}),
          // With the open work at the left the Browser's own tab strip is hidden, so its "usual browser" item is here too.
          ...(window.mobius.browser.openElsewhere ? {
            elsewhere: (id: string) => { const t = work.tabs.find((x) => x.id === id); const page = t ? workPageOf(t) : null; return !!page && /^https?:/i.test(browser.tabs.find((b) => b.id === page)?.url ?? ''); },
            openElsewhere: (id: string) => { const t = work.tabs.find((x) => x.id === id); const page = t ? workPageOf(t) : null; if (page) void window.mobius.browser.openElsewhere?.(page).then((r) => { if (!r.ok) setNotice(r.message ?? 'Your usual browser did not open.'); }); },
          } : {}),
          ...((app === 'docs' || app === 'notes' || app === 'sheets') && !settingsOpen && tucked(app) ? { list: { label: app === 'docs' ? 'All documents' : app === 'notes' ? 'All notes' : 'All workbooks', show: () => setListAsked((n) => n + 1) } } : {}),
          ...(keysReady && bindings.closeTab ? { closeKeys: describeCombo(bindings.closeTab, window.mobius.platform) } : {}),
        },
        lead: <>
          {/* The Go button (docs/design/panel-layouts.md): where you are, and the way to anywhere else (the launcher). */}
          <GoButton app={settingsOpen ? 'settings' : homeApp(app)} {...(!settingsOpen && app === 'agent' ? { name: inAgents ? 'Agents' : 'Home' } : {})} waiting={waitingTotal} {...(keysReady && bindings.launcher ? { keys: describeCombo(bindings.launcher, window.mobius.platform) } : {})} open={launcherOpen} onOpen={openLauncher} {...(onOneBar ? { menu: [...moreEntries(fileMenu.items), ...menus.filter((m) => m.id === 'view' || m.id === 'window').flatMap((m) => moreEntries(m.items).map((e, i) => ({ ...e, ...(i === 0 ? { separated: true } : {}) })))] } : {})} />
        </>,
        // The open document's name, or the app's when nothing is open, so the title bar is never blank: the Go button shows
        // only the app's icon (Andrew, 21 November 2026), so the title names Home, Messages and Research too.
        // Files inside a nested folder: the path as a breadcrumb, each part opening its folder.
        title: inFiles && !settingsOpen && !onOneBar ? <FilesCrumbs files={files} /> : settingsOpen ? place : onOneBar && inDocs && docs.page ? liveTitle(docs.text, docs.page.title || appName('docs')) : onOneBar && inNotes && notes.page ? liveTitle(notes.text, notes.page.title || appName('notes')) : onOneBar && inCode && code.open ? code.open.path.split('/').pop()! : place || (app === 'agent' ? (inAgents ? 'Agents' : 'Home') : appName(app)),
        // Settings (marked, panel look): "Settings", then the section in grey.
        sub: settingsOpen ? (settingsTitle !== 'Settings' ? settingsTitle : undefined) : inAgents ? (shownAgent ? agentWhen(shownAgent, agentSchedulesList) : undefined)
          : inActivity ? activitySub(activityFeed, conversation.list) // Activity: what happened today, what waits
          // Home: when the open conversation was last active; the model lives in the composer.
          : inAgent ? (!settings?.configured ? 'No model connected' : ((c) => (c ? agoLabel(c.updated_ms, new Date()) : undefined))(conversation.list.find((c) => c.id === conversation.id)))
          // Code: the open file is the title, so its project and branch stand under it.
          : onOneBar && inCode && code.project ? [code.open ? code.project : '', code.git.repo ? code.git.branch || 'no branch' : ''].filter(Boolean).join(' · ') || undefined
          : inNotes && notes.page ? <>{notes.page.path.split('/')[0]} · <span className="note-status" role="status" data-status={notes.status}>{notes.message || statusText(notes.status)}</span></>
          // Docs (marked, Docs' own line): the document's folder and whether it is saved, as Notes has it.
          : onOneBar && inDocs && docs.page ? <span className="note-status" role="status" data-status={docs.status}>{statusText(docs.status)}</span>
          : inDocs && docs.page ? <>{liveTitle(docs.text, docs.page.title || appName(app))} · <span className="note-status" role="status" data-status={docs.status}>{statusText(docs.status)}</span></>
          // A page that could not be opened (moved or deleted elsewhere) says so, with nothing else open in its place.
          : (inNotes || inDocs) && !(inNotes ? notes : docs).page && (inNotes ? notes : docs).message ? <span className="note-status" role="status" data-status="error">{(inNotes ? notes : docs).message}</span>
          : inWiki && wikiPlace.kind === 'page' && wiki.page ? `${wiki.page.path.split('/')[0]} · Knowledge`
          : filed[app]?.page && homeApp(app) !== app ? `${filed[app]!.page!.path.split('/')[0]} · ${inCards && cardsDue?.of.get(decks.page?.path ?? '') ? `${cardsDue.of.get(decks.page!.path)} to study` : KIND_NAME[app] ?? appName(app)}` // Folded into another app: its folder and what it is
          : inReader && reading.page ? readerSub(reading.text) // Reader: the site the article came from
          : inMail ? (mail.accounts.length === 0 ? 'No account yet' : mail.counts.all === 0 ? 'Nothing unread' : `${mail.counts.all} unread`)
          : inMessages && !chatSpaceSetup && chat.account && chat.channel ? `${chat.account.name} · ${chat.teams.has(chat.account.id) ? 'Team' : SERVICE_NAMES[chat.account.service]}` // Messages: the account it is in (a team's own chat: Team)
          : inSheets && sheets.data ? sheets.data.sheet
          // Calendar: the week number in Week view (short, so it fits beside the controls), otherwise what today holds.
          : inCalendar ? calendarRange(calendar.mode, calendar.anchor)
          // Tasks: what is left to do, or in Completed, how many are done.
          : inTasks ? (tasks.view.kind === 'list' ? tasks.view.name : smartName(tasks.view.id)) // Tasks: the open list
          : inFiles ? filesSub(files) // Files: how many items
          : inSkills ? <AbilitiesSub place={extPlace} skills={skills} /> // Abilities (marked)
          : inStudio && songs.page ? <StudioSub songs={songs} /> // Music (marked, Music's own): the song's key and whether it is saved
          : inDatabase ? databaseSub(databases) // Database: the table's database and columns
          : inBrowser && active && /^https?:/.test(active.url) ? hostOf(active.url) // Browser (marked): the page's site, grey after its title
          : undefined,
        middle: <>
        </>,
        suggestion: barOffer ? {
          label: barOffer.label,
          take: () => { setTaking((t) => ({ label: barOffer.label, n: (t?.n ?? 0) + 1 })); openRight(); },
          dismiss: () => setNotNow(`${barOffer.here}:${barOffer.label}`),
        } : null,
        // Words and icons never share a capsule: the update notice stands on its own, before the icons.
        status: <><span className="core-status" role="status" data-state={coreStatus}>{CORE_LABEL[coreStatus]}</span><div className="strip-texts"><UpdateNotice /></div></>,
        // The View tab: the panels, Zoom, Window and the previews (the shell adds the Bar group).
        view: (panels) => <ViewTools panels={panels} shell={shellPanels} c={menuContext} onOpenChange={setMenuOpen} />,
        // The Home tab's end: the app's own menu, with its own commands (AppMenu), until the app has tabs of its own.
        home: (own) => {
          const home = withAppMenu(homeMenu ? [homeMenu] : [], own);
          // A ⋯ after the tools (not the app's name, which reads as a title): the app's own commands.
          return home.length ? <MenuBar menus={home} compact label="App menu" button={home.length === 1 ? { name: home[0]!.label, title: `${home[0]!.label} commands` } : undefined} onOpenChange={setMenuOpen} /> : null;
        },
        edit: (command) => menuContext.do.edit(command),
        // The Browser's Back and Forward stand there; Home has nothing to take back.
        history: !inBrowser && !(onOneBar && (settingsOpen || NO_UNDO_APPS.has(app))),
        trail: (appMenu) => { sheetOwn.current = appMenu; return <>
          <CommentButton on={commenting} count={openComments.length} suggestions={openSuggestions} onToggle={() => setCommenting((on) => !on)} />
          {/* Agents app (marked): Run now, the one filled button, before the More menu. */}
          {shownAgent && agentView?.kind !== 'new' && !(agentView?.kind === 'show' && agentView.editing) && (shownAgent.id === MAIN_BOT_ID
            ? <button type="button" className="btn primary agent-run" onClick={() => { conversation.startFresh(MAIN_BOT_ID); setAgentView(null); setSideMode('sessions'); }}>New session</button>
            : <button type="button" className="btn primary agent-run" onClick={() => { setAgentRun({ bot: shownAgent.id, text: shownAgent.instructions.trim() || shownAgent.name }); conversation.startFresh(shownAgent.id); setAgentView(null); setSideMode('sessions'); }}>Run now</button>)}
          {/* The ⋯: only the tools that did not fit. */}
          {appMenu && <MenuBar menus={[{ id: 'more', label: 'More', items: entryItems(appMenu.entries, 'more') }]} compact label="More" onOpenChange={setMenuOpen} />}
          {/* Mobius at work with its panel closed: what it is doing, with Stop; a press shows it. */}
          {hasRight && !rightOpen && !liveOn && activity && <WorkingPill activity={bringing ? { ...activity, label: bringing } : activity} onOpen={() => { openRight(); setFocusToken((n) => n + 1); }} onStop={conversation.stop} onPause={conversation.takeOver} onResume={() => handBack()} />}
          {hasRight && <MobiusButton open={rightOpen} toggle={toggleMobius} />}
        </>; },
      }}
    >
      <div className="body" style={layout}>
        {/* An app's own controls go in the toolbar's middle from wherever the app is drawn (ui/AppFrame). */}
        {onOneBar && (settingsOpen || !inAgent) && <OneBarTools app={settingsOpen ? 'settings' : app} bare />}
        {/* Comments pinned on cells, slides and boards start from the bar's end, as a document's do. */}
        {onOneBar && !settingsOpen && ((inSheets && sheets.data) || (inSlides && slides.page) || (inCanvas && boards.page)) && <OneBarEnd><OneTool tool={{ label: 'Comments', title: 'Comments: click where one goes (C)', icon: BAR_ICONS.comment, pressed: commenting, count: openComments.length, run: () => setCommenting((on) => !on) }} /></OneBarEnd>}
        {onOneBar && inAgent && !settingsOpen && <HomeBar onNew={() => homeTab.current()} {...(spaceInfo && !inAgents && !inActivity && !inChanges ? { space: { name: spaceInfo.name, onThread: () => threadIn(spaceInfo.id) } } : {})} {...(inActivity && activityFeed.place !== 'needs' ? { who: activityFeed.who, onWho: activityFeed.setWho } : {})} />}
        {(inBrowser || inReader) && !settingsOpen && <Boundary name="The Browser's tools" resetKey={`${app}:${active?.id ?? ''}`}>{browserChrome}</Boundary>}
        <main className="stage" tabIndex={-1} data-split={split || undefined} data-mobius-here={mobiusHere} data-edge-right={(hasRight && rightFloating && !chatOpen) || undefined} style={split ? ({ '--split': `${(splitDrag ?? share) * 100}%` } as React.CSSProperties) : undefined}>
          {/* Settings' sections are its own left panel, as an app's list is. */}
          {settingsOpen && (
            <div className="settings-frame">
            <AppBoundary name="Settings" onHome={() => { closeSettings(); openApp('agent'); }}>
            <PanelLayout app="settings" panels={settingsPanels}>
            <SettingsPage
              {...(settingHit ? { initial: settingHit.section, initialSubpage: settingHit.subpage, initialRow: settingHit.row, ...(settingHit.detail ? { initialDetail: settingHit.detail } : {}), initialKey: settingHit.n } : settingsSection === 'layout' ? { initial: 'appearance' as const, initialSubpage: 'layout' } : settingsSection === 'voice' ? { initial: 'voice' as const, initialSubpage: 'speaking' } : settingsSection === 'profiles' ? { initial: 'advanced' as const, initialSubpage: 'profiles' } : settingsSection ? { initial: settingsSection } : {})}
              onClose={() => { setSettingsSection(undefined); setSettingHit(null); closeSettings(); }}
              onOpenApp={(id) => { setSettingsSection(undefined); closeSettings(); openApp(id); }}
              asking={conversation.state.items}
              onAnswer={(id, approve) => void conversation.answer(id, approve, 'once')}
              sidebar={settingsSlot}
              onTitle={setSettingsTitle}
              settings={settings}
              onSaveSettings={saveSettings}
              appearance={appearance.value}
              onAppearance={appearance.set}
              preferences={preferences.value}
              onPreferences={preferences.set}
              conversations={conversation.list}
              activeConversation={conversation.id}
              onOpenConversation={(id) => { conversation.select(id); setChatOpen(true); closeSettings(); }}
              onDeleteConversation={conversation.remove}
              onRefreshConversations={conversation.refresh}
              coreStatus={coreStatus}
              ownsNav
            />
            </PanelLayout>
            </AppBoundary>
            </div>
          )}
          {(split ? ([0, 1] as const) : ([focused] as const)).map((index, at) => {
            const id = split ? (panes[index] ?? app) : app;
            const pane = (
              <Pane key={`pane-${at}`} index={index} app={id} split={split} focused={focused === index}
                onFocus={() => { if (split && focused !== index) setFocused(index); }}
                onChoose={(next) => choosePane(index, next)} onSwap={swapPanes} onClose={() => closePane(index)}>
                {/* The apps show the current conversation's changes as they land; their Keep waits for its turn to end. */}
                <PanelsListed on={!split || focused === index}>
                  {/* Pieces sit at the window's right: in split view, in the right pane only, so each shows once. */}
                  <ShellPanelsContext.Provider value={!split || index === 1 ? shownPieces : NO_PANELS}>
                    <TurnRunningContext.Provider value={conversation.state.busy}><AppBoundary name={id === 'agent' ? 'Home' : appName(id)} app={id} resetKey={`${id}:${work.active ?? ''}`} {...(id === 'agent' ? {} : { onHome: () => openApp('agent') })}>{withOwnList(id, paneContent(id))}</AppBoundary></TurnRunningContext.Provider>
                  </ShellPanelsContext.Provider>
                </PanelsListed>
              </Pane>
            );
            return at === 1
              ? [<SplitDivider key="divider" share={splitDrag ?? share} onDrag={setSplitDrag} onCommit={(next) => { setShare(next); saveShare(next); }} />, pane]
              : [pane];
          })}
          {toast && <div className="toast" role="status">{toast}</div>}
          <Peek onEmail={composeTo} onMeet={(who) => { closeSettings(); openApp('calendar'); setMeetWith((m) => ({ who, n: m.n + 1 })); }} />
          {settingsChanged && <UndoToast text={changedWords(settingsChanged)} onUndo={() => { const was = settingsChanged; setSettingsChanged(null); void putBack(was); }} onDismiss={() => setSettingsChanged(null)} />}
          {askHere && <AskHere picked={askHere.picked} here={hereOf(surface)} app={app} chat={askHere.chat} onClose={() => closeAskHere()}
            {...(!askHere.picked.cells && askHere.range && askHere.back instanceof HTMLElement && askHere.back.isContentEditable ? { onReplace: (text: string) => closeAskHere(text) } : {})}
            onContinue={(id) => { setAskHere(null); conversation.select(id); openRight(); setFocusToken((n) => n + 1); }} />}
          {/* An alert, unless the meeting's own nudge is already saying it is starting. */}
          {reminding && !alerting && <UndoToast text={`${reminderSaid(reminding).title}, due now`} undoLabel="Open" onUndo={() => { const r = reminding; setReminding(null); closeSettings(); openApp('tasks'); tasks.setView({ kind: 'list', name: r.list }); tasks.pick({ list: r.list, text: r.task.text }); }} onDismiss={() => setReminding(null)} />}
          {alerting && !(starting && meetingKey(starting) === meetingKey(alerting.event)) && <UndoToast text={alerting.said} undoLabel="Open" onUndo={() => { const day = new Date(`${alerting.event.start.slice(0, 10)}T12:00:00`); setAlerting(null); closeSettings(); openApp('calendar'); if (!Number.isNaN(day.getTime())) calendar.setAnchor(day); }} onDismiss={() => setAlerting(null)} />}
          <DiscardWhy />
          {starting && <UndoToast text={`${starting.title.trim() || 'A meeting'} is starting`} undoLabel="Record" onUndo={() => { const event = starting; setStarting(null); void recordMeeting(event); }} onDismiss={() => setStarting(null)} />}
        </main>
        {/* The inspector: the open app's own panels (PanelTab), between the content and Mobius. */}
        <InspectorDock />
        {/* Kept out of sight while Mobius Live is on with the panel closed: it is the one listening and speaking. */}
        {(rightOpen || liveOn) && (
          <div ref={rightDock} className="dock right" data-floating={rightFloating || undefined} hidden={!rightOpen || undefined}>
            {/* The Mobius panel is just Mobius: never a tab, never sharing its dock. */}
            <AppBoundary name="Mobius" resetKey={conversation.id}>{chatPanel(null)}</AppBoundary>
            {resizer('right', 'Resize Mobius')}
          </div>
        )}
        {learnOpen && (
          <div className="dock right" data-learn>
            <Boundary name="Guide" onFailed={closeLearn}><LearnPanel lessons={LESSONS} app={app} onClose={closeLearn} onOpenApp={(id) => { closeSettings(); openApp(id); }} onOpenSetting={openSettingHit} onSetUp={() => { closeLearn(); setSetup('open'); }} /></Boundary>
            {resizer('right', 'Resize Guide')}
          </div>
        )}
        {hasRight && rightFloating && !chatOpen && <div className="hotzone right" data-testid="hotzone-right" onPointerEnter={() => { rightFromEdge.current = true; setPeeked(true); setChatOpen(true); }} />}
      </div>
      <SideHeadMenu />
      <ShortcutSheet
        open={sheetOpen}
        app={settingsOpen ? 'Settings' : appName(app)}
        groups={sheetOpen ? shortcutSheet(withAppMenu(menus, sheetOwn.current), (keys) => describeCombo(keys, window.mobius.platform), FIXED_KEYS) : []}
        onClose={() => setSheetOpen(false)}
        onChange={() => { setSheetOpen(false); openSettingsAt('keyboard'); }}
      />
      <Boundary name="All apps" resetKey={hubOpen} onFailed={closeHub}>
      <AppHub
        open={hubOpen}
        onClose={closeHub}
        current={app}
        onOpenApp={(id) => { closeSettings(); openApp(id); }}
        onConnect={() => { closeSettings(); setExtPlace('connectors'); openApp('skills'); }}
        own={ownApps}
        status={hubStatus}
        actions={createActions}
      />
      </Boundary>
      <Boundary name="Comments" resetKey={`${app}:${commentDoc}:${commenting}`}>
      <CommentLayer
        app={app}
        doc={commentDoc}
        on={commenting}
        onOff={() => setCommenting(false)}
        threads={commentThreads.threads}
        save={commentThreads.save}
        focus={commentFocus}
        conversation={conversation.id}
        onSend={async (text, context) => {
          if (!settings?.configured) return false;
          setChatOpen(true);
          return conversation.send(text, context);
        }}
      />
      </Boundary>
      <PointRing conversation={conversation.state.conversation} />
      <Boundary name="The launcher" resetKey={launcherOpen} onFailed={() => { closeLauncher(); setToast('The launcher ran into a problem. Try it again.'); }}>
      <Launcher open={launcherOpen} again={launcherAgain} onClose={closeLauncher} tabs={browser.tabs} onNewTab={newTab} onActivateTab={launch.activateTab} onOpenApp={launch.openApp}
        pinned={appearance.value.sidebarApps}
        onPinned={(sidebarApps) => void appearance.set({ sidebarApps: sidebarApps as typeof appearance.value.sidebarApps })}
        waiting={waiting}
        home={launcherHome}
        widgets={launcherWidgetRows}
        tasks={launcherTasks}
        onStartTask={onStartTask}
        taskWhere={launcherOpen && taskInCode() ? `In a worktree of ${code.project}` : undefined}
        about={launcherAbout}
        onOpenUrl={showPage}
        clipboard={clipboardHistory}
        system={systemSearch}
        recent={launcherOpen ? recentItems() : []}
        onOpenRecent={launch.openRecent}
        find={launch.find}
        tools={findTool}
        scopeTo={launcherScope}
        recentIn={launcherRecentIn}
        makeIn={launcherMakeIn}
        places={launch.places}
        onOpenSetting={openSettingHit}
        onOpenMobius={launch.openMobius}
        onAsk={launch.ask}
        askInline={settings?.configured ? askInline : undefined}
        onContinue={(id) => { conversation.select(id); launch.openMobius(); }}
        onAskAbout={launch.askAbout}
        commands={allCommands} />
      </Boundary>
      <TooltipLayer />
      {setup !== 'closed' && settings && (
        <Setup settings={settings} onSave={saveSettings} away={setup === 'away'} again={preferences.value.setupDone === true}
          connected={new Set([...mail.accounts.map((a) => a.id), ...calendar.accounts.map((a) => a.id)]).size}
          onAccounts={() => { setSetup('away'); openSettingsAt('connections'); }}
          onReturn={() => { closeSettings(); setSetup('open'); }}
          onDone={finishSetup} />
      )}
      <Confirm open={quitAsk > 0}
        title="Quit while Mobius is working?"
        description={quitWords(workingTitles, quitAsk)}
        action="Stop and quit"
        cancelLabel="Keep working"
        onCancel={() => setQuitAsk(0)}
        onConfirm={() => { setQuitAsk(0); void window.mobius.tray?.quit?.().catch(() => undefined); }} />
      <NewSpace open={spaceSheet === 'new'} onClose={() => setSpaceSheet(null)} onCreate={makeSpace} />
      {spaceSheet === 'settings' && <SpaceSettings space={spaceInfo} projects={projects} onClose={() => setSpaceSheet(null)} onOpenLink={(url) => { setSpaceSheet(null); openTarget({ app: 'browser', url }); }} />}
    </AppFrame>
    </ClaimSources.Provider>
    </TryAnotherContext.Provider>
  );
}
