// Sizes, choices and small pieces that several parts of Music's editor use.
import { type ExportFormat, EXPORT_FORMAT, EXPORT_FORMATS } from '../studio-export';
import { type Instrument, type ExpressionName, type SongNote, CLIP_BARS, DRUMS, SIGNATURE_UNITS, KEYS, FOLLOW_ACTIONS, FOLLOW_NAMES } from '../song-format';
import { type TransformId, type TransformSettings, runTransform, type ArpStyle } from '../../notes/note-transform';
import { loadTransformSettings } from '../StudioTransform';
import { GRIDS, type Picked } from '../studio-view';
import type { MenuEntry } from '../../../ui';


/** The sidebar's Sounds put a track on the open song; the editor listens while it is on screen. */
export const ADD_TRACK = 'mobius:studio-add-track';
/** An audio clip's file, by its own name: "Samples/Recorded/take 1.wav" is "take 1". */
export const fileName = (file: string) => file.split(/[\\/]/).pop()?.replace(/\.[^.]+$/, '') || file;
/** Adds a track of a sound to the open song, an audio track (Live 12, chapter 9: it plays recordings and samples), or a
 *  Sampler track (36.8: its notes play a sample). */
export const askToAddTrack = (instrument: Instrument | 'audio' | 'sampler') => window.dispatchEvent(new CustomEvent<Instrument | 'audio' | 'sampler'>(ADD_TRACK, { detail: instrument }));
/** The engine's Freeze, once it has one (music.freeze). */
export type FreezeTrack = (path: string, trackId: string, song?: unknown) => Promise<{ ok: true; file: string; /** The file's length (newer apps). */ seconds?: number } | { ok: false; message: string }>;
/** The engine's stems export, once it has one (music.renderStems). */
export function savedExportFormat(): ExportFormat {
  try { const v = window.localStorage.getItem(EXPORT_FORMAT); return EXPORT_FORMATS.some((f) => f.id === v) ? (v as ExportFormat) : 'wav32'; } catch { return 'wav32'; }
}
export type RenderStems = (path: string, name: string, song?: unknown, format?: ExportFormat) => Promise<{ ok: true; saved: string; path: string; files: { file: string; peakDb: number; over: boolean }[] } | { ok: false; message: string }>;
/** The order the sidebar lists sounds in: drums first, as most songs start with a beat. */
export const SOUNDS: Instrument[] = ['drums', 'bass', 'piano', 'recorded', 'pad', 'lead', 'string', 'mallet', 'breath', 'electric', 'analog', 'wavetable', 'fm', 'device'];

/** The narrowest a beat is drawn in the arrangement; it otherwise fits the song to the window. */
export const BEAT_MIN = 2;
export const HEAD_W = 196;
export const ROLL_BEAT_W = 40;
export const KEYS_W = 64;
export const ROW_H = 14;
export const MELODY_TOP = 108;
export const MELODY_BOTTOM = 21;
/** Where a piano roll with no notes opens, as if this were its highest: C6 is the top row then. */
export const EMPTY_TOP = 82;
/** Drums get taller rows and room for their names, since there are only a few of them. */
export const DRUM_ROW_H = 26;
export const DRUM_KEYS_W = 96;
/** The velocity lane under the roll. */
export const VEL_H = 64;
/** A note's expression lines as the lane draws them: bend a semitone a step within an octave either way (a file may
 * bend further, to 48), slide and pressure 0 to 1. */
export const EXPR_LANES: Record<ExpressionName, { lo: number; hi: number }> = { bend: { lo: -12, hi: 12 }, slide: { lo: 0, hi: 1 }, pressure: { lo: 0, hi: 1 } };
export const EXPR_NAMES: Record<ExpressionName, string> = { bend: 'Pitch bend', slide: 'Slide', pressure: 'Pressure' };
export const exprText = (k: ExpressionName, v: number) => (k === 'bend' ? `${v > 0 ? '+' : ''}${v.toFixed(1)} st` : `${Math.round(v * 100)}%`);
/** The clip envelope lane under the velocities (Live 12, 27). */
export const ENV_H = 64;

export const Icon = ({ d, fill }: { d: string; fill?: boolean }) => <svg viewBox="0 0 20 20" aria-hidden="true" data-fill={fill || undefined}><path d={d} /></svg>;

export const ICONS = {
  play: 'M6.5 4.2v11.6L15.8 10z',
  stop: 'M5.5 5.5h9v9h-9z',
  loop: 'M4 9V8a3 3 0 0 1 3-3h8l-2.2-2.2M16 11v1a3 3 0 0 1-3 3H5l2.2 2.2',
  keys: 'M3.5 5.5h13v9h-13zM7.5 5.5v5M10 10.5v4M12.5 5.5v5',
  mixer: 'M5 4v12M10 4v12M15 4v12M3.5 12h3M8.5 7h3M13.5 10h3',
  transform: 'M4 16 12 8M12 3.5v2.5M15.5 5 14 6.5M16.5 9H14',
  generate: 'M4.5 4.5h11v11h-11zM8 8h.01M12 12h.01M12 8h.01M8 12h.01',
  draw: 'M12.5 4.5l3 3-8 8H4.5v-3zM10.5 6.5l3 3',
  addLine: 'M10 5.500v9M5.500 10h9',
  hideLine: 'M6.500 6.500l7 7M13.500 6.500l-7 7',
  auto: 'M3.5 14.5l4-6 4 3 5-7',
  fold: 'M4 4h12M4 16h12M10 6.5v2.5M8.5 7.8 10 9.2l1.5-1.4M10 13.5V11M8.5 12.2 10 10.8l1.5 1.4',
  together: 'M3.5 5h7v4h-7zM9.5 11h7v4h-7zM13.5 5h3M3.5 15h3',
  expression: 'M3.5 12.5c2.5 0 2.5-6 5-6s2.5 7 5 7c1.6 0 2-1.5 3-3',
  pool: 'M3.5 14.5v-4M7 14.5v-7M10.5 14.5v-5M14 14.5v-9M16.5 14.5v-4',
  export: 'M10 3.5v9M6.5 9l3.5 3.5L13.5 9M4 14.5v2h12v-2',
  locPrev: 'M12.5 5.5 8 10l4.5 4.5M5.5 5v10',
  locSet: 'M6.5 4v12M6.5 4.5h7l-2 2.5 2 2.5h-7',
  locNext: 'M7.5 5.5 12 10l-4.5 4.5M14.5 5v10',
  follow: 'M4 6.5h8.5M10 4l2.5 2.5L10 9M16 13.5H7.5M10 11l-2.5 2.5L10 16',
};

/**
 * The notes editor's Transform menu, Quantize first: each row changes the picked notes, or all of them when none are
 * picked, with the settings last set in the Transform panel (StudioTransform.tsx), which the last row opens.
 */
export function transformEntries(drums: boolean, apply: (fn: (n: SongNote[], picked: ReadonlySet<number>) => { notes: SongNote[]; picked: Set<number> }) => void, grid: number, span: number, key: string, edges: readonly number[], openPanel: () => void): MenuEntry[] {
  const place = { grid, total: span, key, drums, edges };
  const go = (id: TransformId, also?: (s: TransformSettings) => TransformSettings) => () => {
    const { all } = loadTransformSettings();
    apply((n, p) => runTransform(id, also ? also(all) : all, n, p, place, Date.now() % 9973 + 1));
  };
  const arp = (style: ArpStyle) => go('arpeggiate', (s) => ({ ...s, arpeggiate: { ...s.arpeggiate, style } }));
  return [
    { label: 'Quantize', detail: 'Notes pulled to the grid', keys: 'Q', run: go('quantize') },
    ...(drums ? [] : [
      { label: 'Arpeggiate up', detail: 'Each chord a note at a time, low to high', separated: true, run: arp('up') },
      { label: 'Arpeggiate down', detail: 'High to low', run: arp('down') },
      { label: 'Arpeggiate up and down', detail: 'Low to high and back', run: arp('updown') },
      { label: 'Strum', detail: 'Each chord spread out like a guitar', separated: true, run: go('strum') },
      { label: 'Fit to key', detail: `Notes outside ${key} moved to the nearest in it`, run: go('fit-key') },
    ]),
    { label: 'Chop', detail: 'Long notes cut into shorter ones', separated: !drums, run: go('chop') },
    { label: 'Connect', detail: 'Each note held until the next', run: go('connect') },
    { label: 'Reverse', detail: 'Played backwards', run: go('reverse') },
    { label: 'Ornament', detail: drums ? 'A flam before each hit' : 'Flams or grace notes before each note', separated: true, run: go('ornament') },
    { label: 'Recombine', detail: 'Pitches, lengths or velocities handed round', run: go('recombine') },
    { label: 'Humanize', detail: 'Timing and velocity loosened a little', run: go('humanize') },
    { label: 'Transform settings…', detail: 'Each tool with its settings, heard as you change them', separated: true, run: openPanel },
  ];
}

export const DETAIL_VIEWS = [{ value: 'device', label: 'Sound' }, { value: 'notes', label: 'Notes' }] as const;
export const LENGTH_CHOICES = CLIP_BARS.map((b) => ({ value: String(b), label: `${b} ${b === 1 ? 'bar' : 'bars'}` }));
/** The octaves a melody's steps can start from, named by the two octaves they show. */
export const OCTAVE_CHOICES = [1, 2, 3, 4, 5, 6].map((o) => ({ value: String(o), label: `C${o}–C${o + 2}` }));
export const STEP_VIEWS = [{ value: 'notes', label: 'Piano roll' }, { value: 'steps', label: 'Steps' }] as const;
/** The drums bottom to top, as pads and step rows read them: kick first. */
export const DRUMS_UP = [...DRUMS].reverse();
export const COUNT_IN_KEY = 'mobius.music.countIn';
export const KNOBS_KEY = 'mobius.music.recordKnobs';
export const UNIT_CHOICES = SIGNATURE_UNITS.map((u) => ({ value: String(u), label: String(u) }));
export const KEY_CHOICES = KEYS.map((k) => ({ value: k, label: k }));
export const FOLLOW_CHOICES = FOLLOW_ACTIONS.map((a) => ({ value: a, label: FOLLOW_NAMES[a] }));
export const GRID_CHOICES = GRIDS.map((g) => ({ value: String(g.beats), label: g.label }));

/** How the piano roll is being pressed on: a note moved or stretched, a box drawn, or a click that may add a note. */
export type Gesture =
  | { kind: 'move'; x: number; y: number; db: number; dr: number; moved: boolean; hit: number; wasPicked: boolean; shift: boolean }
  | { kind: 'stretch'; x: number; dl: number; these: Picked }
  | { kind: 'empty'; x: number; y: number; beat: number; row: number; box: boolean; shift: boolean }
  // Draw mode: a stroke along one row that writes a note in each grid cell it crosses, or takes them out if it began on one.
  | { kind: 'paint'; row: number; erase: boolean; done: Set<number>; tag: string };
