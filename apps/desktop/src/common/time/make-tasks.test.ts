import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { TaskItem } from '@mobius/shared';
import { makeTasks, setTaskPlace } from './make-tasks';

let tasks: TaskItem[];
let room: number;
const add = vi.fn(async (list: string, text: string, due: string | null, _more?: unknown) => {
  if (tasks.length >= room) return { ok: false as const, message: 'that list is full' };
  tasks.push({ line: tasks.length, text, due, done: false });
  return { list, tasks, version: '' };
});
const remove = vi.fn(async (list: string, line: number) => { tasks = tasks.filter((t) => t.line !== line); return { list, tasks, version: '' }; });
beforeEach(() => {
  add.mockClear();
  room = 99;
  tasks = [{ line: 0, text: 'Milk', due: null, done: false }];
  vi.stubGlobal('window', { mobius: { tasks: { add, remove, read: async (list: string) => ({ list, tasks, version: '' }) } } });
  vi.useFakeTimers({ now: new Date(2026, 11, 24, 15) });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

const note = { kind: 'note', id: 'Work/a.md', title: 'A' } as const;

it('adds each with its day and where it came from, and one Undo takes out only those', async () => {
  const board = { kind: 'board', id: 'b.board#sticky3', title: 'B' } as const;
  const made = await makeTasks([{ text: 'Milk', due: null }, { text: 'Call Ruth', due: '2026-12-29', time: '15:00', from: board }], { from: note });
  expect(add.mock.calls).toEqual([['Inbox', 'Milk', null, { from: note }], ['Inbox', 'Call Ruth', '2026-12-29', { time: '15:00', from: board }]]);
  expect([made.words, made.problem]).toEqual(['2 tasks added to Inbox', null]);
  expect(await made.undo()).toBe(true);
  expect(tasks.map((t) => t.line)).toEqual([0]);
});
it('says the day of one task', async () => {
  expect((await makeTasks([{ text: 'A', due: '2026-12-25' }], { list: 'Home' })).words).toBe('Added to Home, due tomorrow');
  expect((await makeTasks([{ text: 'B', due: null }])).words).toBe('Added to Inbox');
});
it('says when only some went in, and undoes those', async () => {
  room = 2;
  const made = await makeTasks([{ text: 'A', due: null }, { text: 'B', due: null }]);
  expect([made.words, made.problem]).toEqual(['1 of 2 tasks added to Inbox', 'Not added: that list is full']);
  await made.undo();
  expect(tasks.map((t) => t.text)).toEqual(['Milk']);
  room = 0;
  expect((await makeTasks([{ text: 'A', due: null }])).words).toBe('Not added: that list is full');
});
it('plans for the view it was pasted in only what has no other day', async () => {
  await makeTasks([{ text: 'A', due: null }, { text: 'B', due: '2026-12-29' }], { when: '2026-12-24' });
  expect(add.mock.calls.map((c) => c[3])).toEqual([{ when: '2026-12-24' }, {}]);
});
it('goes to the list of the space that holds what they are made from, unless a list is given', async () => {
  setTaskPlace((from) => (from.id === note.id ? 'Kestrel' : null));
  expect((await makeTasks([{ text: 'A', due: null }], { from: note })).words).toBe('Added to Kestrel');
  expect((await makeTasks([{ text: 'B', due: null, from: note }, { text: 'C', due: null, from: note }])).words).toBe('2 tasks added to Kestrel');
  expect((await makeTasks([{ text: 'D', due: null }], { from: { ...note, id: 'Other.md' } })).list).toBe('Inbox');
  expect((await makeTasks([{ text: 'E', due: null }], { list: 'Home', from: note })).list).toBe('Home');
  setTaskPlace(() => null);
});
