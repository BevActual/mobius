/**
 * The roof over a home, laid out from its outer walls: which parts of the home need one, its slopes (every side rising
 * at the same pitch until it meets another), and the walls that fill its ends. Metres, plan coordinates, z up.
 */
import type { Home, Level, Roof, Vec2 } from './rooms-format';
import { add, clipped, cross, dist, dot, earClip, inside, mul, nearOnSegment, offsetInward, roomsOf, signedArea, sub } from './rooms-walls';

const NEAR = 1e-5;
/** A lean-to beside a taller part of the home is no steeper than this, so it stays under the windows above it. */
const LEAN_TO = 15;
/** How thick the roof is, straight up. */
export const ROOF_THICK = 0.16;

/** A part of the home with nothing on top: the outline of its outer walls, and the height they reach. */
export interface Top { level: Level; z: number; outline: Vec2[]; /** How thick the wall is where a side stands against a taller part; 0 where it does not. */ against: number[] }

/** An anticlockwise outline without its needless corners. */
function plain(poly: readonly Vec2[]): Vec2[] {
  const out = poly.filter((p, i) => dist(p, poly[(i + 1) % poly.length]!) > 1e-4);
  return out.filter((p, i) => {
    const a = out[(i - 1 + out.length) % out.length]!, b = out[(i + 1) % out.length]!, u = sub(p, a), v = sub(b, p);
    return Math.abs(cross(u, v)) > 1e-4 * dist(p, a) * dist(b, p) || dot(u, v) < 0;
  });
}

/** The outlines round rooms that touch, on their walls' outer faces. */
function outlinesOf(home: Home, level: string, rooms: readonly { outline: Vec2[] }[]): { outline: Vec2[]; thick: number[] }[] {
  const key = (p: Vec2) => `${Math.round(p[0] * 1000)},${Math.round(p[1] * 1000)}`;
  const sides = new Map<string, { a: Vec2; b: Vec2 }>();
  for (const r of rooms) r.outline.forEach((a, i) => { const b = r.outline[(i + 1) % r.outline.length]!; sides.set(`${key(a)} ${key(b)}`, { a, b }); });
  // A side two rooms share is inside the home.
  const outer = [...sides.values()].filter((s) => !sides.has(`${key(s.b)} ${key(s.a)}`));
  const walls = home.walls.filter((w) => w.level === level);
  const loops: { outline: Vec2[]; thick: number[] }[] = [];
  while (outer.length) {
    const loop = [outer.shift()!];
    for (;;) {
      const at = loop[loop.length - 1]!, next = outer.findIndex((s) => key(s.a) === key(at.b));
      if (key(at.b) === key(loop[0]!.a) || next < 0) break;
      loop.push(outer.splice(next, 1)[0]!);
    }
    const line = plain(loop.map((s) => s.a));
    if (line.length < 3 || signedArea(line) <= 0) continue;
    const thick = line.map((a, i) => {
      const b = line[(i + 1) % line.length]!, mid = mul(add(a, b), 0.5);
      return Math.max(0, ...walls.filter((w) => nearOnSegment(mid, w.a, w.b).d < 0.01 || (nearOnSegment(w.a, a, b).d < 0.01 && nearOnSegment(w.b, a, b).d < 0.01)).map((w) => w.thickness));
    });
    loops.push({ outline: offsetInward(line, thick.map((t) => -t / 2)), thick });
  }
  return loops.filter((l) => !loops.some((o) => o !== l && signedArea(o.outline) > signedArea(l.outline) && inside(l.outline[0]!, o.outline)));
}

/** The parts of a home a roof goes over: each level where no higher one stands on it. */
export function topsOf(home: Home): Top[] {
  const levels = [...home.levels].sort((a, b) => b.z - a.z), above: Vec2[][] = [], tops: Top[] = [];
  for (const level of levels) {
    const rooms = roomsOf(home, level.id);
    const open = rooms.filter((r) => !above.some((o) => inside(r.at, o)));
    for (const { outline, thick } of outlinesOf(home, level.id, open)) {
      const against = outline.map((a, i) => {
        const b = outline[(i + 1) % outline.length]!, len = dist(a, b), d = mul(sub(b, a), 1 / len), out: Vec2 = [d[1] * 0.05, -d[0] * 0.05];
        return above.some((o) => inside(add(mul(add(a, b), 0.5), out), o)) ? thick[i]! : 0;
      });
      tops.push({ level, z: level.z + level.height, outline, against });
    }
    above.push(...outlinesOf(home, level.id, rooms).map((o) => o.outline));
  }
  return tops;
}

// ---- Slopes ----

/** One slope from above: its outline, anticlockwise, from the low side it rises from. */
export interface Slope { poly: Vec2[]; /** The way it rises. */ up: Vec2 }

interface Corner { side: number; p: Vec2 }

/**
 * The slopes of a hip roof over an outline: every side moves in at the same pace, and where sides meet is a hip, a
 * valley or a ridge (the outline's straight skeleton). `null` for an outline it cannot follow to the end.
 */
export function hipSlopes(outline: readonly Vec2[]): Slope[] | null {
  const n = outline.length;
  const dirs = outline.map((a, i) => { const b = outline[(i + 1) % n]!; return mul(sub(b, a), 1 / (dist(a, b) || 1)); });
  const ups = dirs.map((d): Vec2 => [-d[1], d[0]]);
  /** Where the corners at each side's ends went, as points on the plan. */
  const met: Vec2[][] = outline.map(() => []);
  const mark = (side: number, p: Vec2) => { if (!met[side]!.some((q) => dist(p, q) < NEAR * 10)) met[side]!.push(p); };

  /** Takes out sides that have closed up, folded back on themselves or run into another; what is left moves on. */
  const settle = (corners: Corner[]): Corner[][] => {
    let loop = corners;
    for (let guard = 0; guard < 4 * n + 8; guard++) {
      if (loop.length < 3) { for (const c of loop) for (const o of loop) mark(c.side, o.p); return []; }
      const m = loop.length, at = (i: number) => loop[(i + m) % m]!;
      const closed = loop.findIndex((c, i) => dist(c.p, at(i + 1).p) < NEAR);
      if (closed >= 0) { for (const s of [at(closed - 1), at(closed), at(closed + 1)]) mark(s.side, at(closed).p); loop = loop.filter((_, i) => i !== closed); continue; }
      // Two sides lying on each other from a shared corner are a ridge as far as the shorter goes.
      const fold = loop.findIndex((c, i) => dot(dirs[c.side]!, dirs[at(i - 1).side]!) < -1 + 1e-9);
      if (fold >= 0) {
        const tip = at(fold).p, before = at(fold - 1), back = before.p, on = at(fold + 1).p;
        const shorter = dist(tip, back) <= dist(tip, on) ? back : on;
        for (const p of [tip, shorter]) { mark(before.side, p); mark(at(fold).side, p); }
        if (shorter === back) { // The side before is used up: this one now starts where that one did.
          mark(at(fold - 2).side, back);
          const kept = loop.map((c, i) => (i === fold ? { side: c.side, p: back } : c));
          loop = kept.filter((c) => c !== before);
        } else { mark(at(fold + 1).side, on); const gone = at(fold); loop = loop.filter((c) => c !== gone); }
        continue;
      }
      for (let i = 0; i < m; i++) for (let j = 0; j < m; j++) {
        if (j === i || j === (i - 1 + m) % m || nearOnSegment(loop[i]!.p, loop[j]!.p, at(j + 1).p).d > NEAR) continue;
        // A corner has run into side j: the roof goes on as two.
        const p = loop[i]!.p, hit = loop[j]!;
        for (const s of [at(i - 1), loop[i]!, hit]) mark(s.side, p);
        const walk = (from: number, to: number) => { const out: Corner[] = []; for (let k = from; k % m !== to; k++) out.push(at(k)); return out; };
        return [...settle([...walk(i, j), hit]), ...settle([{ side: hit.side, p }, ...walk(j + 1, i)])];
      }
      return [loop];
    }
    return [];
  };

  let loops = settle(outline.map((p, side) => ({ side, p })));
  for (let guard = 0; loops.length; guard++) {
    if (guard > 8 * n + 16) return null;
    const next: Corner[][] = [];
    for (const loop of loops) {
      const m = loop.length;
      const way = loop.map((c, i) => { const a = ups[loop[(i - 1 + m) % m]!.side]!, b = ups[c.side]!; return mul(add(a, b), 1 / (1 + dot(a, b))); });
      let step = Infinity;
      for (let i = 0; i < m; i++) {
        const j = (i + 1) % m, d = dirs[loop[i]!.side]!;
        const closing = dot(sub(way[i]!, way[j]!), d);
        if (closing > 1e-9) step = Math.min(step, dist(loop[i]!.p, loop[j]!.p) / closing);
        // An inner corner can run into a side across from it.
        const before = dirs[loop[(i - 1 + m) % m]!.side]!;
        if (cross(before, d) > -1e-9) continue;
        for (let k = 0; k < m; k++) {
          if (k === i || k === (i - 1 + m) % m) continue;
          const side = loop[k]!.side, off = dot(sub(loop[i]!.p, loop[k]!.p), ups[side]!), pace = dot(way[i]!, ups[side]!) - 1;
          if (off < NEAR || pace > -1e-9) continue;
          const t = -off / pace;
          if (t >= step) continue;
          const at = add(loop[i]!.p, mul(way[i]!, t)), e = (k + 1) % m;
          if (nearOnSegment(at, add(loop[k]!.p, mul(way[k]!, t)), add(loop[e]!.p, mul(way[e]!, t))).d < NEAR) step = t;
        }
      }
      if (!Number.isFinite(step)) return null;
      next.push(...settle(loop.map((c, i) => ({ side: c.side, p: add(c.p, mul(way[i]!, step)) }))));
    }
    loops = next;
  }

  const slopes = outline.map((a, i): Slope => {
    const b = outline[(i + 1) % n]!, d = dirs[i]!, up = ups[i]!, len = dist(a, b);
    // Seen from its side, a slope never folds back: its far edge runs from the end of the side to its start.
    const far = met[i]!.map((p) => ({ p, s: dot(sub(p, a), d), t: dot(sub(p, a), up) })).filter((q) => q.t > NEAR);
    far.sort((x, y) => (Math.abs(x.s - y.s) > NEAR * 10 ? y.s - x.s : x.s > len / 2 ? x.t - y.t : y.t - x.t));
    return { poly: plain([a, b, ...far.map((q) => q.p)]), up };
  });
  const whole = signedArea(outline), covered = slopes.reduce((sum, s) => sum + signedArea(s.poly), 0);
  return Math.abs(whole - covered) < 0.005 * whole ? slopes : null;
}

/** The same roof with its ends straightened up: a triangle between two slopes that face each other becomes a gable. */
export function gableSlopes(outline: readonly Vec2[], hips: readonly Slope[]): { slopes: Slope[]; ends: { side: number; top: Vec2 }[] } {
  const n = outline.length, slopes = hips.map((s) => ({ ...s, poly: s.poly.slice() })), ends: { side: number; top: Vec2 }[] = [];
  // Narrow ends first, so the ridge runs the long way.
  const byLength = outline.map((_, i) => i).sort((i, j) => dist(outline[i]!, outline[(i + 1) % n]!) - dist(outline[j]!, outline[(j + 1) % n]!));
  for (const i of byLength) {
    const before = (i - 1 + n) % n, after = (i + 1) % n, face = hips[i]!.poly;
    if (face.length !== 3 || dot(hips[before]!.up, hips[after]!.up) > -1 + 1e-6 || ends.some((e) => e.side === before || e.side === after)) continue;
    const a = outline[i]!, b = outline[after]!, tip = face.find((p) => dist(p, a) > NEAR && dist(p, b) > NEAR)!;
    const d = mul(sub(b, a), 1 / dist(a, b)), top = add(a, mul(d, dot(sub(tip, a), d)));
    // The slopes on both sides run on to the end.
    const reach = (side: number, corner: Vec2, last: boolean) => {
      const poly = slopes[side]!.poly, at = poly.findIndex((p) => dist(p, corner) < NEAR);
      poly.splice(last ? at + 1 : at, 0, top);
      slopes[side]!.poly = plain(poly);
    };
    reach(before, a, true);
    reach(after, b, false);
    slopes[i]!.poly = [];
    ends.push({ side: i, top });
  }
  return { slopes: slopes.filter((s) => s.poly.length), ends };
}

/** A roof over one part: slopes with the height of their low side, and the ends to wall up. */
export interface RoofPart {
  slopes: (Slope & { /** Height at a point is `z` + (how far up the slope it is from `from`) × `rise`. */ from: Vec2; z: number })[];
  rise: number;
  /** The outline of the eaves. */
  eaves: Vec2[];
  /** Pieces of wall that close the roof's ends: corners on the outer face, anticlockwise seen from outside. */
  ends: [number, number, number][][];
}

const heightAt = (s: RoofPart['slopes'][number], rise: number, p: Vec2) => s.z + dot(sub(p, s.from), s.up) * rise;

export function roofOver(top: Top, roof: Roof): RoofPart {
  const { outline, against, z } = top, leaning = against.some(Boolean) && roof.kind !== 'flat';
  const kind = leaning ? 'shed' : roof.kind;
  const rise = kind === 'flat' ? 0 : Math.tan((Math.min(roof.pitch, leaning ? LEAN_TO : 90) * Math.PI) / 180);
  const eaves = offsetInward(outline, against.map((t) => t || -roof.overhang));
  const flat = (): RoofPart => ({ slopes: [{ poly: eaves, up: [0, 1], from: eaves[0]!, z }], rise: 0, eaves, ends: [] });
  if (kind === 'flat') return flat();
  if (kind === 'shed') {
    let up: Vec2 = ([[0, 1], [-1, 0], [0, -1], [1, 0]] as Vec2[])[roof.turn ?? 0]!;
    if (leaning) {
      // It rises towards the longest side that stands against the home.
      const sides = outline.map((a, i) => ({ a, b: outline[(i + 1) % outline.length]!, on: against[i] })).filter((s) => s.on).sort((x, y) => dist(y.a, y.b) - dist(x.a, x.b));
      const { a, b } = sides[0]!;
      up = mul([b[1] - a[1], a[0] - b[0]], 1 / dist(a, b));
    }
    const low = outline.reduce((l, p) => (dot(p, up) < dot(l, up) ? p : l));
    const slope = { poly: eaves, up, from: low, z };
    const ends = outline.flatMap((a, i): RoofPart['ends'] => {
      if (against[i]) return [];
      const b = outline[(i + 1) % outline.length]!, za = heightAt(slope, rise, a), zb = heightAt(slope, rise, b);
      const face: [number, number, number][] = [[a[0], a[1], z], [b[0], b[1], z], ...(zb > z + 1e-6 ? [[b[0], b[1], zb] as [number, number, number]] : []), ...(za > z + 1e-6 ? [[a[0], a[1], za] as [number, number, number]] : [])];
      return face.length > 2 ? [face] : [];
    });
    return { slopes: [slope], rise, eaves, ends };
  }
  const hips = hipSlopes(eaves);
  if (!hips) return flat();
  const made = kind === 'gable' ? gableSlopes(eaves, hips) : { slopes: hips, ends: [] };
  // Every side's low edge hangs below the wall's top by what the overhang falls.
  const sideOf = (s: Slope) => eaves.findIndex((p, i) => { const q = eaves[(i + 1) % eaves.length]!; return dot(s.up, sub(q, p)) ** 2 < 1e-12 && s.poly.some((x) => dist(x, p) < NEAR) && s.poly.some((x) => dist(x, q) < NEAR) && dot(s.up, [-(q[1] - p[1]), q[0] - p[0]]) > 0; });
  const slopes = made.slopes.map((s) => { const i = sideOf(s); return { ...s, from: eaves[Math.max(0, i)]!, z: z - roof.overhang * rise }; });
  const ends = made.ends.map(({ side, top: tip }): RoofPart['ends'][number] => {
    const a = outline[side]!, b = outline[(side + 1) % outline.length]!, d = mul(sub(b, a), 1 / dist(a, b)), p = add(a, mul(d, dot(sub(tip, a), d)));
    const next = eaves[(side + 1) % eaves.length]!, after = hips[(side + 1) % eaves.length]!;
    return [[a[0], a[1], z], [b[0], b[1], z], [p[0], p[1], z + (dot(sub(p, next), after.up) - roof.overhang) * rise]];
  });
  return { slopes, rise, eaves, ends };
}

/** The edge of the roof over a level, as the plan shows it: dashed, past the walls. */
export const eavesOn = (home: Home, level: string): Vec2[][] => {
  const { roof } = home;
  return roof ? topsOf(home).filter((t) => t.level.id === level).map((t) => roofOver(t, roof).eaves) : [];
};

// ---- As it is built ----

/** Triangles, three corners of three numbers each. */
export interface Faces { corners: number[] }
const fan = (to: Faces, pts: readonly (readonly [number, number, number])[]) => { for (let i = 1; i + 1 < pts.length; i++) to.corners.push(...pts[0]!, ...pts[i]!, ...pts[i + 1]!); };

/** A course of tiles is this deep, up the slope, and its lower edge stands this proud of the one below. */
const COURSE = 0.34, LIP = 0.035;

/** The roof's tiles in courses, its white edges and underside, and the walls at its ends. */
export function roofFaces(part: RoofPart): { tiles: Faces; edges: Faces; walls: Faces } {
  const tiles: Faces = { corners: [] }, edges: Faces = { corners: [] }, walls: Faces = { corners: [] };
  const { rise, eaves } = part, tiled = rise > 0;
  const course = COURSE / Math.hypot(1, rise), thick = ROOF_THICK;
  const onEdge = (a: Vec2, b: Vec2) => eaves.some((p, i) => { const q = eaves[(i + 1) % eaves.length]!; return nearOnSegment(a, p, q).d < 1e-3 && nearOnSegment(b, p, q).d < 1e-3; });
  for (const s of part.slopes) {
    const low = Math.min(...s.poly.map((p) => dot(sub(p, s.from), s.up)));
    const far = (p: Vec2) => dot(sub(p, s.from), s.up) - low;
    const under = (p: Vec2): [number, number, number] => [p[0], p[1], heightAt(s, rise, p)];
    const tris = earClip(s.poly);
    for (let k = 0; k < tris.length; k += 3) {
      const tri = [s.poly[tris[k]!]!, s.poly[tris[k + 1]!]!, s.poly[tris[k + 2]!]!];
      fan(edges, [tri[0]!, tri[2]!, tri[1]!].map(under));
      const top = Math.max(...tri.map(far));
      for (let c = tiled ? Math.floor(Math.min(...tri.map(far)) / course) : 0; c === 0 || c * course < top - 1e-6; c++) {
        const t0 = c * course, t1 = tiled ? t0 + course : Infinity;
        const row = tiled ? clipped(clipped(tri, (p) => far(p) - t0), (p) => t1 - far(p)) : tri;
        if (row.length >= 3) {
          const over = (p: Vec2): [number, number, number] => { const u = under(p); return [u[0], u[1], u[2] + thick + (tiled ? LIP * (1 - Math.min(1, Math.max(0, (far(p) - t0) / course))) : 0)]; };
          fan(tiles, row.map(over));
          row.forEach((a, i) => {
            const b = row[(i + 1) % row.length]!;
            if (dist(a, b) < 1e-6) return;
            const oa = over(a), ob = over(b);
            if (onEdge(a, b)) { fan(edges, [under(a), under(b), [ob[0], ob[1], ob[2] - 0.03], [oa[0], oa[1], oa[2] - 0.03]]); fan(tiles, [[oa[0], oa[1], oa[2] - 0.03], [ob[0], ob[1], ob[2] - 0.03], ob, oa]); }
            else if (tiled && c > 0 && Math.abs(far(a) - t0) < 1e-6 && Math.abs(far(b) - t0) < 1e-6) fan(tiles, [[oa[0], oa[1], oa[2] - LIP], [ob[0], ob[1], ob[2] - LIP], ob, oa]);
          });
        }
        if (!tiled) break;
      }
    }
  }
  for (const face of part.ends) {
    // As thick as a light wall, in from the outer face.
    const [a, b] = [face[0]!, face[1]!], len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, inTo: Vec2 = [(-(b[1] - a[1]) / len) * 0.15, ((b[0] - a[0]) / len) * 0.15];
    const back = face.map((p): [number, number, number] => [p[0] + inTo[0], p[1] + inTo[1], p[2]]);
    fan(walls, face);
    fan(walls, [...back].reverse());
  }
  return { tiles, edges, walls };
}
