import { describe, expect, it } from 'vitest';
import { BAND, CROSSING, knotAt, trefoilDots, trefoilLevel } from './trefoil';

describe('the living trefoil', () => {
  it('lays its dots along the knot, inside the unit box, far ones first', () => {
    const dots = trefoilDots('thinking', 2);
    expect(dots).toHaveLength(84);
    for (const d of dots) { expect(Math.abs(d.x)).toBeLessThan(1.4); expect(Math.abs(d.y)).toBeLessThan(1.4); }
    expect(dots.map((d) => d.z)).toEqual([...dots.map((d) => d.z)].sort((a, b) => a - b));
  });

  it('is still and evenly lit at rest, and with Reduce Motion it never moves', () => {
    expect(trefoilDots('rest', 0).map((d) => [d.x, d.y])).toEqual(trefoilDots('rest', 9).map((d) => [d.x, d.y]));
    expect(new Set(trefoilDots('rest', 3).map((d) => trefoilLevel('rest', d.u, 3))).size).toBe(1);
    expect(trefoilDots('working', 1, { still: true }).map((d) => [d.x, d.y])).toEqual(trefoilDots('working', 7, { still: true }).map((d) => [d.x, d.y]));
  });

  it('moves in place while it works, and the turn-over ends where it began', () => {
    expect(trefoilDots('working', 1).map((d) => d.x)).not.toEqual(trefoilDots('working', 4).map((d) => d.x));
    const before = trefoilDots('working', 2, { turned: 1 }).map((d) => Math.round(d.x * 1e6));
    expect(trefoilDots('working', 2, { turned: 5 }).map((d) => Math.round(d.x * 1e6))).toEqual(before);
  });

  it('waiting lights only the two dots where the loop crosses itself', () => {
    const a = knotAt(CROSSING[0]);
    const b = knotAt(CROSSING[1]);
    expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeLessThan(0.05);
    expect(trefoilLevel('waiting', CROSSING[0], 0.5)).toBe(1);
    expect(trefoilLevel('waiting', (CROSSING[0] + 0.25) % 1, 0.5)).toBeLessThan(0.2);
  });

  it('writing fills the loop along its path, and done settles to ink after one ripple', () => {
    expect(trefoilLevel('writing', 0.1, 3)).toBe(1);
    expect(trefoilLevel('writing', 0.9, 3)).toBeLessThan(0.5);
    expect(trefoilLevel('done', 0.3, 5, 2)).toBe(0.9);
  });

  it('at rest is the mark itself: flat, and the band even all round', () => {
    const rest = trefoilDots('rest', 3, { order: 'path' });
    for (const d of rest) { expect(d.size).toBe(1); expect(d.width).toBe(1); }
    // The traced loop fills the mark's box, as the logo does.
    expect(Math.max(...rest.map((d) => d.x)) + BAND / 2).toBeCloseTo(1, 1);
  });

  it('shows its half-twist while it works: the band narrows once round the loop', () => {
    const band = trefoilDots('working', 4, { order: 'path', since: 4 }).map((d) => d.width);
    expect(Math.min(...band)).toBeLessThan(0.5);
    expect(Math.max(...band)).toBeCloseTo(1, 2);
    expect(band.filter((w) => w < 0.5).length).toBeLessThan(band.length / 3);
  });

  it('listening swells with the voice', () => {
    const quiet = trefoilDots('listening', 1, { voice: 0 });
    const loud = trefoilDots('listening', 1, { voice: 1 });
    const span = (ds: typeof quiet) => Math.max(...ds.map((d) => d.x)) - Math.min(...ds.map((d) => d.x));
    expect(span(loud)).toBeGreaterThan(span(quiet) * 1.1);
  });
});
