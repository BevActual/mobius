import { describe, expect, it } from 'vitest';
import { blendFromFile, blendToFile, clipRect, dabsAlong, fitZoom, freshLayerName, hexOf, sizeAt, spacingFor, zoomStep } from './paint-doc';

describe('paint', () => {
  it('spaces dabs evenly along a stroke, carrying the gap from one stretch to the next', () => {
    const a = { x: 0, y: 0, width: 10 }, b = { x: 10, y: 0, width: 10 };
    const first = dabsAlong(a, b, 0);
    expect(first.dabs.map((d) => d.x)).toEqual([0, 1.2, 2.4, 3.6, 4.8, 6, 7.2, 8.4, 9.6].map((x) => expect.closeTo(x, 5)));
    expect(first.carry).toBeCloseTo(spacingFor(10) - 0.4, 5);
    const next = dabsAlong(b, { x: 20, y: 0, width: 10 }, first.carry);
    expect(next.dabs[0]!.x).toBeCloseTo(10.8, 5);
    // One point: a single dab.
    expect(dabsAlong(a, a, 0).dabs).toHaveLength(1);
  });
  it('lets a pen press thinner, never below a fifth', () => {
    expect(sizeAt(20, 0.5, true)).toBeCloseTo(12, 9);
    expect(sizeAt(20, 0, true)).toBe(4);
    expect(sizeAt(20, 0.1, false)).toBe(20);
  });
  it('fits, steps and keeps zoom in range', () => {
    expect(fitZoom(1000, 500, 1096, 596)).toBe(1);
    expect(fitZoom(4000, 2000, 1096, 596)).toBe(0.25);
    expect(zoomStep(1, 1)).toBe(1.5);
    expect(zoomStep(1, -1)).toBe(0.75);
    expect(zoomStep(0.3, 1)).toBe(0.33);
  });
  it('names blends as the file does and new layers by number', () => {
    expect(blendFromFile('src-over')).toBe('source-over');
    expect(blendToFile('source-over')).toBe('src-over');
    expect(blendFromFile('multiply')).toBe('multiply');
    expect(blendFromFile('svg:nonsense')).toBe('source-over');
    expect(freshLayerName(['Layer 1', 'Paper'])).toBe('Layer 2');
    expect(clipRect({ x0: -5, y0: 2.5, x1: 50.2, y1: 9 }, 40, 30)).toEqual({ x: 0, y: 2, w: 40, h: 7 });
    expect(clipRect({ x0: 50, y0: 0, x1: 60, y1: 5 }, 40, 30)).toBeNull();
    expect(hexOf(255, 16, 0)).toBe('#ff1000');
  });
});
