import { fontStack, freshId, FONTS, type DesignDoc, type DesignFrame, type DesignNode, type Layout } from './design-format';
import { placeSvg } from './design-svg-import';
import { varName } from './design-react';

/**
 * A React component file made into a frame of editable layers: its JSX read without running it (inline styles, text,
 * images, inline SVG, and the components the file defines), laid out the way a browser would for the common cases
 * (absolute positions, block flow, flexbox rows and columns with gap, padding and alignment), and written as layers,
 * each element with children a group named after it. Colour custom properties become colour styles. What it cannot
 * read (classes, conditions, maps) it leaves out and counts, so the person is told.
 */

export interface JsxEl { tag: string; attrs: Record<string, unknown>; children: (JsxEl | string)[]; raw: string }

// ── Reading JSX ──────────────────────────────────────────────────────────────────────────────────────────────────────

/** The end of a string, template or comment starting at `i`, or `i` itself. */
function skipQuoted(s: string, i: number): number {
  const q = s[i];
  if (q === '"' || q === "'" || q === '`') {
    let j = i + 1;
    while (j < s.length && s[j] !== q) j += s[j] === '\\' ? 2 : 1;
    return j + 1;
  }
  if (s.startsWith('//', i)) { const e = s.indexOf('\n', i); return e < 0 ? s.length : e; }
  if (s.startsWith('/*', i)) { const e = s.indexOf('*/', i + 2); return e < 0 ? s.length : e + 2; }
  return i;
}

/** The index just past the bracket that closes the one at `i` (`{`, `(` or `[`). */
function closeOf(s: string, i: number): number {
  let depth = 0;
  for (let j = i; j < s.length;) {
    const k = skipQuoted(s, j);
    if (k !== j) { j = k; continue; }
    const c = s[j];
    if (c === '{' || c === '(' || c === '[') depth++;
    else if (c === '}' || c === ')' || c === ']') { depth--; if (depth === 0) return j + 1; }
    j++;
  }
  return s.length;
}

/** Splits at top-level commas. */
function splitTop(s: string): string[] {
  const out: string[] = [];
  let at = 0;
  for (let j = 0; j < s.length;) {
    const k = skipQuoted(s, j);
    if (k !== j) { j = k; continue; }
    const c = s[j]!;
    if ('{(['.includes(c)) { j = closeOf(s, j); continue; }
    if (c === ',') { out.push(s.slice(at, j)); at = j + 1; }
    j++;
  }
  out.push(s.slice(at));
  return out.map((p) => p.trim()).filter(Boolean);
}

const unquote = (v: string): string | null => {
  const m = /^(['"`])([\s\S]*)\1$/.exec(v.trim());
  return m && !(m[1] === '`' && m[2]!.includes('${')) ? m[2]!.replace(/\\(.)/g, '$1') : null;
};

/** A literal: a string, number, boolean, or object of literals; anything else is null. */
export function literal(text: string): unknown {
  let v = text.trim().replace(/\s+as\s+[\w.<>[\]|' ]+$/, '').trim();
  while (v.startsWith('(') && closeOf(v, 0) === v.length) v = v.slice(1, -1).trim().replace(/\s+as\s+[\w.<>[\]|' ]+$/, '').trim();
  const q = unquote(v);
  if (q !== null) return q;
  if (/^-?\d+(\.\d+)?$/.test(v)) return Number(v);
  if (v === 'true' || v === 'false') return v === 'true';
  if (v.startsWith('{') && closeOf(v, 0) === v.length) {
    const out: Record<string, unknown> = {};
    for (const entry of splitTop(v.slice(1, -1))) {
      if (entry.startsWith('...')) { const inner = literal(entry.slice(3)); if (inner && typeof inner === 'object') Object.assign(out, inner); continue; }
      const colon = (() => { for (let j = 0; j < entry.length;) { const k = skipQuoted(entry, j); if (k !== j) { j = k; continue; } if (entry[j] === ':') return j; j++; } return -1; })();
      if (colon < 0) continue;
      const rawKey = entry.slice(0, colon).trim();
      const key = unquote(rawKey) ?? rawKey;
      const val = literal(entry.slice(colon + 1));
      if (val !== null) out[key] = val;
    }
    return out;
  }
  return null;
}

const decode = (t: string) => t.replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, '&');

/** One JSX element from `i` (at its `<`), and where it ends. */
export function readElement(s: string, i: number, skipped: { count: number }): { el: JsxEl; end: number } | null {
  if (s[i] !== '<') return null;
  let j = i + 1;
  const name = /^[A-Za-z0-9_.:-]*/.exec(s.slice(j))![0];
  j += name.length;
  const attrs: Record<string, unknown> = {};
  let selfClosing = false;
  for (;;) {
    while (/\s/.test(s[j] ?? '')) j++;
    if (j >= s.length) return null;
    if (s.startsWith('/>', j)) { j += 2; selfClosing = true; break; }
    if (s[j] === '>') { j++; break; }
    if (s[j] === '{') { j = closeOf(s, j); continue; }
    const an = /^[A-Za-z_][\w:.-]*/.exec(s.slice(j));
    if (!an) return null;
    j += an[0].length;
    while (/\s/.test(s[j] ?? '')) j++;
    if (s[j] !== '=') { attrs[an[0]] = true; continue; }
    j++;
    while (/\s/.test(s[j] ?? '')) j++;
    if (s[j] === '"' || s[j] === "'") { const e = skipQuoted(s, j); attrs[an[0]] = decode(s.slice(j + 1, e - 1)); j = e; } else if (s[j] === '{') { const e = closeOf(s, j); attrs[an[0]] = literal(s.slice(j + 1, e - 1)); j = e; } else return null;
  }
  const el: JsxEl = { tag: name, attrs, children: [], raw: '' };
  if (!selfClosing) {
    for (;;) {
      if (j >= s.length) return null;
      if (s.startsWith('</', j)) { const e = s.indexOf('>', j); j = e < 0 ? s.length : e + 1; break; }
      if (s[j] === '<') { const c = readElement(s, j, skipped); if (!c) return null; el.children.push(c.el); j = c.end; continue; }
      if (s[j] === '{') {
        const e = closeOf(s, j), inner = s.slice(j + 1, e - 1).trim();
        j = e;
        if (!inner || inner.startsWith('/*')) continue;
        const v = literal(inner);
        if (typeof v === 'string' || typeof v === 'number') { el.children.push(String(v)); continue; }
        // A prop of the component (`{label}`, `{props.title}`, `{children}`): filled in where the component is used.
        if (/^(props\.)?[A-Za-z_]\w*$/.test(inner)) { el.children.push({ tag: '#var', attrs: { name: inner.replace(/^props\./, '') }, children: [], raw: '' }); continue; }
        // Something worked out as it runs (a condition, a map): its first element, if it has one, stands for it.
        const at = inner.search(/<[A-Za-z>]/);
        const c = at >= 0 ? readElement(inner, at, skipped) : null;
        if (c) el.children.push(c.el);
        skipped.count++;
        continue;
      }
      const next = s.slice(j).search(/[<{]/);
      const end = next < 0 ? s.length : j + next;
      const text = decode(s.slice(j, end).replace(/\s*\n\s*/g, ' '));
      if (text.trim()) el.children.push(text.replace(/\s+/g, ' '));
      j = end;
    }
  }
  el.raw = s.slice(i, j);
  return { el, end: j };
}

/** The JSX each component in the file returns, by name, and the one the file exports by default (else the last). */
export function readComponents(source: string): { components: Map<string, JsxEl>; main: string | null; skipped: number } {
  const skipped = { count: 0 };
  const components = new Map<string, JsxEl>();
  const starts = [...source.matchAll(/(?:function\s+([A-Z]\w*)\s*\(|(?:const|let)\s+([A-Z]\w*)\s*(?::[^=]+)?=\s*(?:\([^)]*\)|\w+)\s*(?::[^=]+)?=>)/g)];
  for (let k = 0; k < starts.length; k++) {
    const m = starts[k]!, name = m[1] ?? m[2]!;
    const body = source.slice(m.index!, starts[k + 1]?.index ?? source.length);
    const ret = /(?:return|=>)\s*\(?\s*</.exec(body);
    if (!ret) continue;
    const at = body.indexOf('<', ret.index);
    const got = readElement(body, at, skipped);
    if (got) components.set(name, got.el);
  }
  const named = /export\s+default\s+(?:function\s+)?([A-Z]\w*)/.exec(source)?.[1];
  const main = named && components.has(named) ? named : [...components.keys()].pop() ?? null;
  return { components, main, skipped: skipped.count };
}

// ── Styles ───────────────────────────────────────────────────────────────────────────────────────────────────────────

type Css = Record<string, unknown>;
const NAMED: Record<string, string> = { white: '#ffffff', black: '#000000', red: '#ff0000', green: '#008000', blue: '#0000ff', gray: '#808080', grey: '#808080', transparent: 'transparent' };
const hex2 = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');

/** A CSS colour as Design writes one: `#rrggbb`, `#rrggbbaa`, `style:Name` for a custom property, or null. */
export function cssColour(v: unknown, vars: ReadonlyMap<string, string>): string | null {
  if (typeof v !== 'string') return null;
  const t = v.trim().toLowerCase();
  const variable = /var\(\s*(--[\w-]+)/.exec(v);
  if (variable) return vars.has(variable[1]!) ? `style:${vars.get(variable[1]!)}` : null;
  if (NAMED[t]) return NAMED[t]!;
  let m = /^#([0-9a-f]{3,8})$/.exec(t);
  if (m) {
    const h = m[1]!;
    if (h.length === 3 || h.length === 4) return `#${[...h].map((c) => c + c).join('')}`.replace(/^(#\w{6})ff$/, '$1');
    if (h.length === 6 || h.length === 8) return `#${h}`.replace(/^(#\w{6})ff$/, '$1');
    return null;
  }
  m = /^rgba?\(([^)]+)\)$/.exec(t);
  if (m) {
    const p = m[1]!.split(/[\s,/]+/).filter(Boolean).map((x) => (x.endsWith('%') ? (parseFloat(x) / 100) * 255 : parseFloat(x)));
    if (p.length < 3 || p.some((x) => Number.isNaN(x))) return null;
    const a = p[3] === undefined ? 1 : m[1]!.split(/[\s,/]+/).filter(Boolean)[3]!.endsWith('%') ? p[3] / 255 : p[3];
    return `#${hex2(p[0]!)}${hex2(p[1]!)}${hex2(p[2]!)}${a < 1 ? hex2(a * 255) : ''}`;
  }
  // A gradient: its first colour stands for it.
  const first = /(#[0-9a-f]{3,8}|rgba?\([^)]+\)|var\(--[\w-]+\))/i.exec(v);
  return first && first[1] !== v ? cssColour(first[1], vars) : null;
}

/** A length in px; `%` of `of`. */
function px(v: unknown, of = 0): number | null {
  if (typeof v === 'number') return v;
  if (typeof v !== 'string') return null;
  const m = /^(-?[\d.]+)(px|%|rem|em)?$/.exec(v.trim());
  if (!m) return null;
  const n = parseFloat(m[1]!);
  return m[2] === '%' ? (n / 100) * of : m[2] === 'rem' || m[2] === 'em' ? n * 16 : n;
}

/** Four sides (top, right, bottom, left) from a shorthand and its longhands. */
function sides(css: Css, key: 'padding' | 'margin'): [number, number, number, number] {
  const out: [number, number, number, number] = [0, 0, 0, 0];
  const all = css[key];
  if (all !== undefined) {
    const parts = typeof all === 'number' ? [all] : String(all).trim().split(/\s+/).map((p) => px(p) ?? 0);
    const [t = 0, r = t, b = t, l = r] = parts as number[];
    out.splice(0, 4, t, r, b, l);
  }
  (['Top', 'Right', 'Bottom', 'Left'] as const).forEach((s, i) => { const v = px(css[`${key}${s}`]); if (v !== null) out[i] = v; });
  (['Block', 'Inline'] as const).forEach((s) => { const v = px(css[`${key}${s}`]); if (v !== null) { if (s === 'Block') { out[0] = v; out[2] = v; } else { out[1] = v; out[3] = v; } } });
  return out;
}

// ── Layout ───────────────────────────────────────────────────────────────────────────────────────────────────────────

const TEXT_TAGS = new Set(['p', 'span', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'a', 'label', 'strong', 'b', 'em', 'i', 'small', 'li', 'button', 'code', 'figcaption', 'blockquote', 'dt', 'dd', 'th', 'td', 'caption', 'legend', 'time']);
const HEADINGS: Record<string, [number, number]> = { h1: [32, 700], h2: [24, 700], h3: [20, 600], h4: [18, 600], h5: [16, 600], h6: [14, 600] };
const INLINE = new Set(['span', 'a', 'strong', 'b', 'em', 'i', 'small', 'code', 'label', 'button', 'img', 'svg', 'input', 'time']);

interface Type { size: number; weight: number; color: string; font?: string; align: 'left' | 'center' | 'right'; lineHeight: number; letter: number; italic?: boolean }
interface Placed { w: number; h: number; ids: string[] }
interface Ctx {
  doc: DesignDoc; frame: DesignFrame; components: Map<string, JsxEl>; vars: Map<string, string>; depth: number;
  measure: (text: string, font: string) => number; unresolved: number; svgs: { raw: string; box: { x: number; y: number; w: number; h: number }; group?: string; name: string }[];
}

const textOf = (el: JsxEl): string => el.children.map((c) => (typeof c === 'string' ? c : c.tag === 'br' ? '\n' : c.tag === '#var' ? '' : textOf(c))).join('');
const isTextOnly = (el: JsxEl): boolean => !/^(inline-)?(flex|grid)$/.test(String(styleOf(el).display ?? '')) && el.children.length > 0 && el.children.every((c) => typeof c === 'string' || c.tag === 'br' || c.tag === '#var' || (/^[a-z]/.test(c.tag) && INLINE.has(c.tag) && c.tag !== 'img' && c.tag !== 'svg' && c.tag !== 'input' && isTextOnly(c) && !hasBox(styleOf(c))));
const styleOf = (el: JsxEl): Css => (el.attrs.style && typeof el.attrs.style === 'object' ? el.attrs.style as Css : {});
const hasBox = (css: Css) => ['background', 'backgroundColor', 'border', 'borderWidth', 'boxShadow', 'borderBottom', 'borderTop'].some((k) => css[k] !== undefined && css[k] !== 'none' && css[k] !== 'transparent');
const nameOf = (el: JsxEl, fallback: string) => String(el.attrs['aria-label'] ?? el.attrs.alt ?? el.attrs.title ?? el.attrs.name ?? fallback).slice(0, 80);

function typeFor(el: JsxEl, css: Css, inherited: Type, vars: Map<string, string>): Type {
  const [hs, hw] = HEADINGS[el.tag] ?? [0, 0];
  const size = px(css.fontSize) ?? (hs || inherited.size);
  const lh = css.lineHeight;
  const lineHeight = typeof lh === 'number' && lh < 4 ? lh : typeof lh === 'string' && /^[\d.]+$/.test(lh) ? Number(lh) : px(lh) !== null ? px(lh)! / size : inherited.lineHeight;
  const family = typeof css.fontFamily === 'string' ? css.fontFamily.split(',')[0]!.replace(/["']/g, '').trim() : undefined;
  const weight = css.fontWeight === 'bold' ? 700 : css.fontWeight === 'normal' ? 400 : Number(css.fontWeight) || (hw || (el.tag === 'strong' || el.tag === 'b' ? 700 : inherited.weight));
  const align = css.textAlign === 'center' || css.textAlign === 'right' ? css.textAlign : css.textAlign === 'left' || css.textAlign === 'start' ? 'left' : inherited.align;
  return {
    size, weight, lineHeight, align,
    color: cssColour(css.color, vars) ?? inherited.color,
    font: family && (FONTS as readonly string[]).includes(family) ? family : inherited.font,
    letter: px(css.letterSpacing) ?? inherited.letter,
    italic: css.fontStyle === 'italic' || el.tag === 'em' || el.tag === 'i' || inherited.italic,
  };
}

const BASE = (id: string, name: string): DesignNode => ({ id, type: 'rect', name, x: 0, y: 0, w: 0, h: 0, fill: 'transparent', radius: 0, opacity: 1, text: '', size: 16, weight: 400, color: '#1d1d1f', align: 'left', stroke: 'transparent', strokeWidth: 0 });

function lines(ctx: Ctx, text: string, t: Type, width: number): number {
  const font = `${t.weight} ${t.size}px ${fontStack(t.font ?? 'Inter')}`;
  return text.split('\n').reduce((n, para) => {
    const words = para.split(' ');
    let count = 1, line = '';
    for (const w of words) {
      const next = line ? `${line} ${w}` : w;
      if (line && ctx.measure(next, font) + t.letter * next.length > width) { count++; line = w; } else line = next;
    }
    return n + count;
  }, 0);
}

/** A rectangle drawn for an element with a background, border, radius or shadow. */
function boxLayer(ctx: Ctx, el: JsxEl, css: Css, x: number, y: number, w: number, h: number, name: string): DesignNode | null {
  const fill = cssColour(css.background ?? css.backgroundColor, ctx.vars);
  const border = typeof css.border === 'string' ? css.border : '';
  const bw = px(css.borderWidth) ?? (/(\d+(?:\.\d+)?)px/.exec(border) ? Number(/(\d+(?:\.\d+)?)px/.exec(border)![1]) : 0);
  const stroke = cssColour(css.borderColor, ctx.vars) ?? cssColour(border.replace(/^\S*\d+px\s+\w+\s*/, ''), ctx.vars) ?? (bw ? '#000000' : null);
  if (!fill && !bw && el.tag !== 'img' && el.tag !== 'input') return null;
  const node = BASE(freshId(ctx.doc, 'n'), name);
  Object.assign(node, { x, y, w: Math.max(1, w), h: Math.max(1, h), fill: fill ?? (el.tag === 'img' ? '#e5e5ea' : 'transparent') });
  const r = css.borderRadius;
  if (r === '50%' || r === '9999px' || (typeof r === 'number' && r >= Math.min(w, h) / 2 && w === h)) node.type = 'ellipse';
  else node.radius = Math.min(px(r) ?? 0, Math.min(w, h) / 2);
  if (bw && stroke) { node.stroke = stroke; node.strokeWidth = bw; }
  if (typeof css.opacity === 'number') node.opacity = css.opacity;
  const shadow = typeof css.boxShadow === 'string' ? /(-?\d+)(?:px)?\s+(-?\d+)(?:px)?\s+(\d+)(?:px)?(?:\s+(-?\d+)(?:px)?)?\s+(.+)$/.exec(css.boxShadow.trim()) : null;
  if (shadow) node.shadow = { x: Number(shadow[1]), y: Number(shadow[2]), blur: Number(shadow[3]), spread: Number(shadow[4] ?? 0), color: cssColour(shadow[5], ctx.vars) ?? '#00000033' };
  ctx.frame.children.push(node);
  return node;
}

/** A component's JSX with the props it was given in place of `{name}`, and what was put inside it for `{children}`. */
function fill(el: JsxEl, use: JsxEl, ctx: Ctx): JsxEl {
  el.children = el.children.flatMap((c) => {
    if (typeof c === 'string') return [c];
    if (c.tag !== '#var') return [fill(c, use, ctx)];
    const name = String(c.attrs.name);
    if (name === 'children') return use.children;
    const v = use.attrs[name];
    if (typeof v === 'string' || typeof v === 'number') return [String(v)];
    ctx.unresolved++;
    return [];
  });
  return el;
}

/**
 * Places an element with its top-left at (x, y), `avail` wide, and returns its size and its layers. `fixedW` is a width
 * the parent gives it (stretched in a column); otherwise it takes its own or, for a block, what is there.
 */
function place(ctx: Ctx, el: JsxEl, x: number, y: number, avail: number, inherited: Type, group: string | undefined, block: boolean): Placed {
  // A component the file defines: what it returns, in its place.
  if (/^[A-Z]/.test(el.tag) && ctx.components.has(el.tag) && ctx.depth < 6) {
    ctx.depth++;
    const inner = fill(structuredClone(ctx.components.get(el.tag)!), el, ctx);
    if (!inner.attrs['aria-label']) inner.attrs['aria-label'] = el.tag;
    const got = place(ctx, inner, x, y, avail, inherited, group, block);
    ctx.depth--;
    return got;
  }
  const css = styleOf(el);
  const t = typeFor(el, css, inherited, ctx.vars);
  const margin = sides(css, 'margin');
  x += margin[3]; y += margin[0];
  const pad = sides(css, 'padding');
  const ownW = px(css.width, avail), ownH = px(css.height, 0);
  const minW = px(css.minWidth, avail) ?? 0, maxW = px(css.maxWidth, avail) ?? Infinity;
  const isBlock = block && css.display !== 'inline' && css.display !== 'inline-block' && css.display !== 'inline-flex';
  const name = nameOf(el, el.tag);

  if (el.tag === 'svg') {
    const w = ownW ?? px(el.attrs.width) ?? 24, h = ownH ?? px(el.attrs.height) ?? 24;
    ctx.svgs.push({ raw: el.raw, box: { x, y, w, h }, ...(group ? { group } : {}), name: nameOf(el, 'Icon') });
    return { w: w + margin[1] + margin[3], h: h + margin[0] + margin[2], ids: [] };
  }
  if (el.tag === 'img' || el.tag === 'input' || el.tag === 'hr') {
    const w = ownW ?? (el.tag === 'hr' || isBlock ? avail : 120), h = ownH ?? (el.tag === 'hr' ? 1 : el.tag === 'input' ? 40 : 80);
    const box = boxLayer(ctx, el, el.tag === 'input' ? { border: '1px solid #c7c7cc', borderRadius: 8, ...css } : el.tag === 'hr' ? { background: '#e5e5ea', ...css } : css, x, y, w, h, el.tag === 'input' ? nameOf(el, 'Field') : el.tag === 'hr' ? 'Divider' : nameOf(el, 'Image'));
    const ids = box ? [box.id] : [];
    if (box && group) box.group = group;
    const hint = el.tag === 'input' ? String(el.attrs.placeholder ?? el.attrs.value ?? '') : '';
    if (hint) {
      const text = BASE(freshId(ctx.doc, 'n'), 'Placeholder');
      Object.assign(text, { type: 'text', text: hint, x: x + 12, y: y + (h - t.size * t.lineHeight) / 2, w: Math.max(1, w - 24), h: Math.ceil(t.size * t.lineHeight), size: t.size, weight: t.weight, color: '#8e8e93', ...(group ? { group } : {}) });
      ctx.frame.children.push(text);
      ids.push(text.id);
    }
    return { w: w + margin[1] + margin[3], h: h + margin[0] + margin[2], ids };
  }

  // Text: an element holding only words (and words in inline elements).
  if (isTextOnly(el) || (el.children.length === 0 && TEXT_TAGS.has(el.tag) && typeof el.attrs.children === 'string')) {
    const words = (isTextOnly(el) ? textOf(el) : String(el.attrs.children)).replace(/^ +| +$/gm, '');
    const font = `${t.weight} ${t.size}px ${fontStack(t.font ?? 'Inter')}`;
    const natural = Math.max(...words.split('\n').map((p) => ctx.measure(p, font) + t.letter * p.length)) + 2;
    const inner = avail - pad[1] - pad[3];
    const textW = Math.ceil(ownW !== null ? ownW - pad[1] - pad[3] : isBlock ? inner : Math.min(natural, inner));
    const textH = Math.ceil(lines(ctx, words, t, Math.max(1, textW)) * t.size * t.lineHeight);
    const w = Math.min(maxW, Math.max(minW, ownW ?? textW + pad[1] + pad[3]));
    const h = ownH ?? textH + pad[0] + pad[2];
    const ids: string[] = [];
    let inGroup = group;
    const called = name === el.tag ? words.slice(0, 40) || 'Text' : name;
    const box = boxLayer(ctx, el, css, x, y, w, h, called);
    if (box) {
      inGroup = freshId(ctx.doc, 'g');
      (ctx.frame.groups ??= []).push({ id: inGroup, name: called, ...(group ? { parent: group } : {}) });
      box.group = inGroup;
      box.name = 'Background';
      ids.push(box.id);
    }
    const centred = css.alignItems === 'center' || css.justifyContent === 'center' || el.tag === 'button';
    const node = BASE(freshId(ctx.doc, 'n'), box ? 'Label' : called);
    Object.assign(node, {
      type: 'text', text: words, x: x + pad[3], y: y + (centred && ownH !== null ? (h - textH) / 2 : pad[0]), w: Math.max(1, w - pad[1] - pad[3]), h: Math.max(1, textH),
      size: t.size, weight: t.weight, color: t.color, align: el.tag === 'button' && css.textAlign === undefined ? 'center' : t.align,
      ...(t.font && t.font !== 'Inter' ? { font: t.font } : {}), ...(t.lineHeight !== 1.25 ? { lineHeight: Math.round(t.lineHeight * 100) / 100 } : {}),
      ...(t.letter ? { letter: t.letter } : {}), ...(inGroup ? { group: inGroup } : {}),
    });
    // Its box follows its words, as the browser's would: its own width when it takes no more, else wrapped to the width.
    if (!box && ownH === null) node.autoSize = ownW === null && !isBlock && natural <= inner ? 'width' : 'height';
    if (t.italic) node.runs = [{ from: 0, to: words.length, italic: true }];
    if (css.textDecoration === 'underline') node.decoration = 'underline';
    if (css.textTransform === 'uppercase') node.case = 'upper';
    ctx.frame.children.push(node);
    ids.push(node.id);
    return { w: w + margin[1] + margin[3], h: h + margin[0] + margin[2], ids };
  }

  // A box of other elements: its background, then its children placed by flow or flexbox, all in a group.
  const w0 = Math.min(maxW, Math.max(minW, ownW ?? (isBlock ? avail - margin[1] - margin[3] : avail)));
  const box = boxLayer(ctx, el, css, x, y, w0, ownH ?? 1, name);
  const mine = el.children.length > 1 || (box && el.children.length > 0) ? freshId(ctx.doc, 'g') : group;
  if (mine !== group) (ctx.frame.groups ??= []).push({ id: mine!, name, ...(group ? { parent: group } : {}) });
  if (box) { box.group = mine; if (mine !== group) box.name = 'Background'; }
  const flex = css.display === 'flex' || css.display === 'inline-flex';
  const row = flex && css.flexDirection !== 'column' && css.flexDirection !== 'column-reverse';
  const gap = px(css.gap) ?? px(row ? css.columnGap : css.rowGap) ?? 0;
  const innerW = w0 - pad[1] - pad[3];
  const kids = el.children.filter((c) => typeof c === 'string' || c.tag !== '#var').map((c) => (typeof c === 'string' ? { tag: 'span', attrs: {}, children: [c], raw: c } as JsxEl : c)).filter((c) => c.tag !== 'br');
  const flowing = kids.filter((c) => styleOf(c).position !== 'absolute' && styleOf(c).position !== 'fixed');
  const absolute = kids.filter((c) => !flowing.includes(c));
  const ids: string[] = box ? [box.id] : [];
  const placed: { el: JsxEl; p: Placed; x: number; y: number }[] = [];
  let cx = x + pad[3], cy = y + pad[0], rowH = 0, contentW = 0;
  for (const c of flowing) {
    const cs = styleOf(c);
    const stretch = !row && (!flex || (css.alignItems ?? 'stretch') === 'stretch') && cs.alignSelf === undefined;
    const p = place(ctx, c, cx, cy, row ? Math.max(1, x + pad[3] + innerW - cx) : innerW, t, mine, stretch && !(INLINE.has(c.tag) && !flex));
    placed.push({ el: c, p, x: cx, y: cy });
    ids.push(...p.ids);
    if (row) { cx += p.w + gap; rowH = Math.max(rowH, p.h); contentW = cx - gap - (x + pad[3]); } else { cy += p.h + gap; contentW = Math.max(contentW, p.w); }
  }
  const contentH = row ? rowH : Math.max(0, cy - gap - (y + pad[0]));
  const w = ownW ?? (isBlock ? w0 : Math.min(w0, contentW + pad[1] + pad[3]));
  const h = ownH ?? contentH + pad[0] + pad[2];
  // Alignment: along (justifyContent) and across (alignItems), moving what was placed.
  const along = String(css.justifyContent ?? 'flex-start'), across = String(css.alignItems ?? 'stretch');
  if (flex && placed.length) {
    const free = (row ? innerW - contentW : h - pad[0] - pad[2] - contentH);
    const each = along === 'space-between' && placed.length > 1 ? free / (placed.length - 1) : 0;
    const start = along === 'center' ? free / 2 : along === 'flex-end' || along === 'end' ? free : 0;
    placed.forEach((q, i) => {
      const shift = Math.max(0, start + each * i);
      const crossFree = row ? h - pad[0] - pad[2] - q.p.h : innerW - q.p.w;
      const cross = across === 'center' ? crossFree / 2 : across === 'flex-end' || across === 'end' ? crossFree : 0;
      const dx = row ? shift : cross, dy = row ? cross : shift;
      if (dx || dy) moveIds(ctx, q.p.ids, dx, dy, q.el, row);
    });
  }
  for (const c of absolute) {
    const cs = styleOf(c);
    const left = px(cs.left, w), top = px(cs.top, h), right = px(cs.right, w), bottom = px(cs.bottom, h);
    const cw = px(cs.width, w);
    const p0 = place(ctx, c, x + (left ?? 0), y + (top ?? 0), cw ?? (left !== null && right !== null ? w - left - right : w), t, mine, cw === null && left !== null && right !== null);
    const dx = left === null && right !== null ? w - right - p0.w : 0, dy = top === null && bottom !== null ? h - bottom - p0.h : 0;
    if (dx || dy) moveIds(ctx, p0.ids, dx, dy, c, false);
    ids.push(...p0.ids);
  }
  if (box) { box.w = Math.max(1, w); box.h = Math.max(1, h); }
  return { w: w + margin[1] + margin[3], h: h + margin[0] + margin[2], ids };
}

function moveIds(ctx: Ctx, ids: readonly string[], dx: number, dy: number, el: JsxEl, _row: boolean): void {
  for (const n of ctx.frame.children) if (ids.includes(n.id)) { n.x += dx; n.y += dy; }
  // An inline SVG placed later moves with the rest.
  for (const s of ctx.svgs) if (el.raw.includes(s.raw)) { s.box.x += dx; s.box.y += dy; }
}

/** A colour custom property's name as a style name: `--brand-blue` is Brand Blue. */
const styleName = (v: string) => v.slice(2).split(/[-_]/).filter(Boolean).map((w) => w[0]!.toUpperCase() + w.slice(1)).join(' ');

/**
 * The file's component as a new frame added to the design (placed at `at`), or why it cannot be. Returns the frame's id
 * and how many parts were left out (worked out as the code runs).
 */
export function reactToFrame(doc: DesignDoc, source: string, at: { x: number; y: number }, measure: (text: string, font: string) => number, fallbackName = 'Screen'): { frame: string; skipped: number } | { error: string } {
  const { components, main, skipped } = readComponents(source);
  if (!main) return { error: 'No component returning JSX was found in that file.' };
  const root = components.get(main)!;
  const css = styleOf(root);
  // Colour custom properties on any element: styles, reusing ones the design has under the same variable name.
  const vars = new Map<string, string>();
  const collect = (el: JsxEl) => {
    for (const [k, v] of Object.entries(styleOf(el))) {
      if (!k.startsWith('--') || vars.has(k)) continue;
      const colour = cssColour(v, new Map());
      if (!colour) continue;
      const have = doc.styles.find((s) => varName(s.name) === k);
      if (have) vars.set(k, have.name);
      else { const name = styleName(k) || k; doc.styles.push({ name, color: colour }); vars.set(k, name); }
    }
    el.children.forEach((c) => { if (typeof c !== 'string') collect(c); });
  };
  collect(root);
  for (const el of components.values()) collect(el);
  const id = freshId(doc, 'f');
  const w = px(css.width) ?? px(css.maxWidth) ?? 390;
  const frame: DesignFrame = { id, name: String(root.attrs['aria-label'] ?? main.replace(/([a-z])([A-Z])/g, '$1 $2')) || fallbackName, x: at.x, y: at.y, w, h: px(css.height) ?? px(css.minHeight) ?? 1, fill: cssColour(css.background ?? css.backgroundColor, vars) ?? '#ffffff', radius: px(css.borderRadius) ?? 0, stroke: 'transparent', strokeWidth: 0, children: [] };
  doc.frames.push(frame);
  const ctx: Ctx = { doc, frame, components, vars, depth: 0, measure, unresolved: 0, svgs: [] };
  const base: Type = { size: 16, weight: 400, color: '#1d1d1f', align: 'left', lineHeight: 1.25, letter: 0 };
  // The root is the frame: its own background is the frame's, so only its children become layers.
  const inner: JsxEl = { ...root, attrs: { ...root.attrs, style: { ...css, background: undefined, backgroundColor: undefined, border: undefined, boxShadow: undefined, width: w, margin: 0 } } };
  const got = place(ctx, inner, 0, 0, w, typeFor(root, css, base, vars), undefined, true);
  if (frame.h <= 1) frame.h = Math.max(1, Math.ceil(got.h));
  // The root's own group is the frame itself: what is in it goes up to the top.
  if (root.children.length > 1 && frame.groups?.[0] && !frame.groups[0].parent) {
    const rootGroup = frame.groups[0].id;
    for (const n of frame.children) if (n.group === rootGroup) delete n.group;
    for (const g of frame.groups) if (g.parent === rootGroup) delete g.parent;
    for (const s of ctx.svgs) if (s.group === rootGroup) delete s.group;
    frame.groups = frame.groups.slice(1);
  }
  // A root flexbox of single layers stays auto layout, so it can be edited as one.
  const flex = css.display === 'flex' && !(frame.groups?.length) && ctx.svgs.length === 0;
  if (flex) {
    const pad = sides(css, 'padding');
    const across = String(css.alignItems ?? 'stretch');
    frame.layout = { dir: css.flexDirection === 'column' ? 'column' : 'row', gap: px(css.gap) ?? 0, pad: pad[0], align: across === 'center' ? 'center' : across === 'flex-end' || across === 'end' ? 'end' : 'start', ...(px(css.height) === null ? { hug: true } : {}) } as Layout;
  }
  // Inline SVG: read as paths, fitted to where it was placed.
  for (const s of ctx.svgs) {
    const ids = placeSvg(doc, frame, s.raw, { x: s.box.x + s.box.w / 2, y: s.box.y + s.box.h / 2 }, s.name);
    if (!ids) continue;
    const nodes = frame.children.filter((n) => ids.includes(n.id));
    const x0 = Math.min(...nodes.map((n) => n.x)), y0 = Math.min(...nodes.map((n) => n.y));
    const x1 = Math.max(...nodes.map((n) => n.x + n.w)), y1 = Math.max(...nodes.map((n) => n.y + n.h));
    const sx = s.box.w / Math.max(1, x1 - x0), sy = s.box.h / Math.max(1, y1 - y0);
    for (const n of nodes) { n.x = s.box.x + (n.x - x0) * sx; n.y = s.box.y + (n.y - y0) * sy; n.w *= sx; n.h *= sy; }
    const top = frame.groups!.find((g) => g.id === nodes[0]!.group && !g.parent) ?? frame.groups!.find((g) => nodes.some((n) => n.group === g.id))!;
    top.name = s.name;
    if (s.group) top.parent = s.group;
  }
  for (const n of frame.children) { n.x = Math.round(n.x); n.y = Math.round(n.y); n.w = Math.max(1, Math.round(n.w)); n.h = Math.max(1, Math.round(n.h)); }
  // Groups with one layer and no reason to be (a wrapper) are let go: the layer goes up to the group above.
  for (const g of [...(frame.groups ?? [])]) {
    const members = frame.children.filter((n) => n.group === g.id), sub = (frame.groups ?? []).filter((x) => x.parent === g.id);
    if (members.length + sub.length === 0 || (members.length === 1 && sub.length === 0 && members[0]!.name !== 'Background')) {
      for (const n of members) { if (g.parent) n.group = g.parent; else delete n.group; if (/^(Label|Text|Path|Vector)$/.test(n.name)) n.name = g.name; }
      frame.groups = frame.groups!.filter((x) => x.id !== g.id);
    }
  }
  if (frame.groups?.length === 0) delete frame.groups;
  return { frame: id, skipped: skipped + ctx.unresolved };
}
