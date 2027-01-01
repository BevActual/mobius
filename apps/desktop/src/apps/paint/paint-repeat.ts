/**
 * Pictures that repeat (docs/design/paint.md, Pictures that repeat): paint that goes off one edge comes in at the other,
 * so copies of the picture laid side by side show no seam. For the ground and the walls of a game, wallpaper and cloth.
 */
export interface Size { w: number; h: number }

/** `v` brought into 0 to `n`. */
export const within = (v: number, n: number): number => ((v % n) + n) % n;

/** Where something reaching `r` each way from (`x`, `y`) shows in the picture: once for each edge it goes over, and once inside. */
export function copiesOf(x: number, y: number, r: number, size: Size): [number, number][] {
  const along = (v: number, n: number) => {
    const out: number[] = [];
    for (let k = Math.ceil((-r - v) / n); v + k * n < n + r; k++) out.push(v + k * n);
    return out;
  };
  const xs = along(x, size.w);
  return along(y, size.h).flatMap((cy) => xs.map((cx): [number, number] => [cx, cy]));
}

/** A box that may go over the edges, as the boxes inside the picture it covers. */
export function partsOf(box: { x: number; y: number; w: number; h: number }, size: Size): { x: number; y: number; w: number; h: number }[] {
  const along = (from: number, long: number, n: number): [number, number][] => {
    if (long >= n) return [[0, n]];
    const at = within(from, n);
    return at + long <= n ? [[at, long]] : [[at, n - at], [0, at + long - n]];
  };
  const xs = along(box.x, box.w, size.w);
  return along(box.y, box.h, size.h).flatMap(([y, h]) => xs.map(([x, w]) => ({ x, y, w, h })));
}

/** Draws `from` moved by half its size each way, going round the edges: what met at the edges meets in the middle, where a seam can be mended. */
export function shiftByHalf(g: { drawImage: (from: HTMLCanvasElement, x: number, y: number) => void }, from: HTMLCanvasElement, size: Size): void {
  const x = Math.floor(size.w / 2), y = Math.floor(size.h / 2);
  for (const dx of [x, x - size.w]) for (const dy of [y, y - size.h]) g.drawImage(from, dx, dy);
}

const KEY = 'mobius.paint.repeats', KEPT = 100;
const names = (): string[] => { try { const v: unknown = JSON.parse(window.localStorage.getItem(KEY) ?? '[]'); return Array.isArray(v) ? v.filter((n): n is string => typeof n === 'string') : []; } catch { return []; } };
/** Whether a picture repeats is remembered for each picture on this computer, the newest hundred. */
export const isRepeating = (name: string): boolean => names().includes(name);
export function keepRepeating(name: string, on: boolean): void {
  const rest = names().filter((n) => n !== name);
  try { window.localStorage.setItem(KEY, JSON.stringify(on ? [name, ...rest].slice(0, KEPT) : rest)); } catch { /* Not kept. */ }
}
