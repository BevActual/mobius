import { describe, expect, it } from 'vitest';
import { getSchema, type AnyExtension, type JSONContent } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { TableKit } from '@tiptap/extension-table';
import { TaskItem, TaskList } from '@tiptap/extension-list';
import { MarkdownManager } from '@tiptap/markdown';
import { tidyMarkdown } from '../../apps/notes/note-insert';
import { DocListLook, DocOrderedList } from '../../apps/docs/doc-list';
import { ownMarked } from '../library/note-files';
import { KeptLink, keptMarkdown } from './note-kept';
import { PageOrderedList, PageTaskList } from './list-read';

const managerOf = (lists: AnyExtension[], numbers = false) => {
  const extensions = [StarterKit.configure({ link: false, ...(numbers ? {} : { orderedList: false }) }), KeptLink, TableKit, TaskItem.configure({ nested: true }), ...lists, ...keptMarkdown];
  getSchema(extensions);
  return new MarkdownManager({ marked: ownMarked(), extensions });
};
const notes = managerOf([PageTaskList, PageOrderedList]);
const docs = managerOf([PageTaskList, DocOrderedList, DocListLook]);
const mail = managerOf([PageOrderedList]);
/** TipTap's own reading, for what must stay as it was. */
const theirs = managerOf([TaskList], true);

const words = (node: JSONContent): string => (node.text ?? '') + (node.content ?? []).map(words).join('');
const letters = (text: string) => text.replace(/\s/g, '');
const paragraph = (text: string): JSONContent => ({ type: 'paragraph', content: [{ type: 'text', text }] });

const BEFORE = ['A line', '- [ ] Buy seed', '- [x] Buy seed\n- [ ] Dig', '- [ ] a\n  - [ ] b', '- [ ] a\n\n  more', '- item', '- a\n  - b', '1. item', '10. item', '1. a\n   1. b', '- [ ] a\n  1. b', '> quote', '> - [ ] a', '# Head', '| a | b |\n| --- | --- |\n| c | d |'];
const STARTS = ['', ' ', '  ', '   ', '    ', '\t', '\u00a0', '\u00a0\u00a0\u00a0'];

for (const [app, manager] of [['Notes', notes], ['Docs', docs], ['Mail', mail]] as const) {
  describe(`a page opened and saved again and again in ${app}`, () => {
    for (const before of app === 'Mail' ? BEFORE.filter((b) => !/\[.\]|\|/.test(b)) : BEFORE) {
      it(`keeps every letter after ${JSON.stringify(before)}`, () => {
        for (const start of STARTS) for (const text of ['R-1. Made-up', '😀 Made-up']) {
          const page = { type: 'doc', content: [...manager.parse(before).content!, paragraph(start + text)] };
          let file = tidyMarkdown(manager.serialize(page));
          const was = letters(words(page));
          for (let time = 1; time <= 6; time++) {
            const read = manager.parse(file);
            expect(letters(words(read)), `${JSON.stringify(start + text)}, time ${time}`).toBe(was);
            const next = tidyMarkdown(manager.serialize(read));
            // The second time on, the file itself is the same to the letter.
            if (time > 2) expect(next).toBe(file);
            file = next;
          }
        }
      });
      it(`keeps a paragraph with one space before it, exactly, after ${JSON.stringify(before)}`, () => {
        const page = { type: 'doc', content: [...manager.parse(before).content!, paragraph(' R-1.')] };
        expect(manager.parse(tidyMarkdown(manager.serialize(page))).content!.at(-1)).toEqual(paragraph(' R-1.'));
      });
    }
  });
}

describe('typed on in between, as it happened', () => {
  it('keeps what was typed each time the note was opened', () => {
    let file = '# Garden\n\n- [ ] Buy seed\n';
    for (const n of [1, 2, 3, 4]) file = tidyMarkdown(notes.serialize({ type: 'doc', content: [...notes.parse(file).content!, paragraph(` R-${n}.`)] }));
    expect(file).toBe('# Garden\n\n- [ ] Buy seed\n\n R-1.\n\n R-2.\n\n R-3.\n\n R-4.\n');
  });
});

describe('a checklist from another app', () => {
  const read = (md: string) => tidyMarkdown(notes.serialize(notes.parse(md)));
  it('indented with tabs keeps its items', () => {
    expect(read('- [ ] a\n\t- [x] b\n\t\t- [ ] c\n- [ ] d\n')).toBe('- [ ] a\n  - [x] b\n    - [ ] c\n- [ ] d\n');
  });
  it('indented by one space keeps its items', () => {
    expect(read('- [ ] a\n - [ ] b\n')).toBe('- [ ] a\n- [ ] b\n');
  });
  it('with a line straight under an item, one space in, keeps the line', () => {
    expect(letters(read('- [ ] Buy seed\n R-1.\n'))).toBe('-[]BuyseedR-1.');
  });
});

describe('lists that were read right before', () => {
  it.each([
    '- [ ] a\n- [x] b\n- [X] c', '* [ ] a\n+ [ ] b', '- [ ] a\n\n- [ ] b', '- [ ] a\n  - [ ] b\n    - [x] c\n  - [ ] d\n- [ ] e', '- [ ] a\n    - [ ] b',
    '- [ ] a\n\n  more\n\n  and more\n- [ ] b', '- [ ] a\n  - plain\n  - other\n- [ ] b', '- [ ] a\n  1. one\n  2. two\n\nAfter', '- [ ] a\nstraight under', '- [ ] a\n\n  ```\n  code\n    in\n  ```\n\nAfter',
    '\n\n- [ ] a\n\n\nAfter', 'Before\n- [ ] a\n- plain\n- [ ] b', '> - [ ] a\n>   - [ ] b', '- plain\n  - [ ] a\n  - [ ] b\n- plain', '- [ ] **a** [b](c.md)\n- [ ]  two spaces',
    '1. a\n2. b\n\n   more\n3. c\n\nAfter', '1. a\n   - b\n     - c\n2. d', '1. a\n\n2. b', '1) a\n2) b', '3. a\n   1. b\n      1. c\n4. d', '1. a\nstraight under\n2. b', '1. a\n   ```\n   code\n   ```\n2. b', 'It was (216) 555-1234', 'a. one\nb. two', '1. a\n\n# Head',
  ])('stay so: %j', (md) => { expect(notes.parse(md)).toEqual(theirs.parse(md)); });
});
