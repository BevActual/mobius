/** Mobius: conversations, turns, what they changed, tools, memory, schedules and what it asks. */
import type { Bot, BotDraft, BotResult, BotsState } from '../bots';
import { isContextList, type ContextItem } from '../context';
import type { AgentEvent, ConversationInfo, Duration, Message } from '../generated';
import type { MobiusBridge } from '../ipc';
import type { SavedServer } from './browser';
import { isCount, isModelName, isObject, isString } from './checks';
import type { NoticeApp } from './settings';
import { parseFallback, type FallbackRequest } from './models';
import type { NotesFailure } from './notes';
import type { DbTurnChange } from './sheets';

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
/** What Mobius remembers, sorted as How I work in the Wiki shows it: about you, preferences, projects, people, learned skills. */
export type MemoryCategory = 'you' | 'prefs' | 'work' | 'people' | 'skills';
export interface MemoryItem { text: string; category: MemoryCategory; source: string; /** Mobius noticed it and you have not kept it yet: shown dashed in How I work. */ learned?: boolean }
/** One agent turn: the checkpoint before it, whether its end was marked, when, what was asked, and what it changed. */
export interface TurnRecord { start: string; ended: boolean; when: number; ask: string; files: string[]; moves?: { from: string; to: string }[] }
/** A skill: a procedure Mobius follows, `skills/<name>/SKILL.md`, with its earlier versions kept. */
export interface SkillInfo { name: string; description: string; modified: number; version: number }
export interface SkillContent { name: string; text: string; modified: number; version: number; versions: { version: number; modified: number; description: string }[] }

/** A tool call that is waiting for a person to allow or decline it. */
export interface AgentWaiting { requestId: number; callId: string; tool: string; arguments: unknown; onceOnly: boolean; /** The request came from something Mobius read, not from the person. */ origin?: string | null; /** `origin` was only read before the call, which sends, deletes or shares; its arguments did not come from there. */ earlier?: boolean; /** One yes counts for the site until the task ends. */ forJob?: boolean }

export type AgentResult<T extends object = object> = ({ ok: true } & T) | { ok: false; error: string };
export interface AgentConfigureRequest { baseUrl: string; model: string; apiKey?: string; system?: string; clearKey?: boolean; maxSteps?: number; fallback?: FallbackRequest }

/** Something the agent was allowed (or refused) to do for good. */
export interface AgentGrant { id: number; capability: string; resource: string | null; effect: 'allow' | 'deny'; duration: Duration; createdMs: number }

/** One line of the activity log, without anything that was typed or read. */
export interface ActivityEntry { seq: number; tsMs: number; kind: string; capability: string | null; resource: string | null; tool: string | null; who: string | null }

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
  /** Only models on this computer are asked anything. Kept and enforced by the engine. */
  onlyHere?: boolean;
  /** The month's spending limit is reached and the main model is paid for by what it is asked, so it is not asked. */
  monthUsed?: boolean;
  /** The main model is on this computer. */
  chatHere?: boolean;
}

export type AgentNotification =
  | { method: 'agent.delta'; params: { conversation: string; turn: number; text: string } }
  | { method: 'agent.event'; params: { conversation: string; turn: number; event: AgentEvent } }
  /** A second model took over this turn because the first could not answer. */
  | { method: 'agent.notice'; params: { conversation: string; turn: number; kind: 'fallback'; model: string; why: string } };

export const MAX_MESSAGE_CHARS = 32_000;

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
export interface ShareStatus { enabled: boolean; allowChanges: boolean; port: number; running: boolean; url: string | null; problem: string | null }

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

function validEvent(event: unknown): event is AgentEvent {
  if (!isObject(event)) return false;
  switch (event.kind) {
    case 'message': return isString(event.text);
    case 'tool_call': return isString(event.call_id) && isString(event.name);
    case 'tool_result': return isString(event.call_id) && isString(event.name) && typeof event.is_error === 'boolean';
    case 'needs_approval': return isCount(event.request_id) && isString(event.call_id) && isString(event.tool) && 'arguments' in event && (event.once_only === undefined || typeof event.once_only === 'boolean') && (event.origin === undefined || event.origin === null || typeof event.origin === 'string') && (event.earlier === undefined || typeof event.earlier === 'boolean') && (event.for_job === undefined || typeof event.for_job === 'boolean');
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
/** A scheduled request as the person writes it: `time` is "HH:MM" local; `days` 1 (Monday) to 7 (Sunday). */
/** `bot` runs it as that agent (its id), with the agent's instructions and model; none is Mobius itself. */
export interface ScheduleDraft { title: string; prompt: string; time: string; days: number[]; enabled: boolean; bot?: string }
export interface ScheduleInfo extends ScheduleDraft { id: string; lastRunMs: number | null }

/** Something the person asked to be told of (docs/design/tell-me-when.md). Mobius offers it; they turn it on. */
export interface WatchInfo {
  id: string;
  /** What is waited for: "The chair costs under $200". */
  title: string;
  /** The app it is seen in. */
  app: string;
  what: { kind: string; url?: string };
  /** Each time, or once. */
  each: boolean;
  untilMs: number;
  state: 'offered' | 'on' | 'paused' | 'told' | 'over' | 'declined';
  lookedMs: number;
  /** What was seen at the last look: "$249". */
  saw: string;
  /** It is so already, so it is told the next time. */
  already: boolean;
  trouble?: { said: string; signIn?: boolean };
  /** What Mobius gets ready when it happens, and the steps of it. */
  then?: string;
  steps?: string[];
  /** The agent that does it; Mobius without one. */
  bot?: string;
  conversation?: string;
  /** The call that offered it, by which the thread finds its card. */
  asked?: unknown;
}
/** One time it happened, until it is read. `open` names one thing: a message, a file, a page, a sheet, an event or a book. */
export interface WatchTold {
  id: string; watch: string; at: number; app: string; title: string; line: string;
  open: { mail?: string; file?: string; url?: string; sheet?: string; database?: string; event?: string; day?: string; book?: string; from?: string; watch?: string } | null;
  /** Mobius can't see it any more. */
  blind?: boolean;
}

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

/** What the bridge does for this area (a part of `MobiusBridge`). */
export interface AgentBridge {
  /** What the last agent turn of a conversation changed in the workspace (notes, tasks, files), and putting it back. */
  changes: {
    lastTurn(conversation: string): Promise<TurnChanges | AgentFailure>;
    /** `said`, here and below: why something renamed stays where it is, when its old name is taken. */
    undo(conversation: string): Promise<{ ok: true; said?: string } | AgentFailure>;
    undoFile(conversation: string, path: string): Promise<{ ok: true } | AgentFailure>;
    /** Several of the last turn's files back at once; all of them also moves back what its moves left behind. */
    undoFiles?(conversation: string, paths: readonly string[]): Promise<{ ok: true; kept?: string[]; said?: string } | AgentFailure>;
    /** Each step of the last turn that changed files, in the order they ran. */
    steps?(conversation: string): Promise<{ ok: true; steps: TurnStep[] } | AgentFailure>;
    /** One step's files back as they were before it; `kept` changed again since and stay. Refused with `later` when all did. */
    undoStep?(conversation: string, callId: string, tool: string, nth: number): Promise<{ ok: true; files: string[]; kept: string[]; said?: string } | (AgentFailure & { later?: boolean })>;
    /** A file as it was before the last turn: `text` is null when the turn made it. */
    before(conversation: string, path: string): Promise<{ ok: true; text: string | null } | AgentFailure>;
    /** A file as the last turn left it: `text` is null when the turn deleted it. Refused while the turn runs. */
    after?(conversation: string, path: string): Promise<{ ok: true; text: string | null } | AgentFailure>;
    /** What the last turn changed inside a database: its tables, columns and rows. Refused when it can't be compared. */
    database?(conversation: string, path: string): Promise<DbTurnChange | AgentFailure>;
    /** Every turn of the conversation, newest first, with what each changed between its start and its end. */
    turns(conversation: string): Promise<{ ok: true; turns: TurnRecord[] } | AgentFailure>;
    /** A file as it was before one turn (`start` names it); `text` is null when that turn made it. */
    turnBefore(conversation: string, start: string, path: string): Promise<{ ok: true; text: string | null } | AgentFailure>;
    /** Puts one file back as it was before one turn. Refused with `later` when it changed again after that turn, unless `force`. */
    undoTurnFile(conversation: string, start: string, path: string, force?: boolean): Promise<{ ok: true } | (AgentFailure & { later?: boolean })>;
    /** What rewinding to right after one turn would do: how many later turns go, the files of theirs that would change,
     *  and the ones that stay (`kept`), as the person or another chat changed them too. */
    rewindPreview?(conversation: string, start: string): Promise<{ ok: true; later: number; files: string[]; kept?: string[]; synced?: number } | AgentFailure>;
    /** What this chat's later turns changed goes back, and those turns go. `undo` names the rewind for undoRewind. */
    rewind?(conversation: string, start: string): Promise<{ ok: true; undo: string; later: number; kept?: string[]; said?: string } | AgentFailure>;
    undoRewind?(conversation: string, undo: string): Promise<{ ok: true; said?: string } | AgentFailure>;
    /** The person kept a turn (`start` names it): all of it, one app's folder such as `tasks/`, or one file. Sync sends it then. */
    kept?(conversation: string, start: string, folder?: string): Promise<{ ok: true } | AgentFailure>;
    /** The newest turns something was kept of, and what: '' for all of it, a folder, or a file. */
    keptTurns?(): Promise<{ ok: true; turns: { conversation: string; start: string; kept: string[] }[] } | AgentFailure>;
    /** Something was kept, in this window or another. */
    onKept?(listener: (kept: { conversation: string; start: string; kept: string }) => void): () => void;
    /** What waits for Keep, by file, newest first: of each conversation's last turn, if it began at or after `since` (ms). */
    waiting?(since?: number): Promise<{ ok: true; waiting: { path: string; conversation: string; start: string; when: number }[] } | AgentFailure>;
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
  /** What Mobius is watching for, and what it has to tell. */
  watches?: {
    list(): Promise<{ watches: WatchInfo[]; told: WatchTold[] }>;
    /** One the person makes in a form, on at once. `watch` is written as the tool's own (`watching/mod.rs`, `read`). */
    add(watch: Record<string, unknown>): Promise<{ ok: true; watch: string } | AgentFailure>;
    /** Turn on, pause or say no; each time or once; until which day (YYYY-MM-DD). */
    set(id: string, change: { state?: 'on' | 'paused' | 'declined'; each?: boolean; until?: string }): Promise<{ ok: true } | AgentFailure>;
    /** Stops it for good. `was` puts it back. */
    remove(id: string): Promise<{ ok: true; was: unknown } | AgentFailure>;
    putBack(was: unknown): Promise<{ ok: true } | AgentFailure>;
    /** A told one was opened or put away. */
    read(id: string): Promise<unknown>;
    /** Looks at it now. */
    look(id: string): Promise<{ ok: true } | AgentFailure>;
    /** A file that came, to open a copy of; or shown in its folder. */
    file(id: string): Promise<{ ok: true; name: string; base64: string } | AgentFailure>;
    show(id: string): Promise<{ ok: true } | AgentFailure>;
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
  /** The conversation with Mobius. The main process holds the connection to the core and to the model; the renderer only asks. */
  agent: {
    /** `plan` asks the agent for a plan only: it proposes the steps and does nothing until the person starts it. */
    /** `options.images` attaches pictures, as `data:` URLs, for models that read them. `options.app` is the app it was sent from (Settings, Usage). */
    send(conversation: string, text: string, context?: ContextItem[], options?: { plan?: boolean; ask?: boolean; quick?: boolean; /** Said while Live listens: the model chosen for Live answers. */ live?: boolean; mode?: string; images?: string[]; app?: string; /** Reads to do before the model is asked: a suggestion's own. */ reads?: readonly { tool: string; arguments: Record<string, unknown> }[]; /** The turn is done once its changes are made, with no closing answer. */ finish?: boolean; /** Only the tools of these apps are offered (tasks, calendar): the part of a tool's name before the dot. */ tools?: readonly string[]; /** How hard the model thinks for this turn: a suggestion whose work is laid out needs little. */ effort?: 'none' | 'low' | 'medium' | 'high'; /** Run everything, as the person turned it on for this chat. */ runEverything?: boolean; /** Tried another way: the copy is made before the model is asked. */ way?: boolean }): Promise<AgentResult<{ turn: number }>>;
    /** The models the server offers, for the switcher. */
    models(): Promise<AgentResult<{ models: string[] }>>;
    /** Use another model on the same server, with everything else as it was. */
    setModel(model: string): Promise<AgentResult>;
    /** "Only this computer": no model elsewhere is asked anything until it is turned off again. */
    setOnlyHere?(on: boolean): Promise<AgentResult>;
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
  /** Comments on anything in the workspace, kept per document in `.comments/<app>/`. */
  comments?: {
    list(app: string, doc: string): Promise<CommentThread[] | NotesFailure>;
    /** Every document of the app that has threads. */
    all(app: string): Promise<Array<{ doc: string; threads: CommentThread[] }> | NotesFailure>;
    set(app: string, doc: string, threads: CommentThread[]): Promise<{ app: string; doc: string; threads: CommentThread[] } | NotesFailure>;
    onChanged(listener: (app: string) => void): () => void;
  };
  share?: {
    status(): Promise<ShareStatus>;
    set(change: { enabled?: boolean; allowChanges?: boolean; port?: number }): Promise<AgentResult>;
    /** The token to paste into the other app; null while sharing is off. */
    token(): Promise<string | null>;
    renewToken(): Promise<AgentResult>;
  };
  /** The Calendar app. Only the Tauri shell has it. */
  /** What an app has to say, told by the system while Mobius is in the background, as chosen for that app. */
  notices?: { remind(title: string, body: string, app?: NoticeApp, /** What it is about (the window's own `HubTarget`), given back to `onOpen`. */ open?: object): Promise<{ ok: true; shown: boolean } | NotesFailure>; /** An app's notice was clicked. */ onOpen(listener: (open: object) => void): () => void };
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
  /** The Research app: reports kept like documents, as Markdown in `research/<folder>/<report>.md`. Only the Tauri shell has it. */
  research?: NonNullable<MobiusBridge['notes']>;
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
}
