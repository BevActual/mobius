/** A machine's parts list: each different component once, how many there are, and what they are made of and weigh. */
import { type Finish, type Part, type PartMesh, type Vec3 } from './cad-format';
import type { SheetStart } from '../../common/library/starts';

/** What a cubic centimeter of each finish weighs, in grams: near enough to say what a machine weighs. */
export const DENSITY: Record<Finish, number> = { plastic: 1.05, steel: 7.85, polished: 7.85, cast: 2.7, black: 7.85, brass: 8.5, rubber: 1.2, paint: 7.2 };
/** What a finish is made of, as a parts list names it. */
export const MATERIAL: Record<Finish, string> = { plastic: 'Plastic', steel: 'Steel', polished: 'Steel, polished', cast: 'Aluminum, cast', black: 'Steel, black oxide', brass: 'Brass', rubber: 'Rubber', paint: 'Steel, painted' };

export interface PartsRow {
  /** The components it stands for, the first one first. */
  ids: string[];
  name: string;
  finish: Finish;
  count: number;
  /** Width, depth and height as the first one stands, in mm. */
  size: Vec3;
  /** One of them, in grams. */
  each: number;
}

/** "Bolt 3" and "Bolt copy 2" are both a bolt. */
export const plainName = (name: string): string => name.replace(/( copy)?( \d{1,3})?$/, '').trim() || name;

/**
 * The components counted by what they are: copies of one another, and those of the same name and finish that hold the
 * same amount (within half a percent). Hidden ones are left out, as they are from the part, and those only there to see the fit.
 */
export function partsList(part: Part, mesh: Pick<PartMesh, 'components'>): PartsRow[] {
  const rows: (PartsRow & { root: string; volume: number })[] = [];
  for (const b of mesh.components ?? []) {
    const c = part.components?.find((x) => x.id === b.id);
    if (!c || c.hidden || c.fit || b.count < 1) continue;
    const root = c.like ?? c.id, finish = c.finish ?? part.components?.find((x) => x.id === c.like)?.finish ?? 'plastic';
    const same = rows.find((r) => r.finish === finish && (r.root === root || (plainName(r.name) === plainName(c.name) && Math.abs(r.volume - b.volume) <= r.volume * 0.005)));
    if (same) { same.ids.push(c.id); same.count += 1; continue; }
    rows.push({ root, volume: b.volume, ids: [c.id], name: c.name, finish, count: 1, size: [0, 1, 2].map((i) => Math.round((b.max[i]! - b.min[i]!) * 100) / 100) as Vec3, each: (b.volume / 1000) * DENSITY[finish] });
  }
  return rows.map(({ root: _root, volume: _volume, ...r }) => ({ ...r, name: r.count > 1 ? plainName(r.name) : r.name }));
}

const grams = (g: number): number => Math.round(g * 100) / 100;
/** The list as a workbook: weights and costs are sums, so a count or a price typed over changes the total. */
export function partsWorkbook(title: string, rows: readonly PartsRow[]): SheetStart {
  const last = rows.length + 1;
  // A name that starts as a sum would be read as one.
  const words = (t: string) => (t.startsWith('=') ? ` ${t}` : t);
  return {
    id: 'parts', name: `${title} parts`.replace(/[\\/:*?"<>|]/g, ' ').slice(0, 80),
    cells: [
      ['No.', 'Part', 'Count', 'Material', 'Width (mm)', 'Depth (mm)', 'Height (mm)', 'Weight each (g)', 'Weight (g)', 'Price each', 'Cost'],
      ...rows.map((r, i) => [`${i + 1}`, words(r.name), `${r.count}`, MATERIAL[r.finish], ...r.size.map(String), `${grams(r.each)}`, `=C${i + 2}*H${i + 2}`, '', `=C${i + 2}*J${i + 2}`]),
      ['', 'Total', `=SUM(C2:C${last})`, '', '', '', '', '', `=SUM(I2:I${last})`, '', `=SUM(K2:K${last})`],
    ],
    styles: Object.fromEntries(['B', 'C', 'I', 'K'].map((c) => [`${c}${last + 1}`, { b: true }])),
    view: { header: true, freeze: true, widths: { 0: 48, 1: 220, 2: 64, 3: 150 }, formats: { 8: 'number', 9: 'currency', 10: 'currency' } },
  };
}
/** The list as text a table can be made from: a line a part, tabs between. */
export const partsText = (rows: readonly PartsRow[]): string => [['No.', 'Part', 'Count', 'Material', 'Size (mm)', 'Weight each (g)'], ...rows.map((r, i) => [`${i + 1}`, r.name, `${r.count}`, MATERIAL[r.finish], r.size.join(' × '), `${grams(r.each)}`])].map((l) => l.join('\t')).join('\n');
