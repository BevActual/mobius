import { linePieces, pieces, placeLines, type Piece } from './design-text';
import { insetRadii } from './design-shapes';
import type { Corners } from './design-shapes';
import { isNotesFailure } from '@mobius/shared';
import { shadowsOf, containBox, isMask, masksOf, inMode, componentOf, coverCrop, DEFAULT_FONT, fontStack, gradientCircle, gradientLine, gradientStops, type Gradient, lineEnds, resolveColor, typeOf, withOverride, type DesignDoc, type DesignFrame, type DesignGroup, type DesignNode } from './design-format';
import { boundsOf, outlined, placedSegs, segsD, shapeSegs, type BoolOp } from './design-path';

/** The design's pictures, loaded, by the `src` each image layer keeps. */
export type Pictures = ReadonlyMap<string, CanvasImageSource & { naturalWidth: number; naturalHeight: number }>;

/** The album in Photo that a design's exported frames go to. */
export const EXPORT_ALBUM = 'Design exports';

/**
 * A frame's text broken into lines that fit `width`, as the canvas draws it: on spaces where it can, and inside a long
 * word only when the word alone is too wide. `measure` gives a run of text's width.
 */
export function wrapText(text: string, width: number, measure: (s: string) => number): string[] {
  const out: string[] = [];
  for (const para of text.split('\n')) {
    let line = '';
    for (const word of para.split(/(\s+)/)) {
      const next = line + word;
      if (measure(next) <= width || line === '') {
        line = next;
        // One word wider than the box: broken where it runs out of room.
        while (measure(line) > width && line.length > 1) {
          let cut = line.length - 1;
          while (cut > 1 && measure(line.slice(0, cut)) > width) cut--;
          out.push(line.slice(0, cut));
          line = line.slice(cut);
        }
      } else {
        out.push(line.trimEnd());
        line = word.trimStart();
      }
    }
    out.push(line.trimEnd());
  }
  return out;
}

function shape(ctx: CanvasRenderingContext2D, n: { type?: DesignNode['type']; x: number; y: number; w: number; h: number; radius: number; corners?: Corners }, inset = 0) {
  const x = n.x + inset, y = n.y + inset, w = Math.max(0, n.w - inset * 2), h = Math.max(0, n.h - inset * 2);
  ctx.beginPath();
  if (n.type === 'ellipse') ctx.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
  else ctx.roundRect(x, y, w, h, insetRadii(n, inset));
}

function border(ctx: CanvasRenderingContext2D, t: { type?: DesignNode['type']; x: number; y: number; w: number; h: number; radius: number; corners?: Corners; stroke: string; strokeWidth: number }, doc: DesignDoc) {
  if (t.strokeWidth <= 0 || t.stroke === 'transparent') return;
  ctx.lineWidth = t.strokeWidth;
  ctx.strokeStyle = resolveColor(t.stroke, doc.styles);
  // Inside the edge, as on the canvas.
  shape(ctx, t, t.strokeWidth / 2);
  ctx.stroke();
}

/** A gradient across a box, as the canvas shows it. */
function gradientFill(ctx: CanvasRenderingContext2D, g: Gradient, b: { x: number; y: number; w: number; h: number }, doc: DesignDoc): CanvasGradient {
  const l = gradientLine(g.angle, b.w, b.h), c = gradientCircle(g, b.w, b.h);
  const out = g.radial ? ctx.createRadialGradient(b.x + c.x, b.y + c.y, 0, b.x + c.x, b.y + c.y, c.r) : ctx.createLinearGradient(b.x + l.x0, b.y + l.y0, b.x + l.x1, b.y + l.y1);
  for (const s of gradientStops(g)) out.addColorStop(s.at, resolveColor(s.color, doc.styles));
  return out;
}

/** A layer turned about its middle, its drop shadow and its blur, set on the canvas before it is drawn. */
function effects(ctx: CanvasRenderingContext2D, n: DesignNode, doc: DesignDoc) {
  if (n.rotate) {
    const cx = n.x + n.w / 2, cy = n.y + n.h / 2;
    ctx.translate(cx, cy);
    ctx.rotate((n.rotate * Math.PI) / 180);
    ctx.translate(-cx, -cy);
  }
  // Boxes draw their shadows themselves (as many as they have, inside or out); the rest cast their first one.
  const sh = BOXED.has(n.type) ? undefined : shadowsOf(n).find((x) => !x.inner);
  if (sh) {
    ctx.shadowColor = resolveColor(sh.color, doc.styles);
    ctx.shadowBlur = sh.blur;
    ctx.shadowOffsetX = sh.x;
    ctx.shadowOffsetY = sh.y;
  }
  if (n.blend) ctx.globalCompositeOperation = n.blend;
  if (n.blur) ctx.filter = `blur(${n.blur}px)`;
}

/** Layers whose shadows are drawn as boxes: spread, inside or out, any number. */
const BOXED = new Set<DesignNode['type']>(['rect', 'ellipse', 'image']);

/**
 * What a box draws under itself: what is behind it blurred inside its shape (background blur), and its drop shadows,
 * each its shape grown by the spread, moved and blurred.
 */
function underBox(ctx: CanvasRenderingContext2D, n: DesignNode, doc: DesignDoc) {
  if (n.backdrop) {
    ctx.save();
    shape(ctx, n);
    ctx.clip();
    const scale = Math.hypot(ctx.getTransform().a, ctx.getTransform().b) || 1;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.filter = `blur(${n.backdrop * scale}px)`;
    ctx.globalCompositeOperation = 'source-over';
    ctx.drawImage(ctx.canvas, 0, 0);
    ctx.restore();
  }
  for (const sh of shadowsOf(n).filter((x) => !x.inner)) {
    ctx.save();
    ctx.shadowColor = 'transparent';
    ctx.filter = sh.blur ? `blur(${sh.blur / 2}px)` : 'none';
    ctx.translate(sh.x, sh.y);
    ctx.fillStyle = resolveColor(sh.color, doc.styles);
    shape(ctx, n, -sh.spread);
    ctx.fill();
    ctx.restore();
  }
}

/** A box's inner shadows: inside its shape, cast by an edge moved and pulled in by the spread. */
function innerShadows(ctx: CanvasRenderingContext2D, n: DesignNode, doc: DesignDoc) {
  for (const sh of shadowsOf(n).filter((x) => x.inner)) {
    ctx.save();
    shape(ctx, n);
    ctx.clip();
    ctx.shadowColor = 'transparent';
    ctx.filter = sh.blur ? `blur(${sh.blur / 2}px)` : 'none';
    ctx.fillStyle = resolveColor(sh.color, doc.styles);
    const pad = sh.blur + Math.abs(sh.x) + Math.abs(sh.y) + Math.abs(sh.spread) + 10;
    ctx.beginPath();
    ctx.rect(n.x - pad, n.y - pad, n.w + pad * 2, n.h + pad * 2);
    const hole = { ...n, x: n.x + sh.x, y: n.y + sh.y };
    const inset = sh.spread, x = hole.x + inset, y = hole.y + inset, w = Math.max(0, n.w - inset * 2), h = Math.max(0, n.h - inset * 2);
    if (n.type === 'ellipse') { ctx.moveTo(x + w, y + h / 2); ctx.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2); }
    else ctx.roundRect(x, y, w, h, insetRadii(n, inset));
    ctx.fill('evenodd');
    ctx.restore();
  }
}

/**
 * A boolean group as one shape, drawn apart and then onto the frame: the back-most layer, then each other one added,
 * taken away, kept where they overlap, or flipped (exclude), in the back-most layer's fill and effects.
 */
function drawBool(ctx: CanvasRenderingContext2D, doc: DesignDoc, nodes: readonly DesignNode[], op: BoolOp) {
  const base = nodes[0];
  if (!base) return;
  const off = document.createElement('canvas');
  off.width = ctx.canvas.width;
  off.height = ctx.canvas.height;
  const o = off.getContext('2d')!;
  o.setTransform(ctx.getTransform());
  o.fillStyle = base.gradient ? gradientFill(o, base.gradient, boundsOf(nodes), doc) : resolveColor(base.fill, doc.styles);
  const paths = nodes.map((n) => new Path2D(segsD(placedSegs(n))));
  if (op === 'exclude') {
    const all = new Path2D();
    for (const p of paths) all.addPath(p);
    o.fill(all, 'evenodd');
  } else {
    o.fill(paths[0]!);
    o.globalCompositeOperation = op === 'union' ? 'source-over' : op === 'subtract' ? 'destination-out' : 'destination-in';
    for (const p of paths.slice(1)) o.fill(p);
  }
  const scale = ctx.getTransform().a;
  o.setTransform(1, 0, 0, 1, 0, 0);
  o.globalCompositeOperation = 'source-over';
  if (base.strokeWidth > 0 && base.stroke !== 'transparent') o.drawImage(ringOf(off, base.strokeWidth * scale, resolveColor(base.stroke, doc.styles)), 0, 0);
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha *= base.opacity;
  if (base.shadow) {
    ctx.shadowColor = resolveColor(base.shadow.color, doc.styles);
    ctx.shadowBlur = base.shadow.blur * scale;
    ctx.shadowOffsetX = base.shadow.x * scale;
    ctx.shadowOffsetY = base.shadow.y * scale;
  }
  if (base.blur) ctx.filter = `blur(${base.blur * scale}px)`;
  ctx.drawImage(off, 0, 0);
  ctx.restore();
}

/**
 * The edge of what is drawn on a canvas, `r` pixels in from it, in one colour: the drawing worn away (kept only where
 * it is still there `r` away in every direction) and taken from itself.
 */
function ringOf(src: HTMLCanvasElement, r: number, colour: string): HTMLCanvasElement {
  const make = () => { const c = document.createElement('canvas'); c.width = src.width; c.height = src.height; return c; };
  const inner = make(), ic = inner.getContext('2d')!;
  ic.drawImage(src, 0, 0);
  ic.globalCompositeOperation = 'destination-in';
  for (const k of [1, 0.5]) for (let i = 0; i < 24; i++) { const a = (i / 24) * Math.PI * 2; ic.drawImage(src, Math.cos(a) * r * k, Math.sin(a) * r * k); }
  const ring = make(), rc = ring.getContext('2d')!;
  rc.drawImage(src, 0, 0);
  rc.globalCompositeOperation = 'destination-out';
  rc.drawImage(inner, 0, 0);
  rc.globalCompositeOperation = 'source-in';
  rc.fillStyle = colour;
  rc.fillRect(0, 0, ring.width, ring.height);
  return ring;
}

/** Draws layers in order; a copy of a component draws the component's layers in its box, with its own text and colours. */
function drawLayers(ctx: CanvasRenderingContext2D, doc: DesignDoc, layers: readonly DesignNode[], font: string, depth: number, pictures: Pictures, groups: readonly DesignGroup[] = []) {
  const drawn = new Set<string>();
  const here = { groups: groups as DesignGroup[], children: layers as DesignNode[] };
  /** Clips to the masks a layer is under. */
  const mask = (n: DesignNode) => { for (const m of masksOf(here, n)) ctx.clip(new Path2D(segsD(placedSegs(m)))); };
  for (const n of layers) {
    if (n.hidden || isMask(here, n)) continue;
    const bool = n.group && outlined(n.type) ? groups.find((g) => g.id === n.group && g.op) : undefined;
    if (bool) {
      if (!drawn.has(bool.id)) { drawn.add(bool.id); ctx.save(); mask(n); drawBool(ctx, doc, layers.filter((c) => c.group === bool.id && !c.hidden && outlined(c.type)), bool.op!); ctx.restore(); }
      continue;
    }
    ctx.save();
    mask(n);
    ctx.globalAlpha *= n.opacity;
    effects(ctx, n, doc);
    if (n.type === 'instance') {
      const main = componentOf(doc, n);
      if (main && depth < 4) {
        ctx.translate(n.x, n.y);
        ctx.scale(n.w / (main.w || 1), n.h / (main.h || 1));
        shape(ctx, { x: 0, y: 0, w: main.w, h: main.h, radius: main.radius });
        ctx.clip();
        if (main.fill !== 'transparent') { ctx.fillStyle = resolveColor(main.fill, doc.styles); ctx.fill(); }
        drawLayers(ctx, doc, main.children.map((c) => withOverride(c, n)), font, depth + 1, pictures, main.groups);
      }
      ctx.restore();
      continue;
    }
    if (n.type === 'line') { drawLine(ctx, n, doc); ctx.restore(); continue; }
    if (n.type === 'path') {
      ctx.translate(n.x, n.y);
      const p = new Path2D(segsD(shapeSegs(n)));
      if (n.gradient || n.fill !== 'transparent') {
        ctx.fillStyle = n.gradient ? gradientFill(ctx, n.gradient, { x: 0, y: 0, w: n.w, h: n.h }, doc) : resolveColor(n.fill, doc.styles);
        ctx.fill(p);
        ctx.shadowColor = 'transparent';
      }
      for (const f of n.fills ?? []) { ctx.fillStyle = 'gradient' in f ? gradientFill(ctx, f.gradient, { x: 0, y: 0, w: n.w, h: n.h }, doc) : resolveColor(f.color, doc.styles); ctx.fill(p); ctx.shadowColor = 'transparent'; }
      if (n.strokeWidth > 0 && n.stroke !== 'transparent') {
        ctx.strokeStyle = resolveColor(n.stroke, doc.styles);
        ctx.lineWidth = n.strokeWidth;
        ctx.lineJoin = 'round';
        ctx.lineCap = 'round';
        ctx.stroke(p);
      }
      ctx.restore();
      continue;
    }
    if (BOXED.has(n.type)) underBox(ctx, n, doc);
    if (n.gradient && n.type !== 'text') { ctx.fillStyle = gradientFill(ctx, n.gradient, n, doc); shape(ctx, n); ctx.fill(); }
    else if (n.fill !== 'transparent') { ctx.fillStyle = resolveColor(n.fill, doc.styles); shape(ctx, n); ctx.fill(); }
    // The shadow is cast once, by the fill (or, with none, by what is drawn next).
    if (n.fill !== 'transparent' || n.gradient) ctx.shadowColor = 'transparent';
    for (const f of n.fills ?? []) { ctx.fillStyle = 'gradient' in f ? gradientFill(ctx, f.gradient, n, doc) : resolveColor(f.color, doc.styles); shape(ctx, n); ctx.fill(); ctx.shadowColor = 'transparent'; }
    if (n.type === 'image') {
      const pic = n.src ? pictures.get(n.src) : undefined;
      if (pic) {
        ctx.save();
        shape(ctx, n);
        ctx.clip();
        const natural = { w: pic.naturalWidth, h: pic.naturalHeight };
        if (n.fit === 'stretch') ctx.drawImage(pic, n.x, n.y, n.w, n.h);
        else if (n.fit === 'contain') { const b = containBox(natural, n); ctx.drawImage(pic, n.x + b.x, n.y + b.y, b.w, b.h); }
        else { const c = coverCrop(natural, n); ctx.drawImage(pic, c.sx, c.sy, c.sw, c.sh, n.x, n.y, n.w, n.h); }
        ctx.restore();
      }
      border(ctx, n, doc);
    } else if (n.type === 'text') {
      const t = typeOf(n, doc);
      // A family the computer has is drawn in it; the page's own font stands in for the rest.
      ctx.font = `${t.weight} ${t.size}px ${t.font === DEFAULT_FONT ? font : `${fontStack(t.font)}, ${font}`}`;
      if (t.letter) ctx.letterSpacing = `${t.letter}px`;
      ctx.fillStyle = resolveColor(n.color, doc.styles);
      ctx.textBaseline = 'middle';
      ctx.textAlign = n.align;
      const lineHeight = t.size * t.lineHeight;
      const x = n.align === 'center' ? n.x + n.w / 2 : n.align === 'right' ? n.x + n.w : n.x;
      shape(ctx, { ...n, radius: 0 });
      ctx.clip();
      const text = n.case === 'upper' ? n.text.toUpperCase() : n.case === 'lower' ? n.text.toLowerCase() : n.text;
      const lines = wrapText(text, n.w, (s) => ctx.measureText(s).width);
      if (n.runs?.length) {
        // Parts set apart: each piece drawn in its own look, one after another along the line.
        const all = pieces(text, n.runs), base = ctx.font, baseFill = ctx.fillStyle;
        const fontOf = (p: Piece) => (p.weight || p.italic ? `${p.italic ? 'italic ' : ''}${p.weight ?? t.weight} ${base.replace(/^\S+\s/, '')}` : base);
        ctx.textAlign = 'left';
        placeLines(text, lines).forEach((line, i) => {
          const y = n.y + lineHeight * i + lineHeight / 2;
          const parts = linePieces(all, line);
          const widths = parts.map((p) => { ctx.font = fontOf(p); return ctx.measureText(p.text).width; });
          const total = widths.reduce((a, b) => a + b, 0);
          let at = n.align === 'center' ? n.x + (n.w - total) / 2 : n.align === 'right' ? n.x + n.w - total : n.x;
          parts.forEach((p, k) => {
            ctx.font = fontOf(p);
            ctx.fillStyle = p.color ? resolveColor(p.color, doc.styles) : baseFill;
            ctx.fillText(p.text, at, y);
            const deco = p.decoration ?? n.decoration;
            if (deco) ctx.fillRect(at, deco === 'underline' ? y + t.size * 0.42 : y + t.size * 0.05, widths[k]!, Math.max(1, t.size / 14));
            at += widths[k]!;
          });
        });
        ctx.restore();
        continue;
      }
      lines.forEach((line, i) => {
        const y = n.y + lineHeight * i + lineHeight / 2;
        ctx.fillText(line, x, y);
        if (n.decoration) {
          // Underline under the letters, strike through their middle, as wide as the line is drawn.
          const w = ctx.measureText(line).width, from = n.align === 'center' ? x - w / 2 : n.align === 'right' ? x - w : x;
          const at = n.decoration === 'underline' ? y + t.size * 0.42 : y + t.size * 0.05;
          ctx.fillRect(from, at, w, Math.max(1, t.size / 14));
        }
      });
    } else border(ctx, n, doc);
    if (BOXED.has(n.type)) innerShadows(ctx, n, doc);
    ctx.restore();
  }
}

/** A line corner to corner across its box, dashed if asked, with filled arrowheads at the ends it has them. */
function drawLine(ctx: CanvasRenderingContext2D, n: DesignNode, doc: DesignDoc) {
  if (n.strokeWidth <= 0 || n.stroke === 'transparent') return;
  const e = lineEnds(n);
  const x1 = n.x + e.x1, y1 = n.y + e.y1, x2 = n.x + e.x2, y2 = n.y + e.y2;
  const colour = resolveColor(n.stroke, doc.styles);
  const ends = n.ends ?? 'none';
  ctx.strokeStyle = colour;
  ctx.fillStyle = colour;
  ctx.lineWidth = n.strokeWidth;
  ctx.lineCap = ends === 'none' ? 'round' : 'butt';
  if (n.dash) ctx.setLineDash([n.strokeWidth * 3, n.strokeWidth * 2]);
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
  ctx.setLineDash([]);
  // The same head as on the canvas: four stroke widths long, pointing along the line.
  const head = (tx: number, ty: number, fx: number, fy: number) => {
    const a = Math.atan2(ty - fy, tx - fx), len = n.strokeWidth * 4, half = len * 0.45;
    ctx.beginPath();
    ctx.moveTo(tx + Math.cos(a) * len * 0.2, ty + Math.sin(a) * len * 0.2);
    ctx.lineTo(tx - Math.cos(a) * len * 0.8 - Math.sin(a) * half, ty - Math.sin(a) * len * 0.8 + Math.cos(a) * half);
    ctx.lineTo(tx - Math.cos(a) * len * 0.8 + Math.sin(a) * half, ty - Math.sin(a) * len * 0.8 - Math.cos(a) * half);
    ctx.closePath();
    ctx.fill();
  };
  if (ends !== 'none') head(x2, y2, x1, y1);
  if (ends === 'both') head(x1, y1, x2, y2);
}

/** Draws one frame, at `scale` times its size, as it shows on the canvas: its fill, its layers in order, and borders. */
export function drawFrame(doc: DesignDoc, frame: DesignFrame, scale: number, font: string, pictures: Pictures = new Map()): HTMLCanvasElement {
  doc = inMode(doc, frame.mode);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(frame.w * scale));
  canvas.height = Math.max(1, Math.round(frame.h * scale));
  const ctx = canvas.getContext('2d')!;
  ctx.scale(scale, scale);
  const box = { x: 0, y: 0, w: frame.w, h: frame.h, radius: frame.radius };
  shape(ctx, box);
  ctx.clip();
  if (frame.gradient) { ctx.fillStyle = gradientFill(ctx, frame.gradient, box, doc); ctx.fill(); }
  else if (frame.fill !== 'transparent') { ctx.fillStyle = resolveColor(frame.fill, doc.styles); ctx.fill(); }
  drawLayers(ctx, doc, frame.children, font, 0, pictures, frame.groups);
  border(ctx, { ...box, stroke: frame.stroke, strokeWidth: frame.strokeWidth }, doc);
  return canvas;
}

/** The picture kinds a frame or layer exports as. JPEG has no see-through parts, so it goes on white. */
export type ImageFormat = 'png' | 'jpeg' | 'webp';
export const IMAGE_FORMATS: readonly { id: ImageFormat; label: string; ext: string }[] = [
  { id: 'png', label: 'PNG', ext: 'png' }, { id: 'jpeg', label: 'JPG', ext: 'jpg' }, { id: 'webp', label: 'WebP', ext: 'webp' },
];
/** The frame as a picture (base64, without the data: prefix): PNG unless asked otherwise, JPEG and WebP at 92%. */
export function frameImage(doc: DesignDoc, frame: DesignFrame, scale: number, font: string, pictures: Pictures = new Map(), format: ImageFormat = 'png'): string {
  let canvas = drawFrame(doc, frame, scale, font, pictures);
  if (format === 'jpeg') {
    const flat = document.createElement('canvas');
    flat.width = canvas.width;
    flat.height = canvas.height;
    const ctx = flat.getContext('2d')!;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, flat.width, flat.height);
    ctx.drawImage(canvas, 0, 0);
    canvas = flat;
  }
  return canvas.toDataURL(`image/${format}`, format === 'png' ? undefined : 0.92).replace(/^data:image\/[a-z]+;base64,/, '');
}
/** The frame as a PNG (base64, without the data: prefix). */
export const framePng = (doc: DesignDoc, frame: DesignFrame, scale: number, font: string, pictures: Pictures = new Map()): string => frameImage(doc, frame, scale, font, pictures);

/**
 * Saves a frame as a PNG into Photo's "Design exports" album (made the first time), and says where it went. The
 * picture is drawn here, so nothing new is needed from the core: Photo already keeps pictures.
 */
/** Loads the pictures a design shows (as `data:` addresses), so a frame can be drawn with them. */
export async function loadPictures(urls: Readonly<Record<string, string>>): Promise<Pictures> {
  const out = new Map<string, HTMLImageElement>();
  await Promise.all(Object.entries(urls).map(([src, url]) => new Promise<void>((done) => {
    const img = new Image();
    img.onload = () => { out.set(src, img); done(); };
    img.onerror = () => done();
    img.src = url;
  })));
  return out;
}

export async function exportFrame(doc: DesignDoc, frame: DesignFrame, scale = 2, pictures: Pictures = new Map(), format: ImageFormat = 'png'): Promise<{ path: string } | { error: string }> {
  const photos = window.mobius.photos;
  if (!photos) return { error: 'Exporting needs Photo, which this window does not have.' };
  const font = getComputedStyle(document.body).fontFamily || 'system-ui, sans-serif';
  const data = frameImage(doc, frame, scale, font, pictures, format);
  const ext = IMAGE_FORMATS.find((f) => f.id === format)?.ext ?? 'png';
  const albums = await photos.albums();
  if (isNotesFailure(albums) || !Array.isArray(albums)) return { error: (isNotesFailure(albums) && albums.message) || 'Photo could not be reached, so the picture was not saved.' };
  if (!albums.some((a) => a.name === EXPORT_ALBUM)) {
    const made = await photos.createAlbum(EXPORT_ALBUM);
    if (isNotesFailure(made)) return { error: made.message || `The ${EXPORT_ALBUM} album could not be made.` };
  }
  const saved = await photos.add(EXPORT_ALBUM, `${frame.name.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'Frame'}${scale === 1 ? '' : ` @${scale}x`}.${ext}`, data);
  if (isNotesFailure(saved) || !saved?.path) return { error: (isNotesFailure(saved) && saved.message) || 'The picture could not be saved.' };
  return { path: saved.path };
}

/** Bytes as base64, in pieces so a big file does not overflow the call stack. */
export function toBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/** A file name from a frame's or page's name. */
const fileName = (name: string, fallback: string) => name.replace(/[\\/:*?"<>|]+/g, ' ').trim() || fallback;

/** Keeps a file in the design's files folder (beside it, where its pictures are), and says what it was named. */
async function keepBeside(designPath: string, name: string, bytes: Uint8Array): Promise<{ path: string } | { error: string }> {
  const attach = window.mobius.designs?.attach;
  if (!attach) return { error: 'Exporting needs the Mobius app.' };
  const saved = await attach(designPath, name, toBase64(bytes)).catch(() => null);
  if (!saved || isNotesFailure(saved)) return { error: (saved && isNotesFailure(saved) && saved.message) || 'The file could not be saved.' };
  return { path: decodeURIComponent(saved.ref) };
}

/** How wide a run of text is in a CSS font, as the canvas measures it. */
export function measurer(): (text: string, font: string) => number {
  const ctx = document.createElement('canvas').getContext('2d')!;
  return (text, font) => { ctx.font = font; return ctx.measureText(text).width; };
}

/** Saves a frame as an SVG beside the design. */
export async function exportSvg(doc: DesignDoc, frame: DesignFrame, designPath: string, pictures: Readonly<Record<string, string>>): Promise<{ path: string } | { error: string }> {
  const { frameSvg } = await import('./design-svg');
  return keepBeside(designPath, `${fileName(frame.name, 'Frame')}.svg`, new TextEncoder().encode(frameSvg(doc, frame, pictures, measurer())));
}

/** Saves frames as a PDF beside the design, a page each, drawn at twice their size. */
export async function exportPdf(doc: DesignDoc, frames: readonly DesignFrame[], name: string, designPath: string, pictures: Pictures = new Map()): Promise<{ path: string } | { error: string }> {
  if (frames.length === 0) return { error: 'There are no frames to export.' };
  const { makePdf, rgbOf } = await import('./design-pdf');
  const font = getComputedStyle(document.body).fontFamily || 'system-ui, sans-serif';
  const pages = frames.map((f) => {
    const canvas = drawFrame(doc, f, 2, font, pictures);
    const data = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data;
    return { width: f.w * 0.75, height: f.h * 0.75, rgb: rgbOf(data), pixelsWide: canvas.width, pixelsHigh: canvas.height };
  });
  return keepBeside(designPath, `${fileName(name, 'Design')}.pdf`, await makePdf(pages, name));
}

/** A design's styles saved beside it as tokens for code: `<design> tokens.css` and `<design> tokens.json`. */
export async function exportTokens(doc: DesignDoc, designPath: string, name: string): Promise<{ path: string } | { error: string }> {
  const { tokensCss, tokensJson } = await import('./design-tokens');
  const css = await keepBeside(designPath, `${fileName(name, 'Design')} tokens.css`, new TextEncoder().encode(tokensCss(doc)));
  if ('error' in css) return css;
  return keepBeside(designPath, `${fileName(name, 'Design')} tokens.json`, new TextEncoder().encode(tokensJson(doc)));
}

/** One layer exported alone as a picture into Photo, at its own size times `scale`, on nothing (its frame is not drawn). */
export function exportLayer(doc: DesignDoc, frame: DesignFrame, id: string, scale = 2, pictures: Pictures = new Map(), format: ImageFormat = 'png'): Promise<{ path: string } | { error: string }> {
  const n = frame.children.find((c) => c.id === id);
  if (!n) return Promise.resolve({ error: 'That layer is not there.' });
  const alone: DesignFrame = { id: `${frame.id}-export`, name: n.name || 'Layer', x: 0, y: 0, w: Math.max(1, n.w), h: Math.max(1, n.h), fill: 'transparent', radius: 0, stroke: 'transparent', strokeWidth: 0, ...(frame.mode ? { mode: frame.mode } : {}), children: [{ ...n, x: 0, y: 0, group: undefined }] };
  delete alone.children[0]!.group;
  return exportFrame(doc, alone, scale, pictures, format);
}
