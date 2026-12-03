import { describe, expect, it } from 'vitest';
import { addMarker, frameAt, markersOf, moveMarker, removeMarker } from './studio-warp';
import type { ClipAudio } from './song-format';

const rate = 48000;
const clip = (a: Partial<ClipAudio>): ClipAudio => ({ file: 'a.wav', warp: true, ...a });

describe('warp markers pin the file to the clip’s beats', () => {
  it('with none, a warped clip plays from its offset at its own tempo', () => {
    const a = clip({ bpm: 90, offset: 0.5 });
    expect(frameAt(a, 0, rate, 120)).toBeCloseTo(24000);
    expect(frameAt(a, 2, rate, 120)).toBeCloseTo(24000 + 2 * (60 / 90) * rate);
  });

  it('an unwarped clip plays at the song’s tempo', () => {
    expect(frameAt(clip({ warp: false, bpm: 90 }), 4, rate, 120)).toBeCloseTo(4 * 0.5 * rate);
  });

  it('between two markers the file is stretched, and the stretch carries on either side', () => {
    const a = clip({ markers: [{ beat: 0, sample: 0 }, { beat: 4, sample: 96000 }] });
    expect(frameAt(a, 2, rate, 120)).toBeCloseTo(48000);
    expect(frameAt(a, 6, rate, 120)).toBeCloseTo(144000);
    expect(frameAt(a, -1, rate, 120)).toBeCloseTo(-24000);
  });

  it('adding the first marker also pins the start, and moves nothing', () => {
    const a = clip({ bpm: 120 });
    const markers = addMarker(a, 2, rate, 120);
    expect(markers).toEqual([{ beat: 0, sample: 0 }, { beat: 2, sample: 48000 }]);
    expect(frameAt({ ...a, markers }, 3, rate, 120)).toBeCloseTo(frameAt(a, 3, rate, 120));
  });

  it('a moved marker stays a sixty-fourth note clear of its neighbours', () => {
    const list = [{ beat: 0, sample: 0 }, { beat: 2, sample: 48000 }, { beat: 4, sample: 96000 }];
    expect(moveMarker(list, 1, 10)[1]!.beat).toBeCloseTo(4 - 1 / 16);
    expect(moveMarker(list, 1, -3)[1]!.beat).toBeCloseTo(1 / 16);
    expect(moveMarker(list, 2, 8)[2]!.beat).toBe(8);
  });

  it('markers are kept in beat order without doubles, and one comes out', () => {
    const a = clip({ markers: [{ beat: 3, sample: 1 }, { beat: 1, sample: 2 }, { beat: 1, sample: 3 }] });
    expect(markersOf(a).map((m) => m.beat)).toEqual([1, 3]);
    expect(removeMarker(a.markers!, 0)).toEqual([{ beat: 3, sample: 1 }]);
  });
});
