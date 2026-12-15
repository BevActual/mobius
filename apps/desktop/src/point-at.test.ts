import { describe, expect, it } from 'vitest';
import { bestMatch } from './point-at';

describe('pointing at a thing by its name', () => {
  it('takes the whole name first, then one that starts with it, then one that has it', () => {
    const names = ['export all', 'export', 'share to team', ''];
    expect(bestMatch(names, 'Export')).toBe(1);
    expect(bestMatch(names, 'expo')).toBe(0);
    expect(bestMatch(names, 'team')).toBe(2);
    expect(bestMatch(names, 'print')).toBe(-1);
    expect(bestMatch(names, '   ')).toBe(-1);
  });
});
