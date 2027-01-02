/**
 * Arrows, boxes, ovals and lines dragged out on the picture, to point at or frame something (a screenshot, say). They are
 * pixels on the layer in hand once let go. Kept apart from the screen so it can be tested.
 */
export type ShapeKind = 'arrow' | 'box' | 'oval' | 'line';
export const SHAPE_KINDS: readonly { value: ShapeKind; label: string }[] = [{ value: 'arrow', label: 'Arrow' }, { value: 'box', label: 'Box' }, { value: 'oval', label: 'Oval' }, { value: 'line', label: 'Line' }];
interface At { x: number; y: number }

/** Where the drag ends with Shift held: a box is square and an oval round; a line or an arrow keeps to steps of 15°. */
export function evened(kind: ShapeKind, a: At, b: At): At {
  const dx = b.x - a.x, dy = b.y - a.y;
  if (kind === 'box' || kind === 'oval') {
    const side = Math.max(Math.abs(dx), Math.abs(dy));
    return { x: a.x + (dx < 0 ? -side : side), y: a.y + (dy < 0 ? -side : side) };
  }
  const step = Math.PI / 12, angle = Math.round(Math.atan2(dy, dx) / step) * step, length = Math.hypot(dx, dy);
  return { x: a.x + Math.cos(angle) * length, y: a.y + Math.sin(angle) * length };
}

/** An arrow's outline from `a` to its point at `b`, `width` thick: a head of its own size, smaller on a short arrow. */
export function arrowOutline(a: At, b: At, width: number): At[] {
  const length = Math.hypot(b.x - a.x, b.y - a.y) || 1, ux = (b.x - a.x) / length, uy = (b.y - a.y) / length;
  const head = Math.min(length * 0.7, Math.max(8, width * 3.5)), wing = head * 0.55, half = Math.min(width / 2, wing * 0.6);
  const at = (back: number, side: number): At => ({ x: b.x - ux * back - uy * side, y: b.y - uy * back + ux * side });
  return [at(length, -half), at(head, -half), at(head, -wing), b, at(head, wing), at(head, half), at(length, half)];
}

/** How far past its two ends a shape's paint can reach. */
export const shapeReach = (width: number): number => Math.ceil(Math.max(8, width * 3.5)) + 2;

export function paintShape(g: CanvasRenderingContext2D, kind: ShapeKind, a: At, b: At, width: number, color: string, filled: boolean): void {
  g.save();
  g.strokeStyle = color; g.fillStyle = color; g.lineWidth = width; g.lineCap = 'round'; g.lineJoin = 'round';
  g.beginPath();
  if (kind === 'arrow') { for (const p of arrowOutline(a, b, width)) g.lineTo(p.x, p.y); g.closePath(); g.fill(); g.restore(); return; }
  if (kind === 'line') { g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); } else {
    const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y), w = Math.abs(b.x - a.x), h = Math.abs(b.y - a.y);
    if (kind === 'box') g.rect(x, y, w, h); else g.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
    if (filled) { g.fill(); g.restore(); return; }
  }
  g.stroke();
  g.restore();
}

/** Whether a layer has no see-through place: a photo, a screenshot or the paper, rather than something painted. */
export function isFull(canvas: HTMLCanvasElement): boolean {
  const d = canvas.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, canvas.width, canvas.height).data;
  for (let i = 3; i < d.length; i += 4) if (d[i]! < 255) return false;
  return true;
}
