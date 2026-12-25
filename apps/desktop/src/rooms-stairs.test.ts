import { describe, expect, it } from 'vitest';
import { parseHome, writeHome, type Home, type Stair, type StairShape, type Vec2, type Wall } from './rooms-format';
import { openingRows, openingsWorkbook } from './rooms-lists';
import { planSvg, summaryOf } from './rooms-plan';
import { toScene } from './rooms-scene';
import { besideWalls, holesIn, layStairs, levelAbove, onStairs, railsOf, stairsOf } from './rooms-stairs';
import { signedArea } from './rooms-walls';

const box = (w: number, d: number, level: string): Wall[] => ([[[0, 0], [w, 0]], [[w, 0], [w, d]], [[w, d], [0, d]], [[0, d], [0, 0]]] as [Vec2, Vec2][]).map(([a, b], i) => ({ id: `${level}w${i + 1}`, level, a, b, thickness: 0.2 }));
const stair = (shape: StairShape = 'straight', more: Partial<Stair> = {}): Stair => ({ id: 's1', level: 'l1', shape, at: [4, 3], turn: 0, width: 0.9, step: 0.25, ...more });
const house = (stairs: Stair[] = [stair()]): Home => ({
  version: 1, levels: [{ id: 'l1', name: 'Ground floor', z: 0, height: 2.7 }, { id: 'l2', name: 'First floor', z: 3, height: 2.5 }],
  walls: [...box(8, 6, 'l1'), ...box(8, 6, 'l2')], openings: [], rooms: [], furniture: [], stairs,
});
const spread = (pts: Vec2[], k: 0 | 1) => Math.max(...pts.map((p) => p[k])) - Math.min(...pts.map((p) => p[k]));

describe('how stairs lie', () => {
  it('have as many steps as the height needs, none too high, the last onto the floor above', () => {
    const l = layStairs(stair(), 3);
    expect(l.steps).toBe(16);
    expect(l.rise).toBeCloseTo(0.1875);
    expect(l.treads).toHaveLength(15);
    expect(l.treads[14]!.z + l.rise).toBeCloseTo(3);
    expect(spread(l.outline, 1)).toBeCloseTo(15 * 0.25);
    // Up the page from the south.
    expect(l.way[0]![1]).toBeLessThan(l.way[1]![1]);
  });
  it.each<[StairShape, number, number]>([['l', 0.9 + 7 * 0.25, 7 * 0.25 + 0.9], ['u', 1.9, 7 * 0.25 + 0.9], ['spiral', 1.92, 1.92]])('of the shape %s take up their own floor, a step at a time', (shape, w, d) => {
    for (const mirror of [false, true]) {
      const l = layStairs(stair(shape, mirror ? { mirror } : {}), 3);
      expect(l.treads).toHaveLength(15);
      l.treads.forEach((t, i) => { expect(t.z).toBeCloseTo((i + 1) * l.rise); expect(signedArea(t.poly)).toBeGreaterThan(0); });
      expect(spread(l.outline, 0)).toBeCloseTo(w);
      expect(spread(l.outline, 1)).toBeCloseTo(d);
      expect(l.holes.every((h) => signedArea(h) > 0)).toBe(true);
    }
  });
  it('turn left going up, or right when mirrored', () => {
    const end = (s: Stair) => { const l = layStairs(s, 3); return l.way[l.way.length - 1]![0] - l.way[0]![0]; };
    expect(end(stair('l'))).toBeLessThan(0);
    expect(end(stair('l', { mirror: true }))).toBeGreaterThan(0);
  });
  it('open the floor above only where a head would meet it', () => {
    const [hole] = layStairs(stair(), 3).holes;
    // Two metres to stand under a floor a tenth thick: from the fifth step on.
    expect(spread(hole!, 1)).toBeCloseTo(11 * 0.25);
  });
  it('stand against a wall near them, keeping their turn', () => {
    const at = besideWalls(stair('straight', { at: [0.7, 3] }), 3, house().walls.filter((w) => w.level === 'l1'));
    expect(at[0]).toBeCloseTo(0.1 + 0.45);
    expect(at[1]).toBeCloseTo(3);
    expect(besideWalls(stair(), 3, house().walls)).toEqual([4, 3]);
    expect(onStairs(layStairs(stair(), 3), [4, 3])).toBe(true);
    expect(onStairs(layStairs(stair(), 3), [5, 3])).toBe(false);
  });
});

describe('stairs in a home', () => {
  it('go to the next level up, or as high as one would be', () => {
    expect(levelAbove(house(), 'l1')).toMatchObject({ above: { id: 'l2' }, height: 3 });
    expect(levelAbove(house(), 'l2')).toEqual({ above: null, height: 2.8 });
  });
  it('cut their hole in the floor above and nothing else', () => {
    const area = (h: Home, id: string) => {
      const m = toScene(h).objects.filter((o) => o.id.startsWith('floor-') && o.mesh!.positions[2]! === h.levels.find((l) => l.id === id)!.z)[0]!.mesh!;
      let sum = 0;
      const p = (i: number) => m.positions.slice(m.indices[i]! * 3, m.indices[i]! * 3 + 3) as [number, number, number], z = h.levels.find((l) => l.id === id)!.z;
      for (let i = 0; i < m.indices.length; i += 3) { const [a, b, c] = [p(i), p(i + 1), p(i + 2)]; if (a[2] === z && b[2] === z && c[2] === z) sum += ((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / 2; }
      return sum;
    };
    const whole = 7.8 * 5.8, hole = 0.9 * 11 * 0.25;
    expect(area(house([]), 'l2')).toBeCloseTo(whole);
    expect(area(house(), 'l2')).toBeCloseTo(whole - hole, 2);
    expect(area(house(), 'l1')).toBeCloseTo(whole);
    expect(holesIn(house(), 'l1')).toEqual([]);
  });
  it('have rails where nothing else keeps someone from falling', () => {
    const rails = (s: Stair) => { const h = house([s]), [got] = stairsOf(h); return railsOf(h, s, got!.lies, got!.above); };
    // Two sides, and three sides of the hole.
    expect(rails(stair())).toHaveLength(5);
    // Against the west wall: one side, and the hole's far side and foot.
    expect(rails(stair('straight', { at: [0.55, 3] }))).toHaveLength(3);
    expect(rails(stair('u')).length).toBeGreaterThan(4);
    expect(rails(stair('spiral')).length).toBeGreaterThan(20);
  });
  it('and a roof are in 3D, which is taken off to see inside, with the levels over the one looked at', () => {
    const h: Home = { ...house(), roof: { kind: 'gable', pitch: 35, overhang: 0.4, colour: '#8e4632' } };
    const ids = (look = {}) => toScene(h, look).objects.map((o) => o.id);
    expect(ids()).toEqual(expect.arrayContaining(['stairs-s1', 'stairs-s1-rail', 'roof', 'roof-edges', 'roof-walls', 'wall-l2w1']));
    const inside = ids({ cut: new Map(), upTo: 'l1' });
    expect(inside).toContain('stairs-s1');
    expect(inside.some((id) => id.startsWith('roof') || id.startsWith('wall-l2'))).toBe(false);
    for (const o of toScene(h).objects) if (o.mesh) { expect(o.mesh.positions.every(Number.isFinite)).toBe(true); expect(Math.max(...o.mesh.indices)).toBeLessThan(o.mesh.positions.length / 3); }
    // From outside, the lower walls reach the floor that stands on them.
    const top = (id: string) => Math.max(...toScene(h).objects.find((o) => o.id === id)!.mesh!.positions.filter((_, i) => i % 3 === 2));
    expect(top('wall-l1w1')).toBeCloseTo(3);
    expect(top('wall-l2w1')).toBeCloseTo(5.5);
  });
  it('are kept in the file and drawn on both plans', () => {
    const h = house([stair('u', { mirror: true, turn: 90 })]);
    expect(parseHome(writeHome(h))).toEqual({ home: h });
    expect(writeHome(house([]))).not.toContain('stairs');
    expect(parseHome('{"stairs":[{"at":[1,2]},{"shape":"l"}]}')).toMatchObject({ home: { stairs: [{ id: 's1', level: 'l1', shape: 'straight', width: 0.9 }] } });
    expect(summaryOf(h)).toContain('1 staircase');
    for (const l of ['l1', 'l2']) expect(planSvg(h, l).length).toBeGreaterThan(planSvg(house([]), l).length + 500);
  });
});

describe('the list of doors and windows', () => {
  const h = (): Home => ({
    ...house(), walls: [...box(8, 6, 'l1'), { id: 'mid', level: 'l1', a: [5, 0], b: [5, 6], thickness: 0.1 }, ...box(8, 6, 'l2')],
    rooms: [{ id: 'r1', level: 'l1', name: 'Hall', at: [2, 3] }, { id: 'r2', level: 'l1', name: '=Study', at: [7, 3] }],
    openings: [
      { id: 'o1', wall: 'l2w1', kind: 'window', at: 4, width: 1.2, height: 1.2, sill: 0.9 }, { id: 'o2', wall: 'l1w1', kind: 'door', at: 2, width: 1, height: 2.1, sill: 0 },
      { id: 'o3', wall: 'mid', kind: 'door', at: 3, width: 0.8, height: 2.1, sill: 0 }, { id: 'o4', wall: 'l1w2', kind: 'window', at: 3, width: 1.8, height: 1.4, sill: 0.8 },
    ],
  });
  it('marks each and says which rooms it is between', () => {
    expect(openingRows(h()).map((r) => [r.mark, r.id, r.where, r.level])).toEqual([
      ['D1', 'o2', 'Hall and outside', 'Ground floor'], ['D2', 'o3', 'Hall and =Study', 'Ground floor'], ['W1', 'o4', '=Study', 'Ground floor'], ['W2', 'o1', 'Room', 'First floor'],
    ]);
  });
  it('goes to Sheets with areas and a total as sums, in the units shown', () => {
    const book = openingsWorkbook('House: A/B', h(), 'metric');
    expect(book.name).toBe('House  A B doors and windows');
    expect(book.cells[1]).toEqual(['D1', 'Door', 'Hall and outside', 'Ground floor', '1', '2.1', '', '=ROUND(E2*F2,2)', '']);
    expect(book.cells[3]![2]).toBe(' =Study');
    expect(book.cells[5]).toEqual(['Total', '', '', '', '', '', '', '=SUM(H2:H5)', '=SUM(I2:I5)']);
    expect(openingsWorkbook('House', h(), 'imperial').cells[1]!.slice(4)).toEqual(['39.4', '82.7', '', '=ROUND(E2*F2/144,2)', '']);
  });
});
