import { describe, expect, it } from 'vitest';
import { ROOF, parseHome, writeHome, type Home, type Roof, type Vec2, type Wall } from './rooms-format';
import { gableSlopes, hipSlopes, roofFaces, roofOver, topsOf } from './rooms-roofs';
import { clipped, signedArea, without } from './rooms-walls';

const box = (w: number, d: number, level = 'l1', x = 0, y = 0): Wall[] => ([[[x, y], [x + w, y]], [[x + w, y], [x + w, y + d]], [[x + w, y + d], [x, y + d]], [[x, y + d], [x, y]]] as [Vec2, Vec2][]).map(([a, b], i) => ({ id: `${level}w${i}${x}${y}`, level, a, b, thickness: 0.2 }));
const home = (walls: Wall[], levels = 1): Home => ({ version: 1, levels: Array.from({ length: levels }, (_, i) => ({ id: `l${i + 1}`, name: `Level ${i + 1}`, z: i * 3, height: 2.7 })), walls, openings: [], rooms: [], furniture: [], stairs: [] });
const area = (polys: { poly: Vec2[] }[]) => polys.reduce((s, p) => s + signedArea(p.poly), 0);
const L: Vec2[] = [[0, 0], [10, 0], [10, 4], [5, 4], [5, 9], [0, 9]];
const T: Vec2[] = [[0, 0], [12, 0], [12, 4], [8, 4], [8, 9], [4, 9], [4, 4], [0, 4]];

describe('a hip roof', () => {
  it('over a rectangle is two long slopes and two ends', () => {
    const s = hipSlopes([[0, 0], [8, 0], [8, 4], [0, 4]])!;
    expect(s.map((x) => x.poly.length)).toEqual([4, 3, 4, 3]);
    expect(s[0]!.poly).toEqual([[0, 0], [8, 0], [6, 2], [2, 2]]);
    expect(area(s)).toBeCloseTo(32);
  });
  it.each<[string, Vec2[]]>([
    ['a square', [[0, 0], [6, 0], [6, 6], [0, 6]]],
    ['an L', L],
    ['an L with arms as wide as each other', [[0, 0], [9, 0], [9, 4], [4, 4], [4, 9], [0, 9]]],
    ['a T', T],
    ['a cross', [[3, 0], [6, 0], [6, 3], [9, 3], [9, 6], [6, 6], [6, 9], [3, 9], [3, 6], [0, 6], [0, 3], [3, 3]]],
    ['a U', [[0, 0], [12, 0], [12, 8], [8, 8], [8, 3], [4, 3], [4, 8], [0, 8]]],
    ['a step', [[0, 0], [8, 0], [8, 5], [6, 5], [6, 7], [0, 7]]],
    ['a bay with slanting sides', [[0, 0], [4, 0], [5, -1], [7, -1], [8, 0], [12, 0], [12, 7], [0, 7]]],
    ['a triangle', [[0, 0], [6, 0], [0, 5]]],
  ])('covers %s once, with no gaps', (_, outline) => {
    const s = hipSlopes(outline)!;
    expect(s).not.toBeNull();
    expect(area(s)).toBeCloseTo(Math.abs(signedArea(outline)), 3);
    expect(s.every((x) => signedArea(x.poly) > 0)).toBe(true);
  });
  it('turned on the page is the same roof', () => {
    const turn = (p: Vec2): Vec2 => [p[0] * Math.cos(0.4) - p[1] * Math.sin(0.4), p[0] * Math.sin(0.4) + p[1] * Math.cos(0.4)];
    const flat = hipSlopes(T)!, turned = hipSlopes(T.map(turn))!;
    turned.forEach((s, i) => expect(signedArea(s.poly)).toBeCloseTo(signedArea(flat[i]!.poly), 5));
  });
});

describe('a gable roof', () => {
  it('has a ridge along the long way and an end at each short side', () => {
    const o: Vec2[] = [[0, 0], [8, 0], [8, 4], [0, 4]], g = gableSlopes(o, hipSlopes(o)!);
    expect(g.ends.map((e) => e.top)).toEqual([[8, 2], [0, 2]]);
    expect(g.slopes.map((s) => s.poly)).toEqual([[[0, 2], [0, 0], [8, 0], [8, 2]], [[8, 2], [8, 4], [0, 4], [0, 2]]]);
  });
  it('gives each wing of an L or a T its own end, and still covers it once', () => {
    for (const [o, ends] of [[L, 2], [T, 3]] as const) {
      const g = gableSlopes(o, hipSlopes(o)!);
      expect(g.ends).toHaveLength(ends);
      expect(area(g.slopes)).toBeCloseTo(signedArea(o), 3);
    }
    const square: Vec2[] = [[0, 0], [6, 0], [6, 6], [0, 6]], g = gableSlopes(square, hipSlopes(square)!);
    expect(g.ends).toHaveLength(2);
    expect(area(g.slopes)).toBeCloseTo(36);
  });
});

describe('a roof over a home', () => {
  const over = (h: Home, roof: Partial<Roof> = {}) => topsOf(h).map((t) => ({ t, part: roofOver(t, { ...ROOF, ...roof }) }));
  it('stands on the outer faces of the walls, its ridge as high as the pitch takes it', () => {
    const [{ t, part }] = over(home([...box(8, 4), { id: 'mid', level: 'l1', a: [5, 0], b: [5, 4], thickness: 0.1 }]), { pitch: 45, overhang: 0.5 }) as [ReturnType<typeof over>[number]];
    expect(t.outline).toHaveLength(4);
    expect(signedArea(t.outline)).toBeCloseTo(8.2 * 4.2);
    expect(signedArea(part.eaves)).toBeCloseTo(9.2 * 5.2);
    expect(part.ends).toHaveLength(2);
    // Half of 4.2 m at 45°, over walls 2.7 m high.
    expect(Math.max(...part.ends.flat().map((p) => p[2]))).toBeCloseTo(2.7 + 2.1);
    const f = roofFaces(part);
    const zs = f.edges.corners.filter((_, i) => i % 3 === 2);
    expect(Math.min(...zs)).toBeCloseTo(2.7 - 0.5);
    expect(f.tiles.corners.every(Number.isFinite)).toBe(true);
    expect(f.tiles.corners.length % 9).toBe(0);
  });
  it('covers the top level, and leans a lower one that nothing stands on against it', () => {
    const got = over(home([...box(6, 6), ...box(3, 6, 'l1', 6), ...box(6, 6, 'l2')], 2), { kind: 'hip', pitch: 40 });
    expect(got.map((g) => g.t.level.id)).toEqual(['l2', 'l1']);
    expect(got[0]!.t.against.some(Boolean)).toBe(false);
    expect(got[1]!.t.against.filter(Boolean)).toHaveLength(1);
    const lean = got[1]!.part;
    expect(lean.slopes).toHaveLength(1);
    expect(lean.slopes[0]!.up[0]).toBeCloseTo(-1);
    expect(lean.rise).toBeCloseTo(Math.tan(Math.PI / 12));
    // It stops at the face of the home's wall.
    expect(Math.min(...lean.eaves.map((p) => p[0]))).toBeCloseTo(6 + 0.1, 5);
  });
  it('is flat or one slope when asked, turned to the side it falls to', () => {
    const h = home(box(8, 4));
    expect(over(h, { kind: 'flat' })[0]!.part).toMatchObject({ rise: 0, ends: [] });
    const shed = over(h, { kind: 'shed', turn: 1, pitch: 20 })[0]!.part;
    expect(shed.slopes[0]!.up).toEqual([-1, 0]);
    expect(shed.ends).toHaveLength(3);
  });
  it('has none over walls that close round nothing', () => { expect(topsOf(home([box(4, 4)[0]!]))).toEqual([]); });
});

it('a roof is kept in the file, and read back however little of it is there', () => {
  const h = home(box(6, 4));
  expect(writeHome(h)).not.toContain('roof');
  h.roof = { ...ROOF, kind: 'shed', turn: 2 };
  expect(parseHome(writeHome(h))).toEqual({ home: h });
  expect(parseHome('{"roof":{"kind":"thatch","pitch":900}}')).toMatchObject({ home: { roof: { kind: 'gable', pitch: 70, overhang: 0.4 } } });
});

it('cuts an outline along a line', () => {
  expect(clipped<Vec2>([[0, 0], [4, 0], [4, 4], [0, 4]], (p) => p[0] - 1)).toEqual([[1, 0], [4, 0], [4, 4], [1, 4]]);
  const left = without([[[0, 0], [4, 0], [4, 4]], [[0, 0], [4, 4], [0, 4]]], [[1, 1], [2, 1], [2, 3], [1, 3]]);
  expect(left.reduce((s, p) => s + signedArea(p), 0)).toBeCloseTo(14);
  expect(without([[[0, 0], [4, 0], [4, 4]]], [[8, 8], [9, 8], [9, 9]])).toHaveLength(1);
});
