import { expect, test } from 'vitest';
import './covers';
import { drawsItself } from './common/library/app-covers';
import { songCover } from './apps/music/song-cover';
import { homeCover } from './apps/rooms/home-cover';

const size = [480, 300] as const;
const shapes = (url: string | null) => decodeURIComponent(url ?? '').match(/<rect/g)?.length ?? 0;
const song = (pitches: number[]) => JSON.stringify({ version: 1, tempo: 112, key: 'A minor', bars: 4, tracks: [{ id: 't1', name: 'Keys', instrument: 'piano', volume: 0.8, notes: pitches.map((pitch, i) => ({ pitch, start: i * 2, length: 2, velocity: 0.7 })) }] });

test('songs and homes are drawn by their apps, and other files are not', () => {
  expect(drawsItself('studio/Songs/Night Drive.json')).toBe(true);
  expect(drawsItself('rooms/Homes/Flat.json')).toBe(true);
  expect(drawsItself('money/Home budget.json')).toBe(false);
  expect(drawsItself('studio/Songs/Night Drive.wav')).toBe(false);
});

test('a song shows its clip and each note, all inside the card', () => {
  const url = songCover(song([57, 60, 64, 67]), size);
  expect(shapes(url)).toBe(5);
  for (const [, x, y, w, h] of decodeURIComponent(url!).matchAll(/x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)"/g)) {
    expect(Number(x) + Number(w)).toBeLessThanOrEqual(480);
    expect(Number(y) + Number(h)).toBeLessThanOrEqual(300);
  }
  expect(decodeURIComponent(songCover(song([60, 60]), size)!)).not.toMatch(/NaN|Infinity/);
});

test('nothing to see is no picture, so the icon stays', () => {
  expect(songCover('{}', size)).toBeNull();
  expect(homeCover('', size)).toBeNull();
});
