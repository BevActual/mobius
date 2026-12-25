import { describe, expect, it } from 'vitest';
import { getSchema } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { MarkdownManager } from '@tiptap/markdown';
import { ownMarked } from '../library/note-files';
import { KeptLink, keptMarkdown } from './note-kept';
import { Highlight } from './note-highlight';

const extensions = [StarterKit.configure({ link: false }), KeptLink.configure({ openOnClick: false, autolink: true }), Highlight, ...keptMarkdown];
getSchema(extensions);
const markdown = new MarkdownManager({ marked: ownMarked(), extensions });
const roundTrip = (md: string) => markdown.serialize(markdown.parse(md)).trim();
const marksOf = (md: string) => (markdown.parse(md).content?.[0]?.content ?? []).map((n) => `${n.text}:${(n.marks ?? []).map((m) => m.type).join('+')}`);

describe('highlight and underline in a note', () => {
  it('reads ==words== as highlighted and writes them back the same', () => {
    expect(marksOf('Pack ==the passports== first.')).toEqual(['Pack :', 'the passports:highlight', ' first.:']);
    expect(roundTrip('Pack ==the passports== first.')).toBe('Pack ==the passports== first.');
  });
  it('reads ++words++ as underlined and writes them back the same', () => {
    expect(marksOf('Call ++before noon++.')).toEqual(['Call :', 'before noon:underline', '.:']);
    expect(roundTrip('Call ++before noon++.')).toBe('Call ++before noon++.');
  });
  it('leaves a lone == or one with spaces inside as words', () => {
    expect(roundTrip('a == b and == c')).toBe('a == b and == c');
  });
});
