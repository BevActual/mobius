import { drawnRect, type Overlay, type Sound } from './cut-format';

/**
 * A see-through moving picture that is drawn rather than played: what a clip over the shots looks like at a moment.
 * Paint's animations are the first of them (paint-clip.ts). The viewer, Save still frame and the export all draw it with
 * `drawPicture`, so they agree.
 */

/** One picture of it, cut down to where there is something: `box` is that part, in shares of the whole picture. */
export interface Still { image: CanvasImageSource; box: { x: number; y: number; w: number; h: number } }
/** A sound of it: where it plays from, `at` seconds in, from `from` seconds into its own `seconds`. */
export interface ClipSound { id: string; file: string; url: string; at: number; from: number; seconds: number; volume: number }
export interface ClipPicture {
  width: number; height: number;
  /** How long it plays once. */
  seconds: number;
  /** What moves in it, and whether it has anything else, which is left out unless all of it is asked for. */
  parts: string[]; still: boolean;
  /** What is heard under it. */
  sounds: ClipSound[];
  /** What shows `t` seconds in: past its end it holds its last picture, or starts again when it loops. Null: nothing. */
  at(t: number, how?: { loop?: boolean }): Still | null;
}
/** A clip over the shots that is drawn, and how far into it the film is. */
export interface Drawn { pic: ClipPicture; at: number; overlay: Overlay }

export function drawPicture(g: CanvasRenderingContext2D, { pic, at, overlay }: Drawn, w: number, h: number): void {
  const now = pic.at(at, overlay);
  if (!now) return;
  const r = drawnRect(overlay, pic.width / pic.height, w, h);
  g.save();
  g.imageSmoothingQuality = 'high';
  if (overlay.shadow) { g.shadowColor = 'rgba(0, 0, 0, 0.4)'; g.shadowBlur = h * 0.02; g.shadowOffsetY = h * 0.008; }
  g.drawImage(now.image, r.x + now.box.x * r.w, r.y + now.box.y * r.h, now.box.w * r.w, now.box.h * r.h);
  g.restore();
}

/** Which of the frames shows `t` seconds in, counted from 1. */
export function frameOf(t: number, fps: number, length: number, loop = false): number {
  // A hair over, so a time that is a frame's start to the hundredth is that frame.
  const f = Math.max(0, Math.floor(t * fps + 0.02));
  return (loop ? f % length : Math.min(f, length - 1)) + 1;
}

/** What shows `t` seconds in, as large as fits in `w` × `h`: a small picture of it. */
export function drawSmall(g: CanvasRenderingContext2D, pic: ClipPicture, t: number, w: number, h: number): void {
  const now = pic.at(t);
  if (!now) return;
  const pw = now.box.w * pic.width, ph = now.box.h * pic.height, k = Math.min(w / pw, h / ph);
  g.imageSmoothingQuality = 'high';
  g.drawImage(now.image, (w - pw * k) / 2, (h - ph * k) / 2, pw * k, ph * k);
}

/** The most times over a looped clip's sounds are played: a film of a few minutes. */
const TIMES = 200;
/** What an overlay's drawing sounds, as sounds placed in the film: again each time it loops, cut where it ends. */
export function soundsUnder(v: Overlay, pic: ClipPicture): Sound[] {
  const out: Sound[] = [];
  if (v.volume <= 0 || pic.seconds <= 0) return out;
  const first = v.loop ? Math.floor(v.in / pic.seconds) : 0, last = v.loop ? Math.min(first + TIMES, Math.ceil(v.out / pic.seconds)) : 1;
  for (let k = first; k < last; k++) for (const s of pic.sounds) {
    const start = k * pic.seconds + s.at;
    const a = Math.max(v.in, start), b = Math.min(v.out, (k + 1) * pic.seconds, start + s.seconds - s.from);
    if (b - a > 0.02) out.push({ id: `${v.id}-${s.id}-${k}`, clip: s.url, at: v.at + a - v.in, in: s.from + a - start, out: s.from + b - start, volume: s.volume * v.volume });
  }
  return out;
}
