/**
 * Scene to and from glTF 2.0, the open 3D format Blender, three.js, Unity and the rest read and write.
 * Out: one binary `.glb` with the scene's shapes as meshes, their materials (metal and roughness), lights
 * (KHR_lights_punctual, in Blender's units: 683 lumens a watt) and cameras. In: a `.glb` or a `.gltf` with its data
 * inside; each mesh becomes a Scene mesh object, its node's place baked into its corners, with lights and cameras.
 * glTF is y up and Scene is z up (as Blender): (x, y, z) in Scene is (x, z, -y) in glTF.
 */
import { shapeOf } from './scene-modifiers';
import { DEFAULT_ANIMATION, poseAt, type Animation } from './scene-anim';
import { DEFAULT_MATERIAL, KIND_NAMES, MAX_MESH_CORNERS, freshId, freshName, geometryOf, withUvs, type Geometry, type LightKind, type Material, type SceneDoc, type SceneObject, type Vec3 } from './scene-format';
import { turnMatrix } from './scene-turn';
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
/**
 * One glTF animation for the animated objects: their place, turn and scale sampled at every frame of the scene's run,
 * played back in straight lines between them (so Blender's eases come through as they look here).
 */
function animationOf(w: Writer, anim: Animation, animated: readonly { o: SceneObject; node: number }[]): unknown {
  const frames: number[] = [];
  const step = Math.max(1, Math.ceil((anim.end - anim.start + 1) / MAX_SAMPLES));
  for (let f = anim.start; f <= anim.end; f += step) frames.push(f);
  const times = addData(w, Float32Array.from(frames, (f) => (f - anim.start) / anim.fps), 'SCALAR', null, true);
  const samplers: unknown[] = [], channels: unknown[] = [];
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
    const add = (path: string, data: number[], type: 'VEC3' | 'VEC4') => {
      samplers.push({ input: times, output: addData(w, new Float32Array(data), type, null), interpolation: 'LINEAR' });
      channels.push({ sampler: samplers.length - 1, target: { node, path } });
    };
    add('translation', t, 'VEC3');
    add('rotation', r, 'VEC4');
    if (o.kind !== 'light' && o.kind !== 'camera') add('scale', s, 'VEC3');
  }
  return { name: 'Animation', samplers, channels };
}

/** The scene as one binary glTF file. Hidden objects are left out. */
export function toGlb(doc: SceneDoc, geometry: (o: SceneObject) => Geometry | null = shapeOf, name = 'Scene', pictures: (ref: string) => PictureBytes | null = () => null): Uint8Array {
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
  const meshes: unknown[] = [], materials: unknown[] = [], nodes: unknown[] = [], cameras: unknown[] = [], lights: unknown[] = [];
  const meshOf = new Map<Geometry, number>(), materialOf = new Map<string, number>();
  const animated: { o: SceneObject; node: number }[] = [];
  for (const o of doc.objects) {
    if (o.hidden) continue;
    if (o.keys?.length) animated.push({ o, node: nodes.length });
    const [sx, sy, sz] = o.scale;
    const r = mul(mul(C, turnMatrix(o.turn)), CT);
    const node: Record<string, unknown> = { name: o.name, translation: toGl(o.at) };
    if (o.kind === 'light' && o.light) {
      const l = o.light;
      const c = hexToLinear(l.colour);
      const intensity = l.type === 'sun' ? l.power * LUMENS_PER_WATT : (l.power / (4 * Math.PI)) * LUMENS_PER_WATT;
      lights.push({ name: o.name, type: l.type === 'sun' ? 'directional' : l.type, color: c, intensity, ...(l.type === 'spot' ? { spot: { innerConeAngle: 0, outerConeAngle: Math.PI / 8 } } : {}) });
      node.rotation = m3ToQuat(mul(r, LOOK));
      node.extensions = { KHR_lights_punctual: { light: lights.length - 1 } };
    } else if (o.kind === 'camera' && o.camera) {
      cameras.push({ name: o.name, type: 'perspective', perspective: { yfov: cameraFrame(o.camera.lens, ...PICTURE).fov, aspectRatio: PICTURE[0] / PICTURE[1], znear: 0.1, zfar: 1000 } });
      node.rotation = m3ToQuat(mul(r, LOOK));
      node.camera = cameras.length - 1;
    } else {
      const g = geometry(o);
      if (!g) continue;
      let mesh = meshOf.get(g);
      const mat = o.material ?? DEFAULT_MATERIAL;
      const key = JSON.stringify(mat);
      let material = materialOf.get(key);
      const texture = mat.texture ? textureFor(mat.texture) : null;
      if (material === undefined) {
        materials.push({ name: `${o.name} material`, pbrMetallicRoughness: { baseColorFactor: [...hexToLinear(mat.colour), 1], metallicFactor: mat.metal, roughnessFactor: mat.rough, ...(texture !== null ? { baseColorTexture: { index: texture } } : {}) }, ...(mat.emit ? { emissiveFactor: hexToLinear(mat.colour), extensions: { KHR_materials_emissive_strength: { emissiveStrength: mat.emit } } } : {}) });
        material = materials.length - 1;
        materialOf.set(key, material);
      }
      if (mesh === undefined || (meshes[mesh] as { primitives: { material: number }[] }).primitives[0]!.material !== material) {
        const p = new Float32Array(g.positions.length), n = new Float32Array(g.normals.length);
        for (let i = 0; i < p.length; i += 3) {
          p.set(toGl([g.positions[i]!, g.positions[i + 1]!, g.positions[i + 2]!]), i);
          n.set(toGl([g.normals[i]!, g.normals[i + 1]!, g.normals[i + 2]!]), i);
        }
        const pos = addData(w, p, 'VEC3', 34962, true), nor = addData(w, n, 'VEC3', 34962), idx = addData(w, Uint32Array.from(g.indices), 'SCALAR', 34963);
        const attributes: Record<string, number> = { POSITION: pos, NORMAL: nor };
        if (texture !== null) attributes.TEXCOORD_0 = addUvs(w, withUvs(g).uvs!);
        meshes.push({ name: KIND_NAMES[o.kind], primitives: [{ attributes, indices: idx, material }] });
        mesh = meshes.length - 1;
        meshOf.set(g, mesh);
      }
      node.mesh = mesh;
      node.rotation = m3ToQuat(r);
      node.scale = [sx, sz, sy];
    }
    nodes.push(node);
  }
  const animations = animated.length ? [animationOf(w, doc.animation ?? DEFAULT_ANIMATION, animated)] : [];
  const used = lights.length ? ['KHR_lights_punctual'] : [];
  if (materials.some((m) => (m as { extensions?: object }).extensions)) used.push('KHR_materials_emissive_strength');
  const json = {
    asset: { version: '2.0', generator: 'Mobius Scene' },
    ...(used.length ? { extensionsUsed: used } : {}),
    scene: 0, scenes: [{ name, nodes: nodes.map((_, i) => i) }], nodes,
    ...(meshes.length ? { meshes, materials } : {}),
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
  nodes?: { name?: string; children?: number[]; matrix?: number[]; translation?: number[]; rotation?: number[]; scale?: number[]; mesh?: number; camera?: number; extensions?: { KHR_lights_punctual?: { light?: number } } }[];
  meshes?: { name?: string; primitives?: { attributes?: Record<string, number>; indices?: number; material?: number; mode?: number }[] }[];
  materials?: { name?: string; pbrMetallicRoughness?: { baseColorFactor?: number[]; metallicFactor?: number; roughnessFactor?: number; baseColorTexture?: { index?: number } }; emissiveFactor?: number[]; extensions?: { KHR_materials_emissive_strength?: { emissiveStrength?: number } } }[];
  accessors?: { bufferView?: number; byteOffset?: number; componentType: number; count: number; type: string; normalized?: boolean }[];
  textures?: { source?: number }[];
  images?: { name?: string; mimeType?: string; bufferView?: number; uri?: string }[];
  bufferViews?: { buffer: number; byteOffset?: number; byteLength: number; byteStride?: number }[];
  buffers?: { byteLength: number; uri?: string }[];
  cameras?: { type?: string; perspective?: { yfov?: number; aspectRatio?: number } }[];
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

/**
 * The objects in a glTF file, to add to a scene beside `existing` (for fresh ids and names). Meshes come in with their
 * node's place baked into their corners and their middle as their place. Base colour pictures come back in `pictures`.
 */
/** A picture inside a glTF file, brought in to keep with the scene; materials name it `gltf-picture:<n>` until it is kept. */
export interface GltfPicture extends PictureBytes { name: string }
export const GLTF_PICTURE = 'gltf-picture:';

export function fromGltf(bytes: Uint8Array, existing: readonly SceneObject[] = []): { objects: SceneObject[]; skipped: string[]; pictures: GltfPicture[] } {
  const { json, buffers } = readGltfFile(bytes);
  const pictures: GltfPicture[] = [];
  const pictureOf = new Map<number, number | null>();
  /** The picture a material's base colour texture shows, as a `gltf-picture:` name, or undefined. */
  const pictureFor = (textureIndex: number | undefined): string | undefined => {
    const source = textureIndex === undefined ? undefined : json.textures?.[textureIndex]?.source;
    if (source === undefined) return undefined;
    if (!pictureOf.has(source)) {
      const img = json.images?.[source];
      let got: GltfPicture | null = null;
      try {
        if (img?.bufferView !== undefined) {
          const v = json.bufferViews![img.bufferView]!;
          const b = buffers[v.buffer]!;
          got = { name: '', mime: img.mimeType ?? '', bytes: b.slice(v.byteOffset ?? 0, (v.byteOffset ?? 0) + v.byteLength) };
        } else if (img?.uri) {
          const m = /^data:([^;,]*)[^,]*;base64,(.*)$/.exec(img.uri);
          if (m) got = { name: '', mime: m[1]!, bytes: Uint8Array.from(atob(m[2]!), (c) => c.charCodeAt(0)) };
        }
      } catch { got = null; }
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
  const visit = (index: number, parent: M4, depth: number) => {
    const n = json.nodes?.[index];
    if (!n || depth > 64) return;
    const m = mul4(parent, trs(n));
    if (n.mesh !== undefined) {
      const mesh = json.meshes?.[n.mesh];
      (mesh?.primitives ?? []).forEach((p, k) => {
        const label = `${n.name || mesh?.name || 'Mesh'}${(mesh?.primitives?.length ?? 0) > 1 ? ` ${k + 1}` : ''}`;
        if ((p.mode ?? 4) !== 4 || p.attributes?.POSITION === undefined) { skipped.push(`${label} (not triangles)`); return; }
        const raw = readAccessor(json, buffers, p.attributes.POSITION, 3);
        if (raw.length / 3 > MAX_MESH_CORNERS) { skipped.push(`${label} (more than ${MAX_MESH_CORNERS.toLocaleString()} corners)`); return; }
        const indices = p.indices !== undefined ? readAccessor(json, buffers, p.indices, 1) : Array.from({ length: raw.length / 3 }, (_, i) => i);
        const positions: number[] = [];
        const min: Vec3 = [Infinity, Infinity, Infinity], max: Vec3 = [-Infinity, -Infinity, -Infinity];
        for (let i = 0; i < raw.length; i += 3) {
          const q = fromGl(point(m, [raw[i]!, raw[i + 1]!, raw[i + 2]!]));
          positions.push(...q);
          for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k]!, q[k]!); max[k] = Math.max(max[k]!, q[k]!); }
        }
        const mid: Vec3 = [0, 1, 2].map((k) => round4((min[k]! + max[k]!) / 2)) as Vec3;
        for (let i = 0; i < positions.length; i++) positions[i] = round4(positions[i]! - mid[i % 3]!);
        // A mirroring node turns the triangles inside out: put them back the right way round.
        const det = m[0]! * (m[5]! * m[10]! - m[9]! * m[6]!) - m[4]! * (m[1]! * m[10]! - m[9]! * m[2]!) + m[8]! * (m[1]! * m[6]! - m[5]! * m[2]!);
        if (det < 0) for (let t = 0; t + 2 < indices.length; t += 3) [indices[t + 1], indices[t + 2]] = [indices[t + 2]!, indices[t + 1]!];
        const gm = p.material !== undefined ? json.materials?.[p.material] : undefined;
        const pbr = gm?.pbrMetallicRoughness;
        const material: Material = {
          colour: pbr?.baseColorFactor ? linearToHex(pbr.baseColorFactor) : DEFAULT_MATERIAL.colour,
          metal: Math.min(1, Math.max(0, pbr?.metallicFactor ?? 1)),
          rough: Math.min(1, Math.max(0, pbr?.roughnessFactor ?? 1)),
        };
        const emit = gm?.emissiveFactor && Math.max(...gm.emissiveFactor) > 0 ? Math.min(10, Math.max(...gm.emissiveFactor) * (gm.extensions?.KHR_materials_emissive_strength?.emissiveStrength ?? 1)) : 0;
        if (emit > 0) material.emit = round4(emit);
        const texture = pictureFor(pbr?.baseColorTexture?.index);
        if (texture) material.texture = texture;
        let uvs: number[] | undefined;
        if (texture && p.attributes.TEXCOORD_0 !== undefined) {
          const a = json.accessors?.[p.attributes.TEXCOORD_0];
          const scale = a?.componentType === 5121 ? 1 / 255 : a?.componentType === 5123 ? 1 / 65535 : 1;
          const got = readAccessor(json, buffers, p.attributes.TEXCOORD_0, 2);
          if (got.length === (raw.length / 3) * 2) uvs = got.map((v) => Math.round(v * scale * 1e5) / 1e5);
        }
        add({ kind: 'mesh', at: mid, turn: [0, 0, 0], scale: [1, 1, 1], material, smooth: true, mesh: { positions, indices: indices.map((i) => Math.min(Math.max(0, i), raw.length / 3 - 1)), ...(uvs ? { uvs } : {}) } }, label);
      });
    }
    const lightIndex = n.extensions?.KHR_lights_punctual?.light;
    if (lightIndex !== undefined && lights[lightIndex]) {
      const l = lights[lightIndex]!;
      const type: LightKind = l.type === 'directional' ? 'sun' : l.type === 'spot' ? 'spot' : 'point';
      const intensity = l.intensity ?? 1;
      const power = type === 'sun' ? intensity / LUMENS_PER_WATT : (intensity / LUMENS_PER_WATT) * 4 * Math.PI;
      add({ kind: 'light', at: fromGl(point(m, [0, 0, 0])).map(round4) as Vec3, turn: turnFromLook(fromGl(direction(m, [0, 0, -1]))), scale: [1, 1, 1], light: { type, power: round4(power), colour: linearToHex(l.color ?? [1, 1, 1]) } }, l.name || n.name || 'Light');
    }
    if (n.camera !== undefined) {
      const c = json.cameras?.[n.camera];
      const yfov = c?.perspective?.yfov ?? 0.6911;
      const aspect = c?.perspective?.aspectRatio ?? PICTURE[0] / PICTURE[1];
      const lens = round4(18 / Math.tan(Math.atan(Math.tan(yfov / 2) * aspect)));
      add({ kind: 'camera', at: fromGl(point(m, [0, 0, 0])).map(round4) as Vec3, turn: turnFromLook(fromGl(direction(m, [0, 0, -1]))), scale: [1, 1, 1], camera: { lens: Math.min(500, Math.max(1, lens)) } }, n.name || 'Camera');
    }
    for (const child of n.children ?? []) visit(child, m, depth + 1);
  };
  const roots = json.scenes?.[json.scene ?? 0]?.nodes ?? (json.nodes ?? []).map((_, i) => i);
  const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  for (const r of roots) visit(r, identity, 0);
  return { objects: made, skipped, pictures };
}
