import { FLOORS } from './rooms-format';

/**
 * The surfaces of a home in 3D: planks, tiles, cloth and stone, drawn here from noise as pictures two metres across that
 * repeat without a seam. They are nearly white, so a material's own color shows through them.
 */
export type Surface = 'planks' | 'grain' | 'tiles' | 'weave' | 'pile' | 'stone' | 'art';
export const surfaceRef = (s: Surface) => `rooms:${s}`;
export const SURFACES: readonly Surface[] = ['planks', 'grain', 'tiles', 'weave', 'pile', 'stone', 'art'];
export const isSurface = (ref: string) => ref.startsWith('rooms:');

/** The surface a floor's color is known by (oak and walnut are planks…), or none for a color of one's own. */
export function floorSurface(colour: string | undefined): Surface | undefined {
  const name = FLOORS.find((f) => f.colour === colour?.toLowerCase())?.name;
  return !colour || name === 'Oak' || name === 'Walnut' ? 'planks' : name === 'Tiles' || name === 'Slate' ? 'tiles' : name === 'Carpet' ? 'pile' : name === 'Concrete' ? 'stone' : undefined;
}

const hash = (x: number, y: number, k: number) => { let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(k, 2147483647); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const ease = (t: number) => t * t * (3 - 2 * t);
/** Smooth noise, 0 to 1, that repeats every `px` by `py` cells. */
function noise(x: number, y: number, px: number, py: number, k: number): number {
  const i = Math.floor(x), j = Math.floor(y), u = ease(x - i), v = ease(y - j), at = (a: number, b: number) => hash(((a % px) + px) % px, ((b % py) + py) % py, k);
  return (at(i, j) * (1 - u) + at(i + 1, j) * u) * (1 - v) + (at(i, j + 1) * (1 - u) + at(i + 1, j + 1) * u) * v;
}

type Pixel = readonly [number, number, number];
const grey = (v: number): Pixel => [v, v, v];
/** Wood along x: long soft bands and fine pores, `u` and `v` in turns of the whole picture. */
const wood = (u: number, v: number, k: number) => {
  const wave = noise(u * 3, v * 24, 3, 24, k) - 0.5, band = noise(u * 2, v * 60 + wave * 5, 2, 60, k + 1), pore = noise(u * 28, v * 420, 28, 420, k + 2);
  return 0.8 + 0.2 * band - 0.13 * Math.max(0, pore - 0.62) - 0.08 * noise(u * 5, v * 9, 5, 9, k + 3);
};

/** One place of a surface, `u` across and `v` down, 0 to 1. */
export function surfaceAt(s: Surface, u: number, v: number): Pixel {
  if (s === 'grain') { const w = wood(u, v, 5); return [Math.min(1, w * 1.05), w, w * 0.96]; }
  if (s === 'planks') {
    // Twelve rows of boards, each row's ends somewhere else, each board its own tone and grain.
    const rows = 12, y = v * rows, row = Math.floor(y), shift = hash(row, 1, 9), x = u * 1.5 + shift * 1.5, n = Math.floor(((x % 1.5) + 1.5) % 1.5 / 0.75);
    const across = y - row, along = (((x % 1.5) + 1.5) % 1.5) / 0.75 - n, tone = 0.86 + 0.18 * hash(row, n, 3), warm = 0.02 * (hash(row, n, 4) - 0.5);
    const seam = Math.min(1, Math.min(across, 1 - across) / 0.016) * Math.min(1, Math.min(along, 1 - along) / 0.0035), w = wood(u, v, 11 + row * 2 + n) * tone * (0.5 + 0.5 * seam);
    return [Math.min(1, w * (1.06 + warm)), Math.min(1, w), w * (0.94 - warm)];
  }
  if (s === 'tiles') {
    const n = 4, x = u * n, y = v * n, i = Math.floor(x), j = Math.floor(y), e = Math.min(x - i, 1 - x + i, y - j, 1 - y + j), grout = Math.min(1, Math.max(0, (e - 0.004) / 0.004));
    return grey((0.93 + 0.05 * hash(((i % n) + n) % n, ((j % n) + n) % n, 2) - 0.05 * noise(u * 14, v * 14, 14, 14, 21)) * (0.72 + 0.28 * grout));
  }
  if (s === 'weave') { const x = u * 256, y = v * 256, over = (Math.floor(x) + Math.floor(y)) % 2, a = Math.abs(((over ? x : y) % 1) - 0.5) * 2; return grey(0.93 - 0.12 * a - 0.07 * noise(u * 90, v * 90, 90, 90, 31)); }
  if (s === 'pile') return grey(0.8 + 0.2 * noise(u * 300, v * 300, 300, 300, 41) - 0.07 * noise(u * 8, v * 8, 8, 8, 42));
  if (s === 'stone') return grey(0.95 - 0.09 * noise(u * 6, v * 6, 6, 6, 51) - 0.05 * noise(u * 24, v * 24, 24, 24, 52) - 0.03 * noise(u * 200, v * 200, 200, 200, 53));
  // A painted study for the wall: a low sun over three hills.
  const hill = (k: number, h: number, a: number) => 1 - v < h + a * Math.sin(u * 6.28 * k + k * 2.1);
  if (hill(3, 0.24, 0.03)) return [0.23, 0.3, 0.27];
  if (hill(2, 0.36, 0.05)) return [0.71, 0.41, 0.29];
  if (hill(1, 0.47, 0.06)) return [0.86, 0.66, 0.5];
  return Math.hypot(u - 0.62, v - 0.32) < 0.14 ? [0.93, 0.5, 0.32] : [0.95, 0.9, 0.82];
}

const made = new Map<Surface, HTMLCanvasElement>();
/** The picture a `rooms:` name stands for, drawn once. */
export function surfacePicture(ref: string): HTMLCanvasElement | null {
  const s = SURFACES.find((x) => surfaceRef(x) === ref);
  if (!s) return null;
  const had = made.get(s);
  if (had) return had;
  const N = s === 'art' ? 256 : 1024, c = document.createElement('canvas'), x = c.getContext('2d');
  c.width = c.height = N;
  if (!x) return null;
  const px = x.createImageData(N, N);
  for (let j = 0, k = 0; j < N; j++) for (let i = 0; i < N; i++, k += 4) { const p = surfaceAt(s, (i + 0.5) / N, (j + 0.5) / N); px.data[k] = p[0] * 255; px.data[k + 1] = p[1] * 255; px.data[k + 2] = p[2] * 255; px.data[k + 3] = 255; }
  x.putImageData(px, 0, 0);
  made.set(s, c);
  return c;
}
