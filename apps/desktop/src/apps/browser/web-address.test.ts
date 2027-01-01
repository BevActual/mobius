import { describe, expect, it } from 'vitest';
import { addressOf } from './web-address';

describe('a web address typed where Mobius is asked', () => {
  it('opens as a page when it is plainly an address', () => {
    expect(addressOf('https://example.com/a?b=1')).toBe('https://example.com/a?b=1');
    expect(addressOf('  example.com  ')).toBe('https://example.com/');
    expect(addressOf('news.ycombinator.com/item?id=1')).toBe('https://news.ycombinator.com/item?id=1');
    expect(addressOf('localhost:5173/app')).toBe('http://localhost:5173/app');
    expect(addressOf('192.168.1.10:8080')).toBe('http://192.168.1.10:8080/');
  });
  it('is for Mobius otherwise: words, file names, other schemes and things that only look like numbers', () => {
    expect(addressOf('what is example.com')).toBeNull();
    expect(addressOf('summarise')).toBeNull();
    expect(addressOf('plan.md')).toBeNull();
    expect(addressOf('Budget.xlsx')).toBeNull();
    expect(addressOf('javascript:alert(1)')).toBeNull();
    expect(addressOf('mailto:a@b.com')).toBeNull();
    expect(addressOf('3.14')).toBeNull();
    expect(addressOf('999.1.1.1')).toBeNull();
    expect(addressOf('')).toBeNull();
  });
});
