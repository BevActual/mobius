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
  /** Several as one (`kind: 'group'`): what it is called, those in it with its way in and its way out, and which of their settings and colors are on its front. */
  name?: string; inside?: MadeNode[]; front?: Front[];
  /** Of a group's way in or out: what goes through it. */
  ports?: Port[];
}
/** A setting or a color of one inside, by its id there, and what the front calls it. */
export interface Front { of: string; id: string; name: string }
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
const CARRIES: readonly Carries[] = ['number', 'colour', 'material'];
/** The fixed ends: a material's own, and a group's way in and out. */
export const isEnd = (x: Pick<MadeNode, 'kind'>) => x.kind === LAST || x.kind === 'in' || x.kind === 'out';
const SPECS = new WeakMap<MadeNode, NodeSpec>();
const frontId = (f: Front) => `${f.of}.${f.id}`;
/** What a node is; a group is what its inside makes it. */
export function specOf(x: MadeNode): NodeSpec {
  const known = NODES[x.kind]; if (known) return known;
  const had = SPECS.get(x); if (had) return had;
  const s: NodeSpec = { name: x.kind === 'in' ? 'In' : x.kind === 'out' ? 'Out' : x.name ?? 'Group', group: 'change', ins: x.kind === 'out' ? x.ports! : [], outs: x.kind === 'in' ? x.ports! : [], settings: [], colours: [] };
  if (x.kind === 'group') {
    const of = (kind: string) => x.inside!.find((i) => i.kind === kind)!.ports!, settings: Setting[] = [], colours: NodeSpec['colours'][number][] = [], lit: Port[] = [];
    for (const f of x.front!) {
      const on = x.inside!.find((i) => i.id === f.of), is = on && specOf(on), t = is?.settings.find((o) => o.id === f.id), d = is?.colours.find((o) => o.id === f.id);
      // What a wire inside gives has no slider.
      if (!on || on.wires[f.id]) continue;
      if (t) settings.push({ ...t, id: frontId(f), name: f.name }); else if (d) { colours.push({ ...d, id: frontId(f), name: f.name }); if (is!.ins.some((p) => p.id === f.id)) lit.push({ id: frontId(f), name: f.name, carries: 'colour' }); }
    }
    Object.assign(s, { ins: [...of('in'), ...lit], outs: of('out'), settings, colours, group: of('out').some((p) => p.carries === 'material') ? 'material' : of('out').some((p) => p.carries === 'colour') ? 'colour' : 'change' } satisfies Partial<NodeSpec>);
  }
  SPECS.set(x, s); return s;
}
const splitId = (id: string): [string, string] => { const i = id.indexOf('.'); return [id.slice(0, i), id.slice(i + 1)]; };
/** Its settings as they stand, in its spec's order; a group's are those of what is in it. */
export const valueOf = (x: MadeNode, id: string): number => { if (x.kind !== 'group') return x.values[specOf(x).settings.findIndex((t) => t.id === id)]!; const [of, at] = splitId(id); return valueOf(x.inside!.find((i) => i.id === of)!, at); };
export const colourOf = (x: MadeNode, id: string): string => { if (x.kind !== 'group') return x.colours[specOf(x).colours.findIndex((t) => t.id === id)]!; const [of, at] = splitId(id); return colourOf(x.inside!.find((i) => i.id === of)!, at); };
/** With one of its settings or colors changed. */
export function turnedTo(x: MadeNode, id: string, to: number | string): MadeNode {
  if (x.kind === 'group') { const [of, at] = splitId(id); return { ...x, inside: x.inside!.map((i) => (i.id === of ? turnedTo(i, at, to) : i)) }; }
  const s = specOf(x); return typeof to === 'number' ? { ...x, values: s.settings.map((t, k) => (t.id === id ? to : x.values[k]!)) } : { ...x, colours: s.colours.map((d, k) => (d.id === id ? to : x.colours[k]!)) };
}
/** How many there are, those in groups too. */
export const countOf = (nodes: readonly MadeNode[]): number => nodes.reduce((n, x) => n + 1 + (x.inside ? countOf(x.inside) : 0), 0);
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
/** How deep groups can stand in groups. */
export const MOST_DEEP = 4;
const ID = /^[\w-]{1,24}$/;
const wordsOf = (v: unknown, usual: string) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 36) : usual);
function readPorts(v: unknown): Port[] {
  const out: Port[] = [];
  for (const p of Array.isArray(v) ? v.slice(0, 12) : []) { const o = (p ?? {}) as Record<string, unknown>, as = CARRIES.find((k) => k === o.carries); if (as && typeof o.id === 'string' && ID.test(o.id) && !out.some((q) => q.id === o.id)) out.push({ id: o.id, name: wordsOf(o.name, as === 'colour' ? 'Color' : as === 'material' ? 'Material' : 'Value'), carries: as }); }
  return out;
}
/** Read from a file: only kinds, settings and wires that are known, one end, and nothing that goes round. */
export const readNodes = (v: unknown): MadeNode[] | undefined => readLevel(v, { left: MOST_NODES }, 0);
function readLevel(v: unknown, room: { left: number }, deep: number): MadeNode[] | undefined {
  if (!Array.isArray(v)) return undefined;
  const nodes: MadeNode[] = [], raw = new Map<string, Record<string, unknown>>(), ends = deep ? ['in', 'out'] : [LAST];
  for (const [i, x] of v.slice(0, MOST_NODES).entries()) {
    const o = (x ?? {}) as Record<string, unknown>, kind = typeof o.kind === 'string' && (Object.hasOwn(NODES, o.kind) || ends.includes(o.kind) || (o.kind === 'group' && deep < MOST_DEEP)) ? o.kind : null;
    if (!kind || room.left <= 0 || (isEnd({ kind }) && (!ends.includes(kind) || nodes.some((a) => a.kind === kind)))) continue;
    room.left--;
    const id = typeof o.id === 'string' && ID.test(o.id) && !raw.has(o.id) ? o.id : `n${i + 1}x`, s = NODES[kind];
    const at = { id, kind, x: Math.round(num(o.x, nodes.length * 240, -20000, 20000)), y: Math.round(num(o.y, 0, -20000, 20000)), own: Math.round(num(o.own, 0, 0, 999999)) };
    const how = { ...(o.off === true && !isEnd({ kind }) ? { off: true as const } : {}), ...(typeof o.frame === 'string' && o.frame.trim() ? { frame: o.frame.trim().slice(0, 40) } : {}) };
    const list = Array.isArray(o.values) ? o.values : [], named = o.values && !Array.isArray(o.values) ? new Map(Object.entries(o.values).map(([k, y]) => [k.toLowerCase(), y as unknown])) : null, dyes = Array.isArray(o.colours) ? o.colours : [];
    if (s) nodes.push({ ...at, values: s.settings.map((t, k) => num(named ? named.get(t.name.toLowerCase()) ?? named.get(t.id) : list[k], t.usual, t.from, t.to)), colours: s.colours.map((d, k) => (typeof dyes[k] === 'string' && /^#[0-9a-f]{6}$/i.test(dyes[k] as string) ? (dyes[k] as string).toLowerCase() : d.usual)), wires: {}, ...how });
    else if (kind !== 'group') nodes.push({ ...at, values: [], colours: [], wires: {}, ports: readPorts(o.ports) });
    else {
      const inside = readLevel(o.inside, room, deep + 1); if (!inside) continue;
      const front: Front[] = [];
      for (const f of Array.isArray(o.front) ? o.front.slice(0, 12) : []) { const g = (f ?? {}) as Record<string, unknown>, on = inside.find((a) => a.id === g.of), is = on && [...specOf(on).settings, ...specOf(on).colours].find((t) => t.id === g.id); if (is && !front.some((a) => a.of === on!.id && a.id === is.id)) front.push({ of: on!.id, id: is.id, name: wordsOf(g.name, is.name) }); }
      nodes.push({ ...at, values: [], colours: [], wires: {}, ...how, name: wordsOf(o.name, 'Group'), inside, front });
    }
    raw.set(id, o);
  }
  if (!ends.every((k) => nodes.some((x) => x.kind === k))) return undefined;
  for (const x of nodes) for (const [to, w] of Object.entries((raw.get(x.id)!.wires ?? {}) as Record<string, unknown>)) {
    const port = insOf(specOf(x)).find((p) => p.id === to), from = Array.isArray(w) ? nodes.find((a) => a.id === w[0]) : undefined, out = from && specOf(from).outs.find((p) => p.id === (w as unknown[])[1]);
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
const carriedBy = (nodes: readonly MadeNode[], [id, out]: readonly [string, string]) => specOf(nodes.find((x) => x.id === id)!).outs.find((o) => o.id === out)!.carries;
const same = <P extends Port>(ports: readonly P[], fit: (p: P) => boolean, as: Carries) => ports.find((p) => p.carries === as && fit(p)) ?? ports.find(fit);
/** One of them put into the wire that comes into `to` at `port`; null where it does not fit. */
export function putBetween(nodes: readonly MadeNode[], id: string, to: string, port: string): MadeNode[] | null {
  const x = nodes.find((a) => a.id === id), end = nodes.find((a) => a.id === to), wire = end?.wires[port]; if (!x || !end || !wire || isEnd(x) || id === to || wire[0] === id) return null;
  const s = specOf(x), was = carriedBy(nodes, wire), wants = insOf(specOf(end)).find((p) => p.id === port)!.carries;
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
  const x = nodes.find((a) => a.id === id); if (!x || isEnd(x) || kind === LAST || x.kind === kind) return [...nodes];
  const was = specOf(x), s = NODES[kind]!, now: MadeNode = { ...newNode(kind, id, x.x, x.y, x.own), ...(x.off ? { off: true as const } : {}), ...(x.frame ? { frame: x.frame } : {}) }, ports = insOf(s);
  s.settings.forEach((t, i) => { const had = was.settings.find((o) => o.name === t.name && !!o.pick === !!t.pick); if (had) now.values[i] = Math.min(t.to, Math.max(t.from, valueOf(x, had.id))); });
  // Snow in place of moss is white: only what gives colors keeps them.
  if (was.group === 'colour' && s.group === 'colour') s.colours.forEach((d, i) => { const k = was.colours.findIndex((o) => o.name === d.name); if (x.colours[k] ?? x.colours[i]) now.colours[i] = (x.colours[k] ?? x.colours[i])!; });
  // First those with the same name, then the rest wherever they go.
  const left = Object.entries(x.wires).filter(([to, w]) => { const p = ports.find((q) => q.id === to && fits(carriedBy(nodes, w), q.carries)); if (p) now.wires[to] = w; return !p; });
  for (const [, w] of left) { const as = carriedBy(nodes, w), p = same(s.ins, (q) => !now.wires[q.id] && fits(as, q.carries), as); if (p) now.wires[p.id] = w; }
  return nodes.map((a) => (a === x ? now : Object.values(a.wires).some(([of]) => of === id) ? { ...a, wires: Object.fromEntries(Object.entries(a.wires).flatMap(([to, w]) => {
    if (w[0] !== id) return [[to, w]];
    const wants = insOf(specOf(a)).find((p) => p.id === to)!.carries, out = s.outs.find((o) => o.id === w[1] && fits(o.carries, wants)) ?? same(s.outs, (o) => fits(o.carries, wants), wants);
    return out ? [[to, [id, out.id] as const]] : [];
  })) } : a));
}
/** Copies of some of them, beside: wired to one another as they were, and to what they came from. */
export function copiesOf(nodes: readonly MadeNode[], ids: readonly string[], by: [number, number]): { nodes: MadeNode[]; made: string[] } {
  const called = new Map<string, string>(), taken = new Set(nodes.map((x) => x.id)); let i = nodes.length + 1;
  const some = nodes.filter((x) => ids.includes(x.id) && !isEnd(x)); if (countOf(nodes) + countOf(some) > MOST_NODES) some.length = 0;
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
  const gone = nodes.find((x) => x.id === id); if (!gone || isEnd(gone)) return [...nodes];
  const main = gone.wires[specOf(gone).ins[0]?.id ?? ''], of = main && specOf(nodes.find((x) => x.id === main[0])!).outs.find((o) => o.id === main[1]);
  return nodes.filter((x) => x !== gone).map((x) => (Object.values(x.wires).some(([a]) => a === id) ? { ...x, wires: Object.fromEntries(Object.entries(x.wires).flatMap(([to, w]) => (w[0] !== id ? [[to, w]] : main && of && fits(of.carries, insOf(specOf(x)).find((p) => p.id === to)!.carries) ? [[to, main]] : []))) } : x));
}

// ---- Groups: several as one, with a front of its own. ----
interface Level { nodes: MadeNode[]; pre: string; group?: MadeNode; up?: Level }
const into = (at: Level, group: MadeNode): Level => ({ nodes: bypassed(group.inside!), pre: `${at.pre}${group.id}/`, group, up: at });
/** Where a wire comes from in the end, through the ways in and out of groups; nothing when one of them is empty. */
function source(at: Level, [of, out]: readonly [string, string]): readonly [string, string] | undefined {
  const x = at.nodes.find((a) => a.id === of)!, inner = x.kind === 'group' ? into(at, x) : null, w = inner ? inner.nodes.find((a) => a.kind === 'out')!.wires[out] : x.kind === 'in' ? at.group!.wires[out] : undefined;
  return inner ? w && source(inner, w) : x.kind === 'in' ? w && source(at.up!, w) : [at.pre + of, out];
}
/** As they are worked out: no groups and none that are switched off, each called by where it stands (`group/node`). */
export function flat(nodes: readonly MadeNode[]): MadeNode[] {
  const out: MadeNode[] = [];
  const go = (at: Level) => { for (const x of at.nodes) {
    if (x.kind === 'group') { go(into(at, x)); continue; }
    if (x.kind === 'in' || x.kind === 'out') continue;
    const wires: Record<string, readonly [string, string]> = {};
    for (const [to, w] of Object.entries(x.wires)) { const from = source(at, w); if (from) wires[to] = from; }
    // A wire into the front of its group, or of the group round that, is a wire into it.
    for (let l: Level | undefined = at, id = x.id; l?.group; id = `${l.group.id}.${id}`, l = l.up) for (const p of insOf(specOf(x))) { const w = l.group.wires[`${id}.${p.id}`], from = w && source(l.up!, w); if (from) wires[p.id] = from; }
    out.push({ ...x, id: at.pre + x.id, wires });
  } };
  go({ nodes: bypassed(nodes), pre: '' });
  return out;
}
/** Which of the flat ones shows what each of a level makes: a group shows what comes out of it. */
export function shownBy(nodes: readonly MadeNode[], path: readonly string[]): Map<string, string> {
  let at: Level = { nodes: bypassed(nodes), pre: '' };
  for (const id of path) at = into(at, at.nodes.find((x) => x.id === id)!);
  return new Map(at.nodes.flatMap((x) => { if (x.kind === 'in' || x.kind === 'out') return []; if (x.kind !== 'group') return [[x.id, at.pre + x.id]]; const outs = specOf(x).outs, one = outs.find((o) => o.carries === 'material') ?? outs[0], from = one && source(at, [x.id, one.id]); return from ? [[x.id, from[0]]] : []; }));
}
/** As far down a path as there are groups. */
export function pathIn(nodes: readonly MadeNode[], path: readonly string[]): string[] { const g = nodes.find((x) => x.id === path[0] && x.kind === 'group'); return g ? [g.id, ...pathIn(g.inside!, path.slice(1))] : []; }
export const levelAt = (nodes: readonly MadeNode[], path: readonly string[]): readonly MadeNode[] => (path.length ? levelAt(nodes.find((x) => x.id === path[0])!.inside!, path.slice(1)) : nodes);
/** With a level changed; a front that shows something no longer there lets it go, and so do wires to what a group no longer has. */
export function withLevel(nodes: readonly MadeNode[], path: readonly string[], to: MadeNode[]): MadeNode[] {
  if (!path.length) return to;
  const g = nodes.find((x) => x.id === path[0])!, inside = withLevel(g.inside!, path.slice(1), to);
  return fitted(nodes.map((x) => (x === g ? { ...g, inside, front: g.front!.filter((f) => { const on = inside.find((a) => a.id === f.of), s = on && specOf(on); return !!s && (s.settings.some((t) => t.id === f.id) || s.colours.some((t) => t.id === f.id)); }) } : x)), g.id);
}
/** Without the wires that end or begin where one of them no longer has a port. */
function fitted(nodes: readonly MadeNode[], id: string): MadeNode[] {
  const s = specOf(nodes.find((x) => x.id === id)!), ins = insOf(s), keep = (x: MadeNode, to: string, w: readonly [string, string]) => (x.id !== id || ins.some((p) => p.id === to)) && (w[0] !== id || s.outs.some((p) => p.id === w[1]));
  return nodes.map((x) => (Object.entries(x.wires).every(([to, w]) => keep(x, to, w)) ? x : { ...x, wires: Object.fromEntries(Object.entries(x.wires).filter(([to, w]) => keep(x, to, w))) }));
}
const deepOf = (nodes: readonly MadeNode[]): number => Math.max(0, ...nodes.map((x) => (x.inside ? 1 + deepOf(x.inside) : 0)));
const freeId = (taken: ReadonlySet<string>, from: number): string => { let i = from; while (taken.has(`n${i}`)) i++; return `n${i}`; };
/** Some of them as one, with what stands between them; `deep` is how many groups they stand in already. Null where there is no room for it. */
export function grouped(nodes: readonly MadeNode[], ids: readonly string[], name = 'Group', deep = 0): { nodes: MadeNode[]; id: string } | null {
  const some = nodes.filter((x) => !isEnd(x) && (ids.includes(x.id) || (ids.some((a) => a !== x.id && comesFrom(nodes, x.id, a)) && ids.some((b) => b !== x.id && comesFrom(nodes, b, x.id)))));
  if (!some.length || countOf(nodes) + 3 > MOST_NODES || deep + 1 + deepOf(some) > MOST_DEEP) return null;
  const mine = new Set(some.map((x) => x.id)), id = freeId(new Set(nodes.map((x) => x.id)), nodes.length + 1), ins: Port[] = [], outs: Port[] = [], from: [string, string][] = [], to: [string, string][] = [];
  const port = (list: Port[], wires: [string, string][], w: readonly [string, string], called: string, as: Carries, pre: string): string => {
    const had = wires.findIndex((o) => o[0] === w[0] && o[1] === w[1]); if (had >= 0) return list[had]!.id;
    let it = called; for (let i = 2; list.some((p) => p.name === it); i++) it = `${called} ${i}`;
    wires.push([w[0], w[1]]); list.push({ id: `${pre}${list.length + 1}`, name: it, carries: as }); return list.at(-1)!.id;
  };
  const left = Math.min(...some.map((x) => x.x)), top = Math.min(...some.map((x) => x.y)), right = Math.max(...some.map((x) => x.x)), tall = Math.max(...some.map((x) => x.y)) - top;
  const inner = some.map(({ frame: _out, ...x }) => ({ ...x, x: x.x - left, y: x.y - top, wires: Object.fromEntries(Object.entries(x.wires).map(([k, w]) => [k, mine.has(w[0]) ? w : ['in', port(ins, from, w, insOf(specOf(x)).find((p) => p.id === k)!.name, carriedBy(nodes, w), 'i')] as const])) }));
  const rest = nodes.filter((x) => !mine.has(x.id)).map((x) => ({ ...x, wires: Object.fromEntries(Object.entries(x.wires).map(([k, w]) => [k, mine.has(w[0]) ? [id, port(outs, to, w, specOf(nodes.find((a) => a.id === w[0])!).outs.find((o) => o.id === w[1])!.name, carriedBy(nodes, w), 'o')] as const : w])) }));
  if (!outs.length) { const last = some.find((x) => !some.some((y) => y !== x && comesFrom(nodes, y.id, x.id)))!, o = specOf(last).outs[0]; if (o) port(outs, to, [last.id, o.id], o.name, o.carries, 'o'); }
  // To begin with its front has the first slider of each.
  const first = some.flatMap((x) => { const t = specOf(x).settings.find((o) => !o.pick && !x.wires[o.id]); return t ? [{ of: x.id, id: t.id, name: `${specOf(x).name}: ${t.name.toLowerCase()}`.slice(0, 36) }] : []; }).slice(0, 4);
  const end = (kind: 'in' | 'out', ports: Port[], at: number, wires: [string, string][]): MadeNode => ({ id: kind, kind, x: at, y: Math.round(tall / 2), own: 0, values: [], colours: [], wires: Object.fromEntries(wires.map((w, i) => [ports[i]!.id, w])), ports });
  const made: MadeNode = { id, kind: 'group', x: Math.round((left + right) / 2), y: Math.round(top + tall / 2), own: 0, values: [], colours: [], wires: Object.fromEntries(from.map((w, i) => [ins[i]!.id, w])), name: name.slice(0, 36), inside: [end('in', ins, -APART, []), ...inner, end('out', outs, right - left + APART, to)], front: first };
  return { nodes: [...rest, made], id };
}
/** A group taken apart again: those in it stand where it stood, wired as they were. */
export function ungrouped(nodes: readonly MadeNode[], id: string): { nodes: MadeNode[]; made: string[] } {
  const g = nodes.find((x) => x.id === id && x.kind === 'group'); if (!g) return { nodes: [...nodes], made: [] };
  const taken = new Set(nodes.map((x) => x.id)), called = new Map<string, string>(), inner = g.inside!.filter((x) => !isEnd(x)), out = g.inside!.find((x) => x.kind === 'out')!, way = g.inside!.find((x) => x.kind === 'in')!;
  for (const x of inner) { const to = freeId(taken, nodes.length + 1); taken.add(to); called.set(x.id, to); }
  const from = (w: readonly [string, string] | undefined): readonly [string, string] | undefined => w && (w[0] === way.id ? g.wires[w[1]] : [called.get(w[0])!, w[1]]);
  const kept = (wires: [string, readonly [string, string] | undefined][]) => Object.fromEntries(wires.filter((w): w is [string, readonly [string, string]] => !!w[1]));
  const left = Math.min(...inner.map((x) => x.x)), top = Math.min(...inner.map((x) => x.y)), right = Math.max(...inner.map((x) => x.x)), low = Math.max(...inner.map((x) => x.y));
  return { made: [...called.values()], nodes: [
    ...nodes.filter((x) => x !== g).map((x) => ({ ...x, wires: kept(Object.entries(x.wires).map(([to, w]) => [to, w[0] === id ? from(out.wires[w[1]]) : w])) })),
    ...inner.map((x) => ({ ...x, id: called.get(x.id)!, x: Math.round(x.x - (left + right) / 2 + g.x), y: Math.round(x.y - (top + low) / 2 + g.y), wires: { ...kept(Object.entries(x.wires).map(([to, w]) => [to, from(w)])), ...Object.fromEntries(Object.entries(g.wires).filter(([to]) => to.startsWith(`${x.id}.`)).map(([to, w]) => [to.slice(x.id.length + 1), w])) } })),
  ] };
}
/** A setting or a color of one inside put on its group's front, or taken off it. */
export const onFront = (g: MadeNode, of: string, id: string, name: string): MadeNode => ({ ...g, front: g.front!.some((f) => f.of === of && f.id === id) ? g.front!.filter((f) => f.of !== of || f.id !== id) : [...g.front!, { of, id, name: g.front!.some((f) => f.name === name) ? `${specOf(g.inside!.find((x) => x.id === of)!).name}: ${name.toLowerCase()}`.slice(0, 36) : name }].slice(0, 12) });
/** A group by itself, from what was kept of it: read as a file is. */
export const readGroup = (v: unknown): MadeNode | null => readNodes([v, { id: 'end', kind: LAST }])?.find((x) => x.kind === 'group') ?? null;
