import { describe, expect, it } from 'vitest';
import type { Item } from '../mobius/conversation';
import { askOf } from './live-ask';
import { asksFirst, choiceParts, livePlan } from './live-plan';

const asks = { mode: 'propose' as const, everything: false };
const user = (text: string, steered = false): Item => ({ kind: 'user', id: text, text, ...(steered ? { steered } : {}) });
const tool = (name: string, args: unknown, status: 'running' | 'done' | 'failed' = 'running'): Item => ({ kind: 'tool', id: `${name}${status}`, callId: 'c', name, args, status });
const plan = (...steps: [string, 'done' | 'in_progress' | 'pending'][]): Item => ({ kind: 'plan', id: 'p', items: steps.map(([text, status]) => ({ text, status })) });
const job = plan(['Read the quote', 'done'], ['Fill in the delivery', 'in_progress'], ['Send the form to Priya', 'pending']);

describe('the job in the open Live bar', () => {
  it('is the plan’s steps, with the thing in hand on the one it is on', () => {
    const shown = livePlan([user('Add Veltro as a supplier'), tool('todo.write', {}, 'done'), job, tool('files.read', { path: 'docs/Veltro quote.md' })], true, asks);
    expect(shown?.view).toMatchObject({ asked: 'Add Veltro as a supplier', before: 0, after: 0 });
    expect(shown?.view.steps).toEqual([
      { text: 'Read the quote', state: 'done' },
      { text: 'Fill in the delivery', state: 'now', using: { app: 'docs', name: 'Veltro quote', opens: true } },
      { text: 'Send the form to Priya', state: 'next', asks: true },
    ]);
    expect(shown?.using).toMatchObject({ app: 'docs', path: 'Veltro quote.md' });
  });

  it('names a website and a program, which it can’t open, and nothing used before the step began', () => {
    const using = (...after: Item[]) => livePlan([user('a'), job, ...after], true, asks)?.view.steps[1]?.using;
    expect(using(tool('browser.open', { url: 'https://www.example.com/new' }))).toEqual({ app: 'browser', name: 'example.com', opens: false });
    expect(using(tool('computer.type', { app: 'notepad.exe', text: 'x' }))).toEqual({ app: null, name: 'Notepad', opens: false });
    expect(using(tool('files.read', { path: 'notes/a.md' }, 'done'), tool('todo.write', {}, 'done'))).toBeUndefined();
  });

  it('keeps the plan when you say more while it works, and drops the plan of the turn before', () => {
    expect(livePlan([user('first'), job, user('and Sam', true)], true, asks)?.view).toMatchObject({ asked: 'first', steps: [{}, {}, {}] });
    expect(livePlan([user('first'), job, user('second')], true, asks)).toBeNull();
    expect(livePlan([user('first'), job], false, asks)).toBeNull();
  });

  it('shows a long job around the step it is on', () => {
    const long = plan(...Array.from({ length: 12 }, (_, i): [string, 'done' | 'in_progress' | 'pending'] => [`Step ${i + 1}`, i < 6 ? 'done' : i === 6 ? 'in_progress' : 'pending']));
    const view = livePlan([user('a'), long], true, asks)!.view;
    expect([view.before, view.steps.map((s) => s.text.slice(5)).join(' '), view.after]).toEqual([4, '5 6 7 8 9 10', 2]);
  });

  it('says a step asks first only where it is certain', () => {
    expect(asksFirst('Invite Priya and Sam', asks)).toBe(true);
    expect(asksFirst('Find who to send it to', asks)).toBe(false);
    expect(asksFirst('Send the email', { mode: 'smart', everything: false })).toBe(false);
    expect(asksFirst('Send the email', { mode: 'manual', everything: true })).toBe(false);
  });
});

describe('a question’s choices on the Live bar', () => {
  const question = (choices: string[], callId = 'q1') => [{ kind: 'question', id: 'q', callId, question: 'Which time suits you?', choices, status: 'open' }] as Item[];

  it('answer it in Mobius’s own words', () => {
    const said: unknown[] = [];
    const ask = askOf(question(['Tuesday, 10 AM: all three of you are free', 'Wednesday, 9 AM']), () => null, (...a) => said.push(a));
    expect(ask?.view.choices).toHaveLength(2);
    ask?.choose?.(1);
    ask?.choose?.(5);
    expect(said).toEqual([['q1', 'Wednesday, 9 AM']]);
    expect(ask?.view.id).not.toBe(askOf(question(['a', 'b'], 'q2'), () => null, () => null)?.view.id);
  });

  it('leave signing in, and a question with none, to the conversation', () => {
    expect(askOf(question(["I'm in", 'Skip it']), () => null, () => null)?.view.choices).toBeUndefined();
    expect(askOf(question([]), () => null, () => null)?.view.choices).toBeUndefined();
  });

  it('show what comes after the colon as a line of its own, and never cut a time', () => {
    expect(choiceParts('Tuesday, 10 AM: all three of you are free')).toEqual({ name: 'Tuesday, 10 AM', note: 'All three of you are free' });
    expect(choiceParts('Tuesday at 10:30')).toEqual({ name: 'Tuesday at 10:30' });
    expect(choiceParts('A well-known one')).toEqual({ name: 'A well-known one' });
  });
});
