import { useSyncExternalStore } from 'react';

/**
 * Mobius Live (docs/design/mobius-live.md): talking with Mobius while it works. The composer that listens and the
 * panel that speaks write here; the Live bar over the app reads it. A small store of its own, so the voice level
 * (twenty times a second) redraws only the bar, not the conversation.
 */
export interface LiveState {
  /** Listening for you, or hearing you speak now, or muted (on but hearing nothing); off when Live is not on. */
  status: 'off' | 'listening' | 'hearing' | 'muted';
  /** How loud your voice is now, 0 to 1. */
  level: number;
  /** The last thing you said, as it was heard. */
  heard: string;
  /** What Mobius is saying now, the sentence last handed to the voice. */
  saying: string;
}

const OFF: LiveState = { status: 'off', level: 0, heard: '', saying: '' };
let now: LiveState = OFF;
const listeners = new Set<() => void>();
let ender: (() => void) | null = null;

export const liveNow = (): LiveState => now;

export function setLive(change: Partial<LiveState>): void {
  const next = { ...now, ...change };
  if (next.status === 'off') { next.level = 0; next.heard = ''; next.saying = ''; }
  if (next.status === now.status && next.level === now.level && next.heard === now.heard && next.saying === now.saying) return;
  now = next;
  for (const listener of listeners) listener();
}

export function subscribeLive(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export const useLive = (): LiveState => useSyncExternalStore(subscribeLive, liveNow, liveNow);
const statusNow = () => now.status;
/** Only whether Live is on and how: for what must not redraw with the voice level. */
export const useLiveStatus = (): LiveState['status'] => useSyncExternalStore(subscribeLive, statusNow, statusNow);

/** The composer that is listening says how to stop it, so the bar's End can. */
export function setLiveEnder(end: (() => void) | null): void { ender = end; }
export function endLive(): void { ender?.(); }

let muter: ((muted: boolean) => void) | null = null;
/** The composer that is listening says how to mute it, so the bar's Mute can. */
export function setLiveMuter(mute: ((muted: boolean) => void) | null): void { muter = mute; }
/** Mutes Live, or unmutes it: it stays on, hearing nothing, until unmuted. */
export function toggleLiveMute(): void { muter?.(now.status !== 'muted'); }

let watchEnder: (() => void) | null = null;
/** The composer that is listening says how to finish watching a job, so the bar's Done can. */
export function setWatchEnder(end: (() => void) | null): void { watchEnder = end; }
export function endWatching(): void { watchEnder?.(); }

/** One line of what was said, short enough for the bar: the last words, from a word boundary. */
export function lastWords(text: string, max = 90): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  if (flat.length <= max) return flat;
  const cut = flat.slice(flat.length - max);
  const space = cut.indexOf(' ');
  return `…${space > 0 && space < 20 ? cut.slice(space + 1) : cut}`;
}

/** The read every Live message starts with: the program the person is in, with its controls (docs/design/instant.md). */
export const LIVE_FRONT_READ = { tool: 'computer.front', arguments: {} } as const;
/** The same when they said "this" or "that": what they pointed at gets a ring on the screen, so they see what was taken. */
const LIVE_FRONT_POINTED = { tool: 'computer.front', arguments: { ring: true } } as const;

/**
 * The reads a message starts with. While Live is on, the program in front comes first, so the model's first step can be
 * the action itself instead of finding the window (two or three model calls, 4 to 6 seconds, on the PC). The core skips
 * it when computer use is off or Mobius itself is in front. At most six reads, as the core takes.
 */
export function withLiveReads<T extends { tool: string; arguments: Record<string, unknown> }>(reads: readonly T[], live: boolean, pointed = false): readonly (T | typeof LIVE_FRONT_READ | typeof LIVE_FRONT_POINTED)[] {
  if (!live || reads.some((r) => r.tool === LIVE_FRONT_READ.tool)) return reads;
  return [pointed ? LIVE_FRONT_POINTED : LIVE_FRONT_READ, ...reads].slice(0, 6);
}
