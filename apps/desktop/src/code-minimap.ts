/**
 * The minimap beside the code editor (Settings › Code, the editor's menu): the file drawn small, a row of it two
 * pixels high, with the part in view marked. A file taller than the map scrolls in it, slower than the editor does, so
 * its start and end are both reached. CodeMinimap.tsx draws it; this is where things are on it.
 */
export const MINIMAP_KEY = 'mobius.code.minimap';
/** The map's width, a row's height and a character's width, in CSS pixels. */
export const MAP_WIDTH = 84;
export const MAP_ROW = 2;
export const MAP_CHAR = 1;
/** The narrowest editor that keeps room for a map: in a narrower one (four side by side) the code has it all. */
export const MAP_MIN_EDITOR = 520;

export function readMinimap(): boolean {
  try { return window.localStorage.getItem(MINIMAP_KEY) !== '0'; } catch { return true; }
}
export function keepMinimap(on: boolean): void {
  try { window.localStorage.setItem(MINIMAP_KEY, on ? '1' : '0'); } catch { /* Not kept. */ }
}

/** Where the editor is: how far down it is scrolled, its height, and how tall its text is, in the editor's pixels. */
export interface MapView { top: number; height: number; content: number; line: number; rows: number }
export interface MapPlace {
  /** The first row drawn, with the part of a row scrolled past (12.5 is half way through row 12). */
  first: number;
  /** Where the part in view starts and how tall it is, in the map's pixels. */
  sliderTop: number;
  sliderHeight: number;
  /** How far the slider can travel, for a drag. */
  travel: number;
}

export function mapPlace(view: MapView, height: number): MapPlace {
  const whole = view.rows * MAP_ROW;
  const most = Math.max(0, view.content - view.height);
  const part = most > 0 ? Math.min(1, Math.max(0, view.top / most)) : 0;
  const first = (part * Math.max(0, whole - height)) / MAP_ROW;
  const sliderHeight = Math.min(height, Math.max(8, (view.height / view.line) * MAP_ROW));
  const travel = Math.max(0, Math.min(height, whole) - sliderHeight);
  return { first, sliderTop: part * travel, sliderHeight, travel };
}

/** The editor's scroll once the slider was dragged `by` map pixels from where the editor was at `from`. */
export function dragTo(view: MapView, height: number, from: number, by: number): number {
  const { travel } = mapPlace(view, height);
  const most = Math.max(0, view.content - view.height);
  return travel > 0 ? Math.min(most, Math.max(0, from + (by / travel) * most)) : from;
}

/** The editor's scroll that puts the row at `y` on the map in the middle of the view. */
export function jumpTo(view: MapView, height: number, y: number): number {
  const row = Math.min(view.rows - 1, Math.floor(mapPlace(view, height).first + y / MAP_ROW));
  return Math.min(Math.max(0, view.content - view.height), Math.max(0, (row + 0.5) * view.line - view.height / 2));
}

/** The inked runs of a line: where each stretch without a space starts and ends (in columns), and its colour. */
export function inkOf<K extends string>(tokens: readonly { t: string; k: K }[], tab: number, most: number): { from: number; to: number; k: K }[] {
  const out: { from: number; to: number; k: K }[] = [];
  let x = 0;
  for (const { t, k } of tokens) {
    let start = -1;
    for (let i = 0; i < t.length; i += 1) {
      const c = t[i]!;
      const space = c === ' ' || c === '\t';
      if (!space && start < 0) start = x;
      if (space && start >= 0) { out.push({ from: start, to: x, k }); start = -1; }
      x += c === '\t' ? tab - (x % tab) : 1;
      if (x >= most) { if (start >= 0) out.push({ from: start, to: most, k }); return out; }
    }
    if (start >= 0) out.push({ from: start, to: x, k });
  }
  return out;
}
