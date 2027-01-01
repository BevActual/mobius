import type { ReactNode } from 'react';
import { EnvelopeGraph, Knob, ParamGrid, Select, Switch, type Envelope } from '../../ui';
import type { EnvelopeRanges } from '../../ui/Instrument';
import {
  ANALOG_DEFAULTS, ANALOG_RANGE, analogOf, type AnalogWave, BOW_GRIP, BREATH_DEFAULTS, BREATH_RANGE, breathOf, type Pipe, ELECTRIC_DEFAULTS, ELECTRIC_RANGE, electricOf, type Fork, type Exciter,
  FM_ALGORITHMS, FM_DEFAULTS, FM_OPERATOR_RANGE, FM_RANGE, fmOf, type FmOperator, type FmSound, MALLET_DEFAULTS, MALLET_RANGE, malletOf, type Resonator, RECORDED, RECORDED_DEFAULTS, RECORDED_KEYS, RECORDED_NAMES, RECORDED_RANGE,
  RECORDED_RELEASE, recordedOf, type RecordedName, instrumentName, noteName, isSynth, SOUND_DEFAULTS, SOUND_RANGE, soundOf, type Sound, STRING_DEFAULTS, STRING_RANGE, stringOf, type Wood, TABLES, TABLE_NAMES, type Table, type Track,
  WAVETABLE_DEFAULTS, WAVETABLE_RANGE, wavetableOf,
} from './song-format';
import { override, type movedSettings } from './music-auto';
import { soundText } from './music-view';
import { SampleSlot } from './MusicSample';
import { CardGroup, SoundCard, type RingProps } from './MusicCard';
import { breathFace, filterFace, hertz, malletFace, stringFace, swellFace, tineFace, type Axis, type Face } from './MusicFaces';
import type { Wave } from './music-faces';

/**
 * Each instrument's card in the Device view: its picture and four main settings, then everything else in groups named for
 * what they do (docs/design/looks 96-music, 3-faces and 4-open). A drum kit's pads and a sampler have parts of their own in
 * Music.tsx.
 */

export const pct = (v: number) => `${Math.round(v * 100)}%`;
const RESONATOR_CHOICES = [{ value: 'marimba', label: 'Marimba' }, { value: 'beam', label: 'Beam' }, { value: 'membrane', label: 'Membrane' }, { value: 'plate', label: 'Plate' }, { value: 'pipe', label: 'Pipe' }, { value: 'bell', label: 'Bell' }] as const;
const RESONATOR_NOTES: Record<Resonator, string> = {
  marimba: 'A tuned bar: its partials two octaves and a third above, like a marimba or vibraphone.',
  beam: 'A free bar left untuned: bright, clangy partials, like a xylophone or glockenspiel.',
  membrane: 'A drum skin: its partials close together and out of tune, like a tom or tabla.',
  plate: 'A square metal plate: dense partials, like a gong or sheet of steel.',
  pipe: 'A pipe closed at one end: only the odd harmonics, hollow like a tubular chime.',
  bell: 'A bell: a hum an octave below, a minor third above, and a bright nominal.',
};
const RECORDED_CHOICES = RECORDED.map((n) => ({ value: n, label: RECORDED_NAMES[n] }));
const RECORDED_NOTES: Record<RecordedName, string> = {
  strings: 'Cellos below, violins above, on one keyboard.',
  violins: 'A section of violins, each note held with vibrato.',
  cellos: 'A section of cellos, each note held with vibrato.',
  'short-strings': 'Cellos with the bow bounced off the string: short and driving.',
  brass: 'Tuba, trombones and horns, each where it plays best.',
  horns: 'A French horn: round when soft, bold when loud.',
  trombones: 'A tenor trombone: dark when soft, brassy when loud.',
  tuba: 'A tuba, for the floor under everything.',
  piano: 'An old upright piano, close and woody.',
  'concert-drums': 'The bass drum on C1 and below, timpani above it.',
};
const FORK_CHOICES = [{ value: 'tine', label: 'Tine' }, { value: 'reed', label: 'Reed' }] as const;
const FORK_NOTES: Record<Fork, string> = {
  tine: 'A tine and tone bar over a magnetic pickup: round and bell-like, barking when played hard.',
  reed: 'A steel reed by an electrostatic pickup: reedier and shorter, with a nasal growl when played hard.',
};
const TABLE_CHOICES = [...TABLES, 'user' as const].map((t) => ({ value: t, label: TABLE_NAMES[t] }));
const SUB_OCTAVE_CHOICES = [{ value: '-1', label: '-1 oct' }, { value: '-2', label: '-2 oct' }] as const;
export const secs = (v: number) => (v < 1 ? `${Math.round(v * 1000)} ms` : `${v.toFixed(2)} s`);
const semis = (v: number) => `${v > 0 ? '+' : ''}${Math.round(v)} st`;
const cents = (v: number) => `${v > 0 ? '+' : ''}${Math.round(v)} ct`;
/** FM's operator knobs, each with what it does for the info line under the devices. */
const FM_CELLS: readonly { k: keyof FmOperator; name: string; log?: boolean; format: (v: number) => string; help: string }[] = [
  { k: 'ratio', name: 'Ratio', log: true, format: (v) => `×${Number(v.toFixed(2))}`, help: 'Its pitch as a multiple of the note’s: whole numbers stay in tune, others ring like a bell.' },
  { k: 'level', name: 'Level', format: pct, help: 'A carrier’s loudness; a modulator’s, how far it bends what it modulates: more is brighter.' },
  { k: 'attack', name: 'Attack', log: true, format: secs, help: 'How long its level takes to rise.' },
  { k: 'decay', name: 'Decay', log: true, format: secs, help: 'How long it takes to fall to Sustain.' },
  { k: 'sustain', name: 'Sustain', format: pct, help: 'Where it stays while the key is held.' },
  { k: 'release', name: 'Release', log: true, format: secs, help: 'How long it takes to fade once the key is let go.' },
];
const FM_NAMES = ['Stack', 'Two into one', 'Branch', 'Y', 'Two pairs', 'One into three', 'Three and one', 'Organ'];
const FM_CHOICES = FM_NAMES.map((name, i) => ({ value: String(i + 1), label: `${i + 1} · ${name}` }));
/** What an operator does in algorithm `a` (1 to 8): heard, or modulating others. */
function fmRole(a: number, op: number): string {
  const alg = FM_ALGORITHMS[a - 1]!;
  const into = alg.mods.map((m, i) => (m.includes(op) ? i + 1 : 0)).filter(Boolean);
  const heard = alg.carriers.includes(op);
  if (heard && into.length === 0) return 'Heard';
  if (into.length === 0) return 'Silent here';
  return `${heard ? 'Heard, and into' : 'Into'} ${into.join(' and ')}`;
}
/**
 * The algorithm drawn: operators as numbered boxes, the heard ones along the bottom, each modulator over what it
 * modulates, and operator 4's feedback as a loop.
 */
function FmDiagram({ algorithm, feedback }: { algorithm: number; feedback: number }) {
  const alg = FM_ALGORITHMS[algorithm - 1]!;
  // How far up each operator sits: heard at 0, a modulator one above the highest it modulates.
  const row = [0, 0, 0, 0];
  for (let op = 1; op <= 4; op++) {
    const targets = alg.mods.map((m, i) => (m.includes(op) ? i : -1)).filter((i) => i >= 0);
    if (targets.length > 0) row[op - 1] = 1 + Math.max(...targets.map((i) => row[i]!));
  }
  const rows = Math.max(...row) + 1;
  const W = 132, gap = 36, H = 14 + rows * gap, box = 18;
  const pos = [1, 2, 3, 4].map((op) => {
    const same = [1, 2, 3, 4].filter((o) => row[o - 1] === row[op - 1]);
    const k = same.indexOf(op);
    return { x: ((k + 1) * W) / (same.length + 1), y: H - 20 - row[op - 1]! * gap };
  });
  return (
    <svg className="studio-fm-diagram" viewBox={`0 0 ${W} ${H}`} width={W} height={H} role="img" aria-label={`Algorithm ${algorithm}: ${FM_NAMES[algorithm - 1]}`}>
      {alg.mods.flatMap((m, i) => m.map((from) => <line key={`${from}-${i}`} x1={pos[from - 1]!.x} y1={pos[from - 1]!.y + box / 2} x2={pos[i]!.x} y2={pos[i]!.y - box / 2} />))}
      {alg.carriers.map((c) => <line key={`out${c}`} x1={pos[c - 1]!.x} y1={pos[c - 1]!.y + box / 2} x2={pos[c - 1]!.x} y2={H - 1} data-out="true" />)}
      {feedback > 0 && <path d={`M ${pos[3]!.x + box / 2} ${pos[3]!.y} h 7 v ${-box / 2 - 4} h ${-box / 2 - 7} v 4`} data-loop="true" />}
      {pos.map((p, i) => (
        <g key={i} data-heard={alg.carriers.includes(i + 1) || undefined}>
          <rect x={p.x - box / 2} y={p.y - box / 2} width={box} height={box} rx={4} />
          <text x={p.x} y={p.y + 4}>{i + 1}</text>
        </g>
      ))}
    </svg>
  );
}

/** One setting on a card: how it reads, and what it does for the info line. */
interface Cell { k: string; name: string; format: (v: number) => string; help?: string; log?: boolean; /** Where its arc starts, when not at its default. */ origin?: number; whole?: boolean; step?: number; /** Shown the other way up: 1 less the setting (Softness for a hardness). */ flip?: boolean }
interface Group { name: string; cells?: readonly Cell[]; note?: ReactNode; before?: ReactNode; after?: ReactNode; wide?: boolean }
type Ranges = Record<string, { lo: number; hi: number }>;
type Settings = Record<string, unknown>;

const time = (v: number) => (v < 1 ? `${Math.round(v * 1000)} ms` : `${v.toFixed(1)} s`);
const signed = (v: number) => `${v > 0 ? '+' : ''}${Math.round(v * 100)}%`;

const EXCITER_CHOICES = [{ value: 'pluck', label: 'Plucked' }, { value: 'hammer', label: 'Struck' }, { value: 'bow', label: 'Bowed' }] as const;
const EXCITER_NOTES: Record<Exciter, string> = { pluck: 'Plucked: it rings on by itself, like a guitar or harp.', hammer: 'Struck: a hammer hits it once, like a piano or dulcimer.', bow: 'Bowed: it sounds for as long as the note is held, and notes that touch are played in one bow.' };
const WOOD_CHOICES = [{ value: 'none', label: 'None' }, { value: 'guitar', label: 'Guitar' }, { value: 'violin', label: 'Violin' }, { value: 'cello', label: 'Cello' }, { value: 'piano', label: 'Piano' }] as const;
const PIPE_CHOICES = [{ value: 'clarinet', label: 'Clarinet' }, { value: 'saxophone', label: 'Saxophone' }, { value: 'flute', label: 'Flute' }, { value: 'horn', label: 'Horn' }] as const;
const PIPE_NOTES: Record<Pipe, string> = {
  clarinet: 'A reed on an even pipe: hollow and round.',
  saxophone: 'A reed on a pipe that widens: full, and rough when pushed.',
  flute: 'Air across an edge: clear, with the breath in it.',
  horn: 'Lips on a long pipe: soft and round, brassy when blown hard.',
};
const SECOND_CHOICES = [{ value: 'none', label: 'Nothing' }, ...RESONATOR_CHOICES] as const;
const WAVE_CHOICES = [{ value: 'saw', label: 'Saw' }, { value: 'pulse', label: 'Pulse' }, { value: 'triangle', label: 'Triangle' }] as const;
/** What a body bends like when struck: a skin and a pipe are held at their ends, a bar is free. */
const HELD: Partial<Record<Resonator, boolean>> = { membrane: true, pipe: true };
const nameOf = (r: Resonator) => RESONATOR_CHOICES.find((c) => c.value === r)!.label;

/** How a player plays, shared by what is bowed and what is blown. */
const PLAYED: readonly Cell[] = [
  { k: 'shape', name: 'Phrasing', format: pct, help: 'How much each note is shaped, as a player would: long ones swell and settle, short ones are light, and the first of a phrase is leaned on.' },
  { k: 'slide', name: 'Slide', log: true, format: (v) => (v < 0.005 ? 'Off' : time(v)), help: 'How long a note takes to slide from the one it touches.' },
];

const ENVELOPES: Record<'analog' | 'wavetable', EnvelopeRanges> = { analog: { attack: [0.001, 5], decay: [0.01, 10], release: [0.005, 10] }, wavetable: { attack: [0.001, 10], decay: [0.01, 10], release: [0.005, 10] } };

type SetPatch = (patch: Settings, tag: string) => void;

/** One instrument's card, whole: what it shows is worked out from its settings each time. */
interface Card { kinds?: ReactNode; face?: Face; rings: readonly Cell[]; groups: readonly Group[]; values: Settings; ranges: Ranges; defaults: Settings; /** What its settings are called in what Mobius changed ("analog:drive"). */ key: string; idle?: (k: string) => boolean; more?: ReactNode }

export function InstrumentCard({ track, songPath, moved, proposed, onTrack }: {
  track: Track;
  /** The open song's page, for a sample dropped on a wavetable. */
  songPath: string;
  moved: ReturnType<typeof movedSettings>;
  proposed?: ReadonlySet<string>;
  onTrack: (fn: (t: Track) => void, tag?: string) => void;
}) {
  const card = cardOf(track, { songPath, onTrack, proposed });
  if (!card) return null;
  const { key, set, knob } = knobsOf(card, track, { moved, proposed, onTrack });
  // What Mobius changed and nobody has kept yet opens the card, so it is never out of sight.
  const front = new Set(card.rings.map((c) => c.k));
  const hidden = card.groups.some((g) => g.cells?.some((c) => !front.has(c.k) && proposed?.has(`${key}:${c.k}`)));
  const name = instrumentName(track);
  return (
    <SoundCard name={name} kinds={card.kinds} face={card.face} rings={card.rings.map(knob)} id="instrument" waiting={hidden} onSet={(patch, tag) => set(patch, tag)}>
      {card.groups.map((g) => (
        <CardGroup key={g.name} name={g.name} wide={g.wide}>
          {g.before}
          {g.cells && g.cells.length > 0 && <ParamGrid label={g.name} columns={g.wide ? 4 : 3}>{g.cells.map((c) => { const { label, ...rest } = knob(c); return <Knob key={c.k} label={label} {...rest} />; })}</ParamGrid>}
          {g.after}
          {g.note && <p className="studio-dev-note">{g.note}</p>}
        </CardGroup>
      ))}
      {card.more}
    </SoundCard>
  );
}

/** How a card's settings are turned: one setting as a knob, and putting several at once. */
function knobsOf(card: Card, track: Track, { moved, proposed, onTrack }: { moved: ReturnType<typeof movedSettings>; proposed?: ReadonlySet<string>; onTrack: (fn: (t: Track) => void, tag?: string) => void }) {
  const { values, ranges, defaults, key } = card;
  const set = (patch: Settings, tag: string) => put(track.instrument, onTrack, patch, `${key}:${tag}`);
  const knob = (c: Cell): RingProps => {
    const r = ranges[c.k]!, start = defaults[c.k] as number, v = values[c.k] as number;
    const turn = (x: number) => (c.flip ? r.hi + r.lo - x : x);
    return {
      label: c.name, value: turn(v), min: r.lo, max: r.hi, step: c.step ?? (c.whole ? 1 : 0.01), scale: c.log ? 'log' : 'linear', origin: c.origin ?? undefined, reset: turn(start),
      format: (x) => c.format(x), help: c.help, disabled: card.idle?.(c.k), proposed: proposed?.has(`${key}:${c.k}`),
      moved: c.k === 'cutoff' || c.k === 'resonance' ? moved.get(`synth:${c.k}`) : undefined,
      onChange: (x) => set({ [c.k]: c.whole ? Math.round(x) : Number(turn(x).toFixed(4)) }, c.k),
    };
  };
  return { key, set, knob };
}

/**
 * The few settings of a track's instrument that matter most, for the foot of the song (docs/design/looks 123): its card's
 * four main ones. A synth's shape is seen in its picture, one press away; how slowly it starts takes its place here.
 */
export function mainKnobs(track: Track, on: { songPath: string; moved: ReturnType<typeof movedSettings>; proposed?: ReadonlySet<string>; onTrack: (fn: (t: Track) => void, tag?: string) => void }): RingProps[] {
  const card = cardOf(track, on);
  if (!card) return [];
  const { knob } = knobsOf(card, track, on);
  if (card.key !== 'sound') return card.rings.map(knob);
  const [, bright, warm, wide] = card.rings;
  return [bright!, warm!, { k: 'attack', name: 'Slow in', log: true, step: 0.001, format: secs, help: 'How long each note takes to reach its full loudness.' }, wide!].map(knob);
}

/** Puts settings on a track's instrument, over what it has. */
function put(instrument: Track['instrument'], onTrack: (fn: (t: Track) => void, tag?: string) => void, patch: Settings, tag: string) {
  onTrack((t) => {
    if (t.instrument !== instrument) return;
    const over = { cutoff: patch.cutoff !== undefined, resonance: patch.resonance !== undefined };
    if (isSynth(t.instrument)) t.sound = { ...(t.sound ?? SOUND_DEFAULTS[t.instrument]), ...patch } as Sound;
    else if (t.instrument === 'fm') t.fm = { ...(fmOf(t) ?? FM_DEFAULTS), ...patch } as FmSound;
    else if (t.instrument === 'recorded') {
      // A track still called what it plays goes on being called that.
      if (typeof patch.name === 'string' && t.name === instrumentName(t)) t.name = RECORDED_NAMES[patch.name as RecordedName];
      t.recorded = { ...recordedOf(t)!, ...patch };
    } else {
      const now = settingsOn(t);
      if (now) (t as unknown as Record<string, unknown>)[t.instrument] = { ...now, ...patch };
    }
    // A hand on the filter overrides its automation until it is turned back on (Live 12, 25.4), as on an effect.
    if (over.cutoff) override(t, 'synth:cutoff');
    if (over.resonance) override(t, 'synth:resonance');
  }, tag);
}
const settingsOn = (t: Track): object | null => stringOf(t) ?? malletOf(t) ?? breathOf(t) ?? analogOf(t) ?? electricOf(t) ?? wavetableOf(t);

function cardOf(track: Track, { songPath, onTrack, proposed }: { songPath: string; onTrack: (fn: (t: Track) => void, tag?: string) => void; proposed?: ReadonlySet<string> }): Card | null {
  const make = <R extends Ranges>(key: string, values: object, ranges: R, defaults: object) => {
    const v = values as Settings, d = defaults as Settings;
    const axis = (k: string, step = 0.01, scale?: 'log'): Axis => ({ k, value: v[k] as number, min: ranges[k]!.lo, max: ranges[k]!.hi, step, reset: d[k] as number, ...(scale ? { scale } : {}) });
    const set: SetPatch = (patch, tag) => put(track.instrument, onTrack, patch, `${key}:${tag}`);
    return { base: { key, values: v, ranges: ranges as Ranges, defaults: d }, axis, set, waits: (...ks: string[]) => ks.some((k) => proposed?.has(`${key}:${k}`)) };
  };
  const envelope = (value: Envelope, reset: Envelope, key: string, set: SetPatch, ranges?: EnvelopeRanges) => (
    <EnvelopeGraph label="Envelope shape" value={value} reset={reset} ranges={ranges}
      proposed={proposed && { attack: proposed.has(`${key}:attack`), decay: proposed.has(`${key}:decay`), sustain: proposed.has(`${key}:sustain`), release: proposed.has(`${key}:release`) }}
      onChange={(e) => set({ attack: e.attack, decay: e.decay, sustain: e.sustain, release: e.release }, 'envelope')} />
  );

  const synth = soundOf(track);
  if (synth && isSynth(track.instrument)) {
    const start = SOUND_DEFAULTS[track.instrument], { base, axis, set, waits } = make('sound', synth, SOUND_RANGE, start);
    const read = (k: keyof Sound) => (v: number) => soundText(k, v);
    return {
      ...base,
      face: filterFace({ label: 'Its overtones, and the filter over them', name: 'Cutoff and resonance', waves: [{ wave: 'saw', level: synth.shape }, { wave: 'triangle', level: 1 - synth.shape }], cutoff: axis('cutoff', 10, 'log'), ring: axis('resonance'), sweep: synth.envAmount * 2, steep: 1, proposed: waits('cutoff', 'resonance') }),
      rings: [
        { k: 'shape', name: 'Shape', format: read('shape'), help: 'From a round triangle to a bright saw.' },
        { k: 'cutoff', name: 'Brightness', log: true, step: 10, format: hertz, help: 'Where the filter closes: lower is darker and rounder.' },
        { k: 'drive', name: 'Warmth', format: read('drive'), help: 'How hard it is driven: thicker, then rougher.' },
        { k: 'detune', name: 'Width', step: 1, format: read('detune'), help: 'A second voice this far out of tune, for a wider sound.' },
      ],
      groups: [
        { name: 'How each note swells', wide: true, before: envelope(synth, start, 'sound', set) },
        { name: 'What it is made of', cells: [
          { k: 'sub', name: 'Sub', format: read('sub'), help: 'A round voice an octave below.' },
          { k: 'resonance', name: 'Resonance', format: read('resonance'), help: 'How much it rings where the filter closes.' },
          { k: 'envAmount', name: 'Sweep', format: read('envAmount'), help: 'How far each note opens the filter.' },
        ] },
        { name: 'What moves by itself', cells: [
          { k: 'vibrato', name: 'Vibrato', step: 1, format: read('vibrato'), help: 'How far its pitch wavers.' },
          { k: 'rate', name: 'Rate', log: true, format: read('rate'), help: 'How fast it wavers.' },
        ] },
      ],
    };
  }

  const strung = stringOf(track);
  if (strung) {
    const { base, axis, set, waits } = make('string', strung, STRING_RANGE, STRING_DEFAULTS), bow = strung.exciter === 'bow';
    return {
      ...base,
      kinds: <Select label="Played by" hideLabel value={strung.exciter} choices={EXCITER_CHOICES} onChange={(e) => set({ exciter: e, ...(e === 'bow' && strung.grip === 0 ? { grip: BOW_GRIP } : {}) }, 'exciter')} />,
      face: stringFace({ how: strung.exciter, position: axis('position'), tone: strung.tone, damping: strung.damping, pair: strung.pair, body: { name: strung.body, amount: strung.bodyAmount, size: strung.bodySize }, proposed: waits('position') }),
      rings: [
        { k: 'position', name: bow ? 'Bowed at' : 'Struck at', format: pct, help: 'Where along the string, from the bridge to its middle: near the bridge is thin and bright.' },
        bow ? { k: 'grip', name: 'Grip', format: pct, help: 'How hard the bow holds the string: none only breathes on it, more is a full, singing tone.' } : { k: 'decay', name: 'Ring', log: true, format: time, help: 'How long a low note takes to die away.' },
        { k: 'tone', name: 'Softness', format: pct, flip: true, help: 'How soft what sets it going is: a fingertip or a pick, felt or wood.' },
        { k: 'bodyAmount', name: 'Body', format: pct, help: 'How much of the wood around the string is heard.' },
      ],
      idle: (k) => ((k === 'bodyAmount' || k === 'bodySize') && strung.body === 'none') || ((k === 'grip' || k === 'vibrato' || k === 'shape' || k === 'slide') && !bow),
      groups: [
        { name: 'What it is built into', before: <Select label="Body" value={strung.body} choices={WOOD_CHOICES} onChange={(w: Wood) => set({ body: w }, 'body')} />,
          cells: [{ k: 'bodySize', name: 'Size', log: true, format: (v) => `×${v.toFixed(2)}`, origin: 1, help: 'How big the body is: bigger is deeper.' }] },
        { name: 'The string', note: EXCITER_NOTES[strung.exciter], cells: [
          ...(bow ? [{ k: 'decay', name: 'Ring', log: true, format: time, help: 'How long it rings once the bow is lifted.' }] : []),
          { k: 'damping', name: 'Damping', format: pct, help: 'How fast the top dies away: bright steel to dull gut.' },
          { k: 'pair', name: 'Second string', format: (v) => (v < 0.05 ? 'Off' : `${v.toFixed(1)} ct`), help: 'Another string beside it, this far out of tune: they beat slowly against each other.' },
          { k: 'vary', name: 'Variation', format: pct, help: 'How unlike the last each note is.' },
        ] },
        { name: 'How it is played', cells: [...PLAYED, { k: 'vibrato', name: 'Vibrato', format: pct, help: 'The hand rocking on the string, once a note has settled.' }] },
      ],
    };
  }

  const struck = malletOf(track);
  if (struck) {
    const { base, axis, set, waits } = make('mallet', struck, MALLET_RANGE, MALLET_DEFAULTS), joined = struck.second !== 'none';
    return {
      ...base,
      kinds: <Select label="Resonator" hideLabel value={struck.resonator} choices={RESONATOR_CHOICES} onChange={(r) => set({ resonator: r }, 'resonator')} />,
      face: malletFace({ body: nameOf(struck.resonator), held: !!HELD[struck.resonator], position: axis('position'), hardness: axis('hardness'), second: struck.second === 'none' ? null : { name: nameOf(struck.second), held: !!HELD[struck.second] }, join: struck.join, balance: struck.balance, both: struck.both, proposed: waits('position', 'hardness') }),
      rings: [
        { k: 'position', name: 'Struck at', format: pct, help: 'Where it is struck, from its edge to its middle.' },
        { k: 'decay', name: 'Ring', log: true, format: time, help: 'How long it takes to die away.' },
        { k: 'hardness', name: 'Hardness', format: pct, help: 'A soft mallet is round, a hard one brings out the high partials.' },
        { k: 'material', name: 'Material', format: (v) => (v < 0.05 ? 'Metal' : v > 0.95 ? 'Wood' : pct(v)), help: 'Metal rings bright to the end; wood loses its top at once.' },
      ],
      idle: (k) => (!joined && ['tune', 'secondDecay', 'secondMaterial', 'join', 'balance'].includes(k)) || (struck.noise <= 0 && (k === 'noiseTone' || k === 'noiseLength')),
      groups: [
        { name: 'What it is joined to', wide: true, note: RESONATOR_NOTES[struck.resonator],
          before: <Select label="Second body" value={struck.second} choices={SECOND_CHOICES} onChange={(r) => set({ second: r }, 'second')} />,
          cells: [
            { k: 'join', name: 'Joined', format: pct, help: 'How firmly the two pull on each other: firmly, they become one new thing.' },
            { k: 'tune', name: 'Tuned', whole: true, origin: 0, format: semis, help: 'How far the second is from the note.' },
            { k: 'balance', name: 'Heard', format: (v) => (v < 0.02 ? 'First' : v > 0.98 ? 'Second' : pct(v)), help: 'Which of the two is heard.' },
            { k: 'secondDecay', name: 'Its ring', log: true, format: time, help: 'How long the second takes to die away.' },
            { k: 'secondMaterial', name: 'Its material', format: (v) => (v < 0.05 ? 'Metal' : v > 0.95 ? 'Wood' : pct(v)), help: 'What the second is made of, metal to wood.' },
          ],
          after: joined && <Switch label="Strike both" checked={struck.both} onChange={(on) => set({ both: on }, 'both')} /> },
        { name: 'How it is played', cells: [
          { k: 'noise', name: 'Rub', format: pct, help: 'Rubs it as well as striking it, so it can go on and on.' },
          { k: 'noiseTone', name: 'Rub tone', format: pct, help: 'A soft cloth to a wire brush.' },
          { k: 'noiseLength', name: 'Rub length', log: true, step: 0.005, format: time, help: 'How long it is rubbed for.' },
          { k: 'vary', name: 'Variation', format: pct, help: 'How unlike the last each strike is.' },
        ] },
      ],
    };
  }

  const blown = breathOf(track);
  if (blown) {
    const { base, axis, set, waits } = make('breath', blown, BREATH_RANGE, BREATH_DEFAULTS);
    return {
      ...base,
      kinds: <Select label="Pipe" hideLabel value={blown.pipe} choices={PIPE_CHOICES} onChange={(p) => set({ pipe: p }, 'pipe')} />,
      face: breathFace({ pipe: blown.pipe, blow: axis('blow'), bright: axis('bright'), air: blown.air, growl: blown.growl, proposed: waits('blow', 'bright') }),
      rings: [
        { k: 'blow', name: 'Blow', format: pct, help: 'How hard it is blown; a note played harder adds to it.' },
        { k: 'bright', name: 'Brightness', format: pct, help: 'Dark and covered, to open and bright.' },
        { k: 'air', name: 'Air', format: pct, help: 'How much of the breath itself is heard.' },
        { k: 'vibrato', name: 'Vibrato', format: pct, help: 'How much a held note wavers, once it has settled.' },
      ],
      groups: [
        { name: 'How it is played', note: PIPE_NOTES[blown.pipe], cells: [...PLAYED,
          { k: 'scoop', name: 'Scoop', format: pct, help: 'How far under a note starts, as a player leans up into it.' },
          { k: 'vary', name: 'Variation', format: pct, help: 'How unsteady the player is: no two notes quite alike.' },
          { k: 'growl', name: 'Growl', format: pct, help: 'A hum in the throat that roughens it.' },
          { k: 'vibratoRate', name: 'Rate', format: (v) => `${v.toFixed(1)} Hz`, help: 'How fast the vibrato is.' },
        ] },
        { name: 'How each note swells', cells: [
          { k: 'attack', name: 'Attack', log: true, step: 0.005, format: time, help: 'How long a note takes to speak.' },
          { k: 'release', name: 'Release', log: true, format: time, help: 'How long it takes to stop.' },
        ] },
      ],
    };
  }

  const keyed = electricOf(track);
  if (keyed) {
    const { base, axis, set, waits } = make('electric', keyed, ELECTRIC_RANGE, ELECTRIC_DEFAULTS);
    return {
      ...base,
      kinds: <Select label="Fork" hideLabel value={keyed.fork} choices={FORK_CHOICES} onChange={(f) => set({ fork: f }, 'fork')} />,
      face: tineFace({ hardness: axis('hardness'), bell: axis('bell'), drive: keyed.drive, reed: keyed.fork === 'reed', proposed: waits('hardness', 'bell') }),
      rings: [
        { k: 'decay', name: 'Decay', log: true, format: time, help: 'How long a note takes to die away.' },
        { k: 'hardness', name: 'Hardness', format: pct, help: 'A soft hammer is round, a hard one barks.' },
        { k: 'bell', name: 'Bell', format: pct, help: 'How much of the high ring is heard.' },
        { k: 'drive', name: 'Drive', format: pct, help: 'How hard the pickup is pushed.' },
      ],
      groups: [{ name: 'About it', note: FORK_NOTES[keyed.fork] }],
    };
  }

  const real = recordedOf(track);
  if (real) {
    const full = { ...real, release: real.release ?? RECORDED_RELEASE[real.name] };
    const { base, axis, set, waits } = make('recorded', full, RECORDED_RANGE, { ...RECORDED_DEFAULTS, release: RECORDED_RELEASE[real.name] });
    return {
      ...base,
      kinds: <Select label="Instrument" hideLabel value={real.name} choices={RECORDED_CHOICES} onChange={(n) => set({ name: n }, 'name')} />,
      face: swellFace({ attack: axis('attack'), release: axis('release'), tone: real.tone, dynamics: real.dynamics, proposed: waits('attack', 'release') }),
      rings: [
        { k: 'attack', name: 'Swell in', format: secs, help: 'How slowly each note comes in.' },
        { k: 'release', name: 'Die away', format: secs, help: 'How long it takes to fade once the key is let go.' },
        { k: 'tone', name: 'Tone', format: pct, help: 'Dark to open.' },
        { k: 'dynamics', name: 'Dynamics', format: pct, help: 'How much quieter a softly played note is.' },
      ],
      groups: [{ name: 'About it', note: <>{RECORDED_NOTES[real.name]} Recorded from {noteName(RECORDED_KEYS[real.name].low)} to {noteName(RECORDED_KEYS[real.name].high)}.</> }],
    };
  }

  const analog = analogOf(track);
  if (analog) {
    const { base, axis, set, waits } = make('analog', analog, ANALOG_RANGE, ANALOG_DEFAULTS);
    const pulse = analog.wave1 === 'pulse' || (analog.wave2 === 'pulse' && analog.second > 0);
    return {
      ...base,
      kinds: <Select label="First wave" hideLabel value={analog.wave1} choices={WAVE_CHOICES} onChange={(w: AnalogWave) => set({ wave1: w }, 'wave1')} />,
      face: filterFace({ label: 'Its overtones, and the filter over them', name: 'Brightness and resonance', waves: [{ wave: analog.wave1, level: 1 }, { wave: analog.wave2, level: analog.second }, { wave: 'pulse', level: analog.sub * 0.4 }], cutoff: axis('cutoff', 1, 'log'), ring: axis('resonance'), sweep: analog.filterEnv * 5 * 0.5, proposed: waits('cutoff', 'resonance') }),
      rings: [
        { k: 'cutoff', name: 'Brightness', log: true, step: 1, format: hertz, help: 'Where the filter closes: lower is darker and rounder.' },
        { k: 'resonance', name: 'Resonance', format: pct, help: 'How much it rings where it closes; all the way up, it sings by itself.' },
        { k: 'drive', name: 'Warmth', format: pct, help: 'How hard the sound is pushed into the filter: thicker, then rougher.' },
        { k: 'drift', name: 'Movement', format: pct, help: 'How unsteady it is: tuning, filter and timing that are never quite the same twice.' },
      ],
      idle: (k) => (k === 'width' && !pulse) || ((k === 'interval' || k === 'detune') && !analog.second),
      groups: [
        { name: 'Two waves', before: <Select label="Second wave" value={analog.wave2} choices={WAVE_CHOICES} disabled={!analog.second} onChange={(w: AnalogWave) => set({ wave2: w }, 'wave2')} />, cells: [
          { k: 'second', name: 'Second', format: pct, help: 'How loud the second wave is.' },
          { k: 'interval', name: 'Interval', whole: true, origin: 0, format: semis, help: 'How far the second one is from the note.' },
          { k: 'detune', name: 'Detune', format: (v) => `${Math.round(v)} ct`, help: 'How far apart the two are tuned: a little beats slowly, more sounds like many.' },
          { k: 'width', name: 'Pulse width', format: pct, help: 'How long of each round a pulse is up: 50% is hollow, thinner is more nasal.' },
          { k: 'sub', name: 'Sub', format: pct, help: 'A square an octave below.' },
          { k: 'noise', name: 'Noise', format: pct, help: 'Hiss, for breath and hits.' },
        ] },
        { name: 'How each note swells', wide: true, before: envelope(analog, ANALOG_DEFAULTS, 'analog', set, ENVELOPES.analog) },
        { name: 'How each note opens', cells: [
          { k: 'filterEnv', name: 'Opens', origin: 0, format: (v) => `${v > 0 ? '+' : ''}${(v * 5).toFixed(1)} oct`, help: 'How far each note opens the filter, or closes it.' },
          { k: 'filterAttack', name: 'Attack', log: true, step: 0.001, format: secs, help: 'How long it takes to open.' },
          { k: 'filterDecay', name: 'Decay', log: true, format: secs, help: 'How long it takes to fall back.' },
          { k: 'filterSustain', name: 'Sustain', format: pct, help: 'How open it stays while the key is held.' },
          { k: 'track', name: 'Follows keys', format: pct, help: 'How much brighter higher notes are.' },
        ] },
        { name: 'How it is played', cells: [{ k: 'glide', name: 'Glide', format: (v) => (v < 0.005 ? 'Off' : secs(v)), help: 'How long a note slides from the one before it.' },
          { k: 'level', name: 'Level', step: 0.5, origin: 0, format: (v) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(1)} dB`, help: 'How loud it comes out, before its effects.' }],
          after: <Switch label="One note at a time" checked={analog.mono} onChange={(on) => set({ mono: on }, 'mono')} /> },
      ],
    };
  }

  const waved = wavetableOf(track);
  if (waved) {
    const { base, axis, set, waits } = make('wavetable', waved, WAVETABLE_RANGE, WAVETABLE_DEFAULTS);
    const osc = (n: 1 | 2): Group => ({
      name: n === 1 ? 'First wave' : 'Second wave',
      before: <Select label="Table" value={waved[`table${n}`]} choices={TABLE_CHOICES} onChange={(t: Table) => set({ [`table${n}`]: t }, `table${n}`)} />,
      cells: [
        ...(n === 2 ? [{ k: 'position2', name: 'Position', format: pct, help: 'Where along its table it reads.' }] : []),
        { k: `level${n}`, name: 'Level', format: pct, help: 'How loud it is.' },
        { k: `transpose${n}`, name: 'Transpose', whole: true, origin: 0, format: semis, help: 'How far it is from the note.' },
        { k: `detune${n}`, name: 'Detune', step: 1, origin: 0, format: cents, help: 'Its fine tuning.' },
      ],
    });
    const wave = (t: Table): Wave => (t === 'basic' ? 'saw' : t === 'harmonics' ? 'pulse' : 'saw');
    return {
      ...base,
      face: filterFace({ label: 'Its overtones, and the filter over them', name: 'Brightness and resonance', waves: [{ wave: waved.table1 === 'basic' && waved.position1 < 0.34 ? 'triangle' : wave(waved.table1), level: waved.level1 }, { wave: wave(waved.table2), level: waved.level2 }], cutoff: axis('cutoff', 1, 'log'), ring: axis('resonance'), sweep: waved.filterEnv * 2, steep: 1, proposed: waits('cutoff', 'resonance') }),
      rings: [
        { k: 'position1', name: 'Position', format: pct, help: 'Where along the first wave’s table it reads: this is its color.' },
        { k: 'cutoff', name: 'Brightness', log: true, step: 1, format: hertz, help: 'Where the filter closes.' },
        { k: 'unison', name: 'Voices', whole: true, format: (v) => (Math.round(v) === 1 ? 'One' : String(Math.round(v))), help: 'How many copies play at once, spread apart.' },
        { k: 'lfoPosition', name: 'Movement', format: pct, help: 'How far the position sways by itself.' },
      ],
      groups: [
        osc(1), osc(2),
        { name: 'How each note swells', wide: true, before: envelope(waved, WAVETABLE_DEFAULTS, 'wavetable', set, ENVELOPES.wavetable) },
        { name: 'What moves by itself', cells: [
          { k: 'lfoRate', name: 'Sway rate', log: true, format: (v) => `${v < 1 ? v.toFixed(2) : v.toFixed(1)} Hz`, help: 'How fast the position sways.' },
          { k: 'envPosition', name: 'Each note', origin: 0, format: signed, help: 'How far each note moves the position as it starts.' },
          { k: 'modDecay', name: 'Settles in', log: true, format: secs, help: 'How long that takes to settle.' },
          { k: 'filterEnv', name: 'Opens', format: pct, help: 'How far each note opens the filter.' },
          { k: 'resonance', name: 'Resonance', format: pct, help: 'How much it rings where the filter closes.' },
        ] },
        { name: 'Under and around it', before: <Select label="Sub octave" value={String(waved.subOctave)} choices={SUB_OCTAVE_CHOICES} onChange={(o) => set({ subOctave: o === '-2' ? -2 : -1 }, 'subOctave')} />, cells: [
          { k: 'sub', name: 'Sub', format: pct, help: 'A round voice below.' },
          { k: 'spread', name: 'Spread', format: pct, help: 'How far apart the voices are, in tuning and from left to right.' },
          { k: 'fm', name: 'FM', format: pct, help: 'How far the second wave bends the first.' },
        ] },
        // Its own table (Live 12's Wavetable takes a dropped sample): one cycle from each of 16 places along it.
        { name: 'Your table', note: track.userTable ? 'Pick Your sample as a wave’s table; Position moves along the sample.' : 'Drop a sound to make a table of its own: one cycle from each of 16 places along it.', before: (
          <SampleSlot label="Table sample" songPath={songPath} sample={track.userTable} onSample={(next) => onTrack((t) => {
            if (t.instrument !== 'wavetable') return;
            const w = { ...WAVETABLE_DEFAULTS, ...t.wavetable };
            if (next) {
              t.userTable = { file: next.file };
              // A new table is heard at once: the first wave reads it unless one already does.
              if (w.table1 !== 'user' && w.table2 !== 'user') t.wavetable = { ...w, table1: 'user' };
            } else {
              delete t.userTable;
              t.wavetable = { ...w, table1: w.table1 === 'user' ? 'basic' : w.table1, table2: w.table2 === 'user' ? 'harmonics' : w.table2 };
            }
          }, 'wavetable:userTable')} />
        ) },
      ],
    };
  }

  const fm = fmOf(track);
  if (fm) {
    const { base, axis, set, waits } = make('fm', fm, FM_RANGE, FM_DEFAULTS);
    const setOperator = (i: number, patch: Partial<FmOperator>, tag: string) => onTrack((t) => {
      if (t.instrument !== 'fm') return;
      const f = fmOf(t) ?? FM_DEFAULTS;
      t.fm = { ...f, operators: f.operators.map((o, k) => (k === i ? { ...o, ...patch } : { ...o })) as FmSound['operators'] };
    }, `fm:op${i + 1}.${tag}`);
    const alg = FM_ALGORITHMS[fm.algorithm - 1]!;
    // The more its modulators push, the more overtones there are to filter.
    const push = Math.min(1, alg.mods.flat().reduce((sum, op) => sum + fm.operators[op - 1]!.level, 0) + fm.feedback);
    return {
      ...base,
      face: filterFace({ label: 'Its overtones, and the filter over them', name: 'Brightness and resonance', waves: [{ wave: 'saw', level: push }, { wave: 'sine', level: 1 - push * 0.6 }], cutoff: axis('cutoff', 1, 'log'), ring: axis('resonance'), steep: 1, proposed: waits('cutoff', 'resonance') }),
      rings: [
        { k: 'algorithm', name: 'Algorithm', whole: true, format: (v) => String(Math.round(v)), help: 'Which operators bend which: eight ways to wire the four.' },
        { k: 'feedback', name: 'Feedback', format: pct, help: 'Operator 4 into itself: from a sine towards a saw, then noise.' },
        { k: 'cutoff', name: 'Brightness', log: true, step: 1, format: hertz, help: 'Where the filter closes.' },
        { k: 'resonance', name: 'Resonance', format: pct, help: 'How much it rings where the filter closes.' },
      ],
      groups: [{ name: 'Algorithm', before: <><Select label="Algorithm" hideLabel value={String(fm.algorithm)} choices={FM_CHOICES} onChange={(a) => set({ algorithm: Number(a) }, 'algorithm')} /><FmDiagram algorithm={fm.algorithm} feedback={fm.feedback} /></> }],
      more: fm.operators.map((o, i) => (
        <CardGroup key={i} name={`Operator ${i + 1}`}>
          <span className="studio-fm-role" data-heard={alg.carriers.includes(i + 1) || undefined}>{fmRole(fm.algorithm, i + 1)}</span>
          <ParamGrid label={`Operator ${i + 1}`} columns={3}>
            {FM_CELLS.map(({ k, name, log, format, help }) => (
              <Knob key={k} label={name} value={o[k]} min={FM_OPERATOR_RANGE[k].lo} max={FM_OPERATOR_RANGE[k].hi} step={0.01} scale={log ? 'log' : 'linear'} origin={k === 'level' ? 0 : FM_DEFAULTS.operators[i]![k]} reset={FM_DEFAULTS.operators[i]![k]} format={format}
                help={help} proposed={proposed?.has(`fm:op${i + 1}.${k}`)} onChange={(v) => setOperator(i, { [k]: v }, k)} />
            ))}
          </ParamGrid>
        </CardGroup>
      )),
    };
  }
  return null;
}
