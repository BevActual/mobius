/**
 * Paint's generative fill (docs/design/paint.md, round 5): the selection filled by the Images model, as Photo's Fill
 * does, kept as a new layer. The model sees the picture round the selection, not the whole of it, so a small part of a
 * big picture keeps its detail.
 */

/** The part of a `width` × `height` picture sent for a selection at `bounds`: the selection with room round it, and
 *  the size it is sent at (no side over `max`). */
export function fillRegion(bounds: { x: number; y: number; w: number; h: number }, width: number, height: number, max: number): { x: number; y: number; w: number; h: number; sw: number; sh: number } {
  const pad = Math.max(32, Math.round(Math.max(bounds.w, bounds.h) * 0.5));
  const x = Math.max(0, Math.floor(bounds.x - pad)), y = Math.max(0, Math.floor(bounds.y - pad));
  const x1 = Math.min(width, Math.ceil(bounds.x + bounds.w + pad)), y1 = Math.min(height, Math.ceil(bounds.y + bounds.h + pad));
  const w = Math.max(1, x1 - x), h = Math.max(1, y1 - y);
  const s = Math.min(1, max / Math.max(w, h));
  return { x, y, w, h, sw: Math.max(1, Math.round(w * s)), sh: Math.max(1, Math.round(h * s)) };
}

/** A fill layer's name, from what was asked. */
export function fillName(prompt: string): string {
  const asked = prompt.trim().replace(/\s+/g, ' ');
  const name = asked ? `Fill: ${asked}` : 'Fill: removed';
  return name.length > 60 ? `${name.slice(0, 59)}…` : name;
}
