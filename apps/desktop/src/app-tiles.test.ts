import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { APPS } from './apps';

const read = (name: string) => readFileSync(resolve(__dirname, name), 'utf8');
const tokens = read('tokens.css');
const tiles = read('app-tiles.css');

const luminance = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
};

describe('app tiles', () => {
  // Home is Mobius's own mark, which stays uncoloured.
  for (const app of APPS.filter((a) => a.id !== 'agent')) {
    it(`${app.name} has a colour its white icon reads on`, () => {
      const colour = new RegExp(`--app-${app.id}: (#[0-9a-f]{6});`).exec(tokens)?.[1];
      expect(colour, `--app-${app.id} in tokens.css`).toBeTruthy();
      expect(tiles).toContain(`[data-app="${app.id}"] { --app-tile: var(--app-${app.id}); }`);
      expect(1.05 / (luminance(colour!) + 0.05)).toBeGreaterThanOrEqual(3);
    });
  }
});
