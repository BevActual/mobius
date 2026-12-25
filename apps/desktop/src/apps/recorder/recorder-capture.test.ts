import { afterEach, describe, expect, it, vi } from 'vitest';
import { clicksIn, partRect, RecordedTime, Track, whyNot } from './recorder-capture';

describe('recorded time', () => {
  it('leaves pauses out, for the clock and for presses', () => {
    const t = new RecordedTime(1000);
    t.pause(4000);
    t.resume(9000);
    expect(t.total(10_000)).toBe(4000);
    expect([t.at(500), t.at(2000), t.at(6000), t.at(9500)]).toEqual([null, 1000, null, 3500]);
    t.pause(10_000);
    t.pause(12_000);
    expect([t.total(20_000), t.at(9500), t.at(11_000)]).toEqual([4000, 3500, null]);
  });
});

it('keeps presses that were in the part recorded, where they are in it', () => {
  const t = new RecordedTime(100);
  const clicks = [{ at: 1100, x: 0.5, y: 0.5 }, { at: 2100, x: 0.1, y: 0.5 }];
  expect(clicksIn(clicks, t, 0)).toEqual([{ at: 1, x: 0.5, y: 0.5 }, { at: 2, x: 0.1, y: 0.5 }]);
  expect(clicksIn(clicks, t, 0, { x: 0.25, y: 0.25, w: 0.5, h: 0.5 })).toEqual([{ at: 1, x: 0.5, y: 0.5 }]);
});

it('cuts a part on even points and inside the picture', () => {
  expect(partRect({ x: 0.1, y: 0.1, w: 0.333, h: 0.333 }, 1366, 768)).toEqual({ x: 136, y: 76, width: 454, height: 254 });
  expect(partRect({ x: 0.9, y: 0.9, w: 0.5, h: 0.5 }, 1000, 1000)).toEqual({ x: 900, y: 900, width: 100, height: 100 });
});

it('says why something could not be recorded', () => {
  expect(whyNot(Object.assign(new Error('x'), { name: 'NotFoundError' }), 'camera')).toBe('No camera was found.');
  expect(whyNot(new Error('x'), 'microphone')).toBe('The microphone could not be used.');
});

describe('the end of a recording', () => {
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

  /** A recorder on a slow computer, as Chromium's is: pictures come out one every 300 ms, and `stop` drops the rest. */
  class Slow extends EventTarget {
    state = 'recording';
    ondataavailable: ((e: { data: Blob }) => void) | null = null;
    private out = '';
    private readonly timer = setInterval(() => { if (this.waiting) { this.out += this.waiting[0]!; this.waiting = this.waiting.slice(1); } }, 300);
    constructor(public waiting: string) { super(); }
    pause() { this.state = 'paused'; }
    requestData() { this.ondataavailable?.({ data: new Blob([this.out]) }); this.out = ''; }
    stop() { clearInterval(this.timer); this.state = 'inactive'; this.requestData(); this.dispatchEvent(new Event('stop')); }
  }
  const ended = async (waiting: string) => {
    vi.useFakeTimers();
    let kept = '';
    vi.stubGlobal('window', { setTimeout, mobius: { recordings: { append: (_name: string, _file: string, at: number, data: string) => { expect(at).toBe(kept.length); kept += atob(data); return Promise.resolve({ ok: true, bytes: kept.length }); } } } });
    const recorder = new Slow(waiting), from = performance.now();
    const end = new Track('One', 'Screen.webm', recorder as unknown as MediaRecorder, () => undefined).end().then(() => performance.now() - from);
    await vi.advanceTimersByTimeAsync(20_000);
    return { kept, took: await end };
  };

  it('waits for the pictures that were still to be written', async () => {
    expect((await ended('abcde')).kept).toBe('abcde');
  });
  it('is soon over when there are none, and never waits long', async () => {
    expect((await ended('')).took).toBeLessThanOrEqual(600);
    const slow = await ended('x'.repeat(100));
    expect(slow.took).toBeLessThanOrEqual(10_200);
    expect(slow.kept.length).toBeGreaterThan(25);
  });
});
