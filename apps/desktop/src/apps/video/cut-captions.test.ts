import { describe, expect, it } from 'vitest';
import { addCaption, captionAt, changeCaption, parseSrt, removeCaption, srtStamp, srtTime, toSrt, withCaptions } from './cut-captions';
import { moveAt, parseCut, writeCut, type Cut } from './cut-format';

const SRT = '\uFEFF1\r\n00:00:01,500 --> 00:00:04,000\r\n<i>Welcome</i> to the terrace.\r\n\r\n2\r\n00:00:04,000 --> 00:00:06,250 align:start\r\nTwo lines\r\nof words\r\n\r\nnot a caption\r\n';

describe('captions', () => {
  it('reads SubRip and WebVTT times and writes SubRip ones', () => {
    expect(srtTime('00:01:02,500')).toBe(62.5);
    expect(srtTime('01:02.5')).toBe(62.5);
    expect(srtTime('nonsense')).toBeNull();
    expect(srtStamp(3723.04)).toBe('01:02:03,040');
  });
  it('reads an .srt without its tags and settings, and writes one back', () => {
    const caps = parseSrt(SRT);
    expect(caps).toEqual([{ id: 'c1', at: 1.5, end: 4, text: 'Welcome to the terrace.' }, { id: 'c2', at: 4, end: 6.25, text: 'Two lines\nof words' }]);
    expect(parseSrt(toSrt(caps))).toEqual(caps);
    expect(parseSrt('WEBVTT\n\n00:01.000 --> 00:02.000\nHi\n')).toEqual([{ id: 'c1', at: 1, end: 2, text: 'Hi' }]);
  });
  it('are kept in the cut file in order, and the one showing is found by the film time', () => {
    let cut: Cut = { version: 1, shots: [] };
    cut = withCaptions(cut, parseSrt(SRT));
    const back = parseCut(writeCut(cut));
    expect(back.captions).toEqual(cut.captions);
    expect(captionAt(back, 1)).toBeNull();
    expect(captionAt(back, 2)?.id).toBe('c1');
    expect(captionAt(back, 4)?.id).toBe('c2');
    const added = addCaption(back, 0.5, 'First');
    expect(added.cut.captions![0]).toMatchObject({ id: added.id, at: 0.5, end: 1.5, text: 'First' });
    const moved = changeCaption(added.cut, added.id, { at: 10, end: 9 });
    expect(moved.captions!.at(-1)).toMatchObject({ id: added.id, at: 10, end: 10.2 });
    expect(removeCaption(removeCaption(removeCaption(moved, 'c1'), 'c2'), added.id).captions).toBeUndefined();
  });
});

describe('a slow move over a shot', () => {
  const shot = { id: 's1', clip: 'a.mp4', in: 0, out: 4, title: '' };
  it('pushes in and pans across without showing an edge, eased, and is kept in the file', () => {
    expect(moveAt(shot, 1)).toEqual({ scale: 1, x: 0, y: 0 });
    expect(moveAt({ ...shot, move: 'in' }, 0).scale).toBe(1);
    expect(moveAt({ ...shot, move: 'in' }, 4).scale).toBeCloseTo(1.12);
    expect(moveAt({ ...shot, move: 'out' }, 0).scale).toBeCloseTo(1.12);
    const pan = moveAt({ ...shot, move: 'left' }, 0);
    expect(Math.abs(pan.x)).toBeLessThanOrEqual((pan.scale - 1) / 2 + 1e-9);
    expect(parseCut(writeCut({ version: 1, shots: [{ ...shot, move: 'right' }], size: 2160 }))).toMatchObject({ shots: [{ move: 'right' }], size: 2160 });
  });
});
