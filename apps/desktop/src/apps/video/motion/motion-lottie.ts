/**
 * Lottie (docs/design/motion.md, part 2): a Motion animation written out as Lottie JSON, which lottie-web and the
 * Lottie players for apps play back, and simple Lottie files brought back in as layers.
 *
 * What maps: rectangles and ellipses (shape layers with one filled `rc` or `el`), words (text layers), pictures
 * (image layers with the picture inside the file), the background (a solid at the bottom), and each layer's place,
 * scale, rotation and opacity with eased keys (`o`/`i` handles, `h` for a hold). What doesn't come in: drawn paths,
 * precomps, masks, effects and expressions; those layers are counted and left out.
 */
import { CURVES, freshId, isAnimated, valueAt, type Composition, type Ease, type Key, type Layer, type Prop, type Stage } from './motion-format';

/* ------------------------------------------------------------------ export ------------------------------------------------------------------ */

type Json = Record<string, unknown>;
const r3 = (v: number) => Math.round(v * 1000) / 1000;
const rgb = (hex: string): [number, number, number] => [1, 3, 5].map((i) => r3(parseInt(hex.slice(i, i + 2), 16) / 255)) as [number, number, number];

/** The handles Lottie wants for a key's ease, from this key to the next. */
function handles(ease: Ease | undefined): Json {
  if (ease === 'hold') return { h: 1 };
  if (!ease || ease === 'linear') return { o: { x: [0], y: [0] }, i: { x: [1], y: [1] } };
  const [x1, y1, x2, y2] = CURVES[ease];
  return { o: { x: [x1], y: [y1] }, i: { x: [x2], y: [y2] } };
}

/** A property as Lottie writes one: `{a: 0, k: value}`, or `{a: 1, k: [keys]}` with times in frames. */
function animatable<T extends number | string>(p: Prop<T>, fps: number, as: (v: T) => number[] | number): Json {
  if (!isAnimated(p)) return { a: 0, k: as(p) };
  if (p.length === 1) return { a: 0, k: as(p[0]!.v) };
  const arr = (v: T) => { const x = as(v); return Array.isArray(x) ? x : [x]; };
  return {
    a: 1,
    k: p.map((key, i) => (i === p.length - 1 ? { t: r3(key.t * fps), s: arr(key.v) } : { t: r3(key.t * fps), s: arr(key.v), ...handles(key.ease) })),
  };
}

/** Width and height as one size, keyed wherever either one has a key. */
function sizeOf(l: Layer, fps: number): Json {
  const { w, h } = l.props;
  if (!isAnimated(w) && !isAnimated(h)) return { a: 0, k: [w, h] };
  const times = [...new Set([...(isAnimated(w) ? w.map((k) => k.t) : []), ...(isAnimated(h) ? h.map((k) => k.t) : [])])].sort((a, b) => a - b);
  const easeAt = (t: number) => (isAnimated(w) ? w.find((k) => k.t === t)?.ease : undefined) ?? (isAnimated(h) ? h.find((k) => k.t === t)?.ease : undefined);
  const keys: Key<[number, number]>[] = times.map((t) => ({ t, v: [r3(valueAt(w, t)), r3(valueAt(h, t))], ease: easeAt(t) }));
  return animatable(keys as unknown as Prop<number>, fps, (v) => v as unknown as number[]);
}

const FAMILY = { sans: 'Inter, Arial, sans-serif', serif: 'Georgia, serif', mono: 'JetBrains Mono, monospace' } as const;
const fontName = (l: Layer) => `mobius-${l.font ?? 'sans'}${l.bold ? '-bold' : ''}`;

/** The layer's transform: position (x and y apart), scale, rotation and opacity, turning about `anchor`. */
function transform(l: Layer, fps: number, anchor: [number, number]): Json {
  const { props } = l;
  return {
    o: animatable(props.opacity, fps, (v) => r3(v * 100)),
    r: animatable(props.rotation, fps, (v) => v),
    p: { s: true, x: animatable(props.x, fps, (v) => v), y: animatable(props.y, fps, (v) => v) },
    a: { a: 0, k: [r3(anchor[0]), r3(anchor[1]), 0] },
    s: animatable(props.scale, fps, (v) => [r3(v * 100), r3(v * 100), 100]),
  };
}

/** Lines of words apart in a text layer, as Motion draws them. */
const LEADING = 1.2;
/** How far a line's middle sits above its baseline, as a part of the size. */
const MIDDLE = 0.35;

/**
 * The animation as a Lottie file. `pictures` holds each picture layer's picture as a data: address (by its `src`);
 * a picture layer without one is left out. Says how many layers were left out.
 */
export function toLottie(comp: Composition, name: string, pictures: Readonly<Record<string, string>> = {}): { lottie: Json; left: number } {
  const { stage } = comp;
  const fps = stage.fps;
  const op = Math.max(1, Math.round(stage.duration * fps));
  const assets: Json[] = [];
  const fonts = new Map<string, Json>();
  const layers: Json[] = [];
  let left = 0;
  const front = [...comp.layers].reverse();
  for (const l of front) {
    const base = { ddd: 0, ind: layers.length + 1, nm: l.name, sr: 1, ip: Math.round(l.in * fps), op: Math.max(Math.round(l.in * fps) + 1, Math.round(l.out * fps)), st: 0, bm: 0, ao: 0 };
    if (l.kind === 'rect' || l.kind === 'ellipse') {
      const shape = l.kind === 'rect'
        ? { ty: 'rc', nm: 'Rectangle', d: 1, p: { a: 0, k: [0, 0] }, s: sizeOf(l, fps), r: { a: 0, k: l.radius ?? 0 } }
        : { ty: 'el', nm: 'Ellipse', d: 1, p: { a: 0, k: [0, 0] }, s: sizeOf(l, fps) };
      const fill = { ty: 'fl', nm: 'Fill', c: animatable(l.props.fill, fps, (v) => [...rgb(v), 1]), o: { a: 0, k: 100 }, r: 1 };
      const tr = { ty: 'tr', p: { a: 0, k: [0, 0] }, a: { a: 0, k: [0, 0] }, s: { a: 0, k: [100, 100] }, r: { a: 0, k: 0 }, o: { a: 0, k: 100 }, sk: { a: 0, k: 0 }, sa: { a: 0, k: 0 } };
      layers.push({ ...base, ty: 4, ks: transform(l, fps, [0, 0]), shapes: [{ ty: 'gr', nm: l.name, it: [shape, fill, tr] }] });
    } else if (l.kind === 'text') {
      const size = l.size ?? 96;
      const text = l.text ?? '';
      const lines = text.split('\n').length;
      const f = fontName(l);
      if (!fonts.has(f)) fonts.set(f, { fName: f, fFamily: FAMILY[l.font ?? 'sans'], fStyle: l.bold ? 'Bold' : 'Regular', fWeight: l.bold ? '700' : '500', ascent: 75 });
      const doc = (fill: string) => ({ s: size, f, t: text.replace(/\n/g, '\r'), j: 2, tr: 0, lh: r3(size * LEADING), ls: 0, fc: rgb(fill) });
      const fill = l.props.fill;
      const k = isAnimated(fill) ? fill.map((key) => ({ s: doc(key.v), t: r3(key.t * fps) })) : [{ s: doc(fill), t: 0 }];
      const middle = r3(((lines - 1) / 2) * size * LEADING - size * MIDDLE);
      layers.push({ ...base, ty: 5, ks: transform(l, fps, [0, middle]), t: { d: { k }, p: {}, m: { g: 1, a: { a: 0, k: [0, 0] } }, a: [] } });
    } else {
      const url = l.src ? pictures[l.src] : undefined;
      if (!url) { left++; continue; }
      const w = Math.max(1, Math.round(valueAt(l.props.w, 0)));
      const h = Math.max(1, Math.round(valueAt(l.props.h, 0)));
      const id = `image_${assets.length}`;
      assets.push({ id, w, h, u: '', p: url, e: 1 });
      layers.push({ ...base, ty: 2, refId: id, ks: transform(l, fps, [w / 2, h / 2]) });
    }
  }
  layers.push({ ddd: 0, ind: layers.length + 1, ty: 1, nm: 'Background', sr: 1, ks: { o: { a: 0, k: 100 }, r: { a: 0, k: 0 }, p: { a: 0, k: [stage.w / 2, stage.h / 2, 0] }, a: { a: 0, k: [stage.w / 2, stage.h / 2, 0] }, s: { a: 0, k: [100, 100, 100] } }, ao: 0, sw: stage.w, sh: stage.h, sc: stage.background, ip: 0, op, st: 0, bm: 0 });
  const lottie: Json = { v: '5.7.4', fr: fps, ip: 0, op, w: stage.w, h: stage.h, nm: name, ddd: 0, assets, layers, markers: [] };
  if (fonts.size) lottie.fonts = { list: [...fonts.values()] };
  return { lottie, left };
}

/* ------------------------------------------------------------------ import ------------------------------------------------------------------ */

const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : Array.isArray(v) && typeof v[0] === 'number' && Number.isFinite(v[0]) ? v[0] : undefined);
const obj = (v: unknown): Json | undefined => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : undefined);
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const hex = (c: unknown): string | undefined => {
  if (typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c)) return c.toLowerCase();
  if (!Array.isArray(c) || c.length < 3 || !c.slice(0, 3).every((x) => typeof x === 'number')) return undefined;
  const scale = (c as number[]).slice(0, 3).some((x) => x > 1) ? 1 : 255;
  return `#${(c as number[]).slice(0, 3).map((x) => Math.round(clamp(x * scale, 0, 255)).toString(16).padStart(2, '0')).join('')}`;
};

/** A key's ease from its Lottie handles: a hold, a straight line, or the nearest of in, out and in-and-out. */
export function easeOf(key: Json): Ease | undefined {
  if (key.h === 1) return 'hold';
  const o = obj(key.o);
  const i = obj(key.i);
  const ox = num(o?.x);
  const oy = num(o?.y);
  const ix = num(i?.x);
  const iy = num(i?.y);
  if (ox === undefined || ix === undefined) return undefined;
  if (Math.abs(ox - (oy ?? ox)) < 0.05 && Math.abs(ix - (iy ?? ix)) < 0.05) return undefined;
  const slowStart = ox >= 0.2;
  const slowEnd = ix < 0.85;
  return slowStart && slowEnd ? 'inout' : slowStart ? 'in' : slowEnd ? 'out' : undefined;
}

interface Read { at: number; v: unknown; ease?: Ease }
/** A Lottie property's keys (or its one value at time 0), times in seconds. Old files give a key's end value as `e`. */
function keysOf(p: unknown, fps: number, ip: number): Read[] {
  const o = obj(p);
  if (!o) return [];
  if (o.a !== 1 || !Array.isArray(o.k)) return o.k === undefined ? [] : [{ at: 0, v: o.k }];
  const out: Read[] = [];
  let carried: unknown;
  for (const raw of o.k as unknown[]) {
    const key = obj(raw);
    const t = num(key?.t);
    if (!key || t === undefined) continue;
    const v = key.s !== undefined ? key.s : carried;
    if (v !== undefined) out.push({ at: Math.max(0, (t - ip) / fps), v, ease: easeOf(key) });
    carried = key.e;
  }
  return out;
}

/** One number of a property (the `index`th of its values) as a Motion property, `fallback` when it has none. */
function propOf(reads: Read[], index: number, map: (v: number) => number, fallback: number, duration: number): Prop<number> {
  const keys = reads.flatMap((r) => {
    const arr = Array.isArray(r.v) ? r.v : [r.v];
    const v = num(arr[index] ?? arr[0]);
    return v === undefined ? [] : [{ t: r3(clamp(r.at, 0, duration)), v: r3(map(v)), ...(r.ease ? { ease: r.ease } : {}) }];
  });
  if (!keys.length) return fallback;
  if (keys.length === 1) return keys[0]!.v;
  return keys;
}

/** A value added to every key of a property (a centre moved by a fixed amount). */
const shift = (p: Prop<number>, by: number): Prop<number> => (by === 0 ? p : isAnimated(p) ? p.map((k) => ({ ...k, v: r3(k.v + by) })) : r3(p + by));

export interface Brought { stage: Stage; layers: Layer[]; pictures: Record<string, string>; left: number }

/**
 * Layers from a Lottie file, back to front. `pictures` holds each picture layer's data: address by the layer's id,
 * to be kept beside the animation and its `src` set; `left` counts the layers that could not come in.
 */
export function fromLottie(input: unknown): Brought | { problem: string } {
  const file = obj(input);
  const w = num(file?.w);
  const h = num(file?.h);
  const fr = num(file?.fr);
  if (!file || !w || !h || !fr || !Array.isArray(file.layers)) return { problem: 'That is not a Lottie file: it needs a width, a height, a frame rate and layers.' };
  const ip = num(file.ip) ?? 0;
  const op = num(file.op) ?? ip + fr * 4;
  const fps = Math.round(clamp(fr, 1, 120));
  const duration = r3(clamp((op - ip) / fr, 0.1, 600));
  const stage: Stage = { w: Math.round(clamp(w, 16, 8000)), h: Math.round(clamp(h, 16, 8000)), fps, duration, background: '#ffffff' };
  const assets = new Map<string, Json>();
  for (const a of Array.isArray(file.assets) ? file.assets : []) { const o = obj(a); if (o && typeof o.id === 'string') assets.set(o.id, o); }
  const fonts = new Map<string, Json>();
  for (const f of Array.isArray(obj(file.fonts)?.list) ? (obj(file.fonts)!.list as unknown[]) : []) { const o = obj(f); if (o && typeof o.fName === 'string') fonts.set(o.fName, o); }

  const raw = (file.layers as unknown[]).map(obj).filter((l): l is Json => !!l);
  const comp: Composition = { version: 1, stage, layers: [] };
  const pictures: Record<string, string> = {};
  let left = 0;
  // A full-size solid at the very bottom is the background.
  const bottom = raw[raw.length - 1];
  if (bottom && bottom.ty === 1 && num(bottom.sw) === w && num(bottom.sh) === h && hex(bottom.sc)) { stage.background = hex(bottom.sc)!; raw.pop(); }

  for (const l of [...raw].reverse()) {
    if (comp.layers.length >= 200) { left++; continue; }
    const ks = obj(l.ks) ?? {};
    const sec = (f: unknown, fallback: number) => r3(clamp(((num(f) ?? fallback) - ip) / fr, 0, duration));
    const start = sec(l.ip, ip);
    const layer: Layer = {
      id: freshId(comp), kind: 'rect', name: typeof l.nm === 'string' && l.nm ? l.nm.slice(0, 80) : 'Layer', in: start, out: Math.max(start, sec(l.op, op)),
      props: { x: 0, y: 0, w: 100, h: 100, scale: 1, rotation: 0, opacity: 1, fill: '#ffffff' },
    };
    // Position: x and y apart, or together.
    const p = obj(ks.p);
    if (p?.s === true) { layer.props.x = propOf(keysOf(p.x, fr, ip), 0, (v) => v, 0, duration); layer.props.y = propOf(keysOf(p.y, fr, ip), 0, (v) => v, 0, duration); }
    else { const reads = keysOf(p, fr, ip); layer.props.x = propOf(reads, 0, (v) => v, 0, duration); layer.props.y = propOf(reads, 1, (v) => v, 0, duration); }
    layer.props.scale = propOf(keysOf(ks.s, fr, ip), 0, (v) => clamp(v / 100, 0, 50), 1, duration);
    layer.props.rotation = propOf(keysOf(ks.r ?? ks.rz, fr, ip), 0, (v) => v, 0, duration);
    layer.props.opacity = propOf(keysOf(ks.o, fr, ip), 0, (v) => clamp(v / 100, 0, 1), 1, duration);
    const anchorArr = keysOf(ks.a, fr, ip)[0]?.v;
    const anchor: [number, number] = Array.isArray(anchorArr) ? [num(anchorArr[0]) ?? 0, num(anchorArr[1]) ?? 0] : [0, 0];
    /** Puts the layer's middle, `centre` in its own space, where Motion keeps it. */
    const centreOn = (centre: [number, number]) => {
      layer.props.x = shift(layer.props.x, r3(centre[0] - anchor[0]));
      layer.props.y = shift(layer.props.y, r3(centre[1] - anchor[1]));
    };

    if (l.ty === 4) {
      // The first filled rectangle or ellipse, in a group or not; anything drawn as a path stays out.
      const items = (Array.isArray(l.shapes) ? l.shapes : []).map(obj).filter((s): s is Json => !!s);
      const group = items.find((s) => s.ty === 'gr');
      const inner = group && Array.isArray(group.it) ? (group.it as unknown[]).map(obj).filter((s): s is Json => !!s) : items;
      const shape = inner.find((s) => s.ty === 'rc' || s.ty === 'el');
      const fill = inner.find((s) => s.ty === 'fl');
      if (!shape || inner.some((s) => s.ty === 'sh')) { left++; continue; }
      layer.kind = shape.ty === 'rc' ? 'rect' : 'ellipse';
      const size = keysOf(shape.s, fr, ip);
      layer.props.w = propOf(size, 0, (v) => clamp(v, 1, 20000), 100, duration);
      layer.props.h = propOf(size, 1, (v) => clamp(v, 1, 20000), 100, duration);
      const radius = num(obj(shape.r)?.k);
      if (layer.kind === 'rect' && radius) layer.radius = Math.round(radius);
      const colour = fill ? keysOf(fill.c, fr, ip) : [];
      const fills = colour.flatMap((r) => { const c = hex(r.v); return c ? [{ t: r3(clamp(r.at, 0, duration)), v: c, ...(r.ease ? { ease: r.ease } : {}) }] : []; });
      layer.props.fill = fills.length > 1 ? fills : fills[0]?.v ?? '#7c5cff';
      const sp = keysOf(shape.p, fr, ip)[0]?.v;
      const gp = group && Array.isArray(group.it) ? keysOf(obj((group.it as unknown[]).map(obj).find((s) => s?.ty === 'tr'))?.p, fr, ip)[0]?.v : undefined;
      const at = (v: unknown, i: number) => (Array.isArray(v) ? num(v[i]) ?? 0 : 0);
      centreOn([at(sp, 0) + at(gp, 0), at(sp, 1) + at(gp, 1)]);
    } else if (l.ty === 5) {
      const dk = obj(obj(l.t)?.d)?.k;
      const docs: Read[] = (Array.isArray(dk) ? dk : []).flatMap((k) => { const o = obj(k); return o && obj(o.s) ? [{ at: Math.max(0, ((num(o.t) ?? ip) - ip) / fr), v: o.s }] : []; });
      const first = obj(docs[0]?.v);
      if (!first) { left++; continue; }
      layer.kind = 'text';
      layer.text = String(first.t ?? '').replace(/\r\n?|\u0003/g, '\n').slice(0, 2000);
      layer.size = Math.round(clamp(num(first.s) ?? 72, 4, 1000));
      const font = fonts.get(String(first.f ?? ''));
      const family = String(font?.fFamily ?? first.f ?? '').toLowerCase();
      if (/mono|courier|code/.test(family)) layer.font = 'mono';
      else if (/serif|georgia|times|garamond/.test(family) && !/sans/.test(family)) layer.font = 'serif';
      if (/bold|black|heavy/i.test(String(font?.fStyle ?? first.f ?? ''))) layer.bold = true;
      const fills = docs.flatMap((r) => { const c = hex(obj(r.v)?.fc); return c ? [{ t: r3(clamp(r.at, 0, duration)), v: c, ease: 'hold' as Ease }] : []; });
      layer.props.fill = fills.length > 1 ? fills : fills[0]?.v ?? '#ffffff';
      const lines = layer.text.split('\n');
      const size = layer.size;
      const lh = num(first.lh) ?? size * LEADING;
      const width = Math.max(...lines.map((x) => x.length)) * size * 0.56;
      const j = num(first.j) ?? 0;
      centreOn([j === 2 ? 0 : j === 1 ? -width / 2 : width / 2, ((lines.length - 1) / 2) * lh - size * MIDDLE]);
    } else if (l.ty === 2) {
      const asset = assets.get(String(l.refId ?? ''));
      const path = typeof asset?.p === 'string' ? asset.p : '';
      const url = path.startsWith('data:image/') ? path : typeof asset?.u === 'string' && asset.u.startsWith('data:image/') ? asset.u + path : '';
      if (!asset || !url) { left++; continue; }
      layer.kind = 'picture';
      const aw = num(asset.w) ?? 100;
      const ah = num(asset.h) ?? 100;
      layer.props.w = Math.round(clamp(aw, 1, 20000));
      layer.props.h = Math.round(clamp(ah, 1, 20000));
      pictures[layer.id] = url;
      centreOn([aw / 2, ah / 2]);
    } else if (l.ty === 1) {
      const sw = num(l.sw) ?? 100;
      const sh = num(l.sh) ?? 100;
      layer.props.w = Math.round(clamp(sw, 1, 20000));
      layer.props.h = Math.round(clamp(sh, 1, 20000));
      layer.props.fill = hex(l.sc) ?? '#7c5cff';
      centreOn([sw / 2, sh / 2]);
    } else {
      left++;
      continue;
    }
    comp.layers.push(layer);
  }
  return { stage, layers: comp.layers, pictures, left };
}

/** Layers brought in given ids that the animation doesn't use yet, and their pictures' keys moved with them. */
export function reId(comp: Composition, brought: Brought): Brought {
  const into: Composition = { ...comp, layers: [...comp.layers] };
  const pictures: Record<string, string> = {};
  const layers = brought.layers.map((l) => {
    const id = freshId(into);
    const moved = { ...l, id };
    into.layers.push(moved);
    if (brought.pictures[l.id]) pictures[id] = brought.pictures[l.id]!;
    return moved;
  });
  return { ...brought, layers, pictures };
}
