/** Changing what a kind is (its name, its colors, its measures, how solid it is), and several things of a game at once. */
import { GROUND, addThing, apply, bare, changeKind, inPlace, paper, readGame, squares, tidy, type Game, type Kind, type Patch, type Texts, type Thing, type V3 } from './play-format';
import { madeReach } from './play-make';
import { materialsOf, partsIn } from './play-makers';

export const rename = (texts: Texts, kind: string, name: string): Patch => changeKind(texts, kind, (k) => { k.name = name; });
export const colourPart = (texts: Texts, kind: string, part: string, colour: string): Patch => changeKind(texts, kind, (k) => { for (const m of materialsOf(k, part)) m.colour = colour; });

export type Solid = 'stays' | 'falls' | 'nothing';
export const SOLID: readonly { id: Solid; name: string }[] = [{ id: 'stays', name: 'Solid' }, { id: 'falls', name: 'Can be pushed' }, { id: 'nothing', name: 'Walked through' }];
export const solidOf = (k: Kind | undefined): Solid => k?.body?.as ?? 'nothing';
export const setSolid = (texts: Texts, kind: string, as: Solid): Patch => changeKind(texts, kind, (k) => { k.body = { ...k.body, as }; if (as !== 'falls') delete k.body.kg; });

/**
 * A part is made of a surface just made, whose recipe lies with its pictures. One made out of another takes its place
 * wherever that was, and how it lies there stays as it was set.
 */
export function madeOf(texts: Texts, kind: string, part: string, surface: { id: string; metres: number; recipe: string; was: string | null }): Patch {
  const { id, metres, recipe, was } = surface, of = (k: string) => JSON.parse(texts[k]!) as Kind;
  let patch: Patch = { [`surfaces/${id}/recipe.json`]: recipe };
  if (!was) return { ...patch, ...paper(texts, kind, part, { madeOf: id, across: metres }) };
  for (const file of Object.keys(texts)) {
    const k = /^kinds\/(.+)\.json$/.exec(file)?.[1];
    if (!k || !partsIn(of(file)).some((p) => p.is.made_of === was)) continue;
    patch = { ...patch, ...changeKind(texts, k, (to) => { for (const name of new Set(partsIn(to).filter((p) => p.is.made_of === was).map((p) => p.name))) for (const m of materialsOf(to, name)) if (m.made_of === was) m.made_of = id; }) };
  }
  return patch;
}

/** How wide, deep and high one is that is a single upright shape, in metres; null for what is made of more. */
export function measures(k: Kind | undefined): V3 | null {
  const all = k?.look?.objects, o = all?.[0];
  if (!o || all.length !== 1 || o.turn?.some((t) => t % 360 !== 0) || !['cube', 'sphere', 'cylinder', 'cone'].includes(o.kind ?? '')) return null;
  return (o.scale ?? [1, 1, 1]).map((s) => Math.round(Math.abs(s) * 2000) / 1000) as V3;
}
/** One side of it is so long; its foot stays where it is. */
export const measure = (texts: Texts, kind: string, axis: 0 | 1 | 2, long: number): Patch => changeKind(texts, kind, (k) => {
  const o = k.look?.objects?.[0];
  if (!o) return;
  const scale = [...(o.scale ?? [1, 1, 1])] as V3, at = [...(o.at ?? [0, 0, 0])] as V3, low = at[2] - scale[2];
  scale[axis] = Math.round(long * 500) / 1000;
  if (axis === 2) at[2] = Math.round((low + scale[2]) * 1000) / 1000;
  o.scale = scale; o.at = at;
});

// ---- Several at once ---------------------------------------------------------------------------------------------------

/** What of a thing was changed on the picture. */
export interface Placed { id: string; at?: V3; turn?: V3; size?: number }
export function placeAll(g: Game, all: readonly Placed[]): Patch {
  const to = new Map(all.map((p) => [p.id, p])), moved = new Set(all.filter((p) => p.at).map((p) => p.id));
  return squares(g, g.things.map((t) => {
    const p = to.get(t.id), next = bare(t);
    if (!p) return next;
    if (p.at) next.at = tidy(p.at);
    if (p.turn) { if (p.turn.some((x) => x !== 0)) next.turn = p.turn; else delete next.turn; }
    if (p.size !== undefined) { if (p.size === 1) delete next.size; else next.size = p.size; }
    return next;
  }), new Map([...inPlace(g)].filter(([id]) => !moved.has(id))));
}
export const removeAll = (g: Game, ids: readonly string[]): Patch => squares(g, g.things.filter((t) => !ids.includes(t.id)).map(bare), inPlace(g));
const middle = (all: readonly Thing[]): V3 => [0, 1, 2].map((i) => all.reduce((a, t) => a + t.at[i as 0], 0) / (all.length || 1)) as V3;
/** A thing with what is there only to hold it, such as a door's frame: those belong together, and one more is one more of both. What holds others too, or is ground, stays as it is. */
export function withHolder(g: Game, t: Thing): Thing[] {
  const all = [t];
  for (let on = t.held?.to; on && all.length < 20;) {
    const h = g.things.find((x) => x.id === on), k = h && g.kinds.get(h.kind);
    if (!h || !k || all.includes(h) || GROUND.test(h.kind) || k.body?.ground || reach(k) * (h.size ?? 1) > 5 || g.things.filter((x) => x.held?.to === on).length > 1) break;
    all.push(h);
    on = h.held?.to;
  }
  return all;
}
/** More of the same, standing to each other as they do: around a place, or a little beside those they are of. */
export function copyAll(texts: Texts, g: Game, all: readonly Thing[], to: V3 | null): { ids: string[]; /** The new one of each. */ own: ReadonlyMap<string, string>; patch: Patch } {
  const kinds = all.filter((t) => g.kinds.has(t.kind)), mid = middle(kinds), low = Math.min(...kinds.map((t) => t.at[2])), flat = g.file.flat !== undefined, ids: string[] = [];
  let patch: Patch = {}, now = g;
  // What holds another comes before it, so that the new one hangs on the new one.
  const own = new Map<string, string>(), deep = (t: Thing, n = 0): number => { const on = kinds.find((x) => x.id === t.held?.to); return on && n < 20 ? deep(on, n + 1) : n; };
  for (const t of [...kinds].sort((a, b) => deep(a) - deep(b))) {
    const at: V3 = to ? [t.at[0] - mid[0] + to[0], flat ? 0 : t.at[1] - mid[1] + to[1], t.at[2] - low + to[2]] : [t.at[0] + 1.5, t.at[1], t.at[2]];
    const { id: _, ground: _g, ...rest } = bare(t as Thing & { in?: string }), more = addThing(now, { ...rest, ...(rest.held?.to && { held: { ...rest.held, to: own.get(rest.held.to) ?? rest.held.to } }), at });
    ids.push(more.id);
    own.set(t.id, more.id);
    patch = { ...patch, ...more.patch };
    const next = readGame(apply(texts, patch), [], g.level);
    if ('problem' in next) break;
    now = next;
  }
  return { ids, own, patch };
}
export type Order = 'across' | 'along' | 'height' | 'even';
export const ORDERS: readonly { id: Order; words: string }[] = [{ id: 'even', words: 'Space them evenly' }, { id: 'across', words: 'Line up across' }, { id: 'along', words: 'Line up along' }, { id: 'height', words: 'To one height' }];
/** Puts them in order: on one line, at one height (the first one's), or as far from each other all along. */
export function order(g: Game, ids: readonly string[], how: Order): Patch {
  const all = ids.flatMap((id) => g.things.filter((t) => t.id === id));
  if (all.length < 2) return {};
  const first = all[0]!;
  if (how !== 'even') { const i = how === 'across' ? 1 : how === 'along' ? 0 : 2; return placeAll(g, all.map((t) => { const at = [...t.at] as V3; at[i] = first.at[i]; return { id: t.id, at }; })); }
  const wide = (i: 0 | 1) => Math.max(...all.map((t) => t.at[i])) - Math.min(...all.map((t) => t.at[i])), by = wide(0) >= wide(1) ? 0 : 1;
  const line = [...all].sort((a, b) => a.at[by] - b.at[by]), [a, z] = [line[0]!.at, line.at(-1)!.at];
  return placeAll(g, line.map((t, n) => { const part = n / (line.length - 1); return { id: t.id, at: [a[0] + (z[0] - a[0]) * part, a[1] + (z[1] - a[1]) * part, t.at[2]] as V3 }; }));
}
/** How far a kind reaches from its middle along the ground, in metres. */
export const reach = (k: Kind | undefined): number => madeReach(k) ?? Math.max(0.4, ...(k?.look?.objects ?? []).map((o) => Math.max(Math.abs(o.at?.[0] ?? 0) + Math.abs(o.scale?.[0] ?? 1), Math.abs(o.at?.[1] ?? 0) + Math.abs(o.scale?.[1] ?? 1))));
