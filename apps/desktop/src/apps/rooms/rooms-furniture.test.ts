import { describe, expect, it } from 'vitest';
import { parseHome, starterHome, writeHome } from './rooms-format';
import { FURNITURE, FURNITURE_KINDS, againstWall, onPiece, partOutline, planParts, readPiece, turned, type Piece } from './rooms-furniture';
import { planSvg, summaryOf } from './rooms-plan';
import { toScene } from './rooms-scene';

const sofa = (extra: Partial<Piece> = {}): Piece => ({ id: 'f1', level: 'l1', kind: 'sofa', at: [3, 1], w: 2, d: 0.9, h: 0.85, turn: 0, ...extra });
const close = (a: readonly number[], b: readonly number[]) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i]!, 6));

describe('furniture', () => {
  it('every kind has a size and parts inside sensible bounds', () => {
    for (const k of FURNITURE_KINDS) {
      const t = FURNITURE[k];
      expect(t.w * t.d * t.h, k).toBeGreaterThan(0);
      expect(t.parts.length, k).toBeGreaterThan(0);
      for (const p of t.parts) for (const span of [p.u, p.v, p.z]) expect(span[1], k).toBeGreaterThan(span[0]);
    }
  });

  it('is kept in the home file only when there is some, and read back', () => {
    expect(writeHome(starterHome())).not.toContain('furniture');
    const h = { ...starterHome(), furniture: [sofa({ colour: '#3F4A5A', turn: 450 })] };
    const back = parseHome(writeHome(h));
    expect('home' in back && back.home.furniture).toEqual([sofa({ colour: '#3f4a5a', turn: 90 })]);
    // Unknown kinds and pieces without a place are left out; a missing level is the first.
    const odd = parseHome(JSON.stringify({ furniture: [{ kind: 'piano', at: [0, 0] }, { kind: 'bed' }, { kind: 'bed', at: [1, 1], level: 'nope' }] }));
    expect('home' in odd && odd.home.furniture.map((f) => [f.kind, f.level, f.w])).toEqual([['bed', 'l1', 0.9]]);
    expect(readPiece({ kind: 'rug', at: [0, 0], w: -3 }, 'x', 'l1')!.w).toBe(0.05);
  });

  it('turns about its middle: at 0 its back is to the north, at 90 to the west', () => {
    const back = { u: [0, 1] as [number, number], v: [0, 0.1] as [number, number], z: [0, 1] as [number, number] };
    const north = partOutline(sofa(), back);
    expect(Math.min(...north.map((p) => p[1]))).toBeCloseTo(1 + 0.45 - 0.09, 6);
    const west = partOutline(sofa({ turn: 90 }), back);
    expect(Math.max(...west.map((p) => p[0]))).toBeCloseTo(3 - 0.45 + 0.09, 6);
    expect(onPiece(sofa(), [3.9, 1.4])).toBe(true);
    expect(onPiece(sofa({ turn: 90 }), [3.9, 1.4])).toBe(false);
    expect(turned(350, 30)).toBe(20);
    expect(turned(10, -15)).toBe(355);
    // Seen from above, the parts on top come last.
    const parts = planParts(sofa());
    expect(parts.length).toBe(FURNITURE.sofa.parts.length);
  });

  it('stands back against a wall near it, facing into the room', () => {
    const walls = [{ a: [0, 4] as [number, number], b: [6, 4] as [number, number], thickness: 0.2 }, { a: [0, 0] as [number, number], b: [0, 4] as [number, number], thickness: 0.2 }];
    // Near the north wall, from inside (south of it): back to the north, touching the wall's face.
    const n = againstWall({ at: [3, 3.3], d: 0.9 }, walls)!;
    close(n.at, [3, 4 - 0.1 - 0.45]);
    expect(n.turn).toBe(0);
    // Near the west wall, from the east: back to the west.
    const w = againstWall({ at: [0.8, 2], d: 0.9 }, walls)!;
    close(w.at, [0.1 + 0.45, 2]);
    expect(w.turn).toBe(90);
    expect(againstWall({ at: [3, 2], d: 0.9 }, walls)).toBeNull();
  });

  it('is in the plan, the 3D scene and the summary', () => {
    const h = { ...starterHome(), furniture: [sofa(), { ...sofa(), id: 'f2', kind: 'shower' as const, w: 0.9, d: 0.9, h: 2 }] };
    expect(planSvg(h, 'l1')).toContain('fill="#7d8794"');
    const scene = toScene(h);
    const names = scene.objects.map((o) => o.id);
    expect(names).toContain('piece-f1');
    expect(names).toContain('piece-f1-soft');
    expect(names).toContain('piece-f2-glass');
    const body = scene.objects.find((o) => o.id === 'piece-f1')!;
    const zs = body.mesh!.positions.filter((_, i) => i % 3 === 2);
    // Soft cushions stand a little proud of the size that was given.
    expect(Math.abs(Math.max(...zs) - 0.85)).toBeLessThan(0.03);
    expect(summaryOf(h)).toContain('2 pieces of furniture');
  });
});
