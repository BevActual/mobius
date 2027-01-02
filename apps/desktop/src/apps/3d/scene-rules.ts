/** What materials are made of by rule, and what can be laid over them: their names, sliders, colors and bounds. */
export const OVERS = ['dirt', 'moss', 'wet', 'edges', 'snow', 'leaves'] as const;
export type OverKind = (typeof OVERS)[number];
export interface Over { kind: OverKind; /** How much of it, 0 to 1. */ much: number; /** How large its patches are, or a leaf, in metres. */ size: number; /** How thick it lies, in metres. */ deep: number; colour: string }
export const MADE_OF = ['ground', 'rock', 'wood', 'brick', 'plaster', 'metal', 'cloth'] as const;
export type Rule = (typeof MADE_OF)[number];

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
