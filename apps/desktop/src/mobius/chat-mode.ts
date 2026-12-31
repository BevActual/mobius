import { useSyncExternalStore } from 'react';
import type { ApprovalModeChoice } from '@mobius/shared';

/**
 * The composer's two controls (Instrument, "Modes, permissions, model and tools"): Mode is the kind of help, Permission
 * is how much runs without asking. Mode is kept on this computer; Permission is the approval mode in the preferences,
 * with Go ahead as Show me first whose turns are kept at once.
 */
export type SharedMode = 'agent' | 'ask' | 'plan' | 'research';
/** An app's own mode: a preset whose instructions the host holds (crates/mobius-center/src/assistant/agent.rs, APP_MODES). */
export type AppModeId = 'triage' | 'review' | 'analyse' | 'debug';
export type ChatMode = SharedMode | AppModeId;

export interface ChatModeInfo { id: ChatMode; name: string; hint: string; keys: string }

export const CHAT_MODES: readonly ChatModeInfo[] = [
  { id: 'agent', name: 'Agent', hint: 'Does the work, across apps if needed', keys: '1' },
  { id: 'ask', name: 'Ask', hint: 'Answers and explains, changes nothing', keys: '2' },
  { id: 'plan', name: 'Plan', hint: 'Writes a plan and waits for you', keys: '3' },
  // Deep research (the Research app folded in): the question becomes a Doc that Mobius fills with a cited report.
  { id: 'research', name: 'Research', hint: 'Searches the web and writes a cited Doc', keys: '4' },
];

/** Each app's own modes, shown after the shared four and only while you are in that app. */
export const APP_MODES: readonly (ChatModeInfo & { id: AppModeId; apps: readonly string[] })[] = [
  { id: 'triage', name: 'Triage', hint: 'Sorts the inbox and drafts the replies', keys: '5', apps: ['mail'] },
  { id: 'review', name: 'Review', hint: 'Comments and suggests, never edits the text', keys: '5', apps: ['docs', 'notes'] },
  { id: 'analyse', name: 'Analyze', hint: 'Answers with charts and tables, never changes a cell', keys: '5', apps: ['sheets', 'database'] },
  { id: 'debug', name: 'Debug', hint: 'Reproduces the bug, then proposes the fix', keys: '5', apps: ['code'] },
];

const IDS: readonly string[] = [...CHAT_MODES, ...APP_MODES].map((m) => m.id);

/** The modes on offer in an app: the shared four, then its own. */
export const modesFor = (app?: string): readonly ChatModeInfo[] => [...CHAT_MODES, ...APP_MODES.filter((m) => app !== undefined && m.apps.includes(app))];

/** The mode in force in an app: a mode of another app counts as Agent here (and comes back on returning there). */
export const modeIn = (mode: ChatMode, app?: string): ChatMode => (modesFor(app).some((m) => m.id === mode) ? mode : 'agent');

const MODE_KEY = 'mobius.chatMode';
/** Before Mode, "Plan first" was a switch of its own. */
const PLAN_FIRST_KEY = 'mobius.planFirst';

export function loadChatMode(): ChatMode {
  try {
    const saved = window.localStorage.getItem(MODE_KEY);
    if (saved !== null && IDS.includes(saved)) return saved as ChatMode;
    return window.localStorage.getItem(PLAN_FIRST_KEY) === '1' ? 'plan' : 'agent';
  } catch { return 'agent'; }
}

export function saveChatMode(mode: ChatMode): void {
  try { window.localStorage.setItem(MODE_KEY, mode); window.localStorage.removeItem(PLAN_FIRST_KEY); } catch { /* Not kept. */ }
}

/**
 * The composer's mode, shared: the composer and the open app read and set the same one, so an app's action can switch
 * the composer (Mail's Triage button turns on Triage) and an app's slots can follow the mode (Instrument slot rule 5).
 */
let current: ChatMode | null = null;
const listeners = new Set<() => void>();
const currentMode = (): ChatMode => (current ??= loadChatMode());
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };

/** Sets the composer's mode everywhere it is shown, and keeps it. */
export function setChatMode(mode: ChatMode): void {
  if (!IDS.includes(mode)) return;
  saveChatMode(mode);
  if (current === mode) return;
  current = mode;
  listeners.forEach((l) => l());
}

/**
 * The composer's mode and a way to set it. With an app, the mode in force there: another app's own mode reads as
 * Agent (see `modeIn`), so Mail sees 'triage' only while Triage is on.
 */
export function useChatMode(app?: string): [ChatMode, (mode: ChatMode) => void] {
  const mode = useSyncExternalStore(subscribe, currentMode, currentMode);
  return [app === undefined ? mode : modeIn(mode, app), setChatMode];
}

/** For tests: forget the mode held in memory, so the next read comes from what is kept. */
export const resetChatModeForTests = (): void => { current = null; };

/** Shift+Tab goes through the modes on offer: Agent, Ask, Plan and the app's own. */
export const nextChatMode = (mode: ChatMode, app?: string): ChatMode => {
  const modes = modesFor(app);
  return modes[(modes.findIndex((m) => m.id === modeIn(mode, app)) + 1) % modes.length]!.id;
};
export const chatModeOf = (mode: ChatMode, app?: string): ChatModeInfo => modesFor(app).find((m) => m.id === modeIn(mode, app)) ?? CHAT_MODES[0]!;

/** What a message is sent with in each mode. */
export const sendOptionsOf = (mode: ChatMode, app?: string): { plan?: boolean; ask?: boolean; research?: boolean; mode?: AppModeId } => {
  const now = modeIn(mode, app);
  return now === 'plan' ? { plan: true } : now === 'ask' ? { ask: true } : now === 'research' ? { research: true } : now === 'agent' ? {} : { mode: now };
};

export type Permission = 'each' | 'review' | 'apply' | 'auto';

export interface PermissionInfo { id: Permission; name: string; short: string; hint: string; approval: Exclude<ApprovalModeChoice, 'off'> }

export const PERMISSIONS: readonly PermissionInfo[] = [
  { id: 'each', name: 'Ask me first', short: 'Ask me', hint: 'Mobius asks before every step', approval: 'manual' },
  { id: 'review', name: 'Show me first', short: 'Show me', hint: 'You see each change, then keep it or not', approval: 'propose' },
  { id: 'apply', name: 'Go ahead', short: 'Go ahead', hint: 'Changes go in; Undo takes them back', approval: 'propose' },
  { id: 'auto', name: 'Auto', short: 'Auto', hint: 'Runs on its own in apps you switched on', approval: 'smart' },
];

const APPLY_KEY = 'mobius.applyChanges';
export function loadApply(): boolean { try { return window.localStorage.getItem(APPLY_KEY) === '1'; } catch { return false; } }
export function saveApply(on: boolean): void {
  try { window.localStorage.setItem(APPLY_KEY, on ? '1' : '0'); } catch { /* Not kept. */ }
  window.dispatchEvent(new Event(APPLY_EVENT));
}
/** The chats Run everything is on for: kept on this computer, and turned on for one chat at a time. */
const RUN_EVERYTHING_KEY = 'mobius.runEverything';
export function runsEverything(conversation: string | undefined): boolean {
  if (!conversation) return false;
  try { return (JSON.parse(window.localStorage.getItem(RUN_EVERYTHING_KEY) ?? '[]') as unknown[]).includes(conversation); } catch { return false; }
}
export function setRunsEverything(conversation: string, on: boolean): void {
  try {
    const list = (JSON.parse(window.localStorage.getItem(RUN_EVERYTHING_KEY) ?? '[]') as unknown[]).filter((c): c is string => typeof c === 'string' && c !== conversation);
    window.localStorage.setItem(RUN_EVERYTHING_KEY, JSON.stringify(on ? [...list, conversation].slice(-100) : list));
  } catch { /* Not kept. */ }
}

/** Sent when Go ahead is turned on or off, so a waiting change block can keep itself. */
export const APPLY_EVENT = 'mobius:apply-changes';

/** The permission a saved approval mode stands for. */
export function permissionOf(approval: ApprovalModeChoice, apply: boolean): PermissionInfo {
  if (approval === 'manual') return PERMISSIONS[0]!;
  if (approval === 'smart' || approval === 'off') return PERMISSIONS[3]!;
  return apply ? PERMISSIONS[2]! : PERMISSIONS[1]!;
}

/** Best fit (Instrument, Control 3): the model picker's default, which sends a short question to the quick model chosen
 * in Settings and everything else to the chat model. Kept on this computer. */
const BEST_FIT_KEY = 'mobius.bestFit';
/** Said when Best fit is turned on or off, so the message box and Settings agree. */
export const BEST_FIT_EVENT = 'mobius:best-fit';
export function loadBestFit(): boolean {
  try { return window.localStorage.getItem(BEST_FIT_KEY) !== '0'; } catch { return true; }
}
export function saveBestFit(on: boolean): void {
  try { window.localStorage.setItem(BEST_FIT_KEY, on ? '1' : '0'); } catch { /* Not kept. */ }
  window.dispatchEvent(new Event(BEST_FIT_EVENT));
}

/** The longest message Best fit still counts as a short question. */
export const BEST_FIT_SHORT = 160;
/** The most attached text, in characters, a short question may bring to the quick model: about a page or two. A note
 * left open comes along with every message, and "what's the capital of Egypt?" is still a short question then. */
export const BEST_FIT_ATTACHED = 6_000;

/** Words that ask for something to be done or changed. Any of them keeps the message on the chat model, also in a
 * question ("can you move my 3 pm?"). Some are nouns too ("what's the plan?"): then the chat model answers a question
 * the quick one could have, which costs a little and gets nothing wrong. */
const DOING = /\b(?:add|arrange|book|build|cancel|change|clean|clear|convert|copy|create|delete|do it|draft|edit|email|export|fill|find and|fix|forward|format|generate|import|insert|install|invite|make|mark|merge|message|move|organi[sz]e|plan|post|prepare|publish|put|remind|remove|rename|replace|reply|reschedule|rewrite|run|save|schedule|send|set|share|sort|start|stop|submit|switch|tidy|translate|turn|undo|update|write)\b/i;
/** How a question starts, in the words of someone asking. Another language has none of these, and goes to the chat model. */
const ASKING = /^(?:(?:hey|hi|ok|okay|so|and|mobius)[\s,]+)*(?:what|when|where|which|who|whose|why|how|is|are|am|was|were|do|does|did|has|have|will|would|should|could|can)(?:['’]s|['’]re)?\b/i;

/**
 * Whether Best fit sends this message to the quick model: a short question of one line, with little attached, that
 * asks for nothing to be done. `attached` is how many characters of text come with it.
 * Its length alone says little: "Rename the 20 photos" is short, and real work.
 * `answeredBy` is what answered the chat's last message (undefined in a new chat). A chat the chat model is in stays
 * with it: another model would have to read the whole chat from its start, and a short "why?" is about what was done.
 */
export function bestFitQuick(text: string, attached: number, mode: ChatMode, answeredBy?: 'quick' | 'chat'): boolean {
  const t = text.trim();
  if ((mode !== 'agent' && mode !== 'ask') || attached > BEST_FIT_ATTACHED || answeredBy === 'chat') return false;
  return t.length <= BEST_FIT_SHORT && !t.includes('\n') && ASKING.test(t) && !DOING.test(t);
}

/** A space (a project) whose rules will hold in a chat about to be begun there: its name and its rule by app. */
export interface SpaceRules { name: string; rules: Partial<Record<string, 'ask' | 'propose' | 'act'>> }
const LEVEL_PERMISSION = { ask: PERMISSIONS[0]!, propose: PERMISSIONS[1]!, act: PERMISSIONS[3]! } as const;
/**
 * What the Permission control says before the first message of a chat that will be a space's thread
 * (docs/design/spaces.md): the space's rule for the app the chat starts in, "from" the space; with no rule for that
 * app, the usual permission with the space named, since its rules for other apps still hold there. `auto` when any
 * app in the space is set to Auto: Mobius will act without asking there. Null when the space has no rules.
 */
export function spacePermission(space: SpaceRules | null | undefined, app: string | undefined, usual: PermissionInfo, nameOf: (app: string) => string): { name: string; short: string; title: string; auto: boolean } | null {
  const set = Object.entries(space?.rules ?? {}).filter((e): e is [string, 'ask' | 'propose' | 'act'] => e[1] === 'ask' || e[1] === 'propose' || e[1] === 'act').sort((a, b) => nameOf(a[0]).localeCompare(nameOf(b[0])));
  if (!space || set.length === 0) return null;
  const level = app ? set.find(([id]) => id === app)?.[1] : undefined;
  const here = level ? LEVEL_PERMISSION[level] : usual;
  const auto = set.some(([, l]) => l === 'act');
  return {
    name: level ? `${here.name} · from ${space.name}` : `${here.name} · ${space.name} rules`,
    short: here.short,
    title: `This thread will be in ${space.name}, and its rules hold: ${set.map(([id, l]) => `${nameOf(id)} ${LEVEL_PERMISSION[l].name}`).join(', ')}. Everything else: ${usual.name}.${auto ? ' Where a rule is Auto, Mobius acts without asking.' : ''}`,
    auto,
  };
}
