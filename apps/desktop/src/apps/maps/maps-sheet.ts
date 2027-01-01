/** A sheet's rows as points on the map: which columns say where, and a color for how much. The sheet itself is only read. */
import type { SheetLayer, Spot } from './maps-format';
import { findCities, isPlain, simple, type City } from './maps-geo';

const LAT = /^(lat|latitude|breite|y)$/, LON = /^(lon|lng|long|longitude|länge|laenge|x)$/, CITY = /^(city|town|place|location|stadt|ville|ciudad)$/, NAME = /^(name|site|station|title|label|id|place|city|location)$/;
/** A heading without its unit: `Latitude (°)` is Latitude. */
const bare = (h: string) => simple(h.replace(/[([].*$/, ''));
export const numberIn = (cell: string | undefined): number | null => { const t = (cell ?? '').trim().replace(/\u2212/g, '-').replace(/°$/, ''); if (!t) return null; const v = Number(/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(t) ? t.replace(/,/g, '') : t); return Number.isFinite(v) ? v : null; };

/** The columns a map can be made from, or null when none says where its rows are. */
export function columnsFor(rows: readonly (readonly string[])[]): Pick<SheetLayer, 'lat' | 'lon' | 'city' | 'name' | 'color'> | null {
  const head = rows[0] ?? [], names = head.map(bare), at = (r: RegExp) => names.findIndex((n) => r.test(n));
  const lat = at(LAT), lon = at(LON), city = at(CITY), both = lat >= 0 && lon >= 0;
  if (!both && city < 0) return null;
  const name = names.findIndex((n, i) => i !== lat && i !== lon && NAME.test(n));
  // The first column of numbers that isn't where, when, or a plain count of rows.
  const body = rows.slice(1), color = head.findIndex((h, i) => h && i !== lat && i !== lon && i !== name && i !== city && !/^(id|year|date|day|zip|postcode|no|nr)$/.test(names[i]!) && body.filter((r) => numberIn(r[i]) !== null).length > body.length * 0.6);
  return { ...(both ? { lat: head[lat]!, lon: head[lon]! } : { city: head[city]! }), ...(name >= 0 ? { name: head[name]! } : {}), ...(color >= 0 ? { color: head[color]! } : {}) };
}

export interface Scale { from: number; step: number; steps: number }
/** Five even steps with round edges over what the numbers span. */
export function scaleOf(values: readonly number[]): Scale | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b), lo = sorted[0]!, hi = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.98))]!;
  if (hi <= lo) return null;
  const low = lo >= 0 && lo < (hi - lo) * 0.5 ? 0 : lo, raw = (hi - low) / 5, ten = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 2.5, 5, 10].map((n) => n * ten).find((n) => n >= raw * 0.999)!;
  return { from: Math.floor(low / step + 1e-9) * step, step, steps: 5 };
}
export const stepOf = (s: Scale, v: number): number => Math.max(0, Math.min(s.steps - 1, Math.floor((v - s.from) / s.step + 1e-9)));
/** One blue, light to dark; on a dark map the other way, so more always stands out more. */
const RAMP = ['#b7d3f6', '#86b6ef', '#3987e5', '#256abf', '#104281'];
export const ramp = (dark: boolean): readonly string[] => (dark ? [...RAMP].reverse() : RAMP);
export const NO_NUMBER = '#9aa0aa';
export interface Row extends Spot { key: string; name: string; value: number | null; /** Which row of the sheet, from 1. */ row: number; cells: { head: string; said: string }[] }

/** The rows that say where they are, and how many don't. */
export function rowsOf(layer: SheetLayer, rows: readonly (readonly string[])[], cities: readonly City[]): { rows: Row[]; without: number } {
  const head = rows[0] ?? [], col = (h: string | undefined) => (h ? head.indexOf(h) : -1), lat = col(layer.lat), lon = col(layer.lon), city = col(layer.city), name = col(layer.name), color = col(layer.color);
  const out: Row[] = [];
  let without = 0;
  const known = new Map<string, City | null>();
  rows.slice(1).forEach((r, i) => {
    if (!r.some((c) => c.trim())) return;
    let at: Spot | null = null;
    const a = numberIn(r[lat]), b = numberIn(r[lon]);
    if (a !== null && b !== null && Math.abs(a) <= 90 && Math.abs(b) <= 180) at = { lat: a, lon: b };
    else if (city >= 0) { const said = r[city] ?? ''; if (!known.has(said)) known.set(said, findCities(cities, said, 1).find((c) => isPlain(c, said)) ?? null); at = known.get(said) ?? null; }
    if (!at) { without += 1; return; }
    out.push({ lat: at.lat, lon: at.lon, key: `${layer.id}:${i + 2}`, name: r[name >= 0 ? name : city]?.trim() || `Row ${i + 2}`, value: numberIn(r[color]), row: i + 2, cells: head.map((h, c) => ({ head: h, said: r[c] ?? '' })).filter((c, n) => c.head && c.said && n !== lat && n !== lon && n !== name) });
  });
  return { rows: out, without };
}
