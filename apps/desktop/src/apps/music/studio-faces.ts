/**
 * The numbers behind Music's pictures (StudioFaces.tsx): the curves a device is drawn as, from its own settings.
 * Everything runs 0 to 1 across and up the picture; the drawing scales it to its size.
 */

export type XY = readonly [number, number];

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/* ---------------------------------------------------------------------------------------------- Pitch along a picture */

/** The lowest and highest frequency a filter's picture shows, spaced as an ear hears them. */
export const HEARD = { lo: 30, hi: 18000 } as const;
export const hertzAt = (x: number) => HEARD.lo * (HEARD.hi / HEARD.lo) ** x;
export const placeOfHertz = (hz: number) => clamp(Math.log(hz / HEARD.lo) / Math.log(HEARD.hi / HEARD.lo), 0, 1);

export type FilterKind = 'lowpass' | 'highpass' | 'bandpass' | 'notch';
/** How loud a filter lets `hz` through, 1 being untouched: `ring` 0 to 1 is how much it rings at its cutoff, `steep` its slope in 12 dB steps. */
export function filterGain(kind: FilterKind, hz: number, cutoff: number, ring: number, steep = 2): number {
  const w = hz / Math.max(1, cutoff);
  const bump = 1 + ring * 1.5 * Math.exp(-((Math.log2(w) * 2.2) ** 2));
  const low = 1 / Math.sqrt(1 + w ** (4 * steep)), high = 1 / Math.sqrt(1 + (1 / w) ** (4 * steep));
  const near = Math.exp(-((Math.log2(w) * (1.1 + ring * 2)) ** 2));
  if (kind === 'highpass') return high * bump;
  if (kind === 'bandpass') return near * (1 + ring * 0.6);
  if (kind === 'notch') return 1 - near;
  return low * bump;
}
/** Where a loudness stands in a filter's picture: 1 at about two thirds of the way up, with room for the ring above. */
export const heightOfGain = (g: number) => clamp(0.03 + (0.62 * Math.max(0, 24 + 20 * Math.log10(Math.max(1e-4, g)))) / 24, 0.02, 0.97);

export type Wave = 'sine' | 'triangle' | 'saw' | 'pulse';
/** A wave's overtones over the picture, 0 to 1 each: a saw has them all, a pulse and a triangle lean on every other one. */
export function overtones(wave: Wave, count: number): number[] {
  return Array.from({ length: count }, (_, i) => {
    const x = (i + 0.5) / count, odd = i % 2 === 0;
    if (wave === 'sine') return i < 2 ? 0.9 - i * 0.7 : 0.03;
    if (wave === 'triangle') return odd ? 0.9 * Math.exp(-x * 4.2) + 0.03 : 0.05 * Math.exp(-x * 3);
    const fall = 0.92 * Math.exp(-x * 1.15) * (0.9 + 0.1 * Math.sin(i * 1.7));
    return wave === 'pulse' && !odd ? fall * 0.32 : fall;
  });
}

/* ---------------------------------------------------------------------------------------------------- Things that move */

/** A plucked or struck string, `at` along it 0 to 0.5, at a moment of its round (`turn` -1 to 1): its height at each step, -1 to 1. */
export function stringShape(at: number, turn: number, dark = 0, steps = 60): number[] {
  const line = Array.from({ length: steps + 1 }, (_, i) => {
    let y = 0;
    for (let m = 1; m < 8; m++) y += Math.sin(m * Math.PI * at) * Math.sin((m * Math.PI * i) / steps) / (m * m) * Math.cos(m * turn * 1.35) * Math.exp(-m * dark * 0.5);
    return y;
  });
  const top = Math.max(...Array.from({ length: 24 }, (_, i) => { let y = 0; for (let m = 1; m < 8; m++) y += Math.abs(Math.sin(m * Math.PI * at) * Math.sin((m * Math.PI * i) / 23)) / (m * m) * Math.exp(-m * dark * 0.5); return y; }));
  return line.map((y) => (y / Math.max(1e-6, top)) * turn);
}
/** A bowed string: the corner that runs round it once a cycle (`turn` -1 to 1 is where), straight either side of it. */
export function bowedShape(turn: number, steps = 60): number[] {
  const c = Math.abs(turn), up = Math.sign(turn) || 1, h = 4 * c * (1 - c);
  return Array.from({ length: steps + 1 }, (_, i) => { const x = i / steps; return up * h * (x < c ? x / Math.max(c, 1e-6) : (1 - x) / Math.max(1 - c, 1e-6)); });
}
/** A free bar's shape as it bends, struck at `at`: its slow bend and the quicker ones a hard mallet brings out. `held` is a skin or a pipe, fixed at its ends. */
export function barShape(at: number, hard: number, held: boolean, turn: number, steps = 60): number[] {
  return Array.from({ length: steps + 1 }, (_, i) => {
    const x = i / steps;
    let y = 0;
    for (let m = 1; m <= 4; m++) {
      const mode = (u: number) => (held ? Math.sin(m * Math.PI * u) : Math.cos((m + 0.5) * Math.PI * (u - 0.5) + (m % 2 ? 0 : Math.PI / 2)) * (0.62 + 0.9 * Math.abs(u - 0.5)));
      y += mode(at) * mode(x) * (m === 1 ? 1 : hard ** (1.1 * (m - 1)) / m) * Math.cos(m * m * 0.45 * (1 - turn));
    }
    return y * turn;
  });
}
/** The air in a pipe: its slow swing, with the quicker ones a hard, bright player adds. A pipe closed at one end has only every other one. */
export function airShape(odd: boolean, blow: number, bright: number, turn: number, steps = 80): number[] {
  return Array.from({ length: steps + 1 }, (_, i) => {
    const x = i / steps;
    let y = 0;
    for (let n = 1; n <= 7; n++) {
      if (odd && n % 2 === 0) continue;
      const wave = odd ? Math.cos((n * Math.PI * x) / 2) : Math.sin(n * Math.PI * x);
      y += wave * Math.cos(n * turn) * (0.15 + 0.75 * bright * (0.4 + 0.6 * blow)) ** (n - 1);
    }
    return y * (0.35 + 0.65 * blow);
  });
}

/* ------------------------------------------------------------------------------------------------------- Over the beat */

/** How loud Pump leaves the sound, `p` 0 to 1 through one round (mobius-audio pump.rs `swell`). */
export const pumpLevel = (p: number, amount: number, length: number) => { const q = p / Math.max(0.05, length); return 1 - amount * (q >= 1 ? 0 : (1 + Math.cos(Math.PI * q)) / 2); };

/** The echoes to draw: when each comes (in beats), how loud, and on which side, until they are too quiet to see or run off the picture. */
export function echoes({ left, right, feedback, pingpong, span }: { left: number; right: number; feedback: number; pingpong: boolean; span: number }): { at: number; level: number; side: 'left' | 'right' | 'both' }[] {
  const out: { at: number; level: number; side: 'left' | 'right' | 'both' }[] = [];
  const add = (step: number, side: 'left' | 'right' | 'both', odd = false) => {
    if (step <= 0) return;
    for (let i = 1; i < 64 && i * step <= span; i++) {
      const level = 0.86 * feedback ** (i - 1);
      if (level < 0.03) break;
      out.push({ at: i * step, level, side: odd ? (i % 2 ? 'left' : 'right') : side });
    }
  };
  if (pingpong) add(left, 'left', true);
  else if (Math.abs(left - right) < 1e-3) add(left, 'both');
  else { add(left, 'left'); add(right, 'right'); }
  return out.sort((a, b) => a.at - b.at);
}

/** Two bars of a drum loop's loudness, 0 to 1, for the devices that act on how loud a sound is. */
export function hits(count: number): number[] {
  const at = [[0, 1], [4, 0.5], [8, 0.86], [11, 0.34], [14, 0.6], [16, 0.96], [20, 0.42], [24, 0.8], [27, 0.55], [30, 0.3]] as const;
  return Array.from({ length: count }, (_, i) => {
    const x = (i / count) * 32;
    return clamp(Math.max(0.05, ...at.map(([b, v]) => (x < b ? 0 : v * Math.exp(-(x - b) * 0.42)))) * (0.93 + 0.07 * Math.sin(i * 2.7)), 0, 1);
  });
}
/**
 * A drum's hit as bars, 0 to 1: a quick start that dies away, slow and even for the deep ones, rough for those of noise.
 * `length` is how long the kit's drums ring, 1 as made.
 */
export function drumBars(pitch: number, length = 1, count = 18): number[] {
  const [fade, rough] = DRUM_FADES[pitch] ?? [0.3, 0.2];
  return Array.from({ length: count }, (_, i) => clamp(Math.exp((-i * fade) / Math.max(0.1, length)) * (1 - rough * (0.5 + 0.5 * Math.sin(i * 2.4 + pitch))), 0.02, 1));
}
/** How fast each General MIDI drum of the kit dies away, and how rough its noise is. */
const DRUM_FADES: Record<number, readonly [number, number]> = {
  35: [0.16, 0.1], 36: [0.16, 0.1], 37: [1.1, 0], 38: [0.34, 0.25], 39: [0.42, 0.55], 40: [0.3, 0.3], 41: [0.13, 0.08], 42: [0.9, 0.1], 43: [0.15, 0.08], 44: [0.7, 0.1],
  45: [0.17, 0.08], 46: [0.2, 0.35], 47: [0.18, 0.08], 48: [0.2, 0.08], 49: [0.07, 0.45], 50: [0.22, 0.08], 51: [0.12, 0.2],
};
/** A loudness 0 to 1 in a picture, as decibels under full: the top is 0 dB, the foot `floor`. */
export const heightOfDb = (db: number, floor = -60) => clamp(1 - db / floor, 0, 1);
export const dbOfHeight = (y: number, floor = -60) => (1 - y) * floor;
/** What a compressor or limiter lets out, in decibels, for `db` in. */
export const squeezed = (db: number, threshold: number, ratio: number) => (db <= threshold ? db : threshold + (db - threshold) / Math.max(1, ratio));

/** Saturation: how far out a level comes for one going in, both -1 to 1, softly rounded (`shape` 0) to nearly square (1). */
export function driven(x: number, driveDb: number, shape: number): number {
  const v = x * 10 ** (driveDb / 20), hard = 1 + shape * 8;
  return Math.sign(v) * Math.min(1, Math.abs(v) / (1 + Math.abs(v) ** hard) ** (1 / hard));
}
/** One drum hit through Drum Buss: its loudness at each step, with its snap up or down and the low boom ringing on. */
export function bussHit(count: number, { transients, boom, decay, drive }: { transients: number; boom: number; decay: number; drive: number }): { hit: number; low: number }[] {
  return Array.from({ length: count }, (_, i) => {
    const x = i / count;
    const snap = Math.exp(-x * 30) * (0.45 + 0.4 * transients), tail = 0.45 * Math.exp(-x * (5 - drive * 2.4)) * (1 - 0.25 * Math.min(0, transients));
    const wobble = 0.72 + 0.28 * Math.abs(Math.sin(i * 1.9));
    return { hit: clamp((snap + tail) * wobble, 0.02, 1), low: boom * 0.7 * Math.exp(-x * (6 - 4.6 * decay)) * Math.abs(Math.cos(x * 22)) };
  });
}
/** A vowel's peaks as a curve over the picture, 0 to 1, moved between two mouths. */
export const VOWEL_HZ: Record<string, readonly number[]> = { ah: [730, 1090, 2440, 3400], eh: [530, 1840, 2480, 3500], ee: [270, 2290, 3010, 3600], oh: [570, 840, 2410, 3300], oo: [300, 870, 2240, 3200] };
export function vowelCurve(from: string, to: string, mouth: number, tone: number, sharp: number, steps = 90): number[] {
  const a = VOWEL_HZ[from] ?? VOWEL_HZ.ah!, b = VOWEL_HZ[to] ?? VOWEL_HZ.ah!, up = 2 ** (tone / 12);
  const peaks = a.map((hz, i) => placeOfHertz(Math.exp(Math.log(hz) + (Math.log(b[i]!) - Math.log(hz)) * mouth) * up));
  const heights = [0.86, 0.68, 0.48, 0.36], thin = 14 + sharp * 26;
  return Array.from({ length: steps + 1 }, (_, i) => Math.min(0.95, 0.06 + peaks.reduce((sum, p, k) => sum + heights[k]! * Math.exp(-(((i / steps - p) * thin) ** 2)), 0)));
}
/** A note's loudness from its first moment to its last, for instruments drawn as how they swell: the picture is `seconds` long, let go at `off`. */
export const swellAt = (t: number, attack: number, release: number, off: number) => (t < attack ? (t / Math.max(attack, 1e-3)) ** 0.7 : t < off ? 1 : Math.exp((-3.2 * (t - off)) / Math.max(release, 1e-3)));
