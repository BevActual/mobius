import { describe, expect, it } from 'vitest';
import { areaOf, correctDirections, ellipse, layoutLine, parseFace, pathOf, segments, sideBearings, starterFace, writeFace, type Face } from './type-format';
import { compileTtf, cubicToQuads, postScriptName, ttContour, weightOf } from './type-ttf';
import { glifName, parsePlist, readUfo, writeUfo } from './type-ufo';

const FACE: Face = { ...starterFace(), family: 'Harbour Sans', kerning: [{ left: 'H', right: 'O', value: -30 }] };

describe('Type format', () => {
  it('reads what it writes, one glyph a line', () => {
    const text = writeFace(FACE);
    expect(parseFace(text)).toEqual({ face: FACE });
    expect(text.split('\n').filter((l) => l.includes('"name"'))).toHaveLength(FACE.glyphs.length);
  });
  it('keeps out what a font cannot hold', () => {
    const r = parseFace('{"glyphs":[{"name":"a b","advance":1},{"name":"A","chars":"AA","advance":-5,"contours":[[[0,0],[1,1,"o"],[2,"x"]],[[0,0]]]},{"name":"A"}],"kerning":[{"left":"A","right":"Z","value":5}]}');
    expect(r).toEqual({ face: { version: 1, unitsPerEm: 1000, ascender: 800, descender: -200, xHeight: 500, capHeight: 700, glyphs: [{ name: 'A', chars: 'A', advance: 0, contours: [[[0, 0], [1, 1, 'o']]] }], kerning: [] } });
    expect(parseFace('nope')).toEqual({ problem: 'This typeface is not JSON.' });
  });
  it('is the same new from the host as from the window', async () => {
    const fs = await import('node:fs');
    const source = fs.readFileSync(new URL('../../../crates/mobius-workspace/src/notes.rs', import.meta.url), 'utf8');
    const body = source.slice(source.indexOf('pub fn type_starter'), source.indexOf('.to_owned()', source.indexOf('pub fn type_starter')));
    const text = [...body.matchAll(/^\s*"((?:[^"\\]|\\.)*)",?$/gm)].map((m) => JSON.parse(`"${m[1]}"`) as string).join('');
    expect(text).toBe(writeFace(starterFace()));
  });
  it('reads segments: lines, cubics and quadratics', () => {
    const o = starterFace().glyphs.find((g) => g.name === 'O')!;
    expect(segments(o.contours[0]!).map((s) => s.offs.length)).toEqual([2, 2, 2, 2]);
    expect(pathOf([[[0, 0], [100, 0], [100, 100, 'o']]])).toBe('M0 0L100 0Q100 100 0 0Z');
    // all control points: TrueType's halfway points
    expect(segments([[0, 0, 'o'], [10, 0, 'o'], [10, 10, 'o'], [0, 10, 'o']])).toHaveLength(4);
  });
  it('turns outlines anticlockwise and holes clockwise', () => {
    const fixed = correctDirections([ellipse(0, 0, 100, 100, true), ellipse(0, 0, 50, 50)]);
    expect(areaOf(fixed[0]!)).toBeGreaterThan(0);
    expect(areaOf(fixed[1]!)).toBeLessThan(0);
  });
  it('lays a line out with kerning and finds side bearings', () => {
    expect(layoutLine(FACE, 'HOx H').map((p) => [p.glyph.name, p.x])).toEqual([['H', 0], ['O', 670], ['space', 1430], ['H', 1690]]);
    expect(sideBearings(FACE.glyphs[1]!)).toEqual({ left: 80, right: 80 });
  });
});

describe('Type TrueType export', () => {
  it('turns a cubic into quadratics that stay close', () => {
    const quads = cubicToQuads([0, 0], [0, 552], [448, 1000], [1000, 1000]);
    expect(quads.length).toBeGreaterThan(1);
    expect(quads[quads.length - 1]![1]).toEqual([1000, 1000]);
    expect(cubicToQuads([0, 0], [10, 0], [20, 0], [30, 0])).toHaveLength(1);
  });
  it('writes contours clockwise with whole numbers', () => {
    const tt = ttContour(ellipse(0, 0, 100, 100));
    let a = 0;
    tt.forEach((p, i) => { const q = tt[(i + 1) % tt.length]!; a += p.x * q.y - q.x * p.y; });
    expect(a).toBeLessThan(0);
    expect(tt.every((p) => Number.isInteger(p.x) && Number.isInteger(p.y))).toBe(true);
  });
  it('writes a font with the tables an installer needs and right checksums', () => {
    const { bytes, problems } = compileTtf(FACE, 'Harbour Sans', Date.UTC(2026, 11, 9));
    expect(problems).toEqual([]);
    const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const n = v.getUint16(4);
    const tags = Array.from({ length: n }, (_, i) => String.fromCharCode(...bytes.slice(12 + i * 16, 16 + i * 16)));
    expect(tags).toEqual(['GPOS', 'OS/2', 'cmap', 'glyf', 'head', 'hhea', 'hmtx', 'kern', 'loca', 'maxp', 'name', 'post']);
    let sum = 0;
    for (let i = 0; i < bytes.length; i += 4) sum = (sum + v.getUint32(i)) >>> 0;
    expect(sum).toBe(0xb1b0afba);
    const head = v.getUint32(12 + tags.indexOf('head') * 16 + 8);
    expect(v.getUint32(head + 12)).toBe(0x5f0f3cf5);
    expect(v.getUint16(head + 18)).toBe(1000);
    const maxp = v.getUint32(12 + tags.indexOf('maxp') * 16 + 8);
    expect(v.getUint16(maxp + 4)).toBe(FACE.glyphs.length + 1); // .notdef first
  });
  it('names fonts as installers expect', () => {
    expect(postScriptName('Harbour Sans', 'Semi Bold')).toBe('HarbourSans-SemiBold');
    expect(weightOf('Semi Bold')).toBe(600);
    expect(weightOf('Bold Italic')).toBe(700);
    expect(weightOf('Regular')).toBe(400);
  });
});

describe('Type UFO', () => {
  it('writes UFO 3 and reads it back the same', () => {
    const files = writeUfo(FACE, 'Harbour Sans');
    expect(Object.keys(files).sort()).toEqual(['fontinfo.plist', 'glyphs/H_.glif', 'glyphs/O_.glif', 'glyphs/contents.plist', 'glyphs/n.glif', 'glyphs/o.glif', 'glyphs/space.glif', 'kerning.plist', 'layercontents.plist', 'lib.plist', 'metainfo.plist']);
    expect(files['glyphs/O_.glif']).toContain('type="curve" smooth="yes"');
    expect(parsePlist(files['fontinfo.plist']!)).toMatchObject({ familyName: 'Harbour Sans', unitsPerEm: 1000 });
    const back = readUfo(files);
    expect(back).toEqual({ face: { ...FACE, style: 'Regular' }, family: 'Harbour Sans', problems: [] });
  });
  it('names glyph files as UFO does', () => {
    const taken = new Set<string>();
    expect(glifName('A', taken)).toBe('A_.glif');
    expect(glifName('a', taken)).toBe('a.glif');
    expect(glifName('.notdef', taken)).toBe('_notdef.glif');
    expect(glifName('con', taken)).toBe('_con.glif');
    expect(glifName('a', taken)).toBe('a000000000000001.glif');
  });
  it('reads components, kerning groups and TrueType curves', () => {
    const plist = (body: string): string => `<?xml version="1.0"?><plist version="1.0">${body}</plist>`;
    const files: Record<string, string> = {
      'metainfo.plist': plist('<dict><key>formatVersion</key><integer>3</integer></dict>'),
      'fontinfo.plist': plist('<dict><key>familyName</key><string>Tide &amp; Sea</string><key>unitsPerEm</key><integer>2048</integer></dict>'),
      'glyphs/contents.plist': plist('<dict><key>a</key><string>a.glif</string><key>b</key><string>b.glif</string></dict>'),
      'glyphs/a.glif': '<glyph name="a" format="2"><advance width="500"/><unicode hex="0061"/><outline><contour><point x="0" y="0" type="line"/><point x="100" y="0"/><point x="100" y="100"/><point x="0" y="100" type="qcurve"/></contour></outline></glyph>',
      'glyphs/b.glif': '<glyph name="b" format="2"><advance width="600"/><outline><component base="a" xOffset="10"/></outline></glyph>',
      'groups.plist': plist('<dict><key>public.kern1.round</key><array><string>a</string><string>b</string></array></dict>'),
      'kerning.plist': plist('<dict><key>public.kern1.round</key><dict><key>a</key><integer>-20</integer></dict><key>b</key><dict><key>a</key><integer>-5</integer></dict></dict>'),
    };
    const r = readUfo(files);
    if (!('face' in r)) throw new Error(r.problem);
    expect(r.family).toBe('Tide & Sea');
    expect(r.face.unitsPerEm).toBe(2048);
    expect(r.face.glyphs[0]!.contours[0]).toEqual([[0, 0], [100, 0, 'o'], [100, 50, 's'], [100, 100, 'o'], [0, 100]]);
    expect(r.face.glyphs[1]!.contours[0]![0]).toEqual([10, 0]);
    expect(r.face.kerning).toEqual([{ left: 'a', right: 'a', value: -20 }, { left: 'b', right: 'a', value: -5 }]);
    expect(readUfo({})).toEqual({ problem: 'This folder is not a UFO: it has no metainfo.plist.' });
  });
});
