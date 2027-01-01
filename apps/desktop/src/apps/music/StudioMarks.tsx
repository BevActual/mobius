import type { Track, Instrument } from './song-format';
import { instrumentName, recordedOf, type RecordedName } from './song-format';
import type { LibraryItem } from './studio-library';

/* What makes a sound, drawn: Music's tracks and its Browser show the same small picture for the same kind of thing. */

export type MarkKind = 'keys' | 'electric' | 'bass' | 'pad' | 'lead' | 'drums' | 'string' | 'mallet' | 'breath' | 'wavetable' | 'fm' | 'analog' | 'device' | 'violin' | 'horn' | 'timpani'
  | 'audio' | 'sampler' | 'plugin' | 'clip' | 'midi' | 'effect' | 'sound' | 'all' | 'songs' | 'template' | 'make';

const DRAWN: Record<MarkKind, string> = {
  keys: 'M2.5 3.5h11v9h-11zM6.2 3.5v5M9.8 3.5v5M6.2 8.5v4M9.8 8.5v4',
  electric: 'M2.5 5.5h11v5h-11zM5.2 5.5v3M8 5.5v3M10.8 5.5v3M4 10.5v2M12 10.5v2',
  bass: 'M5 12.5c4.5-1.2 6.5-3.6 6.5-6.3A3.1 3.1 0 0 0 8.4 3 3 3 0 0 0 5.4 6c0 1 .8 1.7 1.7 1.7M13.7 5h.01M13.7 7.8h.01',
  pad: 'M2 10.5c2-4 4-4 6 0s4 4 6 0M2 6.5c2-3 4-3 6 0s4 3 6 0',
  lead: 'M2 11 6.2 4.5V11l4.3-6.5V11L14 5.5',
  drums: 'M2.5 6.5a5.5 2.3 0 0 0 11 0 5.5 2.3 0 0 0-11 0zM2.5 6.5V11c0 1.3 2.5 2.3 5.5 2.3s5.5-1 5.5-2.3V6.5M9.5 5.8 13.5 2',
  string: 'M13.5 2.5 8.6 7.4M9.6 9.8c1-2.4-1-4.4-3.4-3.4-.7 1.2-3.7.8-3.7 3.8a3.3 3.3 0 0 0 3.3 3.3c3 0 2.6-3 3.8-3.7z',
  violin: 'M13.8 2.2 9.2 6.8M8.6 6.1c-1.3-1.1-2.9-.6-3.2.7-.2.9-.5 1-1.3 1.3-1.8.6-2 2.9-.7 4.2s3.6 1.1 4.2-.7c.3-.8.4-1.1 1.3-1.3 1.3-.3 1.8-1.9.7-3.2M4.7 11.3l3-3',
  horn: 'M2 6.5h6.2c1.8 0 3.3-1.2 5.3-3.5v8c-2-2.3-3.5-3.5-5.3-3.5M4.5 6.5v2.7a2 2 0 0 0 4 0V6.5M2 5.4v2.2',
  timpani: 'M2 5.5h12M2.5 5.5c0 4.3 2.3 6.5 5.5 6.5s5.5-2.2 5.5-6.5M5 11.5 4 14M11 11.5l1 2.5M6 5l4.5-3',
  mallet: 'M3 13V6M6.3 13V4.8M9.7 13V6M13 13V7.2M2 9.3h12',
  breath: 'M2.5 3.5l1.6-1 1 1.7M4.6 3.4l5.2 7.4c1 1.5 3.6 1 3.7-1.2V7.5M12 7.5h3M6.2 7.6 7.7 6.5M7.9 10 9.4 8.9',
  wavetable: 'M2 11.5c1.6 0 1.6-7 3.2-7s1.6 7 3.2 7 1.6-7 3.2-7S13 8 14 8',
  fm: 'M5 8a2 2 0 1 0 0-.01M9.5 4.5h3.5v7H9.5M7 8h6',
  analog: 'M2.5 11.5 8 4.5v7l5.5-7v7M2.5 13.8h11',
  device: 'M2.5 3.5h11v9h-11zM5.5 8a1.3 1.3 0 1 0 2.6 0 1.3 1.3 0 1 0-2.6 0M10.8 6v4',
  audio: 'M2.5 7v2M5.2 4.5v7M8 2.8v10.4M10.8 5v6M13.5 7v2',
  sampler: 'M2.5 3h4.7v4.4H2.5zM8.8 3h4.7v4.4H8.8zM2.5 8.8h4.7v4.4H2.5zM8.8 8.8h4.7v4.4H8.8z',
  plugin: 'M6 2.5V6M10 2.5V6M4 6h8v2.2a4 4 0 0 1-8 0zM8 12.2v1.8',
  clip: 'M2.5 3.5h11v9h-11zM4.8 9.8h2M7.2 7.8h2M9.4 6h2',
  midi: 'M3 4.5h3M8 8h3M4.5 11.5h3M11 4.5h2',
  effect: 'M4 2.5v5M4 11v2.5M8 2.5v2M8 8v5.5M12 2.5v6M12 12v1.5M2.6 9.2h2.8M6.6 6.2h2.8M10.6 10.2h2.8',
  sound: 'M6 12V3.8l7-1.3v8M6 12a1.8 1.8 0 1 1-3.6 0A1.8 1.8 0 0 1 6 12zM13 10.5a1.8 1.8 0 1 1-3.6 0 1.8 1.8 0 0 1 3.6 0z',
  all: 'M2.5 4h11M2.5 8h11M2.5 12h11',
  songs: 'M3 2.5h7l3 3v8H3zM5.5 11.5V8l4-.8v3.6',
  template: 'M2.5 3h11v3h-11zM2.5 8.5h5v4.5h-5zM10 8.5h3.5v4.5H10z',
  make: 'M8 2.5v11M2.5 8h11M4.6 4.6l6.8 6.8M11.4 4.6l-6.8 6.8',
};

export function Mark({ kind }: { kind: MarkKind }) {
  return <svg className="studio-mark" viewBox="0 0 16 16" aria-hidden="true"><path d={DRAWN[kind]} /></svg>;
}

const markOfInstrument = (i: Exclude<Instrument, 'recorded'>): MarkKind => (i === 'piano' ? 'keys' : i);
const RECORDED_MARKS: Record<RecordedName, MarkKind> = { strings: 'violin', violins: 'violin', cellos: 'violin', 'short-strings': 'violin', brass: 'horn', horns: 'horn', trombones: 'horn', tuba: 'horn', piano: 'keys', 'concert-drums': 'timpani' };
const markFor = (t: Pick<Track, 'instrument' | 'recorded'>): MarkKind => (t.instrument === 'recorded' ? RECORDED_MARKS[recordedOf(t)!.name] : markOfInstrument(t.instrument));

/** A track's picture: what plays it. */
export function markOf(t: Pick<Track, 'kind' | 'instrument' | 'recorded'>): MarkKind {
  return t.kind ?? markFor(t);
}

/** What plays a track, in words. */
export function playedBy(t: Pick<Track, 'kind' | 'instrument' | 'recorded'>): string {
  return t.kind === 'audio' ? 'Audio' : t.kind === 'sampler' ? 'Sampler' : t.kind === 'plugin' ? 'Plug-in' : instrumentName(t);
}

/** A Browser item's picture, and the color its kind has everywhere in the list. */
export function markOfItem(it: LibraryItem): { kind: MarkKind; color: string } {
  switch (it.category) {
    case 'drums': return { kind: 'drums', color: 'amber' };
    case 'clips': return { kind: 'clip', color: 'green' };
    case 'midi': return { kind: 'midi', color: 'pink' };
    case 'effects': return { kind: 'effect', color: 'violet' };
    case 'devices': return { kind: 'device', color: 'stone' };
    case 'instruments': return { kind: it.instrument ? markFor({ instrument: it.instrument, recorded: it.recorded }) : 'keys', color: 'blue' };
    default: return { kind: it.instrument ? markFor({ instrument: it.instrument, recorded: it.recorded }) : 'sound', color: 'teal' };
  }
}
