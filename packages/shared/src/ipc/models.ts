/** Models: the ones on this computer, providers, gateways and usage. */
import type { Assessment, Hardware, LocalModel, Recommendation } from '../generated';
import type { AccountInfo, AccountStatus, PendingSignIn } from './accounts';
import type { AgentResult } from './agent';
import { isObject, isString } from './checks';
import type { DeviceSoundStatus } from './voice';

/** A file added beside a page; `ref` is the link to it from the page, `image` whether it shows in the page. */
/** An image model Settings can offer: on a gateway with a key. */
export interface ImageModelChoice { gateway: string; gatewayName: string; model: string; label: string; /** About what one picture costs, in US dollars. */ about?: number; /** How many pictures it can work from. */ references?: number }
/** What can be made on this computer: pictures, short shots without sound, or 3D models from pictures. */
export type DeviceMaker = 'pictures' | 'clips' | 'models';
/** A model that makes shots: the lengths (seconds) and shapes it takes, about what a second costs in US dollars without sound and with it, and whether a shot can end on a picture. */
export interface VideoModelChoice { gateway: string; gatewayName: string; model: string; label: string; seconds: number[]; shapes: string[]; silent: number; sound: number; ends: boolean }

/** A model that makes a new look over a film it is given: the longest it takes in seconds, about what a second costs in US dollars, and how many pictures it can be shown to look like. */
export interface VideoFollower { gateway: string; gatewayName: string; model: string; label: string; longest: number; second: number; pictures: number }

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
/** This month's spending, against the limit in Settings, Models, Usage. */
export interface UsageMonth {
  /** `2027-01`. */
  month: string;
  usd: number;
  /** Some prices are not known and were counted as dear ones. */
  guessed: boolean;
  /** Dollars, or 0 for none. */
  limit: number;
  /** It is past the point at which the person wants to be told. */
  near: boolean;
  /** The limit is reached: what is paid for is not asked. */
  used: boolean;
}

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

/** A second model to try when the first cannot answer. */
export interface FallbackRequest { baseUrl: string; model: string; apiKey?: string; clearKey?: boolean }

export type ModelsResult = { ok: true } | { ok: false; error: string };
export type DiscoverResult = { ok: true; results: Recommendation[] } | { ok: false; error: string };

/** A model file on this computer, and what this computer can do with it. */
export interface LocalEntry { model: LocalModel; assessment: Assessment }

export interface RuntimeInfo {
  /** `resting` has freed its memory and loads again when it is asked something; `waking` is that loading. */
  state: 'starting' | 'ready' | 'failed' | 'stopped' | 'resting' | 'waking';
  reason: string | null;
  /** The identifier of the model in the list of local models. */
  modelId: string;
  /** The name the server is asked for. */
  model: string;
  /** The smaller model that answers in its place while the computer has too little memory for it. */
  instead?: string | null;
  /** It runs on the processor: the engine finds no graphics card it can use, or the card was needed for something else. */
  onProcessor?: boolean;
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

export function parseFallback(value: unknown): FallbackRequest | null {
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
/** The context sizes offered for local models. */
export const CONTEXT_SIZES: readonly number[] = [4096, 8192, 16384, 32768, 65536];
/** Left to Mobius: 32,768 tokens where the graphics card has room, 16,384 otherwise. */
export const AUTOMATIC_CONTEXT = 0;
/** A chosen context size: one from the list, undefined for 'Automatic', or null when it is not acceptable. */
export function parseContextSize(value: unknown): number | undefined | null {
  if (value === undefined || value === AUTOMATIC_CONTEXT) return undefined;
  return typeof value === 'number' && CONTEXT_SIZES.includes(value) ? value : null;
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

/** What the bridge does for this area (a part of `MobiusBridge`). */
export interface ModelsBridge {
  models: {
    hardware(): Promise<Hardware | null>;
    local(): Promise<LocalEntry[]>;
    status(): Promise<RuntimeSnapshot>;
    /** Resolves when the search is finished. An empty query asks for what suits this computer. */
    discover(query: string): Promise<DiscoverResult>;
    /** Resolves when the download is finished (or failed, or was cancelled). */
    download(repo: string, file: string): Promise<ModelsResult>;
    cancelDownload(): Promise<void>;
    /**
     * Run a model on this computer, and point the agent at it once it is ready. `context` is one of CONTEXT_SIZES; leave it
     * out, or give AUTOMATIC_CONTEXT, for Mobius to pick. With `standIn`, an online model the chat has stays chosen while
     * Only this computer is on.
     */
    start(id: string, context?: number, standIn?: boolean): Promise<ModelsResult>;
    stop(): Promise<ModelsResult>;
    /** The engine models run on, or null when the core cannot be asked. */
    engine(): Promise<EngineStatus | null>;
    /** Install or update Mobius's own llama.cpp. Resolves when done; progress arrives as `engine` events. */
    installEngine(): Promise<{ ok: true; upToDate: boolean } | { ok: false; error: string }>;
    cancelEngine(): Promise<void>;
    /** Null unless your main model is one run here, running or not. `before` is your own server it took over from, kept under Saved servers. */
    mainHere(): Promise<{ before: { id: string; model: string } | null } | null>;
    /** Whether the model run last time starts again when Mobius opens. */
    autostart(): Promise<{ enabled: boolean; modelId: string | null }>;
    setAutostart(on: boolean): Promise<ModelsResult>;
    onEvent(listener: (event: ModelsEvent) => void): () => void;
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
    /** The model that answers what is said to Live; 'none' for the chat's own. */
    useLive?(id: string, model?: string): Promise<AgentResult>;
    /** The image models on gateways with a key (Settings, AI model, Pictures), and the one chosen (`gateway|model` or ''). */
    imageModels?(): Promise<{ choices: ImageModelChoice[]; chosen: string }>;
    /** Choose the model that makes pictures; 'none' for none. */
    useImages?(id: string, model?: string): Promise<AgentResult>;
    /** The models that make shots for Video, on gateways with a key, and the one used (`gateway|model`; the first until another is chosen). */
    videoModels?(): Promise<{ choices: VideoModelChoice[]; chosen: string; /** The ones that can follow a film (3D's Finish this shot). */ followers?: VideoFollower[] }>;
    useVideo?(id: string, model: string): Promise<AgentResult>;
    /** Making pictures or shots on this computer, free: where its program and models have got to, the download, and taking them off. */
    deviceStatus?(which: DeviceMaker): Promise<DeviceSoundStatus | { ok: false; message: string }>;
    deviceSetup?(which: DeviceMaker): Promise<DeviceSoundStatus | { ok: false; message: string }>;
    deviceCancel?(which: DeviceMaker): Promise<{ ok: boolean; message?: string }>;
    deviceRemove?(which: DeviceMaker): Promise<{ ok: boolean; message?: string }>;
    onDevice?(which: DeviceMaker, listener: (status: DeviceSoundStatus) => void): () => void;
    /**
     * The models that can listen to recordings, on this computer and on gateways with a key (Settings, AI model, Hearing),
     * the one chosen, where another may be named (`own` is the person's own server) and that server's address.
     */
    hearingModels?(): Promise<{ choices: ImageModelChoice[]; chosen: string; services?: { id: string; name: string }[]; url?: string }>;
    /** Choose the model Mobius sends recordings to when it needs to hear how they feel; 'none' sends nothing. `url` goes with `own`. */
    useHearing?(id: string, model?: string, url?: string): Promise<AgentResult>;
    /** Plays the chosen model a few beeps and gives back what it says it heard. */
    tryHearing?(): Promise<{ ok: true; played: string; answer: string } | { ok: false; error: string }>;
    onChanged(listener: () => void): () => void;
  };
  /** Settings, Usage: the tokens model calls used, kept on this computer, summed per day, gateway, model, app and kind. */
  usage?: {
    /** The rows from `from` to `to` (local days, both included). */
    query(range: UsageQuery): Promise<UsageRow[]>;
    /** How far this month has come, and whether its limit is reached. */
    month?(): Promise<UsageMonth | null>;
    /** Forget the whole tally. */
    clear(): Promise<void>;
    /** Save a table the window made as `Exports/Usage <today>.csv` in the workspace; says where, relative to it. */
    exportCsv?(csv: string): Promise<{ ok: true; path: string } | { ok: false; error: string }>;
    /** Called when a model call is counted or the price list changes. */
    onChange(listener: () => void): () => void;
  };
}
