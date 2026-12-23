import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/*
 * Every class a stylesheet styles is one the interface draws. A screen that goes leaves its styles behind unless
 * something says so, and nobody can tell afterwards which of them still matter.
 */

const src = path.dirname(fileURLToPath(import.meta.url));
const files = (fs.readdirSync(src, { recursive: true }) as string[]).map((f) => path.join(src, f));
const read = (file: string) => fs.readFileSync(file, 'utf8');

/** Put on the page by the editor and terminal libraries. */
const FROM_LIBRARIES = /^(ProseMirror|xterm|selectedCell$|is-empty$|is-editor-empty$|column-resize|tableWrapper$)/;

describe('stylesheets', () => {
  it('style only classes the interface names', () => {
    const code = [
      ...files.filter((f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f)),
      path.join(src, '../index.html'), path.join(src, '../ui-sheet.html'),
    ].map(read).join('\n');
    const named = new Set(code.match(/[A-Za-z_][\w-]*/g));
    // One made in code counts by its fixed part: `toast-${kind}`, 'toast-' + kind, `${app}-page`.
    const starts = [...code.matchAll(/([A-Za-z][\w-]*-)(?:\$\{|['"`]\s*\+)/g)].map((m) => m[1]!);
    const ends = [...code.matchAll(/\}(-[a-z][\w-]*)/g)].map((m) => m[1]!);
    const unused = files.filter((f) => f.endsWith('.css')).flatMap((f) => {
      const selectors = read(f).replace(/\/\*[\s\S]*?\*\//g, '').replace(/\{[^{}]*\}/g, '{}');
      return [...new Set([...selectors.matchAll(/\.([A-Za-z][\w-]*)/g)].map((m) => m[1]!))]
        .filter((c) => !named.has(c) && !FROM_LIBRARIES.test(c) && !starts.some((s) => c.startsWith(s)) && !ends.some((e) => c.endsWith(e)))
        .map((c) => `${path.relative(src, f)}: .${c}`);
    });
    expect(unused).toEqual([]);
  });
});
