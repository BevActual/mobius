import { describe, expect, it, vi } from 'vitest';
import type { Cut } from '../../common/media/cut-format';
import { captionsFrom, listensAway, listenTo, partsHeard, readable, saidIn, type Said } from './video-words';

const shot = (id: string, clip: string, from: number, to: number, more = {}) => ({ id, clip, in: from, out: to, title: '', ...more });
const cut = (shots: Cut['shots'], more: Partial<Cut> = {}): Cut => ({ version: 1, shots, ...more });

describe('what is listened to', () => {
  it('is each part once, without what the film plays silently', () => {
    const film = cut([shot('1', 'a.mp4', 0, 4), shot('2', 'b.mp4', 2, 5, { volume: 0 }), shot('3', 'a.mp4', 3, 6), shot('4', 'a.mp4', 10, 12), shot('5', '', 0, 2, { card: '#000000' })],
      { sounds: [{ id: 's', clip: 'voice.wav', at: 1, in: 0, out: 3, volume: 1 }] });
    expect(partsHeard(film)).toEqual([{ clip: 'a.mp4', from: 0, to: 6 }, { clip: 'a.mp4', from: 10, to: 12 }, { clip: 'voice.wav', from: 0, to: 3 }]);
  });
});

describe('words', () => {
  it('split where a reader pauses', () => {
    expect(readable('  Hello   there. ')).toEqual(['Hello there.']);
    expect(readable('')).toEqual([]);
    expect(readable('We reached the terrace just before sunset on Friday. Everyone was already there, waiting for the food to come.')).toEqual(
      ['We reached the terrace just before sunset on Friday.', 'Everyone was already there, waiting for the food to come.']);
    const long = readable('word '.repeat(60));
    expect(long.every((l) => l.length <= 84)).toBe(true);
    expect(long.join(' ')).toBe('word '.repeat(60).trim());
    expect(readable('x'.repeat(200)).map((l) => l.length)).toEqual([84, 84, 32]);
  });
  it('take the listener’s times, or share the stretch', () => {
    expect(saidIn(10, 14, { text: 'ignored', segments: [{ start: 0.5, end: 2, text: ' Hello. ' }, { start: 2.5, end: 9, text: 'Bye.' }] })).toEqual([{ start: 10.5, end: 12, text: 'Hello.' }, { start: 12.5, end: 14, text: 'Bye.' }]);
    const two = saidIn(0, 10, { text: `${'a'.repeat(50)}. ${'b'.repeat(50)}.` });
    expect(two.map((s) => [s.start, s.end])).toEqual([[0, 5], [5, 10]]);
  });
  it('leave out sounds that are not speech', () => {
    expect(saidIn(0, 2, { text: '[Music]' })).toEqual([]);
    expect(saidIn(0, 2, { text: '(applause) ♪' })).toEqual([]);
    expect(saidIn(0, 2, { text: 'Привет' })).toHaveLength(1);
  });
});

describe('captions on the film', () => {
  const said = new Map<string, Said[]>([['a.mp4', [{ start: 1, end: 3, text: 'One.' }, { start: 5, end: 7, text: 'Two.' }]], ['voice.wav', [{ start: 0, end: 2, text: 'Over.' }]]]);
  it('follow the shots’ order, trims and speed', () => {
    const film = cut([shot('1', 'a.mp4', 4, 8, { speed: 2 }), shot('2', 'a.mp4', 0, 4)]);
    expect(captionsFrom(film, said).map((c) => [c.id, c.at, c.end, c.text])).toEqual([['c1', 0.5, 1.5, 'Two.'], ['c2', 3, 5, 'One.']]);
  });
  it('take sounds under the shots, and never run past the film', () => {
    const film = cut([shot('1', 'a.mp4', 0, 3.5, { volume: 0 })], { sounds: [{ id: 's', clip: 'voice.wav', at: 2.5, in: 0, out: 3, volume: 1 }] });
    expect(captionsFrom(film, said).map((c) => [c.at, c.end, c.text])).toEqual([[2.5, 3.5, 'Over.']]);
  });
  it('stay up long enough to read, unless more follows', () => {
    const quick = new Map<string, Said[]>([['a.mp4', [{ start: 1, end: 1.2, text: 'Hi.' }, { start: 1.6, end: 1.8, text: 'Yes.' }]]]);
    expect(captionsFrom(cut([shot('1', 'a.mp4', 0, 8)]), quick).map((c) => [c.at, c.end])).toEqual([[1, 1.6], [1.6, 2.6]]);
  });
});

describe('listening', () => {
  const bridge = (over: object) => ({ spoken: vi.fn(() => Promise.resolve({ ok: true, stretches: [[0, 2], [3, 4]] })), writeDown: vi.fn(() => Promise.resolve({ ok: true, text: 'Hello.' })), doneListening: vi.fn(() => Promise.resolve({ ok: true })), ...over }) as never;
  const go = (b: never, stop = new AbortController().signal, progress = vi.fn()) => listenTo(b, 'p', [{ clip: 'a.mp4', from: 0, to: 4 }], progress, stop);
  it('goes stretch by stretch, says how far it is and lets go of the sound', async () => {
    const b = bridge({});
    const progress = vi.fn();
    expect((await go(b, undefined, progress)).get('a.mp4')).toHaveLength(2);
    expect(progress.mock.calls.map((c) => c[0] as number)).toEqual([0.5, 1, 1]);
    expect((b as { doneListening: unknown }).doneListening).toHaveBeenCalledOnce();
  });
  it('carries on past a stretch with no words, and says when nobody can listen', async () => {
    expect((await go(bridge({ writeDown: () => Promise.resolve({ ok: false, error: 'No speech was heard.' }) }))).size).toBe(0);
    await expect(go(bridge({ writeDown: () => Promise.resolve({ ok: false, error: 'Listening is off.', setup: true }) }))).rejects.toMatchObject({ message: 'Listening is off.', setup: true });
    await expect(go(bridge({ spoken: () => Promise.resolve({ ok: false, message: 'no sound in it' }) }))).rejects.toMatchObject({ message: 'no sound in it' });
  });
  it('stops when told', async () => {
    const stop = new AbortController();
    const b = bridge({ writeDown: vi.fn(() => { stop.abort(); return Promise.resolve({ ok: true, text: 'x' }); }) });
    await expect(go(b, stop.signal)).rejects.toMatchObject({ name: 'AbortError' });
    expect((b as { writeDown: unknown }).writeDown).toHaveBeenCalledOnce();
  });
  it('says when the sound leaves this computer', () => {
    expect(listensAway('device', 'off')).toBeNull();
    expect(listensAway('local', 'elevenlabs')).toBe('ElevenLabs');
    expect(listensAway('chat', 'elevenlabs')).toBe('your chat model’s server or ElevenLabs');
  });
});
