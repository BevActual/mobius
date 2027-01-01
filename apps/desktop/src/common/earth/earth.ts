import type { FeatureCollection } from 'geojson';

/** The Earth and its cities as they come with Mobius: Maps draws them, and so does an email laid out in Mail. */
/** A city that comes with Mobius. `rank` says how far in a map names it (0 first). */
export interface City { lat: number; lon: number; name: string; region: string; country: string; people: number; zone: string; rank: number; capital: boolean; plain: string }
export const simple = (s: string): string => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^\p{L}\p{N} ]/gu, ' ').replace(/\s+/g, ' ').trim();
export const readCities = (text: string): City[] => text.split('\n').filter(Boolean).map((l) => { const c = l.split('\t'); return { name: c[0]!, region: c[1]!, country: c[2]!, lat: +c[3]!, lon: +c[4]!, people: +c[5]!, zone: c[6] ?? '', rank: +(c[7] ?? 9), capital: c[8] === '1', plain: simple(c[0]!) }; });
export const cityWhere = (c: City): string => [c.region, c.country].filter(Boolean).join(', ');

interface Topology { arcs: [number, number][][]; transform: { scale: [number, number]; translate: [number, number] }; objects: Record<string, { geometries: { type: string; arcs: number[][] | number[][][]; properties?: { name: string } }[] } | { type: string; arcs: number[][][] }> }
/** A ring that crosses the line where the days meet goes on past 180 instead of jumping across the map; one round a pole is closed along it. */
export function unbroken(ring: readonly (readonly [number, number])[], toward?: -90 | 90): [number, number][] {
  let add = 0;
  const out = ring.map(([lon, lat], i): [number, number] => { const was = ring[i - 1]; if (was) { const d = lon - was[0]; if (d > 180) add -= 360; else if (d < -180) add += 360; } return [lon + add, lat]; });
  const first = out[0], last = out.at(-1);
  if (first && last && Math.abs(first[0] - last[0]) > 180) { const pole = toward ?? (out.reduce((s, p) => s + p[1], 0) < 0 ? -90 : 90); out.push([last[0], pole], [first[0], pole], first); }
  return out;
}
/** The countries as they are drawn, from the file they come in (TopoJSON: borders two countries share are in it once). */
export function countriesOf(raw: unknown): FeatureCollection {
  const topo = raw as Topology, { scale, translate } = topo.transform;
  const arcs = topo.arcs.map((arc) => { let x = 0, y = 0; return arc.map(([dx, dy]): [number, number] => { x += dx; y += dy; return [x * scale[0] + translate[0], y * scale[1] + translate[1]]; }); });
  const ring = (ids: number[]) => unbroken(ids.flatMap((i, n) => { const a = i < 0 ? [...arcs[~i]!].reverse() : arcs[i]!; return n ? a.slice(1) : a; }));
  const all = (topo.objects['countries'] as { geometries: { type: string; arcs: never; properties?: { name: string } }[] }).geometries;
  return { type: 'FeatureCollection', features: all.filter((g) => g.arcs).map((g) => ({ type: 'Feature', properties: { name: g.properties?.name ?? '' }, geometry: g.type === 'Polygon' ? { type: 'Polygon', coordinates: (g.arcs as number[][]).map(ring) } : { type: 'MultiPolygon', coordinates: (g.arcs as number[][][]).map((p) => p.map(ring)) } })) };
}
