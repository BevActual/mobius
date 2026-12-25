import { describe, expect, it } from 'vitest';
import { messagePieces, plainText, safeUrl } from './messages-text';

describe('messagePieces', () => {
  it('leaves plain words as they are', () => {
    expect(messagePieces('hello there')).toEqual([{ kind: 'text', text: 'hello there' }]);
  });

  it('finds links and leaves the sentence’s full stop out', () => {
    expect(messagePieces('see https://example.com/a?b=1. ok')).toEqual([
      { kind: 'text', text: 'see ' },
      { kind: 'link', text: 'https://example.com/a?b=1', url: 'https://example.com/a?b=1' },
      { kind: 'text', text: '. ok' },
    ]);
    expect(messagePieces('www.mobius.dev')[0]).toEqual({ kind: 'link', text: 'www.mobius.dev', url: 'https://www.mobius.dev/' });
    // A bracket that belongs to the address stays in it.
    expect(messagePieces('https://en.wikipedia.org/wiki/Mobius_(band)')[0]).toMatchObject({ kind: 'link', text: 'https://en.wikipedia.org/wiki/Mobius_(band)' });
  });

  it('reads Slack and Markdown emphasis, but not inside words', () => {
    expect(messagePieces('this is *big* and _soft_ and ~gone~')).toEqual([
      { kind: 'text', text: 'this is ' },
      { kind: 'bold', pieces: [{ kind: 'text', text: 'big' }] },
      { kind: 'text', text: ' and ' },
      { kind: 'italic', pieces: [{ kind: 'text', text: 'soft' }] },
      { kind: 'text', text: ' and ' },
      { kind: 'strike', pieces: [{ kind: 'text', text: 'gone' }] },
    ]);
    expect(messagePieces('**both** ways')[0]).toEqual({ kind: 'bold', pieces: [{ kind: 'text', text: 'both' }] });
    expect(messagePieces('snake_case_name and 2*3*4')).toEqual([{ kind: 'text', text: 'snake_case_name and 2*3*4' }]);
  });

  it('keeps code as written, with nothing read inside it', () => {
    expect(messagePieces('run `npm *test*` now')).toEqual([
      { kind: 'text', text: 'run ' },
      { kind: 'code', text: 'npm *test*' },
      { kind: 'text', text: ' now' },
    ]);
    expect(messagePieces('look:\n```ts\nconst a = 1;\n```\ndone')).toEqual([
      { kind: 'text', text: 'look:' },
      { kind: 'block', text: 'const a = 1;' },
      { kind: 'text', text: 'done' },
    ]);
  });

  it('runs quoted lines together as one quote', () => {
    expect(messagePieces('> first\n> *second*\nmine')).toEqual([
      { kind: 'quote', pieces: [{ kind: 'text', text: 'first\n' }, { kind: 'bold', pieces: [{ kind: 'text', text: 'second' }] }] },
      { kind: 'text', text: 'mine' },
    ]);
  });

  it('gives the words back without their marks', () => {
    expect(plainText(messagePieces('*a* `b` https://c.io'))).toBe('a b https://c.io');
  });
});

describe('safeUrl', () => {
  it('only lets web addresses through', () => {
    expect(safeUrl('javascript:alert(1)')).toBeNull();
    expect(safeUrl('https://x.io')).toBe('https://x.io/');
  });
});
