import type { Cut } from '../video/cut-format';

/**
 * A Paint animation in a film (docs/design/paint.md, "Into Video"): the cut names the picture itself, as
 * `@paint/The leap`, not a film made from it, so a drawing changed in Paint changes in the film too. This file is the
 * name and the news of a picture kept or renamed; what the picture looks like is in clip-picture.ts.
 */
const PAINT = '@paint/';
export const paintClip = (name: string) => PAINT + name;
/** The Paint picture a clip names, or null for a clip of the project's own. */
export const paintOf = (clip: string): string | null => (clip.startsWith(PAINT) && clip.length > PAINT.length ? clip.slice(PAINT.length) : null);
/** A clip as it is called on screen. */
export const clipLabel = (clip: string) => paintOf(clip) ?? clip;

/** `cut` with the picture `from` called `to`; the same object when it is not in it. */
export function renamedIn(cut: Cut, from: string, to: string): Cut {
  const was = paintClip(from);
  if (!cut.overlays?.some((v) => v.clip === was)) return cut;
  return { ...cut, overlays: cut.overlays.map((v) => (v.clip === was ? { ...v, clip: paintClip(to) } : v)) };
}

/** A picture kept (`name`), or given a new name (`to`). */
export interface PaintNews { name: string; to?: string }
const heard = new Set<(news: PaintNews) => void>();
export const tellPaint = (news: PaintNews) => { for (const f of [...heard]) f(news); };
export function onPaint(f: (news: PaintNews) => void): () => void { heard.add(f); return () => { heard.delete(f); }; }
