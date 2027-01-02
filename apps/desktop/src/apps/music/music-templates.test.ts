import { describe, expect, it } from 'vitest';
import { parseSong, writeSong, type Song } from './song-format';
import { STARTER_CLIPS } from './music-clips';
import { instrumentPresets } from './music-presets';
import { TEMPLATES, TEMPLATE_BARS, applyTemplate, applyOwnTemplate, deleteOwnTemplate, readOwnTemplates, saveOwnTemplate, MAX_TEMPLATE_SIZE } from './music-templates';

const empty = (key = 'C major', over: Partial<Song> = {}): Song => ({ version: 2, tempo: 120, key, bars: 4, tracks: [], ...over });

describe('song templates', () => {
  it('fill an empty song with a track for each part, its clip going round eight bars, at the template’s tempo', () => {
    const s = empty('D minor');
    expect(applyTemplate(s, 'dance')).toBe(true);
    expect([s.tempo, s.bars, s.key]).toEqual([124, TEMPLATE_BARS, 'D minor']);
    expect(s.tracks.map((t) => [t.name, t.instrument])).toEqual([['Four on the Floor', 'drums'], ['Octave Bounce', 'analog'], ['Minor Drift', 'pad'], ['Rising Arp', 'lead']]);
    for (const t of s.tracks) {
      expect([t.clips.length, t.clips[0]!.start, t.clips[0]!.length]).toEqual([1, 0, 32]);
      // It goes round its own length.
      expect(t.clips[0]!.loop!.end).toBeLessThanOrEqual(16);
      // And waits in the first scene to play live: the same notes, once round.
      expect(t.slots).toHaveLength(1);
      expect([t.slots![0]!.bars * 4, t.slots![0]!.notes.length]).toEqual([t.clips[0]!.loop!.end, t.clips[0]!.notes.length]);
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
      // What plays a part is a preset there is, and no template can go over.
      t.parts.forEach((p, i) => { if (p.plays) expect([s.tracks[i]!.instrument, instrumentPresets(p.plays.instrument).some((x) => x.name === p.plays!.preset)]).toEqual([p.plays.instrument, true]); });
      expect(s.main?.fx?.at(-1)?.kind, t.id).toBe('limiter');
      const back = parseSong(writeSong(s));
      // It sounds the same opened again: no level is beyond what a song keeps.
      expect('song' in back && back.song.tracks.map((x) => x.volume), t.id).toEqual(s.tracks.map((x) => x.volume));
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

describe('your own templates', () => {
  const made = (): Song => {
    const s = empty('E minor', { tempo: 96, bars: 8, signature: [3, 4] } as Partial<Song>);
    applyTemplate(s, 'band');
    s.tempo = 96;
    // An audio track, a sampler and a pad with a sample: sounds from files stay with the song.
    s.tracks.push({ id: 'a', name: 'Vox', kind: 'audio', instrument: 'piano', volume: 0.7, pan: 0, muted: false, solo: false, color: 'coral', clips: [{ id: 'c1', start: 0, length: 4, notes: [], audio: { file: 'Samples/vox.wav' } }] } as Song['tracks'][number]);
    s.tracks.push({ id: 's', name: 'Hits', kind: 'sampler', sampler: { file: 'Samples/hit.wav' }, instrument: 'piano', volume: 0.8, pan: 0, muted: false, solo: false, color: 'blue', clips: [] } as Song['tracks'][number]);
    return s;
  };

  it('keep a song as it is, less what plays from files, and start a new song as it was', () => {
    const list = saveOwnTemplate([], ' My Setup ', made());
    if (list === 'too big') throw new Error('too big');
    expect(list.map((t) => t.name)).toEqual(['My Setup']);
    const fresh = empty('C major');
    expect(applyOwnTemplate(fresh, list[0]!)).toBe(true);
    expect([fresh.tempo, fresh.bars, fresh.key, fresh.signature]).toEqual([96, 8, 'E minor', [3, 4]]);
    expect(fresh.tracks.map((t) => t.name)).toEqual([...made().tracks.map((t) => t.name)]);
    const vox = fresh.tracks.find((t) => t.id === 'a')!;
    expect(vox.clips).toEqual([]);
    expect(fresh.tracks.find((t) => t.id === 's')!.sampler).toBeUndefined();
    // The band's parts keep their notes and effects.
    expect(fresh.tracks[0]!.clips[0]!.notes.length).toBeGreaterThan(0);
    // Only into an empty song.
    expect(applyOwnTemplate(fresh, list[0]!)).toBe(false);
  });

  it('replace one of the same name, can be deleted, and read back only when whole', () => {
    let list = saveOwnTemplate([], 'Setup', made()) as ReturnType<typeof readOwnTemplates>;
    list = saveOwnTemplate(list, 'setup', empty('A minor', { tracks: made().tracks.slice(0, 1) })) as typeof list;
    expect(list.map((t) => t.name)).toEqual(['setup']);
    expect(readOwnTemplates(JSON.parse(JSON.stringify(list)))).toEqual(list);
    expect(readOwnTemplates([{ name: 'Broken', song: '{' }, { name: '', song: list[0]!.song }, 'x', { name: 'Big', song: 'x'.repeat(MAX_TEMPLATE_SIZE + 1) }])).toEqual([]);
    expect(readOwnTemplates('nope')).toEqual([]);
    expect(deleteOwnTemplate(list, 'setup')).toEqual([]);
  });

  it('refuse a song too big to keep', () => {
    const s = made();
    s.tracks[0]!.clips[0]!.notes = Array.from({ length: 12_000 }, (_, i) => ({ pitch: 60, start: i / 100, length: 0.01, velocity: 0.8 }));
    expect(saveOwnTemplate([], 'Huge', s)).toBe('too big');
  });
});
