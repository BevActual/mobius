// Lantern Trail: three levels with somebody in them, out of Lantern Island's kinds (run island.mjs first) and a few of
// its own. Writes only what is its own; world/src/starts.rs lays it over Lantern Island.
//
//   node crates/mobius-play/maker/trail.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const games = path.join(path.dirname(fileURLToPath(import.meta.url)), '../world/games');
const island = path.join(games, 'lantern-island'), game = path.join(games, 'lantern-trail');
const near = (v) => Math.round(v * 1000) / 1000;
const paint = (colour, rough = 0.9, more = {}) => ({ colour, rough, ...more });
const ball = (at, scale, material, more = {}) => ({ kind: 'sphere', at, scale, material, smooth: true, ...more });
const kindOf = (name) => JSON.parse(fs.readFileSync(path.join(island, `kinds/${name}.json`), 'utf8'));

// ---- Snow: the same shapes, white where things grow -----------------------------------------------------------------
const snowy = (name, title) => {
  const kind = kindOf(name);
  kind.name = title;
  for (const o of kind.look.objects) if (/^(Grass|Moss|Leaves)$/.test(o.name ?? '')) o.material = paint(o.name === 'Leaves' ? '#e6eef4' : '#eef3f7', 0.85);
  for (const o of kind.look.objects) if (o.name === 'Rock') o.material = paint('#7d7f8c', 0.95);
  delete kind.look.grows;
  if (kind.body.ground === 'grass') kind.body.ground = 'snow';
  return kind;
};
const dark = '#3b2f63', eye = { emit: 6 };
const shade = (mind) => ({ version: 1, name: 'Shade', look: { objects: [
  ball([0, 0, 0.62], [0.36, 0.36, 0.5], paint(dark)), ball([0, 0, 0.22], [0.44, 0.44, 0.22], paint('#33295a')),
  ...[0.12, -0.12].map((y) => ball([0.3, y, 0.78], [0.07, 0.07, 0.1], paint('#ffe27a', 0.5, eye))),
  ...[0.2, -0.2].map((y) => ({ kind: 'cone', at: [0, y, 1.13], scale: [0.07, 0.07, 0.2], turn: [y > 0 ? -18 : 18, 0, 0], material: paint(dark), smooth: true })),
] }, body: { as: 'stays', solid: [{ kind: 'cylinder', at: [0, 0, 0.55], scale: [0.4, 0.4, 0.55] }] }, mind });
const white = paint('#f4f7fa', 0.85), coal = paint('#23242a', 0.6);
const kinds = {
  'snow-start': snowy('start-island', 'Snowy first island'), 'snow-middle': snowy('middle-island', 'Snowy middle island'), 'snow-small': snowy('small-island', 'Snowy small island'),
  'snow-tree': snowy('tree', 'Snowy tree'), 'snow-stone': snowy('stone', 'Snowy stone'),
  shade: shade({ alone: 'round', sees: 4.5, then: 'chases', after: 'goes_home', speed: 3 }),
  watcher: { ...shade({ alone: 'round', sees: 5, then: 'calls', after: 'goes_home', speed: 3.2 }), name: 'Watcher' },
  snowman: { version: 1, name: 'Snowman', look: { objects: [
    ball([0, 0, 0.36], [0.42, 0.42, 0.38], white), ball([0, 0, 0.92], [0.3, 0.3, 0.28], white), ball([0, 0, 1.32], [0.21, 0.21, 0.2], white),
    ...[0.08, -0.08].map((y) => ball([0.18, y, 1.38], [0.03, 0.03, 0.035], coal)),
    { kind: 'cone', at: [0.28, 0, 1.31], scale: [0.045, 0.045, 0.13], turn: [0, 90, 0], material: paint('#e8863a', 0.7), smooth: true },
    { kind: 'cylinder', at: [0, 0, 1.5], scale: [0.24, 0.24, 0.02], material: coal, smooth: true }, { kind: 'cylinder', at: [0, 0, 1.63], scale: [0.16, 0.16, 0.13], material: coal, smooth: true },
  ] }, body: { as: 'stays', solid: [{ kind: 'cylinder', at: [0, 0, 0.75], scale: [0.36, 0.36, 0.75] }] }, mind: { alone: 'stands', sees: 7, then: 'throws', throws: 'snowball', speed: 2 } },
  snowball: { version: 1, name: 'Snowball', look: { objects: [ball([0, 0, 0], [0.13, 0.13, 0.13], white)] }, body: { as: 'nothing', near: 0.25 } },
  keeper: { version: 1, name: 'Keeper', look: { objects: [
    { kind: 'cone', at: [0, 0, 0.42], scale: [0.36, 0.36, 0.44], material: paint('#2f6f8f', 0.9), smooth: true }, ball([0, 0, 0.92], [0.2, 0.2, 0.2], paint('#f0c8a4', 0.8)),
    ball([0.07, 0, 0.82], [0.17, 0.17, 0.16], paint('#f3f0ea', 1)), { kind: 'cone', at: [-0.02, 0, 1.25], scale: [0.21, 0.21, 0.26], turn: [0, -8, 0], material: paint('#d9a13c', 0.9), smooth: true },
    ...[0.07, -0.07].map((y) => ball([0.18, y, 0.96], [0.022, 0.022, 0.03], coal)),
  ] }, body: { as: 'stays', solid: [{ kind: 'cylinder', at: [0, 0, 0.6], scale: [0.28, 0.28, 0.6] }] }, mind: { alone: 'stands', sees: 3, then: 'talks', says: ['Light them all. The shades sleep in the dark', 'Jump on one and it is gone'], speed: 1.5 } },
  heart: { version: 1, name: 'Heart', look: { objects: [...[0.1, -0.1].map((y) => ball([0, y, 0.62], [0.09, 0.135, 0.135], paint('#ff5b6b', 0.3, { emit: 1.2 }))), { kind: 'cone', at: [0, 0, 0.44], scale: [0.09, 0.205, 0.17], turn: [180, 0, 0], material: paint('#ff5b6b', 0.3, { emit: 1.2 }), smooth: true }] }, body: { as: 'nothing', near: 0.6 } },
  gate: { version: 1, name: 'Gate', look: { objects: [
    ...[0.75, -0.75].map((y) => ({ kind: 'cylinder', at: [0, y, 0.95], scale: [0.13, 0.13, 0.95], material: paint('#8d93a6', 0.8), smooth: true })),
    { kind: 'cube', at: [0, 0, 1.95], scale: [0.17, 1, 0.12], material: paint('#7b8196', 0.8), modifiers: [{ type: 'bevel', width: 0.04, segments: 2 }] },
    { name: 'Light', kind: 'cube', at: [0, 0, 0.93], scale: [0.02, 0.62, 0.9], material: paint('#3a4260', 0.4), lit: { colour: '#9fd8ff', emit: 3 } },
  ], light: { at: [0.4, 0, 1], colour: '#9fd8ff', power: 500, far: 6 } }, body: { as: 'stays', near: 0.9, solid: [0.75, -0.75].map((y) => ({ kind: 'cylinder', at: [0, y, 0.95], scale: [0.14, 0.14, 0.95] })) } },
};

// ---- The three levels ------------------------------------------------------------------------------------------------
function level() {
  const things = [], count = {};
  const put = (kind, at, more = {}) => { count[kind] = (count[kind] ?? 0) + 1; things.push({ id: `${kind}-${count[kind]}`, kind, at: at.map(near), ...more }); };
  const spin = (deg) => ({ turn: [0, 0, near(deg)] });
  /** Steps from one place to another, the height of each between theirs. */
  const steps = (a, b, n) => { const turn = (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI; for (let i = 0; i < n; i++) { const t = (i + 0.5) / n; put('plank', [0, 1, 2].map((k) => a[k] + (b[k] - a[k]) * t), spin(turn)); } };
  const sky = (seed, clouds, far) => {
    const any = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    for (let i = 0; i < clouds; i++) { const a = any() * 6.283, r = 28 + any() * 110; put('cloud', [7 + Math.cos(a) * r, 4 + Math.sin(a) * r, -16 + any() * 34], { size: near(0.9 + (r / 60) * (0.7 + any())), ...spin(any() * 360) }); }
    for (let i = 0; i < far; i++) { const a = (i / far) * 6.283 + any() * 0.5, r = 45 + any() * 70; put('far-island', [7 + Math.cos(a) * r, 4 + Math.sin(a) * r, -9 + any() * 16], { size: near(1.2 + any() * 1.6), ...spin(any() * 360) }); }
  };
  return { things, put, spin, steps, sky };
}
const first = level(), snow = level(), night = level();
{
  const { put, spin, steps, sky } = first;
  put('start-island', [0, 0, 0]); put('middle-island', [7, 3.2, 0.9]); put('lighthouse-island', [14.5, 8, 2.2]);
  steps([3.3, 1.5, 0.02], [5.3, 2.35, 0.82], 4); steps([9.05, 4.65, 1], [11.95, 6.4, 2.16], 8);
  put('keeper', [1.6, -0.9, 0.02], spin(150));
  for (const [x, y, z] of [[0.6, 2.1, 0], [7, 4.9, 0.9], [13.2, 9.6, 2.2], [16.6, 6.6, 2.2]]) put('lantern', [x, y, z]);
  put('shade', [8.4, 2.4, 0.92], { ...spin(90), round: [[-0.4, 2, 0], [-2.4, 1.4, 0], [-1.6, -0.3, 0]] });
  put('shade', [13, 6.6, 2.22], { ...spin(0), round: [[2.4, -0.8, 0], [3.6, 1.6, 0], [1, 2.4, 0]] });
  for (const [x, y, z, s, t] of [[-2.05, 1.5, 0, 1.15, 0], [-2.5, -0.5, 0, 0.8, 80], [6, 1.4, 0.9, 0.8, 10], [11.9, 9.6, 2.2, 1.05, 20], [13.2, 11, 2.2, 1.2, 55]]) put('tree', [x, y, z], { size: s, ...spin(t) });
  for (const [x, y, z, s, t] of [[-1.5, -2.2, 0, 0.7, 130], [16.8, 9.9, 2.2, 1.1, 200]]) put('rock', [x, y, z], { size: s, ...spin(t) });
  for (const [x, y, z, s, t] of [[-0.6, 2.7, 0, 0.8, 0], [17.4, 8.2, 2.2, 0.9, 170]]) put('bush', [x, y, z], { size: s, ...spin(t) });
  sky(5, 22, 7);
}
{
  const { put, spin, steps, sky } = snow;
  put('snow-start', [0, 0, 0]); put('snow-middle', [8.4, 1, 0.6]); put('snow-small', [13.6, 5.6, 1.5]); put('snow-middle', [8.2, 10.4, 2.1], spin(70)); put('snow-start', [0.4, 9.6, 2.5], spin(150));
  for (const [x, y, z] of [[4.3, 0.35, 0.15]]) put('snow-stone', [x, y, z]);
  for (const [x, y, z] of [[11.35, 3.35, 0.95]]) put('snow-stone', [x, y, z]);
  for (const [x, y, z] of [[11.7, 7.6, 1.8]]) put('snow-stone', [x, y, z]);
  steps([5.7, 10.2, 2.12], [3.9, 9.95, 2.48], 4);
  for (const [x, y, z] of [[-1.4, 1.7, 0], [8.5, 2.7, 0.6], [13.9, 6, 1.5], [7.4, 11.9, 2.1]]) put('lantern', [x, y, z]);
  put('snowman', [9.9, 0.1, 0.62], spin(180)); put('snowman', [9.6, 11.4, 2.12], spin(230));
  put('shade', [1.9, 8.4, 2.52], { ...spin(90), round: [[0, 2.3, 0], [-2.6, 2.4, 0], [-2.8, 0.2, 0]] });
  put('heart', [13, 4.7, 1.5]);
  put('gate', [-1.7, 10.2, 2.5], spin(-15));
  for (const [x, y, z, s, t] of [[0.3, -2.7, 0, 1.1, 0], [1.7, -1.8, 0, 0.85, 50], [7.2, -0.6, 0.6, 0.8, 80], [-1, 12, 2.5, 1.15, 20], [0.9, 12.3, 2.5, 0.8, 60]]) put('snow-tree', [x, y, z], { size: s, ...spin(t) });
  put('rock', [2, 1.6, 0], { size: 0.8, ...spin(40) });
  sky(8, 22, 0);
}
{
  const { put, spin, steps, sky } = night;
  put('start-island', [0, 0, 0], spin(200)); put('small-island', [1.9, 7.2, 0.5]); put('middle-island', [7, 3.2, 0.9], spin(90)); put('small-island', [8.6, 9.4, 1.6], spin(120)); put('lighthouse-island', [14.5, 8, 2.2]);
  put('stone', [0.9, 4.5, 0.15]); put('raft', [4.1, 7.4, 0.5], { travels: { by: [2.4, 1.4, 1], seconds: 7 } });
  steps([3.3, 1.5, 0.02], [5.3, 2.35, 0.82], 4); steps([9.05, 4.65, 1], [11.95, 6.4, 2.16], 8);
  for (const [x, y, z] of [[1.5, 7.5, 0.5], [7.6, 4.8, 0.9], [8.9, 9.8, 1.6], [12.6, 9.4, 2.2], [16.8, 6.4, 2.2]]) put('lantern', [x, y, z]);
  put('watcher', [8.2, 2.3, 0.92], { ...spin(90), round: [[-0.4, 2.2, 0], [-2.2, 1.4, 0]] });
  put('watcher', [13, 6.4, 2.22], { ...spin(0), round: [[2.4, -0.8, 0], [3.8, 1.8, 0]] });
  put('watcher', [16.6, 9.9, 2.22], { ...spin(180), round: [[-1.6, 0.8, 0]] });
  put('heart', [0.9, -1.6, 0]); put('heart', [9.2, 8.6, 1.6]);
  put('lighthouse', [14.6, 8.4, 2.2]);
  for (const [x, y, z, s, t] of [[-2.05, 1.5, 0, 1.15, 0], [-2.5, -0.5, 0, 0.8, 80], [5.6, 4.6, 0.9, 0.9, 10], [13.2, 11, 2.2, 1.2, 55], [17.4, 8.4, 2.2, 0.9, 5]]) put('tree', [x, y, z], { size: s, ...spin(t) });
  sky(12, 12, 6);
}

const SQUARE = 64;
const text = (value) => `${JSON.stringify(value, null, 1).replace(/\[[^[\]{}"]*\]/g, (list) => list.replace(/\s+/g, ''))}\n`;
fs.rmSync(game, { recursive: true, force: true });
const write = (file, body) => { fs.mkdirSync(path.dirname(path.join(game, file)), { recursive: true }); fs.writeFileSync(path.join(game, file), body); };
const squares = (folder, things) => {
  const all = {};
  for (const t of things) (all[`${Math.floor(t.at[0] / SQUARE)}_${Math.floor(t.at[1] / SQUARE)}`] ??= []).push(t);
  for (const [name, list] of Object.entries(all)) write(`${folder}squares/${name}.json`, `{"version":1,"things":[\n${list.map((t) => ` ${JSON.stringify(t)}`).join(',\n')}\n]}\n`);
};
for (const [name, kind] of Object.entries(kinds)) write(`kinds/${name}.json`, text(kind));
squares('', first.things); squares('levels/snow-harbor/', snow.things); squares('levels/night-watch/', night.things);
const base = JSON.parse(fs.readFileSync(path.join(island, 'game.json'), 'utf8'));
write('game.json', text({ ...base, name: 'Lantern Trail', level: 'First Light', hearts: 3 }));
write('levels/snow-harbor/level.json', text({ version: 1, name: 'Snow Harbor', start: [-0.6, -0.6, 0.05], facing: 20, sky: { top: '#6d93c4', middle: '#a9c4dd', horizon: '#dfe9f0', below: '#b4c6d6', strength: 0.75, clear: 150, sun: { from: 250, height: 32, colour: '#fff1e0', strength: 0.75 } } }));
write('levels/night-watch/level.json', text({ version: 1, name: 'Night Watch', start: [-0.6, -0.6, 0.05], facing: 60, sky: { top: '#101a42', middle: '#22336b', horizon: '#41598f', below: '#18244d', strength: 0.75, clear: 170, sun: { from: 140, height: 42, colour: '#a9bdf0', strength: 0.5 } } }));
const line = (r) => ` ${JSON.stringify(r)}`;
write('rules.json', `{"version":1,"rules":[\n${[
  { when: { touches: { what: 'lantern', first_time: true } }, do: [{ light: 'it' }, { play: 'chime' }, 'keep'] },
  { when: { touches: { what: 'heart' } }, do: ['gain_heart', { vanish: 'it' }, { play: 'chime' }] },
  ...['shade', 'watcher', 'snowball'].map((what) => ({ when: { touches: { what } }, do: ['lose_heart', { play: 'back' }] })),
  ...['shade', 'watcher'].map((what) => ({ when: { lands_on: what }, do: [{ vanish: 'it' }, { play: 'land' }] })),
  { in: 'first', when: { all_lit: 'lantern' }, do: [{ play: 'shine' }, { say: 'On to the snow' }, { go_to: 'snow-harbor' }] },
  { in: 'snow-harbor', when: { all_lit: 'lantern' }, do: [{ light: 'gate' }, { play: 'shine' }, { say: 'The gate is open' }] },
  { in: 'snow-harbor', when: { touches: { what: 'gate' } }, if: { all_lit: 'lantern' }, do: [{ go_to: 'night-watch' }] },
  { in: 'night-watch', when: { all_lit: 'lantern' }, do: [{ light: 'lighthouse' }, { play: 'shine' }, { say: 'The night is over' }, 'win'] },
  { when: { falls_below: -9 }, do: [{ play: 'back' }, 'lose_heart', 'go_back'] },
].map(line).join(',\n')}\n]}\n`);
console.log('Lantern Trail', Object.fromEntries(Object.entries({ first, snow, night }).map(([n, l]) => [n, l.things.length])));
