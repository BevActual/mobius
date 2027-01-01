import { describe, expect, it } from 'vitest';
import { readCities } from './maps-geo';
import { columnsFor, rowsOf, scaleOf, stepOf } from './maps-sheet';

const cities = readCities('Paris\tÎle-de-France\tFrance\t48.86\t2.35\t11000000\tEurope/Paris\t0\t1\nParis\tTexas\tUnited States\t33.66\t-95.55\t25000\tAmerica/Chicago\t8\t0');
describe('a sheet’s places', () => {
  it('finds the columns that say where, what it is called and how much', () => {
    expect(columnsFor([['Site', 'Year', 'Latitude (°)', 'Longitude (°)', 'Nitrate, mg/L'], ['Site 1', '2026', '41.2', '-93', '6.0']])).toEqual({ lat: 'Latitude (°)', lon: 'Longitude (°)', name: 'Site', color: 'Nitrate, mg/L' });
    expect(columnsFor([['City', 'Sales'], ['Paris', '12']])).toEqual({ city: 'City', name: 'City', color: 'Sales' });
    expect(columnsFor([['Name', 'Sales'], ['Ann', '12']])).toBeNull();
  });
  it('shows rows that say where and counts the others', () => {
    const layer = { id: 's', workbook: 'w', sheet: 'x', lat: 'Lat', lon: 'Lon', name: 'Name', color: 'N' };
    const { rows, without } = rowsOf(layer, [['Name', 'Lat', 'Lon', 'N'], ['a', '41', '\u221293', '1,200'], ['b', '', '', '3'], ['c', '95', '10', '3'], ['', '', '', '']], cities);
    expect(rows.map((r) => [r.name, r.lat, r.lon, r.value, r.row])).toEqual([['a', 41, -93, 1200, 2]]);
    expect(without).toBe(2);
    expect(rowsOf({ id: 's', workbook: 'w', sheet: 'x', city: 'City' }, [['City'], ['Paris'], ['Atlantis']], cities)).toMatchObject({ rows: [{ lat: 48.86, name: 'Paris' }], without: 1 });
  });
  it('makes five round steps', () => {
    const s = scaleOf([0.4, 3, 6, 9.6])!;
    expect(s).toEqual({ from: 0, step: 2, steps: 5 });
    expect([0.4, 2, 6, 9.6, 40].map((v) => stepOf(s, v))).toEqual([0, 1, 3, 4, 4]);
    expect(scaleOf([4, 4])).toBeNull();
  });
});
