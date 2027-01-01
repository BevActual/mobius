/**
 * Finding a page's structure in a drawing. A design says where each layer is; a web page says what comes after what, so
 * that it can grow and shrink. This reads the first as the second: which layers sit inside which, which stand in rows
 * and which side by side, and which only decorate. What cannot be read that way (layers drawn across each other) stays
 * a picture-like stage that keeps its proportions. design-site.ts writes the result as HTML and CSS.
 */
import type { DesignNode } from './design-format';

export interface Box { x: number; y: number; w: number; h: number }
/** One thing on the page, in the frame's coordinates, with what is inside it. */
export interface Item extends Box {
  kind: 'text' | 'image' | 'shape' | 'art' | 'group';
  node: DesignNode;
  /** Where it stands in the drawing order: higher is in front. */
  z: number;
  kids: Item[];
  /** Layers exactly over it, drawn on it before its kids (a dark wash over a picture). */
  washes: Item[];
  /** Drawn by itself as an SVG (paths, lines, masked and combined shapes). */
  svg?: string;
  /** A text's lines at its own width, so its height is its words' and not its box's. */
  lines?: number;
  /** How wide its widest line is. */
  said?: number;
  /** Its group in the design, so what was grouped stays together. */
  group?: string;
  /** Where it goes: a frame's id, 'back' or a web address. */
  link?: string;
  overlay?: boolean;
}
/** How a set of things is laid out: one after another, side by side, one alone, or placed over each other. */
export type Plan =
  | { type: 'one'; box: Box; item: Item; decor: Item[] }
  | { type: 'rows' | 'columns'; box: Box; parts: Plan[]; decor: Item[] }
  | { type: 'stage'; box: Box; items: Item[]; decor: Item[] };

export const right = (b: Box) => b.x + b.w;
export const bottom = (b: Box) => b.y + b.h;
export function around(list: readonly Box[]): Box {
  const x = Math.min(...list.map((b) => b.x)), y = Math.min(...list.map((b) => b.y));
  return { x, y, w: Math.max(...list.map(right)) - x, h: Math.max(...list.map(bottom)) - y };
}
/** Whether `a` holds `b`, give or take a pixel. */
export const holds = (a: Box, b: Box, slack = 1.5) => b.x >= a.x - slack && b.y >= a.y - slack && right(b) <= right(a) + slack && bottom(b) <= bottom(a) + slack;
const same = (a: Box, b: Box) => holds(a, b, 2) && holds(b, a, 2);
/** How far two boxes lie over each other, across and down (0 or less when they do not). */
const over = (a: Box, b: Box): [number, number] => [Math.min(right(a), right(b)) - Math.max(a.x, b.x), Math.min(bottom(a), bottom(b)) - Math.max(a.y, b.y)];
export const crosses = (a: Box, b: Box) => { const [x, y] = over(a, b); return x > 1.5 && y > 1.5; };

/** A card with bites out of it (a shape made of others) can hold things too; a free line or curve cannot. */
const canHold = (i: Item) => (i.kind === 'shape' || i.kind === 'image' || i.kind === 'group' || (i.kind === 'art' && i.node.type === 'rect')) && !i.node.rotate && i.w >= 16 && i.h >= 16;

/** Where a text's words are in its box, which is often drawn wider than they need. */
function inkOf(i: Item): Box {
  if (i.kind !== 'text' || i.said === undefined || i.lines !== 1 || i.said >= i.w) return i;
  const room = i.w - i.said;
  return { ...i, x: i.x + (i.node.align === 'right' ? room : i.node.align === 'center' ? room / 2 : 0), w: i.said };
}

/** The layers (back to front) as a tree: each goes inside the front-most one behind it that holds it. */
export function nest(frame: Box, items: readonly Item[]): { kids: Item[]; washes: Item[] } {
  const root: Item = { ...frame, kind: 'group', node: null as unknown as DesignNode, z: -1, kids: [], washes: [] };
  const placed: { item: Item; into: Item }[] = [{ item: root, into: root }];
  for (const given of items) {
    let into = root, item = given;
    const ink = inkOf(given);
    for (let k = placed.length - 1; k >= 0; k--) {
      const p = placed[k]!;
      if (p.item !== root && !canHold(p.item)) continue;
      if (holds(p.item, ink)) { into = p.into; break; }
    }
    // A text box that reaches out of the card its words are on is cut back to it.
    if (into !== root && !holds(into, item)) { const x = Math.max(item.x, into.x); item = { ...item, x, w: Math.min(right(item), right(into)) - x }; }
    // One drawn exactly over what holds it is a wash on it, and what comes after goes inside the same thing. A link over
    // a whole box keeps its own place, so that it can still be clicked.
    if ((item.kind === 'shape' || item.kind === 'image') && item.kids.length === 0 && !item.link && !item.node.rotate && same(into, item)) { into.washes.push(item); placed.push({ item, into }); continue; }
    into.kids.push(item);
    placed.push({ item, into: item });
  }
  return { kids: root.kids, washes: root.washes };
}

/** Layers of one group become one thing, when nothing else lies across it. */
export function byGroup(kids: readonly Item[]): Item[] {
  const names = [...new Set(kids.map((k) => k.group).filter((g): g is string => !!g))];
  let list = [...kids];
  for (const name of names) {
    const members = list.filter((k) => k.group === name), rest = list.filter((k) => k.group !== name);
    if (members.length < 2 || rest.length === 0) continue;
    const box = around(members);
    if (rest.some((r) => crosses(r, box))) continue;
    const { group: _in, ...first } = members[0]!;
    const one: Item = { ...first, ...box, kind: 'group', node: members[0]!.node, kids: members.map(({ group: _g, ...m }) => m), washes: [] };
    delete one.svg; delete one.link; delete one.lines; delete one.overlay;
    list = [...rest, one].sort((a, b) => a.z - b.z);
  }
  return list;
}

/** Runs of things that share no line between them, along one side: rows (`y`) or columns (`x`). */
function bands(items: readonly Item[], along: 'x' | 'y'): Item[][] {
  const from = (i: Box) => (along === 'x' ? i.x : i.y), size = (i: Box) => (along === 'x' ? i.w : i.h);
  const sorted = [...items].sort((a, b) => from(a) - from(b));
  const out: Item[][] = [];
  let end = -Infinity, last = 0;
  for (const i of sorted) {
    // Text boxes often touch a little; that much still counts as apart.
    const slack = Math.min(6, 0.15 * Math.min(size(i), last || size(i)));
    if (out.length === 0 || from(i) < end - slack) { if (out.length === 0) out.push([]); } else out.push([]);
    out[out.length - 1]!.push(i);
    end = Math.max(end, from(i) + size(i));
    last = size(i);
  }
  return out;
}
const gapsOf = (list: readonly Item[][], along: 'x' | 'y') => list.slice(1).map((b, k) => {
  const a = around(list[k]!), c = around(b);
  return along === 'x' ? c.x - right(a) : c.y - bottom(a);
});

/** Layers that only decorate: shapes (with nothing but shapes in them) lying across something else. */
function decorOf(items: readonly Item[]): Item[] {
  const plain = (i: Item): boolean => (i.kind === 'shape' || i.kind === 'art') && !i.link && i.kids.every(plain);
  const out: Item[] = [];
  // The biggest go first: a glow behind three words is the decoration, not the words' own underline.
  for (const i of items.filter(plain).sort((a, b) => b.w * b.h - a.w * a.h)) if (items.some((o) => o !== i && !out.includes(o) && crosses(o, i))) out.push(i);
  return out;
}

/** The layout of the things inside a box. */
export function planOf(kids: readonly Item[]): Plan | null {
  if (kids.length === 0) return null;
  const items = byGroup(kids);
  const decor = decorOf(items);
  const flow = items.filter((i) => !decor.includes(i));
  if (flow.length === 0) return { type: 'stage', box: around(items), items, decor: [] };
  const plan = cut(flow);
  // Each decoration goes with the row it lies on, so it stays there when the rows above grow.
  for (const d of decor) {
    const near = plan.type === 'rows' ? plan.parts.map((p) => ({ p, by: over(p.box, d) })).filter((x) => x.by[1] > 0).sort((a, b) => b.by[1] - a.by[1])[0]?.p : undefined;
    (near ?? plan).decor.push(d);
  }
  return plan;
}

function cut(items: readonly Item[]): Plan {
  const box = around(items);
  if (items.length === 1) return { type: 'one', box, item: items[0]!, decor: [] };
  const rows = bands(items, 'y'), columns = bands(items, 'x');
  const split = (type: 'rows' | 'columns', parts: readonly Item[][]): Plan => ({ type, box, parts: parts.map(cut), decor: [] });
  if (rows.length === 1 && columns.length === 1) return { type: 'stage', box, items: [...items].sort((a, b) => a.z - b.z), decor: [] };
  if (columns.length === 1) return split('rows', byGap(rows));
  if (rows.length === 1) return split('columns', columns);
  // Both ways work. A heading over columns starts the page's order, so rows at the top that fill fewer columns come first.
  const across = (row: readonly Item[]) => columns.filter((c) => row.some((i) => c.includes(i))).length;
  const most = Math.max(...rows.map(across));
  const start = rows.findIndex((r) => across(r) === most);
  if (start > 0) return split('rows', [...rows.slice(0, start), rows.slice(start).flat()]);
  // A list with its values at the right is read line by line.
  const values = columns[columns.length - 1]!;
  if (rows.length > 1 && rows.every((r) => across(r) === most) && values.every((i) => i.kind === 'text' && i.node.align === 'right')) return split('rows', rows);
  const down = Math.max(...gapsOf(rows, 'y')), side = Math.max(...gapsOf(columns, 'x'));
  return down >= side ? split('rows', byGap(rows)) : split('columns', columns);
}

/** Rows cut where the widest gaps are first, so a picture stays with its caption. */
function byGap(rows: readonly Item[][]): Item[][] {
  const gaps = gapsOf(rows, 'y');
  if (rows.every((r) => r.length === 1)) return [...rows];
  const widest = Math.max(...gaps), wide = widest > 0 ? widest * 0.6 : -Infinity;
  const out: Item[][] = [[...rows[0]!]];
  rows.slice(1).forEach((r, k) => { if (gaps[k]! >= wide) out.push([...r]); else out[out.length - 1]!.push(...r); });
  return out;
}

/** Every item in a plan, in reading order. */
export function inOrder(plan: Plan | null): Item[] {
  if (!plan) return [];
  if (plan.type === 'one') return [plan.item];
  if (plan.type === 'stage') return [...plan.items];
  return plan.parts.flatMap(inOrder);
}
