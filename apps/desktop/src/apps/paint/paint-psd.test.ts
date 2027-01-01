import { describe, expect, it } from 'vitest';
import { initializeCanvas, writePsdUint8Array, type Psd } from 'ag-psd';
import { blendOf, effectsOf, filledBox, pictureOf, psdBlendOf, psdOf, readPsdFile, styleOf, writePsdFile, type ExportLayer } from './paint-psd';

// Node has no canvas: ag-psd makes its pixel buffers plainly.
initializeCanvas(() => { throw new Error('No canvas in tests.'); }, (width, height) => ({ data: new Uint8ClampedArray(width * height * 4), width, height }) as ImageData);

/** `w` × `h` of one colour. */
const solid = (w: number, h: number, rgba: number[]) => {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < data.length; i += 4) data.set(rgba, i);
  return { data, width: w, height: h };
};

const sample: Psd = {
  width: 40, height: 30,
  children: [
    { name: 'Paper', top: 0, left: 0, bottom: 30, right: 40, imageData: solid(40, 30, [255, 255, 255, 255]) },
    {
      name: 'Group', opacity: 0.5, children: [
        { name: 'Red', top: 5, left: 10, bottom: 15, right: 20, opacity: 0.8, blendMode: 'multiply', imageData: solid(10, 10, [255, 0, 0, 255]) },
        { name: 'Shade', top: 5, left: 10, bottom: 15, right: 20, clipping: true, imageData: solid(10, 10, [0, 0, 0, 128]) },
      ],
    },
    { name: 'Hidden', hidden: true, top: 0, left: 0, bottom: 2, right: 2, blendMode: 'linear burn', imageData: solid(2, 2, [0, 0, 255, 255]),
      mask: { top: 0, left: 0, bottom: 2, right: 2, defaultColor: 255, disabled: true, imageData: solid(2, 2, [64, 64, 64, 255]) } },
  ],
};

describe('PSD import', () => {
  it('maps Photoshop blend modes to the canvas, Normal where there is no match', () => {
    expect(blendOf('multiply')).toBe('multiply');
    expect(blendOf('color dodge')).toBe('color-dodge');
    expect(blendOf('soft light')).toBe('soft-light');
    expect(blendOf('normal')).toBe('source-over');
    expect(blendOf('linear burn')).toBe('source-over');
    expect(blendOf('linear dodge')).toBe('lighter');
    expect(psdBlendOf('lighter')).toBe('linear dodge');
    expect(psdBlendOf('color-dodge')).toBe('color dodge');
    expect(psdBlendOf('source-over')).toBe('normal');
    expect(blendOf(undefined)).toBe('source-over');
  });

  it('reads a written PSD: layers top first, its groups, opacity, clipping, masks', async () => {
    const bytes = writePsdUint8Array(sample, { generateThumbnail: false });
    const pic = await readPsdFile(bytes.slice().buffer);
    expect(pic.width).toBe(40);
    expect(pic.height).toBe(30);
    expect(pic.layers.map((l) => l.name)).toEqual(['Hidden', 'Shade', 'Red', 'Paper']);
    const [hidden, shade, red, paper] = pic.layers;
    expect(hidden!.visible).toBe(false);
    expect(hidden!.blend).toBe('source-over');
    expect(hidden!.mask?.fill).toBe(255);
    expect(hidden!.maskOff).toBe(true);
    expect(hidden!.mask!.pixels.data[3]).toBe(64);
    expect(shade!.clip).toBe(true);
    expect(red!.blend).toBe('multiply');
    // The group keeps its own opacity; its layers keep theirs.
    expect(red!.opacity).toBeCloseTo(0.8, 1);
    expect(red!.group).toMatchObject({ name: 'Group', visible: true });
    expect(red!.group!.opacity).toBeCloseTo(0.5, 1);
    expect(shade!.group).toBe(red!.group);
    expect(paper!.group).toBeNull();
    expect(red!.left).toBe(10);
    expect(red!.top).toBe(5);
    expect(Array.from(red!.pixels!.data.slice(0, 4))).toEqual([255, 0, 0, 255]);
    expect(paper!.clip).toBe(false);
    expect(paper!.visible).toBe(true);
  });

  it('opens a flat PSD as its picture, and refuses ones too big', () => {
    const flat = pictureOf({ width: 4, height: 4, imageData: solid(4, 4, [1, 2, 3, 255]) });
    expect(flat.layers).toHaveLength(1);
    expect(flat.layers[0]!.name).toBe('Background');
    expect(() => pictureOf({ width: 9000, height: 10, children: [] })).toThrow(/8192/);
    expect(() => pictureOf({ width: 10, height: 10, children: Array.from({ length: 101 }, () => ({ name: 'x' })) })).toThrow(/100/);
  });
});

describe('PSD export', () => {
  const blank = (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h });
  const dot = (w: number, h: number, x: number, y: number, size: number, rgba: number[]) => {
    const p = blank(w, h);
    for (let j = y; j < y + size; j++) for (let i = x; i < x + size; i++) p.data.set(rgba, (j * w + i) * 4);
    return p;
  };
  const layer = (name: string, pixels: ReturnType<typeof blank>, more: Partial<ExportLayer> = {}): ExportLayer =>
    ({ name, pixels, opacity: 1, visible: true, blend: 'source-over', clip: false, mask: null, maskOff: false, style: null, group: null, ...more });

  it('cuts a layer to what it has', () => {
    expect(filledBox(dot(20, 10, 3, 4, 2, [1, 2, 3, 255]))).toEqual([3, 4, 5, 6]);
    expect(filledBox(blank(5, 5))).toBeNull();
  });

  it('turns the shadow and outline into Photoshop effects and back', () => {
    const style = { shadow: { distance: 12, blur: 16, opacity: 45 }, stroke: { size: 6, color: '#ff8800' } };
    expect(styleOf(effectsOf(style))).toEqual(style);
    expect(effectsOf(null)).toBeUndefined();
    expect(styleOf({ dropShadow: [{ enabled: false }] })).toBeNull();
  });

  it('writes a picture that opens again with its layers, groups, masks, blends and styles', async () => {
    const group = { id: 'g1', name: 'Face', visible: false, opacity: 0.6, closed: true };
    const mask = dot(40, 30, 0, 0, 20, [255, 255, 255, 200]);
    const layers = [
      layer('Ink', dot(40, 30, 10, 10, 6, [0, 0, 0, 255]), { group, blend: 'multiply', style: { shadow: { distance: 8, blur: 4, opacity: 50 } } }),
      layer('Glow', dot(40, 30, 12, 12, 4, [255, 255, 0, 255]), { group, blend: 'lighter', clip: true, opacity: 0.5 }),
      layer('Paint', dot(40, 30, 0, 0, 30, [255, 0, 0, 255]), { mask, maskOff: true }),
      layer('Empty', blank(40, 30), { visible: false }),
    ];
    const bytes = await writePsdFile(psdOf(40, 30, dot(40, 30, 0, 0, 30, [9, 9, 9, 255]), layers));
    const pic = await readPsdFile(bytes.slice().buffer);
    expect(pic.layers.map((l) => l.name)).toEqual(['Ink', 'Glow', 'Paint', 'Empty']);
    const [ink, glow, paint, empty] = pic.layers;
    expect([ink!.left, ink!.top, ink!.pixels!.width]).toEqual([10, 10, 6]);
    expect(ink!.blend).toBe('multiply');
    expect(ink!.style).toEqual({ shadow: { distance: 8, blur: 4, opacity: 50 } });
    expect(ink!.group).toMatchObject({ name: 'Face', visible: false, closed: true });
    expect(ink!.group!.opacity).toBeCloseTo(0.6, 1);
    expect(glow!.group).toBe(ink!.group);
    expect([glow!.blend, glow!.clip]).toEqual(['lighter', true]);
    expect(glow!.opacity).toBeCloseTo(0.5, 1);
    expect(paint!.group).toBeNull();
    expect(paint!.maskOff).toBe(true);
    expect([paint!.mask!.left, paint!.mask!.top, paint!.mask!.pixels.width, paint!.mask!.fill]).toEqual([0, 0, 20, 0]);
    expect(paint!.mask!.pixels.data[3]).toBe(200);
    expect(empty!.visible).toBe(false);
    expect(empty!.pixels).toBeNull();
  });
});
