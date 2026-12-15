import { describe, expect, it } from 'vitest';
import { DOUBLE_ESCAPE_MS, isDoubleEscape } from './steer';

describe('isDoubleEscape', () => {
  it('counts two presses close together', () => {
    expect(isDoubleEscape(1000, 1000 + DOUBLE_ESCAPE_MS)).toBe(true);
    expect(isDoubleEscape(1000, 1200)).toBe(true);
  });
  it('does not count a first press, or two far apart', () => {
    expect(isDoubleEscape(0, 500)).toBe(false);
    expect(isDoubleEscape(1000, 1001 + DOUBLE_ESCAPE_MS)).toBe(false);
  });
});
