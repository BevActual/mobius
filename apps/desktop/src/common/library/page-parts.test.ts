import { describe, expect, it } from 'vitest';
import { inFolderOf, pageParts } from './page-parts';

describe('a small look at a page', () => {
  it('has its pictures where they stand, and never their code', () => {
    expect(pageParts('# Plan\n\n![Frame 1.png](Untitled%20files/Frame%201.png)\n\nAfter', 700)).toEqual([{ words: '# Plan\n\n' }, { picture: 'Untitled%20files/Frame%201.png' }, { words: '\n\nAfter' }]);
    expect(pageParts('![a](<My files/a (1).png> "A")', 700)).toEqual([{ picture: 'My files/a (1).png' }]);
    expect(pageParts('![a](files/a(1).png)', 700)).toEqual([{ picture: 'files/a(1).png' }]);
    expect(pageParts('Words ![Frame 1](Untitled%20fi', 700)).toEqual([{ words: 'Words ' }]);
    expect(pageParts('A\n<!-- picture: from sheets/Findings/Pivot.csv -->\n![a](a.png)\nB<!-- cut of', 700)).toEqual([{ words: 'A\n' }, { picture: 'a.png' }, { words: '\nB' }]);
    expect(pageParts('0123456789![a](a.png)', 5)).toEqual([{ words: '01234' }]);
  });
  it('finds a picture beside its page, and leaves the web alone', () => {
    expect(inFolderOf('docs/Documents/Plan.md', 'Plan%20files/a%20b.png')).toBe('docs/Documents/Plan files/a b.png');
    expect(inFolderOf('docs/Documents/Plan.md', '../../photos/Trip/a.png')).toBe('photos/Trip/a.png');
    expect(inFolderOf('docs/Documents/Plan.md', '../../../a.png')).toBeNull();
    expect(inFolderOf('docs/Documents/Plan.md', 'https://example.com/a.png')).toBeNull();
    expect(inFolderOf('docs/Documents/Plan.md', 'data:image/png;base64,AA')).toBeNull();
  });
});
