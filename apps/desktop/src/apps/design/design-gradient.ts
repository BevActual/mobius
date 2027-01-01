import { MAX_MID, type Gradient, type GradientStop } from './design-format';

/** Changing a gradient's colors: the ones between its two ends, in order along it. */

const place = (at: number) => Math.round(Math.max(0, Math.min(1, at)) * 1000) / 1000;
const withMid = (g: Gradient, mid: GradientStop[]): Gradient => { const { mid: _old, ...rest } = g; return mid.length ? { ...rest, mid } : rest; };

/** A color added at a place along it (null when it holds as many as it can). */
export function addStop(g: Gradient, at: number, color: string): { gradient: Gradient; index: number } | null {
  const mid = g.mid ?? [];
  if (mid.length >= MAX_MID) return null;
  const stop = { color, at: place(at) }, after = mid.findIndex((m) => m.at > stop.at), index = after < 0 ? mid.length : after;
  return { gradient: withMid(g, [...mid.slice(0, index), stop, ...mid.slice(index)]), index };
}

/** A color moved along it, never past the ones beside it, so the order stays. */
export function moveStop(g: Gradient, index: number, at: number): Gradient {
  const mid = g.mid ?? [];
  const low = mid[index - 1]?.at ?? 0, high = mid[index + 1]?.at ?? 1;
  return withMid(g, mid.map((m, i) => (i === index ? { ...m, at: place(Math.max(low, Math.min(high, at))) } : m)));
}

export const paintStop = (g: Gradient, index: number, color: string): Gradient => withMid(g, (g.mid ?? []).map((m, i) => (i === index ? { ...m, color } : m)));
export const removeStop = (g: Gradient, index: number): Gradient => withMid(g, (g.mid ?? []).filter((_, i) => i !== index));

/** Its ends changed over, the ones between with them. */
export const reversed = (g: Gradient): Gradient => withMid({ ...g, from: g.to, to: g.from }, [...(g.mid ?? [])].reverse().map((m) => ({ ...m, at: place(1 - m.at) })));

/** Straight or round, keeping its colors. */
export function asKind(g: Gradient, radial: boolean): Gradient {
  const { radial: _r, cx: _x, cy: _y, ...rest } = g;
  return radial ? { ...rest, radial: true } : rest;
}

/** A color fading out downward, as a fill laid over another starts. */
export const fading = (color: string): Gradient => {
  const c = /^#[0-9a-f]{6}/i.test(color) ? color : '#000000';
  return { angle: 180, from: c, to: `${c.slice(0, 7)}00` };
};

/** The color halfway between two (`#rrggbb` or with its see-through part), `t` of the way. */
export function between(a: string, b: string, t: number): string {
  const read = (c: string) => [1, 3, 5, 7].map((i) => (c.length > i ? parseInt(c.slice(i, i + 2), 16) || 0 : 255));
  const x = read(a), y = read(b), out = x.map((v, i) => Math.round(v + (y[i]! - v) * t).toString(16).padStart(2, '0'));
  return `#${out.slice(0, 3).join('')}${out[3] === 'ff' ? '' : out[3]}`;
}
