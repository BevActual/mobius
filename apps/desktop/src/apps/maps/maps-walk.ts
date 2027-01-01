/**
 * A way on foot, found on this computer from the streets the map already has (OpenMapTiles' `transportation` at zoom 14).
 * No service is asked. It knows no hills, no stairs that are closed and no gates, so what it says is "about".
 */
import { VectorTile } from '@mapbox/vector-tile';
import { PbfReader } from 'pbf';
import type { Spot } from './maps-format';
import { metres } from './maps-geo';

const Z = 14, E = 4096, SNAP = 3;
/** Metres a second on level ground: 3 miles an hour. */
export const PACE = 1.34;
/** Further than this (in a straight line) it isn't a walk, and too much map to look through. */
export const FARTHEST = 8000;
type P = [number, number];
export interface Street { points: P[]; level: string; slow: number }
export interface Named { points: P[]; name: string }
export interface Step { name: string; metres: number; turn: 'start' | 'left' | 'right' | 'on' }
export interface Walk { points: Spot[]; metres: number; minutes: number; steps: Step[] }

const N = 2 ** Z * E;
/** The world as whole numbers, 4096 to a tile. */
export const toWorld = (s: Spot): P => { const y = Math.sin((s.lat * Math.PI) / 180); return [((s.lon + 180) / 360) * N, (0.5 - Math.log((1 + y) / (1 - y)) / (4 * Math.PI)) * N]; };
export const fromWorld = ([x, y]: P): Spot => ({ lon: (x / N) * 360 - 180, lat: (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / N))) * 180) / Math.PI });
/** The tiles between two places, with room for a way round. */
export function tilesFor(a: Spot, b: Spot): P[] {
  const p = toWorld(a), q = toWorld(b), room = 0.35 * E, out: P[] = [];
  for (let x = Math.floor((Math.min(p[0], q[0]) - room) / E); x <= Math.floor((Math.max(p[0], q[0]) + room) / E); x += 1) for (let y = Math.floor((Math.min(p[1], q[1]) - room) / E); y <= Math.floor((Math.max(p[1], q[1]) + room) / E); y += 1) out.push([x, y]);
  return out;
}
/** A line cut at the tile's own edge, so what two tiles both have meets there and isn't there twice. */
function inside(line: readonly P[]): P[][] {
  const out: P[][] = [];
  let run: P[] = [];
  for (let i = 1; i < line.length; i += 1) {
    const [a, b] = [line[i - 1]!, line[i]!], d = [b[0] - a[0], b[1] - a[1]] as const;
    let from = 0, to = 1;
    for (const k of [0, 1] as const) { if (!d[k]) { if (a[k] < 0 || a[k] > E) from = 2; continue; } const u = -a[k] / d[k], v = (E - a[k]) / d[k]; from = Math.max(from, Math.min(u, v)); to = Math.min(to, Math.max(u, v)); }
    if (from >= to) { if (run.length > 1) out.push(run); run = []; continue; }
    const at = (t: number): P => [a[0] + d[0] * t, a[1] + d[1] * t];
    if (from > 0 || !run.length) { if (run.length > 1) out.push(run); run = [at(from)]; }
    run.push(at(to));
    if (to < 1) { out.push(run); run = []; }
  }
  if (run.length > 1) out.push(run);
  return out;
}
const NOT_ON_FOOT = new Set(['motorway', 'trunk', 'rail', 'transit', 'ferry', 'aerialway', 'raceway', 'busway', 'bus_guideway']);
/** What one tile has to walk on, and its streets' names. */
export function readTile(bytes: Uint8Array, x: number, y: number, lang = 'en'): { streets: Street[]; names: Named[] } {
  if (!bytes.length) return { streets: [], names: [] };
  const tile = new VectorTile(new PbfReader(bytes)), streets: Street[] = [], names: Named[] = [];
  const each = (layer: string, hear: (p: Record<string, unknown>, lines: P[][]) => void) => { const l = tile.layers[layer]; if (!l) return; for (let i = 0; i < l.length; i += 1) { const f = l.feature(i), k = E / f.extent; if (f.type !== 2) continue; hear(f.properties, f.loadGeometry().flatMap((line) => inside(line.map((p): P => [p.x * k, p.y * k]))).map((line) => line.map((p): P => [Math.round(p[0] + x * E), Math.round(p[1] + y * E)]))); } };
  each('transportation', (p, lines) => {
    const kind = String(p['class'] ?? '');
    if ((NOT_ON_FOOT.has(kind) && p['foot'] !== 'yes') || kind.endsWith('_construction') || p['access'] === 'no' || p['foot'] === 'no') return;
    const slow = p['subclass'] === 'steps' ? 1.5 : kind === 'primary' ? 1.15 : kind === 'secondary' ? 1.06 : 1;
    for (const points of lines) streets.push({ points, slow, level: `${String(p['brunnel'] ?? '')}${String(p['layer'] ?? '')}` });
  });
  each('transportation_name', (p, lines) => { const name = p[`name:${lang}`] ?? p['name:latin'] ?? p['name']; if (name) for (const points of lines) names.push({ points, name: String(name) }); });
  return { streets, names };
}

interface Seg { a: number; b: number; level: string; slow: number }
/** Everything in squares, to look only at what is near. */
class Near<T> {
  private cells = new Map<string, T[]>();
  constructor(private size: number) {}
  private *keys(x0: number, y0: number, x1: number, y1: number) { const s = this.size; for (let x = Math.floor(Math.min(x0, x1) / s); x <= Math.floor(Math.max(x0, x1) / s); x += 1) for (let y = Math.floor(Math.min(y0, y1) / s); y <= Math.floor(Math.max(y0, y1) / s); y += 1) yield `${x},${y}`; }
  add(a: P, b: P, it: T) { for (const k of this.keys(...a, ...b)) { const c = this.cells.get(k); if (c) c.push(it); else this.cells.set(k, [it]); } }
  find(a: P, b: P, room = 0): Set<T> { const out = new Set<T>(); for (const k of this.keys(Math.min(a[0], b[0]) - room, Math.min(a[1], b[1]) - room, Math.max(a[0], b[0]) + room, Math.max(a[1], b[1]) + room)) for (const it of this.cells.get(k) ?? []) out.add(it); return out; }
}
/** How far along from a to b the nearest spot to p is, and how far off. */
function onto(p: P, a: P, b: P): { t: number; off: number } { const dx = b[0] - a[0], dy = b[1] - a[1], l = dx * dx + dy * dy, t = l ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l)) : 0; return { t, off: Math.hypot(a[0] + dx * t - p[0], a[1] + dy * t - p[1]) }; }

/** The shortest walk between two places over these streets, or why there is none. */
export function walk(streets: readonly Street[], names: readonly Named[], from: Spot, to: Spot): Walk | { none: string } {
  const spots: P[] = [], byPlace = new Map<string, number>();
  // Spots a metre or two apart are one: the two sides of a tile's edge round differently.
  const spot = (p: P): number => { const cx = Math.round(p[0] / SNAP), cy = Math.round(p[1] / SNAP); for (let x = cx - 1; x <= cx + 1; x += 1) for (let y = cy - 1; y <= cy + 1; y += 1) { const n = byPlace.get(`${x},${y}`); if (n !== undefined && Math.hypot(spots[n]![0] - p[0], spots[n]![1] - p[1]) <= SNAP) return n; } spots.push(p); byPlace.set(`${cx},${cy}`, spots.length - 1); return spots.length - 1; };
  const segs: Seg[] = [], ends = new Set<number>(), grid = new Near<number>(160);
  for (const s of streets) {
    ends.add(spot(s.points[0]!)); ends.add(spot(s.points.at(-1)!));
    for (let i = 1; i < s.points.length; i += 1) { const a = spot(s.points[i - 1]!), b = spot(s.points[i]!); if (a !== b) { grid.add(spots[a]!, spots[b]!, segs.length); segs.push({ a, b, level: s.level, slow: s.slow }); } }
  }
  const cuts = segs.map(() => [] as { t: number; n: number }[]);
  // A side street ends on a street whose corner there was smoothed away: it is joined where it touches.
  for (const n of ends) for (const i of grid.find(spots[n]!, spots[n]!, SNAP * 2)) { const s = segs[i]!; if (s.a === n || s.b === n) continue; const o = onto(spots[n]!, spots[s.a]!, spots[s.b]!); if (o.off <= SNAP && o.t > 0 && o.t < 1) cuts[i]!.push({ t: o.t, n }); }
  // And two that cross on the same level meet there; a bridge doesn't meet what is under it.
  segs.forEach((s, i) => {
    const a = spots[s.a]!, b = spots[s.b]!;
    for (const j of grid.find(a, b)) {
      const o = segs[j]!;
      if (j <= i || o.level !== s.level || [o.a, o.b].some((n) => n === s.a || n === s.b)) continue;
      const c = spots[o.a]!, d = spots[o.b]!, w = (b[0] - a[0]) * (d[1] - c[1]) - (b[1] - a[1]) * (d[0] - c[0]);
      if (!w) continue;
      const t = ((c[0] - a[0]) * (d[1] - c[1]) - (c[1] - a[1]) * (d[0] - c[0])) / w, u = ((c[0] - a[0]) * (b[1] - a[1]) - (c[1] - a[1]) * (b[0] - a[0])) / w;
      if (t <= 0 || t >= 1 || u <= 0 || u >= 1) continue;
      const n = spot([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
      cuts[i]!.push({ t, n }); cuts[j]!.push({ t: u, n });
    }
  });
  // Both ends come onto the nearest street.
  const attach = (at: Spot): number | null => {
    const p = toWorld(at), reach = 250 / (metres(fromWorld(p), fromWorld([p[0] + 1000, p[1]])) / 1000);
    let best: { i: number; t: number; off: number } | null = null;
    for (const i of grid.find(p, p, reach)) { const o = onto(p, spots[segs[i]!.a]!, spots[segs[i]!.b]!); if (o.off <= reach && (!best || o.off < best.off)) best = { i, ...o }; }
    if (!best) return null;
    const s = segs[best.i]!, a = spots[s.a]!, b = spots[s.b]!, n = spot([a[0] + (b[0] - a[0]) * best.t, a[1] + (b[1] - a[1]) * best.t]);
    if (n !== s.a && n !== s.b) cuts[best.i]!.push({ t: best.t, n });
    return n;
  };
  const start = attach(from), goal = attach(to);
  if (start === null || goal === null) return { none: start === null ? 'No street on the map is close to where you start.' : 'No street on the map leads there.' };
  const links = new Map<number, { to: number; long: number; cost: number }[]>(), each = metres(fromWorld(spots[start]!), fromWorld([spots[start]![0] + 1000, spots[start]![1]])) / 1000;
  const link = (a: number, b: number, slow: number) => { if (a === b) return; const long = Math.hypot(spots[a]![0] - spots[b]![0], spots[a]![1] - spots[b]![1]) * each; for (const [x, y] of [[a, b], [b, a]] as const) { const l = links.get(x); const it = { to: y, long, cost: long * slow }; if (l) l.push(it); else links.set(x, [it]); } };
  segs.forEach((s, i) => { let last = s.a; for (const c of cuts[i]!.sort((x, y) => x.t - y.t)) { link(last, c.n, s.slow); last = c.n; } link(last, s.b, s.slow); });

  // A*: what is walked so far and the straight line from there.
  const best = new Map<number, number>([[start, 0]]), came = new Map<number, number>(), done = new Set<number>(), left = (n: number) => Math.hypot(spots[n]![0] - spots[goal]![0], spots[n]![1] - spots[goal]![1]) * each;
  const heap: [number, number][] = [[left(start), start]];
  const push = (it: [number, number]) => { let i = heap.push(it) - 1; while (i) { const up = (i - 1) >> 1; if (heap[up]![0] <= it[0]) break; heap[i] = heap[up]!; i = up; } heap[i] = it; };
  const pop = (): number => { const top = heap[0]![1], last = heap.pop()!; if (heap.length) { let i = 0; for (;;) { let c = 2 * i + 1; if (c >= heap.length) break; if (c + 1 < heap.length && heap[c + 1]![0] < heap[c]![0]) c += 1; if (heap[c]![0] >= last[0]) break; heap[i] = heap[c]!; i = c; } heap[i] = last; } return top; };
  while (heap.length) {
    const n = pop();
    if (n === goal) break;
    if (done.has(n)) continue;
    done.add(n);
    for (const l of links.get(n) ?? []) { const cost = best.get(n)! + l.cost; if (cost < (best.get(l.to) ?? Infinity)) { best.set(l.to, cost); came.set(l.to, n); push([cost + left(l.to), l.to]); } }
  }
  if (!best.has(goal)) return { none: 'The map shows no way there on foot.' };
  const path = [goal];
  while (path[0] !== start) path.unshift(came.get(path[0]!)!);
  const points = path.map((n) => spots[n]!), long = points.reduce((sum, p, i) => (i ? sum + Math.hypot(p[0] - points[i - 1]![0], p[1] - points[i - 1]![1]) * each : 0), 0);
  return { points: [from, ...points.map(fromWorld), to], metres: long, minutes: Math.max(1, Math.round(long / PACE / 60)), steps: stepsOf(points, names, each) };
}

/** What to follow, street by street, with the turns between them. */
function stepsOf(points: readonly P[], names: readonly Named[], each: number): Step[] {
  const grid = new Near<{ a: P; b: P; name: string }>(160);
  for (const n of names) for (let i = 1; i < n.points.length; i += 1) grid.add(n.points[i - 1]!, n.points[i]!, { a: n.points[i - 1]!, b: n.points[i]!, name: n.name });
  const nameAt = (a: P, b: P): string => { const mid: P = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; let best = { name: '', off: 14 }; for (const s of grid.find(mid, mid, 14)) { const o = onto(mid, s.a, s.b), turn = Math.abs(Math.cos(Math.atan2(b[1] - a[1], b[0] - a[0]) - Math.atan2(s.b[1] - s.a[1], s.b[0] - s.a[0]))); if (o.off < best.off && turn > 0.8) best = { name: s.name, off: o.off }; } return best.name; };
  const out: (Step & { from: number; to: number })[] = [];
  for (let i = 1; i < points.length; i += 1) {
    const [a, b] = [points[i - 1]!, points[i]!], name = nameAt(a, b), long = Math.hypot(a[0] - b[0], a[1] - b[1]) * each, last = out.at(-1);
    if (last && (last.name === name || (!name && long < 12))) { last.metres += long; last.to = i; } else out.push({ name, metres: long, turn: 'start', from: i - 1, to: i });
  }
  // A few steps without a name between two streets are a crossing, not a street.
  const kept = out.filter((s, i) => s.metres >= 15 || (i === 0 && out.length === 1)).reduce<typeof out>((all, s) => { const last = all.at(-1); if (last && last.name === s.name) { last.metres += s.metres; last.to = s.to; } else all.push(s); return all; }, []);
  const way = (i: number, back: boolean): number => { let j = i, far = 0; while ((back ? j > 0 : j < points.length - 1) && far < 20) { const k = back ? j - 1 : j + 1; far += Math.hypot(points[j]![0] - points[k]![0], points[j]![1] - points[k]![1]); j = k; } const [p, q] = back ? [points[j]!, points[i]!] : [points[i]!, points[j]!]; return Math.atan2(q[1] - p[1], q[0] - p[0]); };
  return kept.map((s, i) => { if (!i) return { name: s.name, metres: s.metres, turn: 'start' }; let d = way(s.from, false) - way(kept[i - 1]!.to, true); d = Math.atan2(Math.sin(d), Math.cos(d)); return { name: s.name, metres: s.metres, turn: Math.abs(d) < 0.5 ? 'on' : d > 0 ? 'right' : 'left' }; });
}
