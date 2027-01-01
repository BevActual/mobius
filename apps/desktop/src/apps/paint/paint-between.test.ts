import { describe, expect, it } from 'vitest';
import { along, betweenCels, cheapest, countFor, marksAt, midFrom, midThrough, middleOf, motionBetween, onPath } from './paint-between';
import { moved, readMarks, simplify, traceOf, writeMarks, type LineMark, type Mark, type XY } from './paint-marks';
import { brushById } from './paint-doc';

const { id: _i, name: _n, ...brush } = brushById('round');
const line = (points: XY[], more: Partial<LineMark> = {}): LineMark => ({ kind: 'line', brush, color: '#202020', alpha: 1, erase: false, points: points.map(([x, y]) => [x, y, 6, 1] as const), ...more });
const curve = (x: number, y: number, rx: number, ry: number, from: number, to: number): XY[] => Array.from({ length: 24 }, (_, i) => { const a = from + ((to - from) * i) / 23; return [x + rx * Math.cos(a), y + ry * Math.sin(a)] as const; });
/** A figure: head, back, two legs, an arm, an eye. */
const figure = (): Mark[] => [
  line(curve(100, 40, 24, 28, -1.4, 4.9)),
  line([[100, 68], [96, 110], [102, 150]]),
  line([[102, 150], [80, 190], [70, 230]]),
  line([[102, 150], [124, 186], [140, 226]]),
  line([[98, 90], [130, 104], [150, 84]]),
  line([[108, 34], [111, 36], [108, 38]], { color: '#c03020' }),
];
const turned = (marks: readonly Mark[], angle: number, by: XY, scale = 1) => marks.map((m) => moved(m, ([x, y]) => {
  const dx = x - 100, dy = y - 130;
  return [100 + by[0] + scale * (dx * Math.cos(angle) - dy * Math.sin(angle)), 130 + by[1] + scale * (dx * Math.sin(angle) + dy * Math.cos(angle))];
}, scale));
const ends = (m: Mark) => (m.kind === 'line' ? [m.points[0]!, m.points[m.points.length - 1]!] : []);
const near = (a: readonly number[], b: readonly number[], off = 1.5) => { expect(Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!), `${a.slice(0, 2)} and ${b.slice(0, 2)}`).toBeLessThan(off); };

describe('in-between drawings', () => {
  it('pairs the lines however they were drawn: in another order, the other way, turned and larger', () => {
    const from = figure(), same = turned(from, 0.7, [200, -40], 1.3);
    const to = [3, 0, 5, 1, 4, 2].map((i) => { const m = same[i]!; return i % 2 && m.kind === 'line' ? { ...m, points: [...m.points].reverse() } : m; });
    const m = motionBetween(from, to)!;
    expect(m.alone).toBe(0);
    expect(m.pairs.map((p) => [p.i, [3, 0, 5, 1, 4, 2][p.j]]).every(([a, b]) => a === b)).toBe(true);
    expect(m.whole.angle).toBeCloseTo(0.7, 1);
    expect(m.whole.scale).toBeCloseTo(1.3, 1);
    // Halfway it has turned halfway, and kept its size: a turn drawn point to point would shrink it.
    const half = marksAt(m, null, 0.5), want = turned(from, 0.35, [100, -20], Math.sqrt(1.3));
    const at = middleOf(half)!, wanted = middleOf(want)!;
    for (const [i, h] of half.entries()) {
      const w = want[m.pairs.find((p) => p.j === i)!.i]!, [a, b] = ends(h), [c, d] = ends(w);
      const own = (p: readonly number[], o: XY) => [p[0]! - o[0], p[1]! - o[1]];
      const straight = Math.hypot(own(a!, at)[0]! - own(c!, wanted)[0]!, own(a!, at)[1]! - own(c!, wanted)[1]!) < 6;
      near(own(a!, at), own(straight ? c! : d!, wanted), 6);
      near(own(b!, at), own(straight ? d! : c!, wanted), 6);
    }
  });

  it('is the first drawing at the start and the second at the end, and lines that meet go on meeting', () => {
    const from = figure(), to = turned(from, -0.4, [120, 30]);
    // One leg kicks out.
    to[3] = line([ends(to[1]!)[1]!, [270, 170], [330, 160]].map((p) => [p[0]!, p[1]!] as const));
    const m = motionBetween(from, to)!;
    marksAt(m, null, 0).forEach((x, i) => ends(x).forEach((e, k) => near(e, ends(from[i]!)[k]!)));
    marksAt(m, null, 1).forEach((x, i) => ends(x).forEach((e, k) => near(e, ends(to[i]!)[k]!)));
    for (const u of [0.2, 0.5, 0.8]) {
      const now = marksAt(m, null, u), hip = ends(now[1]!)[1]!;
      near(ends(now[2]!)[0]!, hip, 0.01);
      near(ends(now[3]!)[0]!, hip, 0.01);
    }
  });

  it('a line only one drawing has goes along with it until halfway, or from there', () => {
    const from = figure(), to = turned(from, 0, [200, 0]).filter((_, i) => i !== 4);
    const m = motionBetween(from, to)!;
    expect(m.alone).toBe(1);
    const early = marksAt(m, null, 0.4);
    expect(early.length).toBe(6);
    near(ends(early[4]!)[0]!, [98 + 80, 90], 3);
    expect(marksAt(m, null, 0.6).length).toBe(5);
    expect(motionBetween(from, [])).toBe(null);
  });

  it('goes along a path: carried on from the drawings round it, and bent through where a dot is put', () => {
    const m = motionBetween(figure(), turned(figure(), 0, [200, 0]))!;
    const [a, b] = [onPath(m, null, 0), onPath(m, null, 1)];
    expect(midFrom(m, null, null)).toBe(null);
    // Coming up to it and going down after: over the top between.
    expect(midFrom(m, [a[0] - 200, a[1] + 100], [b[0] + 200, b[1] + 100])![1]).toBeLessThan(a[1]);
    const mid = midThrough(m, 0.25, [180, 20]);
    near(onPath(m, mid, 0.25), [180, 20], 0.01);
    near(onPath(m, mid, 0), a, 0.01);
    near(onPath(m, mid, 1), b, 0.01);
    expect([1, 2, 3].map((i) => along(i, 3, 'even'))).toEqual([0.25, 0.5, 0.75]);
    expect(along(1, 3, 'in')).toBeLessThan(0.1);
    expect(along(3, 3, 'out')).toBeGreaterThan(0.9);
  });

  it('fits them in the frames there are, and makes room when there are none', () => {
    expect(countFor({ at: 1, hold: 2 }, { at: 13 }, 2)).toBe(5);
    expect(betweenCels({ at: 1, hold: 2 }, { at: 13 }, 5, 2)).toEqual({ first: 2, push: 0, cels: [3, 5, 7, 9, 11].map((at) => ({ at, hold: 2 })) });
    // Held until the next: the rest of its hold is theirs.
    expect(betweenCels({ at: 1, hold: 8 }, { at: 9 }, 2, 2)).toEqual({ first: 2, push: 0, cels: [{ at: 3, hold: 3 }, { at: 6, hold: 3 }] });
    expect(countFor({ at: 1, hold: 2 }, { at: 3 }, 2)).toBe(1);
    expect(betweenCels({ at: 1, hold: 2 }, { at: 3 }, 2, 2)).toEqual({ first: 2, push: 4, cels: [{ at: 3, hold: 2 }, { at: 5, hold: 2 }] });
  });

  it('finds the cheapest pairing', () => {
    const cost = [[4, 1, 3, 9], [2, 0, 5, 9], [3, 2, 2, 9]];
    expect([...cheapest((i, j) => cost[i]![j]!, 3, 4)]).toEqual([1, 0, 2]);
  });
});

describe('what a drawing is made of', () => {
  it('is written and read back; nonsense is no marks', () => {
    const fill: Mark = { kind: 'fill', color: '#e8743b', alpha: 0.5, at: [10, 12], tolerance: 32, gap: 2, shape: [[0, 0], [20, 0], [20, 20]], area: 200 };
    const all = [...figure(), fill];
    const text = writeMarks(all);
    expect(JSON.parse(text).b.length).toBe(1);
    const back = readMarks(text)!;
    expect(back.at(-1)).toEqual(fill);
    expect(back[1]).toEqual(all[1]);
    for (const bad of ['', '{', '{"v":2}', '{"v":1,"b":[],"m":[{"b":0,"c":"#000000","a":1,"p":[1,2,3,4]}]}', '{"v":1,"b":[],"m":[{"f":[1],"c":"#000000","a":1,"p":[]}]}']) expect(readMarks(bad)).toBe(null);
  });
  it('keeps only the points that matter', () => {
    expect(simplify([[0, 0, 5, 1], [5, 0.1, 5, 1], [10, 0, 5, 1], [10, 10, 5, 1]], 0.25)).toEqual([[0, 0, 5, 1], [10, 0, 5, 1], [10, 10, 5, 1]]);
    // A line that swells in the middle keeps where it is widest.
    expect(simplify([[0, 0, 2, 1], [5, 0, 9, 1], [10, 0, 2, 1]], 0.25).length).toBe(3);
  });
  it('traces round a filled area', () => {
    const w = 8, mask = new Uint8Array(64);
    for (let y = 2; y < 6; y++) for (let x = 1; x < 7; x++) mask[y * w + x] = 1;
    const out = simplify(traceOf(mask, w, 8), 0.5);
    for (const c of [[1, 2], [6, 2], [6, 5], [1, 5]]) expect(out.some((p) => p[0] === c[0] && p[1] === c[1])).toBe(true);
    expect(traceOf(new Uint8Array(64), w, 8)).toEqual([]);
    expect(traceOf(new Uint8Array(64).fill(1, 9, 10), w, 8)).toEqual([[1, 1]]);
  });
});
