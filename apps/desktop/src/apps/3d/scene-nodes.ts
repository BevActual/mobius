/**
 * A made material as nodes: each makes a pattern, changes one, gives it colors or is a whole stuff of its own, and wires
 * carry what it makes to the next, until it comes to the material at the end. A recipe of sliders (scene-made.ts) is the
 * same thing in a row: its stuff, then what lies on it. Every pattern repeats with the square, so any of it can be tiled.
 */
import type { Recipe } from './scene-made';
import { MADE_OF, OVER, OVERS, RULE, type OverKind, type Rule, type Turn } from './scene-rules';

/** What a wire carries: a number at every spot, a color, or a whole material (its color, height, roughness and metal). */
export type Carries = 'number' | 'colour' | 'material';
export interface Port { id: string; name: string; carries: Carries }
/** A setting; `wire`: a wire can give it instead, another number at every spot. */
export interface Setting extends Turn { id: string; wire?: true }
export interface NodeSpec { name: string; group: 'pattern' | 'change' | 'colour' | 'material'; ins: readonly Port[]; outs: readonly Port[]; settings: readonly Setting[]; colours: readonly { id: string; name: string; usual: string }[] }
export interface MadeNode {
  id: string; kind: string; x: number; y: number;
  /** Another number, another piece of the same pattern. */
  own: number;
  values: number[]; colours: string[];
  /** What comes in: the input, and the node and output it comes from. */
  wires: Record<string, readonly [string, string]>;
  /** The name of the frame it stands in, with those that belong to it. */
  frame?: string;
  /** Switched off: what came into it goes past it. */
  off?: true;
}
export const LAST = 'material';
export const MOST_NODES = 60;

const n = (id: string, name: string): Port => ({ id, name, carries: 'number' }), c = (id: string, name: string): Port => ({ id, name, carries: 'colour' }), m = (id: string, name: string): Port => ({ id, name, carries: 'material' });
const part = (id: string, name: string, usual = 0.5, wire = true, to = 1): Setting => ({ id, name, from: 0, to, usual, ...(wire ? { wire: true as const } : {}) });
const long = (id: string, name: string, from: number, to: number, usual: number): Setting => ({ id, name, from, to, usual, long: true });
const pick = (id: string, name: string, names: readonly string[]): Setting => ({ id, name, from: 0, to: names.length - 1, usual: 0, pick: names });
const spec = (name: string, group: NodeSpec['group'], ins: Port[], outs: Port[], settings: Setting[], colours: [string, string, string][] = []): NodeSpec => ({ name, group, ins, outs, settings, colours: colours.map(([id, called, usual]) => ({ id, name: called, usual })) });

const WHOLE = [m('all', 'Material'), c('colour', 'Color'), n('height', 'Height'), n('rough', 'Rough'), n('metal', 'Metal')];
export const NODES: Record<string, NodeSpec> = {
  clouds: spec('Clouds', 'pattern', [], [n('v', 'Value')], [long('size', 'Size', 0.005, 4, 0.3), part('detail', 'Detail', 0.6, false), part('ridges', 'Ridges', 0), long('stretch', 'Stretched', 1, 20, 1)]),
  cells: spec('Cells', 'pattern', [], [n('edge', 'From the edge'), n('middle', 'From the middle'), n('own', 'Each its own')], [long('size', 'Size', 0.005, 2, 0.2), part('loose', 'Uneven', 0.9, false)]),
  bricks: spec('Bricks', 'pattern', [], [n('body', 'Brick'), n('own', 'Each its own'), n('along', 'Along it')], [long('wide', 'Long', 0.02, 2, 0.225), long('tall', 'Tall', 0.01, 2, 0.075), long('joint', 'Joint', 0.001, 0.05, 0.011), part('shift', 'Shifted', 0.5, false), part('round', 'Rounded', 0.3)]),
  stones: spec('Stones', 'pattern', [], [n('height', 'Height'), n('own', 'Each its own')], [long('size', 'Size', 0.01, 1, 0.12), part('often', 'How many', 0.6, false), part('sharp', 'Sharp')]),
  stripes: spec('Stripes', 'pattern', [], [n('v', 'Value'), n('own', 'Each its own')], [long('wide', 'Width', 0.002, 1, 0.1), part('soft', 'Soft'), pick('way', 'Run', ['Up', 'Across', 'Slanted'])]),
  marks: spec('Scratches', 'pattern', [], [n('v', 'Value')], [long('len', 'Length', 0.01, 1, 0.25), long('thick', 'Thick', 0.0002, 0.01, 0.001), part('often', 'How many', 0.5, false), part('spread', 'Every way', 0.4, false)]),
  math: spec('Math', 'change', [n('a', 'A'), n('b', 'B')], [n('v', 'Value')], [pick('how', 'Do', ['Add', 'Take away', 'Times', 'Larger', 'Smaller']), part('x', 'A is', 0.5, false), part('y', 'B is', 0.5, false)]),
  levels: spec('Levels', 'change', [n('a', 'Value')], [n('v', 'Value')], [part('dark', 'Darkest at', 0.25), part('light', 'Lightest at', 0.75)]),
  bend: spec('Bend', 'change', [c('a', 'What'), n('by', 'By')], [c('v', 'Bent')], [long('far', 'How far', 0.0005, 0.5, 0.03)]),
  soften: spec('Soften', 'change', [c('a', 'What')], [c('v', 'Soft')], [long('size', 'How wide', 0.001, 0.3, 0.02)]),
  hollows: spec('Hollows and edges', 'change', [n('a', 'Height')], [n('low', 'Hollows'), n('high', 'Edges')], [long('size', 'How wide', 0.002, 0.3, 0.02), part('strong', 'Strong')]),
  ramp: spec('Colors by value', 'colour', [n('a', 'Value')], [c('v', 'Color')], [part('first', 'First ends', 0.2, false), part('last', 'Last begins', 0.8, false)], [['0', 'First', '#3a2b29'], ['1', 'Second', '#7c4031'], ['2', 'Third', '#96604a'], ['3', 'Last', '#b98a6a']]),
  mix: spec('Mix colors', 'colour', [c('a', 'A'), c('b', 'B')], [c('v', 'Color')], [part('much', 'How much B'), pick('how', 'Do', ['Mix', 'Times', 'Lighten'])], [['a', 'A', '#8d8477'], ['b', 'B', '#7c4031']]),
  shift: spec('Shift color', 'colour', [c('a', 'Color')], [c('v', 'Color')], [part('light', 'Lighter'), part('strong', 'Stronger'), part('warm', 'Warmer')], [['a', 'Color', '#7c4031']]),
  join: spec('Put together', 'material', [c('colour', 'Color'), n('height', 'Height')], [m('all', 'Material')], [long('deep', 'How high', 0.0002, 0.3, 0.012), part('rough', 'Rough', 0.8), part('metal', 'Metal', 0)], [['colour', 'Color', '#8d8477']]),
  blend: spec('Blend two', 'material', [m('a', 'A'), m('b', 'B')], [...WHOLE], [part('much', 'How much B'), part('soft', 'Soft edge', 0.3, false), part('tall', 'The taller wins', 0.5, false)]),
  ...Object.fromEntries(MADE_OF.map((k) => [k, { name: RULE[k].name, group: 'material', ins: [], outs: WHOLE, settings: RULE[k].turns.map((t) => ({ ...t, id: t.name })), colours: RULE[k].colours.map((name, i) => ({ id: String(i), name, usual: '#808080' })) } satisfies NodeSpec])),
  ...Object.fromEntries(OVERS.map((k) => [k, { name: OVER[k].name, group: 'material', ins: [m('a', 'On')], outs: WHOLE, settings: [part('much', 'How much', OVER[k].much), long('size', OVER[k].size, ...OVER[k].sized), long('deep', 'Thick', ...(OVER[k].deep ?? [0.0005, 0.5, 0.02] as const))], colours: [{ id: '0', name: 'Color', usual: OVER[k].colour }] } satisfies NodeSpec])),
  [LAST]: spec('Material', 'material', [m('all', 'Material'), c('colour', 'Color'), n('height', 'Height'), n('rough', 'Rough'), n('metal', 'Metal')], [], [long('deep', 'How high', 0.0002, 0.3, 0.012)], [['colour', 'Color', '#8d8477']]),
};
export const isRule = (kind: string): kind is Rule => (MADE_OF as readonly string[]).includes(kind);
export const isOver = (kind: string): kind is OverKind => (OVERS as readonly string[]).includes(kind);
/** All a wire can come into: its inputs, and the settings that can be driven. */
export const insOf = (s: NodeSpec): Port[] => [...s.ins, ...s.settings.flatMap((t) => (t.wire ? [{ id: t.id, name: t.name, carries: 'number' as const }] : []))];
/** A number can stand for a grey and a color for how light it is; a material only for a material. */
export const fits = (from: Carries, to: Carries) => (from === 'material') === (to === 'material');

export const newNode = (kind: string, id: string, x: number, y: number, own = 0): MadeNode => ({ id, kind, x, y, own, values: NODES[kind]!.settings.map((t) => t.usual), colours: NODES[kind]!.colours.map((d) => d.usual), wires: {} });
/** The same material as nodes. */
export function nodesOf(r: Recipe): MadeNode[] {
  if (r.nodes) return r.nodes;
  const row: MadeNode[] = [{ id: 'n1', kind: r.rule, x: 0, y: 0, own: 0, values: r.values, colours: r.colours, wires: {} }];
  r.over.forEach((o, i) => row.push({ id: `n${i + 2}`, kind: o.kind, x: (i + 1) * 260, y: 0, own: 700 + i * 100, values: [o.much, o.size, o.deep], colours: [o.colour], wires: { a: [`n${i + 1}`, 'all'] } }));
  return [...row, { ...newNode(LAST, 'end', row.length * 260, 0), wires: { all: [`n${row.length}`, 'all'] } }];
}
/** Whether `to` comes, by any way, from `from`: a wire back would go round for ever. */
export function comesFrom(nodes: readonly MadeNode[], to: string, from: string): boolean {
  const seen = new Set<string>(), look = (id: string): boolean => { if (id === from) return true; if (seen.has(id)) return false; seen.add(id); return Object.values(nodes.find((x) => x.id === id)?.wires ?? {}).some(([of]) => look(of)); };
  return look(to);
}
/** Those the end needs, each after what it comes from. */
export function inOrder(nodes: readonly MadeNode[], all = false): MadeNode[] {
  const by = new Map(nodes.map((x) => [x.id, x])), done = new Set<string>(), out: MadeNode[] = [];
  const go = (x: MadeNode | undefined) => { if (!x || done.has(x.id)) return; done.add(x.id); for (const [of] of Object.values(x.wires)) go(by.get(of)); out.push(x); };
  if (all) nodes.forEach(go); else go(nodes.find((x) => x.kind === LAST));
  return out;
}

const num = (v: unknown, usual: number, lo: number, hi: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(Math.min(hi, Math.max(lo, v)) * 1e5) / 1e5 : usual);
/** Read from a file: only kinds, settings and wires that are known, one end, and nothing that goes round. */
export function readNodes(v: unknown): MadeNode[] | undefined {
  if (!Array.isArray(v)) return undefined;
  const nodes: MadeNode[] = [], raw = new Map<string, Record<string, unknown>>();
  for (const [i, x] of v.slice(0, MOST_NODES).entries()) {
    const o = (x ?? {}) as Record<string, unknown>, kind = typeof o.kind === 'string' && Object.hasOwn(NODES, o.kind) ? o.kind : null;
    if (!kind || (kind === LAST && nodes.some((a) => a.kind === LAST))) continue;
    const id = typeof o.id === 'string' && /^[\w-]{1,24}$/.test(o.id) && !raw.has(o.id) ? o.id : `n${i + 1}x`, s = NODES[kind]!;
    const list = Array.isArray(o.values) ? o.values : [], named = o.values && !Array.isArray(o.values) ? new Map(Object.entries(o.values).map(([k, y]) => [k.toLowerCase(), y as unknown])) : null, dyes = Array.isArray(o.colours) ? o.colours : [];
    raw.set(id, o);
    nodes.push({ id, kind, x: Math.round(num(o.x, nodes.length * 240, -20000, 20000)), y: Math.round(num(o.y, 0, -20000, 20000)), own: Math.round(num(o.own, 0, 0, 999999)),
      values: s.settings.map((t, k) => num(named ? named.get(t.name.toLowerCase()) ?? named.get(t.id) : list[k], t.usual, t.from, t.to)), colours: s.colours.map((d, k) => (typeof dyes[k] === 'string' && /^#[0-9a-f]{6}$/i.test(dyes[k] as string) ? (dyes[k] as string).toLowerCase() : d.usual)), wires: {}, ...(o.off === true && kind !== LAST ? { off: true as const } : {}), ...(typeof o.frame === 'string' && o.frame.trim() ? { frame: o.frame.trim().slice(0, 40) } : {}) });
  }
  if (!nodes.some((x) => x.kind === LAST)) return undefined;
  for (const x of nodes) for (const [to, w] of Object.entries((raw.get(x.id)!.wires ?? {}) as Record<string, unknown>)) {
    const port = insOf(NODES[x.kind]!).find((p) => p.id === to), from = Array.isArray(w) ? nodes.find((a) => a.id === w[0]) : undefined, out = from && NODES[from.kind]!.outs.find((p) => p.id === (w as unknown[])[1]);
    if (port && from && out && fits(out.carries, port.carries) && !comesFrom(nodes, from.id, x.id)) x.wires[to] = [from.id, out.id];
  }
  return nodes;
}

/** The sliders again, when its nodes are still one stuff with things laid on it, each on the last; null once they are wired otherwise. */
export function rowOf(nodes: readonly MadeNode[]): Pick<Recipe, 'rule' | 'values' | 'colours' | 'over'> | null {
  const over: Recipe['over'] = [], end = nodes.find((x) => x.kind === LAST);
  let at = end && Object.keys(end.wires).join() === 'all' ? nodes.find((x) => x.id === end.wires.all![0]) : undefined, many = 1;
  while (at && isOver(at.kind) && Object.keys(at.wires).join() === 'a' && at.wires.a![1] === 'all') { over.unshift({ kind: at.kind, much: at.values[0]!, size: at.values[1]!, deep: at.values[2]!, colour: at.colours[0]! }); many++; const of = at.wires.a![0]; at = nodes.find((x) => x.id === of); }
  if (nodes.some((x) => x.off || x.frame)) return null;
  return at && isRule(at.kind) && at.own === 0 && many + 1 === nodes.length && nodes.every((x) => !isOver(x.kind) || (x.own - 700) % 100 === 0) ? { rule: at.kind, values: at.values, colours: at.colours, over } : null;
}
/** As they are worked out: wires go past those that are switched off, which stay in the list with nothing coming from them. */
export function bypassed(nodes: readonly MadeNode[]): MadeNode[] {
  let all = [...nodes];
  for (const x of nodes) if (x.off) all = [...without(all, x.id), all.find((a) => a.id === x.id)!];
  return all;
}
const carriedBy = (nodes: readonly MadeNode[], [id, out]: readonly [string, string]) => NODES[nodes.find((x) => x.id === id)!.kind]!.outs.find((o) => o.id === out)!.carries;
const same = <P extends Port>(ports: readonly P[], fit: (p: P) => boolean, as: Carries) => ports.find((p) => p.carries === as && fit(p)) ?? ports.find(fit);
/** One of them put into the wire that comes into `to` at `port`; null where it does not fit. */
export function putBetween(nodes: readonly MadeNode[], id: string, to: string, port: string): MadeNode[] | null {
  const x = nodes.find((a) => a.id === id), end = nodes.find((a) => a.id === to), wire = end?.wires[port]; if (!x || !end || !wire || x.kind === LAST || id === to || wire[0] === id) return null;
  const s = NODES[x.kind]!, was = carriedBy(nodes, wire), wants = insOf(NODES[end.kind]!).find((p) => p.id === port)!.carries;
  const input = same(s.ins, (p) => !x.wires[p.id] && fits(was, p.carries), was), out = same(s.outs, (p) => fits(p.carries, wants), wants); if (!input || !out || comesFrom(nodes, wire[0], id)) return null;
  const next = nodes.map((a) => (a === x ? { ...a, x: Math.max(a.x, nodes.find((o) => o.id === wire[0])!.x + APART), wires: { ...a.wires, [input.id]: wire } } : a === end ? { ...a, wires: { ...a.wires, [port]: [id, out.id] as const } } : a));
  // Room is made for it: what comes after it goes on to the right.
  const after = next.filter((a) => a.id !== id && comesFrom(next, a.id, id)), room = Math.max(0, next.find((a) => a.id === id)!.x + APART - Math.min(...after.map((a) => a.x)));
  return room ? next.map((a) => (after.includes(a) ? { ...a, x: a.x + room } : a)) : next;
}
/** How far one stands from the next in a row. */
const APART = 240;
/** One of them made another kind: its settings of the same name stay, a mix's colors, and its wires where they fit. */
export function turnedInto(nodes: readonly MadeNode[], id: string, kind: string): MadeNode[] {
  const x = nodes.find((a) => a.id === id); if (!x || x.kind === LAST || kind === LAST || x.kind === kind) return [...nodes];
  const was = NODES[x.kind]!, s = NODES[kind]!, now: MadeNode = { ...newNode(kind, id, x.x, x.y, x.own), ...(x.off ? { off: true as const } : {}), ...(x.frame ? { frame: x.frame } : {}) }, ports = insOf(s);
  s.settings.forEach((t, i) => { const k = was.settings.findIndex((o) => o.name === t.name && !!o.pick === !!t.pick); if (k >= 0) now.values[i] = Math.min(t.to, Math.max(t.from, x.values[k]!)); });
  // Snow in place of moss is white: only what gives colors keeps them.
  if (was.group === 'colour' && s.group === 'colour') s.colours.forEach((d, i) => { const k = was.colours.findIndex((o) => o.name === d.name); if (x.colours[k] ?? x.colours[i]) now.colours[i] = (x.colours[k] ?? x.colours[i])!; });
  // First those with the same name, then the rest wherever they go.
  const left = Object.entries(x.wires).filter(([to, w]) => { const p = ports.find((q) => q.id === to && fits(carriedBy(nodes, w), q.carries)); if (p) now.wires[to] = w; return !p; });
  for (const [, w] of left) { const as = carriedBy(nodes, w), p = same(s.ins, (q) => !now.wires[q.id] && fits(as, q.carries), as); if (p) now.wires[p.id] = w; }
  return nodes.map((a) => (a === x ? now : Object.values(a.wires).some(([of]) => of === id) ? { ...a, wires: Object.fromEntries(Object.entries(a.wires).flatMap(([to, w]) => {
    if (w[0] !== id) return [[to, w]];
    const wants = insOf(NODES[a.kind]!).find((p) => p.id === to)!.carries, out = s.outs.find((o) => o.id === w[1] && fits(o.carries, wants)) ?? same(s.outs, (o) => fits(o.carries, wants), wants);
    return out ? [[to, [id, out.id] as const]] : [];
  })) } : a));
}
/** Copies of some of them, beside: wired to one another as they were, and to what they came from. */
export function copiesOf(nodes: readonly MadeNode[], ids: readonly string[], by: [number, number]): { nodes: MadeNode[]; made: string[] } {
  const called = new Map<string, string>(), taken = new Set(nodes.map((x) => x.id)); let i = nodes.length + 1;
  const some = nodes.filter((x) => ids.includes(x.id) && x.kind !== LAST).slice(0, Math.max(0, MOST_NODES - nodes.length));
  for (const x of some) { while (taken.has(`n${i}`)) i++; taken.add(`n${i}`); called.set(x.id, `n${i}`); }
  return { nodes: [...nodes, ...some.map((x) => ({ ...x, id: called.get(x.id)!, x: x.x + by[0], y: x.y + by[1], wires: Object.fromEntries(Object.entries(x.wires).map(([to, [of, out]]) => [to, [called.get(of) ?? of, out] as const])) }))], made: [...called.values()] };
}
/** The frames and what stands in each. */
export const framesOf = (nodes: readonly MadeNode[]) => [...new Set(nodes.flatMap((x) => (x.frame ? [x.frame] : [])))].map((name) => ({ name, boxes: nodes.filter((x) => x.frame === name).map((x) => x.id) }));
/** Some of them in a frame of that name, or in none. Another frame's name gets a number. */
export function inFrame(nodes: readonly MadeNode[], ids: readonly string[], name: string | null): MadeNode[] {
  const taken = new Set(nodes.filter((x) => !ids.includes(x.id)).map((x) => x.frame)), want = name?.trim().slice(0, 36); let called = want; for (let i = 2; want && taken.has(called!); i++) called = `${want} ${i}`;
  return nodes.map((x) => { if (!ids.includes(x.id)) return x; const { frame: _was, ...rest } = x; return called ? { ...rest, frame: called } : rest; });
}
/** Without one of them: what came into it goes on to where it went, where that fits. */
export function without(nodes: readonly MadeNode[], id: string): MadeNode[] {
  const gone = nodes.find((x) => x.id === id); if (!gone || gone.kind === LAST) return [...nodes];
  const main = gone.wires[NODES[gone.kind]!.ins[0]?.id ?? ''], of = main && NODES[nodes.find((x) => x.id === main[0])!.kind]!.outs.find((o) => o.id === main[1]);
  return nodes.filter((x) => x !== gone).map((x) => (Object.values(x.wires).some(([a]) => a === id) ? { ...x, wires: Object.fromEntries(Object.entries(x.wires).flatMap(([to, w]) => (w[0] !== id ? [[to, w]] : main && of && fits(of.carries, insOf(NODES[x.kind]!).find((p) => p.id === to)!.carries) ? [[to, main]] : []))) } : x));
}
