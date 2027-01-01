import { describe, expect, it } from 'vitest';
import earth from '../../common/earth/earth.json';
import { parseMap, writeMap } from './maps-format';
import { along, area, areaWords, bow, cityOfClock, countriesOf, distanceWords, findCities, metres, middle, readCities, readSpot, usesMiles } from './maps-geo';

describe('a map’s file', () => {
  it('comes back as it was, with what it doesn’t know', () => {
    const text = '{"version":1,"places":[{"id":"p1","name":"Fig & Olive","lat":34.06,"lon":-118.25,"note":"Lunch","since":2024}],"later":{"a":1}}';
    const read = parseMap(text);
    expect(JSON.parse(writeMap('map' in read ? read.map : null!))).toEqual(JSON.parse(text));
  });
  it('leaves out what has no place on Earth, and gives everything an id of its own', () => {
    const read = parseMap('{"places":[{"name":"A","lat":1,"lon":2},{"name":"B","lat":91,"lon":2},{"id":"p1","lat":3,"lon":4,"color":"pink"}],"lines":[{"points":[[1,2]]},{"points":[[1,2],[3,4]]}]}');
    if (!('map' in read)) throw new Error();
    expect(read.map.places.map((p) => [p.id, p.name, p.color])).toEqual([['p1', 'A', undefined], ['p1-', 'A place', 'red']]);
    expect(read.map.lines).toHaveLength(1);
    expect('problem' in parseMap('{')).toBe(true);
    expect('map' in parseMap('')).toBe(true);
  });
});

describe('distances and positions', () => {
  const LA = { lat: 34.0522, lon: -118.2437 }, NY = { lat: 40.7128, lon: -74.006 };
  it('measures along the ground', () => {
    expect(metres(LA, NY) / 1000).toBeCloseTo(3936, -1);
    expect(along([LA, NY, LA])).toBeCloseTo(2 * metres(LA, NY), 3);
    // One degree by one at the equator.
    expect(area([{ lat: 0, lon: 0 }, { lat: 0, lon: 1 }, { lat: 1, lon: 1 }, { lat: 1, lon: 0 }]) / 1e6).toBeCloseTo(12_364, -1);
  });
  it('says them in the units people use', () => {
    expect(usesMiles('en-US') && usesMiles('en-GB') && !usesMiles('de-DE') && !usesMiles('en-CA')).toBe(true);
    expect([distanceWords(120, true), distanceWords(1127, true), distanceWords(3_936_000, true)]).toEqual(['390 ft', '0.7 mi', '2,446 mi']);
    expect([distanceWords(87, false), distanceWords(1127, false), distanceWords(3_936_000, false)]).toEqual(['87 m', '1.1 km', '3,936 km']);
    expect([areaWords(5000, false), areaWords(5000, true)]).toEqual(['5,000 m²', '1.2 acres']);
  });
  it('draws a long line as the curve it is, on one side of the date line', () => {
    const line = bow({ lat: 35.7, lon: 139.7 }, LA);
    expect(Math.max(...line.map((p) => p[1]))).toBeGreaterThan(45);
    expect(line.every((p, i) => !i || Math.abs(p[0] - line[i - 1]![0]) < 20)).toBe(true);
    expect(bow(LA, { lat: 34.06, lon: -118.25 })).toHaveLength(2);
  });
  it('reads a position however it is written, and nothing else', () => {
    expect(readSpot('48.8584, 2.2945')).toEqual({ lat: 48.8584, lon: 2.2945 });
    expect(readSpot('33.8568 S 151.2153 E')).toEqual({ lat: -33.8568, lon: 151.2153 });
    const dms = readSpot('48°51\'30"N 2°17\'40"W')!;
    expect([dms.lat, dms.lon].map((n) => n.toFixed(4))).toEqual(['48.8583', '-2.2944']);
    expect([readSpot('12 15'), readSpot('Paris'), readSpot('95.1, 20.2'), readSpot('1.5')]).toEqual([null, null, null, null]);
  });
});

describe('cities', () => {
  const cities = readCities('Paris\tÎle-de-France\tFrance\t48.8667\t2.3333\t9904000\tEurope/Paris\t0\t1\nSan Francisco\tCalifornia\tUnited States of America\t37.74\t-122.46\t3450000\tAmerica/Los_Angeles\t1\t0\nLos Angeles\tCalifornia\tUnited States of America\t33.99\t-118.18\t2500000\tAmerica/Los_Angeles\t0\t0\nParis\tTexas\tUnited States of America\t33.66\t-95.55\t25171\tAmerica/Chicago\t7\t0\nSão Paulo\t\tBrazil\t-23.55\t-46.62\t1\tAmerica/Sao_Paulo\t0\t0\n');
  it('are found by the start of their name, with or without accents', () => {
    expect(findCities(cities, 'par').map((c) => c.country)).toEqual(['France', 'United States of America']);
    expect(findCities(cities, 'Paris, texas').map((c) => c.region)).toEqual(['Texas']);
    expect(findCities(cities, 'sao')[0]?.name).toBe('São Paulo');
    expect(findCities(cities, 'p')).toEqual([]);
  });
  it('tell where a clock is', () => { expect([cityOfClock(cities, 'America/Los_Angeles')?.name, cityOfClock(cities, 'Mars/Base')]).toEqual(['Los Angeles', null]); });
});

it('the countries come out as closed shapes', () => {
  const all = countriesOf(earth), france = all.features.find((f) => f.properties?.['name'] === 'France')!;
  expect(all.features.length).toBeGreaterThan(230);
  for (const f of all.features) for (const p of f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.type === 'MultiPolygon' ? f.geometry.coordinates : []) for (const r of p) expect(r[0]).toEqual(r.at(-1));
  expect(JSON.stringify(france.geometry).length).toBeGreaterThan(1000);
});
describe('the countries', () => {
  it('are named where they are, and none is drawn across the whole map', async () => {
    const all = countriesOf((await import('../../common/earth/earth.json')).default).features;
    const at = (name: string) => { const g = all.find((f) => f.properties?.['name'] === name)!.geometry as unknown as { type: string; coordinates: never }; return middle((g.type === 'Polygon' ? [g.coordinates] : g.coordinates as never[]).map((p: [number, number][][]) => p[0]!)).at.map(Math.round); };
    expect(at('Sweden')).toEqual([17, 63]);
    expect(at('Greenland')).toEqual([-41, 75]);
    expect(at('Russia')[0]).toBeGreaterThan(80);
    for (const f of all) for (const p of (f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : (f.geometry as unknown as { coordinates: number[][][][] }).coordinates)) for (const r of p) for (let i = 1; i < r.length; i += 1) if (Math.abs(r[i]![1]!) < 89) expect(Math.abs(r[i]![0]! - r[i - 1]![0]!)).toBeLessThan(180);
  });
});
