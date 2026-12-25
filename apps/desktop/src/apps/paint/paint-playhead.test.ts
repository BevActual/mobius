import { describe, expect, it } from 'vitest';
import { createPlayhead } from './paint-playhead';

/** A playhead on a clock the test turns. */
function stepped() {
  let next: ((now: number) => void) | null = null, now = 0;
  const p = createPlayhead((run) => { next = run; return 1; }, () => { next = null; });
  const wait = (ms: number) => { now += ms; const run = next; next = null; run?.(now); };
  return { p, wait };
}

describe('the playhead', () => {
  it('plays by the clock, skipping over what a slow frame missed, and loops', () => {
    const { p, wait } = stepped();
    p.play(() => ({ fps: 10, length: 6, loop: true }), () => {});
    wait(0); wait(100); expect(p.frame).toBe(2);
    wait(50); expect(p.frame).toBe(2);
    wait(50); expect(p.frame).toBe(3);
    wait(300); expect(p.frame).toBe(6);
    wait(200); expect(p.frame).toBe(2);
  });

  it('stops on the last frame when it does not loop, and starts again from the first', () => {
    const { p, wait } = stepped();
    let ends = 0;
    const how = () => ({ fps: 10, length: 3, loop: false });
    p.play(how, () => { ends += 1; });
    wait(0); wait(500);
    expect([p.frame, p.playing, ends]).toEqual([3, false, 1]);
    p.play(how, () => {});
    expect([p.frame, p.playing]).toEqual([1, true]);
  });

  it('stops when there is no animation any more', () => {
    const { p, wait } = stepped();
    let on = true;
    p.play(() => (on ? { fps: 10, length: 3, loop: true } : null), () => {});
    wait(0); on = false; wait(100);
    expect(p.playing).toBe(false);
  });
});
