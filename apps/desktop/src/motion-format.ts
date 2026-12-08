/**
 * A Motion composition (docs/design/motion.md): layers on a stage whose properties change over time, as keyframes
 * with eases. One JSON file in `workspace/motion/<folder>/<name>.json`; lengths in stage pixels, times in seconds.
 */

export type LayerKind = 'rect' | 'ellipse' | 'text' | 'picture';
export type Ease = 'linear' | 'in' | 'out' | 'inout' | 'hold';
export interface Key<T> { t: number; v: T; ease?: Ease }
export type Prop<T> = T | Key<T>[];
export type NumProp = 'x' | 'y' | 'w' | 'h' | 'scale' | 'rotation' | 'opacity';
export type PropName = NumProp | 'fill';
export interface Props { x: Prop<number>; y: Prop<number>; w: Prop<number>; h: Prop<number>; scale: Prop<number>; rotation: Prop<number>; opacity: Prop<number>; fill: Prop<string> }

export interface Layer {
  id: string;
  kind: LayerKind;
  name: string;
  /** When it shows, in seconds. */
  in: number;
  out: number;
  /** Text layers: the words, their size in pixels and font. */
  text?: string;
  size?: number;
  font?: 'sans' | 'serif' | 'mono';
  bold?: boolean;
  /** Rectangles: the corners' radius. */
  radius?: number;
  /** Pictures: a link into the composition's files folder. */
  src?: string;
  props: Props;
}
export interface Stage { w: number; h: number; fps: number; duration: number; background: string }
export interface Composition { version: 1; stage: Stage; layers: Layer[] }

export const MAX_LAYERS = 200;
export const MAX_KEYS = 500;
export const NUM_PROPS: readonly NumProp[] = ['x', 'y', 'w', 'h', 'scale', 'rotation', 'opacity'];
export const PROP_NAMES: Record<PropName, string> = { x: 'X', y: 'Y', w: 'Width', h: 'Height', scale: 'Scale', rotation: 'Rotation', opacity: 'Opacity', fill: 'Colour' };
export const EASES: readonly Ease[] = ['linear', 'in', 'out', 'inout', 'hold'];
export const EASE_NAMES: Record<Ease, string> = { linear: 'Steady', in: 'Ease in', out: 'Ease out', inout: 'Ease in and out', hold: 'Hold' };
export const SIZES = [
  { id: 'hd', label: '16:9', w: 1920, h: 1080 },
  { id: 'square', label: 'Square', w: 1080, h: 1080 },
  { id: 'tall', label: '9:16', w: 1080, h: 1920 },
  { id: 'small', label: '720p', w: 1280, h: 720 },
] as const;

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const r3 = (v: number) => Math.round(v * 1000) / 1000;
const colour = (v: unknown): string | undefined => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : undefined);
const RANGES: Record<NumProp, [number, number]> = { x: [-20000, 20000], y: [-20000, 20000], w: [1, 20000], h: [1, 20000], scale: [0, 50], rotation: [-36000, 36000], opacity: [0, 1] };

export const defaultStage = (): Stage => ({ w: 1920, h: 1080, fps: 30, duration: 4, background: '#101418' });

function readProp<T>(v: unknown, read: (x: unknown) => T | undefined, fallback: T, duration: number): Prop<T> {
  if (Array.isArray(v)) {
    const keys: Key<T>[] = [];
    for (const k of v.slice(0, MAX_KEYS)) {
      if (!k || typeof k !== 'object') continue;
      const o = k as Record<string, unknown>;
      const val = read(o.v);
      if (!finite(o.t) || val === undefined) continue;
      const key: Key<T> = { t: r3(clamp(o.t, 0, duration)), v: val };
      if (EASES.includes(o.ease as Ease) && o.ease !== 'linear') key.ease = o.ease as Ease;
      keys.push(key);
    }
    keys.sort((a, b) => a.t - b.t);
    const one = keys.filter((k, i) => i === 0 || k.t !== keys[i - 1]!.t);
    if (one.length) return one;
  }
  return read(v) ?? fallback;
}
const num = (name: NumProp) => (v: unknown) => (finite(v) ? r3(clamp(v, ...RANGES[name])) : undefined);

function readLayer(v: unknown, stage: Stage): Layer | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  const kind = (['rect', 'ellipse', 'text', 'picture'] as const).find((k) => k === o.kind);
  if (!kind || typeof o.id !== 'string' || !o.id) return null;
  const p = (o.props && typeof o.props === 'object' ? o.props : {}) as Record<string, unknown>;
  const d = stage.duration;
  const start = finite(o.in) ? r3(clamp(o.in, 0, d)) : 0;
  const layer: Layer = {
    id: o.id.slice(0, 40), kind, name: typeof o.name === 'string' && o.name ? o.name.slice(0, 80) : kindName(kind),
    in: start, out: finite(o.out) ? r3(clamp(o.out, start, d)) : d,
    props: {
      x: readProp(p.x, num('x'), stage.w / 2, d), y: readProp(p.y, num('y'), stage.h / 2, d),
      w: readProp(p.w, num('w'), 400, d), h: readProp(p.h, num('h'), 240, d),
      scale: readProp(p.scale, num('scale'), 1, d), rotation: readProp(p.rotation, num('rotation'), 0, d),
      opacity: readProp(p.opacity, num('opacity'), 1, d), fill: readProp(p.fill, colour, kind === 'text' ? '#ffffff' : '#7c5cff', d),
    },
  };
  if (kind === 'text') {
    layer.text = typeof o.text === 'string' ? o.text.slice(0, 2000) : 'Text';
    layer.size = finite(o.size) ? Math.round(clamp(o.size, 4, 1000)) : 96;
    if (o.font === 'serif' || o.font === 'mono') layer.font = o.font;
    if (o.bold === true) layer.bold = true;
  }
  if (kind === 'rect' && finite(o.radius) && o.radius > 0) layer.radius = Math.round(clamp(o.radius, 0, 10000));
  if (kind === 'picture' && typeof o.src === 'string' && o.src) layer.src = o.src.slice(0, 500);
  return layer;
}

export const kindName = (kind: LayerKind) => ({ rect: 'Rectangle', ellipse: 'Ellipse', text: 'Text', picture: 'Picture' })[kind];

/** A composition read from its file: anything unknown or out of range made safe, or why it could not be read. */
export function parseComposition(text: string): { comp: Composition } | { problem: string } {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { return { problem: 'This animation is not valid JSON.' }; }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { problem: 'This animation is not an animation.' };
  const o = raw as Record<string, unknown>;
  const s = (o.stage && typeof o.stage === 'object' ? o.stage : {}) as Record<string, unknown>;
  const d = defaultStage();
  const stage: Stage = {
    w: finite(s.w) ? Math.round(clamp(s.w, 16, 8192)) : d.w,
    h: finite(s.h) ? Math.round(clamp(s.h, 16, 8192)) : d.h,
    fps: finite(s.fps) ? Math.round(clamp(s.fps, 1, 120)) : d.fps,
    duration: finite(s.duration) ? r3(clamp(s.duration, 0.1, 600)) : d.duration,
    background: colour(s.background) ?? d.background,
  };
  const seen = new Set<string>();
  const layers = (Array.isArray(o.layers) ? o.layers.slice(0, MAX_LAYERS) : []).map((x) => readLayer(x, stage)).filter((x): x is Layer => !!x && !seen.has(x.id) && !!seen.add(x.id));
  return { comp: { version: 1, stage, layers } };
}

const LAYER_KEYS: (keyof Layer)[] = ['id', 'kind', 'name', 'in', 'out', 'text', 'size', 'font', 'bold', 'radius', 'src', 'props'];
const PROP_KEYS = ['x', 'y', 'w', 'h', 'scale', 'rotation', 'opacity', 'fill', 't', 'v', 'ease'];

/** The file as written: each layer on a line of its own, so a change shows as the line it touched. */
export function writeComposition(comp: Composition): string {
  const layers = comp.layers.map((l) => `    ${JSON.stringify(l, [...LAYER_KEYS, ...PROP_KEYS] as string[])}`).join(',\n');
  return `{\n  "version": 1,\n  "stage": ${JSON.stringify(comp.stage)},\n  "layers": [${comp.layers.length ? `\n${layers}\n  ` : ''}]\n}\n`;
}

// Eases as CSS's cubic-bezier curves, solved for the time.
export const CURVES: Record<Exclude<Ease, 'linear' | 'hold'>, [number, number, number, number]> = { in: [0.42, 0, 1, 1], out: [0, 0, 0.58, 1], inout: [0.42, 0, 0.58, 1] };
function bezier(x1: number, y1: number, x2: number, y2: number, x: number): number {
  const at = (a: number, b: number, u: number) => 3 * a * u * (1 - u) ** 2 + 3 * b * u * u * (1 - u) + u ** 3;
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 30; i += 1) {
    const mid = (lo + hi) / 2;
    if (at(x1, x2, mid) < x) lo = mid; else hi = mid;
  }
  return at(y1, y2, (lo + hi) / 2);
}
/** How far along (0 to 1) a move eased by `ease` is at `u` (0 to 1) of its time. */
export function eased(ease: Ease | undefined, u: number): number {
  const x = clamp(u, 0, 1);
  if (!ease || ease === 'linear') return x;
  if (ease === 'hold') return x >= 1 ? 1 : 0;
  return bezier(...CURVES[ease], x);
}

const mixColour = (a: string, b: string, u: number) => {
  const pa = [1, 3, 5].map((i) => parseInt(a.slice(i, i + 2), 16));
  const pb = [1, 3, 5].map((i) => parseInt(b.slice(i, i + 2), 16));
  return `#${pa.map((v, i) => Math.round(v + (pb[i]! - v) * u).toString(16).padStart(2, '0')).join('')}`;
};

export const isAnimated = <T>(p: Prop<T>): p is Key<T>[] => Array.isArray(p);

/** A property's value at time `t`: between two keys by the first one's ease, before the first and after the last held. */
export function valueAt<T extends number | string>(p: Prop<T>, t: number): T {
  if (!isAnimated(p)) return p;
  if (!p.length) return undefined as unknown as T;
  if (t <= p[0]!.t) return p[0]!.v;
  const last = p[p.length - 1]!;
  if (t >= last.t) return last.v;
  let i = 0;
  while (p[i + 1] && p[i + 1]!.t <= t) i += 1;
  const a = p[i]!;
  const b = p[i + 1]!;
  const u = eased(a.ease, (t - a.t) / (b.t - a.t));
  if (typeof a.v === 'number' && typeof b.v === 'number') return r3(a.v + (b.v - a.v) * u) as T;
  return (typeof a.v === 'string' && typeof b.v === 'string' ? mixColour(a.v, b.v, u) : a.v) as T;
}

export interface Drawn { layer: Layer; x: number; y: number; w: number; h: number; scale: number; rotation: number; opacity: number; fill: string }

/** Every layer showing at `t`, back to front, with its properties at that time. */
export function frameAt(comp: Composition, t: number): Drawn[] {
  return comp.layers.filter((l) => t >= l.in && t <= l.out).map((layer) => {
    const p = layer.props;
    return { layer, x: valueAt(p.x, t), y: valueAt(p.y, t), w: valueAt(p.w, t), h: valueAt(p.h, t), scale: valueAt(p.scale, t), rotation: valueAt(p.rotation, t), opacity: valueAt(p.opacity, t), fill: valueAt(p.fill, t) };
  });
}

/** Time snapped to the composition's frames. */
export const toFrame = (stage: Stage, t: number) => r3(clamp(Math.round(t * stage.fps) / stage.fps, 0, stage.duration));
/** How close two times are to count as one key: half a frame. */
const same = (stage: Stage, a: number, b: number) => Math.abs(a - b) < 0.5 / stage.fps;

/** Change a property at time `t`: a key there when it is animated (made or moved), else the one value it has. */
export function setValue<K extends PropName>(stage: Stage, layer: Layer, name: K, t: number, v: Props[K] extends Prop<infer T> ? T : never): void {
  const p = layer.props[name] as Prop<number | string>;
  const value = v as number | string;
  if (!isAnimated(p)) { (layer.props as unknown as Record<string, unknown>)[name] = value; return; }
  const at = toFrame(stage, t);
  const i = p.findIndex((k) => same(stage, k.t, at));
  if (i >= 0) p[i] = { ...p[i]!, v: value };
  else { p.push({ t: at, v: value }); p.sort((a, b) => a.t - b.t); }
}

/** The stopwatch: animate a property (a first key at `t` with its value now), or stop (its value at `t` kept). */
export function toggleAnimated(stage: Stage, layer: Layer, name: PropName, t: number): void {
  const p = layer.props[name] as Prop<number | string>;
  const now = valueAt(p, t);
  (layer.props as unknown as Record<string, unknown>)[name] = isAnimated(p) ? now : [{ t: toFrame(stage, t), v: now }];
}

/** A key at `t` with the value the property has there, or none if there was one (the stopwatch stays on). */
export function toggleKey(stage: Stage, layer: Layer, name: PropName, t: number): void {
  const p = layer.props[name] as Prop<number | string>;
  if (!isAnimated(p)) { toggleAnimated(stage, layer, name, t); return; }
  const i = p.findIndex((k) => same(stage, k.t, t));
  if (i >= 0) {
    const was = p[i]!.v;
    p.splice(i, 1);
    // The last key gone: the property keeps that key's value, and is no longer animated.
    if (!p.length) (layer.props as unknown as Record<string, unknown>)[name] = was;
    return;
  }
  p.push({ t: toFrame(stage, t), v: valueAt(p, t) });
  p.sort((a, b) => a.t - b.t);
}

/** Move a key from one time to another (snapped to frames); a key already there is replaced. */
export function moveKey(stage: Stage, layer: Layer, name: PropName, from: number, to: number): void {
  const p = layer.props[name] as Prop<number | string>;
  if (!isAnimated(p)) return;
  const i = p.findIndex((k) => same(stage, k.t, from));
  if (i < 0) return;
  const at = toFrame(stage, to);
  const key = { ...p[i]!, t: at };
  const rest = p.filter((k, j) => j !== i && !same(stage, k.t, at));
  rest.push(key);
  rest.sort((a, b) => a.t - b.t);
  (layer.props as unknown as Record<string, unknown>)[name] = rest;
}

export function setEase(stage: Stage, layer: Layer, name: PropName, t: number, ease: Ease): void {
  const p = layer.props[name] as Prop<number | string>;
  if (!isAnimated(p)) return;
  const k = p.find((x) => same(stage, x.t, t));
  if (!k) return;
  if (ease === 'linear') delete k.ease; else k.ease = ease;
}

/** Every key time of a layer, once each: the diamonds on its row in the timeline. */
export function keyTimes(layer: Layer): number[] {
  const all = (Object.values(layer.props) as Prop<number | string>[]).flatMap((p) => (isAnimated(p) ? p.map((k) => k.t) : []));
  return [...new Set(all)].sort((a, b) => a - b);
}

/** An id not used yet: `l3`. */
export function freshId(comp: Composition): string {
  const used = new Set(comp.layers.map((l) => l.id));
  let n = 1;
  while (used.has(`l${n}`)) n += 1;
  return `l${n}`;
}

/** A new layer centred at (x, y), shown the whole time. */
export function newLayer(comp: Composition, kind: LayerKind, at: { x: number; y: number; w?: number; h?: number }): Layer {
  const { stage } = comp;
  const n = comp.layers.filter((l) => l.kind === kind).length + 1;
  const layer: Layer = {
    id: freshId(comp), kind, name: `${kindName(kind)} ${n}`, in: 0, out: stage.duration,
    props: { x: Math.round(at.x), y: Math.round(at.y), w: Math.round(at.w ?? stage.w * 0.25), h: Math.round(at.h ?? stage.h * 0.25), scale: 1, rotation: 0, opacity: 1, fill: kind === 'text' ? '#ffffff' : '#7c5cff' },
  };
  if (kind === 'text') { layer.text = 'Text'; layer.size = Math.round(stage.h / 10); layer.name = `Text ${n}`; }
  return layer;
}

export type Preset = 'fade-in' | 'slide-left' | 'slide-right' | 'slide-up' | 'slide-down' | 'pop' | 'spin' | 'fade-out';
export const PRESETS: readonly { id: Preset; name: string }[] = [
  { id: 'fade-in', name: 'Fade in' },
  { id: 'slide-up', name: 'Slide in from below' },
  { id: 'slide-down', name: 'Slide in from above' },
  { id: 'slide-left', name: 'Slide in from the right' },
  { id: 'slide-right', name: 'Slide in from the left' },
  { id: 'pop', name: 'Pop' },
  { id: 'spin', name: 'Spin in' },
  { id: 'fade-out', name: 'Fade out' },
];

/**
 * A ready-made move at the playhead: the layer arrives where it is now over about half a second from `t` (or, fading
 * out, leaves by `t`). Keys already in that time on those properties are replaced.
 */
export function applyPreset(stage: Stage, layer: Layer, preset: Preset, t: number): void {
  const len = 0.5;
  const out = preset === 'fade-out';
  const start = toFrame(stage, out ? Math.max(0, t - len) : t);
  const end = toFrame(stage, out ? t : Math.min(stage.duration, t + len));
  const keyed = (name: NumProp, from: number, to: number, ease: Ease, mid?: { u: number; v: number }) => {
    const now = layer.props[name];
    const keep = isAnimated(now) ? now.filter((k) => k.t < start - 1e-6 || k.t > end + 1e-6) : [];
    const keys: Key<number>[] = [...keep, { t: start, v: from, ease }];
    if (mid) keys.push({ t: toFrame(stage, start + (end - start) * mid.u), v: mid.v, ease: 'out' });
    keys.push({ t: end, v: to });
    keys.sort((a, b) => a.t - b.t);
    layer.props[name] = keys;
  };
  const value = (name: NumProp, at: number) => valueAt(layer.props[name], at);
  const dist = Math.round(Math.min(stage.w, stage.h) * 0.25);
  switch (preset) {
    case 'fade-in': keyed('opacity', 0, value('opacity', end) || 1, 'out'); break;
    case 'fade-out': keyed('opacity', value('opacity', start), 0, 'in'); break;
    case 'slide-up': keyed('y', value('y', end) + dist, value('y', end), 'out'); keyed('opacity', 0, value('opacity', end) || 1, 'out'); break;
    case 'slide-down': keyed('y', value('y', end) - dist, value('y', end), 'out'); keyed('opacity', 0, value('opacity', end) || 1, 'out'); break;
    case 'slide-left': keyed('x', value('x', end) + dist, value('x', end), 'out'); keyed('opacity', 0, value('opacity', end) || 1, 'out'); break;
    case 'slide-right': keyed('x', value('x', end) - dist, value('x', end), 'out'); keyed('opacity', 0, value('opacity', end) || 1, 'out'); break;
    case 'pop': { const s = value('scale', end) || 1; keyed('scale', 0, s, 'out', { u: 0.7, v: r3(s * 1.12) }); break; }
    case 'spin': keyed('rotation', value('rotation', end) - 180, value('rotation', end), 'out'); keyed('scale', 0, value('scale', end) || 1, 'out'); break;
  }
}

/** A layer's box on the stage at its size now, for picking and the selection outline (text is measured roughly). */
export function boxOf(d: Drawn): { w: number; h: number } {
  if (d.layer.kind !== 'text') return { w: d.w * d.scale, h: d.h * d.scale };
  const size = (d.layer.size ?? 96) * d.scale;
  const lines = (d.layer.text ?? '').split('\n');
  const longest = Math.max(1, ...lines.map((l) => l.length));
  return { w: longest * size * 0.56, h: lines.length * size * 1.2 };
}
