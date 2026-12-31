import { describe, expect, it } from 'vitest';
import { pageBody, withLine } from './NotePiece';
import { pieceName, pieceOfTarget } from '../../common/between/pieces';

describe('a note beside', () => {
  it('reads without its front matter or its title line, which the header shows', () => {
    expect(pageBody('---\ntags: [a]\n---\n# Groceries\n\n- milk\n')).toBe('- milk');
    expect(pageBody('# Plain\n')).toBe('');
    expect(pageBody('## Not a title\n\ntext')).toBe('## Not a title\n\ntext');
  });
  it('jots a line onto the end, after one blank line', () => {
    expect(withLine('# Groceries\n\n- milk\n\n\n', 'eggs ')).toBe('# Groceries\n\n- milk\n\neggs\n');
    expect(withLine('', 'first')).toBe('first\n');
  });
  it('is named by its title, else its file, and found things in Notes show as one', () => {
    expect(pieceName({ kind: 'notes.page', item: 'Personal/Groceries.md' })).toBe('Groceries');
    expect(pieceName({ kind: 'notes.page', item: 'Personal/Groceries.md', title: 'Shopping' })).toBe('Shopping');
    expect(pieceOfTarget({ app: 'notes', path: 'Personal/Groceries.md' }, 'Groceries')).toEqual({ kind: 'notes.page', item: 'Personal/Groceries.md', title: 'Groceries' });
    expect(pieceOfTarget({ app: 'notes' })).toBeNull();
  });
});
