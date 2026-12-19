import { invoke as tauriInvoke } from '@tauri-apps/api/core';
import { listen as tauriListen } from '@tauri-apps/api/event';

/**
 * How the interface reaches Rust: Tauri's own `invoke` and `listen` in the system web view, or, when Chromium draws
 * Mobius's window (the all-CEF trial, `MOBIUS_UI_ENGINE=cef`), requests to `<origin>/__ipc/<command>` and events that
 * Rust hands in as `window.__mobiusEmit(name, payload)` (crates/mobius-shell/src/ui_ipc.rs). Same shapes either way, so
 * tauri.ts does not know which.
 */

interface CefWindow {
  /** Set by the first script when Chromium draws the window: the key that its calls must carry. */
  __MOBIUS_CEF__?: string;
  __mobiusEmit?: (event: string, payload: unknown, number?: number) => void;
}

export interface InvokeOptions { headers?: Record<string, string> }
export interface EmittedEvent<T> { event: string; id: number; payload: T }
export type UnlistenFn = () => void;

/** Chromium draws this window: the interface was served by Mobius itself, which said so before the page ran. */
export const chromiumDraws = (): boolean => !!(globalThis as unknown as CefWindow).__MOBIUS_CEF__;

const listeners = new Map<string, Set<(event: EmittedEvent<unknown>) => void>>();
const asked = new Map<string, Promise<void>>();

/** Rust's answer to one call, as Tauri gives it: the value, the film's bytes, or a rejection with the error value. */
export async function readReply<T>(reply: Response): Promise<T> {
  const binary = (reply.headers.get('content-type') ?? '').startsWith('application/octet-stream');
  if (reply.ok) return (binary ? await reply.arrayBuffer() : await reply.json()) as T;
  let error: unknown;
  try {
    error = await reply.json();
  } catch {
    error = { kind: 'invalid', message: `Mobius could not answer (${reply.status}).` };
  }
  throw error;
}

async function cefInvoke<T>(command: string, args?: unknown, options?: InvokeOptions): Promise<T> {
  const bytes = args instanceof ArrayBuffer || ArrayBuffer.isView(args);
  const body = bytes ? (args as BodyInit) : JSON.stringify(args ?? {});
  const headers = { 'content-type': bytes ? 'application/octet-stream' : 'application/json', 'mobius-door': (globalThis as unknown as CefWindow).__MOBIUS_CEF__ ?? '', ...(options?.headers ?? {}) };
  const reply = await fetch(`${location.origin}/__ipc/${command}`, { method: 'POST', body, headers });
  await eventsUpTo(Number(reply.headers.get('mobius-events') ?? 0));
  return readReply<T>(reply);
}

/** The number of the last event from Rust, and the answers that wait for a later one. */
let seen = 0;
const waiting = new Set<{ number: number; go: () => void }>();

function saw(number: number): void {
  seen = Math.max(seen, number);
  for (const one of [...waiting]) if (one.number <= seen) { waiting.delete(one); one.go(); }
}

/**
 * Events and answers come by different ways here, so an answer could overtake an event sent before it; the app counts
 * on their order (a new tab is in the list before `open` answers), as Tauri keeps it. An event this page will never get,
 * sent before it was loaded again, holds the answers up once and briefly.
 */
function eventsUpTo(number: number): Promise<void> {
  if (number <= seen) return Promise.resolve();
  return new Promise((resolve) => {
    waiting.add({ number, go: resolve });
    setTimeout(() => saw(number), 500);
  });
}

/** Hands an event from Rust to the page's listeners for it. Installed once, when the first listener is added. */
function install(): void {
  const w = globalThis as unknown as CefWindow;
  if (w.__mobiusEmit) return;
  w.__mobiusEmit = (event, payload, number = 0) => {
    for (const listener of [...(listeners.get(event) ?? [])]) {
      try {
        listener({ event, id: 0, payload });
      } catch (error) {
        console.error(error);
      }
    }
    saw(number);
  };
}

async function cefListen<T>(event: string, handler: (event: EmittedEvent<T>) => void): Promise<UnlistenFn> {
  install();
  let set = listeners.get(event);
  if (!set) {
    set = new Set();
    listeners.set(event, set);
  }
  const listener = handler as (event: EmittedEvent<unknown>) => void;
  set.add(listener);
  // Rust is asked once per name; it keeps sending for the life of the page, and the page drops what no one wants.
  let ready = asked.get(event);
  if (!ready) {
    ready = cefInvoke<void>('listen', { event });
    asked.set(event, ready);
    ready.catch(() => asked.delete(event));
  }
  await ready;
  return () => { set.delete(listener); };
}

export function invoke<T>(command: string, args?: unknown, options?: InvokeOptions): Promise<T> {
  if (chromiumDraws()) return cefInvoke<T>(command, args, options);
  return tauriInvoke<T>(command, args as Parameters<typeof tauriInvoke>[1], options?.headers ? { headers: options.headers } : undefined);
}

export function listen<T>(event: string, handler: (event: EmittedEvent<T>) => void): Promise<UnlistenFn> {
  if (chromiumDraws()) return cefListen(event, handler);
  return tauriListen<T>(event, handler);
}
