import { describe, expect, it } from 'vitest';
import { MAX_COLUMNS, PRINT_DEFAULTS, pagesWords, printPages, readPrintSettings } from './photo-print';

describe('photo print', () => {
  it('reads back settings, putting odd values right', () => {
    expect(readPrintSettings(null)).toEqual(PRINT_DEFAULTS);
    expect(readPrintSettings({ paper: 'nope', layout: 'x', columns: 40, margin: 0.3, names: 'yes' })).toEqual({ ...PRINT_DEFAULTS, columns: MAX_COLUMNS });
    expect(readPrintSettings({ paper: 'a4', layout: 'sheet', fit: 'fill', columns: 3, margin: 0, names: true })).toEqual({ paper: 'a4', layout: 'sheet', fit: 'fill', columns: 3, margin: 0, names: true });
  });

  it('turns each page to its photo and fits the whole photo inside the margin', () => {
    const pages = printPages([{ w: 3000, h: 2000 }, { w: 2000, h: 3000 }], { ...PRINT_DEFAULTS, paper: 'letter', margin: 0.5 });
    expect(pages.map((p) => [p.w, p.h])).toEqual([[11, 8.5], [8.5, 11]]);
    const { at, crop } = pages[0]!.photos[0]!;
    expect(crop).toEqual({ x: 0, y: 0, w: 1, h: 1 });
    expect(at.w / at.h).toBeCloseTo(1.5, 9);
    // Wider than the room: it touches the side margins and sits in the middle up and down.
    expect(at.x).toBeCloseTo(0.5, 9);
    expect(at.w).toBeCloseTo(10, 9);
    expect(at.y).toBeCloseTo((8.5 - at.h) / 2, 9);
  });

  it('filling the page crops the middle of the photo to the page', () => {
    const [page] = printPages([{ w: 4000, h: 2000 }], { ...PRINT_DEFAULTS, fit: 'fill', margin: 0 });
    const { at, crop } = page!.photos[0]!;
    expect(at).toEqual({ x: 0, y: 0, w: 11, h: 8.5 });
    // The photo is wider than the page: its sides are cut, evenly.
    expect(crop.h).toBe(1);
    expect(crop.w).toBeCloseTo((11 / 8.5) / 2, 9);
    expect(crop.x).toBeCloseTo((1 - crop.w) / 2, 9);
  });

  it('a contact sheet puts photos in rows of cells, with room for names, page after page', () => {
    const sizes = Array.from({ length: 30 }, () => ({ w: 300, h: 200 }));
    const pages = printPages(sizes, { ...PRINT_DEFAULTS, layout: 'sheet', columns: 4, names: true });
    const per = pages[0]!.photos.length;
    expect(per % 4).toBe(0);
    expect(pages).toHaveLength(Math.ceil(30 / per));
    expect(pages.flatMap((p) => p.photos.map((q) => q.index))).toEqual(sizes.map((_, i) => i));
    for (const p of pages) {
      expect([p.w, p.h]).toEqual([8.5, 11]);
      for (const q of p.photos) {
        expect(q.at.y + q.at.h).toBeLessThanOrEqual(q.name!.y + 1e-9);
        expect(q.name!.y + q.name!.h).toBeLessThanOrEqual(11 - 0.5 + 1e-9);
      }
    }
    // The second photo sits right of the first, on the same row.
    const [a, b] = pages[0]!.photos;
    expect(b!.at.x).toBeGreaterThan(a!.at.x + a!.at.w);
    expect(b!.at.y).toBeCloseTo(a!.at.y, 9);
  });

  it('names the pages and paper', () => {
    expect(pagesWords(1, 'letter')).toBe('1 page on Letter');
    expect(pagesWords(3, 'a4')).toBe('3 pages on A4');
    expect(pagesWords(2, '4x6')).toBe('2 pages on 4 × 6 in');
  });
});
