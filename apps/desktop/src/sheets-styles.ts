import type { CellStyle, RuleTone, SheetStyles } from '@mobius/shared';
import { cellName } from './sheets-view';
import { toneColour } from './sheets-rules';

/** The most cells one change styles at once (the core keeps styles for 20,000 cells a sheet). */
export const MAX_STYLED = 20_000;

type Range = { r0: number; c0: number; r1: number; c1: number };
export type StyleChange = { toggle: 'b' | 'i' | 'u' } | { fill: RuleTone | null } | { ink: RuleTone | null } | { align: 'left' | 'center' | 'right' | null } | { clear: true };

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
      if (Object.keys(s).length) next[k] = s; else delete next[k];
    }
  }
  if (Object.keys(next).length > MAX_STYLED) return null;
  return next;
}

/** A styled cell's look: CSS variables and data attributes the grid's stylesheet reads. */
export function cellLook(s: CellStyle | undefined): { vars: Record<string, string>; attrs: Record<string, string | true | undefined> } {
  if (!s) return { vars: {}, attrs: {} };
  return {
    vars: { ...(s.fill ? { '--cell-fill': `color-mix(in srgb, ${toneColour(s.fill)} 28%, transparent)` } : {}), ...(s.ink ? { '--cell-ink': toneColour(s.ink) } : {}) },
    attrs: { 'data-b': s.b || undefined, 'data-i': s.i || undefined, 'data-u': s.u || undefined, 'data-fill': s.fill ? true : undefined, 'data-ink': s.ink ? true : undefined, 'data-align': s.align },
  };
}
