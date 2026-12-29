#!/usr/bin/env node
// One machine's share of the e2e suite, shared out by how long each file takes, so that all machines finish at about
// the same time. Playwright's own --shard counts tests, and one of Music's takes twice as long as most.
//   node scripts/e2e-share.mjs <share> <of>            runs that share, from apps/desktop's config
//   node scripts/e2e-share.mjs <share> <of> --list     only says what is in it
// With E2E_ONLY set (paths under e2e with spaces between, from scripts/e2e-pick.mjs) only those files are shared out.
//   node scripts/e2e-share.mjs --times <log>...        writes the times anew, from the logs of a whole run's shards
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const APP = path.join(HERE, '../apps/desktop');
const TIMES = path.join(HERE, 'e2e-times.json');
/** A test of a file that has no time yet, in seconds: about what most take. */
const USUAL = 7;

/**
 * The files of each share: the longest first, each to the share with the least so far. Every file is in exactly one,
 * and each machine works out the same shares. `files` are {file, tests}; `times` are seconds by file name.
 */
export function shares(files, times, of) {
  const all = files
    .map(({ file, tests }) => ({ file, seconds: times[path.posix.basename(file)] ?? tests * USUAL }))
    .sort((a, b) => b.seconds - a.seconds || (a.file < b.file ? -1 : 1));
  const out = Array.from({ length: of }, () => ({ files: [], seconds: 0 }));
  for (const { file, seconds } of all) {
    const least = out.reduce((a, b) => (b.seconds < a.seconds ? b : a));
    least.files.push(file);
    least.seconds += seconds;
  }
  return out;
}

/** The files asked for, or all of them. One that isn't there is a mistake, not a test less. */
export function chosen(files, wanted) {
  const missing = wanted.filter((w) => !files.some((f) => f.file === w));
  if (missing.length) throw new Error(`no such test files: ${missing.join(', ')}`);
  return wanted.length ? files.filter((f) => wanted.includes(f.file)) : files;
}

/** The pattern Playwright finds exactly this file by, on every system. */
export const only = (file) => `[\\\\/]${file.split('/').map((p) => p.replace(/[.*+?^${}()|[\]]/g, '\\$&')).join('[\\\\/]')}$`;

/** Seconds by file name, from the lines Playwright's list reporter writes for each try. */
export function timesIn(log) {
  const out = {};
  for (const [, name, n, unit] of log.matchAll(/^.*?\s(?:ok|x|✓|✘)\s+\d+ .*?([\w.-]+\.spec\.ts):\d+.*\(([\d.]+)(ms|s|m)\)\s*$/gm)) out[name] = (out[name] ?? 0) + Number(n) * { ms: 0.001, s: 1, m: 60 }[unit];
  return Object.fromEntries(Object.entries(out).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => [k, Math.max(1, Math.round(v))]));
}

/** What stopped the tests from being listed. Playwright's report says it after all of its settings. */
export function whyNot(report) {
  try { return [...new Set(JSON.parse(report.slice(report.indexOf('{'))).errors.map((e) => e.message))].join('\n'); } catch { return report.slice(-2000); }
}

function main(args) {
  if (args[0] === '--times') {
    const times = timesIn(args.slice(1).map((f) => fs.readFileSync(f, 'utf8')).join('\n'));
    if (!Object.keys(times).length) throw new Error('no test lines in those logs');
    fs.writeFileSync(TIMES, `${JSON.stringify(times, null, 1)}\n`);
    return 0;
  }
  const [share, of] = args.map(Number);
  if (!(Number.isInteger(share) && Number.isInteger(of) && share >= 1 && share <= of)) throw new Error('usage: node scripts/e2e-share.mjs <share> <of> [--list]');
  // Started without a shell, so nothing in a pattern means something to one.
  const cli = path.join(path.dirname(createRequire(path.join(APP, 'package.json')).resolve('@playwright/test/package.json')), 'cli.js');
  const playwright = (more, options) => spawnSync(process.execPath, [cli, 'test', ...more], { cwd: APP, ...options });
  const listed = playwright(['--list', '--reporter=json'], { encoding: 'utf8', maxBuffer: 1 << 28 });
  if (listed.status !== 0) throw new Error(`the tests could not be listed: ${listed.stderr || whyNot(listed.stdout)}`);
  const count = (suite) => (suite.specs?.length ?? 0) + (suite.suites ?? []).reduce((n, s) => n + count(s), 0);
  const files = JSON.parse(listed.stdout.slice(listed.stdout.indexOf('{'))).suites.map((s) => ({ file: s.file.replaceAll('\\', '/'), tests: count(s) }));
  const wanted = (process.env.E2E_ONLY ?? '').split(' ').filter(Boolean);
  const asked = chosen(files, wanted);
  const mine = shares(asked, JSON.parse(fs.readFileSync(TIMES, 'utf8')), of)[share - 1];
  console.log(`Share ${share} of ${of}: ${mine.files.length} of ${asked.length} files, about ${Math.round(mine.seconds / 60)} minutes.\n  ${mine.files.join('\n  ')}`);
  // With no file named Playwright would run them all.
  if (args.includes('--list') || !mine.files.length) return 0;
  return playwright(mine.files.map(only), { stdio: 'inherit' }).status ?? 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { process.exitCode = main(process.argv.slice(2)); } catch (e) { console.error(e instanceof Error ? e.message : e); process.exitCode = 2; }
}
