/**
 * Scene to and from glTF 2.0, the open 3D format Blender, three.js, Unity and the rest read and write.
 * Out: one binary `.glb` with the scene's shapes as meshes, their materials (metal and roughness), lights
 * (KHR_lights_punctual, in Blender's units: 683 lumens a watt) and cameras. In: a `.glb` or a `.gltf` with its data
 * inside; each mesh becomes a Scene mesh object, its node's place baked into its corners, with lights and cameras.
 * Animated nodes come in with keys instead (their place, turn and scale at each frame, straight between keys).
 * Things under one node come in as a group, and a group goes out as one.
 * A character goes out as a skeleton with its shapes on it and every frame of its moves; a skinned model comes in as it
 * stands, with bones here where its own are.
 * glTF is y up and Scene is z up (as Blender): (x, y, z) in Scene is (x, z, -y) in glTF.
 */
import type { Baked } from './scene-bake';
import { BROW_ROWS, LOCKS, lighterHair, rowsOf } from './scene-hair';
import { BONE_NAMES, BONE_ON, PERSON_BONES, PERSON_ON, fineBones, headIn, characterAt, jointsNamed, poseOf, skeleton, rigOf, type Character } from './scene-character';
import { gameMoves, type ForGame } from './scene-game';
import { eyesApart, faceShapes, hairRig, type FaceShape } from './scene-game-face';
import { lighterShape } from './scene-lighter';
import { shapeOf } from './scene-modifiers';
import { DEFAULT_ANIMATION, MAX_FRAME, MAX_KEYS, poseAt, type Animation, type Key } from './scene-anim';
import { corners as corners3, DEFAULT_MATERIAL, KIND_NAMES, MAX_MESH_CORNERS, freshGroup, freshId, freshName, withUvs, type Geometry, type LightKind, type Material, type SceneDoc, type SceneObject, type Vec3 } from './scene-format';
import { turnMatrix, turnOf } from './scene-turn';
import { PICTURE, cameraFrame } from './scene-view';

const LUMENS_PER_WATT = 683;
type M3 = number[]; // 3 × 3, rows first
type Quat = [number, number, number, number]; // x y z w

/** A Scene point or direction as glTF has it, and back. */
export const toGl = (v: Vec3): Vec3 => [v[0], v[2], -v[1] || 0];
export const fromGl = (v: Vec3): Vec3 => [v[0], -v[2] || 0, v[1]];

const lin = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const srgb = (c: number) => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);
const hexToLinear = (h: string): Vec3 => [1, 3, 5].map((i) => lin(parseInt(h.slice(i, i + 2), 16) / 255)) as Vec3;
const linearToHex = (c: readonly number[]): string => `#${[0, 1, 2].map((i) => Math.round(Math.min(1, Math.max(0, srgb(c[i] ?? 1))) * 255).toString(16).padStart(2, '0')).join('')}`;

/** The rotation matrix of a quaternion, and back (rows first). */
export function quatToM3([x, y, z, w]: Quat): M3 {
  return [
    1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w),
    2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w),
    2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y),
  ];
}
export function m3ToQuat(m: M3): Quat {
  const [a, b, c, d, e, f, g, h, i] = m as [number, number, number, number, number, number, number, number, number];
  const t = a + e + i;
  let q: Quat;
  if (t > 0) { const s = Math.sqrt(t + 1) * 2; q = [(h - f) / s, (c - g) / s, (d - b) / s, s / 4]; }
  else if (a > e && a > i) { const s = Math.sqrt(1 + a - e - i) * 2; q = [s / 4, (b + d) / s, (c + g) / s, (h - f) / s]; }
  else if (e > i) { const s = Math.sqrt(1 + e - a - i) * 2; q = [(b + d) / s, s / 4, (f + h) / s, (c - g) / s]; }
  else { const s = Math.sqrt(1 + i - a - e) * 2; q = [(c + g) / s, (f + h) / s, s / 4, (d - b) / s]; }
  const l = Math.hypot(...q) || 1;
  return q.map((v) => v / l) as Quat;
}
const mul = (a: M3, b: M3): M3 => [0, 1, 2].flatMap((r) => [0, 1, 2].map((c) => a[r * 3]! * b[c]! + a[r * 3 + 1]! * b[3 + c]! + a[r * 3 + 2]! * b[6 + c]!));
/** Scene → glTF axes, and its inverse. */
const C: M3 = [1, 0, 0, 0, 0, 1, 0, -1, 0];
const CT: M3 = [1, 0, 0, 0, 0, -1, 0, 1, 0];
/** Turns glTF's look (-z) to where a Scene light or camera looks once its axes are changed. */
const LOOK: M3 = [1, 0, 0, 0, 0, 1, 0, -1, 0];

/** A turn as Scene keeps it, from the way a light or camera looks (it is not rolled about its line of sight). */
export function turnFromLook(d: Vec3): Vec3 {
  const l = Math.hypot(...d) || 1;
  const x = (Math.acos(Math.max(-1, Math.min(1, -d[2] / l))) * 180) / Math.PI;
  const z = Math.abs(d[0]) + Math.abs(d[1]) < 1e-9 ? 0 : (Math.atan2(-d[0], d[1]) * 180) / Math.PI;
  return [x, 0, z].map((v) => Math.round(v * 1000) / 1000) as Vec3;
}

// ---- Out ----

interface Writer { bin: number[][]; offset: number; bufferViews: unknown[]; accessors: unknown[] }
/** Numbers for each corner of which most are nothing: only the others are written. */
function addSparse(w: Writer, v: Float32Array, minmax: boolean): number {
  const at: number[] = [], min = [0, 0, 0], max = [0, 0, 0], n = v.length / 3;
  for (let i = 0; i < n; i++) if (Math.abs(v[i * 3]!) + Math.abs(v[i * 3 + 1]!) + Math.abs(v[i * 3 + 2]!) > (minmax ? 2e-5 : 0.004)) at.push(i);
  if (!at.length) at.push(0);
  const values = new Float32Array(at.length * 3); at.forEach((i, j) => { values.set(toGl([v[i * 3]!, v[i * 3 + 1]!, v[i * 3 + 2]!]), j * 3); for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k]!, values[j * 3 + k]!); max[k] = Math.max(max[k]!, values[j * 3 + k]!); } });
  const view = (data: Float32Array | Uint32Array) => { addData(w, data, 'SCALAR', null); w.accessors.pop(); return w.bufferViews.length - 1; };
  w.accessors.push({ componentType: 5126, count: n, type: 'VEC3', ...(minmax ? { min, max } : {}), sparse: { count: at.length, indices: { bufferView: view(Uint32Array.from(at)), componentType: 5125 }, values: { bufferView: view(values) } } });
  return w.accessors.length - 1;
}
function addUvs(w: Writer, uvs: Float32Array): number {
  const at = addData(w, uvs, 'SCALAR', 34962);
  Object.assign(w.accessors[at] as object, { count: uvs.length / 2, type: 'VEC2' });
  return at;
}
function addData(w: Writer, data: Float32Array | Uint32Array, type: 'VEC3' | 'VEC4' | 'SCALAR', target: number | null, minmax = false): number {
  const bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  w.bufferViews.push({ buffer: 0, byteOffset: w.offset, byteLength: bytes.length, ...(target ? { target } : {}) });
  w.bin.push(Array.from(bytes));
  w.offset += bytes.length;
  while (w.offset % 4) { w.bin.push([0]); w.offset += 1; }
  const size = type === 'VEC3' ? 3 : type === 'VEC4' ? 4 : 1;
  const count = data.length / size;
  const acc: Record<string, unknown> = { bufferView: w.bufferViews.length - 1, componentType: data instanceof Float32Array ? 5126 : 5125, count, type };
  if (minmax) {
    const min = new Array<number>(size).fill(Infinity), max = new Array<number>(size).fill(-Infinity);
    for (let i = 0; i < data.length; i++) { min[i % size] = Math.min(min[i % size]!, data[i]!); max[i % size] = Math.max(max[i % size]!, data[i]!); }
    Object.assign(acc, { min, max });
  }
  w.accessors.push(acc);
  return w.accessors.length - 1;
}

/** Whole numbers in two bytes each, which every app reads: a game's file is so much lighter. */
function addShort(w: Writer, data: Uint16Array, type: 'VEC2' | 'SCALAR', target: number): number {
  const view = addBytes(w, new Uint8Array(data.buffer, data.byteOffset, data.byteLength));
  Object.assign(w.bufferViews[view] as object, { target });
  w.accessors.push({ bufferView: view, componentType: 5123, count: data.length / (type === 'VEC2' ? 2 : 1), type, ...(type === 'VEC2' ? { normalized: true } : {}) });
  return w.accessors.length - 1;
}
/** Which bones hold each corner, four to a corner. */
function addJoints(w: Writer, bones: readonly number[]): number {
  const view = addBytes(w, Uint8Array.from(bones));
  Object.assign(w.bufferViews[view] as object, { target: 34962 });
  w.accessors.push({ bufferView: view, componentType: 5121, count: bones.length / 4, type: 'VEC4' });
  return w.accessors.length - 1;
}

/** A picture's bytes as a file has them, and its type (image/png or image/jpeg). */
export interface PictureBytes { bytes: Uint8Array; mime: string }
function addBytes(w: Writer, bytes: Uint8Array): number {
  w.bufferViews.push({ buffer: 0, byteOffset: w.offset, byteLength: bytes.length });
  w.bin.push(Array.from(bytes));
  w.offset += bytes.length;
  while (w.offset % 4) { w.bin.push([0]); w.offset += 1; }
  return w.bufferViews.length - 1;
}

/** Most frames an exported animation is sampled at. */
const MAX_SAMPLES = 10_000;
/** glTF's rotation for an object's turn (a light or camera also turned to look down glTF's -z). */
const rotationOf = (o: Pick<SceneObject, 'kind' | 'turn'>): Quat => {
  const r = mul(mul(C, turnMatrix(o.turn)), CT);
  return m3ToQuat(o.kind === 'light' || o.kind === 'camera' ? mul(r, LOOK) : r);
};
/** An animation being written: its values at these seconds, for nodes one by one or all of a character's bones. */
function writing(w: Writer, seconds: readonly number[]) {
  const times = addData(w, Float32Array.from(seconds), 'SCALAR', null, true), samplers: unknown[] = [], channels: unknown[] = [];
  const add = (node: number, path: string, data: number[], type: 'VEC3' | 'VEC4') => {
    samplers.push({ input: times, output: addData(w, new Float32Array(data), type, null), interpolation: 'LINEAR' });
    channels.push({ sampler: samplers.length - 1, target: { node, path } });
  };
  const addBones = (first: number, all: readonly InGl[][]) => bonesOn(all[0]!.length).forEach((on, b) => {
    // A whole person's back bends along its length, so a few of its bones are also a little nearer to or further from the one below.
    const t = all[0]![b]!.t; if (on < 0 || all.some((k) => Math.hypot(...k[b]!.t.map((v, i) => v - t[i]!)) > 2e-4)) add(first + b, 'translation', all.flatMap((k) => k[b]!.t), 'VEC3');
    let last: Quat | null = null;
    add(first + b, 'rotation', all.flatMap((k) => { let q = k[b]!.r; if (last && q[0] * last[0] + q[1] * last[1] + q[2] * last[2] + q[3] * last[3] < 0) q = q.map((v) => -v) as Quat; last = q; return q; }), 'VEC4');
  });
  return { add, addBones, samplers, channels };
}
/**
 * One glTF animation for the animated objects: their place, turn and scale sampled at every frame of the scene's run,
 * played back in straight lines between them (so Blender's eases come through as they look here).
 */
function animationOf(w: Writer, doc: SceneDoc, animated: readonly { o: SceneObject; node: number }[], people: readonly { c: Character; first: number }[]): unknown {
  const anim = doc.animation ?? DEFAULT_ANIMATION;
  const frames: number[] = [];
  const step = Math.max(1, Math.ceil((anim.end - anim.start + 1) / MAX_SAMPLES));
  for (let f = anim.start; f <= anim.end; f += step) frames.push(f);
  const { add, addBones, samplers, channels } = writing(w, frames.map((f) => (f - anim.start) / anim.fps));
  for (const { c, first } of people) addBones(first, frames.map((f) => bonesInGl(doc, c, f)));
  for (const { o, node } of animated) {
    const t: number[] = [], r: number[] = [], s: number[] = [];
    let last: Quat | null = null;
    for (const f of frames) {
      const p = poseAt(o.keys!, f);
      t.push(...toGl(p.at));
      let q = rotationOf({ kind: o.kind, turn: p.turn });
      // The shorter way round from the last frame's turn, so a turn does not spin the long way.
      if (last && q[0] * last[0] + q[1] * last[1] + q[2] * last[2] + q[3] * last[3] < 0) q = q.map((v) => -v) as Quat;
      last = q;
      r.push(...q);
      s.push(p.scale[0], p.scale[2], p.scale[1]);
    }
    add(node, 'translation', t, 'VEC3');
    add(node, 'rotation', r, 'VEC4');
    if (o.kind !== 'light' && o.kind !== 'camera') add(node, 'scale', s, 'VEC3');
  }
  return { name: 'Animation', samplers, channels };
}

/** A character's bones at a frame, each as it stands from the one it hangs from; null for one that stands as it was built. */
function bonesInGl(doc: SceneDoc, c: Character, frame: number | null): InGl[] {
  const still = frame === null || !(c.moves.length || c.poses.length || c.watch);
  const bones = placedBones(doc, c, frame ?? 0).map((b) => (still ? { p: b.from, turn: [1, 0, 0, 0, 1, 0, 0, 0, 1] } : { p: b.p, turn: b.turn as M3 }));
  return hungInGl(bones);
}
/** Its bones at a frame: a whole person's with its fingers and toes, every other character's as they are. */
function placedBones(doc: SceneDoc, c: Character, frame: number) {
  const anim = doc.animation ?? DEFAULT_ANIMATION, { bones } = characterAt(doc, c, frame, anim), fine = fineBones(c, doc.objects);
  return fine ? fine(poseOf(c, frame, anim.fps), bones) : bones;
}
const bonesOn = (many: number): readonly number[] => (many === PERSON_ON.length ? PERSON_ON : BONE_ON);
type InGl = { t: Vec3; r: Quat };
function hungInGl(bones: readonly { p: Vec3; turn: readonly number[] }[]): InGl[] {
  const hangs = bonesOn(bones.length);
  return bones.map((b, i) => {
    const on = bones[hangs[i]!], back: M3 | null = on ? [0, 3, 6, 1, 4, 7, 2, 5, 8].map((k) => on.turn[k]!) : null;
    const d: Vec3 = on ? [b.p[0] - on.p[0], b.p[1] - on.p[1], b.p[2] - on.p[2]] : b.p, turn = back ? mul(back, b.turn as M3) : b.turn as M3;
    const t: Vec3 = back ? [0, 1, 2].map((r) => back[r * 3]! * d[0] + back[r * 3 + 1]! * d[1] + back[r * 3 + 2]! * d[2]) as Vec3 : d;
    return { t: toGl(t), r: m3ToQuat(mul(mul(C, turn), CT)) };
  });
}

/** The scene as one binary glTF file. Characters stand in it as they were built. Hidden objects are left out. */
export function toGlb(doc: SceneDoc, geometry: (o: SceneObject) => Geometry | null = shapeOf, name = 'Scene', pictures: (ref: string) => PictureBytes | null = () => null, /** Surfaces painted into pictures (scene-bake.ts), by the object's id. */ baked: ReadonlyMap<string, Baked> = new Map(), game: ForGame | null = null): Uint8Array {
  const w: Writer = { bin: [], offset: 0, bufferViews: [], accessors: [] };
  // Pictures on materials go inside the file, each once.
  const images: unknown[] = [], textures: unknown[] = [];
  const textureOf = new Map<string, number | null>();
  const textureFor = (ref: string): number | null => {
    if (textureOf.has(ref)) return textureOf.get(ref)!;
    const got = pictures(ref);
    let index: number | null = null;
    if (got && (got.mime === 'image/png' || got.mime === 'image/jpeg')) {
      images.push({ name: (() => { const last = ref.split('/').pop() ?? ref; try { return decodeURIComponent(last); } catch { return last; } })(), mimeType: got.mime, bufferView: addBytes(w, got.bytes) });
      textures.push({ sampler: 0, source: images.length - 1 });
      index = textures.length - 1;
    }
    textureOf.set(ref, index);
    return index;
  };
  const painted = (name: string, bytes: Uint8Array): number => { images.push({ name, mimeType: bytes[0] === 0xff ? 'image/jpeg' : 'image/png', bufferView: addBytes(w, bytes) }); textures.push({ sampler: 0, source: images.length - 1 }); return textures.length - 1; };
  const meshes: unknown[] = [], materials: unknown[] = [], nodes: unknown[] = [], cameras: unknown[] = [], lights: unknown[] = [];
  const meshOf = new Map<Geometry, number>(), materialOf = new Map<string, number>();
  const animated: { o: SceneObject; node: number }[] = [];
  /** Each group as a node of its own round its objects' nodes, as every 3D app has it. */
  const groups = new Map<string, number[]>(), top: number[] = [];
  // Each character's bones first, as nodes hanging from one another, and the skin its bent shapes share.
  const people: { c: Character; first: number; skin: number; from: Vec3[]; /** A whole person's bones, with its fingers and toes. */ fine: ReturnType<typeof fineBones> }[] = [], skins: unknown[] = [];
  for (const c of doc.characters ?? []) {
    const first = nodes.length, still = bonesInGl(doc, c, null), from = placedBones(doc, c, 0).map((b) => b.from), fine = fineBones(c, doc.objects), names = fine ? PERSON_BONES : BONE_NAMES, hangs = bonesOn(from.length);
    still.forEach((b, i) => nodes.push({ name: names[i], translation: b.t, rotation: b.r, ...(hangs.includes(i) ? { children: hangs.flatMap((on, k) => (on === i ? [first + k] : [])) } : {}) }));
    const undo = addData(w, new Float32Array(from.flatMap((p) => { const [x, y, z] = toGl(p); return [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -x, -y, -z, 1]; })), 'VEC4', null);
    Object.assign(w.accessors[undo] as object, { count: from.length, type: 'MAT4' });
    skins.push({ name: c.name, joints: from.map((_, i) => first + i), inverseBindMatrices: undo });
    people.push({ c, first, skin: skins.length - 1, from, fine });
    groups.set(c.name, hangs.flatMap((on, i) => (on < 0 ? [first + i] : [])));
  }
  for (let o of doc.objects) {
    if (o.hidden) continue;
    const from = o;
    const of = o.group ?? (o.hairOf && doc.objects.find((x) => x.id === o.hairOf)?.group), person = of ? people.find((p) => p.c.name === of) : undefined, rig = person ? (o.hairOf ? hairRig(o, doc.objects) : rigOf(person.c.joints, o, !!person.fine)) : null;
    if (person && rig && 'bone' in rig) {
      const f = person.from[rig.bone]!;
      o = { ...o, at: [o.at[0] - f[0], o.at[1] - f[1], o.at[2] - f[2]] };
      delete o.keys;
    } else if (rig && 'built' in rig) { o = rig.built; delete o.keys; }
    if (o.keys?.length) animated.push({ o, node: nodes.length });
    const [sx, sy, sz] = o.scale;
    const r = mul(mul(C, turnMatrix(o.turn)), CT);
    const node: Record<string, unknown> = { name: o.name, translation: toGl(o.at) };
    if (o.kind === 'light' && o.light) {
      const l = o.light;
      const c = hexToLinear(l.colour);
      const intensity = l.type === 'sun' ? l.power * LUMENS_PER_WATT : (l.power / (l.type === 'area' ? Math.PI : 4 * Math.PI)) * LUMENS_PER_WATT;
      lights.push({ name: o.name, type: l.type === 'sun' ? 'directional' : l.type === 'area' ? 'spot' : l.type, color: c, intensity, ...(l.type === 'spot' ? { spot: { innerConeAngle: 0, outerConeAngle: Math.PI / 8 } } : l.type === 'area' ? { spot: { innerConeAngle: 0, outerConeAngle: Math.PI / 2 } } : {}) });
      node.rotation = m3ToQuat(mul(r, LOOK));
      node.extensions = { KHR_lights_punctual: { light: lights.length - 1 } };
    } else if (o.kind === 'camera' && o.camera) {
      cameras.push({ name: o.name, type: 'perspective', perspective: { yfov: cameraFrame(o.camera.lens, ...PICTURE).fov, aspectRatio: PICTURE[0] / PICTURE[1], znear: 0.1, zfar: 1000 } });
      node.rotation = m3ToQuat(mul(r, LOOK));
      node.camera = cameras.length - 1;
    } else {
      const paint = baked.get(o.id), g = paint?.geometry ?? geometry(o);
      if (!g) continue;
      let mesh = meshOf.get(g);
      const mat = o.material ?? DEFAULT_MATERIAL;
      const key = JSON.stringify(mat) + (paint ? o.id : mat.texture === LOCKS ? o.name : '');
      let material = materialOf.get(key);
      const texture = mat.texture ? textureFor(mat.texture) : null, bumps = mat.bumps ? textureFor(mat.bumps) : null, shine = mat.shine ? textureFor(mat.shine) : null;
      if (material === undefined) {
        materials.push({ name: mat.texture === LOCKS ? o.name : `${o.name} material`, ...(mat.cut ? { alphaMode: 'MASK', alphaCutoff: mat.texture === LOCKS ? 0.35 : 0.5, doubleSided: true } : {}), ...(paint?.normal ? { normalTexture: { index: painted(`${o.name} relief`, paint.normal) } } : bumps !== null && !paint ? { normalTexture: { index: bumps } } : {}),
          pbrMetallicRoughness: paint ? { baseColorTexture: { index: painted(`${o.name} color`, paint.colour) }, metallicRoughnessTexture: { index: painted(`${o.name} finish`, paint.finish) } } : { baseColorFactor: [...hexToLinear(mat.colour), 1], metallicFactor: mat.metal, roughnessFactor: mat.rough, ...(texture !== null ? { baseColorTexture: { index: texture } } : {}), ...(shine !== null ? { metallicRoughnessTexture: { index: shine } } : {}) }, ...(mat.emit ? { emissiveFactor: hexToLinear(mat.colour) } : {}), ...(mat.emit || mat.glass || mat.coat ? { extensions: {
          ...(mat.emit ? { KHR_materials_emissive_strength: { emissiveStrength: mat.emit } } : {}),
          ...(mat.glass ? { KHR_materials_transmission: { transmissionFactor: mat.glass }, KHR_materials_volume: { thicknessFactor: 1 } } : {}),
          ...(mat.coat ? { KHR_materials_clearcoat: { clearcoatFactor: mat.coat, clearcoatRoughnessFactor: 0.1 } } : {}),
        } } : {}) });
        material = materials.length - 1;
        materialOf.set(key, material);
      }
      if (mesh === undefined || (meshes[mesh] as { primitives: { material: number }[] }).primitives[0]!.material !== material) {
        const eyes = person ? eyesApart(from, g) : null, holds = rig && 'holds' in rig && !eyes ? rig.holds : null, uvs = texture !== null || bumps !== null || shine !== null || !!paint;
        const write = (g: Geometry, more: object, faced?: FaceShape[]) => {
          const less = !game || !person ? null : o.hairOf ? lighterHair(g, rowsOf(o.mesh!)) : from.person?.part === 'brows' ? lighterHair(g, BROW_ROWS, [0, 2, 4]) : null, was = (i: number) => (less ? less.keeps[i]! : i) * 3, count = less ? less.keeps.length : g.positions.length / 3, kept = (from: Float32Array, wide: number): Float32Array => (less ? Float32Array.from({ length: count * wide }, (_, i) => from[less.keeps[Math.floor(i / wide)]! * wide + (i % wide)]!) : from);
          const p = new Float32Array(count * 3), n = new Float32Array(count * 3);
          for (let to = 0; to < p.length; to += 3) {
            const i = was(to / 3);
            p.set(toGl([g.positions[i]!, g.positions[i + 1]!, g.positions[i + 2]!]), to);
            // Hair's say how much light reaches it by their length: a file's are one long.
            const a = g.normals[i]!, b = g.normals[i + 1]!, c = g.normals[i + 2]!, l = o.hairOf ? Math.hypot(a, b, c) || 1 : 1;
            n.set(toGl([a / l, b / l, c / l]), to);
          }
          const pos = addData(w, p, 'VEC3', 34962, true), nor = addData(w, n, 'VEC3', 34962), corners = less?.indices ?? Uint32Array.from(g.indices), idx = game && count < 65535 ? addShort(w, Uint16Array.from(corners), 'SCALAR', 34963) : addData(w, corners, 'SCALAR', 34963);
          const attributes: Record<string, number> = { POSITION: pos, NORMAL: nor };
          if (uvs) { const on = kept(withUvs(g).uvs!, 2); attributes.TEXCOORD_0 = game && on.every((v) => v >= 0 && v <= 1) ? addShort(w, Uint16Array.from(on, (v) => Math.round(v * 65535)), 'VEC2', 34962) : addUvs(w, on); }
          if (holds) {
            const js: number[] = [], ws: number[] = [];
            for (let c = 0; c < count; c++) {
              const i = was(c);
              // A person's fingers hang on the hand here: a bone holds a corner once, with all that they hold of it.
              const h = holds(g.positions[i]!, g.positions[i + 1]!, g.positions[i + 2]!, i / 3), each = new Map<number, number>();
              h.bones.forEach((b, k) => { if (h.holds[k]) each.set(b, (each.get(b) ?? 0) + h.holds[k]!); });
              const had = [...each];
              for (let k = 0; k < 4; k++) { js.push(had[k]?.[0] ?? 0); ws.push(had[k]?.[1] ?? 0); }
            }
            attributes.JOINTS_0 = addJoints(w, js);
            attributes.WEIGHTS_0 = addData(w, new Float32Array(ws), 'VEC4', 34962);
          }
          const targets = faced?.map((s) => ({ POSITION: addSparse(w, kept(s.at, 3), true), ...(s.ways ? { NORMAL: addSparse(w, kept(s.ways, 3), false) } : {}) }));
          meshes.push({ name: KIND_NAMES[o.kind], primitives: [{ attributes, indices: idx, material, ...(targets?.length ? { targets } : {}) }], ...(targets?.length ? { extras: { targetNames: faced!.map((s) => s.name) } } : {}), ...more });
        };
        // Each eye turns by itself, about the middle of its ball, under the head.
        if (eyes && person) {
          const at = headIn(!!person.fine), head = nodes[person.first + at] as { children?: number[] }, f = person.from[at]!;
          for (const e of eyes) { write(e.shape, {}); nodes.push({ name: e.name, translation: toGl([e.at[0] - f[0], e.at[1] - f[1], e.at[2] - f[2]]), mesh: meshes.length - 1 }); head.children = [...(head.children ?? []), nodes.length - 1]; }
          continue;
        }
        // A copy for far away is a mesh no node shows; the one it stands in for says which (`extras.lighter`).
        const faced = game && person ? faceShapes(from, g, doc.objects) : [], light = game?.lighter && !o.hairOf ? lighterShape(uvs ? withUvs(g) : g, game.lighter, uvs) : null;
        write(g, light ? { extras: { lighter: meshes.length + 1, ...(faced.length ? { targetNames: faced.map((s) => s.name) } : {}) } } : {}, faced);
        if (light) write(light, {});
        mesh = meshes.length - (light ? 2 : 1);
        meshOf.set(g, mesh);
      }
      if (o.copies) {
        // What stands in many places is one mesh, with a node for each place: every app that reads glTF knows that.
        const D = o.copies.data, first = nodes.length;
        for (let i = 0; i < o.copies.count; i++) { const [x, y, z, t, a, b, c, size] = D.subarray(i * 8, i * 8 + 8) as unknown as number[]; nodes.push({ mesh, translation: toGl([a!, b!, c!]).map(short), rotation: [x!, z!, -y!, t!].map(short), scale: [size!, size!, size!].map(short) }); }
        node.children = Array.from({ length: o.copies.count }, (_, i) => first + i);
      } else node.mesh = mesh;
      if (person && rig && 'holds' in rig) node.skin = person.skin;
      node.rotation = m3ToQuat(r);
      node.scale = [sx, sz, sy];
    }
    nodes.push(node);
    if (person && rig && 'bone' in rig) { const bone = nodes[person.first + rig.bone] as { children?: number[] }; bone.children = [...(bone.children ?? []), nodes.length - 1]; continue; }
    const beside = of ? groups.get(of) : top;
    if (beside) beside.push(nodes.length - 1); else groups.set(of!, [nodes.length - 1]);
  }
  for (const [group, children] of groups) { nodes.push({ name: group, children }); top.push(nodes.length - 1); }
  const moving = game ? [] : people.filter(({ c }) => c.moves.length || c.poses.length || c.watch);
  const animations = animated.length || moving.length ? [animationOf(w, doc, animated, moving)] : [];
  // For a game, each move is an animation of its own, by its name.
  if (game) for (const { c, first, fine } of people) for (const m of gameMoves(c, game)) {
    const { addBones, samplers, channels } = writing(w, m.seconds);
    addBones(first, m.seconds.map((t) => { const { pose, at } = m.at(t); const { bones } = skeleton(c, pose, { at, turn: 0 }); return hungInGl(fine ? fine(pose, bones) : bones); }));
    animations.push({ name: people.length > 1 ? `${c.name}: ${m.name}` : m.name, samplers, channels, extras: { loop: m.loop, ...(m.pace ? { pace: m.pace } : {}) } });
  }
  const used = lights.length ? ['KHR_lights_punctual'] : [];
  used.push(...new Set(materials.flatMap((m) => Object.keys((m as { extensions?: object }).extensions ?? {}))));
  const json = {
    asset: { version: '2.0', generator: 'Mobius 3D' },
    ...(used.length ? { extensionsUsed: used } : {}),
    scene: 0, scenes: [{ name, nodes: top }], nodes,
    ...(meshes.length ? { meshes, materials } : {}),
    ...(skins.length ? { skins } : {}),
    ...(images.length ? { images, textures, samplers: [{ magFilter: 9729, minFilter: 9987, wrapS: 10497, wrapT: 10497 }] } : {}),
    ...(animations.length ? { animations } : {}),
    ...(w.offset ? { accessors: w.accessors, bufferViews: w.bufferViews, buffers: [{ byteLength: w.offset }] } : {}),
    ...(cameras.length ? { cameras } : {}),
    ...(lights.length ? { extensions: { KHR_lights_punctual: { lights } } } : {}),
  };
  let text = new TextEncoder().encode(JSON.stringify(json));
  const pad = (4 - (text.length % 4)) % 4;
  if (pad) { const t = new Uint8Array(text.length + pad).fill(0x20); t.set(text); text = t; }
  const binLength = w.offset;
  const total = 12 + 8 + text.length + (binLength ? 8 + binLength : 0);
  const out = new Uint8Array(total);
  const view = new DataView(out.buffer);
  view.setUint32(0, 0x46546c67, true); view.setUint32(4, 2, true); view.setUint32(8, total, true);
  view.setUint32(12, text.length, true); view.setUint32(16, 0x4e4f534a, true); out.set(text, 20);
  if (binLength) {
    const at = 20 + text.length;
    view.setUint32(at, binLength, true); view.setUint32(at + 4, 0x004e4942, true);
    let o = at + 8;
    for (const part of w.bin) { out.set(part, o); o += part.length; }
  }
  return out;
}

// ---- In ----

interface GltfJson {
  scene?: number; scenes?: { nodes?: number[] }[];
  nodes?: { name?: string; children?: number[]; matrix?: number[]; translation?: number[]; rotation?: number[]; scale?: number[]; mesh?: number; skin?: number; camera?: number; extensions?: { KHR_lights_punctual?: { light?: number } } }[];
  skins?: { joints?: number[]; inverseBindMatrices?: number }[];
  meshes?: { name?: string; primitives?: { attributes?: Record<string, number>; indices?: number; material?: number; mode?: number }[] }[];
  materials?: { name?: string; pbrMetallicRoughness?: { baseColorFactor?: number[]; metallicFactor?: number; roughnessFactor?: number; baseColorTexture?: { index?: number }; metallicRoughnessTexture?: { index?: number } }; normalTexture?: { index?: number }; emissiveFactor?: number[]; extensions?: { KHR_materials_emissive_strength?: { emissiveStrength?: number }; KHR_materials_transmission?: { transmissionFactor?: number }; KHR_materials_clearcoat?: { clearcoatFactor?: number } } }[];
  accessors?: { bufferView?: number; byteOffset?: number; componentType: number; count: number; type: string; normalized?: boolean }[];
  textures?: { source?: number }[];
  images?: { name?: string; mimeType?: string; bufferView?: number; uri?: string }[];
  bufferViews?: { buffer: number; byteOffset?: number; byteLength: number; byteStride?: number }[];
  buffers?: { byteLength: number; uri?: string }[];
  cameras?: { type?: string; perspective?: { yfov?: number; aspectRatio?: number } }[];
  animations?: { name?: string; samplers?: { input: number; output: number; interpolation?: string }[]; channels?: { sampler: number; target?: { node?: number; path?: string } }[] }[];
  extensions?: { KHR_lights_punctual?: { lights?: { name?: string; type?: string; color?: number[]; intensity?: number }[] } };
}

/** Column-major 4 × 4, as glTF writes `matrix`. */
type M4 = number[];
function trs(n: NonNullable<GltfJson['nodes']>[number]): M4 {
  if (n.matrix?.length === 16) return n.matrix;
  const [x, y, z, w] = (n.rotation?.length === 4 ? n.rotation : [0, 0, 0, 1]) as Quat;
  const r = quatToM3([x, y, z, w]);
  const [sx, sy, sz] = n.scale?.length === 3 ? n.scale : [1, 1, 1];
  const t = n.translation?.length === 3 ? n.translation : [0, 0, 0];
  return [r[0]! * sx!, r[3]! * sx!, r[6]! * sx!, 0, r[1]! * sy!, r[4]! * sy!, r[7]! * sy!, 0, r[2]! * sz!, r[5]! * sz!, r[8]! * sz!, 0, t[0]!, t[1]!, t[2]!, 1];
}
function mul4(a: M4, b: M4): M4 {
  const out = new Array<number>(16).fill(0);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) out[c * 4 + r]! += a[k * 4 + r]! * b[c * 4 + k]!;
  return out;
}
const point = (m: M4, p: Vec3): Vec3 => [0, 1, 2].map((r) => m[r]! * p[0] + m[4 + r]! * p[1] + m[8 + r]! * p[2] + m[12 + r]!) as Vec3;
const direction = (m: M4, p: Vec3): Vec3 => [0, 1, 2].map((r) => m[r]! * p[0] + m[4 + r]! * p[1] + m[8 + r]! * p[2]) as Vec3;

/** The JSON and the binary chunk of a `.glb`, or the JSON of a `.gltf` (its buffers as `data:` links). */
export function readGltfFile(bytes: Uint8Array): { json: GltfJson; buffers: Uint8Array[] } {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let json: GltfJson;
  let bin: Uint8Array | null = null;
  if (bytes.length >= 20 && view.getUint32(0, true) === 0x46546c67) {
    const jsonLength = view.getUint32(12, true);
    json = JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + jsonLength))) as GltfJson;
    const at = 20 + jsonLength;
    if (at + 8 <= bytes.length && view.getUint32(at + 4, true) === 0x004e4942) bin = bytes.subarray(at + 8, at + 8 + view.getUint32(at, true));
  } else json = JSON.parse(new TextDecoder().decode(bytes)) as GltfJson;
  const buffers = (json.buffers ?? []).map((b, i) => {
    if (!b.uri) { if (i === 0 && bin) return bin; throw new Error('This glTF file has data missing.'); }
    const m = /^data:[^,]*;base64,(.*)$/.exec(b.uri);
    if (!m) throw new Error('This glTF file keeps its data in a separate file: export it as one .glb file instead.');
    return Uint8Array.from(atob(m[1]!), (ch) => ch.charCodeAt(0));
  });
  return { json, buffers };
}

function readAccessor(json: GltfJson, buffers: Uint8Array[], index: number, width: number): number[] {
  const a = json.accessors?.[index];
  if (!a) throw new Error('This glTF file is missing a part.');
  const out = new Array<number>(a.count * width);
  if (a.bufferView === undefined) return out.fill(0);
  const v = json.bufferViews![a.bufferView]!;
  const data = buffers[v.buffer]!;
  const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const size = ({ 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 } as Record<number, number>)[a.componentType] ?? 4;
  const stride = v.byteStride || size * width;
  const base = (v.byteOffset ?? 0) + (a.byteOffset ?? 0);
  for (let i = 0; i < a.count; i++) for (let k = 0; k < width; k++) {
    const at = base + i * stride + k * size;
    out[i * width + k] = a.componentType === 5126 ? dv.getFloat32(at, true) : a.componentType === 5125 ? dv.getUint32(at, true) : a.componentType === 5123 ? dv.getUint16(at, true) : a.componentType === 5121 ? dv.getUint8(at) : a.componentType === 5122 ? dv.getInt16(at, true) : dv.getInt8(at);
  }
  return out;
}

const round4 = (v: number) => Math.round(v * 10000) / 10000;

/** Frames a second for animation brought in (glTF keeps seconds; 3D's own films are 24 unless changed). */
const GLTF_FPS = 24;
type Path = 'translation' | 'rotation' | 'scale';
/** One node's moving parts: for each of place, turn and scale, its times (seconds) and values, and how it goes between. */
type Track = Partial<Record<Path, { times: number[]; values: number[]; width: number; step: boolean; cubic: boolean }>>;

/** Every animated node's tracks, from all the file's animations (the first one to move a part of a node wins). */
function tracksOf(json: GltfJson, buffers: Uint8Array[]): Map<number, Track> {
  const out = new Map<number, Track>();
  for (const a of json.animations ?? []) {
    for (const ch of a.channels ?? []) {
      const node = ch.target?.node, path = ch.target?.path as Path | undefined;
      const sm = a.samplers?.[ch.sampler];
      if (node === undefined || !sm || (path !== 'translation' && path !== 'rotation' && path !== 'scale')) continue;
      const track = out.get(node) ?? {};
      if (track[path]) continue;
      const width = path === 'rotation' ? 4 : 3;
      try {
        const times = readAccessor(json, buffers, sm.input, 1);
        const cubic = sm.interpolation === 'CUBICSPLINE';
        const values = readAccessor(json, buffers, sm.output, width);
        if (!times.length || values.length < times.length * width * (cubic ? 3 : 1)) continue;
        track[path] = { times, values, width, step: sm.interpolation === 'STEP', cubic };
        out.set(node, track);
      } catch { /* a broken channel is left out */ }
    }
  }
  return out;
}

/** A track's value at `t` seconds: straight between its keys (a turn the short way round), held before and after. */
function sample(tr: NonNullable<Track[Path]>, t: number): number[] {
  const { times, values, width, step, cubic } = tr;
  const at = (i: number) => { const o = cubic ? (i * 3 + 1) * width : i * width; return values.slice(o, o + width); };
  if (t <= times[0]!) return at(0);
  const n = times.length;
  if (t >= times[n - 1]!) return at(n - 1);
  let i = 0;
  while (i + 1 < n - 1 && times[i + 1]! <= t) i++;
  const a = at(i), b = at(i + 1);
  if (step) return a;
  const f = (t - times[i]!) / ((times[i + 1]! - times[i]!) || 1);
  if (width === 4 && a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]! + a[3]! * b[3]! < 0) for (let k = 0; k < 4; k++) b[k] = -b[k]!;
  const out = a.map((v, k) => v + (b[k]! - v) * f);
  if (width === 4) { const l = Math.hypot(...out) || 1; return out.map((v) => v / l); }
  return out;
}

/** Whether `k` lies on the straight way from `a` to `b` (as close as a tenth of a millimetre or a hundredth of a degree). */
function onTheWay(a: Key, k: Key, b: Key): boolean {
  const f = (k.frame - a.frame) / (b.frame - a.frame);
  const near = (x: Vec3, y: Vec3, z: Vec3, tol: number) => [0, 1, 2].every((i) => Math.abs(x[i]! + (z[i]! - x[i]!) * f - y[i]!) <= tol);
  return near(a.at, k.at, b.at, 1e-4) && near(a.turn, k.turn, b.turn, 0.01) && near(a.scale, k.scale, b.scale, 1e-4);
}

/** A number of a copy's place as the file has it: a tenth of a millimetre is enough. */
const short = (v: number) => Math.round(v * 1e4) / 1e4;
/** Most things a file may bring in: a forest's every tree would be an object of its own. */
const MOST_THINGS = 4000;
/** Keys at every frame thinned to those a straight line between them does not already give, at most MAX_KEYS. */
export function thinKeys(keys: Key[]): Key[] {
  if (keys.length < 3) return keys;
  const kept: Key[] = [keys[0]!];
  let from = 0;
  for (let i = 1; i < keys.length - 1; i++) {
    // Kept unless every frame from the last kept key to the next one lies on the straight way.
    let straight = true;
    for (let j = from + 1; j <= i && straight; j++) straight = onTheWay(keys[from]!, keys[j]!, keys[i + 1]!);
    if (!straight) { kept.push(keys[i]!); from = i; }
  }
  kept.push(keys[keys.length - 1]!);
  if (kept.length <= MAX_KEYS) return kept;
  const every = Math.ceil(kept.length / MAX_KEYS);
  return kept.filter((_, i) => i % every === 0 || i === kept.length - 1).slice(-MAX_KEYS);
}

/** A turn read as Scene keeps it, as near as can be to the turn before it (so a spin does not jump back a whole turn). */
function nearTurn(t: Vec3, before: Vec3 | null): Vec3 {
  const out = t.map((v) => round4(v)) as Vec3;
  if (before) for (let i = 0; i < 3; i++) out[i] = round4(out[i]! + 360 * Math.round((before[i]! - out[i]!) / 360));
  return out.map((v) => (Object.is(v, -0) ? 0 : v)) as Vec3;
}

/**
 * The objects in a glTF file, to add to a scene beside `existing` (for fresh ids and names). Meshes come in with their
 * node's place baked into their corners and their middle as their place. Base colour pictures come back in `pictures`.
 */
/** A picture inside a glTF file, brought in to keep with the scene; materials name it `gltf-picture:<n>` until it is kept. */
export interface GltfPicture extends PictureBytes { name: string }
export const GLTF_PICTURE = 'gltf-picture:';

export function fromGltf(bytes: Uint8Array, existing: readonly SceneObject[] = []): { objects: SceneObject[]; skipped: string[]; pictures: GltfPicture[]; animation: Animation | null; characters: Character[]; /** Objects whose roughness (green) and metal (blue) are a picture in the file, which an object here has one of each for. */ finishes: { id: string; picture: PictureBytes }[] } {
  const { json, buffers } = readGltfFile(bytes);
  const pictures: GltfPicture[] = [], finishes: { id: string; picture: PictureBytes }[] = [];
  const pictureOf = new Map<number, number | null>();
  const bytesOf = (source: number): PictureBytes | null => {
    const img = json.images?.[source];
    try {
      if (img?.bufferView !== undefined) {
        const v = json.bufferViews![img.bufferView]!, b = buffers[v.buffer]!;
        return { mime: img.mimeType ?? '', bytes: b.slice(v.byteOffset ?? 0, (v.byteOffset ?? 0) + v.byteLength) };
      }
      const m = img?.uri && /^data:([^;,]*)[^,]*;base64,(.*)$/.exec(img.uri);
      return m ? { mime: m[1]!, bytes: Uint8Array.from(atob(m[2]!), (c) => c.charCodeAt(0)) } : null;
    } catch { return null; }
  };
  /** The picture a material's base colour texture shows, as a `gltf-picture:` name, or undefined. */
  const pictureFor = (textureIndex: number | undefined): string | undefined => {
    const source = textureIndex === undefined ? undefined : json.textures?.[textureIndex]?.source;
    if (source === undefined) return undefined;
    if (!pictureOf.has(source)) {
      const img = json.images?.[source], got = bytesOf(source);
      if (got && (got.mime === 'image/png' || got.mime === 'image/jpeg')) {
        const ext = got.mime === 'image/png' ? 'png' : 'jpg';
        const base = (img?.name || `Picture ${pictures.length + 1}`).replace(/[\\/:*?"<>|]+/g, ' ').replace(/\.(png|jpe?g)$/i, '').trim().slice(0, 60) || 'Picture';
        pictures.push({ ...got, name: `${base}.${ext}` });
        pictureOf.set(source, pictures.length - 1);
      } else pictureOf.set(source, null);
    }
    const at = pictureOf.get(source);
    return at === null || at === undefined ? undefined : `${GLTF_PICTURE}${at}`;
  };
  const all: SceneObject[] = [...existing];
  const made: SceneObject[] = [];
  const skipped: string[] = [];
  const add = (o: Omit<SceneObject, 'id' | 'name'>, name: string) => {
    const obj = { ...o, id: freshId(all), name: freshName(all, (name || KIND_NAMES[o.kind]).slice(0, 80)) } as SceneObject;
    all.push(obj);
    made.push(obj);
  };
  const lights = json.extensions?.KHR_lights_punctual?.lights ?? [];
  const tracks = tracksOf(json, buffers);
  let lastFrame = 0;
  /**
   * An animated node's keys, one a frame thinned to the ones that matter: where its parent (as the file first places
   * it) and its own moving place, turn and scale put it, as Scene keeps a place, turn and scale. A light or camera
   * is turned to look where the node looks.
   */
  const keysOf = (n: NonNullable<GltfJson['nodes']>[number], track: Track, parent: M4, looks: boolean): Key[] => {
    const end = Math.max(...(['translation', 'rotation', 'scale'] as const).map((p) => track[p]?.times.at(-1) ?? 0));
    const frames = Math.min(MAX_FRAME - 1, Math.round(end * GLTF_FPS));
    const keys: Key[] = [];
    let before: Vec3 | null = null;
    for (let f = 0; f <= frames; f++) {
      const t = f / GLTF_FPS;
      const m = mul4(parent, trs({
        translation: track.translation ? sample(track.translation, t) : n.translation,
        rotation: track.rotation ? sample(track.rotation, t) : n.rotation,
        scale: track.scale ? sample(track.scale, t) : n.scale,
        ...(n.matrix && !track.translation && !track.rotation && !track.scale ? { matrix: n.matrix } : {}),
      }));
      const at = fromGl(point(m, [0, 0, 0])).map(round4) as Vec3;
      let turn: Vec3, scale: Vec3 = [1, 1, 1];
      if (looks) turn = turnFromLook(fromGl(direction(m, [0, 0, -1])));
      else {
        // The node's turn and scale in 3D's axes: CT · M · C, split into a turn and a size along each axis.
        const g: M3 = [0, 1, 2].flatMap((r) => [0, 1, 2].map((c) => m[c * 4 + r]!));
        const w = mul(mul(CT, g), C);
        scale = [0, 1, 2].map((c) => Math.hypot(w[c]!, w[3 + c]!, w[6 + c]!) || 1) as Vec3;
        const det = w[0]! * (w[4]! * w[8]! - w[5]! * w[7]!) - w[1]! * (w[3]! * w[8]! - w[5]! * w[6]!) + w[2]! * (w[3]! * w[7]! - w[4]! * w[6]!);
        if (det < 0) scale[0] = -scale[0];
        const r = w.map((v, i) => v / scale[i % 3]!) as Parameters<typeof turnOf>[0];
        turn = turnOf(r);
        scale = scale.map(round4) as Vec3;
      }
      turn = nearTurn(turn, before);
      before = turn;
      keys.push({ frame: f + 1, at, turn, scale, ease: 'linear' });
    }
    lastFrame = Math.max(lastFrame, frames + 1);
    return thinKeys(keys);
  };
  // Where every node stands, for the bones of skinned models.
  const stands = new Map<number, M4>();
  const stand = (index: number, parent: M4, depth: number) => { const n = json.nodes?.[index]; if (!n || depth > 200 || stands.has(index)) return; const m = mul4(parent, trs(n)); stands.set(index, m); for (const c of n.children ?? []) stand(c, m, depth + 1); };
  const under = new Set((json.nodes ?? []).flatMap((n) => n.children ?? []));
  (json.nodes ?? []).forEach((_, i) => { if (!under.has(i)) stand(i, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], 0); });
  /** The bones that made objects hang on, by the object's id. */
  const skinned = new Map<string, number>(), characters: Character[] = [];
  /** A skinned mesh's corners where its bones hold them as the file stands; null when it cannot be read. */
  const onBones = (skin: number, attributes: Record<string, number>, raw: number[]): number[] | null => {
    const s = json.skins?.[skin];
    if (!s?.joints?.length || attributes.JOINTS_0 === undefined || attributes.WEIGHTS_0 === undefined) return null;
    const undo = s.inverseBindMatrices !== undefined ? readAccessor(json, buffers, s.inverseBindMatrices, 16) : null;
    const now = s.joints.map((j, i) => { const m = stands.get(j) ?? [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]; return undo ? mul4(m, undo.slice(i * 16, i * 16 + 16)) : m; });
    const js = readAccessor(json, buffers, attributes.JOINTS_0, 4), ws = readAccessor(json, buffers, attributes.WEIGHTS_0, 4), out = new Array<number>(raw.length);
    for (let i = 0; i < raw.length / 3; i++) {
      const p: Vec3 = [raw[i * 3]!, raw[i * 3 + 1]!, raw[i * 3 + 2]!], q: Vec3 = [0, 0, 0];
      let sum = 0;
      for (let k = 0; k < 4; k++) { const v = ws[i * 4 + k]!, m = now[js[i * 4 + k]!]; if (!v || !m) continue; const r = point(m, p); for (let x = 0; x < 3; x++) q[x]! += r[x]! * v; sum += v; }
      for (let x = 0; x < 3; x++) out[i * 3 + x] = sum ? q[x]! / sum : p[x]!;
    }
    return out;
  };
  let over = false;
  const visit = (index: number, parent: M4, depth: number) => {
    const n = json.nodes?.[index];
    if (!n || depth > 64) return;
    if (made.length >= MOST_THINGS) { over ||= !!skipped.push(`all after the first ${MOST_THINGS.toLocaleString()} things`); return; }
    const track = tracks.get(index);
    const m = mul4(parent, trs(n));
    // An animated node's mesh keeps its own corners, moved by its keys; any other's has its place baked in.
    const meshKeys = track && n.mesh !== undefined ? keysOf(n, track, parent, false) : null;
    const corners: M4 = meshKeys ? [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] : m;
    if (n.mesh !== undefined) {
      const mesh = json.meshes?.[n.mesh];
      (mesh?.primitives ?? []).forEach((p, k) => {
        const label = `${n.name || mesh?.name || 'Mesh'}${(mesh?.primitives?.length ?? 0) > 1 ? ` ${k + 1}` : ''}`;
        if ((p.mode ?? 4) !== 4 || p.attributes?.POSITION === undefined) { skipped.push(`${label} (not triangles)`); return; }
        // A skinned mesh stands where its bones have it, whatever node it is under.
        const flat = readAccessor(json, buffers, p.attributes.POSITION, 3), bent = n.skin !== undefined ? onBones(n.skin, p.attributes, flat) : null, raw = bent ?? flat;
        if (raw.length / 3 > MAX_MESH_CORNERS) { skipped.push(`${label} (more than ${MAX_MESH_CORNERS.toLocaleString()} corners)`); return; }
        const indices = p.indices !== undefined ? readAccessor(json, buffers, p.indices, 1) : Array.from({ length: raw.length / 3 }, (_, i) => i);
        const positions: number[] = [];
        const min: Vec3 = [Infinity, Infinity, Infinity], max: Vec3 = [-Infinity, -Infinity, -Infinity];
        for (let i = 0; i < raw.length; i += 3) {
          const q = fromGl(bent ? [raw[i]!, raw[i + 1]!, raw[i + 2]!] : point(corners, [raw[i]!, raw[i + 1]!, raw[i + 2]!]));
          positions.push(...q);
          for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k]!, q[k]!); max[k] = Math.max(max[k]!, q[k]!); }
        }
        const mid: Vec3 = meshKeys ? [0, 0, 0] : [0, 1, 2].map((k) => round4((min[k]! + max[k]!) / 2)) as Vec3;
        const about = corners3(positions.map((v, i) => v - mid[i % 3]!));
        // A mirroring node turns the triangles inside out: put them back the right way round.
        const det = corners[0]! * (corners[5]! * corners[10]! - corners[9]! * corners[6]!) - corners[4]! * (corners[1]! * corners[10]! - corners[9]! * corners[2]!) + corners[8]! * (corners[1]! * corners[6]! - corners[5]! * corners[2]!);
        if (!bent && det < 0) for (let t = 0; t + 2 < indices.length; t += 3) [indices[t + 1], indices[t + 2]] = [indices[t + 2]!, indices[t + 1]!];
        const gm = p.material !== undefined ? json.materials?.[p.material] : undefined;
        const pbr = gm?.pbrMetallicRoughness;
        const material: Material = {
          colour: pbr?.baseColorFactor ? linearToHex(pbr.baseColorFactor) : DEFAULT_MATERIAL.colour,
          metal: Math.min(1, Math.max(0, pbr?.metallicFactor ?? 1)),
          rough: Math.min(1, Math.max(0, pbr?.roughnessFactor ?? 1)),
        };
        const emit = gm?.emissiveFactor && Math.max(...gm.emissiveFactor) > 0 ? Math.min(10, Math.max(...gm.emissiveFactor) * (gm.extensions?.KHR_materials_emissive_strength?.emissiveStrength ?? 1)) : 0;
        if (emit > 0) material.emit = round4(emit);
        const glass = gm?.extensions?.KHR_materials_transmission?.transmissionFactor ?? 0, coat = gm?.extensions?.KHR_materials_clearcoat?.clearcoatFactor ?? 0;
        if (glass > 0) material.glass = round4(Math.min(1, glass));
        if (coat > 0) material.coat = round4(Math.min(1, coat));
        const texture = pictureFor(pbr?.baseColorTexture?.index);
        if (texture) material.texture = texture;
        const bumps = pictureFor(gm?.normalTexture?.index);
        if (bumps) material.bumps = bumps;
        let uvs: number[] | undefined;
        if ((texture || bumps) && p.attributes.TEXCOORD_0 !== undefined) {
          const a = json.accessors?.[p.attributes.TEXCOORD_0];
          const scale = a?.componentType === 5121 ? 1 / 255 : a?.componentType === 5123 ? 1 / 65535 : 1;
          const got = readAccessor(json, buffers, p.attributes.TEXCOORD_0, 2);
          if (got.length === (raw.length / 3) * 2) uvs = got.map((v) => Math.round(v * scale * 1e5) / 1e5);
        }
        const pose = meshKeys?.[0];
        add({ kind: 'mesh', at: pose?.at ?? mid, turn: pose?.turn ?? [0, 0, 0], scale: pose?.scale ?? [1, 1, 1], ...(meshKeys && meshKeys.length > 1 ? { keys: meshKeys } : {}), material, smooth: true, mesh: { positions: about, indices: indices.map((i) => Math.min(Math.max(0, i), raw.length / 3 - 1)), ...(uvs ? { uvs } : {}) } }, label);
        if (bent) skinned.set(made.at(-1)!.id, n.skin!);
        const finish = pbr?.metallicRoughnessTexture?.index, from = finish === undefined ? undefined : json.textures?.[finish]?.source, bytesIn = from === undefined ? null : bytesOf(from);
        if (bytesIn) finishes.push({ id: made.at(-1)!.id, picture: bytesIn });
      });
    }
    const lightIndex = n.extensions?.KHR_lights_punctual?.light;
    if (lightIndex !== undefined && lights[lightIndex]) {
      const l = lights[lightIndex]!;
      const type: LightKind = l.type === 'directional' ? 'sun' : l.type === 'spot' ? 'spot' : 'point';
      const intensity = l.intensity ?? 1;
      const power = type === 'sun' ? intensity / LUMENS_PER_WATT : (intensity / LUMENS_PER_WATT) * 4 * Math.PI;
      const keys = track ? keysOf(n, track, parent, true) : null;
      add({ kind: 'light', at: keys?.[0]?.at ?? fromGl(point(m, [0, 0, 0])).map(round4) as Vec3, turn: keys?.[0]?.turn ?? turnFromLook(fromGl(direction(m, [0, 0, -1]))), scale: [1, 1, 1], ...(keys && keys.length > 1 ? { keys } : {}), light: { type, power: round4(power), colour: linearToHex(l.color ?? [1, 1, 1]) } }, l.name || n.name || 'Light');
    }
    if (n.camera !== undefined) {
      const c = json.cameras?.[n.camera];
      const yfov = c?.perspective?.yfov ?? 0.6911;
      const aspect = c?.perspective?.aspectRatio ?? PICTURE[0] / PICTURE[1];
      const lens = round4(18 / Math.tan(Math.atan(Math.tan(yfov / 2) * aspect)));
      const keys = track ? keysOf(n, track, parent, true) : null;
      add({ kind: 'camera', at: keys?.[0]?.at ?? fromGl(point(m, [0, 0, 0])).map(round4) as Vec3, turn: keys?.[0]?.turn ?? turnFromLook(fromGl(direction(m, [0, 0, -1]))), scale: [1, 1, 1], ...(keys && keys.length > 1 ? { keys } : {}), camera: { lens: Math.min(500, Math.max(1, lens)) } }, n.name || 'Camera');
    }
    for (const child of n.children ?? []) visit(child, m, depth + 1);
  };
  const roots = json.scenes?.[json.scene ?? 0]?.nodes ?? (json.nodes ?? []).map((_, i) => i);
  const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  for (const r of roots) {
    const before = made.length;
    visit(r, identity, 0);
    // What stood together in the file (a car and its wheels) comes in as a group, moved as one.
    const whole = made.slice(before);
    if (whole.length > 1 || whole.some((o) => skinned.has(o.id))) { const group = freshGroup(all, (json.nodes?.[r]?.name || 'Group').slice(0, 80)); for (const o of whole) o.group = group; }
  }
  // Bones here where the file's are, for each body whose bones say what they are.
  for (const group of new Set(made.flatMap((o) => (skinned.has(o.id) && o.group ? [o.group] : [])))) {
    const mine = json.skins?.[skinned.get(made.find((o) => o.group === group && skinned.has(o.id))!.id)!]?.joints ?? [];
    // A bone's end (HeadTop_End) is often left out of the skin, but hangs from it.
    const ends = mine.flatMap((j) => (json.nodes?.[j]?.children ?? []).filter((k) => !mine.includes(k)));
    const joints = jointsNamed([...mine, ...ends].map((j) => ({ name: json.nodes?.[j]?.name ?? '', at: fromGl(point(stands.get(j) ?? trs(json.nodes![j]!), [0, 0, 0])) })));
    if (joints) characters.push({ name: group, joints, moves: [], poses: [] });
    if (mine.some((j) => tracks.has(j))) skipped.push(joints ? `how ${group} moves (give it a move here)` : `how ${group} moves`);
    for (const o of made) if (joints && o.group === group) delete o.keys;
  }
  const moving = made.some((o) => o.keys?.length);
  return { objects: made, skipped, pictures, animation: moving ? { fps: GLTF_FPS, start: 1, end: Math.max(2, lastFrame) } : null, characters, finishes };
}
