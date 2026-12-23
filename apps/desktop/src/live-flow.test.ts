import { describe, expect, it } from 'vitest';
import { spring } from './live-flow';
import { fluidDots, fluidHue, fluidLight, fluidStart, fluidStep, type FluidState } from './ui/trefoilFluid';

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
  it('flows from one thing to the next: no value jumps in a frame', () => {
    const working = run(fluidStart('rest'), 'working', 3);
    const next = fluidStep(working, 'waiting', 0, 1 / 60);
    for (const key of ['color', 'base', 'light', 'sway'] as const) expect(Math.abs(next[key] - working[key])).toBeLessThan(0.08);
    const [a, b] = [fluidDots(working), fluidDots(next)];
    a.forEach((d, i) => expect(Math.hypot(d.x - b[i]!.x, d.y - b[i]!.y)).toBeLessThan(0.03));
  });

  it('settles as the logo in ink, flat and even, after its work is done', () => {
    const done = run(run(fluidStart('listening'), 'working', 2), 'done', 6);
    expect(done.color).toBeLessThan(0.01);
    const [dots, rest] = [fluidDots(done), fluidDots(fluidStart('rest'))];
    dots.forEach((d, i) => expect(Math.hypot(d.x - rest[i]!.x, d.y - rest[i]!.y)).toBeLessThan(0.01));
    for (const d of rest) expect(d.width).toBe(1);
  });

  it('swells with the voice, quick to rise and slower to fall', () => {
    const quiet = run(fluidStart('listening'), 'listening', 1);
    const loud = run(quiet, 'listening', 0.15, 1);
    expect(loud.voice).toBeGreaterThan(0.9);
    expect(run(loud, 'listening', 0.15, 0).voice).toBeGreaterThan(0.4);
  });

  it('has one light and one seamless run of color', () => {
    expect(fluidLight(0.3, 0.3)).toBe(1);
    expect(fluidLight(0.8, 0.3)).toBeLessThan(0.01);
    expect(Math.abs(fluidHue(0.9999) - fluidHue(0))).toBeLessThan(1);
  });
});
