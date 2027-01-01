import { typeOf, type Decoration, type DesignDoc, type DesignNode, type TextRun } from './design-format';

/**
 * Rich text: parts of a text layer's text set apart (`runs`, from one character to before another) in another weight,
 * italic, another colour or underlined; and text boxes that follow their words (`autoSize`). Runs never overlap, are
 * kept in order, and follow the text as it is typed.
 */

/** How one part of the text is set, over the layer's own. */
export interface RunLook { weight?: number; italic?: boolean; color?: string; decoration?: Decoration }
/** A stretch of text and how it is set: the layer's own look, with a run's over it. */
export interface Piece extends RunLook { text: string; from: number }

const KEYS = ['weight', 'italic', 'color', 'decoration'] as const;
const lookOf = (r: RunLook): RunLook => Object.fromEntries(KEYS.filter((k) => r[k] !== undefined).map((k) => [k, r[k]])) as RunLook;
const sameLook = (a: RunLook, b: RunLook) => KEYS.every((k) => a[k] === b[k]);

/** The text in pieces, each with the run it is in (or none), covering all of it in order. */
export function pieces(text: string, runs: readonly TextRun[] | undefined): Piece[] {
  if (!runs?.length) return [{ text, from: 0 }];
  const out: Piece[] = [];
  let at = 0;
  for (const r of runs) {
    const from = Math.max(at, Math.min(r.from, text.length)), to = Math.min(r.to, text.length);
    if (from > at) out.push({ text: text.slice(at, from), from: at });
    if (to > from) out.push({ text: text.slice(from, to), from, ...lookOf(r) });
    at = Math.max(at, to);
  }
  if (at < text.length) out.push({ text: text.slice(at), from: at });
  return out.filter((p) => p.text.length > 0);
}

/** Runs tidied: empty and plain ones gone, touching ones with the same look joined. */
function tidy(list: TextRun[]): TextRun[] {
  const out: TextRun[] = [];
  for (const r of list.filter((x) => x.to > x.from && KEYS.some((k) => x[k] !== undefined)).sort((a, b) => a.from - b.from)) {
    const last = out[out.length - 1];
    if (last && last.to === r.from && sameLook(last, r)) last.to = r.to;
    else out.push({ ...r });
  }
  return out;
}

/**
 * A look set on part of the text, over what is there: a key given `null` is taken off. The rest of each run it
 * covers keeps its look.
 */
export function styleRange(text: string, runs: readonly TextRun[] | undefined, from: number, to: number, look: { [K in keyof RunLook]?: RunLook[K] | null }): TextRun[] {
  from = Math.max(0, Math.min(from, text.length));
  to = Math.max(from, Math.min(to, text.length));
  if (to === from) return [...(runs ?? [])];
  const out: TextRun[] = [];
  for (const p of pieces(text, runs)) {
    const end = p.from + p.text.length;
    const parts: [number, number, boolean][] = [[p.from, Math.min(end, from), false], [Math.max(p.from, from), Math.min(end, to), true], [Math.max(p.from, to), end, false]];
    for (const [a, b, inside] of parts) {
      if (b <= a) continue;
      const base = lookOf(p);
      if (inside) for (const k of KEYS) { const v = look[k]; if (v === null) delete base[k]; else if (v !== undefined) (base as Record<string, unknown>)[k] = v; }
      out.push({ from: a, to: b, ...base });
    }
  }
  return tidy(out);
}

/** Whether all of a range has a look (for a toggle: bold if it is not all bold already). */
export function rangeHas(text: string, runs: readonly TextRun[] | undefined, from: number, to: number, key: keyof RunLook, value: unknown): boolean {
  if (to <= from) return false;
  return pieces(text, runs).filter((p) => p.from < to && p.from + p.text.length > from).every((p) => p[key] === value);
}

/** Runs moved with an edit of the text: what was before and after the changed part keeps its look. */
export function shiftRuns(before: string, after: string, runs: readonly TextRun[] | undefined): TextRun[] | undefined {
  if (!runs?.length || before === after) return runs ? [...runs] : undefined;
  let start = 0;
  while (start < before.length && start < after.length && before[start] === after[start]) start++;
  let tail = 0;
  while (tail < before.length - start && tail < after.length - start && before[before.length - 1 - tail] === after[after.length - 1 - tail]) tail++;
  const oldEnd = before.length - tail, newEnd = after.length - tail, delta = newEnd - oldEnd;
  const move = (i: number, isEnd: boolean) => (i < start || (i === start && !isEnd) ? i : i >= oldEnd ? i + delta : isEnd ? newEnd : start);
  const out = tidy(runs.map((r) => {
    // Typing just before a run (not at the very start) takes the look before it, so the run moves on.
    const from = r.from === start && oldEnd === start && start > 0 ? r.from + delta : move(r.from, false);
    // Typing at the end of a run carries its look on, as in any editor.
    const to = r.to === start && oldEnd === start && r.to > r.from ? newEnd : move(r.to, true);
    return { ...r, from, to };
  }));
  return out.length ? out : undefined;
}

/** Lines of the text as wrapped, each with where it starts in the text (so its pieces can be found). */
export function placeLines(text: string, lines: readonly string[]): { text: string; from: number }[] {
  let at = 0;
  return lines.map((line) => {
    const found = line ? text.indexOf(line, at) : at;
    const from = found < 0 ? at : found;
    at = from + line.length;
    return { text: line, from };
  });
}

/** The pieces of one wrapped line. */
export function linePieces(all: readonly Piece[], line: { text: string; from: number }): Piece[] {
  const end = line.from + line.text.length;
  return all.flatMap((p) => {
    const a = Math.max(p.from, line.from), b = Math.min(p.from + p.text.length, end);
    return b > a ? [{ ...p, text: p.text.slice(a - p.from, b - p.from), from: a }] : [];
  });
}

/**
 * A text layer's box made to follow its words: as wide as its longest line and as tall as its lines (auto width), or as
 * tall as its lines at its own width (auto height). `measure` is a run of text's width in the layer's type; `wrap`
 * breaks the text into lines that fit a width. Parts set apart are measured by `part`, in their own weight.
 */
export function fitText(n: DesignNode, doc: Pick<DesignDoc, 'textStyles'>, measure: (s: string) => number, wrap: (text: string, width: number) => string[], part: (p: Piece) => number = (p) => measure(p.text)): void {
  if (n.type !== 'text' || !n.autoSize) return;
  const t = typeOf(n, doc);
  const lineH = t.size * t.lineHeight;
  const text = n.case === 'upper' ? n.text.toUpperCase() : n.case === 'lower' ? n.text.toLowerCase() : n.text;
  if (n.autoSize === 'width') {
    const paras = text.split('\n');
    const all = n.runs?.length ? pieces(text, n.runs) : null;
    const widths = all ? placeLines(text, paras).map((l) => linePieces(all, l).reduce((w, p) => w + part(p), 0)) : paras.map((p) => measure(p));
    n.w = Math.max(1, Math.ceil(Math.max(...widths) + 1));
    n.h = Math.max(1, Math.ceil(paras.length * lineH));
  } else {
    n.h = Math.max(1, Math.ceil(wrap(text, n.w).length * lineH));
  }
}

/** How big new text starts in a frame: 20 on a phone, 36 on a slide, so it reads the same when all of the frame shows. */
export function startSize(frame: { w: number; h: number }): number {
  return Math.min(96, Math.max(12, Math.round((20 * (Math.min(frame.w, frame.h) / 393) ** 0.6) / 4) * 4));
}

/**
 * Words typed on the canvas, with a box that shows all of them. One as wide as its words starts to wrap where they
 * would run out of the frame; one of a set size grows down when they no longer fit in it. `fit` fits the box to its words.
 */
export function typeWords(n: DesignNode, frame: { w: number; layout?: unknown }, text: string, fit: (n: DesignNode) => void): void {
  const wasWhole = (() => { const t = { ...n, autoSize: 'height' as const }; fit(t); return t.h <= n.h; })();
  const inside = n.x + n.w <= frame.w;
  if (n.text !== text) { const runs = shiftRuns(n.text, text, n.runs); if (runs) n.runs = runs; else delete n.runs; }
  n.text = text;
  if (!n.autoSize) {
    const t = { ...n, autoSize: 'height' as const };
    fit(t);
    if (wasWhole && t.h > n.h) { n.autoSize = 'height'; n.h = t.h; }
    return;
  }
  fit(n);
  const room = Math.round(frame.w - n.x - n.size);
  if (n.autoSize === 'width' && inside && !frame.layout && n.x + n.w > frame.w && room >= n.size * 4) { n.autoSize = 'height'; n.w = room; fit(n); }
}
