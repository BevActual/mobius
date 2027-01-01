/** Lists of what a home has, for Sheets: its doors and windows to order, and its furniture to shop for. */
import type { Home, Opening, RoomsUnits } from './rooms-format';
import type { SheetStart } from '../../common/library/starts';
import { FURNITURE, type FurnitureKind } from './rooms-furniture';
import { FOOT, roomsUnits } from './rooms-plan';
import { along, frameOf, inside, roomsOf } from './rooms-walls';

/** One door or window of the list, marked D1, D2… and W1, W2… level by level. */
export interface OpeningRow { mark: string; id: string; kind: Opening['kind']; level: string; /** The rooms on its two sides. */ where: string; width: number; height: number; sill: number }

export function openingRows(home: Home): OpeningRow[] {
  const count = { door: 0, window: 0 };
  const rows = [...home.levels].sort((a, b) => a.z - b.z).flatMap((level) => {
    const rooms = roomsOf(home, level.id), walls = new Map(home.walls.filter((w) => w.level === level.id).map((w) => [w.id, w]));
    return home.openings.flatMap((o): OpeningRow[] => {
      const w = walls.get(o.wall);
      if (!w) return [];
      const f = frameOf(w), beside = [1, -1].map((side) => { const p = along(f, o.at, side * (w.thickness / 2 + 0.05)), r = rooms.filter((x) => inside(p, x.outline)).sort((a, b) => a.area - b.area)[0]; return r ? r.label?.name ?? 'Room' : null; });
      const names = [...new Set(beside.filter((n) => n !== null))];
      const where = !names.length ? 'Outside' : o.kind === 'door' ? (names.length > 1 ? names.join(' and ') : beside.includes(null) ? `${names[0]} and outside` : names[0]!) : names.join(' and ');
      return [{ mark: `${o.kind === 'door' ? 'D' : 'W'}${++count[o.kind]}`, id: o.id, kind: o.kind, level: level.name, where, width: o.width, height: o.height, sill: o.sill }];
    });
  });
  return [...rows.filter((r) => r.kind === 'door'), ...rows.filter((r) => r.kind === 'window')];
}

/** A name that starts as a sum would be read as one. */
const words = (t: string) => (/^[=+\-@]/.test(t) ? ` ${t}` : t);
const fileName = (t: string) => t.replace(/[\\/:*?"<>|]/g, ' ').slice(0, 80);
const sizeIn = (units: RoomsUnits) => (v: number) => String(units === 'metric' ? Math.round(v * 1000) / 1000 : Math.round((v / FOOT) * 12 * 10) / 10);

/** One line of the shopping list: pieces of the same kind and size in the same room. */
export interface ShoppingRow { kind: FurnitureKind; room: string; count: number; w: number; d: number; h: number }
export function shoppingRows(home: Home): ShoppingRow[] {
  const rows = new Map<string, ShoppingRow>();
  for (const level of [...home.levels].sort((a, b) => a.z - b.z)) {
    const rooms = roomsOf(home, level.id);
    for (const f of home.furniture.filter((x) => x.level === level.id)) {
      const room = rooms.filter((r) => inside(f.at, r.outline)).sort((a, b) => a.area - b.area)[0]?.label?.name ?? '';
      const key = [level.id, room, f.kind, f.w, f.d, f.h].join('|'), had = rows.get(key);
      if (had) had.count++;
      else rows.set(key, { kind: f.kind, room, count: 1, w: f.w, d: f.d, h: f.h });
    }
  }
  return [...rows.values()];
}
/** The furniture as a workbook: how many of each, for which room and how big, with room for a price each. */
export function shoppingWorkbook(title: string, home: Home, units: RoomsUnits = roomsUnits()): SheetStart {
  const rows = shoppingRows(home), size = sizeIn(units), unit = units === 'metric' ? 'm' : 'in', last = rows.length + 1;
  return {
    id: 'shopping', name: fileName(`${title} shopping list`),
    cells: [
      ['What', 'Room', 'How many', `Width (${unit})`, `Depth (${unit})`, `Height (${unit})`, 'Price each', 'Price'],
      ...rows.map((r, i) => [FURNITURE[r.kind].name, words(r.room), String(r.count), size(r.w), size(r.d), size(r.h), '', `=C${i + 2}*G${i + 2}`]),
      ['Total', '', `=SUM(C2:C${last})`, '', '', '', '', `=SUM(H2:H${last})`],
    ],
    styles: Object.fromEntries(['A', 'C', 'H'].map((c) => [`${c}${last + 1}`, { b: true }])),
    view: { header: true, freeze: true, widths: { 0: 160, 1: 160 }, formats: { 6: 'currency', 7: 'currency' } },
  };
}

/** The list as a workbook: doors, then windows, with their area worked out in the sheet and room for prices. */
export function openingsWorkbook(title: string, home: Home, units: RoomsUnits = roomsUnits()): SheetStart {
  const rows = openingRows(home), metric = units === 'metric', last = rows.length + 1, unit = metric ? 'm' : 'in';
  const size = sizeIn(units);
  return {
    id: 'openings', name: fileName(`${title} doors and windows`),
    cells: [
      ['Mark', 'Kind', 'Where', 'Level', `Width (${unit})`, `Height (${unit})`, `Sill (${unit})`, metric ? 'Area (m²)' : 'Area (sq ft)', 'Price'],
      ...rows.map((r, i) => [r.mark, r.kind === 'door' ? 'Door' : 'Window', words(r.where), words(r.level), size(r.width), size(r.height), r.kind === 'door' && !r.sill ? '' : size(r.sill), `=ROUND(E${i + 2}*F${i + 2}${metric ? '' : '/144'},2)`, '']),
      ['Total', '', '', '', '', '', '', `=SUM(H2:H${last})`, `=SUM(I2:I${last})`],
    ],
    styles: Object.fromEntries(['A', 'H', 'I'].map((c) => [`${c}${last + 1}`, { b: true }])),
    view: { header: true, freeze: true, widths: { 0: 64, 1: 84, 2: 220, 3: 120 }, formats: { 8: 'currency' } },
  };
}
