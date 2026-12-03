import { describe, expect, it } from 'vitest';
import { initializeCanvas, writePsdUint8Array, type Psd } from 'ag-psd';
import { blendOf, pictureOf, readPsdFile } from './paint-psd';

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
    expect(blendOf(undefined)).toBe('source-over');
  });

  it('reads a written PSD: layers top first, groups flattened, opacity, clipping, masks', async () => {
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
    expect(red!.opacity).toBeCloseTo(0.4, 1);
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
