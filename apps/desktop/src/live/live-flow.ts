import { useLayoutEffect, useRef, type RefObject } from 'react';
import { EXIT_MS, FADE_MS } from '../common/basics/motion';

/**
 * How the Live bar goes from one thing to the next (docs/design/mobius-live.md, How it moves): it is one body that
 * changes shape, never one bar replaced by another. The glass stretches or closes to its new size on a soft spring;
 * what stays (the mark, the buttons) glides to its new place; the old words blur away as the new ones come into focus.
 */

const FLOW_MS = 520;
const WORDS_MS = 320;
const EASE = 'cubic-bezier(0.2, 0, 0, 1)';
const EASE_EXIT = 'cubic-bezier(0.4, 0, 1, 1)';

/** A spring that settles without a bounce you would notice (a 1 % overshoot): 0 to 1 over `p` 0..1. */
export function spring(p: number): number {
  if (p <= 0) return 0;
  if (p >= 1) return 1;
  const damping = 0.82;
  const speed = 9.5;
  const wave = speed * Math.sqrt(1 - damping ** 2);
  return 1 - Math.exp(-damping * speed * p) * (Math.cos(wave * p) + ((damping * speed) / wave) * Math.sin(wave * p));
}

/** What keeps its place in the hand from one state to the next, by name. */
const PIECES = '.live-bar-mark, .live-app, .live-bar-icon, .live-bar-word';
const WORDS = '.live-bar-text, .live-ask-text, .live-ask-preview, .live-more';

interface Part { box: DOMRect; copy: HTMLElement }
interface Look { box: DOMRect; pieces: Map<string, Part>; words: Part[] }

const nameOf = (el: Element) => (el.matches('.live-bar-mark') ? 'mark' : el.matches('.live-app') ? `app ${el.getAttribute('data-app')}` : el.matches('[aria-label*="ute Mobius Live"]') ? 'mute' : el.getAttribute('aria-label') ?? el.textContent ?? '');

/** The bar as it is on screen now, also halfway through a change, so a new one starts from there. */
function lookAt(bar: HTMLElement): Look {
  const glass = bar.querySelector('.live-glass') ?? bar;
  const part = (el: HTMLElement): Part => ({ box: el.getBoundingClientRect(), copy: el.cloneNode(true) as HTMLElement });
  const staying = (what: string) => [...bar.querySelectorAll<HTMLElement>(what)].filter((el) => !el.closest('[data-leaving]'));
  const pieces = new Map(staying(PIECES).map((el) => [nameOf(el), part(el)]));
  const words = staying(WORDS).map(part);
  return { box: glass.getBoundingClientRect(), pieces, words };
}

const reduced = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
const unseen = () => document.visibilityState === 'hidden' && !document.documentElement.hasAttribute('data-motion-always');

/** The change a bar is in the middle of, so the next can take over from it. */
const running = new WeakMap<HTMLElement, { frame: number; end: () => void }>();
function settle(bar: HTMLElement): void {
  const now = running.get(bar);
  if (!now) return;
  cancelAnimationFrame(now.frame);
  now.end();
  running.delete(bar);
}

function flow(bar: HTMLElement, was: Look | null): void {
  if (typeof bar.animate !== 'function' || unseen()) return;
  const words = [...bar.querySelectorAll<HTMLElement>(WORDS)];
  if (reduced()) { for (const el of words) el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: FADE_MS, easing: 'linear' }); return; }
  const glass = bar.querySelector<HTMLElement>('.live-glass');
  const box = bar.getBoundingClientRect();
  // In a window of its own the window is the glass, and only what it says moves. First on screen, it opens from the middle.
  const held = !!bar.closest('.live-window, .float-live');
  const from = was?.box ?? new DOMRect(box.left + box.width / 2 - 26, box.bottom - 52, 52, 52);
  // The words wait until there is glass under them when it has far to grow.
  const taller = Math.abs(box.height - from.height) > 40;
  const wait = held ? 40 : box.height - from.height > 40 ? 150 : box.width - from.width > 60 ? 120 : 70;
  // The glass and what glides on it are moved together, frame by frame: as animations of their own, some would run ahead.
  const moves: ((k: number) => void)[] = [];
  // What is on its way out is seen only through the glass, whatever size that is by now.
  const leaving = document.createElement('div');
  const [top, right, bottom, left] = [from.top - box.top, box.right - from.right, box.bottom - from.bottom, from.left - box.left];
  const edges = (k: number) => [top, right, bottom, left].map((n) => `${(n * (1 - k)).toFixed(2)}px`).join(' ');
  if (glass && !held) {
    const round = getComputedStyle(bar).borderTopLeftRadius;
    moves.push((k) => {
      glass.style.inset = k === 1 ? '' : edges(k);
      leaving.style.clipPath = `inset(${edges(k)} round ${round})`;
    });
  }
  const pieces = [...bar.querySelectorAll<HTMLElement>(PIECES)];
  const names = pieces.map(nameOf);
  const way = (name: string) => {
    const before = was?.pieces.get(name)?.box;
    const now = pieces[names.indexOf(name)]?.getBoundingClientRect();
    return before && now ? { x: before.left + before.width / 2 - now.left - now.width / 2, y: before.top + before.height / 2 - now.top - now.height / 2 } : null;
  };
  // Something new in the row comes along with what it sits beside, so the two never cross.
  const beside = { app: way('mark'), icon: way(names.at(-1) ?? '') };
  pieces.forEach((el, i) => {
    const own = way(names[i]!);
    const ride = own ?? (taller ? null : el.matches('.live-app') ? beside.app : el.matches('.live-bar-icon') ? beside.icon : null);
    if (ride && !held && (Math.abs(ride.x) > 0.5 || Math.abs(ride.y) > 0.5)) {
      moves.push((k) => { el.style.transform = k === 1 ? '' : `translate(${(ride.x * (1 - k)).toFixed(2)}px, ${(ride.y * (1 - k)).toFixed(2)}px)`; });
    }
    if (!own) el.animate([{ opacity: 0, scale: '0.8' }, { opacity: 1, scale: '1' }], { duration: WORDS_MS, delay: wait, easing: EASE, fill: 'backwards' });
  });
  if (!was && !held) glass?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: EXIT_MS, easing: EASE });
  const draw = (k: number) => { for (const move of moves) move(k); };
  if (moves.length > 0) {
    draw(0);
    let start: number | null = null;
    const step = (now: number) => {
      start ??= now;
      const p = (now - start) / FLOW_MS;
      draw(spring(p));
      if (p < 1) running.set(bar, { frame: requestAnimationFrame(step), end: () => draw(1) });
      else running.delete(bar);
    };
    running.set(bar, { frame: requestAnimationFrame(step), end: () => draw(1) });
  }
  for (const el of words) el.animate([{ opacity: 0, filter: 'blur(5px)', translate: '0 5px' }, { opacity: 1, filter: 'blur(0px)', translate: '0 0' }], { duration: WORDS_MS, delay: wait, easing: EASE, fill: 'backwards' });
  // The old words, and what is no longer there, where they were and on their way out.
  const gone = was ? [...was.words, ...[...was.pieces].filter(([name]) => !names.includes(name)).map(([, part]) => part)] : [];
  if (gone.length === 0) return;
  leaving.dataset.leaving = '';
  leaving.inert = true;
  leaving.setAttribute('aria-hidden', 'true');
  Object.assign(leaving.style, { position: 'absolute', inset: '0', pointerEvents: 'none' });
  for (const { box: at, copy } of gone) {
    copy.removeAttribute('aria-live');
    Object.assign(copy.style, { position: 'absolute', margin: '0', transform: '', left: `${at.left - box.left}px`, top: `${at.top - box.top}px`, width: `${at.width}px`, height: `${at.height}px`, boxSizing: 'border-box' });
    leaving.append(copy);
  }
  bar.append(leaving);
  const out = leaving.animate([{ opacity: 1, filter: 'blur(0px)' }, { opacity: 0, filter: 'blur(5px)' }], { duration: EXIT_MS, easing: EASE_EXIT, fill: 'forwards' });
  void out.finished.then(() => leaving.remove(), () => leaving.remove());
}

/** Live ends, or the panel opens: a picture of the bar closes into the mark and is gone. */
function leave(bar: HTMLElement): void {
  if (typeof bar.animate !== 'function' || unseen() || bar.closest('.live-window, .float-live')) return;
  const copy = bar.cloneNode(true) as HTMLElement;
  const drawn = bar.querySelector('canvas');
  const to = copy.querySelector('canvas');
  if (drawn && to && drawn.width > 0) { to.width = drawn.width; to.height = drawn.height; to.getContext('2d')?.drawImage(drawn, 0, 0); }
  copy.inert = true;
  copy.setAttribute('aria-hidden', 'true');
  copy.removeAttribute('role');
  copy.removeAttribute('aria-label');
  copy.dataset.gone = '';
  document.body.append(copy);
  const out = copy.animate(reduced() ? [{ opacity: 1 }, { opacity: 0 }] : [{ opacity: 1, scale: '1' }, { opacity: 0, scale: '0.9' }], { duration: EXIT_MS, easing: EASE_EXIT, fill: 'forwards' });
  void out.finished.then(() => copy.remove(), () => copy.remove());
}

/** Moves the bar in `ref` from how it looked to how it looks each time `shows` (what it says and offers) changes. */
export function useFlow(ref: RefObject<HTMLElement | null>, shows: string): void {
  const last = useRef<string | null>(null);
  const was = useRef<Look | null>(null);
  // Before React changes the bar: how it looks now. Only read, and only when it is about to change.
  if (last.current !== null && last.current !== shows && ref.current) was.current = lookAt(ref.current);
  useLayoutEffect(() => {
    const bar = ref.current;
    if (!bar || last.current === shows) return;
    last.current = shows;
    settle(bar);
    for (const old of bar.querySelectorAll('[data-leaving]')) old.remove();
    flow(bar, was.current);
    was.current = null;
  }, [ref, shows]);
  useLayoutEffect(() => {
    const bar = ref.current;
    return () => { if (bar) { settle(bar); leave(bar); } };
  }, [ref]);
}
