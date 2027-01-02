/**
 * What a game needs so that a person's face can talk, blink and look at someone: its movements as shapes that are added to
 * it, by the 52 names most tools know; each eye by itself; and hair that stays on the head it grows on.
 * scene-gltf.ts writes them.
 */
import { headIn, personBones } from './scene-character';
import { leansOn, strandsOn } from './scene-face';
import { AWAKE } from './scene-express';
import { matrixOf, smoothNormals, type Geometry, type SceneObject, type Vec3 } from './scene-format';
import { rowsOf } from './scene-hair';
import { bodyFor, faceFile } from './scene-people';

const sides = (name: string, of: string): [string, string[]][] => [[`${name}Left`, [`${of}_l`]], [`${name}Right`, [`${of}_r`]]];
/** Each of the names, and the head's own movements it is. */
export const FACE_SHAPES: readonly (readonly [string, readonly string[]])[] = [
  ...sides('eyeBlink', 'eyes_closed'), ...sides('eyeLookDown', 'eyes_look_down'), ...sides('eyeLookUp', 'eyes_look_up'), ['eyeLookInLeft', ['eyes_look_right_l']], ['eyeLookInRight', ['eyes_look_left_r']], ['eyeLookOutLeft', ['eyes_look_left_l']], ['eyeLookOutRight', ['eyes_look_right_r']],
  ...sides('eyeSquint', 'lid_tightener'), ...sides('eyeWide', 'upper_lid_raiser'),
  ['jawForward', ['jaw_thrust']], ['jawLeft', ['jaw_sideways_left']], ['jawRight', ['jaw_sideways_right']], ['jawOpen', ['jaw_drop']],
  ['mouthClose', ['lips_toward']], ['mouthFunnel', ['lip_funneler_lb', 'lip_funneler_lt', 'lip_funneler_rb', 'lip_funneler_rt']], ['mouthPucker', ['lip_pucker_l', 'lip_pucker_r']], ['mouthLeft', ['mouth_left']], ['mouthRight', ['mouth_right']],
  ...sides('mouthSmile', 'lip_corner_puller'), ...sides('mouthFrown', 'lip_corner_depressor'), ...sides('mouthDimple', 'dimpler'), ...sides('mouthStretch', 'lip_stretcher'),
  ['mouthRollLower', ['lip_suck_lb', 'lip_suck_rb']], ['mouthRollUpper', ['lip_suck_lt', 'lip_suck_rt']], ['mouthShrugLower', ['chin_raiser_b']], ['mouthShrugUpper', ['chin_raiser_t']],
  ...sides('mouthPress', 'lip_pressor'), ...sides('mouthLowerDown', 'lower_lip_depressor'), ...sides('mouthUpperUp', 'upper_lip_raiser'),
  ...sides('browDown', 'brow_lowerer'), ['browInnerUp', ['inner_brow_raiser_l', 'inner_brow_raiser_r']], ...sides('browOuterUp', 'outer_brow_raiser'),
  ['cheekPuff', ['cheek_puff_l', 'cheek_puff_r']], ...sides('cheekSquint', 'cheek_raiser'), ...sides('noseSneer', 'nose_wrinkler'), ['tongueOut', ['tongue_out']],
];
export interface FaceShape { name: string; /** How far each corner goes, and how its way of facing changes. */ at: Float32Array; ways?: Float32Array }

/** The thing some hair grows on. */
const under = (o: SceneObject, all: readonly SceneObject[]) => (o.hairOf ? all.find((x) => x.id === o.hairOf && x.person) : undefined);
/** One strand's corners in a hair's shape, and the three corners of the skin it grows from. */
const rootsOf = (o: SceneObject, skin: { indices: ArrayLike<number> }, strand: number): [number, number, number] => [0, 1, 2].map((k) => skin.indices[o.mesh!.roots![strand]! * 3 + k]!) as [number, number, number];

/** How hair on a person goes with its bones: what is on the head hangs on the head, and the rest moves as the skin under it. */
export function hairRig(o: SceneObject, all: readonly SceneObject[]): { bone: number } | { built: SceneObject; holds: (x: number, y: number, z: number, i: number) => { bones: readonly number[]; holds: readonly number[] } } | null {
  const on = under(o, all), body = on && bodyFor(on.person!.who), part = on && body?.parts.get(on.person!.part); if (!on || !part || !o.mesh?.roots) return null;
  if (on.person!.part === 'face' || on.person!.who.hair?.style === 'strands' && o.id.startsWith(`${on.id}/hair`)) return { bone: headIn(true) };
  const M = matrixOf({ ...o, scale: [1, 1, 1] }), turned = (P: ArrayLike<number>, move: number) => { const out = new Array<number>(P.length); for (let i = 0; i < P.length; i += 3) for (let k = 0; k < 3; k++) out[i + k] = M[k]! * P[i]! + M[4 + k]! * P[i + 1]! + M[8 + k]! * P[i + 2]! + M[12 + k]! * move; return out; };
  const names = personBones(body!.bones.map((b) => b.name));
  return { built: { ...o, at: [0, 0, 0], turn: [0, 0, 0], mesh: { ...o.mesh, key: undefined, positions: turned(o.mesh.positions, 1), normals: Float32Array.from(turned(o.mesh.normals!, 0)) } },
    holds: (_x, _y, _z, i) => { const c = rootsOf(o, part.mesh, Math.floor(i / (rowsOf(o.mesh!) * 2)))[0] * 4; return { bones: [...part.bones.subarray(c, c + 4)].map((n) => names[n]!), holds: [...part.holds.subarray(c, c + 4)] }; } };
}

/** The shapes of the face that move this: the face itself, its mouth, brows and lashes, and the hair on it. `g` is as it is written. */
/** What a beard goes along with in a game: the jaw and the mouth's larger moves. The rest is too small to see in it, and each costs as much as the beard. */
const BEARD_GOES = /^(jawOpen|mouth(Funnel|Pucker|Smile|Stretch|Press)(Left|Right)?)$/;
export function faceShapes(o: SceneObject, g: Geometry, all: readonly SceneObject[]): FaceShape[] {
  if (o.hairOf && o.id.startsWith(`${o.hairOf}/hair`)) return [];
  const on = o.person ? o : under(o, all), who = on?.person?.who, file = faceFile(); if (!who?.real || !file || !['face', 'mouth', 'brows', 'lashes'].includes(on!.person!.part)) return [];
  const body = bodyFor(who), face = body?.face, part = body?.parts.get(on!.person!.part); if (!face || !part || (o.person && part.from.length * 3 !== g.positions.length)) return [];
  const own = file.get('own'), most = file.head.moves as Record<string, number>, M = matrixOf(o.person ? on! : { ...o, turn: [0, 0, 0], scale: on!.scale }), name = on!.person!.part;
  const rest = name === 'brows' || name === 'lashes' ? strandsOn(file, face, face, name).at : null, P = part.mesh.positions, calm = name === 'face' && o.person ? smoothNormals(P, part.mesh.indices, part.mesh.round) : null;
  const linear = (D: Float32Array) => { const out = new Float32Array(D.length); for (let i = 0; i < D.length; i += 3) if (D[i] || D[i + 1] || D[i + 2]) for (let k = 0; k < 3; k++) out[i + k] = M[k]! * D[i]! + M[4 + k]! * D[i + 1]! + M[8 + k]! * D[i + 2]!; return out; };
  return FACE_SHAPES.flatMap(([called, moves]): FaceShape[] => {
    if (o.hairOf && name === 'face' && !BEARD_GOES.test(called)) return [];
    const by = new Float32Array(face.length), now = Float32Array.from(face);
    // A lid that shuts lets go of what held it up.
    const goes: [string, number][] = moves.map((m) => [m, 1]); if (called.startsWith('eyeBlink')) goes.push([moves[0]!.replace('eyes_closed', 'upper_lid_raiser'), -AWAKE]);
    for (const [m, much] of goes) { const I = file.get(`${m}.i`), D = file.get(`${m}.d`), k = (much * most[m]!) / 32767; for (let j = 0; j < I.length; j++) for (let a = 0; a < 3; a++) { const c = I[j]! * 3 + a, v = (D[j * 3 + a]! * k * own[I[j]!]!) / 255; by[c]! += v; now[c]! += v; } }
    const out = new Float32Array(g.positions.length);
    if (o.hairOf) {
      for (let s = 0, each = rowsOf(o.mesh!) * 2; s * each * 3 < out.length; s++) {
        const [a, b, c] = rootsOf(o, part.mesh, s).map((i) => part.from[i]!) as [number, number, number], lean = leansOn(face, now, a, b, c), start = s * each * 3, root = [0, 1, 2].map((k) => (g.positions[start + k]! + g.positions[start + 3 + k]!) / 2), go = [0, 1, 2].map((k) => (by[a * 3 + k]! + by[b * 3 + k]! + by[c * 3 + k]!) / 3); if (Math.hypot(...go) < 8e-4) continue;
        for (let i = start; i < start + each * 3; i += 3) { const d = [0, 1, 2].map((k) => g.positions[i + k]! - root[k]!); for (let k = 0; k < 3; k++) out[i + k] = go[k]! + (lean ? lean[k * 3]! * d[0]! + lean[k * 3 + 1]! * d[1]! + lean[k * 3 + 2]! * d[2]! - d[k]! : 0); }
      }
    } else if (rest) { const at = strandsOn(file, now, face, name as 'brows').at; part.from.forEach((c, i) => { for (let k = 0; k < 3; k++) out[i * 3 + k] = at[c * 3 + k]! - rest[c * 3 + k]!; }); }
    else part.from.forEach((c, i) => { for (let k = 0; k < 3; k++) out[i * 3 + k] = by[c * 3 + k]!; });
    // Hair is many corners: it goes only where that is seen.
    const least = o.hairOf ? 2e-3 : 2e-5; if (!out.some((v) => Math.abs(v) > least)) return [];
    const ways = calm && smoothNormals(Float32Array.from(P, (v, i) => v + out[i]!), part.mesh.indices, part.mesh.round).map((v, i) => v - calm[i]!);
    return [{ name: called, at: linear(out), ...(ways ? { ways: linear(ways) } : {}) }];
  });
}

/** Each of its eyes as a shape about the middle of its own ball, and where that is. Null for anything that is no pair of eyes. */
export function eyesApart(o: SceneObject, g: Geometry): { name: string; at: Vec3; shape: Geometry }[] | null {
  if (o.person?.part !== 'eyes' || !o.person.who.real) return null;
  const part = bodyFor(o.person.who)?.parts.get('eyes'), B = part?.mesh.positions; if (!B || B.length !== g.positions.length) return null;
  const M = matrixOf(o), middle = B.reduce((t, v, i) => (i % 3 ? t : t + v), 0) / (B.length / 3);
  return [['LeftEye', 1], ['RightEye', -1]].map(([name, side]) => {
    const go = new Map<number, number>(), indices: number[] = [], lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (let t = 0; t < g.indices.length; t += 3) { if ((B[g.indices[t]! * 3]! - middle) * (side as number) < 0) continue; for (let k = 0; k < 3; k++) { const i = g.indices[t + k]!; let n = go.get(i); if (n === undefined) { go.set(i, (n = go.size)); for (let a = 0; a < 3; a++) { lo[a] = Math.min(lo[a]!, B[i * 3 + a]!); hi[a] = Math.max(hi[a]!, B[i * 3 + a]!); } } indices.push(n); } }
    const r = (hi[2]! - lo[2]!) / 2, c = [(lo[0]! + hi[0]!) / 2, hi[1]! - r, (lo[2]! + hi[2]!) / 2], at = [0, 1, 2].map((k) => M[k]! * c[0]! + M[4 + k]! * c[1]! + M[8 + k]! * c[2]! + M[12 + k]!) as Vec3, from = [...go.keys()];
    const pick = (a: ArrayLike<number>, n: number, less: readonly number[] = [0, 0, 0]) => Float32Array.from({ length: from.length * n }, (_, i) => a[from[Math.floor(i / n)]! * n + (i % n)]! - (less[i % n] ?? 0));
    return { name: name as string, at, shape: { positions: pick(g.positions, 3, at), normals: pick(g.normals, 3), indices: Uint32Array.from(indices), ...(g.uvs ? { uvs: pick(g.uvs, 2) } : {}) } };
  });
}
