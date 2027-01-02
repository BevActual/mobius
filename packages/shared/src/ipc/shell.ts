/** The windows, the launcher, the tray, what is on this computer, and the bar Mobius Live shows. */
import type { AgentResult } from './agent';
import { isNum } from './checks';

export interface Bounds { x: number; y: number; width: number; height: number }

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

export type Shortcut = 'launcher' | 'desk' | 'address' | 'new-tab' | 'close-tab' | 'settings' | 'find' | 'split-view' | 'little-mobius' | 'quick-entry' | 'talk' | 'live-card';

export interface WindowState { maximized: boolean; fullScreen: boolean; focused: boolean; /** Minimized or in the tray, where nobody sees it; its page still says it is visible. */ away?: boolean; platform: string }

/** What the floating Mobius shows: the field alone, or the conversation; `keys`: it has the keyboard. */
export interface FloatShown { shows: 'field' | 'chat'; keys: boolean; /** What the person was doing in the program it opened over; null when that can't be seen. */ here?: FloatHere | null; /** A question asked elsewhere over the same program, to be asked as it opens. */ ask?: string | null }

/**
 * The program the floating Mobius opened over: the words selected there, and whether they were in a box that takes
 * words. Seen only with "Let Mobius use this computer" on, and never in a password field.
 */
export interface FloatHere { app: string; title: string; selected: string; writes: boolean }

/** What was chosen in the floating Mobius's field, for the main window to open. */
export type LaunchChoice =
  | { kind: 'app'; app: string }
  | { kind: 'recent'; app: string; ref: string; label: string }
  | { kind: 'place'; place: 'home' | 'activity' | 'abilities' | 'settings' }
  | { kind: 'tab'; id: string }
  | { kind: 'new-tab' }
  | { kind: 'mobius' }
  /** Start Mobius Live, without the main window coming forward. */
  | { kind: 'live' }
  | { kind: 'ask'; text: string }
  /** Start a task with these words: it runs in the background, and lands in the Inbox. */
  | { kind: 'task'; text: string }
  | { kind: 'ask-about'; app: string; label: string; detail?: string }
  /** Something the main window found for the launcher's window (`LauncherAnswer`), or one of its commands, by id. */
  | { kind: 'found'; id: string }
  | { kind: 'command'; id: string }
  /** A thing of one of the apps, as a notice names it: an event, a message, a file. */
  | { kind: 'open'; target: { app: string } & Record<string, unknown> };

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
  /** The Mobius app the step is in, shown as its icon; null in another program or while nothing is being done. */
  app?: string | null;
  /** How far the work is, 0 to 1, when there is a plan to measure it by. */
  reach?: number | null;
  /** What the bar opens to when its words are pressed: the job's steps, while Mobius works. */
  plan?: LivePlan | null;
}

/** A job as the open Live bar shows it. */
export interface LivePlan {
  /** What was asked for, in the person's words. */
  asked: string;
  steps: LiveStep[];
  /** How many steps of a long job are left out before and after these. */
  before: number;
  after: number;
}
export interface LiveStep {
  text: string;
  state: 'done' | 'now' | 'failed' | 'next';
  /** What this step is using now, and whether pressing it opens it. */
  using?: { app: string | null; name: string; opens: boolean };
  /** It sends or pays, and the person's settings say Mobius asks first. */
  asks?: boolean;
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
  /** The steps of an Ability it wrote from what it was shown, to read before keeping it. */
  steps?: string[];
  /** The answers Mobius offered to its question, to press on the bar. */
  choices?: string[];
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

export type LiveBarAction = 'open' | 'stop' | 'takeOver' | 'handBack' | 'end' | 'countdownStop' | 'countdownGo' | 'borrowLater' | 'borrowSkip' | 'askAllow' | 'askAlways' | 'askDecline' | 'wake' | 'card' | 'mute' | 'voice' | 'watchDone' | 'askChoose' | 'using';

export const LIVE_BAR_ACTIONS: readonly LiveBarAction[] = ['open', 'stop', 'takeOver', 'handBack', 'end', 'countdownStop', 'countdownGo', 'borrowLater', 'borrowSkip', 'askAllow', 'askAlways', 'askDecline', 'wake', 'card', 'mute', 'voice', 'watchDone', 'askChoose', 'using'];

/** A press on the Live bar's window as the main window hears it: the action, for an answer the ask it answers, and which of its choices. */
export function parseLiveBarPress(value: unknown): { action: LiveBarAction; ask?: number; pick?: number } | null {
  // Older shells sent the action alone.
  const v = (typeof value === 'string' ? { action: value } : value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
  if (typeof v.action !== 'string' || !(LIVE_BAR_ACTIONS as readonly string[]).includes(v.action)) return null;
  const action = v.action as LiveBarAction;
  const whole = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n);
  return { action, ...(whole(v.ask) ? { ask: v.ask } : {}), ...(whole(v.pick) ? { pick: v.pick } : {}) };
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
    case 'live': return { kind: 'live' };
    case 'ask': { const t = text('text', 20000); return t !== null ? { kind: 'ask', text: t } : null; }
    case 'task': { const t = text('text', 20000); return t !== null && t.trim() ? { kind: 'task', text: t } : null; }
    case 'ask-about': {
      const app = text('app', 40) ?? ''; const label = text('label', 400); const detail = text('detail', 2000);
      return label ? { kind: 'ask-about', app, label, ...(detail ? { detail } : {}) } : null;
    }
    case 'found': case 'command': { const id = text('id', 400); return id ? (v.kind === 'found' ? { kind: 'found', id } : { kind: 'command', id }) : null; }
    case 'open': {
      const t = v.target as Record<string, unknown> | null;
      if (!t || typeof t !== 'object' || typeof t.app !== 'string' || !t.app || JSON.stringify(t).length > 4000) return null;
      return { kind: 'open', target: { ...t, app: t.app } };
    }
    default: return null;
  }
}

export interface AboutInfo {
  app: string;
  /** The web engine that shows pages, e.g. "Chromium 156" or the system web view. */
  engine: string;
  platform: string;
  arch: string;
  core: { version: string; protocol: number } | null;
  dataFolder: string;
  /** This start opened what an earlier version kept, and no copy of it could be made first. */
  uncopied?: boolean;
}

const MAX_DIMENSION = 20000;

export function parseBounds(value: unknown): Bounds | null {
  if (!value || typeof value !== 'object') return null;
  const { x, y, width, height } = value as Record<string, unknown>;
  if (!isNum(x) || !isNum(y) || !isNum(width) || !isNum(height)) return null;
  if (width < 0 || height < 0 || width > MAX_DIMENSION || height > MAX_DIMENSION) return null;
  if (Math.abs(x) > MAX_DIMENSION || Math.abs(y) > MAX_DIMENSION) return null;
  return { x: Math.round(x), y: Math.round(y), width: Math.round(width), height: Math.round(height) };
}

/** Software Update's state, with the words to show and the version running. */
export interface UpdateInfo {
  state: 'off' | 'idle' | 'checking' | 'upToDate' | 'downloading' | 'ready' | 'failed';
  status: string;
  current: string;
  version?: string;
  /** Ready, but the installer did not start when it was tried: why. */
  problem?: string;
  percent?: number;
  checkedMs?: number;
}
export interface ProfilesState { current: string; list: { id: string; name: string }[] }

/** What the bridge does for this area (a part of `MobiusBridge`). */
export interface ShellBridge {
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
    /** The person started (true) or stopped speaking to Mobius Live: what their pointer rests on meanwhile is what they
     *  mean by "this" and "that". */
    pointing?(speaking: boolean): Promise<void>;
    /** "Watch me do this": what the person does becomes steps until `stopWatching`. `everywhere: false` when Mobius may
     *  not use this computer: then only what its own window tells (`watched`) is kept. */
    watch?(): Promise<{ everywhere: boolean }>;
    /** Something done in Mobius's own window, or said, while watching. */
    watched?(place: string, what: string): Promise<void>;
    stopWatching?(): Promise<{ place: string; what: string }[]>;
    /** How many steps there are so far. */
    onWatching?(listener: (steps: number) => void): () => void;
  };
  /** Work windows: a work tab taken out into a Mobius window of its own (docs/design/work-tabs.md). */
  windows?: {
    /** A new window showing this tab (`{ app, ref?, label? }`, as a work tab keeps it); answers its id (`work-<n>`). */
    open(target: { app: string; ref?: string; label?: string; /** One document and nothing else: no open work, no list. */ alone?: boolean }, title?: string): Promise<{ id: string }>;
    /** The work windows open now. */
    list?(): Promise<string[]>;
    /** From a work window: its tab goes back to the main window, which comes forward, and this window closes. */
    back?(target: { app: string; ref?: string; label?: string }): Promise<void>;
    /** In the main window: a tab sent back from a work window, to open here. `from` is the window it was in, which closes. */
    onBack?(listener: (target: { app: string; ref?: string; label?: string; from?: string }) => void): () => void;
    /** From a work window: something for the main window to open, which comes forward; this window stays. */
    send?(target: { app: string; ref?: string; label?: string }): Promise<void>;
    /** From a work window: what it shows now, for its tab in the main window; there, each window's as it changes. */
    shows?(target: { app: string; ref: string; label: string }): Promise<void>;
    onShows?(listener: (target: { id: string; app: string; ref: string; label: string }) => void): () => void;
    /** From the main window: a work window brought forward, or closed; and told when one has gone. */
    front?(id: string): Promise<void>;
    close?(id: string): Promise<void>;
    onClosed?(listener: (gone: { id: string }) => void): () => void;
    /** In a work window that is closing: write what was typed, then `leave`. */
    onClosing?(listener: () => void): () => void;
    leave?(): Promise<void>;
  };
  surface: {
    setBounds(bounds: Bounds | null): void;
    /** Split view: where the page beside goes, reported like `setBounds`. Null until its place is drawn. */
    setBesideBounds?(bounds: Bounds | null): void;
    /** Peek: the inside of the card the peek page shows in. While it is set, only the peek page shows: draw a picture of the pages under the card. */
    setPeekBounds?(bounds: Bounds | null): void;
  };
  /** Starting Mobius when you sign in to the computer (Windows for now), waiting in the tray. The tray's tick is the same. */
  startup?: {
    get(): Promise<{ available: boolean; enabled: boolean }>;
    set(on: boolean): Promise<{ ok: true } | { ok: false; error: string }>;
  };
  /**
   * The one floating Mobius over other programs: a field to ask, find or open with, which grows into the answer
   * (docs/design/floating-mobius.md). Its window hides itself or hands what was chosen to the main window (`run`), which
   * comes forward and hears it through `onLaunch`; a question is answered in the window itself (`chat`).
   */
  float: {
    /** From the main window: the conversation, over other programs. */
    open(): Promise<void>;
    /** Puts it away; the program it was opened over has the keyboard again. */
    close(): Promise<void>;
    isOpen(): Promise<boolean>;
    /** Says when the conversation opens or closes there. */
    onChange(listener: (open: boolean) => void): () => void;
    /** Bring the full window forward, and put this one away. */
    showMain(): Promise<void>;
    setOnTop(onTop: boolean): Promise<void>;
    /** In its own window: what it was opened to show, and whether it has the keyboard. */
    shows(): Promise<FloatShown>;
    /** In its own window: it has just been opened again. */
    onShown(listener: (shown: FloatShown) => void): () => void;
    /** In its own window: a question was asked, so it holds the conversation now and stays when you click elsewhere. */
    chat(): Promise<void>;
    /** In its own window: how big it is as drawn, so the window is no bigger. */
    fit(width: number, height: number): Promise<void>;
    /** In its own window: puts these words in the box the person was typing in, and never sends them. It closes, unless they could not be put in. */
    insert(text: string): Promise<{ ok: true } | { ok: false; error: string }>;
    /** In its own window: the person dragged it, so it keeps its place until it is opened again. */
    moved(): Promise<void>;
    run(chosen: LaunchChoice): Promise<void>;
    /** In the main window: something was chosen in the field. */
    onLaunch(listener: (chosen: unknown) => void): () => void;
    /** In its own window: ask the main window what it finds for the words (nothing typed: its commands). */
    find(query: string): Promise<LauncherAnswer>;
    /** In the main window: answer the field. */
    onFind(answer: (query: string) => Promise<LauncherAnswer> | LauncherAnswer): () => void;
  };
  /**
   * The Desk over other programs (docs/design/desk.md): a window of its own over the whole screen, cut to its cards.
   * The main window works out what it shows and sends it while it is open; what is pressed there comes back.
   */
  deskOver?: {
    /** From the floating field: over the program it was opened on. */
    open(): Promise<void>;
    /** In the main window: it opened, or was put away. Says at once which it is now. */
    onOpen(listener: (open: boolean) => void): () => void;
    send(data: unknown): Promise<void>;
    onPress(listener: (press: unknown) => void): () => void;
    /** In its own window: what was sent last and from now on. */
    onData(listener: (data: unknown) => void): () => void;
    /** In its own window: it has just been opened again. */
    onShown(listener: () => void): () => void;
    /** In its own window: where its cards are, in the screen's own pixels: left, top, width, height, corner. The window is only those. */
    cards(cards: readonly (readonly number[])[]): Promise<void>;
    /** In its own window. `leaves`: it goes on in Mobius, which comes forward. */
    press(press: unknown, leaves: boolean): Promise<void>;
    /** In its own window: the floating Mobius answers, over the same program. */
    ask(text: string): Promise<void>;
    close(): Promise<void>;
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
    /** In the bar's window and in the floating Mobius; null when Live ends or Mobius comes to the front. */
    onState(listener: (view: LiveBarView | null) => void): () => void;
    /** `ask` is the request an answer is for (LiveAsk.id), `pick` the place of the choice pressed. */
    act(action: LiveBarAction, ask?: number, pick?: number): Promise<void>;
    onAct(listener: (action: LiveBarAction, ask?: number, pick?: number) => void): () => void;
    /** From the bar's own window: how big the bar is as drawn, so its window is no bigger. `asking`: drawn with an ask. */
    fit?(width: number, height: number, asking: boolean): Promise<void>;
    /** The conversation over the program the person is in, with the keyboard in it (the keyboard's way to the bar). */
    card?(): Promise<void>;
    /** Mobius asking for, using or giving back the person's mouse or keyboard. */
    onBorrow?(listener: (notice: BorrowNotice | null) => void): () => void;
    /** The person's answer to that ask: not now, or skip this step. */
    answerBorrow?(answer: 'later' | 'skip'): Promise<void>;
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
  /** Separate sets of data (Personal, Work…). Switching starts Mobius again with the other one. */
  profiles?: {
    list(): Promise<ProfilesState>;
    create(name: string): Promise<{ ok: true; profiles: ProfilesState } | { ok: false; error: string }>;
    rename(id: string, name: string): Promise<{ ok: true; profiles: ProfilesState } | { ok: false; error: string }>;
    remove(id: string): Promise<{ ok: true; profiles: ProfilesState } | { ok: false; error: string }>;
    switch(id: string): Promise<{ ok: true; profiles: ProfilesState } | { ok: false; error: string }>;
  };
  /** Mobius asked to show a list, a day or a mail conversation beside the work (its show tools), for a conversation. */
  pieces?: {
    onShow(listener: (show: { kind: 'tasks.list' | 'calendar.day' | 'mail.thread' | 'notes.page' | 'docs.page'; item: string; title?: string; conversation: string }) => void): () => void;
    /** Mobius points at something on its own screen (show.point): a thing named as it shows, and a few words. */
    onPoint?(listener: (point: { what: string; label: string; conversation: string }) => void): () => void;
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
  /** Whether Chromium draws with the GPU this start (Windows); null before it starts, and on macOS and Linux. */
  uiEngine?: {
    get(): Promise<{ gpu: boolean | null }>;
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
   * carries over when the interface moves to another web engine, whose storage starts empty (on Windows, WebView2 up to
   * 0.1.44 to Chromium).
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
  /** Other apps using Mobius's tools over MCP. Only the Tauri shell has it. */
  /** Only the desktop app: projects, each a place with its own rules (counted by the core), threads, memory and files. */
  /** Software Update: checks by itself, downloads quietly, then restart to install. Off in development. */
  updates?: {
    get(): Promise<UpdateInfo>;
    check(): Promise<UpdateInfo>;
    restart(): Promise<{ ok: false; error: string } | null>;
    onChange(listener: (info: UpdateInfo) => void): () => void;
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
    /** What the file held when the owner last read or wrote it (null when never said), and saying so. */
    file(path: string): Promise<{ text: string | null }>;
    fileIs(path: string, text: string): Promise<unknown>;
    leave(path: string, client: string): Promise<unknown>;
    alive(clients: string[]): Promise<unknown>;
    onSteps(listener: (s: { path: string; version: number; steps: unknown[]; clients: string[] }) => void): () => void;
    onOwner(listener: (o: { path: string; owner: string | null }) => void): () => void;
  };
  app: {
    /** A notification was clicked: show this conversation. */
    onOpenConversation(listener: (conversation: string) => void): () => void;
    about(): Promise<AboutInfo>;
    openDataFolder(): Promise<void>;
    /** Only the Tauri shell has this: remove everything Mobius keeps on this computer, then close. */
    removeData?(): Promise<AgentResult<{ removed: number }>>;
  };
}
