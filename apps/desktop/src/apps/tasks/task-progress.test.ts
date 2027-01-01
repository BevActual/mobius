import { describe, expect, it } from 'vitest';
import { nextProgress, progressText, STARTING } from './task-progress';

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
});
