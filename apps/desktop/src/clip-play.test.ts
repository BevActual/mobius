import { describe, expect, it } from 'vitest';
import { askedType, noteEngine, windowPlays } from './clip-play';

describe('askedType', () => {
  it('asks about H.264 and AAC for MP4-family files only', () => {
    expect(askedType('Holiday.MP4')).toContain('avc1');
    expect(askedType('a/b/clip.mov')).toContain('avc1');
    expect(askedType('voice.m4a')).toContain('mp4a');
    expect(askedType('book.m4b?x=1')).toContain('mp4a');
    for (const plays of ['clip.webm', 'song.mp3', 'take.wav', 'noext', 'film.mkv']) expect(askedType(plays)).toBeNull();
  });
});

describe('windowPlays', () => {
  it('sends films to the person’s player when Chromium draws without the GPU, and leaves sound to play', () => {
    const was = globalThis.document;
    // A window whose Chromium says it plays everything (as ours does, with or without the GPU).
    (globalThis as { document?: unknown }).document = { createElement: () => ({ canPlayType: () => 'probably' }) };
    try {
      noteEngine({ running: 'chromium', gpu: false });
      expect(windowPlays('Holiday.mp4')).toBe(false);
      expect(windowPlays('voice.m4a')).toBe(true);
      noteEngine({ running: 'chromium', gpu: true });
      expect(windowPlays('Holiday.mp4')).toBe(true);
      noteEngine({ running: 'webview', gpu: null });
      expect(windowPlays('Holiday.mp4')).toBe(true);
    } finally {
      (globalThis as { document?: unknown }).document = was;
      noteEngine(null);
    }
  });
});
