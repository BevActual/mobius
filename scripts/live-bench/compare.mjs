#!/usr/bin/env node
// Compare Mobius Live game bench runs, oldest first, one column per run.
//   node scripts/live-bench/compare.mjs <results.json> [more results.json ...]
// Each file is what the bench page's "Copy results" gives, saved as a file (name it after the release, e.g. 0.1.37.json).
import fs from 'node:fs';
import path from 'node:path';

const files = process.argv.slice(2);
if (!files.length) { console.error('usage: node scripts/live-bench/compare.mjs <results.json> [...]'); process.exit(2); }
const runs = files.map((f) => ({ name: path.basename(f, '.json'), ...JSON.parse(fs.readFileSync(f, 'utf8')) }));
const games = [...new Set(runs.flatMap((r) => r.games.map((g) => g.game)))];
const cell = (g) => g ? `${String(g.score).padStart(3)} ${g.median_step_ms == null ? '   -  ' : `${(g.median_step_ms / 1000).toFixed(1).padStart(4)} s`} ${g.right}/${g.steps}` : '-';
const w = 22;
console.log('game'.padEnd(14) + runs.map((r) => r.name.padEnd(w)).join(''));
for (const id of games) console.log(id.padEnd(14) + runs.map((r) => cell(r.games.find((g) => g.game === id)).padEnd(w)).join(''));
console.log('model'.padEnd(14) + runs.map((r) => String(r.model ?? '?').padEnd(w)).join(''));
console.log('Live score'.padEnd(14) + runs.map((r) => String(r.live_score).padEnd(w)).join(''));
const seeds = new Set(runs.map((r) => r.seed));
if (seeds.size > 1) console.log(`\nNote: runs used different seeds (${[...seeds].join(', ')}), so the rounds differ.`);
