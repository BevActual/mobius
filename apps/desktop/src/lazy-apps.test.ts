import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const src = path.dirname(fileURLToPath(import.meta.url));
const read = (file: string) => fs.readFileSync(path.join(src, file), 'utf8');

describe('apps that load when they are opened', () => {
  // One plain import of such an app from the window brings all of it into Mobius's start: PDF alone is over a megabyte.
  it('are never imported whole by the window', () => {
    const later = new Set([...read('lazy-apps.tsx').matchAll(/import\('(\.\/[^']+)'\)/g)].map((m) => m[1]!));
    expect(later.size).toBeGreaterThan(5);
    const files = ['App.tsx', ...(fs.readdirSync(path.join(src, 'window'), { recursive: true }) as string[]).filter((f) => /\.tsx?$/.test(f)).map((f) => `window/${f.replace(/\\/g, '/')}`)];
    const whole = files.flatMap((f) => [...read(f).matchAll(/^import (?!type )([^;]*?) from '(\.[^']+)';/gm)].map((m) => `./${path.posix.join(path.posix.dirname(f), m[2]!)}`).filter((from) => later.has(from)));
    expect(whole).toEqual([]);
  });
});
