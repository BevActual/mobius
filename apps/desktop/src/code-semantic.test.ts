import { describe, expect, it } from 'vitest';
import { semanticKind, withSemantic, type Token } from './code-view';

describe('semantic colours', () => {
  it('maps the server\'s types to colours here', () => {
    expect(semanticKind('parameter', [])).toBe('param');
    expect(semanticKind('variable', ['readonly'])).toBe('const');
    expect(semanticKind('variable', [])).toBeNull();
    expect(semanticKind('interface', [])).toBe('type');
    expect(semanticKind('keyword', [])).toBeNull();
  });

  it('lays spans over a line\'s tokens, splitting them, and leaves strings alone', () => {
    const toks: Token[] = [{ t: 'return ', k: 'kw' }, { t: 'total * people', k: 'plain' }, { t: ' // "x"', k: 'com' }];
    expect(withSemantic(toks, [{ start: 7, length: 5, k: 'param' }, { start: 15, length: 6, k: 'const' }, { start: 23, length: 3, k: 'param' }])).toEqual([
      { t: 'return ', k: 'kw' }, { t: 'total', k: 'param' }, { t: ' * ', k: 'plain' }, { t: 'people', k: 'const' }, { t: ' // "x"', k: 'com' },
    ]);
  });
});
