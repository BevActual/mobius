/** How a call and an event cross to Rust, and the answers several areas give when there is none. */
import { invoke, listen } from '../transport';
import { type AgentSettings, type BrowserState, type LauncherAnswer, MAIN_BOT_ID, MAIN_BOT_NAME, type WindowState, parseLauncherAnswer } from '@mobius/shared';

interface BridgeFailure { kind: 'not_available' | 'invalid'; message: string }

const isFailure = (value: unknown): value is BridgeFailure =>
  typeof value === 'object' && value !== null && 'kind' in value && 'message' in value;

/** A live document call outside the app: there is none to join. */
export const noLive = (): never => { throw new Error('Live documents need the app.'); };

export async function call<T>(namespace: string, method: string, args: unknown[], preview: () => T): Promise<T> {
  try {
    return (await invoke('bridge', { namespace, method, args })) as T;
  } catch (error) {
    if (isFailure(error) && error.kind === 'not_available') return preview();
    throw error;
  }
}

/** Calls that expect no answer still go in the order they were made (a hide must not overtake the show before it). */
let queue: Promise<unknown> = Promise.resolve();
export function fire(namespace: string, method: string, args: unknown[]): void {
  queue = queue.then(() => invoke('bridge', { namespace, method, args })).catch(() => undefined);
}

/**
 * Listens for an event from Rust. Registering takes a moment, so anything that changed in between would be missed:
 * `catchUp` reads the current value once the listener is in place and passes it on.
 */
export function on<T>(event: string, listener: (payload: T) => void, catchUp?: () => Promise<T>): () => void {
  let live = true;
  let off: (() => void) | null = null;
  void listen<T>(event, (e) => live && listener(e.payload)).then((stop) => {
    if (!live) {
      stop();
      return;
    }
    off = stop;
    if (catchUp) void catchUp().then((value) => live && listener(value)).catch(() => undefined);
  });
  return () => {
    live = false;
    off?.();
  };
}

/**
 * The launcher's window asks the main window what it finds, and the answer comes back as an event with the same
 * number. One listener for all answers, in place before the first question; no answer in two seconds is nothing found.
 */
export const NOTHING: LauncherAnswer = { items: [], commands: [] };
const launcherWaiting = new Map<number, (answer: LauncherAnswer) => void>();
let launcherListening: Promise<unknown> | null = null;
let launcherAsked = 0;
export async function askMainWindow(query: string): Promise<LauncherAnswer> {
  launcherListening ??= listen<{ seq?: unknown }>('mobius:launcher-found', (e) => {
    const seq = typeof e.payload?.seq === 'number' ? e.payload.seq : -1;
    launcherWaiting.get(seq)?.(parseLauncherAnswer(e.payload));
  });
  await launcherListening;
  const seq = ++launcherAsked;
  return new Promise<LauncherAnswer>((resolve) => {
    const finish = (answer: LauncherAnswer) => { window.clearTimeout(timer); launcherWaiting.delete(seq); resolve(answer); };
    const timer = window.setTimeout(() => finish(NOTHING), 2000);
    launcherWaiting.set(seq, finish);
    call('launcher', 'find', [query, seq], () => null).catch(() => finish(NOTHING));
  });
}

const never = () => () => undefined;
export const refused = { ok: false as const, error: 'This is not available in the Tauri preview yet.' };
export const NO_AGENT: AgentSettings = { baseUrl: '', model: '', system: '', configured: false, hasKey: false, maxSteps: 500, keyStorage: 'none', fallbackBaseUrl: '', fallbackModel: '', hasFallbackKey: false };

/** A recording as text the bridge can carry. */
export function toBase64(audio: ArrayBuffer): string {
  const bytes = new Uint8Array(audio);
  let text = '';
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
}
export const NO_WINDOW: WindowState = { maximized: false, fullScreen: false, focused: true, platform: 'linux' };
export const EMPTY_BROWSER: BrowserState = { tabs: [], activeId: null };
export const MAIN = { id: MAIN_BOT_ID, name: MAIN_BOT_NAME, instructions: '', model: '', createdMs: 0 };
