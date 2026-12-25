import { describe, expect, it } from 'vitest';
import { atHour, daylight, hourWords, sunTurn } from './rooms-day';
import { starterHome, usualUnits } from './rooms-format';
import { FURNITURE, FURNITURE_KINDS } from './rooms-furniture';
import { modelOf } from './rooms-models';
import { toScene, wallsInTheWay } from './rooms-scene';
import { SURFACES, floorSurface, surfaceAt } from './rooms-surfaces';
import { lookOf } from '../3d/scene-format';

describe('Furniture in 3D', () => {
  it('every piece is closed, faces out and keeps about to its size', () => {
    for (const kind of FURNITURE_KINDS) {
      const { w, d, h } = FURNITURE[kind], parts = modelOf({ kind, at: [0, 0], w, d, h, turn: 0 }).parts;
      expect(parts.size, kind).toBeGreaterThan(0);
      let far = 0;
      for (const [stuff, { positions: p, indices: ix }] of parts) {
        let v = 0;
        for (let k = 0; k < ix.length; k += 3) {
          const [a, b, c] = [ix[k]! * 3, ix[k + 1]! * 3, ix[k + 2]! * 3] as const;
          v += (p[a]! * (p[b + 1]! * p[c + 2]! - p[b + 2]! * p[c + 1]!) - p[a + 1]! * (p[b]! * p[c + 2]! - p[b + 2]! * p[c]!) + p[a + 2]! * (p[b]! * p[c + 1]! - p[b + 1]! * p[c]!)) / 6;
        }
        if (stuff !== 'leaf') expect(v, `${kind} ${stuff}`).toBeGreaterThan(0);
        expect(p.every(Number.isFinite), kind).toBe(true);
        for (let k = 0; k < p.length; k += 3) far = Math.max(far, Math.abs(p[k]!) - w / 2, Math.abs(p[k + 1]!) - d / 2);
      }
      expect(far, kind).toBeLessThan(0.16);
    }
  });

  it('turns with its piece', () => {
    const at = (turn: number) => modelOf({ kind: 'sofa', at: [3, 1], w: 2, d: 0.9, h: 0.85, turn }).parts.get('main')!.positions;
    const [a, b] = [at(0), at(90)];
    // A quarter turn anticlockwise about the piece's middle.
    expect(b[0]! - 3).toBeCloseTo(-(a[1]! - 1), 5);
    expect(b[1]! - 1).toBeCloseTo(a[0]! - 3, 5);
  });
});

describe('Surfaces', () => {
  it('repeat without a seam, and stay light enough for a color to show through', () => {
    for (const s of SURFACES.filter((x) => x !== 'art')) for (const v of [0.13, 0.47, 0.81]) {
      expect(surfaceAt(s, 0.31, v)[0], s).toBeCloseTo(surfaceAt(s, 1.31, v)[0], 5);
      const p = surfaceAt(s, 0.31, v);
      expect(Math.max(...p), s).toBeLessThanOrEqual(1);
      expect(Math.min(...p), s).toBeGreaterThan(0.25);
    }
  });
  it('a floor is laid in what its color is known by', () => {
    expect(floorSurface('#b98a5a')).toBe('planks');
    expect(floorSurface('#D9D6CF')).toBe('tiles');
    expect(floorSurface('#ff0000')).toBeUndefined();
  });
});

describe('The time of day', () => {
  it('the sun rises in the east, stands high in the south at midday and sets in the west', () => {
    const [morning, noon, evening] = [daylight(7), daylight(12.5), daylight(18)];
    const from = (d: typeof noon) => lookOf({ turn: sunTurn(d.round, d.up) }).map((v) => -v);
    expect(from(morning)[0]).toBeGreaterThan(0.5);
    expect(from(noon)[1]).toBeLessThan(-0.3);
    expect(from(noon)[2]).toBeGreaterThan(0.7);
    expect(from(evening)[0]).toBeLessThan(-0.5);
    expect(noon.sun.power).toBeGreaterThan(morning.sun.power);
  });
  it('lamps are out at noon and lit in the evening', () => {
    const doc = toScene({ ...starterHome(), furniture: [{ id: 'f1', level: 'l1', kind: 'floor-lamp', at: [1, 1], w: 0.4, d: 0.4, h: 1.6, turn: 0 }] });
    const lamp = (hour: number) => atHour(doc, hour).objects.find((o) => o.id === 'lamp-f1')!;
    expect(lamp(12).hidden).toBe(true);
    expect(lamp(20).hidden).toBeUndefined();
    expect(lamp(20).light!.power).toBeGreaterThan(0);
    expect(atHour(doc, 21).objects.find((o) => o.id === 'sun')!.hidden).toBe(true);
    expect(hourWords(19.5)).toMatch(/30/);
  });
});

describe('Looking inside', () => {
  it('cuts down the outer walls on the side of the eye and leaves those behind', () => {
    const cut = wallsInTheWay(starterHome(), -90);
    expect([...cut.keys()]).toEqual(['w1']);
    const doc = toScene(starterHome(), { cut });
    // Dark tops only while looking in: the home sent to 3D has plain walls.
    expect(doc.objects.some((o) => o.id === 'wall-tops')).toBe(true);
    expect(toScene(starterHome()).objects.some((o) => o.id === 'wall-tops')).toBe(false);
    const top = (id: string) => Math.max(...doc.objects.find((o) => o.id === id)!.mesh!.positions.filter((_, i) => i % 3 === 2));
    expect(top('wall-w1')).toBeCloseTo(0.1, 5);
    expect(top('wall-w3')).toBeGreaterThan(2);
    // A door goes with the wall it is in.
    expect(doc.objects.some((o) => o.id === 'door-o1')).toBe(false);
    // And so does a picture on it; one on the wall behind hangs on.
    const hung = { ...starterHome(), furniture: [{ id: 'p1', level: 'l1', kind: 'picture' as const, at: [3, 0.12] as [number, number], w: 0.8, d: 0.04, h: 1, turn: 180 }, { id: 'p2', level: 'l1', kind: 'picture' as const, at: [1, 3.88] as [number, number], w: 0.8, d: 0.04, h: 1, turn: 0 }] };
    const ids = toScene(hung, { cut }).objects.map((o) => o.id);
    expect([ids.includes('piece-p1'), ids.includes('piece-p2')]).toEqual([false, true]);
  });
  it('measures in feet for US English until meters are chosen', () => {
    expect(usualUnits('en-US')).toBe('imperial');
    expect(usualUnits('de-DE')).toBe('metric');
  });
});
