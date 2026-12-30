import type { ContextItem } from '@mobius/shared';
import { nameOf } from './point-at';

/**
 * "This" and "that" (docs/design/mobius-live.md): what the person's pointer rests on while they speak to Mobius Live is
 * what they mean. Over other programs the shell follows the pointer (crates/mobius-center/src/computer_use/computer.rs, `pointing`);
 * here it is followed inside Mobius's own window. Only while they speak, only where it was, and forgotten once sent.
 */

/** Something pointed at: its words, and where it is in the window. */
export interface Meant { text: string; box: { left: number; top: number; width: number; height: number } }
interface Seen { at: number; x: number; y: number }

/** How long the pointer stays to count as pointing rather than passing, how far it may stray, and the most kept: as the shell has them. */
const REST_MS = 260;
const NEAR = 16;
const MOST = 4;
/** How long after they stopped speaking their pointing still counts: their words are being written down. */
const KEPT_MS = 8000;
const MAX_WORDS = 600;

const TIMES = 'week|weekend|month|year|morning|afternoon|evening|quarter|time|summer|winter|spring|fall|autumn|(?:mon|tues|wednes|thurs|fri|satur|sun)day';
/** After "that", what shows it stands for a thing and not for "that he is late". */
const STANDS = 'one|ones|for|to|with|into|in|on|onto|and|or|from|there|over|under|up|down|out|away|instead|again|please|too|now|here';
const THIS = new RegExp(`\\b(?:this|these)\\b(?! (?:${TIMES})\\b)|\\bhere\\b|\\b(?:that|those)\\b(?=\\s*(?:$|[.,!?;]|(?:${STANDS})\\b))`, 'i');

/** Whether what was said points at something: "add this", "swap that for this one", but not "this week" or "tell her that I'm late". */
export const saysThis = (said: string): boolean => THIS.test(said.replace(/\s+/g, ' ').trim());

/** The places the pointer stayed at, in order, the last few of them. `until` is when they stopped speaking. */
export function restsOf(seen: readonly Seen[], until: number): Seen[] {
  const out: Seen[] = [];
  const near = (a: Seen, b: Seen) => Math.abs(a.x - b.x) <= NEAR && Math.abs(a.y - b.y) <= NEAR;
  let from = 0;
  for (let i = 0; i < seen.length; i++) {
    if (!near(seen[from]!, seen[i]!)) from = i;
    const next = seen[i + 1];
    if (next && near(seen[from]!, next)) continue;
    // A still pointer moves no more, so its rest lasts until the next move, or the end.
    if ((next?.at ?? until) - seen[from]!.at >= REST_MS && !(out.length > 0 && near(out[out.length - 1]!, seen[i]!))) out.push(seen[i]!);
  }
  return out.slice(-MOST);
}

let where: { x: number; y: number } | null = null;
let seen: Seen[] = [];
let speaking = false;
let ended = 0;

if (typeof window !== 'undefined') {
  window.addEventListener('pointermove', (e) => {
    where = { x: e.clientX, y: e.clientY };
    if (speaking) seen.push({ at: performance.now(), ...where });
  }, { capture: true, passive: true });
  document.documentElement.addEventListener('pointerleave', () => { where = null; });
}

/** The person speaks: their pointer is followed, here and over other programs, until the answer is called. */
export function followPointer(): () => void {
  speaking = true;
  seen = where ? [{ at: performance.now(), ...where }] : [];
  void window.mobius.computer?.pointing?.(true)?.catch(() => undefined);
  return () => {
    speaking = false;
    ended = performance.now();
    void window.mobius.computer?.pointing?.(false)?.catch(() => undefined);
  };
}

/** Mobius's own panel and bar are where they talk, not what they talk about. */
const NOT_MEANT = '.live-bar, .live-mark, .dock.right, .meant-ring, .point-ring';
const words = (el: Element) => (el instanceof HTMLElement ? el.innerText ?? el.textContent ?? '' : el.textContent ?? '').replace(/[ \t]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim();
const isPassword = (el: Element) => el instanceof HTMLInputElement && el.type === 'password';

const ROW = 'tr, li, article, [role="row"], [role="option"], [role="listitem"], [role="treeitem"], [data-point]';
const PRESSED = 'button, a[href], input, textarea, select, [role="gridcell"], [role="tab"]';

/** What an element is, with what it belongs to when that is a small part of the window: a row, a card, an event. */
export function meantBy(el: Element | null, view: { width: number; height: number }): Meant | null {
  if (!el || isPassword(el) || el.closest(NOT_MEANT)) return null;
  const small = (at: Element) => { const { width, height } = at.getBoundingClientRect(); return width * height * 4 <= view.width * view.height; };
  // The whole row it is in (an email, a task, a file), else the nearest thing that says two things (a picture's name
  // and its price) or is pressed or filled, else the largest small thing round it that says anything.
  let best = el.closest(ROW);
  if (best && !(small(best) && words(best))) best = null;
  for (let at: Element | null = best ? null : el; at && at !== document.body && small(at); at = at.parentElement) {
    if (!(words(at) || nameOf(at))) continue;
    best = at;
    if (at.matches(PRESSED) || words(at).includes('\n')) break;
  }
  if (!best) return null;
  const { left, top, width, height } = best.getBoundingClientRect();
  // What exactly they were on in it: one cell, one button, what a field holds.
  const on = el.closest(PRESSED);
  const field = on instanceof HTMLInputElement || on instanceof HTMLTextAreaElement || on instanceof HTMLSelectElement ? on.value : '';
  const whole = words(best) || nameOf(best);
  const part = on && on !== best && best.contains(on) ? field || words(on) || nameOf(on) : field;
  const said = (part && part !== whole ? `${whole}\n(on "${part.slice(0, 100)}" in it)` : whole).slice(0, MAX_WORDS);
  return said ? { text: said, box: { left, top, width, height } } : null;
}

const listeners = new Set<(things: readonly Meant[]) => void>();
/** Told what was just meant, to ring it (PointRing.tsx). */
export function onMeant(listener: (things: readonly Meant[]) => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** What they pointed at inside Mobius while they last spoke, as an attachment for the message, and it is ringed; null when it was nothing. */
export function takePointed(): ContextItem | null {
  const fresh = speaking || performance.now() - ended < KEPT_MS;
  const path = seen;
  seen = [];
  if (!fresh || !where || path.length === 0) return null;
  const view = { width: window.innerWidth, height: window.innerHeight };
  const things: Meant[] = [];
  for (const { x, y } of restsOf(path, speaking ? performance.now() : ended)) {
    const thing = meantBy(document.elementFromPoint(x, y), view);
    if (thing && things[things.length - 1]?.text !== thing.text) things.push(thing);
  }
  if (things.length === 0) return null;
  for (const listener of listeners) listener(things);
  const told = things.map((t, i) => `${things.length > 1 ? `${i + 1}. ` : ''}${t.text}`).join('\n\n');
  return { kind: 'note', title: 'What they pointed at', source: 'Mobius Live', text: `While they spoke, the person's pointer rested on ${things.length > 1 ? 'these, in this order' : 'this'}, in Mobius. "This", "that" and "here" most likely mean ${things.length > 1 ? 'them, in the order they were said' : 'it'}; if it could mean something else, ask.\n\n${told}` };
}
