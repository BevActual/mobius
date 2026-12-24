import { readdirSync } from 'node:fs';
import path from 'node:path';
import { expect, it } from 'vitest';

/** `./MarkUp` found markup.ts on Windows and Mac, where MarkUp.tsx and markup.ts are one name to an import, and only the
 * build there failed (PR 1842). */
it('no two files are one name to an import on Windows and Mac', () => {
  const seen = new Map<string, string>(), same: string[] = [];
  for (const f of readdirSync(__dirname, { recursive: true, encoding: 'utf8' })) {
    if (!/\.tsx?$/.test(f)) continue;
    const name = f.replace(/\.tsx?$/, ''), other = seen.get(name.toLowerCase());
    if (other && path.basename(other) !== path.basename(name)) same.push(`${other} and ${name}`);
    seen.set(name.toLowerCase(), name);
  }
  expect(same).toEqual([]);
});
