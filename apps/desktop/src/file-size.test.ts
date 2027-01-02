import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

/*
 * No file of code grows past what a person or Mobius can take in at once. A file near the limit is split by what its
 * parts do, as the editors of Music, Design and Photo were. The files that were longer when the limit came (25 December
 * 2026) are in file-sizes.json with a limit of their own, a little over what they had. Those limits only come down.
 */
const LIMIT = 1500;
/** Bevy's own, kept as it is published with a few lines changed (its OURS.md says which). */
const PUBLISHED = 'crates/mobius-play/bevy_pbr/';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const longer = JSON.parse(fs.readFileSync(path.join(root, 'apps/desktop/src/file-sizes.json'), 'utf8')) as Record<string, number>;
const lines = Object.fromEntries(
  execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', 'apps', 'crates', 'packages', 'scripts'], { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28 })
    .split('\n')
    .filter((f) => /\.(tsx?|css|rs|mjs)$/.test(f) && !f.includes('/generated/') && !f.startsWith(PUBLISHED) && fs.existsSync(path.join(root, f)))
    .map((f) => [f, fs.readFileSync(path.join(root, f), 'utf8').split('\n').length - 1]),
);

it('no file is longer than its limit', () => {
  const over = Object.entries(lines).filter(([f, n]) => n > (longer[f] ?? LIMIT)).map(([f, n]) => `${f} has ${n} lines, and its limit is ${longer[f] ?? LIMIT}: split it by what its parts do`);
  expect(over).toEqual([]);
});

it('a file that got shorter gives its room back', () => {
  const stale = Object.entries(longer).filter(([f, limit]) => lines[f] === undefined || lines[f] <= LIMIT || limit - lines[f] > 300).map(([f, limit]) => `${f}: ${lines[f] ?? 'gone'} lines, limit ${limit}. Lower it in file-sizes.json, or take the line out at ${LIMIT} or less`);
  expect(stale).toEqual([]);
});
