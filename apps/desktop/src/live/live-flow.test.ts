import { describe, expect, it } from 'vitest';
import { spring } from './live-flow';
import { fluidColor, fluidDots, fluidLight, fluidStart, fluidStep, type FluidState } from '../ui/trefoilFluid';

const run = (s: FluidState, mode: FluidState['mode'], seconds: number, voice = 0) => {
  let now = s;
  for (let t = 0; t < seconds; t += 1 / 60) now = fluidStep(now, mode, voice, 1 / 60);
  return now;
};

describe('the bar changing shape', () => {
  it('starts where it was, ends where it goes and hardly overshoots', () => {
    expect(spring(0)).toBe(0);
    expect(spring(1)).toBe(1);
    const way = Array.from({ length: 101 }, (_, i) => spring(i / 100));
    expect(Math.max(...way)).toBeLessThan(1.02);
    // No jump at its end.
    expect(Math.abs(1 - way[99]!)).toBeLessThan(0.005);
  });
});

describe('the living mark', () => {
  it('never moves its shape: whatever Mobius does, it is the logo', () => {
    const at = (s: FluidState) => fluidDots(s).map((d) => [d.x, d.y, d.width, d.size]);
    const rest = at(fluidStart('rest'));
    expect(at(run(fluidStart('listening'), 'listening', 1, 1))).toEqual(rest);
    expect(at(run(fluidStart('rest'), 'working', 3))).toEqual(rest);
  });

  it('changes its light smoothly: no value jumps in a frame', () => {
    const working = run(fluidStart('rest'), 'working', 3);
    const next = fluidStep(working, 'waiting', 0, 1 / 60);
    const [a, b] = [fluidDots(working), fluidDots(next)];
    a.forEach((d, i) => expect(Math.abs(d.level - b[i]!.level)).toBeLessThan(0.08));
    expect(Math.abs(next.color - working.color)).toBeLessThan(0.08);
  });

  it('settles as the plain logo, evenly lit, when its work is done and while it waits for you', () => {
    for (const mode of ['done', 'waiting'] as const) {
      const s = run(run(fluidStart('listening'), 'working', 2), mode, 6);
      expect(s.color).toBeLessThan(0.01);
      for (const d of fluidDots(s)) expect(d.level).toBeCloseTo(0.9, 2);
    }
  });

  it('is brighter with the voice, quick to rise and slower to fall', () => {
    const quiet = run(fluidStart('listening'), 'listening', 1);
    const loud = run(quiet, 'listening', 0.2, 1);
    expect(fluidDots(loud)[0]!.level).toBeGreaterThan(fluidDots(quiet)[0]!.level + 0.3);
    expect(run(loud, 'listening', 0.15, 0).voice).toBeGreaterThan(0.4);
  });

  it('has one light and one seamless run of color', () => {
    expect(fluidLight(0.3, 0.3)).toBe(1);
    expect(fluidLight(0.8, 0.3)).toBeLessThan(0.01);
    const parts = (u: number) => fluidColor(u, 1, true).match(/[\d.]+/g)!.map(Number);
    parts(0.9999).forEach((n, i) => expect(Math.abs(n - parts(0)[i]!)).toBeLessThan(0.5));
  });
});
