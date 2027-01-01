// The main window, part 1: what each app holds (its files, lists and accounts), read once for the whole window.
import { useMemo, useState, useEffect, useRef } from 'react';
import type { CalendarEvent } from '@mobius/shared';
import { rememberTitles } from '../common/work/titles';
import { setInstalledApps, type AppId, isInstalled } from '../apps';
import type { SideMode } from '../apps/home/ConversationSidebar';
import type { AgentView } from '../apps/home/AgentPage';
import { useBookmarks } from '../apps/browser/useBookmarks';
import { useArchive } from './useArchive';
import { useBots } from '../apps/home/useBots';
import { useDownloads } from '../apps/browser/useDownloads';
import { useBrowser } from '../apps/browser/useBrowser';
import { useAppearance } from '../common/basics/useAppearance';
import { usePreferences } from '../common/basics/usePreferences';
import { useConversation } from '../mobius/useConversation';
import { useCoreStatus } from '../common/basics/useCoreStatus';
import { useNotes } from '../common/library/useNotes';
import { setLanguage } from '../common/basics/i18n';
import { useRailChoice } from '../apps/messages/Messages';
import { useMessages } from '../apps/messages/useMessages';
import { useMail } from '../apps/mail/useMail';
import { useSheets } from '../apps/sheets/useSheets';
import { useCode } from '../apps/code/useCode';
import { useDatabases } from '../apps/database/useDatabases';
import { useTerminal } from '../apps/code/terminal/useTerminal';
import { useReview } from '../review/Review';
import { useFiles } from '../apps/files/Files';
import { useProjects } from '../common/work/Projects';
import { useWikiIncoming, useLearnedMemory, type WikiPlace } from '../apps/notes/knowledge/Wiki';
import { useSkills } from '../apps/store/useSkills';
import { useVideo } from '../apps/video/useVideo';
import { usePhotos } from '../apps/photo/usePhotos';
import { usePaint } from '../apps/paint/usePaint';
import { isoDay } from '../common/time/calendar-view';
import { useBackgroundRuns } from '../mobius/background';
import { useCodeTasks } from '../apps/code/code-task';
import { useCardsDue } from '../apps/notes/cards/cards-due';
import { useMedia } from '../apps/media/media-state';
import { useRecorder } from '../apps/recorder/recorder-state';
import { usePasswords } from '../apps/passwords/passwords-state';
import { useContacts } from '../apps/contacts/contacts-state';
import { setRegion } from '../common/time/dates';
import { isSpaceAccount } from '../apps/messages/messages-view';
import { useTasks } from '../apps/tasks/useTasks';
import { useCalendar } from '../apps/calendar/useCalendar';
import { loadPanes } from './split';
import { ALONE } from './parts';

export function useAppData() {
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
  const [opened, setOpened] = useState<ReadonlySet<AppId>>(() => new Set(ALONE ? [ALONE as AppId] : loadPanes().filter((id): id is AppId => id !== null)));
  const used = (id: AppId) => opened.has(id) && isInstalled(id);
  const slides = useNotes('slides', used('slides'));
  const designs = useNotes('designs', used('design') || used('type'));
  const boards = useNotes('boards', used('board'));
  const publish = useNotes('publish', used('publish'));
  const motion = useNotes('motion', used('motion') || used('video')); // Video's list has the animations too.
  const cad = useNotes('cad', used('cad'));
  const scenes = useNotes('scene', used('scene'));
  const homes = useNotes('rooms', used('rooms'));
  const circuits = useNotes('circuits', used('circuits'));
  const games = useNotes('play', used('play'));
  const nbooks = useNotes('notebooks', used('notebook') || used('code')); // Code's Explorer lists them.
  const books = useNotes('money', used('money'));
  const health = useNotes('health', used('health'));
  const lab = useNotes('lab', used('lab'));
  const maps = useNotes('maps', used('maps'));
  const formsList = useNotes('forms', used('forms') || used('database') || used('views')); // Database's list has them too.
  const decks = useNotes('cards', used('cards') || used('notes')); // Notes' list has the decks too.
  const cardsDue = useCardsDue(decks.notebooks, used('cards') || used('notes'));
  const faces = useNotes('type', used('type') || used('design')); // Design's list has the typefaces too.
  const pdfs = useNotes('pdf', used('pdf'));
  const contacts = useContacts(used('contacts'));
  const media = useMedia(used('media'));
  const recorder = useRecorder(used('recorder'));
  // Passwords: nothing from it is ever put in front of Mobius (no page context, no Ask box).
  const pw = usePasswords(used('passwords'));
  const views = useNotes('views', used('views') || used('database') || used('forms')); // Database's sidebar lists them too.
  const research = useNotes('research', used('research'));
  const reading = useNotes('reading', used('reader') || used('browser')); // The Browser's Read later lists it too.
  // Changes are named by the pages' titles as they are now, not the file names they were made with. (In the render, so
  // what this same render names has them.)
  useMemo(() => rememberTitles('notes', notes.notebooks), [notes.notebooks]);
  useMemo(() => rememberTitles('docs', docs.notebooks), [docs.notebooks]);
  useMemo(() => rememberTitles('slides', slides.notebooks), [slides.notebooks]);
  useMemo(() => rememberTitles('research', research.notebooks), [research.notebooks]);
  useMemo(() => rememberTitles('reading', reading.notebooks), [reading.notebooks]);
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
  const video = useVideo(used('video') || used('motion'));
  const skills = useSkills();
  const sheets = useSheets(used('sheets'));
  const code = useCode(used('code') || used('notebook')); // A notebook opens beside Code's Explorer.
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
  const startedUp = useRef(false);
  // Mobius sits in the right panel, beside the work, in every app (docs/design: five zones). The sidebar is always the
  // app's own; it no longer turns into Mobius.
  const [chatOpen, setChatOpen] = useState(false);
  const [settingsSection, setSettingsSection] = useState<'connections' | 'advanced' | 'layout' | 'profiles' | 'keyboard' | 'about' | 'schedules' | 'foresight' | 'voice' | 'safety' | 'mail' | 'calendar' | 'messages' | 'browser' | 'providers' | 'local' | 'usage' | 'launcher' | undefined>(undefined);
  // A short message about something done without the agent, such as a task made from a selection.
  const [toast, setToast] = useState<string | null>(null);
  // Pinned favourites: notes and task lists one click away in the sidebar.
  const favourites = appearance.value.favourites ?? [];
  const pinnedNotes = useMemo(() => new Set(favourites.filter((f) => f.kind === 'note').map((f) => f.id)), [favourites]);
  // Browser: the pages pinned to the sidebar, for the tab menu's Pin to the sidebar.
  const pinnedPages = useMemo(() => new Set(favourites.filter((f) => f.kind === 'page').map((f) => f.id)), [favourites]);
  const pinnedLists = useMemo(() => new Set(favourites.filter((f) => f.kind === 'list').map((f) => f.id)), [favourites]);
  return {
    browser, coreStatus, bots, botIds, conversation, handoffs, codeTasks, archive, sideMode, setSideMode, agentView,
    setAgentView, agentRun, setAgentRun, appearance, downloads, preferences, bookmarks, notes, docs,
    setOpened, used, slides, designs, boards, publish, motion, cad, scenes, homes, circuits, games, nbooks, books, health, lab, maps, formsList, decks,
    cardsDue, faces, pdfs, contacts, media, recorder, pw, views, research, reading, wiki, wikiIncoming, learnedMemory, projects,
    wikiPlace, setWikiPlace, databases, terminal, review, files, terminalFocus, setTerminalFocus, lastTerminal,
    askingResearch, setAskingResearch, photos, paint, songs, video, skills, sheets, code, mail, chat, chatSpaceSetup,
    tasks, calendar, ahead, myAddresses, startedUp, chatOpen, setChatOpen, settingsSection, setSettingsSection, toast,
    setToast, favourites, pinnedNotes, pinnedPages, pinnedLists,
  };
}

/** What the main window has once this part has run: everything before it, and its own. */
export type WithAppData = ReturnType<typeof useAppData>;
