import { describe, expect, it } from 'vitest';
import type { Message } from '@mobius/shared';
import { nextProgress, progressFrom, progressText, STARTING } from './task-progress';

describe('task progress', () => {
  it('follows the events of a background run: steps, plan, waiting on you, and the end', () => {
    let p = nextProgress(STARTING, { kind: 'tool_call', call_id: '1', name: 'mail.list', arguments: {} });
    expect(p.calls).toBe(1);
    expect(p.app).toBe('mail');
    p = nextProgress(p, { kind: 'todo', items: [{ text: 'a', status: 'done' }, { text: 'b', status: 'in_progress' }, { text: 'c', status: 'pending' }] as never });
    expect(progressText(p)).toMatch(/ · step 2 of 3$/);
    p = nextProgress(p, { kind: 'needs_approval', request_id: 1, call_id: '2', tool: 'mail.send', arguments: {}, once_only: false });
    expect(p.needsYou).toBe(true);
    expect(progressText(p)).toBe('Waiting for you to allow it');
    p = nextProgress(p, { kind: 'tool_result', call_id: '2', name: 'mail.send', is_error: false });
    expect(p.needsYou).toBe(false);
    expect(nextProgress(p, { kind: 'message', text: 'x' }).label).toBe('Writing');
    expect(nextProgress(p, { kind: 'done' }).label).toBe('Done');
    expect(nextProgress(p, { kind: 'cancelled' }).label).toBe('Stopped');
  });

  it('keeps the same progress for events that change nothing shown', () => {
    expect(nextProgress(STARTING, { kind: 'context', used: 1, limit: 2 })).toBe(STARTING);
    expect(nextProgress(STARTING, { kind: 'tool_result', call_id: '1', name: 'x', is_error: false })).toBe(STARTING);
  });

  it('stays paused, whatever was in hand still comes in, until it goes on', () => {
    const items = [{ text: 'a', status: 'done' }, { text: 'b', status: 'in_progress' }];
    let p = nextProgress(nextProgress(STARTING, { kind: 'todo', items }), { kind: 'paused', step: 2, of: 2 });
    p = nextProgress(p, { kind: 'tool_call', call_id: '1', name: 'mail.list', arguments: {} });
    p = nextProgress(p, { kind: 'tool_result', call_id: '1', name: 'mail.list', is_error: false });
    expect([progressText(p), p.paused, p.calls]).toEqual(['Paused', { step: 2, of: 2 }, 1]);
    p = nextProgress(p, { kind: 'resumed' });
    expect([p.label, p.paused, p.plan]).toEqual(['Working', undefined, items]);
  });

  it('finds the plan of a run that began before it was watched, and not the one before it', () => {
    const call = (name: string, args: object) => ({ role: 'assistant', text: '', tool_calls: [{ id: name, name, arguments: args }] });
    const old = { items: [{ text: 'old', status: 'done' }] }, now = { items: [{ text: 'read', status: 'done' }, { text: 'write', status: 'pending' }] };
    const messages = (...m: object[]) => m as Message[];
    expect(progressFrom(messages({ role: 'user', text: 'one' }, call('todo.write', old), { role: 'user', text: 'two' }, call('todo.write', now), call('mail.list', {})))).toMatchObject({ plan: now.items, step: { done: 1, total: 2 }, calls: 2, app: 'mail' });
    expect(progressFrom(messages({ role: 'user', text: 'one' }, call('todo.write', old), { role: 'user', text: 'two' }))).toBeNull();
  });
});
