import { describe, expect, it } from 'vitest';
import { cutLength, parseCut, writeCut } from '../../common/media/cut-format';
import { framingAt } from '../../common/media/cut-points';
import { filmFrom, firstWords, lengthWords, pauseWords, pausesOfRecording, zoomPoints, zoomsOf } from './recorder-film';

const click = (at: number, x = 0.2, y = 0.3) => ({ at, x, y });

describe('zooms where the mouse was pressed', () => {
  it('goes in just before a press, stays, and comes back out', () => {
    const points = zoomPoints(zoomsOf([click(5)], 20));
    expect(framingAt(points, 0).zoom).toBe(1);
    expect(framingAt(points, 5).zoom).toBeCloseTo(1.8);
    expect(framingAt(points, 6).zoom).toBeCloseTo(1.8);
    expect(framingAt(points, 10).zoom).toBe(1);
  });
  it('stays in between presses close together, and moves to the next', () => {
    const zooms = zoomsOf([click(5), click(7, 0.8, 0.8)], 20);
    expect(zooms).toHaveLength(1);
    const points = zoomPoints(zooms);
    for (let t = 5; t < 8; t += 0.1) expect(framingAt(points, t).zoom).toBeGreaterThan(1.7);
    expect(framingAt(points, 7).x).toBeGreaterThan(0.7);
  });
  it('is two zooms for presses far apart, whole in between', () => {
    const points = zoomPoints(zoomsOf([click(5), click(12)], 20));
    expect(framingAt(points, 9).zoom).toBe(1);
    expect(points.map((p) => p.at)).toEqual([...points.map((p) => p.at)].sort((a, b) => a - b));
  });
  it('leaves the press that stopped the recording alone', () => {
    expect(zoomsOf([click(19.8)], 20)).toEqual([]);
  });
  it('never has more points than a shot holds', () => {
    const many = Array.from({ length: 200 }, (_, i) => click(1 + i * 4, (i % 10) / 10, 0.5));
    const cut = filmFrom({ kind: 'screen', clips: ['Screen.webm'], about: { clicks: many } }, 900);
    expect(parseCut(writeCut(cut)).shots[0]!.points).toEqual(cut.shots[0]!.points);
  });
});

describe('the finished film', () => {
  const about = { spoken: [[1, 3], [6, 9]] as [number, number][], said: [{ start: 1, end: 3, text: 'Hello' }, { start: 6, end: 9, text: 'Again' }], film: { pauses: true, captions: true } };
  it('cuts the pauses, and the camera and the captions stay with the picture', () => {
    const cut = filmFrom({ kind: 'screen', clips: ['Screen.webm', 'Camera.webm'], about }, 10);
    expect(cut.shots.length).toBe(2);
    expect(cutLength(cut)).toBeLessThan(6.1);
    expect(cut.overlays!.map((o) => [o.in, o.out])).toEqual(cut.shots.map((s) => [s.in, s.out]));
    expect(cut.overlays![1]!.at).toBeCloseTo(cutLength({ version: 1, shots: [cut.shots[0]!] }));
    expect(cut.captions!.map((c) => c.text)).toEqual(['Hello', 'Again']);
    expect(cut.captions![1]!.at).toBeLessThan(cutLength(cut));
    expect(cut.background).toBe('sunset');
  });
  it('is kept in a file and read back the same', () => {
    const cut = filmFrom({ kind: 'screen', clips: ['Screen.webm', 'Camera.webm'], about: { ...about, clicks: [click(2)] } }, 10);
    expect(parseCut(writeCut(cut))).toEqual(cut);
  });
  it('is the whole recording with everything off', () => {
    const cut = filmFrom({ kind: 'screen', clips: ['Screen.webm', 'Camera.webm'], about: { ...about, clicks: [click(2)], film: { zoom: false, camera: 'off', background: 'none' } } }, 10);
    expect(cut).toEqual({ version: 1, shots: [{ id: 's1', clip: 'Screen.webm', in: 0, out: 10, title: '' }] });
  });
  it('has no background, zoom or corner for a camera or a voice', () => {
    for (const kind of ['camera', 'voice'] as const) {
      const cut = filmFrom({ kind, clips: ['Camera.webm'], about: { clicks: [click(2)] } }, 10);
      expect([cut.background, cut.overlays, cut.shots[0]!.points]).toEqual([undefined, undefined, undefined]);
    }
  });
});

it('says what it did in words', () => {
  expect(pauseWords(pausesOfRecording({ spoken: [[0, 3], [6, 9]] }, 9))).toBe('1 pause, 3 seconds');
  expect(pauseWords([])).toBe('No pauses found');
  expect(firstWords([{ start: 0, end: 1, text: 'Start with only' }, { start: 1, end: 2, text: 'the piano' }], 18)).toBe('Start with only…');
  expect([lengthWords(32), lengthWords(125), lengthWords(3725)]).toEqual(['0:32', '2:05', '1:02:05']);
});
