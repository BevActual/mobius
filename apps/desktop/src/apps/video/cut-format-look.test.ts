import { describe, expect, it } from 'vitest';
import { clipTimeAt, cutLength, fadeAt, locate, lookFilter, musicGain, parseCut, shapeRatio, shotLength, titleBox, writeCut, type Shot } from '../../common/media/cut-format';
import { splitAt } from './video-view';
import { groundFrom } from '../../common/media/video-title';
import { exportSize } from '../../common/media/video-export';

const shot = (o: Partial<Shot> = {}): Shot => ({ id: 's1', clip: 'a.mp4', in: 2, out: 8, title: '', ...o });

describe('speed', () => {
  it('makes a shot shorter or longer in the film, and maps film time to clip time', () => {
    expect(shotLength(shot({ speed: 2 }))).toBe(3);
    expect(shotLength(shot({ speed: 0.5 }))).toBe(12);
    expect(clipTimeAt(shot({ speed: 2 }), 1)).toBe(4);
    const cut = { version: 1 as const, shots: [shot({ speed: 2 }), shot({ id: 's2', in: 0, out: 4 })] };
    expect(cutLength(cut)).toBe(7);
    expect(locate(cut, 4)).toEqual({ index: 1, clipTime: 1 });
  });
  it('splits a fast shot at the right clip time, the fade in on the first part and the fade out on the second', () => {
    const cut = { version: 1 as const, shots: [shot({ speed: 2, fadeIn: 1, fadeOut: 1 })] };
    const got = splitAt(cut, 1)!;
    expect(got.cut.shots.map((s) => [s.in, s.out, s.speed, s.fadeIn, s.fadeOut])).toEqual([[2, 4, 2, 1, undefined], [4, 8, 2, undefined, 1]]);
  });
});

describe('the file', () => {
  it('keeps the bars, the background and a round clip together', () => {
    const cut = parseCut(JSON.stringify({ version: 1, bars: true, background: 'dusk', shots: [{ id: 's1', clip: 'a.mp4', in: 0, out: 4, dissolve: 1, between: 'push' }], overlays: [{ id: 'v1', clip: 'b.mp4', at: 0, in: 0, out: 2, place: 'tr', volume: 0, round: true }] }));
    if ('problem' in cut) throw new Error('the cut could not be read');
    const again = parseCut(writeCut(cut));
    expect(again).toEqual(cut);
    expect(again).toMatchObject({ bars: true, background: 'dusk', overlays: [{ round: true }] });
  });
  it('keeps the new fields, drops defaults and nonsense, and writes back what it read', () => {
    const text = JSON.stringify({ version: 1, shots: [
      { id: 's1', clip: 'a.mp4', in: 0, out: 4, title: 'Hi', speed: 2, volume: 0, look: 'warm', adjust: { brightness: 120, contrast: 100, saturation: 80 }, fadeIn: 1, titleAt: 'top', titleSize: 'l' },
      { id: 's2', clip: 'b.mp4', in: 0, out: 4, speed: 1, volume: 1, look: 'sparkly', adjust: { brightness: 100, contrast: 100, saturation: 100 }, titleAt: 'side', speed2: 9 },
      { id: 's3', clip: 'c.mp4', in: 0, out: 4, speed: 99 },
    ], music: { clip: 'song.mp3', volume: 3 }, shape: '4:3' });
    const cut = parseCut(text);
    expect(cut.shots[0]).toEqual({ id: 's1', clip: 'a.mp4', in: 0, out: 4, title: 'Hi', speed: 2, volume: 0, look: 'warm', adjust: { brightness: 120, contrast: 100, saturation: 80 }, fadeIn: 1, titleAt: 'top', titleSize: 'l' });
    expect(cut.shots[1]).toEqual({ id: 's2', clip: 'b.mp4', in: 0, out: 4, title: '' });
    expect(cut.shots[2]!.speed).toBe(4);
    expect(cut.music).toEqual({ clip: 'song.mp3', volume: 1, fadeOut: 2 });
    expect(cut.shape).toBeUndefined();
    expect(parseCut(writeCut(cut))).toEqual(cut);
    expect(writeCut(parseCut(JSON.stringify({ version: 1, shots: [{ id: 's1', clip: 'a.mp4', in: 0, out: 1 }], shape: '9:16' })))).toContain('"shape": "9:16"');
  });
});

describe('look, fades, titles, music and shape', () => {
  it('turns a look into one CSS filter for the viewer and the export', () => {
    expect(lookFilter(shot())).toBe('none');
    expect(lookFilter(shot({ look: 'bw' }))).toBe('grayscale(1) contrast(1.08)');
    expect(lookFilter(shot({ adjust: { brightness: 120, contrast: 100, saturation: 50 } }))).toBe('brightness(1.2) saturate(0.5)');
  });
  it('fades from black at the start and to black at the end', () => {
    const s = shot({ fadeIn: 1, fadeOut: 2 });
    expect(fadeAt(s, 0)).toBe(1);
    expect(fadeAt(s, 0.5)).toBe(0.5);
    expect(fadeAt(s, 3)).toBe(0);
    expect(fadeAt(s, 5)).toBe(0.5);
    expect(fadeAt(shot(), 0)).toBe(0);
  });
  it('places titles and sizes them', () => {
    expect(titleBox(shot())).toEqual({ y: 0.82, size: 0.075 });
    expect(titleBox(shot({ titleAt: 'top', titleSize: 'l' }))).toEqual({ y: 0.16, size: 0.11 });
  });
  it('fades the music out over its last seconds', () => {
    const m = { clip: 'x.mp3', volume: 0.6, fadeOut: 2 };
    expect(musicGain(m, 0, 10)).toBe(0.6);
    expect(musicGain(m, 9, 10)).toBeCloseTo(0.3);
    expect(musicGain(m, 10, 10)).toBe(0);
  });
  it('makes a film of the chosen shape at its usual size', () => {
    expect(shapeRatio(undefined)).toBeNull();
    expect(exportSize(1280, 720, shapeRatio('9:16'))).toEqual({ width: 1080, height: 1920 });
    expect(exportSize(1280, 720, shapeRatio('1:1'))).toEqual({ width: 1080, height: 1080 });
    expect(exportSize(1280, 720, shapeRatio('16:9'))).toEqual({ width: 1920, height: 1080 });
  });
});

it('keeps a grade, a transition, a title\u2019s style and the cinema\u2019s bars, and drops what it does not know', () => {
  const shot = { id: 's1', clip: 'a.mp4', in: 0, out: 4, title: 'Cape', dissolve: 1, between: 'light', titleUnder: 'Two oceans', titleStyle: 'cinema', titleIn: 'spread', titleColor: '#ffb000', grade: { temp: 6, shadows: { h: 192, s: 46, l: -4 }, vignette: 26 } };
  const cut = parseCut(JSON.stringify({ version: 1, bars: true, shots: [shot] }));
  expect(cut.shots[0]).toEqual(shot);
  expect(cut.bars).toBe(true);
  expect(parseCut(writeCut(cut))).toEqual(cut);
  const odd = parseCut(JSON.stringify({ version: 1, bars: 'yes', shots: [{ ...shot, dissolve: 0, between: 'light', titleStyle: 'comic', titleIn: 'spin', titleColor: 'red', grade: { temp: 'hot' } }] }));
  expect(odd.shots[0]).toEqual({ id: 's1', clip: 'a.mp4', in: 0, out: 4, title: 'Cape', titleUnder: 'Two oceans' });
  expect(odd.bars).toBeUndefined();
});

describe('what is under a title', () => {
  const bits = (...parts: [number, number][]) => parts.flatMap(([n, v]) => Array.from({ length: n }, () => v));
  it('is mixed when enough of it is the shade the words would be', () => {
    expect(groundFrom(bits([100, 0.95]))).toMatchObject({ mixed: false });
    expect(groundFrom(bits([92, 0.95], [8, 0.1]))).toMatchObject({ mixed: true });
    // White words have a shadow: a few lights behind them are no trouble.
    expect(groundFrom(bits([92, 0.2], [8, 0.9]))).toMatchObject({ mixed: false });
    expect(groundFrom(bits([75, 0.2], [25, 0.9]))).toMatchObject({ mixed: true });
  });
});
