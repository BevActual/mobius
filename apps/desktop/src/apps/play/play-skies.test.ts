import { expect, test } from 'vitest';
import { LIGHTS, lightOf } from './play-format';
import { inPlaceOf, realSky, skyOf, SKIES, sunFrom } from './play-skies';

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
