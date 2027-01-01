/**
 * Colours in style sheets (Code): each `#rgb`, `#rrggbb` (with or without alpha) and `rgb()`/`rgba()` in a line,
 * shown under the text in its own colour. A click opens the system's colour picker, and the chosen colour is written
 * back as hex, keeping the alpha the old one had.
 */
export interface ColourAt { from: number; to: number; text: string; css: string; hex: string; alpha: string }

const COLOUR = /#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})(?![\w-])|rgba?\(\s*\d{1,3}%?\s*[, ]\s*\d{1,3}%?\s*[, ]\s*\d{1,3}%?\s*(?:[,/]\s*(?:0|1|0?\.\d+|\d{1,3}%)\s*)?\)/g;

const two = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');

/** A colour's `#rrggbb` and its alpha as two hex digits ('' when it is opaque), or null when it isn't one. */
export function hexOf(text: string): { hex: string; alpha: string } | null {
  const h = /^#([0-9a-fA-F]+)$/.exec(text)?.[1];
  if (h) {
    const full = h.length <= 4 ? [...h].map((c) => c + c).join('') : h;
    if (full.length !== 6 && full.length !== 8) return null;
    return { hex: `#${full.slice(0, 6).toLowerCase()}`, alpha: full.length === 8 ? full.slice(6).toLowerCase() : '' };
  }
  const m = /^rgba?\((.*)\)$/.exec(text.trim());
  if (!m) return null;
  const parts = m[1]!.split(/[\s,/]+/).filter(Boolean);
  if (parts.length < 3) return null;
  const num = (p: string) => (p.endsWith('%') ? (parseFloat(p) * 255) / 100 : parseFloat(p));
  const [r, g, b] = parts.slice(0, 3).map(num) as [number, number, number];
  const a = parts[3] === undefined ? 1 : parts[3].endsWith('%') ? parseFloat(parts[3]) / 100 : parseFloat(parts[3]);
  return { hex: `#${two(r)}${two(g)}${two(b)}`, alpha: a >= 1 ? '' : two(a * 255) };
}

/** The colours written in one line. */
export function coloursIn(line: string): ColourAt[] {
  const out: ColourAt[] = [];
  for (const m of line.matchAll(COLOUR)) {
    const got = hexOf(m[0]);
    if (got && out.length < 40) out.push({ from: m.index!, to: m.index! + m[0].length, text: m[0], css: m[0], ...got });
  }
  return out;
}

/** What a colour picked for `was` is written as: hex, with `was`'s alpha kept. */
export function pickedText(was: ColourAt, picked: string): string {
  return `${picked.toLowerCase()}${was.alpha}`;
}

/** Style sheets and the files that hold them, where colours are shown. */
export const showsColours = (path: string) => /\.(css|scss|sass|less|styl|html?|svelte|vue)$/i.test(path);
