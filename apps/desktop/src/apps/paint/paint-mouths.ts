/**
 * Mouths that follow a voice (docs/design/paint.md, "Animation"): which mouth each part of a word is said with, when it
 * is said, and the frames each mouth then shows on. What is said comes from the listener chosen in Settings, or is typed;
 * where in the sound each word falls is worked out here from its loudness. All pure.
 */
import type { Cel } from './paint-timeline';

/** The mouths a person draws, once each, and what each is for. */
export const MOUTHS = [
  { id: 'mbp', name: 'M B P', like: 'closed, as in "map"' }, { id: 'ah', name: 'Ah', like: 'wide open, as in "father"' },
  { id: 'ee', name: 'Ee', like: 'wide with teeth, as in "see"' }, { id: 'oh', name: 'Oh', like: 'open and round, as in "go"' },
  { id: 'oo', name: 'Oo W', like: 'small and round, as in "moon"' }, { id: 'fv', name: 'F V', like: 'teeth on the lip, as in "five"' },
  { id: 'lth', name: 'L Th', like: 'tongue up, as in "little"' }, { id: 'rest', name: 'Rest', like: 'when nobody speaks' },
] as const;
export type Mouth = (typeof MOUTHS)[number]['id'];
/** Drawn over the open eyes and the brows, for a face that is alive while it speaks. */
export const FACES = [{ id: 'blink', name: 'Blink', like: 'closed eyes, over the open ones' }, { id: 'brows', name: 'Brows up', like: 'raised brows, for the words that matter' }] as const;
export type Pose = Mouth | (typeof FACES)[number]['id'];
export const POSES = [...MOUTHS, ...FACES] as readonly { id: Pose; name: string; like: string }[];
export const isPose = (s: unknown): s is Pose => POSES.some((p) => p.id === s);
/** The row each goes in: the mouths take turns, and eyes and brows go on over them. */
export const rowNameOf = (p: Pose): string => (p === 'blink' ? 'Blink' : p === 'brows' ? 'Brows' : 'Mouth');

/** The next best when a mouth isn't drawn. */
const INSTEAD: Record<Mouth, readonly Mouth[]> = {
  mbp: ['rest', 'fv', 'ee'], ah: ['oh', 'lth', 'ee'], ee: ['lth', 'ah', 'fv'], oh: ['ah', 'oo', 'lth'],
  oo: ['oh', 'mbp', 'ah'], fv: ['mbp', 'ee', 'lth'], lth: ['ee', 'ah', 'oh'], rest: ['mbp', 'fv', 'ee'],
};
export const nearestDrawn = (m: Mouth, drawn: ReadonlySet<Pose>): Mouth | null => [m, ...INSTEAD[m], ...MOUTHS.map((x) => x.id)].find((x) => drawn.has(x)) ?? null;

/** One part of a word: a mouth, `c` a sound made behind the teeth whatever the lips do, or a pause between words. */
type Part = Mouth | 'c' | '_';
// In the rules: M closed, F teeth on lip, L tongue, W rounded, A E O U the vowels, c the rest.
const LETTER: Record<string, Part> = { M: 'mbp', F: 'fv', L: 'lth', W: 'oo', A: 'ah', E: 'ee', O: 'oh', U: 'oo', c: 'c' };
/** English spellings and how they are said, longest first. */
const RULES: readonly [string, string][] = [
  ['ough', 'O'], ['augh', 'O'], ['eigh', 'E'], ['tion', 'cc'], ['sion', 'cc'], ['tch', 'c'], ['igh', 'AE'], ['air', 'Ec'], ['ear', 'Ec'], ['eer', 'Ec'], ['our', 'Oc'], ['oor', 'Oc'], ['sch', 'cc'],
  ['th', 'L'], ['ph', 'F'], ['sh', 'c'], ['ch', 'c'], ['wh', 'W'], ['ck', 'c'], ['ng', 'c'], ['qu', 'cW'], ['kn', 'c'], ['wr', 'c'], ['gh', 'c'], ['mb', 'M'],
  ['mm', 'M'], ['bb', 'M'], ['pp', 'M'], ['ff', 'F'], ['ll', 'L'], ['ee', 'E'], ['ea', 'E'], ['ie', 'E'], ['ei', 'E'], ['ey', 'E'], ['ai', 'E'], ['ay', 'E'], ['oo', 'U'], ['ou', 'AU'], ['ow', 'O'],
  ['oa', 'O'], ['oi', 'OE'], ['oy', 'OE'], ['au', 'O'], ['aw', 'O'], ['ew', 'U'], ['eu', 'U'], ['ue', 'U'], ['ui', 'U'], ['ar', 'Ac'], ['or', 'Oc'], ['er', 'c'], ['ir', 'c'], ['ur', 'c'],
  ['a', 'A'], ['e', 'E'], ['i', 'E'], ['o', 'A'], ['u', 'A'], ['y', 'E'], ['m', 'M'], ['b', 'M'], ['p', 'M'], ['f', 'F'], ['v', 'F'], ['l', 'L'], ['w', 'W'],
];
/** Common words that are not said the way they are spelled. */
const WORDS: Record<string, string> = {
  the: 'LA', of: 'AF', to: 'cU', into: 'EccU', do: 'cU', who: 'cU', you: 'cU', your: 'cOc', youre: 'cOc', one: 'WAc', once: 'WAcc', two: 'cU', was: 'WAc', what: 'WAc', were: 'Wc', are: 'Ac', have: 'cAF',
  there: 'LEc', their: 'LEc', they: 'LE', hey: 'cE', me: 'ME', he: 'cE', she: 'cE', we: 'WE', be: 'ME', i: 'AE', im: 'AEM', ill: 'AEL', my: 'MAE', by: 'MAE', why: 'WAE', try: 'ccAE', fly: 'FLAE', sky: 'ccAE', cry: 'ccAE',
  love: 'LAF', some: 'cAM', come: 'cAM', done: 'cAc', give: 'cEF', live: 'LEF', people: 'MEMO', would: 'WUc', could: 'cUc', should: 'cUc', go: 'cO', no: 'cO', so: 'cO', hello: 'cELO', oh: 'O', know: 'cO', now: 'cAU', how: 'cAU',
  wow: 'WAU', down: 'cAUc', town: 'cAUc', brown: 'McAUc', only: 'OcLE', any: 'EcE', many: 'MEcE', because: 'MEcOc', move: 'MUF', moved: 'MUFc', prove: 'McUF', all: 'OL', call: 'cOL', ball: 'MOL', small: 'cMOL', about: 'AMAUc',
  put: 'MUc', pull: 'MUL', full: 'FUL', find: 'FAEcc', kind: 'cAEcc', mind: 'MAEcc', both: 'MOL', old: 'OLc', cold: 'cOLc', told: 'cOLc', most: 'MOcc', open: 'OMc', over: 'OFc', mobius: 'MOMEAc', idea: 'AEcEA', eye: 'AE', eyes: 'AEc', bye: 'MAE',
};
const DIGITS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];

/** The mouths a word is said with, in order. */
export function mouthsOf(word: string): Part[] {
  const w = word.toLowerCase().normalize('NFD').replace(/[^a-z0-9]/g, '');
  if (/\d/.test(w)) return [...w].flatMap((d) => mouthsOf(DIGITS[Number(d)] ?? d));
  const known = WORDS[w];
  if (known) return [...known].map((c) => LETTER[c]!);
  let said = '';
  for (let i = 0; i < w.length;) {
    const rest = w.slice(i);
    // A last e is silent, and makes the vowel before one consonant say its name: "time", "bone", "make".
    if (rest === 'e' && i > 1) break;
    if (/^[aeiouy][^aeiouwxy]es?$/.test(rest) && i > 0) { said += { a: 'E', e: 'E', i: 'AE', o: 'O', u: 'U', y: 'AE' }[rest[0]!]; i += 1; continue; }
    const rule = RULES.find(([s]) => rest.startsWith(s));
    if (rest === 'o') said += 'O';
    else said += rule ? rule[1] : 'c';
    i += rule?.[0].length ?? 1;
  }
  return [...said].map((c) => LETTER[c]!).filter((p, i, all) => p !== 'c' || all[i - 1] !== 'c');
}

/** How long each part usually takes, in seconds beside each other, and how loud it is, of the loudest. */
const USUAL: Record<Part, { long: number; loud: number; most: number }> = {
  ah: { long: 0.14, loud: 0.9, most: 0.6 }, oh: { long: 0.14, loud: 0.85, most: 0.6 }, ee: { long: 0.12, loud: 0.8, most: 0.6 }, oo: { long: 0.1, loud: 0.65, most: 0.5 },
  mbp: { long: 0.07, loud: 0.2, most: 0.2 }, fv: { long: 0.08, loud: 0.25, most: 0.2 }, lth: { long: 0.07, loud: 0.5, most: 0.2 }, rest: { long: 0.1, loud: 0, most: 1 }, c: { long: 0.07, loud: 0.35, most: 0.25 }, _: { long: 0.03, loud: 0.05, most: 1 },
};

/** Something said from `from` to `to` seconds into the sound. */
export interface Said { from: number; to: number; text: string }
export interface Spoken { words: Said[]; parts: { from: number; to: number; part: Exclude<Part, '_'> }[] }
/** The sound's loudness, as Paint's timeline has it: heights 0 to 100, `rate` a second. */
export interface Loudness { heights: readonly number[]; rate: number }

const wordsIn = (text: string) => text.split(/[\s—–/]+|-(?=\w)/).filter((w) => /[\p{L}\p{N}]/u.test(w));

/** Where each word of `said`, and each part of it, falls: the loud parts on the vowels, the quiet on closed lips and pauses. */
export function timeWords(said: Said, sound: Loudness): Spoken {
  const words = wordsIn(said.text), step = 1 / sound.rate;
  const a = Math.max(0, Math.round(said.from * sound.rate)), n = Math.min(sound.heights.length, Math.round(said.to * sound.rate)) - a;
  let units = words.flatMap((w, word) => [...(word ? [{ part: '_' as Part, word: -1 }] : []), ...mouthsOf(w).map((part) => ({ part, word }))]);
  if (n < 2 || !units.length) return { words: [], parts: [] };
  // More sounds than there is time for: the ones no one sees on the lips go first.
  if (units.length > n) units = units.filter((u) => u.part !== 'c' && u.part !== '_');
  if (units.length > n) units = Array.from({ length: n }, (_, i) => units[Math.floor((i * units.length) / n)]!);
  const heard = sound.heights.slice(a, a + n), top = Math.max(1, [...heard].sort((x, y) => x - y)[Math.floor(n * 0.9)]!);
  const loud = heard.map((h) => Math.min(1, h / top));
  const all = units.reduce((s, u) => s + USUAL[u.part].long, 0), pace = (n * step) / all;
  // The least cost of ending unit i at reading k, over how long the unit takes.
  let was = new Float64Array(n + 1).fill(Infinity);
  was[0] = 0;
  const took: Int16Array[] = [];
  for (const u of units) {
    const { long, loud: want, most } = USUAL[u.part];
    const now = new Float64Array(n + 1).fill(Infinity), by = new Int16Array(n + 1).fill(-1);
    const cost = new Float64Array(n + 1);
    for (let k = 0; k < n; k++) cost[k + 1] = cost[k]! + (loud[k]! - want) ** 2;
    const least = u.part === '_' ? 0 : 1, longest = Math.min(n, Math.max(2, Math.round(Math.max(most, long * pace * 2.5) * sound.rate)));
    for (let k = least; k <= n; k++) for (let d = least; d <= Math.min(longest, k); d++) {
      const before = was[k - d]!;
      if (before === Infinity) continue;
      const off = u.part === '_' ? 0.15 * d * step : 0.9 * Math.log((d * step) / (long * pace)) ** 2;
      const c = before + cost[k]! - cost[k - d]! + off;
      if (c < now[k]!) { now[k] = c; by[k] = d; }
    }
    took.push(by);
    was = now;
  }
  const long = new Array<number>(units.length).fill(0);
  if (was[n] === Infinity) units.forEach((_, i) => { long[i] = Math.floor(((i + 1) * n) / units.length) - Math.floor((i * n) / units.length); });
  else for (let i = units.length - 1, k = n; i >= 0; i--) { long[i] = took[i]![k]!; k -= long[i]!; }
  const out: Spoken = { words: words.map((text) => ({ text, from: Infinity, to: 0 })), parts: [] };
  let k = 0;
  units.forEach((u, i) => {
    const from = (a + k) * step, to = (a + k + long[i]!) * step;
    k += long[i]!;
    if (u.word < 0 || u.part === '_') return;
    const w = out.words[u.word]!;
    w.from = Math.min(w.from, from); w.to = Math.max(w.to, to);
    out.parts.push({ from, to, part: u.part });
  });
  out.words = out.words.filter((w) => w.to > w.from);
  return out;
}

/** Where a sound is loud enough to be someone speaking, when nothing better says so: a third of a second of quiet ends a stretch. */
export function loudStretches(sound: Loudness): [number, number][] {
  const least = Math.max(4, Math.max(0, ...sound.heights) * 0.12), gap = sound.rate * 0.35;
  const out: [number, number][] = [];
  sound.heights.forEach((h, i) => {
    if (h < least) return;
    const last = out[out.length - 1];
    if (last && i - last[1] <= gap) last[1] = i + 1;
    else out.push([i, i + 1]);
  });
  return out.filter(([a, b]) => b - a > sound.rate * 0.1).map(([a, b]) => [a / sound.rate, b / sound.rate]);
}

/** Words typed for a whole sound, shared out over the stretches where someone speaks, by how long they take to say. */
export function shareOut(text: string, stretches: readonly (readonly [number, number])[]): Said[] {
  const words = wordsIn(text);
  if (!words.length || !stretches.length) return [];
  const long = words.map((w) => mouthsOf(w).reduce((s, p) => s + USUAL[p].long, 0.05)), all = long.reduce((s, x) => s + x, 0);
  const room = stretches.reduce((s, [a, b]) => s + b - a, 0);
  const out: Said[] = stretches.map(([from, to]) => ({ from, to, text: '' }));
  let done = 0, i = 0, upTo = out[0]!.to - out[0]!.from;
  words.forEach((w, k) => {
    const middle = ((done + long[k]! / 2) / all) * room;
    while (middle > upTo && i < out.length - 1) { i++; upTo += out[i]!.to - out[i]!.from; }
    out[i]!.text += `${out[i]!.text ? ' ' : ''}${w}`;
    done += long[k]!;
  });
  return out.filter((s) => s.text);
}
/** The words changed by hand: put in place of the ones heard when there are as many, else shared out anew. */
export function reworded(was: readonly Said[], text: string, stretches: readonly (readonly [number, number])[]): Said[] {
  const words = wordsIn(text), counts = was.map((s) => wordsIn(s.text).length);
  if (counts.reduce((s, n) => s + n, 0) !== words.length) return shareOut(text, stretches.length ? stretches : was.map((s) => [s.from, s.to] as const));
  let at = 0;
  return was.map((s, i) => ({ ...s, text: words.slice(at, at += counts[i]!).join(' ') }));
}

export interface Placed { pose: Pose; cel: Cel }
/** Where the voice is in the animation: its first frame, the seconds into itself it starts at, and the last frame it is heard on. */
export interface Where { at: number; from: number; fps: number; last: number }
const frameAt = (w: Where, t: number) => w.at + (t - w.from) * w.fps;

/** The mouths, frame by frame from the voice's first to its last, each held for as long as it is said. */
export function placeMouths(spoken: readonly Spoken[], w: Where): Placed[] {
  const n = w.last - w.at + 1;
  if (n < 1) return [];
  // A mouth is seen a little before it is heard.
  const early = 0.03 * w.fps;
  const said: (Mouth | 'c' | null)[] = [], share: number[] = [];
  const parts = spoken.flatMap((s) => s.parts).sort((a, b) => a.from - b.from);
  for (let i = 0; i < n; i++) { said.push(null); share.push(0); }
  for (const p of parts) {
    const a = frameAt(w, p.from) - w.at - early, b = frameAt(w, p.to) - w.at - early;
    // Closed lips, and teeth on the lip, are what is missed when they aren't there.
    const weight = p.part === 'mbp' || p.part === 'fv' ? 4 : p.part === 'c' ? 0.45 : 1;
    for (let i = Math.max(0, Math.floor(a)); i < Math.min(n, Math.ceil(b)); i++) {
      const much = (Math.min(b, i + 1) - Math.max(a, i)) * weight;
      if (much > share[i]! && much > 0.12) { share[i] = much; said[i] = p.part; }
    }
  }
  let runs: { pose: Mouth | 'c' | null; long: number }[] = [];
  const tidy = () => { const out: typeof runs = []; for (const r of runs) { const l = out[out.length - 1]; if (!r.long) continue; if (l && l.pose === r.pose) l.long += r.long; else out.push({ ...r }); } runs = out; };
  runs = said.map((pose) => ({ pose, long: 1 }));
  tidy();
  // A sound behind the teeth goes with the mouth beside it when it is short; a breath between words is no rest.
  const short = Math.max(1, Math.round(w.fps * 0.09)), breath = w.fps * 0.14;
  runs.forEach((r, i) => {
    const l = runs[i - 1], next = runs[i + 1];
    if (r.pose === 'c') r.pose = r.long <= short && next && next.pose && next.pose !== 'c' && next.pose !== 'mbp' ? next.pose : r.long <= short && l?.pose && l.pose !== 'mbp' ? l.pose : 'ee';
    else if (r.pose === null) r.pose = l && next && r.long < breath ? (l.pose === 'mbp' || l.pose === 'c' ? 'rest' : l.pose) : 'rest';
  });
  tidy();
  // No mouth flickers past: at 20 frames a second and more each is held for two at least. Closed lips take a frame from
  // the longer mouth beside them; others give way.
  if (w.fps >= 20) for (let i = 0; i < runs.length; i++) {
    const r = runs[i]!, l = runs[i - 1], next = runs[i + 1];
    if (r.long > 1 || (!l && !next)) continue;
    const from = [l, next].filter((x) => x && x.long > 2).sort((a, b) => b!.long - a!.long)[0];
    if ((r.pose === 'mbp' || r.pose === 'fv') && from) { from.long--; r.long++; }
    else { (l ?? next!).long += r.long; runs.splice(i, 1); tidy(); i = Math.max(-1, i - 2); }
  }
  let at = w.at;
  return runs.map((r) => { const cel = { at, hold: r.long }; at += r.long; return { pose: r.pose as Mouth, cel }; });
}

/**
 * Mouths laid into a row that has drawings: the mouths it had from `at` to `last` make way, and what of them is outside
 * stays; the person's own drawings stay as they are, and the new mouths go round them. Mouths alike side by side join.
 */
export function laidIn<D extends { id: string; cel: Cel; pose?: string }>(row: readonly D[], placed: readonly Placed[], at: number, last: number): { kept: D[]; placed: Placed[] } {
  const kept = row.flatMap((d): D[] => {
    const end = d.cel.at + d.cel.hold;
    if (!d.pose || end <= at || d.cel.at > last) return [d];
    if (d.cel.at < at) return [{ ...d, cel: { at: d.cel.at, hold: at - d.cel.at } }];
    return end > last + 1 ? [{ ...d, cel: { at: last + 1, hold: end - last - 1 } }] : [];
  });
  const own = kept.filter((d) => !d.pose).map((d) => d.cel);
  const out: Placed[] = [];
  for (const { pose, cel } of placed) for (let f = cel.at; f < cel.at + cel.hold; f++) {
    if (own.some((c) => f >= c.at && f < c.at + c.hold)) continue;
    const l = out[out.length - 1];
    if (l && l.pose === pose && l.cel.at + l.cel.hold === f) out[out.length - 1] = { pose, cel: { at: l.cel.at, hold: l.cel.hold + 1 } };
    else out.push({ pose, cel: { at: f, hold: 1 } });
  }
  return { kept, placed: out };
}

/** Blinks where a phrase ends or, in a long one, every few seconds; brows up on the loudest word of each phrase. */
export function placeFaces(spoken: readonly Spoken[], w: Where, sound: Loudness): Placed[] {
  const out: Placed[] = [], blink = Math.max(1, Math.round(w.fps * 0.13)), long = (w.last - w.at + 1) / w.fps;
  const ends = spoken.flatMap((s) => (s.words.length ? [s.words[s.words.length - 1]!.to - w.from] : []));
  // Never on the beat of a clock: how long until the next wanders between two and a half and four and a half seconds.
  for (let t = 0.7, i = 0; t < long - 0.2; i++) {
    const end = ends.find((e) => Math.abs(e - t) < 0.9);
    const at = w.at + Math.round((end ?? t) * w.fps);
    if (at + blink - 1 <= w.last && (!out.length || at > out[out.length - 1]!.cel.at + blink + w.fps)) out.push({ pose: 'blink', cel: { at, hold: blink } });
    t = Math.max(t, end ?? t) + 2.5 + ((i * 0.618 + 0.3) % 1) * 2;
  }
  let free = w.at;
  for (const s of spoken) {
    if (s.words.length < 2) continue;
    const strong = (x: Said) => { let top = 0; for (let k = Math.floor(x.from * sound.rate); k < x.to * sound.rate; k++) top = Math.max(top, sound.heights[k] ?? 0); return top * Math.min(1, (x.to - x.from) / 0.25); };
    const word = [...s.words].sort((a, b) => strong(b) - strong(a))[0]!;
    const at = Math.max(free, Math.round(frameAt(w, word.from) - 0.06 * w.fps)), last = Math.min(w.last, Math.round(frameAt(w, word.to) + 0.12 * w.fps));
    if (last - at < 1) continue;
    out.push({ pose: 'brows', cel: { at, hold: last - at + 1 } });
    free = last + 2;
  }
  return out;
}
