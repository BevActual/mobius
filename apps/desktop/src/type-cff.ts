/**
 * Type's CFF table: the outlines of an OpenType font with PostScript outlines (.otf), written from Adobe's CFF spec
 * (Technical Note #5176) and Type 2 charstrings (#5177). Curves stay cubic, as they are drawn in Type, so an .otf keeps
 * the outline exactly where a .ttf has to approximate it with quadratics. One font, no subroutines, no hints.
 */
import { correctDirections, segments, onCurve, type Contour } from './type-format';

class Bytes {
  readonly b: number[] = [];
  u8(v: number): this { this.b.push(v & 0xff); return this; }
  u16(v: number): this { return this.u8(v >> 8).u8(v); }
  u32(v: number): this { return this.u16(Math.floor(v / 0x10000) & 0xffff).u16(v & 0xffff); }
  add(xs: number[]): this { for (const x of xs) this.b.push(x); return this; }
}

/** A whole number as a charstring operand (−32768…32767). */
function csNum(v: number): number[] {
  v = Math.round(v);
  if (v >= -107 && v <= 107) return [v + 139];
  if (v >= 108 && v <= 1131) { const w = v - 108; return [(w >> 8) + 247, w & 0xff]; }
  if (v >= -1131 && v <= -108) { const w = -v - 108; return [(w >> 8) + 251, w & 0xff]; }
  const w = Math.max(-32768, Math.min(32767, v)) & 0xffff;
  return [28, w >> 8, w & 0xff];
}

/** A number as a DICT operand: whole numbers as integers, others as BCD reals. */
function dictNum(v: number): number[] {
  if (Number.isInteger(v)) {
    if (v >= -107 && v <= 107) return [v + 139];
    if (v >= 108 && v <= 1131) { const w = v - 108; return [(w >> 8) + 247, w & 0xff]; }
    if (v >= -1131 && v <= -108) { const w = -v - 108; return [(w >> 8) + 251, w & 0xff]; }
    if (v >= -32768 && v <= 32767) { const w = v & 0xffff; return [28, w >> 8, w & 0xff]; }
    return dictInt32(v);
  }
  const text = String(Number(v.toPrecision(10))).replace('e-', 'c').replace('e+', 'b').replace('e', 'b');
  const nibbles: number[] = [];
  for (const ch of text) nibbles.push(ch === '.' ? 0xa : ch === 'b' ? 0xb : ch === 'c' ? 0xc : ch === '-' ? 0xe : Number(ch));
  nibbles.push(0xf);
  if (nibbles.length % 2) nibbles.push(0xf);
  const out = [30];
  for (let i = 0; i < nibbles.length; i += 2) out.push((nibbles[i]! << 4) | nibbles[i + 1]!);
  return out;
}
/** A 5-byte integer: offsets are written this way so the DICT's size is known before they are. */
const dictInt32 = (v: number): number[] => [29, (v >>> 24) & 0xff, (v >>> 16) & 0xff, (v >>> 8) & 0xff, v & 0xff];

function index(items: number[][]): number[] {
  if (!items.length) return [0, 0];
  const total = items.reduce((s, x) => s + x.length, 0) + 1;
  const off = total < 0x100 ? 1 : total < 0x10000 ? 2 : total < 0x1000000 ? 3 : 4;
  const o = new Bytes().u16(items.length).u8(off);
  let at = 1;
  const put = (v: number): void => { for (let k = off - 1; k >= 0; k -= 1) o.u8((v >>> (8 * k)) & 0xff); };
  put(at);
  for (const x of items) { at += x.length; put(at); }
  for (const x of items) o.add(x);
  return o.b;
}

const ascii = (s: string): number[] => [...s].map((c) => c.charCodeAt(0) & 0x7f);

/** A glyph's charstring: its width first (from nominalWidthX 0), then each contour, anticlockwise as PostScript has it. */
export function charstring(contours: Contour[], advance: number): number[] {
  const out: number[] = [...csNum(advance)];
  let x = 0; let y = 0;
  const to = (px: number, py: number): number[] => { const d = [...csNum(px - x), ...csNum(py - y)]; x = Math.round(px); y = Math.round(py); return d; };
  for (const c of correctDirections(contours.filter((k) => k.some(onCurve) || k.length > 2))) {
    const segs = segments(c);
    if (!segs.length) continue;
    out.push(...to(segs[0]!.from[0], segs[0]!.from[1]), 21); // rmoveto
    segs.forEach((s, i) => {
      const last = i === segs.length - 1;
      if (s.offs.length === 0) {
        // the closing line back to the start is drawn by the next moveto or endchar
        if (!(last && Math.round(s.to[0]) === Math.round(segs[0]!.from[0]) && Math.round(s.to[1]) === Math.round(segs[0]!.from[1]))) out.push(...to(s.to[0], s.to[1]), 5); // rlineto
        return;
      }
      const cubics: Array<[number[], number[], number[]]> = [];
      if (s.offs.length === 2) cubics.push([[s.offs[0]![0], s.offs[0]![1]], [s.offs[1]![0], s.offs[1]![1]], [s.to[0], s.to[1]]]);
      else {
        // quadratic pieces (TrueType's halfway points between control points) as exact cubics
        let from = [s.from[0], s.from[1]];
        s.offs.forEach((q, k) => {
          const next = s.offs[k + 1];
          const end = next ? [(q[0] + next[0]) / 2, (q[1] + next[1]) / 2] : [s.to[0], s.to[1]];
          cubics.push([[from[0]! + (2 / 3) * (q[0] - from[0]!), from[1]! + (2 / 3) * (q[1] - from[1]!)], [end[0]! + (2 / 3) * (q[0] - end[0]!), end[1]! + (2 / 3) * (q[1] - end[1]!)], end]);
          from = end;
        });
      }
      for (const [a, b, e] of cubics) out.push(...to(a[0]!, a[1]!), ...to(b[0]!, b[1]!), ...to(e[0]!, e[1]!), 8); // rrcurveto
    });
  }
  out.push(14); // endchar
  return out;
}

export interface CffGlyph { name: string; advance: number; contours: Contour[] }

/** The CFF table for these glyphs (the first is .notdef), named `psName`. `box` is the font's bounding box. */
export function cffTable(glyphs: CffGlyph[], psName: string, info: { family: string; full: string; weight: string; unitsPerEm: number; box: [number, number, number, number] }): Uint8Array {
  const strings: string[] = [];
  const sid = (s: string): number => { const at = strings.indexOf(s); if (at >= 0) return 391 + at; strings.push(s); return 390 + strings.length; };
  const top: number[] = [];
  const op = (args: number[][], code: number[]): void => { for (const a of args) top.push(...a); top.push(...code); };
  op([dictNum(sid('Version 1.000'))], [0]);
  op([dictNum(sid(info.full))], [2]);
  op([dictNum(sid(info.family))], [3]);
  op([dictNum(sid(info.weight))], [4]);
  if (info.unitsPerEm !== 1000) { const s = 1 / info.unitsPerEm; op([dictNum(s), dictNum(0), dictNum(0), dictNum(s), dictNum(0), dictNum(0)], [12, 7]); }
  op(info.box.map((v) => dictNum(Math.round(v))), [5]);
  const charsetSids = glyphs.slice(1).map((g) => sid(g.name));
  const charStrings = glyphs.map((g) => charstring(g.contours, g.advance));
  const priv = [...dictNum(0), 20, ...dictNum(0), 21]; // defaultWidthX 0, nominalWidthX 0
  // charset (15), CharStrings (17) and Private (18) offsets are filled in below, at a fixed size
  const fixedTop = (charsetAt: number, csAt: number, privAt: number): number[] => [...top, ...dictInt32(charsetAt), 15, ...dictInt32(csAt), 17, ...dictNum(priv.length), ...dictInt32(privAt), 18];

  const header = [1, 0, 4, 4];
  const names = index([ascii(psName)]);
  const stringIndex = (): number[] => index(strings.map(ascii));
  const gsubrs = index([]);
  const charset = new Bytes().u8(0); for (const s of charsetSids) charset.u16(s);
  const charIndex = index(charStrings);
  const sizeOfTop = index([fixedTop(0, 0, 0)]).length;
  const strs = stringIndex();
  const charsetAt = header.length + names.length + sizeOfTop + strs.length + gsubrs.length;
  const csAt = charsetAt + charset.b.length;
  const privAt = csAt + charIndex.length;
  const topIndex = index([fixedTop(charsetAt, csAt, privAt)]);
  return Uint8Array.from([...header, ...names, ...topIndex, ...strs, ...gsubrs, ...charset.b, ...charIndex, ...priv]);
}
