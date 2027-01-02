import { describe, expect, it } from 'vitest';
import { changedShots, cutLength, freshShotId, isPicture, isStill, locate, mediaUrl, parseCut, shotStart, timecode, writeCut } from './cut-format';

const FILE = JSON.stringify({ shots: [{ id: 's1', clip: 'terrace.mp4', in: 2.5, out: 8, title: 'Day one' }, { clip: 'sunset.mov', in: 4, out: 1 }, { in: 3 }] });

describe('cuts', () => {
  it('have pictures as shots, with looks and moves, and no speed or sound', () => {
    const cut = parseCut(JSON.stringify({ shots: [{ id: 's1', clip: 'terrace.JPG', in: 0, out: 45, speed: 2, volume: 0, look: 'warm', move: 'in', title: 'Day one' }] }));
    expect(cut.shots).toEqual([{ id: 's1', clip: 'terrace.JPG', in: 0, out: 45, look: 'warm', move: 'in', title: 'Day one' }]);
    expect(parseCut(writeCut(cut))).toEqual(cut);
    expect([isStill(cut.shots[0]!), isPicture(cut.shots[0]!), isStill({ ...cut.shots[0]!, clip: 'a.mp4' }), isPicture({ ...cut.shots[0]!, clip: '', card: '#ffffff' })]).toEqual([true, true, false, false]);
  });
  it('read shots in order, with defaults, and write them back one to a line', () => {
    const cut = parseCut(FILE);
    expect(cut.shots).toEqual([
      { id: 's1', clip: 'terrace.mp4', in: 2.5, out: 8, title: 'Day one' },
      { id: 's2', clip: 'sunset.mov', in: 4, out: 4.1, title: '' },
    ]);
    expect(parseCut(writeCut(cut))).toEqual(cut);
    expect(writeCut(cut)).toContain('\n    {"id":"s2","clip":"sunset.mov","in":4,"out":4.1}\n');
    expect(parseCut(null).shots).toEqual([]);
    expect(parseCut('nope').shots).toEqual([]);
  });

  it('find where a moment falls, and how long it all is', () => {
    const cut = parseCut(JSON.stringify({ shots: [{ clip: 'a.mp4', in: 10, out: 15 }, { clip: 'b.mp4', in: 0, out: 3 }] }));
    expect(cutLength(cut)).toBe(8);
    expect(locate(cut, 2)).toEqual({ index: 0, clipTime: 12 });
    expect(locate(cut, 6)).toEqual({ index: 1, clipTime: 1 });
    expect(locate(cut, 99)).toEqual({ index: 1, clipTime: 3 });
    expect(shotStart(cut, 1)).toBe(5);
    expect(timecode(65.25)).toBe('1:05.3');
    expect(freshShotId(cut)).toBe('s3');
    const after = parseCut(JSON.stringify({ shots: [{ id: 's1', clip: 'a.mp4', in: 10, out: 15 }, { id: 's2', clip: 'b.mp4', in: 0, out: 2 }] }));
    expect([...changedShots(cut, after)]).toEqual(['s2']);
    expect(mediaUrl('Offsite recap', 'a b.mp4', 'win32')).toBe('http://media.localhost/Offsite%20recap/a%20b.mp4');
    expect(mediaUrl('x', 'y.mp4', 'linux')).toBe('media://localhost/x/y.mp4');
  });
});

describe('title cards', () => {
  it('reads a card without a clip, drops what does not apply to it, and writes it back', async () => {
    const { parseCut, writeCut, isCard, cardInk, shotLength } = await import('./cut-format');
    const cut = parseCut(JSON.stringify({ version: 1, shots: [
      { id: 'c1', card: '#1D2B53', in: 0, out: 45, title: 'Day one', speed: 2, volume: 0, look: 'bw', fadeIn: 1, titleAt: 'middle' },
      { id: 'c2', card: 'red', out: 3 },
      { id: 's1', clip: 'a.mp4', in: 1, out: 4 },
    ] }));
    expect(cut.shots.map((s) => s.id)).toEqual(['c1', 's1']);
    expect(cut.shots[0]).toEqual({ id: 'c1', clip: '', in: 0, out: 30, title: 'Day one', card: '#1d2b53', fadeIn: 1, titleAt: 'middle' });
    expect(isCard(cut.shots[0]!)).toBe(true);
    expect(isCard(cut.shots[1]!)).toBe(false);
    expect(shotLength(cut.shots[0]!)).toBe(30);
    const text = writeCut(cut);
    expect(text).toContain('{"id":"c1","card":"#1d2b53","in":0,"out":30,"title":"Day one","fadeIn":1,"titleAt":"middle"}');
    expect(parseCut(text)).toEqual(cut);
    expect(cardInk('#ffffff')).toBe('#111111');
    expect(cardInk('#0b0b0f')).toBe('#ffffff');
  });
  it('puts a card in after a shot', async () => {
    const { parseCut } = await import('./cut-format');
    const { insertCard } = await import('../../apps/video/video-view');
    const cut = parseCut(JSON.stringify({ version: 1, shots: [{ id: 's1', clip: 'a.mp4', in: 0, out: 2 }, { id: 's2', clip: 'b.mp4', in: 0, out: 2 }] }));
    const got = insertCard(cut, 1);
    expect(got.cut.shots.map((s) => s.id)).toEqual(['s1', got.id, 's2']);
    expect(got.cut.shots[1]).toMatchObject({ card: '#0b0b0f', in: 0, out: 3, title: 'Title' });
  });
  it('keeps a cross dissolve, capped at two seconds, and fades the shot before out over it', async () => {
    const { parseCut, writeCut, dissolveAt } = await import('./cut-format');
    const { splitAt } = await import('../../apps/video/video-view');
    const cut = parseCut(JSON.stringify({ version: 1, shots: [
      { id: 's1', clip: 'a.mp4', in: 0, out: 4, dissolve: 1 },
      { id: 's2', clip: 'b.mp4', in: 0, out: 4, dissolve: 9 },
      { id: 's3', clip: 'c.mp4', in: 0, out: 0.5, dissolve: 1 },
    ] }));
    expect(cut.shots.map((s) => s.dissolve)).toEqual([1, 2, 1]);
    expect(writeCut(cut)).toContain('"dissolve":2');
    expect(parseCut(writeCut(cut))).toEqual(cut);
    expect(dissolveAt(cut, 0, 0)).toBe(0);
    expect(dissolveAt(cut, 1, 0)).toBe(1);
    expect(dissolveAt(cut, 1, 1)).toBeCloseTo(0.5);
    expect(dissolveAt(cut, 1, 2)).toBe(0);
    expect(dissolveAt(cut, 2, 0.25)).toBeCloseTo(0.5);
    const split = splitAt(cut, 6)!;
    const parts = split.cut.shots.filter((s) => s.clip === 'b.mp4');
    expect(parts.map((s) => s.dissolve)).toEqual([2, undefined]);
  });
});
