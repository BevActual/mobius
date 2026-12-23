import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Liquid Glass (glass.css, docs/design/guide.md › Light and depth): every pane of glass has a solid way back.
const css = readFileSync(new URL('./glass.css', import.meta.url), 'utf8');
const blocks = (selector: RegExp) => css.split('}').filter((b) => selector.test(b));

describe('glass', () => {
  it('blurs through --glass-blur, apart from the fade under the bar and the menus, which have their own way back', () => {
    const literal = css.split('}').filter((b) => /[^-]backdrop-filter: blur\(/.test(b)).map((b) => b.split('{').slice(-2)[0]!.trim());
    expect(literal).toHaveLength(2);
    expect(literal[0]).toMatch(/::before$/);
    expect(literal[1]).toMatch(/\.ui-menu/);
  });
  it('is solid with less transparency, more contrast, Windows\' Transparency effects off, and without the GPU', () => {
    expect(blocks(/prefers-reduced-transparency: reduce\), \(prefers-contrast: more\)/).length).toBeGreaterThanOrEqual(2);
    const off = blocks(/data-transparency="reduced"\], \[data-drawing="software"\]/);
    expect(off.length).toBe(2);
    expect(off.join('}')).toMatch(/--glass-blur: none/);
    expect(off.join('}')).toMatch(/backdrop-filter: none/);
    expect(css).toMatch(/\[data-drawing="software"\][^{]*::before \{[^}]*backdrop-filter: none/);
  });
  it('is only in the new look', () => {
    const rules = css.replace(/\/\*[\s\S]*?\*\//g, '').split('}').map((b) => b.split('{').slice(-2)[0]?.trim() ?? '').filter((s) => s && !s.startsWith('@'));
    expect(rules.filter((s) => !s.includes('[data-one]'))).toEqual([]);
  });
});
