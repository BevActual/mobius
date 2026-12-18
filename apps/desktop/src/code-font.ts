/**
 * The code editor's text size, kept on this computer for every project: Ctrl+= and Ctrl+- in the editor (Ctrl+0 back
 * to 13), the editor's right-click menu, or Settings > Code. Lines are as tall as the text needs, 20 px at 13.
 */
export const CODE_FONT_KEY = 'mobius.code.fontSize';
export const CODE_FONT_SIZES = [10, 11, 12, 13, 14, 15, 16, 18, 20, 24] as const;
export const CODE_FONT_DEFAULT = 13;

/** The size kept, or 13 when none (or an odd one) is. */
export function readCodeFont(): number {
  try {
    const v = Number(window.localStorage.getItem(CODE_FONT_KEY));
    return (CODE_FONT_SIZES as readonly number[]).includes(v) ? v : CODE_FONT_DEFAULT;
  } catch { return CODE_FONT_DEFAULT; }
}

/** The next size up (1) or down (-1) from `size`, staying in the list. */
export function stepCodeFont(size: number, by: 1 | -1): number {
  const list = CODE_FONT_SIZES as readonly number[];
  const at = list.findIndex((s) => s >= size);
  const i = at < 0 ? list.length - 1 : list[at] === size ? at + by : by > 0 ? at : at - 1;
  return list[Math.max(0, Math.min(list.length - 1, i))]!;
}

/** A line's height for a text size: 20 px at 13, as the editor was drawn before sizes could change. */
export const lineFor = (size: number): number => Math.round((size * 20) / 13);
