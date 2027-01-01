import { useEffect, type RefObject } from 'react';

/**
 * How things on the Desk go from one arrangement to the next: every card moves from where it is to where it belongs on one
 * spring. Asked to go elsewhere on its way, it turns from where it is at the speed it has, so nothing starts again or waits.
 */

/** How firmly the spring pulls (1/s): about half a second to rest, with no bounce. */
const PULL = 16;
const REST_MS = 520;
const STEPS = 26;

/** How far off its place a thing is after `t` seconds, begun `x` off at speed `v`; and how fast it goes then. */
export const springAt = (x: number, v: number, t: number): { x: number; v: number } => {
  const b = v + PULL * x, e = Math.exp(-PULL * t);
  return { x: (x + b * t) * e, v: (b - PULL * (x + b * t)) * e };
};

export const canMove = (): boolean => typeof Element.prototype.animate === 'function' && document.visibilityState !== 'hidden';
export const calm = (): boolean => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

interface Going { run: Animation; x: number; y: number; vx: number; vy: number; at: number }
const going = new WeakMap<Element, Going>();
/** How far a thing is off its place now, and its speed. */
function offNow(el: Element): { x: number; y: number; vx: number; vy: number } {
  const g = going.get(el);
  if (!g || g.run.playState !== 'running') return { x: 0, y: 0, vx: 0, vy: 0 };
  const t = (performance.now() - g.at) / 1000, x = springAt(g.x, g.vx, t), y = springAt(g.y, g.vy, t);
  return { x: x.x, y: y.x, vx: x.v, vy: y.v };
}

/** Moves a thing to its place from `x`, `y` off it, on from the speed it has. */
export function glideFrom(el: HTMLElement, x: number, y: number, more: { over?: boolean } = {}): void {
  const { vx, vy } = offNow(el);
  going.get(el)?.run.cancel();
  const frames = Array.from({ length: STEPS + 1 }, (_, i): Keyframe => {
    const t = (i / STEPS) * (REST_MS / 1000), end = i === STEPS;
    return { transform: end ? 'none' : `translate(${springAt(x, vx, t).x.toFixed(2)}px, ${springAt(y, vy, t).x.toFixed(2)}px)` };
  });
  // On its way from somewhere else it passes over what lies between.
  const run = el.animate(frames, { duration: REST_MS, easing: 'linear' });
  if (more.over) { el.dataset.over = ''; run.onfinish = () => { delete el.dataset.over; }; }
  going.set(el, { run, x, y, vx, vy, at: performance.now() });
}

/** The spring as an easing, for what only changes size. */
export const EASE_SPRING = `linear(${Array.from({ length: 25 }, (_, i) => (i === 24 ? 1 : 1 - springAt(1, 0, (i / 24) * (REST_MS / 1000)).x).toFixed(4)).join(', ')})`;

/** A picture of something that has just gone, for the moment it takes to leave. `at` is its place on the window. */
export function leaveBehind(el: HTMLElement, at: { left: number; top: number; width: number; height: number }, to: { x?: number; y?: number; scale?: number }, inside: HTMLElement, look = ''): void {
  const ghost = document.createElement('div');
  ghost.className = `dk-ghost ${look}`;
  ghost.setAttribute('aria-hidden', 'true');
  ghost.inert = true;
  Object.assign(ghost.style, { left: `${at.left}px`, top: `${at.top}px`, width: `${at.width}px`, height: `${at.height}px` });
  const copy = el.cloneNode(true) as HTMLElement;
  for (const one of [copy, ...copy.querySelectorAll('[id], [data-glide], [data-thing]')]) for (const a of ['id', 'data-glide', 'data-thing']) one.removeAttribute(a);
  ghost.append(copy);
  inside.append(ghost);
  const run = ghost.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: calm() ? 'none' : `translate(${to.x ?? 0}px, ${to.y ?? 0}px) scale(${to.scale ?? 1})` }], { duration: 170, easing: 'cubic-bezier(0.4, 0, 0.6, 1)', fill: 'forwards' });
  run.onfinish = run.oncancel = () => ghost.remove();
}

interface Place { el: HTMLElement; /** What it is in, which takes it along. */ in: string | undefined; left: number; top: number; width: number; height: number; card: number }
/** Where a thing stands in the page's layout, whatever is moving it just now. */
function placeOf(el: HTMLElement): Place {
  let left = 0, top = 0;
  for (let at: HTMLElement | null = el; at; at = at.offsetParent as HTMLElement | null) { left += at.offsetLeft; top += at.offsetTop; }
  return { el, in: el.parentElement?.closest<HTMLElement>('[data-glide]')?.dataset.glide, left, top, width: el.offsetWidth, height: el.offsetHeight, card: el.querySelector<HTMLElement>(':scope > .dk-card')?.offsetWidth ?? 0 };
}

let passed: { key: string; at: number; place?: Place } | null = null;
/** `key` is about to be something else (a card that is kept, a widget taken back): what comes next comes from its place. */
export function passOn(key: string | undefined): void { passed = key ? { key, at: performance.now() } : null; }

/**
 * Everything marked `data-glide` in the page moves by itself whenever the page is arranged anew, whatever caused it. What is
 * new comes up in its place, one a moment after the other, and what has gone leaves. `apart` names what the page shows: with
 * another one, nothing is carried over.
 */
export function useGlide(root: RefObject<HTMLElement | null>, apart: string): void {
  useEffect(() => {
    const page = root.current;
    if (!page || typeof MutationObserver === 'undefined' || typeof ResizeObserver === 'undefined') return undefined;
    const measure = () => new Map([...page.querySelectorAll<HTMLElement>('[data-glide]')].map((el) => [el.dataset.glide!, placeOf(el)] as const));
    let was = measure(), wide = page.offsetWidth;
    const arrange = () => {
      const now = measure(), before = was, corner = placeOf(page);
      was = now;
      // A window made wider or narrower takes everything along at once.
      if (page.offsetWidth !== wide) { wide = page.offsetWidth; return; }
      if (!canMove()) return;
      const still = calm(), handed = passed && performance.now() - passed.at < 1500 ? passed : null;
      for (const [key, old] of before) {
        if (now.has(key)) continue;
        if (handed?.key === key) { handed.place = old; continue; }
        // What is gone with the whole it was in leaves with it.
        if (old.in && !now.has(old.in)) continue;
        const shift = offNow(old.el);
        leaveBehind(old.el, { left: old.left - corner.left + shift.x, top: old.top - corner.top + shift.y, width: old.width, height: old.height }, { scale: 0.96 }, page, key === 'made' ? 'dk-made' : '');
      }
      let fresh = 0;
      for (const [key, at] of now) {
        const old = before.get(key);
        if (old && old.el === at.el) {
          // Only how far it moved inside what it is in: that takes it along the rest of the way.
          const whole = at.in === undefined ? undefined : { was: before.get(at.in), is: now.get(at.in) };
          const x = old.left - at.left - (whole?.was && whole.is ? whole.was.left - whole.is.left : 0), y = old.top - at.top - (whole?.was && whole.is ? whole.was.top - whole.is.top : 0);
          if (still || (Math.abs(x) < 1 && Math.abs(y) < 1)) continue;
          const off = offNow(at.el);
          glideFrom(at.el, x + off.x, y + off.y);
          // Its picture became smaller or larger with it.
          if (old.card && at.card && Math.abs(old.card / at.card - 1) > 0.1) at.el.querySelector(':scope > .dk-card')?.animate([{ transformOrigin: '0 0', transform: `scale(${old.card / at.card})` }, { transformOrigin: '0 0', transform: 'none' }], { duration: REST_MS, easing: EASE_SPRING });
          continue;
        }
        const from = old ?? (handed && handed.key !== key && /^(widget:|made$)/.test(key) ? handed.place ?? before.get(handed.key) : undefined);
        if (from && !still) { glideFrom(at.el, from.left - at.left, from.top - at.top, { over: !old }); continue; }
        if (old) continue;
        at.el.animate(still ? [{ opacity: 0 }, { opacity: 1 }] : [{ opacity: 0, transform: 'translateY(14px) scale(0.97)' }, { opacity: 1, offset: 0.45 }, { opacity: 1, transform: 'none' }], { duration: still ? 150 : REST_MS, easing: still ? 'linear' : EASE_SPRING, delay: Math.min(fresh++, 5) * 28, fill: 'backwards' });
      }
    };
    const seen = new MutationObserver((all) => { if (all.some((m) => !(m.target as HTMLElement).closest?.('.dk-ghost') && ![...m.addedNodes, ...m.removedNodes].some((n) => (n as HTMLElement).classList?.contains('dk-ghost')))) arrange(); });
    seen.observe(page, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['data-size', 'data-wide', 'data-room', 'data-line'] });
    const sized = new ResizeObserver(arrange);
    sized.observe(page);
    return () => { seen.disconnect(); sized.disconnect(); };
  }, [root, apart]);
}

/**
 * The answer over the Desk grows and shrinks with what is in it, a line at a time as the words come: its top edge moves on
 * the spring and the newest line stays in sight.
 */
export function useGrowing(box: RefObject<HTMLElement | null>, on: boolean): void {
  useEffect(() => {
    const el = box.current;
    if (!on || !el || typeof MutationObserver === 'undefined') return undefined;
    let now: { run: Animation; x: number; v: number; at: number } | null = null, tall = 56, holds = 0, first = true;
    const grow = () => {
      const list = el.querySelector<HTMLElement>('.chat-scroll');
      if (!list || !canMove() || calm() || (now && list.scrollHeight === holds)) return;
      const foot = list.scrollHeight - list.clientHeight - list.scrollTop < 48 || now !== null;
      const off = now ? springAt(now.x, now.v, (performance.now() - now.at) / 1000) : { x: 0, v: 0 };
      now?.run.cancel();
      const next = list.offsetHeight, x = tall + off.x - next;
      tall = next;
      now = null;
      if (Math.abs(x) >= 1) {
        const frames = Array.from({ length: STEPS + 1 }, (_, i): Keyframe => ({ height: `${(next + (i === STEPS ? 0 : springAt(x, off.v, (i / STEPS) * (REST_MS / 1000)).x)).toFixed(2)}px`, minHeight: '0px', overflow: 'hidden' }));
        const run = list.animate(frames, { duration: REST_MS, easing: 'linear' });
        now = { run, x, v: off.v, at: performance.now() };
        run.onfinish = () => { if (now?.run === run) now = null; };
        if (foot) list.scrollTop = list.scrollHeight;
      }
      holds = list.scrollHeight;
      // The words come in; what they are on is solid from the start, or the Desk would show through it.
      if (first) for (const words of list.children) words.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 160, easing: 'linear' });
      first = false;
    };
    grow();
    const seen = new MutationObserver(grow);
    seen.observe(el, { subtree: true, childList: true, characterData: true });
    return () => { seen.disconnect(); now?.run.cancel(); };
  }, [box, on]);
}

/** A copy of a thing, a thread's messages still in the panel they get their looks from. */
function pictureOf(el: HTMLElement): HTMLElement {
  const copy = el.cloneNode(true) as HTMLElement, chat = el.closest<HTMLElement>('.chat');
  if (!chat) return copy;
  const panel = chat.cloneNode(false) as HTMLElement;
  panel.append(copy);
  return panel;
}

/** The Desk's field and an answer's message box are one thing in two places: it goes between them, and the apps give way to it. */
let bar: { rect: DOMRect; at: number } | null = null;
export function barLeaving(desk: HTMLElement | null, shape: string): void {
  bar = null;
  if (!desk || !canMove() || (shape !== 'none' && shape !== 'card')) return;
  const rect = desk.querySelector(shape === 'none' ? '.dk-field' : '.dk-thread .composer')?.getBoundingClientRect();
  if (!rect?.width) return;
  bar = { rect, at: performance.now() };
  const gone = desk.querySelector<HTMLElement>(shape === 'none' ? '.dk-apps' : '.dk-thread .chat-scroll'), at = gone?.getBoundingClientRect();
  // Drawn once the new shape is there, so it never stands beside the real one.
  if (gone && at?.width) { const copy = pictureOf(gone), top = gone.scrollTop; queueMicrotask(() => { if (!desk.isConnected) return; leaveBehind(copy, at, shape === 'none' ? { x: 36 } : { y: 28 }, desk, shape === 'none' ? '' : 'dk-thread dk-ghost-answer'); const drawn = desk.querySelector<HTMLElement>('.dk-ghost-answer .chat-scroll'); if (drawn) drawn.scrollTop = top; }); }
}
export function barArrived(desk: HTMLElement | null, shape: string): void {
  const was = bar;
  bar = null;
  if (!was || !desk || !canMove() || calm() || performance.now() - was.at > 1000) return;
  const el = desk.querySelector<HTMLElement>(shape === 'none' ? '.dk-field' : shape === 'card' ? '.dk-thread .composer' : '.none'), to = el?.getBoundingClientRect();
  if (!el || !to?.width) return;
  glideFrom(el, was.rect.left - to.left, was.rect.bottom - to.bottom);
  const more = Math.max(0, to.width - was.rect.width);
  if (more) el.animate([{ clipPath: `inset(-40px ${more}px -40px -40px round 28px)` }, { clipPath: 'inset(-40px -40px -40px -40px round 28px)' }], { duration: REST_MS, easing: EASE_SPRING });
  if (shape === 'none') { const dock = desk.querySelector<HTMLElement>('.dk-apps'); dock?.animate([{ opacity: 0, transform: 'translateX(36px)' }, { opacity: 1, transform: 'none' }], { duration: REST_MS, easing: EASE_SPRING }); }
}
