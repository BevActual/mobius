/**
 * Canvas's PSD import and export (docs/design/paint.md, round 6 and after): a Photoshop file opened as a picture with
 * its layers, and a picture saved as one. Names, opacity, hidden layers, blend modes, masks, clipping, groups and the
 * drop shadow and outline styles go both ways. Canvas's groups are one level deep, so a group inside a group comes in
 * as part of the outer one (its visibility and opacity carried down into its layers). Text, adjustment and
 * smart-object layers come in as the pixels Photoshop saved for them; Canvas's adjustment layers are left out of a PSD
 * (their look is in its flattened picture). Reading and writing are done by ag-psd (MIT), loaded only when used.
 */

import type { Color, Layer, LayerEffectsInfo, Psd } from 'ag-psd';
import { BLENDS, MAX_LAYERS, MAX_SIDE } from './paint-doc';
import type { PaintGroup } from './paint-groups';
import type { LayerStyle } from './paint-style';

/** RGBA pixels, 8 bits a channel. */
export interface Pixels { data: Uint8ClampedArray; width: number; height: number }

/** One layer as Paint will make it, top-first in `PsdPicture.layers`. */
export interface PsdLayer {
  name: string; left: number; top: number; pixels: Pixels | null;
  opacity: number; visible: boolean; blend: GlobalCompositeOperation; clip: boolean;
  /** How much shows, in the mask's alpha; `fill` is how much shows outside the mask's box (0 or 255). */
  mask: { left: number; top: number; pixels: Pixels; fill: number } | null;
  maskOff: boolean;
  /** The group it is in (one level, as Canvas has them), or null. */
  group: PsdGroup | null;
  style: LayerStyle | null;
}

/** A group as read: `key` is the same object for every layer of one group. */
export interface PsdGroup { key: number; name: string; visible: boolean; opacity: number; closed: boolean }

export interface PsdPicture { width: number; height: number; layers: PsdLayer[] }

/** Photoshop's blend mode as the canvas's, or Normal where the canvas has no match. */
export function blendOf(mode: string | undefined): GlobalCompositeOperation {
  if (mode === 'linear dodge') return 'lighter';
  const op = (mode ?? 'normal').replace(/ /g, '-');
  return BLENDS.find((b) => b.value === op)?.value ?? 'source-over';
}

/** The canvas's blend as Photoshop names it (Add is Photoshop's Linear Dodge). */
export function psdBlendOf(op: GlobalCompositeOperation): NonNullable<Layer['blendMode']> {
  if (op === 'source-over') return 'normal';
  if (op === 'lighter') return 'linear dodge';
  return op.replace(/-/g, ' ') as NonNullable<Layer['blendMode']>;
}

const hex2 = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
const clampTo = (v: number, hi: number) => Math.max(0, Math.min(hi, Math.round(v)));

/** A drop shadow and a colour outline, as Canvas draws them, from a layer's Photoshop effects; null when neither. */
export function styleOf(fx: LayerEffectsInfo | undefined): LayerStyle | null {
  if (!fx || fx.disabled) return null;
  const shadow = fx.dropShadow?.find((x) => x.enabled !== false);
  const stroke = fx.stroke?.find((x) => x.enabled !== false && (x.fillType ?? 'color') === 'color');
  const c = stroke?.color as (Color & { r?: number; g?: number; b?: number }) | undefined;
  const out: LayerStyle = {};
  if (shadow) out.shadow = { distance: clampTo(shadow.distance?.value ?? 12, 200), blur: clampTo(shadow.size?.value ?? 16, 200), opacity: clampTo((shadow.opacity ?? 0.75) * 100, 100) };
  if (stroke) out.stroke = { size: Math.max(1, clampTo(stroke.size?.value ?? 3, 100)), color: c && typeof c.r === 'number' ? `#${hex2(c.r)}${hex2(c.g ?? 0)}${hex2(c.b ?? 0)}` : '#000000' };
  return out.shadow || out.stroke ? out : null;
}

/** Canvas's style as Photoshop effects: the shadow down and to the right (light from the top left), the outline outside. */
export function effectsOf(style: LayerStyle | null | undefined): LayerEffectsInfo | undefined {
  if (!style || (!style.shadow && !style.stroke)) return undefined;
  const fx: LayerEffectsInfo = { scale: 1 };
  if (style.shadow) {
    fx.dropShadow = [{ enabled: true, present: true, showInDialog: true, color: { r: 0, g: 0, b: 0 }, blendMode: 'multiply', opacity: style.shadow.opacity / 100, angle: 135, useGlobalLight: false,
      distance: { units: 'Pixels', value: style.shadow.distance }, size: { units: 'Pixels', value: style.shadow.blur }, choke: { units: 'Pixels', value: 0 } }];
  }
  if (style.stroke) {
    const n = parseInt(style.stroke.color.slice(1), 16);
    fx.stroke = [{ enabled: true, present: true, showInDialog: true, position: 'outside', fillType: 'color', blendMode: 'normal', opacity: 1,
      size: { units: 'Pixels', value: style.stroke.size }, color: { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 } }];
  }
  return fx;
}

/** `d` as 8-bit RGBA (16-bit and 32-bit files are scaled down). */
function eight(d: { data: ArrayLike<number>; width: number; height: number }): Pixels {
  if (d.data instanceof Uint8ClampedArray) return { data: d.data, width: d.width, height: d.height };
  const scale = d.data instanceof Uint16Array ? 1 / 257 : d.data instanceof Float32Array ? 255 : 1;
  const out = new Uint8ClampedArray(d.data.length);
  for (let i = 0; i < out.length; i++) out[i] = d.data[i]! * scale;
  return { data: out, width: d.width, height: d.height };
}

/** A grey mask (white shows) as alpha. */
function maskAlpha(p: Pixels): Pixels {
  const data = new Uint8ClampedArray(p.data.length);
  for (let i = 0; i < data.length; i += 4) { data[i] = data[i + 1] = data[i + 2] = 255; data[i + 3] = p.data[i]!; }
  return { data, width: p.width, height: p.height };
}

/** The layers of a PSD read by ag-psd (with `useImageData`), top-first; groups in groups taken into the outer one. */
export function pictureOf(psd: Psd): PsdPicture {
  const { width, height } = psd;
  if (!(width >= 1 && height >= 1)) throw new Error('That PSD has no picture in it.');
  if (width > MAX_SIDE || height > MAX_SIDE) throw new Error(`That PSD is ${width} × ${height}; Paint opens pictures up to ${MAX_SIDE} on a side.`);
  const out: PsdLayer[] = [];
  let groups = 0;
  const walk = (layers: Layer[], visible: boolean, opacity: number, group: PsdGroup | null) => {
    // ag-psd lists the bottom layer first.
    for (const l of layers) {
      const shown = visible && !l.hidden;
      const op = opacity * (l.opacity ?? 1);
      if (l.children) {
        // A group at the top keeps its own visibility and opacity; one inside it passes them down to its layers.
        if (group) walk(l.children, shown, op, group);
        else walk(l.children, true, 1, { key: (groups += 1), name: (l.name ?? '').trim() || `Group ${groups}`, visible: !l.hidden, opacity: Math.max(0, Math.min(1, l.opacity ?? 1)), closed: !l.opened });
        continue;
      }
      const m = l.mask;
      out.push({
        name: (l.name ?? '').trim() || `Layer ${out.length + 1}`,
        left: l.left ?? 0, top: l.top ?? 0,
        pixels: l.imageData && l.imageData.width > 0 && l.imageData.height > 0 ? eight(l.imageData) : null,
        opacity: Math.max(0, Math.min(1, op)), visible: shown, blend: blendOf(l.blendMode), clip: !!l.clipping,
        mask: m?.imageData && m.imageData.width > 0 && m.imageData.height > 0
          ? { left: m.left ?? 0, top: m.top ?? 0, pixels: maskAlpha(eight(m.imageData)), fill: m.defaultColor ?? 0 } : null,
        maskOff: !!m?.disabled,
        group, style: styleOf(l.effects),
      });
    }
  };
  walk(psd.children ?? [], true, 1, null);
  // A flat PSD (one image, no layers) comes in as its picture.
  if (out.length === 0 && psd.imageData) {
    out.push({ name: 'Background', left: 0, top: 0, pixels: eight(psd.imageData), opacity: 1, visible: true, blend: 'source-over', clip: false, mask: null, maskOff: false, group: null, style: null });
  }
  if (out.length === 0) throw new Error('That PSD has no layers Paint can read.');
  if (out.length > MAX_LAYERS) throw new Error(`That PSD has ${out.length} layers; Paint holds up to ${MAX_LAYERS}.`);
  // A clipped layer with nothing under it in Paint clips to nothing, so the bottom one lets go.
  out[0]!.clip = false;
  return { width, height, layers: out.reverse() };
}

/** Reads the bytes of a .psd file. */
export async function readPsdFile(bytes: ArrayBuffer): Promise<PsdPicture> {
  const { readPsd } = await import('ag-psd');
  let psd: Psd;
  try {
    psd = readPsd(bytes, { useImageData: true, skipThumbnail: true, skipLinkedFilesData: true });
  } catch (e) {
    throw new Error(`That PSD could not be read (${(e as Error).message}).`);
  }
  return pictureOf(psd);
}

const canvasOf = (w: number, h: number) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };

/** The picture's layers as canvases the picture's size, ready for Paint. */
export function canvasLayers(pic: PsdPicture): { name: string; canvas: HTMLCanvasElement; opacity: number; visible: boolean; locked: boolean; blend: GlobalCompositeOperation; clip?: boolean; mask?: HTMLCanvasElement | null; maskOff?: boolean; group?: PaintGroup; style?: LayerStyle }[] {
  // One PaintGroup for all the layers of a group, as Canvas shares it.
  const made = new Map<number, PaintGroup>();
  const groupOf = (g: PsdGroup): PaintGroup => {
    let got = made.get(g.key);
    if (!got) { got = { id: `psd-group-${g.key}`, name: g.name, visible: g.visible, opacity: g.opacity, ...(g.closed ? { closed: true } : {}) }; made.set(g.key, got); }
    return got;
  };
  const put = (into: HTMLCanvasElement, p: Pixels, x: number, y: number) => {
    const img = new ImageData(new Uint8ClampedArray(p.data), p.width, p.height);
    into.getContext('2d')!.putImageData(img, x, y);
  };
  return pic.layers.map((l) => {
    const canvas = canvasOf(pic.width, pic.height);
    if (l.pixels) put(canvas, l.pixels, l.left, l.top);
    let mask: HTMLCanvasElement | null = null;
    if (l.mask) {
      mask = canvasOf(pic.width, pic.height);
      const g = mask.getContext('2d')!;
      if (l.mask.fill > 0) { g.fillStyle = `rgba(255,255,255,${l.mask.fill / 255})`; g.fillRect(0, 0, pic.width, pic.height); g.clearRect(l.mask.left, l.mask.top, l.mask.pixels.width, l.mask.pixels.height); }
      put(mask, l.mask.pixels, l.mask.left, l.mask.top);
    }
    return { name: l.name, canvas, opacity: l.opacity, visible: l.visible, locked: false, blend: l.blend, ...(l.clip ? { clip: true } : {}), ...(mask ? { mask, maskOff: l.maskOff } : {}),
      ...(l.group ? { group: groupOf(l.group) } : {}), ...(l.style ? { style: l.style } : {}) };
  });
}

/** One layer to save in a PSD: its pixels and its mask (alpha: how much shows) are the picture's size. */
export interface ExportLayer {
  name: string; pixels: Pixels; opacity: number; visible: boolean; blend: GlobalCompositeOperation; clip: boolean;
  mask: Pixels | null; maskOff: boolean; style: LayerStyle | null; group: PaintGroup | null;
}

/** The box of `p` where alpha is above 0, as [left, top, right, bottom], or null when nothing is there. */
export function filledBox(p: Pixels): [number, number, number, number] | null {
  let l = p.width, t = p.height, r = -1, b = -1;
  for (let y = 0; y < p.height; y++) {
    const row = y * p.width * 4;
    for (let x = 0; x < p.width; x++) {
      if (p.data[row + x * 4 + 3]! === 0) continue;
      if (x < l) l = x;
      if (x > r) r = x;
      if (y < t) t = y;
      b = y;
    }
  }
  return r < 0 ? null : [l, t, r + 1, b + 1];
}

/** The part of `p` in `box`, as `grey` turns alpha into a grey mask Photoshop reads (white shows). */
function cut(p: Pixels, [l, t, r, b]: [number, number, number, number], grey = false): Pixels {
  const w = r - l, h = b - t;
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    const from = ((t + y) * p.width + l) * 4;
    if (!grey) { data.set(p.data.subarray(from, from + w * 4), y * w * 4); continue; }
    for (let x = 0; x < w; x++) { const a = p.data[from + x * 4 + 3]!; const i = (y * w + x) * 4; data[i] = data[i + 1] = data[i + 2] = a; data[i + 3] = 255; }
  }
  return { data, width: w, height: h };
}

/** A picture as a PSD for ag-psd: `layers` top first, each cut to what it has, groups kept, `flat` as its preview. */
export function psdOf(width: number, height: number, flat: Pixels, layers: readonly ExportLayer[]): Psd {
  const layerOf = (l: ExportLayer): Layer => {
    const box = filledBox(l.pixels);
    const out: Layer = { name: l.name, opacity: l.opacity, hidden: !l.visible, blendMode: psdBlendOf(l.blend), clipping: l.clip,
      ...(box ? { left: box[0], top: box[1], right: box[2], bottom: box[3], imageData: cut(l.pixels, box) as ImageData } : { left: 0, top: 0, right: 0, bottom: 0 }) };
    if (l.mask) {
      // Hidden outside the box of what the mask lets show.
      const mb = filledBox(l.mask);
      out.mask = mb ? { left: mb[0], top: mb[1], right: mb[2], bottom: mb[3], defaultColor: 0, disabled: l.maskOff, imageData: cut(l.mask, mb, true) as ImageData }
        : { left: 0, top: 0, right: 0, bottom: 0, defaultColor: 0, disabled: l.maskOff };
    }
    const fx = effectsOf(l.style);
    if (fx) out.effects = fx;
    return out;
  };
  // ag-psd wants the bottom first; a group's layers are next to each other, so they gather into one folder.
  const children: Layer[] = [];
  let folder: { id: string; layer: Layer } | null = null;
  for (const l of [...layers].reverse()) {
    if (!l.group) { folder = null; children.push(layerOf(l)); continue; }
    if (folder?.id !== l.group.id) {
      const g = l.group;
      folder = { id: g.id, layer: { name: g.name, opacity: g.opacity, hidden: !g.visible, opened: !g.closed, children: [] } };
      children.push(folder.layer);
    }
    folder.layer.children!.push(layerOf(l));
  }
  return { width, height, children, imageData: flat as ImageData };
}

/** The bytes of a .psd file of `psd`. */
export async function writePsdFile(psd: Psd): Promise<Uint8Array> {
  const { writePsdUint8Array } = await import('ag-psd');
  return writePsdUint8Array(psd, { generateThumbnail: false, noBackground: true });
}
