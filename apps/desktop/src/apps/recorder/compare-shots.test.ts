import { expect, it } from 'vitest';
import { besideEachOther, differences, placesWords } from './compare-shots';

const plain = (width: number, height: number) => ({ width, height, data: new Uint8ClampedArray(width * height * 4).fill(200) });
const spot = (p: ReturnType<typeof plain>, x: number, y: number, w: number, h: number) => { for (let j = y; j < y + h; j++) p.data.fill(20, (j * p.width + x) * 4, (j * p.width + x + w) * 4); return p; };

it('finds each place where two pictures differ, the biggest first', () => {
  const a = plain(400, 240), b = spot(spot(spot(plain(400, 240), 16, 16, 20, 10), 44, 16, 20, 10), 200, 80, 120, 80);
  const found = differences(a, b);
  expect(found).toEqual([{ x: 0.5, y: 80 / 240, w: 0.3, h: 80 / 240 }, { x: 0.04, y: 16 / 240, w: 0.12, h: 16 / 240 }]);
  expect(differences(a, plain(400, 240))).toEqual([]);
  expect(differences(a, plain(400, 200))).toEqual([]);
  expect([0, 1, 2].map(placesWords)).toEqual(['They are the same', '1 place differs', '2 places differ']);
});

it('puts two pictures beside each other at one height', () => {
  expect(besideEachOther({ width: 1000, height: 500 }, { width: 600, height: 600 })).toEqual({ width: 1518, height: 500, a: { x: 0, y: 0, w: 1000, h: 500 }, b: { x: 1018, y: 0, w: 500, h: 500 } });
});
