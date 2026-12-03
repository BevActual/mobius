import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const src = path.dirname(here);
const sheets = [...fs.readdirSync(src).map((f) => path.join(src, f)), ...fs.readdirSync(here).map((f) => path.join(here, f))].filter((f) => f.endsWith('.css'));
const tokens = fs.readFileSync(path.join(src, 'tokens.css'), 'utf8');

/** A z-index as a number: a plain number, or a --z-* token from tokens.css. */
function layer(value: string): number | undefined {
  const token = /^var\((--z-[\w-]+)\)$/.exec(value.trim());
  if (token) {
    const m = new RegExp(`${token[1]}:\\s*(-?\\d+)`).exec(tokens);
    return m ? Number(m[1]) : undefined;
  }
  return /^-?\d+$/.test(value.trim()) ? Number(value.trim()) : undefined;
}

describe('the tooltip layer', () => {
  it('draws tooltips above everything else, the launcher included (Andrew: an app\'s tip showed behind the launcher)', () => {
    const ui = fs.readFileSync(path.join(here, 'ui.css'), 'utf8');
    const rule = /\.ui-tooltip\s*\{[^}]*z-index:\s*([^;]+);/.exec(ui);
    expect(rule).not.toBeNull();
    const tip = layer(rule![1]!);
    expect(tip).toBeDefined();
    const others: Array<{ where: string; z: number }> = [];
    for (const file of sheets) {
      const text = fs.readFileSync(file, 'utf8');
      for (const m of text.matchAll(/z-index:\s*([^;}]+)/g)) {
        if (m.index === rule!.index + rule![0].lastIndexOf('z-index') && file.endsWith(`${path.sep}ui.css`)) continue;
        const z = layer(m[1]!);
        if (z !== undefined) others.push({ where: `${path.basename(file)}:${text.slice(0, m.index).split('\n').length}`, z });
      }
    }
    expect(others.some((o) => o.where.startsWith('styles.css') && o.z === 1000)).toBe(true);
    expect(others.filter((o) => o.z >= tip!)).toEqual([]);
  });
});
