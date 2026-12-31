// Beat Shaper's lanes in the window: what each one is called, where it leaves the sound alone, and curves to start from.
// Points run 0 to 1 along one round, values 0 to 1, as the song keeps them and the engine reads them (mobius-audio shaper.rs).
import { shapePoints } from '../../ui/automation-line';
import type { AutoPoint, ShaperLane } from './song-format';

export const SHAPER_NAMES: Record<ShaperLane, string> = { volume: 'Volume', filter: 'Filter', pan: 'Pan', width: 'Width', drive: 'Drive', time: 'Time' };
/** Where a lane with nothing drawn leaves the sound: Time's is a line from corner to corner, each moment as it comes. */
export const SHAPER_REST: Record<Exclude<ShaperLane, 'time'>, number> = { volume: 1, filter: 0.5, pan: 0.5, width: 0.5, drive: 0 };
export const TIME_REST: AutoPoint[] = [{ beat: 0, value: 0 }, { beat: 1, value: 1 }];
/** Whether a Time line plays each moment as it comes. */
export const timeAtRest = (points: readonly AutoPoint[]) => points.length === 2 && points.every((p, i) => p.beat === i && p.value === i) && !points[0]!.curve;

const at = (beat: number, value: number, curve?: number): AutoPoint => ({ beat, value, ...(curve ? { curve } : {}) });
/** `n` equal steps, each played by `step` from its start to its end. */
const steps = (n: number, step: (from: number, to: number, i: number) => AutoPoint[]) => Array.from({ length: n }, (_, i) => step(i / n, (i + 1) / n, i)).flat();
/** On for the steps marked x, off for the rest. */
const gate = (pattern: string) => steps(pattern.length, (from, to, i) => { const v = pattern[i] === 'x' ? 1 : 0; return [at(from, v), at(from + (to - from) * 0.75, v), at(from + (to - from) * 0.75, 0), at(to, 0)]; });
/** Up to three quarters of the way along by `turns` of a wave around the middle. */
const wave = (turns: number) => shapePoints('sine', 0, 1, 0.5, 0.5, turns) as AutoPoint[];

export const READY_CURVES = {
  volume: {
    Duck: [at(0, 0, 0.3), at(0.6, 1)],
    Gate: gate('x.xx.xx.xx.xx.xx'.slice(0, 16)),
    'Four chops': gate('xxxx'),
    Swell: [at(0, 0, -0.4), at(1, 1)],
    Pluck: [at(0, 1, 0.5), at(1, 0)],
    Wobble: wave(2),
  },
  filter: {
    'Open up': [at(0, 0.1), at(1, 0.5)],
    'Close down': [at(0, 0.5), at(1, 0.1)],
    Wah: [at(0, 0.15), at(0.35, 0.45), at(1, 0.15)],
    'Thin out': [at(0, 0.5), at(1, 0.9)],
    Steps: steps(8, (from, to, i) => { const v = [0.2, 0.38, 0.26, 0.45, 0.2, 0.42, 0.3, 0.5][i]!; return [at(from, v), at(to, v)]; }),
  },
  pan: {
    'Side to side': wave(1),
    'Left, right': [at(0, 0.1), at(0.5, 0.1), at(0.5, 0.9), at(1, 0.9)],
    'Across once': [at(0, 0), at(1, 1)],
  },
  width: {
    'Open out': [at(0, 0), at(1, 1)],
    'Close in': [at(0, 1), at(1, 0)],
    'Narrow on the beat': [at(0, 0), at(0.25, 0), at(0.5, 1)],
  },
  drive: {
    'Push up': [at(0, 0, -0.3), at(1, 1)],
    'Bite on the beat': [at(0, 0.8, 0.4), at(0.5, 0)],
    'Every other': [at(0, 0), at(0.5, 0), at(0.5, 0.7), at(1, 0.7)],
  },
  time: {
    // The first quarter four times; then halves of it, each half as long, as a drum fill rolls.
    Stutter: steps(4, (from, to) => [at(from, 0), at(to, 0.25)]),
    Roll: [at(0, 0), at(0.5, 0.5), at(0.5, 0), at(0.75, 0.25), ...[0.75, 0.875].flatMap((from) => [at(from, 0), at(from + 0.125, 0.125)])],
    'Turn back': [at(0, 0), at(0.5, 0.5), at(1, 0)],
    // Slower and slower to a stand: half as far as it would have gone.
    'Slow stop': Array.from({ length: 13 }, (_, i) => { const t = i / 12; return at(Math.round(t * 1e6) / 1e6, Math.round((t - (t * t) / 2) * 1e6) / 1e6); }),
    'Half speed': [at(0, 0), at(1, 0.5)],
  },
} satisfies Record<ShaperLane, Record<string, AutoPoint[]>>;
