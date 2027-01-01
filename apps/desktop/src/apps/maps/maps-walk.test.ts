import fs from 'node:fs';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { metres } from './maps-geo';
import { fromWorld, readTile, tilesFor, toWorld, walk, type Named, type Street } from './maps-walk';

const DIR = path.join(__dirname, '../../../e2e/fixtures/monaco');
const at = (x: number, y: number) => fromWorld([x + 8529 * 4096, y + 5974 * 4096]);
const way = (points: [number, number][], more: Partial<Street> = {}): Street => ({ points: points.map(([x, y]) => [x + 8529 * 4096, y + 5974 * 4096]), slow: 1, level: '', ...more });
const called = (name: string, points: [number, number][]): Named => ({ name, points: way(points).points });
describe('a way on foot', () => {
  it('goes there and back between the earth and its measure', () => { const s = { lat: 43.7384, lon: 7.4246 }, b = fromWorld(toWorld(s)); expect(metres(s, b)).toBeLessThan(0.01); });
  it('crosses where two streets meet and says which way to turn', () => {
    const streets = [way([[0, 500], [1000, 500]]), way([[500, 0], [500, 1000]])], names = [called('Mill Road', [[0, 500], [1000, 500]]), called('Hart Lane', [[500, 0], [500, 1000]])];
    const w = walk(streets, names, at(0, 500), at(500, 1000));
    if ('none' in w) throw new Error(w.none);
    expect(w.steps.map((s) => [s.turn, s.name])).toEqual([['start', 'Mill Road'], ['right', 'Hart Lane']]);
    expect(w.metres).toBeCloseTo(metres(at(0, 500), at(1000, 500)), 0);
  });
  it('does not climb from under a bridge onto it', () => {
    const w = walk([way([[0, 500], [1000, 500]], { level: 'bridge1' }), way([[500, 0], [500, 1000]])], [], at(0, 500), at(500, 1000));
    expect('none' in w && w.none).toBe('The map shows no way there on foot.');
  });
  it('finds its way through the real streets of Monaco, across the edges of the map’s parts', () => {
    const casino = { lat: 43.7397, lon: 7.4272 }, palace = { lat: 43.7312, lon: 7.4212 };
    const read = tilesFor(casino, palace).flatMap(([x, y]) => { const f = path.join(DIR, `14-${x}-${y}.pbf`); return fs.existsSync(f) ? [readTile(new Uint8Array(gunzipSync(fs.readFileSync(f))), x, y)] : []; });
    const w = walk(read.flatMap((r) => r.streets), read.flatMap((r) => r.names), casino, palace);
    if ('none' in w) throw new Error(w.none);
    expect(w.metres).toBeGreaterThan(metres(casino, palace));
    expect(w.metres).toBeLessThan(metres(casino, palace) * 2);
    for (let i = 1; i < w.points.length; i += 1) expect(metres(w.points[i - 1]!, w.points[i]!)).toBeLessThan(260);
  });
});
