/**
 * Paint's PSD import (docs/design/paint.md, round 6): a Photoshop file opened as a picture with its layers. Names,
 * opacity, hidden layers, blend modes, masks and clipping come across; groups are flattened into their layers (their
 * visibility and opacity carried down). Text, adjustment and smart-object layers come in as the pixels Photoshop saved
 * for them. Reading is done by ag-psd (MIT), loaded only when a file is opened.
 */

import type { Layer, Psd } from 'ag-psd';
import { BLENDS, MAX_LAYERS, MAX_SIDE } from './paint-doc';

/** RGBA pixels, 8 bits a channel. */
export interface Pixels { data: Uint8ClampedArray; width: number; height: number }

/** One layer as Paint will make it, top-first in `PsdPicture.layers`. */
export interface PsdLayer {
  name: string; left: number; top: number; pixels: Pixels | null;
  opacity: number; visible: boolean; blend: GlobalCompositeOperation; clip: boolean;
  /** How much shows, in the mask's alpha; `fill` is how much shows outside the mask's box (0 or 255). */
  mask: { left: number; top: number; pixels: Pixels; fill: number } | null;
  maskOff: boolean;
}

export interface PsdPicture { width: number; height: number; layers: PsdLayer[] }

/** Photoshop's blend mode as the canvas's, or Normal where the canvas has no match. */
export function blendOf(mode: string | undefined): GlobalCompositeOperation {
  const op = (mode ?? 'normal').replace(/ /g, '-');
  return BLENDS.find((b) => b.value === op)?.value ?? 'source-over';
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

/** The layers of a PSD read by ag-psd (with `useImageData`), groups flattened, top-first. */
export function pictureOf(psd: Psd): PsdPicture {
  const { width, height } = psd;
  if (!(width >= 1 && height >= 1)) throw new Error('That PSD has no picture in it.');
  if (width > MAX_SIDE || height > MAX_SIDE) throw new Error(`That PSD is ${width} × ${height}; Paint opens pictures up to ${MAX_SIDE} on a side.`);
  const out: PsdLayer[] = [];
  const walk = (layers: Layer[], visible: boolean, opacity: number) => {
    // ag-psd lists the bottom layer first.
    for (const l of layers) {
      const shown = visible && !l.hidden;
      const op = opacity * (l.opacity ?? 1);
      if (l.children) { walk(l.children, shown, op); continue; }
      const m = l.mask;
      out.push({
        name: (l.name ?? '').trim() || `Layer ${out.length + 1}`,
        left: l.left ?? 0, top: l.top ?? 0,
        pixels: l.imageData && l.imageData.width > 0 && l.imageData.height > 0 ? eight(l.imageData) : null,
        opacity: Math.max(0, Math.min(1, op)), visible: shown, blend: blendOf(l.blendMode), clip: !!l.clipping,
        mask: m?.imageData && m.imageData.width > 0 && m.imageData.height > 0
          ? { left: m.left ?? 0, top: m.top ?? 0, pixels: maskAlpha(eight(m.imageData)), fill: m.defaultColor ?? 0 } : null,
        maskOff: !!m?.disabled,
      });
    }
  };
  walk(psd.children ?? [], true, 1);
  // A flat PSD (one image, no layers) comes in as its picture.
  if (out.length === 0 && psd.imageData) {
    out.push({ name: 'Background', left: 0, top: 0, pixels: eight(psd.imageData), opacity: 1, visible: true, blend: 'source-over', clip: false, mask: null, maskOff: false });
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
export function canvasLayers(pic: PsdPicture): { name: string; canvas: HTMLCanvasElement; opacity: number; visible: boolean; locked: boolean; blend: GlobalCompositeOperation; clip?: boolean; mask?: HTMLCanvasElement | null; maskOff?: boolean }[] {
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
    return { name: l.name, canvas, opacity: l.opacity, visible: l.visible, locked: false, blend: l.blend, ...(l.clip ? { clip: true } : {}), ...(mask ? { mask, maskOff: l.maskOff } : {}) };
  });
}
