import type { Spot } from './maps-format';
import type { FeatureCollection } from 'geojson';

const R = 6_371_008.8, RAD = Math.PI / 180;
/** Metres between two spots, along the ground. */
export function metres(a: Spot, b: Spot): number {
  const dLat = (b.lat - a.lat) * RAD, dLon = (b.lon - a.lon) * RAD;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}
export const along = (points: readonly Spot[]): number => points.reduce((sum, p, i) => (i ? sum + metres(points[i - 1]!, p) : 0), 0);

/** Square metres inside a ring, on the round Earth. */
export function area(points: readonly Spot[]): number {
  let sum = 0;
  points.forEach((p, i) => { const q = points[(i + 1) % points.length]!; let d = q.lon - p.lon; if (d > 180) d -= 360; if (d < -180) d += 360; sum += d * RAD * (2 + Math.sin(p.lat * RAD) + Math.sin(q.lat * RAD)); });
  return Math.abs((sum * R * R) / 2);
}
/** The points of the shortest way over the Earth between two, close enough to draw: a long line is a curve on the map. */
export function bow(a: Spot, b: Spot): [number, number][] {
  const far = metres(a, b), n = Math.min(64, Math.ceil(far / 100_000));
  if (n < 2) return [[a.lon, a.lat], [b.lon, b.lat]];
  const v = (s: Spot) => [Math.cos(s.lat * RAD) * Math.cos(s.lon * RAD), Math.cos(s.lat * RAD) * Math.sin(s.lon * RAD), Math.sin(s.lat * RAD)] as const;
  const p = v(a), q = v(b), d = far / R, out: [number, number][] = [];
  let last = a.lon;
  for (let i = 0; i <= n; i += 1) {
    const f = Math.sin((1 - i / n) * d) / Math.sin(d), g = Math.sin((i / n) * d) / Math.sin(d);
    const [x, y, z] = [0, 1, 2].map((k) => f * p[k]! + g * q[k]!) as [number, number, number];
    let lon = Math.atan2(y, x) / RAD;
    // Past the date line it goes on counting, or the line would cross the whole map.
    while (lon - last > 180) lon -= 360;
    while (lon - last < -180) lon += 360;
    last = lon;
    out.push([lon, Math.atan2(z, Math.hypot(x, y)) / RAD]);
  }
  return out;
}

const MILES = new Set(['US', 'GB', 'LR', 'MM']);
/** Miles where people use them, by the computer's region. */
export const usesMiles = (locale = navigator.language): boolean => { try { return MILES.has(new Intl.Locale(locale).maximize().region ?? ''); } catch { return false; } };
const plain = (n: number, places: number) => n.toLocaleString(undefined, { maximumFractionDigits: places });
export function distanceWords(m: number, miles = usesMiles()): string {
  if (miles) { const ft = m * 3.28084, mi = m / 1609.344; return mi < 0.19 ? `${plain(Math.round(ft / 10) * 10, 0)} ft` : `${plain(mi, mi < 10 ? 1 : 0)} mi`; }
  return m < 950 ? `${plain(m < 100 ? m : Math.round(m / 10) * 10, 0)} m` : `${plain(m / 1000, m < 10_000 ? 1 : 0)} km`;
}
export function areaWords(m2: number, miles = usesMiles()): string {
  if (miles) { const acres = m2 / 4046.856; return acres < 0.5 ? `${plain(m2 * 10.7639, 0)} sq ft` : acres < 640 ? `${plain(acres, acres < 10 ? 1 : 0)} acres` : `${plain(acres / 640, acres < 6400 ? 1 : 0)} sq mi`; }
  return m2 < 10_000 ? `${plain(m2, 0)} m²` : m2 < 1e6 ? `${plain(m2 / 10_000, 1)} ha` : `${plain(m2 / 1e6, m2 < 1e7 ? 1 : 0)} km²`;
}
export const spotWords = (s: Spot): string => `${Math.abs(s.lat).toFixed(5)}° ${s.lat < 0 ? 'S' : 'N'}, ${Math.abs(s.lon).toFixed(5)}° ${s.lon < 0 ? 'W' : 'E'}`;

/** A position typed or pasted: `48.8584, 2.2945`, `48.8584 N 2.2945 E`, `48°51'30"N 2°17'40"E`. Null for anything else. */
export function readSpot(text: string): Spot | null {
  const one = `([-+]?\\d{1,3}(?:\\.\\d+)?)\\s*°?\\s*(?:(\\d{1,2}(?:\\.\\d+)?)\\s*['′]\\s*)?(?:(\\d{1,2}(?:\\.\\d+)?)\\s*["″]\\s*)?`;
  const m = new RegExp(`^\\s*${one}([NS])?\\s*[,;\\s]\\s*${one}([EW])?\\s*$`, 'i').exec(text);
  // Two bare whole numbers are more likely a house number or a date.
  if (!m || (!/[.°NSEW]/i.test(text))) return null;
  const side = (i: number, back: string) => { const v = Math.abs(+m[i]!) + +(m[i + 1] ?? 0) / 60 + +(m[i + 2] ?? 0) / 3600; return (m[i]!.startsWith('-') ? -v : v) * (m[i + 3]?.toUpperCase() === back ? -1 : 1); };
  const s = { lat: side(1, 'S'), lon: side(5, 'W') };
  return Math.abs(s.lat) <= 90 && Math.abs(s.lon) <= 180 ? s : null;
}

/** A city that comes with Mobius. `rank` says how far in a map names it (0 first). */
export interface City extends Spot { name: string; region: string; country: string; people: number; zone: string; rank: number; capital: boolean; plain: string }
export const simple = (s: string): string => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^\p{L}\p{N} ]/gu, ' ').replace(/\s+/g, ' ').trim();
export const readCities = (text: string): City[] => text.split('\n').filter(Boolean).map((l) => { const c = l.split('\t'); return { name: c[0]!, region: c[1]!, country: c[2]!, lat: +c[3]!, lon: +c[4]!, people: +c[5]!, zone: c[6] ?? '', rank: +(c[7] ?? 9), capital: c[8] === '1', plain: simple(c[0]!) }; });
export const cityWhere = (c: City): string => [c.region, c.country].filter(Boolean).join(', ');
/** Cities whose name starts with the words, biggest first; what comes after a comma is where they are. */
export function findCities(cities: readonly City[], typed: string, most = 5): City[] {
  const [name = '', ...within] = typed.split(',').map(simple);
  if (name.length < 2) return [];
  const fits = cities.filter((c) => (c.plain.startsWith(name) || c.plain.includes(` ${name}`)) && within.every((w) => !w || simple(cityWhere(c)).includes(w)));
  return [...fits.filter((c) => c.plain === name), ...fits.filter((c) => c.plain !== name && c.plain.startsWith(name)), ...fits.filter((c) => !c.plain.startsWith(name))].slice(0, most);
}
/** Where the computer's clock says it is: the biggest city that keeps its time, by the zone's own name where there is one. */
export function cityOfClock(cities: readonly City[], zone = Intl.DateTimeFormat().resolvedOptions().timeZone): City | null {
  const named = simple((zone.split('/').pop() ?? '').replace(/_/g, ' '));
  return cities.find((c) => c.zone === zone && c.plain === named) ?? cities.find((c) => c.zone === zone) ?? null;
}

interface Topology { arcs: [number, number][][]; transform: { scale: [number, number]; translate: [number, number] }; objects: Record<string, { geometries: { type: string; arcs: number[][] | number[][][]; properties?: { name: string } }[] } | { type: string; arcs: number[][][] }> }
/** A ring that crosses the line where the days meet goes on past 180 instead of jumping across the map; one round a pole is closed along it. */
export function unbroken(ring: readonly (readonly [number, number])[], toward?: -90 | 90): [number, number][] {
  let add = 0;
  const out = ring.map(([lon, lat], i): [number, number] => { const was = ring[i - 1]; if (was) { const d = lon - was[0]; if (d > 180) add -= 360; else if (d < -180) add += 360; } return [lon + add, lat]; });
  const first = out[0], last = out.at(-1);
  if (first && last && Math.abs(first[0] - last[0]) > 180) { const pole = toward ?? (out.reduce((s, p) => s + p[1], 0) < 0 ? -90 : 90); out.push([last[0], pole], [first[0], pole], first); }
  return out;
}
/** Where a country's name stands: in the middle of its biggest part. */
export function middle(rings: readonly (readonly (readonly [number, number])[])[]): { at: [number, number]; size: number } {
  let best = { at: [0, 0] as [number, number], size: 0 };
  for (const r of rings) {
    let a = 0, x = 0, y = 0;
    for (let i = 1; i < r.length; i += 1) { const [p, q] = [r[i - 1]!, r[i]!], c = p[0] * q[1] - q[0] * p[1]; a += c; x += (p[0] + q[0]) * c; y += (p[1] + q[1]) * c; }
    if (!a) continue;
    // Flat degrees are wider than they are far north: a part counts for what it covers on the globe.
    const lat = y / (3 * a), size = Math.abs(a) * Math.cos((lat * Math.PI) / 180);
    if (size > best.size) best = { at: [((x / (3 * a) + 540) % 360) - 180, lat], size };
  }
  return best;
}
/** The countries as they are drawn, from the file they come in (TopoJSON: borders two countries share are in it once). */
export function countriesOf(raw: unknown): FeatureCollection {
  const topo = raw as Topology, { scale, translate } = topo.transform;
  const arcs = topo.arcs.map((arc) => { let x = 0, y = 0; return arc.map(([dx, dy]): [number, number] => { x += dx; y += dy; return [x * scale[0] + translate[0], y * scale[1] + translate[1]]; }); });
  const ring = (ids: number[]) => unbroken(ids.flatMap((i, n) => { const a = i < 0 ? [...arcs[~i]!].reverse() : arcs[i]!; return n ? a.slice(1) : a; }));
  const all = (topo.objects['countries'] as { geometries: { type: string; arcs: never; properties?: { name: string } }[] }).geometries;
  return { type: 'FeatureCollection', features: all.filter((g) => g.arcs).map((g) => ({ type: 'Feature', properties: { name: g.properties?.name ?? '' }, geometry: g.type === 'Polygon' ? { type: 'Polygon', coordinates: (g.arcs as number[][]).map(ring) } : { type: 'MultiPolygon', coordinates: (g.arcs as number[][][]).map((p) => p.map(ring)) } })) };
}
/** Whether words name this city in full, not only the start of it. */
export const isPlain = (c: City, typed: string): boolean => c.plain === simple(typed.split(',')[0] ?? '');
