import { describe, expect, it } from 'vitest';
import { createPlayhead } from './paint-playhead';
import { beatFrames, heardFrom, heightsOf, lastOf, moveSound, soundName, type PaintSound } from './paint-sound';
import { createSoundPlayer } from './paint-sound-player';

const music = (more: Partial<PaintSound> = {}): PaintSound => ({ id: 'a1', name: 'Music', file: 'music.wav', at: 1, from: 0, volume: 1, ...more });

describe('sounds under the timeline', () => {
  it('puts each beat on its frame, wherever the sound is', () => {
    const heard = { beats: [0, 0.5, 1, 1.5, 2], bars: [0, 2] };
    expect(beatFrames(music(), heard, 24, 48)).toEqual([{ frame: 1, strong: true }, { frame: 13, strong: false }, { frame: 25, strong: false }, { frame: 37, strong: false }]);
    expect(beatFrames(music({ at: 7 }), heard, 24, 48).map((b) => b.frame)).toEqual([7, 19, 31, 43]);
    // Half a second of it cut off: the beat that was second is on the first frame.
    expect(beatFrames(music({ from: 0.5 }), heard, 24, 48).map((b) => b.frame)).toEqual([1, 13, 25, 37]);
  });

  it('is moved by frames, and past the first one starts further into itself', () => {
    expect(moveSound(music(), 6, 10, 24)).toMatchObject({ at: 7, from: 0 });
    const cut = moveSound(music(), -12, 10, 24);
    expect(cut).toMatchObject({ at: 1, from: 0.5 });
    expect(moveSound(cut, 12, 10, 24)).toMatchObject({ at: 1, from: 0 });
    expect(moveSound(cut, 18, 10, 24)).toMatchObject({ at: 7, from: 0 });
    // Never cut away altogether.
    expect(moveSound(music(), -900, 2, 24).from).toBeCloseTo(2 - 1 / 24);
    expect(lastOf(music({ at: 7 }), 2, 24)).toBe(54);
  });

  it('is heard from the frame played from', () => {
    expect(heardFrom(music({ at: 13, from: 1 }), 5, 24, 0)).toEqual({ wait: 0.5, into: 1 });
    expect(heardFrom(music({ at: 13, from: 1 }), 5, 24, 1.5)).toEqual({ wait: 0, into: 2 });
    expect(heardFrom(music(), 1, 24, 1)).toBeNull();
  });

  it('draws the loudest of each slice, and nothing past its end', () => {
    const heard = { seconds: 1, rate: 4, heights: [10, 90, 20, 60], beats: [], bars: [], voice: false };
    expect(heightsOf(music(), heard, 2, 3, 1)).toEqual([90, 60, 0]);
    expect(soundName('my_song.final.mp3')).toBe('my song.final');
  });

  it('starts with the playhead, again when the animation does, and sounds a frame gone to', () => {
    const started: { into: number; long: number }[] = [];
    let stopped = 0;
    const gain = { setValueAtTime: () => undefined, linearRampToValueAtTime: () => undefined };
    const ctx = { state: 'running', currentTime: 0, destination: {}, close: async () => undefined, createGain: () => ({ gain, connect: () => undefined }),
      createBufferSource: () => ({ connect: (n: unknown) => n, start: (_at: number, into: number, long: number) => { started.push({ into, long }); }, stop: () => { stopped++; } }) };
    let tick: (now: number) => void = () => undefined;
    const head = createPlayhead((run) => { tick = run; return 1; }, () => undefined);
    const player = createSoundPlayer(head, () => ({ fps: 10, length: 20, sounds: [{ sound: music(), buffer: { duration: 5 } as AudioBuffer }] }), () => ctx as unknown as AudioContext);
    head.set(6);
    expect(started).toEqual([]);
    player.touch();
    expect(started).toEqual([{ into: 0.5, long: 0.1 }]);
    head.play(() => ({ fps: 10, length: 20, loop: true }), () => undefined);
    expect(started[1]).toEqual({ into: 0.5, long: 1.5 });
    tick(0); tick(1000);
    expect([head.frame, started.length]).toEqual([16, 2]);
    tick(1600);
    // Over the end and round: from the frame it came to.
    expect(head.frame).toBe(2);
    expect(started[2]!.into).toBeCloseTo(0.1);
    const before = stopped;
    head.stop();
    expect(stopped).toBeGreaterThan(before);
    player.end();
  });
});
