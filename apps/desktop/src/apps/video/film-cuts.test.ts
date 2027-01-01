import { describe, expect, it } from 'vitest';
import { cutLength, parseCut, writeCut, type Cut, type Shot } from '../../common/media/cut-format';
import { MOST_SHOTS, movedTo, pausesIn, talking, takeOut, withRoom, type Span } from './film-cuts';

const shot = (id: string, from: number, to: number, more: Partial<Shot> = {}): Shot => ({ id, clip: 'talk.mp4', in: from, out: to, title: '', ...more });
const film = (shots: Shot[], more: Partial<Cut> = {}): Cut => ({ version: 1, shots, ...more });

describe('the pauses in a shot', () => {
  it('are where nobody is heard, its two ends included, and only when long enough', () => {
    expect(pausesIn(shot('s1', 1, 12), [[2, 4], [4.2, 6], [7, 9]])).toEqual([[1, 2], [6, 7], [9, 12]]);
  });
  it('are none in a shot nobody speaks in', () => { expect(pausesIn(shot('s1', 0, 9), [])).toEqual([]); });
  it('are listened for in shots with their sound on, or in the chosen one', () => {
    const cut = film([shot('s1', 0, 1), shot('s2', 0, 1, { volume: 0 }), shot('s3', 0, 1, { card: '#000000', clip: '' }), shot('s4', 0, 1)]);
    expect(talking(cut, null).map((s) => s.id)).toEqual(['s1', 's4']);
    expect(talking(cut, 's4').map((s) => s.id)).toEqual(['s4']);
    expect(talking(cut, 's2')).toEqual([]);
  });
  it('are the longest ones when the film has not room for them all', () => {
    const cut = film(Array.from({ length: MOST_SHOTS - 1 }, (_, i) => shot(`s${i + 1}`, 0, 10)));
    expect([...withRoom(cut, new Map<string, Span[]>([['s1', [[1, 2]]], ['s2', [[1, 4]]]]))]).toEqual([['s2', [[1, 4]]]]);
  });
});

describe('taking stretches out of the film', () => {
  it('leaves the rest as shots in order, each with an id of its own, and says how much went', () => {
    const got = takeOut(film([shot('s1', 0, 10), shot('s2', 0, 5)]), new Map<string, Span[]>([['s1', [[0, 1], [4, 6]]]]));
    expect(got.cut.shots.map((s) => [s.id, s.in, s.out])).toEqual([['s1', 1, 4], ['s4', 6, 10], ['s2', 0, 5]]);
    expect(got.gone).toBeCloseTo(3);
    expect(got.pieces.map((p) => [p.of, p.was])).toEqual([['s1', 1], ['s1', 6], ['s2', 10]]);
    expect(parseCut(writeCut(got.cut)).shots).toEqual(got.cut.shots);
  });
  it('keeps how the shot comes in and goes out at its ends, its title on every piece, and runs its move on through them', () => {
    const s = shot('s1', 0, 10, { title: 'Ana', fadeIn: 1, dissolve: 0.5, fadeOut: 2, move: 'in', volume: 0.5 });
    const [a, b] = takeOut(film([s]), new Map<string, Span[]>([['s1', [[4, 6]]]])).cut.shots as [Shot, Shot];
    expect(a).toMatchObject({ title: 'Ana', fadeIn: 1, dissolve: 0.5, volume: 0.5 });
    expect(a.fadeOut).toBeUndefined();
    expect(b).toMatchObject({ title: 'Ana', fadeOut: 2, volume: 0.5 });
    expect(b.fadeIn ?? b.dissolve).toBeUndefined();
    expect(a.move ?? b.move).toBeUndefined();
    expect(a.points).toEqual(b.points);
    expect(a.points!.map((p) => p.at)).toEqual([0, 10]);
  });
  it('keeps captions, sounds and clips over the shots on their moments, at the shot’s speed', () => {
    const cut = film([shot('s1', 0, 20, { speed: 2 })], {
      captions: [{ id: 'c1', at: 0, end: 2, text: 'Hello' }, { id: 'c2', at: 3.2, end: 3.8, text: 'In the pause' }, { id: 'c3', at: 6, end: 8, text: 'After' }],
      sounds: [{ id: 'a1', clip: 'ding.wav', at: 7, in: 0, out: 1, volume: 1 }],
      overlays: [{ id: 'v1', clip: 'map.mp4', at: 4, in: 0, out: 2, place: 'full', volume: 0 }],
    });
    // Six to ten seconds of the clip are three to five of the film.
    const { cut: next } = takeOut(cut, new Map<string, Span[]>([['s1', [[6, 10]]]]));
    expect(cutLength(next)).toBeCloseTo(8);
    expect(next.captions!.map((c) => [c.at, c.end])).toEqual([[0, 2], [3, 3.6], [4, 6]]);
    expect(next.sounds![0]!.at).toBe(5);
    expect(next.overlays![0]!.at).toBe(3);
  });
  it('leaves the film alone when there is nothing to take, and does not leave slivers', () => {
    const cut = film([shot('s1', 0, 10)]);
    expect(takeOut(cut, new Map()).cut).toBe(cut);
    expect(takeOut(cut, new Map<string, Span[]>([['s1', [[0.05, 4], [4.05, 6]]]])).cut.shots.map((s) => [s.in, s.out])).toEqual([[6, 10]]);
  });
  it('keeps the playhead on the same picture', () => {
    const { cut, pieces } = takeOut(film([shot('s1', 0, 10)]), new Map<string, Span[]>([['s1', [[2, 5]]]]));
    expect([1, 3, 6, 10].map((t) => movedTo(pieces, cut, t))).toEqual([1, 2, 3, 7]);
  });
});
