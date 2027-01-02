/**
 * Faces that talk. Words become sounds by the rules of English spelling, each sound a shape of the mouth, and the shapes run
 * into one another as they do in speech: lips that are to be round are so before the sound comes, and only the sounds that
 * need it (p, b, m, f, v) close the lips all the way. No recording is needed, and the same words always look the same.
 * What is said sits on the character (`says`), from one frame to another; expressions are held at frames (`looks`).
 */
import { movesFor, readLook, type Look } from './scene-express';

export interface Says { words: string; start: number; end: number; /** How far the mouth goes, 1 when missing. */ much?: number }
export interface HeldLook { frame: number; look: Look }
export interface Talk { says?: Says[]; looks?: HeldLook[]; /** No blinks and small looks about, when false. */ lively?: false }

// ---- Sounds ----
type Shape = Record<string, number>;
const both = (name: string, v: number): Shape => ({ [`${name}_l`]: v, [`${name}_r`]: v }), all = (...s: Shape[]): Shape => Object.assign({}, ...s) as Shape;
const round = (v: number) => ({ lip_funneler_lb: v, lip_funneler_lt: v, lip_funneler_rb: v, lip_funneler_rt: v }), jaw = (v: number): Shape => ({ jaw_drop: v, tongue_down: Math.min(0.8, v * 2) }), pucker = (v: number) => both('lip_pucker', v), wide = (v: number) => both('lip_stretcher', v), lower = (v: number) => both('lower_lip_depressor', v);
/** Each sound: the shape of the mouth, how long it lasts beside the others, and how firmly the mouth keeps to it. */
const SOUNDS: Record<string, { shape: Shape; long: number; firm: number }> = {
  ' ': { shape: {}, long: 0.25, firm: 0.25 }, ',': { shape: {}, long: 2.4, firm: 1 }, '.': { shape: {}, long: 4.5, firm: 1 },
  P: { shape: all(both('lip_pressor', 0.55), { lip_suck_lb: 0.12, lip_suck_rb: 0.12, lip_suck_lt: 0.12, lip_suck_rt: 0.12 }), long: 0.85, firm: 7 },
  F: { shape: all(jaw(0.04), { lip_suck_lb: 0.6, lip_suck_rb: 0.6 }, both('upper_lip_raiser', 0.18)), long: 0.9, firm: 4 },
  TH: { shape: all(jaw(0.13), { tongue_out: 0.22, tongue_down: 0 }, lower(0.15)), long: 0.8, firm: 1.6 },
  T: { shape: all(jaw(0.09), { tongue_up: 0.35, tongue_down: 0 }, lower(0.18), wide(0.08)), long: 0.7, firm: 0.9 },
  S: { shape: all(jaw(0.03), wide(0.22), lower(0.25)), long: 0.9, firm: 1.5 },
  SH: { shape: all(jaw(0.05), round(0.5), lower(0.1)), long: 0.95, firm: 1.8 },
  K: { shape: all(jaw(0.14)), long: 0.7, firm: 0.5 },
  H: { shape: {}, long: 0.45, firm: 0.1 },
  R: { shape: all(jaw(0.1), pucker(0.35), round(0.15)), long: 0.8, firm: 1 },
  W: { shape: all(jaw(0.05), pucker(0.85)), long: 0.8, firm: 1.8 },
  AA: { shape: all(jaw(0.5), lower(0.12)), long: 1.7, firm: 1.2 },
  AE: { shape: all(jaw(0.4), wide(0.28), lower(0.15)), long: 1.5, firm: 1.2 },
  AH: { shape: all(jaw(0.26), lower(0.08)), long: 1, firm: 0.8 },
  EH: { shape: all(jaw(0.28), wide(0.22), lower(0.12)), long: 1.25, firm: 1 },
  IH: { shape: all(jaw(0.15), wide(0.22), lower(0.12)), long: 0.95, firm: 0.8 },
  IY: { shape: all(jaw(0.08), wide(0.5), lower(0.18), both('lip_corner_puller', 0.14)), long: 1.5, firm: 1.3 },
  OW: { shape: all(jaw(0.26), round(0.45), pucker(0.25)), long: 1.6, firm: 1.4 },
  AO: { shape: all(jaw(0.42), round(0.32)), long: 1.6, firm: 1.2 },
  UW: { shape: all(jaw(0.07), pucker(0.75), round(0.1)), long: 1.5, firm: 1.5 },
  ER: { shape: all(jaw(0.15), pucker(0.25), round(0.12)), long: 1.4, firm: 1 },
};
const VOWELS = new Set(['AA', 'AE', 'AH', 'EH', 'IH', 'IY', 'OW', 'AO', 'UW', 'ER']);
/** Words that are not said as they are written, among those said most. */
const ODD: Record<string, string> = {
  the: 'TH AH', a: 'AH', i: 'AA IY', you: 'IY UW', your: 'IY AO R', are: 'AA R', was: 'W AA S', were: 'W ER', of: 'AH F', to: 'T UW', do: 'T UW', two: 'T UW', who: 'H UW', one: 'W AH T', once: 'W AH T S', said: 'S EH T', says: 'S EH S', have: 'H AE F', give: 'K IH F', live: 'T IH F', love: 'T AH F', come: 'K AH P', some: 'S AH P', done: 'T AH T', gone: 'K AO T', what: 'W AH T', there: 'TH EH R', their: 'TH EH R', they: 'TH EH IY', where: 'W EH R', here: 'H IY R', people: 'P IY P T',
  could: 'K UW T', would: 'W UW T', should: 'SH UW T', hello: 'H EH T OW', eye: 'AA IY', eyes: 'AA IY S', know: 'T OW', now: 'T AA UW', how: 'H AA UW', right: 'R AA IY T', night: 'T AA IY T', great: 'K R EH IY T', friend: 'F R EH T T', been: 'P IH T', only: 'OW T T IY', any: 'EH T IY', many: 'P EH T IY', my: 'P AA IY', by: 'P AA IY', why: 'W AA IY', me: 'P IY', we: 'W IY', he: 'H IY', she: 'SH IY', be: 'P IY', so: 'S OW', no: 'T OW', go: 'K OW', is: 'IH S', his: 'H IH S', has: 'H AE S', as: 'AE S', this: 'TH IH S', that: 'TH AE T', with: 'W IH TH', for: 'F AO R', from: 'F R AH P', water: 'W AO T ER', because: 'P IH K AO S', very: 'F EH R IY', world: 'W ER T T', work: 'W ER K', word: 'W ER T', words: 'W ER T S', move: 'P UW F', welcome: 'W EH T K AH P', beautiful: 'P IY UW T IH F AH T', sure: 'SH ER', again: 'AH K EH T', over: 'OW F ER', other: 'AH TH ER', mother: 'P AH TH ER', brother: 'P R AH TH ER', laugh: 'T AE F', enough: 'IH T AH F', though: 'TH OW', through: 'TH R UW', thought: 'TH AO T', good: 'K UW T', look: 'T UW K', book: 'P UW K', put: 'P UW T', mobius: 'P OW P IY AH S',
};
/** Spellings and the sounds they stand for, the longest first. */
const SPELT: readonly [RegExp, string][] = ([
  ['tion', 'SH AH T'], ['sion', 'SH AH T'], ['ight', 'AA IY T'], ['ough', 'AO'], ['augh', 'AO'], ['eigh', 'EH IY'], ['tch', 'SH'], ['dge', 'SH'], ['igh', 'AA IY'], ['ear', 'IY R'], ['air', 'EH R'], ['are(?=$|s$)', 'EH R'], ['our', 'AA UW R'], ['oor', 'AO R'], ['qu', 'K W'], ['ch', 'SH'], ['sh', 'SH'], ['ph', 'F'], ['gh', ''], ['th', 'TH'], ['wh', 'W'], ['ck', 'K'], ['ng', 'K'], ['kn(?=[a-z])', 'T'], ['wr', 'R'],
  ['ee', 'IY'], ['ea', 'IY'], ['oo', 'UW'], ['ou', 'AA UW'], ['ow(?=$|s$|n$)', 'OW'], ['ow', 'AA UW'], ['oa', 'OW'], ['oi', 'AO IY'], ['oy', 'AO IY'], ['ai', 'EH IY'], ['ay', 'EH IY'], ['ey$', 'IY'], ['ei', 'IY'], ['ie', 'IY'], ['au', 'AO'], ['aw', 'AO'], ['ew', 'UW'], ['ue$', 'UW'], ['ar', 'AA R'], ['or', 'AO R'], ['er', 'ER'], ['ir', 'ER'], ['ur', 'ER'],
  ['a(?=[^aeiouywrx]e(s|d)?$)', 'EH IY'], ['i(?=[^aeiouywrx]e(s|d)?$)', 'AA IY'], ['o(?=[^aeiouywrx]e(s|d)?$)', 'OW'], ['u(?=[^aeiouywrx]e(s|d)?$)', 'UW'], ['e(?=[^aeiouywrx]e$)', 'IY'],
  ['e(?=s?$)', ''], ['ed$', 'T'], ['y$', 'IY'], ['y(?=[aeiou])', 'IY'], ['y', 'IH'], ['o$', 'OW'], ['all', 'AO T'], ['a', 'AE'], ['e', 'EH'], ['i', 'IH'], ['o', 'AA'], ['u', 'AH'],
  ['x', 'K S'], ['bb?', 'P'], ['pp?', 'P'], ['mm?', 'P'], ['ff?', 'F'], ['v', 'F'], ['dd?', 'T'], ['tt?', 'T'], ['nn?', 'T'], ['ll?', 'T'], ['ss?', 'S'], ['zz?', 'S'], ['c(?=[eiy])', 'S'], ['cc?', 'K'], ['k', 'K'], ['g(?=e$)', 'SH'], ['gg?', 'K'], ['j', 'SH'], ['h', 'H'], ['rr?', 'R'], ['w', 'W'], ['q', 'K'],
] as const).map(([a, b]) => [new RegExp(`${a}`, 'y'), b]);
const DIGITS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];
function soundsOf(word: string): string[] {
  const odd = Object.hasOwn(ODD, word) ? ODD[word] : undefined; if (odd) return odd.split(' ');
  const out: string[] = []; let i = 0;
  while (i < word.length) { let took = false; for (const [at, to] of SPELT) { at.lastIndex = i; const m = at.exec(word); if (m && m[0]) { if (to) out.push(...to.split(' ')); i += m[0].length; took = true; break; } } if (!took) i++; }
  // A word of one short sound and no vowel is still opened for.
  return out.length && !out.some((s) => VOWELS.has(s)) ? [...out, 'AH'] : out;
}
interface Sound { shape: Shape; firm: number; at: number; half: number; /** 1 on the vowel the words lean on. */ lean: number; vowel: boolean }
const LIGHT = new Set(['the', 'a', 'an', 'of', 'to', 'and', 'is', 'in', 'it', 'on', 'for', 'at', 'as', 'be', 'are', 'was', 'i', 'you', 'we', 'he', 'she', 'they', 'my', 'your', 'that', 'this', 'with', 'or', 'but', 'so', 'have', 'has', 'do', 'from']);
/** What is said, as sounds on a line from 0 to `long` in their own measure. */
function soundsIn(words: string): { sounds: Sound[]; long: number } {
  const sounds: Sound[] = []; let at = 0;
  const put = (k: string, lean = 0) => { const s = SOUNDS[k]!, half = (s.long * (lean ? 1.25 : 1)) / 2; sounds.push({ shape: s.shape, firm: s.firm, at: at + half, half, lean, vowel: VOWELS.has(k) }); at += half * 2; };
  // Accents are left off, and figures said one by one.
  for (const m of words.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f’']/g, '').replace(/\d/g, (d) => ` ${DIGITS[+d]} `).matchAll(/([a-z]+)|([,;:–—-])|([.!?…\n]+)|[^\sa-z]+/g)) {
    if (m[1]) { const of = soundsOf(m[1]), firm = LIGHT.has(m[1]) ? -1 : of.findIndex((s) => VOWELS.has(s)); of.forEach((s, i) => put(s, i === firm ? 1 : 0)); put(' '); }
    else if (m[2] || m[3]) put(m[3] ? '.' : ',');
  }
  while (sounds.length && !Object.keys(sounds.at(-1)!.shape).length) at -= sounds.pop()!.half * 2;
  return { sounds, long: at };
}
/** How many of those measures go by in a second of ordinary talk. */
const PACE = 13.5;
/** How long it takes to say, in seconds. */
export const sayLong = (words: string): number => Math.max(0.4, soundsIn(words).long / PACE);
const kept = new Map<string, ReturnType<typeof soundsIn>>();
const heard = (words: string) => { let s = kept.get(words); if (!s) { s = soundsIn(words); if (kept.size > 200) kept.delete(kept.keys().next().value!); kept.set(words, s); } return s; };

/** The mouth some way into what is said, and how much the words lean on that moment. */
export function mouthAt(words: string, t: number): { shape: Map<string, number>; lean: number } {
  const { sounds, long } = heard(words), out = new Map<string, number>(); let lean = 0; if (t < -0.06 || t > 1.06 || !sounds.length) return { shape: out, lean };
  const x = t * long; let sum = 0.02;
  for (const s of sounds) {
    const d = x - s.at; if (Math.abs(d) > 5) continue;
    // Each sound is strongest in its middle; the mouth gets ready for it a little sooner than it lets go.
    const w = s.firm * Math.exp(-((d / (s.half * 0.75 + (d < 0 ? 0.34 : 0.26))) ** 2)); sum += w; lean += s.lean * Math.exp(-((d / 1.6) ** 2));
    if (w > 1e-4) for (const [name, v] of Object.entries(s.shape)) out.set(name, (out.get(name) ?? 0) + w * v);
  }
  // It opens from rest and comes back to it.
  const ends = Math.min(1, Math.max(0, (x + 0.8) / 0.8)) * Math.min(1, Math.max(0, (long + 0.8 - x) / 0.8));
  for (const [name, v] of out) out.set(name, (v / sum) * ends);
  return { shape: out, lean: Math.min(1, lean) * ends };
}

// ---- The whole face ----
const ease = (t: number) => { const u = Math.min(1, Math.max(0, t)); return u * u * (3 - 2 * u); };
/** The same number for the same whole number, always, from 0 to 1. */
const by = (n: number, of: number) => { let t = (Math.imul(n | 0, 2654435761) + Math.imul(of, 40503)) >>> 0; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
/** How far its eyes are shut by a blink, some seconds in: one in each stretch of four seconds or so, never at the same place in it. */
export function blinkAt(seconds: number, who: number): number {
  for (const n of [Math.floor(seconds / 3.7) - 1, Math.floor(seconds / 3.7)]) { const d = seconds - (n + 0.15 + by(n, who) * 0.7) * 3.7; if (d > 0 && d < 0.3) return d < 0.07 ? ease(d / 0.07) : d < 0.11 ? 1 : 1 - ease((d - 0.11) / 0.19); }
  return 0;
}
/** The expression held at a frame: each comes over the face in the third of a second before its own, and stays until the next. */
export function lookAt(looks: readonly HeldLook[], own: Look, frame: number, fps: number): Look {
  let was: Look = own, before = -Infinity;
  for (const k of looks) {
    const from = Math.max(before, k.frame - 0.35 * fps); if (frame <= from) return was;
    if (frame < k.frame) { const t = ease((frame - from) / (k.frame - from)), out: Record<string, number> = {}; for (const key of new Set([...Object.keys(was), ...Object.keys(k.look)].flatMap((x) => (Object.hasOwn(was, x) === Object.hasOwn(k.look, x) ? [x] : splitting(x, was, k.look))))) { const a = sideOf(was, key), b = sideOf(k.look, key); out[key] = a + (b - a) * t; } return out; }
    was = k.look; before = k.frame;
  }
  return was;
}
/** One side's value in a look that may give both as one. */
const sideOf = (l: Look, k: string): number => l[k] ?? l[k.replace(/:[lr]$/, '')] ?? 0;
/** A slider that one look has whole and the other by sides goes by sides. */
const splitting = (k: string, a: Look, b: Look): string[] => { const whole = k.replace(/:[lr]$/, ''), sided = [a, b].some((l) => `${whole}:l` in l || `${whole}:r` in l); return sided ? [`${whole}:l`, `${whole}:r`] : [k]; };

export interface FaceNow { /** The head's own movements, each 0 to 1. */ moves: Map<string, number>; gaze: Look; /** How its head nods with the words, in degrees. */ nod: number }
/** Whether there is anything for a face to do. */
export const talks = (c: Talk): boolean => !!(c.says?.length || c.looks?.length);
/** All a face does at a frame: the expression held, the words being said, and the blinks between. `own` is how it looks by itself, `who` tells one person's blinks from another's. */
export function faceNow(c: Talk, own: Look, frame: number, fps: number, who: number): FaceNow {
  const look = { ...lookAt(c.looks ?? [], own, frame, fps) }, seconds = frame / fps, says = c.says?.find((s) => frame >= s.start - 2 && frame <= s.end + 2), said = says ? mouthAt(says.words, (frame - says.start) / Math.max(1, says.end - says.start)) : null; let nod = 0;
  if (c.lively !== false) { const n = Math.floor(seconds / 1.3), t = ease(((seconds / 1.3) % 1) * 12), dart = (k: number) => (by(k, who + 7) - 0.5) * 0.1, up = (k: number) => (by(k, who + 13) - 0.5) * 0.06; look.eyesAcross = (look.eyesAcross ?? 0) + dart(n - 1) + (dart(n) - dart(n - 1)) * t; look.eyesUp = (look.eyesUp ?? 0) + up(n - 1) + (up(n) - up(n - 1)) * t; }
  const moves = movesFor(look), add = (name: string, v: number) => { if (v) moves.set(name, Math.min(1, (moves.get(name) ?? 0) + v)); };
  if (said) {
    const much = says!.much ?? 1;
    // An open mouth gives way to the words.
    for (const name of ['jaw_drop', 'lips_toward']) if (moves.has(name)) moves.set(name, moves.get(name)! * 0.25);
    for (const [name, v] of said.shape) add(name, v * much);
    if (c.lively !== false) { for (const s of ['l', 'r']) { add(`inner_brow_raiser_${s}`, said.lean * 0.16 * much); add(`outer_brow_raiser_${s}`, said.lean * 0.14 * much); } nod = said.lean * 2.2 * much; }
  }
  if (c.lively !== false) { const shut = blinkAt(seconds, who); if (shut) for (const s of ['l', 'r']) { moves.set(`eyes_closed_${s}`, Math.max(moves.get(`eyes_closed_${s}`) ?? 0, shut)); moves.set(`upper_lid_raiser_${s}`, (moves.get(`upper_lid_raiser_${s}`) ?? 0) * (1 - shut)); } }
  return { moves, gaze: look, nod };
}

/** Which line is being said at a frame, or -1. */
export const saidAt = (says: readonly Says[], frame: number): number => says.findLastIndex((s) => frame >= s.start && frame <= s.end);
/** The lines with one of them changed or put in: what it runs into waits until it is over, and it waits for what is being said when it starts. */
export function withWords(says: readonly Says[], i: number): Says[] {
  const out = says.map((s) => ({ ...s })), push = (k: number) => { const s = out[k]!, by = out[k - 1]!.end + 1 - s.start; if (by > 0) { s.start += by; s.end += by; } };
  for (let k = Math.max(1, i); k < out.length; k++) push(k);
  return out;
}

// ---- The file ----
/** What is kept of a character's talk read from a file or a model. */
export function readTalk(r: Record<string, unknown>, fps: number, most: number): Talk {
  const whole = (v: unknown, or: number) => Math.round(Math.min(most, Math.max(0, typeof v === 'number' && Number.isFinite(v) ? v : or)));
  let after = 1;
  const says = (Array.isArray(r.says) ? r.says : []).slice(0, 200).flatMap((s: unknown): Says[] => {
    const x = (typeof s === 'string' ? { words: s } : s ?? {}) as Record<string, unknown>, words = typeof x.words === 'string' ? x.words.trim().slice(0, 2000) : ''; if (!words) return [];
    const start = whole(x.start, after), end = Math.max(start + 2, whole(x.end, start + sayLong(words) * fps)), much = typeof x.much === 'number' && Number.isFinite(x.much) ? Math.min(2, Math.max(0.1, x.much)) : 1; after = end + Math.round(fps * 0.3);
    return [{ words, start, end, ...(much !== 1 ? { much } : {}) }];
  }).sort((a, b) => a.start - b.start);
  const at = new Map<number, HeldLook>(); for (const k of (Array.isArray(r.looks) ? r.looks : []).slice(0, 500) as Record<string, unknown>[]) if (k && typeof k.frame === 'number') at.set(whole(k.frame, 1), { frame: whole(k.frame, 1), look: readLook(k.look) ?? {} });
  const looks = [...at.values()].sort((a, b) => a.frame - b.frame);
  return { ...(says.length ? { says } : {}), ...(looks.length ? { looks } : {}), ...(r.lively === false ? { lively: false as const } : {}) };
}
