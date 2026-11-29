import { describe, expect, it } from 'vitest';
import { parseSong, writeSong, type Song } from './song-format';
import { STARTER_CLIPS } from './studio-clips';
import { TEMPLATES, TEMPLATE_BARS, applyTemplate } from './studio-templates';

const empty = (key = 'C major', over: Partial<Song> = {}): Song => ({ version: 2, tempo: 120, key, bars: 4, tracks: [], ...over });

describe('song templates', () => {
  it('fill an empty song with a track for each part, its clip going round eight bars, at the template’s tempo', () => {
    const s = empty('D minor');
    expect(applyTemplate(s, 'dance')).toBe(true);
    expect([s.tempo, s.bars, s.key]).toEqual([124, TEMPLATE_BARS, 'D minor']);
    expect(s.tracks.map((t) => [t.name, t.instrument])).toEqual([['Four on the Floor', 'drums'], ['Octave Bounce', 'bass'], ['Minor Drift', 'pad'], ['Rising Arp', 'lead']]);
    for (const t of s.tracks) {
      expect([t.clips.length, t.clips[0]!.start, t.clips[0]!.length]).toEqual([1, 0, 32]);
      // It goes round its own length.
      expect(t.clips[0]!.loop!.end).toBeLessThanOrEqual(16);
    }
    expect(s.tracks[3]!.fx!.map((e) => e.kind)).toEqual(['delay']);
    // The bass is in the song's key: D.
    expect(s.tracks[1]!.clips[0]!.notes[0]!.pitch % 12).toBe(2);
  });

  it('use only starter clips there are, and the song survives saving and reading back', () => {
    for (const t of TEMPLATES) {
      for (const p of t.parts) expect(STARTER_CLIPS.some((c) => c.id === p.clip), `${t.id}: ${p.clip}`).toBe(true);
      const s = empty();
      expect(applyTemplate(s, t.id)).toBe(true);
      expect(s.tracks).toHaveLength(t.parts.length);
      const back = parseSong(writeSong(s));
      expect('song' in back && back.song.tracks.map((x) => x.clips[0]!.notes.length)).toEqual(s.tracks.map((x) => x.clips[0]!.notes.length));
    }
  });

  it('fill whole bars of the song’s signature, and leave a song with tracks alone', () => {
    const s = empty('C major', { signature: [3, 4] });
    applyTemplate(s, 'band');
    expect(s.tracks[0]!.clips[0]!.length).toBe(24);
    expect(applyTemplate(s, 'beat')).toBe(false);
    expect(s.tracks).toHaveLength(4);
    expect(applyTemplate(empty(), 'nothing')).toBe(false);
  });
});
