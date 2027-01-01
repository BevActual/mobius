import { describe, expect, it } from 'vitest';
import { blendFromFile, blendToFile, BRUSHES, brushById, clipRect, dabsAlong, fillZoom, fitZoom, freshLayerName, hexOf, hexToRgb, hsvToHex, MAX_RECENT, pixelSquare, readBrush, rgbToHsv, sizeAt, spacingFor, stabilise, SWATCHES, withRecent, zoomStep } from './paint-doc';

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
    // A small picture grows by whole steps, so pixel art stays crisp: 32 × 24 in this view fits at 16×.
    expect(fitZoom(32, 24, 1096, 596)).toBe(16);
    expect(fitZoom(16, 16, 4000, 4000)).toBe(32);
    expect(fitZoom(400, 300, 1096, 596)).toBe(1);
    expect(zoomStep(1, 1)).toBe(1.5);
    expect(zoomStep(1, -1)).toBe(0.75);
    expect(zoomStep(0.3, 1)).toBe(0.33);
  });
  it('fills the view when little is hidden by it, and leaves the rest to be seen whole', () => {
    expect(fillZoom(1600, 1000, 1440, 900)).toBeCloseTo(0.9, 5);
    expect(fillZoom(1000, 1000, 1440, 900)).toBeNull();
    expect(fillZoom(1000, 3000, 1440, 900)).toBeNull();
    expect(fillZoom(400, 250, 1440, 900)).toBeNull();
  });
  it('names blends as the file does and new layers by number', () => {
    expect(blendFromFile('src-over')).toBe('source-over');
    expect(blendToFile('source-over')).toBe('src-over');
    expect(blendFromFile('multiply')).toBe('multiply');
    expect(blendFromFile('svg:nonsense')).toBe('source-over');
    expect(freshLayerName(['Layer 1', 'Paper'])).toBe('Layer 2');
    expect(freshLayerName(['Paper'], 'Fill: a boat', true)).toBe('Fill: a boat');
    expect(freshLayerName(['Fill: a boat'], 'Fill: a boat', true)).toBe('Fill: a boat 1');
    expect(clipRect({ x0: -5, y0: 2.5, x1: 50.2, y1: 9 }, 40, 30)).toEqual({ x: 0, y: 2, w: 40, h: 7 });
    expect(clipRect({ x0: 50, y0: 0, x1: 60, y1: 5 }, 40, 30)).toBeNull();
    expect(hexOf(255, 16, 0)).toBe('#ff1000');
  });
});

describe('brushes and color', () => {
  it('puts a pixel dab on whole pixels, as a square of the width, and keeps the Pixel brush pixel', () => {
    expect(pixelSquare(10.3, 4.6, 1)).toEqual({ x: 10, y: 4, w: 1 });
    expect(pixelSquare(10.9, 4.2, 1)).toEqual({ x: 10, y: 4, w: 1 });
    expect(pixelSquare(10, 10, 3)).toEqual({ x: 9, y: 9, w: 3 });
    expect(pixelSquare(10, 10, 2)).toEqual({ x: 9, y: 9, w: 2 });
    expect(pixelSquare(0, 0, 0.2).w).toBe(1);
    expect(readBrush({ size: 2 }, brushById('pixel')).pixel).toBe(true);
    expect(readBrush({ pixel: true }, brushById('round')).pixel).toBeUndefined();
  });
  it('has a preset for each brush, each with settings in range', () => {
    for (const b of BRUSHES) expect(readBrush(b, b)).toEqual(Object.fromEntries(Object.entries(b).filter(([k]) => k !== 'id' && k !== 'name')));
    expect(new Set(BRUSHES.map((b) => b.id)).size).toBe(BRUSHES.length);
    expect(brushById('nope').id).toBe('round');
  });
  it('reads saved settings, clamping and filling gaps from the preset', () => {
    const chalk = brushById('chalk');
    const read = readBrush({ size: 9999, flow: -5, spacing: 'x', pressureSize: false, stabiliser: 2 }, chalk);
    expect(read.size).toBe(500);
    expect(read.flow).toBe(1);
    expect(read.spacing).toBe(chalk.spacing);
    expect(read.pressureSize).toBe(false);
    expect(read.pressureOpacity).toBe(chalk.pressureOpacity);
    expect(read.stabiliser).toBe(0.95);
    expect(readBrush(null, chalk).grain).toBe(chalk.grain);
  });
  it('trails the pen by the stabilizer amount', () => {
    expect(stabilise({ x: 0, y: 0 }, { x: 10, y: 20 }, 0)).toEqual({ x: 10, y: 20 });
    const half = stabilise({ x: 0, y: 0 }, { x: 10, y: 20 }, 0.5);
    expect(half.x).toBeCloseTo(5);
    expect(half.y).toBeCloseTo(10);
  });
  it('carries pressure along a stroke', () => {
    const { dabs } = dabsAlong({ x: 0, y: 0, width: 10, pressure: 0 }, { x: 10, y: 0, width: 10, pressure: 1 }, 0, 0.1);
    expect(dabs.length).toBe(11);
    expect(dabs[0]!.pressure).toBeCloseTo(0);
    expect(dabs[5]!.pressure).toBeCloseTo(0.5);
  });
  it('turns colors to and from hue, saturation and value', () => {
    expect(hexToRgb('#e01010')).toEqual([224, 16, 16]);
    expect(hexToRgb('fff')).toEqual([255, 255, 255]);
    expect(hexToRgb('red')).toBeNull();
    for (const c of ['#e01010', '#12a594', '#000000', '#ffffff', '#8e4ec6']) {
      const { h, s, v } = rgbToHsv(...hexToRgb(c)!);
      expect(hsvToHex(h, s, v)).toBe(c);
    }
    expect(rgbToHsv(0, 0, 255).h).toBeCloseTo(240);
  });
  it('keeps recent colors newest first, once each', () => {
    expect(withRecent(['#111111', '#222222'], '#222222')).toEqual(['#222222', '#111111']);
    expect(withRecent(SWATCHES, '#ABCDEF')).toHaveLength(MAX_RECENT);
    expect(withRecent([], '#ABCDEF')[0]).toBe('#abcdef');
  });
});
