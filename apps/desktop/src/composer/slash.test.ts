import { describe, expect, it } from 'vitest';
import type { SkillInfo } from '@mobius/shared';
import { SLASH_MAX, slashMatches, slashQuery, withSlash } from './slash';

const skill = (name: string, description = '', modified = 0): SkillInfo => ({ name, description, modified, version: 1 });

describe('slashQuery', () => {
  it('opens on a / at the start and follows the name typed', () => {
    expect(slashQuery('/', 1)).toBe('');
    expect(slashQuery('/Pla', 4)).toBe('pla');
  });
  it('stays shut anywhere else, after a space, or while editing a chosen name', () => {
    expect(slashQuery('hello /pla', 10)).toBeNull();
    expect(slashQuery('/plan trip', 10)).toBeNull();
    expect(slashQuery('/plan trip', 3)).toBeNull();
    expect(slashQuery('/plan', 0)).toBeNull();
    expect(slashQuery('', 0)).toBeNull();
  });
});

describe('slashMatches', () => {
  const all = [skill('book-hotel', 'Find and book a stay', 1), skill('weekly-report', 'Write the Friday report', 3), skill('hotel-compare', 'Compare stays', 2)];
  it('lists the newest first when nothing is typed', () => {
    expect(slashMatches(all, '').map((s) => s.name)).toEqual(['weekly-report', 'hotel-compare', 'book-hotel']);
  });
  it('puts names that start with it before names and descriptions that hold it', () => {
    expect(slashMatches(all, 'hotel').map((s) => s.name)).toEqual(['hotel-compare', 'book-hotel']);
    expect(slashMatches(all, 'stay').map((s) => s.name)).toEqual(['book-hotel', 'hotel-compare']);
    expect(slashMatches(all, 'zzz')).toEqual([]);
  });
  it('shows a few at once', () => {
    const many = Array.from({ length: 20 }, (_, i) => skill(`a-${String(i).padStart(2, '0')}`));
    expect(slashMatches(many, 'a')).toHaveLength(SLASH_MAX);
  });
});

describe('withSlash', () => {
  it('puts the chosen name in place of what was typed, keeping the rest', () => {
    expect(withSlash('/ho', 'hotel-compare')).toBe('/hotel-compare ');
    expect(withSlash('/ho  for Lisbon', 'hotel-compare')).toBe('/hotel-compare for Lisbon');
  });
});
