import { describe, expect, it } from 'vitest';
import { acrossFor, changedLabel, shapeOf, things } from './FilesDesk';

describe('Files with the Desk on', () => {
  it('puts fewer pictures side by side in a smaller window', () => {
    expect([1400, 1000, 700, 400].map(acrossFor)).toEqual([5, 4, 3, 2]);
  });
  it('gives a file the shape of what it is', () => {
    expect(['docs/A/Brief.md', 'slides/A/Update.md', 'sheets/B/Sheet 1.csv', 'photos/x.JPG', 'songs/x.json'].map(shapeOf)).toEqual(['page', 'deck', 'cells', 'picture', 'plain']);
  });
  it('says when a thing changed, and that Mobius changed it', () => {
    const now = new Date(2026, 11, 30, 15, 0);
    const at = (day: number, hour = 9) => new Date(2026, 11, day, hour, 12).getTime();
    expect(changedLabel(at(30), now)).toMatch(/^Today, 9:12/);
    expect(changedLabel(at(30), now, true)).toMatch(/^Changed by Mobius, 9:12/);
    expect(changedLabel(at(29), now)).toBe('Yesterday');
    expect(changedLabel(at(29), now, true)).toBe('Changed by Mobius, yesterday');
    expect(changedLabel(at(27), now)).toMatch(/day$/);
    expect(changedLabel(at(10), now)).toMatch(/Dec/);
    expect(changedLabel(at(31), now)).toMatch(/Tomorrow|Dec/);
  });
  it('counts things', () => { expect([things(1), things(24), things(undefined)]).toEqual(['1 thing', '24 things', '']); });
});
