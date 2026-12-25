import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parseHome, starterHome, writeHome, type Home, type Wall } from './rooms-format';
import { areaWords, lengthWords, openingMarks, planSvg, summaryOf, wallOutline } from './rooms-plan';
import { lookTurn, toScene, wallPieces } from './rooms-scene';
import { earClip, graphOf, offsetInward, roomsOf, signedArea } from './rooms-walls';
import { geometryOf, lookOf } from '../3d/scene-format';

const wall = (id: string, a: [number, number], b: [number, number], thickness = 0.2): Wall => ({ id, level: 'l1', a, b, thickness });
const home = (walls: Wall[], extra: Partial<Home> = {}): Home => ({ version: 1, levels: [{ id: 'l1', name: 'Ground floor', z: 0, height: 2.5 }], walls, openings: [], rooms: [], furniture: [], stairs: [], ...extra });
const box = (w: number, h: number, t = 0.2) => [wall('w1', [0, 0], [w, 0], t), wall('w2', [w, 0], [w, h], t), wall('w3', [w, h], [0, h], t), wall('w4', [0, h], [0, 0], t)];

describe('home files', () => {
  it('reads back what it writes, and mends what it cannot use', () => {
    const h = starterHome();
    h.openings[0]!.swing = 3;
    const got = parseHome(writeHome(h));
    expect('home' in got && got.home).toEqual(h);
    const odd = parseHome(JSON.stringify({ walls: [{ id: 'w1', a: [0, 0], b: [0, 0.001] }, { id: 'w1', a: [0, 0], b: [3, 0] }], openings: [{ wall: 'nope' }, { wall: 'w1', kind: 'window', at: 99 }] }));
    if (!('home' in odd)) throw new Error('not read');
    expect(odd.home.levels).toHaveLength(1);
    expect(odd.home.walls).toHaveLength(1);
    expect(odd.home.openings).toHaveLength(1);
    expect(odd.home.openings[0]!.at).toBeCloseTo(3 - 0.6);
    expect('problem' in parseHome('{oops')).toBe(true);
    expect('home' in parseHome('')).toBe(true);
  });

  it('a new home from the core is the same as the window’s starter', () => {
    const here = path.dirname(fileURLToPath(import.meta.url));
    const rust = fs.readFileSync(path.join(here, '../../../../../crates/mobius-workspace/src/notes.rs'), 'utf8');
    const body = /pub fn rooms_starter[^{]*\{\s*concat!\(([\s\S]*?)\)\s*\.to_owned\(\)/.exec(rust)?.[1] ?? '';
    const text = [...body.matchAll(/"((?:[^"\\]|\\.)*)"/g)].map((m) => JSON.parse(`"${m[1]}"`) as string).join('');
    expect(parseHome(text)).toEqual({ home: starterHome() });
  });
});

describe('where walls meet', () => {
  it('cuts walls where one ends on another and where two cross', () => {
    const g = graphOf([wall('a', [0, 0], [4, 0]), wall('b', [2, 0], [2, 3]), wall('c', [1, -1], [1, 1])]);
    // a is cut at 1 (c crosses) and 2 (b ends on it); c is cut at 0.
    expect(g.segments.filter((s) => s.wall === 'a')).toHaveLength(3);
    expect(g.segments.filter((s) => s.wall === 'c')).toHaveLength(2);
    expect(g.nodes).toHaveLength(7);
  });
});

describe('rooms', () => {
  it('finds a room inside four walls, with the floor inside their faces', () => {
    const rooms = roomsOf(home(box(6, 4)), 'l1');
    expect(rooms).toHaveLength(1);
    expect(rooms[0]!.area).toBeCloseTo(5.8 * 3.8);
    expect(signedArea(rooms[0]!.floor)).toBeGreaterThan(0);
  });

  it('splits a home by a wall across it and names each room by the label inside it', () => {
    const h = home([...box(6, 4), wall('w5', [4, 0], [4, 4], 0.1), wall('stub', [1, 1], [2, 1])], {
      rooms: [{ id: 'r1', level: 'l1', name: 'Kitchen', at: [5, 2], floor: '#d9d6cf' }, { id: 'r2', level: 'l1', name: 'Living room', at: [2, 2] }],
    });
    const rooms = roomsOf(h, 'l1');
    expect(rooms.map((r) => r.label?.name)).toEqual(['Living room', 'Kitchen']);
    expect(rooms[0]!.area).toBeCloseTo((4 - 0.1 - 0.05) * 3.8);
    expect(rooms[1]!.area).toBeCloseTo((2 - 0.1 - 0.05) * 3.8);
  });

  it('finds an L-shaped room, and a point inside it for its name', () => {
    const pts: [number, number][] = [[0, 0], [6, 0], [6, 3], [3, 3], [3, 6], [0, 6]];
    const walls = pts.map((p, i) => wall(`w${i}`, p, pts[(i + 1) % pts.length]!));
    const [room] = roomsOf(home(walls), 'l1');
    expect(room!.area).toBeCloseTo(5.8 * 2.8 + 2.8 * 3);
    expect(earClip(room!.floor)).toHaveLength((room!.floor.length - 2) * 3);
    expect(room!.at[0] < 3 || room!.at[1] < 3).toBe(true);
  });

  it('counts no room where the walls do not close', () => {
    expect(roomsOf(home(box(6, 4).slice(0, 3)), 'l1')).toHaveLength(0);
  });

  it('moves each side in by its own wall', () => {
    const square: [number, number][] = [[0, 0], [2, 0], [2, 2], [0, 2]];
    expect(offsetInward(square, [0.1, 0.2, 0.1, 0.2])).toEqual([[0.2, 0.1], [1.8, 0.1], [1.8, 1.9], [0.2, 1.9]].map(([x, y]) => [expect.closeTo(x!, 9), expect.closeTo(y!, 9)]));
  });
});

describe('walls and openings', () => {
  it('reaches a wall end into the wall it meets, so corners are filled', () => {
    const h = home(box(6, 4));
    const o = wallOutline(h, h.walls[0]!);
    expect(o[0]).toEqual([-0.1, -0.1]);
    expect(o[1]).toEqual([6.1, -0.1]);
  });

  it('leaves holes for doors and windows in the 3D wall', () => {
    const pieces = wallPieces(6, [0.1, 0.1], 2.5, [
      { id: 'o1', wall: 'w1', kind: 'door', at: 1, width: 0.9, height: 2.1, sill: 0 },
      { id: 'o2', wall: 'w1', kind: 'window', at: 4, width: 1.2, height: 1.2, sill: 0.9 },
    ]);
    expect(pieces.map((p) => [p.u.map((v) => Math.round(v * 100) / 100), p.z])).toEqual([
      [[-0.1, 0.55], [0, 2.5]],
      [[0.55, 1.45], [2.1, 2.5]],
      [[1.45, 3.4], [0, 2.5]],
      [[3.4, 4.6], [0, 0.9]],
      [[3.4, 4.6], [2.1, 2.5]],
      [[4.6, 6.1], [0, 2.5]],
    ]);
  });

  it('draws a door with its leaf and swing on the side it opens to', () => {
    const w = wall('w1', [0, 0], [4, 0]);
    const door = { id: 'o1', wall: 'w1', kind: 'door' as const, at: 1, width: 0.8, height: 2, sill: 0 };
    const m = openingMarks(w, door);
    expect(m.lines[0]).toEqual([[0.6, 0.1], [0.6, expect.closeTo(0.9, 9)]]);
    expect(m.arc?.to).toEqual([1.4, 0.1]);
    const flipped = openingMarks(w, { ...door, swing: 3 });
    expect(flipped.lines[0]![0]).toEqual([1.4, -0.1]);
    expect(flipped.arc?.sweep).toBe(m.arc?.sweep);
    expect(openingMarks(w, { ...door, swing: 1 }).arc?.sweep).not.toBe(m.arc?.sweep);
  });
});

describe('the home in 3D and on paper', () => {
  it('makes a scene of walls, floors, glass and doors that the renderer can draw', () => {
    const doc = toScene(starterHome());
    const names = doc.objects.map((o) => o.name);
    expect(names).toEqual(['Living room floor', 'Wall w1', 'Door o1', 'Frames in wall w1', 'Handles in wall w1', 'Wall w2', 'Wall w3', 'Window o2', 'Frames in wall w3', 'Wall w4', 'Sun', 'Camera']);
    for (const o of doc.objects.filter((x) => x.kind === 'mesh')) {
      const g = geometryOf(o)!;
      expect(g.indices.length).toBeGreaterThan(0);
      // Closed and facing out: the volume worked out from the triangles is above nothing.
      let v = 0;
      const p = o.mesh!.positions, ix = o.mesh!.indices;
      for (let k = 0; k < ix.length; k += 3) {
        const a = ix[k]! * 3, b = ix[k + 1]! * 3, c = ix[k + 2]! * 3;
        v += (p[a]! * (p[b + 1]! * p[c + 2]! - p[b + 2]! * p[c + 1]!) - p[a + 1]! * (p[b]! * p[c + 2]! - p[b + 2]! * p[c]!) + p[a + 2]! * (p[b]! * p[c + 1]! - p[b + 1]! * p[c]!)) / 6;
      }
      expect(v).toBeGreaterThan(0);
    }
    const floor = doc.objects[0]!;
    expect(floor.material?.colour).toBe('#b98a5a');
  });

  it('turns the camera to look where it is told', () => {
    const turn = lookTurn([0, -10, 10], [0, 0, 0]);
    const l = lookOf({ turn });
    expect(l[0]).toBeCloseTo(0);
    expect(l[1]).toBeCloseTo(Math.SQRT1_2, 3);
    expect(l[2]).toBeCloseTo(-Math.SQRT1_2, 3);
  });

  it('writes the plan as SVG at 1:50 with names, areas and lengths', () => {
    const svg = planSvg(starterHome(), 'l1');
    expect(svg).toContain('width="160mm"');
    expect(svg).toContain('>Living room<');
    expect(svg).toContain('>22.5 m²<');
    expect(svg).toContain('>6.00 m<');
    expect(summaryOf(starterHome())).toBe('1 room, 22.5 m² of floor · 4 walls, 1 door, 1 window');
  });
});

describe('Feet and inches', () => {
  it('shows lengths to the nearest inch and areas in square feet, meters unless asked', () => {
    expect(lengthWords(3.45)).toBe('3.45 m');
    expect(lengthWords(3.45, 'imperial')).toBe('11′ 4″');
    expect(lengthWords(0.2, 'imperial')).toBe('8″');
    expect(lengthWords(3.6576, 'imperial')).toBe('12′ 0″');
    expect(areaWords(24, 'imperial')).toBe('258 ft²');
    expect(areaWords(24)).toBe('24.0 m²');
  });
});
