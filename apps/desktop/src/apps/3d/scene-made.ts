/**
 * A material made by rule: its recipe, as the scene's file keeps it, and what can be changed about it. The pictures it
 * comes to are worked out from the recipe (scene-make.ts) and never kept, so it can always be changed again.
 */
export const OVERS = ['dirt', 'moss', 'wet', 'edges', 'snow', 'leaves'] as const;
export type OverKind = (typeof OVERS)[number];
export interface Over { kind: OverKind; /** How much of it, 0 to 1. */ much: number; /** How large its patches are, or a leaf, in metres. */ size: number; /** How thick it lies, in metres. */ deep: number; colour: string }
export const MADE_OF = ['ground', 'rock', 'wood', 'brick', 'plaster', 'metal', 'cloth'] as const;
export type Rule = (typeof MADE_OF)[number];
export interface Recipe {
  rule: Rule;
  /** Another number, another piece of the same stuff. */
  seed: number;
  /** After how many metres it repeats. */
  metres: number;
  /** How strongly its ups and downs are felt: 1 as they are. */
  felt: number;
  /** Four colors, as the rule names them, and its numbers in the rule's order. */
  colours: string[]; values: number[];
  /** What lies on it, the lowest first. */
  over: Over[];
}
export const MOST_OVER = 6;

/** One thing to change about a rule: its name, and how far it goes. `long`: a length, in metres. */
export interface Turn { name: string; from: number; to: number; usual: number; long?: true; /** Names to pick from instead. */ pick?: readonly string[] }
const part = (name: string, usual = 0.5, to = 1): Turn => ({ name, from: 0, to, usual }), long = (name: string, from: number, to: number, usual: number): Turn => ({ name, from, to, usual, long: true });
export const RULE: Record<Rule, { name: string; turns: readonly Turn[]; colours: readonly string[]; metres: readonly [number, number] }> = {
  ground: { name: 'Ground', turns: [part('Stones', 0.5, 2), long('Largest stone', 0.01, 0.4, 0.1), part('Sharp'), part('Dry cracks', 0), part('Crumbs', 0.9), part('Uneven', 0.7)], colours: ['Deep soil', 'Top soil', 'Stones', 'Other stones'], metres: [0.3, 8] },
  rock: { name: 'Rock', turns: [part('Broken', 1), long('Size of the pieces', 0.05, 2, 0.4), part('Layers', 0.1), part('Cracks'), part('Rough', 0.6)], colours: ['Rock', 'Lighter', 'Edges', 'Veins'], metres: [0.4, 12] },
  wood: { name: 'Wood', turns: [long('Board width', 0.04, 0.6, 0.15), long('Rings', 0.0015, 0.015, 0.0045), part('Knots', 0.4), part('Weathered', 0), long('Gaps', 0, 0.02, 0.002), part('Boards differ', 0.6), part('Grain felt', 0.5), part('Polish', 0.4)], colours: ['Wood', 'Grain', 'Other boards', 'Weathered'], metres: [0.3, 6] },
  brick: { name: 'Brick', turns: [long('Joints', 0.003, 0.025, 0.012), long('Joints set back', 0, 0.02, 0.01), part('Worn'), part('Bricks differ', 0.7), part('Rough', 0.8), part('Burnt'), part('Mortar smeared', 0.3)], colours: ['Brick', 'Other bricks', 'Burnt', 'Mortar'], metres: [0.45, 9] },
  plaster: { name: 'Plaster', turns: [part('Trowel marks', 0.8), long('Size of the strokes', 0.08, 1, 0.34), part('Grain', 0.7), part('Cracks', 0.35), part('Fallen off', 0.3), part('Stains'), part('Uneven', 0.6)], colours: ['Plaster', 'Other plaster', 'Stains', 'Underneath'], metres: [0.5, 8] },
  metal: { name: 'Metal', turns: [{ ...part('Painted', 1), pick: ['Bare', 'Painted'] }, part('Chipped', 0.4), part('Rust', 0.5), part('Scratches'), part('Dents', 0.3), part('Brushed', 0), part('Polish', 0.4)], colours: ['Metal', 'Paint', 'Dark rust', 'Bright rust'], metres: [0.2, 6] },
  cloth: { name: 'Cloth', turns: [long('Thread', 0.0003, 0.02, 0.0012), { name: 'Weave', from: 0, to: 3, usual: 0, pick: ['Plain', 'Twill', 'Basket', 'Knitted'] }, part('Loose'), part('Fuzz', 0.6), part('Wrinkles', 0.3), part('Threads differ', 0.7), part('Worn', 0)], colours: ['Threads up', 'Threads across', 'Worn', 'Lining'], metres: [0.02, 1.5] },
};
export const OVER: Record<OverKind, { name: string; size: string; much: number; colour: string; sized: readonly [number, number, number]; deep: readonly [number, number, number] | null }> = {
  dirt: { name: 'Dirt', size: 'Patches', much: 0.5, colour: '#6d5339', sized: [0.02, 2, 0.3], deep: [0.001, 0.1, 0.02] },
  moss: { name: 'Moss', size: 'Patches', much: 0.42, colour: '#5c6128', sized: [0.05, 3, 0.4], deep: [0.002, 0.1, 0.03] },
  wet: { name: 'Water', size: 'Puddles', much: 0.5, colour: '#4c463c', sized: [0.05, 4, 0.5], deep: [0.002, 0.1, 0.02] },
  edges: { name: 'Worn edges', size: 'Patches', much: 0.5, colour: '#b9b2a5', sized: [0.02, 2, 0.3], deep: [0.001, 0.1, 0.02] },
  snow: { name: 'Snow', size: 'Patches', much: 0.55, colour: '#eef2f6', sized: [0.05, 4, 0.5], deep: [0.005, 0.2, 0.04] },
  leaves: { name: 'Fallen leaves', size: 'A leaf', much: 0.8, colour: '#96602c', sized: [0.02, 0.5, 0.12], deep: [0.005, 0.1, 0.02] },
};
export const newOver = (kind: OverKind): Over => ({ kind, much: OVER[kind].much, size: OVER[kind].sized[2], deep: OVER[kind].deep?.[2] ?? 0.02, colour: OVER[kind].colour });

const START = (name: string, rule: Rule, seed: number, metres: number, colours: string, values: number[], over: Over[] = [], felt = 1): { name: string; recipe: Recipe } => ({ name, recipe: { rule, seed, metres, felt, colours: colours.split(' ').map((c) => `#${c}`), values, over } });
const on = (kind: OverKind, much: number, size: number, deep: number, colour = OVER[kind].colour): Over => ({ kind, much, size, deep, colour });
/** What a material can start from. */
export const STARTS = [
  START('Brick', 'brick', 1, 1.8, '7c4031 96604a 3a2b29 8d8477', [0.012, 0.011, 0.6, 0.75, 0.9, 0.6, 0.35]),
  START('Rock', 'rock', 3, 2, '6d675e 8f877a 4a4640 b9b2a5', [1, 0.35, 0.1, 0.5, 0.6]),
  START('Mossy rock', 'rock', 5, 2, '5f5c57 7f7a72 3c3a37 a9a49a', [1, 0.45, 0, 0.5, 0.6], [on('moss', 0.42, 0.4, 0.03)]),
  START('Layered rock', 'rock', 9, 3, '86725c a89176 5a4b3d c9bda6', [0.8, 0.7, 1, 0.25, 0.7], [on('dirt', 0.35, 0.5, 0.05, '#7d6547')]),
  START('Gravel', 'ground', 14, 1, '4a4239 6b6154 77716a a09a90', [1.6, 0.09, 0.75, 0, 0.8, 0.4]),
  START('Soil', 'ground', 1, 1.2, '35281c 5f4a35 6a6053 8a7b67', [0.5, 0.16, 0.5, 0, 0.9, 1]),
  START('Old boards', 'wood', 6, 1.2, 'a58059 5f4128 8c6a48 8d8880', [0.15, 0.0045, 0.6, 0.9, 0.005, 0.8, 0.9, 0]),
  START('Pine floor', 'wood', 1, 1.2, 'c08d57 7a4a26 a8703f 8f8a82', [0.15, 0.0045, 0.4, 0, 0.002, 0.6, 0.5, 0.4]),
  START('Plaster', 'plaster', 1, 2, 'd8cdb8 c4b598 8f7c60 8a7a68', [0.35, 0.34, 0.8, 0.35, 0.45, 0.6, 0.7], [], 1.3),
  START('Rust', 'metal', 8, 1, '8e9196 2f6a70 4a2618 a35426', [0, 0, 0.85, 0.4, 0.3, 0.2, 0.4], [], 1.2),
  START('Chipped paint', 'metal', 2, 1, 'b9bcc0 2f6a70 5a2f1c a8592a', [1, 0.55, 0.85, 0.5, 0.3, 0, 0.4], [], 1.2),
  START('Steel', 'metal', 3, 0.8, 'c4c6c9 2f6a70 5a2f1c a8592a', [0, 0, 0, 0.7, 0.25, 0.5, 0.55]),
  START('Denim', 'cloth', 2, 0.08, '283a5c 6f7c92 9fa9ba 000000', [0.0007, 1, 0.5, 0.6, 0.3, 1, 0.3]),
  START('Knitted wool', 'cloth', 3, 0.12, 'a4463a a4463a d9b0a8 000000', [0.005, 3, 0.4, 1, 0.2, 0.5, 0]),
  START('Linen', 'cloth', 1, 0.1, 'b5a78d a3947a d8cfbd 000000', [0.0012, 0, 0.7, 0.6, 0.5, 1, 0]),
  START('Fallen leaves', 'ground', 2, 1.2, '2b2017 4d3a28 5a5147 766a5b', [0.25, 0.06, 0.45, 0, 0.9, 0.7], [on('leaves', 0.9, 0.12, 0.02)]),
  START('Dry mud', 'ground', 4, 1.2, '6b533b a58765 7f766a a39684', [0.06, 0.05, 0.4, 0.9, 0.25, 0.35]),
  START('Puddles', 'ground', 7, 1.6, '35281c 5f4a35 6a6053 8a7b67', [0.5, 0.16, 0.5, 0, 0.9, 1], [on('wet', 0.6, 0.5, 0.02)]),
] as const satisfies readonly { name: string; recipe: Recipe }[];
/** What it is called: as it started, or what it is made of. */
export const madeName = (r: Recipe): string => STARTS.find((s) => s.recipe.rule === r.rule && s.recipe.colours.join() === r.colours.join() && s.recipe.values.join() === r.values.join() && s.recipe.over.map((o) => o.kind).join() === r.over.map((o) => o.kind).join())?.name
  ?? (r.over.length ? `${RULE[r.rule].name} with ${OVER[r.over[r.over.length - 1]!.kind].name.toLowerCase()}` : RULE[r.rule].name);

const num = (v: unknown, usual: number, lo: number, hi: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(Math.min(hi, Math.max(lo, v)) * 1e5) / 1e5 : usual);
const dye = (v: unknown, usual: string) => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : usual);
/** Read from a file: only what is known, within its bounds. One who writes it may name a start (`from`) and give only what differs, and may name the numbers as the sliders are. */
export function readRecipe(v: unknown): Recipe | null {
  if (!v || typeof v !== 'object') return null;
  const r = v as Record<string, unknown>, start = typeof r.from === 'string' ? STARTS.find((s) => s.name.toLowerCase() === (r.from as string).toLowerCase())?.recipe : undefined;
  const rule = MADE_OF.find((k) => k === r.rule) ?? start?.rule;
  if (!rule) return null;
  const as = start?.rule === rule ? start : STARTS.find((s) => s.recipe.rule === rule)!.recipe, about = RULE[rule];
  const list = Array.isArray(r.values) ? r.values : [], named = r.values && !Array.isArray(r.values) ? new Map(Object.entries(r.values).map(([k, x]) => [k.toLowerCase(), x as unknown])) : null, colours = Array.isArray(r.colours) ? r.colours : [];
  return {
    rule, seed: Math.round(num(r.seed, as.seed, 0, 999999)), metres: num(r.metres, as.metres, about.metres[0], about.metres[1]), felt: num(r.felt, as.felt, 0, 3),
    colours: as.colours.map((c, i) => dye(colours[i], c)), values: about.turns.map((t, i) => num(named ? named.get(t.name.toLowerCase()) : list[i], as.values[i] ?? t.usual, t.from, t.to)),
    over: (Array.isArray(r.over) ? r.over : as.over).flatMap((x: unknown) => {
      const o = (x ?? {}) as Record<string, unknown>, kind = OVERS.find((k) => k === o.kind); if (!kind) return [];
      const is = OVER[kind]; return [{ kind, much: num(o.much, is.much, 0, 1), size: num(o.size, is.sized[2], is.sized[0], is.sized[1]), deep: num(o.deep, is.deep?.[2] ?? 0.02, 0.0005, 0.5), colour: dye(o.colour, is.colour) }];
    }).slice(0, MOST_OVER),
  };
}

/** The addresses of its three pictures: everything they come from is in them. */
export const MADE = /^made:(colour|bumps|shine)#/;
export const madePictures = (r: Recipe) => { const all = JSON.stringify(r); return { texture: `made:colour#${all}`, bumps: `made:bumps#${all}`, shine: `made:shine#${all}` }; };

/** More like it: the same stuff with other numbers by chance, `by` 0 (only another piece of it) to 1. */
export function another(r: Recipe, by: number, chance: () => number = Math.random): Recipe {
  const off = () => (chance() + chance() - 1) * by, warm = off() * 0.16, light = 1 + off() * 0.5;
  const shift = (c: string) => `#${[1, 3, 5].map((i, k) => Math.round(Math.min(255, Math.max(0, parseInt(c.slice(i, i + 2), 16) * light * (1 + [warm, 0, -warm][k]! + off() * 0.08)))).toString(16).padStart(2, '0')).join('')}`;
  return readRecipe({
    ...r, seed: Math.floor(chance() * 99999), colours: r.colours.map(shift),
    values: r.values.map((v, i) => { const t = RULE[r.rule].turns[i]!; return t.pick ? v : t.long ? v * 2 ** (off() * 1.2) : v + off() * 0.6 * (t.to - t.from) * (v > 0 ? 1 : 0); }),
    over: r.over.map((o) => ({ ...o, much: Math.min(0.95, Math.max(0.1, o.much + off() * 0.5)), size: o.size * 2 ** off() })),
  })!;
}
