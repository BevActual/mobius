import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/*
 * Every style name a stylesheet asks for exists. A name that nothing sets fails silently: the hover, focus ring or
 * shadow it was meant for is simply not drawn, or a leftover fallback makes one app look unlike the rest.
 */

const src = path.dirname(fileURLToPath(import.meta.url));
const files = (fs.readdirSync(src, { recursive: true }) as string[]).map((f) => path.join(src, f));
const read = (file: string) => fs.readFileSync(file, 'utf8');
const sheets = files.filter((f) => f.endsWith('.css'));

/** Set by the menu library on its own pop-ups. */
const FROM_LIBRARIES = ['--anchor-width', '--available-height', '--transform-origin'];

describe('style names', () => {
  it('are all set somewhere', () => {
    const code = files.filter((f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f)).map(read).join('\n');
    const all = sheets.map((f) => ({ name: path.relative(src, f), css: read(f).replace(/\/\*[\s\S]*?\*\//g, '') }));
    const set = new Set(all.flatMap(({ css }) => [...css.matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1]!)));
    // One set from code is named there other than inside var(); `--pub-${kind}-size` counts by its start.
    for (const m of code.matchAll(/(?<!var\(\s*)(--[\w-]+)/g)) set.add(m[1]!);
    const starts = [...code.matchAll(/`(--[\w-]+-)\$\{/g)].map((m) => m[1]!);
    const missing = all.flatMap(({ name, css }) => [...css.matchAll(/var\(\s*(--[\w-]+)/g)].map((m) => m[1]!)
      .filter((v) => !set.has(v) && !FROM_LIBRARIES.includes(v) && !starts.some((s) => v.startsWith(s))).map((v) => `${name}: ${v}`));
    expect([...new Set(missing)]).toEqual([]);
  });
});
