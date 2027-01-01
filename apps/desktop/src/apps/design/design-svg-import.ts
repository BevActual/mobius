import { freshId, gradientCircle, gradientLine, MAX_MID, type DesignDoc, type DesignFrame, type DesignNode, type Gradient, type GradientStop } from './design-format';
import { between } from './design-gradient';
import { fitPath, shapeSegs, type PathPoint, type Seg } from './design-path';

/**
 * SVG brought in as layers you can change (Figma's import): each shape of an SVG file or pasted SVG text becomes a path
 * layer with its fill and border, a shape of several outlines becomes a group (an Exclude group when filled, so holes
 * stay holes), and the whole picture one group. Rectangles, circles, ellipses, lines, polylines, polygons and paths are
 * read, with their transforms and the colours they take from groups around them. Text, pictures, masks and
 * filters are left out. Straight and round gradients come with their fills (an uneven stretch of one is evened out).
 */

/** One shape read from the SVG: its outlines (absolute, in the SVG's own units) and how it is painted. */
export interface SvgShape { segs: Seg[]; fill: string; stroke: string; strokeWidth: number; name: string; gradient?: SvgGradient }

/** A gradient read from the SVG, in the SVG's own units: from one point to another, or a circle out from the first by `r`. */
export interface SvgGradient { x0: number; y0: number; x1: number; y1: number; r?: number; stops: GradientStop[] }

type Matrix = [number, number, number, number, number, number];
const ID: Matrix = [1, 0, 0, 1, 0, 0];
const mul = (m: Matrix, n: Matrix): Matrix => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
const apply = (m: Matrix, x: number, y: number): [number, number] => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];

/** An SVG transform list as one matrix. */
export function parseTransform(t: string | undefined): Matrix {
  let m = ID;
  for (const [, fn, args] of (t ?? '').matchAll(/(matrix|translate|scale|rotate|skewX|skewY)\s*\(([^)]*)\)/g)) {
    const a = (args!.match(/[-+]?(?:\d*\.\d+|\d+\.?)(?:e[-+]?\d+)?/gi) ?? []).map(Number);
    let n: Matrix = ID;
    if (fn === 'matrix' && a.length >= 6) n = [a[0]!, a[1]!, a[2]!, a[3]!, a[4]!, a[5]!];
    else if (fn === 'translate') n = [1, 0, 0, 1, a[0] ?? 0, a[1] ?? 0];
    else if (fn === 'scale') n = [a[0] ?? 1, 0, 0, a[1] ?? a[0] ?? 1, 0, 0];
    else if (fn === 'rotate') {
      const r = ((a[0] ?? 0) * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r), cx = a[1] ?? 0, cy = a[2] ?? 0;
      n = mul(mul([1, 0, 0, 1, cx, cy], [c, s, -s, c, 0, 0]), [1, 0, 0, 1, -cx, -cy]);
    } else if (fn === 'skewX') n = [1, 0, Math.tan(((a[0] ?? 0) * Math.PI) / 180), 1, 0, 0];
    else if (fn === 'skewY') n = [1, Math.tan(((a[0] ?? 0) * Math.PI) / 180), 0, 1, 0, 0];
    m = mul(m, n);
  }
  return m;
}

/** A path's `d` as absolute moves, lines, cubic curves and closes (quadratics and arcs turned into cubics). */
export function parsePathData(d: string): Seg[] {
  const out: Seg[] = [];
  let i = 0;
  const skip = () => { while (i < d.length && /[\s,]/.test(d[i]!)) i++; };
  const num = (): number | null => {
    skip();
    const m = /^[-+]?(?:\d*\.\d+|\d+\.?)(?:e[-+]?\d+)?/i.exec(d.slice(i, i + 40));
    if (!m) return null;
    i += m[0].length;
    return Number(m[0]);
  };
  const flag = (): number | null => { skip(); const c = d[i]; if (c === '0' || c === '1') { i++; return Number(c); } return null; };
  let x = 0, y = 0, sx = 0, sy = 0, cmd = '', lastC: [number, number] | null = null, lastQ: [number, number] | null = null;
  while (i < d.length) {
    skip();
    if (i >= d.length) break;
    if (/[a-z]/i.test(d[i]!) && !/e/i.test(d[i]!)) cmd = d[i++]!;
    else if (!cmd) break;
    const rel = cmd === cmd.toLowerCase(), C = cmd.toUpperCase();
    const ox = rel ? x : 0, oy = rel ? y : 0;
    if (C === 'Z') { out.push({ c: 'Z', p: [] }); x = sx; y = sy; lastC = lastQ = null; cmd = ''; continue; }
    if (C === 'M') {
      const a = num(), b = num(); if (a === null || b === null) break;
      x = ox + a; y = oy + b; sx = x; sy = y; out.push({ c: 'M', p: [x, y] }); cmd = rel ? 'l' : 'L'; lastC = lastQ = null; continue;
    }
    if (C === 'L' || C === 'H' || C === 'V') {
      if (C === 'L') { const a = num(), b = num(); if (a === null || b === null) break; x = ox + a; y = oy + b; }
      else if (C === 'H') { const a = num(); if (a === null) break; x = ox + a; }
      else { const a = num(); if (a === null) break; y = oy + a; }
      out.push({ c: 'L', p: [x, y] }); lastC = lastQ = null; continue;
    }
    if (C === 'C' || C === 'S') {
      let c1: [number, number];
      if (C === 'C') { const a = num(), b = num(); if (a === null || b === null) break; c1 = [ox + a, oy + b]; }
      else c1 = lastC ? [2 * x - lastC[0], 2 * y - lastC[1]] : [x, y];
      const p = [num(), num(), num(), num()];
      if (p.some((v) => v === null)) break;
      const c2: [number, number] = [ox + p[0]!, oy + p[1]!];
      x = ox + p[2]!; y = oy + p[3]!;
      out.push({ c: 'C', p: [...c1, ...c2, x, y] }); lastC = c2; lastQ = null; continue;
    }
    if (C === 'Q' || C === 'T') {
      let q: [number, number];
      if (C === 'Q') { const a = num(), b = num(); if (a === null || b === null) break; q = [ox + a, oy + b]; }
      else q = lastQ ? [2 * x - lastQ[0], 2 * y - lastQ[1]] : [x, y];
      const a = num(), b = num(); if (a === null || b === null) break;
      const ex = ox + a, ey = oy + b;
      out.push({ c: 'C', p: [x + (2 / 3) * (q[0] - x), y + (2 / 3) * (q[1] - y), ex + (2 / 3) * (q[0] - ex), ey + (2 / 3) * (q[1] - ey), ex, ey] });
      x = ex; y = ey; lastQ = q; lastC = null; continue;
    }
    if (C === 'A') {
      const rx = num(), ry = num(), rot = num(), large = flag(), sweep = flag(), a = num(), b = num();
      if (rx === null || ry === null || rot === null || large === null || sweep === null || a === null || b === null) break;
      const ex = ox + a, ey = oy + b;
      for (const c of arcToCubics(x, y, rx, ry, rot, large === 1, sweep === 1, ex, ey)) out.push({ c: 'C', p: c });
      x = ex; y = ey; lastC = lastQ = null; continue;
    }
    break;
  }
  return out;
}

/** An elliptical arc as cubic curves (the SVG spec's endpoint-to-centre conversion), each as [c1x, c1y, c2x, c2y, x, y]. */
function arcToCubics(x1: number, y1: number, rx: number, ry: number, angle: number, large: boolean, sweep: boolean, x2: number, y2: number): number[][] {
  if (rx === 0 || ry === 0) return [[x1, y1, x2, y2, x2, y2]];
  if (x1 === x2 && y1 === y2) return [];
  rx = Math.abs(rx); ry = Math.abs(ry);
  const phi = (angle * Math.PI) / 180, cos = Math.cos(phi), sin = Math.sin(phi);
  const dx = (x1 - x2) / 2, dy = (y1 - y2) / 2;
  const x1p = cos * dx + sin * dy, y1p = -sin * dx + cos * dy;
  const lambda = (x1p * x1p) / (rx * rx) + (y1p * y1p) / (ry * ry);
  if (lambda > 1) { rx *= Math.sqrt(lambda); ry *= Math.sqrt(lambda); }
  const num = rx * rx * ry * ry - rx * rx * y1p * y1p - ry * ry * x1p * x1p;
  const co = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, num / (rx * rx * y1p * y1p + ry * ry * x1p * x1p)));
  const cxp = (co * rx * y1p) / ry, cyp = (-co * ry * x1p) / rx;
  const cx = cos * cxp - sin * cyp + (x1 + x2) / 2, cy = sin * cxp + cos * cyp + (y1 + y2) / 2;
  const ang = (ux: number, uy: number, vx: number, vy: number) => { const a = Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy); return a; };
  const t1 = ang(1, 0, (x1p - cxp) / rx, (y1p - cyp) / ry);
  let dt = ang((x1p - cxp) / rx, (y1p - cyp) / ry, (-x1p - cxp) / rx, (-y1p - cyp) / ry);
  if (!sweep && dt > 0) dt -= 2 * Math.PI;
  if (sweep && dt < 0) dt += 2 * Math.PI;
  const parts = Math.max(1, Math.ceil(Math.abs(dt) / (Math.PI / 2)));
  const step = dt / parts, k = (4 / 3) * Math.tan(step / 4);
  const at = (t: number): [number, number] => [cx + rx * Math.cos(t) * cos - ry * Math.sin(t) * sin, cy + rx * Math.cos(t) * sin + ry * Math.sin(t) * cos];
  const tangent = (t: number): [number, number] => [-rx * Math.sin(t) * cos - ry * Math.cos(t) * sin, -rx * Math.sin(t) * sin + ry * Math.cos(t) * cos];
  const out: number[][] = [];
  for (let p = 0; p < parts; p++) {
    const a = t1 + p * step, b = a + step;
    const [ax, ay] = at(a), [bx, by] = at(b), [tax, tay] = tangent(a), [tbx, tby] = tangent(b);
    out.push([ax + k * tax, ay + k * tay, bx - k * tbx, by - k * tby, bx, by]);
  }
  return out;
}

const NAMED: Record<string, string> = { black: '#000000', white: '#ffffff', red: '#ff0000', green: '#008000', blue: '#0000ff', gray: '#808080', grey: '#808080', yellow: '#ffff00', orange: '#ffa500', purple: '#800080', transparent: 'transparent', none: 'transparent', currentcolor: '#1d1d1f' };
const hex2 = (v: number) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
/** An SVG paint as a Design colour (`#rrggbb` or `#rrggbbaa`), with an opacity on top; a gradient (or other url) as grey. */
export function svgColour(v: string | undefined, opacity = 1): string | undefined {
  if (v === undefined) return undefined;
  const s = v.trim().toLowerCase();
  let out: string | undefined;
  if (s.startsWith('url(')) out = '#808080';
  else if (NAMED[s]) out = NAMED[s];
  else if (/^#[0-9a-f]{3}$/.test(s)) out = `#${s[1]}${s[1]}${s[2]}${s[2]}${s[3]}${s[3]}`;
  else if (/^#[0-9a-f]{6}([0-9a-f]{2})?$/.test(s)) out = s;
  else {
    const m = /^rgba?\(([^)]*)\)$/.exec(s);
    if (m) {
      const p = m[1]!.split(/[\s,/]+/).filter(Boolean).map((x) => (x.endsWith('%') ? (parseFloat(x) * 2.55) : parseFloat(x)));
      if (p.length >= 3) out = `#${hex2(p[0]!)}${hex2(p[1]!)}${hex2(p[2]!)}${p.length > 3 && p[3]! < 1 ? hex2(p[3]! * 255) : ''}`;
    }
  }
  if (!out || out === 'transparent' || opacity >= 1) return out;
  const a = out.length === 9 ? parseInt(out.slice(7), 16) / 255 : 1;
  return `${out.slice(0, 7)}${hex2(a * opacity * 255)}`;
}

interface Paint { fill: string; ref?: string; stroke: string; strokeWidth: number; opacity: number }

/** The shapes in SVG text, with the picture's size; null when it is not SVG or holds no shapes. */
export function readSvg(text: string): { shapes: SvgShape[]; w: number; h: number; name: string } | null {
  const body = text.replace(/<!--[\s\S]*?-->/g, '').replace(/<!\[CDATA\[[\s\S]*?\]\]>/g, '').replace(/<\?[\s\S]*?\?>|<!DOCTYPE[^>]*>/gi, '');
  if (!/<svg[\s>]/i.test(body)) return null;
  const decode = (v: string) => v.replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
  const attrsOf = (s: string) => {
    const a: Record<string, string> = {};
    for (const [, k, , dq, sq] of s.matchAll(/([\w:-]+)\s*=\s*("([^"]*)"|'([^']*)')/g)) a[k!.toLowerCase()] = decode(dq ?? sq ?? '');
    for (const part of (a.style ?? '').split(';')) { const [k, v] = part.split(':'); if (k && v && k.trim()) a[k.trim().toLowerCase()] = v.trim(); }
    return a;
  };
  const gradients = gradientsIn(body, attrsOf);
  const shapes: SvgShape[] = [];
  let size: { w: number; h: number } | null = null, view: Matrix = ID, name = '';
  const stack: { tag: string; m: Matrix; paint: Paint; skip: boolean }[] = [];
  const SKIP = new Set(['defs', 'clippath', 'mask', 'symbol', 'style', 'lineargradient', 'radialgradient', 'pattern', 'filter', 'marker', 'text', 'metadata', 'title', 'desc', 'foreignobject']);
  for (const [tag] of body.matchAll(/<[^>]+>/g)) {
    const m = /^<(\/?)([\w:-]+)([\s\S]*?)(\/?)>$/.exec(tag);
    if (!m) continue;
    const [, close, rawName, rest, selfClose] = m;
    const el = rawName!.toLowerCase().replace(/^svg:/, '');
    if (close) { const at = stack.map((s) => s.tag).lastIndexOf(el); if (at >= 0) stack.length = at; continue; }
    const a = attrsOf(rest!);
    const up = stack[stack.length - 1];
    const skip = (up?.skip ?? false) || SKIP.has(el);
    const opacity = (up?.paint.opacity ?? 1) * (a.opacity !== undefined ? Number(a.opacity) || 0 : 1);
    const paint: Paint = {
      fill: a.fill !== undefined ? svgColour(a.fill, Number(a['fill-opacity'] ?? 1)) ?? up?.paint.fill ?? '#000000' : up?.paint.fill ?? '#000000',
      ref: a.fill !== undefined ? /^url\(\s*['"]?#([^'")]+)/.exec(a.fill.trim())?.[1] : up?.paint.ref,
      stroke: a.stroke !== undefined ? svgColour(a.stroke, Number(a['stroke-opacity'] ?? 1)) ?? 'transparent' : up?.paint.stroke ?? 'transparent',
      strokeWidth: a['stroke-width'] !== undefined ? parseFloat(a['stroke-width']) || 0 : up?.paint.strokeWidth ?? 1,
      opacity,
    };
    let mat = mul(up?.m ?? ID, parseTransform(a.transform));
    if (el === 'svg' && !up) {
      const vb = (a.viewbox ?? '').split(/[\s,]+/).map(Number);
      const w = parseFloat(a.width ?? '') || vb[2] || 100, h = parseFloat(a.height ?? '') || vb[3] || 100;
      size = { w, h };
      if (vb.length === 4 && vb.every(Number.isFinite) && vb[2]! > 0 && vb[3]! > 0) view = [w / vb[2]!, 0, 0, h / vb[3]!, (-vb[0]! * w) / vb[2]!, (-vb[1]! * h) / vb[3]!];
      mat = view;
      name = a['aria-label'] ?? '';
    }
    const segs = skip ? [] : shapeOf(el, a);
    if (segs.length) {
      const placed = segs.map((s) => { const p: number[] = []; for (let k = 0; k < s.p.length; k += 2) p.push(...apply(mat, s.p[k]!, s.p[k + 1]!)); return { c: s.c, p }; });
      const scale = Math.sqrt(Math.abs(mat[0] * mat[3] - mat[1] * mat[2]));
      const fill = el === 'line' || el === 'polyline' ? 'transparent' : withOpacity(paint.fill, paint.opacity);
      const stroke = withOpacity(paint.stroke, paint.opacity);
      const gradient = fill !== 'transparent' && paint.ref ? gradients(paint.ref, segs, mat, paint.opacity * Number(a['fill-opacity'] ?? 1)) : undefined;
      shapes.push({ ...(gradient ? { gradient } : {}), segs: placed, fill, stroke, strokeWidth: stroke === 'transparent' ? 0 : Math.round(paint.strokeWidth * scale * 100) / 100, name: a.id || a['aria-label'] || TAG_NAME[el] || 'Path' });
    }
    if (!selfClose && !['path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon'].includes(el) || (!selfClose && SKIP.has(el))) stack.push({ tag: el, m: mat, paint, skip });
  }
  const titled = /<title>([^<]{1,80})<\/title>/i.exec(text);
  return size && shapes.length ? { shapes, ...size, name: name || titled?.[1]?.trim() || '' } : null;
}

const PART = /<(?:svg:)?(linear|radial)gradient\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:svg:)?\1gradient\s*>)/gi;

/** The gradients in SVG text, found by id for a shape: placed as the shape places them (its box, its transform). */
function gradientsIn(body: string, attrsOf: (s: string) => Record<string, string>): (id: string, segs: readonly Seg[], m: Matrix, opacity: number) => SvgGradient | undefined {
  type Def = { radial: boolean; a: Record<string, string>; stops: GradientStop[] };
  const defs = new Map<string, Def>();
  for (const [, kind, attrs, inside] of body.matchAll(PART)) {
    const a = attrsOf(attrs!);
    const stops = [...(inside ?? '').matchAll(/<(?:svg:)?stop\b([^>]*?)\/?>/gi)].map(([, s]) => {
      const p = attrsOf(s!), at = parseFloat(p.offset ?? '0') || 0;
      return { color: svgColour(p['stop-color'] ?? '#000000', Number(p['stop-opacity'] ?? 1)) ?? '#000000', at: Math.max(0, Math.min(1, p.offset?.trim().endsWith('%') ? at / 100 : at)) };
    });
    if (a.id) defs.set(a.id, { radial: kind!.toLowerCase() === 'radial', a, stops });
  }
  /** A gradient with what it takes from the ones it names (`href`). */
  const whole = (id: string, seen: string[] = []): Def | undefined => {
    const d = defs.get(id);
    if (!d || seen.includes(id)) return d;
    const from = (d.a.href ?? d.a['xlink:href'] ?? '').replace(/^#/, ''), under = from ? whole(from, [...seen, id]) : undefined;
    return under ? { radial: d.radial, a: { ...under.a, ...d.a }, stops: d.stops.length ? d.stops : under.stops } : d;
  };
  return (id, segs, m, opacity) => {
    const d = whole(id);
    if (!d || d.stops.length < 2) return undefined;
    const inBox = d.a.gradientunits !== 'userSpaceOnUse', b = segsBox(segs);
    const num = (k: string, or: number) => { const v = d.a[k]; const n = parseFloat(v ?? ''); return !Number.isFinite(n) ? or : v!.trim().endsWith('%') ? n / 100 : n; };
    const to = mul(inBox ? mul(m, [b.w, 0, 0, b.h, b.x, b.y]) : m, parseTransform(d.a.gradienttransform));
    const stops = d.stops.map((s) => ({ ...s, color: withOpacity(s.color, opacity) }));
    if (d.radial) {
      const [x0, y0] = apply(to, num('cx', 0.5), num('cy', 0.5));
      return { x0, y0, x1: x0, y1: y0, r: num('r', 0.5) * Math.sqrt(Math.abs(to[0] * to[3] - to[1] * to[2])), stops };
    }
    const [x0, y0] = apply(to, num('x1', 0), num('y1', 0)), [x1, y1] = apply(to, num('x2', 1), num('y2', 0));
    return { x0, y0, x1, y1, stops };
  };
}

/** The box around outlines' points. */
function segsBox(segs: readonly Seg[]): { x: number; y: number; w: number; h: number } {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const s of segs) for (let k = 0; k + 1 < s.p.length; k += 2) { x0 = Math.min(x0, s.p[k]!); x1 = Math.max(x1, s.p[k]!); y0 = Math.min(y0, s.p[k + 1]!); y1 = Math.max(y1, s.p[k + 1]!); }
  return x0 <= x1 ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : { x: 0, y: 0, w: 0, h: 0 };
}

/** The color at a place along stops in order. */
function colorAt(stops: readonly GradientStop[], at: number): string {
  const i = stops.findIndex((s) => s.at >= at);
  if (i === 0) return stops[0]!.color;
  if (i < 0) return stops[stops.length - 1]!.color;
  const a = stops[i - 1]!, b = stops[i]!;
  return between(a.color, b.color, (at - a.at) / Math.max(1e-9, b.at - a.at));
}

/** An SVG's gradient as a layer's: the same colors in the same places, told along the line Design draws across `box`. */
export function gradientAcross(g: SvgGradient, box: { x: number; y: number; w: number; h: number }): Gradient {
  const share = (v: number, from: number, size: number) => Math.round(((v - from) / Math.max(1e-6, size)) * 1000) / 1000;
  const base: Gradient = { angle: 180, from: '', to: '' };
  let place: (at: number) => number;
  if (g.r !== undefined) {
    base.radial = true;
    const cx = share(g.x0, box.x, box.w), cy = share(g.y0, box.y, box.h);
    if (cx !== 0.5) base.cx = Math.max(-1, Math.min(2, cx));
    if (cy !== 0.5) base.cy = Math.max(-1, Math.min(2, cy));
    const reach = gradientCircle(base, box.w, box.h).r;
    place = (at) => (at * g.r!) / reach;
  } else {
    base.angle = Math.round((((Math.atan2(g.x1 - g.x0, g.y0 - g.y1) * 180) / Math.PI + 360) % 360) * 10) / 10;
    const l = gradientLine(base.angle, box.w, box.h), dx = l.x1 - l.x0, dy = l.y1 - l.y0, len = Math.max(1e-6, dx * dx + dy * dy);
    const along = (x: number, y: number) => ((x - box.x - l.x0) * dx + (y - box.y - l.y0) * dy) / len;
    const a = along(g.x0, g.y0), b = along(g.x1, g.y1);
    place = (at) => a + (b - a) * at;
  }
  const stops = [...g.stops].sort((a, b) => a.at - b.at).map((s) => ({ color: s.color, at: place(s.at) }));
  const mid = stops.filter((s) => s.at > 0.001 && s.at < 0.999).slice(0, MAX_MID).map((s) => ({ ...s, at: Math.round(s.at * 1000) / 1000 }));
  return { ...base, from: colorAt(stops, 0), to: colorAt(stops, 1), ...(mid.length ? { mid } : {}) };
}

/** A layer's name for a shape with no id, by its element. */
const TAG_NAME: Record<string, string> = { path: 'Path', rect: 'Rectangle', circle: 'Circle', ellipse: 'Ellipse', line: 'Line', polyline: 'Line', polygon: 'Polygon' };

const withOpacity = (c: string, o: number) => (o >= 1 || c === 'transparent' ? c : svgColour(c, o) ?? c);

/** One SVG element's outline, in its own units, before its transform. */
function shapeOf(el: string, a: Record<string, string>): Seg[] {
  const n = (k: string) => parseFloat(a[k] ?? '0') || 0;
  const move = (segs: Seg[], dx: number, dy: number) => segs.map((s) => ({ c: s.c, p: s.p.map((v, i) => v + (i % 2 === 0 ? dx : dy)) }));
  if (el === 'path') return parsePathData(a.d ?? '');
  if (el === 'rect') return n('width') > 0 && n('height') > 0 ? move(shapeSegs({ type: 'rect', x: 0, y: 0, w: n('width'), h: n('height'), radius: Math.max(n('rx'), n('ry')) }), n('x'), n('y')) : [];
  if (el === 'circle') return n('r') > 0 ? move(shapeSegs({ type: 'ellipse', x: 0, y: 0, w: n('r') * 2, h: n('r') * 2, radius: 0 }), n('cx') - n('r'), n('cy') - n('r')) : [];
  if (el === 'ellipse') return n('rx') > 0 && n('ry') > 0 ? move(shapeSegs({ type: 'ellipse', x: 0, y: 0, w: n('rx') * 2, h: n('ry') * 2, radius: 0 }), n('cx') - n('rx'), n('cy') - n('ry')) : [];
  if (el === 'line') return [{ c: 'M', p: [n('x1'), n('y1')] }, { c: 'L', p: [n('x2'), n('y2')] }];
  if (el === 'polyline' || el === 'polygon') {
    const v = (a.points ?? '').match(/[-+]?(?:\d*\.\d+|\d+\.?)(?:e[-+]?\d+)?/gi)?.map(Number) ?? [];
    if (v.length < 4) return [];
    const segs: Seg[] = [{ c: 'M', p: [v[0]!, v[1]!] }];
    for (let i = 2; i + 1 < v.length; i += 2) segs.push({ c: 'L', p: [v[i]!, v[i + 1]!] });
    if (el === 'polygon') segs.push({ c: 'Z', p: [] });
    return segs;
  }
  return [];
}

/** Outlines as the points of path layers: one list of points (each with both handles) per outline, and whether it closes. */
export function contours(segs: readonly Seg[]): { points: PathPoint[]; closed: boolean }[] {
  const out: { points: number[][]; closed: boolean }[] = [];
  let cur: { points: number[][]; closed: boolean } | null = null;
  for (const s of segs) {
    if (s.c === 'M') { cur = { points: [[s.p[0]!, s.p[1]!, s.p[0]!, s.p[1]!, s.p[0]!, s.p[1]!]], closed: false }; out.push(cur); continue; }
    if (!cur) continue;
    const last = cur.points[cur.points.length - 1]!;
    if (s.c === 'L') cur.points.push([s.p[0]!, s.p[1]!, s.p[0]!, s.p[1]!, s.p[0]!, s.p[1]!]);
    else if (s.c === 'C') { last[4] = s.p[0]!; last[5] = s.p[1]!; cur.points.push([s.p[4]!, s.p[5]!, s.p[2]!, s.p[3]!, s.p[4]!, s.p[5]!]); }
    else if (s.c === 'Z') {
      cur.closed = true;
      const first: number[] = cur.points[0]!, end: number[] = cur.points[cur.points.length - 1]!;
      // A path that comes back to its start before closing: the two are one point.
      if (cur.points.length > 1 && Math.abs(first[0]! - end[0]!) < 1e-6 && Math.abs(first[1]! - end[1]!) < 1e-6) { first[2] = end[2]!; first[3] = end[3]!; cur.points.pop(); }
      cur = { points: [[first[0]!, first[1]!, first[0]!, first[1]!, first[0]!, first[1]!]], closed: false };
      out.push(cur);
    }
  }
  // A point whose handles sit on it is a corner.
  return out.filter((c) => c.points.length >= 2).map((c) => ({
    closed: c.closed,
    points: c.points.map((p) => (p[2] === p[0] && p[3] === p[1] && p[4] === p[0] && p[5] === p[1] ? [p[0]!, p[1]!] : p) as PathPoint),
  }));
}

/**
 * SVG text placed in a frame as layers: one group for the picture (shapes of several outlines grouped inside it), at
 * its own size or shrunk to fit the frame, centred on `at` (frame px) or the frame's middle. Returns the new layers' ids,
 * or null when the text holds no shapes.
 */
export function placeSvg(doc: DesignDoc, frame: DesignFrame, text: string, at?: { x: number; y: number }, fallbackName = 'Vector'): string[] | null {
  const svg = readSvg(text);
  if (!svg) return null;
  const fit = Math.min(1, (frame.w * 0.8) / svg.w, (frame.h * 0.8) / svg.h);
  const cx = at?.x ?? frame.w / 2, cy = at?.y ?? frame.h / 2;
  const ox = Math.round(cx - (svg.w * fit) / 2), oy = Math.round(cy - (svg.h * fit) / 2);
  const top = freshId(doc, 'g');
  const groups = [{ id: top, name: (svg.name || fallbackName).slice(0, 80) }];
  frame.groups = [...(frame.groups ?? []), ...groups];
  const ids: string[] = [];
  for (const shape of svg.shapes) {
    const parts = contours(shape.segs);
    if (parts.length === 0) continue;
    let group = top;
    if (parts.length > 1) {
      group = `${top}-${ids.length + 1}`;
      frame.groups.push({ id: group, name: shape.name.slice(0, 80), parent: top, ...(shape.fill !== 'transparent' ? { op: 'exclude' as const } : {}) });
    }
    const placed = parts.map((part) => ({ part, fitted: fitPath(part.points.map((p) => p.map((v, i) => (i % 2 === 0 ? ox + v * fit : oy + v * fit)) as PathPoint)) }));
    // A shape of several outlines is drawn as one, its gradient across them all.
    const left = Math.min(...placed.map((p) => p.fitted.x)), up = Math.min(...placed.map((p) => p.fitted.y));
    const box = { x: left, y: up, w: Math.max(...placed.map((p) => p.fitted.x + p.fitted.w)) - left, h: Math.max(...placed.map((p) => p.fitted.y + p.fitted.h)) - up };
    const g = shape.gradient;
    const gradient = g && gradientAcross({ ...g, x0: ox + g.x0 * fit, y0: oy + g.y0 * fit, x1: ox + g.x1 * fit, y1: oy + g.y1 * fit, ...(g.r !== undefined ? { r: g.r * fit } : {}) }, box);
    for (const { part, fitted } of placed) {
      const id = freshId(doc, 'n');
      const node: DesignNode = { id, type: 'path', name: shape.name.slice(0, 80) || 'Path', ...fitted, ...(part.closed ? { closed: true } : {}), fill: part.closed ? shape.fill : 'transparent', ...(gradient && part.closed ? { gradient } : {}), radius: 0, opacity: 1, text: '', size: 16, weight: 400, color: '#1d1d1f', align: 'left', stroke: shape.stroke, strokeWidth: Math.round(shape.strokeWidth * fit * 100) / 100, group };
      frame.children.push(node);
      ids.push(id);
    }
  }
  if (ids.length === 0) { frame.groups = frame.groups.filter((g) => g.id !== top && g.parent !== top); if (frame.groups.length === 0) delete frame.groups; return null; }
  return ids;
}
