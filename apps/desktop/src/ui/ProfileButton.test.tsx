import { describe, expect, it } from 'vitest';
import { profileHue, profileInitial } from './ProfileButton';

describe('the profile switcher', () => {
  it('stands for a profile by its first letter or digit', () => {
    expect(profileInitial('work')).toBe('W');
    expect(profileInitial('  ☕ café')).toBe('C');
    expect(profileInitial('2025 taxes')).toBe('2');
    expect(profileInitial('★')).toBe('★');
  });
  it('gives a profile the same colour every time', () => {
    expect(profileHue('a1b2c3d4')).toBe(profileHue('a1b2c3d4'));
    expect(profileHue('default')).toBeGreaterThanOrEqual(0);
    expect(profileHue('default')).toBeLessThan(360);
  });
});
