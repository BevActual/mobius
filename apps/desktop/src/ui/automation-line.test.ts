import { describe, expect, it } from 'vitest';
import { drawStep, LINE_SHAPES, lineAt, replaceStretch, shapePoints, simplify, takeStretch, tidy, type LinePoint } from './automation-line';

const line: LinePoint[] = [{ beat: 0, value: 0.2, curve: -0.6 }, { beat: 8, value: 1 }, { beat: 12, value: 0.4 }];
const far = (a: readonly LinePoint[], b: readonly LinePoint[], from: number, to: number) => Math.max(...Array.from({ length: 101 }, (_, i) => { const at = from + ((to - from) * i) / 100; return Math.abs(lineAt(a, at) - lineAt(b, at)); }));

describe('an automation line', () => {
  it('keeps its shape on both sides of a stretch put into it, through a bend cut in two', () => {
    const out = replaceStretch(line, 2, 6, [{ beat: 2, value: 0 }, { beat: 6, value: 0 }]);
    expect(far(out, line, 0, 1.99)).toBeLessThan(0.01);
    expect(far(out, line, 6.01, 14)).toBeLessThan(0.01);
    expect(lineAt(out, 4)).toBe(0);
    expect(out.map((p) => p.beat)).toEqual([...out.map((p) => p.beat)].sort((a, b) => a - b));
  });

  it('starts from the setting’s own level where it had no points', () => {
    expect(replaceStretch([], 4, 8, shapePoints('open', 4, 8, 0.3, 0.3), 0.3)).toEqual([{ beat: 4, value: 0.3 }, { beat: 8, value: 1 }]);
  });

  it('draws steps a grid wide, joining level ones and going back to the line after', () => {
    let out: LinePoint[] = [];
    for (const [beat, v] of [[0.2, 0.5], [1.4, 0.5], [2.9, 0.9]] as const) out = drawStep(out, beat, 1, v, 16);
    expect(out).toEqual([{ beat: 0, value: 0.5 }, { beat: 2, value: 0.5 }, { beat: 2, value: 0.9 }, { beat: 3, value: 0.9 }, { beat: 3, value: 0.5 }]);
    // Drawn over again, a step goes back without leaving points behind.
    expect(drawStep(out, 2.5, 1, 0.5, 16)).toEqual([{ beat: 0, value: 0.5 }, { beat: 3, value: 0.5 }]);
  });

  it('makes every shape inside 0 to 1, in order, over the stretch asked for', () => {
    for (const shape of LINE_SHAPES) {
      const out = shapePoints(shape, 4, 12, 0.25, 0.75, 3);
      expect(out[0]!.beat, shape).toBe(4);
      expect(out[out.length - 1]!.beat, shape).toBe(12);
      out.forEach((p, i) => { expect(p.value).toBeGreaterThanOrEqual(0); expect(p.value).toBeLessThanOrEqual(1); if (i) expect(p.beat).toBeGreaterThanOrEqual(out[i - 1]!.beat); });
    }
    const sine = shapePoints('sine', 0, 4, 0, 0);
    for (let b = 0; b <= 4; b += 0.05) expect(Math.abs(lineAt(sine, b) - (0.5 + 0.5 * Math.sin((b / 2) * Math.PI)))).toBeLessThan(0.02);
    expect(shapePoints('rise', 0, 4, 0.2, 0.9)[0]!.value).toBe(0.2);
  });

  it('takes a stretch to paste elsewhere, jumps and all', () => {
    const steps: LinePoint[] = [{ beat: 0, value: 0 }, { beat: 4, value: 0 }, { beat: 4, value: 1 }, { beat: 8, value: 1 }, { beat: 8, value: 0.5 }];
    const cut = takeStretch(steps, 2, 6);
    expect(cut).toEqual([{ beat: 0, value: 0 }, { beat: 2, value: 0 }, { beat: 2, value: 1 }, { beat: 4, value: 1 }]);
    const bent = takeStretch(line, 2, 10);
    for (let b = 0; b <= 8; b += 0.25) expect(Math.abs(lineAt(bent, b) - lineAt(line, b + 2))).toBeLessThan(0.01);
  });

  it('simplifies a recorded wiggle to a few points without leaving it, bends included', () => {
    const played = Array.from({ length: 200 }, (_, i) => ({ beat: i / 20, value: (i / 199) ** 3 }));
    const out = simplify(played, 0.02);
    expect(out.length).toBeLessThan(5);
    expect(out.some((p) => p.curve)).toBe(true);
    expect(far(out, played, 0, 9.95)).toBeLessThanOrEqual(0.021);
    const square = shapePoints('square', 0, 4, 0, 0, 4);
    expect(simplify(square, 0.02)).toEqual(tidy(square));
  });
});
