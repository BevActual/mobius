/**
 * Pieces that come with Play: shapes to build with, and things that already do what they are for. One that is put in a game
 * is a kind of that game from then on, in its own files, with the rules it needs, and can be changed in every way.
 */
import { addThing, apply, changeFile, changeRules, freeName, nameOf, readGame, several, written, type Do, type Game, type Kind, type Patch, type Rule, type Texts, type V3 } from './play-format';

type Shape = NonNullable<NonNullable<Kind['look']>['objects']>[number];
type Made = Omit<Kind, 'name'>;
export interface ReadyPiece { id: string; name: string; group: 'Shapes' | 'To find' | 'Somebody' | 'The world'; about: string; kind: Made; /** What the game does about it, for a kind of this name. */ rules?: (kind: string, g: Game) => Rule[]; /** Something else it needs in the game. */ needs?: string; /** It counts for nothing without hearts to lose. */ hurts?: boolean; /** Always a kind of its own, to be changed without the others. */ own?: boolean }

const m = (colour: string, rough = 0.75, more: object = {}) => ({ colour, rough, metal: 0, ...more });
const o = (name: string, kind: string, at: V3, scale: V3, material: object, more: Partial<Shape> = {}): Shape => ({ name, kind, at, scale, smooth: true, material, ...more });
const soft = (width: number) => ({ modifiers: [{ type: 'bevel', width, segments: 3 }] });
const shape = (id: string, name: string, kind: string, scale: V3, colour: string, more: Partial<Shape> = {}, body: Kind['body'] = { as: 'stays' }): ReadyPiece => ({ id, name, group: 'Shapes', own: true, about: '', kind: { look: { objects: [o(name, kind, [0, 0, scale[2]], scale, m(colour), more)] }, body } });
const gone: Do = { vanish: 'it' };
const touch = (what: string, ...does: Do[]): Rule => ({ when: { touches: { what } }, do: does });
const counts = (g: Game, kind: string, name: string) => several(g.kinds.has(kind) ? nameOf(g, kind) : name).toLowerCase();

export const PIECES: readonly ReadyPiece[] = [
  shape('block', 'Block', 'cube', [0.5, 0.5, 0.5], '#8fa3c4', soft(0.05)),
  shape('floor', 'Floor', 'cube', [3, 3, 0.15], '#b9a58c', soft(0.04)),
  shape('wall', 'Wall', 'cube', [0.12, 2, 1.25], '#c9c1b4', soft(0.03)),
  { id: 'ramp', name: 'Ramp', group: 'Shapes', own: true, about: '', kind: { look: { objects: [o('Ramp', 'cube', [0, 0, 0.42], [1.6, 1, 0.1], m('#b08a5c'), { turn: [0, -18, 0], ...soft(0.03) })] }, body: { as: 'stays' } } },
  shape('ball', 'Ball', 'sphere', [0.35, 0.35, 0.35], '#e4572e', {}, { as: 'falls', kg: 4 }),
  shape('pillar', 'Pillar', 'cylinder', [0.3, 0.3, 1.5], '#d8d2c6'),
  shape('cone', 'Cone', 'cone', [0.5, 0.5, 0.6], '#6fb58a'),

  { id: 'coin', name: 'Coin', group: 'To find', about: 'Counted when it is touched', kind: { look: { objects: [o('Coin', 'cylinder', [0, 0, 0.45], [0.22, 0.22, 0.04], m('#f4c350', 0.3, { metal: 0.3, emit: 0.25 }), { turn: [90, 0, 35], ...soft(0.02) }), o('Middle', 'cylinder', [0, 0, 0.45], [0.14, 0.14, 0.05], m('#ffe08a', 0.3, { emit: 0.25 }), { turn: [90, 0, 35] })] }, body: { as: 'nothing', near: 0.8 } },
    rules: (k, g) => [touch(k, gone, { play: 'coin' }, { count: counts(g, k, 'Coin') })] },
  { id: 'gem', name: 'Gem', group: 'To find', about: 'Counted, and rarer than a coin', kind: { look: { objects: [o('Top', 'cone', [0, 0, 0.66], [0.2, 0.2, 0.12], m('#63d2e8', 0.12, { emit: 0.25 }), { smooth: false }), o('Point', 'cone', [0, 0, 0.36], [0.2, 0.2, 0.18], m('#3fb4d6', 0.12, { emit: 0.25 }), { turn: [180, 0, 0], smooth: false })] }, body: { as: 'nothing', near: 0.8 } },
    rules: (k, g) => [touch(k, gone, { play: 'gem' }, { count: counts(g, k, 'Gem') })] },
  { id: 'heart', name: 'Heart', group: 'To find', about: 'Gives a heart back', hurts: true, kind: { look: { objects: [o('Heart', 'sphere', [0, 0.1, 0.55], [0.11, 0.16, 0.15], m('#ee4d63', 0.35, { emit: 0.3 })), o('Heart', 'sphere', [0, -0.1, 0.55], [0.11, 0.16, 0.15], m('#ee4d63', 0.35, { emit: 0.3 })), o('Heart', 'cone', [0, 0, 0.37], [0.1, 0.22, 0.2], m('#ee4d63', 0.35, { emit: 0.3 }), { turn: [180, 0, 0] })] }, body: { as: 'nothing', near: 0.8 } },
    rules: (k) => [touch(k, gone, { play: 'pick-up' }, 'gain_heart')] },
  { id: 'key', name: 'Key', group: 'To find', about: 'Opens one locked door', kind: { look: { objects: [o('Key', 'torus', [0, 0, 0.72], [0.12, 0.12, 0.12], m('#e9b949', 0.3, { metal: 0.5 }), { turn: [0, 90, 0] }), o('Key', 'cylinder', [0, 0, 0.42], [0.032, 0.032, 0.2], m('#e9b949', 0.3, { metal: 0.5 })), ...[0.26, 0.36].map((z) => o('Key', 'cube', [0, 0.07, z], [0.025, 0.07, 0.025], m('#e9b949', 0.3, { metal: 0.5 })))] }, body: { as: 'nothing', near: 0.8 } },
    rules: () => [] },
  { id: 'flag', name: 'Flag', group: 'To find', about: 'The game is won here', kind: { look: { objects: [o('Pole', 'cylinder', [0, 0, 1.2], [0.04, 0.04, 1.2], m('#e9e5dc', 0.4)), o('Flag', 'cube', [0, 0.42, 2.05], [0.02, 0.4, 0.26], m('#e4572e'), soft(0.01)), o('Foot', 'cylinder', [0, 0, 0.05], [0.28, 0.28, 0.05], m('#8b857a'), soft(0.02))] }, body: { as: 'stays', near: 1.1 } },
    rules: (k) => [touch(k, { play: 'win' }, 'win')] },

  { id: 'slime', name: 'Slime', group: 'Somebody', about: 'Comes after you, and takes a heart', hurts: true, kind: { mind: { alone: 'wanders', sees: 9, then: 'chases', after: 'stays_there', speed: 2.3 }, hearts: { has: 2, then: 'bursts' },
    look: { objects: [o('Body', 'sphere', [0, 0, 0.36], [0.52, 0.52, 0.42], m('#5fc46b', 0.18)), o('Foot', 'cylinder', [0, 0, 0.07], [0.56, 0.56, 0.08], m('#3f9e52', 0.3), soft(0.05)), ...[0.16, -0.16].flatMap((y) => [o('Eye', 'sphere', [0.42, y, 0.44], [0.09, 0.1, 0.12], m('#ffffff', 0.3)), o('Pupil', 'sphere', [0.49, y, 0.43], [0.04, 0.05, 0.07], m('#211b2b', 0.3))])] }, body: { as: 'stays', solid: [{ kind: 'cylinder', at: [0, 0, 0.38], scale: [0.45, 0.45, 0.38] }] } },
    rules: (k) => [touch(k, 'lose_heart')] },
  { id: 'villager', name: 'Villager', group: 'Somebody', about: 'Talks to you when you come near', kind: { mind: { alone: 'stands', sees: 3.5, then: 'talks', after: 'stays_there', speed: 1.4, says: ['Hello there', 'Have you seen the key?'] },
    look: { objects: [o('Coat', 'cone', [0, 0, 0.62], [0.4, 0.4, 0.62], m('#8a5fb0', 0.85)), o('Head', 'sphere', [0, 0, 1.28], [0.24, 0.24, 0.25], m('#efc7a2', 0.7)), o('Hat', 'sphere', [-0.03, 0, 1.4], [0.27, 0.27, 0.19], m('#5c3f7d', 0.85)), o('Brim', 'cylinder', [0.02, 0, 1.37], [0.34, 0.34, 0.025], m('#5c3f7d', 0.85)), ...[0.08, -0.08].map((y) => o('Eye', 'sphere', [0.22, y, 1.27], [0.025, 0.028, 0.04], m('#26202a', 0.3))), ...[0.36, -0.36].map((y) => o('Hand', 'sphere', [0.12, y, 0.72], [0.08, 0.08, 0.08], m('#efc7a2', 0.7)))] }, body: { as: 'stays', solid: [{ kind: 'cylinder', at: [0, 0, 0.75], scale: [0.36, 0.36, 0.75] }] } } },
  { id: 'bunny', name: 'Bunny', group: 'Somebody', about: 'Runs away when it sees you', kind: { mind: { alone: 'wanders', sees: 5, then: 'flees', after: 'stays_there', speed: 4 },
    look: { objects: [o('Body', 'sphere', [-0.04, 0, 0.24], [0.27, 0.19, 0.22], m('#efe6da', 0.95)), o('Head', 'sphere', [0.2, 0, 0.42], [0.15, 0.13, 0.13], m('#efe6da', 0.95)), ...[0.06, -0.06].map((y) => o('Ear', 'sphere', [0.14, y, 0.64], [0.035, 0.04, 0.15], m('#e4c7bd', 0.95), { turn: [0, -12, 0] })), o('Tail', 'sphere', [-0.3, 0, 0.26], [0.08, 0.08, 0.08], m('#ffffff', 1)), ...[0.08, -0.08].map((y) => o('Eye', 'sphere', [0.3, y, 0.45], [0.02, 0.022, 0.026], m('#26202a', 0.3)))] }, body: { as: 'stays', solid: [{ kind: 'cylinder', at: [0, 0, 0.26], scale: [0.25, 0.25, 0.26] }] } } },

  { id: 'tree', name: 'Tree', group: 'The world', about: '', kind: { look: { objects: [o('Trunk', 'cylinder', [0, 0, 0.7], [0.16, 0.16, 0.7], m('#7a5638', 0.9)), o('Leaves', 'sphere', [0, 0, 1.95], [0.85, 0.85, 0.8], m('#5d9a4b', 0.95)), o('Leaves', 'sphere', [0.42, 0.3, 1.6], [0.5, 0.5, 0.45], m('#6dab57', 0.95)), o('Leaves', 'sphere', [-0.4, -0.25, 1.7], [0.52, 0.52, 0.48], m('#548c44', 0.95))] }, body: { as: 'stays', solid: [{ kind: 'cylinder', at: [0, 0, 1], scale: [0.22, 0.22, 1] }] } } },
  { id: 'rock', name: 'Rock', group: 'The world', about: '', kind: { look: { objects: [o('Rock', 'sphere', [0, 0, 0.3], [0.62, 0.5, 0.42], m('#8d8a86', 0.95), { smooth: false }), o('Rock', 'sphere', [0.4, 0.28, 0.16], [0.34, 0.3, 0.26], m('#7d7a78', 0.95), { smooth: false })] }, body: { as: 'stays' } } },
  { id: 'crate', name: 'Crate', group: 'The world', about: 'Can be pushed and carried', kind: { look: { objects: [o('Crate', 'cube', [0, 0, 0.36], [0.34, 0.34, 0.34], m('#b98752', 0.85), soft(0.02)), ...[0.3, -0.3].flatMap((y) => [o('Slat', 'cube', [0, y, 0.68], [0.36, 0.06, 0.03], m('#96683a', 0.85)), o('Slat', 'cube', [0, y, 0.05], [0.36, 0.06, 0.04], m('#96683a', 0.85))])] }, body: { as: 'falls', kg: 20 } } },
  { id: 'torch', name: 'Torch', group: 'The world', about: 'Burns, and lights what is round it', kind: { look: { light: { at: [0, 0, 1.6], colour: '#ff9a3d', power: 650, far: 9, always: true }, objects: [o('Post', 'cylinder', [0, 0, 0.65], [0.06, 0.06, 0.65], m('#5a4230', 0.8)), o('Bowl', 'cone', [0, 0, 1.35], [0.19, 0.19, 0.13], m('#3a3340', 0.5), { turn: [180, 0, 0] }), o('Coals', 'sphere', [0, 0, 1.46], [0.14, 0.14, 0.06], m('#ff6a1f', 0.8, { emit: 0.5 }))] }, body: { as: 'stays' }, feels: { always: { show: 'fire', much: 0.35 } } } },
  { id: 'platform', name: 'Moving platform', group: 'The world', about: 'Carries you there and back', kind: { look: { objects: [o('Platform', 'cube', [0, 0, 0], [1, 1, 0.12], m('#c28a4e', 0.8), soft(0.04)), o('Edge', 'cube', [0, 0, -0.1], [0.9, 0.9, 0.06], m('#7a5638', 0.9))] }, body: { as: 'stays' } } },
  { id: 'door', name: 'Locked door', group: 'The world', about: 'Opens with a key', needs: 'key', kind: { look: { objects: [...[0.62, -0.62].map((y) => o('Frame', 'cube', [0, y, 1.05], [0.12, 0.1, 1.05], m('#6f6a78', 0.9), soft(0.02))), o('Frame', 'cube', [0, 0, 2.18], [0.12, 0.72, 0.1], m('#6f6a78', 0.9), soft(0.02)), o('Door', 'cube', [0, 0, 1.03], [0.06, 0.52, 1.03], m('#9a5b34', 0.8), soft(0.02)), o('Lock', 'cylinder', [0.08, -0.34, 1], [0.07, 0.07, 0.03], m('#e9b949', 0.3, { metal: 0.5 }), { turn: [0, 90, 0] })] }, body: { as: 'stays', near: 1.1 } },
    rules: (k) => [touch(k, { choose: { if: { counted: { what: 'keys', reaches: 1 } }, yes: [{ take: { what: 'keys', how_many: 1 } }, { play: 'door-open' }, gone], no: [{ play: 'locked' }, { say: 'It is locked' }] } })] },
  { id: 'checkpoint', name: 'Checkpoint', group: 'The world', about: 'Going back starts from here', kind: { look: { objects: [o('Plate', 'cylinder', [0, 0, 0.05], [0.75, 0.75, 0.05], m('#7b8dc9', 0.5), soft(0.02)), { ...o('Ring', 'torus', [0, 0, 0.11], [0.5, 0.5, 0.35], m('#c9d4ff', 0.4)), lit: { colour: '#8fe0b0', emit: 1.5 } }], light: { at: [0, 0, 0.6], colour: '#8fe0b0', power: 120, far: 4 } }, body: { as: 'stays', near: 0.9 } },
    rules: (k) => [{ when: { touches: { what: k, first_time: true } }, do: [{ light: 'it' }, { play: 'checkpoint' }, 'keep'] }] },
  { id: 'spikes', name: 'Spikes', group: 'The world', about: 'Take a heart', hurts: true, kind: { look: { objects: [o('Plate', 'cube', [0, 0, 0.04], [0.6, 0.6, 0.04], m('#55525e', 0.7)), ...[-0.36, 0, 0.36].flatMap((x) => [-0.36, 0, 0.36].map((y) => o('Spike', 'cone', [x, y, 0.26], [0.09, 0.09, 0.2], m('#c9ccd6', 0.3, { metal: 0.6 }))))] }, body: { as: 'stays', near: 0.75 } },
    rules: (k) => [touch(k, 'lose_heart')] },
  // Not shown to be put in: what is thrown, for one who can throw and has nothing to.
  { id: 'spark', name: 'Spark', group: 'To find', about: '', kind: { look: { objects: [o('Fire', 'sphere', [0, 0, 0], [0.15, 0.15, 0.15], m('#ffb13d', 0.5, { emit: 0.66 })), o('Tail', 'cone', [-0.22, 0, 0], [0.11, 0.11, 0.22], m('#ff7a1f', 0.5, { emit: 0.57 }), { turn: [0, -90, 0] })] }, body: { as: 'nothing' } } },
];
export const SHOWN = PIECES.filter((p) => p.id !== 'spark');
export const GROUPS = ['Shapes', 'To find', 'Somebody', 'The world'] as const;

/** A name no other kind has: "Block", then "Block 2". */
export function freeKindName(g: Game, name: string): string {
  const taken = new Set([...g.kinds.values()].map((k) => k.name.toLowerCase()));
  for (let n = 1; ; n++) { const next = n === 1 ? name : `${name} ${n}`; if (!taken.has(next.toLowerCase())) return next; }
}
/** A piece as a kind of this game, and one of it at a place, when there is one. A game that has it already gets only one more of it. */
export function makePiece(texts: Texts, g: Game, id: string, at: V3 | null, way = 0): { kind: string; id: string | null; patch: Patch } {
  const p = PIECES.find((x) => x.id === id)!, same = !p.own && [...g.kinds].find(([k, v]) => (k === id && (!(p.rules || p.kind.mind) || JSON.stringify(v.body) === JSON.stringify(p.kind.body))) || (k.startsWith(id) && JSON.stringify(v.look) === JSON.stringify(p.kind.look)))?.[0];
  let patch: Patch = {}, kind = same || '';
  const now = () => { const t = apply(texts, patch), next = readGame(t, [], g.level); if ('problem' in next) throw new Error(next.problem); return { t, g: next }; };
  if (!kind) {
    kind = freeName(id, (n) => g.kinds.has(n));
    patch = { [`kinds/${kind}.json`]: `${written({ version: 1, name: freeKindName(g, p.name), ...p.kind })}\n` };
    const rules = p.id === 'key' ? [touch(kind, gone, { play: 'pick-up' }, { count: 'keys' })] : p.rules?.(kind, now().g) ?? [];
    if (rules.length) Object.assign(patch, changeRules([...now().g.rules, ...rules]));
    if (p.hurts && !g.file.hearts) Object.assign(patch, changeFile(now().t, (f) => { f.hearts = 3; }));
    if (p.needs && ![...g.kinds.keys()].includes(p.needs)) patch = { ...patch, ...makePiece(now().t, now().g, p.needs, at && [at[0] - Math.cos(way) * 3, at[1] - Math.sin(way) * 3 + 1.5, at[2]], way).patch };
  }
  if (!at) return { kind, id: null, patch };
  const turn: V3 = [0, 0, Math.round((way * 180) / Math.PI) + (p.group === 'Somebody' || p.id === 'door' ? 180 : 0)];
  const more = addThing(now().g, { kind, at: p.id === 'platform' ? [at[0], at[1], at[2] + 0.4] : at, ...(turn[2] % 360 !== 0 && p.group !== 'Shapes' && { turn }), ...(p.id === 'platform' && { travels: { by: [0, 4, 0] as V3, seconds: 8 } }) });
  return { kind, id: more.id, patch: { ...patch, ...more.patch } };
}
/** One of a kind becomes a kind of its own, to be changed without the others. */
export function ownKind(texts: Texts, g: Game, id: string): { kind: string; patch: Patch } | null {
  const t = g.things.find((x) => x.id === id), k = t && g.kinds.get(t.kind);
  if (!t || !k) return null;
  const name = freeKindName(g, k.name.replace(/ \d+$/, '')), kind = freeName(name, (n) => g.kinds.has(n));
  const file = JSON.parse(texts[t.in]!) as { things: { id: string; kind: string }[] };
  const things = file.things.map((x) => (x.id === id ? { ...x, kind } : x));
  const again = (r: Rule): Rule[] => { const said = JSON.stringify(r), its = said.replaceAll(JSON.stringify(t.kind), JSON.stringify(kind)); return said === its || 'every' in r.when ? [r] : [r, JSON.parse(its) as Rule]; };
  const rules = g.rules.flatMap(again);
  return { kind, patch: { [`kinds/${kind}.json`]: `${written({ ...(JSON.parse(texts[`kinds/${t.kind}.json`]!) as Kind), name })}\n`, [t.in]: `{"version":1,"things":[\n ${things.map((x) => JSON.stringify(x)).join(',\n ')}\n]}\n`, ...(rules.length !== g.rules.length && changeRules(rules)) } };
}
