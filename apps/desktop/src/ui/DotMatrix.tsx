import { useEffect, useRef } from 'react';
import { BAND, type TrefoilDot, type TrefoilMode } from './trefoil';
import { fluidColor, fluidDots, fluidRests, fluidStart, fluidStep, type FluidState } from './trefoilFluid';
import { drawFluidBand, inkAt, lightnessOf, pageBehind, rgbOf, ribbonLayout, type Rgb, type RibbonLayout } from './trefoilDraw';
import { CHARACTER_SIZE, bodyOf, colourOf, dotLevel, faceDots, showsFace, type CharacterColour, type CharacterState, type MatrixMode } from './dotPatterns';

/*
 * The dot matrix and agent characters (docs/design/instrument.md, "Personality"). Both draw on a canvas each frame
 * while they move, and draw one still frame when the system asks for reduced motion or `at` fixes the time.
 */

const reduced = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;

/** How long one picture stays while something moves: 30 a second. The light moves less than a dot's width in that time, and the screen's full rate would keep a processor core busy for nothing you can see. */
const FRAME_MS = 1000 / 30;

/**
 * Runs `draw(t)` while something moves, from mount, or once at `at` (or a still moment under reduced motion). `draw`
 * says `true` when nothing will move any more; then nothing is drawn until the returned function is called, or the
 * canvas's size or the appearance changes.
 */
function useFrames(canvas: React.RefObject<HTMLCanvasElement | null>, draw: (ctx: CanvasRenderingContext2D, t: number, el: HTMLCanvasElement) => boolean | void, at: number | undefined, deps: unknown[]): () => void {
  const wake = useRef<(() => void) | null>(null);
  useEffect(() => {
    const el = canvas.current;
    const ctx = el?.getContext('2d');
    if (!el || !ctx) return;
    const scale = window.devicePixelRatio || 1;
    const fit = () => {
      const w = Math.round(el.clientWidth * scale);
      const h = Math.round(el.clientHeight * scale);
      if (el.width !== w || el.height !== h) { el.width = w; el.height = h; }
      ctx.setTransform(scale, 0, 0, scale, 0, 0);
    };
    if (at !== undefined || reduced()) {
      fit();
      draw(ctx, at ?? 1.2, el);
      return;
    }
    let frame = 0;
    let timer = 0;
    const start = performance.now();
    const next = () => { timer = 0; frame = requestAnimationFrame(tick); };
    const tick = (now: number) => {
      frame = 0;
      fit();
      // The wait is a little short of a picture's time, so the screen's own beat after it is the right one.
      if (!draw(ctx, (now - start) / 1000, el)) timer = window.setTimeout(next, FRAME_MS - 8);
    };
    const again = () => { if (!frame && !timer) next(); };
    wake.current = again;
    next();
    const sized = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(again);
    sized?.observe(el);
    const looks = onAppearance(again);
    return () => { wake.current = null; cancelAnimationFrame(frame); window.clearTimeout(timer); sized?.disconnect(); looks(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [at, ...deps]);
  return () => wake.current?.();
}

/** Calls `changed` when the theme does, at once and again when its colors have finished changing. */
function onAppearance(changed: () => void): () => void {
  let late = 0;
  const now = () => { changed(); window.clearTimeout(late); late = window.setTimeout(changed, 600); };
  const root = new MutationObserver(now);
  root.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'data-tint', 'class', 'style'] });
  const system = window.matchMedia?.('(prefers-color-scheme: dark)');
  system?.addEventListener?.('change', now);
  return () => { root.disconnect(); window.clearTimeout(late); system?.removeEventListener?.('change', now); };
}

function dot(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, alpha: number) {
  ctx.globalAlpha = alpha;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
}

export interface DotMatrixProps {
  /** What the work is; each kind has its own movement. */
  mode: MatrixMode;
  /** 0 to 1: how far through its plan. When given, the bottom row fills with it. */
  progress?: number;
  cols?: number;
  rows?: number;
  /** A fixed moment in seconds, for pictures and tests. Leave it out to animate. */
  at?: number;
  className?: string;
}

/** Mobius's working matrix: 24 × 6 Mobius's colour dots that move with what Mobius is doing. */
export function DotMatrix({ mode, progress, cols = 24, rows = 6, at, className }: DotMatrixProps) {
  const ref = useRef<HTMLCanvasElement>(null);
  useFrames(ref, (ctx, t, el) => {
    const w = el.clientWidth;
    const h = el.clientHeight;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = getComputedStyle(el).color;
    const step = Math.min(w / cols, h / rows);
    const r = step * 0.28;
    const body = progress === undefined ? rows : rows - 1;
    for (let y = 0; y < rows; y += 1) {
      for (let x = 0; x < cols; x += 1) {
        const level = y < body ? dotLevel(mode, x, y, t, cols, body) : x < Math.round(progress! * cols) ? 0.9 : 0.14;
        dot(ctx, x * step + step / 2, y * step + step / 2, r, Math.max(0.06, level));
      }
    }
    ctx.globalAlpha = 1;
  }, at, [mode, progress, cols, rows]);
  return <canvas ref={ref} className={className ? `ui-dot-matrix ${className}` : 'ui-dot-matrix'} data-mode={mode} aria-hidden="true" style={{ aspectRatio: `${cols} / ${rows}` }} />;
}

export interface DotCharacterProps {
  /** The agent's name: its body shape and colour come from it, so they never change. */
  name: string;
  /** At rest it shows a face; while it works, its body becomes the matrix for that work. */
  state: CharacterState;
  /** One of the content colours; from the name when left out. */
  colour?: CharacterColour;
  size?: 'small' | 'medium' | 'large';
  at?: number;
  className?: string;
}

/**
 * An agent as a small dot character. Faces show only while it is still (idle, waiting for you, done, failed,
 * paused), so "busy" and "needs you" never look alike. Mobius itself never gets a face.
 */
export function DotCharacter({ name, state, colour, size = 'medium', at, className }: DotCharacterProps) {
  const ref = useRef<HTMLCanvasElement>(null);
  const body = bodyOf(name);
  const tone = colour ?? colourOf(name);
  useFrames(ref, (ctx, t, el) => {
    const w = el.clientWidth;
    const n = CHARACTER_SIZE;
    const step = w / n;
    // At row size the dots nearly touch, so the shape reads as one silhouette rather than a faint grid.
    const r = step * (size === 'small' ? 0.5 : 0.36);
    const styles = getComputedStyle(el);
    const fill = styles.color;
    const ink = styles.getPropertyValue('--ink').trim() || fill;
    const face = showsFace(state) ? new Set(faceDots(state, t).map(([x, y]) => `${x},${y}`)) : null;
    const lit = (state === 'idle' || state === 'paused' ? 0.55 : 0.75) + (size === 'small' ? 0.2 : 0);
    ctx.clearRect(0, 0, w, w);
    for (let y = 0; y < n; y += 1) {
      for (let x = 0; x < n; x += 1) {
        const on = body[y]![x] === '1';
        if (face?.has(`${x},${y}`)) { ctx.fillStyle = ink; dot(ctx, x * step + step / 2, y * step + step / 2, r, 1); continue; }
        ctx.fillStyle = fill;
        const level = !on ? 0.06 : face ? lit : Math.max(0.28, dotLevel(state as MatrixMode, x, y, t, n, n));
        dot(ctx, x * step + step / 2, y * step + step / 2, r, level);
      }
    }
    ctx.globalAlpha = 1;
  }, at, [name, state, body, size]);
  return (
    <span className={className ? `ui-dot-character ${className}` : 'ui-dot-character'} data-size={size} data-state={state} style={{ '--character': `var(--c-${tone})` } as React.CSSProperties} aria-hidden="true">
      <canvas ref={ref} />
    </span>
  );
}

export interface LivingTrefoilProps {
  /** What the work is, as for the matrix; 'rest' is the knot in plain ink, still. */
  mode: TrefoilMode;
  /** While listening: how loud the voice is now, 0 to 1. */
  voice?: number;
  at?: number;
  className?: string;
}

/**
 * The living mark (ui/trefoilFluid.ts): Mobius's own knot as one soft band that shows what Mobius is doing. It is
 * always exactly the logo: its shape never moves. While Mobius listens or works it has Mobius's colors and only the light
 * in it moves. Every change flows into the next. Reduce Motion: one still frame.
 */
export function LivingTrefoil({ mode, voice, at, className }: LivingTrefoilProps) {
  const now = useRef({ mode, voice: voice ?? 0 });
  now.current = { mode, voice: voice ?? 0 };
  const ref = useRef<HTMLCanvasElement>(null);
  const body = useRef<{ s: FluidState; t: number } | null>(null);
  // Where the band lies depends only on the size, and the colors round it change seldom: neither is worked out for every picture.
  const lies = useRef<{ w: number; h: number; layout: RibbonLayout } | null>(null);
  const seen = useRef<{ t: number; page: Rgb; ink: Rgb; dark: boolean } | null>(null);
  // With Reduce Motion or a fixed time there is one frame, so it is drawn again when the mode changes.
  const still = at !== undefined || reduced();
  const wake = useFrames(ref, (ctx, t, el) => {
    const { mode: doing, voice: loud } = now.current;
    if (still || !body.current) body.current = { s: fluidStart(doing), t };
    else body.current = { s: fluidStep(body.current.s, doing, loud, t - body.current.t), t };
    const s = body.current.s;
    const rests = fluidRests(s, loud);
    const w = el.clientWidth;
    const h = el.clientHeight;
    if (!seen.current || rests || still || Math.abs(t - seen.current.t) > 0.25) {
      const page = pageBehind(el);
      const [r, g, b] = rgbOf(getComputedStyle(el).color) ?? [0, 0, 0, 1];
      seen.current = { t, page, ink: [r, g, b], dark: lightnessOf(page) < 0.5 };
    }
    const { page, ink, dark } = seen.current;
    const half = Math.min(w, h) / 2;
    const box = { cx: w / 2, cy: h / 2, scale: half * 0.8, band: half * 0.8 * BAND };
    const dots = fluidDots(s);
    if (lies.current?.w !== w || lies.current.h !== h) lies.current = { w, h, layout: ribbonLayout(dots, box) };
    ctx.clearRect(0, 0, w, h);
    const colorOf = (d: TrefoilDot) => {
      const flat = inkAt(ink, page, d.level);
      if (s.color < 0.01) return flat;
      const lit = fluidColor(d.u, d.level, dark);
      return s.color > 0.99 ? lit : `color-mix(in oklab, ${lit} ${(s.color * 100).toFixed(1)}%, ${flat})`;
    };
    drawFluidBand(ctx, dots, box, colorOf, { gloss: s.color, glow: s.color * (dark ? 0.5 : 0.34) * (0.6 + 0.6 * s.voice) }, lies.current.layout);
    return rests;
  }, at, still ? [mode] : []);
  // At rest nothing is drawn until what it shows changes, or what is round it does.
  useEffect(() => { wake(); });
  return <canvas ref={ref} className={className ? `ui-trefoil ${className}` : 'ui-trefoil'} data-mode={mode} aria-hidden="true" />;
}
