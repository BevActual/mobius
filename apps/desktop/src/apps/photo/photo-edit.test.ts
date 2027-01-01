import { describe, expect, it } from 'vitest';
import { channelHistogram, gradePixel, hueOffset, zoneWeights, lookText as lookTextOf, averageAround, clipping, neutralBalance, GRID_SIDE, gridMask, skyMask, toGrid, mergeFaces, namesIn, readPeople, withMarks as marked, freshLookName, lookOf, lookText, parseLook, withLook, FILTER_ID, grainAt, hazeColour, boxBlur, curveAt, curvePixel, parseCurve, withCurve, straightCurve, bandWeights, mixPixel, parseMix, withBand, adjusts, fillMasks, keepMasked, fillLayer, fillFileName, FILL_MAX, copyEdits, pasteEdits, copiedWords, readKeywords, typedKeywords, MAX_KEYWORDS, withMarks, newPlaced, placedSize, placeableFile, brushMask, fromSource, heal, pickSource, toSource, unedited, adjustPixel, applyEdits, autoAmounts, blankAdjustment, coverScale, filterOf, histogram, parseEdits, plainGeometry, turnedSize, weightAt, withFilter, writeEdits, describePixels, lensToPhoto, photoToLens, type Adjustment } from './photo-edit';

describe('photo edits', () => {
  it('read and write adjustments, with defaults and limits', () => {
    const edits = parseEdits('{"adjustments":[{"id":"a1","name":"Warm the hills","warmth":25,"saturation":500,"area":{"kind":"below","at":0.55}},{"exposure":-20}]}');
    expect(edits.adjustments[0]).toMatchObject({ id: 'a1', warmth: 25, saturation: 100, area: { kind: 'below', at: 0.55, soft: 0.1 } });
    expect(edits.adjustments[1]).toMatchObject({ id: 'a2', name: 'Adjustment', exposure: -20, area: { kind: 'all' } });
    expect(parseEdits(writeEdits(edits))).toEqual(edits);
    expect(writeEdits(edits)).toContain('\n    {"id":"a2","name":"Adjustment","exposure":-20}\n');
    expect(parseEdits('nonsense')).toEqual({ version: 1, adjustments: [] });
    expect(parseEdits(null).adjustments).toEqual([]);
  });

  it('keep what a picture Mobius made was made from', () => {
    const edits = parseEdits('{"made":{"words":"a \\"red\\" kite","model":"flux","service":"openrouter","shape":"wide","cost":0.03}}');
    expect(edits.made).toEqual({ words: 'a "red" kite', model: 'flux', service: 'openrouter', shape: 'wide', cost: 0.03 });
    expect(parseEdits(writeEdits(edits))).toEqual(edits);
    expect(parseEdits('{"made":{"model":"flux"}}').made).toBeUndefined();
  });

  it('reach only their area, fading at its edge', () => {
    const below = { ...blankAdjustment('a').area, kind: 'below' as const, at: 0.5, soft: 0.2 };
    expect(weightAt(below, 0.5, 0.1)).toBe(0);
    expect(weightAt(below, 0.5, 0.9)).toBe(1);
    expect(weightAt(below, 0.5, 0.5)).toBeCloseTo(0.5);
    const ellipse = { ...below, kind: 'ellipse' as const, cx: 0.5, cy: 0.5, rx: 0.2, ry: 0.2, soft: 0 };
    expect(weightAt(ellipse, 0.5, 0.5)).toBe(1);
    expect(weightAt(ellipse, 0.95, 0.5)).toBe(0);
  });

  it('paint a brush area, which erasing takes back and which survives being written and read', () => {
    const stroke = { r: 0.1, soft: 0, amount: 1, points: [0.2, 0.5, 0.8, 0.5] };
    const m = brushMask([stroke], 100, 50);
    expect(m[25 * 100 + 50]).toBe(1);
    expect(m[25 * 100 + 20]).toBe(1);
    expect(m[2 * 100 + 50]).toBe(0);
    expect(m[25 * 100 + 95]).toBe(0);
    // Dabs along one stroke never build past its strength.
    const half = brushMask([{ ...stroke, amount: 0.5 }], 100, 50);
    expect(half[25 * 100 + 50]).toBeCloseTo(0.5);
    const soft = brushMask([{ ...stroke, soft: 1, points: [0.5, 0.5] }], 100, 50);
    expect(soft[25 * 100 + 50]).toBeGreaterThan(0.9);
    expect(soft[25 * 100 + 57]).toBeGreaterThan(0);
    expect(soft[25 * 100 + 57]).toBeLessThan(0.6);
    const erased = brushMask([stroke, { r: 0.05, soft: 0, amount: 1, erase: true, points: [0.5, 0.5] }], 100, 50);
    expect(erased[25 * 100 + 50]).toBe(0);
    expect(erased[25 * 100 + 25]).toBe(1);

    const a = { ...blankAdjustment('b', 'Sky'), exposure: -50, area: { ...blankAdjustment('x').area, kind: 'brush' as const, strokes: [stroke, { ...stroke, erase: true as const }] } };
    const back = parseEdits(writeEdits({ version: 1, adjustments: [a] }));
    expect(back.adjustments[0]!.area.kind).toBe('brush');
    expect(back.adjustments[0]!.area.strokes).toEqual([stroke, { ...stroke, erase: true }]);
    // Only the painted part changes.
    const px = new Uint8ClampedArray(100 * 50 * 4).fill(200);
    applyEdits(px, 100, 50, { version: 1, adjustments: [{ ...a, area: { ...a.area, strokes: [stroke] } }] });
    expect(px[(25 * 100 + 50) * 4]).toBeLessThan(150);
    expect(px[(2 * 100 + 50) * 4]).toBe(200);
    // Bad strokes are dropped; the area keeps no strokes once it is not a brush.
    const odd = parseEdits(JSON.stringify({ adjustments: [{ area: { kind: 'brush', strokes: [{ points: [] }, { r: 9, points: [0.1, 'x', 0.2, 0.3] }, 'no'] } }, { area: { kind: 'all', strokes: [stroke] } }] }));
    expect(odd.adjustments[0]!.area.strokes).toEqual([{ r: 0.5, soft: 0.5, amount: 1, points: [0.2, 0.3] }]);
    expect(odd.adjustments[1]!.area.strokes).toEqual([]);
  });

  it('keep pictures placed over the photo, only from the same album, within bounds', () => {
    const logo = { ...newPlaced('i1', 'logo.png'), x: 0.8, y: 0.9, w: 0.2, turn: 15, opacity: 0.5, blend: 'screen' as const };
    expect(newPlaced('i2', 'Sunset.JPG').name).toBe('Sunset');
    const back = parseEdits(writeEdits({ version: 1, adjustments: [], images: [logo] }));
    expect(back.images).toEqual([logo]);
    expect(unedited(back)).toBe(false);
    expect(placeableFile('a.png')).toBe(true);
    expect(placeableFile('.layers/coast fill.png')).toBe(true);
    for (const bad of ['.layers/.x.png', '.layers/../a.png', '.layers/a/b.png', '.other/a.png']) expect(placeableFile(bad)).toBe(false);
    for (const bad of ['../a.png', 'x/a.png', 'a\\b.png', '.hidden.png', 'notes.txt']) expect(placeableFile(bad)).toBe(false);
    const odd = parseEdits(JSON.stringify({ images: [{ file: '../x.png' }, { id: 'i1', file: 'b.png', w: 99, opacity: 3, blend: 'nope', turn: 999 }, { id: 'i1', file: 'c.png' }] }));
    expect(odd.images!.map((p) => [p.id, p.file, p.w, p.opacity, p.blend, p.turn])).toEqual([['i1', 'b.png', 4, 1, 'normal', 180], ['i1-2', 'c.png', 0.4, 1, 'normal', 0]]);
    expect(parseEdits('{}').images).toBeUndefined();
    // Its height follows its own shape.
    expect(placedSize(logo, 1000, 500, 400, 100)).toEqual([200, 50]);
  });

  it('keep stars and a flag beside the photo, which are not edits', () => {
    const e = withMarks({ version: 1, adjustments: [] }, { rating: 4, flag: 'pick' });
    expect(e).toEqual({ version: 1, adjustments: [], rating: 4, flag: 'pick' });
    expect(unedited(e)).toBe(true);
    expect(parseEdits(writeEdits(e))).toEqual(e);
    expect(withMarks(e, { rating: 0 })).toEqual({ version: 1, adjustments: [], flag: 'pick' });
    expect(withMarks(e, { flag: null })).toEqual({ version: 1, adjustments: [], rating: 4 });
    expect(withMarks(e, { rating: 9 }).rating).toBe(5);
    expect(parseEdits(JSON.stringify({ rating: 'x', flag: 'maybe' }))).toEqual({ version: 1, adjustments: [] });
  });

  it('keep keywords beside the photo: cleaned, each once, not edits, and kept by Revert’s marks', () => {
    const e = withMarks({ version: 1, adjustments: [], rating: 2 }, { keywords: ['  Beach ', 'golden   hour', 'beach', ''] });
    expect(e).toEqual({ version: 1, adjustments: [], rating: 2, keywords: ['Beach', 'golden hour'] });
    expect(unedited(e)).toBe(true);
    expect(parseEdits(writeEdits(e))).toEqual(e);
    expect(writeEdits(e)).toContain('"keywords": ["Beach","golden hour"]');
    expect(withMarks(e, { keywords: [] })).toEqual({ version: 1, adjustments: [], rating: 2 });
    expect(withMarks(e, { rating: 5 }).keywords).toEqual(['Beach', 'golden hour']);
    expect(readKeywords(['x'.repeat(60), 3, null])).toEqual(['x'.repeat(40)]);
    expect(readKeywords(Array.from({ length: 80 }, (_, i) => `k${i}`))).toHaveLength(MAX_KEYWORDS);
    expect(readKeywords('beach')).toEqual([]);
    expect(typedKeywords('sea, Sea ,  sand dunes,,')).toEqual(['sea', 'sand dunes']);
  });

  it('change pixels the way the sliders say', () => {
    const a = blankAdjustment('a');
    expect(adjustPixel(100, 120, 140, a)).toEqual([100, 120, 140]);
    const [r, , b] = adjustPixel(100, 120, 140, { ...a, warmth: 50 });
    expect(r).toBeGreaterThan(100);
    expect(b).toBeLessThan(140);
    expect(adjustPixel(100, 100, 100, { ...a, exposure: 50 })).toEqual([200, 200, 200]);
    const [gr, gg, gb] = adjustPixel(200, 100, 50, { ...a, saturation: -100 });
    expect(Math.abs(gr - gg)).toBeLessThan(1e-9);
    expect(Math.abs(gg - gb)).toBeLessThan(1e-9);
    // Two rows: the adjustment below the middle changes only the bottom one.
    const px = new Uint8ClampedArray([100, 100, 100, 255, 100, 100, 100, 255]);
    applyEdits(px, 1, 2, { version: 1, adjustments: [{ ...a, exposure: 50, area: { ...a.area, kind: 'below', at: 0.5, soft: 0 } }] });
    expect([...px]).toEqual([100, 100, 100, 255, 200, 200, 200, 255]);
    expect(describePixels(px, 1, 2)).toContain('1 × 2 px');
  });
});

describe('photo geometry, filters and Auto', () => {
  it('keeps turns, flips, straightening and crop beside the adjustments, and leaves them out when plain', () => {
    const text = '{"adjustments":[],"geometry":{"turns":5,"flip":true,"straighten":80,"crop":{"x":0.1,"y":0.2,"w":2,"h":0.5}}}';
    const e = parseEdits(text);
    expect(e.geometry).toEqual({ turns: 1, flip: true, straighten: 45, crop: { x: 0.1, y: 0.2, w: 0.9, h: 0.5 } });
    expect(parseEdits(writeEdits(e))).toEqual(e);
    expect(parseEdits('{"geometry":{"turns":0}}').geometry).toBeUndefined();
    expect(writeEdits({ version: 1, adjustments: [], geometry: plainGeometry() })).not.toContain('geometry');
  });
  it('covers the frame when straightened, and swaps sides when turned', () => {
    expect(coverScale(400, 300, 0)).toBe(1);
    expect(coverScale(400, 300, 10)).toBeGreaterThan(1.2);
    expect(turnedSize(400, 300, 1)).toEqual([300, 400]);
  });
  it('lift shadows and pull back highlights only where they are', () => {
    const a = blankAdjustment('a');
    expect(adjustPixel(20, 20, 20, { ...a, shadows: 100 })[0]).toBeGreaterThan(60);
    expect(adjustPixel(240, 240, 240, { ...a, shadows: 100 })[0]).toBe(240);
    expect(adjustPixel(240, 240, 240, { ...a, highlights: -100 })[0]).toBeLessThan(200);
    // A vignette darkens the corner and leaves the middle.
    const px = new Uint8ClampedArray(9 * 4).fill(200);
    applyEdits(px, 3, 3, { version: 1, adjustments: [{ ...a, vignette: 100 }] });
    expect(px[0]).toBeLessThan(100);
    expect(px[4 * 4]).toBe(200);
  });
  it('sets a filter as one layer, first, and takes it off', () => {
    const start = { version: 1 as const, adjustments: [blankAdjustment('a1')] };
    const mono = withFilter(start, 'mono');
    expect(mono.adjustments.map((a) => a.id)).toEqual(['filter', 'a1']);
    expect(mono.adjustments[0]).toMatchObject({ name: 'Mono', saturation: -100 });
    expect(filterOf(mono)).toBe('mono');
    expect(withFilter(withFilter(mono, 'noir'), null).adjustments.map((a) => a.id)).toEqual(['a1']);
  });
  it('counts red, green and blue apart, against the fullest of the three', () => {
    // Two red pixels and one blue, each at half strength.
    const px = new Uint8ClampedArray([128, 0, 0, 255, 128, 0, 0, 255, 0, 0, 128, 255]);
    const [r, g, b] = channelHistogram(px, 8);
    expect([r[4], g[4], b[4]]).toEqual([1, 0, 0.5]);
  });

  it('Auto brightens a dark picture and reads a histogram', () => {
    const dark = new Uint8ClampedArray(100 * 4).map((_, i) => (i % 4 === 3 ? 255 : 30 + (i % 7)));
    expect(autoAmounts(dark).exposure).toBeGreaterThan(30);
    const h = histogram(dark, 8);
    expect(h).toHaveLength(8);
    expect(Math.max(...h)).toBe(1);
    expect(h.slice(0, 2)).toContain(1);
    expect(h.slice(2).every((n) => n === 0)).toBe(true);
  });
});

describe('retouch', () => {
  it('keeps spots beside the photo, in range, and counts as an edit', () => {
    const edits = parseEdits('{"adjustments":[],"retouch":[{"x":0.25,"y":0.5,"r":0.02,"sx":0.3,"sy":0.5},{"x":2,"y":-1,"r":9},{"y":0.5}]}');
    expect(edits.retouch).toEqual([{ x: 0.25, y: 0.5, r: 0.02, sx: 0.3, sy: 0.5 }, { x: 1, y: 0, r: 0.25, sx: 1, sy: 0 }]);
    expect(parseEdits(writeEdits(edits))).toEqual(edits);
    expect(unedited(edits)).toBe(false);
    expect(unedited(parseEdits('{"adjustments":[]}'))).toBe(true);
    expect(parseEdits('{"adjustments":[]}').retouch).toBeUndefined();
  });

  it('finds a point of the edited picture on the photo as it came, through turns, flips, straightening and crops', () => {
    expect(toSource(plainGeometry(), 400, 300, 0.25, 0.75)).toEqual([0.25, 0.75]);
    const turned = { ...plainGeometry(), turns: 1 as const };
    // A quarter turn to the left: the photo's top right corner is the picture's top left.
    const [x, y] = toSource(turned, 400, 300, 0, 0);
    expect(x).toBeCloseTo(1);
    expect(y).toBeCloseTo(0);
    for (const g of [turned, { ...plainGeometry(), flip: true, straighten: 7.5, crop: { x: 0.1, y: 0.2, w: 0.6, h: 0.5 } }, { turns: 3 as const, flip: true, straighten: -12, crop: { x: 0.3, y: 0, w: 0.5, h: 0.9 } }]) {
      const [sx, sy] = toSource(g, 400, 300, 0.3, 0.6);
      const [u, v] = fromSource(g, 400, 300, sx, sy);
      expect(u).toBeCloseTo(0.3);
      expect(v).toBeCloseTo(0.6);
    }
  });

  it('fills a spot from a patch nearby that looks like its surroundings, matching its color', () => {
    const w = 80, h = 60;
    const data = new Uint8ClampedArray(w * h * 4);
    // Sky on top, grass below; a dark speck in the sky.
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      data.set(y < 30 ? [120, 170, 230, 255] : [60, 100, 50, 255], i);
    }
    for (let y = 12; y <= 16; y++) for (let x = 40; x <= 44; x++) data.set([30, 30, 30, 255], (y * w + x) * 4);
    const [sx, sy] = pickSource(data, w, h, 42, 14, 4);
    expect(sy).toBeLessThan(30 - 6);
    expect(Math.hypot(sx - 42, sy - 14)).toBeGreaterThan(8);
    heal(data, w, h, [{ x: 42 / (w - 1), y: 14 / (h - 1), r: 4 / w, sx: sx / (w - 1), sy: sy / (h - 1) }]);
    const at = (x: number, y: number) => [...data.subarray((y * w + x) * 4, (y * w + x) * 4 + 3)];
    expect(at(42, 14)).toEqual([120, 170, 230]);
    expect(at(40, 12)).toEqual([120, 170, 230]);
    expect(at(10, 50)).toEqual([60, 100, 50]);
  });
});

describe('copy and paste edits', () => {
  const warm = { ...blankAdjustment('a1', 'Warm'), warmth: 30 };
  const from = { version: 1 as const, adjustments: [warm], geometry: { turns: 1 as const, flip: false, straighten: 2, crop: { x: 0.1, y: 0, w: 0.8, h: 1 } }, retouch: [{ x: 0.2, y: 0.2, r: 0.01, sx: 0.3, sy: 0.2 }], rating: 5 };
  const to = { version: 1 as const, adjustments: [{ ...blankAdjustment('m1', 'Cool'), warmth: -20 }], retouch: [{ x: 0.5, y: 0.5, r: 0.02, sx: 0.6, sy: 0.5 }], rating: 2, keywords: ['tram'] };

  it('pastes only the parts copied, in place of the photo’s own, and keeps its marks', () => {
    const c = copyEdits(from, ['adjustments']);
    expect(copiedWords(c)).toBe('1 adjustment');
    const out = pasteEdits(to, c);
    expect(out.adjustments).toEqual([warm]);
    expect(out.adjustments[0]).not.toBe(warm);
    expect(out).toMatchObject({ retouch: to.retouch, rating: 2, keywords: ['tram'] });
    expect(out.geometry).toBeUndefined();
  });

  it('pastes the crop and spots when copied, and takes them off when the photo copied had none', () => {
    const all = copyEdits(from, ['spots', 'crop', 'adjustments']);
    expect(all.parts).toEqual(['adjustments', 'crop', 'spots']);
    expect(copiedWords(all)).toBe('1 adjustment, the crop and 1 spot');
    const out = pasteEdits(to, all);
    expect(out.geometry).toEqual(from.geometry);
    expect(out.retouch).toEqual(from.retouch);
    const plain = copyEdits({ version: 1, adjustments: [] }, ['crop', 'spots']);
    expect(pasteEdits(out, plain)).toMatchObject({ adjustments: [warm] });
    expect(pasteEdits(out, plain).geometry).toBeUndefined();
    expect(pasteEdits(out, plain).retouch).toBeUndefined();
    expect(copiedWords(plain)).toBe('no crop and no spots');
  });

  it('fill a painted part with what the image model made, and nothing else', () => {
    const mask = new Float32Array([0, 0.5, 1, 0.01]);
    const { clear, marked } = fillMasks(mask);
    expect([clear[3], clear[7], clear[11], clear[15]]).toEqual([255, 0, 0, 255]);
    expect([marked[0], marked[4], marked[8], marked[12]]).toEqual([0, 255, 255, 0]);
    expect([marked[3], marked[7]]).toEqual([255, 255]);
    const made = new Uint8ClampedArray(16).fill(255);
    keepMasked(made, mask);
    expect([made[3], made[7], made[11], made[15]]).toEqual([0, 128, 255, 3]);
    expect(made[0]).toBe(255);
    expect(fillLayer('i2', 'Coast fill.png', '  a small   red boat ')).toMatchObject({ id: 'i2', name: 'Fill: a small red boat', file: 'Coast fill.png', x: 0.5, y: 0.5, w: 1, opacity: 1, blend: 'normal' });
    expect(fillLayer('i3', 'f.png', '').name).toBe('Fill: removed');
    expect(fillLayer('i4', 'f.png', 'x'.repeat(200)).name).toHaveLength(80);
    expect(fillFileName('Lisbon/Coastline.jpg')).toBe('Coastline fill.png');
    expect(FILL_MAX).toBe(1536);
  });

  it('mix one color at a time (Color Mixer), leaving grays and other colors alone', () => {
    expect([...bandWeights(225)]).toEqual([['blue', 1]]);
    const between = bandWeights(250);
    expect(between.get('blue')! + between.get('purple')!).toBeCloseTo(1);
    expect(bandWeights(359).get('red')).toBeGreaterThan(0.9);
    const bluer = { blue: { h: 0, s: 100, l: 0 } };
    const sky = mixPixel(90, 120, 200, bluer);
    expect(sky[2] - sky[0]).toBeGreaterThan(200 - 90);
    expect(mixPixel(128, 128, 128, bluer)).toEqual([128, 128, 128]);
    const grass = mixPixel(60, 160, 50, bluer);
    grass.forEach((v, i) => expect(v).toBeCloseTo([60, 160, 50][i]!, 0));
    const darker = mixPixel(90, 120, 200, { blue: { h: 0, s: 0, l: -100 } });
    expect(darker[0] + darker[1] + darker[2]).toBeLessThan(90 + 120 + 200 - 60);
    const turned = mixPixel(200, 40, 40, { red: { h: 100, s: 0, l: 0 } });
    expect(turned[1]).toBeGreaterThan(turned[2]);
    // Read, written and kept only where a band moves.
    expect(parseMix({ blue: { s: 30, h: 500 }, teal: { s: 10 }, red: { h: 0 } })).toEqual({ blue: { h: 100, s: 30, l: 0 } });
    expect(parseMix({ red: { h: 0 } })).toBeUndefined();
    const a = withBand(blankAdjustment('a1'), 'blue', { h: 0, s: 40, l: -10 });
    expect(adjusts(a)).toBe(true);
    expect(adjusts(withBand(a, 'blue', { h: 0, s: 0, l: 0 }))).toBe(false);
    const edits = parseEdits(writeEdits({ version: 1, adjustments: [a] }));
    expect(edits.adjustments[0]!.mix).toEqual({ blue: { h: 0, s: 40, l: -10 } });
    expect(writeEdits({ version: 1, adjustments: [a] })).toContain('"mix":{"blue":{"s":40,"l":-10}}');
    // Applied through an adjustment's area.
    const px = new Uint8ClampedArray([90, 120, 200, 255, 128, 128, 128, 255]);
    applyEdits(px, 2, 1, { version: 1, adjustments: [withBand(blankAdjustment('a'), 'blue', { h: 0, s: 0, l: -100 })] });
    expect(px[2]).toBeLessThan(200);
    expect([px[4], px[5], px[6]]).toEqual([128, 128, 128]);
  });

  it('bend the tones with a curve that passes through its points and never turns back', () => {
    const s: [number, number][] = [[0, 0], [0.25, 0.15], [0.75, 0.85], [1, 1]];
    for (const [x, y] of s) expect(curveAt(s, x)).toBeCloseTo(y, 5);
    for (let i = 1; i <= 100; i++) expect(curveAt(s, i / 100)).toBeGreaterThanOrEqual(curveAt(s, (i - 1) / 100) - 1e-9);
    expect(curveAt(straightCurve(), 0.4)).toBeCloseTo(0.4);
    // A lifted black point and a lowered white point fade the picture; beyond the ends it is flat.
    const faded: [number, number][] = [[0, 0.1], [1, 0.9]];
    expect(curveAt(faded, 0)).toBeCloseTo(0.1);
    expect(curvePixel(255, 0, 128, { rgb: faded }).map(Math.round)).toEqual([230, 26, 128]);
    // One colour's curve moves only that colour.
    const [r, g, b] = curvePixel(100, 100, 100, { b: [[0, 0], [0.5, 0.7], [1, 1]] });
    expect([r, g]).toEqual([100, 100]);
    expect(b).toBeGreaterThan(130);
    // Read and written as points; straight channels, bad points and too many are left out.
    expect(parseCurve({ rgb: [[1, 1], [0, 0], [0.5, 0.6], 'x'], r: [[0, 0], [1, 1]], g: [[0.5, 0.5]], b: Array.from({ length: 20 }, (_, i) => [i / 19, 0.5]) })).toEqual({ rgb: [[0, 0], [0.5, 0.6], [1, 1]] });
    const a = withCurve(blankAdjustment('a1'), 'rgb', [[0, 0], [0.5, 0.6], [1, 1]]);
    expect(parseEdits(writeEdits({ version: 1, adjustments: [a] })).adjustments[0]!.curve).toEqual({ rgb: [[0, 0], [0.5, 0.6], [1, 1]] });
    expect(withCurve(a, 'rgb', straightCurve()).curve).toBeUndefined();
    const px = new Uint8ClampedArray([128, 128, 128, 255]);
    applyEdits(px, 1, 1, { version: 1, adjustments: [a] });
    expect(px[0]).toBe(153);
  });

  it('Texture sharpens or smooths fine detail and Clarity lifts local contrast, flat areas untouched', () => {
    // A 9 × 1 strip: grey with one bright pixel in the middle.
    const strip = () => { const d = new Uint8ClampedArray(9 * 4); for (let i = 0; i < 9; i++) d.set([100, 100, 100, 255], i * 4); d.set([160, 160, 160, 255], 16); return d; };
    const blurred = boxBlur(strip(), 9, 1, 1);
    expect(blurred[12]).toBeLessThan(160);
    expect(blurred[12]).toBeGreaterThan(100);
    expect(blurred[0]).toBeCloseTo(100);
    const run = (k: Partial<Adjustment>) => { const d = strip(); applyEdits(d, 9, 1, { version: 1, adjustments: [{ ...blankAdjustment('a'), ...k }] }); return d; };
    expect(run({ texture: 100 })[16]).toBeGreaterThan(160);
    const smooth = run({ texture: -100 })[16]!;
    expect(smooth).toBeLessThan(160);
    expect(smooth).toBeGreaterThan(100);
    expect(run({ texture: 100 })[0]).toBe(100);
    expect(run({ clarity: 100 })[16]).toBeGreaterThan(160);
    expect(run({ clarity: -100 })[16]).toBeLessThan(160);
    expect(parseEdits(writeEdits({ version: 1, adjustments: [{ ...blankAdjustment('a'), texture: 30, clarity: -20 }] })).adjustments[0]).toMatchObject({ texture: 30, clarity: -20 });
  });

  it('Dehaze clears a hazy picture and adds haze when lowered; Grain is fixed in place and only goes up', () => {
    // A 12 × 2 picture: a pale grey-blue haze across the top, a darker hazy green below.
    const hazy = () => { const d = new Uint8ClampedArray(12 * 2 * 4); for (let i = 0; i < 12; i++) { d.set([200, 205, 215, 255], i * 4); d.set([120, 150, 125, 255], (12 + i) * 4); } return d; };
    expect(hazeColour(boxBlur(hazy(), 12, 2, 2))[2]).toBeGreaterThan(170);
    const run = (k: Partial<Adjustment>) => { const d = hazy(); applyEdits(d, 12, 2, { version: 1, adjustments: [{ ...blankAdjustment('a'), ...k }] }); return d; };
    const green = (d: Uint8ClampedArray) => d[12 * 4 + 1]! - d[12 * 4]!;
    expect(green(run({ dehaze: 80 }))).toBeGreaterThan(green(hazy()));
    expect(run({ dehaze: 80 })[12 * 4]).toBeLessThan(120);
    expect(green(run({ dehaze: -80 }))).toBeLessThan(green(hazy()));
    expect(grainAt(3.25, 7.5)).toBe(grainAt(3.25, 7.5));
    expect(grainAt(3, 7)).not.toBe(grainAt(4, 7));
    const grained = run({ grain: 100 });
    expect(new Set(Array.from({ length: 12 }, (_, i) => grained[i * 4])).size).toBeGreaterThan(1);
    expect(adjusts({ ...blankAdjustment('a'), grain: 10 })).toBe(true);
    expect(parseEdits(writeEdits({ version: 1, adjustments: [{ ...blankAdjustment('a'), dehaze: 30, grain: -20 }] })).adjustments[0]).toMatchObject({ dehaze: 30, grain: 0 });
  });

  it("the person's own filters keep an adjustment's look, with no area, and set it like a built-in filter", () => {
    const a: Adjustment = { ...blankAdjustment('m2', 'Evening'), warmth: 30, grain: 20, hidden: true, area: { ...blankAdjustment('x').area, kind: 'below', at: 0.4 }, curve: { rgb: [[0, 0.05], [1, 1]] } };
    const text = lookText(a, 'Warm evening');
    expect(JSON.parse(text)).toEqual({ name: 'Warm evening', warmth: 30, grain: 20, curve: { rgb: [[0, 0.05], [1, 1]] } });
    const look = parseLook('Warm evening.json', JSON.parse(text) as Record<string, unknown>)!;
    expect(look).toMatchObject({ file: 'Warm evening.json', name: 'Warm evening' });
    expect(look.adjustment.area.kind).toBe('all');
    expect(parseLook('x.json', { warmth: 5 })).toBeNull();
    const edits = withLook({ version: 1, adjustments: [{ ...blankAdjustment('m1'), exposure: 10 }] }, look);
    expect(edits.adjustments.map((x) => x.id)).toEqual([FILTER_ID, 'm1']);
    expect(edits.adjustments[0]).toMatchObject({ name: 'Warm evening', warmth: 30, hidden: false });
    expect(lookOf(edits, [look])).toBe('Warm evening.json');
    expect(lookOf({ version: 1, adjustments: [] }, [look])).toBeNull();
    expect(freshLookName('Vivid', [])).toBe('Vivid 2');
    expect(freshLookName('warm evening', [look])).toBe('warm evening 2');
    expect(freshLookName('  ', [])).toBe('My filter');
  });

  it('People: faces are kept inside the photo with names cleaned, found again with their names, and are marks not edits', () => {
    expect(readPeople([{ name: '  Ana   Silva ', x: 0.9, y: 0.2, w: 0.3, h: 0.2 }, { x: 0.1, y: 0.1, w: 0, h: 0.2 }, { name: 3, x: 0.2, y: 0.2, w: 0.1, h: 0.1 }, 'x']))
      .toEqual([{ name: 'Ana Silva', x: 0.9, y: 0.2, w: 0.1, h: 0.2 }, { name: '', x: 0.2, y: 0.2, w: 0.1, h: 0.1 }]);
    const had = [{ name: 'Ana', x: 0.1, y: 0.1, w: 0.2, h: 0.2 }, { name: '', x: 0.6, y: 0.1, w: 0.2, h: 0.2 }];
    expect(mergeFaces(had, [{ x: 0.12, y: 0.1, w: 0.2, h: 0.2 }, { x: 0.6, y: 0.5, w: 0.1, h: 0.1 }]).map((f) => f.name)).toEqual(['Ana', '']);
    expect(namesIn([{ name: 'Ana', x: 0, y: 0, w: 1, h: 1 }, { name: 'ana', x: 0, y: 0, w: 1, h: 1 }, { name: '', x: 0, y: 0, w: 1, h: 1 }])).toEqual(['Ana']);
    const looked = marked({ version: 1, adjustments: [] }, { people: [] });
    expect(looked.people).toEqual([]);
    expect(unedited(looked)).toBe(true);
    const text = writeEdits(marked(looked, { people: had }));
    expect(parseEdits(text).people).toEqual(had);
    expect(parseEdits(writeEdits(looked)).people).toEqual([]);
    expect(parseEdits('{"version":1,"adjustments":[]}').people).toBeUndefined();
    expect(marked(looked, { people: null }).people).toBeUndefined();
  });
});


describe('found areas: the subject and the sky', () => {
  it('a found area is kept as a small grid in base64, read back the same, and Invert is kept for any area', () => {
    const grid = toGrid(Uint8Array.from({ length: 300 * 200 }, (_, i) => (i % 300 < 150 ? 255 : 0)), 300, 200);
    expect([grid.w, grid.h]).toEqual([GRID_SIDE, 85]);
    expect([grid.data[0], grid.data[GRID_SIDE - 1]]).toEqual([255, 0]);
    const a = { ...blankAdjustment('a1', 'Brighten the subject'), exposure: 30 };
    a.area = { ...a.area, kind: 'subject', grid, invert: true };
    const back = parseEdits(writeEdits({ version: 1, adjustments: [a] })).adjustments[0]!;
    expect(back.area.kind).toBe('subject');
    expect(back.area.invert).toBe(true);
    expect(back.area.grid && [back.area.grid.w, back.area.grid.h]).toEqual([GRID_SIDE, 85]);
    expect(Array.from(back.area.grid!.data)).toEqual(Array.from(grid.data));
    // A grid that does not match its size is dropped, and so the area reaches nothing.
    const bad = parseEdits(JSON.stringify({ adjustments: [{ id: 'a1', area: { kind: 'sky', w: 4, h: 4, mask: 'AAAA' } }] })).adjustments[0]!;
    expect([bad.area.kind, bad.area.grid]).toEqual(['sky', null]);
    expect(gridMask(null, 3, 2)).toEqual(new Float32Array(6));
    const ell = parseEdits(JSON.stringify({ adjustments: [{ id: 'a1', area: { kind: 'ellipse', invert: true } }] })).adjustments[0]!;
    expect(ell.area.invert).toBe(true);
    expect(parseEdits(JSON.stringify({ adjustments: [{ id: 'a1', area: { kind: 'all', invert: true } }] })).adjustments[0]!.area.invert).toBe(false);
  });

  it('a grid is read smoothly at any size, and an inverted area changes everywhere else', () => {
    const grid = { w: 2, h: 1, data: Uint8Array.from([255, 0]) };
    const m = gridMask(grid, 4, 1);
    expect(m[0]).toBe(1);
    expect(m[3]).toBe(0);
    expect(m[1]! > m[2]!).toBe(true);
    const a = { ...blankAdjustment('a1'), exposure: 50 };
    a.area = { ...a.area, kind: 'subject', grid };
    const px = () => new Uint8ClampedArray([100, 100, 100, 255, 100, 100, 100, 255, 100, 100, 100, 255, 100, 100, 100, 255]);
    const on = px();
    applyEdits(on, 4, 1, { version: 1, adjustments: [a] });
    expect(on[0]! > 150 && on[12] === 100).toBe(true);
    const off = px();
    applyEdits(off, 4, 1, { version: 1, adjustments: [{ ...a, area: { ...a.area, invert: true } }] });
    expect(off[0] === 100 && off[12]! > 150).toBe(true);
  });

  it('the sky is the sky-colored part reached from the top, not a blue lake below the hills', () => {
    const w = 60, h = 40;
    const rgba = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const hill = y > 16 + 4 * Math.sin(x / 6);
        const lake = y > 32;
        const sun = Math.hypot(x - 45, y - 6) < 3;
        const c = lake ? [70, 120, 200] : hill ? [60, 80, 40] : sun ? [255, 240, 190] : [110 + y, 160 + y, 235];
        rgba.set([...c, 255], (y * w + x) * 4);
      }
    }
    const sky = skyMask(rgba, w, h);
    expect(sky.length).toBe(w * h);
    expect(sky[2 * w + 30]).toBe(255);
    expect(sky[6 * w + 45]).toBe(255);
    expect(sky[25 * w + 30]).toBe(0);
    expect(sky[36 * w + 30]).toBe(0);
    // A picture with no sky at its top has none.
    expect(skyMask(new Uint8ClampedArray(w * h * 4).fill(40), w, h).every((v) => v === 0)).toBe(true);
  });
});

describe('white balance and clipping', () => {
  it('the eyedropper finds the Warmth and Tint that make a picked color gray', () => {
    const a = blankAdjustment('a1');
    for (const [r, g, b] of [[200, 180, 140], [120, 140, 170], [150, 170, 150], [128, 128, 128]] as const) {
      const { warmth, tint } = neutralBalance(r, g, b, a);
      const [nr, ng, nb] = adjustPixel(r, g, b, { ...a, warmth, tint });
      expect(Math.max(nr, ng, nb) - Math.min(nr, ng, nb)).toBeLessThan(2);
    }
    expect(neutralBalance(128, 128, 128, a)).toEqual({ warmth: 0, tint: 0 });
    // Far too blue: as warm as it goes.
    expect(neutralBalance(0, 0, 255, a).warmth).toBe(100);
    // The adjustment's own exposure counts: what it brightens is what is balanced.
    const bright = { ...a, exposure: 50 };
    const { warmth, tint } = neutralBalance(100, 90, 70, bright);
    const [nr, ng, nb] = adjustPixel(100, 90, 70, { ...bright, warmth, tint });
    expect(Math.max(nr, ng, nb) - Math.min(nr, ng, nb)).toBeLessThan(2);
    expect(averageAround(new Uint8ClampedArray([10, 20, 30, 255, 30, 40, 50, 255]), 2, 1, 0, 0, 1)).toEqual([20, 30, 40]);
  });

  it('clipping marks blown highlights red and crushed shadows blue, with the share of each', () => {
    const px = new Uint8ClampedArray([255, 200, 100, 255, 0, 0, 1, 255, 255, 255, 255, 255, 0, 0, 30, 255]);
    const { overlay, high, low } = clipping(px, 4, 1);
    expect([high, low]).toEqual([0.5, 0.25]);
    expect(Array.from(overlay.subarray(0, 4))).toEqual([255, 40, 40, 110]);
    expect(Array.from(overlay.subarray(8, 12))).toEqual([255, 40, 40, 255]);
    expect(Array.from(overlay.subarray(4, 8))).toEqual([40, 110, 255, 255]);
    expect(overlay[15]).toBe(0);
  });
});

describe('sharpening and noise reduction', () => {
  const W = 64, H = 32;
  /** A noisy picture: grey on the left, light on the right, each pixel nudged up or down by `jitter`. */
  const noisy = (jitter: number, tint = 0) => {
    const d = new Uint8ClampedArray(W * H * 4);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const base = x < W / 2 ? 80 : 180;
      const n = ((x * 7 + y * 13) % 5 - 2) / 2 * jitter;
      const t = ((x + y) % 2 ? 1 : -1) * tint;
      d.set([base + n + t, base + n, base + n - t, 255], (y * W + x) * 4);
    }
    return d;
  };
  const spread = (d: Uint8ClampedArray, x0: number, x1: number, c = 1) => {
    let lo = 255, hi = 0;
    for (let y = 4; y < H - 4; y++) for (let x = x0; x < x1; x++) { const v = d[(y * W + x) * 4 + c]!; lo = Math.min(lo, v); hi = Math.max(hi, v); }
    return hi - lo;
  };
  const run = (d: Uint8ClampedArray, amounts: Partial<Adjustment>) => { const out = d.slice(); applyEdits(out, W, H, { version: 1, adjustments: [{ ...blankAdjustment('a1'), ...amounts }] }); return out; };

  it('noise reduction smooths speckle but keeps the edge between gray and light', () => {
    const d = noisy(8);
    const out = run(d, { noise: 100 });
    expect(spread(out, 4, 26)).toBeLessThan(spread(d, 4, 26) / 2);
    expect(out[(10 * W + 20) * 4 + 1]! < 100 && out[(10 * W + 44) * 4 + 1]! > 160).toBe(true);
    expect(out[(10 * W + 31) * 4 + 1]! < 110).toBe(true);
  });

  it('color noise takes out blotches of color and keeps brightness', () => {
    const d = noisy(0, 20);
    const out = run(d, { colorNoise: 100 });
    const red = (a: Uint8ClampedArray) => spread(a, 4, 26, 0);
    expect(red(out)).toBeLessThan(red(d) / 3);
    const lum = (a: Uint8ClampedArray, i: number) => 0.2126 * a[i]! + 0.7152 * a[i + 1]! + 0.0722 * a[i + 2]!;
    expect(Math.abs(lum(out, (10 * W + 10) * 4) - lum(d, (10 * W + 10) * 4))).toBeLessThan(1.5);
  });

  it('sharpening steepens an edge and leaves a nearly flat area alone', () => {
    const d = new Uint8ClampedArray(W * H * 4);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const v = x < 30 ? 90 : x > 34 ? 170 : 90 + (x - 30) * 20; d.set([v + (x % 2), v + (x % 2), v + (x % 2), 255], (y * W + x) * 4); }
    const out = run(d, { sharpen: 100 });
    const at = (a: Uint8ClampedArray, x: number) => a[(10 * W + x) * 4]!;
    expect(at(out, 30)).toBeLessThan(at(d, 30));
    expect(at(out, 34)).toBeGreaterThan(at(d, 34));
    expect(Math.abs(at(out, 10) - at(d, 10))).toBeLessThan(2);
    // Nothing happens at 0, and none of these goes below 0.
    expect(run(d, {})).toEqual(d);
    expect(parseEdits('{"adjustments":[{"sharpen":-40,"noise":150,"colorNoise":20}]}').adjustments[0]).toMatchObject({ sharpen: 0, noise: 100, colorNoise: 20 });
  });
});

describe('color grading', () => {
  it('reads, writes and leaves out what changes nothing', () => {
    const e = parseEdits(JSON.stringify({ adjustments: [{ id: 'a1', grade: { shadows: { h: 560, s: 25 }, midtones: { h: 10, s: 0 }, highlights: { h: 40, s: 140 }, balance: 20, blend: 50 } }] }));
    expect(e.adjustments[0]!.grade).toEqual({ shadows: { h: 200, s: 25 }, highlights: { h: 40, s: 100 }, balance: 20 });
    expect(parseEdits(writeEdits(e))).toEqual(e);
    expect(parseEdits(JSON.stringify({ adjustments: [{ id: 'a1', grade: { balance: 40 } }] })).adjustments[0]!.grade).toBeUndefined();
    expect(adjusts({ ...blankAdjustment('a1'), grade: { shadows: { h: 200, s: 10 } } })).toBe(true);
    expect(lookTextOf({ ...blankAdjustment('a1'), grade: { shadows: { h: 200, s: 10 } } }, 'Teal')).toContain('"grade"');
  });

  it('tints the shadows and highlights their own colors, keeping brightness, and balance moves where they meet', () => {
    const grade = { shadows: { h: 220, s: 60 }, highlights: { h: 35, s: 60 } };
    const [dr, , db] = gradePixel(40, 40, 40, grade);
    expect(db - dr).toBeGreaterThan(15);
    const [hr, , hb] = gradePixel(220, 220, 220, grade);
    expect(hr - hb).toBeGreaterThan(15);
    const lum = ([r, g, b]: [number, number, number]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
    expect(Math.abs(lum(gradePixel(40, 40, 40, grade)) - 40)).toBeLessThan(1);
    const w = zoneWeights(0.05, {});
    expect(w.shadows).toBeCloseTo(1, 1);
    expect(w.highlights).toBe(0);
    expect(zoneWeights(0.95, {}).highlights).toBeCloseTo(1, 1);
    expect(zoneWeights(0.5, {}).midtones).toBe(1);
    // Balance toward the highlights gives them more of the range: a grey just under the middle counts as highlight.
    expect(zoneWeights(0.45, { balance: 80 }).highlights).toBeGreaterThan(zoneWeights(0.45, {}).highlights);
    expect(zoneWeights(0.45, { balance: -80 }).shadows).toBeGreaterThan(zoneWeights(0.45, {}).shadows);
    const red = hueOffset(0);
    expect(red[0]).toBeGreaterThan(0.5);
    expect(red[1]! < 0 && red[2]! < 0).toBe(true);
  });
});

describe('snapshots', () => {
  it('keep the look under a name, come back as it was, and are written and read with the edits', async () => {
    const { takeSnapshot, withSnapshot, changeSnapshot, sameLook, MAX_SNAPSHOTS } = await import('./photo-edit');
    const warm: Adjustment = { ...blankAdjustment('a1', 'Warm'), warmth: 30 };
    const start = { ...withMarks({ version: 1 as const, adjustments: [warm] }, { rating: 4 }), retouch: [{ x: 0.5, y: 0.5, r: 0.02, sx: 0.6, sy: 0.5 }] };
    const one = takeSnapshot(start, '', 1000);
    expect(one.snapshots?.[0]).toMatchObject({ name: 'Snapshot 1', at: 1000 });
    expect(one.snapshots?.[0]?.look.rating).toBeUndefined();
    const two = takeSnapshot(one, 'Snapshot 1', 2000);
    expect(two.snapshots?.[1]?.name).toBe('Snapshot 1 2');
    const changed = { ...two, adjustments: [], rating: 2 };
    expect(sameLook(changed, two.snapshots![0]!.look)).toBe(false);
    const back = withSnapshot(changed, two.snapshots![0]!);
    expect(sameLook(back, start)).toBe(true);
    expect(back.rating).toBe(2);
    expect(back.snapshots).toHaveLength(2);
    const read = parseEdits(writeEdits(back));
    expect(read.snapshots?.map((s) => s.name)).toEqual(['Snapshot 1', 'Snapshot 1 2']);
    expect(read.snapshots?.[0]?.look.adjustments[0]?.warmth).toBe(30);
    expect(read.snapshots?.[0]?.look.retouch).toHaveLength(1);
    expect(changeSnapshot(read, 1, 'Snapshot 1').snapshots?.[1]?.name).toBe('Snapshot 1 2');
    expect(changeSnapshot(read, 1, 'Black and white').snapshots?.[1]?.name).toBe('Black and white');
    expect(changeSnapshot(changeSnapshot(read, 0, null), 0, null).snapshots).toBeUndefined();
    let full = start as ReturnType<typeof parseEdits>;
    for (let i = 0; i < MAX_SNAPSHOTS + 2; i++) full = takeSnapshot(full, '', i);
    expect(full.snapshots).toHaveLength(MAX_SNAPSHOTS);
    // A snapshot inside a snapshot's look is never read.
    expect(parseEdits(JSON.stringify({ version: 1, adjustments: [], snapshots: [{ name: 'x', at: 0, look: { version: 1, adjustments: [], snapshots: [{ name: 'y', look: {} }] } }] })).snapshots?.[0]?.look.snapshots).toBeUndefined();
  });
});

describe('lens corrections', () => {
  it('keep the middle, keep every edge on the photo, keep lines straight, and are written and read with the edits', async () => {
    const { lensMap, correctLens, lensGain, plainLens, isPlainLens } = await import('./photo-edit');
    const w = 120, h = 80;
    const inside = (m: (x: number, y: number) => [number, number]) => {
      for (let i = 0; i <= 20; i++) for (const [x, y] of [[i * (w - 1) / 20, 0], [i * (w - 1) / 20, h - 1], [0, i * (h - 1) / 20], [w - 1, i * (h - 1) / 20]] as const) {
        const [sx, sy] = m(x, y);
        expect(sx).toBeGreaterThanOrEqual(-0.6); expect(sx).toBeLessThanOrEqual(w - 0.4);
        expect(sy).toBeGreaterThanOrEqual(-0.6); expect(sy).toBeLessThanOrEqual(h - 0.4);
      }
    };
    const plain = lensMap(plainLens(), w, h);
    expect(plain(10, 20)[0]).toBeCloseTo(10); expect(plain(10, 20)[1]).toBeCloseTo(20);
    for (const l of [{ distortion: 80 }, { distortion: -80 }, { vertical: 70 }, { horizontal: -60, distortion: 30 }]) {
      const m = lensMap({ ...plainLens(), ...l }, w, h);
      inside(m);
      const [cx, cy] = m(w / 2 - 0.5, h / 2 - 0.5);
      expect(cx).toBeCloseTo(w / 2 - 0.5, 0); expect(cy).toBeCloseTo(h / 2 - 0.5, 0);
    }
    // Barrel correction (positive) takes the corners from nearer the middle than the edges' middles go.
    const barrel = lensMap({ ...plainLens(), distortion: 80 }, w, h);
    const corner = Math.hypot(barrel(0, 0)[0] - 59.5, barrel(0, 0)[1] - 39.5) / Math.hypot(59.5, 39.5);
    const side = Math.abs(barrel(0, 39.5)[0] - 59.5) / 59.5;
    expect(corner).toBeLessThan(side);
    // A tilt is a true perspective change: points on a straight line stay on one.
    const tilt = lensMap({ ...plainLens(), vertical: 70 }, w, h);
    const [a, b, c] = [tilt(10, 0), tilt(10, 40), tilt(10, 79)];
    expect(Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]))).toBeLessThan(1e-6 * w * h);
    expect(tilt(0, 0)[0]).toBeGreaterThan(tilt(0, 79)[0]);
    // Vignetting brightens the corners and leaves the middle.
    expect(lensGain({ ...plainLens(), vignette: 50 }, 0.1)).toBe(1);
    expect(lensGain({ ...plainLens(), vignette: 50 }, 1)).toBeCloseTo(1.5);
    const grey = new Uint8ClampedArray(w * h * 4).fill(100);
    const out = correctLens(grey, w, h, { ...plainLens(), vignette: 50 });
    expect(out[0]).toBe(150); expect(out[3]).toBe(100);
    expect(out[((h / 2) * w + w / 2) * 4]).toBe(100);
    // Kept with the edits, and only when they change something.
    expect(isPlainLens({ ...plainLens(), midpoint: 90 })).toBe(true);
    const e = { version: 1 as const, adjustments: [], lens: { ...plainLens(), distortion: 20, vertical: -10 } };
    expect(parseEdits(writeEdits(e)).lens).toEqual(e.lens);
    expect(parseEdits(writeEdits({ version: 1, adjustments: [], lens: plainLens() })).lens).toBeUndefined();
    expect(unedited(e)).toBe(false);
    expect(pasteEdits({ version: 1, adjustments: [] }, copyEdits(e, ['crop'])).lens).toEqual(e.lens);
  });
});

describe('retouch spots on a lens-corrected photo', () => {
  it('a place on the corrected picture goes to the photo and back', () => {
    const lens = { distortion: 40, vignette: 0, midpoint: 50, vertical: 20, horizontal: -10 };
    for (const [x, y] of [[0.5, 0.5], [0.1, 0.2], [0.85, 0.7]] as const) {
      const [px, py] = lensToPhoto(lens, 3000, 2000, x, y);
      const [bx, by] = photoToLens(lens, 3000, 2000, px, py);
      expect(Math.abs(bx - x) + Math.abs(by - y)).toBeLessThan(1e-5);
    }
    // Off the middle, the correction moves it.
    const [px] = lensToPhoto(lens, 3000, 2000, 0.1, 0.2);
    expect(Math.abs(px - 0.1)).toBeGreaterThan(0.005);
    // No lens, no change.
    expect(lensToPhoto(undefined, 3000, 2000, 0.3, 0.4)).toEqual([0.3, 0.4]);
  });
});
