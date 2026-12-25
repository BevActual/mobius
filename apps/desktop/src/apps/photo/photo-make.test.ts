import { describe, expect, it } from 'vitest';
import { likeThis, money, promptFor, spent, type Take } from './photo-make';

const take = (state: Take['state'], cost?: number | null): Take => ({ id: 1, words: '', shape: 'square', state, from: [], ...(cost === undefined ? {} : { cost }) });

describe('making pictures', () => {
  it('sends the words as they are, with the style after them', () => {
    expect(promptFor('  a red kite ', '')).toBe('a red kite');
    expect(promptFor('a red kite', 'watercolor')).toMatch(/^a red kite\nA watercolor/);
    expect(likeThis('a red kite')).toContain('a red kite');
  });
  it('says an amount with as many figures as it needs', () => {
    expect([0, 0.0004, 0.014, 0.03, 0.035, 0.067, 0.12, 0.268, 3].map(money)).toEqual(['$0', 'under $0.001', '$0.014', '$0.03', '$0.035', '$0.067', '$0.12', '$0.27', '$3.00']);
  });
  it('adds up only what services said, and knows when some did not', () => {
    expect(spent([take('making'), take('failed'), take('made', null)])).toBeNull();
    expect(spent([take('made', 0.03), take('made', 0.04), take('making')])).toEqual({ usd: 0.07, all: true });
    expect(spent([take('made', 0.03), take('made', null)])).toEqual({ usd: 0.03, all: false });
  });
});
