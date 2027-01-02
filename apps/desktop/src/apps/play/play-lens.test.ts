import { expect, test } from 'vitest';
import { changeFile, type Texts } from './play-format';
import { blurWords, brightWords, lensWith } from './play-lens';

test('a lens says only what is not as usual', () => {
  expect(lensWith(undefined, { look: 'golden', much: 1 })).toEqual({ look: 'golden' });
  expect(lensWith({ look: 'golden', much: 0.5, grain: 0.2 }, { look: undefined })).toEqual({ grain: 0.2 });
  expect(lensWith({ focus: 'you', blur: 0.8 }, { focus: undefined })).toBeUndefined();
  expect(lensWith({ adapts: false }, { adapts: true })).toBeUndefined();
  expect(lensWith(undefined, { focus: 4, blur: 0.4 })).toEqual({ focus: 4 });
});
test('how bright and how soft it is, in words', () => {
  expect([-2, -1, -0.3, 0, 0.5, 1, 3].map(brightWords)).toEqual(['Much darker', 'Darker', 'A little darker', 'As it is', 'A little brighter', 'Brighter', 'Much brighter']);
  expect([0.1, 0.4, 0.7, 1].map(blurWords)).toEqual(['A little soft', 'Soft', 'Very soft', 'Dreamy']);
});
test('a lens taken away in another level is gone from the game', () => {
  const texts = { 'game.json': '{"name":"A","play":"a","start":[0,0,0],"lens":{"grain":1}}', 'levels/two/level.json': '{"name":"Two","start":[1,0,0]}' } as Texts;
  const patch = changeFile(texts, (f) => { delete f.lens; }, 'two');
  expect(Object.keys(patch)).toEqual(['game.json']);
  expect(JSON.parse(patch['game.json']!)).toEqual({ name: 'A', play: 'a', start: [0, 0, 0] });
});
