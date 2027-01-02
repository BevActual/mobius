import { expect, test } from 'vitest';
import { LIGHTS, lightOf } from './play-format';
import { atTime, clock, highAt, inPlaceOf, little, MADE, madeFrom, realSky, share, skyOf, SKIES, sunAt, sunFrom, timeFor } from './play-skies';

test('a real sky is as in its picture where the game says nothing else', () => {
  const day = SKIES.find((s) => s.id === 'clear-day')!;
  expect(skyOf({ real: 'clear-day', sun: { height: 12 } })).toMatchObject({ real: 'clear-day', top: day.top, clear: day.clear, sun: { ...day.sun, height: 12 } });
  expect(lightOf({ real: 'clear-day', clear: 90 })).toBe('clear-day');
  expect(realSky(LIGHTS[0]!.sky)).toBeUndefined();
  expect(skyOf(LIGHTS[2]!.sky)).toEqual({ ...LIGHTS[2]!.sky, bounces: true });
  expect(skyOf(undefined).clear).toBe(600);
});
test('light goes on not bouncing under another sky', () => {
  expect(inPlaceOf({ real: 'clear-day', bounces: false, clear: 90 }, { real: 'misty-morning' })).toEqual({ real: 'misty-morning', bounces: false });
  expect(inPlaceOf(undefined, { real: 'misty-morning' })).toEqual({ real: 'misty-morning' });
});
test('where the sun stands is said beside the way one faces', () => {
  expect([sunFrom(90), sunFrom(90, 90), sunFrom(0, 90), sunFrom(350, 5), sunFrom(200)]).toEqual(['Left', 'In front', 'Right', 'In front', 'Behind']);
});
test('a made sky has a time of day, which is how high its sun or moon stands', () => {
  expect([highAt(12), highAt(18), highAt(0)].map((v) => Math.round(v * 10) / 10)).toEqual([62, 0.6, 50]);
  for (const time of [7, 10.5, 14, 17.5, 20, 23, 2, 4.5]) expect(timeFor(highAt(time), time)).toBeCloseTo(time, 1);
  expect(['0', '12', '18.25', '24'].map((t) => clock(Number(t)))).toEqual(['12:00 AM', '12:00 PM', '6:15 PM', '12:00 AM']);
  // It goes round as the hours pass, and the moon stands where the sun was.
  expect(atTime({ made: { time: 12 }, sun: { from: 10 } }, 16)).toEqual({ made: { time: 16 }, sun: { from: 310 } });
  expect(atTime({ made: { time: 16 }, sun: { from: 310, height: 9 } }, 21)).toEqual({ made: { time: 21 }, sun: { from: 310 } });
  expect(atTime({ made: { time: 23 }, sun: { from: 100 } }, 1).sun).toEqual({ from: 70 });
});
test('the sun put somewhere by hand is a time of day, where the sky is made', () => {
  expect(sunAt({ real: 'clear-day' }, 300, 12)).toEqual({ real: 'clear-day', sun: { from: 300, height: 12 } });
  const put = sunAt({ made: { time: 15, clouds: 0.5 }, sun: { from: 20, height: 4 } }, 300, 30);
  expect(put).toEqual({ made: { time: put.made!.time, clouds: 0.5 }, sun: { from: 300 } });
  expect(highAt(put.made!.time!)).toBeCloseTo(30, 0);
});
test('a made sky is one of those to start from until it is changed', () => {
  expect(MADE.map((m) => madeFrom({ ...m.made, time: 9 }))).toEqual(MADE.map((m) => m.id));
  expect([madeFrom(undefined), madeFrom({ clouds: 0.1 }), lightOf({ made: {} })]).toEqual([null, null, null]);
  expect([share(0), share(0.05), share(0.5), share(1), little(0), little(0.1), little(1)]).toEqual(['None', 'A few', 'Some', 'Everywhere', 'None', 'A little', 'Thick'].map((w, i) => (i === 2 ? 'About half' : w)));
});
