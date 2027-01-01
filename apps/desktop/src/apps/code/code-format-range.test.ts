import { describe, expect, it } from 'vitest';
import { formatLines } from './code-format-range';

const before = 'a=1\nb  =  2\nc=3\nd  =  4\n';
const formatted = 'a = 1\nb = 2\nc = 3\nd = 4\n';

describe('formatLines', () => {
  it('keeps only the formatting of the chosen lines', () => {
    expect(formatLines(before, formatted, 1, 2)).toBe('a=1\nb = 2\nc = 3\nd  =  4\n');
  });
  it('one line', () => {
    expect(formatLines(before, formatted, 3, 3)).toBe('a=1\nb  =  2\nc=3\nd = 4\n');
  });
  it('lines the formatter adds inside the selection come too', () => {
    expect(formatLines('x\ny\nz\n', 'x\ny\n\nz\n', 1, 2)).toBe('x\ny\n\nz\n');
    expect(formatLines('x\ny\nz\n', 'x\ny\n\nz\n', 0, 0)).toBe('x\ny\nz\n');
  });
});
