import { describe, expect, it } from 'vitest';
import { figureNow, figureText, printOf, readFigure } from './notebook-figure';

const book = (...pngs: string[]) => JSON.stringify({ cells: [{ id: 'a', outputs: [] }, { id: 'fit', outputs: pngs.map((p) => ({ output_type: 'display_data', data: { 'image/png': [p, '\n'] } })) }] });

describe('a figure from a notebook', () => {
  const from = { path: 'notebooks/Lab; two/Pendulum -- v2.ipynb', cell: 'fit', n: 1, print: printOf('BBBB') };
  it('is kept in a comment, whatever its notebook is called', () => {
    const text = figureText(from);
    expect(text).not.toMatch(/;|--/);
    expect(readFigure(text)).toEqual(from);
    for (const no of [undefined, '', 'docs/a.md x 0 y', 'notebooks/a.ipynb', 'notebooks/%E0%A4%A.ipynb a 0 y']) expect(readFigure(no)).toBeNull();
  });
  it('is the same, drawn again, or gone', async () => {
    expect(await figureNow(from, async () => book('AAAA', 'BBBB'))).toEqual({ same: true });
    expect(await figureNow(from, async () => book('AAAA', 'CCCC'))).toEqual({ png: 'CCCC', print: printOf('CCCC') });
    expect(await figureNow(from, async () => book('AAAA'))).toBeNull();
    expect(await figureNow(from, async () => 'not a notebook')).toBeNull();
    expect(await figureNow(from, async () => null)).toBeNull();
  });
});
