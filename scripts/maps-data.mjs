// Makes what Maps carries with it, so the Earth and the sky work with no internet:
//   apps/desktop/src/common/earth/earth.json    land and countries, 1:50 million (Natural Earth, public domain, by world-atlas, ISC)
//   apps/desktop/src/apps/maps/data/sky.json      stars you can see, constellations, the Milky Way (d3-celestial, BSD-3-Clause)
//   crates/mobius-host/src/apps/maps/cities.tsv   the world's cities (Natural Earth, public domain)
//   node scripts/maps-data.mjs <folder with world-atlas and d3-celestial in node_modules> <ne_10m_populated_places.geojson>
import fs from 'node:fs';
import path from 'node:path';

const [from, populated] = process.argv.slice(2);
if (!from || !populated) throw new Error('Say which folder has node_modules, and which file the cities are in.');
const json = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const sky = (name) => json(path.join(from, 'node_modules/d3-celestial/data', `${name}.json`));
const out = new URL('../apps/desktop/src/apps/maps/data/', import.meta.url);
fs.mkdirSync(out, { recursive: true });
const round = (n, by) => Math.round(n * by) / by;
/** Right ascension as 0 to 360. */
const ra = (deg) => round((deg + 360) % 360, 100);

// The Earth: the countries' outlines as they come (TopoJSON), with only their names kept.
const atlas = json(path.join(from, 'node_modules/world-atlas/countries-50m.json'));
for (const g of atlas.objects.countries.geometries) { g.properties = { name: g.properties.name }; delete g.id; }
fs.writeFileSync(new URL('../../../common/earth/earth.json', out), JSON.stringify(atlas));

// The sky. A star: right ascension, declination, brightness (magnitude), color (B-V), and its name where it has one.
const names = sky('starnames');
const stars = sky('stars.6').features.map((f) => {
  const [x, y] = f.geometry.coordinates, n = names[f.id] ?? {}, mag = +f.properties.mag;
  const own = n.name || '';
  return [ra(x), round(y, 100), round(mag, 100), round(+f.properties.bv || 0, 100), ...(own ? [own] : [])];
}).sort((a, b) => a[2] - b[2]);
const lines = new Map(sky('constellations.lines').features.map((f) => [f.id, f.geometry.coordinates]));
const constellations = sky('constellations').features.map((f) => {
  const [x, y] = f.geometry.coordinates;
  return { name: f.properties.name, means: f.properties.en === f.properties.name ? '' : f.properties.en, rank: +f.properties.rank, at: [ra(x), round(y, 10)], lines: (lines.get(f.id) ?? []).map((l) => l.map(([a, b]) => [ra(a), round(b, 100)])) };
});
// The Milky Way, each of its outlines with a point every degree and a half or so.
const thin = (ring) => { const kept = [ring[0]]; for (const p of ring) { const q = kept.at(-1); if (Math.hypot((p[0] - q[0]) * Math.cos((p[1] * Math.PI) / 180), p[1] - q[1]) > 1.5) kept.push(p); } return kept.map(([a, b]) => [round((a + 360) % 360, 10), round(b, 10)]); };
const milky = sky('mw').features.slice(0, 4).map((f) => f.geometry.coordinates.flat().filter((r) => r.length > 60).map(thin).filter((r) => r.length > 8));
fs.writeFileSync(new URL('sky.json', out), JSON.stringify({ stars, constellations, milky }));

// The cities, biggest first.
const rows = json(populated).features.map(({ properties: p }) => [p.NAME, p.ADM1NAME && p.ADM1NAME !== p.NAME ? p.ADM1NAME : '', p.ADM0NAME, round(p.LATITUDE, 1e4), round(p.LONGITUDE, 1e4), p.POP_MAX || 0, p.TIMEZONE || '', p.SCALERANK, /Admin-0 capital/.test(p.FEATURECLA) ? 1 : 0]);
rows.sort((a, b) => b[5] - a[5] || (a[0] < b[0] ? -1 : 1));
fs.writeFileSync(new URL('../crates/mobius-host/src/apps/maps/cities.tsv', import.meta.url), rows.map((r) => `${r.map((v) => String(v).replace(/\s+/g, ' ').trim()).join('\t')}\n`).join(''));
