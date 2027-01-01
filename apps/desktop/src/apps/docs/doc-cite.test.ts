import { describe, expect, it, vi } from 'vitest';
import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { Markdown } from '@tiptap/markdown';
import { CiteBook, citeAt, citeHere, citeParts, citeSource, citesOf, docCite, namesOnePaper, papersMatching, placeShown, placeWritten } from './doc-cite';
import { markdownOf } from '../../editor/editor-markdown';
import { ownMarked } from '../../common/library/note-files';

const make = (text: string, book = new CiteBook()) => new Editor({ extensions: [StarterKit, Markdown.configure({ marked: ownMarked() }), ...docCite(book)], content: text, contentType: 'markdown' });

describe('citations in a document', () => {
  it('finds a citation as the core does, and leaves other brackets alone', () => {
    for (const yes of ['[@smith2019]', '[@smith2019, p. 4]', '[-@smith2019]', '[@a; @b, ch. 2] and on', '[see @smith2019]', '[See also @smith2019]', '[e.g. @müller2020]']) expect(citeAt(yes), yes).not.toBeNull();
    for (const no of ['[mail @sam]', '[@smith](https://a.b)', '[@smith][1]', '[ ] @sam', '[@]', '[a@b.com]', '[@one\ntwo]']) expect(citeAt(no), no).toBeNull();
  });

  it('keeps the file as it was written', () => {
    const text = 'Known [@goodenough2013], and *more* [see @whittingham2004, pp. 4-6; -@armand2008].\n\n- In a list [@a/b:c.d]\n\n`[@code]` stays.\n\n## References\n\n<!-- references: ieee -->';
    const e = make(text);
    expect(citesOf(e.state.doc)).toEqual({ cites: ['@goodenough2013', 'see @whittingham2004, pp. 4-6; -@armand2008', '@a/b:c.d'], style: 'ieee' });
    expect(markdownOf(e).trim()).toBe(text);
    e.destroy();
  });

  it('reads a citation apart and puts it together again', () => {
    const source = 'see @a, p. 4; -@b.c';
    expect(citeParts(source)).toEqual([{ before: 'see', key: 'a', yearOnly: false, rest: 'p. 4' }, { before: '', key: 'b.c', yearOnly: true, rest: '' }]);
    expect(citeSource(citeParts(source))).toBe(source);
  });

  it('writes a page as the file has it and never lets it end the citation', () => {
    expect([placeWritten('4275'), placeWritten(' 4-6 '), placeWritten('ch. 2'), placeWritten('4]; @x'), placeWritten('')]).toEqual(['p. 4275', 'pp. 4-6', 'ch. 2', '4 x', '']);
    expect([placeShown('p. 4275'), placeShown('pp. 4-6'), placeShown('ch. 2')]).toEqual(['4275', '4-6', 'ch. 2']);
  });

  it('brings the reference list with the first citation, before a page’s last empty line, and once', () => {
    const e = make('# Cells\n\nThey age well.');
    e.commands.setTextSelection(e.state.doc.child(0).nodeSize + 'They age well'.length + 1);
    e.view.dispatch(citeHere(e.state, 'armand2008', 'apa')!);
    expect(markdownOf(e).trim()).toBe('# Cells\n\nThey age well [@armand2008].\n\n## References\n\n<!-- references: apa -->');
    // Straight after it: the two stand together.
    e.view.dispatch(citeHere(e.state, 'b', 'apa')!);
    e.view.dispatch(citeHere(e.state, 'b', 'apa')!);
    expect(markdownOf(e)).toContain('well [@armand2008; @b].');
    // The list taken out stays out.
    e.state.doc.forEach((n, at) => { if (n.type.name === 'references') e.view.dispatch(e.state.tr.delete(at, at + n.nodeSize)); });
    e.commands.setTextSelection(3);
    e.view.dispatch(citeHere(e.state, 'c', 'apa')!);
    expect(markdownOf(e)).not.toContain('references:');
    e.destroy();
  });

  it('puts the list under a References heading that waits for one', () => {
    const e = make('Words\n\n## References');
    e.commands.setTextSelection(6);
    e.view.dispatch(citeHere(e.state, 'a', 'mla')!);
    expect(markdownOf(e).trim()).toBe('Words [@a]\n\n## References\n\n<!-- references: mla -->');
    e.destroy();
  });

  it('gives copies the words, with only web links', async () => {
    const book = new CiteBook();
    vi.stubGlobal('window', { mobius: { papers: {
      styles: async () => [{ id: 'apa', name: 'APA' }],
      show: async (cites: string[]) => ({ cites: cites.map(() => ({ runs: [{ text: '(Armand, 2008)' }], missing: ['b'] })), hanging: true, list: [{ id: 'a', runs: [{ text: 'Nature', italic: true }, { text: 'here', link: 'javascript:alert(1)' }, { text: 'there', link: 'https://doi.org/1' }] }] }),
    } } });
    try {
      const drawn = new Promise((r) => { book.listen(() => { if (book.list.length) r(null); }); });
      book.want(['@a; @b'], 'apa');
      await drawn;
      const e = make('So [@a; @b].\n\n<!-- references: apa -->', book);
      const html = JSON.stringify([e.schema.nodes.citation!.spec.toDOM!(e.schema.nodes.citation!.create({ source: '@a; @b' })), e.schema.nodes.references!.spec.toDOM!(e.state.doc.child(1))]);
      expect(html).toContain('"data-cite":"@a; @b"');
      expect(html).toContain('(Armand, 2008)');
      expect(html).toContain('[missing paper: b]');
      expect(html).toContain('["em","Nature"]');
      expect(html).toContain('"href":"https://doi.org/1"');
      expect(html).not.toContain('javascript:');
      expect(e.getText()).toContain('So (Armand, 2008)');
      e.destroy();
    } finally { vi.unstubAllGlobals(); }
  });
});

describe('a style not downloaded yet', () => {
  it('says so, and is asked for again when the internet is back', async () => {
    const book = new CiteBook();
    let there = false;
    let asked = 0;
    vi.stubGlobal('window', { mobius: { papers: {
      styles: async () => [{ id: 'apa', name: 'APA' }],
      show: async () => { asked += 1; return there ? { cites: [{ runs: [{ text: '(A, 2008)' }], missing: [] }], hanging: true, list: [{ id: 'a', runs: [{ text: 'A.' }] }] } : { ok: false, message: 'no style' }; },
    } } });
    try {
      book.want(['@a'], 'apa');
      expect(book.waiting).toBe(true);
      await vi.waitFor(() => expect(book.problem).toBe('no style'));
      expect(book.waiting).toBe(false);
      there = true;
      book.online();
      await vi.waitFor(() => expect(book.list).toHaveLength(1));
      expect(book.problem).toBeNull();
      book.online();
      expect(asked).toBe(2);
    } finally { vi.unstubAllGlobals(); }
  });
});

describe('finding a paper', () => {
  it('finds by any words, accents aside, and knows a DOI from a title', () => {
    const papers = [{ id: 'm', title: 'On cells', author: [{ family: 'Müller' }], issued: { 'date-parts': [[2004]] } }, { id: 'n', title: 'On packs' }];
    expect(papersMatching(papers, 'muller 2004').map((p) => p.id)).toEqual(['m']);
    expect(papersMatching(papers, '').length).toBe(2);
    expect(['10.1021/cr020731c', 'https://doi.org/10.1/x', 'doi: 10.1021/x'].map(namesOnePaper)).toEqual([true, true, true]);
    expect(namesOnePaper('lithium cells')).toBe(false);
  });
});
