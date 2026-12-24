/** The ready-made character of Add › Character: an explorer in a sweater and a wool hat, with bones in it, standing at a place. */
import type { Character, Joints } from './scene-character';
import { freshGroup, freshId, freshName, type Material, type SceneObject, type Vec3 } from './scene-format';

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: Vec3): Vec3 => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

interface Ring { at: Vec3; r: number; /** How deep it is for its width. */ deep?: number }
/** A soft tube through these rings, closed and rounded at both ends: a sleeve, a leg, a body, a finger. */
export function tube(rings: readonly Ring[], round = 18, steps = 5): { positions: number[]; indices: number[] } {
  // Smooth between the rings, then a quarter circle at each end.
  const line: Required<Ring>[] = [], R = rings.map((k) => ({ deep: 1, ...k }));
  const mix = (i: number, t: number): Required<Ring> => {
    const a = R[i - 1] ?? R[i]!, b = R[i]!, c = R[i + 1]!, d = R[i + 2] ?? c;
    const f = (p: number, q: number, r: number, s: number) => 0.5 * (2 * q + (r - p) * t + (2 * p - 5 * q + 4 * r - s) * t * t + (3 * q - p - 3 * r + s) * t ** 3);
    return { at: [0, 1, 2].map((k) => f(a.at[k]!, b.at[k]!, c.at[k]!, d.at[k]!)) as Vec3, r: f(a.r, b.r, c.r, d.r), deep: f(a.deep, b.deep, c.deep, d.deep) };
  };
  for (let i = 0; i + 1 < R.length; i++) for (let s = 0; s < steps; s++) line.push(mix(i, s / steps));
  line.push(R.at(-1)!);
  const first = line[0]!, last = line.at(-1)!, out = unit(sub(first.at, line[1]!.at)), on = unit(sub(last.at, line.at(-2)!.at));
  const cap = (e: Required<Ring>, way: Vec3) => [1, 2, 3].map((k) => { const a = (k / 4) * (Math.PI / 2), h = e.r * Math.min(1, e.deep) * Math.sin(a) * 0.9; return { at: [0, 1, 2].map((x) => e.at[x]! + way[x]! * h) as Vec3, r: e.r * Math.cos(a), deep: e.deep }; });
  const all = [...cap(first, out).reverse(), ...line, ...cap(last, on)];
  const tips = [first, last].map((e, i) => [0, 1, 2].map((x) => e.at[x]! + (i ? on : out)[x]! * e.r * Math.min(1, e.deep) * 0.9) as Vec3);
  const positions: number[] = [], indices: number[] = [];
  let side: Vec3 = [1, 0, 0];
  all.forEach((k, i) => {
    const way = unit(sub(all[Math.min(all.length - 1, i + 1)]!.at, all[Math.max(0, i - 1)]!.at));
    const deep = unit(cross(way, Math.abs(way[0]) > 0.9 ? [0, 0, 1] : side));
    side = Math.abs(way[0]) > 0.9 ? side : unit(cross(deep, way));
    const across = unit(cross(deep, way));
    for (let j = 0; j < round; j++) { const a = (j / round) * Math.PI * 2, c = Math.cos(a) * k.r, s = Math.sin(a) * k.r * k.deep; positions.push(...[0, 1, 2].map((x) => k.at[x]! + across[x]! * c + deep[x]! * s)); }
  });
  for (let i = 0; i + 1 < all.length; i++) for (let j = 0; j < round; j++) { const a = i * round + j, b = i * round + ((j + 1) % round), c = a + round, d = b + round; indices.push(a, b, c, b, d, c); }
  const n = all.length * round;
  positions.push(...tips[0]!, ...tips[1]!);
  for (let j = 0; j < round; j++) { const k = (j + 1) % round; indices.push(n, k, j, n + 1, (all.length - 1) * round + j, (all.length - 1) * round + k); }
  return { positions: positions.map((v) => Math.round(v * 1e4) / 1e4), indices };
}
const together = (parts: readonly { positions: number[]; indices: number[] }[]) => {
  const positions: number[] = [], indices: number[] = [];
  for (const p of parts) { const n = positions.length / 3; positions.push(...p.positions); indices.push(...p.indices.map((i) => i + n)); }
  return { positions, indices };
};

/** Where its bones are, its feet at 0, 0, 0, facing the front. */
export const FIGURE: Joints = {
  hips: [0, 0, 0.6], chest: [0, 0, 0.82], neck: [0, 0, 1.03], head: [0, 0, 1.42],
  shoulderL: [0.15, 0, 0.96], elbowL: [0.33, 0.01, 0.82], wristL: [0.49, 0, 0.69], handL: [0.57, 0, 0.62],
  shoulderR: [-0.15, 0, 0.96], elbowR: [-0.33, 0.01, 0.82], wristR: [-0.49, 0, 0.69], handR: [-0.57, 0, 0.62],
  hipL: [0.1, 0, 0.56], kneeL: [0.11, -0.01, 0.33], ankleL: [0.12, 0, 0.1], toeL: [0.13, -0.14, 0.04],
  hipR: [-0.1, 0, 0.56], kneeR: [-0.11, -0.01, 0.33], ankleR: [-0.12, 0, 0.1], toeR: [-0.13, -0.14, 0.04],
};

/** The explorer's things and its bones, to add to a scene beside what is there. */
export function newFigure(objects: readonly SceneObject[], at: Vec3 = [0, 0, 0]): { objects: SceneObject[]; character: Character } {
  const group = freshGroup(objects, 'Explorer'), made: SceneObject[] = [], all = [...objects];
  const paint = (colour: string, rough = 0.7, more: Partial<Material> = {}): Material => ({ colour, metal: 0, rough, ...more });
  const skin = paint('#e8a583', 0.6), wool = paint('#c8402e', 0.9), knit = paint('#d9a21f', 0.9), jeans = paint('#1f3f73', 0.85), leather = paint('#5a2a1c', 0.4), dark = paint('#14100f', 0.15);
  const add = (name: string, material: Material, o: Partial<SceneObject> & Pick<SceneObject, 'kind'>) => {
    const p = o.at ?? [0, 0, 0];
    const one: SceneObject = { turn: [0, 0, 0], scale: [1, 1, 1], ...o, id: freshId(all), name: freshName(all, name), at: [p[0] + at[0], p[1] + at[1], p[2] + at[2]], material: { ...material }, smooth: true, group };
    made.push(one); all.push(one);
  };
  const ball = (name: string, m: Material, p: Vec3, r: Vec3, turn: Vec3 = [0, 0, 0]) => add(name, m, { kind: 'sphere', at: p, scale: r, turn });
  add('Sweater', knit, { kind: 'mesh', mesh: tube([{ at: [0, 0, 0.55], r: 0.18, deep: 0.8 }, { at: [0, 0, 0.64], r: 0.215, deep: 0.82 }, { at: [0, 0, 0.78], r: 0.195, deep: 0.8 }, { at: [0, 0, 0.92], r: 0.17, deep: 0.8 }, { at: [0, 0, 1.0], r: 0.115, deep: 0.9 }], 28) });
  for (const [side, s] of [['Left', 1], ['Right', -1]] as const) {
    add(`${side} sleeve`, knit, { kind: 'mesh', mesh: tube([{ at: [0.09 * s, 0, 0.96], r: 0.08 }, { at: [0.2 * s, 0, 0.92], r: 0.084 }, { at: [0.33 * s, 0.01, 0.82], r: 0.076 }, { at: [0.42 * s, 0.01, 0.745], r: 0.07 }, { at: [0.475 * s, 0, 0.7], r: 0.072 }], 18) });
    // A palm with three fingers and a thumb, along the way the arm goes.
    const w = (a: number, b: number, c = 0): Vec3 => [(0.49 + 0.75 * a + 0.66 * c) * s, b, 0.69 - 0.66 * a + 0.75 * c];
    add(`${side} hand`, skin, { kind: 'mesh', mesh: together([
      tube([{ at: w(0, 0), r: 0.04 }, { at: w(0.05, 0), r: 0.055, deep: 0.8 }, { at: w(0.09, 0), r: 0.05, deep: 0.7 }], 14, 3),
      ...[-0.036, 0, 0.036].map((y) => tube([{ at: w(0.09, y), r: 0.02 }, { at: w(0.135, y * 1.3), r: 0.02 }, { at: w(0.165, y * 1.45), r: 0.018 }], 10, 2)),
      tube([{ at: w(0.03, -0.035), r: 0.021 }, { at: w(0.065, -0.075), r: 0.021 }, { at: w(0.09, -0.088), r: 0.018 }], 10, 2),
    ]) });
    add(`${side} leg`, jeans, { kind: 'mesh', mesh: tube([{ at: [0.09 * s, 0, 0.55], r: 0.1 }, { at: [0.105 * s, 0, 0.44], r: 0.095 }, { at: [0.11 * s, -0.005, 0.33], r: 0.086 }, { at: [0.115 * s, 0, 0.22], r: 0.084 }, { at: [0.12 * s, 0, 0.13], r: 0.09 }], 18) });
    add(`${side} shoe`, leather, { kind: 'mesh', mesh: tube([{ at: [0.122 * s, 0.045, 0.068], r: 0.072, deep: 0.94 }, { at: [0.125 * s, -0.03, 0.07], r: 0.08, deep: 0.88 }, { at: [0.132 * s, -0.11, 0.066], r: 0.09, deep: 0.73 }], 18, 4) });
  }
  add('Scarf', paint('#0f6b5c', 0.9), { kind: 'torus', at: [0, 0, 1.04], scale: [0.115, 0.112, 0.2] });
  ball('Head', skin, [0, 0, 1.31], [0.265, 0.25, 0.265]);
  add('Hat', wool, { kind: 'mesh', mesh: tube([{ at: [0, 0.01, 1.43], r: 0.258 }, { at: [0, 0.012, 1.52], r: 0.225 }, { at: [0, 0.015, 1.61], r: 0.15 }, { at: [0, 0.018, 1.655], r: 0.075 }], 28) });
  add('Hat brim', wool, { kind: 'torus', at: [0, 0.005, 1.425], scale: [0.245, 0.235, 0.17] });
  ball('Nose', paint('#dd8f70', 0.6), [0, -0.262, 1.27], [0.036, 0.036, 0.034]);
  for (const [side, s] of [['Left', 1], ['Right', -1]] as const) {
    ball(`${side} eye`, dark, [0.09 * s, -0.228, 1.325], [0.034, 0.02, 0.043], [0, 0, 20 * s]);
    ball(`${side} glint`, paint('#ffffff', 0.3, { emit: 1 }), [0.083 * s + 0.008, -0.25, 1.342], [0.01, 0.007, 0.011]);
    ball(`${side} cheek`, paint('#e07a63', 0.8), [0.148 * s, -0.199, 1.243], [0.035, 0.014, 0.027], [0, 0, 38 * s]);
    ball(`${side} ear`, skin, [0.262 * s, 0, 1.29], [0.032, 0.045, 0.058]);
    add(`${side} brow`, paint('#3a1c12', 0.9), { kind: 'mesh', mesh: tube([{ at: [0.055 * s, -0.24, 1.392], r: 0.008 }, { at: [0.092 * s, -0.235, 1.402], r: 0.011 }, { at: [0.128 * s, -0.217, 1.39], r: 0.008 }], 8, 3) });
  }
  add('Smile', paint('#7a2418', 0.6), { kind: 'mesh', mesh: tube([[-0.05, 1.205], [-0.028, 1.187], [0, 1.181], [0.028, 1.187], [0.05, 1.205]].map(([x, z]): Ring => ({ at: [x!, -Math.sqrt(Math.max(0, 1 - (x! / 0.265) ** 2 - ((z! - 1.31) / 0.265) ** 2)) * 0.25 - 0.001, z!], r: 0.007 })), 8, 3) });
  add('Backpack', paint('#6b4226', 0.8), { kind: 'cube', at: [0, 0.2, 0.8], scale: [0.135, 0.065, 0.16], modifiers: [{ type: 'bevel', width: 0.05, segments: 4, angle: 30 }] });
  const joints = Object.fromEntries(Object.entries(FIGURE).map(([k, p]) => [k, [p[0] + at[0], p[1] + at[1], p[2] + at[2]]])) as unknown as Joints;
  return { objects: made, character: { name: group, joints, moves: [], poses: [] } };
}
