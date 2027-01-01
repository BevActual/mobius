import type { CellStyle, RuleTone, SheetStyles } from '@mobius/shared';
import { cellName, parseRange } from './sheets-view';
import { toneColour } from './sheets-rules';

/** The most cells one change styles at once (the core keeps styles for 20,000 cells a sheet). */
export const MAX_STYLED = 20_000;

type Range = { r0: number; c0: number; r1: number; c1: number };
export type StyleChange = { toggle: 'b' | 'i' | 'u' } | { fill: RuleTone | null } | { ink: RuleTone | null } | { align: 'left' | 'center' | 'right' | null } | { border: BorderKind } | { clear: true } | { pick: string[] | null } | { check: boolean } | { open: boolean };
/** Excel's Borders menu: lines on every cell's sides, round the outside of the range, along its top or bottom, or none. */
export type BorderKind = 'all' | 'outside' | 'top' | 'bottom' | 'none';

/** Sides in one order (top, right, bottom, left), each once. */
export function sidesOf(text: string): string {
  return [...'trbl'].filter((s) => text.includes(s)).join('');
}

/** The sides a cell at (r, c) of a range gets from a Borders choice. */
function borderFor(kind: BorderKind, g: Range, r: number, c: number): string {
  if (kind === 'all') return 'trbl';
  if (kind === 'top') return r === g.r0 ? 't' : '';
  if (kind === 'bottom') return r === g.r1 ? 'b' : '';
  if (kind === 'outside') return `${r === g.r0 ? 't' : ''}${c === g.c1 ? 'r' : ''}${r === g.r1 ? 'b' : ''}${c === g.c0 ? 'l' : ''}`;
  return '';
}

/** Whether every cell of the range has bold (italic, underline) on: the button shows pressed, and pressing turns it off. */
export function allHave(styles: SheetStyles | undefined, g: Range, key: 'b' | 'i' | 'u'): boolean {
  for (let r = g.r0; r <= g.r1; r++) for (let c = g.c0; c <= g.c1; c++) if (!styles?.[cellName(r, c)]?.[key]) return false;
  return true;
}

/**
 * The sheet's styles after a change to a range, as Excel's Home › Font: bold, italic and underline turn on for all of
 * it unless all of it has them already; a colour or alignment is set (null takes it off); clear makes the cells plain.
 * Null when the range is too big to style.
 */
export function restyle(styles: SheetStyles | undefined, g: Range, change: StyleChange): SheetStyles | null {
  if ((g.r1 - g.r0 + 1) * (g.c1 - g.c0 + 1) > MAX_STYLED) return null;
  const next: SheetStyles = { ...styles };
  const on = 'toggle' in change ? !allHave(styles, g, change.toggle) : false;
  for (let r = g.r0; r <= g.r1; r++) {
    for (let c = g.c0; c <= g.c1; c++) {
      const k = cellName(r, c);
      const s: CellStyle = 'clear' in change ? {} : { ...next[k] };
      if ('toggle' in change) { if (on) s[change.toggle] = true; else delete s[change.toggle]; }
      else if ('fill' in change) { if (change.fill) s.fill = change.fill; else delete s.fill; }
      else if ('ink' in change) { if (change.ink) s.ink = change.ink; else delete s.ink; }
      else if ('align' in change) { if (change.align) s.align = change.align; else delete s.align; }
      else if ('pick' in change) { if (change.pick?.length) { s.pick = [...change.pick]; delete s.check; } else delete s.pick; }
      else if ('check' in change) { if (change.check) { s.check = true; delete s.pick; } else delete s.check; }
      else if ('open' in change) { if (change.open) s.open = true; else delete s.open; }
      else if ('border' in change) {
        // None takes every line off; the others add their lines to what the cell has.
        const sides = change.border === 'none' ? '' : sidesOf((s.border ?? '') + borderFor(change.border, g, r, c));
        if (sides) s.border = sides; else delete s.border;
      }
      if (Object.keys(s).length) next[k] = s; else delete next[k];
    }
  }
  if (Object.keys(next).length > MAX_STYLED) return null;
  return next;
}

const BORDER_SHADOW: Record<string, string> = { t: 'inset 0 1px 0 var(--ink)', r: 'inset -1px 0 0 var(--ink)', b: 'inset 0 -1px 0 var(--ink)', l: 'inset 1px 0 0 var(--ink)' };

/** A styled cell's look: CSS variables and data attributes the grid's stylesheet reads. */
export function cellLook(s: CellStyle | undefined): { vars: Record<string, string>; attrs: Record<string, string | true | undefined>; shadows: string[] } {
  if (!s) return { vars: {}, attrs: {}, shadows: [] };
  return {
    // Borders are inset lines inside the cell, drawn under the selection's own edges.
    shadows: [...(s.border ?? '')].map((side) => BORDER_SHADOW[side]).filter((x): x is string => !!x),
    vars: { ...(s.fill ? { '--cell-fill': `color-mix(in srgb, ${toneColour(s.fill)} 28%, transparent)` } : {}), ...(s.ink ? { '--cell-ink': toneColour(s.ink) } : {}) },
    attrs: { 'data-b': s.b || undefined, 'data-i': s.i || undefined, 'data-u': s.u || undefined, 'data-fill': s.fill ? true : undefined, 'data-ink': s.ink ? true : undefined, 'data-align': s.align, 'data-border': s.border || undefined, 'data-pick': s.pick ? true : undefined, 'data-check': s.check || undefined },
  };
}

/** The most choices a dropdown holds, and the longest choice (as the core keeps them). */
export const MAX_CHOICES = 50;
export const MAX_CHOICE = 100;

/** A dropdown's choices from lines of text: trimmed, each once, the empty ones left out, no more than the core keeps. */
export function choicesFrom(text: string): string[] {
  const out: string[] = [];
  for (const line of text.split(/\r?\n/)) {
    const t = line.trim().slice(0, MAX_CHOICE);
    if (t && !out.includes(t)) out.push(t);
  }
  return out.slice(0, MAX_CHOICES);
}

/** Choices to start a dropdown with: the different values already in the chosen cells, in the order they come. */
export function choicesIn(values: readonly (readonly string[])[], g: Range): string[] {
  const seen: string[] = [];
  for (let r = g.r0; r <= g.r1 && r < values.length; r++) {
    for (let c = g.c0; c <= g.c1; c++) {
      const v = (values[r]?.[c] ?? '').trim();
      if (v && !seen.includes(v)) seen.push(v);
      if (seen.length >= MAX_CHOICES) return seen;
    }
  }
  return seen;
}

/** Whether a checkbox cell is ticked: TRUE (any case), or what reads as yes. */
export const isTicked = (value: string): boolean => /^(true|yes|1|x|✓)$/i.test(value.trim());

/** Whether every chosen cell is a checkbox, so Checkbox takes them away rather than adding them. */
export function allChecks(styles: SheetStyles | undefined, g: Range): boolean {
  for (let r = g.r0; r <= g.r1; r++) for (let c = g.c0; c <= g.c1; c++) if (!styles?.[cellName(r, c)]?.check) return false;
  return true;
}

/** Whether every chosen cell is left open on a protected sheet, so the button takes that away rather than adding it. */
export function allOpen(styles: SheetStyles | undefined, g: Range): boolean {
  for (let r = g.r0; r <= g.r1; r++) for (let c = g.c0; c <= g.c1; c++) if (!styles?.[cellName(r, c)]?.open) return false;
  return true;
}

/** The open cell Tab goes to on a protected sheet, as Excel: the next one along the rows, back to the first after the last. Null when none is open. */
export function nextOpen(styles: SheetStyles | undefined, from: { r: number; c: number }, back = false): { r: number; c: number } | null {
  const open = Object.entries(styles ?? {}).filter(([, s]) => s.open).map(([k]) => parseRange(k)).filter((g): g is Range => g !== null).map((g) => ({ r: g.r0, c: g.c0 }));
  if (open.length === 0) return null;
  const by = back ? -1 : 1;
  open.sort((a, b) => (a.r - b.r || a.c - b.c) * by);
  return open.find((p) => (p.r - from.r || p.c - from.c) * by > 0) ?? open[0]!;
}

/** The colours Format as table offers, as Excel's table styles: the header row in the colour, bands in grey. */
export const TABLE_TONES: readonly RuleTone[] = ['blue', 'green', 'teal', 'violet', 'amber', 'red', 'stone'];

/**
 * Excel's Home › Format as Table, kept as plain cell styles (so it goes to Excel and back as it looks): the first row
 * bold in the colour with a line under it, every other row below in a light grey band, a line under the last row.
 * Other fills in the range go, so choosing another colour restyles it; what else the cells have (italic, colours of
 * text, alignment) stays. Null when the range is too big, or has no row under its header.
 */
export function tableStyles(styles: SheetStyles | undefined, g: Range, tone: RuleTone): SheetStyles | null {
  if (g.r1 <= g.r0 || (g.r1 - g.r0 + 1) * (g.c1 - g.c0 + 1) > MAX_STYLED) return null;
  const next: SheetStyles = { ...styles };
  for (let r = g.r0; r <= g.r1; r++) {
    for (let c = g.c0; c <= g.c1; c++) {
      const k = cellName(r, c);
      const s: CellStyle = { ...next[k] };
      delete s.fill;
      const sides = (s.border ?? '').replace(/[tb]/g, '');
      if (r === g.r0) { s.b = true; s.fill = tone; s.border = sidesOf(`${sides}b`); }
      else {
        if ((r - g.r0) % 2 === 0) s.fill = 'stone';
        if (r === g.r1) s.border = sidesOf(`${sides}b`); else if (sides) s.border = sides; else delete s.border;
      }
      if (Object.keys(s).length) next[k] = s; else delete next[k];
    }
  }
  return Object.keys(next).length > MAX_STYLED ? null : next;
}
