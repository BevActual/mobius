import { describe, expect, it } from 'vitest';
import { lineFor, stepCodeFont } from './code-font';

describe('code text size', () => {
  it('steps through the sizes and stops at the ends', () => {
    expect(stepCodeFont(13, 1)).toBe(14);
    expect(stepCodeFont(16, 1)).toBe(18);
    expect(stepCodeFont(13, -1)).toBe(12);
    expect(stepCodeFont(10, -1)).toBe(10);
    expect(stepCodeFont(24, 1)).toBe(24);
    expect(stepCodeFont(17, 1)).toBe(18);
    expect(stepCodeFont(17, -1)).toBe(16);
  });
  it('makes lines tall enough for the text', () => {
    expect(lineFor(13)).toBe(20);
    expect(lineFor(20)).toBe(31);
    expect(lineFor(10)).toBe(15);
  });
});
