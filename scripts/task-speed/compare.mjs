#!/usr/bin/env node
// Compare task speed suite runs side by side, oldest first: per task its score, time and model rounds, then where the
// time went in all. Runs of two arms of an A/B (--variant) are compared the same way.
//   node scripts/task-speed/compare.mjs <results.json> [more results.json ...]
import fs from 'node:fs';
import path from 'node:path';
import { TASKS, scoreOf } from './tasks.mjs';

const files = process.argv.slice(2);
if (!files.length) { console.error('usage: node scripts/task-speed/compare.mjs <results.json> [...]'); process.exit(2); }
const runs = files.map((f) => ({ name: path.basename(f, '.json').replace(/^task-speed-/, ''), ...JSON.parse(fs.readFileSync(f, 'utf8')) }));
const ids = [...new Set(runs.flatMap((r) => r.tasks.map((t) => t.task)))];
const s = (ms) => (ms == null ? '-' : `${(ms / 1000).toFixed(1)}s`);
// Scored again with today's targets, so a run from before they were tightened compares with one after.
for (const r of runs) {
  for (const t of r.tasks) { const task = TASKS.find((x) => x.id === t.task); if (task) t.score = scoreOf(task, t); }
  r.speed_score = Math.round(r.tasks.reduce((sum, t) => sum + t.score, 0) / Math.max(1, r.tasks.length));
}
const cell = (t) => (t ? `${String(t.score).padStart(3)} ${s(t.ms).padStart(6)} ${t.ok ? ' ' : 'x'}${t.model_rounds ?? '-'}r` : '-');
const w = 20;
console.log('task'.padEnd(16) + runs.map((r) => r.name.slice(0, w - 2).padEnd(w)).join(''));
for (const id of ids) console.log(id.padEnd(16) + runs.map((r) => cell(r.tasks.find((t) => t.task === id)).padEnd(w)).join(''));
// Fastest to slowest of the right runs: two builds whose spans overlap are not shown to differ.
const span = (t) => {
  const ms = (t?.each ?? []).filter((e) => e.ok).map((e) => e.ms);
  return ms.length > 1 ? `${s(Math.min(...ms))} to ${s(Math.max(...ms))}` : '-';
};
if (runs.some((r) => r.tasks.some((t) => span(t) !== '-'))) {
  console.log('\nfastest to slowest');
  for (const id of ids) console.log(id.padEnd(16) + runs.map((r) => span(r.tasks.find((t) => t.task === id)).padEnd(w)).join(''));
}
const total = (r, k) => r.tasks.reduce((a, t) => a + (t[k] ?? 0), 0);
const line = (label, f) => console.log(label.padEnd(16) + runs.map((r) => String(f(r)).padEnd(w)).join(''));
console.log('');
line('model', (r) => String(r.model ?? '?').slice(0, w - 2));
line('variant', (r) => r.variant ?? '-');
line('right', (r) => `${r.right}/${r.tasks.length}`);
line('all time', (r) => s(total(r, 'ms')));
for (const k of ['model_ms', 'own_ms', 'wait_ms', 'other_ms']) line(`  ${k.replace('_ms', '')}`, (r) => `${s(total(r, k))} ${Math.round((100 * total(r, k)) / Math.max(1, total(r, 'ms')))}%`);
line('model rounds', (r) => total(r, 'model_rounds'));
line('tokens in', (r) => total(r, 'tokens_in'));
line('tokens out', (r) => total(r, 'tokens_out'));
line('Speed score', (r) => r.speed_score);
const shapes = new Set(runs.map((r) => `${r.only_needed_tools}/${r.one_chat}/${r.window}`));
if (shapes.size > 1) console.log('\nNote: the runs differ in tools offered, one chat or the window: see each file.');
