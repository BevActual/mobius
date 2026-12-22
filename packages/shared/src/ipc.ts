import { resolveAddress } from './address';
import type { AgentEvent, Assessment, ConversationInfo, Duration, Hardware, LocalModel, Message, Recommendation } from './generated';
import type { Bot, BotDraft, BotResult, BotsState } from './bots';
import { isContextList, type ContextItem } from './context';
import { DEFAULT_KEYBINDINGS, isKeyBindings, type KeyBindings } from './keys';
import { DEFAULT_LANGUAGE, isLanguage, type LanguageId } from './language';

/** Everything that crosses the renderer -> main boundary is validated here. The renderer is untrusted input. */

/** What a plug-in's own window tells the device (docs/design/plugins.md, step 4). */
export type PluginWindowNote = { fx: string; event: 'param'; id: number; value: number } | { fx: string; event: 'dirty' | 'closed' };

/** What an MP4 film is made with: an even size up to 4096, 1 to 120 frames a second, and sound at 44100 or 48000 a
 * second in 1 or 2 channels (0 channels: no sound). */
export interface Mp4Shape {
  width: number;
  height: number;
  fps: number;
  sampleRate: number;
  channels: number;
  /** 'h264': the window encodes the picture itself (WebCodecs VideoEncoder, `avc: { format: 'annexb' }`) and sends each chunk with `coded`. */
  video?: 'h264';
}

export interface Bounds { x: number; y: number; width: number; height: number }

export interface BrowserTabState {
  id: string;
  url: string;
  title: string;
  loading: boolean;
  canGoBack: boolean;
  canGoForward: boolean;
  active: boolean;
  /** The page's icon as a data address, when it has one. */
  icon: string | null;
  /** Pinned tabs stay at the front of the list. Only the Tauri shell has pinning. */
  pinned?: boolean;
  /** Who is using the tab while a task runs: Mobius reading it, Mobius driving it, or you after taking over. None: yours, as usual. */
  driver?: 'reading' | 'mobius' | 'yours' | null;
  /** How much the page is scaled (1 is its own size). Only the Tauri shell sets it. */
  zoom?: number;
  /** The page is playing sound. Only WebView2 reports it; Chromium pages say false. */
  audible?: boolean;
  /** The person silenced the page. */
  muted?: boolean;
  /** The screen the page is told it has (Code's Preview); null or absent, its own. */
  emulation?: BrowserEmulation | null;
  /** A private tab (see `openPrivate`). */
  private?: boolean;
}

/** Another screen for a page: its width in CSS pixels (200 to 3840) and what `prefers-color-scheme` answers. Only
 * WebView2 (Windows) applies it to the page; elsewhere the tab keeps it and the page is unchanged. */
export interface BrowserEmulation {
  width?: number | null;
  colorScheme?: 'light' | 'dark' | null;
}

export interface SavedServer {
  id: string;
  name: string;
  baseUrl: string;
  model: string;
  hasKey: boolean;
}

export interface BrowserState {
  tabs: BrowserTabState[];
  activeId: string | null;
  /** Split view: the tab showing beside the first, or null. Only the Tauri shell sets it. */
  beside?: string | null;
  /** Split view: which tab is in which place. The active tab is one of the two (the page clicked last); the places stay put. */
  split?: { first: string; second: string } | null;
  /** Peek: the page open over the others for a look, which is not one of the tabs. Only the Tauri shell sets it. */
  peek?: { url: string; title: string; loading: boolean } | null;
}

/** Channel names. One string per capability, grouped by surface. */
export const channels = {
  windowState: 'window:state',
  surfaceBounds: 'surface:bounds',
  browserOpen: 'browser:open',
  browserActivate: 'browser:activate',
  browserClose: 'browser:close',
  browserNavigate: 'browser:navigate',
  browserBack: 'browser:back',
  browserForward: 'browser:forward',
  browserReload: 'browser:reload',
  browserFind: 'browser:find',
  browserStopFind: 'browser:stop-find',
  browserFound: 'browser:found',
  browserState: 'browser:state',
  browserGetState: 'browser:get-state',
  shortcut: 'shell:shortcut',
  quickEntryStatus: 'shell:quick-entry-status',
  browserSnapshot: 'browser:snapshot',
  agentModels: 'agent:models',
  botsGet: 'bots:get',
  botsCreate: 'bots:create',
  botsUpdate: 'bots:update',
  botsRemove: 'bots:remove',
  botsMove: 'bots:move',
  botsChanged: 'bots:changed',
  agentSetModel: 'agent:set-model',
  agentTranscribe: 'agent:transcribe',
  contextPage: 'context:page',
  contextFile: 'context:file',
  coreStatus: 'core:status',
  coreGetStatus: 'core:get-status',
  agentSend: 'agent:send',
  agentCancel: 'agent:cancel',
  agentHistory: 'agent:history',
  agentWaiting: 'agent:waiting',
  agentResolve: 'agent:resolve',
  agentGetSettings: 'agent:get-settings',
  agentConfigure: 'agent:configure',
  agentNotification: 'agent:notification',
  agentSettings: 'agent:settings',
  agentConversations: 'agent:conversations',
  agentDelete: 'agent:delete',
  agentRewind: 'agent:rewind',
  agentGrants: 'agent:grants',
  agentRevokeGrant: 'agent:revoke-grant',
  agentActivity: 'agent:activity',
  appearanceGet: 'appearance:get',
  appearanceSet: 'appearance:set',
  appearanceChanged: 'appearance:changed',
  appAbout: 'app:about',
  appOpenConversation: 'app:open-conversation',
  preferencesGet: 'preferences:get',
  preferencesSet: 'preferences:set',
  preferencesChanged: 'preferences:changed',
  bookmarksGet: 'bookmarks:get',
  bookmarksToggle: 'bookmarks:toggle',
  bookmarksRemove: 'bookmarks:remove',
  bookmarksChanged: 'bookmarks:changed',
  historyGet: 'history:get',
  historyRemove: 'history:remove',
  historyClear: 'history:clear',
  historyEnable: 'history:enable',
  historyChanged: 'history:changed',
  downloadsGet: 'downloads:get',
  downloadsState: 'downloads:state',
  downloadsCancel: 'downloads:cancel',
  downloadsOpen: 'downloads:open',
  downloadsShow: 'downloads:show',
  downloadsClear: 'downloads:clear',
  modelsHardware: 'models:hardware',
  modelsLocal: 'models:local',
  modelsStatus: 'models:status',
  modelsDiscover: 'models:discover',
  modelsDownload: 'models:download',
  modelsCancelDownload: 'models:cancel-download',
  modelsStart: 'models:start',
  modelsStop: 'models:stop',
  modelsEvent: 'models:event',
  appOpenDataFolder: 'app:open-data-folder',
} as const;

export type CoreStatus = 'starting' | 'ready' | 'restarting' | 'failed';

export type Shortcut = 'launcher' | 'address' | 'new-tab' | 'close-tab' | 'settings' | 'find' | 'split-view' | 'little-mobius' | 'quick-entry' | 'talk' | 'live-card';

export interface FindRequest { tabId: string; text: string; forward: boolean; again: boolean }
/** How a search in the page is going: which match is shown, out of how many. */
export interface FindResult { tabId: string; active: number; matches: number }

export interface WindowState { maximized: boolean; fullScreen: boolean; focused: boolean; platform: string }

export type NavigateOutcome = 'navigated' | 'ask' | 'blocked' | 'empty';

/** The API the preload script exposes. Nothing else is reachable from the renderer. */
/** One page of the Notes app: a Markdown file in a notebook folder. `path` is `notebook/page.md`. */
/** Where the local Mobius space's server is. `offline`: GitHub couldn't be reached, so try again later. */
export type SpaceStatus =
  | { state: 'idle' | 'starting' }
  | { state: 'downloading'; done: number; total: number }
  | { state: 'running'; url: string }
  | { state: 'failed'; message: string; offline: boolean };

/** `preview` is the first line under the title and `tags` its `#tags`, for Markdown pages (notes, docs, wiki). */
/** `created`: when the page was made (Notes keeps it through saves and moves); missing from apps that do not. */
export interface NotePage { path: string; title: string; modified: number; created?: number; preview?: string; tags?: string[]; links?: string[]; /** A Knowledge page's kind, from `kind:` in its front matter (knowledge-page.ts). */ kind?: string }
export interface Notebook { name: string; pages: NotePage[] }
export interface NoteContent { path: string; content: string; modified: number }
export interface NoteHit { path: string; title: string; notebook: string; line: string }
/** A page or notebook in the Trash. `from` is the page's path or the notebook's name; `pages` counts a notebook's pages. */
export interface DeletedNote { id: string; kind: 'page' | 'notebook'; title: string; from: string; deletedMs: number; pages?: number }
/** A refused notes call. `conflict` means the page changed elsewhere (the assistant) since it was read. */
/** Where Music's engine is playing, and the levels, left and right in dB, by track id then `master`. */
/** A recorded take: its file (relative to the song's folder), the beat it starts on, how far into the file that beat
 *  is (the input and output latency, taken off as Live does), its length, and whether the disk fell behind. */
export interface MusicTake {
  track: string;
  file: string;
  start: number;
  offset: number;
  seconds: number;
  lost: boolean;
}

export interface MusicPosition {
  playing: boolean;
  /** A note preview, a key played or a count-in is sounding. Stopped, `meters` then holds `master` and the track the notes are on. Missing from older shells. */
  sounding?: boolean;
  beat: number;
  meters: Record<string, [number, number]>;
  /** While `watch` has an effect open and it plays: each of its parts' level in dB (RMS, silence at -90), keyed
   * `track/fx/part`. An LFO's and the output's are left out. While `meterChain` has a track: the peak between its
   * devices in dB, `track/@chain/@in` coming into its effects and `track/@chain/<fx id>` after each. Missing from older shells. */
  levels?: Record<string, number>;
  /** In the Session view: each track's slot playing (null for none) since `start`, and the launch waiting for the next bar. */
  session?: Record<string, { slot: number | null; start: number | null; queued: number | 'stop' | null }>;
}

/** What a page of Code's preview reported (`code.onPreview`). Paths are the page's own, from the project's folder. */
export type CodePreviewReport = { project: string } & (
  | { kind: 'error'; message: string; source?: string; line?: number; column?: number; stack?: string }
  | { kind: 'pick'; selector?: string; tag?: string; text?: string; html?: string; path?: string }
  | { kind: 'pickCancelled' }
  | { kind: 'loaded'; path?: string; title?: string }
  /** Mobius looked at a page itself (`code.preview`): the preview's address, the page, and how many errors it saw. */
  | { kind: 'checked'; url: string; page: string; errors: number }
);
export interface NotesFailure { ok: false; message: string; conflict?: boolean }

/** A refused Passwords call; `locked` when no vault is open (it may have locked by itself). */
/** A vault on Passwords' list: where it is, and the key file it opens with too, if any (its file name; whether it is there now). */
export interface PasswordVaultRow { name: string; path: string; there: boolean; keyFile?: string | null; keyFileThere?: boolean | null; synced?: boolean }
export interface PasswordsFailure { ok: false; message: string; locked?: boolean }

/** Sync with a Mobius server (docs/design/mobius-server.md): Docs and Notes kept the same on every computer. */
export interface ServerSyncStatus {
  on: boolean;
  address?: string;
  paused?: boolean;
  state?: 'upToDate' | 'syncing' | 'offline' | 'error' | 'paused';
  message?: string | null;
  /** When the last round finished (ms). */
  lastSync?: number | null;
  /** Seconds until it tries again, while the server can't be reached. */
  retryIn?: number | null;
  /** The workspace folders it keeps in step. */
  folders: string[];
}

export interface ServerSyncFailure { ok: false; message: string }
/** A folder shared through a Mobius server: by this person (`owner`) or with them. */
export interface SharedFolder {
  id: string;
  /** Where it is in the workspace, such as `docs/Trip`. */
  folder: string;
  name: string;
  role: 'owner' | 'edit' | 'read';
  /** Who shared it ('' for the owner). */
  from: string;
  server: string;
  /** Why its last sync failed, if it did. */
  error?: string | null;
}
/** Another person's place in a file of a shared folder (`path` in this workspace, '' or another file when they left). */
export interface SharedPresence { session: string; name: string; color: string; path: string; folder: string; from: number; to: number; at: number }
/** `name` is what the owner called them, kept in the owner's own vault (the server knows only the id). */
/** A person in a team on a Mobius server. */
/** A job on the person's job list (docs/design/mobius-job-runner.md). Times in ms. */
export interface AgentJob {
  id: string;
  ask: string;
  app?: string | null;
  /** The computer that sent it, or "chat". */
  from: string;
  at: number;
  state: 'waiting' | 'running' | 'needs-you' | 'done' | 'failed' | 'kept' | 'discarded' | 'undone';
  result?: string | null;
  /** Workspace paths it changed. */
  changed?: string[];
  updated: number;
  /** This computer is the runner that took it. */
  here: boolean;
}
export interface ServerTeamPerson {
  id: string;
  name: string;
  email: string;
  role: 'admin' | 'member';
  /** Set once one of their computers has signed in since sharing began: folders can be shared with them by name. */
  public?: string;
}

/** A group in a team: its people by account id. */
export interface ServerTeamGroup {
  id: string;
  name: string;
  members: string[];
}

/** The team a computer is signed in to; `link` is the team's address, for signing in on another computer. */
export interface ServerTeam {
  name: string;
  link: string;
  you: ServerTeamPerson;
}

/** One kept version of a file in a shared folder. `by` is who sent it as the server knows them (`owner`, or a member's id); `name` is what this person calls them ("You", the owner's name, a member's name or "Someone"). */
export interface SharedFileVersion {
  n: number;
  /** When the server kept it (ms). */
  at: number;
  by: string;
  name: string;
  bytes: number;
}

/** A version in a shared folder's activity, with the file's path now and whether it's gone. */
export interface SharedFolderActivity extends Omit<SharedFileVersion, 'bytes'> {
  path: string;
  gone: boolean;
}

export interface SharedFolderMember { id: string; role: 'owner' | 'edit' | 'read'; name?: string }

/** A vault entry as the window is given it: never its password or one-time secret. */
/** One earlier version of a password entry, as the vault keeps it. */
export interface PasswordVersion { index: number; modified: string | null; title: string; username: string; url: string; hasPassword: boolean; /** Its password differs from the version after it. */ passwordChanged: boolean }
export interface PasswordListed {
  id: string;
  group: string | null;
  title: string;
  username: string;
  url: string;
  notes: string;
  tags: string[];
  hasPassword: boolean;
  hasOtp: boolean;
  modified: string | null;
  expires: string | null;
}

/** One entry in Passwords' security check: weak, how many other entries share its password, and how often it is in
 * known breaches (null until breaches are checked). */
export interface PasswordCheck { id: string; weak: boolean; reused: number; breached: number | null }

/** A password list read to bring in: which app made it, and its rows without their passwords (the first 500). */
export interface PasswordImportRead {
  ok: true;
  source: string;
  file: string;
  count: number;
  new: number;
  rows: { title: string; username: string; url: string; folder: string; hasPassword: boolean; hasOtp: boolean; already: boolean }[];
}

/** A file Media found in its folders, with what its own tags say (see apps/desktop/src/media-format.ts). */
export interface MediaFound {
  key: string;
  kind: 'video' | 'audio';
  size: number;
  modified: number;
  title?: string;
  artist?: string;
  albumArtist?: string;
  album?: string;
  track?: number;
  disc?: number;
  year?: number;
  genre?: string;
  show?: string;
  cover?: boolean;
  duration?: number;
}
/** `undo` is something put back from the review strip: open pages reload, as for the assistant, without new marks. */
export interface NotesChange { path: string | null; by: 'person' | 'assistant' | 'another app' | 'undo' }
export const isNotesFailure = (value: unknown): value is NotesFailure =>
  typeof value === 'object' && value !== null && (value as { ok?: unknown }).ok === false;

/**
 * One task in a list of the Tasks app: a checkbox line in `tasks/<list>.md`. `line` is where it is in the file.
 * `notes` are the lines indented under it; `parent` is the line of the task it sits under, when it is a subtask.
 */
export interface TaskItem { line: number; text: string; done: boolean; due: string | null; /** HH:MM on the due date. */ time?: string | null; /** The line of the heading it is under, when it is under one. */ heading?: number; repeat?: TaskRepeat | null; flagged?: boolean; notes?: string; parent?: number | null; /** When it is planned for, as Things has it: a day (YYYY-MM-DD) or 'someday'. `due` is its deadline. */ when?: string | null; /** The day it was ticked off, for the Logbook. */ doneOn?: string | null }
/** How a task comes back once ticked off: its due date moves to the next one and it stays open. 'day', 'weekday',
 *  'week', 'month' or 'year'; '2 weeks' (2-99 days, weeks, months or years); chosen days 'mon, wed, fri'; any but
 *  chosen days may end ' after done' (counted from when it is ticked off). See apps/desktop/src/task-repeat.ts. */
export type TaskRepeat = string;
/** A heading in a list (`## Packing`): the tasks after it, up to the next one, are its section. */
export interface TaskHeading { line: number; text: string }
export interface TaskList { list: string; tasks: TaskItem[]; /** In file order; absent from an older host. */ headings?: TaskHeading[]; version: string }
export interface TaskListInfo { name: string; open: number; done: number; /** The CalDAV account a list is kept on (its changes go there first); absent for the person's own lists. */ account?: string }
export interface TaskChange { text?: string; done?: boolean; due?: string | null; time?: string | null; repeat?: TaskRepeat | null; flagged?: boolean; notes?: string; /** A day, 'someday', or null to clear it. */ when?: string | null }
/** Where a task points: its line and its words, which must still match. */
export interface TaskAt { line: number; expect: string }
/** `by` says who changed it, so the window can show the agent's work without stealing focus. */
export interface TasksChanged { list: string | null; by: 'person' | 'assistant' | 'another app' | 'undo' }

/** An event in the Calendar app, from `calendar/<calendar>.ics`. Times are local: `YYYY-MM-DD` for an all-day event,
 * `YYYY-MM-DDTHH:MM` otherwise; `end` is exclusive (an all-day event on the 12th ends on the 13th). A repeating event
 * is listed once for each time it happens, all with the same id. */
/** `repeat`: daily, weekdays, weekly, biweekly, monthly or yearly; custom for one made elsewhere; empty when it does not repeat. */
/** What an attendee answered; empty for the organizer, or for an answer Mobius does not name. */
export type CalendarAnswer = 'needs-action' | 'accepted' | 'declined' | 'tentative' | '';
/** Someone on an event: an attendee or its organizer, by address. */
export interface CalendarPerson { name: string; email: string; status: CalendarAnswer }
export interface CalendarEvent { id: string; calendar: string; title: string; start: string; end: string; allDay: boolean; location: string; notes: string; repeats: boolean; repeat?: string; /** Its repeat as an iCalendar rule (`FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE`), for a custom one. */ rule?: string | null; /** For a time of a repeating event, which time of the series it is (its start as the series has it). */ occurrence?: string; readOnly?: boolean; /** Who is invited, in the file's order. */ attendees?: CalendarPerson[]; /** Who sent the invitation. */ organizer?: CalendarPerson | null; /** The alert, as minutes before it starts (negative: after its start); null for none. */ alert?: number | null; /** In a room: the title of the booking that had the room first, when two were made at once. */ clash?: string ; /** The team call it meets in (Messages), when it has one. */ meeting?: CalendarMeeting | null }
/** A team conversation an event's call is in: the team's chat account and the room. */
export interface CalendarMeeting { account: string; room: string }
/** What Mobius remembers, sorted as How I work in the Wiki shows it: about you, preferences, projects, people, learned skills. */
export type MemoryCategory = 'you' | 'prefs' | 'work' | 'people' | 'skills';
export interface MemoryItem { text: string; category: MemoryCategory; source: string; /** Mobius noticed it and you have not kept it yet: shown dashed in How I work. */ learned?: boolean }
/** A change offered to the Wiki: a line for a page, waiting in Shared with this wiki until it is kept or declined. */
export interface WikiChange { id: string; from: string; page: string; text: string; whenMs: number }
/** A page as it was earlier: kept as the person typed, or read from a workspace checkpoint. */
export interface NoteVersion { whenMs: number; content: string; source?: 'kept' | 'checkpoint'; checkpoint?: string; /** Given in Design's version history: kept for good. */ name?: string }
/** A file added beside a page; `ref` is the link to it from the page, `image` whether it shows in the page. */
/** An image model Settings can offer: on a gateway with a key. */
export interface ImageModelChoice { gateway: string; gatewayName: string; model: string; label: string }
/**
 * A comment on a page: the words it is about (`quote`), what was said, and by whom (`you` or `Mobius`). `replyTo` is the
 * id of the comment a reply answers: replies sit under it.
 */
export interface NoteComment { id: string; quote: string; text: string; by: string; whenMs: number; resolved: boolean; replyTo?: string }
/** One view of a CAD drawing: its lines (x y pairs on the page, in mm, y up), seen or hidden, and its box. */
export interface CadDrawingView { lines: { hidden: boolean; points: number[] }[]; min: [number, number]; max: [number, number] }
export interface CadDrawingData {
  views: { front: CadDrawingView; top: CadDrawingView; right: CadDrawingView; iso: CadDrawingView };
  /** The part's width (x), depth (y) and height (z). */
  size: [number, number, number];
  problems: { id: string; problem: string }[];
}
export interface CadMeshData { positions: string; triangles: string; volume: number; min: number[]; max: number[]; problems: { id: string; problem: string }[]; /** Separate pieces. */ pieces?: number; /** mm² facing down steeper than 45° above the floor. */ overhang?: number; /** mm² flat on the floor. */ base?: number }
export interface NoteAttachment { path: string; ref: string; name: string; image: boolean }
/** A wiki page as it was at a checkpoint. */
export interface WikiVersion { checkpoint: string; whenMs: number; content: string }
/** Someone in an email's From, To or Cc. */
export interface MailPerson { name: string; email: string }
/** A message in the Mail app's list. `box` is inbox or sent; `category` is sorted on this computer. */
export interface MailMessage { id: string; account: string; box: 'inbox' | 'sent'; uid: number; from: MailPerson; to: MailPerson[]; cc: MailPerson[]; subject: string; dateMs: number; seen: boolean; flagged: boolean; preview: string; category: MailCategory; attachments: string[]; /** A kept Get to zero plan said it needs a reply. */ needsReply?: boolean; laterMs?: number | null; archived?: boolean; /** Deleted: in Trash. */ trashed?: boolean; /** Its Message-ID and the ones it replies to (References, In-Reply-To), for its conversation. */ messageId?: string; references?: string[] }
export type MailCategory = 'primary' | 'transactions' | 'updates';
/** A Mail rule: when new mail matches every part of `when` given (case does not matter), `then` is done to it. Rules file and mark mail; they never send or delete for good. */
/** An away reply, kept and sent by the account's own mail server (ManageSieve): Mobius sends nothing. Days are YYYY-MM-DD. */
export interface MailAway { on: boolean; subject: string; body: string; start: string | null; end: string | null; /** Each sender is answered at most once in this many days. */ days: number }
/** What an account's server can do about an away reply: `why` says why not, or where to set it instead. */
export interface MailAwayState { available: boolean; why: string | null; /** First and last days can be set. */ dates: boolean; away: MailAway }
export interface MailRule { id: string; name: string; on: boolean; when: { from?: string; to?: string; subject?: string; words?: string; /** Only mail from a mailing list. */ list?: boolean }; then: { category?: MailCategory; read?: boolean; flag?: boolean; archive?: boolean; /** To Trash. */ trash?: boolean } }
/** A whole message: its text, and its HTML (shown sandboxed, without loading anything from the web). */
export interface MailContent { id: string; from: MailPerson; to: MailPerson[]; cc: MailPerson[]; subject: string; dateMs: number; text: string; html: string | null; attachments: string[]; category?: MailCategory; /** Each attachment's name and size in bytes, in order: `saveAttachment` takes its place here. */ files?: { name: string; size: number; /** An invitation's calendar part, shown as the invitation. */ calendar?: boolean }[]; /** How the list it came from says to leave it (List-Unsubscribe). */ unsubscribe?: { web: string | null; mail: string | null; oneClick: boolean } | null; /** The calendar invitation it carries. */ invite?: MailInvite }
export type MailInviteAnswer = 'accepted' | 'tentative' | 'declined';
/** A calendar invitation in an email: `request` asks; `cancel` says it was called off. Times are `YYYY-MM-DD` or `YYYY-MM-DDTHH:MM`, local. */
export interface MailInvite { method: 'request' | 'cancel'; uid: string; title: string; start: string; end: string; location: string; organizer: { name: string; email: string } | null; others: number; answer: MailInviteAnswer | null }
/** A draft: the person's, or one Mobius suggested (`by` mobius), which waits as a suggestion until opened. */
export interface MailDraft {
  /** Send later: when it goes, as you scheduled it. */
  sendAtMs?: number | null;
  /** Remind if no reply: once sent, when to remind you unless someone it went to has answered (null: no reminder). */
  remindMs?: number | null; id: string; account: string; to: string; cc: string; subject: string; body: string; replyTo: string | null; by: 'you' | 'mobius'; why: string; updatedMs: number; /** Files attached, sent with it. */ files?: { name: string; size: number }[]; /** On the first save only: the message forwarded, whose files the draft takes. */ forwardOf?: string }
/** A sent message waiting on an answer (Remind if no reply). `due`: its time came with no answer. */
export interface MailFollowUp { messageId: string; /** Its copy in Sent here, once Sent has it. */ sentId: string | null; account: string; to: string[]; subject: string; sentMs: number; remindMs: number; replyId: string | null; repliedMs: number | null; status: 'waiting' | 'due' | 'replied' }
export interface MailAccount { id: string; name: string; email: string; lastSyncMs: number; problem: string | null }
export interface MailCounts { primary: number; transactions: number; updates: number; all: number; drafts: number; suggested: number }
/** A sheet in the Sheets app: each cell as typed (`cells`, a formula starts with =) and as worked out (`values`). */
/** A chart on a sheet, kept in the workbook's .charts.json: drawn from `range` (first row the series names, first column the categories), its corner at the cell `at`. */
export interface SheetChart { sheet: string; kind: 'column' | 'line' | 'area'; range: string; at: string; title?: string }
/** A chart to add or replace at the cell `at`, or take away there with `remove`. */
export type ChartChange = { at: string; remove: true } | { at: string; kind: SheetChart['kind']; range: string; title?: string };
/** Colours a conditional-formatting rule may paint with. */
export type RuleTone = 'red' | 'amber' | 'yellow' | 'green' | 'teal' | 'blue' | 'violet' | 'pink' | 'stone' | 'ink';
/** When a rule paints a cell: compared with `value` (and `value2` for between), empty or not, or `scale` (a colour scale, lightest to `fill` over the range's numbers). */
export type RuleWhen = 'gt' | 'lt' | 'between' | 'eq' | 'neq' | 'contains' | 'blank' | 'notBlank' | 'scale';
/** A conditional-formatting rule, kept in the workbook's .rules.json; earlier rules win over later ones. */
export interface SheetRule { sheet?: string; id: string; range: string; when: RuleWhen; value?: string; value2?: string; fill: RuleTone; ink?: RuleTone }
export type RuleChange = { id: string; remove: true } | (Omit<SheetRule, 'id' | 'sheet'> & { id?: string });
export interface SheetData { workbook: string; sheet: string; sheets: string[]; cells: string[][]; values: string[][]; version: string; /** The sheet's charts (older cores send none). */ charts?: SheetChart[]; /** The sheet's conditional-formatting rules (older cores send none). */ rules?: SheetRule[]; /** Its cells' own styles, by cell (A1). */ styles?: SheetStyles; /** How the sheet is shown, when the workbook keeps it (else what this device remembers). */ view?: SheetView; /** The workbook's named cells and ranges, by name (older cores send none). */ names?: SheetName[] }
/** A named cell or range of a workbook: "Rate" is B2 of "Budget". Formulas use it as `=Rate*12`. */
export interface SheetName { name: string; sheet: string; range: string }
/** Names a cell or range (or points a name somewhere else), or takes a name away. */
export type NameChange = { name: string; sheet?: string; range: string } | { name: string; remove: true };
/** How a sheet is shown, kept with its workbook so it syncs and goes to Excel: columns count from 0. */
export interface SheetView { formats?: Record<string, 'number' | 'currency' | 'percent' | 'date'>; widths?: Record<string, number>; header?: boolean; freeze?: boolean; /** Rows (from 0) with a height of their own, in pixels. */ heights?: Record<string, number>; /** Merged blocks, such as "A1:C1" (Excel's merged cells). */ merges?: string[]; /** Protected (Excel's Protect Sheet): its cells can't be changed until it is unprotected. */ protect?: boolean }
/** A cell's own style: bold, italic, underline, a fill and a text colour (the rules' colours), and its alignment. */
export interface CellStyle { b?: boolean; i?: boolean; u?: boolean; fill?: RuleTone; ink?: RuleTone; align?: 'left' | 'center' | 'right'; /** Sides with a thin line, in the order t, r, b, l (such as "tb"). */ border?: string; /** A dropdown: the choices the cell is picked from. */ pick?: string[]; /** A checkbox: the cell is TRUE or FALSE. */ check?: boolean; /** Left open: it can still be changed while its sheet is protected (Excel's Locked, off). */ open?: boolean }
export type SheetStyles = Record<string, CellStyle>;
export interface WorkbookInfo { name: string; sheets: string[] }
export interface SheetsChanged { workbook: string | null; by: 'person' | 'assistant' | 'another app' | 'undo' }
/** A Code project's file or folder, as a path inside the project, folders first. */
/** A photo in an album: `path` is `album/name`; `edited` when it has edits beside it. */
export interface PhotoInfo { path: string; name: string; modified: number; edited: boolean; /** Stars, 1 to 5, when it has any. */ rating?: number; flag?: 'pick' | 'reject'; /** Its colour label, when it has one. */ label?: 'red' | 'yellow' | 'green' | 'blue' | 'purple'; /** Its keywords, when it has any. */ keywords?: string[]; /** The names of the people in it, when any are named. */ people?: string[]; /** When it was taken, from its EXIF (`2025-07-14T18:22:05`, the camera's clock), when it says. */ taken?: string; /** A copy of a photo (`album/photo.jpg~1`): its number. Its name says so, as `photo.jpg (copy 1)`. */ copy?: number }
/** A Paint picture in the list: its name (the file is `canvas/<name>.ora`), size and when it last changed. */
export interface PaintInfo { name: string; modified: number; width: number | null; height: number | null }
/** One layer as kept: `data` is its PNG as base64. Blend modes are the canvas's own words (`src-over`, `multiply`, …). */
export interface PaintLayerData { name: string; x: number; y: number; opacity: number; visible: boolean; locked?: boolean; blend: string; data: string; /** A layer mask: its alpha is how much of the layer shows (Mobius's own; other apps ignore it). */ mask?: string; maskOff?: boolean; /** A text layer's words and style, as JSON (Mobius's own). */ text?: string; /** An adjustment layer's settings, as JSON (Mobius's own). */ adjust?: string; /** Clipped to the layer below it (Mobius's own). */ clip?: boolean; /** Added by Mobius and not kept yet, shown dashed: the same token for the layers of one change (Mobius's own). */ proposed?: string; /** A drop shadow and outline, as JSON (Mobius's own). */ style?: string; /** The group it is in (an OpenRaster nested stack): layers next to each other with the same id are one group. */ group?: { id: string; name: string; visible: boolean; opacity: number; closed?: boolean }; /** The reference layer: the paint bucket and magic wand read its lines (Mobius's own). */ reference?: boolean }
/** A picture to keep: its layers top first, and the picture flattened and small (base64 PNGs). */
export interface PaintDoc { width: number; height: number; layers: PaintLayerData[]; merged?: string; thumbnail?: string; /** The photo it came from (Edit in Paint), and where it was last saved back. */ source?: string; savedTo?: string; /** Animation frames' settings, as JSON (paint-animation.ts). */ animation?: string }
export interface PaintContent { name: string; width: number; height: number; modified: number; layers: PaintLayerData[]; source?: string; savedTo?: string; animation?: string }
export interface PhotoAlbum { name: string; photos: PhotoInfo[] }
/** What a photo's camera wrote in it (EXIF): each only when it is there. `exposure` is in seconds, `focal` in mm. */
export interface CameraInfo { taken?: string; camera?: string; lens?: string; fNumber?: number; exposure?: number; iso?: number; focal?: number }
export interface PhotoContent { path: string; /** The picture; for a raw camera file, a JPEG made from it (the file is never changed). */ dataUrl: string; /** A raw camera file. */ raw?: boolean; edits: string | null; modified: number; editsModified: number | null; info?: CameraInfo }
export interface PhotosChanged { path: string | null; by: 'person' | 'assistant' | 'another app' | 'undo' }
/** A Video project: its clips (footage, never changed) and whether it has a cut yet. */
export interface VideoProject { name: string; clips: { name: string; bytes: number; kind: 'video' | 'audio'; /** How long it plays, read from its header; null when unknown (WebM and MP3 for now). */ durationMs?: number | null }[]; hasCut: boolean }
export interface VideoChanged { project: string | null; by: 'person' | 'assistant' | 'another app' | 'undo' }
/** One agent turn: the checkpoint before it, whether its end was marked, when, what was asked, and what it changed. */
export interface TurnRecord { start: string; ended: boolean; when: number; ask: string; files: string[]; moves?: { from: string; to: string }[] }
/** A skill: a procedure Mobius follows, `skills/<name>/SKILL.md`, with its earlier versions kept. */
export interface SkillInfo { name: string; description: string; modified: number; version: number }
export interface SkillContent { name: string; text: string; modified: number; version: number; versions: { version: number; modified: number; description: string }[] }
export interface CodeEntry { path: string; folder: boolean; depth: number }
/** The Database app: SQLite files in `databases/`, their tables, and what a query gave. */
/** A pick-list column's choice: its name, as written in the cells, and its colour. */
export interface DbChoice { name: string; colour: 'stone' | 'red' | 'amber' | 'yellow' | 'green' | 'teal' | 'blue' | 'violet' | 'pink' | 'coral' }
export interface DbColumn { name: string; type: string; /** A pick-list column's choices, kept beside the database (older cores send none). */ choices?: DbChoice[]; /** A link column: the table whose rows it points at by rowid (older cores send none). */ link?: string }
/** A row another table can link to: its rowid and the text that names it. */
export interface DbLinkRow { rowid: number; label: string }
export interface DbTable { name: string; columns: DbColumn[]; rows: number }
/** A database, named `Folder/Name` when it is in a folder of databases/. `list`: kept as a list (a file that merges row by row, so a team can change it at once). */
export interface DbInfo { name: string; modified: number; tables: DbTable[]; list?: boolean }
/** A view saved for a table under a name: how its rows are shown, sorted and narrowed. A list's views are in its file, so its team shares them. */
export interface DbSavedView { id: string; table: string; name: string; show: 'data' | 'board' | 'gallery' | 'calendar'; sort: { column: string; desc: boolean } | null; filter: string; where: { column: string; op: string; value: string }[]; group: string | null; dateCol: string | null; cover: string | null }
export type DbCell = string | number | null;
export type DbResult = { ok: true; columns: string[]; rows: DbCell[][]; changed: number; truncated: boolean; ms: number } | NotesFailure;
export interface DbChange { name: string | null; by: 'person' | 'assistant' | 'another app' | 'undo' }
/** What a notebook cell gave back when run. */
export interface CodeCellResult { ok: true; stdout: string; result: string | null; images: string[]; error: { ename: string; evalue: string; traceback: string } | null;
  /** The value as a table, when it is one (a pandas DataFrame, a list of records): at most 500 rows, of `total`. */
  table?: { columns: string[]; rows: DbCell[][]; total: number } | null }
/** One of a notebook kernel's variables: its type's name, its size (rows × columns, items) and a short look at it. */
export interface NotebookVar { name: string; type: string; size: string; value: string }
/** A Code project's own tool servers: the file they are listed in, whether the person allowed that file, and each one. */
export interface CodeProjectServers { ok: true; file?: string; trusted?: boolean; servers: { name: string; what: string; running: boolean; error?: string | null }[]; skipped?: { name: string; why: string }[] }
export interface CodeFile { project: string; path: string; text: string | null; why?: string; modified: number }
export interface CodeBranch { name: string; current: boolean; when: number }
export interface CodeCommit { id: string; when: number; author: string; subject: string; pushed: boolean; /** The commits it was made from: two or more for a merge. */ parents?: string[]; /** The branches and tags on it. */ refs?: CodeRef[] }
/** A name on a commit: a branch here, one on a remote, a tag, or HEAD when no branch is checked out. `here` is the one checked out. */
export interface CodeRef { name: string; kind: 'branch' | 'remote' | 'tag' | 'head'; here: boolean }
/** A failing test or error read out of a run's output: its name (none for an error in a file), place and message. */
export interface CodeTestFailure { name: string | null; file: string | null; line: number | null; message: string }
export interface CodeTestRun { ok: true; passed: boolean; code: number | null; output: string; seconds: number; timedOut: boolean; /** Stopped by the person's Stop. */ stopped?: boolean; /** What failed, read out of the output (cargo, Jest, Vitest, pytest, go, tsc, ESLint); empty when it passed or nothing was recognised. */ failures?: CodeTestFailure[] }
/** A real terminal of the Terminal app: a shell on a pty that the person types into. `code` is set once it ended. */
export interface TerminalSession { id: number; shell: string; cwd: string; started: number; cols: number; rows: number; running: boolean; code: number | null }
/** What a terminal printed (text with its escape sequences, for the window to draw); `end` is how many bytes it printed in all. */
export interface TerminalOutput { id: number; data: string; end: number }

export interface CodeProcess { id: number; command: string; by: 'person' | 'assistant'; started: number; running: boolean; code: number | null; output: string }
/** A change's `staged`: some of it is in the next commit; `unstaged`: some of it is not yet (both, when partly staged). */
/** Changes put aside with git stash. */
export interface CodeStash { index: number; message: string; branch: string; when: string }
export type CodeGit = { repo: false } | { repo: true; branch: string; /** The last commit's id, when git has it at hand. */ head?: string | null; changes: { status: string; path: string; staged?: boolean; unstaged?: boolean }[]; ahead: number | null; /** Commits on the remote branch not yet here (as of the last fetch). */ behind?: number | null; /** What git is in the middle of, and what it brings in (a branch, or a commit's short id). */ doing?: { kind: 'merge' | 'rebase' | 'cherry-pick' | 'revert'; from: string | null } | null };
/** A search of a Code project's files: text, a whole word or a pattern, with or without case, in paths containing `include`. */
export interface CodeSearchQuery { query: string; regex?: boolean; caseSensitive?: boolean; wholeWord?: boolean; include?: string }
/** What a search found, file by file: each match's line (from 0), its UTF-16 columns and the line's text. */
/** A variable of a stopped program; `ref` above 0 opens to more (`code.debugVariables`). */
export interface CodeDebugVariable { name: string; value: string; type: string | null; ref: number }
/** A breakpoint as the debugger takes it, its line from 1. With a `condition` the program stops only when it holds; with
 * a `log` it prints that text instead of stopping, each `{expression}` in it worked out. */
export interface CodeBreakpoint { line: number; condition?: string; log?: string }
/** A breakpoint as it was set; `problem` says why one could not be. */
export interface CodeBreakpointSet { line: number; verified: boolean; problem?: string }
/** Which errors stop a program: none, those nothing handles, or all. */
export type CodeDebugErrors = 'none' | 'uncaught' | 'all';
/** How a program is started: its arguments as typed, names added to its environment, a folder in the project to run in. */
export interface CodeDebugHow { args?: string; env?: Record<string, string>; cwd?: string; errors?: CodeDebugErrors }
/** One change of a file, for staging it alone: [first line, count] on each side, lines from 1 (with a count of 0, after that line). */
export interface CodePart { id: string; old: [number, number]; new: [number, number] }
/** A frame of a stopped program's stack: lines from 1; `path` is the project's own when the file is in it. */
export interface CodeDebugFrame { id: number; name: string; path: string | null; line: number; column: number }
/** A scope of a frame; the first one comes opened, with its variables. */
export interface CodeDebugScope { name: string; ref: number; variables?: CodeDebugVariable[] }
/** Where a program stopped and what it holds there. */
export interface CodeDebugStop { reason: string; description?: string | null; thread: number; frames: CodeDebugFrame[]; scopes: CodeDebugScope[] }
/** What happens while a Code project is debugged (`code.onDebug`). */
export type CodeDebugEvent = { project: string } & (
  | { kind: 'started'; adapter: string; file: string }
  | ({ kind: 'stopped' } & CodeDebugStop)
  | { kind: 'continued' }
  | { kind: 'output'; category: string; text: string }
  | { kind: 'breakpoint'; path: string; line: number; verified: boolean }
  | { kind: 'ended'; exitCode: number | null }
);
export type CodeDebugStep = 'continue' | 'next' | 'stepIn' | 'stepOut' | 'pause';
/** A built-in language tool, as found on this computer (`found` names the program, or null with what to install). */
export interface CodeToolRow { name: string; endings: string; uses: string; found: string | null; install: string }
/** A language server or debugger the person added for some file endings. */
export interface CodeOwnTool { kind: 'server' | 'debugger'; name: string; endings: string; command: string; languageId?: string | null; launch?: unknown; found: boolean }
export interface CodeTools { servers: CodeToolRow[]; debuggers: CodeToolRow[]; own: CodeOwnTool[]; /** Extensions installed from Open VSX. */ extensions?: CodeExtension[] }
/** An extension installed from Open VSX: only its snippets and file endings are taken; none of its code runs. */
export interface CodeExtension { id: string; name: string; version: string; description: string; /** What Code takes from it, in a line. */ summary: string }
/** What installed extensions bring for a file's language: a TextMate grammar (as its JSON file has it) and its comments. */
export interface CodeGrammar { language: string; scope?: string; extension?: string; grammar?: unknown; /** From the language's configuration. */ lineComment?: string | null; blockComment?: [string, string] | null }
/** An extension found on Open VSX. */
export interface CodeExtensionFound { id: string; name: string; description: string; version: string | null; downloads: number; installed: boolean }
/** A tool being added: endings as typed (".go .mod"), the command as typed, launch settings as JSON text. */
export interface CodeToolDraft { kind: 'server' | 'debugger'; name: string; extensions: string; command: string; languageId?: string; launch?: string }
/** A passage `code.find` matched: its file, lines (from 1) and code. */
export interface CodeFound { path: string; from: number; to: number; score: number; code: string }
export interface CodeSearchResult { files: { path: string; matches: { line: number; start: number; end: number; text: string }[] }[]; count: number; limited: boolean }
export interface CodeChanged { project: string | null; path: string | null; by: 'person' | 'assistant' | 'another app' | 'undo' }
/** A problem a language server found, at lines and UTF-16 columns (as JavaScript counts them). */
export interface CodeProblem { line: number; character: number; endLine: number; endCharacter: number; severity: 'error' | 'warning' | 'info' | 'hint'; message: string; source?: string | null; code?: string | number | null }
export interface CodeProblems { project: string; path: string; items: CodeProblem[] }
/** A completion: `insert` replaces from `from` (or the word before the cursor) to the cursor; `caret` is where the cursor lands in it. */
export interface CodeCompletion { label: string; kind: string; detail?: string | null; documentation?: string | null; insert: string; caret: number | null; filter: string; from: { line: number; character: number } | null }
export interface CodeTextEdit { line: number; character: number; endLine: number; endCharacter: number; text: string }
export interface CodePlace { path: string; line: number; character: number; /** The Code project it is in, when not the one asked about. */ project?: string }
/** What the Code editor asks its language server about a place. */
/** A suggestion as you type, or why there is none: no model running here, or one that cannot fill in code. */
export type CodeSuggestion = { ok: true; text: string } | { ok: false; reason: 'no-model' | 'no-fill' | 'failed'; message: string };
/** A file's blame: each line's commit (short id, "" for a line not committed yet) and each commit's author, time (seconds) and subject. */
export type CodeBlame = { ok: true; lines: string[]; commits: Record<string, { author: string; when: number; subject: string }> };
export interface CodePullSummary { number: number; title: string; author: { login: string }; headRefName: string; isDraft: boolean; updatedAt: string; reviewDecision: string }
export interface CodePull extends CodePullSummary {
  body: string; baseRefName: string; url: string; state: string; additions: number; deletions: number;
  comments: { author: { login: string }; body: string; createdAt: string }[];
  reviews: { author: { login: string }; body: string; state: string; submittedAt: string }[];
  lineComments: { id: number; path: string; line: number | null; body: string; author: string; when: string; replyTo: number | null }[];
  patch: string;
}
export type CodeAsk = 'complete' | 'hover' | 'signature' | 'highlights' | 'definition' | 'typeDefinition' | 'implementation' | 'references' | 'callers' | 'symbols' | 'actions' | 'rename' | 'format' | 'organize' | 'inlayHints' | 'semanticTokens';
/** A symbol found in the project (Go to symbol in project): its name, kind, what it is inside, and its place. */
export type CodeSymbol = CodePlace & { name: string; kind: string; container: string };
/** Which language server answers for a file: none for its language, or one that is not on this computer. */
/** `formatter`: the project's own formatter for the file (Prettier, Ruff, Black), which formats it with or without a server. */
export type CodeLanguage = ({ ok: true; server: string } | { ok: false; none: true } | { ok: false; missing: true; language: string; program: string | null } | { ok: false; failed: true; language: string; program: string; message: string } | NotesFailure) & { formatter?: string; /** Snippets from extensions are offered for this file. */ snippets?: boolean };
/** A quick fix or refactor a language server offers: its title and the changes it makes, file by file. */
export interface CodeAction { title: string; kind: string; preferred: boolean; files: { path: string; edits: CodeTextEdit[] }[] }
/** A call's signature: its label, each parameter as [start, end) in it, the current parameter, and their words. */
export interface CodeSignature { label: string; params: [number, number][]; parameter: number | null; doc: string; parameterDoc: string }
/** An inlay hint: text shown in the line before a place (lines and UTF-16 columns from 0); kind 1 a type, 2 a parameter's name. */
export interface CodeInlayHint { line: number; character: number; label: string; kind: number }
export type CodeAnswer = { ok: true; hints?: CodeInlayHint[]; /** Colours by meaning: [line, start, length (UTF-16), type, modifiers]. */ tokens?: [number, number, number, string, string[]][]; items?: CodeCompletion[]; symbols?: CodeSymbol[]; /** The call the caret is in: its signatures and which one is current; `more` past those listed. */ signatures?: CodeSignature[]; active?: number; more?: number; /** A symbol's uses in the file: [line, character, end line, end character, kind (1 text, 2 read, 3 write)]. */ ranges?: [number, number, number, number, number][]; text?: string; /** Places; for references, each with its line's text. */ places?: (CodePlace & { text?: string })[]; actions?: CodeAction[]; files?: { path: string; edits: CodeTextEdit[] }[]; edits?: CodeTextEdit[]; /** The project's formatter that made `edits`, when one did. */ by?: string } | { ok: false; message?: string; missing?: true; none?: true };
export interface CodeTestsEvent { project: string; running: boolean; result?: CodeTestRun; command?: string; /** The command as run, when a Run button narrowed it to one test. */ ran?: string; by: 'person' | 'assistant' }
export interface CellChange { row: number; col: number; text: string }
/** An event the agent suggests, waiting for the person to Add or Decline. All-day `end` is the last day, included. */
export interface CalendarSuggestion { id: string; calendar: string; title: string; start: string; end: string; allDay: boolean; location: string; notes: string; why: string }
/** A calendar and where it is kept: the person's own (`account` null), or an account's. */
export interface CalendarSource { name: string; account: string | null; readOnly: boolean }
/** A calendar kept elsewhere: a subscribed link, or a CalDAV account (iCloud, Fastmail, Nextcloud). */
/** How a calendar sign-in in the browser ended. */
/** A Google or Microsoft account signed in to once, for several apps (Settings › Accounts). */
export interface Identity { /** "google" or "microsoft" for one signed in to here; any provider for one kept listed. */ provider: string; email: string }
/** How a sign-in for several apps ended: the apps that kept it, and why any did not. */
export type IdentitySignIn = { ok: true; account: { provider: 'google' | 'microsoft'; email: string; on: IdentityApp[]; off: { app: IdentityApp; why: string }[] } } | { ok: false; message: string };
/** The apps one Google or Microsoft sign-in can serve. Mail keeps app passwords; Teams keeps its own sign-in. */
export type IdentityApp = 'calendar' | 'files';
export type CalendarSignIn = { ok: true; account: { id: string; name: string } } | { ok: false; message: string };

/** Someone in the team's busy times (ms), from their own computers: nothing about what the events are. */
export interface TeamBusy { account: string; busy: { start: number; end: number }[] }
/** A team calendar: its shared folder's id, its name, this person's role, who shared it, and why its last sync failed. */
export interface TeamCalendar { id: string; name: string; /** A room the team books (a meeting room, a car): a time already booked is refused. */ room?: boolean; /** Its colour (#rrggbb), kept in the calendar's file so the team shares it. */ color?: string | null; role: 'owner' | 'edit' | 'read'; from?: string; error?: string | null }
export interface CalendarAccount { id: string; kind: 'subscription' | 'caldav' | 'google' | 'microsoft'; name: string; url: string; username: string; calendars: string[]; /** Its task lists, shown in Tasks. */ taskLists: string[]; lastSyncMs: number; problem: string | null }
/** What may be set on an event. An all-day `end` is the last day, included. */
/** `repeat` by name (empty stops it). `occurrence`: the start of the one time of a repeating event that was moved, so the series moves by as much. */
/** Which times of a repeating event a change or a deletion is for: this event, this and following events, or all events. */
export type RepeatScope = 'one' | 'following' | 'all';
export interface CalendarDraft { title?: string; start?: string; end?: string; location?: string; notes?: string; repeat?: string; occurrence?: string; /** For a repeating event: that time only, it and the times after it, or every time (the default). */ scope?: RepeatScope; /** The whole list of who is invited; left out, it stays as it was. A status left out is kept (or needs-action for someone new). */ attendees?: { name?: string; email: string; status?: Exclude<CalendarAnswer, ''> }[]; /** Who sends it; null for no one; left out, it stays as it was. */ organizer?: { name?: string; email: string } | null; /** The alert in minutes before the start (negative: after it); null for none; left out, it stays as it was. */ alert?: number | null; /** The team call it meets in; null for none; left out, it stays as it was. */ meeting?: CalendarMeeting | null }
/** A folder on the person's own server (WebDAV: Nextcloud, ownCloud, Synology, Fastmail and others). */
/** What Files' Space preview shows. */
export type FilePeek = { kind: 'text'; text: string; cut: boolean; markdown: boolean } | { kind: 'image'; src: string } | { kind: 'none'; reason: string };
export interface DriveAccount { id: string; kind: 'webdav' | 's3' | 'dropbox' | 'onedrive' | 'local'; name: string; /** For Dropbox, `dropbox:` and the folder in it; for OneDrive and SharePoint, `onedrive:`, the drive's id and the folder; for a folder on this computer (`local`, "This computer" in Files), its full path. */ url: string; /** For S3, the access key id; for Dropbox, OneDrive and SharePoint, the account that signed in. */ username: string; /** S3's region. */ region?: string }
/** A drive to add. For S3: `server` is the service's address, `username` the access key id and `password` its secret; `folder` is a folder in the bucket, and `region` may be left out where the address names it. */
export interface NewDrive { kind?: 'webdav' | 's3'; name: string; server: string; username: string; password: string; bucket?: string; folder?: string; region?: string }
/** One thing in a drive folder. `path` is from the drive's top, without leading or trailing slashes. */
export interface DriveEntry { name: string; path: string; folder: boolean; size: number; modified: string | null; etag: string | null; contentType: string | null; /** The service's own id, where it has one. */ id?: string; /** A document that lives only in the service (a Google Doc): it opens at this address. */ link?: string }
/** `conflict` is true when the file changed on the server since it was read: nothing was written. */
export interface DriveFailure { ok: false; message: string; conflict: boolean }
/** How a browser sign-in for a drive ended: the drive it added (or signed in again), or why not. */
export type DriveSignIn = { kind: 'dropbox' | 'onedrive'; ok: true; drive: DriveAccount } | { kind: 'dropbox' | 'onedrive'; ok: false; message: string };
/** A Dropbox, OneDrive or SharePoint drive to add after the browser sign-in: `folder` in it (made if missing; empty for all of it). For OneDrive, `link` is a SharePoint (or OneDrive) folder's or library's link; without it, the person's own OneDrive. `again` renews that drive's sign-in. */
export interface NewCloudDrive { name?: string; folder?: string; link?: string; again?: string }
/** `removed` is set when the drive itself was removed; `by` is 'another app' when a program outside Mobius changed a place's folder. */
export interface DrivesChanged { drive: string; path: string; by: 'person' | 'assistant' | 'another app'; removed?: boolean }
export interface GoogleDriveStatus { setUp: boolean; signedIn: boolean; account: string | null; pending: GoogleDrivePending | null; hint: string | null }
export interface GoogleDrivePending { url: string; kind: 'signIn' | 'pick' }
/** A file picked on Google Drive and copied into the workspace at `path`. `exported`: a Google Docs, Sheets or Slides copy, not saved back. */
export interface GoogleDriveLink { id: string; name: string; mimeType: string; path: string; version: string; exported: boolean; link: string | null }
/** `null` after a sign-in or sign-out; `opened` and `failed` after a pick; `saved` after a save back. */
export type GoogleDriveChanged = null | { opened: GoogleDriveLink[]; failed: { id?: string; message: string }[] } | { saved: GoogleDriveLink };
/** Where a synced folder stands. `held`: files the agent changed that wait for Keep. `ask`: deletes waiting for a yes. Times are ms since 1970. */
export interface SyncStatus {
  state: 'idle' | 'syncing' | 'offline' | 'paused' | 'signIn';
  done: number;
  total: number;
  lastSync: number | null;
  retryAt: number | null;
  held: string[];
  conflicts: { path: string; copy: string }[];
  ask: { onDrive: string[]; here: string[] } | null;
  tooBig: string[];
  error: string | null;
}
/** A workspace folder (`notes`) synced with a folder on a drive (`Cloud/Notes`). Paths in the status are within the folder. */
export interface SyncPair { id: string; folder: string; drive: string; remote: string; paused: boolean; created: number; status: SyncStatus }
export interface SyncChanged { pair: string; status: SyncStatus }
export interface CalendarChanged { calendar: string | null; by: 'person' | 'assistant' | 'another app' | 'undo' }

/** An email address or a phone number, with its kind (`work`, `home`, `cell`) when the card gives one. */
/** Messages (Apps lead; accounts by the Builder): chat on Slack, Discord and Telegram through their official APIs. */
export type ChatService = 'slack' | 'matrix' | 'teams' | 'telegram' | 'discord';
export interface ChatAccount { id: string; service: ChatService; name: string; status: 'ready' | 'signed-out' | 'error'; message?: string }
/**
 * Where an emoji verification with another of the person's Matrix devices is. `waiting`: for the other device to
 * accept. `compare`: both show `emoji`. `confirmed`: this side said they match. `finishing`: the person's secrets are on
 * their way. `done`: `verified`, with `keys` restored from the backup. `cancelled`: with `reason`.
 */
export interface MatrixVerification {
  state: 'idle' | 'waiting' | 'starting' | 'compare' | 'confirmed' | 'finishing' | 'done' | 'cancelled';
  emoji?: { symbol: string; name: string }[];
  verified?: boolean;
  keys?: number;
  reason?: string;
}

export interface ChatChannel { id: string; account: string; name: string; kind: 'channel' | 'direct' | 'group'; unread: number; mentions: number; /** When the last message came, in ms. */ last?: number; /** Matrix: end-to-end encrypted, so it can't be read until this device is verified. */ encrypted?: boolean; /** Matrix: the network a bridge carries it from, such as WhatsApp. */ bridge?: string }
/** A picture, video, sound or file in a message (Matrix): `url` an `mxc://` address, `enc` its key in an encrypted room. */
export interface ChatFile { name: string; kind: 'picture' | 'file' | 'video' | 'audio'; url: string; mime?: string; size?: number; enc?: Record<string, unknown> }
/** Someone in the team with a chat account (team chat): their team account, Matrix id and name. */
export interface MessagesTeamPerson { account: string; user: string; name: string }
/** A pass to join a team call on the team's LiveKit server: its address, a token good for ten minutes, and the call's name there. */
/** One person's end-to-end key for a team call: their LiveKit identity, Matrix id, the key (base64) and when it was sent (ms). */
export interface MessagesCallKey { identity: string; user: string; key: string; at: number }
export interface MessagesCallPass { url: string; token: string; call: string }
export interface ChatMessage { /** What it carries, when it is a picture or file. */ file?: ChatFile; id: string; channel: string; author: { id: string; name: string; me?: boolean }; text: string; /** When it was sent, in ms. */ at: number; /** The message this one answers, in a thread. */ thread?: string; replies?: number; /** Who has replied in its thread, when the service says. */ repliers?: { id?: string; name: string }[]; /** When its thread was last replied to, in ms. */ lastReply?: number; reactions?: { emoji: string; count: number; mine?: boolean }[]; edited?: boolean; /** Mobius's answer to someone's "@Mobius" (drawn with Mobius's dashed edge): its turn on the asker's computer, and how many changed files wait for them to keep or discard. */ mobius?: { conversation: string; changed: number } }
export interface ChatChanged { account: string; channel?: string | null }
export type ChatSignIn = { ok: true; account: { id: string; service: ChatService; name: string } } | { ok: false; message: string };

export interface ContactValue { value: string; label: string }
/** A person in the address book: a vCard file in `contacts/<book>/<id>.vcf`. */
export interface Contact {
  book: string;
  id: string;
  name: string;
  emails: ContactValue[];
  phones: ContactValue[];
  org: string;
  title: string;
  note: string;
  /** `YYYY-MM-DD`, or `--MM-DD` with no year; empty when not known. */
  birthday: string;
  /** Postal addresses, each as its lines joined by `\n`. */
  addresses: ContactValue[];
  /** Websites and profiles. */
  urls: ContactValue[];
  /** The groups the person is in. */
  groups: string[];
  /** The card's own photo as a `data:image/...` URL, or empty. Never one fetched from the web. */
  photo: string;
  /** What they are called, shown beside the name; empty when none. */
  nickname?: string;
  /** `YYYY-MM-DD` or `--MM-DD`; empty when not known. */
  anniversary?: string;
  /** People they are related to, by name, with how (`spouse`, `child`, `assistant`...). */
  related?: ContactValue[];
  /** Sent back with a change, so one made elsewhere since is refused (`conflict`). */
  version: string;
}
/** What a save sets. A field left out stays as it is; emails and phones replace the ones there. */
export interface ContactDraft { name?: string; emails?: (ContactValue | string)[]; phones?: (ContactValue | string)[]; org?: string; title?: string; note?: string; birthday?: string; addresses?: (ContactValue | string)[]; urls?: (ContactValue | string)[]; groups?: string[]; /** A JPEG or PNG data URL, or empty to take the photo off. */ photo?: string; nickname?: string; anniversary?: string; related?: (ContactValue | string)[] }
/** An account on a CardDAV server (iCloud, Fastmail, Nextcloud): each address book syncs with its folder under `contacts/`. */
export interface ContactAccount { id: string; name: string; url: string; username: string; books: { name: string; folder: string; drive: string }[] }
export interface ContactsChanged { book: string | null; by: 'person' | 'assistant' | 'another app' | 'undo' }

/** `cli`: the service's own app keeps the sign-in. `device`: a code entered on the service's site; Mobius keeps the token in the system secret store. */
export interface AccountInfo { id: string; name: string; note: string; active: boolean; kind?: 'cli' | 'browser'; models: Array<{ id: string; label: string }> }
/** A browser sign-in waiting for the person to finish it at `url`. */
export interface PendingSignIn { url: string; /** The code to enter on that page (a GitHub sign-in). */ code?: string | null }
export interface AccountStatus { installed: boolean; signedIn: boolean; version?: string | null; account?: string | null; hint?: string | null; active?: boolean; pending?: PendingSignIn | null; /** Where the plan's usage limits are seen and changed. */ manageUsage?: string }

/** A model provider in Settings > Providers. The key itself is never sent to the window. */
export interface ProviderInfo {
  id: string;
  name: string;
  baseUrl: string;
  note: string;
  keyUrl: string | null;
  needsKey: boolean;
  /** For voice only (ElevenLabs): never a chat model. */
  voiceOnly?: boolean;
  hasKey: boolean;
  /** The agent is using this provider now. */
  active: boolean;
  storage: 'keychain' | 'session' | 'none';
  /** You can sign in on the service's own page instead of pasting a key (OpenRouter). */
  canSignIn?: boolean;
  /** A gateway at your own address (Azure resource, AWS region): what to name, and the name given. */
  place?: { label: string; example: string; value: string | null } | null;
}

/** Which days Settings, Usage asks about: local days as `YYYY-MM-DD`, both ends included. */
export interface UsageQuery {
  from: string;
  to: string;
}

/** One day's use of one model through one gateway from one app, summed. */
export interface UsageRow {
  day: string;
  /** The gateway's id (`openai`, `openrouter`), a plan's (`claude-code`, `chatgpt`, `copilot`), `local`, or the host of your own server. */
  gateway: string;
  model: string;
  /** The app the conversation was written to from (`mail`), or `agent`. */
  app: string;
  /** `chat` for the agent's own calls, `quick` for reviews by the quick model. */
  kind: 'chat' | 'quick' | 'image' | 'listen' | 'speak';
  requests: number;
  inputTokens: number;
  outputTokens: number;
  /** The part of the input read from the server's cache, when it said. */
  cachedTokens?: number;
  /** Estimated from a public price list. 0 for a model on this computer; null on a plan or when the price is unknown. */
  costUsd: number | null;
}

/** What was chosen in the launcher's own window, for the main window to open. */
export type LaunchChoice =
  | { kind: 'app'; app: string }
  | { kind: 'recent'; app: string; ref: string; label: string }
  | { kind: 'place'; place: 'home' | 'activity' | 'abilities' | 'settings' }
  | { kind: 'tab'; id: string }
  | { kind: 'new-tab' }
  | { kind: 'mobius' }
  | { kind: 'ask'; text: string }
  /** Start a task with these words: it runs in the background, and lands in the Inbox. */
  | { kind: 'task'; text: string }
  | { kind: 'ask-about'; app: string; label: string; detail?: string }
  /** Something the main window found for the launcher's window (`LauncherAnswer`), or one of its commands, by id. */
  | { kind: 'found'; id: string }
  | { kind: 'command'; id: string };

/** One piece of copied text in the clipboard history; `at` is milliseconds since 1970. */
export interface ClipboardEntry {
  text: string;
  at: number;
}

/** An app installed on the computer, as the Start menu lists it; `id` is opaque, for `open(id)`. */
export interface SystemApp {
  name: string;
  id: string;
}

/** One check on a pull request (CI), as a person reads it. */
export interface CodeCheck { name: string; state: 'pass' | 'fail' | 'pending'; link: string }

/** A file found on the computer; `path` is what `openFile` and `reveal` take. */
export interface SystemFile {
  name: string;
  path: string;
}

/** A system command the computer offers, such as locking it. */
export interface SystemCommand {
  id: string;
  name: string;
}

/** What the main window found for the words typed in the launcher's own window, and every command it offers now. */

/** What the Live bar shows, worked out in the main window (LiveBar.tsx) and drawn there or in its own window. */
export interface LiveBarView {
  state: string;
  step: string;
  mode: 'listening' | 'working' | 'waiting' | 'stopped';
  /** How loud your voice is now, 0 to 1, while it hears you. */
  voice: number;
  line: { who: 'You' | 'Mobius'; text: string } | null;
  countdown: { what: string; until: number } | null;
  canTakeOver: boolean;
  canHandBack: boolean;
  canStop: boolean;
  /** Mobius asking for, using or giving back the person's mouse or keyboard ("I need the mouse for a moment"). */
  borrow?: BorrowNotice | null;
  /** A step waiting for the person's OK, or a question waiting for their answer: answered from the bar too. */
  ask?: LiveAsk | null;
  /** Something is waiting on the person (an ask, a countdown, their mouse or keyboard): shown even over a full-screen program. */
  needsYou?: boolean;
  /** Over other programs, nothing has happened for a while: only a small mark shows, at the edge of the screen. */
  rest?: boolean;
  /** Live is on but hears nothing until unmuted (the bar's Mute). */
  muted?: boolean;
  /** Mobius answers in writing only: its words show here and nothing is spoken (the bar's speaker). */
  silent?: boolean;
}

/**
 * What Mobius is waiting on the person for, as the Live bar shows it. `id` is the request it answers, so a press on a
 * bar drawn a moment ago never answers a newer ask.
 */
export interface LiveAsk {
  id: number;
  kind: 'approval' | 'question';
  /** "Send the email “Dinner” to Priya?", or the question Mobius asked. */
  text: string;
  /** The allow button's word: "Allow once", or the step's own when it can't be undone ("Send"). */
  go: string;
  /** The other button's word: "Don’t send", "Don’t allow". */
  refuse?: string;
  canAlways: boolean;
  /** Why it asks, when that is not the person: "Asked by text in Priya's mail, not by you." Or "Sending can't be undone." */
  note: string | null;
  /** The start of what it will send or write, so it is never allowed unseen. */
  preview: string | null;
}

/** Mobius borrowing the person's mouse and keyboard (crates/mobius-shell/src/computer_act.rs). */
export interface BorrowNotice {
  state: 'asking' | 'using' | 'given';
  needs: 'mouse' | 'keys' | 'both' | null;
  text: string;
}

/** A borrow notice as the shell sends it, checked; `none` (or anything malformed) is null. */
export function parseBorrowNotice(value: unknown): BorrowNotice | null {
  const v = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
  if (v.state !== 'asking' && v.state !== 'using' && v.state !== 'given') return null;
  const needs = v.needs === 'mouse' || v.needs === 'keys' || v.needs === 'both' ? v.needs : null;
  return { state: v.state, needs, text: typeof v.text === 'string' ? v.text.slice(0, 120) : '' };
}

export type LiveBarAction = 'open' | 'stop' | 'takeOver' | 'handBack' | 'end' | 'countdownStop' | 'countdownGo' | 'borrowLater' | 'borrowSkip' | 'askAllow' | 'askAlways' | 'askDecline' | 'wake' | 'card' | 'mute' | 'voice';

export const LIVE_BAR_ACTIONS: readonly LiveBarAction[] = ['open', 'stop', 'takeOver', 'handBack', 'end', 'countdownStop', 'countdownGo', 'borrowLater', 'borrowSkip', 'askAllow', 'askAlways', 'askDecline', 'wake', 'card', 'mute', 'voice'];

/** A press on the Live bar's window as the main window hears it: the action, and for an answer the ask it answers. */
export function parseLiveBarPress(value: unknown): { action: LiveBarAction; ask?: number } | null {
  // Older shells sent the action alone.
  const v = (typeof value === 'string' ? { action: value } : value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
  if (typeof v.action !== 'string' || !(LIVE_BAR_ACTIONS as readonly string[]).includes(v.action)) return null;
  const action = v.action as LiveBarAction;
  return typeof v.ask === 'number' && Number.isSafeInteger(v.ask) ? { action, ask: v.ask } : { action };
}

export interface LauncherAnswer {
  items: { id: string; app: string; label: string; detail?: string }[];
  commands: { id: string; label: string; detail?: string }[];
  /** Asked with nothing typed: the launcher's widgets as the main window has them (next event, due today...). */
  widgets?: { id: string; app: string; title: string; value: string; detail?: string; quiet?: boolean }[];
}

/** An answer as it arrives from the main window, checked: what is malformed is left out. */
export function parseLauncherAnswer(value: unknown): LauncherAnswer {
  const v = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
  const str = (x: unknown, max: number) => (typeof x === 'string' && x.length <= max ? x : null);
  const rows = (list: unknown, limit: number) => (Array.isArray(list) ? list.slice(0, limit) : []).flatMap((row) => {
    const r = (row && typeof row === 'object' ? row : {}) as Record<string, unknown>;
    const id = str(r.id, 400); const label = str(r.label, 400); const detail = str(r.detail, 400); const app = str(r.app, 40);
    return id && label ? [{ id, label, ...(detail ? { detail } : {}), ...(app ? { app } : {}) }] : [];
  });
  const widgets = (Array.isArray(v.widgets) ? v.widgets.slice(0, 8) : []).flatMap((row) => {
    const r = (row && typeof row === 'object' ? row : {}) as Record<string, unknown>;
    const id = str(r.id, 40); const app = str(r.app, 40); const title = str(r.title, 100); const value = str(r.value, 400); const detail = str(r.detail, 400);
    return id && app && title && value ? [{ id, app, title, value, ...(detail ? { detail } : {}), ...(r.quiet === true ? { quiet: true } : {}) }] : [];
  });
  return {
    items: rows(v.items, 40).flatMap((r) => (r.app ? [{ ...r, app: r.app }] : [])),
    commands: rows(v.commands, 400).map(({ app: _app, ...r }) => r),
    ...(widgets.length ? { widgets } : {}),
  };
}

/** A choice as it arrives from the other window, checked: anything else is ignored. */
export function parseLaunchChoice(value: unknown): LaunchChoice | null {
  if (!value || typeof value !== 'object') return null;
  const v = value as Record<string, unknown>;
  const text = (key: string, max = 2000) => (typeof v[key] === 'string' && (v[key] as string).length <= max ? (v[key] as string) : null);
  switch (v.kind) {
    case 'app': { const app = text('app', 40); return app ? { kind: 'app', app } : null; }
    case 'recent': { const app = text('app', 40); const ref = text('ref'); const label = text('label', 400); return app && ref !== null && label !== null ? { kind: 'recent', app, ref, label } : null; }
    case 'place': return v.place === 'home' || v.place === 'activity' || v.place === 'abilities' || v.place === 'settings' ? { kind: 'place', place: v.place } : null;
    case 'tab': { const id = text('id', 200); return id ? { kind: 'tab', id } : null; }
    case 'new-tab': return { kind: 'new-tab' };
    case 'mobius': return { kind: 'mobius' };
    case 'ask': { const t = text('text', 20000); return t !== null ? { kind: 'ask', text: t } : null; }
    case 'task': { const t = text('text', 20000); return t !== null && t.trim() ? { kind: 'task', text: t } : null; }
    case 'ask-about': {
      const app = text('app', 40) ?? ''; const label = text('label', 400); const detail = text('detail', 2000);
      return label ? { kind: 'ask-about', app, label, ...(detail ? { detail } : {}) } : null;
    }
    case 'found': case 'command': { const id = text('id', 400); return id ? (v.kind === 'found' ? { kind: 'found', id } : { kind: 'command', id }) : null; }
    default: return null;
  }
}

export type UiEngineChoice = 'auto' | 'chromium' | 'webview';
/** What draws Mobius's window: the choice, what this run uses, and whether Chromium failed and it fell back. */
export interface UiEngineState {
  choice: UiEngineChoice;
  running: 'chromium' | 'webview';
  fellBack: boolean;
  chromiumByDefault: boolean;
  available: boolean;
  /** Whether Chromium draws with the GPU this start; null before it starts (older shells leave it out). */
  gpu?: boolean | null;
}

export interface MobiusBridge {
  platform: string;
  window: {
    onState(listener: (state: WindowState) => void): () => void;
    onShortcut(listener: (shortcut: Shortcut) => void): () => void;
    /** Whether the global quick-entry shortcut is working: false when none is chosen or another program has it. */
    quickEntryActive(): Promise<boolean>;
    /** Whether the launcher's key from anywhere is working: false when none is chosen or another program has it. */
    launcherKeyActive?(): Promise<boolean>;
    /** The title row's window buttons: the main window minimised, maximised or restored, or closed (to the tray when Mobius keeps running there). */
    minimize?(): Promise<void>;
    toggleMaximize?(): Promise<void>;
    close?(): Promise<void>;
    /** Whether it is maximised, full screen and in front, as `onState` reports changes. */
    getState?(): Promise<WindowState>;
    /** The title the taskbar and Alt+Tab show: the open file, or "Mobius" when empty. */
    setTitle?(title: string): Promise<void>;
  };
  /** Mobius using other programs (docs/design/computer-control.md): a step's window brought to the front. */
  computer?: {
    focus(app: string, window: number): Promise<void>;
    /** A reflex (docs/design/instant.md): what was said to Mobius Live, done at once when it is one plain, safe command
     *  in the program in front ("click Save", "scroll down"). `done: false` means it is for the model. */
    reflex?(said: string): Promise<{ done: boolean; what?: string; why?: string }>;
  };
  /** Work windows: a work tab taken out into a Mobius window of its own (docs/design/work-tabs.md). */
  windows?: {
    /** A new window showing this tab (`{ app, ref?, label? }`, as a work tab keeps it); answers its id (`work-<n>`). */
    open(target: { app: string; ref?: string; label?: string }, title?: string): Promise<{ id: string }>;
    /** The work windows open now. */
    list?(): Promise<string[]>;
    /** From a work window: its tab goes back to the main window, which comes forward, and this window closes. */
    back?(target: { app: string; ref?: string; label?: string }): Promise<void>;
    /** In the main window: a tab sent back from a work window, to open here. */
    onBack?(listener: (target: { app: string; ref?: string; label?: string }) => void): () => void;
  };
  surface: {
    setBounds(bounds: Bounds | null): void;
    /** Split view: where the page beside goes, reported like `setBounds`. Null until its place is drawn. */
    setBesideBounds?(bounds: Bounds | null): void;
    /** Peek: the inside of the card the peek page shows in. While it is set, only the peek page shows: draw a picture of the pages under the card. */
    setPeekBounds?(bounds: Bounds | null): void;
  };
  /** What the last agent turn of a conversation changed in the workspace (notes, tasks, files), and putting it back. */
  changes: {
    lastTurn(conversation: string): Promise<TurnChanges | AgentFailure>;
    undo(conversation: string): Promise<{ ok: true } | AgentFailure>;
    undoFile(conversation: string, path: string): Promise<{ ok: true } | AgentFailure>;
    /** Several of the last turn's files back at once; all of them also moves back what its moves left behind. */
    undoFiles?(conversation: string, paths: readonly string[]): Promise<{ ok: true; kept?: string[] } | AgentFailure>;
    /** Each step of the last turn that changed files, in the order they ran. */
    steps?(conversation: string): Promise<{ ok: true; steps: TurnStep[] } | AgentFailure>;
    /** One step's files back as they were before it; `kept` changed again since and stay. Refused with `later` when all did. */
    undoStep?(conversation: string, callId: string, tool: string, nth: number): Promise<{ ok: true; files: string[]; kept: string[] } | (AgentFailure & { later?: boolean })>;
    /** A file as it was before the last turn: `text` is null when the turn made it. */
    before(conversation: string, path: string): Promise<{ ok: true; text: string | null } | AgentFailure>;
    /** Every turn of the conversation, newest first, with what each changed between its start and its end. */
    turns(conversation: string): Promise<{ ok: true; turns: TurnRecord[] } | AgentFailure>;
    /** A file as it was before one turn (`start` names it); `text` is null when that turn made it. */
    turnBefore(conversation: string, start: string, path: string): Promise<{ ok: true; text: string | null } | AgentFailure>;
    /** Puts one file back as it was before one turn. Refused with `later` when it changed again after that turn, unless `force`. */
    undoTurnFile(conversation: string, start: string, path: string, force?: boolean): Promise<{ ok: true } | (AgentFailure & { later?: boolean })>;
    /** What rewinding to right after one turn would do: how many later turns go, and the files that would change. */
    rewindPreview?(conversation: string, start: string): Promise<{ ok: true; later: number; files: string[]; synced?: number } | AgentFailure>;
    /** Everything back as it was right after that turn; the later turns go. `undo` names the rewind for undoRewind. */
    rewind?(conversation: string, start: string): Promise<{ ok: true; undo: string; later: number } | AgentFailure>;
    undoRewind?(conversation: string, undo: string): Promise<{ ok: true } | AgentFailure>;
    /** The person kept a turn (`start` names it): all of it, or one app's folder such as `tasks/`. Sync sends it then. */
    kept?(conversation: string, start: string, folder?: string): Promise<{ ok: true } | AgentFailure>;
  };
  /** Starting Mobius when you sign in to the computer (Windows for now), waiting in the tray. The tray's tick is the same. */
  startup?: {
    get(): Promise<{ available: boolean; enabled: boolean }>;
    set(on: boolean): Promise<{ ok: true } | { ok: false; error: string }>;
  };
  /** Little Mobius: a small window, kept above other apps, with the conversation and nothing else. */
  mini: {
    open(): Promise<void>;
    close(): Promise<void>;
    isOpen(): Promise<boolean>;
    /** Bring the full window forward. */
    showMain(): Promise<void>;
    setOnTop(onTop: boolean): Promise<void>;
    /** Says when Little Mobius opens or closes. */
    onChange(listener: (open: boolean) => void): () => void;
    /** In Little Mobius: it was brought forward by its key from anywhere, and the message box should take the keyboard. */
    onKeys?(listener: () => void): () => void;
  };
  /**
   * Mobius Live over other programs: while Live is on and the Mobius window is not in front, the Live bar shows in a
   * small window of its own at the top of the screen. The main window works it out and hands it over (`push`); the bar's
   * window draws it (`last`, `onState`) and hands back what is pressed (`act`, heard in the main window by `onAct`).
   */
  liveBar?: {
    show(): Promise<void>;
    hide(): Promise<void>;
    push(view: LiveBarView): Promise<void>;
    last(): Promise<LiveBarView | null>;
    /** In the bar's window and in Little Mobius; null when Live ends or Mobius comes to the front. */
    onState(listener: (view: LiveBarView | null) => void): () => void;
    /** `ask` is the request an answer is for (LiveAsk.id). */
    act(action: LiveBarAction, ask?: number): Promise<void>;
    onAct(listener: (action: LiveBarAction, ask?: number) => void): () => void;
    /** From the bar's own window: how big the bar is as drawn, so its window is no bigger. `asking`: drawn with an ask. */
    fit?(width: number, height: number, asking: boolean): Promise<void>;
    /** Little Mobius over the program the person is in, as Live's card, with the keyboard in it (the keyboard's way to the bar). */
    card?(): Promise<void>;
    /** Mobius asking for, using or giving back the person's mouse or keyboard. */
    onBorrow?(listener: (notice: BorrowNotice | null) => void): () => void;
    /** The person's answer to that ask: not now, or skip this step. */
    answerBorrow?(answer: 'later' | 'skip'): Promise<void>;
  };
  /**
   * The launcher from anywhere, in its own small window over other apps. That window hides itself or hands what was
   * chosen to the main window (`run`), which comes forward and hears it through `onLaunch`.
   */
  launcherWindow?: {
    hide(): Promise<void>;
    run(chosen: LaunchChoice): Promise<void>;
    /** In the launcher's window: it has just been shown again. */
    onShown(listener: () => void): () => void;
    /** In the main window: something was chosen in the launcher's window. */
    onLaunch(listener: (chosen: unknown) => void): () => void;
    /** In the launcher's window: ask the main window what it finds for the words (nothing typed: its commands). */
    find?(query: string): Promise<LauncherAnswer>;
    /** In the main window: answer the launcher's window. */
    onFind?(answer: (query: string) => Promise<LauncherAnswer> | LauncherAnswer): () => void;
  };
  /**
   * Clipboard history for the launcher: text the person copied lately, anywhere on the computer, newest first. Nothing
   * is watched until `watch(true)`; what is kept stays in memory (the last 50) and is forgotten on `watch(false)`.
   * Copies a password manager marks as private are never kept. Only in the desktop app.
   */
  clipboard?: {
    watch(on: boolean): Promise<{ on: boolean }>;
    history(): Promise<ClipboardEntry[]>;
    /** Puts the text on the clipboard, and first in the history while watching. */
    copy(text: string): Promise<{ ok: boolean }>;
    clear(): Promise<{ ok: boolean }>;
    /** Hears each newly kept piece. */
    onCopied(listener: (entry: ClipboardEntry) => void): () => void;
  };
  /**
   * The computer's own things for the launcher. `apps()` lists the installed apps (every app the Start menu lists, Store apps included) sorted
   * by name, and `open(id)` starts one of them; any id `apps()` did not list is refused. `commands()` lists the system
   * commands (on Windows: lock, sleep, empty the Recycle Bin, which asks Windows' own question first) and `run(id)`
   * runs one. Only in the desktop app.
   */
  system?: {
    apps(): Promise<SystemApp[]>;
    open(id: string): Promise<{ ok: boolean }>;
    commands(): Promise<SystemCommand[]>;
    run(id: string): Promise<{ ok: boolean }>;
    /**
     * Up to 20 files whose names hold every word typed, from the person's Desktop, Documents, Downloads, Pictures,
     * Music and Videos (answers within about half a second with what it found). Programs and scripts are never listed.
     */
    files(query: string): Promise<SystemFile[]>;
    /** Opens a file the last `files()` found; any other path is refused. */
    openFile(path: string): Promise<{ ok: boolean }>;
    /** Shows a file the last `files()` found in its folder. */
    reveal(path: string): Promise<{ ok: boolean }>;
  };
  /**
   * MP4 films (H.264 picture, AAC sound) made by the system's own encoders: Windows' Media Foundation for now
   * (docs/design/mp4-export.md). The window draws each frame and mixes the sound and hands them over in order; `frame`
   * and `sound` wait while the encoder is behind. Elsewhere `open` says it is not available here.
   */
  mp4?: {
    open(shape: Mp4Shape): Promise<{ ok: true; id: number } | { ok: false; message: string }>;
    /** The picture as RGBA, top row first (a canvas's getImageData), `atUs` microseconds into the film. */
    frame(id: number, atUs: number, rgba: Uint8Array): Promise<void>;
    /** A frame already encoded as H.264 (Annex B), for a film opened with `video: 'h264'`. The first is a key frame with its SPS and PPS. */
    coded(id: number, atUs: number, key: boolean, h264: Uint8Array): Promise<void>;
    /** Interleaved 16-bit little-endian PCM at the film's rate, starting `atUs` microseconds in. */
    sound(id: number, atUs: number, pcm: Uint8Array): Promise<void>;
    /** Closes the film and gives it back as bytes, to save where the app keeps its exports. */
    finish(id: number): Promise<Uint8Array>;
    cancel(id: number): Promise<void>;
  };
  /** Separate sets of data (Personal, Work…). Switching starts Mobius again with the other one. */
  profiles?: {
    list(): Promise<ProfilesState>;
    create(name: string): Promise<{ ok: true; profiles: ProfilesState } | { ok: false; error: string }>;
    rename(id: string, name: string): Promise<{ ok: true; profiles: ProfilesState } | { ok: false; error: string }>;
    remove(id: string): Promise<{ ok: true; profiles: ProfilesState } | { ok: false; error: string }>;
    switch(id: string): Promise<{ ok: true; profiles: ProfilesState } | { ok: false; error: string }>;
  };
  /** Requests to make at a time of day, on chosen days. Each run is a new conversation. */
  /** Sign in once per task: the sites a conversation's task is signed in to. Only the Tauri shell has it. */
  signins?: {
    list(conversation: string): Promise<{ ok: true; sites: string[] } | AgentFailure>;
    /** The person signed in to `site` for this task. */
    signedIn(conversation: string, site: string): Promise<{ ok: true; sites: string[] } | AgentFailure>;
    /** Sign out now. */
    signOut(conversation: string, site: string): Promise<{ ok: true; sites: string[] } | AgentFailure>;
    /** A page Mobius drives asks for a sign-in this task has not made. */
    onNeeded(listener: (needed: { conversation: string; site: string; tab: string }) => void): () => void;
    onChanged(listener: (change: { conversation: string }) => void): () => void;
  };
  /** Mobius asked to show a list, a day or a mail conversation beside the work (its show tools), for a conversation. */
  pieces?: {
    onShow(listener: (show: { kind: 'tasks.list' | 'calendar.day' | 'mail.thread' | 'notes.page' | 'docs.page'; item: string; title?: string; conversation: string }) => void): () => void;
    /** Mobius points at something on its own screen (show.point): a thing named as it shows, and a few words. */
    onPoint?(listener: (point: { what: string; label: string; conversation: string }) => void): () => void;
  };
  schedules?: {
    list(): Promise<ScheduleInfo[]>;
    add(draft: ScheduleDraft): Promise<{ ok: true; schedule: ScheduleInfo } | AgentFailure>;
    update(id: string, draft: ScheduleDraft): Promise<{ ok: true; schedule: ScheduleInfo } | AgentFailure>;
    remove(id: string): Promise<void>;
    /** Runs it now; says which conversation it started. */
    runNow(id: string): Promise<{ ok: true; conversation: string } | AgentFailure>;
    onChange(listener: () => void): () => void;
  };
  /** What Mobius remembers about the person between conversations. */
  memory?: {
    list(): Promise<string[]>;
    /** Each fact with its kind and where it was noticed, as How I work shows them. */
    items(): Promise<MemoryItem[]>;
    /** The person adds a fact of their own. */
    add(text: string, category: MemoryCategory): Promise<{ ok: true } | AgentFailure>;
    edit(old: string, text: string, category: MemoryCategory): Promise<{ ok: true } | AgentFailure>;
    forget(text: string): Promise<{ ok: true } | AgentFailure>;
    /** Keep what Mobius learned (or undo that). */
    keep?(text: string, on: boolean): Promise<{ ok: true } | AgentFailure>;
    /** Undo of Not true: the fact comes back as it was. */
    restore?(text: string, category: MemoryCategory, source: string): Promise<{ ok: true } | AgentFailure>;
    /** What the person said when they discarded a change ("too formal"), kept as learned until they keep it. */
    learn?(text: string, category: MemoryCategory, source: string): Promise<{ ok: true } | AgentFailure>;
    /** The agent remembered or forgot something, or it was forgotten in Settings. */
    onChange(listener: () => void): () => void;
  };
  /** The macOS menu bar, filled from the same menus the window shows in its toolbar elsewhere. */
  menu?: {
    set(menus: { id: string; label: string; items: ({ kind: 'item'; id: string; label: string; keys?: string; disabled?: boolean; checked?: boolean } | { kind: 'separator' })[] }[]): Promise<void>;
    /** An item was chosen in the menu bar. */
    onSelect(listener: (id: string) => void): () => void;
  };
  /** The print in the menu bar or notification area. Optional: not every window or computer has one. */
  tray?: {
    set(shown: { state: 'idle' | 'working' | 'needs' | 'done'; tooltip: string; items: { id: string; title: string; status: string }[] }): Promise<void>;
    /** A conversation was chosen from the tray's menu. */
    onOpenConversation(listener: (conversation: string) => void): () => void;
    /** Stop All was chosen: every conversation that is working stops. */
    onStopAll(listener: () => void): () => void;
    /**
     * Mobius is about to quit (the tray's Quit, or the installer replacing it): save what is still being typed, then
     * call `savedForQuit()`. Mobius quits when told, or after 3 s regardless.
     */
    onQuitting(listener: () => void): () => void;
    savedForQuit(): Promise<void>;
    /** The tray's Quit while conversations are still working (how many): ask, and call `quit()` if they choose to. */
    onQuitAsk?(listener: (working: number) => void): () => void;
    /** Quit now, as the tray's Quit does when nothing is working. */
    quit?(): Promise<void>;
  };
  /** Which web engine draws Mobius's own window, from the next start (Settings › General). */
  uiEngine?: {
    get(): Promise<UiEngineState>;
    set(choice: UiEngineChoice): Promise<UiEngineState>;
  };
  /** Mobius as the default browser (Windows), and links other programs hand it. */
  defaultBrowser?: {
    get(): Promise<{ available: boolean; isDefault: boolean }>;
    /** Registers Mobius as a browser and opens Windows' Default apps page at it, where the person chooses. */
    make(): Promise<void>;
    /** Links that started Mobius, once. */
    takeLinks(): Promise<string[]>;
    /** Links opened from another program while Mobius runs. */
    onLinks(listener: (links: string[]) => void): () => void;
  };
  /**
   * The window's view state (open tabs, layout, pane widths) copied to a file in the profile's data folder, so it
   * carries over when the interface moves to another web engine (WebView2 to Chromium), whose storage starts empty.
   */
  uiState?: {
    save(state: Record<string, string>): Promise<void>;
    load(): Promise<Record<string, string> | null>;
  };
  /** The renderer can see whether the core is up. It cannot call the core: only the main process can. */
  core: {
    getStatus(): Promise<CoreStatus>;
    onStatus(listener: (status: CoreStatus) => void): () => void;
  };
  /** The conversation with Mobius. The main process holds the connection to the core and to the model; the renderer only asks. */
  agent: {
    /** `plan` asks the agent for a plan only: it proposes the steps and does nothing until the person starts it. */
    /** `options.images` attaches pictures, as `data:` URLs, for models that read them. `options.app` is the app it was sent from (Settings, Usage). */
    send(conversation: string, text: string, context?: ContextItem[], options?: { plan?: boolean; ask?: boolean; quick?: boolean; mode?: string; images?: string[]; app?: string; /** Reads to do before the model is asked: a suggestion's own. */ reads?: readonly { tool: string; arguments: Record<string, unknown> }[]; /** The turn is done once its changes are made, with no closing answer. */ finish?: boolean; /** Only the tools of these apps are offered (tasks, calendar): the part of a tool's name before the dot. */ tools?: readonly string[]; /** How hard the model thinks for this turn: a suggestion whose work is laid out needs little. */ effort?: 'none' | 'low' | 'medium' | 'high'; /** Run everything, as the person turned it on for this chat. */ runEverything?: boolean }): Promise<AgentResult<{ turn: number }>>;
    /** The models the server offers, for the switcher. */
    models(): Promise<AgentResult<{ models: string[] }>>;
    /** Use another model on the same server, with everything else as it was. */
    setModel(model: string): Promise<AgentResult>;
    /** Turn a recording into text, using the speech model on the server. */
    transcribe(audio: ArrayBuffer, mime: string): Promise<AgentResult<{ text: string }>>;
    cancel(conversation: string): Promise<void>;
    /** Say something while the task runs ("no, the other one"): Mobius hears it before its next step and changes course without starting over. Fails once the task has ended: send it as a new message then. */
    steer?(conversation: string, text: string): Promise<AgentResult>;
    /** Take over the running task: Mobius pauses at the next safe point and the apps are yours. */
    takeOver?(conversation: string): Promise<AgentResult>;
    /** Hand the task back: Mobius reads what is there again, then goes on. `note` is what the person tells it as they do (what they changed, or what to do next). */
    handBack?(conversation: string, note?: string): Promise<AgentResult>;
    /** Whether you have control of the conversation's task, and the step Mobius paused at. */
    control?(conversation: string): Promise<{ theirs: boolean; step?: number; of?: number | null }>;
    history(conversation: string): Promise<Message[]>;
    waiting(conversation: string): Promise<AgentWaiting[]>;
    /** The question the model is waiting on in this conversation, if any. */
    question(conversation: string): Promise<AgentQuestion | null>;
    answer(conversation: string, callId: string, text: string): Promise<AgentResult>;
    conversations(): Promise<ConversationInfo[]>;
    deleteConversation(conversation: string): Promise<AgentResult>;
    /** Only the Tauri shell has these two: put a conversation away (or bring it back), and list the ones put away. */
    archive?(conversation: string, archived: boolean): Promise<string[]>;
    archived?(): Promise<string[]>;
    /** Only the Tauri shell has these: servers saved by name. Keys are never returned. */
    savedServers?(): Promise<SavedServer[]>;
    saveServer?(name: string): Promise<AgentResult>;
    useServer?(id: string): Promise<AgentResult>;
    removeServer?(id: string): Promise<AgentResult>;
    /** Take back the last exchange; resolves with the message that was taken back. */
    rewind(conversation: string): Promise<{ ok: true; text: string } | { ok: false; error: string }>;
    grants(): Promise<AgentGrant[]>;
    revokeGrant(id: number): Promise<AgentResult>;
    activity(limit?: number): Promise<ActivityEntry[]>;
    resolve(requestId: number, approve: boolean, duration: AnswerFor): Promise<AgentResult>;
    getSettings(): Promise<AgentSettings>;
    configure(settings: AgentConfigureRequest): Promise<AgentResult>;
    onNotification(listener: (notification: AgentNotification) => void): () => void;
    /** Fires when the model setup changes without the renderer asking, for example after the core restarts. */
    onSettings(listener: (settings: AgentSettings) => void): () => void;
  };
  appearance: {
    get(): Promise<AppearanceSettings>;
    set(change: Partial<AppearanceSettings>): Promise<AppearanceSettings>;
    onChange(listener: (value: AppearanceSettings) => void): () => void;
  };
  /** Settings Mobius changed because the person asked (settings_tools.rs), for the Undo that is shown. */
  settingsByMobius?: {
    onChanged(listener: (changes: SettingByMobius[]) => void): () => void;
  };
  models: {
    hardware(): Promise<Hardware | null>;
    local(): Promise<LocalEntry[]>;
    status(): Promise<RuntimeSnapshot>;
    /** Resolves when the search is finished. An empty query asks for what suits this computer. */
    discover(query: string): Promise<DiscoverResult>;
    /** Resolves when the download is finished (or failed, or was cancelled). */
    download(repo: string, file: string): Promise<ModelsResult>;
    cancelDownload(): Promise<void>;
    /** Starts a model from the local list, and points the agent at it once it is ready. */
    /** Run a model on this computer. `context` is one of CONTEXT_SIZES; leave it out for the default. */
    start(id: string, context?: number): Promise<ModelsResult>;
    stop(): Promise<ModelsResult>;
    /** The engine models run on, or null when the core cannot be asked. */
    engine(): Promise<EngineStatus | null>;
    /** Install or update Mobius's own llama.cpp. Resolves when done; progress arrives as `engine` events. */
    installEngine(): Promise<{ ok: true; upToDate: boolean } | { ok: false; error: string }>;
    cancelEngine(): Promise<void>;
    /** Whether the model run last time starts again when Mobius opens. */
    autostart(): Promise<{ enabled: boolean; modelId: string | null }>;
    setAutostart(on: boolean): Promise<ModelsResult>;
    onEvent(listener: (event: ModelsEvent) => void): () => void;
  };
  /**
   * What web pages may use (camera, microphone, screen, location, notifications), per site. A page that asks waits for
   * the person's answer on the Browser's strip unless they chose for its site before. Only the Tauri shell has it.
   */
  sitePermissions?: {
    /** Requests waiting for an answer, oldest first. */
    waiting(): Promise<SitePermissionAsk[]>;
    /** Answers request `id`: allowed or not, and kept for the site on every visit or only this time. */
    answer(id: number, allow: boolean, keep: boolean): Promise<boolean>;
    /** Sites with a kept choice. */
    list(): Promise<SitePermissionKept[]>;
    /** Forgets what was kept for a site: its pages ask again. */
    forget(origin: string): Promise<boolean>;
    onWaiting(listener: (waiting: SitePermissionAsk[]) => void): () => void;
    onKept(listener: (kept: SitePermissionKept[]) => void): () => void;
    /** What pages ask in a box of their own (alert, confirm, prompt, leave this page, sign in), oldest first. */
    pageAsks?(): Promise<PageAsk[]>;
    /**
     * Answers page ask `id`: `ok` is OK, Leave or Sign in. `quiet` stops the page's further alerts, confirms and prompts
     * from asking until its tab leaves the site.
     */
    answerPage?(id: number, ok: boolean, reply?: { text?: string; user?: string; password?: string; quiet?: boolean }): Promise<boolean>;
    onPageAsks?(listener: (waiting: PageAsk[]) => void): () => void;
    /** A web page's right-click menu, shown as Mobius's own (Chromium only): the one open now, or null. */
    pageMenu?(): Promise<PageMenu | null>;
    /** Runs the item picked (by its command), or closes the menu unpicked with null. */
    answerMenu?(id: number, command: number | null): Promise<boolean>;
    onPageMenu?(listener: (menu: PageMenu | null) => void): () => void;
  };
  /** The Browser's own settings (Settings › Browser): privacy, downloads, page zoom and spelling. Only the Tauri shell has it. */
  browserSettings?: {
    get(): Promise<BrowserSettings>;
    /** Changes the fields given; the whole change is refused if one is wrong. Resolves with the settings after it. */
    set(patch: Partial<BrowserSettings>): Promise<BrowserSettings>;
    /** The system's folder picker, for where downloads go. Null when cancelled. */
    chooseFolder(): Promise<string | null>;
    /** Clear browsing data now: cookies and site data, cached files, the pages visited. */
    clear(what: { cookies?: boolean; cache?: boolean; history?: boolean }): Promise<boolean>;
    onChange(listener: (settings: BrowserSettings) => void): () => void;
  };
  bookmarks: {
    /** Saved pages, newest first. An empty query lists them all. */
    get(query: string): Promise<BookmarkEntry[]>;
    /** Save the open page, or remove it if it is saved. Resolves with whether it is saved afterwards. */
    toggle(): Promise<boolean>;
    remove(url: string): void;
    /** Folders holding a bookmark (paths, "Bookmarks bar/Work"), and the bar always. */
    folders?(): Promise<string[]>;
    /** Puts a saved page in a folder ('' for none), before another page there or at the end. */
    place?(url: string, folder: string, before?: string | null): Promise<boolean>;
    rename?(url: string, title: string): Promise<boolean>;
    /** Renames or moves a folder with what is inside it. Resolves with how many pages moved. */
    renameFolder?(from: string, to: string): Promise<number>;
    /** Removes a folder, its folders and their pages. Resolves with how many pages went. */
    removeFolder?(folder: string): Promise<number>;
    onChanged(listener: () => void): () => void;
    /** Settings > Browser: the other browsers on this computer (Chrome, Edge, Brave) with profiles to bring over. */
    importSources?(): Promise<ImportSource[]>;
    /** Adds the profile's bookmarks and/or history. Pages already in Mobius stay as they are. */
    importFrom?(browser: string, profile: string, what: { bookmarks: boolean; history: boolean; search?: boolean; tabs?: boolean }): Promise<ImportResult>;
  };
  /** Settings > Providers. Only the Tauri shell has it. */
  providers?: {
    /** Everything the model picker offers, grouped by where it runs. Asks each provider for its list. */
    catalog(): Promise<ModelCatalog>;
    /** Plans you sign in to instead of pasting a key (the Claude subscription, through Claude Code). */
    accounts(): Promise<AccountInfo[]>;
    /** Asks the service's own app; can take a second or two. */
    accountStatus(id: string): Promise<AccountStatus>;
    /** Opens the service's own sign-in, or (device sign-in) gives the code to enter. */
    signIn(id: string): Promise<AgentResult<Partial<PendingSignIn>>>;
    cancelSignIn(id: string): Promise<void>;
    signOut(id: string): Promise<void>;
    list(): Promise<ProviderInfo[]>;
    /** `place` names the Azure resource or AWS region for a gateway that has one. */
    setKey(id: string, key: string, place?: string): Promise<{ ok: true; storage: 'keychain' | 'session' } | { ok: false; error: string }>;
    removeKey(id: string): Promise<void>;
    /** Sign in on the service's own page instead of pasting a key: gives the page to open; the key arrives by itself. */
    keySignIn?(id: string): Promise<{ ok: true; url: string; /** The code to enter on that page (Hugging Face's device sign-in). */ code?: string } | { ok: false; error: string }>;
    /** The page still waiting to be finished, and why the last try failed. */
    keySignInStatus?(id: string): Promise<{ pending: string | null; error: string | null }>;
    cancelKeySignIn?(id: string): Promise<void>;
    models(id: string): Promise<{ ok: true; models: string[] } | { ok: false; error: string }>;
    use(id: string, model: string): Promise<AgentResult>;
    /** The second model, from a gateway (its address and key stay in the core); 'none' takes it away. */
    useFallback?(id: string, model?: string): Promise<AgentResult>;
    /** The model for quick jobs, from a gateway (its address and key stay in the core); 'none' gives them to the chat model. */
    useQuick?(id: string, model?: string): Promise<AgentResult>;
    /** The image models on gateways with a key (Settings, AI model, Pictures), and the one chosen (`gateway|model` or ''). */
    imageModels?(): Promise<{ choices: ImageModelChoice[]; chosen: string }>;
    /** Choose the model that makes pictures; 'none' for none. */
    useImages?(id: string, model?: string): Promise<AgentResult>;
    /** The models that can listen to recordings, on gateways with a key (Settings, AI model, Hearing), and the one chosen. */
    hearingModels?(): Promise<{ choices: ImageModelChoice[]; chosen: string }>;
    /** Choose the model Mobius sends recordings to when it needs to hear how they feel; 'none' sends nothing. */
    useHearing?(id: string, model?: string): Promise<AgentResult>;
    onChanged(listener: () => void): () => void;
  };
  /** Other apps using Mobius's tools over MCP. Only the Tauri shell has it. */
  /** Only the desktop app: projects, each a place with its own rules (counted by the core), threads, memory and files. */
  /** Software Update: checks by itself, downloads quietly, then restart to install. Off in development. */
  updates?: {
    get(): Promise<UpdateInfo>;
    check(): Promise<UpdateInfo>;
    restart(): Promise<{ ok: false; error: string } | null>;
    onChange(listener: (info: UpdateInfo) => void): () => void;
  };
  /** Settings, Voice: try the server chosen for listening or speaking. */
  voice?: {
    test(job: 'listen' | 'speak'): Promise<{ ok: true; message: string } | { ok: false; error: string }>;
    /** Whether a speech server answers at the address saved for this computer. Nothing is installed or started. */
    local?(job: 'listen' | 'speak'): Promise<{ ok: true; ready: boolean; url: string } | { ok: false; error: string }>;
    /** Words read aloud with the service chosen for speaking, as a data: URL of the sound. `setup` when nothing is chosen. */
    speak?(text: string): Promise<{ ok: true; audio: string } | { ok: false; error: string; setup?: boolean }>;
    /** Starts loading listening and speaking on this computer (when they are chosen), so the first answer isn't kept waiting. */
    warm?(): Promise<{ ok: true }>;
    /** Mobius's voice from a description: the base voice, voice box and speed it reads as. Nothing is saved. */
    design?(description: string): Promise<{ ok: true; speakVoice: string; speakTune: SpeakTune; speakSpeed?: number; summary: string } | { ok: false; error: string }>;
    /** A voice box and speed changed by saying so ("warmer and a bit slower"). Nothing is saved. */
    change?(asked: string, tune: SpeakTune, speed: number): Promise<{ ok: true; speakTune: SpeakTune; speakSpeed: number; summary: string } | { ok: false; error: string }>;
    /** A voice from a recording of someone talking (base64 of a 24 kHz one-channel WAV, about five seconds): its name for speakVoice. The recording is not kept. */
    fromRecording?(wav: string): Promise<{ ok: true; voice: string } | { ok: false; error: string; setup?: boolean }>;
    /** A new voice made from a description (about half a minute, another one each time): its name for speakVoice, the character effects described, and a line said in it as a data: URL. */
    make?(description: string): Promise<{ ok: true; voice: string; speakTune: SpeakTune; sample: string } | { ok: false; error: string; setup?: boolean }>;
    /** Takes a voice made here off this computer. */
    forget?(voice: string): Promise<{ ok: true } | { ok: false; error: string }>;
    /** Listening on this computer, for free: whether the program and a Whisper model (the chosen one when none is named) are here. */
    deviceStatus?(model?: DeviceModel): Promise<DeviceVoiceStatus | { ok: false; error: string }>;
    /** Downloads the program and the model, checked against their pinned SHA-256s; progress comes through `onDevice`. */
    deviceSetup?(model?: DeviceModel): Promise<DeviceVoiceStatus | { ok: false; error: string }>;
    /** Takes a model off this computer (listening's, the chosen one when none is named, or Kokoro), and the program once none is left. */
    deviceRemove?(model?: DeviceModel): Promise<{ ok: true } | { ok: false; error: string }>;
    onDevice?(listener: (status: DeviceVoiceStatus) => void): () => void;
  };
  /**
   * A meeting heard from the microphone by Mobius itself, in 16 kHz parts, rather than by the window. Each part is
   * written down when asked for, with whoever is chosen for listening, and its sound deleted then.
   */
  meeting?: {
    /** Whether meetings are heard here; when not, the window records them itself. */
    available(): Promise<{ ok: true; here: boolean }>;
    start(partSeconds?: number): Promise<{ ok: true; device: string } | { ok: false; error: string }>;
    /** Stops hearing; the last part and the end are sent as events before it answers. */
    stop(): Promise<{ ok: true } | { ok: false; error: string }>;
    /** Stops hearing and deletes what was heard. */
    cancel(): Promise<{ ok: true }>;
    /** One part's words; `start` and `seconds` place it in the meeting. */
    transcribe(index: number): Promise<{ ok: true; text: string; start: number; seconds: number; segments?: Array<{ start: number; end: number; text: string }> } | { ok: false; error: string; setup?: boolean }>;
    onEvent(listener: (event: MeetingEvent) => void): () => void;
  };
  /** Settings, Usage: the tokens model calls used, kept on this computer, summed per day, gateway, model, app and kind. */
  usage?: {
    /** The rows from `from` to `to` (local days, both included). */
    query(range: UsageQuery): Promise<UsageRow[]>;
    /** Forget the whole tally. */
    clear(): Promise<void>;
    /** Save a table the window made as `Exports/Usage <today>.csv` in the workspace; says where, relative to it. */
    exportCsv?(csv: string): Promise<{ ok: true; path: string } | { ok: false; error: string }>;
    /** Called when a model call is counted or the price list changes. */
    onChange(listener: () => void): () => void;
  };
  /**
   * The live copy of each open document, shared by every tab and window (docs/design/live-documents.md): each editor
   * syncs its steps through the host. `owner` is the one window that saves the file. See live-document.ts.
   */
  live?: {
    join(path: string): Promise<{ client: string; base: unknown | null; version: number; steps: unknown[]; clients: string[]; owner: boolean }>;
    seed(path: string, client: string, version: number, doc: unknown): Promise<{ ok: boolean; base?: unknown; version?: number; steps?: unknown[]; clients?: string[] }>;
    push(path: string, client: string, version: number, steps: unknown[]): Promise<{ ok: boolean; version?: number }>;
    since(path: string, version: number): Promise<{ ok: true; version: number; steps: unknown[]; clients: string[]; reset?: boolean; base?: unknown } | { ok: false; error?: string }>;
    compact(path: string, client: string, version: number, doc: unknown): Promise<{ ok: boolean }>;
    leave(path: string, client: string): Promise<unknown>;
    alive(clients: string[]): Promise<unknown>;
    onSteps(listener: (s: { path: string; version: number; steps: unknown[]; clients: string[] }) => void): () => void;
    onOwner(listener: (o: { path: string; owner: string | null }) => void): () => void;
  };
  /** Comments on anything in the workspace, kept per document in `.comments/<app>/`. */
  comments?: {
    list(app: string, doc: string): Promise<CommentThread[] | NotesFailure>;
    /** Every document of the app that has threads. */
    all(app: string): Promise<Array<{ doc: string; threads: CommentThread[] }> | NotesFailure>;
    set(app: string, doc: string, threads: CommentThread[]): Promise<{ app: string; doc: string; threads: CommentThread[] } | NotesFailure>;
    onChanged(listener: (app: string) => void): () => void;
  };
  projects?: {
    list(): Promise<ProjectInfo[]>;
    create(name: string): Promise<ProjectInfo | NotesFailure>;
    remove(id: string): Promise<{ ok: true } | NotesFailure>;
    /** A new name: its folder in Files and its memory page in the Wiki follow it. */
    rename(id: string, name: string): Promise<ProjectInfo | NotesFailure>;
    setRule(id: string, app: string, level: ProjectLevel | 'follow'): Promise<ProjectInfo | NotesFailure>;
    /** Its status, target day or task list. */
    setDetails?(id: string, details: ProjectDetails): Promise<ProjectInfo | NotesFailure>;
    /** Post an update (its health and words, with the tasks done of all just then); edit or delete one. */
    addUpdate?(id: string, update: ProjectUpdateText): Promise<ProjectInfo | NotesFailure>;
    editUpdate?(id: string, update: string, text: ProjectUpdateText): Promise<ProjectInfo | NotesFailure>;
    removeUpdate?(id: string, update: string): Promise<ProjectInfo | NotesFailure>;
    /** Milestones: added at the end, changed (an empty target clears it), deleted. */
    addMilestone?(id: string, name: string, target?: string): Promise<ProjectInfo | NotesFailure>;
    editMilestone?(id: string, milestone: string, change: { name?: string; target?: string; done?: boolean }): Promise<ProjectInfo | NotesFailure>;
    removeMilestone?(id: string, milestone: string): Promise<ProjectInfo | NotesFailure>;
    /** Links (http or https), titled by their site when no title is given. */
    addLink?(id: string, title: string, url: string): Promise<ProjectInfo | NotesFailure>;
    removeLink?(id: string, link: string): Promise<ProjectInfo | NotesFailure>;
    /** The things a project holds, by reference (docs/design/spaces.md): one already there is not added twice. */
    addItem?(id: string, app: string, ref: string, label: string): Promise<ProjectInfo | NotesFailure>;
    removeItem?(id: string, item: string): Promise<ProjectInfo | NotesFailure>;
    /** A thing held at its new place or under its new name, kept where it is in the list. */
    editItem?(id: string, item: string, ref: string, label: string): Promise<ProjectInfo | NotesFailure>;
    addThread(id: string, conversation: string): Promise<ProjectInfo | NotesFailure>;
    /** A thread leaves the project, with the side threads asked from it; the conversation is kept. */
    removeThread?(id: string, conversation: string): Promise<ProjectInfo | NotesFailure>;
    /** Ask a bot, from one of the project's threads, to do something in a side thread of its own. */
    addSide(id: string, parent: string, conversation: string, bot: string, botName: string, ask: string): Promise<ProjectInfo | NotesFailure>;
    /** A side thread finished: what it found, for the thread it was asked from. */
    report(conversation: string, text: string): Promise<ProjectInfo | NotesFailure>;
    /** Workspace paths the project's threads made or changed, newest first. */
    made?(id: string): Promise<string[] | NotesFailure>;
    onChanged(listener: () => void): () => void;
  };
  /** Only the desktop app: the workspace folder as a drive, for the person to look through. */
  files?: {
    list(path: string): Promise<{ path: string; entries: FileEntry[]; truncated: boolean } | { error: string }>;
    /** The person's own actions in Files; the agent has none of these. Each answers with the item's new path. */
    newFolder?(folder: string, name: string): Promise<FilesActionResult>;
    rename?(path: string, name: string): Promise<FilesActionResult>;
    /** Into `folder` (empty: the workspace itself), keeping its name. */
    move?(path: string, folder: string): Promise<FilesActionResult>;
    /** A copy into `folder` (empty: the workspace itself); beside itself it is named "name - Copy.ext", as Explorer does. */
    copy?(path: string, folder: string): Promise<FilesActionResult>;
    /** Moves to the workspace's Trash; `path` in the answer is where it is held, for putBack. */
    trash?(path: string): Promise<FilesActionResult>;
    /** `path` empty: back to where the Trash remembers it came from. */
    putBack?(held: string, path: string): Promise<FilesActionResult>;
    /** What the Trash holds, newest first. */
    trashList?(): Promise<{ entries: TrashEntry[] } | { error: string }>;
    /** Deletes for good, only after the person confirms: one held item, or everything when `held` is empty. */
    emptyTrash?(held: string): Promise<{ ok: true; gone: number } | { ok: false; error: string }>;
    /** Shows the item in Explorer or Finder. */
    show?(path: string): Promise<void>;
    /** Space in Files: the start of a text file, or a picture as a data URL, or why there is no preview. Read only. */
    peek?(path: string): Promise<FilePeek>;
    /** Files changed most lately anywhere in the workspace, newest first (Recents). */
    recent?(most?: number): Promise<{ entries: FoundEntry[] } | { error: string }>;
    /** Files and folders anywhere in the workspace whose name holds every word of `query`, folders first. */
    find?(query: string, most?: number): Promise<{ entries: FoundEntry[]; truncated: boolean } | { error: string }>;
    /** A file from this computer (its bytes as base64) added to `folder`; a taken name gets a number. */
    addFile?(folder: string, name: string, base64: string): Promise<FilesActionResult>;
    /** Files and folders packed into one .zip in `folder`: "Name.zip" for one, "Archive.zip" for several. */
    compress?(paths: string[], folder: string): Promise<FilesActionResult>;
    /** A .zip unpacked beside itself, into a folder of its name. */
    extract?(path: string): Promise<FilesActionResult>;
  };
  /** Only the desktop app: what extends Mobius. */
  extensions?: {
    /** The MCP servers from mcp.json: which run, which did not start and why. */
    connectors(): Promise<ConnectorStatus>;
    /** Abilities › Add a Connector: written to mcp.json and started at once; `started` says whether it started. */
    addConnector?(draft: ConnectorDraft): Promise<AgentResult<{ status: ConnectorStatus; started?: boolean }>>;
    /** Start a connector from mcp.json now, or start a running one again. A failure still answers with the status. */
    startConnector?(name: string): Promise<AgentResult<{ status: ConnectorStatus }> & { status?: ConnectorStatus }>;
    /** Take a connector out of mcp.json; a running one stops at once. */
    removeConnector?(name: string): Promise<AgentResult<{ status: ConnectorStatus; /** Its entry as it was, for Undo. */ removed?: { command?: string; url?: string; args?: string[]; env?: Record<string, string> } }>>;
    /** Sign in to a connector at an address that asked for it: open `url` in the browser. How it ends arrives on `onSignIn`. */
    connectorSignIn?(name: string): Promise<AgentResult<{ url: string; status: ConnectorStatus }>>;
    connectorSignInCancel?(name: string): Promise<AgentResult>;
    onSignIn?(listener: (done: ConnectorSignIn) => void): () => void;
  };
  share?: {
    status(): Promise<ShareStatus>;
    set(change: { enabled?: boolean; allowChanges?: boolean; port?: number }): Promise<AgentResult>;
    /** The token to paste into the other app; null while sharing is off. */
    token(): Promise<string | null>;
    renewToken(): Promise<AgentResult>;
  };
  /** The Tasks app. Only the Tauri shell has it. Failures are `NotesFailure`-shaped (`conflict`: the task changed elsewhere). */
  tasks?: {
    lists(): Promise<TaskListInfo[] | NotesFailure>;
    read(list: string): Promise<TaskList | NotesFailure>;
    createList(name: string): Promise<{ name: string } | NotesFailure>;
    /** `under`: the task it goes under, as a subtask. */
    /** `heading`: the heading whose section it goes at the end of. With headings and neither, it goes above the first. */
    add(list: string, text: string, due: string | null, options?: { flagged?: boolean; under?: TaskAt; heading?: TaskAt; time?: string; repeat?: TaskRepeat; when?: string }): Promise<TaskList | NotesFailure>;
    addHeading?(list: string, text: string): Promise<TaskList | NotesFailure>;
    renameHeading?(list: string, line: number, expect: string, to: string): Promise<TaskList | NotesFailure>;
    /** Its tasks stay, in the section above. */
    removeHeading?(list: string, line: number, expect: string): Promise<TaskList | NotesFailure>;
    /** To the end of a section of the same list: under `heading`, or above the first heading when it is absent. */
    moveInto?(list: string, line: number, expect: string, heading?: TaskAt): Promise<TaskList | NotesFailure>;
    update(list: string, line: number, expect: string, change: TaskChange): Promise<TaskList | NotesFailure>;
    /** Takes its notes and subtasks too; `removed` is what went, for `restore`. */
    remove(list: string, line: number, expect: string): Promise<(TaskList & { removed?: { line: number; text: string } }) | NotesFailure>;
    restore?(list: string, line: number, text: string): Promise<TaskList | NotesFailure>;
    /** To the end of `to`, or before the task `before` there. Answers with `to`. */
    move?(list: string, line: number, expect: string, to: string, before?: TaskAt): Promise<TaskList | NotesFailure>;
    renameList?(list: string, to: string): Promise<{ name: string } | NotesFailure>;
    /** `text` is what the list had, for `restoreList` (Undo). */
    deleteList?(list: string): Promise<{ name: string; text?: string } | NotesFailure>;
    restoreList?(list: string, text: string): Promise<{ name: string } | NotesFailure>;
    clearDone(list: string): Promise<TaskList | NotesFailure>;
    onChanged(listener: (change: TasksChanged) => void): () => void;
  };
  /** The address book: the Contacts app, and the person cards in Mail and Calendar. Only the Tauri shell has it. */
  contacts?: {
    books(): Promise<string[] | NotesFailure>;
    /** Everyone, or everyone in one book, sorted by name. */
    list(book?: string): Promise<Contact[] | NotesFailure>;
    get(book: string, id: string): Promise<Contact | NotesFailure>;
    /** By name, email, company or phone digits; names that start with the query come first. */
    search(query: string, limit?: number): Promise<Contact[] | NotesFailure>;
    /** Who has this address (any case): a sender's or an attendee's card. `null` when nobody does. */
    byEmail(email: string): Promise<Contact | null | NotesFailure>;
    /** Adds a contact (`id` null; `book` empty for the main one) or changes one, checked against `version`. */
    save(book: string, id: string | null, draft: ContactDraft, version?: string): Promise<Contact | NotesFailure>;
    /** `text` is the card as it was, for `restore` (Undo). */
    remove(book: string, id: string, version?: string): Promise<{ book: string; removed: string; text: string } | NotesFailure>;
    restore(book: string, id: string, text: string): Promise<Contact | NotesFailure>;
    /** The card's text and version as it is now: kept for Undo. */
    card(book: string, id: string): Promise<{ text: string; version: string } | NotesFailure>;
    /** Puts a card's text back over the one there (Undo), checked against `version`. */
    replace(book: string, id: string, text: string, version?: string): Promise<Contact | NotesFailure>;
    addBook(name: string): Promise<{ book: string } | NotesFailure>;
    move(book: string, id: string, to: string, version?: string): Promise<Contact | NotesFailure>;
    /** Adds the cards of a `.vcf` file to a book; a card whose email someone has, or whose name is in that book, is left out. */
    importCards(book: string, text: string): Promise<{ book: string; added: string[]; skipped: number; unreadable: number } | NotesFailure>;
    /** Saves the chosen cards as one `.vcf` in Exports. */
    exportCards(name: string, which: [book: string, id: string][]): Promise<{ path: string; count: number } | NotesFailure>;
    accounts(): Promise<ContactAccount[] | NotesFailure>;
    /** Signs in, finds the address books, and syncs each with a folder of its own (shown in Files' sync too). */
    connect(account: { name: string; server: string; username: string; password: string }): Promise<{ id: string; name: string; books: string[] } | NotesFailure>;
    /** Stops syncing the account's books and forgets it; the cards here stay. */
    removeAccount(id: string): Promise<{ ok: true } | NotesFailure>;
    onChanged(listener: (change: ContactsChanged) => void): () => void;
  };
  /** The Messages app. Only the person sends: Mobius drafts, and never calls `send`. Only the Tauri shell has it. */
  messages?: {
    accounts(): Promise<ChatAccount[] | NotesFailure>;
    channels(account: string): Promise<ChatChannel[] | NotesFailure>;
    /** Newest last; `before` pages back, `thread` reads one thread's replies. */
    history(account: string, channel: string, options?: { before?: string; thread?: string; limit?: number }): Promise<ChatMessage[] | NotesFailure>;
    send(account: string, channel: string, text: string, thread?: string): Promise<ChatMessage | NotesFailure>;
    /** Sends a file the person chose (`data` base64; Matrix rooms only for now). Only from the person's own Send. */
    sendFile?(account: string, channel: string, file: { name: string; mime: string; data: string; thread?: string }): Promise<ChatMessage | NotesFailure>;
    /** An attachment's bytes (base64), decrypted when it came from an encrypted room. */
    file?(account: string, file: ChatFile): Promise<{ data: string } | NotesFailure>;
    markRead(account: string, channel: string, upTo: string): Promise<void>;
    /** Slack: unread from this message on. */
    markUnread?(account: string, channel: string, message: string): Promise<{ ok: true } | NotesFailure>;
    /** "@Mobius" in a Matrix conversation, from the person's own Send after their message went (`about` = that message's
     * id; `thread` when asked in a thread). Mobius reads that conversation as this person can, answers in its thread when
     * the turn ends, and its changes wait for this person in Mobius. Answers the turn's conversation. */
    askMobius?(account: string, channel: string, ask: { ask: string; about?: string; thread?: string }): Promise<{ conversation: string } | NotesFailure>;
    /** Team chat: everyone in the team with a chat account, by name (only for the team's own chat account). */
    teamPeople?(account: string): Promise<{ people: MessagesTeamPerson[]; /** This person's own Matrix id. */ me?: string } | NotesFailure>;
    /** Team chat: a new channel in the team's space, encrypted and open to anyone in the team. */
    makeChannel?(account: string, name: string, topic: string): Promise<{ room: string } | NotesFailure>;
    /** Team chat: a direct conversation with someone in the team (`user` from teamPeople), or the one there is. */
    startDirect?(account: string, user: string): Promise<{ room: string } | NotesFailure>;
    /** Team calls: a LiveKit pass for the call in a room (`url`, `token`), and the room told this computer is in it. */
    callJoin?(account: string, room: string): Promise<MessagesCallPass | NotesFailure>;
    /** Team calls: tells the room this computer left its call. */
    callLeave?(account: string, room: string): Promise<{ ok: true } | NotesFailure>;
    /** Team calls: who is in a room's call now (Matrix ids). */
    callPeople?(account: string, room: string): Promise<{ people: string[] } | NotesFailure>;
    /** Team calls: sends this computer's end-to-end key for a call (base64) into the room's encrypted chat. */
    callKey?(account: string, room: string, call: string, key: string): Promise<{ ok: true } | NotesFailure>;
    /** Team calls: everyone's newest key for a call, by their call identity (team account). */
    callKeys?(account: string, room: string, call: string): Promise<{ keys: MessagesCallKey[] } | NotesFailure>;
    /** A link to one message (Slack, Matrix). */
    permalink?(account: string, channel: string, message: string): Promise<{ url: string } | NotesFailure>;
    /** Changes the words of one of the person's own messages (Slack, Matrix). */
    edit?(account: string, channel: string, message: string, text: string): Promise<{ ok: true } | NotesFailure>;
    /** Deletes one of the person's own messages for everyone (Slack, Matrix). */
    deleteMessage?(account: string, channel: string, message: string): Promise<{ ok: true } | NotesFailure>;
    /** The person's own reaction, added (`on`) or taken back. Slack only, once its app asks for reactions:write. */
    react?(account: string, channel: string, message: string, emoji: string, on: boolean): Promise<{ ok: true } | NotesFailure>;
    onChanged(listener: (change: ChatChanged) => void): () => void;
    /** Forgets the account and its sign-in; its messages stay on the service. */
    removeAccount?(id: string): Promise<{ ok: true } | NotesFailure>;
    /** Slack: whether this build can sign in, and a sign-in page still open. */
    slackStatus?(): Promise<{ setUp: boolean; pending: string | null; hint: string | null } | NotesFailure>;
    /** Starts signing in to Slack (again, for a workspace already here) and answers the page to open; how it ends comes to `onSignIn`. */
    slackSignIn?(): Promise<{ url: string } | NotesFailure>;
    slackCancel?(): Promise<{ ok: true } | NotesFailure>;
    /** Microsoft Teams chats: whether this build can sign in, and a sign-in page still open. */
    teamsStatus?(): Promise<{ setUp: boolean; pending: string | null; hint: string | null } | NotesFailure>;
    /** Starts the Microsoft sign-in for Teams chats and answers the page to open; how it ends comes to `onSignIn`. */
    teamsSignIn?(): Promise<{ url: string } | NotesFailure>;
    teamsCancel?(): Promise<{ ok: true } | NotesFailure>;
    /** Telegram: whether this build can sign in, and whether a sign-in is waiting for its code or password. */
    telegramStatus?(): Promise<{ setUp: boolean; pending: boolean; hint: string | null } | NotesFailure>;
    /** One step of signing in to Telegram: the phone number, then the code, then the two-step password if asked. */
    telegramSignIn?(step: 'phone' | 'code' | 'password', value: string): Promise<{ next: 'code' } | { next: 'password'; hint: string | null } | { id: string; service: 'telegram'; name: string } | NotesFailure>;
    telegramCancel?(): Promise<{ ok: true } | NotesFailure>;
    onSignIn?(listener: (done: ChatSignIn) => void): () => void;
    /** Matrix: how the server for a Matrix ID or server name lets the person sign in. */
    matrixMethods?(server: string): Promise<{ homeserver: string; password: boolean; browser: boolean } | NotesFailure>;
    /** Matrix: sign in with a username and password, which go only to the server and are not kept. */
    matrixSignIn?(server: string, user: string, password: string): Promise<{ id: string; service: ChatService; name: string } | NotesFailure>;
    /** Matrix: start signing in on the server's own page and answer the page to open; how it ends comes to `onSignIn`. */
    matrixBrowserSignIn?(server: string): Promise<{ url: string } | NotesFailure>;
    matrixCancel?(): Promise<{ ok: true } | NotesFailure>;
    /** Matrix: whether this device can read the account's encrypted rooms (it is verified). */
    matrixDevice?(account: string): Promise<{ verified: boolean } | NotesFailure>;
    /** Matrix: verify this device with the account's recovery key (or passphrase) and restore its key backup. */
    matrixRecover?(account: string, recoveryKey: string): Promise<{ verified: boolean; keys: number } | NotesFailure>;
    /** Emoji verification with another of the person's devices: start it, check on it, say whether the emoji match, or cancel. */
    matrixVerify?(account: string, step: 'start' | 'check' | 'match' | 'differ' | 'cancel'): Promise<MatrixVerification | NotesFailure>;
  };
  /** The Calendar app. Only the Tauri shell has it. */
  /** A reminder the person set (a task's time, an event's alert), told by the system while Mobius is in the background. */
  notices?: { remind(title: string, body: string): Promise<{ ok: true; shown: boolean } | NotesFailure> };
  calendar?: {
    calendars(): Promise<string[] | NotesFailure>;
    /** Between two days, both included. */
    events(from: string, to: string): Promise<CalendarEvent[] | NotesFailure>;
    create(name: string): Promise<{ name: string } | NotesFailure>;
    /** A team calendar: a calendar in a folder of its own, shared through the Mobius server. Answers its name and the
     * shared folder's id, for serverSync.teamShare / teamShareGroup. */
    makeTeamCalendar?(name: string, color?: string, room?: boolean): Promise<{ name: string; id: string } | NotesFailure>;
    /** The team calendars this computer has: its own and ones shared with this person. */
    teamCalendars?(): Promise<{ calendars: TeamCalendar[] } | NotesFailure>;
    /** When these team accounts are busy between two times (ms, at most two months apart). */
    freeBusy?(accounts: string[], fromMs: number, toMs: number): Promise<TeamBusy[] | NotesFailure>;
    /** One of the person's own calendars (not the default, not an account's) renamed. */
    rename?(from: string, to: string): Promise<{ name: string; was: string } | NotesFailure>;
    /** One of the person's own calendars deleted, kept aside under `id` for `restoreCalendar`. */
    removeCalendar?(name: string): Promise<{ id: string; name: string; events: number } | NotesFailure>;
    restoreCalendar?(id: string): Promise<{ name: string } | NotesFailure>;
    /** A calendar as the text of an iCalendar (.ics) file, to save a copy. */
    exportIcs?(name: string): Promise<{ name: string; text: string; events: number; /** Where the copy was saved, inside the workspace (Exports/Name.ics). */ path?: string } | NotesFailure>;
    /** An .ics file's events put into one of the person's own calendars; an event it already has (same UID) is replaced. */
    importIcs?(calendar: string, text: string): Promise<{ calendar: string; added: number; updated: number } | NotesFailure>;
    add(calendar: string, draft: CalendarDraft): Promise<CalendarEvent | NotesFailure>;
    update(calendar: string, id: string, draft: CalendarDraft): Promise<CalendarEvent | NotesFailure>;
    /** A repeating event's one time (`occurrence`) or it and the times after it, with `scope`; otherwise all of it. */
    remove(calendar: string, id: string, occurrence?: string, scope?: RepeatScope): Promise<{ calendar: string; removed: string } | NotesFailure>;
    sources(): Promise<CalendarSource[] | NotesFailure>;
    suggestions(): Promise<CalendarSuggestion[] | NotesFailure>;
    accept(id: string): Promise<CalendarEvent | NotesFailure>;
    decline(id: string): Promise<{ declined: string } | NotesFailure>;
    accounts(): Promise<CalendarAccount[] | NotesFailure>;
    subscribe(name: string, link: string): Promise<{ id: string; name: string } | NotesFailure>;
    connect(account: { name: string; server: string; username: string; password: string }): Promise<{ id: string; name: string; calendars: string[]; taskLists: string[] } | NotesFailure>;
    removeAccount(id: string): Promise<{ ok: true } | NotesFailure>;
    /** Reads one account (or all of them) again now. */
    sync(id: string | null): Promise<CalendarAccount[] | NotesFailure>;
    /** Google: whether this build can sign in, and a sign-in page still open. */
    googleStatus?(): Promise<{ setUp: boolean; pending: string | null; hint: string | null } | NotesFailure>;
    /** Starts signing in to Google (`again`: that account's sign-in ended) and answers the page to open; how it ends comes to `onSignIn`. */
    googleSignIn?(account: { name?: string; again?: string }): Promise<{ url: string } | NotesFailure>;
    googleCancel?(): Promise<{ ok: true } | NotesFailure>;
    /** Outlook.com and Microsoft 365, the same way as Google. */
    microsoftStatus?(): Promise<{ setUp: boolean; pending: string | null; hint?: string | null } | NotesFailure>;
    microsoftSignIn?(account: { name?: string; again?: string }): Promise<{ url: string } | NotesFailure>;
    microsoftCancel?(): Promise<{ ok: true } | NotesFailure>;
    onSignIn?(listener: (done: CalendarSignIn) => void): () => void;
    onChanged(listener: (change: CalendarChanged) => void): () => void;
  };
  /** Drives: folders on the person's own servers, opened from Files. Each call goes to the server. Only the Tauri shell has it. */
  drives?: {
    list(): Promise<DriveAccount[] | DriveFailure>;
    /** Checks the account can open the folder first. A Nextcloud or ownCloud address alone is enough. */
    add(drive: NewDrive): Promise<DriveAccount | DriveFailure>;
    remove(id: string): Promise<{ ok: true } | DriveFailure>;
    /** This computer: a folder on it becomes a place in Files, a drive of kind `local` (browse, read, write, mkdir, move
     *  and delete work on it as on any drive, and never reach outside it; delete sends to the Recycle Bin). With no
     *  path the system's folder picker asks; cancelled, it answers `cancelled`. The same folder twice is one place.
     *  Desktop, Documents and Downloads are added the first time Mobius runs with places; `remove` takes one off. */
    addPlace?(path?: string): Promise<DriveAccount | DriveFailure | { ok: false; cancelled: true }>;
    /** A new password for a drive whose sign-in stopped working: checked with the server, then kept in place of the old one. */
    signIn?(id: string, password: string): Promise<{ ok: true } | DriveFailure>;
    /** Whether this build can sign in to Dropbox (it needs Mobius's app key), and the sign-in page while one waits. */
    dropboxStatus?(): Promise<{ setUp: boolean; pending: string | null } | DriveFailure>;
    /** Starts the Dropbox sign-in: open `url` in the browser. How it ends arrives on `onSignIn`. */
    addDropbox?(drive: NewCloudDrive): Promise<{ url: string } | DriveFailure>;
    dropboxCancel?(): Promise<{ ok: true } | DriveFailure>;
    /** The same for OneDrive and SharePoint, with Microsoft's sign-in. */
    onedriveStatus?(): Promise<{ setUp: boolean; pending: string | null } | DriveFailure>;
    addOnedrive?(drive: NewCloudDrive): Promise<{ url: string } | DriveFailure>;
    onedriveCancel?(): Promise<{ ok: true } | DriveFailure>;
    onSignIn?(listener: (done: DriveSignIn) => void): () => void;
    browse(id: string, folder: string): Promise<DriveEntry[] | DriveFailure>;
    read(id: string, path: string): Promise<{ base64: string; size: number; etag: string | null; contentType: string | null } | DriveFailure>;
    /** With `etag`, replaces the file only if it is still that version; without, makes a new file and never replaces one. */
    write(id: string, path: string, content: { base64: string } | { text: string }, etag: string | null): Promise<{ ok: true; etag: string | null } | DriveFailure>;
    mkdir(id: string, path: string): Promise<{ ok: true } | DriveFailure>;
    /** Moves or renames; never replaces what is at `to`. */
    move(id: string, from: string, to: string): Promise<{ ok: true } | DriveFailure>;
    delete(id: string, path: string, etag: string | null): Promise<{ ok: true } | DriveFailure>;
    /** Files: a copy of the drive's file in the workspace's `folder`, under a free name. Answers its workspace path. */
    download?(id: string, path: string, folder: string): Promise<{ ok: true; path: string; etag?: string | null } | DriveFailure>;
    /**
     * Files: puts the workspace copy `workspacePath` back over the drive's `drivePath`, only while the drive's file is
     * still at `etag` (the one `download` answered). Changed on the server meanwhile, it answers `conflict: true` and
     * replaces nothing. Answers the drive file's new version.
     */
    saveBack?(id: string, drivePath: string, workspacePath: string, etag: string): Promise<{ ok: true; etag: string | null } | DriveFailure>;
    /** Files: a copy of the workspace file `path` in the drive's `folder`; never replaces one there. */
    upload?(id: string, path: string, folder: string): Promise<{ ok: true; path: string } | DriveFailure>;
    onChanged(listener: (change: DrivesChanged) => void): () => void;
    /** Two-way sync of workspace folders. Off until the person pairs a folder; a folder syncs with one drive folder. */
    syncPairs?(): Promise<SyncPair[] | DriveFailure>;
    /** Pairs a workspace folder with a drive folder (made when missing). The first sync starts at once. */
    syncAdd?(folder: string, drive: string, remote: string): Promise<SyncPair | DriveFailure>;
    /** Stops syncing the folder; no file changes on either side. */
    syncRemove?(pair: string): Promise<{ ok: true } | DriveFailure>;
    syncPause?(pair: string, paused: boolean): Promise<{ ok: true } | DriveFailure>;
    syncNow?(pair: string): Promise<{ ok: true } | DriveFailure>;
    /** The yes to `status.ask`. */
    syncAllowDeletes?(pair: string): Promise<{ ok: true } | DriveFailure>;
    /** The no to `status.ask`: the deleted files come back from the other side. */
    syncKeepThem?(pair: string): Promise<{ ok: true } | DriveFailure>;
    /** Settles a conflict: mine sends the copy under the name; theirs deletes the copy. */
    syncResolve?(pair: string, path: string, keep: 'mine' | 'theirs'): Promise<{ ok: true } | DriveFailure>;
    onSync?(listener: (change: SyncChanged) => void): () => void;
  };
  /**
   * Files picked on Google Drive (Mobius asks only for the files people pick). `open` shows Google's picker in the
   * browser; the files picked are copied into the workspace and come back as `mobius:google-drive-changed` with
   * `opened` and `failed`. A copy saves back over its file unless the file changed on Drive since (`conflict`).
   */
  /** Settings › Accounts: one Google or Microsoft sign-in for several apps. Only the Tauri shell has it. */
  accounts?: {
    list(): Promise<Identity[]>;
    status(): Promise<Record<'google' | 'microsoft', { setUp: boolean; pending: string | null }>>;
    /** Starts one sign-in for `apps` and answers the page to open; how it ends comes to `onSignIn`. */
    signIn(request: { provider: 'google' | 'microsoft'; apps: IdentityApp[] }): Promise<{ url: string } | NotesFailure>;
    cancel(): Promise<{ ok: true }>;
    /** Keeps an account listed though no app uses it now. */
    remember(identity: Identity): Promise<{ ok: true }>;
    /** Stops listing it; each app's own part is removed by that app. */
    forget(identity: Identity): Promise<{ ok: true }>;
    onSignIn(listener: (done: IdentitySignIn) => void): () => void;
  };
  googleDrive?: {
    status(): Promise<GoogleDriveStatus>;
    /** The page to open in the browser to sign in. */
    signIn(): Promise<GoogleDrivePending | DriveFailure>;
    cancel(): Promise<{ ok: true }>;
    signOut(): Promise<{ ok: true }>;
    /** Shows the picker; picked files land in `folder` (default "Google Drive"). */
    open(folder?: string): Promise<GoogleDrivePending | DriveFailure>;
    links(): Promise<GoogleDriveLink[]>;
    /** Where a workspace file came from on Drive, or `null`. */
    linkOf(path: string): Promise<GoogleDriveLink | null>;
    saveBack(path: string): Promise<{ ok: true; link: GoogleDriveLink } | DriveFailure>;
    forget(path: string): Promise<{ ok: true } | DriveFailure>;
    onChanged(listener: (change: GoogleDriveChanged) => void): () => void;
  };
  /** The Mail app. Only the person sends: `send` is for the Send button, and the agent has no way to send. */
  mail?: {
    accounts(): Promise<MailAccount[] | NotesFailure>;
    /** The people you write to (To and Cc of Sent), most written to first, without your own addresses. */
    correspondents?(): Promise<{ email: string; name: string; count: number; lastMs: number }[] | NotesFailure>;
    /** `preset` is icloud, fastmail, gmail, yahoo or other (then the servers are given). */
    connect(account: { preset: string; email: string; password: string; imapHost?: string; imapPort?: number; smtpHost?: string; smtpPort?: number }): Promise<{ id: string; email: string } | NotesFailure>;
    removeAccount(id: string): Promise<{ ok: true } | NotesFailure>;
    sync(id: string | null): Promise<MailAccount[] | NotesFailure>;
    /** `trash` lists what was deleted; nothing else does. The query takes from:, to:, subject:, has:attachment, is:unread, is:flagged, before: and after:. */
    list(box: 'inbox' | 'sent' | 'all' | 'trash', category: MailCategory | 'all', query: string): Promise<MailMessage[] | NotesFailure>;
    counts(): Promise<MailCounts | NotesFailure>;
    read(id: string): Promise<MailContent | NotesFailure>;
    /** Saves an attachment (its place in `files`) in the Downloads folder; programs are refused. */
    saveAttachment?(id: string, index: number): Promise<{ ok: true; path: string; name: string } | NotesFailure>;
    flag(id: string, which: 'seen' | 'flagged', on: boolean): Promise<{ ok: true } | NotesFailure>;
    sort(id: string, category: MailCategory): Promise<{ ok: true } | NotesFailure>;
    drafts(): Promise<MailDraft[] | NotesFailure>;
    saveDraft(draft: Partial<MailDraft>): Promise<MailDraft | NotesFailure>;
    deleteDraft(id: string): Promise<{ ok: true } | NotesFailure>;
    /** Attaches a file (as base64) to a kept draft; answers the draft. At most 25 MB in all. */
    attach?(id: string, name: string, base64: string): Promise<MailDraft | NotesFailure>;
    detach?(id: string, name: string): Promise<MailDraft | NotesFailure>;
    /** Leaves the list a message came from: done here with a one-click address, else where to go (a page, or a message to send). */
    unsubscribe?(id: string): Promise<{ done: true } | { web: string } | { mail: string; subject: string } | NotesFailure>;
    /** The person's own answer to an invitation: tells the organizer and puts it in (or takes it out of) their calendar. */
    answerInvite?(id: string, answer: MailInviteAnswer): Promise<{ ok: true; answer: MailInviteAnswer } | NotesFailure>;
    /** A one-line summary of a conversation of three or more messages (ids oldest first, the open one last), by the quick model; kept once made. null when there is none (short thread, no model). Read-only. */
    summary?(ids: string[]): Promise<{ summary: string | null } | NotesFailure>;
    send(id: string): Promise<{ ok: true } | NotesFailure>;
    /** Get to zero: what Mobius proposes for everything in the inbox. */
    plan?(): Promise<MailPlan | NotesFailure>;
    /** Keep the plan: archive, mark for reply, put off until tomorrow 8:00, and add the to-dos to Tasks. */
    keepPlan?(plan: MailPlan): Promise<{ ok: true; todos: string[]; list: string } | NotesFailure>;
    /** Undo all: put back everything the last kept plan did. */
    undoPlan?(): Promise<{ ok: true } | NotesFailure>;
    archive?(id: string, on: boolean): Promise<{ ok: true } | NotesFailure>;
    /** The person's rules, in the order they run on new mail. */
    rules?(): Promise<MailRule[] | NotesFailure>;
    /** Adds a rule (no id) or changes one; answers it as kept (a name is made when none was given). */
    saveRule?(rule: Partial<MailRule>): Promise<MailRule | NotesFailure>;
    deleteRule?(id: string): Promise<{ ok: true } | NotesFailure>;
    /** Runs a rule now on the mail already in the inbox; answers how many messages it changed. */
    applyRule?(id: string): Promise<{ ok: true; count: number } | NotesFailure>;
    /** The account's away reply as its mail server keeps it, or why it can't be set from here. */
    away?(account: string): Promise<MailAwayState | NotesFailure>;
    /** Sets the away reply on the account's mail server, which sends it; answers it as kept (tidied). */
    setAway?(account: string, away: MailAway): Promise<MailAwayState | NotesFailure>;
    /** Delete to Trash (the server's too), or put back in the inbox. */
    trash?(id: string, on: boolean): Promise<{ ok: true } | NotesFailure>;
    /** Out of the inbox until then (null: back now). */
    remind?(id: string, atMs: number | null): Promise<{ ok: true } | NotesFailure>;
    /** Send later: when a kept draft of yours goes (null: unschedule). */
    schedule?(id: string, atMs: number | null): Promise<MailDraft | NotesFailure>;
    /** When the person a draft is to is usually on mail, as Mobius's suggestion for Send later. */
    suggestSend?(id: string): Promise<{ atMs: number; why: string } | null>;
    /** Remind if no reply on a message already sent, by its id here or its Message-ID (null: stop waiting on it). */
    followUp?(id: string, remindMs: number | null): Promise<MailFollowUp | { ok: true } | NotesFailure>;
    /** Sent messages waiting on an answer, and those answered: soonest reminder first, answered last. */
    followUps?(): Promise<MailFollowUp[] | NotesFailure>;
    /** Raised once for each follow-up whose time came with no answer. */
    onNoReply?(listener: (event: { due: MailFollowUp[] }) => void): () => void;
    onChanged(listener: (change: { by: string }) => void): () => void;
  };
  /** The Sheets app: workbooks of CSV sheets in `sheets/<workbook>/`. Only the Tauri shell has it. */
  sheets?: {
    list(): Promise<WorkbookInfo[] | NotesFailure>;
    read(workbook: string, sheet: string): Promise<SheetData | NotesFailure>;
    /** Refused with `conflict` when the sheet changed since `version`. */
    set(workbook: string, sheet: string, cells: CellChange[], version: string | null): Promise<SheetData | NotesFailure>;
    shift(workbook: string, sheet: string, what: 'row' | 'column', at: number, insert: boolean): Promise<SheetData | NotesFailure>;
    createWorkbook(name: string): Promise<{ name: string; sheet: string } | NotesFailure>;
    addSheet(workbook: string, name: string): Promise<{ workbook: string; sheet: string } | NotesFailure>;
    renameSheet(workbook: string, sheet: string, name: string): Promise<{ workbook: string; sheet: string } | NotesFailure>;
    removeSheet(workbook: string, sheet: string): Promise<{ workbook: string; removed: string } | NotesFailure>;
    /** Goal Seek: the number for the `changing` cell ("B3") that makes `target`'s formula come to `want`. Writes nothing. */
    goalSeek?(workbook: string, sheet: string, target: string, want: number, changing: string): Promise<{ value: number; text: string } | NotesFailure>;
    /** Copies a sheet and its charts into a new tab just after it ("Budget copy"). */
    duplicateSheet?(workbook: string, sheet: string): Promise<{ workbook: string; sheet: string } | NotesFailure>;
    /** An Excel file (base64) as a new workbook named after it; `cut` when part of it was past Sheets' limits. */
    importXlsx?(name: string, base64: string): Promise<{ name: string; sheet: string; sheets: string[]; cut: boolean } | NotesFailure>;
    /** The workbook as an Excel file in the workspace's Exports folder. */
    exportXlsx?(workbook: string): Promise<{ workbook: string; saved: string; name: string } | NotesFailure>;
    /** One read-only SQL statement on a workbook: each sheet it names is a table (its first row the column names), and
     * `"Sheet!A1:D40"` a table of that range. For Notebook's `%%sql sheet:<workbook>`. */
    sql?(workbook: string, query: string): Promise<DbResult>;
    /** Moves a tab to place `to`, counted from 0; answers the new order. */
    moveSheet?(workbook: string, sheet: string, to: number): Promise<{ workbook: string; sheet: string; sheets: string[] } | NotesFailure>;
    /** The person's chart changes on a sheet: each placed at a cell (one already there is replaced), or `remove: true`. */
    charts?(workbook: string, sheet: string, charts: ChartChange[]): Promise<SheetData | NotesFailure>;
    /** Adds, changes (by id) or removes conditional-formatting rules on one sheet. */
    rules?(workbook: string, sheet: string, rules: RuleChange[]): Promise<SheetData | NotesFailure>;
    /** Names cells or ranges of the workbook, or takes names away; gives the sheet back. */
    names?(workbook: string, sheet: string, names: NameChange[]): Promise<SheetData | NotesFailure>;
    /** Every styled cell of a sheet (what is left out is plain); gives the sheet back. */
    styles?(workbook: string, sheet: string, styles: SheetStyles): Promise<SheetData | NotesFailure>;
    /** The whole of how a sheet is shown (number formats, widths, header row, frozen column), kept with the workbook. */
    view?(workbook: string, sheet: string, view: SheetView): Promise<{ workbook: string; sheet: string; view: SheetView } | NotesFailure>;
    onChanged(listener: (change: SheetsChanged) => void): () => void;
  };
  /** The Code app: projects are folders in `code/`; the test command of each is the person's. Only the Tauri shell has it. */
  code?: {
    /** `folder` is where a linked project lives: a folder elsewhere on the computer, opened where it is. */
    projects(): Promise<{ name: string; modified: number; folder?: string }[] | NotesFailure>;
    createProject(name: string): Promise<{ name: string } | NotesFailure>;
    /** Asks the person to choose a folder on this computer and opens it as a project, where it is. */
    openFolder?(): Promise<{ ok: true; name: string } | { ok: false; cancelled: true } | NotesFailure>;
    /** Takes a linked folder off the list of projects; its files stay where they are. */
    forgetFolder?(project: string): Promise<{ name: string; removed: true } | NotesFailure>;
    /** Copies a repository from its address into a new project (the system's git). */
    clone?(url: string, name?: string): Promise<{ ok: true; name: string } | NotesFailure>;
    tree(project: string): Promise<{ project: string; entries: CodeEntry[]; truncated: boolean } | NotesFailure>;
    read(project: string, path: string): Promise<CodeFile | NotesFailure>;
    /** Refused with `conflict` when the file changed since `base`. */
    save(project: string, path: string, text: string, base: number | null): Promise<{ project: string; path: string; modified: number } | NotesFailure>;
    createFile(project: string, path: string): Promise<{ project: string; path: string; modified: number } | NotesFailure>;
    removeFile(project: string, path: string): Promise<{ project: string; path: string } | NotesFailure>;
    /** The project's folder served on this computer only, for its preview in the Browser beside Code. */
    preview?(project: string): Promise<{ url: string } | NotesFailure>;
    stopPreview?(project: string): Promise<{ ok: true } | NotesFailure>;
    /** Tells the preview's open pages to reload, or to let the person pick an element (`stopPick` ends that); `pages` heard it. */
    previewSay?(project: string, what: 'reload' | 'pick' | 'stopPick'): Promise<{ ok: true; pages: number } | NotesFailure>;
    /** What the preview's pages report: an error, the element picked, a pick given up, a page loaded. */
    onPreview?(listener: (report: CodePreviewReport) => void): () => void;
    testCommand(project: string): Promise<{ command: string | null; suggested: string | null } | NotesFailure>;
    setTestCommand(project: string, command: string): Promise<{ ok: true } | NotesFailure>;
    /** The project's test command; `only` is added to it to run one test (a Run button in the editor's margin). */
    runTests(project: string, only?: string): Promise<CodeTestRun | NotesFailure>;
    /** Stops the person's test run going in the project, with all it started. */
    stopTests?(project: string): Promise<{ ok: true; stopped: boolean } | NotesFailure>;
    /** A command the person typed in the console, run in the project's folder. */
    runCommand(project: string, command: string): Promise<CodeTestRun | NotesFailure>;
    /** Commands left running in the project (a server, a watcher), with what they printed last. */
    processes(project: string): Promise<CodeProcess[]>;
    start(project: string, command: string): Promise<{ id: number } | NotesFailure>;
    stopProcess(id: number): Promise<{ id: number } | NotesFailure>;
    onProcesses(listener: () => void): () => void;
    /** A command run in a project, by the person or (when allowed) by Mobius. */
    onConsole(listener: (event: { project: string; command: string; result: CodeTestRun; by: 'person' | 'assistant' }) => void): () => void;
    /** The project's git state, when it is a repository. */
    git(project: string): Promise<CodeGit | NotesFailure>;
    /** A file as the last commit has it (null when the commit does not have it), for the editor's change marks. */
    gitBase(project: string, path: string): Promise<{ repo: false } | { repo: true; text: string | null } | NotesFailure>;
    /** What changed since the last commit as one diff (new files whole), cut to 20 KB (what one attachment holds), for Review with Mobius. */
    gitDiff?(project: string): Promise<{ repo: false } | { repo: true; diff: string; truncated: boolean } | NotesFailure>;
    /** Local branches, the current one first. */
    branches?(project: string): Promise<{ branches: CodeBranch[] } | NotesFailure>;
    /** Switches to a branch, or starts one from here (`create`); what is not committed comes along, as with git switch.
     * `from` starts the new branch at that commit. */
    switchBranch?(project: string, name: string, create?: boolean, from?: string): Promise<{ ok: true; branch: string } | NotesFailure>;
    /** The branch's commits, newest first; with `path`, only those that changed that file (followed across renames); with
     * `branch`, that branch's commits which the current one does not have, or every branch's when it is `*`. */
    history?(project: string, path?: string, branch?: string): Promise<{ repo: false } | { repo: true; commits: CodeCommit[] } | NotesFailure>;
    /** Who last changed each line of a file as typed now: each line's commit id ("" when not committed yet), and each commit. */
    blame?(project: string, path: string, text: string): Promise<CodeBlame | NotesFailure>;
    showCommit?(project: string, id: string): Promise<{ id: string; message: string; files: { path: string; added: number | null; removed: number | null }[] } | NotesFailure>;
    /** Puts a file back as the last commit has it (a new file is removed). */
    discard?(project: string, path: string): Promise<{ ok: true; path: string } | NotesFailure>;
    /** Searches the project's own files (.gitignore followed). */
    search?(project: string, query: CodeSearchQuery): Promise<CodeSearchResult | NotesFailure>;
    /** Finds code by what it does, from words: the best passages first (no model; ranked on this computer). */
    find?(project: string, words: string, limit?: number): Promise<{ found: CodeFound[] } | NotesFailure>;
    /** Replaces every match in `files` (all the project's when not given): how many, and the files changed. */
    replace?(project: string, query: CodeSearchQuery, replacement: string, files?: string[]): Promise<{ ok: true; count: number; files: string[] } | NotesFailure>;
    /** Runs a notebook cell's code in the notebook's own Python kernel: what it printed, its last value, figures (PNG, base64), an error. */
    notebookRun?(project: string, path: string, code: string): Promise<CodeCellResult | (NotesFailure & { stopped?: true })>;
    /** Stops the notebook's kernel (and a cell running); the next run starts a new one. */
    notebookStop?(project: string, path: string): Promise<unknown>;
    /** The project's open pull requests, through the person's own GitHub CLI (`missing` when gh is not installed). */
    prList?(project: string): Promise<{ ok: true; prs: CodePullSummary[] } | (NotesFailure & { missing?: true; signedOut?: boolean })>;
    /** One pull request: description, conversation, reviews, line comments and its changes as a patch. */
    prView?(project: string, n: number): Promise<({ ok: true } & CodePull) | NotesFailure>;
    prCheckout?(project: string, n: number): Promise<{ ok: true } | NotesFailure>;
    /** A code task's own git worktree: branch `mobius/<words>` from what is checked out, in a project folder of its own beside this one. */
    taskWorktree?(project: string, words: string): Promise<{ ok: true; project: string; branch: string } | NotesFailure>;
    /** Takes a task's worktree away (only a worktree): what it committed stays on its branch. */
    removeWorktree?(project: string): Promise<{ ok: true } | NotesFailure>;
    /** Pushes the branch checked out and opens a pull request for it, through the person's own GitHub CLI. */
    prCreate?(project: string, title: string, body: string): Promise<{ ok: true; url: string; number: number | null; branch: string } | (NotesFailure & { missing?: true; signedOut?: boolean })>;
    /** The checks on the pull request of the branch checked out. */
    prChecks?(project: string): Promise<{ ok: true; number: number; url: string; state: string; checks: CodeCheck[] } | (NotesFailure & { missing?: true; signedOut?: boolean })>;
    /** A comment on its conversation, or (with `replyTo`) a reply on a line comment's thread. */
    prComment?(project: string, n: number, body: string, replyTo?: number): Promise<{ ok: true } | NotesFailure>;
    /** Local history: each saved version of a file kept on this computer, newest first (`when` in ms). */
    localHistory?(project: string, path: string): Promise<{ ok: true; versions: { when: number; size: number }[] } | NotesFailure>;
    /** One kept version's text. */
    localVersion?(project: string, path: string, when: number): Promise<{ ok: true; text: string } | NotesFailure>;
    /** The project's own tool servers (.vscode/mcp.json, .cursor/mcp.json or .mcp.json) and whether the person allowed them. */
    projectServers?(project: string): Promise<CodeProjectServers | NotesFailure>;
    /** Allows the project's tool servers (while its file stays the same) and starts them. */
    startProjectServers?(project: string): Promise<{ ok: true; started: { name: string; ok: boolean; error?: string }[] } | NotesFailure>;
    /** Stops them and takes the yes back. */
    stopProjectServers?(project: string): Promise<{ ok: true } | NotesFailure>;
    /** A picture in the project, as its type and base64 bytes (up to 20 MB). */
    readImage?(project: string, path: string): Promise<{ ok: true; mime: string; data: string; size: number } | NotesFailure>;
    /** Opens a folder on another machine (over SSH, or in WSL) as a project: copied here, its commands run there, saves written back. */
    remoteOpen?(name: string, kind: 'ssh' | 'wsl', target: string, path: string): Promise<{ ok: true; name: string; remote: string } | NotesFailure>;
    /** Copies a remote project's folder here again, over what is here. */
    remotePull?(project: string): Promise<{ ok: true } | NotesFailure>;
    /** Where a remote project lives (`remote` null for a project on this computer). */
    remoteInfo?(project: string): Promise<{ remote: { kind: string; target: string; path: string } | null; label?: string } | NotesFailure>;
    /** Debugging the project's program (JavaScript, TypeScript, Python, Rust, C, C++), with each file's breakpoints. */
    debugStart?(project: string, path: string, breakpoints: Record<string, CodeBreakpoint[]>, how?: CodeDebugHow): Promise<{ ok: true; adapter: string; breakpoints?: Record<string, CodeBreakpointSet[]> } | (NotesFailure & { missing?: boolean })>;
    /** Debugs a program already running on this computer: Node or Python by its debugger's port, a built program by its process id. */
    debugAttach?(project: string, kind: 'node' | 'python' | 'program', number: number, breakpoints: Record<string, CodeBreakpoint[]>, errors?: CodeDebugErrors): Promise<{ ok: true; adapter: string; breakpoints?: Record<string, CodeBreakpointSet[]> } | (NotesFailure & { missing?: boolean })>;
    /** Changes which errors stop the program being debugged. */
    debugErrors?(project: string, errors: CodeDebugErrors): Promise<{ ok: true } | NotesFailure>;
    debugBreakpoints?(project: string, path: string, breakpoints: CodeBreakpoint[]): Promise<{ ok: true; breakpoints: CodeBreakpointSet[] | null } | NotesFailure>;
    debugStep?(project: string, step: CodeDebugStep): Promise<{ ok: true } | NotesFailure>;
    debugFrame?(project: string, frame: number): Promise<{ ok: true; scopes: CodeDebugScope[] } | NotesFailure>;
    debugVariables?(project: string, ref: number): Promise<{ ok: true; variables: CodeDebugVariable[] } | NotesFailure>;
    debugEvaluate?(project: string, expression: string, frame?: number): Promise<{ ok: true; value: string; ref: number } | NotesFailure>;
    debugState?(project: string): Promise<{ running: false } | { running: true; adapter: string; stopped: CodeDebugStop | null }>;
    debugStop?(project: string): Promise<{ ok: true }>;
    onDebug?(listener: (event: CodeDebugEvent) => void): () => void;
    /** The language servers and debuggers Code uses, and the person's own (`code-tools.json` on this computer). */
    tools?(project: string | null): Promise<CodeTools | NotesFailure>;
    addTool?(tool: CodeToolDraft): Promise<{ ok: true } | NotesFailure>;
    removeTool?(kind: 'server' | 'debugger', name: string): Promise<{ ok: true } | NotesFailure>;
    /** Extensions on Open VSX matching words. */
    extSearch?(query: string): Promise<CodeExtensionFound[] | NotesFailure>;
    /** Downloads an extension (`namespace.name`) and keeps its snippets; none of its code runs. */
    extInstall?(id: string): Promise<{ ok: true; id: string; name: string } | NotesFailure>;
    extRemove?(id: string): Promise<{ ok: true } | NotesFailure>;
    /** The TextMate grammar an installed extension has for a file's language, or null. */
    grammar?(path: string): Promise<CodeGrammar | null | NotesFailure>;
    /** Merges a branch into the current one; with conflicts the merge stays open (`conflicts` files) to settle. */
    merge?(project: string, branch: string): Promise<{ ok: true; conflicts: number } | NotesFailure>;
    /** Finishes the merge (or rebase, cherry-pick) once nothing is in conflict, or gives it up. */
    mergeFinish?(project: string): Promise<{ ok: true; conflicts?: number } | NotesFailure>;
    mergeAbort?(project: string): Promise<{ ok: true } | NotesFailure>;
    /** Stages files for the next commit, as they are now; a commit then takes only what is staged. */
    stage?(project: string, paths: string[]): Promise<{ ok: true } | NotesFailure>;
    /** Takes files out of the next commit again; the files stay as they are. */
    unstage?(project: string, paths: string[]): Promise<{ ok: true } | NotesFailure>;
    /** A file's changes one by one: those that can still be staged, and those that are. */
    parts?(project: string, path: string): Promise<{ ok: true; unstaged: CodePart[]; staged: CodePart[] } | NotesFailure>;
    /** Stages some of a file's changes (`on`), or takes them out of the next commit; named as `parts` gave them. */
    stageParts?(project: string, path: string, ids: string[], on: boolean): Promise<{ ok: true } | NotesFailure>;
    /** Starts a rebase onto a branch, or a cherry-pick or revert of a commit; conflicts stay open to settle, as a merge's do. */
    gitBegin?(project: string, kind: 'rebase' | 'cherry-pick' | 'revert', target: string): Promise<{ ok: true; conflicts: number } | NotesFailure>;
    /** Commits what is staged, or everything changed when nothing is. `amend` adds what is staged to the last commit instead; an empty message then keeps its own. */
    commit(project: string, message: string, amend?: boolean): Promise<{ ok: true; commit: string } | NotesFailure>;
    push(project: string): Promise<{ ok: true; branch: string } | NotesFailure>;
    /** Asks the remote what is new (git fetch); then the branch's state. */
    fetch?(project: string): Promise<CodeGit | NotesFailure>;
    /** Brings in what is new on the remote branch (git pull, merging); conflicts stay open to settle. */
    pull?(project: string): Promise<{ ok: true; conflicts: number } | NotesFailure>;
    /** Puts uncommitted changes aside (git stash, new files too). */
    stash?(project: string, message: string): Promise<{ ok: true } | NotesFailure>;
    /** The changes put aside, newest first. */
    stashes?(project: string): Promise<{ stashes: CodeStash[] } | NotesFailure>;
    /** Brings changes put aside back: `keep` leaves them in the list too. */
    unstash?(project: string, index: number, keep: boolean): Promise<{ ok: true; conflicts: number } | NotesFailure>;
    /** Throws away changes put aside. */
    dropStash?(project: string, index: number): Promise<{ ok: true } | NotesFailure>;
    onChanged(listener: (change: CodeChanged) => void): () => void;
    onTests(listener: (event: CodeTestsEvent) => void): () => void;
    /** Language smarts from a language server on this computer: what a file holds now (opened the first time). */
    lspSync(project: string, path: string, text: string, again?: boolean): Promise<CodeLanguage>;
    /** Stops the project's language servers (another project was opened). */
    lspStop(project: string): Promise<unknown>;
    lspClose(project: string, path: string): Promise<unknown>;
    /** Every problem known in the project, file by file. */
    lspProblems(project: string): Promise<{ path: string; items: CodeProblem[] }[]>;
    lspAsk(project: string, path: string, kind: CodeAsk, line: number, character: number, extra?: string): Promise<CodeAnswer>;
    /** Suggestions as you type: the code the model running on this computer would write between `before` and `after`. */
    suggest(path: string, before: string, after: string): Promise<CodeSuggestion>;
    /** A rename's changes to other files, made on disk. */
    applyEdits(project: string, files: { path: string; edits: CodeTextEdit[] }[]): Promise<{ ok: true; changed: string[] } | NotesFailure>;
    onProblems(listener: (event: CodeProblems) => void): () => void;
  };
  /** The Docs app: documents kept like notes, as Markdown in `docs/<folder>/<doc>.md`. Only the Tauri shell has it. */
  docs?: NonNullable<MobiusBridge['notes']>;
  /** The Wiki app: pages kept like notes, as Markdown in `wiki/<folder>/<page>.md`, and the changes offered to it. */
  wiki?: Omit<NonNullable<MobiusBridge['notes']>, 'versions'> & {
    versions?(path: string): Promise<WikiVersion[] | NotesFailure>;
    incoming?(): Promise<WikiChange[]>;
    offer?(from: string, text: string, page?: string): Promise<WikiChange | NotesFailure>;
    /** Keep a change: its line (or `text`, edited first) is added to its page. */
    keepChange?(id: string, text?: string): Promise<{ ok: true; change: WikiChange; line: string } | NotesFailure>;
    declineChange?(id: string): Promise<{ ok: true; change: WikiChange } | NotesFailure>;
    /** Undo a keep (`keptLine` is taken back out of the page) or a decline: the change waits again. */
    undoChange?(change: WikiChange, keptLine: string | null): Promise<{ ok: true } | NotesFailure>;
  };
  /** The Slides app: decks kept like notes, as Markdown in `slides/<folder>/<deck>.md`. Only the Tauri shell has it. */
  slides?: NonNullable<MobiusBridge['notes']>;
  /** The Video app: projects in `video/`, each with its clips and `cut.json`. Only the Tauri shell has it. */
  video?: {
    projects(): Promise<VideoProject[] | NotesFailure>;
    createProject(name: string): Promise<{ name: string } | NotesFailure>;
    readCut(project: string): Promise<{ project: string; text: string | null; modified: number | null } | NotesFailure>;
    /** Refused with `conflict` when the cut changed since `base` (null: there was none). */
    saveCut(project: string, text: string, base: number | null): Promise<{ project: string; modified: number } | NotesFailure>;
    addClip(project: string, name: string, data: string): Promise<{ project: string; clip: string } | NotesFailure>;
    showFolder(project: string): Promise<{ ok: true } | NotesFailure>;
    /** A film made from the cut (base64 MP4 or WebM), saved in the project's `Exports` folder under a fresh name. */
    saveExport(project: string, name: string, data: string): Promise<{ project: string; file: string } | NotesFailure>;
    /** Opens the project's `Exports` folder. */
    showExports(project: string): Promise<{ ok: true } | NotesFailure>;
    /** A clip's sound as a waveform for the timeline: the lowest and highest sample over each `per` frames. */
    peaks?(project: string, clip: string): Promise<{ ok: true; rate: number; frames: number; per: number; peaks: [number, number][] } | NotesFailure>;
    /** Where someone may be speaking between `from` and `to` seconds of a clip, in the clip's own time. */
    spoken?(project: string, clip: string, from: number, to: number): Promise<{ ok: true; stretches: [number, number][] } | NotesFailure>;
    /**
     * That part of a clip written down by the listener chosen in Settings. `segments` are timed from `from`; a listener
     * that gives no times gives only `text`. `setup`: nobody is chosen to listen, or what was chosen isn't set up.
     */
    writeDown?(project: string, clip: string, from: number, to: number): Promise<{ ok: true; text: string; segments?: { start: number; end: number; text: string }[] } | { ok: false; error?: string; message?: string; setup?: boolean }>;
    /** Lets go of the clip's sound once its words are written down, or writing them was stopped. */
    doneListening?(): Promise<{ ok: true }>;
    /**
     * Opens a clip in the computer's own player, for one this window cannot play (an H.264 film where the window has no
     * decoder for it). `project` and `clip` as the `media` address takes them: a project's clip, `@slides` + "deck\nlink",
     * or `@media` + a library key. Only sound and film files open.
     */
    openElsewhere?(project: string, clip: string): Promise<{ ok: true } | { ok: false; message: string }>;
    onChanged(listener: (change: VideoChanged) => void): () => void;
  };
  /** The Skills app. Only the Tauri shell has it. */
  skills?: {
    list(): Promise<SkillInfo[] | NotesFailure>;
    read(name: string): Promise<SkillContent | NotesFailure>;
    /** Keeps the version it replaces. Refused with `conflict` when it changed since `base`. */
    save(name: string, text: string, base: number | null): Promise<{ name: string; modified: number } | NotesFailure>;
    create(title: string, description: string): Promise<{ name: string; text: string; modified: number } | NotesFailure>;
    /** Adds a skill someone shared, from its SKILL.md text. */
    install(text: string): Promise<{ name: string; text: string; modified: number } | NotesFailure>;
    restore(name: string, version: number): Promise<{ name: string; modified: number } | NotesFailure>;
    remove(name: string): Promise<{ removed: string } | NotesFailure>;
    /** Skills other agents keep on this computer (Claude Code, Codex, Hermes), with why any cannot be brought in. */
    found?(): Promise<FoundSkill[] | NotesFailure>;
    /** Brings one of those in as an Ability, by where it is from and its folder there. */
    bringIn?(from: string, folder: string): Promise<{ name: string; text: string; modified: number } | NotesFailure>;
    /** The skills in a GitHub repository (`owner/name` or a link to it, or to a folder in it), read and scanned. */
    fromRepo?(repo: string): Promise<RepoSkills | NotesFailure>;
    /** Brings one of those in as an Ability: the repository, its branch, and the skill's folder in it. */
    bringInRepo?(repo: string, ref: string, folder: string): Promise<{ name: string; text: string; modified: number } | NotesFailure>;
    onChanged(listener: (change: { name: string | null; by: string }) => void): () => void;
  };
  /** The Paint app (docs/design/paint.md): pictures made of layers, kept as OpenRaster files in `canvas/`. */
  paint?: {
    list(): Promise<PaintInfo[] | NotesFailure>;
    /** A name no picture has yet: `name`, or `name 2` and so on. */
    freshName(name: string): Promise<{ name: string } | NotesFailure>;
    read(name: string): Promise<PaintContent | NotesFailure>;
    /** The picture small, as base64 PNG. */
    thumbnail(name: string): Promise<{ data: string } | NotesFailure>;
    /** Refused with `conflict` when the file changed since `base` (null: a new picture). */
    save(name: string, doc: PaintDoc, base: number | null): Promise<{ name: string; modified: number } | NotesFailure>;
    rename(name: string, to: string): Promise<{ name: string } | NotesFailure>;
    /** To the deleted pictures (`canvas/.deleted/`); `recover` puts it back. */
    delete(name: string): Promise<{ ok: true } | NotesFailure>;
    recover(name: string): Promise<{ name: string } | NotesFailure>;
    /** The picture flattened (`file` is its name with the format's ending, `data` base64), kept in Photo's Paint album. */
    export(file: string, data: string): Promise<{ path: string } | NotesFailure>;
    /** The picture as a Photoshop file (`data` base64), saved as `Exports/<name>.psd` in the workspace, never over a file there. */
    exportPsd?(name: string, data: string): Promise<{ path: string } | NotesFailure>;
    /** The picture flattened (base64) as a file in the workspace's Exports. */
    exportImage?(name: string, ext: 'png' | 'jpg' | 'webp', data: string): Promise<{ path: string } | NotesFailure>;
    /** Edit in Paint: the picture flattened (base64 PNG), kept beside photo `source` as `<name>-edit.png`, over `previous` (the one saved before) when that is still there. */
    saveBack(source: string, previous: string | null, data: string): Promise<{ path: string } | NotesFailure>;
    /** A picture changed outside Paint: Mobius added layers to it (canvas.add_layers). */
    onChanged?(listener: (change: { name: string; /** The token its new layers are marked with. */ token?: string | null; by: 'assistant' }) => void): () => void;
  };
  /** The Photo app: albums in `photos/`, each photo's edits beside it as `<photo>.edits.json`. Only the Tauri shell has it. */
  photos?: {
    albums(): Promise<PhotoAlbum[] | NotesFailure>;
    createAlbum(name: string): Promise<{ name: string } | NotesFailure>;
    /** `small` (a thumbnail) lets a raw camera file show the JPEG embedded in it, which is quick. */
    read(path: string, small?: boolean): Promise<PhotoContent | NotesFailure>;
    /** Refused with `conflict` when the edits changed since `base` (null: there were none). */
    saveEdits(path: string, text: string, base: number | null): Promise<{ path: string; editsModified: number } | NotesFailure>;
    /** `data` is the picture as base64. */
    add(album: string, name: string, data: string): Promise<{ path: string } | NotesFailure>;
    /** Generative fill: `picture`, `mask` (see-through where it may change) and `marked` (that part white on black) are
     *  PNGs as base64, sent with `prompt` to the image model chosen in Settings, AI model, Pictures; `data` is its picture. */
    fill?(picture: string, mask: string, marked: string, prompt: string): Promise<{ ok: true; data: string } | NotesFailure>;
    /** Keeps a picture made for a photo in `album` (a fill) in the album's hidden layers folder; `file` is how the
     *  photo's edits place it (`.layers/<name>`), `path` is where it is (`album/.layers/<name>`). */
    addLayer?(album: string, name: string, data: string): Promise<{ path: string; file: string } | NotesFailure>;
    /** Deletes a layer that was not kept (`album/.layers/<name>`). */
    deleteLayer?(path: string): Promise<{ path: string } | NotesFailure>;
    /** People: the faces in a picture sent as RGB bytes (base64, `width` × `height`, each at most 640), found on this
     *  computer by the built-in face model. Boxes are on that picture, 0 to 1, surest first. */
    faces?(rgb: string, width: number, height: number): Promise<{ ok: true; faces: { x: number; y: number; w: number; h: number; score: number }[] } | NotesFailure>;
    /** Select subject: where the main subject of a picture sent as RGB bytes (base64, `width` × `height`, each at most
     *  640) is, found on this computer by the built-in model: one byte a pixel (0 none, 255 all), base64, row by row. */
    subject?(rgb: string, width: number, height: number): Promise<{ ok: true; mask: string } | NotesFailure>;
    /** The person's own filters, kept in Photos' hidden `.presets` folder: each file and its look (an adjustment's
     *  name, amounts, `mix` and `curve`, as written in the edits, with no id or area). */
    presets?(): Promise<{ ok: true; presets: { file: string; look: Record<string, unknown> }[] } | NotesFailure>;
    /** Keeps a look (JSON text, with a name) as a filter: `<name>.json`, or with a number when that is taken. */
    savePreset?(text: string): Promise<{ file: string; look: Record<string, unknown> } | NotesFailure>;
    removePreset?(file: string): Promise<{ file: string } | NotesFailure>;
    /** The person's smart albums: the text of the hidden `photos/.smart.json` (`[]` when there are none). */
    smartAlbums?(): Promise<{ text: string } | NotesFailure>;
    /** Keeps the smart albums, the whole list as JSON text. */
    saveSmartAlbums?(text: string): Promise<{ saved: true } | NotesFailure>;
    /** Saves a picture made from photo `path` beside it as `<name> edited.<ext>` (`ext` jpg, the default, png or webp). */
    export(path: string, data: string, ext?: 'jpg' | 'png' | 'webp'): Promise<{ path: string } | NotesFailure>;
    /** Renames a photo in its album (its edits go with it); a name already taken gets a number. */
    rename(path: string, name: string): Promise<{ path: string } | NotesFailure>;
    /** Moves a photo and its edits into another album. */
    move(path: string, album: string): Promise<{ path: string } | NotesFailure>;
    /** Makes a copy of a photo (Lightroom's virtual copy): the same picture with edits of its own, starting as the
     *  photo's are, at `album/photo.jpg~N`. A copy is renamed and moved with its photo; deleted, it waits in Recently
     *  Deleted as a photo of its own. */
    duplicate?(path: string): Promise<{ path: string } | NotesFailure>;
    /** Moves a photo and its edits to Recently Deleted; `deleted` is its path there. */
    delete(path: string): Promise<{ path: string; deleted: string } | NotesFailure>;
    /** What is in Recently Deleted, each photo with the album it came from (paths are within Recently Deleted). */
    deleted(): Promise<(PhotoInfo & { album: string })[] | NotesFailure>;
    readDeleted(path: string): Promise<PhotoContent | NotesFailure>;
    /** Puts a photo back in its album, making the album again if it has gone. */
    recover(path: string): Promise<{ path: string } | NotesFailure>;
    /** Deletes everything in Recently Deleted for good. */
    emptyDeleted(): Promise<{ emptied: true } | NotesFailure>;
    renameAlbum(album: string, name: string): Promise<{ name: string } | NotesFailure>;
    /** Its photos go to Recently Deleted; refused when it holds other files. */
    deleteAlbum(album: string): Promise<{ name: string; deleted: number } | NotesFailure>;
    onChanged(listener: (change: PhotosChanged) => void): () => void;
  };
  /** The Studio app: songs kept like notes, as JSON in `studio/<folder>/<song>.json`. Only the Tauri shell has it. */
  songs?: NonNullable<MobiusBridge['notes']> & {
    /** Save a song rendered in the window (WAV, base64, up to 64 MB) in the workspace's `Exports` folder, never over a
     *  file there: `saved` is where it went (`Exports/<name>`). */
    saveExport?(path: string, name: string, base64: string): Promise<{ path: string; saved: string; name: string } | NotesFailure>;
    /** Open the workspace's `Exports` folder in the system's file manager. */
    showExports?(): Promise<{ ok: true } | NotesFailure>;
    /** Music's library of Workbench devices, `studio/Devices/<name>.json`, newest first: each file's JSON, or why not. */
    devices?(): Promise<{ ok: true; devices: { file: string; modified: number; device?: unknown; error?: string }[] } | NotesFailure>;
    /** Keep a device (its JSON) in the library under its name, or its name with a number when that is taken. */
    saveDevice?(text: string): Promise<{ ok: true; file: string; saved: string } | NotesFailure>;
    /** Take a device out of the library, by its file's name. */
    removeDevice?(file: string): Promise<{ ok: true } | NotesFailure>;
  };
  /** Music's own sound engine, playing through the computer's sound output (Windows for now). Only the Tauri shell
   *  has it; without it Music plays in the window. Each call answers `{ ok: false, message }` when it can't. */
  music?: {
    /** Open the sound output if it isn't yet, and say which one it is. */
    /** `silent` when there is no sound output: the engine still plays (and keeps time), unheard. */
    engine(): Promise<{ ok: true; device: string; silent?: boolean; sampleRate: number; latencyMs: number } | NotesFailure>;
    /** Take the song file (version 1 or 2) the window has open; while playing, it goes on with the change. With the song's
     *  page `path`, its audio clips' files are read from the song's folder; any it cannot read are in `missing`. */
    load(song: unknown, path?: string | null): Promise<{ ok: true; missing?: string[] } | NotesFailure>;
    /** Play from a beat, or from where the playhead was left; round `loop` (beats) if given, with the metronome if `click`. */
    play(fromBeat?: number, loop?: { start: number; end: number } | null, click?: boolean): Promise<{ ok: true; beat: number } | NotesFailure>;
    /** Play the Session view from the first beat; `launches` (track id to slot, or null) start at once. */
    playSession?(click?: boolean, launches?: Record<string, number | null>): Promise<{ ok: true } | NotesFailure>;
    /** Start a track's clip in `slot` (or stop it, with null) at the next bar line. */
    launch?(trackId: string, slot: number | null): Promise<{ ok: true } | NotesFailure>;
    /**
     * Sound a note of a track of the loaded song at once, playing or not (a key pressed, a note put in): `seconds` long
     * (0.35). Given a sound instead of a track id (the Library's preview), that sound is heard on no track.
     */
    preview?(trackId: string | { instrument: string; sound?: unknown; kit?: unknown }, pitch: number, velocity?: number, seconds?: number): Promise<{ ok: true } | NotesFailure>;
    /** A count-in: `beats` ticks at the song's tempo (or `tempo`), a high one first, from 50 ms on; null cuts one short. */
    countIn?(beats: number | null, tempo?: number): Promise<{ ok: true } | NotesFailure>;
    /** The MIDI keyboards the computer has, and the one listened to (null for none). */
    midiInputs?(): Promise<{ ok: true; inputs: string[]; listening: string | null } | NotesFailure>;
    /** Listen to the MIDI keyboard called `input` (or to none, with null): it plays the armed track. */
    listen?(input: string | null): Promise<{ ok: true; listening: string | null } | NotesFailure>;
    /** The track of the loaded song a keyboard plays (or none, with null). */
    arm?(trackId: string | null): Promise<{ ok: true } | NotesFailure>;
    /** The audio tracks armed to record their inputs (none closes the input). Each is heard from the channels it picks
     *  (Live's Auto monitoring): `input` is the input's name, or null with `inputProblem` saying why; `channels` how
     *  many it gives. */
    armInputs?(trackIds: string[]): Promise<{ ok: true; input?: string | null; inputProblem?: string; channels?: number } | NotesFailure>;
    /** Record each armed audio track's input while the song plays (true; only `trackIds` of them when given), or end
     *  the takes (false; Stop ends them too). Each take is saved in the song's Samples/Recorded folder and announced
     *  with onTake. */
    record?(on: boolean, trackIds?: string[]): Promise<{ ok: true; file?: string; take?: MusicTake | null; takes?: MusicTake[] } | NotesFailure>;
    /** The computer's sound inputs to record from, and the one chosen (null for the default). */
    inputs?(): Promise<{ ok: true; inputs: { name: string; channels: number }[]; using: string | null } | NotesFailure>;
    /** Record from the input called `name`, or the computer's default with null; the armed audio tracks switch at
     *  once and it answers as `armInputs` does. */
    useInput?(name: string | null): Promise<{ ok: true; input?: string | null; inputProblem?: string; channels?: number } | NotesFailure>;
    /** An audio file's waveform (`file` relative to the folder of the song at page `path`): the lowest and highest
     *  sample over each `per` frames (default 256; more when the file would give over 100,000 points). */
    /**
     * The notes sung or played in an audio file of the song at `path`, one at a time (the pitch editor): each note's start
     * and end in seconds of the file, its pitch as a MIDI note with fractions and its level in dBFS, and the pitch line
     * (a reading every `hop` seconds, null where nothing sounds).
     */
    pitchNotes?(path: string, file: string): Promise<{ ok: true; hop: number; curve: (number | null)[]; notes: { start: number; end: number; pitch: number; level: number }[] } | NotesFailure>;
    /** The notes heard in a sound, chords included (Basic Pitch): seconds into the file, MIDI pitch, loudness 0 to 1. */
    heardNotes?(path: string, file: string): Promise<{ ok: true; notes: { start: number; end: number; pitch: number; velocity: number }[] } | NotesFailure>;
    peaks?(path: string, file: string, per?: number): Promise<{ ok: true; rate: number; frames: number; per: number; peaks: [number, number][] } | NotesFailure>;
    /** Saves a sound brought to the song at `path` (a WAV, as base64) in its Samples folder, under `name` made safe
     *  and numbered if taken; `file` is relative to the song's folder, for a sampler or pad to name. */
    importSample?(path: string, name: string, base64: string): Promise<{ ok: true; file: string } | NotesFailure>;
    /** The WAV files in the song's Samples folder, Recorded included, relative to the song's folder. */
    samples?(path: string): Promise<{ ok: true; files: string[] } | NotesFailure>;
    /** A take has been saved: add it as an audio clip on its track. */
    onTake?(listener: (take: MusicTake) => void): () => void;
    /** A key pressed on the armed track, held until it is pressed again with velocity 0 (lifted). */
    press?(pitch: number, velocity: number): Promise<{ ok: true } | NotesFailure>;
    /** Listen to one effect's parts while playing, for the Workbench's cables (position `levels`), or to none. */
    watch?(trackId: string | null, fxId: string | null): Promise<{ ok: true } | NotesFailure>;
    /** Measure the level between one track's devices while playing (position `levels`), or no track's. */
    meterChain?(trackId: string | null): Promise<{ ok: true } | NotesFailure>;
    stop(): Promise<{ ok: true } | NotesFailure>;
    /** Move the playhead: playing goes on from there, stopped starts there next. */
    seek(beat: number): Promise<{ ok: true; beat: number } | NotesFailure>;
    /** Render a song (or the loaded one) to WAV in `Exports`, as `songs.saveExport` saves. The file is 32-bit float, so
     *  nothing is clipped; `peakDb` is its loudest sample and `over` how many samples pass 0 dBFS. */
    /** `format`: `wav32` (the default), `wav24`, `wav16`, `flac24`, `flac16`, `mp3` (320 kbps) or `mp3-192`; 16 and 24-bit are dithered once. */
    render(path: string, name: string, song?: unknown, format?: string): Promise<{ path: string; saved: string; name: string; peakDb?: number; over?: number; clipped?: boolean } | NotesFailure>;
    /** Freezes a track (Live 12 manual, 38.1.4): renders its instrument, clips and effects into the song's
     *  Samples/Processed/Freeze folder; set the track's `frozen: { file }` to play that in their place. */
    freeze?(path: string, trackId: string, song?: unknown): Promise<{ ok: true; file: string; /** How long the file is, in seconds. */ seconds?: number } | NotesFailure>;
    /** Each heard track, each return and Main as its own 32-bit float WAV, the same length, in a new folder
     *  `Exports/<name> stems` (Live's All Individual Tracks). Silent tracks have no file. */
    /** Music's Make place: `takes` sounds made from words by the sound server (`soundUrl`), saved as WAVs in the song's
     *  `Samples/Made` folder. `setup` says no server answered, so the window can offer the address. */
    /** Plug-ins found on this computer (docs/design/plugins.md): each file's plug-ins, and files that couldn't be read.
     *  `fresh` reads every file again. */
    plugins?(fresh?: boolean): Promise<{ ok: true; plugins: { file: string; id: string; name: string; vendor: string; version: string; features: string[] }[]; broken: { file: string; message: string }[] } | { ok: false; message: string }>;
    /** Starts plug-in effect `fx`'s program, restoring `state` (base64). `missing`: its file isn't on this computer. */
    pluginStart?(fx: string, file: string, id: string, state?: string): Promise<{ ok: true; name: string; params: { id: number; name: string; module: string; min: number; max: number; default: number; value: number; stepped: boolean; automatable: boolean }[]; latency: number } | { ok: false; message: string; missing?: boolean }>;
    /** Plug-in effect `fx`'s own state, as base64 for the song. */
    pluginSave?(fx: string): Promise<{ ok: true; state: string } | { ok: false; message: string }>;
    pluginStop?(fx: string): Promise<{ ok: true } | { ok: false; message: string }>;
    /** How each effect's plug-in is doing. */
    /** Opens plug-in `fx`'s own window titled `title` (or brings it to the front), or closes it. */
    pluginWindow?(fx: string, open: boolean, title: string): Promise<{ ok: true } | { ok: false; message: string }>;
    /** What happens in a plug-in's own window: a parameter turned there, its state changed, or the window closed. */
    onPlugin?(listener: (note: PluginWindowNote) => void): () => void;
    pluginStatus?(fx: string[]): Promise<{ ok: true; status: Record<string, 'absent' | 'running' | 'late' | 'stopped'> } | { ok: false; message: string }>;
    makeSound?(path: string, ask: { prompt: string; seconds: number; takes: number; seed: number }): Promise<{ ok: true; files: string[] } | { ok: false; message: string; setup?: boolean; files?: string[] }>;
    /** Music's Make place, loops: `takes` loops of `bars` in the song's tempo, key and signature from the loop server
     *  (`loopUrl`, ace-server with ACE-Step 1.5), each cut to exactly its bars and saved like sounds. */
    makeLoop?(path: string, ask: { prompt: string; tempo: number; key: string; signature: readonly [number, number]; bars: number; takes: number; seed: number; /** A part for the arrangement: made once through rather than as a loop (up to 64 bars). */ part?: boolean }): Promise<{ ok: true; files: string[] } | { ok: false; message: string; setup?: boolean; files?: string[] }>;
    /** Make, on an audio clip: seconds `from` to `to` of its WAV made again from words (Repaint), or carried on past its end when `to` is past it (Extend), saved whole in Samples/Made. */
    reworkClip?(path: string, ask: { prompt: string; tempo: number; key: string; signature: readonly [number, number]; file: string; from: number; to: number; seed: number }): Promise<{ ok: true; file: string; seconds: number; extended: boolean } | { ok: false; message: string; setup?: boolean }>;
    /** Making sounds on this computer: whether the sound program and model are here, and their download. */
    soundStatus?(): Promise<DeviceSoundStatus | { ok: false; message: string }>;
    /** Downloads the sound program and model, checked against their pinned SHA-256s; progress comes through `onSound`. */
    soundSetup?(): Promise<DeviceSoundStatus | { ok: false; message: string }>;
    soundCancel?(): Promise<{ ok: boolean; message?: string }>;
    soundRemove?(): Promise<{ ok: boolean; message?: string }>;
    onSound?(listener: (status: DeviceSoundStatus) => void): () => void;
    /** The same for loops: ACE-Step's models beside the sound add-on's program (its ace-server), through `onLoop`. */
    loopStatus?(): Promise<DeviceSoundStatus | { ok: false; message: string }>;
    loopSetup?(): Promise<DeviceSoundStatus | { ok: false; message: string }>;
    loopCancel?(): Promise<{ ok: boolean; message?: string }>;
    loopRemove?(): Promise<{ ok: boolean; message?: string }>;
    onLoop?(listener: (status: DeviceSoundStatus) => void): () => void;
    /** The same for stems: the add-on's stem splitter (mobius-demucs) and Demucs's weights, through `onStems`. */
    stemsStatus?(): Promise<DeviceSoundStatus | { ok: false; message: string }>;
    stemsSetup?(): Promise<DeviceSoundStatus | { ok: false; message: string }>;
    stemsCancel?(): Promise<{ ok: boolean; message?: string }>;
    stemsRemove?(): Promise<{ ok: boolean; message?: string }>;
    onStems?(listener: (status: DeviceSoundStatus) => void): () => void;
    /** Separate Stems to New Audio Tracks (Live 12, ch. 22): seconds `start` to `start + seconds` of the song's `file`,
     *  split into Vocals, Drums, Bass and Others in Samples/Processed/Stems/<name>. Progress through `onStemsProgress`. */
    separateStems?(path: string, ask: { file: string; start: number; seconds: number; name: string }): Promise<{ ok: true; stems: { stem: 'vocals' | 'drums' | 'bass' | 'other'; name: string; file: string }[] } | { ok: false; message: string }>;
    onStemsProgress?(listener: (progress: { done: number }) => void): () => void;
    /** The same for changing a voice: the add-on's voice changer (audio.cpp) and SoulX-Singer's voice conversion. */
    voiceStatus?(): Promise<DeviceSoundStatus | { ok: false; message: string }>;
    voiceSetup?(): Promise<DeviceSoundStatus | { ok: false; message: string }>;
    voiceCancel?(): Promise<{ ok: boolean; message?: string }>;
    voiceRemove?(): Promise<{ ok: boolean; message?: string }>;
    onVoice?(listener: (status: DeviceSoundStatus) => void): () => void;
    /** Change Voice: the `take` (a stretch of one of the song's files) sung in the voice of the `voice` stretch, moved
     *  `shift` semitones or to the voice's range (`matchPitch`), kept in Samples/Processed/Voice/<name>.wav. */
    changeVoice?(path: string, ask: { take: { file: string; start: number; seconds: number }; voice: { file: string; start: number; seconds: number }; shift: number; matchPitch: boolean; name: string }): Promise<{ ok: true; file: string } | { ok: false; message: string }>;
    onVoiceProgress?(listener: (progress: { done: number }) => void): () => void;
    /** The same for singing: the voice changer's program, SoulX-Singer's singing model, a word list and an example singer. */
    singStatus?(): Promise<DeviceSoundStatus | { ok: false; message: string }>;
    singSetup?(): Promise<DeviceSoundStatus | { ok: false; message: string }>;
    singCancel?(): Promise<{ ok: boolean; message?: string }>;
    singRemove?(): Promise<{ ok: boolean; message?: string }>;
    onSing?(listener: (status: DeviceSoundStatus) => void): () => void;
    /** Sing: `notes` (seconds from the clip's start) sung to `lyrics`, kept in Samples/Processed/Sing/<name>.wav. */
    sing?(path: string, ask: { notes: { start: number; length: number; pitch: number }[]; lyrics: string; name: string; seed?: number }): Promise<{ ok: true; file: string } | { ok: false; message: string }>;
    onSingProgress?(listener: (progress: { done: number }) => void): () => void;
    renderStems?(path: string, name: string, song?: unknown, format?: string): Promise<{ ok: true; path: string; saved: string; files: { file: string; peakDb: number; over: boolean; clipped?: boolean }[] } | NotesFailure>;
    /** Where playback is, about 30 times a second while playing: each track's level and `master`'s, in dB. */
    onPosition(listener: (position: MusicPosition) => void): () => void;
    /** A control change as if the MIDI keyboard sent it (channel 0 to 15, controller and value 0 to 127). */
    control?(channel: number, number: number, value: number): Promise<{ ok: true } | NotesFailure>;
    /** Each control change (knob, fader, button) from the MIDI keyboard listened to, for the MIDI map. */
    onControl?(listener: (change: { channel: number; number: number; value: number }) => void): () => void;
    /** Each note a MIDI keyboard plays, so Capture hears it (velocity 0 to 1; 0 when the key is lifted). */
    onNote?(listener: (note: { pitch: number; velocity: number }) => void): () => void;
    /** A note as if the keyboard played it (velocity 0 to 127; 0 lifts it), for tests without a keyboard. */
    keyboardNote?(pitch: number, velocity: number): Promise<{ ok: true } | NotesFailure>;
    /** Each move of a held key's expression on the MIDI keyboard (its wheel, slide, pressure; an MPE keyboard's per
     *  note): bend in semitones, slide 0 to 1 (0.5 at rest), pressure 0 to 1 or null until it sends one. */
    onExpression?(listener: (moved: { pitch: number; bend: number; slide: number; pressure: number | null }) => void): () => void;
    /** A MIDI message (its bytes) as if the keyboard sent it, for tests without a keyboard. */
    keyboardMessage?(bytes: number[]): Promise<{ ok: true } | NotesFailure>;
  };
  /** The local Mobius space's homeserver (Messages): fetched from Mobius's releases the first time it opens, checked
   *  against a pinned SHA-256, and run on 127.0.0.1 only. Only the Tauri shell has it. */
  space?: {
    status(): Promise<SpaceStatus>;
    /** Fetch (the first time) and start it; follow it with onStatus. After a failure, call again to retry. */
    open(): Promise<SpaceStatus>;
    onStatus(listener: (status: SpaceStatus) => void): () => void;
  };
  /** The Design app: designs kept like notes, as JSON in `designs/<folder>/<design>.json`. Only the Tauri shell has it. */
  designs?: NonNullable<MobiusBridge['notes']> & {
    /** Name the design as it is now (`whenMs` left out) or a kept version, so it is kept for good; an empty name takes it off. */
    nameVersion?(path: string, name: string, whenMs?: number): Promise<{ whenMs: number; name: string } | NotesFailure>;
  };
  /** The Canvas app: boards kept like notes, as JSON in `boards/<folder>/<board>.json`. Only the Tauri shell has it. */
  boards?: NonNullable<MobiusBridge['notes']>;
  /** The Publish app: publications kept like notes, as JSON in `publish/<folder>/<name>.json`. Only the Tauri shell has it. */
  publish?: NonNullable<MobiusBridge['notes']>;
  /** The Motion app: compositions kept like notes, as JSON in `motion/<folder>/<name>.json`. Only the Tauri shell has it. */
  motion?: NonNullable<MobiusBridge['notes']>;
  /** The Scene app: 3D scenes kept like notes, as JSON in `scene/<folder>/<name>.json`, drawn by the window. Only the Tauri shell has it. */
  scene?: NonNullable<MobiusBridge['notes']> & {
    /** A file saved with the scene's files (a picture, a glTF), taking the place of the one of that name saved before. */
    keep(path: string, file: string, base64: string): Promise<NoteAttachment | NotesFailure>;
  };
  /** The Notebook app: Jupyter notebooks kept like notes, as `.ipynb` in `notebooks/<folder>/<name>.ipynb`. Only the Tauri shell has it. */
  notebooks?: NonNullable<MobiusBridge['notes']> & {
    /** Runs one cell in the notebook's own kernel (Python or Node.js on this computer, by `lang`, the notebook's kernel name), in its folder. */
    run(path: string, lang: string, code: string): Promise<CodeCellResult | (NotesFailure & { stopped?: true })>;
    /** Ends the notebook's kernel, a running cell with it; its variables are gone. */
    stop(path: string): Promise<unknown>;
    /** The variables of the notebook's kernel (none when it has no kernel yet, or a cell is running). */
    vars(path: string): Promise<{ ok: true; vars: NotebookVar[]; busy?: boolean } | NotesFailure>;
  };
  /** The Money app: books kept like notes, as JSON in `money/<folder>/<book>.json` (accounts, categories, budgets, rules), each year's transactions beside it as CSV. Only the Tauri shell has it. */
  money?: NonNullable<MobiusBridge['notes']> & {
    /** The book's transactions, one CSV a year (`<book> files/<year>.csv`), oldest year first. */
    years(path: string): Promise<{ year: string; text: string }[] | NotesFailure>;
    /** Writes one year's CSV, taking the place of what was there. */
    setYear(path: string, year: string, text: string): Promise<{ ok: true } | NotesFailure>;
  };
  /**
   * The Passwords app: KeePass vaults kept outside the workspace, opened in the host. Entries come without their
   * passwords; `reveal` gives one when the person asks to see it, and `copy` puts one on the clipboard from the host.
   * Only the Tauri shell has it. Results are JSON as crates/mobius-host/src/passwords.rs makes them.
   */
  /**
   * Sync with a Mobius server the person runs. The vault key stays in the system's secret store; `setUp` without a
   * recovery key makes a new vault and answers its recovery key once. Only the Tauri shell has it.
   */
  serverSync?: {
    /** The tabs open on the person's other computers, from the last sync round, most recently changed first. */
    tabsElsewhere?(): Promise<TabsElsewhere[]>;
    status(): Promise<ServerSyncStatus>;
    setUp(address: string, invite: string | null, recovery: string | null): Promise<{ ok: true; recoveryKey: string | null; status: ServerSyncStatus } | ServerSyncFailure>;
    recoveryKey(): Promise<{ recoveryKey: string } | ServerSyncFailure>;
    /** A one-time code for adding another computer; `until` is when it stops working (ms). */
    pairCode(): Promise<{ code: string; until: number } | ServerSyncFailure>;
    pause(paused: boolean): Promise<ServerSyncStatus | ServerSyncFailure>;
    syncNow(): Promise<ServerSyncStatus | ServerSyncFailure>;
    turnOff(): Promise<ServerSyncStatus | ServerSyncFailure>;
    onChanged(listener: (status: ServerSyncStatus) => void): () => void;
    /** Folders shared by or with this person. */
    shares(): Promise<{ shares: SharedFolder[] } | ServerSyncFailure>;
    /** Shares a workspace folder (inside an app's folder): its own key, kept on this person's server. */
    shareFolder(folder: string): Promise<{ ok: true; id: string; folder: string } | ServerSyncFailure>;
    /** A link that lets one person in, once, for `days` days. `from` is the name they see the folder as shared by. */
    invite(id: string, role: 'edit' | 'read', from: string, name?: string): Promise<{ link: string; member: string; days: number } | ServerSyncFailure>;
    /** What the owner calls a member ('' forgets it). Kept in the owner's own vault, never on the server. */
    nameMember?(id: string, member: string, name: string): Promise<{ ok: true } | ServerSyncFailure>;
    /** Joins a folder from a link; it goes in `place` (such as `docs`) under its own name. */
    accept(link: string, place: string): Promise<{ ok: true; id: string; folder: string } | ServerSyncFailure>;
    members(id: string): Promise<{ members: SharedFolderMember[] } | ServerSyncFailure>;
    removeMember(id: string, member: string): Promise<{ ok: true } | ServerSyncFailure>;
    /** After removing someone: the folder moves to a new key (and a new id, answered); the others follow by themselves. Owner only. */
    changeKey?(id: string): Promise<{ ok: true; id: string } | ServerSyncFailure>;
    /** Leaves a folder shared with this person, or stops sharing one of theirs. The files stay. */
    leave(id: string): Promise<{ ok: true } | ServerSyncFailure>;
    /** Tells the others in a shared folder where this person is in a file: `path` in the workspace, `from`/`to` offsets in its text. */
    present?(path: string, from: number, to: number, name: string): Promise<{ shared: boolean } | ServerSyncFailure>;
    /** Someone else moved their cursor in a shared folder. */
    onPresence?(listener: (someone: SharedPresence) => void): () => void;
    /** A file's earlier versions in a shared folder, newest first. Kept on the folder's server, sealed. */
    versions?(path: string): Promise<{ versions: SharedFileVersion[] } | ServerSyncFailure>;
    /** What a file in a shared folder was at version `n` (Markdown, text and app JSON files keep versions). */
    version?(path: string, n: number): Promise<{ text: string } | ServerSyncFailure>;
    /** Puts the file back to version `n` (a checkpoint first); everyone in the folder gets it. Not for viewers. */
    restoreVersion?(path: string, n: number): Promise<{ ok: true } | ServerSyncFailure>;
    /** What changed lately in a shared folder (`folder` is the shared folder's own path): newest first, since `since` (ms). */
    activity?(folder: string, since: number): Promise<{ activity: SharedFolderActivity[] } | ServerSyncFailure>;
    /** The team this computer is signed in to on its Mobius server, or null. */
    team?(): Promise<{ team: ServerTeam | null } | ServerSyncFailure>;
    /** Makes a team on a Mobius server (its invite code when it has one), this person as its admin. Turns sync on when it was off. */
    makeTeam?(server: string, invite: string | null, team: string, name: string, email: string, password: string): Promise<{ team: ServerTeam } | ServerSyncFailure>;
    /** Joins a team from an admin's invitation link (`https://server/team/<id>#<code>`). */
    joinTeam?(link: string, name: string, email: string, password: string): Promise<{ team: ServerTeam } | ServerSyncFailure>;
    /** Signs this computer in with email and password; the person's files come with it. `link` is the team's address. */
    signInTeam?(link: string, email: string, password: string): Promise<{ team: ServerTeam } | ServerSyncFailure>;
    /** An invitation link for one more person (admins). */
    teamInvite?(role: 'admin' | 'member'): Promise<{ link: string; days: number } | ServerSyncFailure>;
    teamPeople?(): Promise<{ people: ServerTeamPerson[] } | ServerSyncFailure>;
    /** The job list (docs/design/mobius-job-runner.md): jobs for the person's runner, newest first. */
    jobs?(): Promise<{ jobs: AgentJob[]; runsHere: boolean } | ServerSyncFailure>;
    /** Sends a job to the runner; `app` is the app it is about (its folder name, such as docs). */
    addJob?(ask: string, app?: string | null): Promise<{ ok: true; id: string } | ServerSyncFailure>;
    keepJob?(id: string): Promise<{ ok: true } | ServerSyncFailure>;
    /** Throws away what a job changed: the runner puts the files back. */
    discardJob?(id: string): Promise<{ ok: true } | ServerSyncFailure>;
    teamRemove?(id: string): Promise<{ ok: true } | ServerSyncFailure>;
    teamRole?(id: string, role: 'admin' | 'member'): Promise<{ ok: true } | ServerSyncFailure>;
    /** Signs this computer out of its team; sync stays on with the person's files. */
    teamSignOut?(): Promise<{ ok: true } | ServerSyncFailure>;
    /** Shares a folder this person owns with someone in their team by name: it reaches each of their computers at its next sync, no link. */
    teamShare?(id: string, person: string, role: 'edit' | 'read'): Promise<{ ok: true; member: string } | ServerSyncFailure>;
    /** The team's groups, with their people's account ids. */
    teamGroups?(): Promise<{ groups: ServerTeamGroup[] } | ServerSyncFailure>;
    /** Admins: make a group, delete one, put someone in or take them out. */
    teamMakeGroup?(name: string): Promise<{ ok: true; id: string } | ServerSyncFailure>;
    teamDeleteGroup?(id: string): Promise<{ ok: true } | ServerSyncFailure>;
    teamGroupSet?(group: string, person: string, inside: boolean): Promise<{ ok: true } | ServerSyncFailure>;
    /** Shares a folder this person owns with a group (`role`), or with null stops; its people follow the group. */
    teamShareGroup?(id: string, group: string, role: 'edit' | 'read' | null): Promise<{ ok: true } | ServerSyncFailure>;
  };
  passwords?: {
    vaults(): Promise<{ vaults: PasswordVaultRow[]; open: number | null; lockMinutes: number } | PasswordsFailure>;
    /** With `withKeyFile`, the person says where a new key file goes; the vault then opens only with both. */
    create(name: string, password: string, withKeyFile?: boolean): Promise<{ vaults: PasswordVaultRow[]; open: number | null; lockMinutes: number } | PasswordsFailure>;
    addVault(): Promise<{ vaults: PasswordVaultRow[]; open: number | null; lockMinutes: number } | { ok: false; cancelled: true } | PasswordsFailure>;
    forget(index: number): Promise<{ vaults: PasswordVaultRow[]; open: number | null; lockMinutes: number } | PasswordsFailure>;
    /** The key file a vault opens with, from the person's pick (any file). */
    chooseKeyFile?(index: number): Promise<{ vaults: PasswordVaultRow[]; open: number | null; lockMinutes: number } | { ok: false; cancelled: true } | PasswordsFailure>;
    /** The vault opens with its password alone again. */
    forgetKeyFile?(index: number): Promise<{ vaults: PasswordVaultRow[]; open: number | null; lockMinutes: number } | PasswordsFailure>;
    /** Moves the vault into the workspace's synced folder, so it reaches the person's other computers. */
    syncVault?(index: number): Promise<{ vaults: PasswordVaultRow[]; open: number | null; lockMinutes: number } | PasswordsFailure>;
    unlock(index: number, password: string): Promise<{ vaults: PasswordVaultRow[]; open: number | null; lockMinutes: number } | PasswordsFailure>;
    lock(): Promise<unknown>;
    list(): Promise<{ name: string; groups: { id: string; name: string; parent: string | null }[]; entries: PasswordListed[] } | PasswordsFailure>;
    reveal(id: string): Promise<{ password: string } | PasswordsFailure>;
    otp(id: string): Promise<{ code: string; left: number; period: number } | PasswordsFailure>;
    /** An entry's earlier versions, newest first (KeePass keeps one on each change). Never a password. */
    history?(id: string): Promise<{ ok: true; versions: PasswordVersion[] } | PasswordsFailure>;
    /** An earlier version's password, by its `index`, when the person asks to see it. */
    revealOld?(id: string, index: number): Promise<{ password: string } | PasswordsFailure>;
    copy(id: string, field: 'password' | 'username' | 'otp'): Promise<{ ok: boolean; clearsIn?: number; message?: string }>;
    save(entry: Record<string, unknown>): Promise<{ ok: true; id: string } | PasswordsFailure>;
    /** Into the vault's recycle bin (binned true), or for good when it was in the bin already. */
    remove(id: string): Promise<{ ok: true; binned?: boolean } | PasswordsFailure>;
    /** The recycle bin's entries, newest first, with the group each came from. */
    bin?(): Promise<{ entries: { id: string; title: string; username: string; url: string; from: string | null }[] } | PasswordsFailure>;
    restore?(id: string): Promise<{ ok: true } | PasswordsFailure>;
    emptyBin?(): Promise<{ ok: true; removed: number } | PasswordsFailure>;
    /** The security check, worked out in the host: weak and reused passwords, and (breaches true, when the person asks)
     * how often each is in known breaches, by k-anonymity lookups. Never a password. */
    check?(breaches: boolean): Promise<{ ok: true; breaches: boolean; entries: PasswordCheck[] } | PasswordsFailure>;
    addGroup(name: string, parent: string | null): Promise<{ ok: true; id: string } | PasswordsFailure>;
    setLockMinutes(minutes: number): Promise<unknown>;
    showFile(index: number): Promise<unknown>;
    /** Asks the person for a list another password manager exported (CSV) and reads it in the host: what it holds, never a password. */
    importRead(): Promise<PasswordImportRead | { ok: false; cancelled: true } | PasswordsFailure>;
    /** Brings the list just read into the open vault, in a new group "From <app>". */
    importApply(): Promise<{ ok: true; added: number; group: string; codesLeftOut: number } | PasswordsFailure>;
    importCancel(): Promise<unknown>;
    /** Deletes the list just brought in (it holds every password in plain text). */
    removeList(): Promise<{ ok: true } | PasswordsFailure>;
    /** The open vault's entries for the page a Browser tab shows (its own site, https only): never their passwords. */
    forPage(tab: string): Promise<{ ok: true; entries: { id: string; title: string; username: string }[] }>;
    /** Fills an entry's user name and password into the tab's sign-in form, from the host. Does not submit. */
    fill(tab: string, id: string): Promise<{ ok: true; filled: string } | PasswordsFailure>;
    onOpened(listener: () => void): () => void;
    onLocked(listener: (change: { by: string }) => void): () => void;
  };
  /** The Media app: the person's films, shows, music, podcasts and audiobooks, in folders they added. Only the Tauri shell has it. */
  media?: {
    /** `media/library.json` (podcasts, where each item was left, playlists) and the folders Media watches. */
    library(): Promise<{ text: string; folders: { path: string; name: string }[] } | NotesFailure>;
    /** Writes the library whole. The folders are not in it: only addFolder changes those. */
    setLibrary(text: string): Promise<{ ok: true } | NotesFailure>;
    /** Asks the person for a folder and watches it. */
    addFolder(): Promise<{ ok: true; folders: { path: string; name: string }[] } | { ok: false; cancelled: true } | NotesFailure>;
    /** Stops watching a folder (by its number); its files stay. */
    removeFolder(index: number): Promise<{ ok: true; folders: { path: string; name: string }[] } | NotesFailure>;
    /** Every audio and video file in the folders and the downloaded podcasts, with its tags. */
    scan(): Promise<{ items: MediaFound[]; truncated: boolean; missing: string[] } | NotesFailure>;
    /** A file's picture (its own, or a cover beside it), as a `data:` address; null when it has none. */
    cover(key: string): Promise<{ dataUrl: string | null } | NotesFailure>;
    /** A film's subtitle files beside it. */
    subtitles(key: string): Promise<{ tracks: { kind: 'vtt' | 'srt'; label: string; text: string }[] } | NotesFailure>;
    /** The chapters inside a file (an .m4b's, or an MP3's ID3 chapters); empty when it has none. */
    chapters?(key: string): Promise<{ chapters: { start: number; title: string }[] } | NotesFailure>;
    /** A podcast feed's text, read from the web. */
    fetchFeed(url: string): Promise<{ text: string } | NotesFailure>;
    /** Downloads an episode into `media/Podcasts/<show>/<name>`; gives its key. */
    download(url: string, show: string, name: string): Promise<{ key: string } | NotesFailure>;
    onChanged(listener: (change: { path: string | null; by: string }) => void): () => void;
  };
  /** The Cards app: flashcard decks kept like notes, as JSON in `cards/<folder>/<deck>.json`, every review one row of `<deck> files/reviews.csv`. Only the Tauri shell has it. */
  cards?: NonNullable<MobiusBridge['notes']> & {
    /** The deck's review history, or an empty text before the first review. */
    reviews(path: string): Promise<{ text: string } | NotesFailure>;
    /** Writes the review history whole. */
    setReviews(path: string, text: string): Promise<{ ok: true } | NotesFailure>;
    /** An Anki package (`.apkg`, base64) brought in: each of its decks a deck of its own in `folder`, with its pictures. */
    bringAnki?(base64: string, folder: string): Promise<{ ok: true; decks: { path: string; name: string; cards: number; pictures: number }[]; skipped: number } | NotesFailure>;
  };
  /** The Type app: typefaces kept like notes, as JSON in `type/<folder>/<family>.json`; fonts it exports go beside each in `<family> files/`. Only the Tauri shell has it. */
  type?: NonNullable<MobiusBridge['notes']> & {
    /** Writes an exported font (`.ttf`/`.otf`, base64) beside the typeface, in place of the last one. */
    exportFont(path: string, file: string, base64: string): Promise<{ ok: true; path: string } | NotesFailure>;
    /** Installs a font exported beside the typeface for this Windows user (`full` is its full name). Elsewhere it says to open the file. */
    installFont?(path: string, file: string, full: string): Promise<{ ok: true } | { ok: false; message: string }>;
    /** Writes a UFO folder (`<Family>.ufo`, its files by path inside it) beside the typeface, in place of the last one. */
    exportUfo(path: string, folder: string, files: Record<string, string>): Promise<{ ok: true; path: string } | NotesFailure>;
    /** Asks the person to pick a UFO folder and reads its text files (plists and glyphs) for bringing in. */
    readUfo(): Promise<{ ok: true; name: string; files: Record<string, string> } | { ok: false; cancelled: true } | NotesFailure>;
  };
  /** The PDF app: PDFs kept as they are in `pdf/<folder>/<file>.pdf`, read and written whole as bytes (read as text, a PDF is empty). Only the Tauri shell has it. */
  pdf?: NonNullable<MobiusBridge['notes']> & {
    /** The file's bytes (base64) and when it last changed, the base for saving it. */
    readBytes(path: string): Promise<{ path: string; base64: string; modified: number } | NotesFailure>;
    /** Writes the file whole; refused ("changed elsewhere") if it changed since `base`. */
    saveBytes(path: string, base64: string, base?: number): Promise<{ path: string; modified: number } | NotesFailure>;
    /** A PDF brought in (from the computer, or made from others) as a new file in `folder`; a taken name gets a number. */
    addBytes(folder: string, name: string, base64: string): Promise<{ path: string; modified: number } | NotesFailure>;
    /** Mobius's answers for the PDF's fields (its pdf.fill), handed over once; null when there are none waiting. */
    takeFill?(path: string): Promise<{ path: string; values: Record<string, string | boolean> } | null>;
    /** Mobius has answers waiting for a PDF's fields. */
    onFill?(listener: (fill: { path: string }) => void): () => void;
    /** The window's page as printed (its print styles), kept as a new PDF in the Saved folder; refused where the window cannot make one. */
    fromWindow?(name: string): Promise<{ ok: true; path: string } | NotesFailure>;
  };
  /** The Forms app: forms kept like notes, as JSON in `forms/<folder>/<form>.json`, the answers one CSV beside each (`<form> files/answers.csv`). Only the Tauri shell has it. */
  forms?: NonNullable<MobiusBridge['notes']> & {
    /** The form's answers file, or an empty text when none came yet. */
    answers(path: string): Promise<{ text: string } | NotesFailure>;
    /** Writes the answers file whole. */
    setAnswers(path: string, text: string): Promise<{ ok: true } | NotesFailure>;
    /** A file someone attached to an answer, kept with the form's files under this name. */
    keep(path: string, file: string, base64: string): Promise<NoteAttachment | NotesFailure>;
  };
  /** The Rooms app: homes kept like notes, as JSON in `rooms/<folder>/<home>.json` (walls, doors, windows, room names), drawn by the window. Only the Tauri shell has it. */
  rooms?: NonNullable<MobiusBridge['notes']> & {
    /** A file saved with the home's files (its plan, a picture, a glTF), taking the place of the one of that name saved before. */
    keep(path: string, file: string, base64: string): Promise<NoteAttachment | NotesFailure>;
  };
  /** The Model app: parts kept like notes, as JSON in `cad/<folder>/<name>.json`, built by the host with Manifold. Only the Tauri shell has it. */
  cad?: NonNullable<MobiusBridge['notes']> & {
    /** The part built from its text (saved or not): corners and triangles as little-endian base64, its volume, its box and shapes that could not be made. */
    /** `path` is the part, whose files folder holds the meshes it brought in. */
    mesh(text: string, path?: string): Promise<CadMeshData | NotesFailure>;
    /** The part built and saved beside it as `<name>.stl`, `.obj`, `.3mf` or `.step` (exact solids, from CAD's Open CASCADE kernel where this copy has it), in its files folder. */
    export(path: string, kind: 'stl' | 'obj' | '3mf' | 'step', text: string): Promise<NoteAttachment | NotesFailure>;
    /** The part's drawing views (front, top, right, from a corner) on CAD's exact kernel: lines on the page in mm. */
    drawing(text: string): Promise<{ ok: true; drawing: CadDrawingData } | NotesFailure>;
    /** A drawing laid out on its sheet, saved in the part's files folder as `<name> drawing.dxf` or `.svg`. */
    saveDrawing(path: string, kind: 'dxf' | 'svg', content: string): Promise<NoteAttachment | NotesFailure>;
  };
  /** The Views app: dashboards kept like notes, as JSON in `views/<folder>/<view>.json`. Only the Tauri shell has it. */
  views?: NonNullable<MobiusBridge['notes']>;
  /** The Research app: reports kept like documents, as Markdown in `research/<folder>/<report>.md`. Only the Tauri shell has it. */
  research?: NonNullable<MobiusBridge['notes']>;
  /** The Reader app: articles kept to read later, as Markdown in `reading/<folder>/<article>.md`, and fetching one. */
  /** The Terminal app: the person's commands in a folder of the workspace (`cwd`, from the workspace with `/`). */
  terminal?: {
    places(): Promise<{ cwd: string; name: string; within?: string }[]>;
    /** Where `cd target` leads from `cwd`. */
    resolve(cwd: string, target: string): Promise<{ ok: true; cwd: string } | NotesFailure>;
    /** Tab completion: names in the folder a partly typed path points into, starting with its last part; folders end in `/`. */
    complete?(cwd: string, partial: string): Promise<{ ok: true; names: string[] } | NotesFailure>;
    run(cwd: string, command: string): Promise<(CodeTestRun & { cwd: string }) | NotesFailure>;
    start(cwd: string, command: string): Promise<{ id: number } | NotesFailure>;
    /** Starts a command typed at the prompt; what it prints comes from `output` as it runs, and `stop` stops it. */
    begin?(cwd: string, command: string): Promise<{ id: number } | NotesFailure>;
    output?(id: number): Promise<CodeProcess | NotesFailure>;
    processes(): Promise<CodeProcess[]>;
    stop(id: number): Promise<unknown>;
    // Real terminals (a pty on Linux/macOS, ConPTY on Windows), so vim, htop, ssh and password prompts work. They are
    // the person's own: the agent cannot read or type into them.
    /** The shells this computer has, best first; `shell` is what `open` takes. */
    shells?(): Promise<{ shell: string; name: string }[]>;
    /** Opens a terminal in `cwd` running `shell` ('' = the first of `shells`), `cols` x `rows` cells. */
    open?(cwd: string, shell: string, cols: number, rows: number): Promise<{ ok: true; id: number; shell: string; cwd: string } | NotesFailure>;
    /** Keys typed or pasted, as the terminal takes them (escape sequences for arrows and the like). No answer; calls keep their order. */
    write?(id: number, data: string): void;
    /** The terminal's new size in cells; the program in it is told. */
    resize?(id: number, cols: number, rows: number): Promise<{ ok: true; cols: number; rows: number } | NotesFailure>;
    /** The last part of what it printed (up to 512 KB) and its `end`: output events with a larger `end` are new. For drawing again after a reload. */
    read?(id: number): Promise<(TerminalSession & { ok: true; data: string; end: number; /** How much it had printed when keys last went in: questions before it were answered then. */ answered?: number }) | NotesFailure>;
    /** Every open terminal, oldest first (ended ones stay until closed). */
    sessions?(): Promise<TerminalSession[]>;
    /** Ends the shell and what runs in it, and forgets the terminal. */
    close?(id: number): Promise<{ ok: true } | NotesFailure>;
    /** What terminals print, as it comes. */
    onOutput?(listener: (output: TerminalOutput) => void): () => void;
    /** A terminal's shell ended, with its exit code. */
    onExit?(listener: (exit: { id: number; code: number }) => void): () => void;
  };
  databases?: {
    list(): Promise<DbInfo[]>;
    create(name: string): Promise<{ ok: true; name: string } | NotesFailure>;
    remove(name: string): Promise<{ ok: true } | NotesFailure>;
    /** A new, empty list: a database a team can change at once. */
    createList?(name: string): Promise<{ ok: true; name: string } | NotesFailure>;
    /** A database or list under another name, or in a folder of databases/ (`Leads` to `Team/Leads`). */
    rename?(name: string, to: string): Promise<{ ok: true; name: string } | NotesFailure>;
    /** The views saved for a database's tables, and setting them all. What comes back is checked by the app before use. */
    views?(name: string): Promise<{ ok: true; views: unknown[] } | NotesFailure>;
    setViews?(name: string, views: DbSavedView[]): Promise<{ ok: true } | NotesFailure>;
    /** Keeps a database as a list from now on (`list`), or a list as a plain database again. */
    setKind?(name: string, list: boolean): Promise<{ ok: true; name: string; list: boolean } | NotesFailure>;
    /** A CSV as a new table; the first row names the columns. */
    importCsv(name: string, table: string, csv: string): Promise<{ ok: true; table: string; columns: string[]; rows: number } | NotesFailure>;
    /** One statement, which may change the database; at most 1000 rows come back. */
    query(name: string, sql: string): Promise<DbResult>;
    /** Every row of a table to workspace/Exports as a .csv or .xlsx file; gives its path in the workspace. */
    export?(name: string, table: string, format: 'csv' | 'xlsx'): Promise<{ ok: true; saved: string } | NotesFailure>;
    /** One statement on a read-only connection (a view's tile): a statement that would change anything is refused. */
    read?(name: string, sql: string): Promise<DbResult>;
    /** Makes a column a pick list with these choices, or a plain column again with none. */
    setChoices?(name: string, table: string, column: string, choices: DbChoice[]): Promise<{ ok: true } | NotesFailure>;
    /** Pictures for a gallery: by rowid, the `data:` picture a column holds (a picture blob, a data: address, or a picture file's path in the workspace). */
    covers?(name: string, table: string, column: string, rowids: number[]): Promise<{ ok: true; covers: Record<string, string> } | NotesFailure>;
    /** Make a column point at another table's rows ('' = plain column again). */
    setLink?(name: string, table: string, column: string, to: string): Promise<{ ok: true } | NotesFailure>;
    /** Rows of a table whose name matches q, for picking a link. */
    linkRows?(name: string, table: string, q: string): Promise<{ ok: true; rows: DbLinkRow[] } | NotesFailure>;
    /** The names of the given rows of a table. */
    linkLabels?(name: string, table: string, rowids: number[]): Promise<{ ok: true; labels: Record<string, string> } | NotesFailure>;
    /** Rows in other tables whose link columns point at this row. */
    linkedFrom?(name: string, table: string, rowid: number): Promise<{ ok: true; rows: { table: string; column: string; rowid: number; label: string }[] } | NotesFailure>;
    onChanged(listener: (change: DbChange) => void): () => void;
  };
  reading?: NonNullable<MobiusBridge['notes']> & {
    fetch(url: string): Promise<{ ok: true; url: string; title: string; text: string } | { ok: false; message: string }>;
    /** Reader's feeds file (`reading/feeds.json`), empty text when there is none yet. */
    feeds?(): Promise<{ text: string }>;
    /** Writes the feeds file whole (a JSON object). */
    setFeeds?(text: string): Promise<{ ok: true } | { ok: false; message: string }>;
    /** Saves the feeds as OPML in Exports, for another feed reader. */
    exportFeeds?(opml: string): Promise<{ ok: true; path: string } | { ok: false; message: string }>;
  };
  /** The Notes app. Only the Tauri shell has it. */
  notes?: {
    list(): Promise<Notebook[] | NotesFailure>;
    read(path: string): Promise<NoteContent | NotesFailure>;
    /** `base` is the `modified` the page had when read; the save is refused if it changed since. */
    save(path: string, content: string, base: number | null): Promise<{ path: string; modified: number } | NotesFailure>;
    createNotebook(name: string): Promise<{ name: string } | NotesFailure>;
    createPage(notebook: string, title: string): Promise<NoteContent | NotesFailure>;
    remove(path: string): Promise<{ ok: true } | NotesFailure>;
    search(query: string): Promise<NoteHit[] | NotesFailure>;
    /** The notebook under a new name; links to its pages from other pages are written to it. */
    renameNotebook?(from: string, to: string): Promise<{ name: string; relinked: string[] } | NotesFailure>;
    /** The page moved to another notebook with its files, comments and versions; links to it follow it. */
    move?(path: string, notebook: string): Promise<{ path: string; relinked: string[] } | NotesFailure>;
    /** The page, or a whole notebook, moved to the Trash, where it is kept 30 days. */
    trash?(path: string): Promise<{ id: string; path: string } | NotesFailure>;
    trashNotebook?(name: string): Promise<{ id: string; name: string } | NotesFailure>;
    /** What is in the Trash, newest first. */
    deleted?(): Promise<DeletedNote[] | NotesFailure>;
    /** Puts it back where it was (a number added if the name was taken meanwhile). */
    restore?(id: string): Promise<{ kind: 'page'; path: string } | { kind: 'notebook'; name: string } | NotesFailure>;
    /** One thing in the Trash, or with null everything in it, gone for good. */
    forget?(id: string | null): Promise<{ ok: true } | NotesFailure>;
    /** The page's earlier versions, newest first: kept as the person typed, and from the workspace checkpoints. */
    versions?(path: string): Promise<NoteVersion[] | NotesFailure>;
    /** Add a file (base64) to the page's files folder; `ref` is the link to put in the page. */
    attach?(path: string, name: string, base64: string): Promise<NoteAttachment | NotesFailure>;
    /** One of the page's files, as a `data:` address to show. */
    asset?(path: string, ref: string): Promise<{ dataUrl: string; size: number } | NotesFailure>;
    /** The page's comments, kept beside it (`.comments/`), and keeping them. */
    comments?(path: string): Promise<NoteComment[] | NotesFailure>;
    setComments?(path: string, comments: NoteComment[]): Promise<{ path: string; comments: NoteComment[] } | NotesFailure>;
    /** A copy of the page in the workspace's Exports folder: `html` is made by the window, `md` takes the page's files along. */
    /** `look`: Docs' page setup, for the Word copy (paper, margins, page numbers, the title at the top). */
    export?(path: string, kind: 'html' | 'md' | 'docx', html?: string, look?: { paper: string; orientation: string; margins: string; numbers?: string; title?: boolean; skipFirst?: boolean; pictures?: Record<string, { png: string; w: number; h: number }> }): Promise<{ path: string; saved: string; name: string } | NotesFailure>;
    /** A Word file (base64) made into a new page of `notebook`, its pictures in the page's files folder. */
    importDocx?(notebook: string, name: string, base64: string): Promise<{ path: string; title: string; /** Word comments brought in as the page's comments. */ comments?: number } | NotesFailure>;
    /** Slides: the deck as a PowerPoint file in Exports; `deck` is the JSON slides-pptx.ts makes. */
    exportPptx?(path: string, deck: string): Promise<{ path: string; saved: string; name: string } | NotesFailure>;
    /** Slides: a PowerPoint file (base64) made into a new deck of `notebook`, its pictures in the deck's files folder. */
    importPptx?(notebook: string, name: string, base64: string): Promise<{ path: string; title: string; slides: number } | NotesFailure>;
    onChanged(listener: (change: NotesChange) => void): () => void;
  };
  history: {
    /** Newest first; an empty query lists everything recent. */
    get(query: string): Promise<HistoryView>;
    remove(url: string): void;
    clear(): void;
    setEnabled(enabled: boolean): void;
    onChanged(listener: () => void): () => void;
  };
  downloads: {
    get(): Promise<DownloadEntry[]>;
    cancel(id: string): void;
    open(id: string): void;
    show(id: string): void;
    clear(): void;
    onState(listener: (entries: DownloadEntry[]) => void): () => void;
  };
  bots: {
    get(): Promise<BotsState>;
    create(draft: BotDraft): Promise<BotResult<{ bot: Bot }>>;
    update(id: string, draft: BotDraft): Promise<BotResult<{ bot: Bot }>>;
    move(id: string, direction: 'up' | 'down'): Promise<BotResult>;
    /** Removes the bot and every conversation it had. */
    remove(id: string): Promise<BotResult<{ removedSessions: number }>>;
    onChange(listener: (state: BotsState) => void): () => void;
    /** An agent started on its own (mail came from someone it looks out for): its chat, so the run lands in the Inbox. */
    onStarted?(listener: (run: { conversation: string; title: string; bot: string }) => void): () => void;
  };
  context: {
    /** The page that is showing, as something to attach. */
    page(): Promise<AgentResult<{ item: ContextItem }>>;
    /** A text file the person picks, as something to attach. `cancelled` when they close the picker. */
    file(): Promise<AgentResult<{ item: ContextItem | null }>>;
    /** The text selected on the page that is showing, as something to attach. */
    selection(): Promise<AgentResult<{ item: ContextItem }>>;
  };
  preferences: {
    get(): Promise<PreferencesSettings>;
    set(change: Partial<PreferencesSettings>): Promise<PreferencesSettings>;
    onChange(listener: (value: PreferencesSettings) => void): () => void;
    /** Saves a settings backup (backup.ts) in the workspace's Exports, named `name`; answers with its path there. */
    saveBackup?(text: string, name: string): Promise<{ ok: true; path: string } | { ok: false; message: string }>;
  };
  app: {
    /** A notification was clicked: show this conversation. */
    onOpenConversation(listener: (conversation: string) => void): () => void;
    about(): Promise<AboutInfo>;
    openDataFolder(): Promise<void>;
    /** Only the Tauri shell has this: remove everything Mobius keeps on this computer, then close. */
    removeData?(): Promise<AgentResult<{ removed: number }>>;
  };
  browser: {
    open(input?: string): Promise<string | null>;
    activate(tabId: string): void;
    close(tabId: string): void;
    navigate(tabId: string, input: string): Promise<NavigateOutcome>;
    back(tabId: string): void;
    forward(tabId: string): void;
    reload(tabId: string): void;
    find(request: { tabId: string; text: string; forward?: boolean; again?: boolean }): void;
    stopFind(tabId: string): void;
    onFound(listener: (result: FindResult) => void): () => void;
    /** A picture of the page that is showing, so something can be drawn over it while the page is hidden. Null when it cannot be taken. */
    snapshot(): Promise<string | null>;
    getState(): Promise<BrowserState>;
    onState(listener: (state: BrowserState) => void): () => void;
    /** Only the Tauri shell provides these four; the interface offers them when they are there. */
    reopenClosed?(): Promise<string | null>;
    /** Opens a private tab (Ctrl+Shift+N): nothing it visits is remembered, and its cookies and storage stay apart from
     * the other tabs, in memory only, until the last private tab closes. Its tab id, or null where the engine has none. */
    openPrivate?(url?: string): Promise<string | null>;
    duplicate?(tabId: string): Promise<string | null>;
    /** Opens the tab's page in the browser the computer uses for links (web addresses only). */
    openElsewhere?(tabId: string): Promise<{ ok: boolean; message?: string }>;
    /** Open a workspace web page (a path under pages/) in a new tab, at the address the shell serves it on. Its tab id, or null. */
    openPage?(path: string): Promise<string | null>;
    pin?(tabId: string, pinned: boolean): void;
    moveTab?(tabId: string, index: number): void;
    /** Split view: show this tab beside the active one; null ends the split. Activating a tab outside the split ends it too. */
    showBeside?(tabId: string | null): void;
    /** Scale a tab's page (1 is its own size); the shell keeps it within 0.25 to 5. Remembering it per site is the window's. */
    setZoom?(tabId: string, factor: number): void;
    /** Silence a tab's page, or let it be heard again. */
    mute?(tabId: string, muted: boolean): void;
    /** Tell a tab's page it is shown on another screen (a width, light or dark); `{}` gives it back its own. It stays as
     * the page navigates and reloads. */
    emulate?(tabId: string, emulation: BrowserEmulation): void;
    /** Peek: open a web address over the pages for a look (again: the same peek goes there), or close it with null. Escape in the peek closes it too. */
    peek?(url: string | null): void;
    /** Keep the peek as a tab next to the active one, and make it active. Its id, or null with no peek. */
    keepPeek?(): Promise<string | null>;
    /** Open the computer's print dialog for a tab's page. False when it cannot be printed here. */
    print?(tabId: string): Promise<boolean>;
    /** Keep a tab's page as a PDF in Exports in the workspace (named after its title): its path there. */
    savePdf?(tabId: string): Promise<{ ok: true; path: string } | { ok: false; error: string }>;
    /** Keep a picture of what a tab's page shows as a PNG in Exports: its path there. */
    capture?(tabId: string): Promise<{ ok: true; path: string } | { ok: false; error: string }>;
    /** The Chrome extensions installed in the browser (Chromium only; none on the system web view), for the toolbar. */
    extensions?(): Promise<BrowserExtension[]>;
    /** Open an extension's popup for a tab's page, below its button (`at`, in window points). False when it cannot. */
    openExtension?(tabId: string, extensionId: string, at: { x: number; y: number; width: number; height: number }): Promise<boolean>;
    /** Opens Chromium's own page for an installed extension (its permissions, site access, and Remove) in a window of
     * its own. False when it is not installed or the engine has no such page. */
    manageExtension?(extensionId: string): Promise<boolean>;
    /** Extensions were added, removed, turned on or off (in Chromium's own windows): ask `extensions` again. */
    onExtensionsChanged?(listener: () => void): () => void;
  };
}

/** A Chrome extension installed in the browser. */
export interface BrowserExtension {
  id: string;
  name: string;
  version: string;
  /** Its toolbar picture as a data: URL. */
  icon?: string;
  /** The page its toolbar button opens (chrome-extension://…); none when the button does something else. */
  popup?: string;
}

/** A tool call that is waiting for a person to allow or decline it. */
export interface AgentWaiting { requestId: number; callId: string; tool: string; arguments: unknown; onceOnly: boolean; /** The request came from something Mobius read, not from the person. */ origin?: string | null; /** `origin` was only read before the call, which sends, deletes or shares; its arguments did not come from there. */ earlier?: boolean }

export type AgentResult<T extends object = object> = ({ ok: true } & T) | { ok: false; error: string };

/** A second model to try when the first cannot answer. */
export interface FallbackRequest { baseUrl: string; model: string; apiKey?: string; clearKey?: boolean }
export interface AgentConfigureRequest { baseUrl: string; model: string; apiKey?: string; system?: string; clearKey?: boolean; maxSteps?: number; fallback?: FallbackRequest }

/** Something the agent was allowed (or refused) to do for good. */
export interface AgentGrant { id: number; capability: string; resource: string | null; effect: 'allow' | 'deny'; duration: Duration; createdMs: number }

/** One line of the activity log, without anything that was typed or read. */
export interface ActivityEntry { seq: number; tsMs: number; kind: string; capability: string | null; resource: string | null; tool: string | null; who: string | null }

export type ModelsResult = { ok: true } | { ok: false; error: string };
export type DiscoverResult = { ok: true; results: Recommendation[] } | { ok: false; error: string };

/** A model file on this computer, and what this computer can do with it. */
export interface LocalEntry { model: LocalModel; assessment: Assessment }

export interface RuntimeInfo {
  state: 'starting' | 'ready' | 'failed' | 'stopped';
  reason: string | null;
  /** The identifier of the model in the list of local models. */
  modelId: string;
  /** The name the server is asked for. */
  model: string;
  baseUrl: string;
  log: string[];
  /** The agent has been pointed at this server. */
  usingForAssistant: boolean;
}
export interface RuntimeSnapshot { binary: string | null; runtime: RuntimeInfo | null }

/** The program that runs local models (llama.cpp's llama-server). */
export interface EngineStatus {
  /** Mobius can install its own engine here (64-bit Windows for now). */
  supported: boolean;
  /** The build Mobius would install for this computer, for example "NVIDIA (CUDA 12)". */
  recommended: string;
  installed: { tag: string; label: string; devices: string[] } | null;
  /** The program in use: one the person set, Mobius's own, or one found on the computer. */
  using: { source: 'setting' | 'mobius' | 'found'; path: string } | null;
  installing: boolean;
}

export type ModelsEvent =
  | { kind: 'engine'; state: 'started' | 'progress' | 'finished' | 'failed'; done?: number; total?: number; error?: string }
  | { kind: 'progress'; job: string; done: number; total: number }
  | { kind: 'download'; state: 'started' | 'finished' | 'failed'; repo: string; file: string; error?: string }
  | { kind: 'runtime'; snapshot: RuntimeSnapshot };

export interface HistoryEntry {
  url: string;
  title: string;
  /** Milliseconds since 1970. */
  visited: number;
}

/** What a page may ask to use. */
export type SitePermissionKind = 'camera' | 'microphone' | 'screen' | 'location' | 'notifications';

/** The Browser's own settings. */
export interface BrowserSettings {
  blockThirdPartyCookies: boolean;
  httpsOnly: boolean;
  clearOnExit: boolean;
  /** Null for the computer's Downloads folder. */
  downloadFolder: string | null;
  askWhereToSave: boolean;
  /** 1 is 100%; one of BROWSER_ZOOMS. */
  defaultZoom: number;
  spellcheck: boolean;
  /** BCP 47 tags (`en-US`); empty for the system's language. */
  spellcheckLanguages: string[];
}

/** The page zooms offered as the default, as Chrome offers them. */
export const BROWSER_ZOOMS = [0.25, 0.33, 0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2] as const;

/** A page waiting for the person to allow or refuse what it asked for. */
export interface SitePermissionAsk {
  id: number;
  tabId: string;
  /** The site, as scheme://host[:port]. */
  origin: string;
  kinds: SitePermissionKind[];
}

/** A page waiting for the person to answer a box of its own, shown in the Browser's strip instead of Chromium's. */
/** A web page's right-click menu: Chromium's items for what was clicked, at the page's point (CSS pixels). */
export interface PageMenu {
  id: number;
  tabId: string;
  x: number;
  y: number;
  items: Array<{ command: number; label: string; enabled: boolean; checked: boolean; separated: boolean }>;
}

export interface PageAsk {
  id: number;
  tabId: string;
  kind: 'alert' | 'confirm' | 'prompt' | 'leave' | 'signIn';
  /** Who asks, as a person reads it: the page's host (and port), or a proxy's. */
  site: string;
  /** The page's own words, or a sign-in's realm. */
  message: string;
  /** A prompt's starting text. */
  default?: string;
  /** Leave: the page is being reloaded, not left. */
  reload?: boolean;
  /** Sign in: a proxy asks, not the site. */
  proxy?: boolean;
  /** Sign in over plain http: the password travels unencrypted. */
  insecure?: boolean;
}

/** A site's kept choices: allowed (true) or not, per kind. */
export interface SitePermissionKept {
  origin: string;
  kinds: Partial<Record<SitePermissionKind, boolean>>;
}

/** Another browser on this computer, and its profiles that have bookmarks or history. */
/** The tabs open on another of the person's computers, as their Mobius server last carried them. */
export interface TabsElsewhere { device: string; name: string; at: number; tabs: { url: string; title: string }[] }

export interface ImportSource {
  id: string;
  name: string;
  /** `extensions`: ones added from the Chrome Web Store, to add again from the same page. */
  profiles: { folder: string; name: string; bookmarks: boolean; history: boolean; search?: boolean; tabs?: boolean; extensions?: { id: string; name: string; enabled: boolean }[] }[];
}

/** A search engine from the other browser, with `{query}` where the words go; `keyword` is what is typed before them there. */
export interface ImportedSearchEngine { name: string; keyword: string; url: string; default: boolean }
/** A tab the other browser had open, window by window (`window` counts from 0). */
export interface ImportedTab { url: string; title: string; pinned: boolean; window: number }

/** How many new pages came over; `found` is how many the other browser had. A part that failed is in `problems`. */
export type ImportResult =
  | { ok: true; bookmarks?: number; history?: number; found?: { bookmarks?: number; history?: number }; search?: ImportedSearchEngine[]; tabs?: ImportedTab[]; problems?: string[] }
  | { ok: false; message: string };

export interface BookmarkEntry {
  url: string;
  title: string;
  /** Milliseconds since 1970. */
  added: number;
  /** Its folder as a path ("Bookmarks bar/Work"); none for Other bookmarks. */
  folder?: string;
  /** Its place in its folder, lowest first. */
  order?: number;
}

export interface HistoryView {
  enabled: boolean;
  entries: HistoryEntry[];
}

export interface DownloadEntry {
  id: string;
  name: string;
  state: 'downloading' | 'done' | 'failed' | 'cancelled';
  received: number;
  /** 0 when the page did not say how big the file is. */
  total: number;
  /** A file that can run a program: it is saved but never opened from here. */
  risky: boolean;
}

/** Mid grey runs the window light and Cool dark runs it dark; the stylesheet does the rest (tokens.css). */
export type ThemeChoice = 'system' | 'light' | 'mid' | 'dark' | 'cool';
export type ChatFont = 'system' | 'serif' | 'mono';
export type TextDirection = 'auto' | 'ltr' | 'rtl';
export type Density = 'comfortable' | 'compact';
export type ToolSteps = 'show' | 'hide-finished';
/** One setting Mobius changed when asked: which file it is in, its name, and its value before and after. */
export interface SettingByMobius { in: 'appearance' | 'preferences'; setting: string; name: string; before: unknown; after: unknown }

export interface AppearanceSettings {
  theme: ThemeChoice;
  zoom: number;
  chatTextScale: number;
  chatFont: ChatFont;
  textDirection: TextDirection;
  /** How tightly lists of tabs and conversations are packed. */
  density: Density;
  /** Whether finished tool steps stay in the conversation. Steps waiting for you are always shown. */
  toolSteps: ToolSteps;
  /** Whether list views show the small bar of their most useful keys (it also hides itself once the keys are used). */
  keyHints: boolean;
  /** Whether the panels sit apart on the window's frame, rounded with a gap between them (on), or flush (off). */
  panelGaps: boolean;
  /** Whether the conversation you were in is opened again when Mobius starts (otherwise it starts blank). */
  resumeLast: boolean;
  /** The agent panel on the right: part of the window, or floating over it and hiding itself. */
  rightSidebar: SidebarMode;
  /** Where Mobius opens: the sidebar turns into Mobius (the default), or it is pinned beside the page. */
  agentPlace: 'sidebar' | 'beside';
  /** How wide the agent panel is, in pixels. */
  rightWidth: number;
  /** The apps the sidebar lists, in order. The others stay in All apps. */
  sidebarApps: SidebarApp[];
  /** Notes, task lists and web pages pinned under the apps in the sidebar, in order. */
  favourites: Favourite[];
  /** The note page text saved from a web page goes to, by path; empty for a page called Clippings. */
  clippingsPage: string;
}
/** A note (by page path), a task list (by name) or a web page (by address), kept one click away. */
export interface Favourite { kind: 'note' | 'list' | 'page'; id: string; title: string }
export const MAX_FAVOURITES = 8;
const isFavourite = (v: unknown): v is Favourite => {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return false;
  const { kind, id, title } = v as Record<string, unknown>;
  const text = (s: unknown, max: number) => typeof s === 'string' && s.length > 0 && [...s].length <= max && !/[\u0000-\u001f\u007f]/.test(s);
  return Object.keys(v).length === 3 && (kind === 'note' || kind === 'list' || kind === 'page') && text(id, 2000) && text(title, 120);
};
/** The apps that can be kept in the sidebar. */
export const SIDEBAR_APPS = ['agent', 'search', 'browser', 'mail', 'notes', 'docs', 'sheets', 'slides', 'tasks', 'calendar'] as const;
export type SidebarApp = (typeof SIDEBAR_APPS)[number];
/** The sidebar's apps on a new install. Search folded into Ctrl+K: a saved list may still name it, and it is left out
 *  where the list is used. */
export const DEFAULT_SIDEBAR_APPS: SidebarApp[] = SIDEBAR_APPS.filter((id) => id !== 'search');
export type SidebarMode = 'attached' | 'floating';
export const SIDEBAR_WIDTH = { left: { min: 200, max: 420, default: 248 }, right: { min: 300, max: 640, default: 340 }, inspector: { min: 240, max: 440, default: 280 } } as const;
export const DEFAULT_APPEARANCE: AppearanceSettings = { theme: 'system', zoom: 1, chatTextScale: 1, chatFont: 'system', textDirection: 'auto', density: 'comfortable', toolSteps: 'show', keyHints: true, panelGaps: true, resumeLast: true, rightSidebar: 'attached', agentPlace: 'beside', rightWidth: SIDEBAR_WIDTH.right.default, sidebarApps: [...DEFAULT_SIDEBAR_APPS], favourites: [], clippingsPage: '' };
export const ZOOM_RANGE = { min: 0.75, max: 1.5 } as const;
export const CHAT_TEXT_RANGE = { min: 0.85, max: 1.4 } as const;

export interface AboutInfo {
  app: string;
  /** The web engine that shows pages, e.g. "Chromium 156" or the system web view. */
  engine: string;
  platform: string;
  arch: string;
  core: { version: string; protocol: number } | null;
  dataFolder: string;
}

/** What the settings panel may know. The key itself is never sent back to the renderer. */
/** The files an agent turn changed, relative to the workspace, and the checkpoint taken before it began. */
/** A moved (or renamed) file is in `files` by both its paths, and in `moves` once. */
export interface TurnChanges { checkpoint: string | null; files: string[]; moves?: { from: string; to: string }[] }
/**
 * One step of the last turn that changed files: its call and tool, the files it changed, and whether it was put back.
 * `nth` counts the turn's earlier calls with the same id and tool: some models number their calls afresh in each answer.
 */
export interface TurnStep {
  callId: string; tool: string; nth: number; files: string[]; undone: boolean;
  /** Every file it changed was changed again since (by a later step, or by the person): its Undo would put nothing back. */
  later?: boolean;
}
export interface AgentFailure { ok: false; error: string }

export interface AgentSettings {
  baseUrl: string;
  model: string;
  system: string;
  configured: boolean;
  /** A saved model could not be set up when the core started: choose a model again rather than wait. */
  setupFailed?: boolean;
  hasKey: boolean;
  /** The most model calls one request may use. */
  maxSteps: number;
  /** `keychain`: stored encrypted by the operating system. `session`: kept only until the app closes. */
  keyStorage: 'keychain' | 'session' | 'none';
  /** The second model, if there is one. Its key is never shown. */
  fallbackBaseUrl: string;
  fallbackModel: string;
  hasFallbackKey: boolean;
}

export type AgentNotification =
  | { method: 'agent.delta'; params: { conversation: string; turn: number; text: string } }
  | { method: 'agent.event'; params: { conversation: string; turn: number; event: AgentEvent } }
  /** A second model took over this turn because the first could not answer. */
  | { method: 'agent.notice'; params: { conversation: string; turn: number; kind: 'fallback'; model: string; why: string } };

const MAX_DIMENSION = 20000;
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

export function parseBounds(value: unknown): Bounds | null {
  if (!value || typeof value !== 'object') return null;
  const { x, y, width, height } = value as Record<string, unknown>;
  if (!isNum(x) || !isNum(y) || !isNum(width) || !isNum(height)) return null;
  if (width < 0 || height < 0 || width > MAX_DIMENSION || height > MAX_DIMENSION) return null;
  if (Math.abs(x) > MAX_DIMENSION || Math.abs(y) > MAX_DIMENSION) return null;
  return { x: Math.round(x), y: Math.round(y), width: Math.round(width), height: Math.round(height) };
}

export function parseTabId(value: unknown): string | null {
  return typeof value === 'string' && /^tab-[a-z0-9]{1,32}$/.test(value) ? value : null;
}

export function parseNavigateRequest(value: unknown): { tabId: string; url: string } | null {
  if (!value || typeof value !== 'object') return null;
  const { tabId, input } = value as Record<string, unknown>;
  const id = parseTabId(tabId);
  if (!id || typeof input !== 'string') return null;
  const result = resolveAddress(input);
  return result.kind === 'url' ? { tabId: id, url: result.url } : null;
}

export const MAX_MESSAGE_CHARS = 32_000;
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isString = (v: unknown): v is string => typeof v === 'string';

export function parseConversationId(value: unknown): string | null {
  return isString(value) && /^[A-Za-z0-9_-]{1,64}$/.test(value) ? value : null;
}

export function parseSendRequest(value: unknown): { conversation: string; text: string; context: ContextItem[] } | null {
  if (!isObject(value)) return null;
  const conversation = parseConversationId(value.conversation);
  const { text } = value;
  if (!conversation || !isString(text) || text.trim() === '' || [...text].length > MAX_MESSAGE_CHARS) return null;
  const context = value.context === undefined ? [] : value.context;
  if (!isContextList(context)) return null;
  return { conversation, text, context };
}

/** A model name sent by the window for the switcher. */
export function parseModelName(value: unknown): string | null {
  return isModelName(value) ? value : null;
}

export const MAX_RECORDING_BYTES = 12 * 1024 * 1024;
const AUDIO_TYPES = ['audio/webm', 'audio/ogg', 'audio/mp4', 'audio/wav', 'audio/mpeg'] as const;
export type AudioType = (typeof AUDIO_TYPES)[number];

/** A recording sent by the window: bytes of a known audio type, not empty and not huge. A "codecs" note on the type is dropped. */
export function parseRecording(audio: unknown, mime: unknown): { bytes: Uint8Array; mime: AudioType } | null {
  if (typeof mime !== 'string') return null;
  const base = mime.split(';')[0]?.trim().toLowerCase() ?? '';
  const type = AUDIO_TYPES.find((known) => known === base);
  if (!type) return null;
  const bytes = audio instanceof ArrayBuffer ? new Uint8Array(audio) : audio instanceof Uint8Array ? audio : null;
  if (!bytes || bytes.byteLength === 0 || bytes.byteLength > MAX_RECORDING_BYTES) return null;
  return { bytes, mime: type };
}

/**
 * How long a yes lasts: once, for the rest of this question (`turn`: reading the web only, for the turn that asked),
 * while Mobius runs, or always.
 */
export type AnswerFor = Duration | 'turn';
const DURATIONS: readonly AnswerFor[] = ['once', 'turn', 'session', 'always'];
/** The tools a yes can cover for the rest of a question: reading the web, and nothing else. */
export const FOR_THIS_QUESTION: readonly string[] = ['web.search', 'web.read'];

export function parseResolveRequest(value: unknown): { requestId: number; approve: boolean; duration: AnswerFor } | null {
  if (!isObject(value)) return null;
  const { requestId, approve, duration } = value;
  if (typeof requestId !== 'number' || !Number.isSafeInteger(requestId) || requestId < 1) return null;
  if (typeof approve !== 'boolean') return null;
  if (!isString(duration) || !DURATIONS.includes(duration as AnswerFor)) return null;
  return { requestId, approve, duration: duration as AnswerFor };
}

function parseFallback(value: unknown): FallbackRequest | null {
  if (!isObject(value)) return null;
  const { baseUrl, model } = value;
  if (!isString(baseUrl) || !isString(model)) return null;
  const url = baseUrl.trim();
  const name = model.trim();
  if (!url || url.length > 2048 || !name || name.length > 200) return null;
  const second: FallbackRequest = { baseUrl: url, model: name };
  const key = value.apiKey;
  if (key !== undefined && key !== null && key !== '') {
    if (!isString(key) || key.length > 4096) return null;
    second.apiKey = key;
  }
  if (value.clearKey !== undefined && typeof value.clearKey !== 'boolean') return null;
  if (value.clearKey === true) second.clearKey = true;
  return second;
}

export function parseConfigureRequest(value: unknown): AgentConfigureRequest | null {
  if (!isObject(value)) return null;
  const { baseUrl, model } = value;
  if (!isString(baseUrl) || !isString(model)) return null;
  const url = baseUrl.trim();
  const name = model.trim();
  if (!url || url.length > 2048 || !name || name.length > 200) return null;
  const request: AgentConfigureRequest = { baseUrl: url, model: name };
  for (const [field, limit] of [['apiKey', 4096], ['system', 8000]] as const) {
    const given = value[field];
    if (given === undefined || given === null || given === '') continue;
    if (!isString(given) || given.length > limit) return null;
    request[field] = given;
  }
  if (value.fallback !== undefined && value.fallback !== null) {
    const second = parseFallback(value.fallback);
    if (!second) return null;
    request.fallback = second;
  }
  if (value.maxSteps !== undefined && value.maxSteps !== null) {
    if (typeof value.maxSteps !== 'number' || !Number.isInteger(value.maxSteps) || value.maxSteps < 1 || value.maxSteps > 100) return null;
    request.maxSteps = value.maxSteps;
  }
  if (value.clearKey !== undefined && typeof value.clearKey !== 'boolean') return null;
  if (value.clearKey === true) request.clearKey = true;
  return request;
}

/** A group in the composer's model picker: a plan, a provider with a key, this computer, or the server in use. */
export interface ModelGroup {
  kind: 'subscription' | 'provider' | 'local' | 'server';
  id: string;
  name: string;
  /** The agent is using this group now. */
  active: boolean;
  /** Where its requests go (never a key), so a second model can be shown as coming from it. */
  address?: string;
  models: Array<{ id: string; label: string; current?: boolean }>;
  error: string | null;
}
export interface ModelCatalog { current: string; groups: ModelGroup[] }

/** Settings > Advanced > Other apps. */
export interface FileEntry { name: string; type: 'file' | 'folder'; bytes?: number; /** When it last changed, ms since 1970 (Files only). */ modified?: number; /** A folder: how many things it holds (Files only). */ items?: number }
/** Something found anywhere in the workspace (Recents, Search everywhere): a FileEntry with its whole path. */
export interface FoundEntry extends FileEntry { path: string }
export type FilesActionResult = { ok: true; path: string } | { ok: false; error: string };
/** Something in Files' Trash: `held` is where it is kept, `from` where it was (empty when not known). */
export interface TrashEntry { held: string; name: string; from: string; trashed: number; type: 'file' | 'folder'; bytes?: number }
/** How a connector's sign-in in the browser ended; once signed in, it has been started. */
export type ConnectorSignIn = { server: string; ok: true } | { server: string; ok: false; message: string };
export interface ConnectorStatus { running: string[]; failed: { server: string; error: string; /** It is at an address and needs the person to sign in. */ signIn?: boolean; /** That sign-in is open in the browser now. */ signingIn?: boolean }[]; problem: string | null; /** In mcp.json, not started yet: starts when Mobius opens again. */ waiting?: string[]; /** Started, but no longer in mcp.json: stops when Mobius opens again. */ leaving?: string[] }
/** A connector to add: a short name, the command that runs the MCP server, its arguments and its keys. */
export interface ConnectorDraft { name: string; command: string; args: string[]; env: Record<string, string> }
export interface ShareStatus { enabled: boolean; allowChanges: boolean; port: number; running: boolean; url: string | null; problem: string | null }

/** Software Update's state, with the words to show and the version running. */
export interface UpdateInfo {
  state: 'off' | 'idle' | 'checking' | 'upToDate' | 'downloading' | 'ready' | 'failed';
  status: string;
  current: string;
  version?: string;
  percent?: number;
  checkedMs?: number;
}

/** What a comment is pinned to: an object's stable id (`data-comment-id`), or a place in the document (0 to 1). */
export interface CommentAnchor { id?: string; x?: number; y?: number; label: string }
/** `open` just written, `sent` asked of Mobius, `note` kept for people (Mobius does not read it), `resolved` done. */
export type CommentState = 'open' | 'sent' | 'note' | 'resolved';
export interface CommentThread {
  id: string;
  doc: string;
  anchor: CommentAnchor;
  text: string;
  /** The words of what it is pinned to, for Mobius. */
  context: string;
  by: string;
  whenMs: number;
  state: CommentState;
  reply?: string;
  conversation?: string;
}

/** A question the model put to the person. */
export interface AgentQuestion { callId: string; question: string; choices: string[] }

const TODO_STATUSES = ['pending', 'in_progress', 'done'];
const isCount = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;

function validEvent(event: unknown): event is AgentEvent {
  if (!isObject(event)) return false;
  switch (event.kind) {
    case 'message': return isString(event.text);
    case 'tool_call': return isString(event.call_id) && isString(event.name);
    case 'tool_result': return isString(event.call_id) && isString(event.name) && typeof event.is_error === 'boolean';
    case 'needs_approval': return isCount(event.request_id) && isString(event.call_id) && isString(event.tool) && 'arguments' in event && (event.once_only === undefined || typeof event.once_only === 'boolean') && (event.origin === undefined || event.origin === null || typeof event.origin === 'string') && (event.earlier === undefined || typeof event.earlier === 'boolean');
    case 'failed': return isString(event.message);
    case 'compacted': return isCount(event.messages);
    case 'context': return isCount(event.used) && isCount(event.limit) && event.limit > 0;
    case 'todo': return Array.isArray(event.items) && event.items.length <= 50 && event.items.every((i: unknown) => isObject(i) && isString(i.text) && i.text.length <= 300 && TODO_STATUSES.includes(i.status as string));
    case 'question': return isString(event.call_id) && isString(event.question) && event.question.length > 0 && event.question.length <= 1000 && Array.isArray(event.choices) && event.choices.length <= 6 && event.choices.every((c: unknown) => isString(c) && c.length <= 200);
    case 'done':
    case 'cancelled': return true;
    case 'paused': return isCount(event.step) && (event.of === undefined || event.of === null || isCount(event.of));
    case 'resumed': return true;
    default: return false;
  }
}

/** Notifications come from our own core, but they cross a process boundary, so they are checked before the renderer sees them. */
export function parseAgentNotification(value: unknown): AgentNotification | null {
  if (!isObject(value) || !isObject(value.params)) return null;
  const { params } = value;
  const conversation = parseConversationId(params.conversation);
  if (!conversation || !isCount(params.turn)) return null;
  if (value.method === 'agent.delta') {
    return isString(params.text) ? { method: 'agent.delta', params: { conversation, turn: params.turn, text: params.text } } : null;
  }
  if (value.method === 'agent.event') {
    return validEvent(params.event) ? { method: 'agent.event', params: { conversation, turn: params.turn, event: params.event } } : null;
  }
  if (value.method === 'agent.notice') {
    const { kind, model, why } = params;
    if (kind !== 'fallback' || !isString(model) || model === '' || model.length > 200 || !isString(why) || why.length > 300) return null;
    return { method: 'agent.notice', params: { conversation, turn: params.turn, kind, model, why } };
  }
  return null;
}

export function parseGrantId(value: unknown): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 1 ? value : null;
}

const DEFAULT_ACTIVITY = 50;
const MAX_ACTIVITY = 200;

export function parseActivityLimit(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return DEFAULT_ACTIVITY;
  return Math.min(MAX_ACTIVITY, Math.max(1, Math.floor(value)));
}

/** A model's name as a server knows it: short, one line, nothing odd. */
export const LISTEN_WITH = ['device', 'chat', 'local', 'elevenlabs', 'off'] as const;
export type ListenWith = (typeof LISTEN_WITH)[number];
/** A meeting heard by Mobius: a part finished, a part that couldn't be kept, or the end. */
export type MeetingEvent =
  | { kind: 'part'; index: number; start: number; seconds: number }
  | { kind: 'problem'; message: string }
  | { kind: 'ended'; seconds?: number; error?: string };
/** The models for listening on this computer: Moonshine v2, the quickest and lightest (English); Whisper base.en and
 * small.en; or Parakeet v3, the most accurate (25 European languages, found by itself) and the largest download. */
export const LISTEN_MODELS = ['moonshine', 'base.en', 'small.en', 'parakeet-v3'] as const;
export type ListenModel = (typeof LISTEN_MODELS)[number];
/** Listening on this computer: not set up, downloading, ready, or failed (`offline` when GitHub couldn't be reached). */
/** A model Mobius runs in its own voice program: one to listen with, Kokoro to speak with, or the speaker models that
 * label who spoke in a meeting's transcript. */
/** `studio` is the Studio voice: MOSS on this computer's NVIDIA card. */
/** `supertonic` is Supertonic 3, the light voice; `kokoro` is Kokoro. */
export type DeviceModel = ListenModel | 'kokoro' | 'supertonic' | 'nano' | 'nano-encoder' | 'designer' | 'speakers' | 'studio';
/** Mobius's own voice on this computer (Chatterbox Nano speaking in the Studio voice), by its name in speakVoice. */
export const MOBIUS_VOICE = 'mobius';
/** The voice box for Mobius's voice: each knob 0 (or absent) leaves the voice as it is. */
export interface SpeakTune {
  /** Semitones, -6 to 6. */
  pitch?: number;
  /** -1 brighter to 1 warmer. */
  warmth?: number;
  /** Air in the voice, 0 to 1. */
  breath?: number;
  /** How freely it delivers lines, 0 steady to 1 lively; 0.4 when absent. */
  expressive?: number;
  /** How far its pitch moves, -1 flat to 1 animated. */
  range?: number;
  /** -1 a smaller to 1 a bigger-sounding person, at the same pitch. */
  size?: number;
  /** Silences between phrases, -1 tight to 1 relaxed. */
  pauses?: number;
  /** 0 close up to 1 across a room. */
  room?: number;
  /** 0 as made to 1 broadcast: even loudness, fuller lows. */
  presence?: number;
  /** Character effects, each 0 to 1: deeper voices under it, a buzz at one pitch, inside a helmet, down a radio, a great
   * hall, and a mask's breath before each line. */
  layers?: number;
  robot?: number;
  mask?: number;
  radio?: number;
  echo?: number;
  breathing?: number;
  /** A mood of the same voice whose delivery it follows; absent for the voice as recorded. */
  mood?: SpeakMood;
  /** A base voice mixed into its sound, and how much (0 to 1). */
  blend?: { with: NanoBaseVoice; amount: number };
}
export const SPEAK_MOODS = ['calm', 'friendly', 'excited', 'serious'] as const;
/** Base voices for Mobius's voice (Kokoro's English voices and voices made from a description, spoken by Nano), saved in speakVoice as `nano:<id>`. Nano
 * speaks American whoever it copies, so none is called British. */
export const NANO_BASE_VOICES = [
  { id: 'af_heart', label: 'Heart (woman, warm)' }, { id: 'af_bella', label: 'Bella (woman, bright)' }, { id: 'af_nicole', label: 'Nicole (woman, soft)' },
  { id: 'af_sarah', label: 'Sarah (woman, clear)' }, { id: 'af_sky', label: 'Sky (woman, light)' }, { id: 'af_nova', label: 'Nova (woman, crisp)' },
  { id: 'am_michael', label: 'Michael (man, warm)' }, { id: 'am_fenrir', label: 'Fenrir (man, strong)' }, { id: 'am_puck', label: 'Puck (man, lively)' },
  { id: 'am_echo', label: 'Echo (man, soft)' }, { id: 'am_onyx', label: 'Onyx (man, deep)' }, { id: 'am_eric', label: 'Eric (man, plain)' },
  { id: 'bf_emma', label: 'Emma (woman, warm)' }, { id: 'bf_isabella', label: 'Isabella (woman, clear)' }, { id: 'bf_lily', label: 'Lily (woman, soft)' },
  { id: 'bm_george', label: 'George (man, deep)' }, { id: 'bm_fable', label: 'Fable (man, storyteller)' }, { id: 'bm_lewis', label: 'Lewis (man, deep, calm)' },
  { id: 'bm_daniel', label: 'Daniel (man, calm)' },
  { id: 'rose', label: 'Rose (woman, grandmother, warm)' },
  { id: 'zoe', label: 'Zoe (woman, bubbly, young)' },
  { id: 'luna', label: 'Luna (woman, soft, almost whispering)' },
  { id: 'claire', label: 'Claire (woman, news anchor)' },
  { id: 'serena', label: 'Serena (woman, low, meditation guide)' },
  { id: 'pip', label: 'Pip (woman, light, playful)' },
  { id: 'walter', label: 'Walter (man, old storyteller)' },
  { id: 'victor', label: 'Victor (man, deep narrator)' },
  { id: 'miles', label: 'Miles (man, late-night radio)' },
  { id: 'theo', label: 'Theo (man, professor)' },
  { id: 'hank', label: 'Hank (man, gruff)' },
  { id: 'edmund', label: 'Edmund (man, formal butler)' },
  { id: 'marcus', label: 'Marcus (man, energetic coach)' },
  { id: 'ben', label: 'Ben (man, cheerful, young)' },
  { id: 'toby', label: 'Toby (man, nerdy teenager)' },
] as const;
export type NanoBaseVoice = (typeof NANO_BASE_VOICES)[number]['id'];
export type SpeakMood = (typeof SPEAK_MOODS)[number];
const TUNE_RANGES: Record<Exclude<keyof SpeakTune, 'mood' | 'blend'>, [number, number]> = { pitch: [-12, 12], warmth: [-1, 1], breath: [0, 1], expressive: [0, 1], range: [-1, 1], size: [-1, 1], pauses: [-1, 1], room: [0, 1], presence: [0, 1], layers: [0, 1], robot: [0, 1], mask: [0, 1], radio: [0, 1], echo: [0, 1], breathing: [0, 1] };
const isBlend = (x: unknown): boolean =>
  typeof x === 'object' && x !== null && Object.keys(x).length === 2 && NANO_BASE_VOICES.some((b) => b.id === (x as { with?: unknown }).with) && typeof (x as { amount?: unknown }).amount === 'number' && Number.isFinite((x as { amount: number }).amount) && (x as { amount: number }).amount >= 0 && (x as { amount: number }).amount <= 1;
export const isSpeakTune = (v: unknown): v is SpeakTune =>
  typeof v === 'object' && v !== null && !Array.isArray(v) && Object.entries(v).every(([k, x]) => k === 'mood' ? (SPEAK_MOODS as readonly unknown[]).includes(x) : k === 'blend' ? isBlend(x) : k in TUNE_RANGES && typeof x === 'number' && Number.isFinite(x) && x >= TUNE_RANGES[k as Exclude<keyof SpeakTune, 'mood' | 'blend'>][0] && x <= TUNE_RANGES[k as Exclude<keyof SpeakTune, 'mood' | 'blend'>][1]);
/** A voice the person made and named: the base voice, its voice box and its speed. */
export interface MyVoice { name: string; voice: string; tune: SpeakTune; speed: number }
const isMyVoice = (x: unknown): x is MyVoice => {
  if (typeof x !== 'object' || x === null || Object.keys(x).length !== 4) return false;
  const v = x as Record<string, unknown>;
  return typeof v.name === 'string' && v.name.trim() !== '' && v.name.length <= 40 && !/\p{Cc}/u.test(v.name) && typeof v.voice === 'string' && v.voice.length <= 100 && !/\p{Cc}/u.test(v.voice) && isSpeakTune(v.tune) && typeof v.speed === 'number' && v.speed >= 0.5 && v.speed <= 2;
};
/** Supertonic 3's ten voices on this computer, by Mobius's own names. */
export const SUPERTONIC_VOICES = [
  { id: 'st_f1', label: 'Woman 1' }, { id: 'st_f2', label: 'Woman 2' }, { id: 'st_f3', label: 'Woman 3' }, { id: 'st_f4', label: 'Woman 4' }, { id: 'st_f5', label: 'Woman 5' },
  { id: 'st_m1', label: 'Man 1' }, { id: 'st_m2', label: 'Man 2' }, { id: 'st_m3', label: 'Man 3' }, { id: 'st_m4', label: 'Man 4' }, { id: 'st_m5', label: 'Man 5' },
] as const;
/** Kokoro's English voices on this computer: its own names, American (a…) and British (b…). */
export const KOKORO_VOICES = [
  { id: 'af_heart', label: 'Heart (American)' }, { id: 'af_bella', label: 'Bella (American)' }, { id: 'af_nicole', label: 'Nicole (American)' },
  { id: 'am_michael', label: 'Michael (American)' }, { id: 'am_fenrir', label: 'Fenrir (American)' },
  { id: 'bf_emma', label: 'Emma (British)' }, { id: 'bf_isabella', label: 'Isabella (British)' }, { id: 'bm_george', label: 'George (British)' }, { id: 'bm_fable', label: 'Fable (British)' },
] as const;
export interface DeviceVoiceStatus {
  state: 'absent' | 'downloading' | 'ready' | 'failed';
  model: DeviceModel;
  /** Whether there is a build of the program for this computer at all. */
  available: boolean;
  /** What the model takes on disk. */
  bytes: number;
  /** For a voice that isn't set up: the voice on this computer that speaks until it is. */
  meanwhile?: 'nano' | 'supertonic' | 'kokoro';
  done?: number;
  total?: number;
  message?: string;
  offline?: boolean;
}
/** The sound add-on for Music's Make place (crates/mobius-host/src/sound_local.rs). */
export interface DeviceSoundStatus {
  state: 'absent' | 'downloading' | 'ready' | 'failed';
  /** Whether a build of the sound program is published for this computer. */
  available: boolean;
  /** What the program and model take to download. */
  bytes: number;
  /** The graphics card it needs, said before the download. */
  needs: string;
  /** The build chosen for this computer's graphics card. */
  backend: string;
  done?: number;
  total?: number;
  message?: string;
  offline?: boolean;
}
export const SPEAK_WITH = ['device', 'studio', 'local', 'elevenlabs', 'off'] as const;
export type SpeakWith = (typeof SPEAK_WITH)[number];
/** A speech server's address: http or https, one line, no spaces, up to 300 characters. */
export const isVoiceUrl = (v: unknown): v is string => typeof v === 'string' && /^https?:\/\/\S+$/.test(v) && v.length > 8 && v.length <= 300 && !/[\u0000-\u001f\u007f]/.test(v);
export const isModelName = (v: unknown): v is string => typeof v === 'string' && v.length >= 1 && v.length <= 200 && !/[\u0000-\u001f\u007f]/.test(v);
const inRange = (v: unknown, range: { min: number; max: number }): v is number => typeof v === 'number' && Number.isFinite(v) && v >= range.min && v <= range.max;
const oneOf = <T extends string>(...choices: T[]) => (v: unknown): v is T => typeof v === 'string' && (choices as string[]).includes(v);

/** How each appearance setting is checked. Adding a setting means adding it here, to the type, and to the defaults. */
export const APPEARANCE_CHECKS: { [K in keyof AppearanceSettings]: (v: unknown) => v is AppearanceSettings[K] } = {
  theme: oneOf<ThemeChoice>('system', 'light', 'mid', 'dark', 'cool'),
  zoom: (v): v is number => inRange(v, ZOOM_RANGE),
  chatTextScale: (v): v is number => inRange(v, CHAT_TEXT_RANGE),
  chatFont: oneOf<ChatFont>('system', 'serif', 'mono'),
  textDirection: oneOf<TextDirection>('auto', 'ltr', 'rtl'),
  density: oneOf<Density>('comfortable', 'compact'),
  toolSteps: oneOf<ToolSteps>('show', 'hide-finished'),
  keyHints: (v): v is boolean => typeof v === 'boolean',
  panelGaps: (v): v is boolean => typeof v === 'boolean',
  resumeLast: (v): v is boolean => typeof v === 'boolean',
  rightSidebar: oneOf<SidebarMode>('attached', 'floating'),
  agentPlace: oneOf<'sidebar' | 'beside'>('sidebar', 'beside'),
  rightWidth: (v): v is number => inRange(v, SIDEBAR_WIDTH.right),
  clippingsPage: (v): v is string => typeof v === 'string' && (v === '' || (v.endsWith('.md') && [...v].length <= 500 && !/[\u0000-\u001f\u007f]/.test(v))),
  favourites: (v): v is Favourite[] => Array.isArray(v) && v.length <= MAX_FAVOURITES && v.every(isFavourite),
  sidebarApps: (v): v is SidebarApp[] => Array.isArray(v) && v.length > 0 && v.length <= SIDEBAR_APPS.length && new Set(v).size === v.length && v.every((id) => (SIDEBAR_APPS as readonly unknown[]).includes(id)),
};

/** A change to a group of settings: any of the known fields, each checked. Anything unknown is dropped; nothing valid means null. */
export function parsePatch<T extends object>(checks: { [K in keyof T]: (v: unknown) => v is T[K] }, value: unknown): Partial<T> | null {
  if (!isObject(value)) return null;
  const patch: Record<string, unknown> = {};
  for (const key of Object.keys(checks) as Array<keyof T & string>) {
    if (value[key] === undefined) continue;
    if (!checks[key](value[key])) return null;
    patch[key] = value[key];
  }
  return Object.keys(patch).length > 0 ? (patch as Partial<T>) : null;
}

export function parseAppearancePatch(value: unknown): Partial<AppearanceSettings> | null {
  return parsePatch(APPEARANCE_CHECKS, value);
}

/**
 * A reply that really is the look: its known choices, each checked, over the defaults. Anything else (a failure such as
 * { ok: false, error }, or a choice out of range) is null, so it can never replace the look the window has.
 */
export function parseAppearance(value: unknown): AppearanceSettings | null {
  const patch = parseAppearancePatch(value);
  return patch ? { ...DEFAULT_APPEARANCE, ...patch } : null;
}

/** Choices about how Mobius behaves around you, as opposed to how it looks. */
export interface PreferencesSettings {
  /** Tell me when the agent is waiting for my answer and Mobius is in the background. */
  notifyNeedsYou: boolean;
  /** Tell me when a request finishes or fails and Mobius is in the background. */
  notifyFinished: boolean;
  /** Tell me when a download finishes and Mobius is in the background. */
  notifyDownloads: boolean;
  /** Notifications arrive without a sound. */
  muteSounds: boolean;
  /** Quiet hours start, as HH:MM on this computer's clock, or empty for none. */
  quietFrom: string;
  /** Quiet hours end, as HH:MM, or empty. A start after the end runs over midnight. */
  quietTo: string;
  /** Stop the computer sleeping while the agent is working. */
  stayAwake: StayAwake;
  /** Mobius Live starts when you say "Hey Mobius" (only with listening on this computer). Off unless chosen. */
  liveStartWord?: boolean;
  /** Setup's screens have been finished or passed over, so they don't open by themselves again. */
  setupDone?: boolean;
  /** The day weeks start on in calendars and date pickers; `auto` follows the computer's region. */
  weekStart: WeekStartChoice;
  /** How times are written: `12` (1:00 PM), `24` (13:00), or `auto` as the computer writes them. */
  clock: ClockChoice;
  /** Minimising the window hides it to the tray (the notification area), off the taskbar. */
  minimizeToTray: boolean;
  /** The language Mobius's own words are shown in. */
  language: LanguageId;
  /** How much text a local model keeps in view. More uses more graphics memory. */
  localContext: number;
  /** Let the agent open, read and act on addresses on this computer or the local network. Off unless chosen. */
  agentPrivateUrls: boolean;
  /** Let Mobius read and act in other programs on this computer, each app asked about the first time. Off unless chosen. */
  computerUse: boolean;
  /** As in Hermes: manual asks, smart has a reviewer model look first, off does not ask. A block the person set still blocks. */
  approvalMode: ApprovalModeChoice;
  /** The keyboard shortcuts. The one for quick entry works from anywhere on the computer and is off until chosen. */
  keybindings: KeyBindings;
  /** How hard the model is asked to think: low, medium or high, or empty to leave it to the model. Only models that reason use it. */
  reasoningEffort: EffortChoice;
  /** The speech-to-text model asked for when dictating, on the same server as the chat model. */
  dictationModel: string;
  /** Who listens (speech to text): Whisper on this computer, the chat model's server, a speech server on this computer, ElevenLabs, or no one. */
  listenWith: ListenWith;
  /** Tried when the first cannot listen. */
  listenFallback: ListenWith;
  /** The Whisper model for listening on this computer. */
  listenModel: ListenModel;
  /** The speech server on this computer, in OpenAI's audio format (faster-whisper and the like). */
  listenUrl: string;
  /** Who speaks (text to speech). */
  speakWith: SpeakWith;
  speakFallback: SpeakWith;
  /** The speech server on this computer, in OpenAI's audio format (Kokoro and the like). */
  speakUrl: string;
  /** Music's Make place: a sound server on this computer (openmoss with MOSS-SoundEffect), until Mobius runs its own. */
  soundUrl: string;
  /** Music's Make place, loops: acestep.cpp's ace-server with ACE-Step 1.5. */
  loopUrl: string;
  speakModel: string;
  /** The voice to speak with; empty for the server's own. */
  speakVoice: string;
  /** How fast it speaks: 1 is the voice's own pace, from 0.5 to 2. */
  speakSpeed: number;
  /** Words and names the voice says wrongly, each with how to say it, whatever voice speaks. */
  speakSayAs: { word: string; say: string }[];
  /** Voices the person made in the voice box and named. */
  myVoices: MyVoice[];
  /** The voice box for Mobius's voice on this computer. */
  speakTune: SpeakTune;
  /** Mobius's voice listens back to each line (with Moonshine, when it listens here) and reads a slip again. */
  speakCheck: boolean;
  /** Install a downloaded update by itself, the next time Mobius quits. */
  autoUpdate: boolean;
  /** When Mobius speaks its replies: by what is going on, always, or never (speak-when.ts decides each time). */
  speakReplies: SpeakReplies;
  /** Each morning, a brief of the day written into Home's Inbox (Mobius only reads to make it). */
  morningBrief: boolean;
  /** When an app is opened (once a day each), a few suggestions for it in Home's Inbox (Mobius only reads to make them). */
  checkInApps: boolean;
  /** How much the agent may do in each app without asking: off, ask (the usual), read, or act. Risky actions still ask. */
  appAccess: AppAccess;
  /** The model for quick jobs (the Act mode's reviewer): `gateway|model`, or empty for the chat model. */
  quickModel: string;
  /** The model that makes pictures (`gateway|model`), or empty for none. */
  imageModel: string;
  /** The model that listens to recordings (`gateway|model`), or empty for none: then no sound leaves the computer. */
  hearingModel: string;
  /** The apps added from Abilities, beside Home and Mobius's own; null is every app (an install from before Abilities). */
  installedApps: string[] | null;
  /** Mail: each account's signature by account id, added under what is written. */
  mailSignatures: Record<string, string>;
  /** Mail: senders whose pictures from the web are shown (an address, or `@domain`), lowercase. */
  mailImagesFrom: string[];
  /** Mail: the inbox's own split tabs, each a name and a search (at most 8). */
  mailSplits: { name: string; query: string }[];
}
export interface ProfilesState { current: string; list: { id: string; name: string }[] }
/** A scheduled request as the person writes it: `time` is "HH:MM" local; `days` 1 (Monday) to 7 (Sunday). */
/** `bot` runs it as that agent (its id), with the agent's instructions and model; none is Mobius itself. */
export interface ScheduleDraft { title: string; prompt: string; time: string; days: number[]; enabled: boolean; bot?: string }
export interface ScheduleInfo extends ScheduleDraft { id: string; lastRunMs: number | null }
/** Per app: follow the approval mode, always ask the person, or off. */
export type AccessLevel = 'follow' | 'always' | 'off';
/** `calendar` came later: a setting saved before it leaves it out, and it follows the mode. */
export type AppAccess = Record<'browser' | 'notes' | 'tasks', AccessLevel> & { docs?: AccessLevel; sheets?: AccessLevel; slides?: AccessLevel; calendar?: AccessLevel; mail?: AccessLevel; research?: AccessLevel; reader?: AccessLevel; code?: AccessLevel; database?: AccessLevel; design?: AccessLevel; board?: AccessLevel; photo?: AccessLevel; studio?: AccessLevel; video?: AccessLevel; skills?: AccessLevel } & Partial<Record<'publish' | 'motion' | 'cad' | 'scene' | 'rooms' | 'notebook' | 'money' | 'forms' | 'cards' | 'type' | 'pdf' | 'contacts' | 'media', AccessLevel>>;
export const DEFAULT_APP_ACCESS: AppAccess = { browser: 'follow', notes: 'follow', docs: 'follow', sheets: 'follow', slides: 'follow', tasks: 'follow', calendar: 'follow', mail: 'follow', research: 'follow', reader: 'follow', code: 'follow', database: 'follow', design: 'follow', board: 'follow', photo: 'follow', studio: 'follow', video: 'follow', skills: 'follow', publish: 'follow', motion: 'follow', cad: 'follow', scene: 'follow', rooms: 'follow', notebook: 'follow', money: 'follow', forms: 'follow', cards: 'follow', type: 'follow', pdf: 'follow', contacts: 'follow', media: 'follow' };
const ACCESS_LEVELS: readonly string[] = ['follow', 'always', 'off'];
export function isAppAccess(v: unknown): v is AppAccess {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return false;
  const o = v as Record<string, unknown>;
  const apps = ['browser', 'notes', 'docs', 'sheets', 'slides', 'tasks', 'calendar', 'mail', 'research', 'reader', 'code', 'database', 'design', 'board', 'photo', 'studio', 'video', 'skills', 'publish', 'motion', 'cad', 'scene', 'rooms', 'notebook', 'money', 'forms', 'cards', 'type', 'pdf', 'contacts', 'media'];
  return Object.keys(o).every((k) => apps.includes(k))
    && (['browser', 'notes', 'tasks'] as const).every((app) => ACCESS_LEVELS.includes(o[app] as string))
    && (['docs', 'sheets', 'slides', 'calendar', 'mail'] as const).every((app) => o[app] === undefined || ACCESS_LEVELS.includes(o[app] as string));
}
/** `none` turns thinking off where the model allows it (models on this computer). */
export type EffortChoice = '' | 'none' | 'low' | 'medium' | 'high';
export const DEFAULT_DICTATION_MODEL = 'whisper-1';
/** Ask first (manual), Propose, or Act (smart). Off is from before the three modes and reads as Act. */
export type ApprovalModeChoice = 'manual' | 'propose' | 'smart' | 'off';
/** The context sizes offered for local models. */
export const CONTEXT_SIZES: readonly number[] = [4096, 8192, 16384, 32768, 65536];
export const DEFAULT_CONTEXT = 16384;
/** A chosen context size: one from the list, undefined for 'the default', or null when it is not acceptable. */
export function parseContextSize(value: unknown): number | undefined | null {
  if (value === undefined) return undefined;
  return typeof value === 'number' && CONTEXT_SIZES.includes(value) ? value : null;
}
export type WeekStartChoice = 'auto' | 'monday' | 'sunday' | 'saturday';
export type ClockChoice = 'auto' | '12' | '24';
/** When Mobius stops the computer sleeping while it works: while it is plugged in, always, or never. */
export type StayAwake = 'plugged' | 'always' | 'never';
/** When Mobius speaks its replies aloud: automatic (it answers aloud when you spoke), always, or never. */
export type SpeakReplies = 'auto' | 'always' | 'never';

export const DEFAULT_PREFERENCES: PreferencesSettings = { notifyNeedsYou: true, notifyFinished: true, notifyDownloads: true, muteSounds: false, quietFrom: '', quietTo: '', stayAwake: 'plugged', liveStartWord: false, setupDone: false, weekStart: 'auto', clock: 'auto', minimizeToTray: false, language: DEFAULT_LANGUAGE, localContext: DEFAULT_CONTEXT, agentPrivateUrls: false, computerUse: false, approvalMode: 'propose', keybindings: DEFAULT_KEYBINDINGS, reasoningEffort: '', dictationModel: DEFAULT_DICTATION_MODEL, listenWith: 'chat', listenFallback: 'off', listenModel: 'moonshine', listenUrl: 'http://127.0.0.1:8000/v1', speakWith: 'off', speakFallback: 'off', speakUrl: 'http://127.0.0.1:8880/v1', speakModel: 'kokoro', speakVoice: '', speakSpeed: 1, speakSayAs: [], myVoices: [], speakTune: {}, speakCheck: true, soundUrl: 'http://127.0.0.1:8080', loopUrl: 'http://127.0.0.1:8085', autoUpdate: true, speakReplies: 'auto', morningBrief: true, checkInApps: true, appAccess: DEFAULT_APP_ACCESS, quickModel: '', imageModel: '', hearingModel: '', installedApps: null, mailSignatures: {}, mailImagesFrom: [], mailSplits: [] };
const isFlag = (v: unknown): v is boolean => typeof v === 'boolean';
/** A time of day as HH:MM (00:00 to 23:59), or empty. */
const isClock = (v: unknown): v is string => typeof v === 'string' && (v === '' || /^([01]\d|2[0-3]):[0-5]\d$/.test(v));
export const PREFERENCES_CHECKS: { [K in keyof PreferencesSettings]: (v: unknown) => v is PreferencesSettings[K] } = {
  notifyNeedsYou: isFlag,
  notifyFinished: isFlag,
  notifyDownloads: isFlag,
  muteSounds: isFlag,
  quietFrom: (v): v is string => isClock(v),
  quietTo: (v): v is string => isClock(v),
  stayAwake: (v): v is StayAwake => v === 'plugged' || v === 'always' || v === 'never',
  liveStartWord: isFlag,
  setupDone: isFlag,
  weekStart: oneOf<WeekStartChoice>('auto', 'monday', 'sunday', 'saturday'),
  clock: oneOf<ClockChoice>('auto', '12', '24'),
  minimizeToTray: isFlag,
  language: isLanguage,
  localContext: (v): v is number => typeof v === 'number' && CONTEXT_SIZES.includes(v),
  agentPrivateUrls: isFlag,
  computerUse: isFlag,
  approvalMode: oneOf<ApprovalModeChoice>('manual', 'propose', 'smart', 'off'),
  keybindings: isKeyBindings,
  reasoningEffort: oneOf<EffortChoice>('', 'none', 'low', 'medium', 'high'),
  dictationModel: (v): v is string => isModelName(v),
  listenWith: oneOf<ListenWith>(...LISTEN_WITH),
  listenFallback: oneOf<ListenWith>(...LISTEN_WITH),
  listenModel: oneOf<ListenModel>(...LISTEN_MODELS),
  listenUrl: (v): v is string => isVoiceUrl(v),
  speakWith: oneOf<SpeakWith>(...SPEAK_WITH),
  speakFallback: oneOf<SpeakWith>(...SPEAK_WITH),
  speakUrl: (v): v is string => isVoiceUrl(v),
  soundUrl: (v): v is string => isVoiceUrl(v),
  loopUrl: (v): v is string => isVoiceUrl(v),
  speakModel: (v): v is string => isModelName(v),
  autoUpdate: (v): v is boolean => typeof v === 'boolean',
  speakReplies: (v): v is SpeakReplies => v === 'auto' || v === 'always' || v === 'never',
  morningBrief: (v): v is boolean => typeof v === 'boolean',
  checkInApps: (v): v is boolean => typeof v === 'boolean',
  speakSpeed: (v): v is number => typeof v === 'number' && v >= 0.5 && v <= 2,
  speakSayAs: (v): v is { word: string; say: string }[] => Array.isArray(v) && v.length <= 100 && v.every((x) => typeof x === 'object' && x !== null && Object.keys(x).length === 2 && [['word', 40], ['say', 80]].every(([k, max]) => { const s = (x as Record<string, unknown>)[k as string]; return typeof s === 'string' && s.trim().length > 0 && [...s].length <= (max as number) && !/[\u0000-\u001f\u007f]/.test(s); })),
  speakTune: isSpeakTune,
  myVoices: (v): v is MyVoice[] => Array.isArray(v) && v.length <= 100 && v.every(isMyVoice) && new Set(v.map((x) => x.name)).size === v.length,
  speakCheck: (v): v is boolean => typeof v === 'boolean',
  speakVoice: (v): v is string => typeof v === 'string' && [...v].length <= 100 && !/[\u0000-\u001f\u007f]/.test(v),
  appAccess: isAppAccess,
  quickModel: (v): v is string => typeof v === 'string' && (v === '' || /^[A-Za-z0-9-]{1,40}\|[^\r\n]{1,200}$/.test(v)),
  installedApps: (v): v is string[] | null => v === null || (Array.isArray(v) && v.length <= 40 && v.every((x) => typeof x === 'string' && /^[a-z]{1,20}$/.test(x))),
  mailSignatures: (v): v is Record<string, string> => typeof v === 'object' && v !== null && !Array.isArray(v) && Object.keys(v).length <= 20 && Object.entries(v).every(([k, s]) => k.length > 0 && k.length <= 200 && typeof s === 'string' && [...s].length <= 2000 && !s.includes('\0')),
  imageModel: (v): v is string => typeof v === 'string' && (v === '' || /^[A-Za-z0-9-]{1,40}\|[^\r\n]{1,200}$/.test(v)),
  hearingModel: (v): v is string => typeof v === 'string' && (v === '' || /^[A-Za-z0-9-]{1,40}\|[^\r\n]{1,200}$/.test(v)),
  mailSplits: (v): v is { name: string; query: string }[] => Array.isArray(v) && v.length <= 8 && v.every((x) => typeof x === 'object' && x !== null && Object.keys(x).length === 2 && [['name', 30], ['query', 200]].every(([k, max]) => { const s = (x as Record<string, unknown>)[k as string]; return typeof s === 'string' && s.trim().length > 0 && [...s].length <= (max as number) && !/[\u0000-\u001f\u007f]/.test(s); })),
  mailImagesFrom: (v): v is string[] => Array.isArray(v) && v.length <= 500 && v.every((s) => typeof s === 'string' && s.length > 0 && s.length <= 254 && s.includes('@') && s === s.toLowerCase() && !/[\s\u0000-\u001f]/.test(s)),
};
export function parsePreferencesPatch(value: unknown): Partial<PreferencesSettings> | null {
  return parsePatch(PREFERENCES_CHECKS, value);
}

export function parseModelId(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 && value.length <= 1000 && !value.includes('\0') ? value : null;
}

const REPO_PATTERN = /^[A-Za-z0-9._-]{1,96}\/[A-Za-z0-9._-]{1,96}$/;

/** A repository and a file in it, as the window may name them. The core checks them again. */
export function parseDownloadRequest(repo: unknown, file: unknown): { repo: string; file: string } | null {
  if (typeof repo !== 'string' || typeof file !== 'string' || !REPO_PATTERN.test(repo) || repo.split('/').some((part) => part === '.' || part === '..')) return null;
  if (file.length === 0 || file.length > 400 || !file.toLowerCase().endsWith('.gguf') || /[\\:\0]/.test(file) || file.startsWith('/') || file.split('/').some((part) => part === '' || part === '.' || part === '..')) return null;
  return { repo, file };
}

export function parseSearchQuery(value: unknown): string | null {
  if (value === undefined || value === null) return '';
  return typeof value === 'string' && value.length <= 100 ? value.trim() : null;
}

export function parseFindRequest(value: unknown): FindRequest | null {
  if (!isObject(value)) return null;
  const tabId = parseTabId(value.tabId);
  if (!tabId || typeof value.text !== 'string' || value.text.length === 0 || value.text.length > 200) return null;
  if ((value.forward !== undefined && typeof value.forward !== 'boolean') || (value.again !== undefined && typeof value.again !== 'boolean')) return null;
  return { tabId, text: value.text, forward: value.forward ?? true, again: value.again ?? false };
}

export function parseDownloadId(value: unknown): string | null {
  return typeof value === 'string' && /^dl-[0-9]{1,9}$/.test(value) ? value : null;
}

export function parseHistoryQuery(value: unknown): string {
  return typeof value === 'string' ? value.slice(0, 200) : '';
}

export function parseHistoryUrl(value: unknown): string | null {
  return typeof value === 'string' && value.length <= 2048 ? value : null;
}

/** One message in a Get to zero plan. To-dos also say what goes into Tasks. */
export interface MailPlanRow { id: string; from: string; subject: string; text?: string }
/** Get to zero: what Mobius proposes for everything in the inbox. */
export interface MailPlan { archive: MailPlanRow[]; reply: MailPlanRow[]; todos: MailPlanRow[]; later: MailPlanRow[] }

/** How much Mobius may do in one app of a project: Ask first, Propose or Act. */
export type ProjectLevel = 'ask' | 'propose' | 'act';
/** A project: its name, its rules by app, and its conversations (threads). */
/** Where a project stands, as Linear's project statuses. */
export type ProjectStatus = 'backlog' | 'planned' | 'started' | 'paused' | 'completed' | 'canceled';
export interface ProjectInfo { id: string; name: string; rules: Partial<Record<string, ProjectLevel>>; threads: string[]; sides?: ProjectSide[]; status?: ProjectStatus; /** The day it should be done by (YYYY-MM-DD). */ target?: string; /** The Tasks list holding its work, for its progress. */ list?: string; /** Its updates, oldest first. */ updates?: ProjectUpdate[]; /** The day work starts (YYYY-MM-DD). */ start?: string; priority?: ProjectPriority; /** What it is for, in Markdown. */ about?: string; milestones?: ProjectMilestone[]; links?: ProjectLink[]; /** The things it holds, by reference. */ items?: ProjectItem[] }
/** As Linear's project priority. */
export type ProjectPriority = 'urgent' | 'high' | 'medium' | 'low';
/** A step on the way: its name, its day, and whether it is reached. */
export interface ProjectMilestone { id: string; name: string; target?: string; done: boolean }
/** A thing a project holds: the app it opens in, the reference that opens it (as the launcher's Recent keeps them), and its name. */
export interface ProjectItem { id: string; app: string; ref: string; label: string }
/** A link a project keeps at hand. */
export interface ProjectLink { id: string; title: string; url: string }
/** How a project is going, as Linear's project health. */
export type ProjectHealth = 'on_track' | 'at_risk' | 'off_track';
/** A project update, with where the project stood when it was posted (its status, target day and tasks done of all). */
export interface ProjectUpdate { id: string; at: number; health: ProjectHealth; text: string; edited?: number; status?: ProjectStatus; target?: string; done?: number; total?: number }
/** An update being posted or changed. */
export interface ProjectUpdateText { health: ProjectHealth; text: string; done?: number; total?: number }
/** A change to a project's status, target or task list: an absent field stays, an empty string clears it. */
export interface ProjectDetails { status?: ProjectStatus | ''; target?: string; list?: string; start?: string; priority?: ProjectPriority | ''; about?: string }
/** A bot asked from a project thread to do something in a side thread of its own, and what it reported back. */
export interface ProjectSide { conversation: string; parent: string; bot: string; botName: string; ask: string; report?: string | null }

/** A skill another agent keeps on this computer. */
/** The skills found in a GitHub repository: `from` on each is the repository, `folder` its folder there. */
export interface RepoSkills {
  repo: string;
  ref: string;
  skills: FoundSkill[];
}

export interface FoundSkill {
  /** Claude Code, Codex or Hermes; or a repository, `owner/name`. */
  from: string;
  folder: string;
  name: string;
  description: string;
  /** One by this name is already in Abilities. */
  here: boolean;
  /** Why it cannot be brought in (it tries to steer Mobius, or has no name or description). */
  problem?: string;
}
