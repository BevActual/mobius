/**
 * Stairs between a level and the one above it: how many steps they need, how those lie, the hole they need in the floor
 * above, how they are drawn on the plan, and where their rails go. Steps are the same everywhere; the shape only says
 * how they are laid: straight, round a corner (l), back on themselves (u) or round a pole (spiral).
 */
import type { Home, Level, Stair, Vec2 } from './rooms-format';
import { add, along, dist, frameOf, inside, mul, nearOnSegment, roomsOf, sub } from './rooms-walls';

/** No step is higher than this. */
const RISE = 0.19;
/** Room to stand under the floor above, and that floor's own thickness. */
const HEADROOM = 2, FLOOR = 0.1;
/** Between the two flights of a u. */
const GAP = 0.1;
const POLE = 0.06;

/** A step, or a landing: its outline from above, anticlockwise, and how high its top is over the stairs' floor. */
export interface Tread { poly: Vec2[]; z: number; landing?: boolean }
interface Flight { from: Vec2; to: Vec2; /** How high the first step and the last step are. */ z: [number, number]; treads: number }
export interface StairLayout {
  /** How many steps up there are, the last onto the floor above, and how high each is. */
  steps: number; rise: number;
  treads: Tread[];
  flights: Flight[];
  /** The outline of the floor they take up: four corners, anticlockwise. */
  outline: Vec2[];
  /** Where the floor above is open: outlines that may touch, together the whole hole. */
  holes: Vec2[][];
  /** The way up, as a line from the first step to the last. */
  way: Vec2[];
  /** The edge the last step meets the floor above at. */
  top: [Vec2, Vec2];
  /** The middle of a spiral's pole. */
  pole?: Vec2;
}

/** The level the stairs go up to, if there is one yet, and how high it is over theirs. */
export function levelAbove(home: Pick<Home, 'levels'>, level: string): { above: Level | null; height: number } {
  const from = home.levels.find((l) => l.id === level) ?? home.levels[0]!;
  const above = home.levels.filter((l) => l.z > from.z + 0.5).sort((a, b) => a.z - b.z)[0] ?? null;
  return { above, height: above ? above.z - from.z : from.height + 0.3 };
}

/** How stairs lie, going up `height` metres. */
export function layStairs(s: Stair, height: number): StairLayout {
  const steps = Math.max(2, Math.ceil(height / RISE - 1e-6)), rise = height / steps, n = steps - 1, w = s.width, g = s.step;
  const treads: Tread[] = [], flights: Flight[] = [], holes: Vec2[][] = [], zOf = (i: number) => (i + 1) * rise;
  /** Whether someone on step `i` would hit the floor above, were it closed. */
  const low = (i: number) => zOf(i) > height - FLOOR - HEADROOM + 1e-9;
  let top: [Vec2, Vec2], way: Vec2[], pole: Vec2 | undefined;
  /** `count` steps in a row from `at`, the way `d`, the first one step number `first`. */
  const flight = (at: Vec2, d: Vec2, first: number, count: number) => {
    const n0: Vec2 = [-d[1], d[0]];
    const across = (y: number): [Vec2, Vec2] => { const p = add(at, mul(d, y)); return [add(p, mul(n0, -w / 2)), add(p, mul(n0, w / 2))]; };
    for (let k = 0; k < count; k++) { const [a, b] = across(k * g), [c, e] = across((k + 1) * g); treads.push({ poly: [a, c, e, b], z: zOf(first + k) }); }
    if (count) flights.push({ from: at, to: add(at, mul(d, count * g)), z: [zOf(first), zOf(first + count - 1)], treads: count });
    const open = Array.from({ length: count }, (_, k) => k).find((k) => low(first + k));
    if (open !== undefined) { const [a, b] = across(open * g), [c, e] = across(count * g); holes.push([a, c, e, b]); }
    return across(count * g);
  };
  const landing = (x0: number, y0: number, x1: number, y1: number, i: number) => { const poly: Vec2[] = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]; treads.push({ poly, z: zOf(i), landing: true }); if (low(i)) holes.push(poly); };
  if (s.shape === 'spiral') {
    const r = w + POLE, turn = Math.min(Math.PI / 5, g / (r * 0.66)), at = (a: number, d = r): Vec2 => [Math.sin(a) * -d, Math.cos(a) * -d];
    for (let k = 0; k < n; k++) treads.push({ poly: [at(-k * turn, POLE), at(-k * turn), at(-(k + 0.5) * turn), at(-(k + 1) * turn), at(-(k + 1) * turn, POLE)], z: zOf(k) });
    const round = Array.from({ length: 24 }, (_, k): Vec2 => [Math.cos((k * Math.PI) / 12) * r, Math.sin((k * Math.PI) / 12) * r]);
    holes.push(round);
    top = [at(-n * turn, POLE), at(-n * turn)];
    way = Array.from({ length: n + 1 }, (_, k) => at(-k * turn, r * 0.66));
    pole = [0, 0];
  } else if (s.shape === 'l') {
    const c1 = Math.floor((n - 1) / 2), c2 = n - 1 - c1, y = c1 * g;
    flight([0, 0], [0, 1], 0, c1);
    landing(-w / 2, y, w / 2, y + w, c1);
    top = flight([-w / 2, y + w / 2], [-1, 0], c1 + 1, c2);
    way = [[0, 0], [0, y + w / 2], [-w / 2 - c2 * g, y + w / 2]];
  } else if (s.shape === 'u') {
    const c1 = Math.ceil((n - 1) / 2), c2 = n - 1 - c1, y = c1 * g, x = -(w + GAP);
    flight([0, 0], [0, 1], 0, c1);
    landing(x - w / 2, y, w / 2, y + w, c1);
    top = flight([x, y], [0, -1], c1 + 1, c2);
    // One opening over both flights, not a strip of floor between them: as long as the flight that arrives.
    const y0 = y - c2 * g, across = (x0: number, x1: number): Vec2[] => [[x0, y0], [x1, y0], [x1, y], [x0, y]];
    holes.splice(0, holes.length, across(x - w / 2, x + w / 2 + GAP), across(-w / 2, w / 2), [[x - w / 2, y], [w / 2, y], [w / 2, y + w], [x - w / 2, y + w]]);
    way = [[0, 0], [0, y + w / 2], [x, y + w / 2], [x, y - c2 * g]];
  } else {
    top = flight([0, 0], [0, 1], 0, n);
    way = [[0, 0], [0, n * g]];
  }
  // From where they were laid to where they stand: their middle on `at`, turned.
  const all = s.shape === 'spiral' ? holes[0]! : treads.flatMap((t) => t.poly);
  const xs = all.map((p) => p[0]), ys = all.map((p) => p[1]), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const a = (s.turn * Math.PI) / 180, cos = Math.cos(a), sin = Math.sin(a), side = s.mirror ? -1 : 1, mx = (x0 + x1) / 2, my = (y0 + y1) / 2;
  const put = (p: Vec2): Vec2 => { const x = (p[0] - mx) * side, y = p[1] - my; return [s.at[0] + x * cos - y * sin, s.at[1] + x * sin + y * cos]; };
  const shape = (poly: Vec2[]) => { const out = poly.map(put); return s.mirror ? out.reverse() : out; };
  return {
    steps, rise, treads: treads.map((t) => ({ ...t, poly: shape(t.poly) })), flights: flights.map((f) => ({ ...f, from: put(f.from), to: put(f.to) })),
    outline: shape([[x0, y0], [x1, y0], [x1, y1], [x0, y1]]), holes: holes.map(shape), way: way.map(put), top: [put(top[0]), put(top[1])], ...(pole ? { pole: put(pole) } : {}),
  };
}

/** The stairs of a home as they lie, each with the level it goes up to. */
export function stairsOf(home: Home): { stair: Stair; lies: StairLayout; above: Level | null }[] {
  return home.stairs.map((stair) => { const { above, height } = levelAbove(home, stair.level); return { stair, lies: layStairs(stair, height), above }; });
}
/** The holes that stairs from below need in a level's floor. */
export const holesIn = (home: Home, level: string): Vec2[][] => stairsOf(home).filter((s) => s.above?.id === level).flatMap((s) => s.lies.holes);

/** Stairs on the plan: their outline, a line at each step, and an arrow the way up. */
export function stairMarks(l: StairLayout): { lines: Vec2[][]; arrow: Vec2[] } {
  const end = l.way[l.way.length - 1]!, before = l.way[l.way.length - 2]!, len = dist(end, before) || 1, d = mul(sub(end, before), 1 / len), n: Vec2 = [-d[1], d[0]], back = add(end, mul(d, -0.16));
  return { lines: l.treads.map((t) => [...t.poly, t.poly[0]!]), arrow: [...l.way, add(back, mul(n, 0.1)), end, add(back, mul(n, -0.1))] };
}

/** What a level's plan shows of stairs: its own, going up, and those that come up to it through its floor. */
export const stairsOn = (home: Home, level: string) => stairsOf(home).filter((s) => s.stair.level === level || s.above?.id === level).map((s) => ({ ...s, up: s.stair.level === level, marks: stairMarks(s.lies) }));

/** Stairs moved so that a side of them within `reach` of a wall lies against it, their turn kept. */
export function besideWalls(s: Stair, height: number, walls: Home['walls'], reach = 0.3): Vec2 {
  let at = s.at;
  const outline = layStairs(s, height).outline, half = [dist(outline[0]!, outline[1]!) / 2, dist(outline[1]!, outline[2]!) / 2];
  const axes: Vec2[] = [mul(sub(outline[1]!, outline[0]!), 1 / (half[0]! * 2)), mul(sub(outline[2]!, outline[1]!), 1 / (half[1]! * 2))];
  for (const [axis, h] of [[axes[0]!, half[0]!], [axes[1]!, half[1]!]] as const) {
    let best: { gap: number; to: Vec2 } | null = null;
    for (const w of walls) {
      const f = frameOf(w);
      if (f.len < 0.05 || Math.abs(Math.abs(axis[0] * f.n[0] + axis[1] * f.n[1]) - 1) > 1e-3) continue;
      const r = sub(at, w.a), s0 = r[0] * f.d[0] + r[1] * f.d[1], t = r[0] * f.n[0] + r[1] * f.n[1], other = axis === axes[0] ? half[1]! : half[0]!;
      if (s0 < -other || s0 > f.len + other) continue;
      const gap = Math.abs(t) - w.thickness / 2 - h;
      if (Math.abs(gap) > reach || (best && Math.abs(gap) >= Math.abs(best.gap))) continue;
      best = { gap, to: mul(f.n, -Math.sign(t || 1) * gap) };
    }
    if (best) at = add(at, best.to);
  }
  return at;
}

/** Whether a point is on the stairs. */
export const onStairs = (l: StairLayout, p: Vec2) => l.treads.some((t) => inside(p, t.poly)) || (!!l.pole && dist(p, l.pole) < 0.1);

/** A rail: a line at the height of the feet beside it, with this many posts under it. */
export interface Rail { from: [number, number, number]; to: [number, number, number]; posts: number }

/** Rails where someone could fall: beside the steps, and round the hole above, but not along a wall. Heights from the stairs' floor. */
export function railsOf(home: Home, s: Stair, l: StairLayout, above: Level | null): Rail[] {
  const wallsOn = (level: string) => home.walls.filter((w) => w.level === level), here = wallsOn(s.level), height = l.steps * l.rise;
  const walled = (p: Vec2, walls: Home['walls']) => walls.some((w) => nearOnSegment(p, w.a, w.b).d < w.thickness / 2 + 0.25);
  const rails: Rail[] = [], at = (p: Vec2, z: number): [number, number, number] => [p[0], p[1], z];
  const posts = (a: Vec2, b: Vec2) => Math.max(1, Math.round(dist(a, b) / 0.24));
  const inset = 0.04, half = s.width / 2 - inset;
  if (l.pole) {
    const steps = l.treads.map((t) => t.poly[2]!).map((p) => add(l.pole!, mul(sub(p, l.pole!), 1 - inset / dist(p, l.pole!))));
    steps.forEach((p, i) => { const q = steps[i + 1]; if (q) rails.push({ from: at(p, l.treads[i]!.z), to: at(q, l.treads[i + 1]!.z), posts: 1 }); });
  }
  l.flights.forEach((f, fi) => {
    const fr = frameOf({ a: f.from, b: f.to });
    for (const side of [-1, 1]) {
      const a = along(fr, s.step / 2, side * half), b = along(fr, fr.len - s.step / 2, side * half);
      // The two flights of a u share one rail between them.
      const out = along(fr, fr.len / 2, side * (s.width / 2 + GAP / 2)), shared = l.flights.slice(0, fi).some((o) => nearOnSegment(out, o.from, o.to).d < s.width / 2 + GAP);
      if (shared || walled(out, here)) continue;
      rails.push({ from: at(a, f.z[0]), to: at(b, f.z[1]), posts: Math.max(1, f.treads - 1) });
    }
  });
  const edges = (poly: readonly Vec2[]) => poly.map((a, i) => { const b = poly[(i + 1) % poly.length]!, d = mul(sub(b, a), 1 / (dist(a, b) || 1)); return { a, b, mid: mul(add(a, b), 0.5), out: [d[1], -d[0]] as Vec2, d }; });
  const beyond = (e: { mid: Vec2; out: Vec2 }) => add(e.mid, mul(e.out, 0.03));
  for (const t of l.treads.filter((x) => x.landing)) for (const e of edges(t.poly)) {
    if (l.treads.some((o) => o !== t && inside(beyond(e), o.poly)) || walled(e.mid, here) || l.flights.some((f) => nearOnSegment(f.from, e.a, e.b).d < 0.02 || nearOnSegment(f.to, e.a, e.b).d < 0.02)) continue;
    const a = add(add(e.a, mul(e.out, -inset)), mul(e.d, inset)), b = add(add(e.b, mul(e.out, -inset)), mul(e.d, -inset));
    rails.push({ from: at(a, t.z), to: at(b, t.z), posts: posts(a, b) });
  }
  if (above) {
    const walls = wallsOn(above.id), floors = roomsOf(home, above.id).map((r) => r.floor), arrives = mul(add(l.top[0], l.top[1]), 0.5);
    for (const hole of l.holes) for (const e of edges(hole)) {
      const p = beyond(e);
      const arrival = l.pole ? dist(e.mid, l.top[1]) < s.width * 0.6 : nearOnSegment(arrives, e.a, e.b).d < 0.02;
      if (arrival || l.holes.some((o) => o !== hole && inside(p, o)) || walled(e.mid, walls) || !floors.some((x) => inside(p, x))) continue;
      const a = add(e.a, mul(e.out, inset)), b = add(e.b, mul(e.out, inset));
      rails.push({ from: at(a, height), to: at(b, height), posts: posts(a, b) });
    }
  }
  return rails;
}
