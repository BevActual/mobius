import { describe, expect, it } from 'vitest';
import { blankAdjustment } from './photo-edit';
import { formatOf, type ExportSettings, inSmartAlbum, parseSmartAlbums, smartRuleMatches, writeSmartAlbums, newestFirst, photoName, photoFile, photoFileName, folderName, PHOTO_ACCEPT, sortPhotos, monthOf, settingsLine, takenAt, takenWords, GRID_SIZES, aspectRatio, dragCrop, emptyHistory, fitAspect, flippedCrop, groupChanged, recorded, redone, resetGroup, stepTo, turnedCrop, undone, zoomStep, markKey, surveyPick, shows, keywordsIn, hasKeyword, readExportSettings, exportMax, exportWords, EXPORT_DEFAULTS, watermarkAt } from './photo-view';

describe('history', () => {
  it('undoes and redoes, and a slider dragged undoes as one step', () => {
    let h = emptyHistory<number>();
    h = recorded(h, 0, 'slider:a1:warmth', 1000);
    h = recorded(h, 1, 'slider:a1:warmth', 1500);
    h = recorded(h, 2, 'add', 1600);
    expect(h.past).toEqual([0, 2]);
    const u = undone(h, 3)!;
    expect(u.value).toBe(2);
    const u2 = undone(u.history, 2)!;
    expect(u2.value).toBe(0);
    expect(undone(u2.history, 0)).toBeNull();
    const r = redone(u2.history, 0)!;
    expect(r.value).toBe(2);
    expect(recorded(r.history, 2, 'x', 5000).future).toEqual([]);
  });
});

describe('stepTo', () => {
  it('steps through an album and stops at its ends', () => {
    expect(stepTo(['a', 'b', 'c'], 'b', 1)).toBe('c');
    expect(stepTo(['a', 'b', 'c'], 'c', 1)).toBe('c');
    expect(stepTo(['a', 'b', 'c'], 'a', -1)).toBe('a');
    expect(stepTo(['a', 'b'], 'z', 1)).toBe('a');
    expect(stepTo([], 'a', 1)).toBeNull();
  });
});

describe('crop', () => {
  it('fits an aspect as large as it goes, upright on a portrait picture', () => {
    expect(aspectRatio('16:9', 1.5)).toBeCloseTo(16 / 9);
    expect(aspectRatio('16:9', 0.75)).toBeCloseTo(9 / 16);
    expect(aspectRatio('free', 1.5)).toBeNull();
    const sq = fitAspect({ x: 0, y: 0, w: 1, h: 1 }, 1, 2);
    expect(sq).toEqual({ x: 0.25, y: 0, w: 0.5, h: 1 });
  });
  it('moves inside the frame and drags its sides and corners', () => {
    const c = { x: 0.2, y: 0.2, w: 0.5, h: 0.5 };
    expect(dragCrop(c, 'move', 0.6, 0, null)).toEqual({ x: 0.5, y: 0.2, w: 0.5, h: 0.5 });
    const se = dragCrop(c, 'se', 0.1, 0.1, null);
    expect(se.w).toBeCloseTo(0.6);
    expect(se.h).toBeCloseTo(0.6);
    expect(dragCrop(c, 'w', 0.9, 0, null).w).toBeCloseTo(0.05);
    // Locked square: dragging the right side grows the height too, about the middle.
    const locked = dragCrop(c, 'e', 0.1, 0, 1);
    expect(locked.w).toBeCloseTo(0.6);
    expect(locked.h).toBeCloseTo(0.6);
    expect(locked.y).toBeCloseTo(0.15);
    // Never past the frame.
    const big = dragCrop(c, 'se', 0.9, 0.9, 1);
    expect(big.x + big.w).toBeLessThanOrEqual(1 + 1e-9);
    expect(big.y + big.h).toBeLessThanOrEqual(1 + 1e-9);
  });
  it('turns and flips with the picture', () => {
    const t = turnedCrop({ x: 0.1, y: 0.2, w: 0.3, h: 0.4 });
    expect([t.x, t.y, t.w, t.h].map((n) => Math.round(n * 1000) / 1000)).toEqual([0.2, 0.6, 0.4, 0.3]);
    expect(flippedCrop({ x: 0.1, y: 0.2, w: 0.3, h: 0.4 }).x).toBeCloseTo(0.6);
  });
});

describe('grid zoom', () => {
  it('steps through the sizes and stops at either end', () => {
    expect(zoomStep(2, 1)).toBe(3);
    expect(zoomStep(0, -1)).toBe(0);
    expect(zoomStep(GRID_SIZES.length - 1, 1)).toBe(GRID_SIZES.length - 1);
    expect(zoomStep(Number.NaN, 0)).toBe(2);
    expect(zoomStep(99, 0)).toBe(GRID_SIZES.length - 1);
  });
});

describe('adjust sections', () => {
  it('knows when a section has moved and puts only that section back', () => {
    const a = { ...blankAdjustment('a1'), exposure: 20, warmth: 30, area: { ...blankAdjustment('x').area, kind: 'below' as const, at: 0.7 } };
    expect(groupChanged(a, ['exposure', 'contrast'])).toBe(true);
    expect(groupChanged(a, ['vignette'])).toBe(false);
    expect(groupChanged(a, 'where')).toBe(true);
    const light = resetGroup(a, ['exposure', 'contrast']);
    expect(light.exposure).toBe(0);
    expect(light.warmth).toBe(30);
    expect(a.exposure).toBe(20);
    const where = resetGroup(a, 'where');
    expect(where.area.kind).toBe('all');
    expect(where.warmth).toBe(30);
  });
});

describe('stars and flags in the album', () => {
  it('show picks, rejects or photos with so many stars, never rejects among the stars', () => {
    const pick = { rating: 3, flag: 'pick' as const }, reject = { rating: 5, flag: 'reject' as const }, plain = {};
    expect([pick, reject, plain].filter((p) => shows('all', p))).toHaveLength(3);
    expect([pick, reject, plain].filter((p) => shows('picks', p))).toEqual([pick]);
    expect([pick, reject, plain].filter((p) => shows('rejected', p))).toEqual([reject]);
    expect([pick, reject, plain].filter((p) => shows(3, p))).toEqual([pick]);
    expect([pick, reject, plain].filter((p) => shows(4, p))).toEqual([]);
  });
  it('take Lightroom\'s keys', () => {
    expect(markKey('4')).toEqual({ rating: 4 });
    expect(markKey('0')).toEqual({ rating: 0 });
    expect(markKey('P')).toEqual({ flag: 'pick' });
    expect(markKey('x')).toEqual({ flag: 'reject' });
    expect(markKey('u')).toEqual({ flag: null });
    // 6 to 9 are colour labels, as in Lightroom.
    expect(markKey('6')).toEqual({ label: 'red' });
    expect(markKey('9')).toEqual({ label: 'blue' });
    expect(shows('green', { label: 'green' })).toBe(true);
    expect(shows('green', { label: 'red' })).toBe(false);
    expect(markKey('z')).toBeNull();
  });
});

describe('keywords in the album', () => {
  it('lists each keyword once whatever its case, A to Z, with how many photos have it', () => {
    const photos = [{ keywords: ['Tram', 'night'] }, { keywords: ['tram'] }, {}, { keywords: ['Alfama', 'TRAM', 'tram'] }];
    expect(keywordsIn(photos)).toEqual([{ keyword: 'Alfama', count: 1 }, { keyword: 'night', count: 1 }, { keyword: 'Tram', count: 3 }]);
    expect(photos.filter((p) => hasKeyword(p, 'TRAM'))).toHaveLength(3);
    expect(hasKeyword({}, 'tram')).toBe(false);
  });
});

describe('export settings', () => {
  it('reads only what Photo offers, and sizes and words them', () => {
    expect(readExportSettings(null)).toEqual(EXPORT_DEFAULTS);
    expect(readExportSettings({ format: 'png', size: 2048, quality: 10 })).toEqual({ ...EXPORT_DEFAULTS, format: 'png', size: 2048, quality: 40 });
    expect(readExportSettings({ format: 'tiff', size: 999, quality: 'x' })).toEqual(EXPORT_DEFAULTS);
    expect(exportMax({ ...EXPORT_DEFAULTS, size: 0 }, 6000)).toBe(6000);
    expect(exportMax({ ...EXPORT_DEFAULTS, size: 2048 }, 6000)).toBe(2048);
    expect(exportWords({ ...EXPORT_DEFAULTS, format: 'webp', size: 3840, quality: 80 })).toBe('WebP, 3840 px, quality 80');
    expect(exportWords({ ...EXPORT_DEFAULTS, format: 'png', size: 0, quality: 80, watermark: '© Andrew' })).toBe('PNG, Full size, watermark');
  });
  it('keeps what the photo is until a format is chosen: a screenshot stays a PNG, a raw file becomes a JPEG', () => {
    const as = (path: string, format: ExportSettings['format'] = 'same') => formatOf({ format }, path);
    expect(['A/shot.png', 'A/shot.PNG~2', 'A/wave.gif', 'A/a.webp', 'A/coast.jpeg', 'A/DSC_1.NEF', 'A/png'].map((p) => as(p))).toEqual(['png', 'png', 'png', 'webp', 'jpg', 'jpg', 'jpg']);
    expect(as('A/shot.png', 'jpg')).toBe('jpg');
    expect(exportWords(EXPORT_DEFAULTS, 'A/shot.png')).toBe('PNG, Full size');
    expect(exportWords(EXPORT_DEFAULTS)).toBe('Same as the photo, Full size, quality 92');
  });
  it('keeps a watermark to one line of text, a known place and sizes in range, and places it by its corner', () => {
    expect(readExportSettings({ watermark: 'a\nb', markPlace: 'middle', markSize: 50, markOpacity: 0 })).toMatchObject({ watermark: 'a b', markPlace: 'bottom-right', markSize: 12, markOpacity: 10 });
    expect(readExportSettings({ watermark: 'x'.repeat(200) }).watermark).toHaveLength(80);
    // 4% of the shorter side (1000) is a 40 px font, 32 px in from the corner.
    expect(watermarkAt(1500, 1000, { markPlace: 'bottom-right', markSize: 4 })).toEqual({ font: 40, x: 1468, y: 968, align: 'right', baseline: 'bottom' });
    expect(watermarkAt(1500, 1000, { markPlace: 'top-left', markSize: 4 })).toEqual({ font: 40, x: 32, y: 32, align: 'left', baseline: 'top' });
    expect(watermarkAt(1500, 1000, { markPlace: 'centre', markSize: 4 })).toMatchObject({ x: 750, y: 500, align: 'center' });
    // Never smaller than 8 px.
    expect(watermarkAt(100, 80, { markPlace: 'top-right', markSize: 2 }).font).toBe(8);
  });
});

describe('when photos were taken', () => {
  const at = (y: number, m: number, d: number) => new Date(y, m - 1, d, 9, 30).getTime();
  const list = [
    { name: 'b.jpg', taken: '2025-07-14T18:22:05', modified: at(2026, 1, 1) },
    { name: 'a.jpg', modified: at(2025, 3, 2) },
    { name: 'c.jpg', taken: '2024-12-31T23:59:00', modified: at(2026, 1, 1) },
  ];
  it('orders by name, by date taken (oldest first), or newest first, using the file date when a photo says nothing', () => {
    expect(takenAt(list[1]!)).toBe('2025-03-02T09:30:00');
    expect(sortPhotos(list, 'name').map((p) => p.name)).toEqual(['b.jpg', 'a.jpg', 'c.jpg']);
    expect(sortPhotos(list, 'taken').map((p) => p.name)).toEqual(['c.jpg', 'a.jpg', 'b.jpg']);
    expect(newestFirst(list).map((p) => p.name)).toEqual(['b.jpg', 'a.jpg', 'c.jpg']);
    expect(monthOf(list[0]!)).toMatch(/2025/);
    expect(takenWords('2025-07-14T18:22:05')).toMatch(/2025/);
  });
  it("says how a photo was taken as cameras do, and nothing when the camera didn't", () => {
    expect(settingsLine({ fNumber: 2.8, exposure: 0.004, iso: 200, focal: 35 })).toBe('ƒ/2.8 · 1/250 s · ISO 200 · 35 mm');
    expect(settingsLine({ exposure: 2.5 })).toBe('2.5 s');
    expect(settingsLine({})).toBe('');
  });
});

describe('photoName', () => {
  it('names a copy by its photo and its number', () => {
    expect(photoName('Lisbon/Coast.jpg')).toBe('Coast.jpg');
    expect(photoName('Lisbon/Coast.jpg~2')).toBe('Coast.jpg (copy 2)');
  });
});

describe('photoFile', () => {
  it('takes pictures and raw camera files, whatever type they come with', () => {
    expect(photoFile({ name: 'a.jpg', type: 'image/jpeg' })).toBe(true);
    expect(photoFile({ name: 'DSC_0042.NEF', type: '' })).toBe(true);
    expect(photoFile({ name: 'IMG_1.CR3', type: 'image/x-canon-cr3' })).toBe(true);
    expect(photoFile({ name: 'notes.txt', type: 'text/plain' })).toBe(false);
    expect(PHOTO_ACCEPT).toContain('.dng');
  });
});

describe('smart albums', () => {
  const now = Date.parse('2026-12-03T12:00:00Z');
  const photo = (o: Partial<Parameters<typeof inSmartAlbum>[0]>) => ({ path: 'Trip/a.jpg', name: 'a.jpg', modified: 0, edited: false, ...o });
  it('reads names cleanly and drops unknown rules and repeats', () => {
    const got = parseSmartAlbums(JSON.stringify([
      { name: '  Best   of  ', match: 'any', rules: [{ field: 'rating', value: 4 }, { field: 'colour', value: 'red' }] },
      { name: 'best of', rules: [] },
      { name: '', rules: [] },
      'junk',
    ]));
    expect(got).toEqual([{ name: 'Best of', match: 'any', rules: [{ field: 'rating', value: '4' }] }]);
    expect(parseSmartAlbums('not json')).toEqual([]);
    expect(parseSmartAlbums(writeSmartAlbums(got))).toEqual(got);
  });
  it('matches all rules or any', () => {
    const best = { name: 'Best', match: 'all' as const, rules: [{ field: 'rating' as const, value: '4' }, { field: 'keyword' as const, value: 'Beach' }] };
    expect(inSmartAlbum(photo({ rating: 5, keywords: ['beach'] }), best, now)).toBe(true);
    expect(inSmartAlbum(photo({ rating: 3, keywords: ['beach'] }), best, now)).toBe(false);
    expect(inSmartAlbum(photo({ rating: 3, keywords: ['beach'] }), { ...best, match: 'any' }, now)).toBe(true);
    expect(inSmartAlbum(photo({}), { ...best, rules: [] }, now)).toBe(true);
  });
  it('knows flags, raw files, copies, albums and dates', () => {
    const one = (field: Parameters<typeof smartRuleMatches>[1]['field'], value: string, o: Partial<Parameters<typeof inSmartAlbum>[0]>) => smartRuleMatches(photo(o), { field, value }, now);
    expect(one('flag', 'none', {})).toBe(true);
    expect(one('flag', 'pick', { flag: 'pick' })).toBe(true);
    expect(one('raw', 'yes', { path: 'Trip/DSC_1.NEF~2' })).toBe(true);
    expect(one('raw', 'yes', {})).toBe(false);
    expect(one('copy', 'yes', { copy: 2 })).toBe(true);
    expect(one('album', 'trip', {})).toBe(true);
    expect(one('year', '2026', { taken: '2026:11:30 10:00:00' })).toBe(true);
    expect(one('recent', '7', { taken: '2026-11-30T10:00:00Z' })).toBe(true);
    expect(one('recent', '7', { taken: '2026-10-01T10:00:00Z' })).toBe(false);
    expect(one('keyword', '', {})).toBe(true);
  });
});

describe('survey', () => {
  const list = ['a', 'b', 'c', 'd', 'e', 'f'];
  it('takes the photos Ctrl+clicked, in the grid order, at most four', () => {
    expect(surveyPick(list, ['d', 'b'], 0)).toEqual(['b', 'd']);
    expect(surveyPick(list, ['f', 'e', 'd', 'c', 'b'], 0)).toEqual(['b', 'c', 'd', 'e']);
  });
  it('else the focused photo and the ones after it', () => {
    expect(surveyPick(list, [], 1)).toEqual(['b', 'c', 'd', 'e']);
    expect(surveyPick(list, ['a'], -1)).toEqual(['a', 'b', 'c', 'd']);
    expect(surveyPick(list, [], 5)).toEqual(['e', 'f']);
  });
  it('needs two photos', () => {
    expect(surveyPick(['a'], [], 0)).toEqual([]);
    expect(surveyPick(list, ['gone', 'x'], 0)).toEqual(['a', 'b', 'c', 'd']);
  });
});

describe('a photo leaving Photo', () => {
  it('is named after itself, a copy with its number, ending as what it is', () => {
    expect(photoFileName('Lisbon/coast.png', 'image/png')).toBe('coast.png');
    expect(photoFileName('Lisbon/coast.png', 'image/jpeg')).toBe('coast.jpg');
    expect(photoFileName('Lisbon/IMG_1.JPEG', 'image/jpeg')).toBe('IMG_1.JPEG');
    expect(photoFileName('Lisbon/coast.v2.png~3', 'image/jpeg')).toBe('coast.v2 copy 3.jpg');
    expect(photoFileName('Lisbon/DSC_0042.NEF', 'image/jpeg')).toBe('DSC_0042.jpg');
  });
  it('knows a folder by its own name on every system', () => {
    expect(folderName('C:\\Users\\ana\\Pictures')).toBe('Pictures');
    expect(folderName('/home/ana/For print/')).toBe('For print');
    expect(folderName('D:\\')).toBe('D:');
  });
  it('goes beside the photo unless a folder was chosen', () => {
    expect(readExportSettings({}).to).toBe('album');
    expect(readExportSettings({ to: 'folder' }).to).toBe('folder');
    expect(readExportSettings({ to: '/etc' }).to).toBe('album');
  });
});
