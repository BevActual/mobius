import { expect, test } from 'vitest';
import type { GameFile } from './play-format';
import { WAYS, setWay, weightOf } from './play-ways';

test('someone is given a way to move, and has their own moves again', () => {
  const texts = { 'kinds/ada.json': '{"version":1,"name":"Ada","look":{"model":"models/ada.glb"}}' };
  const given = setWay(texts, 'ada', WAYS[1]!.id);
  expect(JSON.parse(given['kinds/ada.json']!).look).toEqual({ model: 'models/ada.glb', way: WAYS[1]!.id });
  expect(JSON.parse(setWay({ ...texts, ...given } as typeof texts, 'ada', null)['kinds/ada.json']!).look).toEqual({ model: 'models/ada.glb' });
});
test('each way has a picture of someone who moves like that', () => {
  const pictures = Object.keys(import.meta.glob('../../assets/ways/*.webp')).map((p) => p.slice(p.lastIndexOf('/') + 1, -5)).sort();
  expect(pictures).toEqual(WAYS.map((w) => w.id).sort());
});
test('how heavy one is, is the nearest word for it', () => {
  const quick = (q?: number) => weightOf({ name: '', play: '', start: [0, 0, 0], ...(q ? { moves: { quick: q } } : null) } as GameFile);
  expect([quick(), quick(30), quick(11), quick(3)]).toEqual([38, 38, 10, 5.5]);
});
