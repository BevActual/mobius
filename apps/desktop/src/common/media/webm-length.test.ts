import { describe, expect, it } from 'vitest';
import { recordFilm, wholeFilm } from './video-export';
import { webmSeconds } from './webm-length';

const box = (id: number[], ...body: number[]) => [...id, 0x40 | (body.length >> 8), body.length & 0xff, ...body];
/** One of unknown size, as a recorder writes what it hasn't finished. */
const open = (id: number[], ...body: number[]) => [...id, 0x01, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, ...body];
const block = (track: number, at: number) => box([0xa3], 0x80 | track, (at >> 8) & 0xff, at & 0xff, 0x80, 1, 2, 3);
/** A film as the window's recorder writes it: sound in track 1 and pictures in track 2, a second to a cluster. */
const film = (from: number, to: number, step = 40): Uint8Array<ArrayBuffer> => {
  const clusters: number[] = [];
  for (let s = 0; s * 1000 < to; s++) {
    const blocks = [...block(1, 0)];
    for (let t = 0; t < 1000; t += step) if (s * 1000 + t >= from && s * 1000 + t < to) blocks.push(...block(2, t));
    clusters.push(...open([0x1f, 0x43, 0xb6, 0x75], ...box([0xe7], ((s * 1000) >> 8) & 0xff, (s * 1000) & 0xff), ...blocks));
  }
  const track = (n: number, kind: number) => box([0xae], ...box([0xd7], n), ...box([0x83], kind));
  return new Uint8Array([...box([0x1a, 0x45, 0xdf, 0xa3], 0x42, 0x86, 0x81, 1), ...open([0x18, 0x53, 0x80, 0x67],
    ...box([0x15, 0x49, 0xa9, 0x66], ...box([0x2a, 0xd7, 0xb1], 0x0f, 0x42, 0x40)),
    ...box([0x16, 0x54, 0xae, 0x6b], ...track(1, 2), ...track(2, 1)), ...clusters)]);
};
const webm = (bytes: Uint8Array<ArrayBuffer>) => new Blob([bytes], { type: 'video/webm' });

describe('a WebM film’s length', () => {
  it('is how long its pictures play, not its sound', () => {
    expect(webmSeconds(film(0, 6000))).toBeCloseTo(6, 3);
    expect(webmSeconds(film(3400, 6000))).toBeCloseTo(2.6, 3);
  });

  it('is not known for what is not a film, has no pictures, or is cut short before them', () => {
    expect(webmSeconds(new Uint8Array())).toBeNull();
    expect(webmSeconds(new TextEncoder().encode('not a film'))).toBeNull();
    expect(webmSeconds(film(9000, 6000))).toBeNull();
    expect(webmSeconds(film(0, 6000).slice(0, 60))).toBeNull();
  });

  it('makes a film that came out short once more, and never gives a short one back', async () => {
    const only = (mime: string) => mime.startsWith('video/webm');
    const tried: boolean[] = [];
    const late = (_f: unknown, again: boolean) => { tried.push(again); return wholeFilm(webm(film(again ? 0 : 3400, 6000)), 6); };
    expect((await recordFilm(only, late)).film.size).toBe(film(0, 6000).length);
    expect(tried).toEqual([false, true]);
    await expect(recordFilm(only, () => wholeFilm(webm(film(3400, 6000)), 6))).rejects.toThrow('2.6 seconds long instead of 6.0');
  });
});
