/**
 * What the Rendered look needs of a scene, packed for the graphics card (scene-trace-gl.ts draws it): every shown
 * triangle in the world with its normals and uvs, a tree of boxes over them so a ray finds what it meets quickly, the
 * materials, the lights, the glowing triangles, and the sky as a picture of all directions.
 */
import { geometryKey, hex, linear } from './scene-view';
import { clouded, lightAround, sunThrough } from './scene-weather';
import { surfaceNumber, surfacePlace } from './scene-surface';
import { DEFAULT_MATERIAL, atCopy, fromCopy, lightSize, lookOf, matrixOf, withUvs, type Copies, type Geometry, type SceneDoc, type SceneObject, type Vec3 } from './scene-format';

/** Four numbers a texel, laid out in rows of this many. */
export const ROW = 2048;
/** Boxes at most this deep: the shader's stack; and the boxes round whole copies, which stand over them. */
export const DEPTH = 28;
export const TOP = 24;
/** Texels a material: its color and finish, then its surface, then the way from the world to the object it is on. */
export const MAT = 9;
const LEAF = 4;

export interface Triangles {
  count: number;
  /** Three texels a triangle: a corner and its material's number, one edge (and 1 where it is glass, 2 where its picture has holes), the other edge. */
  places: Float32Array;
  /** Four texels a triangle: three normals each with its u, then the three v's; after them all, where bent ones were (withRests). */
  shading: Float32Array;
  /** Three texels for each bent triangle: where its corners were before (gather, withRests). Its shading's last number says which are its. */
  rests?: readonly number[];
}
/** The shapes a ray meets, whatever they are made of. */
export interface Shapes extends Triangles {
  /** Two texels a box: its low corner and first child or triangle, its high corner and how many triangles (0: two boxes). */
  boxes: Float32Array;
  /**
   * Where each copy of what stands in many places is, as `Copies` has it, two texels each; its triangles are kept once.
   * With copies, the first boxes stand over whole things: one that holds less than no triangles is a copy (its number;
   * -1 for all that stands once), and the first of its own boxes is that many below nought.
   */
  copies: Float32Array;
  /** How many of the triangles, from the first, stand in the world; the rest are in their copies' own space. */
  once: number;
  /** The box round everything. */
  min: Vec3;
  max: Vec3;
}
/** What the shapes are made of, and which of them glow. */
export interface Finish {
  /** `MAT` texels a material. */
  materials: Float32Array;
  /** The pictures materials show, by their number less one. */
  pictures: string[];
  /** One texel a glowing triangle: how much of the light is up to it, and its number. `glow` is all their light. */
  glowing: Float32Array;
  glow: number;
}
export type Traced = Shapes & Finish;

/** A shown object as its triangles are gathered: plain data, so it can be sent to scene-trace.worker.ts. */
export interface Part {
  /** Its material's number: its place among the shown objects. */
  material: number;
  /** Its shape, by its key in `shapes`. */
  shape: string;
  /** Where it stands (matrixOf). */
  at: Float32Array;
  /** 1 where it is glass, 2 where its picture has holes. */
  clear: 0 | 1 | 2;
  /** The places it stands in, by their key in `crowds`. */
  copies?: string;
}
export type ShapeMap = ReadonlyMap<string, Geometry>;
export type Crowds = ReadonlyMap<string, Copies>;

const lum = (c: Vec3) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
const solid = (o: SceneObject) => !o.hidden && o.kind !== 'light' && o.kind !== 'camera';

export const clearOf = (o: SceneObject): 0 | 1 | 2 => ((o.material?.glass ?? 0) > 0.5 ? 1 : o.material?.cut && o.material.texture ? 2 : 0);
/** The shown objects, and each different shape among them once. */
export function partsOf(doc: SceneDoc, geometry: (o: SceneObject) => Geometry | null): { parts: Part[]; shapes: Map<string, Geometry>; crowds: Map<string, Copies> } {
  const parts: Part[] = [], shapes = new Map<string, Geometry>(), crowds = new Map<string, Copies>();
  doc.objects.filter(solid).forEach((o, material) => {
    const g = geometry(o);
    if (!g?.indices.length) return;
    const shape = geometryKey(o);
    // Which way hair runs is for the quick look: here it is read off the lock itself.
    shapes.set(shape, o.hairOf && g.rest ? { ...g, rest: undefined } : g);
    if (o.copies) crowds.set(o.copies.key, o.copies);
    parts.push({ material, shape, at: matrixOf(o), clear: clearOf(o), ...(o.copies ? { copies: o.copies.key } : {}) });
  });
  return { parts, shapes, crowds };
}

/** The parts' triangles, in the world. */
function gather(list: readonly Part[], shapes: ShapeMap): Triangles {
  const parts = list.map((p) => ({ ...p, g: shapes.get(p.shape)! }));
  const count = parts.reduce((n, p) => n + Math.floor(p.g.indices.length / 3), 0);
  const places = new Float32Array(count * 12), shading = new Float32Array(count * 16), rests: number[] = [];
  let t = 0;
  for (const { at: M, material, clear, g } of parts) {
    const P = g.positions, N = g.normals, I = g.indices, UV = withUvs(g).uvs!, R = g.rest;
    // Normals go by the inverse transpose; its sign flips with a mirrored scale, which the shader does not mind.
    const c = [
      M[5]! * M[10]! - M[6]! * M[9]!, M[6]! * M[8]! - M[4]! * M[10]!, M[4]! * M[9]! - M[5]! * M[8]!,
      M[2]! * M[9]! - M[1]! * M[10]!, M[0]! * M[10]! - M[2]! * M[8]!, M[1]! * M[8]! - M[0]! * M[9]!,
      M[1]! * M[6]! - M[2]! * M[5]!, M[2]! * M[4]! - M[0]! * M[6]!, M[0]! * M[5]! - M[1]! * M[4]!,
    ];
    const at = (i: number, k: number) => M[k]! * P[i * 3]! + M[4 + k]! * P[i * 3 + 1]! + M[8 + k]! * P[i * 3 + 2]! + M[12 + k]!;
    for (let f = 0; f + 2 < I.length; f += 3, t++) {
      const a = I[f]!, b = I[f + 1]!, d = I[f + 2]!, p = t * 12, s = t * 16;
      for (let k = 0; k < 3; k++) {
        const v = at(a, k);
        places[p + k] = v; places[p + 4 + k] = at(b, k) - v; places[p + 8 + k] = at(d, k) - v;
      }
      places[p + 3] = material; places[p + 7] = clear;
      // Bent or hung: where its corners were, after all the triangles (traceShapes), for its pattern.
      if (R) { for (const i of [a, b, d]) for (let k = 0; k < 4; k++) rests.push(k === 3 ? 0 : M[k]! * R[i * 3]! + M[4 + k]! * R[i * 3 + 1]! + M[8 + k]! * R[i * 3 + 2]! + M[12 + k]!); shading[s + 15] = rests.length / 12; }
      [a, b, d].forEach((i, j) => {
        const x = N[i * 3]!, y = N[i * 3 + 1]!, z = N[i * 3 + 2]!;
        const nx = c[0]! * x + c[3]! * y + c[6]! * z, ny = c[1]! * x + c[4]! * y + c[7]! * z, nz = c[2]! * x + c[5]! * y + c[8]! * z;
        const l = Math.hypot(nx, ny, nz) || 1;
        shading[s + j * 4] = nx / l; shading[s + j * 4 + 1] = ny / l; shading[s + j * 4 + 2] = nz / l;
        shading[s + j * 4 + 3] = UV[i * 2]!; shading[s + 12 + j] = UV[i * 2 + 1]!;
      });
    }
  }
  return { count, places, shading, rests };
}

/**
 * A tree of boxes over the triangles, split where it makes the least work for a ray (binned surface area), and the
 * triangles' new order. Box 0 holds everything; the two boxes in a box stand side by side.
 */
export function buildBoxes(places: Float32Array, count: number): { boxes: Float32Array; order: Uint32Array } {
  const lo = new Float32Array(count * 3), hi = new Float32Array(count * 3);
  for (let t = 0; t < count; t++) for (let k = 0; k < 3; k++) {
    const a = places[t * 12 + k]!, b = a + places[t * 12 + 4 + k]!, c = a + places[t * 12 + 8 + k]!;
    lo[t * 3 + k] = Math.min(a, b, c); hi[t * 3 + k] = Math.max(a, b, c);
  }
  return boxesOver(lo, hi, count, LEAF, DEPTH);
}
/** The same over anything by its own boxes: at most `LEAF` in the last ones (one, when that is 1), and `DEPTH` deep. */
function boxesOver(lo: Float32Array, hi: Float32Array, count: number, LEAF: number, DEPTH: number): { boxes: Float32Array; order: Uint32Array } {
  const order = Uint32Array.from({ length: count }, (_, i) => i), mid = lo.map((v, i) => (v + hi[i]!) / 2);
  const boxes = new Float32Array(Math.max(1, count * 2) * 8);
  let used = 1;
  const BINS = 16;
  const n = new Uint32Array(BINS), bl = new Float64Array(BINS * 3), bh = new Float64Array(BINS * 3), left = new Float64Array(BINS);
  const area = (l: ArrayLike<number>, h: ArrayLike<number>, o = 0) => { const x = h[o]! - l[o]!, y = h[o + 1]! - l[o + 1]!, z = h[o + 2]! - l[o + 2]!; return x < 0 ? 0 : x * y + y * z + z * x; };
  const work: [number, number, number, number][] = [[0, 0, count, 1]];
  while (work.length) {
    const [box, from, to, depth] = work.pop()!;
    const l = [Infinity, Infinity, Infinity], h = [-Infinity, -Infinity, -Infinity], cl = [Infinity, Infinity, Infinity], ch = [-Infinity, -Infinity, -Infinity];
    for (let i = from; i < to; i++) { const t = order[i]! * 3; for (let k = 0; k < 3; k++) { l[k] = Math.min(l[k]!, lo[t + k]!); h[k] = Math.max(h[k]!, hi[t + k]!); cl[k] = Math.min(cl[k]!, mid[t + k]!); ch[k] = Math.max(ch[k]!, mid[t + k]!); } }
    const b = box * 8, size = to - from;
    if (size) { boxes.set(l, b); boxes.set(h, b + 4); }
    const leaf = () => { boxes[b + 3] = from; boxes[b + 7] = size; };
    if (size <= LEAF || depth >= DEPTH) { leaf(); continue; }
    // Near the deepest it may go, halves are sure to end in time.
    const halve = size > LEAF * 2 ** Math.max(0, DEPTH - depth - 2);
    let best = Infinity, axis = -1, at = 0;
    for (let k = 0; k < 3 && !halve; k++) {
      const span = ch[k]! - cl[k]!;
      if (span <= 0) continue;
      n.fill(0); bl.fill(Infinity); bh.fill(-Infinity);
      for (let i = from; i < to; i++) {
        const t = order[i]!, q = Math.min(BINS - 1, Math.floor(((mid[t * 3 + k]! - cl[k]!) / span) * BINS));
        n[q]!++;
        for (let j = 0; j < 3; j++) { bl[q * 3 + j] = Math.min(bl[q * 3 + j]!, lo[t * 3 + j]!); bh[q * 3 + j] = Math.max(bh[q * 3 + j]!, hi[t * 3 + j]!); }
      }
      let sl = [Infinity, Infinity, Infinity], sh = [-Infinity, -Infinity, -Infinity], c = 0;
      const grow = (q: number) => { c += n[q]!; for (let j = 0; j < 3; j++) { sl[j] = Math.min(sl[j]!, bl[q * 3 + j]!); sh[j] = Math.max(sh[j]!, bh[q * 3 + j]!); } };
      for (let q = 0; q < BINS - 1; q++) { grow(q); left[q] = c ? c * area(sl, sh) : Infinity; }
      sl = [Infinity, Infinity, Infinity]; sh = [-Infinity, -Infinity, -Infinity]; c = 0;
      for (let q = BINS - 1; q > 0; q--) { grow(q); const cost = left[q - 1]! + (c ? c * area(sl, sh) : Infinity); if (cost < best) { best = cost; axis = k; at = q; } }
    }
    let cut = from;
    if (axis >= 0) {
      const span = ch[axis]! - cl[axis]!;
      let j = to - 1;
      while (cut <= j) {
        const t = order[cut]!;
        if (Math.min(BINS - 1, Math.floor(((mid[t * 3 + axis]! - cl[axis]!) / span) * BINS)) < at) cut++;
        else { order[cut] = order[j]!; order[j--] = t; }
      }
    }
    if (cut === from || cut === to) {
      const k = [0, 1, 2].sort((x, y) => ch[y]! - cl[y]! - (ch[x]! - cl[x]!))[0]!;
      order.subarray(from, to).sort((x, y) => mid[x * 3 + k]! - mid[y * 3 + k]!);
      cut = (from + to) >> 1;
    }
    const child = used;
    used += 2;
    boxes[b + 3] = child; boxes[b + 7] = 0;
    work.push([child, from, cut, depth + 1], [child + 1, cut, to, depth + 1]);
  }
  return { boxes: boxes.slice(0, used * 8), order };
}

/** Triangles with their own tree of boxes, in the order it has them. */
function treeOf(raw: Triangles): Triangles & { boxes: Float32Array } {
  const { boxes, order } = buildBoxes(raw.places, raw.count);
  const places = new Float32Array(raw.places.length), shading = new Float32Array(raw.shading.length);
  order.forEach((from, to) => { places.set(raw.places.subarray(from * 12, from * 12 + 12), to * 12); shading.set(raw.shading.subarray(from * 16, from * 16 + 16), to * 16); });
  return { count: raw.count, places, shading, boxes, rests: raw.rests };
}
/** The shading with where bent triangles were after it, and each of those told which texel its own three start at. What stands in many places is never bent. */
function withRests(shading: Float32Array, once: number, rests: readonly number[] = []): Float32Array {
  if (!rests.length) return shading;
  const from = shading.length / 4, out = new Float32Array(shading.length + rests.length);
  out.set(shading); out.set(rests, shading.length);
  for (let t = 0; t < once; t++) { const i = t * 16 + 15, k = out[i]!; if (k) out[i] = from + (k - 1) * 3; }
  return out;
}
/**
 * The parts' triangles with their tree of boxes: the long part of the work, a third of a second for a furnished home.
 * What stands in many places has its triangles and their tree once, and another tree goes over the places.
 */
export function traceShapes(parts: readonly Part[], shapes: ShapeMap, crowds: Crowds = new Map()): Shapes {
  const once = treeOf(gather(parts.filter((p) => !p.copies), shapes)), B = once.boxes;
  // The parts of one plant are one shape, whatever each is made of.
  const kinds = [...new Set(parts.flatMap((p) => (p.copies && crowds.get(p.copies)?.count ? [p.copies] : [])))].map((key) => {
    const own = parts.filter((p) => p.copies === key), at = own[0]!.at, still = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
    return { copies: crowds.get(key)!, at, tree: treeOf(gather(own.map((p) => ({ ...p, at: still })), shapes)) };
  });
  if (!kinds.length) return { count: once.count, once: once.count, places: once.places, shading: withRests(once.shading, once.count, once.rests), boxes: B, copies: new Float32Array(0), min: [B[0]!, B[1]!, B[2]!], max: [B[4]!, B[5]!, B[6]!] };
  const many = kinds.reduce((n, k) => n + k.copies.count, 0), copies = new Float32Array(many * 8), items = many + (once.count ? 1 : 0);
  const lo = new Float32Array(items * 3), hi = new Float32Array(items * 3), kindOf = new Uint32Array(many);
  let i = 0;
  kinds.forEach(({ copies: c, at, tree }, kind) => {
    const b = tree.boxes, ends = [b.subarray(0, 3), b.subarray(4, 7)];
    copies.set(c.data, i * 8);
    for (let n = 0; n < c.count; n++, i++) {
      kindOf[i] = kind;
      // The object's own place moves them all; it never turns or sizes them.
      for (let k = 0; k < 3; k++) { copies[i * 8 + 4 + k]! += at[12 + k]!; lo[i * 3 + k] = Infinity; hi[i * 3 + k] = -Infinity; }
      for (let e = 0; e < 8; e++) { const p = atCopy(c, n, [ends[e & 1]![0]!, ends[(e >> 1) & 1]![1]!, ends[e >> 2]![2]!]); for (let k = 0; k < 3; k++) { const v = p[k]! + at[12 + k]!; lo[i * 3 + k] = Math.min(lo[i * 3 + k]!, v); hi[i * 3 + k] = Math.max(hi[i * 3 + k]!, v); } }
    }
  });
  if (once.count) for (let k = 0; k < 3; k++) { lo[many * 3 + k] = B[k]!; hi[many * 3 + k] = B[4 + k]!; }
  const top = boxesOver(lo, hi, items, 1, TOP), trees = [once, ...kinds.map((k) => k.tree)];
  // One after another: the boxes over the places, then each shape's own.
  const firstBox: number[] = [], firstTriangle: number[] = [];
  let box = top.boxes.length / 8, count = 0;
  for (const t of trees) { firstBox.push(box); firstTriangle.push(count); box += t.boxes.length / 8; count += t.count; }
  const boxes = new Float32Array(box * 8), places = new Float32Array(count * 12), shading = new Float32Array(count * 16);
  boxes.set(top.boxes);
  for (let b = 0; b < top.boxes.length; b += 8) if (boxes[b + 7]) { const n = top.order[boxes[b + 3]!]!; boxes[b + 3] = n === many ? -1 : n; boxes[b + 7] = -firstBox[n === many ? 0 : kindOf[n]! + 1]!; }
  trees.forEach((t, n) => {
    const from = firstBox[n]! * 8;
    boxes.set(t.boxes, from); places.set(t.places, firstTriangle[n]! * 12); shading.set(t.shading, firstTriangle[n]! * 16);
    for (let b = from; b < from + t.boxes.length; b += 8) boxes[b + 3]! += boxes[b + 7] ? firstTriangle[n]! : firstBox[n]!;
  });
  return { count, once: once.count, places, shading: withRests(shading, once.count, once.rests), boxes, copies, min: [boxes[0]!, boxes[1]!, boxes[2]!], max: [boxes[4]!, boxes[5]!, boxes[6]!] };
}

/** What `shapes`, traced from this scene, are made of; quick, so a lamp can be turned up without tracing them again. */
export function traceFinish(doc: SceneDoc, shapes: Shapes, only: ReadonlySet<string> | null = null): Finish {
  const { materials, pictures, shine } = traceMaterials(doc, only), { once, places } = shapes;
  const glowing: number[] = [];
  let glow = 0;
  if (shine.some((v) => v > 0)) for (let t = 0; t < once; t++) {
    // What glows in many places lights things too, when light happens to meet it.
    const light = shine[places[t * 12 + 3]!]!;
    if (!light) continue;
    const a = places.subarray(t * 12 + 4, t * 12 + 7), b = places.subarray(t * 12 + 8, t * 12 + 11);
    const size = Math.hypot(a[1]! * b[2]! - a[2]! * b[1]!, a[2]! * b[0]! - a[0]! * b[2]!, a[0]! * b[1]! - a[1]! * b[0]!) / 2;
    if (!size) continue;
    glow += size * light;
    glowing.push(glow, t, 0, 0);
  }
  for (let i = 0; i < glowing.length; i += 4) glowing[i]! /= glow;
  return { materials, pictures, glowing: new Float32Array(glowing), glow };
}

/** Everything about the scene that a ray meets. */
export function traceScene(doc: SceneDoc, geometry: (o: SceneObject) => Geometry | null): Traced {
  const { parts, shapes, crowds } = partsOf(doc, geometry), traced = traceShapes(parts, shapes, crowds);
  return { ...traced, ...traceFinish(doc, traced) };
}

/** The materials in the order of the shown objects, and how bright each glows. With `only`, the others are marked as set aside: for a picture of some of them alone. */
export function traceMaterials(doc: SceneDoc, only: ReadonlySet<string> | null = null): { materials: Float32Array; pictures: string[]; shine: number[] } {
  const objects = doc.objects.filter(solid);
  const materials = new Float32Array(Math.max(1, objects.length) * MAT * 4), pictures: string[] = [], shine: number[] = [];
  objects.forEach((o, i) => {
    const m = o.material ?? DEFAULT_MATERIAL, c = linear(hex(m.colour)), emit = m.emit ?? 0;
    const number = (ref?: string) => { if (!ref) return 0; if (!pictures.includes(ref)) pictures.push(ref); return pictures.indexOf(ref) + 1; }, picture = number(m.texture);
    materials.set([...c, m.metal, m.rough, emit, m.glass ?? 0, m.coat ?? 0, picture, m.cut ? 1 : 0, m.soft ?? 0, m.relief ?? 0], i * MAT * 4);
    if (m.surface) materials.set([...linear(hex(m.surface.colour)), surfaceNumber(m), ...surfacePlace(o)], (i * MAT + 3) * 4);
    if (m.bumps || m.shine || o.hairOf || m.strands) materials.set([number(m.bumps), number(m.shine), o.hairOf || m.strands ? 1 : 0], (i * MAT + 8) * 4);
    if (only && !only.has(o.id)) materials[(i * MAT + 4) * 4 + 3] = 1;
    shine.push(lum(c) * emit);
  });
  return { materials, pictures, shine };
}

/**
 * The lights, four texels each: where it is and its kind (0 sun, 1 point, 2 spot, 3 area); the way it looks and its
 * radius (half its side for an area light; the sun's as the sine of its half angle); its color times its strength (a
 * sun's light on a square metre, else light one way); then an area light's sideways direction and its other half side.
 */
export function traceLights(doc: SceneDoc): { lights: Float32Array; count: number } {
  const all = doc.objects.filter((o) => o.kind === 'light' && o.light && !o.hidden && o.light.power > 0);
  const lights = new Float32Array(Math.max(1, all.length) * 16);
  all.forEach((o, i) => {
    const l = o.light!, through = l.type === 'sun' ? sunThrough(doc.world) : 1, c = linear(hex(l.colour)).map((v) => v * through) as Vec3, size = lightSize(l);
    const kind = { sun: 0, point: 1, spot: 2, area: 3 }[l.type];
    // As the Lit look has it: a lamp spreads its power over a sphere, an area light over the half in front of it.
    const k = kind === 0 ? l.power : l.power / (kind === 3 ? Math.PI : 4 * Math.PI);
    const r = kind === 0 ? Math.sin((Math.max(0.05, size) * Math.PI) / 360) : Math.max(0.0005, (size / 2) * (kind === 3 ? Math.abs(o.scale[0]) : 1));
    const m = matrixOf({ at: [0, 0, 0], turn: o.turn, scale: [1, 1, 1] });
    lights.set([...o.at, kind, ...lookOf(o), r, c[0] * k, c[1] * k, c[2] * k, 0, m[0]!, m[1]!, m[2]!, Math.max(0.0005, (size / 2) * Math.abs(o.scale[1]))], i * 16);
  });
  return { lights, count: all.length };
}

export const SKY: [number, number] = [512, 256];
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a: Vec3): Vec3 => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const smooth = (a: number, b: number, x: number) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** A photographer's studio round the scene: a large soft box above, a tall one at each side, and a low glow behind. */
function studioLight(d: Vec3): Vec3 {
  const box = (n: Vec3, w: number, h: number, edge: number): number => {
    const z = dot(d, n);
    if (z <= 0) return 0;
    const side = unit(Math.abs(n[2]) > 0.9 ? [1, 0, 0] : [-n[1], n[0], 0]);
    const up: Vec3 = [n[1] * side[2] - n[2] * side[1], n[2] * side[0] - n[0] * side[2], n[0] * side[1] - n[1] * side[0]];
    return (1 - smooth(w - edge, w + edge, Math.abs(dot(d, side) / z))) * (1 - smooth(h - edge, h + edge, Math.abs(dot(d, up) / z)));
  };
  const top = 3.2 * box(unit([0.1, -0.15, 1]), 0.75, 0.55, 0.12), left = 2.4 * box(unit([-1, -0.35, 0.35]), 0.28, 0.9, 0.08), right = 1.1 * box(unit([1, 0.25, 0.3]), 0.2, 0.9, 0.08);
  const room = 0.10 + 0.14 * smooth(-0.6, 0.9, d[2]);
  return [room + top + left * 1.04 + right * 0.92, room + top + left + right, room * 1.04 + top * 0.98 + left * 0.94 + right * 1.12];
}

/**
 * The air's own light: the sun's scattered once by the air (blue most) and by haze (forward most), so a high sun gives
 * a blue day and a low one a red evening. Heights in kilometres; below the edge the air fades into ground of a dull gray.
 */
export function dayLight(d: Vec3, sun: Vec3): Vec3 {
  const R = 6360, TOP = 6420, HR = 8, HM = 1.2, BR: Vec3 = [5.8e-3, 13.5e-3, 33.1e-3], BM = 6e-3, OZ: Vec3 = [0.65e-3, 1.88e-3, 0.085e-3];
  const up = Math.max(d[2], 0.002), dir = unit([d[0], d[1], up]);
  const out = (z: number, r: number, to: number) => { const b = r * z; return -b + Math.sqrt(Math.max(0, b * b - r * r + to * to)); };
  const far = out(dir[2], R + 0.05, TOP), N = 24, step = far / N, mu = dot(dir, sun), g = 0.76;
  const pr = (3 / (16 * Math.PI)) * (1 + mu * mu), pm = (3 / (8 * Math.PI)) * (((1 - g * g) * (1 + mu * mu)) / ((2 + g * g) * (1 + g * g - 2 * g * mu) ** 1.5));
  let dr = 0, dm = 0, dz = 0;
  const sr: Vec3 = [0, 0, 0], sm: Vec3 = [0, 0, 0];
  for (let i = 0; i < N; i++) {
    const s = (i + 0.5) * step, p: Vec3 = [dir[0] * s, dir[1] * s, dir[2] * s + R + 0.05], r = Math.hypot(...p), h = r - R;
    const er = Math.exp(-h / HR) * step, em = Math.exp(-h / HM) * step, ez = Math.max(0, 1 - Math.abs(h - 25) / 15) * step;
    dr += er; dm += em; dz += ez;
    const z = dot(p, sun) / r;
    if (z < 0 && r * Math.sqrt(1 - z * z) < R) continue; // the Earth is in the way
    const L = out(z, r, TOP), k = L / 8;
    let lr = 0, lm = 0, lz = 0;
    for (let j = 0; j < 8; j++) { const t = (j + 0.5) * k, q = Math.hypot(p[0] + sun[0] * t, p[1] + sun[1] * t, p[2] + sun[2] * t) - R; lr += Math.exp(-q / HR) * k; lm += Math.exp(-q / HM) * k; lz += Math.max(0, 1 - Math.abs(q - 25) / 15) * k; }
    for (let c = 0; c < 3; c++) { const a = Math.exp(-(BR[c]! * (dr + lr) + BM * 1.1 * (dm + lm) + OZ[c]! * (dz + lz))); sr[c]! += a * er; sm[c]! += a * em; }
  }
  // Light that has bounced more than once is left out by the sum above; a little is added back so evenings are not black.
  const sky = [0, 1, 2].map((c) => 20 * (sr[c]! * BR[c]! * pr * 1.25 + sm[c]! * BM * pm) + 0.004 + 0.02 * Math.max(0, sun[2])) as Vec3;
  if (d[2] >= 0) return sky;
  const ground = 0.18 * (0.3 + 2.2 * Math.max(0, sun[2])), t = 0.6 * smooth(-0.02, -0.55, d[2]);
  return sky.map((v, c) => v * (1 - t) + ground * [1, 0.96, 0.9][c]! * t) as Vec3;
}

/** The way to the scene's first sun, for a day's sky; high in the southwest when there is none. */
export function sunOf(doc: SceneDoc): Vec3 {
  const o = doc.objects.find((x) => x.kind === 'light' && x.light?.type === 'sun' && !x.hidden);
  if (!o) return unit([-0.5, -0.6, 0.8]);
  const d = lookOf(o);
  return [-d[0], -d[1], -d[2]];
}

const skies = new Map<string, Float32Array>();
/** The light from every direction as a picture (across: round from +x; down: from straight up to straight down). */
export function skyPicture(world: SceneDoc['world'], sun: Vec3): Float32Array {
  const kind = world.sky ?? 'plain', { strength } = world, clouds = world.clouds ?? 0;
  // One color all round is one place, so it can change with every moment of a day.
  if (kind === 'plain') return new Float32Array([...lightAround(world), 0]);
  const key = JSON.stringify([kind, strength, ...(kind === 'day' ? [clouds, sun] : [])]), had = skies.get(key);
  if (had) return had;
  const [w, h] = SKY, out = new Float32Array(w * h * 4), clear = kind === 'day' ? dayAll(sun) : null;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const a = ((x + 0.5) / w) * Math.PI * 2, b = ((y + 0.5) / h) * Math.PI, d: Vec3 = [Math.sin(b) * Math.cos(a), Math.sin(b) * Math.sin(a), Math.cos(b)];
    const c = clear ? clouded(clear(y, a), d, sun, clouds) : studioLight(d);
    out.set([c[0] * strength, c[1] * strength, c[2] * strength], (y * w + x) * 4);
  }
  if (skies.size >= 4) skies.delete(skies.keys().next().value!);
  skies.set(key, out);
  return out;
}
/** A day's clear sky by the picture's rows and the way round. It is the same on both sides of the sun, so it is worked out in few places, more of them near the sun, and read between those. */
function dayAll(sun: Vec3): (row: number, round: number) => Vec3 {
  const N = 28, h = SKY[1], way = Math.atan2(sun[1], sun[0]), at = new Float32Array(h * (N + 1) * 3);
  // Further down than this it is all one color.
  const last = Math.min(h - 1, Math.ceil(h / 2 + (h * 0.6) / Math.PI));
  for (let y = 0; y <= last; y++) { const b = ((y + 0.5) / h) * Math.PI; for (let k = 0; k <= N; k++) { const a = way + Math.PI * (k / N) ** 1.6; at.set(dayLight([Math.sin(b) * Math.cos(a), Math.sin(b) * Math.sin(a), Math.cos(b)], sun), (y * (N + 1) + k) * 3); } }
  return (row, round) => {
    let off = Math.abs(round - way) % (Math.PI * 2); if (off > Math.PI) off = Math.PI * 2 - off;
    const u = (off / Math.PI) ** (1 / 1.6) * N, k = Math.min(N - 1, Math.floor(u)), t = u - k, i = (Math.min(row, last) * (N + 1) + k) * 3;
    return [0, 1, 2].map((c) => at[i + c]! * (1 - t) + at[i + 3 + c]! * t) as Vec3;
  };
}

/** How far the camera is focused: as set, or on what stands in the middle of the picture. */
export function focusOf(camera: { focus?: number } | undefined, eye: Vec3, look: Vec3, t: Traced): number {
  if (camera?.focus) return camera.focus;
  return meet(t, eye, look) ?? Math.max(0.1, Math.hypot(...t.min.map((v, k) => (v + t.max[k]!) / 2 - eye[k]!)));
}

/** How far along a ray the first triangle is, by the same walk through the boxes as the shader's. */
export function meet(t: Traced, o: Vec3, d: Vec3): number | null {
  if (!t.count) return null;
  let best = Infinity;
  const stack = [0], B = t.boxes, P = t.places, from = o, way = d, C: Copies = { count: t.copies.length / 8, data: t.copies, key: '' };
  while (stack.length) {
    const b = stack.pop()! * 8;
    // A copy is done with: the ray is the world's again.
    if (b < 0) { o = from; d = way; continue; }
    let near = 0, far = best;
    for (let k = 0; k < 3; k++) { const i = 1 / (d[k] || 1e-20), x = (B[b + k]! - o[k]!) * i, y = (B[b + 4 + k]! - o[k]!) * i; near = Math.max(near, Math.min(x, y)); far = Math.min(far, Math.max(x, y)); }
    if (near > far) continue;
    const first = B[b + 3]!, n = B[b + 7]!;
    if (!n) { stack.push(first, first + 1); continue; }
    if (n < 0) { if (first >= 0) { stack.push(-1); o = fromCopy(C, first, o); d = fromCopy(C, first, d, false); } stack.push(-n); continue; }
    for (let q = first; q < first + n; q++) {
      const p = q * 12, e1 = [P[p + 4]!, P[p + 5]!, P[p + 6]!] as Vec3, e2 = [P[p + 8]!, P[p + 9]!, P[p + 10]!] as Vec3;
      const c: Vec3 = [d[1] * e2[2] - d[2] * e2[1], d[2] * e2[0] - d[0] * e2[2], d[0] * e2[1] - d[1] * e2[0]], det = dot(e1, c);
      if (Math.abs(det) < 1e-20) continue;
      const s: Vec3 = [o[0] - P[p]!, o[1] - P[p + 1]!, o[2] - P[p + 2]!], u = dot(s, c) / det;
      if (u < 0 || u > 1) continue;
      const r: Vec3 = [s[1] * e1[2] - s[2] * e1[1], s[2] * e1[0] - s[0] * e1[2], s[0] * e1[1] - s[1] * e1[0]], v = dot(d, r) / det;
      if (v < 0 || u + v > 1) continue;
      const x = dot(e2, r) / det;
      if (x > 1e-6 && x < best) best = x;
    }
  }
  return best === Infinity ? null : best;
}
