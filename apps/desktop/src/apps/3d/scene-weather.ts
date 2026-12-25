/**
 * The time of day and the weather. The time sets the scene's sun and the light all round; the weather is two numbers of
 * the scene's `world`: how much of the sky is cloud, and what falls from it. Both looks draw the same sky, and rain and
 * snow by the same words in WebGL's two shader languages, over the picture and behind what is nearer than they are.
 */
import { hex, linear } from '../cad/cad-view';
import { freshId, freshName, type SceneDoc, type SceneObject, type Vec3 } from './scene-format';

type World = SceneDoc['world'];
export interface Falls { what: 'rain' | 'snow'; /** A few drops (just over 0) to a downpour (1). */ much: number }
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (a: number, b: number, x: number) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// ---- The time of day. ----
/** At an hour: how high the sun is and the way it stands (degrees), its light, and the light all round. At night it is the moon. */
type Row = [hour: number, high: number, way: number, power: number, colour: string, world: string, strength: number];
const NIGHT = [42, -35, 0.35, '#a9c2ff', '#0e1730', 0.6] as const;
const DAY: readonly Row[] = [
  [0, ...NIGHT], [4.5, ...NIGHT], [5.25, 42, -35, 0.3, '#a9c2ff', '#2c3760', 0.8],
  [5.5, 2, 90, 0.8, '#ff7a45', '#58618c', 0.95], [6.5, 10, 79, 2.6, '#ff9f63', '#94a2c0', 1.05], [8, 24, 62, 4.5, '#ffe2bd', '#b9d3e6', 1.2], [12, 62, 20, 3.6, '#fffaf0', '#a8cdf0', 1],
  [15, 48, -26, 4.2, '#fff1dc', '#a8c8e6', 1.3], [18, 24, -58, 6, '#ffc58a', '#a9bccf', 1.8], [19.5, 8, -75, 4.2, '#ff9a58', '#a598a8', 1.5], [20.25, 2, -83, 1.2, '#ff7440', '#665f85', 1.05],
  [20.5, 42, -35, 0.3, '#a9c2ff', '#2c3158', 0.8], [21.5, ...NIGHT], [24, ...NIGHT],
];
/** Between these the sky is a day's. */
const RISES = 5.5, SETS = 20.25;
const between = (a: string, b: string, t: number) => `#${hex(a).map((v, k) => Math.round(mix(v, hex(b)[k]!, t) * 255).toString(16).padStart(2, '0')).join('')}`;
const tidy = (v: number) => Math.round(v * 100) / 100;
/** The sun and the light all round at an hour (0 to 24). */
export function lightAt(hour: number): { sun: { turn: Vec3; power: number; colour: string }; world: Pick<World, 'colour' | 'strength' | 'sky'> } {
  const h = ((hour % 24) + 24) % 24, i = Math.max(0, DAY.findIndex((r) => r[0] > h) - 1), a = DAY[i]!, b = DAY[i + 1]!;
  // The moon does not wander into the sun's place.
  const t = (a[0] < RISES && b[0] >= RISES) || (a[0] <= SETS && b[0] > SETS) ? 0 : (h - a[0]) / (b[0] - a[0]);
  return {
    sun: { turn: [tidy(90 - mix(a[1], b[1], t)), 0, tidy(mix(a[2], b[2], t))], power: tidy(mix(a[3], b[3], t)), colour: between(a[4], b[4], t) },
    world: { colour: between(a[5], b[5], t), strength: tidy(mix(a[6], b[6], t)), ...(h >= RISES && h < SETS + 0.25 ? { sky: 'day' as const } : {}) },
  };
}
const isSun = (o: SceneObject) => o.kind === 'light' && o.light?.type === 'sun';
/** The hour a scene's light is set to, in quarters of one; null when its sun or its sky is the person's own. */
export function hourOf(doc: SceneDoc): number | null {
  const sun = doc.objects.find((o) => isSun(o) && !o.hidden);
  if (!sun) return null;
  const is = (h: number) => { const l = lightAt(h); return sun.light!.colour === l.sun.colour && Math.abs(sun.light!.power - l.sun.power) < 0.006 && sun.turn.every((v, k) => Math.abs(v - l.sun.turn[k]!) < 0.02) && doc.world.colour === l.world.colour && doc.world.sky === l.world.sky; };
  // The middle of the night is all alike: ten in the evening says it best.
  if (is(22)) return 22;
  for (let q = 0; q < 96; q++) if (is(q / 4)) return q / 4;
  return null;
}
/** Sets the scene's sun and sky to an hour, making a sun where there is none. The weather stays. */
export function setHour(doc: SceneDoc, hour: number): void {
  const l = lightAt(hour), { mist, clouds, falls } = doc.world;
  doc.world = { ...l.world, ...(mist ? { mist } : {}), ...(clouds ? { clouds } : {}), ...(falls ? { falls } : {}) };
  let sun = doc.objects.find((o) => isSun(o) && !o.hidden);
  if (!sun) { sun = { id: freshId(doc.objects), name: freshName(doc.objects, 'Sun'), kind: 'light', at: [4, -4, 8], turn: [0, 0, 0], scale: [1, 1, 1], light: { type: 'sun', power: 3, colour: '#ffffff' } }; doc.objects.push(sun); }
  sun.turn = [...l.sun.turn];
  sun.light = { ...sun.light!, power: l.sun.power, colour: l.sun.colour };
  delete sun.keys;
}
export const hourWords = (h: number): string => (h < 5.25 || h >= 20.5 ? 'Night' : h < 6.75 ? 'Sunrise' : h < 11 ? 'Morning' : h < 14 ? 'Noon' : h < 17 ? 'Afternoon' : h < 19.25 ? 'Evening' : 'Sunset');

// ---- The weather. ----
export type Weather = 'clear' | 'cloudy' | 'rain' | 'snow';
export const WEATHERS: Record<Weather, { label: string; clouds: number; mist: number; falls?: Falls }> = {
  clear: { label: 'Clear', clouds: 0, mist: 0 }, cloudy: { label: 'Clouds', clouds: 0.55, mist: 0 },
  rain: { label: 'Rain', clouds: 0.95, mist: 0.2, falls: { what: 'rain', much: 0.6 } }, snow: { label: 'Snow', clouds: 0.9, mist: 0.2, falls: { what: 'snow', much: 0.6 } },
};
export const weatherOf = (w: World): Weather => w.falls?.what ?? ((w.clouds ?? 0) > 0.05 ? 'cloudy' : 'clear');
/** Sets the weather: its clouds, what falls, and the mist that comes with it. */
export function setWeather(doc: SceneDoc, weather: Weather): void {
  const { clouds: _clouds, falls: _falls, mist, ...rest } = doc.world, to = WEATHERS[weather], from = WEATHERS[weatherOf(doc.world)];
  // Mist the person made themselves stays.
  const now = (mist ?? 0) === from.mist ? to.mist : mist ?? 0;
  doc.world = { ...rest, ...(now ? { mist: now } : {}), ...(to.clouds ? { clouds: to.clouds } : {}), ...(to.falls ? { falls: { ...to.falls } } : {}) };
}
export const cloudWords = (c: number): string => (c <= 0.05 ? 'None' : c < 0.35 ? 'A few' : c < 0.7 ? 'Some' : c < 0.9 ? 'Many' : 'All over');
export const fallsWords = ({ what, much }: Falls): string => (what === 'rain' ? (much < 0.35 ? 'Drizzle' : much < 0.75 ? 'Rain' : 'Downpour') : much < 0.35 ? 'A few flakes' : much < 0.75 ? 'Snow' : 'Thick snow');
/** The weather in a word or two, for the place's own line. */
export const weatherWords = (w: World): string => (w.falls ? fallsWords(w.falls) : (w.clouds ?? 0) > 0.05 ? (w.clouds! < 0.35 ? 'A few clouds' : w.clouds! < 0.7 ? 'Clouds' : 'Overcast') : 'Clear');
/** Read from a file: only what is known, within its bounds. */
export function readWeather(w: Record<string, unknown>): Pick<World, 'clouds' | 'falls'> {
  const share = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0), f = (w.falls && typeof w.falls === 'object' ? w.falls : {}) as Record<string, unknown>;
  const clouds = share(w.clouds), much = share(f.much ?? 0.6), what = f.what === 'rain' || f.what === 'snow' ? f.what : null;
  return { ...(clouds ? { clouds } : {}), ...(what && much ? { falls: { what, much } } : {}) };
}
/** How much of the sun's own light comes through the clouds. */
export const sunThrough = (w: World): number => 1 - 0.94 * smooth(0.45, 0.95, w.clouds ?? 0);
/** The light all round, as light: under clouds it is grayer. */
export function lightAround(w: World): Vec3 {
  const c = smooth(0.2, 1, w.clouds ?? 0), l = linear(hex(w.colour)).map((v) => v * w.strength) as Vec3, gray = l[0] * 0.2126 + l[1] * 0.7152 + l[2] * 0.0722;
  return l.map((v, k) => mix(v, gray * [0.97, 1, 1.05][k]! * 0.92, c * 0.85)) as Vec3;
}

// ---- Clouds. ----
const one = (x: number, y: number, z: number) => { let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 2147483647); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 2 ** 32; };
function noise(x: number, y: number, z: number) {
  const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j, a = u * u * (3 - 2 * u), b = v * v * (3 - 2 * v);
  return mix(mix(one(i, j, z), one(i + 1, j, z), a), mix(one(i, j + 1, z), one(i + 1, j + 1, z), a), b);
}
const cloud = (x: number, y: number) => { let s = 0, a = 0.5; for (let i = 0; i < 6; i++) { s += a * noise(x, y, i); const t = x * 1.9 + y * 0.6 + 7.3; y = y * 1.9 - x * 0.6 + 3.1; x = t; a *= 0.52; } return s / 1.02; };
/** A clear sky's light from `d`, with this much of it cloud. */
export function clouded(clear: Vec3, d: Vec3, sun: Vec3, much: number): Vec3 {
  if (much <= 0) return clear;
  // Below the edge: the sky there, going over into ground in the shade.
  if (d[2] < 0) { const edge = clouded(clear, [d[0], d[1], 0], sun, much), t = smooth(0, -0.4, d[2]); const gray = clear[0] * 0.2126 + clear[1] * 0.7152 + clear[2] * 0.0722; return clear.map((v, k) => mix(edge[k]!, mix(v, gray, smooth(0.4, 0.95, much)) * (1 - 0.35 * much), t)) as Vec3; }
  // A flat sheet of them, further apart the higher one looks; at its edge they run into one.
  const far = 1 / (Math.max(0, d[2]) + 0.11), x = d[0] * far * 0.95, y = d[1] * far * 0.95, edge = smooth(0, 0.05, d[2]), thick = mix(0.5, cloud(x + 3.7, y - 1.9), edge);
  const there = smooth(1.02 - much * 1.02, 1.3 - much * 1.02, thick * 1.35 - 0.02), all = smooth(0.55, 1, much);
  // Lit from the sun's side, dark where they are thickest.
  const up = Math.max(0, sun[2]), warm = smooth(0, 0.35, up), day = 0.12 + 1.35 * smooth(-0.05, 0.45, sun[2]) ** 0.7;
  const toSun = Math.max(0, d[0] * sun[0] + d[1] * sun[1] + d[2] * sun[2]), beyond = mix(0.5, cloud(x + 3.7 + sun[0] * 0.22, y - 1.9 + sun[1] * 0.22), edge);
  const lit = day * (0.62 + 0.75 * Math.max(-0.35, Math.min(0.5, (thick - beyond) * 2.4)) + 0.7 * toSun ** 6 * (1 - all)) * mix(1, 0.52, all), belly = 1 - 0.42 * smooth(0.45, 0.85, thick) * mix(0.6, 1, all);
  const colour: Vec3 = [lit * belly, lit * belly * mix(mix(0.62, 0.97, warm), 0.98, all), lit * belly * mix(mix(0.42, 0.93, warm), 1.03, all)];
  // Thinner low down, where there is haze in front of them.
  const seen = there * mix(smooth(-0.01, 0.16, d[2]), 1, all);
  return clear.map((v, k) => mix(v, colour[k]!, seen)) as Vec3;
}

// ---- Rain and snow (drawn by scene-falling.ts). ----
/** What the shaders are told of it. `up`: how high the eye is. */
export const fallsNumbers = (w: World, up: number): [number, number, number, number] => [w.falls?.what === 'snow' ? 2 : 1, w.falls?.much ?? 0, w.second ?? 0, up];
/** The light on drops and flakes. */
export function lightOnFalls(w: World): Vec3 { const l = lightAround(w), k = w.falls?.what === 'snow' ? 1.5 : 1.15; return l.map((v) => v * k + 0.012) as Vec3; }
