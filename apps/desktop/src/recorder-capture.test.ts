import { describe, expect, it } from 'vitest';
import { clicksIn, partRect, RecordedTime, whyNot } from './recorder-capture';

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
