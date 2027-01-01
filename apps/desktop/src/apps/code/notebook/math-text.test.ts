import { describe, expect, it } from 'vitest';
import { newCell, serializeNotebook, parseNotebook, givenOf, withGiven } from '../code-notebook';
import { piecesOf, setAside } from './math-text';
import { mathOf, notebookHtml } from './notebook-export';

describe('equations in a notebook’s text', () => {
  it('cuts the text at them, and takes those in a row as one', () => {
    expect(piecesOf('Start.\n\n$$\na = b\n$$\n\n$$b = c$$\n\nThen\n$$c = d$$\n')).toEqual([{ text: 'Start.\n\n' }, { tex: 'a = b \\\\ b = c' }, { text: '\nThen\n' }, { tex: 'c = d' }]);
    expect(piecesOf('```\n$$x$$\n```\n')).toEqual([{ text: '```\n$$x$$\n```\n' }]);
  });
  it('puts those in a line aside, and leaves money and code alone', () => {
    expect(setAside('The $a_1$ and $b_1$ cost $5 or $6, `$x$` \\$y$.')).toEqual({ text: 'The \uE0000\uE001 and \uE0001\uE001 cost $5 or $6, `$x$` $y$.', aside: ['a_1', 'b_1'] });
  });
  it('are drawn on the web page, and a fact stays one in the file', async () => {
    const cell = withGiven({ ...newCell('markdown'), source: 'So $a_1$:\n\n$$a_1 = 2$$\n' }, 'a_1 = 2');
    const nb = parseNotebook(serializeNotebook({ cells: [cell], raw: {} }))!;
    expect(givenOf(nb.cells[0]!)).toEqual(['a_1 = 2']);
    const html = notebookHtml(nb, 'Lab', await mathOf(nb));
    expect(html.match(/<math/g)).toHaveLength(2);
    expect(html).not.toContain('\uE000');
  });
});
