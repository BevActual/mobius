// Lantern Island's kinds and places, written as the text files the game is kept in (world/src/files.rs says what each
// holds). The files are the game: this made their first version, and is kept to show how, and to make them again.
//
//   node crates/mobius-play/maker/island.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const game = path.join(path.dirname(fileURLToPath(import.meta.url)), '../world/games/lantern-island');
const TAU = Math.PI * 2;
const near = (v) => Math.round(v * 1000) / 1000;
/** The same numbers every time from the same seed. */
const chance = (seed) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const paint = (colour, rough = 0.9, more = {}) => ({ colour, rough, ...more });
const bevel = (width, segments = 2) => ({ modifiers: [{ type: 'bevel', width, segments }] });

/** Rings of points, closed at both ends, each a height, and how far out it is at an angle. */
function rings(list, around) {
  const positions = [], indices = [];
  for (const { z, out } of list) for (let i = 0; i < around; i++) { const a = (i / around) * TAU, r = out(a); positions.push(near(Math.cos(a) * r), near(Math.sin(a) * r), near(typeof z === 'function' ? z(a) : z)); }
  for (let k = 0; k + 1 < list.length; k++) for (let i = 0; i < around; i++) { const a = k * around + i, b = k * around + ((i + 1) % around), c = a + around, d = b + around; indices.push(a, d, b, a, c, d); }
  const last = (list.length - 1) * around, n = positions.length / 3;
  const middle = (k) => { const ring = positions.slice(k * 3, (k + around) * 3); return ring.filter((_, i) => i % 3 === 2).reduce((s, v) => s + v, 0) / around; };
  positions.push(0, 0, near(middle(0)), 0, 0, near(middle(last)));
  for (let i = 0; i < around; i++) { const j = (i + 1) % around; indices.push(n, i, j, n + 1, last + j, last + i); }
  return { positions, indices };
}

/** A floating island `r` metres across its middle: grass that hangs over its edge, on rock that narrows to a point. */
function island(name, r, seed, grass, flowers) {
  const any = chance(seed), waves = [2, 3, 5, 7].map((n) => [n, any() * TAU, (0.05 + any() * 0.03) / Math.sqrt(n)]);
  const edge = (a) => r * (1 + waves.reduce((s, [n, at, by]) => s + Math.sin(a * n + at) * by, 0));
  const drape = [4, 9, 13].map((n) => [n, any() * TAU]);
  const hang = (a) => drape.reduce((s, [n, at]) => s + Math.sin(a * n + at), 0) * 0.055;
  const around = Math.round(26 + r * 9);
  const top = rings([
    { z: 0, out: (a) => edge(a) * 0.55 }, { z: 0, out: (a) => edge(a) * 0.9 }, { z: -0.015, out: (a) => edge(a) - 0.12 }, { z: -0.07, out: (a) => edge(a) - 0.02 },
    { z: -0.17, out: (a) => edge(a) + 0.03 }, { z: (a) => -0.36 + hang(a), out: (a) => edge(a) + 0.01 }, { z: (a) => -0.4 + hang(a), out: (a) => edge(a) - 0.1 }, { z: -0.24, out: (a) => edge(a) * 0.8 },
  ], around);
  const deep = 1.35 * r + 0.5, sides = Math.round(12 + r * 3);
  const levels = [[-0.2, 0.93], [-0.5, 0.95], [-0.62, 0.86], [-0.3 - deep * 0.25, 0.78], [-0.36 - deep * 0.27, 0.66], [-0.3 - deep * 0.47, 0.52], [-0.36 - deep * 0.5, 0.42], [-0.3 - deep * 0.74, 0.24], [-0.3 - deep, 0.03]];
  const rough = levels.map(() => Array.from({ length: sides }, () => 0.86 + any() * 0.28));
  const rock = rings(levels.map(([z, w], k) => ({ z, out: (a) => edge(a) * w * (k ? rough[k][Math.round((a / TAU) * sides) % sides] : 1) })), sides);
  const blade = (x, y, turn, tall, lean) => { const c = Math.cos(turn), s = Math.sin(turn), w = 0.016; return { p: [[-w, 0, 0], [w, 0, 0], [-w * 0.7, lean * 0.35, tall * 0.55], [w * 0.7, lean * 0.35, tall * 0.55], [0, lean, tall]].map(([u, v, z]) => [x + u * c - v * s, y + u * s + v * c, z]), t: [0, 1, 3, 0, 3, 2, 2, 3, 4] }; };
  const tuft = (seed, tall) => { const any = chance(seed), positions = [], indices = []; for (let i = 0; i < 7; i++) { const b = blade((any() - 0.5) * 0.12, (any() - 0.5) * 0.12, any() * TAU, tall * (0.7 + any() * 0.6), 0.03 + any() * 0.06), n = positions.length / 3; positions.push(...b.p.flat().map(near)); indices.push(...b.t.map((k) => k + n)); } return { positions, indices }; };
  const petals = (colour) => [{ kind: 'cylinder', at: [0, 0, 0.07], scale: [0.006, 0.006, 0.07], material: paint('#5d8a3c') }, { kind: 'sphere', at: [0, 0, 0.15], scale: [0.036, 0.036, 0.018], material: paint(colour, 0.7), smooth: true }, { kind: 'sphere', at: [0, 0, 0.163], scale: [0.014, 0.014, 0.01], material: paint('#f2c14e', 0.7), smooth: true }];
  return {
    version: 1, name,
    look: {
      objects: [
        { name: 'Grass', kind: 'mesh', mesh: top, smooth: true, material: paint('#6ea348', 0.95) },
        { name: 'Rock', kind: 'mesh', mesh: rock, material: paint('#8b6a52', 0.95) },
      ],
      grows: [
        { on: 'Grass', count: Math.round(grass * 0.6), seed: seed + 1, objects: [{ kind: 'mesh', mesh: tuft(seed + 5, 0.13), material: paint('#79b04c') }] },
        { on: 'Grass', count: Math.round(grass * 0.4), seed: seed + 2, objects: [{ kind: 'mesh', mesh: tuft(seed + 6, 0.17), material: paint('#8dbd52') }] },
        { on: 'Grass', count: flowers, seed: seed + 3, objects: petals('#f6efe6') },
        { on: 'Grass', count: Math.round(flowers * 0.6), seed: seed + 4, objects: petals('#e58fa6') },
      ],
    },
    body: { as: 'stays', ground: 'grass' },
  };
}

/** One skirt of a pine: a cone with a wavy hem, a little hollow under it. */
const skirt = (z, r, tall, seed) => { const any = chance(seed), n = 22, hem = Array.from({ length: n }, (_, i) => (i % 2 ? 1 : 0.86) * (0.94 + any() * 0.12)); const at = (a) => hem[Math.round((a / TAU) * n) % n]; return rings([{ z: z + tall, out: () => r * 0.04 }, { z: z + tall * 0.45, out: (a) => r * 0.5 * (0.7 + 0.3 * at(a)) }, { z, out: (a) => r * at(a) }, { z: z + tall * 0.12, out: (a) => r * 0.5 * at(a) }], n); };
const lump = (r, seed, flat = 0.75) => { const any = chance(seed), n = 11, rows = [0.95, 0.7, 0.2, -0.35, -0.8]; const by = rows.map(() => Array.from({ length: n }, () => 0.84 + any() * 0.3)); return rings(rows.map((h, k) => ({ z: h * r * flat, out: (a) => Math.sqrt(1 - h * h * 0.92) * r * by[k][Math.round((a / TAU) * n) % n] })), n); };

const iron = paint('#33363f', 0.5, { metal: 0.6 }), wood = paint('#b98552', 0.85), dark = paint('#8f6238', 0.9);
const kinds = {
  explorer: { version: 1, name: 'Explorer', look: { model: 'models/explorer.glb' } },
  'start-island': island('First island', 3.4, 11, 1500, 46),
  'middle-island': island('Middle island', 2.6, 23, 850, 30),
  'lighthouse-island': island('Lighthouse island', 3.8, 37, 1700, 40),
  'small-island': island('Small island', 1.65, 41, 340, 16),
  stone: { version: 1, name: 'Floating stone', look: { objects: [
    { name: 'Moss', kind: 'cylinder', at: [0, 0, -0.06], scale: [0.6, 0.6, 0.06], material: paint('#6ea348', 0.95), smooth: true, ...bevel(0.05, 3) },
    { name: 'Rock', kind: 'mesh', at: [0, 0, -0.1], mesh: rings([{ z: 0, out: () => 0.56 }, { z: -0.2, out: (a) => 0.5 + 0.05 * Math.sin(a * 3) }, { z: -0.45, out: (a) => 0.28 + 0.05 * Math.sin(a * 4) }, { z: -0.75, out: () => 0.04 }], 11), material: paint('#8b6a52', 0.95) },
  ] }, body: { as: 'stays', ground: 'stone', solid: [{ kind: 'cylinder', at: [0, 0, -0.2], scale: [0.6, 0.6, 0.2] }] } },
  plank: { version: 1, name: 'Step', look: { objects: [{ kind: 'cube', at: [0, 0, -0.06], scale: [0.27, 0.58, 0.06], material: wood, ...bevel(0.025) }] }, body: { as: 'stays', ground: 'wood' } },
  raft: { version: 1, name: 'Raft', look: { objects: [
    ...[-0.6, -0.2, 0.2, 0.6].map((x) => ({ kind: 'cube', at: [x, 0, -0.06], scale: [0.185, 0.8, 0.06], material: wood, ...bevel(0.025) })),
    ...[-0.5, 0.5].map((y) => ({ kind: 'cube', at: [0, y, -0.17], scale: [0.78, 0.07, 0.05], material: dark, ...bevel(0.015) })),
    { kind: 'sphere', at: [0, 0, -0.34], scale: [0.22, 0.22, 0.16], material: paint('#7fd6d0', 0.3, { emit: 1.6 }), smooth: true },
  ] }, body: { as: 'stays', ground: 'wood', solid: [{ kind: 'cube', at: [0, 0, -0.1], scale: [0.8, 0.8, 0.1] }] } },
  tree: { version: 1, name: 'Tree', look: { objects: [
    { name: 'Trunk', kind: 'cylinder', at: [0, 0, 0.4], scale: [0.11, 0.11, 0.45], material: paint('#6b4a35'), smooth: true },
    ...[[0.62, 0.8, 0.95, '#2f6b4a'], [1.12, 0.66, 0.85, '#37784f'], [1.58, 0.5, 0.75, '#418556'], [1.98, 0.33, 0.62, '#4b9160']].map(([z, r, tall, colour], i) => ({ name: 'Leaves', kind: 'mesh', mesh: skirt(z, r, tall, 60 + i), material: paint(colour, 0.95) })),
  ] }, body: { as: 'stays', solid: [{ kind: 'cylinder', at: [0, 0, 0.8], scale: [0.16, 0.16, 0.8] }] } },
  bush: { version: 1, name: 'Bush', look: { objects: [
    { kind: 'mesh', at: [0, 0, 0.16], mesh: lump(0.34, 71), material: paint('#4f8a4a', 0.95) }, { kind: 'mesh', at: [0.27, 0.1, 0.11], mesh: lump(0.23, 72), material: paint('#5f9a50', 0.95) }, { kind: 'mesh', at: [-0.2, 0.17, 0.1], mesh: lump(0.21, 73), material: paint('#478044', 0.95) },
  ] }, body: { as: 'stays', solid: [{ kind: 'cylinder', at: [0, 0, 0.15], scale: [0.3, 0.3, 0.2] }] } },
  rock: { version: 1, name: 'Rock', look: { objects: [
    { kind: 'mesh', at: [0, 0, 0.14], mesh: lump(0.42, 81, 0.68), material: paint('#9a9b9f', 0.95) }, { kind: 'mesh', at: [0.4, -0.18, 0.08], mesh: lump(0.23, 82, 0.7), material: paint('#8c8e94', 0.95) },
  ] }, body: { as: 'stays', ground: 'stone' } },
  crate: { version: 1, name: 'Crate', look: { objects: [
    { kind: 'cube', scale: [0.31, 0.31, 0.31], material: wood, ...bevel(0.02) },
    ...[-1, 1].flatMap((x) => [-1, 1].flatMap((y) => [
      { kind: 'cube', at: [x * 0.3, y * 0.3, 0], scale: [0.05, 0.05, 0.345], material: dark, ...bevel(0.012) },
      { kind: 'cube', at: [x * 0.3, 0, y * 0.3], scale: [0.045, 0.27, 0.045], material: dark, ...bevel(0.012) },
      { kind: 'cube', at: [0, x * 0.3, y * 0.3], scale: [0.27, 0.045, 0.045], material: dark, ...bevel(0.012) },
    ])),
  ] }, body: { as: 'falls', solid: [{ kind: 'cube', scale: [0.345, 0.345, 0.345] }], kg: 14, grip: 0.6, bounce: 0.1 } },
  lantern: { version: 1, name: 'Lantern', look: { objects: [
    { kind: 'cylinder', at: [0, 0, 0.04], scale: [0.15, 0.15, 0.05], material: iron, smooth: true, ...bevel(0.02) },
    { kind: 'cylinder', at: [0, 0, 0.5], scale: [0.03, 0.03, 0.45], material: iron, smooth: true },
    { kind: 'cylinder', at: [0, 0, 0.965], scale: [0.12, 0.12, 0.025], material: iron, smooth: true, ...bevel(0.01) },
    { name: 'Glass', kind: 'sphere', at: [0, 0, 1.14], scale: [0.16, 0.16, 0.18], material: paint('#dfe6ee', 0.25), smooth: true, lit: { colour: '#ffc45e', emit: 9 } },
    { kind: 'cone', at: [0, 0, 1.36], scale: [0.2, 0.2, 0.09], material: iron, smooth: true },
    { kind: 'sphere', at: [0, 0, 1.47], scale: [0.028, 0.028, 0.028], material: iron, smooth: true },
  ], light: { at: [0, 0, 1.14], colour: '#ffb14a', power: 900, far: 7 } },
  body: { as: 'stays', solid: [{ kind: 'cylinder', at: [0, 0, 0.7], scale: [0.09, 0.09, 0.7] }], near: 0.8 } },
  lighthouse: { version: 1, name: 'Lighthouse', look: { objects: [
    { kind: 'cylinder', at: [0, 0, 0.12], scale: [1.28, 1.28, 0.14], material: paint('#b9b2a6', 0.95), smooth: true, ...bevel(0.05) },
    { kind: 'mesh', mesh: rings([{ z: 5.2, out: () => 0.68 }, { z: 0.2, out: () => 1.08 }], 40), smooth: true, material: paint('#f4ede1', 0.8) },
    ...[[1.05, 1.95], [3.1, 4.0]].map(([low, high]) => ({ kind: 'mesh', smooth: true, mesh: rings([high, low].map((z) => ({ z, out: () => 1.095 - (z - 0.2) * 0.08 })), 40), material: paint('#cf4b3f', 0.75) })),
    { kind: 'cube', at: [0, -1.02, 0.62], scale: [0.27, 0.07, 0.46], turn: [-4.6, 0, 0], material: paint('#4a5a72', 0.7), ...bevel(0.04) },
    { kind: 'sphere', at: [0.17, -1.1, 0.6], scale: [0.03, 0.03, 0.03], material: paint('#e8c05a', 0.3, { metal: 1 }), smooth: true },
    ...[[2.5, 0.96], [4.5, 0.8]].map(([z, r]) => ({ kind: 'cube', at: [0, -r + 0.03, z], scale: [0.13, 0.06, 0.19], turn: [-4.6, 0, 0], material: paint('#4a5a72', 0.4), ...bevel(0.03) })),
    { kind: 'cylinder', at: [0, 0, 5.24], scale: [0.98, 0.98, 0.07], material: paint('#333c4f', 0.6), smooth: true, ...bevel(0.03) },
    ...Array.from({ length: 12 }, (_, i) => { const a = (i / 12) * TAU; return { kind: 'cylinder', at: [near(Math.cos(a) * 0.9), near(Math.sin(a) * 0.9), 5.5], scale: [0.016, 0.016, 0.22], material: iron, smooth: true }; }),
    { kind: 'cylinder', at: [0, 0, 5.72], scale: [0.915, 0.915, 0.016], material: iron, smooth: true },
    { name: 'Lamp', kind: 'cylinder', at: [0, 0, 5.75], scale: [0.46, 0.46, 0.44], material: paint('#dfe6ee', 0.2), smooth: true, ...bevel(0.06, 3), lit: { colour: '#ffd98a', emit: 12 } },
    ...Array.from({ length: 6 }, (_, i) => { const a = (i / 6) * TAU; return { kind: 'cylinder', at: [near(Math.cos(a) * 0.49), near(Math.sin(a) * 0.49), 5.75], scale: [0.022, 0.022, 0.46], material: iron, smooth: true }; }),
    { kind: 'cone', at: [0, 0, 6.52], scale: [0.72, 0.72, 0.32], material: paint('#cf4b3f', 0.7), smooth: true },
    { kind: 'sphere', at: [0, 0, 6.87], scale: [0.07, 0.07, 0.07], material: iron, smooth: true },
  ], light: { at: [0, 0, 5.75], colour: '#ffd27a', power: 60000, far: 70, beam: 7 } },
  body: { as: 'stays', ground: 'stone', solid: [{ kind: 'cylinder', at: [0, 0, 2.6], scale: [1.08, 1.08, 2.6] }] } },
  cloud: { version: 1, name: 'Cloud', look: { objects: [[0, 0, 0, 1.7], [1.6, 0.3, -0.2, 1.2], [-1.6, 0.2, -0.15, 1.25], [0.7, 0.8, 0.45, 1.1], [2.7, 0.1, -0.35, 0.7], [-2.7, 0, -0.35, 0.75]].map(([x, y, z, s]) => ({ kind: 'sphere', at: [x, y, z], scale: [near(s * 1.25), s, near(s * 0.62)], material: paint('#fff3ea', 1, { emit: 0.12 }), smooth: true })) } },
};
// Islands far off, only to look at.
const far = island('Far island', 3, 90, 0, 0);
kinds['far-island'] = { version: 1, name: 'Far island', look: { objects: [...far.look.objects, ...[[-1.2, 0.5, 1], [0.9, 1.1, 0.8], [1.3, -0.9, 1.15]].flatMap(([x, y, s]) => kinds.tree.look.objects.map((o) => ({ ...o, at: (o.at ?? [0, 0, 0]).map((v, i) => near(v * s + [x, y, 0][i])), scale: (o.scale ?? [1, 1, 1]).map((v) => near(v * s)) })))] } };

const things = [];
const count = {};
const put = (kind, at, more = {}) => { count[kind] = (count[kind] ?? 0) + 1; things.push({ id: `${kind}-${count[kind]}`, kind, at: at.map(near), ...more }); };
const spin = (deg) => ({ turn: [0, 0, near(deg)] });
put('start-island', [0, 0, 0]);
put('middle-island', [7, 3.2, 0.9]);
put('lighthouse-island', [14.5, 8, 2.2]);
put('small-island', [2.5, 8.5, 0.6]);
for (let i = 0; i < 4; i++) put('plank', [3.55 + i * 0.52, 1.62 + i * 0.22, 0.12 + i * 0.2], spin(23));
for (let i = 0; i < 8; i++) { const t = (i + 0.5) / 8; put('plank', [9.05 + t * 2.9, 4.65 + t * 1.75, 0.98 + t * 1.2 - Math.sin(t * Math.PI) * 0.12], spin(31)); }
put('stone', [1.2, 4.35, 0.12]);
put('stone', [1.75, 5.95, 0.36], { size: 0.9 });
put('raft', [5.1, 8.45, 0.6], { travels: { by: [4.75, -0.1, 1.55], seconds: 11 } });
// West over stones that climb, on north, and back to the lighthouse by another; and south, off the middle island.
for (const [x, y, z, s] of [[-0.6, 9.5, 0.8, 0.9], [-2.55, 10.4, 1.15, 0.8], [-4.4, 13.9, 1.75, 0.85], [-3.1, 15.4, 2.1, 0.75], [-1.3, 16.5, 2.45, 0.85], [9, 0.4, 1, 0.9], [10.7, -0.8, 1.2, 0.8], [12.3, -2.1, 1.45, 0.85]]) put('stone', [x, y, z], { size: s });
put('small-island', [-5.6, 11.6, 1.5], spin(140));
put('small-island', [1.9, 17.6, 2.7], { size: 1.15, ...spin(250) });
put('small-island', [14.6, -3.5, 1.7], spin(60));
put('raft', [4.9, 16.7, 2.7], { travels: { by: [6.1, -4.9, -0.5], seconds: 13 } });
for (const [x, y, z, s, t] of [[-2.05, 1.5, 0, 1.15, 0], [-0.95, 2.45, 0, 0.85, 40], [-2.5, -0.5, 0, 0.8, 80], [6, 4.75, 0.9, 0.95, 10], [8.5, 1.75, 0.9, 0.75, 70], [12.3, 9.3, 2.2, 1.05, 20], [13.2, 10.6, 2.2, 1.3, 55], [17, 6.4, 2.2, 0.95, 5], [2.35, 9.35, 0.6, 0.8, 30], [-6.3, 12.2, 1.5, 0.9, 15], [1.3, 18.6, 2.7, 1, 65], [2.6, 18.5, 2.7, 0.7, 25], [15.4, -4.1, 1.7, 0.85, 90]]) put('tree', [x, y, z], { size: s, ...spin(t) });
for (const [x, y, z, s, t] of [[2, -1.7, 0, 1, 20], [-1.5, -2.2, 0, 0.7, 130], [8.1, 4.8, 0.9, 0.85, 60], [16.6, 10.2, 2.2, 1.1, 200]]) put('rock', [x, y, z], { size: s, ...spin(t) });
for (const [x, y, z, s, t] of [[-0.2, 2.9, 0, 0.9, 0], [-2.9, 0.6, 0, 0.8, 90], [5.3, 1.5, 0.9, 0.8, 50], [13.4, 5.2, 2.2, 0.9, 10], [17.4, 8.4, 2.2, 1, 170], [1.4, 8.9, 0.6, 0.7, 80], [-5.2, 12.6, 1.5, 0.8, 30], [0.9, 17.4, 2.7, 0.9, 110], [14.9, -2.6, 1.7, 0.7, 10]]) put('bush', [x, y, z], { size: s, ...spin(t) });
for (const [x, y, z, t] of [[-0.9, -1.75, 0.36, 18], [-0.05, -2.35, 0.36, 48], [-0.62, -1.95, 1.07, 30]]) put('crate', [x, y, z], spin(t));
for (const [x, y, z] of [[1.7, 1.75, 0], [5.75, 2.5, 0.9], [8.3, 3.55, 0.9], [2.5, 8.2, 0.6], [12.6, 7.2, 2.2], [-5.7, 11.5, 1.5], [1.9, 17.6, 2.7], [14.7, -3.4, 1.7]]) put('lantern', [x, y, z]);
put('lighthouse', [15, 8.9, 2.2]);
const any = chance(5);
for (let i = 0; i < 26; i++) { const a = any() * TAU, r = 26 + any() * 120; put('cloud', [7 + Math.cos(a) * r, 4 + Math.sin(a) * r, -16 + any() * 34], { size: near(0.9 + (r / 60) * (0.7 + any())), ...spin(any() * 360) }); }
for (let i = 0; i < 9; i++) { const a = (i / 9) * TAU + any() * 0.5, r = 45 + any() * 75; put('far-island', [7 + Math.cos(a) * r, 4 + Math.sin(a) * r, -9 + any() * 16], { size: near(1.2 + any() * 1.8), ...spin(any() * 360) }); }

const SQUARE = 64;
const squares = {};
for (const t of things) (squares[`${Math.floor(t.at[0] / SQUARE)}_${Math.floor(t.at[1] / SQUARE)}`] ??= []).push(t);

/** JSON with a list of numbers on one line, and a thing of a square on one line, so that a change shows as a small one. */
const text = (value) => `${JSON.stringify(value, null, 1).replace(/\[[^[\]{}"]*\]/g, (list) => list.replace(/\s+/g, ''))}\n`;
const write = (file, body) => { fs.mkdirSync(path.dirname(path.join(game, file)), { recursive: true }); fs.writeFileSync(path.join(game, file), body); };
for (const folder of ['kinds', 'squares']) fs.rmSync(path.join(game, folder), { recursive: true, force: true });
for (const [name, kind] of Object.entries(kinds)) write(`kinds/${name}.json`, text(kind));
for (const [name, list] of Object.entries(squares)) write(`squares/${name}.json`, `{"version":1,"things":[\n${list.map((t) => ` ${JSON.stringify(t)}`).join(',\n')}\n]}\n`);
write('game.json', text({
  version: 1, name: 'Lantern Island', play: 'explorer', start: [-0.6, -0.6, 0.05], facing: 40,
  moves: { speed: 4.2, jump: 1.2 }, camera: { back: 7, down: 20, wide: 46 }, music: 'evening',
  sky: { top: '#3d5cae', middle: '#a98fd0', horizon: '#ffc08e', below: '#5f58a6', strength: 0.8, clear: 210, sun: { from: 215, height: 19, colour: '#ffc58f', strength: 1 } },
}));
write('rules.json', text({ version: 1, rules: [
  { when: { touches: { what: 'lantern', first_time: true } }, do: [{ light: 'it' }, { play: 'chime' }, { count: 'lanterns' }] },
  { when: { all_lit: 'lantern' }, do: [{ light: 'lighthouse' }, { play: 'shine' }, { say: 'The lighthouse shines' }, 'win'] },
  { when: { falls_below: -9 }, do: [{ play: 'back' }, 'go_back'] },
] }));
const size = (dir) => fs.readdirSync(dir, { withFileTypes: true }).reduce((s, f) => s + (f.isDirectory() ? size(path.join(dir, f.name)) : fs.statSync(path.join(dir, f.name)).size), 0);
console.log(`Lantern Island: ${Object.keys(kinds).length} kinds, ${things.length} things in ${Object.keys(squares).length} squares, ${Math.round(size(game) / 1024)} KB`);
