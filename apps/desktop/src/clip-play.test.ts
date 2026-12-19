import { describe, expect, it } from 'vitest';
import { askedType } from './clip-play';

describe('askedType', () => {
  it('asks about H.264 and AAC for MP4-family files only', () => {
    expect(askedType('Holiday.MP4')).toContain('avc1');
    expect(askedType('a/b/clip.mov')).toContain('avc1');
    expect(askedType('voice.m4a')).toContain('mp4a');
    expect(askedType('book.m4b?x=1')).toContain('mp4a');
    for (const plays of ['clip.webm', 'song.mp3', 'take.wav', 'noext', 'film.mkv']) expect(askedType(plays)).toBeNull();
  });
});
