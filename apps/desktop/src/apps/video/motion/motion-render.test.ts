import { describe, expect, it } from 'vitest';
import { parseCut } from '../../../common/media/cut-format';
import { cutWithClip, filmSize } from './motion-render';

describe('Motion into Video', () => {
  it('records at the stage size, at most 1920 on the long side, in even numbers', () => {
    expect(filmSize(1920, 1080)).toEqual({ width: 1920, height: 1080 });
    expect(filmSize(3840, 2160)).toEqual({ width: 1920, height: 1080 });
    expect(filmSize(1080, 1920)).toEqual({ width: 1080, height: 1920 });
    expect(filmSize(1001, 333)).toEqual({ width: 1002, height: 334 });
  });

  it('puts the film at the end of the cut for the whole animation, or starts a cut', () => {
    const one = parseCut(cutWithClip(null, 'Intro.webm', 4.5));
    expect(one.shots).toEqual([expect.objectContaining({ clip: 'Intro.webm', in: 0, out: 4.5, title: '' })]);
    const two = parseCut(cutWithClip(cutWithClip(null, 'a.mp4', 2), 'Intro.webm', 8));
    expect(two.shots.map((s) => [s.clip, s.out])).toEqual([['a.mp4', 2], ['Intro.webm', 8]]);
    expect(new Set(two.shots.map((s) => s.id)).size).toBe(2);
  });
});
