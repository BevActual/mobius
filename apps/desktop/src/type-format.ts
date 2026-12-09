/**
 * Type (docs/design/new-apps.md): a typeface is `type/<folder>/<family>.json`; what it exports (a .ttf, a UFO
 * folder) goes beside it in `<family> files/`. Format, for people and for Mobius (docs/agent/type.md):
 *
 *   { "version": 1, "family": "Harbour Sans", "style": "Regular",
 *     "unitsPerEm": 1000, "ascender": 800, "descender": -200, "xHeight": 500, "capHeight": 700,
 *     "glyphs": [ { "name": "H", "chars": "H", "advance": 700, "contours": [ [[80,0],[170,0],[170,700],[80,700]] ] } ],
 *     "kerning": [ { "left": "A", "right": "V", "value": -80 } ] }
 *
 * Units are font units, y up from the baseline. A contour is closed; its points are `[x, y]` (a corner on the
 * outline), `[x, y, "s"]` (a smooth point on the outline) or `[x, y, "o"]` (a control point off it). Between two
 * points on the outline: no control points is a straight line, two is a cubic curve, one is a quadratic curve.
 * Outer contours go anticlockwise and holes clockwise (as in UFO and PostScript); `correctDirections` puts them so.
 * `family` may be left out: the file's name is used. Glyph names are unique, with no spaces.
 */

export type Kind = 'c' | 's' | 'o';
/** A point: x, y and, when not a corner on the outline, its kind. */
export type Pt = [number, number] | [number, number, 's' | 'o'];
export type Contour = Pt[];
export interface Glyph { name: string; chars?: string; advance: number; contours: Contour[] }
export interface Kern { left: string; right: string; value: number }
export interface Face {
  version: 1; family?: string; style?: string;
  unitsPerEm: number; ascender: number; descender: number; xHeight: number; capHeight: number;
  glyphs: Glyph[]; kerning: Kern[];
}

export const kindOf = (p: Pt): Kind => (p[2] === 's' ? 's' : p[2] === 'o' ? 'o' : 'c');
export const onCurve = (p: Pt): boolean => p[2] !== 'o';
const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
const clampInt = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, Math.round(v)));
/** Glyph names as fonts allow them: printable ASCII with no spaces, at most 63 long. */
export const nameOk = (n: string): boolean => /^[\x21-\x7e]{1,63}$/.test(n);

export function parseFace(text: string): { face: Face } | { problem: string } {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { return { problem: 'This typeface is not JSON.' }; }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { problem: 'This typeface is not a JSON object.' };
  const r = raw as Record<string, unknown>;
  const upm = clampInt(num(r.unitsPerEm) ?? 1000, 16, 16384);
  const face: Face = {
    version: 1,
    unitsPerEm: upm,
    ascender: clampInt(num(r.ascender) ?? upm * 0.8, -32768, 32767),
    descender: clampInt(num(r.descender) ?? -upm * 0.2, -32768, 32767),
    xHeight: clampInt(num(r.xHeight) ?? upm * 0.5, -32768, 32767),
    capHeight: clampInt(num(r.capHeight) ?? upm * 0.7, -32768, 32767),
    glyphs: [], kerning: [],
  };
  if (typeof r.family === 'string' && r.family.trim()) face.family = r.family.trim().slice(0, 63);
  if (typeof r.style === 'string' && r.style.trim()) face.style = r.style.trim().slice(0, 63);
  const seen = new Set<string>();
  for (const g of Array.isArray(r.glyphs) ? r.glyphs : []) {
    if (!g || typeof g !== 'object') continue;
    const o = g as Record<string, unknown>;
    const name = typeof o.name === 'string' ? o.name.trim() : '';
    if (!nameOk(name) || seen.has(name)) continue;
    seen.add(name);
    const contours: Contour[] = [];
    for (const c of Array.isArray(o.contours) ? o.contours : []) {
      if (!Array.isArray(c)) continue;
      const pts = c.flatMap((p): Pt[] => {
        if (!Array.isArray(p)) return [];
        const x = num(p[0]); const y = num(p[1]);
        if (x === undefined || y === undefined) return [];
        const k = p[2];
        return [k === 's' || k === 'o' ? [Math.round(x), Math.round(y), k] : [Math.round(x), Math.round(y)]];
      });
      if (pts.length >= 2) contours.push(pts);
    }
    const glyph: Glyph = { name, advance: clampInt(num(o.advance) ?? upm / 2, 0, 65535), contours };
    if (typeof o.chars === 'string' && o.chars) glyph.chars = [...new Set([...o.chars])].join('');
    face.glyphs.push(glyph);
  }
  const pairs = new Set<string>();
  for (const k of Array.isArray(r.kerning) ? r.kerning : []) {
    if (!k || typeof k !== 'object') continue;
    const o = k as Record<string, unknown>;
    const left = typeof o.left === 'string' ? o.left : ''; const right = typeof o.right === 'string' ? o.right : '';
    const value = num(o.value);
    if (!seen.has(left) || !seen.has(right) || value === undefined || pairs.has(`${left} ${right}`)) continue;
    pairs.add(`${left} ${right}`);
    face.kerning.push({ left, right, value: clampInt(value, -32768, 32767) });
  }
  return { face };
}

/** The typeface's file text: one glyph and one kerning pair a line, so a change reads as one line in history. */
export function writeFace(f: Face): string {
  const head = [`"version": 1`];
  if (f.family) head.push(`"family": ${JSON.stringify(f.family)}`);
  if (f.style) head.push(`"style": ${JSON.stringify(f.style)}`);
  head.push(`"unitsPerEm": ${f.unitsPerEm}`, `"ascender": ${f.ascender}`, `"descender": ${f.descender}`, `"xHeight": ${f.xHeight}`, `"capHeight": ${f.capHeight}`);
  const list = (xs: unknown[]): string => (xs.length ? `[\n${xs.map((x) => `    ${JSON.stringify(x)}`).join(',\n')}\n  ]` : '[]');
  return `{\n  ${head.join(',\n  ')},\n  "glyphs": ${list(f.glyphs)},\n  "kerning": ${list(f.kerning)}\n}\n`;
}

const K = 0.5523; // a quarter circle as one cubic
/** An ellipse as a contour: anticlockwise unless `hole`. */
export function ellipse(cx: number, cy: number, rx: number, ry: number, hole = false): Contour {
  const r = (v: number): number => Math.round(v);
  const c: Contour = [
    [r(cx), r(cy - ry), 's'], [r(cx + rx * K), r(cy - ry), 'o'], [r(cx + rx), r(cy - ry * K), 'o'],
    [r(cx + rx), r(cy), 's'], [r(cx + rx), r(cy + ry * K), 'o'], [r(cx + rx * K), r(cy + ry), 'o'],
    [r(cx), r(cy + ry), 's'], [r(cx - rx * K), r(cy + ry), 'o'], [r(cx - rx), r(cy + ry * K), 'o'],
    [r(cx - rx), r(cy), 's'], [r(cx - rx), r(cy - ry * K), 'o'], [r(cx - rx * K), r(cy - ry), 'o'],
  ];
  return hole ? reverseContour(c) : c;
}

/** What a new typeface holds, as `type_starter` in crates/mobius-workspace/src/notes.rs writes it (a test checks). */
export function starterFace(): Face {
  return {
    version: 1, unitsPerEm: 1000, ascender: 800, descender: -200, xHeight: 500, capHeight: 700,
    glyphs: [
      { name: 'space', chars: ' ', advance: 260, contours: [] },
      { name: 'H', chars: 'H', advance: 700, contours: [[[80, 0], [170, 0], [170, 310], [530, 310], [530, 0], [620, 0], [620, 700], [530, 700], [530, 390], [170, 390], [170, 700], [80, 700]]] },
      { name: 'O', chars: 'O', advance: 760, contours: [ellipse(380, 350, 300, 360), ellipse(380, 350, 210, 275, true)] },
      { name: 'n', chars: 'n', advance: 555, contours: [[[70, 0], [155, 0], [155, 360, 's'], [155, 410, 'o'], [200, 440, 'o'], [265, 440, 's'], [350, 440, 'o'], [400, 410, 'o'], [400, 330, 's'], [400, 0], [485, 0], [485, 350, 's'], [485, 460, 'o'], [420, 520, 'o'], [320, 520, 's'], [240, 520, 'o'], [185, 480, 'o'], [155, 440], [155, 500], [70, 500]]] },
      { name: 'o', chars: 'o', advance: 560, contours: [ellipse(280, 250, 220, 260), ellipse(280, 250, 140, 185, true)] },
    ],
    kerning: [],
  };
}

/** The family's name: as set, or the file's name. */
export function familyOf(f: Face, path: string): string {
  return f.family || (path.split('/').pop() ?? 'Untitled').replace(/\.json$/i, '') || 'Untitled';
}

export function glyphFor(f: Face, ch: string): Glyph | undefined {
  return f.glyphs.find((g) => g.chars?.includes(ch));
}

/** A name for a glyph drawn for `ch`: the letter itself when it is a plain letter or digit, else uniXXXX. */
export function nameFor(f: Face, ch: string): string {
  const cp = ch.codePointAt(0) ?? 0;
  const base = /^[A-Za-z0-9]$/.test(ch) ? ch : ch === ' ' ? 'space' : cp > 0xffff ? `u${cp.toString(16).toUpperCase()}` : `uni${cp.toString(16).toUpperCase().padStart(4, '0')}`;
  return uniqueName(f, base);
}
export function uniqueName(f: Face, base: string): string {
  const used = new Set(f.glyphs.map((g) => g.name));
  if (!used.has(base)) return base;
  let n = 1;
  while (used.has(`${base}.${n}`)) n += 1;
  return `${base}.${n}`;
}

/** A contour cut into segments, each from one point on the outline to the next, with the control points between. */
export interface Segment { from: Pt; offs: Pt[]; to: Pt }
/** The contour's segments. A contour with no point on the outline is read as TrueType does: on-points halfway. */
export function segments(c: Contour): Segment[] {
  if (c.length < 2) return [];
  let start = c.findIndex(onCurve);
  let pts = c;
  if (start < 0) {
    pts = c.flatMap((p, i): Pt[] => { const q = c[(i + 1) % c.length]!; return [p, [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]]; });
    start = 1;
  }
  const out: Segment[] = [];
  const n = pts.length;
  let from = pts[start]!;
  let offs: Pt[] = [];
  for (let k = 1; k <= n; k += 1) {
    const p = pts[(start + k) % n]!;
    if (onCurve(p)) { out.push({ from, offs, to: p }); from = p; offs = []; } else offs.push(p);
  }
  return out;
}

/** The quadratic pieces a run of more than two control points stands for (TrueType's halfway points). */
function quadRun(from: Pt, offs: Pt[], to: Pt): Array<[Pt, Pt]> {
  const out: Array<[Pt, Pt]> = [];
  for (let i = 0; i < offs.length; i += 1) {
    const a = offs[i]!; const b = offs[i + 1];
    out.push([a, b ? [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] : to]);
  }
  void from;
  return out;
}

/** The glyph as an SVG path in font units (y up: flip it with a transform). */
export function pathOf(contours: Contour[]): string {
  const f = (v: number): string => String(Math.round(v * 100) / 100);
  return contours.map((c) => {
    const segs = segments(c);
    if (!segs.length) return '';
    let d = `M${f(segs[0]!.from[0])} ${f(segs[0]!.from[1])}`;
    for (const s of segs) {
      if (s.offs.length === 0) d += `L${f(s.to[0])} ${f(s.to[1])}`;
      else if (s.offs.length === 2) d += `C${f(s.offs[0]![0])} ${f(s.offs[0]![1])} ${f(s.offs[1]![0])} ${f(s.offs[1]![1])} ${f(s.to[0])} ${f(s.to[1])}`;
      else for (const [q, e] of quadRun(s.from, s.offs, s.to)) d += `Q${f(q[0])} ${f(q[1])} ${f(e[0])} ${f(e[1])}`;
    }
    return `${d}Z`;
  }).join('');
}

/** The contour run the other way, starting from the same point. */
export function reverseContour(c: Contour): Contour {
  return c.length ? [c[0]!, ...c.slice(1).reverse()] : c;
}

/** Points along the contour, curves flattened, for areas and inside tests. */
export function flatten(c: Contour, steps = 8): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  for (const s of segments(c)) {
    out.push([s.from[0], s.from[1]]);
    if (s.offs.length === 2) {
      const [a, b, p, q] = [s.from, s.offs[0]!, s.offs[1]!, s.to];
      for (let i = 1; i < steps; i += 1) {
        const t = i / steps; const u = 1 - t;
        out.push([u * u * u * a[0] + 3 * u * u * t * b[0] + 3 * u * t * t * p[0] + t * t * t * q[0], u * u * u * a[1] + 3 * u * u * t * b[1] + 3 * u * t * t * p[1] + t * t * t * q[1]]);
      }
    } else if (s.offs.length) {
      let from: Pt = s.from;
      for (const [q, e] of quadRun(s.from, s.offs, s.to)) {
        for (let i = 1; i < steps; i += 1) {
          const t = i / steps; const u = 1 - t;
          out.push([u * u * from[0] + 2 * u * t * q[0] + t * t * e[0], u * u * from[1] + 2 * u * t * q[1] + t * t * e[1]]);
        }
        out.push([e[0], e[1]]); from = e;
      }
      out.pop();
    }
  }
  return out;
}

/** Twice the signed area: positive when the contour runs anticlockwise (y up). */
export function areaOf(c: Contour): number {
  const p = flatten(c);
  let a = 0;
  for (let i = 0; i < p.length; i += 1) { const [x1, y1] = p[i]!; const [x2, y2] = p[(i + 1) % p.length]!; a += x1 * y2 - x2 * y1; }
  return a;
}
function inside(pt: [number, number], poly: Array<[number, number]>): boolean {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i, i += 1) {
    const [xi, yi] = poly[i]!; const [xj, yj] = poly[j]!;
    if ((yi > pt[1]) !== (yj > pt[1]) && pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}
export function boundsOf(contours: Contour[]): { xMin: number; yMin: number; xMax: number; yMax: number } | null {
  const pts = contours.flat();
  if (!pts.length) return null;
  return { xMin: Math.min(...pts.map((p) => p[0])), yMin: Math.min(...pts.map((p) => p[1])), xMax: Math.max(...pts.map((p) => p[0])), yMax: Math.max(...pts.map((p) => p[1])) };
}

/** Each contour turned the way fonts expect: one inside an even number of others is an outline (anticlockwise),
 * one inside an odd number is a hole (clockwise). */
export function correctDirections(contours: Contour[]): Contour[] {
  const flat = contours.map((c) => flatten(c));
  const box = contours.map((c) => boundsOf([c])!);
  return contours.map((c, i) => {
    const probe = flat[i]![0];
    if (!probe) return c;
    let depth = 0;
    flat.forEach((poly, j) => {
      if (j === i || poly.length < 3) return;
      const a = box[i]!; const b = box[j]!;
      if (a.xMin >= b.xMin && a.xMax <= b.xMax && a.yMin >= b.yMin && a.yMax <= b.yMax && inside(probe, poly)) depth += 1;
    });
    const ccw = areaOf(c) > 0;
    return ccw === (depth % 2 === 0) ? c : reverseContour(c);
  });
}

/** Kerning between two glyphs, 0 when there is none. */
export function kernOf(f: Face, left: string, right: string): number {
  return f.kerning.find((k) => k.left === left && k.right === right)?.value ?? 0;
}

/** The glyphs a line of text draws with, and where each sits, kerning included. Characters with no glyph are left out. */
export function layoutLine(f: Face, text: string): Array<{ glyph: Glyph; x: number }> {
  const out: Array<{ glyph: Glyph; x: number }> = [];
  let x = 0; let prev: Glyph | undefined;
  for (const ch of text) {
    const g = glyphFor(f, ch);
    if (!g) continue;
    if (prev) x += kernOf(f, prev.name, g.name);
    out.push({ glyph: g, x });
    x += g.advance; prev = g;
  }
  return out;
}

/** Moves every point of the glyph across by dx: how a new left side bearing is set. */
export function shiftGlyph(g: Glyph, dx: number): Glyph {
  return { ...g, contours: g.contours.map((c) => c.map((p): Pt => (p[2] ? [p[0] + dx, p[1], p[2]] : [p[0] + dx, p[1]]))) };
}
export function sideBearings(g: Glyph): { left: number; right: number } | null {
  const b = boundsOf(g.contours);
  return b ? { left: b.xMin, right: g.advance - b.xMax } : null;
}
