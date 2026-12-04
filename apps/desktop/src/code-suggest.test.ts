import { describe, expect, it } from 'vitest';
import { afterTyping, ghostFrom, nextWord, suggestsHere } from './code-suggest';

describe('Code suggestions as you type', () => {
  it('asks at the end of a line, or before its closing marks only', () => {
    expect(suggestsHere('')).toBe(true);
    expect(suggestsHere(')];')).toBe(true);
    expect(suggestsHere(' }')).toBe(true);
    expect(suggestsHere('total)')).toBe(false);
  });

  it('shows the answer without trailing space or the closing marks the line already has', () => {
    expect(ghostFrom('people)\n  return x\n\n', ')')).toBe('people\n  return x');
    expect(ghostFrom('a, b);', ');')).toBe('a, b');
    expect(ghostFrom('x + 1', ')')).toBe('x + 1');
    expect(ghostFrom('  \n\n', '')).toBe('');
    expect(ghostFrom(')', ')')).toBe('');
    expect(ghostFrom('one\r\ntwo  ', '')).toBe('one\ntwo');
  });

  it('takes a word at a time, and keeps what is left as the person types it', () => {
    expect(nextWord(' total / people')).toBe(' total');
    expect(nextWord('(a, b)')).toBe('(');
    expect(nextWord('\n  return')).toBe('\n  return');
    expect(afterTyping('total)', 'to')).toBe('tal)');
    expect(afterTyping('total)', 'x')).toBeNull();
    expect(afterTyping('ab', 'ab')).toBeNull();
  });
});
