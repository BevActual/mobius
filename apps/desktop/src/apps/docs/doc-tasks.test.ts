import { describe, expect, it } from 'vitest';
import { getSchema } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { TaskItem, TaskList } from '@tiptap/extension-list';
import { EditorState, NodeSelection, TextSelection } from '@tiptap/pm/state';
import { linesAt, linesChosen, onChecklist, pointedAt, toDoIn, toDoInAll } from './doc-tasks';
import { tasksLabel } from '../../common/time/make-tasks';

const schema = getSchema([StarterKit, TaskList, TaskItem.configure({ nested: true })]);
const text = (t: string) => ({ type: 'paragraph', content: [{ type: 'text', text: t }] });
const item = (t: string, checked = false, ...under: object[]) => ({ type: 'taskItem', attrs: { checked }, content: [text(t), ...under] });
const page = EditorState.create({ doc: schema.nodeFromJSON({ type: 'doc', content: [
  text('Before we go.'),
  { type: 'taskList', content: [item('Call Ruth by January 7'), item('Book the room', true), item('Pack', false, { type: 'taskList', content: [item('Tent')] })] },
  text('Later.'),
  { type: 'taskList', content: [item('Send thanks')] },
] }) });
const now = new Date(2027, 0, 1, 12);
const at = (word: string): number => { let p = -1; page.doc.descendants((n, pos) => { if (n.isText && n.text!.startsWith(word)) p = pos; }); return p; };
const chosen = (from: string, to: string) => page.apply(page.tr.setSelection(TextSelection.create(page.doc, at(from), at(to) + 2)));

describe('a document’s lines as tasks', () => {
  it('takes the whole checklist that was pointed at, with its days and without what is done', () => {
    expect(toDoIn(page, at('Tent') + 1, now)).toEqual([{ text: 'Call Ruth', due: '2027-01-07' }, { text: 'Pack', due: null }, { text: 'Tent', due: null }]);
    expect(toDoIn(page, at('Later'), now)).toEqual([]);
    expect(toDoIn(page, undefined, now)).toEqual([]);
    expect(linesAt(page, at('Send'))).toBe('Send thanks');
  });
  it('takes the checklist that was right-clicked, whatever is chosen elsewhere', () => {
    const tasks = (s: EditorState, pos: number) => toDoIn(pointedAt(s, pos), pos, now).map((t) => t.text);
    expect(tasks(page.apply(page.tr.setSelection(NodeSelection.create(page.doc, 0))), at('Send'))).toEqual(['Send thanks']);
    expect(tasks(chosen('Before', 'Before'), at('Send'))).toEqual(['Send thanks']);
    expect(tasks(chosen('Call', 'Book'), at('Call') + 2)).toEqual(['Call Ruth']);
    // Away from any checklist, what is chosen is still meant.
    expect(tasks(chosen('Call', 'Book'), at('Later'))).toEqual(['Call Ruth']);
  });
  it('takes the lines chosen, also outside a checklist, and offers them by themselves only on one', () => {
    expect(toDoIn(chosen('Call', 'Book'), undefined, now)).toEqual([{ text: 'Call Ruth', due: '2027-01-07' }]);
    expect(toDoIn(chosen('Later', 'Send'), undefined, now).map((t) => t.text)).toEqual(['Later.', 'Send thanks']);
    expect([onChecklist(chosen('Call', 'Book')), onChecklist(chosen('Later', 'Later')), onChecklist(page)]).toEqual([true, false, false]);
    expect([linesChosen(chosen('Call', 'Book')), linesChosen(chosen('Later', 'Later')), linesChosen(page)]).toEqual([2, 1, 0]);
  });
  it('takes every checklist of the document at once', () => {
    expect(toDoInAll(page, now).map((t) => t.text)).toEqual(['Call Ruth', 'Pack', 'Tent', 'Send thanks']);
    expect([tasksLabel(1), tasksLabel(4)]).toEqual(['Make a task', 'Make 4 tasks']);
  });
});
