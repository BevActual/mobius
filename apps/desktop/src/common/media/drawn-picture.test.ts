import { describe, expect, it } from 'vitest';
import { drawnSize, picturesForOffice } from './drawn-picture';

describe('pictures drawn for Office', () => {
  it('draws a drawing large and leaves a small photo its size', () => {
    expect(drawnSize(24, 12, true)).toEqual({ w: 3000, h: 1500 });
    expect(drawnSize(800, 600, false)).toEqual({ w: 800, h: 600 });
    expect(drawnSize(6000, 4000, false)).toEqual({ w: 3000, h: 2000 });
  });

  it('leaves the pictures Office reads, and links that give nothing, alone', async () => {
    const urls: Record<string, string> = { a: 'data:image/png;base64,AA', b: 'data:image/jpeg;base64,AA', c: 'data:image/gif;base64,AA', d: 'data:application/octet-stream;base64,AA' };
    expect(await picturesForOffice(['a', 'b', 'c', 'd', 'gone'], async (r) => urls[r] ?? null)).toEqual({});
  });
});
