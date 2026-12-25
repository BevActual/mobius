import { describe, expect, it } from 'vitest';
import { KeptStates } from './editor-load';

describe('KeptStates', () => {
  it('gives a document back the state it was left in, only while its text is unchanged, and once', () => {
    const kept = new KeptStates<string>();
    kept.keep('a.md', 'state of a', '# A');
    expect(kept.take('a.md', '# A changed')).toBeNull();
    kept.keep('a.md', 'state of a', '# A');
    expect(kept.take('a.md', '# A')).toBe('state of a');
    expect(kept.take('a.md', '# A')).toBeNull();
  });
  it('keeps the last few documents, dropping the one left longest ago', () => {
    const kept = new KeptStates<number>(2);
    kept.keep('a', 1, 'a');
    kept.keep('b', 2, 'b');
    kept.keep('a', 3, 'a');
    kept.keep('c', 4, 'c');
    expect(kept.size).toBe(2);
    expect(kept.take('b', 'b')).toBeNull();
    expect(kept.take('a', 'a')).toBe(3);
  });
});

import { EditorState, TextSelection } from '@tiptap/pm/state';
import { Schema } from '@tiptap/pm/model';
import { history, undo, redo, undoDepth } from '@tiptap/pm/history';
import { keptOf, movedState, withArrived } from './editor-load';

/** A schema made afresh each time, as each new editor makes its own. */
const schemaOf = () => new Schema({
  nodes: { doc: { content: 'paragraph+' }, paragraph: { content: 'text*', toDOM: () => ['p', 0] }, text: {} },
  marks: { strong: { toDOM: () => ['strong', 0] } },
});
const typed = (s: EditorState, at: number, text: string, time: number) => s.apply(s.tr.insertText(text, at).setTime(time));
const textOf = (s: EditorState) => s.doc.textContent;

describe('movedState', () => {
  it('moves a document with its undo history onto a new editor with a schema of its own, so Ctrl+Z still works', () => {
    const one = schemaOf();
    let s = EditorState.create({ schema: one, plugins: [history()] });
    s = typed(s, 1, 'Rooms', 1_000);
    s = typed(s, 6, ', travel', 5_000);
    s = s.apply(s.tr.addMark(1, 6, one.marks.strong!.create()).setTime(9_000));
    expect(undoDepth(s)).toBe(3);

    // The app is left and comes back: a new editor, a new schema, new plugins.
    const two = schemaOf();
    const fresh = EditorState.create({ schema: two, plugins: [history()] });
    const moved = movedState(keptOf(s)!, fresh)!;
    expect(moved.schema).toBe(two);
    expect(textOf(moved)).toBe('Rooms, travel');
    expect(undoDepth(moved)).toBe(3);

    let now = moved;
    const run = (cmd: typeof undo) => { cmd(now, (tr) => { now = now.apply(tr); }); };
    run(undo);
    expect(now.doc.rangeHasMark(1, 6, two.marks.strong!)).toBe(false);
    run(undo);
    expect(textOf(now)).toBe('Rooms');
    run(redo);
    expect(textOf(now)).toBe('Rooms, travel');
    // Every node is of the new schema, so the new editor's view can hold it.
    now.doc.descendants((n) => { expect(n.type.schema).toBe(two); });
  });

  it('keeps nothing for a document with nothing to undo, and leaves the state it was taken from as it was', () => {
    const one = schemaOf();
    expect(keptOf(EditorState.create({ schema: one, plugins: [history()] }))).toBeNull();
    let s = EditorState.create({ schema: one, plugins: [history()] });
    s = typed(s, 1, 'Rooms', 1_000);
    const kept = keptOf(s)!;
    expect(JSON.parse(JSON.stringify(kept.doc))).toEqual(s.doc.toJSON());
    // The editor it came from still undoes with real steps.
    let now = s;
    undo(now, (tr) => { now = now.apply(tr); });
    expect(textOf(now)).toBe('');
  });

  it('keeps the selection where it was', () => {
    let s = EditorState.create({ schema: schemaOf(), plugins: [history()] });
    s = typed(s, 1, 'Three days in Lisbon', 1_000);
    s = s.apply(s.tr.setSelection(TextSelection.create(s.doc, 4, 8)));
    const moved = movedState(keptOf(s)!, EditorState.create({ schema: schemaOf(), plugins: [history()] }))!;
    expect([moved.selection.from, moved.selection.to]).toEqual([4, 8]);
  });

  it('gives nothing back for a document the new schema cannot hold', () => {
    let s = EditorState.create({ schema: schemaOf(), plugins: [history()] });
    s = s.apply(s.tr.addMark(0, 0, s.schema.marks.strong!.create()));
    s = typed(s, 1, 'Bold', 1_000);
    s = s.apply(s.tr.addMark(1, 5, s.schema.marks.strong!.create()));
    const plain = new Schema({ nodes: { doc: { content: 'paragraph+' }, paragraph: { content: 'text*' }, text: {} } });
    expect(movedState(keptOf(s)!, EditorState.create({ schema: plain, plugins: [history()] }))).toBeNull();
  });
});

describe('withChange', () => {
  it('brings in a change made elsewhere outside the history, so undo takes back only what was typed here', async () => {
    const { withChange } = await import('./editor-load');
    const schema = schemaOf();
    const para = (t: string) => schema.node('paragraph', null, t ? [schema.text(t)] : []);
    let s = EditorState.create({ doc: schema.node('doc', null, [para('Plant the tulips.')]), plugins: [history()] });
    s = typed(s, 18, ' Water the roses.', 1000);
    // Elsewhere: a paragraph added at the top.
    s = withChange(s, schema.node('doc', null, [para('Mulch the beds.'), para('Plant the tulips. Water the roses.')]));
    expect(s.doc.childCount).toBe(2);
    undo(s, (tr) => { s = s.apply(tr); });
    expect(s.doc.child(0).textContent).toBe('Mulch the beds.');
    expect(s.doc.child(1).textContent).toBe('Plant the tulips.');
  });
});

describe('withArrived', () => {
  const schema = new Schema({
    nodes: {
      doc: { content: 'block+' }, paragraph: { group: 'block', content: 'text*', toDOM: () => ['p', 0] },
      item: { content: 'paragraph+', toDOM: () => ['li', 0] }, list: { group: 'block', content: 'item+', toDOM: () => ['ul', 0] }, text: {},
    },
    marks: { strong: { toDOM: () => ['strong', 0] } },
  });
  const p = (t: string) => schema.node('paragraph', null, t ? [schema.text(t)] : []);
  const doc = (...ts: string[]) => schema.node('doc', null, ts.map(p));
  const at = (d: ReturnType<typeof doc>, caret: number) => EditorState.create({ doc: d, selection: TextSelection.create(d, caret), plugins: [history()] });
  const texts = (s: EditorState) => { const out: string[] = []; s.doc.forEach((b) => out.push(b.textContent)); return out; };
  /** The words before the caret, in its paragraph. */
  const before = (s: EditorState) => s.selection.$from.parent.textContent.slice(0, s.selection.$from.parentOffset);

  it('puts in only what changed: the caret stays in its words, and a space just typed stays', () => {
    const was = doc('One', 'Two is here', 'Three');
    // A space typed after “here”, which the page’s text leaves out.
    const here = at(doc('One', 'Two is here ', 'Three'), 5 + 1 + 12);
    expect(before(here)).toBe('Two is here ');
    const now = here.apply(withArrived(here, was, doc('One, longer', 'New', 'Two is here', 'Three')));
    expect(texts(now)).toEqual(['One, longer', 'New', 'Two is here ', 'Three']);
    expect(before(now)).toBe('Two is here ');
    expect(undoDepth(now)).toBe(0);
  });
  it('puts a change into the very paragraph being typed in', () => {
    const was = doc('Ship on Monday');
    const here = at(doc('Ship on Monday '), 16);
    const now = here.apply(withArrived(here, was, doc('Ship it on Monday')));
    expect(texts(now)).toEqual(['Ship it on Monday ']);
    expect(before(now)).toBe('Ship it on Monday ');
  });
  it('ends on the page as it is now, whatever changed', () => {
    let seed = 3;
    const rnd = (n: number) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n; };
    const any = () => schema.node('doc', null, Array.from({ length: 1 + rnd(5) }, () => (rnd(4) ? p(['a', 'b c', 'b d', '', 'e f g'][rnd(5)]!) : schema.node('list', null, [schema.node('item', null, [p('x' + rnd(3))]), schema.node('item', null, [p('y')])]))));
    for (let i = 0; i < 300; i++) {
      const [a, b] = [any(), any()];
      const s = EditorState.create({ doc: a });
      const now = s.apply(withArrived(s, a, b));
      expect(now.doc.toString()).toBe(b.toString());
      now.doc.check();
      // Whatever this editor has besides the page's text, it holds together.
      const other = EditorState.create({ doc: any() });
      other.apply(withArrived(other, a, b)).doc.check();
    }
  });
});
