// Makes crates/mobius-workspace/src/health/foods.tsv, the food table behind Health, from the US Department of Agriculture's
// National Nutrient Database for Standard Reference, Release 28 (2015, public domain): its ABBREV.txt and FOOD_DES.txt.
//   node scripts/foods.mjs <folder with the two files>
// A blank is "the department has no number", which is not zero, and stays blank all the way to the window.
import fs from 'node:fs';
import path from 'node:path';

const from = process.argv[2];
if (!from) throw new Error('Say which folder ABBREV.txt and FOOD_DES.txt are in.');
const rows = (file) => fs.readFileSync(path.join(from, file), 'latin1').split(/\r?\n/).filter(Boolean).map((l) => l.split('^').map((v) => v.replace(/^~|~$/g, '')));

/** Where each number is in ABBREV.txt, counted from 0, in the order the table keeps them (NUTRIENTS in health/foods.rs). */
const COLUMNS = {
  kcal: 3, protein: 4, carbs: 7, fat: 5, fiber: 8, sugar: 9, satfat: 44, monofat: 45, polyfat: 46, cholesterol: 47, sodium: 15,
  vita: 33, vitc: 20, vitd: 41, vite: 40, vitk: 43, b1: 21, b2: 22, b3: 23, b5: 24, b6: 25, folate: 29, b12: 31, choline: 30,
  calcium: 10, iron: 11, magnesium: 12, phosphorus: 13, potassium: 14, zinc: 16, copper: 17, manganese: 18, selenium: 19, water: 2,
};
const named = new Map(rows('FOOD_DES.txt').map((r) => [r[0], { group: r[1], name: r[2] }]));
const plain = (v) => (v === undefined || v === '' ? '' : String(+v));
const out = [];
for (const r of rows('ABBREV.txt')) {
  const { group, name } = named.get(r[0]);
  if (r.length !== 53) throw new Error(`${r[0]} has ${r.length} columns, not 53`);
  const weights = [[r[48], r[49]], [r[50], r[51]]].filter(([g, w]) => +g > 0 && w).map(([g, w]) => `${+g}=${w.replaceAll('"', ' in').replace(/[|=\t]/g, ' ').replace(/ +/g, ' ').trim()}`).join('|');
  out.push([r[0], group.replace(/00$/, ''), name.replace(/\s+/g, ' ').trim(), weights, ...Object.values(COLUMNS).map((i) => plain(r[i]))].join('\t'));
}
out.sort();
const file = new URL('../crates/mobius-workspace/src/health/foods.tsv', import.meta.url);
fs.mkdirSync(new URL('.', file), { recursive: true });
fs.writeFileSync(file, `${['id', 'group', 'name', 'weights', ...Object.keys(COLUMNS)].join('\t')}\n${out.join('\n')}\n`);
console.log(`${out.length} foods`);
