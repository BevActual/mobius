/** Appearance and preferences. */
import { DEFAULT_KEYBINDINGS, isKeyBindings, type KeyBindings } from '../keys';
import { DEFAULT_LANGUAGE, isLanguage, type LanguageId } from '../language';
import { inRange, isClock, isFlag, isModelName, oneOf, parsePatch } from './checks';
import { CONTEXT_SIZES, AUTOMATIC_CONTEXT } from './models';
import { DEFAULT_DICTATION_MODEL, LISTEN_MODELS, LISTEN_WITH, SPEAK_WITH, isMyVoice, isSpeakTune, isVoiceUrl, type ListenModel, type ListenWith, type MyVoice, type SpeakReplies, type SpeakTune, type SpeakWith } from './voice';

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
/** The apps Settings lists for the row; any other is kept there from the Desk or the launcher. */
export const SIDEBAR_APPS = ['agent', 'search', 'browser', 'mail', 'notes', 'docs', 'sheets', 'slides', 'tasks', 'calendar'] as const;
/** Any app may be in the row; one this version doesn't have is left out where the row is drawn. */
export type SidebarApp = string;
const MAX_ROW_APPS = 60;
/** The sidebar's apps on a new install. Search folded into Ctrl+K: a saved list may still name it, and it is left out
 *  where the list is used. */
export const DEFAULT_SIDEBAR_APPS: SidebarApp[] = SIDEBAR_APPS.filter((id) => id !== 'search');
export type SidebarMode = 'attached' | 'floating';
export const SIDEBAR_WIDTH = { left: { min: 200, max: 420, default: 248 }, right: { min: 300, max: 640, default: 340 }, inspector: { min: 240, max: 440, default: 280 } } as const;
export const DEFAULT_APPEARANCE: AppearanceSettings = { theme: 'system', zoom: 1, chatTextScale: 1, chatFont: 'system', textDirection: 'auto', density: 'comfortable', toolSteps: 'show', keyHints: true, panelGaps: true, resumeLast: true, rightSidebar: 'attached', agentPlace: 'beside', rightWidth: SIDEBAR_WIDTH.right.default, sidebarApps: [...DEFAULT_SIDEBAR_APPS], favourites: [], clippingsPage: '' };
export const ZOOM_RANGE = { min: 0.75, max: 2 } as const;
export const CHAT_TEXT_RANGE = { min: 0.85, max: 1.4 } as const;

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
  sidebarApps: (v): v is SidebarApp[] => Array.isArray(v) && v.length > 0 && v.length <= MAX_ROW_APPS && new Set(v).size === v.length && v.every((id) => typeof id === 'string' && /^[a-z0-9-]{1,40}$/.test(id)),
};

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
  /** Leaves the keys for Mobius from anywhere to a program that fills the screen: a game, a film, slides. */
  leaveKeysInFullScreen: boolean;
  /** The language Mobius's own words are shown in. */
  language: LanguageId;
  /** How much text a local model keeps in view. More uses more graphics memory. */
  localContext: number;
  /** Minutes a local model may go unused before it frees the graphics memory: 10, 60, or 0 to keep it loaded. */
  localRest: number;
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
  /** How Mobius should work for the person, in their words: added to what it is told in every thread. */
  ownInstructions: string;
  /** The same for one app's work, by app id. */
  appInstructions: Record<string, string>;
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
  /** Mobius Foresight gets a few things ready before you ask: empty until Home's offer is answered, then on or off. */
  foresight: '' | 'on' | 'off';
  /** The most it gets ready in a day, 1 to 3. */
  foresightMost: number;
  /** Where it may look. */
  foresightLooks: ForesightLooks;
  /** It stops for the month once its calls come to this many dollars. */
  foresightStop: number;
  /** The model that looks (`gateway|model`), and the one that writes; an empty writer is the same as the first. */
  foresightModel: string;
  foresightWriter: string;
  /** How much the agent may do in each app without asking: off, ask (the usual), read, or act. Risky actions still ask. */
  appAccess: AppAccess;
  /** Filling in and clicking on websites: one yes covers a site for the job, or every step is asked about. */
  websiteUse: WebsiteUse;
  /** How each app tells you something while Mobius is in the background. What is not chosen is as `NOTICE_USUAL`. */
  appNotices: Partial<Record<NoticeApp, NoticeHow>>;
  /** Whose new mail is worth telling: the people in Contacts, or everyone. */
  mailNoticesFrom: 'contacts' | 'everyone';
  /** Which messages are: every conversation that isn't muted, or only those to you alone and where you are named. */
  messagesNoticesFrom: 'everyone' | 'direct';
  /** Dollars a month at which models that are paid for by what they are asked are not asked any more; 0 for no limit. */
  monthLimit: number;
  /** The percent of it at which Mobius says so; 0 for never. */
  monthTellAt: number;
  /** Minutes without anyone at the computer after which Mobius is locked; 0 for never. */
  lockAfter: number;
  /** How often everything is backed up: every night, every week, or never. */
  backupWhen: '' | 'night' | 'week';
  /** The folder or drive backups are kept on (an absolute path), or empty for none chosen. */
  backupTo: string;
  /** Websites with a rule of their own, which can only be stricter than `websiteUse`. What is final asks anyway. */
  websiteRules: WebsiteRule[];
  /** The model for quick jobs (the Act mode's reviewer): `gateway|model`, or empty for the chat model. */
  quickModel: string;
  /** The model that answers what is said to Live: '' for the chat's own, or `gateway|model`. */
  liveModel: string;
  /** The model that sorts mail: '' for the chat's own, or `local|<id>` of one on this computer. */
  mailModel: string;
  /** Email sorted as it arrives: '' before the person was asked. Turned on through `helpers`, which fetches what it needs. */
  sortMail: '' | 'on' | 'off';
  /** Whether that learns from what the person moves. Only their own yes turns it on. */
  sortLearns: '' | 'on' | 'off';
  /** Whether documents and notes are found by what they mean too, and photos by what is in them; '' before the person was asked. */
  findMeaning: '' | 'on' | 'off';
  findPhotos: '' | 'on' | 'off';
  /** The model that makes pictures (`gateway|model`), or empty for none. */
  imageModel: string;
  /** The model that makes shots for Video (`gateway|model`), or empty for the first the connected services have. */
  videoModel: string;
  /** The model that listens to recordings (`gateway|model`), or empty for none: then no sound leaves the computer. */
  hearingModel: string;
  /** The address of the person's own listening server, for a hearing model `own|…`. */
  hearingUrl: string;
  /** The apps added from Abilities, beside Home and Mobius's own; null is every app (an install from before Abilities). */
  installedApps: string[] | null;
  /** Mail: each account's signature by account id, added under what is written. */
  mailSignatures: Record<string, string>;
  /** Mail: senders whose pictures from the web are shown (an address, or `@domain`), lowercase. */
  mailImagesFrom: string[];
  /** Mail: the inbox's own split tabs, each a name and a search (at most 8). */
  mailSplits: { name: string; query: string }[];
}
export type ForesightLook = 'mail' | 'calendar' | 'money' | 'messages' | 'pages';
export type ForesightLooks = Record<ForesightLook, boolean>;
export const FORESIGHT_LOOKS: readonly ForesightLook[] = ['mail', 'calendar', 'money', 'messages', 'pages'];
/** Per app: follow the approval mode, always ask the person, or off. */
export type AccessLevel = 'follow' | 'always' | 'off';
/** `calendar` came later: a setting saved before it leaves it out, and it follows the mode. */
export type AppAccess = Record<'browser' | 'notes' | 'tasks', AccessLevel> & { docs?: AccessLevel; sheets?: AccessLevel; slides?: AccessLevel; calendar?: AccessLevel; mail?: AccessLevel; research?: AccessLevel; reader?: AccessLevel; code?: AccessLevel; database?: AccessLevel; design?: AccessLevel; board?: AccessLevel; photo?: AccessLevel; studio?: AccessLevel; video?: AccessLevel; skills?: AccessLevel; health?: AccessLevel; maps?: AccessLevel } & Partial<Record<'publish' | 'motion' | 'cad' | 'scene' | 'rooms' | 'circuits' | 'play' | 'notebook' | 'money' | 'lab' | 'forms' | 'cards' | 'type' | 'pdf' | 'contacts' | 'media' | 'recorder' | 'messages' | 'canvas', AccessLevel>>;
export const DEFAULT_APP_ACCESS: AppAccess = { browser: 'follow', notes: 'follow', docs: 'follow', sheets: 'follow', slides: 'follow', tasks: 'follow', calendar: 'follow', mail: 'follow', research: 'follow', reader: 'follow', code: 'follow', database: 'follow', design: 'follow', board: 'follow', photo: 'follow', studio: 'follow', video: 'follow', skills: 'follow', publish: 'follow', motion: 'follow', cad: 'follow', scene: 'follow', rooms: 'follow', circuits: 'follow', play: 'follow', notebook: 'follow', money: 'follow', health: 'follow', lab: 'follow', maps: 'follow', forms: 'follow', cards: 'follow', type: 'follow', pdf: 'follow', contacts: 'follow', media: 'follow', recorder: 'follow', messages: 'follow', canvas: 'follow' };
const ACCESS_LEVELS: readonly string[] = ['follow', 'always', 'off'];
export function isAppAccess(v: unknown): v is AppAccess {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return false;
  const o = v as Record<string, unknown>;
  const apps = Object.keys(DEFAULT_APP_ACCESS);
  return Object.keys(o).every((k) => apps.includes(k))
    && (['browser', 'notes', 'tasks'] as const).every((app) => ACCESS_LEVELS.includes(o[app] as string))
    && (['docs', 'sheets', 'slides', 'calendar', 'mail'] as const).every((app) => o[app] === undefined || ACCESS_LEVELS.includes(o[app] as string));
}
export type WebsiteUse = 'job' | 'ask';
/** A bare host in lower case, which covers its subdomains too; `ask` every time there, or only `look`. */
export type WebsiteRule = { site: string; rule: 'ask' | 'look' };
export const MAX_WEBSITE_RULES = 200;
const isHost = (v: unknown): v is string => typeof v === 'string' && v.length <= 253 && v.split('.').every((part) => /^[a-z0-9-]+$/.test(part));
/** What someone types for a website (`https://www.MyBank.example/login`, `mybank.example`) as a rule keeps it, or null. */
export function websiteOf(typed: string): string | null {
  const text = typed.trim();
  let host: string;
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text}`);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    host = url.hostname.replace(/\.$/, '').replace(/^www\.(?=.*\.)/, '');
  } catch {
    return null;
  }
  return isHost(host) ? host : null;
}
export const isWebsiteRules = (v: unknown): v is WebsiteRule[] => Array.isArray(v) && v.length <= MAX_WEBSITE_RULES
  && v.every((r) => typeof r === 'object' && r !== null && Object.keys(r).length === 2 && isHost((r as WebsiteRule).site) && ((r as WebsiteRule).rule === 'ask' || (r as WebsiteRule).rule === 'look'))
  && new Set(v.map((r: WebsiteRule) => r.site)).size === v.length;
/** `none` turns thinking off where the model allows it (models on this computer). */
export type EffortChoice = '' | 'none' | 'low' | 'medium' | 'high';
/** Ask first (manual), Propose, or Act (smart). Off is from before the three modes and reads as Act. */
export type ApprovalModeChoice = 'manual' | 'propose' | 'smart' | 'off';
export type WeekStartChoice = 'auto' | 'monday' | 'sunday' | 'saturday';
export type ClockChoice = 'auto' | '12' | '24';
/** When Mobius stops the computer sleeping while it works: while it is plugged in, always, or never. */
export type StayAwake = 'plugged' | 'always' | 'never';

/** The apps that can tell you something, and how. */
export type NoticeApp = 'calendar' | 'mail' | 'messages' | 'tasks' | 'browser' | 'money';
export type NoticeHow = 'sound' | 'silent' | 'off';
/** How each does it until you choose (crates/mobius-host/src/notify.rs `of_app` holds to the same). */
export const NOTICE_USUAL: Record<NoticeApp, NoticeHow> = { calendar: 'sound', mail: 'silent', messages: 'sound', tasks: 'sound', browser: 'sound', money: 'silent' };
/** How an app tells you something, by what is chosen. */
export const noticeOf = (p: Pick<PreferencesSettings, 'appNotices' | 'notifyDownloads'>, app: NoticeApp): NoticeHow =>
  app === 'browser' && !p.notifyDownloads ? 'off' : p.appNotices?.[app] ?? NOTICE_USUAL[app];

export const DEFAULT_PREFERENCES: PreferencesSettings = { lockAfter: 0, notifyNeedsYou: true, notifyFinished: true, notifyDownloads: true, muteSounds: false, quietFrom: '', quietTo: '', stayAwake: 'plugged', liveStartWord: false, setupDone: false, weekStart: 'auto', clock: 'auto', minimizeToTray: false, leaveKeysInFullScreen: true, language: DEFAULT_LANGUAGE, localContext: AUTOMATIC_CONTEXT, localRest: 10, agentPrivateUrls: false, computerUse: false, approvalMode: 'propose', keybindings: DEFAULT_KEYBINDINGS, reasoningEffort: '', dictationModel: DEFAULT_DICTATION_MODEL, listenWith: 'chat', listenFallback: 'off', listenModel: 'moonshine', listenUrl: 'http://127.0.0.1:8000/v1', speakWith: 'off', speakFallback: 'off', speakUrl: 'http://127.0.0.1:8880/v1', speakModel: 'kokoro', speakVoice: '', speakSpeed: 1, speakSayAs: [], ownInstructions: '', appInstructions: {}, myVoices: [], speakTune: {}, speakCheck: true, soundUrl: 'http://127.0.0.1:8080', loopUrl: 'http://127.0.0.1:8085', autoUpdate: true, speakReplies: 'auto', morningBrief: true, foresight: '', foresightMost: 3, foresightLooks: { mail: true, calendar: true, money: true, messages: false, pages: true }, foresightStop: 5, foresightModel: '', foresightWriter: '', appAccess: DEFAULT_APP_ACCESS, websiteUse: 'job', websiteRules: [], appNotices: {}, mailNoticesFrom: 'contacts', messagesNoticesFrom: 'everyone', monthLimit: 0, monthTellAt: 80, backupWhen: '', backupTo: '', quickModel: '', liveModel: '', mailModel: '', sortMail: '', sortLearns: '', findMeaning: '', findPhotos: '', imageModel: '', videoModel: '', hearingModel: '', hearingUrl: 'http://127.0.0.1:30000/v1', installedApps: null, mailSignatures: {}, mailImagesFrom: [], mailSplits: [] };
/** Words the person typed, on as many lines as they like. */
const isOwnWords = (v: unknown, max: number): v is string => typeof v === 'string' && [...v].length <= max && !/[\u0000-\u0008\u000b-\u001f\u007f]/.test(v);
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
  leaveKeysInFullScreen: isFlag,
  language: isLanguage,
  localContext: (v): v is number => v === AUTOMATIC_CONTEXT || (typeof v === 'number' && CONTEXT_SIZES.includes(v)),
  localRest: (v): v is number => v === 0 || v === 10 || v === 60,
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
  foresight: oneOf<'' | 'on' | 'off'>('', 'on', 'off'),
  foresightMost: (v): v is number => Number.isInteger(v) && (v as number) >= 1 && (v as number) <= 3,
  foresightLooks: (v): v is ForesightLooks => typeof v === 'object' && v !== null && Object.keys(v).length === FORESIGHT_LOOKS.length && FORESIGHT_LOOKS.every((k) => typeof (v as Record<string, unknown>)[k] === 'boolean'),
  foresightStop: (v): v is number => Number.isInteger(v) && (v as number) >= 1 && (v as number) <= 100,
  foresightModel: (v): v is string => typeof v === 'string' && (v === '' || /^[A-Za-z0-9-]{1,40}\|[^\r\n]{1,200}$/.test(v)),
  foresightWriter: (v): v is string => typeof v === 'string' && (v === '' || /^[A-Za-z0-9-]{1,40}\|[^\r\n]{1,200}$/.test(v)),
  speakSpeed: (v): v is number => typeof v === 'number' && v >= 0.5 && v <= 2,
  ownInstructions: (v): v is string => isOwnWords(v, 2000),
  appInstructions: (v): v is Record<string, string> => typeof v === 'object' && v !== null && !Array.isArray(v) && Object.keys(v).length <= 12 && Object.entries(v).every(([app, words]) => /^[a-z]{1,20}$/.test(app) && isOwnWords(words, 1000)),
  speakSayAs: (v): v is { word: string; say: string }[] => Array.isArray(v) && v.length <= 100 && v.every((x) => typeof x === 'object' && x !== null && Object.keys(x).length === 2 && [['word', 40], ['say', 80]].every(([k, max]) => { const s = (x as Record<string, unknown>)[k as string]; return typeof s === 'string' && s.trim().length > 0 && [...s].length <= (max as number) && !/[\u0000-\u001f\u007f]/.test(s); })),
  speakTune: isSpeakTune,
  myVoices: (v): v is MyVoice[] => Array.isArray(v) && v.length <= 100 && v.every(isMyVoice) && new Set(v.map((x) => x.name)).size === v.length,
  speakCheck: (v): v is boolean => typeof v === 'boolean',
  speakVoice: (v): v is string => typeof v === 'string' && [...v].length <= 100 && !/[\u0000-\u001f\u007f]/.test(v),
  appAccess: isAppAccess,
  websiteUse: oneOf<WebsiteUse>('job', 'ask'),
  appNotices: (v): v is PreferencesSettings['appNotices'] => typeof v === 'object' && v !== null && !Array.isArray(v) && Object.entries(v).every(([app, how]) => app in NOTICE_USUAL && ['sound', 'silent', 'off'].includes(how as string)),
  mailNoticesFrom: oneOf<PreferencesSettings['mailNoticesFrom']>('contacts', 'everyone'),
  messagesNoticesFrom: oneOf<PreferencesSettings['messagesNoticesFrom']>('everyone', 'direct'),
  monthLimit: (v): v is number => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= 10_000,
  monthTellAt: (v): v is number => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= 95,
  lockAfter: (v): v is number => [0, 5, 15, 30, 60].includes(v as number),
  backupWhen: oneOf<PreferencesSettings['backupWhen']>('', 'night', 'week'),
  backupTo: (v): v is string => typeof v === 'string' && v.length <= 1000 && (v === '' || /^(\/|[A-Za-z]:[\\/]|\\\\)/.test(v)),
  websiteRules: isWebsiteRules,
  liveModel: (v): v is string => typeof v === 'string' && (v === '' || /^[A-Za-z0-9-]{1,40}\|[^\r\n]{1,200}$/.test(v)),
  mailModel: (v): v is string => typeof v === 'string' && (v === '' || /^local\|[^\r\n\0]{1,1000}$/.test(v)),
  sortMail: oneOf<PreferencesSettings['sortMail']>('', 'on', 'off'),
  sortLearns: oneOf<PreferencesSettings['sortLearns']>('', 'on', 'off'),
  findMeaning: oneOf<PreferencesSettings['findMeaning']>('', 'on', 'off'),
  findPhotos: oneOf<PreferencesSettings['findPhotos']>('', 'on', 'off'),
  quickModel: (v): v is string => typeof v === 'string' && (v === '' || /^[A-Za-z0-9-]{1,40}\|[^\r\n]{1,200}$/.test(v)),
  installedApps: (v): v is string[] | null => v === null || (Array.isArray(v) && v.length <= 40 && v.every((x) => typeof x === 'string' && /^[a-z]{1,20}$/.test(x))),
  mailSignatures: (v): v is Record<string, string> => typeof v === 'object' && v !== null && !Array.isArray(v) && Object.keys(v).length <= 20 && Object.entries(v).every(([k, s]) => k.length > 0 && k.length <= 200 && typeof s === 'string' && [...s].length <= 2000 && !s.includes('\0')),
  imageModel: (v): v is string => typeof v === 'string' && (v === '' || /^[A-Za-z0-9-]{1,40}\|[^\r\n]{1,200}$/.test(v)),
  videoModel: (v): v is string => typeof v === 'string' && (v === '' || /^[A-Za-z0-9-]{1,40}\|[^\r\n]{1,200}$/.test(v)),
  hearingModel: (v): v is string => typeof v === 'string' && (v === '' || /^[A-Za-z0-9-]{1,40}\|[^\r\n]{1,200}$/.test(v)),
  hearingUrl: (v): v is string => isVoiceUrl(v),
  mailSplits: (v): v is { name: string; query: string }[] => Array.isArray(v) && v.length <= 8 && v.every((x) => typeof x === 'object' && x !== null && Object.keys(x).length === 2 && [['name', 30], ['query', 200]].every(([k, max]) => { const s = (x as Record<string, unknown>)[k as string]; return typeof s === 'string' && s.trim().length > 0 && [...s].length <= (max as number) && !/[\u0000-\u001f\u007f]/.test(s); })),
  mailImagesFrom: (v): v is string[] => Array.isArray(v) && v.length <= 500 && v.every((s) => typeof s === 'string' && s.length > 0 && s.length <= 254 && s.includes('@') && s === s.toLowerCase() && !/[\s\u0000-\u001f]/.test(s)),
};
export function parsePreferencesPatch(value: unknown): Partial<PreferencesSettings> | null {
  return parsePatch(PREFERENCES_CHECKS, value);
}

/** What the bridge does for this area (a part of `MobiusBridge`). */
export interface BackupState {
  /** Where this computer's own are, in `to`. */ root?: string | null;
  to: string;
  /** Whether that folder or drive is there now. */
  there: boolean;
  running: boolean;
  /** The last one: when (ms), the person's files in it, their bytes, and how many could not be read. */
  made: number | null;
  files: number | null;
  bytes: number | null;
  missed: number | null;
  /** Why the last try made none. */
  error: string | null;
  /** None for a week though they are on. */
  late: boolean;
}
export interface BackupMade { id: string; made: number; version: string; files: number; bytes: number; root: string; computer: string }

/** What Mobius keeps on the disk, in bytes, and the largest files in two of the groups (their path in Files). */
export interface SpaceTaken { used: number; free: number | null; models: number; files: number; media: number; web: number; trash: number; other: number; largestFiles: LargeFile[]; largestMedia: LargeFile[] }
export interface LargeFile { path: string; bytes: number }

export interface SettingsBridge {
  appearance: {
    get(): Promise<AppearanceSettings>;
    set(change: Partial<AppearanceSettings>): Promise<AppearanceSettings>;
    onChange(listener: (value: AppearanceSettings) => void): () => void;
  };
  /** Settings Mobius changed because the person asked (settings_tools.rs), for the Undo that is shown. */
  settingsByMobius?: {
    onChanged(listener: (changes: SettingByMobius[]) => void): () => void;
  };
  /** Mobius locked while the person is away, and opened again by the computer's own way of telling who they are. */
  lock?: {
    /** `can`: this computer has such a way (Windows Hello is set up). Without one Mobius never locks. */
    state(): Promise<{ locked: boolean; can: boolean }>;
    now(): Promise<{ ok: boolean }>;
    /** Asks, and answers once the person has. `busy`: it could not ask now. */
    open(): Promise<{ open: boolean; busy: boolean }>;
    onChange(listener: (locked: boolean) => void): () => void;
  };
  /** What takes space on this computer's disk. Counted when asked, which takes a moment with many files. */
  taken?: { look(): Promise<SpaceTaken | null> };
  /** Backing up everything, and going back to a backup (crates/mobius-save/src/backup.rs). */
  backup?: {
    state(): Promise<BackupState>;
    /** Asks for a folder or drive with the system's picker, then backs up there. */
    choose(): Promise<BackupState>;
    now(): Promise<BackupState>;
    /** The backups of this computer, newest first. */
    list(): Promise<BackupMade[]>;
    /** Asks for a folder and lists the backups in it, from this or another computer. Null when nothing was chosen. */
    look(): Promise<{ ok: true; backups: BackupMade[] } | { ok: false; message: string } | null>;
    /** Backs up what is here now and gets ready to go back; `restart` does it. */
    goBack(root: string, id: string): Promise<{ ok: true } | { ok: false; message: string }>;
    restart(): Promise<void>;
    open(root?: string): Promise<{ ok: true } | { ok: false; message: string }>;
    /** What the last going back did, told once. */
    went(): Promise<{ made: number; files: number } | { error: string } | null>;
    onChange(listener: () => void): () => void;
  };
  preferences: {
    get(): Promise<PreferencesSettings>;
    set(change: Partial<PreferencesSettings>): Promise<PreferencesSettings>;
    onChange(listener: (value: PreferencesSettings) => void): () => void;
    /** Saves a settings backup (backup.ts) in the workspace's Exports, named `name`; answers with its path there. */
    saveBackup?(text: string, name: string): Promise<{ ok: true; path: string } | { ok: false; message: string }>;
  };
}
