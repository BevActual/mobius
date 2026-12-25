/**
 * Standard MIDI Files (.mid), the way songs move between music apps: read one into tracks of notes, and write a song's
 * MIDI tracks out as one. Times are in beats (quarter notes), as everywhere in Music; velocities 0 to 1.
 *
 * Read: format 0 and 1 (format 0's channels become tracks of their own), ticks per quarter note (SMPTE timing is
 * refused), notes with their velocity, each track's name and first program, channel 10 as drums, the first tempo and
 * time signature. Write: format 1 at 480 ticks a beat, a first track with the tempo, time signature and song name, then
 * one track per MIDI track on a channel of its own (drums on 10).
 */
import { barBeats, freshTrackId, nextColour, putNotes, trackNotes, type Instrument, type Signature, type Song, type SongNote } from './song-format';

export const MIDI_TICKS = 480;
/** At most this many tracks come in from one file, and so many notes on each. */
export const MAX_MIDI_TRACKS = 32;
export const MAX_MIDI_NOTES = 20_000;
/** A bigger file than this is refused before it is read. */
export const MAX_MIDI_BYTES = 8 * 1024 * 1024;

export interface MidiTrack { name: string; /** 0 to 15; 9 is General MIDI's drum channel. */ channel: number; drums: boolean; /** The first program change on it, 0 to 127. */ program?: number; /** In beats from the start of the file. */ notes: SongNote[] }
export interface MidiSong { tempo?: number; signature?: [number, number]; /** How many tempo changes after the first were left out. */ tempoChanges: number; tracks: MidiTrack[] }

/** The instrument closest to a General MIDI program (its family), for a track with no other say. */
export function instrumentFor(program: number | undefined, drums: boolean): Instrument {
  if (drums) return 'drums';
  if (program === undefined) return 'piano';
  if (program === 4 || program === 5) return 'electric';
  if (program < 8) return 'piano';
  if (program < 16) return 'mallet';
  if (program < 24) return 'pad';
  if (program < 32) return 'string';
  if (program < 40) return 'bass';
  if (program < 56) return 'pad';
  // Trumpet to tuba (not the synth brass), then reeds and pipes.
  if ((program >= 56 && program < 62) || (program >= 64 && program < 80)) return 'breath';
  if (program < 88) return 'lead';
  if (program < 96) return 'pad';
  return 'lead';
}

/** A General MIDI program for an instrument, so another app picks a like sound. */
export function programFor(instrument: Instrument): number {
  return ({ piano: 0, electric: 4, mallet: 12, breath: 71, pad: 89, string: 25, bass: 33, lead: 81, wavetable: 81, fm: 4, analog: 81, drums: 0, device: 0, recorded: 48 } as Record<Instrument, number>)[instrument];
}

const round = (v: number) => Math.round(v * 1e4) / 1e4;

/** Reads a Standard MIDI File; a sentence saying why when it can't be read. */
export function readMidiFile(bytes: Uint8Array): MidiSong | string {
  if (bytes.length > MAX_MIDI_BYTES) return 'That MIDI file is too big.';
  const text = (at: number, n: number) => String.fromCharCode(...bytes.subarray(at, at + n));
  const u32 = (at: number) => ((bytes[at]! << 24) >>> 0) + (bytes[at + 1]! << 16) + (bytes[at + 2]! << 8) + bytes[at + 3]!;
  const u16 = (at: number) => (bytes[at]! << 8) + bytes[at + 1]!;
  if (bytes.length < 14 || text(0, 4) !== 'MThd') return 'That is not a MIDI file.';
  const headLen = u32(4);
  const format = u16(8);
  const count = u16(10);
  const division = u16(12);
  if (format > 1) return 'Format 2 MIDI files (separate patterns) can’t be brought in.';
  if (division & 0x8000) return 'MIDI files timed in SMPTE frames can’t be brought in.';
  if (division === 0) return 'That MIDI file is damaged.';
  let pos = 8 + headLen;
  const song: MidiSong = { tempoChanges: 0, tracks: [] };
  let tempoAt = -1;
  // Notes by track (format 1) or by channel (format 0), keyed `<chunk>:<channel>`.
  const found = new Map<string, MidiTrack & { order: number }>();
  for (let chunk = 0; chunk < count && pos + 8 <= bytes.length; chunk++) {
    const kind = text(pos, 4);
    const len = u32(pos + 4);
    const start = pos + 8;
    const end = Math.min(bytes.length, start + len);
    pos = start + len;
    if (kind !== 'MTrk') { chunk--; continue; }
    let at = start;
    let tick = 0;
    let status = 0;
    let name = '';
    const held = new Map<number, { tick: number; velocity: number }[]>();
    const lane = (channel: number) => {
      const key = format === 0 ? `0:${channel}` : `${chunk}:${channel}`;
      let t = found.get(key);
      if (!t) { t = { name: '', channel, drums: channel === 9, notes: [], order: chunk * 16 + channel }; found.set(key, t); }
      return t;
    };
    const varlen = () => { let v = 0; for (let i = 0; i < 4 && at < end; i++) { const b = bytes[at++]!; v = (v << 7) | (b & 0x7f); if (!(b & 0x80)) break; } return v; };
    const finish = (channel: number, pitch: number, offTick: number) => {
      const key = channel * 128 + pitch;
      const on = held.get(key)?.shift();
      if (!on) return;
      const t = lane(channel);
      if (t.notes.length >= MAX_MIDI_NOTES) return;
      t.notes.push({ pitch, start: round(on.tick / division), length: round(Math.max(1 / 64, (offTick - on.tick) / division)), velocity: round(on.velocity / 127) });
    };
    while (at < end) {
      tick += varlen();
      if (at >= end) break;
      let b = bytes[at]!;
      if (b & 0x80) { at++; if (b < 0xf0) status = b; } else if (status) b = status; else return 'That MIDI file is damaged.';
      if (b === 0xff) {
        const type = bytes[at++]!;
        const n = varlen();
        if (type === 0x03 && !name) name = new TextDecoder('latin1').decode(bytes.subarray(at, Math.min(end, at + n))).trim();
        else if (type === 0x51 && n >= 3) {
          const bpm = 60_000_000 / ((bytes[at]! << 16) + (bytes[at + 1]! << 8) + bytes[at + 2]!);
          if (tempoAt < 0) { song.tempo = Math.round(bpm * 100) / 100; tempoAt = tick; } else if (tick > tempoAt && Math.abs(bpm - (song.tempo ?? bpm)) > 0.01) song.tempoChanges++;
        } else if (type === 0x58 && n >= 2 && !song.signature) song.signature = [bytes[at]!, 2 ** bytes[at + 1]!];
        else if (type === 0x2f) { at = end; break; }
        at += n;
        continue;
      }
      if (b === 0xf0 || b === 0xf7) { const n = varlen(); at += n; continue; }
      const type = b & 0xf0;
      const channel = b & 0x0f;
      const d1 = bytes[at] ?? 0;
      if (type === 0xc0 || type === 0xd0) {
        at += 1;
        if (type === 0xc0) { const t = lane(channel); if (t.program === undefined) t.program = d1 & 0x7f; }
        continue;
      }
      const d2 = bytes[at + 1] ?? 0;
      at += 2;
      if (type === 0x90 && d2 > 0) {
        const key = channel * 128 + (d1 & 0x7f);
        const list = held.get(key) ?? [];
        list.push({ tick, velocity: d2 & 0x7f });
        held.set(key, list);
        lane(channel);
      } else if (type === 0x80 || type === 0x90) finish(channel, d1 & 0x7f, tick);
    }
    // Notes never let go end where their track does.
    for (const [key, list] of held) for (let i = list.length; i > 0; i--) finish(Math.floor(key / 128), key % 128, tick);
    // A track's name goes to its notes' lanes (in format 0, to every channel's but the drums', which are called Drums).
    for (const t of found.values()) if (!t.name && name && (format === 0 ? !t.drums : t.order >> 4 === chunk)) t.name = name.slice(0, 60);
  }
  song.tracks = [...found.values()].filter((t) => t.notes.length > 0).sort((a, b) => a.order - b.order).slice(0, MAX_MIDI_TRACKS)
    .map(({ order, ...t }) => ({ ...t, name: t.name || (t.drums ? 'Drums' : `Track ${(order >> 4) + 1}${format === 0 ? ` ch ${t.channel + 1}` : ''}`), notes: t.notes.sort((a, b) => a.start - b.start || a.pitch - b.pitch) }));
  if (song.signature && (song.signature[0] < 1 || song.signature[0] > 32 || ![1, 2, 4, 8, 16, 32].includes(song.signature[1]))) delete song.signature;
  return song;
}

/** Writes tracks of notes (in beats) as a Standard MIDI File, format 1. */
export function writeMidiFile(song: { name?: string; tempo: number; signature?: readonly [number, number]; tracks: readonly { name: string; drums: boolean; program?: number; notes: readonly SongNote[] }[] }): Uint8Array {
  const out: number[] = [];
  const push32 = (v: number) => out.push((v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255);
  const varlen = (v: number, into: number[]) => {
    const parts = [v & 0x7f];
    for (let x = v >>> 7; x > 0; x >>>= 7) parts.unshift((x & 0x7f) | 0x80);
    into.push(...parts);
  };
  const text = (s: string) => [...new TextEncoder().encode(s.slice(0, 120))];
  const chunk = (events: { tick: number; data: number[] }[]) => {
    const body: number[] = [];
    let last = 0;
    for (const e of events) { varlen(e.tick - last, body); body.push(...e.data); last = e.tick; }
    body.push(0, 0xff, 0x2f, 0);
    out.push(0x4d, 0x54, 0x72, 0x6b);
    push32(body.length);
    out.push(...body);
  };
  const playing = song.tracks.slice(0, 15);
  out.push(0x4d, 0x54, 0x68, 0x64);
  push32(6);
  out.push(0, 1, 0, playing.length + 1, MIDI_TICKS >> 8, MIDI_TICKS & 255);
  const micros = Math.round(60_000_000 / Math.max(1, song.tempo));
  const [num, den] = song.signature ?? [4, 4];
  const head: { tick: number; data: number[] }[] = [];
  if (song.name) { const t = text(song.name); const d = [0xff, 0x03]; varlen(t.length, d); head.push({ tick: 0, data: [...d, ...t] }); }
  head.push({ tick: 0, data: [0xff, 0x51, 3, (micros >> 16) & 255, (micros >> 8) & 255, micros & 255] });
  head.push({ tick: 0, data: [0xff, 0x58, 4, num, Math.round(Math.log2(den)), 24, 8] });
  chunk(head);
  let next = 0;
  for (const t of playing) {
    // Channels in turn, skipping 10, which is the drums'.
    const channel = t.drums ? 9 : next++;
    if (next === 9) next++;
    const name = text(t.name);
    const d = [0xff, 0x03];
    varlen(name.length, d);
    const events: { tick: number; data: number[]; order: number }[] = [{ tick: 0, data: [...d, ...name], order: 0 }];
    if (!t.drums && t.program !== undefined) events.push({ tick: 0, data: [0xc0 | channel, t.program & 0x7f], order: 1 });
    for (const n of t.notes) {
      const on = Math.max(0, Math.round(n.start * MIDI_TICKS));
      const off = Math.max(on + 1, Math.round((n.start + n.length) * MIDI_TICKS));
      const pitch = Math.max(0, Math.min(127, Math.round(n.pitch)));
      events.push({ tick: on, data: [0x90 | channel, pitch, Math.max(1, Math.min(127, Math.round(n.velocity * 127)))], order: 3 });
      // A note's end comes before another's start on the same tick, so a repeated note is heard twice.
      events.push({ tick: off, data: [0x80 | channel, pitch, 64], order: 2 });
    }
    events.sort((a, b) => a.tick - b.tick || a.order - b.order);
    chunk(events);
  }
  return new Uint8Array(out);
}

/**
 * Adds a MIDI file's tracks to a song, after its own, each with the instrument nearest its program and its notes in
 * clips a bar at a time around them. A song with no notes yet takes the file's tempo and time signature too. The song
 * grows to hold the notes, up to 512 bars. Returns the new tracks' ids, and whether the tempo was taken.
 */
export function addMidiTracks(song: Song, midi: MidiSong): { ids: string[]; tookTempo: boolean } {
  const empty = song.tracks.every((t) => t.clips.every((c) => c.notes.length === 0 && !c.audio) && !(t.slots ?? []).some((c) => c && (c.notes.length > 0 || c.audio)));
  if (empty && midi.tempo) song.tempo = Math.round(Math.max(30, Math.min(300, midi.tempo)));
  if (empty && midi.signature) { const [n, d] = midi.signature; if (n === 4 && d === 4) delete song.signature; else song.signature = [n, d] as Signature; }
  const perBar = barBeats(song);
  const end = Math.max(0, ...midi.tracks.flatMap((t) => t.notes.map((n) => n.start + n.length)));
  song.bars = Math.max(song.bars, Math.min(512, Math.ceil(end / perBar - 1e-9)));
  const ids: string[] = [];
  for (const t of midi.tracks) {
    const id = freshTrackId(song);
    const notes = t.notes.map((n) => ({ ...n, length: Math.min(64, n.length) }));
    song.tracks.push({ id, name: t.name.slice(0, 60), instrument: instrumentFor(t.program, t.drums), volume: 0.8, pan: 0, muted: false, solo: false, color: nextColour(song.tracks), clips: putNotes([], notes, song.bars, perBar) });
    ids.push(id);
  }
  return { ids, tookTempo: empty && !!midi.tempo };
}

/** A song's MIDI tracks as a MIDI file: what Arrange plays (loops played out, muted clips left out); audio tracks and empty ones are not in it. */
export function songToMidi(song: Song, name: string): Uint8Array {
  const tracks = song.tracks.filter((t) => t.kind !== 'audio').map((t) => ({ name: t.name, drums: t.instrument === 'drums', program: t.instrument === 'drums' ? undefined : programFor(t.instrument), notes: trackNotes(t, true) })).filter((t) => t.notes.length > 0);
  return writeMidiFile({ name, tempo: song.tempo, signature: song.signature ? [song.signature[0], song.signature[1]] : undefined, tracks });
}
