import { freshShotId, isCard, shotLength, shotStart, speedOf, type Cut, type Shot } from '../../common/media/cut-format';
import { MOST_SHOTS, takeOut, talking, type Piece, type Span } from './film-cuts';
import { CannotListen, saidIn, wordsOf, type Part } from './video-words';
import { apartId } from '../../common/basics/apart-id';

/**
 * The film as its words: what is said in its shots, phrase by phrase, to read, and to cut by. A phrase is what is said
 * between two pauses, written down on its own, so its words are always the ones its piece of the film holds. A single
 * word has no end anyone can hear exactly, so it is never cut out of its phrase.
 */

/** Said from `from` to `to` seconds of its clip. */
export interface Phrase { from: number; to: number; text: string }
/** What a project's clips hold: each one's phrases in order, and which parts of it were listened to. */
export type ClipWords = Readonly<Record<string, { heard: readonly Span[]; phrases: readonly Phrase[] }>>;

/** One phrase as the film has it. */
export interface Line {
  /** The same for the same phrase however the film is cut around it: its clip, its start, and which time it is heard. */
  key: string;
  clip: string;
  phrase: Phrase;
  /** The shot it is heard in; for one taken out, the shot beside it. */
  shot: string;
  /** From and to in the film's time. For one taken out both are where it would come back. */
  at: number;
  end: number;
  /** Taken out of the film: it can be put back. `before`: it was at the start of its shot, not after it. */
  out?: 'after' | 'before';
}

const round = (n: number) => Math.round(n * 100) / 100;
const middle = (p: Phrase) => (p.from + p.to) / 2;
/** The quiet after a phrase goes with it, up to this long: longer and it is a moment of its own. */
const REST = 1.5;

/** What goes when a phrase is taken out: it, and the pause after it, so what is left runs on as it was said. */
export function stretchOf(words: ClipWords, clip: string, phrase: Phrase): Span {
  const next = words[clip]?.phrases.find((p) => p.from > phrase.from);
  return next && next.from >= phrase.to && next.from - phrase.to <= REST ? [phrase.from, next.from] : [phrase.from, phrase.to];
}

/** The film's phrases in the order they are heard, those taken out where they were. */
export function filmLines(cut: Cut, words: ClipWords): Line[] {
  const shots = new Set(talking(cut, null).map((s) => s.id));
  const plays = (s: Shot, p: Phrase) => middle(p) >= s.in && middle(p) < s.out;
  // Each phrase no shot plays, beside the shot of its clip that comes nearest before it, else the first after it.
  const gone = new Map<string, { after: Phrase[]; before: Phrase[] }>();
  for (const [clip, { phrases }] of Object.entries(words)) {
    const mine = cut.shots.filter((s) => shots.has(s.id) && s.clip === clip);
    if (!mine.length) continue;
    for (const p of phrases) {
      if (cut.shots.some((s) => s.clip === clip && !isCard(s) && plays(s, p))) continue;
      const before = mine.filter((s) => s.out <= middle(p)).reduce<Shot | null>((best, s) => (!best || s.out > best.out ? s : best), null);
      const beside = before ?? mine.reduce((best, s) => (s.in < best.in ? s : best));
      const at = gone.get(beside.id) ?? { after: [], before: [] };
      at[before ? 'after' : 'before'].push(p);
      gone.set(beside.id, at);
    }
  }
  const out: Line[] = [];
  const times = new Map<string, number>();
  const name = (clip: string, p: Phrase) => { const key = `${clip}@${p.from}`; const n = (times.get(key) ?? 0) + 1; times.set(key, n); return n === 1 ? key : `${key}#${n}`; };
  let at = 0;
  for (const s of cut.shots) {
    if (shots.has(s.id)) {
      const line = (phrase: Phrase, from: number, to: number, where?: 'after' | 'before'): Line => ({ key: name(s.clip, phrase), clip: s.clip, phrase, shot: s.id, at: from, end: to, ...(where ? { out: where } : {}) });
      const end = at + shotLength(s);
      for (const p of gone.get(s.id)?.before ?? []) out.push(line(p, at, at, 'before'));
      for (const p of words[s.clip]?.phrases ?? []) if (plays(s, p)) out.push(line(p, at + (Math.max(s.in, p.from) - s.in) / speedOf(s), at + (Math.min(s.out, p.to) - s.in) / speedOf(s)));
      for (const p of gone.get(s.id)?.after ?? []) out.push(line(p, end, end, 'after'));
    }
    at += shotLength(s);
  }
  return out;
}

/** Lines as they are read: a new paragraph where another clip speaks, or after a long quiet. */
export function paragraphs(lines: readonly Line[]): Line[][] {
  const out: Line[][] = [];
  for (const l of lines) {
    const last = out.at(-1)?.at(-1);
    if (last && last.clip === l.clip && l.phrase.from >= last.phrase.from && l.phrase.from - last.phrase.to <= REST) out.at(-1)!.push(l);
    else out.push([l]);
  }
  return out;
}

/** The film without these phrases, closed up; null when a film's file cannot hold the pieces. */
export function takeOutLines(cut: Cut, words: ClipWords, lines: readonly Line[]): { cut: Cut; pieces: Piece[]; gone: number } | null {
  const away = new Map<string, Span[]>();
  for (const l of lines) {
    if (l.out) continue;
    const i = cut.shots.findIndex((s) => s.id === l.shot);
    const span = stretchOf(words, l.clip, l.phrase);
    const add = (s: Shot | undefined) => { if (s && s.clip === l.clip && span[0] < s.out && span[1] > s.in) away.set(s.id, [...(away.get(s.id) ?? []), span]); };
    const s = cut.shots[i];
    if (!s) continue;
    add(s);
    // A shot split in the middle of the phrase has the rest of it in the piece beside it.
    if (cut.shots[i - 1]?.out === s.in) add(cut.shots[i - 1]);
    if (cut.shots[i + 1]?.in === s.out) add(cut.shots[i + 1]);
  }
  const got = takeOut(cut, away, true);
  return got.cut.shots.length > MOST_SHOTS ? null : got;
}

/** What two pieces of one shot share: everything but where they are cut and how the shot comes in and goes out. */
const same = (a: Shot, b: Shot) => {
  const rest = ({ id: _i, in: _n, out: _o, fadeIn: _f, fadeOut: _g, dissolve: _d, between: _b, ...s }: Shot) => JSON.stringify(Object.entries(s).sort(([x], [y]) => (x < y ? -1 : 1)));
  return !a.fadeOut && !b.fadeIn && !b.dissolve && Math.abs(a.out - b.in) < 0.015 && rest(a) === rest(b);
};

/** The film with a phrase back where it was, and what comes after it moved along. */
function putOneBack(cut: Cut, words: ClipWords, clip: string, phrase: Phrase): Cut {
  const line = filmLines(cut, words).find((l) => l.out && l.clip === clip && l.phrase.from === phrase.from);
  if (!line || cut.shots.length >= MOST_SHOTS) return cut;
  const beside = cut.shots.findIndex((s) => s.id === line.shot);
  const shot = cut.shots[beside]!;
  const at = line.out === 'after' ? beside + 1 : beside;
  const [from, to] = stretchOf(words, clip, phrase);
  // Never over what the shots around it play already.
  const prev = cut.shots[at - 1], next = cut.shots[at];
  const start = prev?.clip === clip && prev.out > from && prev.out < to ? prev.out : from;
  const end = next?.clip === clip && next.in < to && next.in > start ? next.in : to;
  const { fadeIn, fadeOut, dissolve, between, ...rest } = shot;
  const piece: Shot = { ...rest, id: freshShotId(cut), in: round(start), out: round(end) };
  const left: Shot = { ...shot };
  if (line.out === 'after' && fadeOut) { piece.fadeOut = fadeOut; delete left.fadeOut; }
  if (line.out === 'before') {
    if (fadeIn) { piece.fadeIn = fadeIn; delete left.fadeIn; }
    if (dissolve) { piece.dissolve = dissolve; if (between) piece.between = between; delete left.dissolve; delete left.between; }
  }
  const shots = cut.shots.map((s, i) => (i === beside ? left : s));
  shots.splice(at, 0, piece);
  const moment = shotStart(cut, at), long = shotLength(piece);
  const later = <T extends { at: number }>(x: T): T => (x.at >= moment - 0.005 ? { ...x, at: round(x.at + long) } : x);
  const joined: Cut = { ...cut, shots };
  if (cut.sounds) joined.sounds = cut.sounds.map(later);
  if (cut.overlays) joined.overlays = cut.overlays.map(later);
  if (cut.captions) {
    // A film with captions gets this phrase's again, as they are written.
    const taken = new Set(cut.captions.map((c) => c.id));
    const id = () => { const next = apartId('c', 1, taken); taken.add(next); return next; };
    const mine = saidIn(0, (phrase.to - phrase.from) / speedOf(piece), { text: phrase.text }).map((c) => ({ id: id(), at: round(moment + c.start), end: round(moment + c.end), text: c.text }));
    joined.captions = [...cut.captions.map((c) => (c.at >= moment - 0.005 ? { ...c, at: round(c.at + long), end: round(c.end + long) } : { ...c, end: Math.max(round(c.at + 0.2), Math.min(c.end, round(moment))) })), ...mine].sort((a, b) => a.at - b.at);
  }
  // Pieces that run on into each other are one shot again.
  for (const i of [at + 1, at]) {
    const a = joined.shots[i - 1], b = joined.shots[i];
    if (!a || !b || isCard(a) || a.clip !== b.clip || !same(a, b)) continue;
    joined.shots.splice(i - 1, 2, { ...a, out: b.out, ...(b.fadeOut ? { fadeOut: b.fadeOut } : {}) });
  }
  return joined;
}

export function putBack(cut: Cut, words: ClipWords, lines: readonly Line[]): Cut {
  return lines.filter((l) => l.out).reduce((now, l) => putOneBack(now, words, l.clip, l.phrase), cut);
}

/** `from` to `to` less what was heard already, leaving out slivers. */
function unheard(from: number, to: number, heard: readonly Span[]): Span[] {
  const out: Span[] = [];
  let at = from;
  for (const [a, b] of [...heard].sort((x, y) => x[0] - y[0])) {
    if (a > at) out.push([at, Math.min(a, to)]);
    at = Math.max(at, b);
  }
  if (at < to) out.push([at, to]);
  return out.filter(([a, b]) => b - a >= 0.3);
}

/** What the film's shots say that nobody has written down yet. */
export function toHear(cut: Cut, words: ClipWords): Part[] {
  const clips = new Map<string, Span[]>();
  for (const s of talking(cut, null)) clips.set(s.clip, [...(clips.get(s.clip) ?? []), [s.in, s.out]]);
  return [...clips].flatMap(([clip, spans]) => {
    const whole: [number, number][] = [];
    for (const [a, b] of spans.sort((x, y) => x[0] - y[0])) {
      const last = whole.at(-1);
      if (last && a <= last[1]) last[1] = Math.max(last[1], b); else whole.push([a, b]);
    }
    return whole.flatMap(([a, b]) => unheard(a, b, words[clip]?.heard ?? [])).map(([from, to]) => ({ clip, from, to }));
  });
}

/** `part` of a clip listened to, and what was said in it, added to what was known. */
export function withHeard(words: ClipWords, part: Part, phrases: readonly Phrase[]): ClipWords {
  const had = words[part.clip] ?? { heard: [], phrases: [] };
  const spans = [...had.heard, [part.from, part.to] as Span].sort((a, b) => a[0] - b[0]);
  const heard: [number, number][] = [];
  for (const [a, b] of spans) {
    const last = heard.at(-1);
    if (last && a <= last[1] + 0.3) last[1] = Math.max(last[1], b); else heard.push([a, b]);
  }
  return { ...words, [part.clip]: { heard, phrases: [...had.phrases, ...phrases].sort((a, b) => a.from - b.from) } };
}

/** `words.json`, beside the cut: `{"version":1,"clips":{"talk.mp4":{"heard":[[0,60]],"phrases":[[1.2,3.4,"Hello."]]}}}`. */
export function readWords(text: string | null): ClipWords {
  let raw: unknown;
  try { raw = JSON.parse(text ?? '{}'); } catch { return {}; }
  const clips = (raw as { clips?: unknown } | null)?.clips;
  if (!clips || typeof clips !== 'object') return {};
  const time = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0;
  const list = (x: unknown): unknown[][] => (Array.isArray(x) ? x.filter((p): p is unknown[] => Array.isArray(p) && time(p[0]) && time(p[1]) && p[1] > p[0]) : []);
  return Object.fromEntries(Object.entries(clips as Record<string, { heard?: unknown; phrases?: unknown } | null>).map(([clip, c]) => [clip, {
    heard: list(c?.heard).map(([a, b]): Span => [a as number, b as number]),
    phrases: list(c?.phrases).filter((p) => typeof p[2] === 'string' && p[2].trim()).map(([from, to, said]) => ({ from: from as number, to: to as number, text: (said as string).slice(0, 5000) })).sort((a, b) => a.from - b.from),
  }]));
}

export function writeWords(words: ClipWords): string {
  const clips = Object.fromEntries(Object.entries(words).map(([clip, c]) => [clip, { heard: c.heard, phrases: c.phrases.map((p) => [p.from, p.to, p.text]) }]));
  return `${JSON.stringify({ version: 1, clips }, null, 1)}\n`;
}

/** Whoever keeps the sound: Video, or Paint for a voice under an animation. */
type Bridge = Pick<NonNullable<Window['mobius']['video']>, 'spoken' | 'writeDown'> & { doneListening?(): Promise<unknown> };
/** What the host says when a stretch held sound but no words. */
const NOTHING = 'No speech was heard.';

/**
 * Listens to these parts, a phrase at a time. `heard` is called after each part of a clip, so stopping keeps what was
 * already written down. A clip with no sound does not stop the rest.
 */
export async function hearPhrases(video: Bridge, project: string, parts: readonly Part[], heard: (part: Part, phrases: Phrase[]) => void, progress: (done: number) => void, stop: AbortSignal): Promise<void> {
  if (!video.spoken || !video.writeDown) throw new CannotListen('This version of Mobius cannot write down what is said.', false);
  const all = parts.reduce((n, p) => n + p.to - p.from, 0);
  let before = 0;
  try {
    for (const part of parts) {
      stop.throwIfAborted();
      const found = await video.spoken(project, part.clip, part.from, part.to, true);
      const phrases: Phrase[] = [];
      let upTo = part.from;
      if ('stretches' in found) {
        for (const [from, to] of found.stretches) {
          if (stop.aborted) break;
          const got = await video.writeDown(project, part.clip, from, to);
          if (got.ok) { const text = wordsOf(got.text); if (text) phrases.push({ from, to, text }); }
          else if (got.error !== NOTHING) { if (upTo > part.from) heard({ ...part, to: upTo }, phrases); throw new CannotListen(got.error ?? got.message ?? 'Mobius could not listen.', !!got.setup); }
          upTo = to;
          progress((before + to - part.from) / all);
        }
      }
      if (stop.aborted) { if (upTo > part.from) heard({ ...part, to: upTo }, phrases); stop.throwIfAborted(); }
      heard(part, phrases);
      before += part.to - part.from;
      progress(before / all);
    }
  } finally {
    void video.doneListening?.();
  }
}
