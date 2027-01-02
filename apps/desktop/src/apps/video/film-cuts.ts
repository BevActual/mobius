import { cutLength, freshShotId, isCard, isStill, moveToPoints, shotLength, speedOf, type Cut, type Shot } from '../../common/media/cut-format';

/**
 * Taking stretches out of the film's shots and closing it up: what "Cut the pauses" does. Everything placed on the film
 * (captions, sounds, clips over the shots) stays on the moment it was put at. The clips themselves are never changed.
 */

/** From and to, in seconds. */
export type Span = readonly [from: number, to: number];

/** A shot is never shorter than this. */
const LEAST = 0.1;
/** The most shots a film's file holds. */
export const MOST_SHOTS = 500;
/** The shortest quiet worth cutting, beyond the breath left at each side of what is said. */
const PAUSE = 0.4;
const round = (n: number) => Math.round(n * 100) / 100;

/** The parts of `from` to `to` that no span covers. */
function between(from: number, to: number, spans: readonly Span[]): Span[] {
  const out: Span[] = [];
  let at = from;
  for (const [a, b] of [...spans].sort((x, y) => x[0] - y[0])) {
    if (a > at) out.push([at, Math.min(a, to)]);
    at = Math.max(at, b);
    if (at >= to) break;
  }
  if (at < to) out.push([at, to]);
  return out;
}

/** A piece of a shot left on the film, and the moment of the film before that it began at. */
export interface Piece { id: string; of: string; was: number }

/**
 * The film without `away`: for each shot's id, the parts of its clip (in the clip's own seconds) to take out. `words`:
 * what is said there goes too, so its captions go with it.
 */
export function takeOut(cut: Cut, away: ReadonlyMap<string, readonly Span[]>, words = false): { cut: Cut; pieces: Piece[]; gone: number } {
  const shots: Shot[] = [];
  const pieces: Piece[] = [];
  // What leaves the film, in the film's own time.
  const gaps: Span[] = [];
  let at = 0;
  for (const s of cut.shots) {
    const parts = away.get(s.id);
    const speed = speedOf(s);
    // An end of a cut on a hundredth of a second, as a film's file has it; a sliver goes with the cut beside it.
    const left = !parts?.length || isCard(s) ? [[s.in, s.out] as Span] : between(s.in, s.out, parts).map(([a, b]): Span => [round(a), round(b)]).filter(([a, b]) => b - a >= LEAST);
    for (const [a, b] of between(s.in, s.out, left)) gaps.push([at + (a - s.in) / speed, at + (b - s.in) / speed]);
    left.forEach(([a, b], i) => {
      const { fadeIn, fadeOut, dissolve, between: change, move, ...rest } = s;
      const id = i === 0 ? s.id : freshShotId({ ...cut, shots: [...cut.shots, ...shots] });
      const whole = left.length === 1 && a === s.in && b === s.out;
      shots.push(whole ? s : {
        ...rest, id, in: a, out: b,
        // How the shot comes in belongs to its first piece, how it goes out to its last. Its move runs on through them all.
        ...(i === 0 && fadeIn ? { fadeIn } : {}), ...(i === 0 && dissolve ? { dissolve, ...(change ? { between: change } : {}) } : {}), ...(i === left.length - 1 && fadeOut ? { fadeOut } : {}),
        ...(move && !s.points?.length ? { points: moveToPoints(s) } : {}),
      });
      pieces.push({ id, of: s.id, was: at + (a - s.in) / speed });
    });
    at += shotLength(s);
  }
  const gone = gaps.reduce((n, [a, b]) => n + b - a, 0);
  if (gone <= 0) return { cut, pieces, gone: 0 };
  const now = (t: number) => round(t - gaps.reduce((n, [a, b]) => n + Math.max(0, Math.min(t, b) - a), 0));
  const next: Cut = { ...cut, shots };
  if (cut.sounds) next.sounds = cut.sounds.map((s) => ({ ...s, at: now(s.at) }));
  if (cut.overlays) next.overlays = cut.overlays.map((o) => ({ ...o, at: now(o.at) }));
  if (cut.captions) {
    const total = cutLength(next);
    const captions = words ? cut.captions.filter((c) => { const mid = (c.at + c.end) / 2; return !gaps.some(([a, b]) => mid >= a && mid < b); }) : cut.captions;
    const starts = captions.map((c) => now(c.at));
    // Words that were up during a pause stay up long enough to read, but not over the next ones.
    next.captions = captions.map((c, i) => ({ ...c, at: starts[i]!, end: Math.max(now(c.end), round(Math.min(starts[i]! + Math.min(1, c.end - c.at), starts[i + 1] ?? total))) }));
    if (!captions.length) delete next.captions;
  }
  return { cut: next, pieces, gone };
}

/** Where a moment of the film is once it is closed up, so the playhead stays on the same picture. */
export function movedTo(pieces: readonly Piece[], cut: Cut, t: number): number {
  let at = 0;
  for (const [i, s] of cut.shots.entries()) {
    const was = pieces[i]!.was;
    if (t < was) return at;
    if (t < was + shotLength(s)) return at + t - was;
    at += shotLength(s);
  }
  return at;
}

/** The quiet in a shot, given where its clip was heard. One nobody speaks in is left alone: it is a picture, not a pause. */
export function pausesIn(shot: Shot, heard: readonly Span[]): Span[] {
  return heard.length ? between(shot.in, shot.out, heard).filter(([a, b]) => b - a >= PAUSE) : [];
}

/** The shots to listen to: `only` that one, or every one with its sound on. */
export const talking = (cut: Cut, only: string | null): Shot[] => cut.shots.filter((s) => !isStill(s) && (s.volume ?? 1) > 0 && (only === null || s.id === only));

/** The longest pauses first when there are more than the film has room for. */
export function withRoom(cut: Cut, pauses: ReadonlyMap<string, readonly Span[]>): Map<string, Span[]> {
  const all = [...pauses].flatMap(([id, spans]) => spans.map((span) => ({ id, span }))).sort((a, b) => b.span[1] - b.span[0] - (a.span[1] - a.span[0]));
  const out = new Map<string, Span[]>();
  for (const { id, span } of all.slice(0, Math.max(0, MOST_SHOTS - cut.shots.length))) out.set(id, [...(out.get(id) ?? []), span]);
  return out;
}

type Bridge = NonNullable<Window['mobius']['video']>;

/** Listens to each shot, on this computer, for where someone speaks. A clip with no sound has no pauses, but does not stop the rest. */
export async function pausesOf(video: Bridge, project: string, shots: readonly Shot[], progress: (done: number) => void, stop: AbortSignal): Promise<Map<string, Span[]>> {
  if (!video.spoken) throw new Error('This version of Mobius cannot find pauses.');
  const out = new Map<string, Span[]>();
  let unheard = '';
  let heard = false;
  try {
    // Shots of one clip together, so its sound is read once.
    const order = [...shots].sort((a, b) => a.clip.localeCompare(b.clip));
    for (const [i, s] of order.entries()) {
      stop.throwIfAborted();
      const got = await video.spoken(project, s.clip, s.in, s.out);
      if ('stretches' in got) {
        heard = true;
        const quiet = pausesIn(s, got.stretches);
        if (quiet.length) out.set(s.id, quiet);
      } else unheard ||= got.message;
      progress((i + 1) / order.length);
    }
    stop.throwIfAborted();
  } finally {
    void video.doneListening?.();
  }
  if (!heard && unheard) throw new Error(unheard);
  return out;
}
