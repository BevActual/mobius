/**
 * What holds a thing: a hinge it turns on, a rope it hangs on, or something it is fixed to (the engine's `HeldBy`,
 * files.rs). Here is what the card about it says and changes; its handles on the picture are crates/mobius-play/src/holds.rs.
 */
import { GROUND, changeThing, nameOf, ofKind, tidy, type Game, type Patch, type Thing, type V3 } from './play-format';

export interface Held {
  by: 'hinge' | 'rope' | 'fixed'; /** The thing that holds it; without one, the world does. */ to?: string;
  /** Where on it, in its own metres. */ at?: V3; /** The line a hinge turns round, as it lies in the thing. */ axis?: V3;
  /** How far it opens to each side, in degrees; whether it goes back by itself; how often it turns in a minute; how far it swings by itself; how hard it is to move, to 1. */
  opens?: [number, number]; shuts?: boolean; spins?: number; swings?: number; hard?: number;
  /** Where a rope hangs from, from where the thing stands; how long it is, when it is longer than that; how thick, and its colour. */
  from?: V3; long?: number; thick?: number; colour?: string;
}
/** How large a thing is in its own metres, as the engine says it. */
export interface Box { id: string; low: V3; high: V3 }
/** What was dragged on the picture. */
export interface Dragged { id: string; at?: V3; opens?: [number, number]; from?: V3; to?: string | null }

/** The ways a hinge lies, by what turns like that. */
export type Way = 'door' | 'lid' | 'wheel';
export const WAYS: readonly { id: Way; words: string; axis: V3 }[] = [{ id: 'door', words: 'like a door', axis: [0, 0, 1] }, { id: 'lid', words: 'like a lid or a seesaw', axis: [0, 1, 0] }, { id: 'wheel', words: 'like a wheel', axis: [1, 0, 0] }];
export const wayOf = (h: Held): Way => { const a = (h.axis ?? [0, 0, 1]).map(Math.abs); return a[0]! > a[1]! && a[0]! > a[2]! ? 'wheel' : a[1]! > a[2]! ? 'lid' : 'door'; };
const SIDES = [['front', 'back'], ['left', 'right'], ['top', 'bottom']] as const;
/** The places a hinge can be at: the middle, and each edge across its line that is far enough out to be one. */
export function edges(box: Omit<Box, 'id'>, way: Way): { id: string; words: string; at: V3 }[] {
  const mid = [0, 1, 2].map((i) => (box.low[i]! + box.high[i]!) / 2) as V3, half = [0, 1, 2].map((i) => (box.high[i]! - box.low[i]!) / 2), most = Math.max(...half), along = WAYS.find((w) => w.id === way)!.axis.indexOf(1);
  const all = [{ id: 'middle', words: 'in its middle', at: tidy(mid) }];
  for (const i of [1, 0, 2]) if (i !== along && half[i]! > most * 0.12) for (const [n, side] of SIDES[i]!.entries()) { const at = [...mid] as V3; at[i] = n ? box.low[i]! : box.high[i]!; all.push({ id: side, words: `at its ${side}${i === 2 ? '' : ' edge'}`, at: tidy(at) }); }
  return all;
}
/** The edge its hinge is at, or none when it is somewhere else. */
export function edgeOf(h: Held, box: Omit<Box, 'id'>): string | null {
  const along = WAYS.find((w) => w.id === wayOf(h))!.axis.indexOf(1), at = h.at ?? [0, 0, 0];
  return edges(box, wayOf(h)).find((e) => e.at.every((v, i) => i === along || Math.abs(v - at[i]!) < 0.03))?.id ?? null;
}

export type Motion = 'shuts' | 'stays' | 'swings' | 'spins';
export const MOTIONS: Record<Motion, string> = { shuts: 'swings shut', stays: 'stays as it was left', swings: 'keeps swinging by itself', spins: 'turns round and round by itself' };
export const motionOf = (h: Held): Motion => (h.spins !== undefined ? 'spins' : h.swings !== undefined ? 'swings' : h.shuts ? 'shuts' : 'stays');
export type Sides = 'both' | 'one' | 'other' | 'round';
export const SIDES_OF: Record<Sides, string> = { both: 'to both sides', one: 'to one side', other: 'to the other side', round: 'all the way round' };
export const sidesOf = (h: Held): Sides => (!h.opens ? 'round' : h.opens[0] && h.opens[1] ? 'both' : h.opens[0] ? 'other' : 'one');
export const openOf = (h: Held): number => (h.opens ? Math.max(-h.opens[0], h.opens[1]) : 90);
export const opens = (sides: Sides, much: number): Held['opens'] => (sides === 'round' ? undefined : [sides === 'one' ? 0 : -much, sides === 'other' ? 0 : much]);

/** As it is turned in the engine: about x, then y, then z. */
function turned(v: V3, turn: V3 = [0, 0, 0]): V3 {
  let [x, y, z] = v;
  const [a, b, c] = turn.map((d) => (d * Math.PI) / 180) as V3;
  [y, z] = [y * Math.cos(a) - z * Math.sin(a), y * Math.sin(a) + z * Math.cos(a)];
  [x, z] = [x * Math.cos(b) + z * Math.sin(b), -x * Math.sin(b) + z * Math.cos(b)];
  return [x * Math.cos(c) - y * Math.sin(c), x * Math.sin(c) + y * Math.cos(c), z];
}
const far = (a: readonly number[], b: readonly number[]) => Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!);
/** How far it is from where a rope hangs to where it holds the thing: it cannot be shorter. */
export const least = (t: Thing, h: Held): number => { const own = turned((h.at ?? [0, 0, 0]).map((v) => v * (t.size ?? 1)) as V3, t.turn); return far(h.from ?? [0, 0, 0], own); };
export const longOf = (t: Thing, h: Held): number => h.long ?? least(t, h);

/** Whether something could hold this at all. */
export const canHold = (g: Game, t: Thing): boolean => !g.file.flat && !t.ground?.length && !GROUND.test(t.kind) && !g.kinds.get(t.kind)?.mind && !g.kinds.get(t.kind)?.drive;
/** What could hold it, the nearest first, each by its name in this game. */
export function holders(g: Game, t: Thing): { id: string; words: string }[] {
  const hangs = (id: string | undefined, deep = 0): boolean => !!id && deep < 20 && (id === t.id || hangs(g.things.find((x) => x.id === id)?.held?.to, deep + 1));
  const all = g.things.filter((x) => !hangs(x.id) && !/cloud|spark/i.test(x.kind)).sort((a, b) => far(a.at, t.at) - far(b.at, t.at)), near = all.slice(0, 12), now = all.find((x) => x.id === t.held?.to);
  return [...near, ...(now && !near.includes(now) ? [now] : [])].map((x) => { const same = ofKind(g, x.kind), name = nameOf(g, x.kind).toLowerCase(); return { id: x.id, words: same.length > 1 ? `${name} ${same.findIndex((s) => s.id === x.id) + 1}` : `the ${name}` }; });
}

const neat = (h: Held): Held => {
  const next = { ...h };
  for (const k of ['opens', 'shuts', 'spins', 'swings', 'hard', 'from', 'long', 'to'] as const) if (next[k] === undefined || next[k] === false || (k === 'hard' && next[k] === 0)) delete next[k];
  if (next.by !== 'hinge') for (const k of ['axis', 'opens', 'shuts', 'spins', 'hard'] as const) delete next[k];
  if (next.by !== 'rope') for (const k of ['from', 'long', 'thick', 'colour'] as const) delete next[k];
  if (next.by === 'fixed') { delete next.at; delete next.swings; }
  return next;
};
export const setHeld = (g: Game, id: string, to: Partial<Held>): Patch => { const t = g.things.find((x) => x.id === id); return t?.held ? changeThing(g, id, { held: neat({ ...t.held, ...to }) }) : {}; };
/** Something else holds it, in the way that is likeliest for a thing so large; or nothing does. */
export function holdBy(g: Game, t: Thing, by: Held['by'] | 'nothing', box: Omit<Box, 'id'> | null): Patch {
  if (by === 'nothing') return changeThing(g, t.id, { held: undefined });
  const b = box ?? { low: [-0.5, -0.5, 0], high: [0.5, 0.5, 1] }, wide = [0, 1, 2].map((i) => b.high[i]! - b.low[i]!);
  const made = (): Held => {
    if (by === 'rope') { const top = tidy([(b.low[0] + b.high[0]) / 2, (b.low[1] + b.high[1]) / 2, b.high[2]]); return { by, at: top, from: tidy([top[0], top[1], top[2] * (t.size ?? 1) + 3]) }; }
    if (by === 'fixed') { const to = holders(g, t).find((h) => !GROUND.test(h.id))?.id ?? holders(g, t)[0]?.id; return { by, ...(to && { to }) }; }
    // What lies flat tips about its middle; what stands turns at its edge.
    if (wide[2]! < Math.max(wide[0]!, wide[1]!) * 0.35) return { by, axis: wide[0]! >= wide[1]! ? [0, 1, 0] : [1, 0, 0], at: edges(b, 'door')[0]!.at, opens: [-20, 20] };
    return { by, at: (edges(b, 'door').find((e) => e.id === (wide[1]! >= wide[0]! ? 'left' : 'back')) ?? edges(b, 'door')[0]!).at, opens: [-90, 90], shuts: true };
  };
  const held = made();
  return by === 'fixed' && !held.to ? {} : changeThing(g, t.id, { held, travels: undefined });
}
/** A hinge that lies another way goes to the middle, and opens as far as that can. */
export const setWay = (g: Game, t: Thing, way: Way, box: Omit<Box, 'id'>): Patch => setHeld(g, t.id, { axis: WAYS.find((w) => w.id === way)!.axis, at: edges(box, way)[0]!.at });
export function setMotion(g: Game, t: Thing, motion: Motion): Patch {
  const h = t.held!;
  return setHeld(g, t.id, { shuts: motion === 'shuts' || undefined, swings: motion === 'swings' ? h.swings ?? 40 : undefined, spins: motion === 'spins' ? h.spins ?? 12 : undefined, ...(motion !== 'spins' && motion !== 'swings' && !h.opens && motion === 'shuts' && { opens: [-90, 90] as [number, number] }) });
}
/** What was dragged on the picture, as it is in the files. */
export const drag = (g: Game, { id, to, ...rest }: Dragged): Patch => setHeld(g, id, { ...rest, ...(to !== undefined && { to: to ?? undefined, long: undefined }) });

/**
 * What hangs on what stays so when things are moved or taken away: it goes along with what holds it; moved by itself on
 * a rope, it still hangs from where it did; and with what held it gone, the world holds it.
 */
export function settle(was: readonly Thing[], now: readonly Thing[]): { things: Thing[]; moved: Set<string> } {
  const moved = new Set<string>();
  if (!now.some((t) => t.held)) return { things: [...now], moved };
  const before = new Map(was.map((t) => [t.id, t])), after = new Map(now.map((t) => [t.id, t])), by = new Map<string, V3>();
  const went = (id: string, deep = 0): V3 => {
    const had = by.get(id), a = before.get(id), b = after.get(id);
    if (had) return had;
    if (!a || !b || deep > 20) return [0, 0, 0];
    const own = tidy([b.at[0] - a.at[0], b.at[1] - a.at[1], b.at[2] - a.at[2]]);
    const to = own.every((v) => v === 0) && b.held?.to && a.held?.to === b.held.to ? went(b.held.to, deep + 1) : own;
    by.set(id, to);
    return to;
  };
  const things = now.map((t) => {
    let h = t.held;
    if (!h) return t;
    const a = before.get(t.id), same = a && t.at.every((v, i) => v === a.at[i]);
    if (h.to && !after.has(h.to)) { const { to: _, ...rest } = h; h = rest; if (h.by === 'fixed') { const { held: _h, ...free } = t; return free; } return { ...t, held: h }; }
    const on = h.to ? went(h.to) : [0, 0, 0], goes = on.some((v) => v !== 0);
    if (same && goes) { moved.add(t.id); return { ...t, at: tidy(t.at.map((v, i) => v + on[i]!)) }; }
    if (a && !same && h.by === 'rope' && h.to && a.held?.to === h.to && JSON.stringify(a.held.from) === JSON.stringify(h.from)) { const from = h.from ?? [0, 0, 0]; return { ...t, held: { ...h, from: tidy(from.map((v, i) => v - (t.at[i]! - a.at[i]!) + on[i]!)) } }; }
    return t;
  });
  return { things, moved };
}
