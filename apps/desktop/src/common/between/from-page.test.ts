import { describe, expect, it, vi } from 'vitest';
import { getSchema } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { TableKit } from '@tiptap/extension-table';
import { EditorState, TextSelection } from '@tiptap/pm/state';
import { CellSelection } from '@tiptap/pm/tables';
import { givePicked, tableAt } from './from-page';
import type { Asked } from './handing';

const schema = getSchema([StarterKit, TableKit]);
const text = (t: string) => ({ type: 'paragraph', content: t ? [{ type: 'text', text: t }] : [] });
const row = (type: string, ...cells: string[]) => ({ type: 'tableRow', content: cells.map((c) => ({ type, content: [text(c)] })) });
const page = (first: 'tableHeader' | 'tableCell') => EditorState.create({ doc: schema.nodeFromJSON({ type: 'doc', content: [
  text('Before'),
  { type: 'table', content: [row(first, 'Item', 'Price'), row('tableCell', 'Desk', '1,200'), row('tableCell', 'Lamp', '45')] },
  { type: 'bulletList', content: ['One', 'Two'].map((t) => ({ type: 'listItem', content: [text(t)] })) },
] }) });
/** The place of a word on the page. */
const at = (s: EditorState, word: string): number => { let p = -1; s.doc.descendants((n, pos) => { if (n.isText && n.text === word) p = pos; }); return p; };
const cellAt = (s: EditorState, word: string) => at(s, word) - 2;

describe('what is picked on a page, for another app', () => {
  it('gives the table a place is in, with its header and its numbers on the right', () => {
    const s = page('tableHeader');
    expect(tableAt(s, at(s, 'Desk'))).toEqual({ rows: [['Item', 'Price'], ['Desk', '1,200'], ['Lamp', '45']], header: true, right: [false, true] });
    expect(tableAt(s, at(s, 'Before'))).toBeNull();
    const plain = page('tableCell');
    expect(tableAt(plain, at(plain, 'Desk'))?.header).toBe(false);
  });
  it('gives only the cells that are picked, when some are', () => {
    const s = page('tableHeader');
    const some = s.apply(s.tr.setSelection(CellSelection.create(s.doc, cellAt(s, 'Desk'), cellAt(s, 'Lamp')) as never));
    expect(tableAt(some)?.rows).toEqual([['Desk'], ['Lamp']]);
  });
  it('asks with the lines of picked words, and with the table when no words are', async () => {
    const asked: Asked[] = [];
    vi.stubGlobal('window', { dispatchEvent: (e: CustomEvent<Asked>) => { asked.push(e.detail); return true; } });
    const s = page('tableHeader'), from = { title: 'Plan', path: 'docs/Work/Plan.md' };
    const words = s.apply(s.tr.setSelection(TextSelection.create(s.doc, at(s, 'One'), at(s, 'Two') + 2)));
    givePicked(words, from)!();
    givePicked(s, from, at(s, 'Lamp'))!();
    expect(givePicked(s, from, at(s, 'Before'))).toBeNull();
    vi.unstubAllGlobals();
    expect(asked[0]!.parcels).toEqual([{ from, lines: ['One', 'Two'] }]);
    expect((await asked[1]!.parcels[0]!.table!()).rows).toHaveLength(3);
  });
});
