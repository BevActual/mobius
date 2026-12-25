/**
 * Type's font compiler: a typeface (type-format.ts) to a TrueType font (.ttf) that installs on Windows, macOS and
 * Linux and loads in a browser. Written from the OpenType spec (https://learn.microsoft.com/typography/opentype/spec/),
 * no font library. Tables: head, hhea, maxp, OS/2, hmtx, cmap (formats 4 and 12), loca, glyf, name, post, GPOS
 * (pair kerning) and kern (for older programs). Curves are cubic in Type and quadratic in TrueType, so each cubic
 * becomes as many quadratics as it takes to stay within a font unit; contours turn clockwise for TrueType.
 */
import { correctDirections, flatten, outlineOf, segments, onCurve, type Contour, type Face, type Pt } from './type-format';
import { cffTable } from './type-cff';

class Out {
  private buf = new Uint8Array(256);
  len = 0;
  private room(n: number): void {
    if (this.len + n <= this.buf.length) return;
    const b = new Uint8Array(Math.max(this.buf.length * 2, this.len + n));
    b.set(this.buf.subarray(0, this.len)); this.buf = b;
  }
  u8(v: number): this { this.room(1); this.buf[this.len++] = v & 0xff; return this; }
  u16(v: number): this { return this.u8(v >> 8).u8(v); }
  i16(v: number): this { return this.u16(v < 0 ? v + 0x10000 : v); }
  u32(v: number): this { return this.u16(Math.floor(v / 0x10000) & 0xffff).u16(v & 0xffff); }
  tag(t: string): this { for (let i = 0; i < 4; i += 1) this.u8(t.charCodeAt(i)); return this; }
  bytes(b: Uint8Array): this { this.room(b.length); this.buf.set(b, this.len); this.len += b.length; return this; }
  pad4(): this { while (this.len % 4) this.u8(0); return this; }
  set16(at: number, v: number): void { this.buf[at] = (v >> 8) & 0xff; this.buf[at + 1] = v & 0xff; }
  done(): Uint8Array { return this.buf.slice(0, this.len); }
}

type Q = { x: number; y: number; on: boolean };
const lerp = (a: number[], b: number[], t: number): number[] => [a[0]! + (b[0]! - a[0]!) * t, a[1]! + (b[1]! - a[1]!) * t];

/** One cubic as quadratic pieces within `tol` font units: [control, end] pairs. */
export function cubicToQuads(p0: number[], c1: number[], c2: number[], p3: number[], tol = 1): Array<[number[], number[]]> {
  const d = Math.hypot(p3[0]! - 3 * c2[0]! + 3 * c1[0]! - p0[0]!, p3[1]! - 3 * c2[1]! + 3 * c1[1]! - p0[1]!);
  let n = 1;
  while (n < 32 && (Math.sqrt(3) / 36) * d / (n * n * n) > tol) n += 1;
  const out: Array<[number[], number[]]> = [];
  let [a, b, c, e] = [p0, c1, c2, p3];
  for (let i = 0; i < n; i += 1) {
    const t = 1 / (n - i);
    // split the rest at t: the first part is this piece
    const ab = lerp(a, b, t); const bc = lerp(b, c, t); const ce = lerp(c, e, t);
    const abc = lerp(ab, bc, t); const bce = lerp(bc, ce, t); const m = lerp(abc, bce, t);
    const piece = [a, ab, abc, m];
    const q = [(3 * (piece[1]![0]! + piece[2]![0]!) - piece[0]![0]! - piece[3]![0]!) / 4, (3 * (piece[1]![1]! + piece[2]![1]!) - piece[0]![1]! - piece[3]![1]!) / 4];
    out.push([q, m]);
    [a, b, c, e] = [m, bce, ce, e];
  }
  return out;
}

/** A contour as TrueType points, clockwise, whole numbers. */
export function ttContour(c: Contour): Q[] {
  const segs = segments([c[0]!, ...c.slice(1).reverse()]); // clockwise for TrueType
  const out: Q[] = [];
  const r = (v: number): number => Math.round(v);
  for (const s of segs) {
    out.push({ x: r(s.from[0]), y: r(s.from[1]), on: true });
    if (s.offs.length === 2) {
      const xy = (p: Pt): number[] => [p[0], p[1]];
      const quads = cubicToQuads(xy(s.from), xy(s.offs[0]!), xy(s.offs[1]!), xy(s.to));
      quads.forEach(([q, e], i) => {
        out.push({ x: r(q[0]!), y: r(q[1]!), on: false });
        if (i < quads.length - 1) out.push({ x: r(e[0]!), y: r(e[1]!), on: true });
      });
    } else for (const p of s.offs) out.push({ x: r(p[0]), y: r(p[1]), on: false });
  }
  // drop an on-point equal to the one before it (zero-length lines)
  return out.filter((p, i) => { const q = out[(i - 1 + out.length) % out.length]!; return !(out.length > 1 && p.on && q.on && p.x === q.x && p.y === q.y); });
}

function glyfOf(contours: Contour[]): { data: Uint8Array; points: number; contours: number; box: { xMin: number; yMin: number; xMax: number; yMax: number } | null } {
  const tt = correctDirections(contours.filter((c) => c.some(onCurve) || c.length > 2)).map(ttContour).filter((c) => c.length >= 2);
  if (!tt.length) return { data: new Uint8Array(0), points: 0, contours: 0, box: null };
  const all = tt.flat();
  const box = { xMin: Math.min(...all.map((p) => p.x)), yMin: Math.min(...all.map((p) => p.y)), xMax: Math.max(...all.map((p) => p.x)), yMax: Math.max(...all.map((p) => p.y)) };
  const o = new Out();
  o.i16(tt.length).i16(box.xMin).i16(box.yMin).i16(box.xMax).i16(box.yMax);
  let end = -1;
  for (const c of tt) { end += c.length; o.u16(end); }
  o.u16(0); // no instructions
  const flags: number[] = []; const xs = new Out(); const ys = new Out();
  let px = 0; let py = 0;
  for (const p of all) {
    let f = p.on ? 1 : 0;
    const dx = p.x - px; const dy = p.y - py;
    if (dx === 0) f |= 0x10; else if (Math.abs(dx) < 256) { f |= 0x02; if (dx > 0) f |= 0x10; xs.u8(Math.abs(dx)); } else xs.i16(dx);
    if (dy === 0) f |= 0x20; else if (Math.abs(dy) < 256) { f |= 0x04; if (dy > 0) f |= 0x20; ys.u8(Math.abs(dy)); } else ys.i16(dy);
    flags.push(f); px = p.x; py = p.y;
  }
  for (const f of flags) o.u8(f);
  o.bytes(xs.done()).bytes(ys.done());
  while (o.len % 4) o.u8(0);
  return { data: o.done(), points: all.length, contours: tt.length, box };
}

const notdef = (f: Face): Contour[] => {
  const w = Math.round(f.unitsPerEm * 0.5); const h = f.capHeight > 0 ? f.capHeight : Math.round(f.unitsPerEm * 0.7);
  const m = Math.round(f.unitsPerEm * 0.05); const t = Math.max(1, Math.round(f.unitsPerEm * 0.05));
  const box = (x0: number, y0: number, x1: number, y1: number): Contour => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
  return [box(m, 0, m + w, h), box(m + w - t, t, m + t, h - t) as Pt[]];
};

function checksum(b: Uint8Array): number {
  let sum = 0;
  for (let i = 0; i < b.length; i += 4) sum = (sum + (((b[i] ?? 0) << 24) >>> 0) + ((b[i + 1] ?? 0) << 16) + ((b[i + 2] ?? 0) << 8) + (b[i + 3] ?? 0)) >>> 0;
  return sum;
}

const WEIGHTS: Array<[RegExp, number]> = [[/thin|hairline/i, 100], [/extra ?light|ultra ?light/i, 200], [/light/i, 300], [/medium/i, 500], [/semi ?bold|demi ?bold/i, 600], [/extra ?bold|ultra ?bold/i, 800], [/black|heavy/i, 900], [/bold/i, 700]];
export function weightOf(style: string): number { return WEIGHTS.find(([re]) => re.test(style))?.[1] ?? 400; }
/** The PostScript name: printable ASCII, no spaces or brackets, at most 63 long. */
export function postScriptName(family: string, style: string): string {
  const clean = (s: string): string => s.replace(/[^\x21-\x7e]|[[\](){}<>/%]/g, '');
  return `${clean(family) || 'Untitled'}-${clean(style) || 'Regular'}`.slice(0, 63);
}

export interface Compiled { bytes: Uint8Array; problems: string[] }

/** The outline's true bounds (curves followed, not their control points), whole numbers. */
function curveBox(contours: Contour[]): { xMin: number; yMin: number; xMax: number; yMax: number } | null {
  const pts = contours.flatMap((c) => flatten(c, 16));
  if (!pts.length) return null;
  const xs = pts.map((p) => p[0]); const ys = pts.map((p) => p[1]);
  return { xMin: Math.floor(Math.min(...xs)), yMin: Math.floor(Math.min(...ys)), xMax: Math.ceil(Math.max(...xs)), yMax: Math.ceil(Math.max(...ys)) };
}

/** The typeface as an OpenType font with PostScript (CFF) outlines, an .otf: cubic curves kept as drawn. */
export function compileOtf(face: Face, family: string, when = Date.now()): Compiled {
  return compileTtf(face, family, when, 'otf');
}

/** The typeface as a .ttf (or, with `kind` 'otf', an .otf). `when` sets the font's created/modified dates (ms since 1970). */
export function compileTtf(face: Face, family: string, when = Date.now(), kind: 'ttf' | 'otf' = 'ttf'): Compiled {
  const otf = kind === 'otf';
  const problems: string[] = [];
  const style = face.style || 'Regular';
  const upm = face.unitsPerEm;
  const own = face.glyphs.find((g) => g.name === '.notdef');
  const glyphs = [own ?? { name: '.notdef', advance: Math.round(upm * 0.6), contours: notdef(face) }, ...face.glyphs.filter((g) => g !== own)];
  if (glyphs.length > 65535) throw new Error('A font holds at most 65,535 glyphs.');
  const gid = new Map(glyphs.map((g, i) => [g.name, i]));
  const outlines = glyphs.map((g) => outlineOf(face, g));
  const built = otf ? outlines.map((c) => ({ data: new Uint8Array(0), points: 0, contours: 0, box: curveBox(c) })) : outlines.map((c) => glyfOf(c));

  // glyf + loca (TrueType outlines only)
  const glyf = new Out(); const loca = new Out();
  if (!otf) {
    for (const b of built) { loca.u32(glyf.len); glyf.bytes(b.data); }
    loca.u32(glyf.len);
  }
  const boxes = built.map((b) => b.box).filter((b): b is NonNullable<typeof b> => !!b);
  const all = boxes.length ? { xMin: Math.min(...boxes.map((b) => b.xMin)), yMin: Math.min(...boxes.map((b) => b.yMin)), xMax: Math.max(...boxes.map((b) => b.xMax)), yMax: Math.max(...boxes.map((b) => b.yMax)) } : { xMin: 0, yMin: 0, xMax: 0, yMax: 0 };

  // cmap
  const map = new Map<number, number>();
  glyphs.forEach((g, i) => { for (const ch of g.chars ?? '') { const cp = ch.codePointAt(0)!; if (map.has(cp)) problems.push(`"${ch}" is drawn by more than one glyph; the first is used.`); else map.set(cp, i); } });
  const codes = [...map.keys()].sort((a, b) => a - b);
  const bmp = codes.filter((c) => c <= 0xffff && !(c >= 0xd800 && c <= 0xdfff));
  const segs: Array<{ start: number; end: number; delta: number }> = [];
  for (const c of bmp) {
    const g = map.get(c)!; const last = segs[segs.length - 1];
    if (last && last.end === c - 1 && ((last.delta + c) & 0xffff) === g) last.end = c; else segs.push({ start: c, end: c, delta: (g - c) & 0xffff });
  }
  if (!segs.length || segs[segs.length - 1]!.end !== 0xffff) segs.push({ start: 0xffff, end: 0xffff, delta: 1 });
  const segX2 = segs.length * 2; const ePow = Math.floor(Math.log2(segs.length)); const sr = 2 * 2 ** ePow;
  const f4 = new Out();
  f4.u16(4).u16(16 + segs.length * 8).u16(0).u16(segX2).u16(sr).u16(ePow).u16(segX2 - sr);
  for (const s of segs) f4.u16(s.end);
  f4.u16(0);
  for (const s of segs) f4.u16(s.start);
  for (const s of segs) f4.u16(s.delta);
  for (const _ of segs) f4.u16(0);
  const wide = codes.some((c) => c > 0xffff);
  const f12 = new Out();
  if (wide) {
    const groups: Array<[number, number, number]> = [];
    for (const c of codes) { const g = map.get(c)!; const last = groups[groups.length - 1]; if (last && last[1] === c - 1 && last[2] + (c - last[0]) === g) last[1] = c; else groups.push([c, c, g]); }
    f12.u16(12).u16(0).u32(16 + groups.length * 12).u32(0).u32(groups.length);
    for (const [a, b, g] of groups) f12.u32(a).u32(b).u32(g);
  }
  const cmap = new Out();
  const subs = wide ? 4 : 2;
  cmap.u16(0).u16(subs);
  const o4 = 4 + subs * 8; const o12 = o4 + f4.len;
  cmap.u16(0).u16(3).u32(o4);
  if (wide) cmap.u16(0).u16(4).u32(o12);
  cmap.u16(3).u16(1).u32(o4);
  if (wide) cmap.u16(3).u16(10).u32(o12);
  cmap.bytes(f4.done()); if (wide) cmap.bytes(f12.done());

  // hmtx, hhea
  const hmtx = new Out();
  let minL = 0; let minR = 0; let maxExt = 0; let maxAdv = 0; let first = true;
  glyphs.forEach((g, i) => {
    const b = built[i]!.box; const lsb = b ? b.xMin : 0;
    hmtx.u16(g.advance).i16(lsb);
    maxAdv = Math.max(maxAdv, g.advance);
    if (b) {
      if (first) { minL = lsb; minR = g.advance - b.xMax; maxExt = b.xMax; first = false; }
      minL = Math.min(minL, lsb); minR = Math.min(minR, g.advance - b.xMax); maxExt = Math.max(maxExt, b.xMax);
    }
  });
  const hhea = new Out();
  hhea.u32(0x00010000).i16(face.ascender).i16(face.descender).i16(Math.round(upm * 0.2)).u16(maxAdv).i16(minL).i16(minR).i16(maxExt)
    .i16(1).i16(0).i16(0).i16(0).i16(0).i16(0).i16(0).i16(0).u16(glyphs.length);

  // maxp
  const maxp = new Out();
  if (otf) maxp.u32(0x00005000).u16(glyphs.length);
  else maxp.u32(0x00010000).u16(glyphs.length).u16(Math.max(0, ...built.map((b) => b.points))).u16(Math.max(0, ...built.map((b) => b.contours)))
    .u16(0).u16(0).u16(2).u16(0).u16(0).u16(0).u16(0).u16(0).u16(0).u16(0).u16(0);

  // head (checkSumAdjustment filled in at the end)
  const italic = /italic|oblique/i.test(style); const weight = weightOf(style); const bold = weight >= 700;
  const secs = Math.floor(when / 1000) + 2082844800; // since 1904
  const head = new Out();
  head.u32(0x00010000).u32(0x00010000).u32(0).u32(0x5f0f3cf5).u16(0x0003).u16(upm)
    .u32(Math.floor(secs / 2 ** 32)).u32(secs >>> 0).u32(Math.floor(secs / 2 ** 32)).u32(secs >>> 0)
    .i16(all.xMin).i16(all.yMin).i16(all.xMax).i16(all.yMax).u16((bold ? 1 : 0) | (italic ? 2 : 0)).u16(8).i16(2).i16(1).i16(0);

  // OS/2 version 4
  const drawn = glyphs.filter((g, i) => g.advance > 0 && i > 0);
  const avg = drawn.length ? Math.round(drawn.reduce((s, g) => s + g.advance, 0) / drawn.length) : Math.round(upm / 2);
  const os2 = new Out();
  const sub = Math.round(upm * 0.65); const subOff = Math.round(upm * 0.14); const supOff = Math.round(upm * 0.48);
  os2.u16(4).i16(avg).u16(weight).u16(5).u16(0)
    .i16(sub).i16(Math.round(upm * 0.6)).i16(0).i16(subOff).i16(sub).i16(Math.round(upm * 0.6)).i16(0).i16(supOff)
    .i16(Math.round(upm * 0.05)).i16(Math.round(face.xHeight * 0.55)).i16(0);
  for (let i = 0; i < 10; i += 1) os2.u8(0);
  const r1 = (codes.some((c) => c < 0x80) ? 1 : 0) | (codes.some((c) => c >= 0x80 && c <= 0xff) ? 2 : 0);
  os2.u32(r1).u32(0).u32(0).u32(0).tag('MOBS');
  const sel = (italic ? 1 : 0) | (bold ? 0x20 : 0) | (!italic && !bold ? 0x40 : 0) | 0x80;
  os2.u16(sel).u16(bmp.length ? Math.min(bmp[0]!, 0xffff) : 0).u16(bmp.length ? Math.min(bmp[bmp.length - 1]!, 0xffff) : 0)
    .i16(face.ascender).i16(face.descender).i16(Math.round(upm * 0.2))
    .u16(Math.max(0, face.ascender, all.yMax)).u16(Math.max(0, -face.descender, -all.yMin))
    .u32(1).u32(0).i16(face.xHeight).i16(face.capHeight).u16(0).u16(32).u16(face.kerning.length ? 2 : 1);

  // name
  const version = 'Version 1.000';
  const ps = postScriptName(family, style);
  const full = style === 'Regular' ? family : `${family} ${style}`;
  const names: Array<[number, string]> = [[1, family], [2, style], [3, `1.000;MOBS;${ps}`], [4, full], [5, version], [6, ps]];
  const name = new Out(); const strs = new Out();
  name.u16(0).u16(names.length).u16(6 + names.length * 12);
  for (const [id, text] of names) {
    const start = strs.len;
    for (let i = 0; i < text.length; i += 1) strs.u16(text.charCodeAt(i));
    name.u16(3).u16(1).u16(0x409).u16(id).u16(strs.len - start).u16(start);
  }
  name.bytes(strs.done());

  // post version 3 (no glyph names)
  const post = new Out();
  post.u32(0x00030000).u32(0).i16(-Math.round(upm * 0.1)).i16(Math.round(upm * 0.05)).u32(0).u32(0).u32(0).u32(0).u32(0);

  // kerning, as GPOS pair positioning and as an old kern table
  const pairs = face.kerning.filter((k) => k.value !== 0 && gid.has(k.left) && gid.has(k.right))
    .map((k) => ({ l: gid.get(k.left)!, r: gid.get(k.right)!, v: k.value })).sort((a, b) => a.l - b.l || a.r - b.r);
  const tables: Array<[string, Uint8Array]> = [
    ['OS/2', os2.done()], ['cmap', cmap.done()], ['head', head.done()], ['hhea', hhea.done()],
    ['hmtx', hmtx.done()], ['maxp', maxp.done()], ['name', name.done()], ['post', post.done()],
  ];
  if (otf) {
    tables.push(['CFF ', cffTable(glyphs.map((g, i) => ({ name: g.name, advance: g.advance, contours: outlines[i]! })), ps, { family, full, weight: weight >= 700 ? 'Bold' : 'Regular', unitsPerEm: upm, box: [all.xMin, all.yMin, all.xMax, all.yMax] })]);
  } else tables.push(['glyf', glyf.done()], ['loca', loca.done()]);
  if (pairs.length) {
    const gpos = gposOf(pairs);
    if (gpos) tables.push(['GPOS', gpos]); else problems.push('There are too many kerning pairs for one font; kerning was left out.');
    if (pairs.length <= 10000) {
      const kern = new Out();
      kern.u16(0).u16(1).u16(0).u16(14 + pairs.length * 6).u16(0x0001);
      const ep = Math.floor(Math.log2(pairs.length)); const srch = 6 * 2 ** ep;
      kern.u16(pairs.length).u16(srch).u16(ep).u16(pairs.length * 6 - srch);
      for (const p of pairs) kern.u16(p.l).u16(p.r).i16(p.v);
      tables.push(['kern', kern.done()]);
    }
  }
  tables.sort((a, b) => (a[0] < b[0] ? -1 : 1));

  const font = new Out();
  const n = tables.length; const ep = Math.floor(Math.log2(n)); const srch = 16 * 2 ** ep;
  font.u32(otf ? 0x4f54544f : 0x00010000).u16(n).u16(srch).u16(ep).u16(n * 16 - srch);
  let at = 12 + n * 16;
  let headAt = 0;
  for (const [t, data] of tables) {
    font.tag(t).u32(checksum(data)).u32(at).u32(data.length);
    if (t === 'head') headAt = at;
    at += Math.ceil(data.length / 4) * 4;
  }
  for (const [, data] of tables) font.bytes(data).pad4();
  const bytes = font.done();
  const adj = (0xb1b0afba - checksum(bytes)) >>> 0;
  bytes[headAt + 8] = adj >>> 24; bytes[headAt + 9] = (adj >>> 16) & 0xff; bytes[headAt + 10] = (adj >>> 8) & 0xff; bytes[headAt + 11] = adj & 0xff;
  return { bytes, problems };
}

/** GPOS with one 'kern' feature for the default script and Latin: a pair-adjustment lookup, format 1. */
function gposOf(pairs: Array<{ l: number; r: number; v: number }>): Uint8Array | null {
  const firsts = [...new Set(pairs.map((p) => p.l))];
  const pp = new Out();
  pp.u16(1).u16(0).u16(0x0004).u16(0).u16(firsts.length);
  const setsAt = pp.len; for (const _ of firsts) pp.u16(0);
  const covAt = pp.len;
  pp.set16(2, covAt);
  pp.u16(1).u16(firsts.length); for (const g of firsts) pp.u16(g);
  firsts.forEach((g, i) => {
    if (pp.len > 0xffff) return;
    pp.set16(setsAt + i * 2, pp.len);
    const mine = pairs.filter((p) => p.l === g);
    pp.u16(mine.length); for (const p of mine) pp.u16(p.r).i16(p.v);
  });
  const sub = pp.done();
  if (sub.length > 0xffff - 64) return null;
  const o = new Out();
  // header: scriptList at 10, featureList, lookupList
  const script = new Out();
  // ScriptList: 2 records (DFLT, latn) sharing one Script table
  script.u16(2).tag('DFLT').u16(14).tag('latn').u16(14);
  script.u16(4).u16(0); // Script: default LangSys at +4, no others
  script.u16(0).u16(0xffff).u16(1).u16(0); // LangSys: feature 0
  const feature = new Out();
  feature.u16(1).tag('kern').u16(8).u16(0).u16(1).u16(0);
  const lookup = new Out();
  lookup.u16(1).u16(4).u16(2).u16(0).u16(1).u16(8).bytes(sub);
  const sAt = 10; const fAt = sAt + script.len; const lAt = fAt + feature.len;
  o.u16(1).u16(0).u16(sAt).u16(fAt).u16(lAt).bytes(script.done()).bytes(feature.done()).bytes(lookup.done());
  return o.done();
}

