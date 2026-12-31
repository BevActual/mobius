import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { Markdown } from '@tiptap/markdown';
import { TextSelection } from '@tiptap/pm/state';
import { docFrom, follow, fromsOf, putLinked, unlinked, withoutFrom } from './doc-from';
import { copiedNumber, numberChosen, sourceOfPasted } from '../../common/between/number-source';
import { keptMarkdown } from '../../common/pages/note-kept';
import { markdownOf } from '../../editor/editor-markdown';
import { ownMarked } from '../../common/library/note-files';

const make = (text: string) => new Editor({ extensions: [StarterKit, Markdown.configure({ marked: ownMarked() }), ...keptMarkdown, ...docFrom(() => undefined)], content: text, contentType: 'markdown' });
const LINK = '<!-- from: {"path":"sheets/P2 budget/Costs.csv","at":"C2","row":"Packs","col":"Cost"} -->';

describe('a number that remembers where it came from', () => {
  it('keeps the file as it was written, wherever the number stands', () => {
    const text = `${LINK}$9,000<!-- /from --> is the cost.\n\nPacks are **${LINK}9,000<!-- /from -->**, and paint is 40.\n\n- ${LINK}9,000<!-- /from --> in a list\n\n<!-- a note -->`;
    const e = make(text);
    expect(fromsOf(e.state.doc).map((f) => [f.text, f.from.at])).toEqual([['$9,000', 'C2'], ['9,000', 'C2'], ['9,000', 'C2']]);
    expect(e.getText()).toContain('$9,000 is the cost.');
    expect(markdownOf(e).trim()).toBe(text);
    expect(withoutFrom(text)).toBe('$9,000 is the cost.\n\nPacks are **9,000**, and paint is 40.\n\n- 9,000 in a list\n\n<!-- a note -->');
    e.destroy();
  });
  it('is written over where it stands, or let go', () => {
    const e = make(`Packs are **${LINK}9,000<!-- /from -->** in all.`);
    e.view.dispatch(follow(e.state, fromsOf(e.state.doc).map((here) => ({ here, to: '9,500' }))));
    expect(markdownOf(e).trim()).toBe(`Packs are **${LINK}9,500<!-- /from -->** in all.`);
    e.view.dispatch(unlinked(e.state, fromsOf(e.state.doc)[0]!));
    expect(markdownOf(e).trim()).toBe('Packs are **9,500** in all.');
    e.destroy();
  });
  it('is put in with its link, which nothing in a name can break', () => {
    const e = make('Cost:');
    e.view.dispatch(e.state.tr.setSelection(TextSelection.atEnd(e.state.doc)));
    e.view.dispatch(putLinked(e.state, '12', { path: 'sheets/A --> B|C/D.csv', at: 'A1' })!);
    e.view.dispatch(e.state.tr.insertText(' in all'));
    const text = markdownOf(e).trim();
    expect(text).toMatch(/12<!-- \/from --> in all$/);
    expect(text.match(/-->/g)).toHaveLength(2);
    const again = make(text);
    expect(fromsOf(again.state.doc)[0]).toMatchObject({ text: '12', from: { path: 'sheets/A --> B|C/D.csv' } });
    e.destroy(); again.destroy();
  });
});

describe('a copied number', () => {
  beforeEach(() => {
    const kept = new Map<string, string>();
    vi.stubGlobal('window', { localStorage: { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => kept.set(k, v), removeItem: (k: string) => kept.delete(k) } });
  });
  afterEach(() => vi.unstubAllGlobals());
  it('is known when it is pasted, and nothing else is', () => {
    copiedNumber('$9,000', { path: 'sheets/a/b.csv', at: 'C2' });
    expect(sourceOfPasted('9000')).toMatchObject({ text: '$9,000' });
    expect(sourceOfPasted('9001')).toBeNull();
    expect(sourceOfPasted('9')).toBeNull();
    expect(sourceOfPasted('')).toBeNull();
    copiedNumber('words', { path: 'sheets/a/b.csv', at: 'C2' });
    expect(sourceOfPasted('9000')).toBeNull();
  });
  it('is one whole number of a line', () => {
    const line = 'g = 9.80 ± 0.03 m/s2';
    expect(numberChosen(line, 4, 8)).toEqual({ text: '9.80', start: 4 });
    expect(numberChosen(line, 10, 15)).toEqual({ text: '0.03', start: 11 });
    expect(numberChosen(line, 4, 7)).toBeNull();
    expect(numberChosen(line, 0, 8)).toBeNull();
    expect(numberChosen(line, 4, 15)).toBeNull();
  });
});
