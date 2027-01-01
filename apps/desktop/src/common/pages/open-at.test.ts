import { expect, it } from 'vitest';
import { getSchema } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { Image } from '@tiptap/extension-image';
import { EditorState, NodeSelection, TextSelection } from '@tiptap/pm/state';
import { cursorNear, openedAt } from './open-at';

const schema = getSchema([StarterKit, Image]);
const text = (t: string) => ({ type: 'paragraph', content: [{ type: 'text', text: t }] });
const page = (...content: object[]) => schema.nodeFromJSON({ type: 'doc', content });
const picture = { type: 'image', attrs: { src: 'a.png' } };

it('a page opens with the words chosen that were when it was left, and never with a picture chosen', () => {
  const doc = page(text('Before.'), picture, text('After.'));
  const left = EditorState.create({ doc, selection: NodeSelection.create(doc, 9) });
  const now = left.apply(openedAt(left, left.selection.from, left.selection.to)).selection;
  expect(now).toBeInstanceOf(TextSelection);
  expect(now.empty).toBe(true);
  expect(now.$from.parent.textContent).toBe('After.');
  const words = left.apply(openedAt(left, 2, 5)).selection;
  expect([words.from, words.to]).toEqual([2, 5]);
  // A picture first or last in the page is passed over, and a place past the end is the end.
  expect(cursorNear(page(picture, text('After.')), 0).$from.parent.textContent).toBe('After.');
  expect(cursorNear(page(text('Before.'), picture), 99).$from.parent.textContent).toBe('Before.');
  expect(cursorNear(doc, 3).from).toBe(3);
});
