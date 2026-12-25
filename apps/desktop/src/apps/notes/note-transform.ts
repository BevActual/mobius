import { keyPitches, type SongNote } from '../music/song-format';
import { settle, snapNear, type Picked } from '../music/studio-view';

/**
 * The notes editor's Transform menu, kept apart from the screen so it can be tested. Each tool works on the picked
 * notes, or on all of them when none are picked, and gives back the notes in order with what it made picked.
 */
export type TransformId = 'quantize' | 'arpeggiate' | 'strum' | 'chop' | 'connect' | 'humanize' | 'reverse' | 'fit-key' | 'ornament' | 'recombine';

const round = (n: number) => Math.round(n * 1000) / 1000;
const EPS = 1e-6;

/** Which notes a tool works on: the picked ones, or every note when none are. */
const chosenOf = (notes: readonly SongNote[], picked: Picked) => (picked.size === 0 ? new Set(notes.map((_, i) => i)) : new Set(picked));

/**
 * The list again: notes not chosen as they were, and each chosen note replaced by what the tool `made` of it (itself
 * when it made nothing). What came of a pick stays picked; working on every note picks nothing.
 */
function rebuild(notes: readonly SongNote[], chosen: ReadonlySet<number>, made: Map<number, SongNote[]>, keep: boolean) {
  return settle(notes.flatMap((note, i) => (chosen.has(i) ? (made.get(i) ?? [note]).map((n) => ({ note: n, picked: keep })) : [{ note, picked: false }])));
}

/** The chosen notes grouped into chords: notes that start together. */
function chords(notes: readonly SongNote[], chosen: ReadonlySet<number>): number[][] {
  const groups: number[][] = [];
  [...chosen].sort((a, b) => notes[a]!.start - notes[b]!.start).forEach((i) => {
    const last = groups[groups.length - 1];
    if (last && Math.abs(notes[last[0]!]!.start - notes[i]!.start) < EPS) last.push(i);
    else groups.push([i]);
  });
  return groups;
}

/** The orders an arpeggio can play a chord in. */
export const ARP_STYLES = [
  { id: 'up', name: 'Up' }, { id: 'down', name: 'Down' }, { id: 'updown', name: 'Up and down' }, { id: 'downup', name: 'Down and up' },
  { id: 'converge', name: 'Outside in' }, { id: 'diverge', name: 'Inside out' }, { id: 'random', name: 'Random' },
] as const;
export type ArpStyle = (typeof ARP_STYLES)[number]['id'];

/** A chord's notes (low to high) in the order `style` plays them, once round. */
function arpOrder<T>(these: readonly T[], style: ArpStyle, next: () => number): T[] {
  const up = [...these], down = [...these].reverse();
  switch (style) {
    case 'down': return down;
    case 'updown': return [...up, ...up.slice(1, -1).reverse()];
    case 'downup': return [...down, ...down.slice(1, -1).reverse()];
    case 'converge': case 'diverge': {
      const out: T[] = [];
      for (let lo = 0, hi = up.length - 1; lo <= hi; lo++, hi--) { out.push(up[lo]!); if (hi !== lo) out.push(up[hi]!); }
      return style === 'converge' ? out : out.reverse();
    }
    case 'random': {
      const out = [...up];
      for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(next() * (i + 1)); [out[i], out[j]] = [out[j]!, out[i]!]; }
      return out;
    }
    default: return up;
  }
}

/** How an arpeggio plays beyond its order: how long each note sounds (a share of its step), and how it climbs. */
export interface ArpOptions {
  /** Each note's length as a share of its step, 0.1 to 1. */
  gate?: number;
  /** Semitones each pass round the chord moves by, -12 to 12, for `steps` passes before it starts again from the chord. */
  distance?: number;
  steps?: number;
  /** For Random: the same seed plays the same order. */
  seed?: number;
}

/**
 * Each chord played one note at a time, a step (`rate` beats) each, for as long as the chord lasted, in the order of
 * `style`; each pass round can climb or fall by `distance` semitones, `steps` passes before it starts over. A note on
 * its own is left alone.
 */
export function arpeggiate(notes: readonly SongNote[], picked: Picked, rate: number, style: ArpStyle = 'up', opts: ArpOptions = {}) {
  const gate = Math.max(0.1, Math.min(1, opts.gate ?? 1));
  const distance = Math.round(opts.distance ?? 0), steps = Math.max(1, Math.round(opts.steps ?? 1));
  const next = random(opts.seed ?? 1);
  const chosen = chosenOf(notes, picked);
  const made = new Map<number, SongNote[]>();
  for (const group of chords(notes, chosen)) {
    if (group.length < 2) continue;
    const these = group.map((i) => notes[i]!).sort((a, b) => a.pitch - b.pitch);
    const start = these[0]!.start;
    const end = Math.max(...these.map((n) => n.start + n.length));
    const out: SongNote[] = [];
    let order = arpOrder(these, style, next);
    for (let k = 0, at = start; at < end - EPS; k++, at = round(start + k * rate)) {
      if (k > 0 && k % order.length === 0 && style === 'random') order = arpOrder(these, style, next);
      const n = order[k % order.length]!;
      const lift = distance * (Math.floor(k / order.length) % steps);
      out.push({ ...n, pitch: Math.max(0, Math.min(127, n.pitch + lift)), start: at, length: round(Math.max(0.0625 * gate, Math.min(rate, end - at) * gate)) });
    }
    made.set(group[0]!, out);
    group.slice(1).forEach((i) => made.set(i, []));
  }
  return rebuild(notes, chosen, made, picked.size > 0);
}

/**
 * Each chord spread out like a strummed guitar: each note `step` beats after the one below it (above it when
 * `down`), ending where it did. `tension` bends the spacing: above 0 the strum speeds up into the last notes, below 0
 * it starts fast and slows, the whole spread staying the same. The spread never takes a note below a sixty-fourth.
 */
export function strum(notes: readonly SongNote[], picked: Picked, step: number, down = false, tension = 0) {
  const bend = 2 ** Math.max(-1, Math.min(1, tension));
  const chosen = chosenOf(notes, picked);
  const made = new Map<number, SongNote[]>();
  for (const group of chords(notes, chosen)) {
    if (group.length < 2) continue;
    const order = [...group].sort((a, b) => (down ? notes[b]!.pitch - notes[a]!.pitch : notes[a]!.pitch - notes[b]!.pitch));
    order.forEach((i, k) => {
      const n = notes[i]!;
      const last = order.length - 1;
      const shift = Math.min(last * step * (k / last) ** (1 / bend), Math.max(0, n.length - 0.0625));
      const start = round(n.start + shift);
      made.set(i, [{ ...n, start, length: round(n.start + n.length - start) }]);
    });
  }
  return rebuild(notes, chosen, made, picked.size > 0);
}

/**
 * Each note longer than a grid step cut into notes a step long, keeping its end; or, given `parts`, each note cut
 * into that many equal notes. `gap` leaves that share of each piece silent, so the cuts are heard.
 */
export function chop(notes: readonly SongNote[], picked: Picked, grid: number, parts = 0, gap = 0) {
  const chosen = chosenOf(notes, picked);
  const made = new Map<number, SongNote[]>();
  const keep = 1 - Math.max(0, Math.min(0.9, gap));
  chosen.forEach((i) => {
    const n = notes[i]!;
    const step = parts >= 2 ? n.length / Math.round(parts) : grid;
    if (n.length <= step + EPS) return;
    const out: SongNote[] = [];
    const end = n.start + n.length;
    for (let k = 0, at = n.start; at < end - EPS; k++, at = round(n.start + k * step)) out.push({ ...n, start: at, length: round(Math.max(0.0156, Math.min(step, end - at) * keep)) });
    made.set(i, out);
  });
  return rebuild(notes, chosen, made, picked.size > 0);
}

/** Each note held until the next one starts (legato). The last notes keep their length. */
export function connect(notes: readonly SongNote[], picked: Picked) {
  const chosen = chosenOf(notes, picked);
  const starts = [...new Set([...chosen].map((i) => notes[i]!.start))].sort((a, b) => a - b);
  const made = new Map<number, SongNote[]>();
  chosen.forEach((i) => {
    const n = notes[i]!;
    const next = starts.find((s) => s > n.start + EPS);
    if (next !== undefined) made.set(i, [{ ...n, length: round(next - n.start) }]);
  });
  return rebuild(notes, chosen, made, picked.size > 0);
}

/** A small random number generator, so the same `seed` gives the same feel (and tests can check it). */
function random(seed: number) {
  let s = seed >>> 0 || 1;
  return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return ((s >>> 0) % 10000) / 10000; };
}

/**
 * The notes loosened as a player would: each start moved by up to `timing` beats either way and its velocity by up
 * to `level`, kept inside the song and between 0.05 and 1.
 */
export function humanize(notes: readonly SongNote[], picked: Picked, total: number, seed: number, timing = 0.03, level = 0.08) {
  const chosen = chosenOf(notes, picked);
  const next = random(seed);
  const made = new Map<number, SongNote[]>();
  chosen.forEach((i) => {
    const n = notes[i]!;
    const start = round(Math.max(0, Math.min(total - n.length, n.start + (next() * 2 - 1) * timing)));
    const velocity = Math.round(Math.max(0.05, Math.min(1, n.velocity + (next() * 2 - 1) * level)) * 100) / 100;
    made.set(i, [{ ...n, start, velocity }]);
  });
  return rebuild(notes, chosen, made, picked.size > 0);
}

/** The notes played backwards across the span they fill: the last one first. */
export function reverse(notes: readonly SongNote[], picked: Picked) {
  const chosen = chosenOf(notes, picked);
  if (chosen.size === 0) return rebuild(notes, chosen, new Map(), false);
  const these = [...chosen].map((i) => notes[i]!);
  const first = Math.min(...these.map((n) => n.start));
  const last = Math.max(...these.map((n) => n.start + n.length));
  const made = new Map<number, SongNote[]>();
  chosen.forEach((i) => { const n = notes[i]!; made.set(i, [{ ...n, start: round(first + last - n.start - n.length) }]); });
  return rebuild(notes, chosen, made, picked.size > 0);
}

/** Notes outside the song's key moved to the nearest note in it (down when both are as near). Drums are left alone. */
export function fitKey(notes: readonly SongNote[], picked: Picked, key: string) {
  const chosen = chosenOf(notes, picked);
  const inKey = keyPitches(key);
  const made = new Map<number, SongNote[]>();
  chosen.forEach((i) => {
    const n = notes[i]!;
    if (inKey.has(n.pitch % 12)) return;
    const to = [n.pitch - 1, n.pitch + 1, n.pitch - 2, n.pitch + 2].find((p) => p >= 0 && p <= 127 && inKey.has(p % 12));
    if (to !== undefined) made.set(i, [{ ...n, pitch: to }]);
  });
  return rebuild(notes, chosen, made, picked.size > 0);
}

/**
 * The notes pulled toward the grid (`rate` beats): each start moved `amount` of the way to its nearest line (1 all
 * the way), and with `ends` its end too, never shorter than a step. Kept inside the song.
 */
export function quantize(notes: readonly SongNote[], picked: Picked, rate: number, total: number, amount = 1, ends = true) {
  const chosen = chosenOf(notes, picked);
  const a = Math.max(0, Math.min(1, amount));
  const made = new Map<number, SongNote[]>();
  chosen.forEach((i) => {
    const n = notes[i]!;
    const start = round(Math.max(0, Math.min(total - rate, n.start + (snapNear(n.start, rate) - n.start) * a)));
    const want = Math.max(rate, snapNear(n.length, rate));
    const length = ends ? n.length + (want - n.length) * a : n.length;
    made.set(i, [{ ...n, start, length: round(Math.max(0.0156, Math.min(length, total - start))) }]);
  });
  return rebuild(notes, chosen, made, picked.size > 0);
}

/** The pitch `by` steps of `key` away from `pitch` (down when negative), for grace notes that walk in along the scale. */
function scaleStep(pitch: number, by: number, key: string) {
  const inKey = keyPitches(key);
  let p = pitch;
  for (let k = 0; k < Math.abs(by); k++) {
    do p += Math.sign(by); while (p > 0 && p < 127 && !inKey.has(((p % 12) + 12) % 12));
  }
  return Math.max(0, Math.min(127, p));
}

/** What Ornament adds before each note. */
export interface OrnamentOptions {
  /** A flam repeats the note just before it; grace notes walk into it along the key's scale. */
  kind: 'flam' | 'grace';
  /** How many notes come before, 1 to 4. */
  count: number;
  /** How far apart they are, in beats. */
  spacing: number;
  /** How loud they are, as a share of the note's own velocity. */
  velocity: number;
  /** Grace notes come from the scale notes below, or above. */
  from: 'below' | 'above';
  /** `before` puts them ahead of the note; `on` starts them where the note started and moves the note later. */
  place: 'before' | 'on';
  /** The share of notes that get one, 0 to 1; the same `seed` picks the same notes. */
  chance: number;
  seed?: number;
}

export const ORNAMENT_DEFAULTS: OrnamentOptions = { kind: 'flam', count: 1, spacing: 0.0625, velocity: 0.6, from: 'below', place: 'before', chance: 1, seed: 1 };

/**
 * Short notes added before each chosen note: a flam (the same pitch, just before) or grace notes (scale neighbours
 * leading into it). Grace notes go on the top note of a chord only, so a chord keeps one melody line. A note too near
 * the start of the song, or of its clip (`edges`, the clips' starts in Arrange), for `before` gets its ornament `on`
 * the beat instead, so it never spills into another clip. Drums take flams only.
 */
export function ornament(notes: readonly SongNote[], picked: Picked, key: string, opts: Partial<OrnamentOptions> = {}, drums = false, edges: readonly number[] = []) {
  const o = { ...ORNAMENT_DEFAULTS, ...opts };
  const kind = drums ? 'flam' : o.kind;
  const count = Math.max(1, Math.min(4, Math.round(o.count)));
  const spacing = Math.max(0.0156, o.spacing);
  const chance = Math.max(0, Math.min(1, o.chance));
  const next = random(o.seed ?? 1);
  const chosen = chosenOf(notes, picked);
  const made = new Map<number, SongNote[]>();
  for (const group of chords(notes, chosen)) {
    const targets = kind === 'grace' ? [group.reduce((a, b) => (notes[b]!.pitch > notes[a]!.pitch ? b : a))] : group;
    // One roll per chord, so a chord's notes are ornamented together.
    if (next() >= chance && chance < 1) continue;
    for (const i of targets) {
      const n = notes[i]!;
      const lead = count * spacing;
      const on = o.place === 'on' || n.start - lead < -EPS || edges.some((e) => e > n.start - lead + EPS && e <= n.start + EPS);
      // On the beat, the note gives up the time its ornament takes, keeping at least a sixty-fourth.
      const room = on ? Math.min(lead, Math.max(0, n.length - 0.0625)) : lead;
      if (room < EPS) continue;
      const step = room / count;
      const from = on ? n.start : n.start - lead;
      const extra: SongNote[] = Array.from({ length: count }, (_, k) => ({
        pitch: kind === 'flam' ? n.pitch : scaleStep(n.pitch, (o.from === 'below' ? -1 : 1) * (count - k), key),
        start: round(from + k * step),
        length: round(step),
        velocity: Math.round(Math.max(0.05, Math.min(1, n.velocity * o.velocity)) * 100) / 100,
      }));
      const main = on ? { ...n, start: round(n.start + room), length: round(n.length - room) } : n;
      made.set(i, [...extra, main]);
    }
  }
  return rebuild(notes, chosen, made, picked.size > 0);
}

/** What Recombine moves between the notes, and how. */
export const RECOMBINE_PARTS = [{ id: 'pitch', name: 'Pitches' }, { id: 'length', name: 'Lengths' }, { id: 'velocity', name: 'Velocities' }] as const;
export const RECOMBINE_WAYS = [{ id: 'shuffle', name: 'Shuffle' }, { id: 'rotate', name: 'Rotate' }, { id: 'mirror', name: 'Mirror' }] as const;
export type RecombinePart = (typeof RECOMBINE_PARTS)[number]['id'];
export type RecombineWay = (typeof RECOMBINE_WAYS)[number]['id'];

/**
 * The chosen notes' pitches, lengths or velocities handed round among them while the rhythm stays: shuffled (by
 * `seed`), rotated `by` places along the notes in time, or mirrored (the last note's value to the first). For pitch,
 * notes that start together move as a chord. Lengths never run past the end of the song.
 */
export function recombine(notes: readonly SongNote[], picked: Picked, total: number, part: RecombinePart, way: RecombineWay, by = 1, seed = 1) {
  const chosen = chosenOf(notes, picked);
  // Pitches move a chord at a time; lengths and velocities a note at a time.
  const groups = part === 'pitch' ? chords(notes, chosen) : [...chosen].sort((a, b) => notes[a]!.start - notes[b]!.start || notes[a]!.pitch - notes[b]!.pitch).map((i) => [i]);
  const order = groups.map((_, k) => k);
  if (way === 'mirror') order.reverse();
  else if (way === 'rotate') { const r = ((Math.round(by) % order.length) + order.length) % (order.length || 1); order.push(...order.splice(0, r)); }
  else {
    const next = random(seed);
    for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(next() * (i + 1)); [order[i], order[j]] = [order[j]!, order[i]!]; }
  }
  const made = new Map<number, SongNote[]>();
  groups.forEach((group, k) => {
    const source = groups[order[k]!]!;
    if (part === 'pitch') {
      // A chord takes the other chord's pitches, from its lowest note up; extra notes repeat the top one.
      const mine = [...group].sort((a, b) => notes[a]!.pitch - notes[b]!.pitch);
      const theirs = source.map((i) => notes[i]!.pitch).sort((a, b) => a - b);
      if (mine.length > theirs.length) {
        // More notes here than there: the rest are dropped, so the chord takes the other's shape.
        mine.forEach((i, j) => made.set(i, j < theirs.length ? [{ ...notes[i]!, pitch: theirs[j]! }] : []));
      } else {
        mine.forEach((i, j) => made.set(i, [{ ...notes[i]!, pitch: theirs[j]! }]));
        // Fewer notes here: the rest of the other chord joins on this note's timing.
        const head = notes[mine[0]!]!;
        if (theirs.length > mine.length) made.set(mine[0]!, [...made.get(mine[0]!)!, ...theirs.slice(mine.length).map((pitch) => ({ ...head, pitch }))]);
      }
      return;
    }
    const i = group[0]!, n = notes[i]!, from = notes[source[0]!]!;
    made.set(i, [part === 'length' ? { ...n, length: round(Math.min(from.length, total - n.start)) } : { ...n, velocity: from.velocity }]);
  });
  return rebuild(notes, chosen, made, picked.size > 0);
}

/** Each Transform tool's settings, kept between uses (`mobius.music.transform`). A rate of 0 follows the editor's grid. */
export interface TransformSettings {
  quantize: { rate: number; amount: number; ends: boolean };
  arpeggiate: { style: ArpStyle; rate: number; gate: number; distance: number; steps: number };
  strum: { amount: number; down: boolean; tension: number };
  chop: { by: 'grid' | 'parts'; rate: number; parts: number; gap: number };
  humanize: { timing: number; velocity: number };
  ornament: Omit<OrnamentOptions, 'seed'>;
  recombine: { part: RecombinePart; way: RecombineWay; by: number };
}

export const TRANSFORM_DEFAULTS: TransformSettings = {
  quantize: { rate: 0, amount: 1, ends: true },
  arpeggiate: { style: 'up', rate: 0, gate: 1, distance: 0, steps: 1 },
  strum: { amount: 0.0625, down: false, tension: 0 },
  chop: { by: 'grid', rate: 0, parts: 4, gap: 0 },
  humanize: { timing: 0.03, velocity: 0.08 },
  ornament: { kind: 'flam', count: 1, spacing: 0.0625, velocity: 0.6, from: 'below', place: 'before', chance: 1 },
  recombine: { part: 'pitch', way: 'shuffle', by: 1 },
};

/** The tools the settings panel offers, in the menu's order; `melodic` ones are left out for drums. */
export const TRANSFORM_TOOLS: { id: Exclude<TransformId, 'connect' | 'reverse' | 'fit-key'>; name: string; about: string; melodic?: boolean; seeded?: boolean }[] = [
  { id: 'quantize', name: 'Quantize', about: 'Notes pulled toward the grid' },
  { id: 'arpeggiate', name: 'Arpeggiate', about: 'Each chord played a note at a time', melodic: true, seeded: true },
  { id: 'strum', name: 'Strum', about: 'Each chord spread like a strummed guitar', melodic: true },
  { id: 'chop', name: 'Chop', about: 'Notes cut into shorter ones' },
  { id: 'ornament', name: 'Ornament', about: 'Flams or grace notes before each note', seeded: true },
  { id: 'recombine', name: 'Recombine', about: 'Pitches, lengths or velocities handed round, the rhythm kept', seeded: true },
  { id: 'humanize', name: 'Humanize', about: 'Timing and velocity loosened as a player would', seeded: true },
];

/** Settings read back from storage, each tool's missing values filled from the defaults. */
export function readTransformSettings(v: unknown): TransformSettings {
  const d = TRANSFORM_DEFAULTS;
  const got = (typeof v === 'object' && v !== null ? v : {}) as Partial<Record<keyof TransformSettings, object>>;
  const out = {} as Record<string, object>;
  (Object.keys(d) as (keyof TransformSettings)[]).forEach((k) => {
    const mine = got[k];
    out[k] = { ...d[k], ...(typeof mine === 'object' && mine !== null && !Array.isArray(mine) ? mine : {}) };
  });
  return out as unknown as TransformSettings;
}

/** Where the editor is: its grid, the song's length and key, and whether the track is drums. */
export interface TransformPlace { grid: number; total: number; key: string; drums: boolean; /** Where the track's clips start, in Arrange. */ edges?: readonly number[] }

/** One tool run with its settings over the notes (the picked ones, or all when none are). */
export function runTransform(id: TransformId, s: TransformSettings, notes: readonly SongNote[], picked: Picked, at: TransformPlace, seed = 1) {
  const rate = (r: number) => (r > 0 ? r : at.grid);
  switch (id) {
    case 'quantize': return quantize(notes, picked, rate(s.quantize.rate), at.total, s.quantize.amount, s.quantize.ends);
    case 'arpeggiate': return arpeggiate(notes, picked, rate(s.arpeggiate.rate), s.arpeggiate.style, { ...s.arpeggiate, seed });
    case 'strum': return strum(notes, picked, s.strum.amount, s.strum.down, s.strum.tension);
    case 'chop': return chop(notes, picked, rate(s.chop.rate), s.chop.by === 'parts' ? s.chop.parts : 0, s.chop.gap);
    case 'humanize': return humanize(notes, picked, at.total, seed, s.humanize.timing, s.humanize.velocity);
    case 'ornament': return ornament(notes, picked, at.key, { ...s.ornament, seed }, at.drums, at.edges);
    case 'recombine': return recombine(notes, picked, at.total, s.recombine.part, s.recombine.way, s.recombine.by, seed);
    case 'connect': return connect(notes, picked);
    case 'reverse': return reverse(notes, picked);
    case 'fit-key': return fitKey(notes, picked, at.key);
  }
}
