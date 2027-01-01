/** A map as it is kept: `maps/<folder>/<map>.json` (docs/agent/maps.md). What isn't understood is left as it was. */
export type PlaceColor = 'red' | 'orange' | 'yellow' | 'green' | 'blue' | 'violet' | 'grey';
export const PLACE_COLORS: readonly PlaceColor[] = ['red', 'orange', 'yellow', 'green', 'blue', 'violet', 'grey'];
export interface Spot { lat: number; lon: number }
export interface Place extends Spot { id: string; name: string; note?: string; color?: PlaceColor }
export interface Line { id: string; name: string; points: [number, number][] }
/** A sheet whose rows are shown as points. The names are those in its first row: two columns that say where, or one with a city's name. */
export interface SheetLayer { id: string; workbook: string; sheet: string; lat?: string; lon?: string; city?: string; name?: string; color?: string }
export interface MapDoc { version: 1; home?: Spot & { name: string }; places: Place[]; lines: Line[]; sheets: SheetLayer[] }

export const EMPTY: MapDoc = { version: 1, places: [], lines: [], sheets: [] };
export const newId = (kind: string): string => `${kind}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export const isSpot = (s: unknown): s is Spot => {
  const { lat, lon } = (s ?? {}) as Partial<Spot>;
  return typeof lat === 'number' && typeof lon === 'number' && Math.abs(lat) <= 90 && Math.abs(lon) <= 180;
};
const words = (v: unknown): v is string => typeof v === 'string' && v.trim() !== '';
const list = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object') : []);

export function parseMap(text: string): { map: MapDoc } | { problem: string } {
  if (!text.trim()) return { map: EMPTY };
  let raw: Record<string, unknown>;
  try { raw = JSON.parse(text) as Record<string, unknown>; } catch { return { problem: 'This map’s file can’t be read. Its last version is in History.' }; }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { problem: 'This file is not a map.' };
  const seen = new Set<string>();
  /** Everything has an id of its own, also when a file was written by hand. */
  const id = (v: unknown, kind: string, at: number): string => { let own = words(v) ? v : `${kind}${at + 1}`; while (seen.has(own)) own += '-'; seen.add(own); return own; };
  return { map: {
    ...raw, version: 1,
    ...(isSpot(raw['home']) ? { home: { name: 'Home', ...(raw['home'] as Spot & { name?: string }) } } : { home: undefined }),
    places: list(raw['places']).filter(isSpot).map((p, i) => { const r = p as unknown as Place; return { ...r, id: id(r.id, 'p', i), name: words(r.name) ? r.name : 'A place', ...(r.color && !PLACE_COLORS.includes(r.color) ? { color: 'red' as const } : {}) }; }),
    lines: list(raw['lines']).map((l, i) => ({ ...l, id: id(l['id'], 'l', i), name: words(l['name']) ? l['name'] : 'A line', points: (Array.isArray(l['points']) ? l['points'] as unknown[] : []).filter((p): p is [number, number] => Array.isArray(p) && isSpot({ lat: p[0], lon: p[1] })) })).filter((l) => l.points.length > 1),
    sheets: list(raw['sheets']).filter((s) => words(s['workbook']) && words(s['sheet']) && ((words(s['lat']) && words(s['lon'])) || words(s['city']))).map((s, i) => ({ ...(s as unknown as SheetLayer), id: id(s['id'], 's', i) })),
  } };
}

/** The file, a line for each place so that a change to one reads as a change to one. */
export function writeMap(map: MapDoc): string {
  const { version, home, places, lines, sheets, ...rest } = map;
  const each = (all: readonly unknown[]) => (all.length ? `[\n${all.map((x) => `    ${JSON.stringify(x)}`).join(',\n')}\n  ]` : '[]');
  const parts = [`"version": ${version}`, ...(home ? [`"home": ${JSON.stringify(home)}`] : []), `"places": ${each(places)}`, ...(lines.length ? [`"lines": ${each(lines)}`] : []), ...(sheets.length ? [`"sheets": ${each(sheets)}`] : []), ...Object.entries(rest).filter(([, v]) => v !== undefined).map(([k, v]) => `${JSON.stringify(k)}: ${JSON.stringify(v)}`)];
  return `{\n  ${parts.join(',\n  ')}\n}\n`;
}
/** Six numbers after the point are eleven centimetres. */
export const near = (n: number): number => Math.round(n * 1e6) / 1e6;
