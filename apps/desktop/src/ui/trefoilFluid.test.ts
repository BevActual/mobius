import { describe, expect, it } from 'vitest';
import type { TrefoilMode } from './trefoil';
import { fluidRests, fluidStart, fluidStep, type FluidState } from './trefoilFluid';

/** The mark `seconds` later, at 30 pictures a second. */
function later(s: FluidState, mode: TrefoilMode, voice: number, seconds: number): FluidState {
  for (let i = 0; i < seconds * 30; i++) s = fluidStep(s, mode, voice, 1 / 30);
  return s;
}

describe('when the living mark need not be drawn again', () => {
  it('rests while Mobius only listens, and in every mode without a travelling light', () => {
    for (const mode of ['rest', 'listening', 'waiting', 'stopped'] as const) expect(fluidRests(fluidStart(mode), 0), mode).toBe(true);
  });

  it('never rests while Mobius works', () => {
    for (const mode of ['thinking', 'reading', 'searching', 'writing', 'working'] as const) expect(fluidRests(later(fluidStart(mode), mode, 0, 10), 0), mode).toBe(false);
  });

  it('moves with the voice, and rests again soon after it', () => {
    const quiet = fluidStart('listening');
    expect(fluidRests(quiet, 0.6)).toBe(false);
    const loud = later(quiet, 'listening', 0.6, 1);
    expect(fluidRests(loud, 0.6)).toBe(true);
    expect(fluidRests(loud, 0)).toBe(false);
    expect(fluidRests(later(loud, 'listening', 0, 3), 0)).toBe(true);
  });

  it('finishes its trip round when the work is done, then rests', () => {
    const working = later(fluidStart('working'), 'working', 0, 1);
    expect(fluidRests(later(working, 'done', 0, 0.5), 0)).toBe(false);
    expect(fluidRests(later(working, 'done', 0, 5), 0)).toBe(true);
  });
});
