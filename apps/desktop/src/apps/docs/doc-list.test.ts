import { describe, expect, it } from 'vitest';
import { getSchema } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { MarkdownManager } from '@tiptap/markdown';
import type { JSONContent } from '@tiptap/core';
import { ownMarked } from '../../common/library/note-files';
import { countingOf, DocListLook, DocOrderedList, listBlock } from './doc-list';

const extensions = [StarterKit.configure({ orderedList: false }), DocOrderedList, DocListLook];
getSchema(extensions);
const markdown = new MarkdownManager({ marked: ownMarked(), extensions });
const roundTrip = (md: string) => markdown.serialize(markdown.parse(md)).trim();
const lists = (n: JSONContent): JSONContent[] => [...(n.type === 'orderedList' ? [n] : []), ...(n.content ?? []).flatMap(lists)];

describe('a numbered list’s own counting from Word in Docs', () => {
  const page = 'Steps:\n\n<!-- list: A. (i) -->\n3. Gamma\n4. Delta\n   1. Inner\n\nAfter.';
  it('reads the comment as the list’s look and each level’s counting', () => {
    const doc = markdown.parse(page);
    const [top, inner] = lists(doc);
    expect(top?.attrs?.look).toBe('A. (i)');
    expect(top?.attrs?.start).toBe(3);
    expect(top?.attrs?.counting).toBe('upper-alpha');
    expect(inner?.attrs?.counting).toBe('lower-roman');
    expect(top?.attrs?.type ?? null).toBeNull();
  });
  it('writes it back above the list, with the page’s numbers', () => {
    const back = roundTrip(page);
    expect(back).toMatch(/^Steps:\n\n<!-- list: A\. \(i\) -->\n3\. Gamma\n4\. Delta\n {3}1\. Inner\n\nAfter\.$/);
  });
  it('leaves a plain list plain', () => {
    expect(roundTrip('1. a\n2. b')).toBe('1. a\n2. b');
  });
  it('knows where the list ends', () => {
    expect(listBlock('1. a\n   more\n\n2. b\n\nAfter.\n')).toBe('1. a\n   more\n\n2. b\n');
    expect(listBlock('1. a\n# Head\n')).toBe('1. a\n');
  });
  it('names each label’s counting', () => {
    expect([countingOf('a.'), countingOf('(I)'), countingOf('1)'), countingOf(undefined)]).toEqual(['lower-alpha', 'upper-roman', null, null]);
  });
});
