/**
 * Color grading for a shot, as a colorist's three wheels have it: the shadows, the midtones and the highlights each
 * pushed towards a color and made darker or brighter, over the picture's warmth and tint. It all comes down to one
 * curve for each of red, green and blue, so the viewer (as a CSS filter) and the exported film (as the canvas's) are
 * drawn by the same graphics-card filter and look the same. A vignette, film grain and cinema bars are laid over it.
 */
export type Zone = 'shadows' | 'mids' | 'highs';
export const ZONES: readonly { id: Zone; name: string }[] = [{ id: 'shadows', name: 'Shadows' }, { id: 'mids', name: 'Midtones' }, { id: 'highs', name: 'Highlights' }];
/** Towards the color `h` (degrees round the wheel, 0 red) by `s` (0 to 100), and darker or brighter by `l` (-100 to 100). */
export interface Wheel { h: number; s: number; l: number }
export interface Grade {
  /** Colder to warmer, and greener to pinker, -100 to 100. */
  temp?: number; tint?: number;
  shadows?: Wheel; mids?: Wheel; highs?: Wheel;
  /** Corners darkened and film grain, 0 to 100. */
  vignette?: number; grain?: number;
}

const obj = (v: unknown): Record<string, unknown> => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const num = (v: unknown, lo: number, hi: number): number => (typeof v === 'number' && Number.isFinite(v) ? Math.round(Math.min(hi, Math.max(lo, v))) : 0);

/** A grade as the cut's file has it, only what is not at rest; undefined when nothing is. */
export function readGrade(v: unknown): Grade | undefined {
  const o = obj(v), g: Grade = {};
  const temp = num(o.temp, -100, 100), tint = num(o.tint, -100, 100), vignette = num(o.vignette, 0, 100), grain = num(o.grain, 0, 100);
  if (temp) g.temp = temp;
  if (tint) g.tint = tint;
  for (const { id } of ZONES) {
    const w = obj(o[id]), s = num(w.s, 0, 100), l = num(w.l, -100, 100);
    if (s || l) g[id] = { h: s ? ((num(w.h, -3600, 3600) % 360) + 360) % 360 : 0, s, l };
  }
  if (vignette) g.vignette = vignette;
  if (grain) g.grain = grain;
  return Object.keys(g).length ? g : undefined;
}

/** How far a wheel pushes red, green and blue: the color's share adds up to nothing, so it does not brighten. */
const PULL: Record<Zone, { colour: number; light: number }> = { shadows: { colour: 0.22, light: 0.3 }, mids: { colour: 0.45, light: 0.7 }, highs: { colour: 0.32, light: 0.45 } };
const TURN = [0, 120, 240] as const;
const push = (w: Wheel | undefined, zone: Zone, c: 0 | 1 | 2): number => (w ? PULL[zone].colour * (w.s / 100) * Math.cos(((w.h - TURN[c]) * Math.PI) / 180) + PULL[zone].light * (w.l / 100) : 0);

/** Warmth trades blue for red, tint green for both; the light stays about as it was. */
function whiteOf(g: Grade, c: number): number {
  const warm = (g.temp ?? 0) / 100, pink = (g.tint ?? 0) / 100;
  return [1 + 0.2 * warm + 0.06 * pink, 1 + 0.02 * warm - 0.1 * pink, 1 - 0.26 * warm + 0.06 * pink][c]!;
}

/** What the grade makes of a red (0), green (1) or blue (2) value from 0 to 1. */
export function graded(g: Grade, c: 0 | 1 | 2, v: number): number {
  const white = whiteOf(g, c);
  const lift = push(g.shadows, 'shadows', c), gamma = push(g.mids, 'mids', c), gain = push(g.highs, 'highs', c);
  return bend(v * white, lift, gamma, gain, white);
}

/** Lift moves the dark end and leaves white where it is, gain the bright end and leaves black, gamma bends between. */
function bend(v: number, lift: number, gamma: number, gain: number, white = 1): number {
  const at = (u: number) => Math.max(0, Math.max(0, u) * (1 + gain) + lift * (1 - Math.min(1, Math.max(0, u))) ** 2) ** (1 / Math.max(0.2, 1 + gamma));
  const x = at(v), top = (at(white) - EASE) / (1 - EASE);
  if (x <= EASE || top <= 1) return Math.min(1, x);
  // What would go past white eases up to it instead of being cut off, so bright skies keep their shape.
  const u = (x - EASE) / (1 - EASE);
  return Math.min(1, EASE + (1 - EASE) * (u * (1 + u / top ** 2)) / (1 + u));
}
const EASE = 0.8;

const STEPS = 32;
const onlyOver = (g: Grade) => !g.temp && !g.tint && !g.shadows && !g.mids && !g.highs;
const table = (g: Grade, c: 0 | 1 | 2) => Array.from({ length: STEPS + 1 }, (_, i) => graded(g, c, i / STEPS).toFixed(4)).join(' ');

const made = new Map<string, string>();
/** The grade as a CSS filter: the page keeps one small SVG filter for each grade in use. '' where the picture is left alone. */
export function gradeFilter(g: Grade | undefined): string {
  if (!g || onlyOver(g) || typeof document === 'undefined') return '';
  const key = JSON.stringify([g.temp ?? 0, g.tint ?? 0, g.shadows, g.mids, g.highs]);
  let id = made.get(key);
  if (!id || !document.getElementById(id)) {
    let host = document.getElementById('video-grades');
    if (!host) {
      host = document.createElement('div');
      host.id = 'video-grades';
      host.setAttribute('aria-hidden', 'true');
      host.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden';
      document.body.append(host);
    }
    id = `video-grade-${made.size + 1}-${Math.random().toString(36).slice(2, 7)}`;
    const holder = document.createElement('div');
    holder.innerHTML = `<svg width="0" height="0"><filter id="${id}" color-interpolation-filters="sRGB" x="0" y="0" width="1" height="1"><feComponentTransfer>${(['R', 'G', 'B'] as const).map((k, c) => `<feFunc${k} type="table" tableValues="${table(g, c as 0)}"/>`).join('')}</feComponentTransfer></filter></svg>`;
    host.append(holder.firstElementChild!);
    made.set(key, id);
    // A drag on a wheel makes many: the oldest go, the ones still shown are made again when they are next asked for.
    while (host.childElementCount > 240) host.firstElementChild!.remove();
  }
  return `url(#${id})`;
}

let noise: HTMLCanvasElement | null = null;
function noiseTile(): HTMLCanvasElement {
  if (noise) return noise;
  const n = 256, c = document.createElement('canvas');
  c.width = c.height = n;
  const g = c.getContext('2d')!, d = g.createImageData(n, n);
  // Soft-edged, as grain is: each speck an average with its neighbours.
  const r = new Float32Array(n * n).map(() => Math.random() - 0.5);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const v = r[y * n + x]! * 0.6 + (r[y * n + ((x + 1) % n)]! + r[((y + 1) % n) * n + x]!) * 0.35, i = (y * n + x) * 4;
    d.data[i] = d.data[i + 1] = d.data[i + 2] = v > 0 ? 255 : 0;
    d.data[i + 3] = Math.min(255, Math.abs(v) * 300);
  }
  g.putImageData(d, 0, 0);
  noise = c;
  return c;
}

/** The vignette and the grain over a frame of `w` × `h` at `t` seconds; the grain changes 24 times a second, as film's does. */
export function drawOver(g: CanvasRenderingContext2D, grade: Grade | undefined, t: number, w: number, h: number): void {
  if (grade?.vignette) {
    const r = Math.hypot(w, h) / 2, a = grade.vignette / 100, fill = g.createRadialGradient(w / 2, h / 2, r * 0.42, w / 2, h / 2, r);
    for (let i = 0; i <= 6; i++) fill.addColorStop(i / 6, `rgba(0, 0, 0, ${(0.85 * a * (i / 6) ** 1.8).toFixed(3)})`);
    g.fillStyle = fill;
    g.fillRect(0, 0, w, h);
  }
  if (grade?.grain) {
    const k = Math.max(0.5, h / 1080), n = 256 * k, f = Math.floor(t * 24), ox = ((f * 97) % 256) * k, oy = ((f * 57) % 256) * k;
    g.save();
    g.globalAlpha *= (grade.grain / 100) * 0.3;
    for (let y = -oy; y < h; y += n) for (let x = -ox; x < w; x += n) g.drawImage(noiseTile(), x, y, n, n);
    g.restore();
  }
}

/** The bars above and below that make a wide-screen picture of any frame. */
export const CINEMA = 2.39;
export function barHeight(w: number, h: number): number { return Math.max(0, Math.round((h - w / CINEMA) / 2)); }

/** Grades to start from, each a whole mood: shown on the shot's own picture, and every one can be changed after. */
export const FILM_LOOKS: readonly { id: string; name: string; grade: Grade; saturation?: number; contrast?: number }[] = [
  { id: 'teal', name: 'Teal and orange', grade: { temp: 6, shadows: { h: 192, s: 46, l: -4 }, mids: { h: 24, s: 16, l: 0 }, highs: { h: 36, s: 34, l: 0 }, vignette: 26 }, contrast: 112, saturation: 112 },
  { id: 'golden', name: 'Golden hour', grade: { temp: 34, tint: 6, shadows: { h: 330, s: 16, l: 4 }, mids: { h: 30, s: 24, l: 4 }, highs: { h: 42, s: 34, l: 2 }, vignette: 18 }, saturation: 110 },
  { id: 'night', name: 'Blue night', grade: { temp: -40, shadows: { h: 228, s: 44, l: -4 }, mids: { h: 212, s: 24, l: -18 }, highs: { h: 200, s: 16, l: -10 }, vignette: 44, grain: 18 }, contrast: 108, saturation: 86 },
  { id: 'print', name: 'Film print', grade: { temp: 8, shadows: { h: 200, s: 18, l: 14 }, mids: { h: 40, s: 12, l: 0 }, highs: { h: 46, s: 22, l: -6 }, vignette: 20, grain: 34 }, contrast: 106, saturation: 92 },
  { id: 'moss', name: 'Forest', grade: { temp: -4, tint: -16, shadows: { h: 162, s: 34, l: -2 }, mids: { h: 96, s: 12, l: -4 }, highs: { h: 58, s: 24, l: 0 }, vignette: 28 }, contrast: 108, saturation: 96 },
  { id: 'rose', name: 'Rose', grade: { temp: 10, tint: 18, shadows: { h: 268, s: 26, l: 8 }, mids: { h: 346, s: 14, l: 6 }, highs: { h: 24, s: 22, l: 0 } }, contrast: 96, saturation: 100 },
  { id: 'steel', name: 'Steel', grade: { temp: -16, shadows: { h: 210, s: 24, l: -4 }, highs: { h: 196, s: 12, l: 2 }, vignette: 24, grain: 12 }, contrast: 122, saturation: 52 },
  { id: 'silver', name: 'Silver screen', grade: { shadows: { h: 0, s: 0, l: -6 }, highs: { h: 0, s: 0, l: 6 }, vignette: 40, grain: 44 }, contrast: 118, saturation: 0 },
];

// ---- matching one shot to another -----------------------------------------------------------------------------------

/** Where a picture's darks, middles and lights lie in red, green and blue: 0 to 1, from its pixels (r, g, b, a …). */
export function tones(px: ArrayLike<number>): [Tone, Tone, Tone] {
  return [0, 1, 2].map((c): Tone => {
    const n = new Uint32Array(256);
    let all = 0;
    for (let i = c; i < px.length; i += 4) { n[px[i]!]!++; all++; }
    const at = (share: number) => { let sum = 0; for (let v = 0; v < 256; v++) { sum += n[v]!; if (sum >= all * share) return v / 255; } return 1; };
    return { low: at(0.05), mid: at(0.5), high: at(0.95) };
  }) as [Tone, Tone, Tone];
}
export interface Tone { low: number; mid: number; high: number }

/** From three pushes, one for each of red, green and blue, the wheel that makes them. */
function wheelOf(zone: Zone, d: readonly number[]): Wheel | undefined {
  const { colour, light } = PULL[zone], mean = (d[0]! + d[1]! + d[2]!) / 3, a = d.map((v) => (v - mean) / colour);
  // The three pushes are one arrow on the wheel, seen from three sides.
  const x = (2 / 3) * a.reduce((s, v, i) => s + v * Math.cos((TURN[i]! * Math.PI) / 180), 0), y = (2 / 3) * a.reduce((s, v, i) => s + v * Math.sin((TURN[i]! * Math.PI) / 180), 0);
  const s = Math.round(Math.min(1, Math.hypot(x, y)) * 100), l = Math.round(Math.max(-1, Math.min(1, mean / light)) * 100);
  return s || l ? { h: s ? (Math.round((Math.atan2(y, x) * 180) / Math.PI) + 360) % 360 : 0, s, l } : undefined;
}

/** The grade that brings a picture's darks, middles and lights to where another's are: how `is` is made to look like `want`. */
export function matchGrade(is: readonly Tone[], want: readonly Tone[]): Grade {
  // The light's own warmth first, from how red stands to blue in the lights; the wheels do what is left.
  const warm = (t: readonly Tone[]) => Math.max(0.05, t[0]!.high) / Math.max(0.05, t[2]!.high), ratio = warm(want) / warm(is);
  const out: Grade = {}, temp = Math.round(100 * Math.max(-1, Math.min(1, (ratio - 1) / (0.2 + 0.26 * ratio))));
  if (temp) out.temp = temp;
  const lift: number[] = [0, 0, 0], gain: number[] = [0, 0, 0], gamma: number[] = [0, 0, 0];
  for (let c = 0; c < 3; c++) {
    const a = is[c]!, b = want[c]!, white = whiteOf(out, c), clamp = (v: number, m: number) => Math.max(-m, Math.min(m, v));
    // Each pulls a little on the other two, so all three are nudged by what is still missing until they settle.
    for (let k = 0; k < 120; k++) {
      const miss = (v: number, to: number) => to - bend(v * white, lift[c]!, gamma[c]!, gain[c]!, white);
      lift[c] = clamp(lift[c]! + 0.5 * miss(a.low, b.low), 0.3);
      gain[c] = clamp(gain[c]! + 0.6 * miss(a.high, b.high), 0.6);
      gamma[c] = clamp(gamma[c]! + 0.8 * miss(a.mid, b.mid), 0.7);
    }
  }
  for (const [zone, d] of [['shadows', lift], ['mids', gamma], ['highs', gain]] as const) { const w = wheelOf(zone, d); if (w) out[zone] = w; }
  return out;
}

/** How strong a picture's colors are on the whole, from its pixels: how far apart red, green and blue lie. */
export function colourfulness(px: ArrayLike<number>): number {
  let sum = 0, n = 0;
  for (let i = 0; i < px.length; i += 4) { sum += Math.max(px[i]!, px[i + 1]!, px[i + 2]!) - Math.min(px[i]!, px[i + 1]!, px[i + 2]!); n++; }
  return n ? sum / n / 255 : 0;
}

/**
 * What a picture is to be matched to: the other's colors in full, but only part of its light. A shot of dark rock is
 * not a mistake beside one of bright sky, and pulling it all the way would burn its whites out.
 */
export function matchTarget(is: readonly Tone[], want: readonly Tone[], light = 0.5): Tone[] {
  const mean = (t: readonly Tone[], k: keyof Tone) => (t[0]![k] + t[1]![k] + t[2]![k]) / 3;
  const at = (c: number, k: keyof Tone) => Math.min(0.98, Math.max(0, mean(is, k) + light * (mean(want, k) - mean(is, k)) + want[c]![k] - mean(want, k)));
  return [0, 1, 2].map((c) => ({ low: at(c, 'low'), mid: at(c, 'mid'), high: at(c, 'high') }));
}
