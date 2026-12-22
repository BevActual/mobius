import { describe, expect, it } from 'vitest';
import { withSteps } from '@mobius/shared';
import { askTurn } from './ask-steps';
import type { Item } from './conversation';

const user = (text: string): Item => ({ kind: 'user', id: 'u', text });
const tool = (id: string, name: string, status: 'running' | 'done' | 'failed'): Item => ({ kind: 'tool', id, callId: id, name, status });
const said = (text: string): Item => ({ kind: 'assistant', id: 'a', text, streaming: false });

describe('what the Ask box shows', () => {
  it('is nothing before anything is asked', () => { expect(askTurn([], false)).toBeNull(); });
  it('only the last thing asked, with a step for each run of the same tool', () => {
    const turn = askTurn([user('First'), said('Old'), user('Make it shorter\nand add the cost'), tool('1', 'web.search', 'done'), tool('2', 'web.search', 'done'), tool('3', 'files.edit', 'running')], true)!;
    expect(turn.asked).toBe('Make it shorter');
    expect(turn.answer).toBe('');
    expect(turn.steps.map((s) => s.state)).toEqual(['done', 'now']);
    expect(turn.changed).toBe(false);
  });
  it('is headed by the words asked, not the steps sent with them', () => {
    expect(askTurn([user(withSteps('Make it shorter', 'Cut it to half.'))], true)!.asked).toBe('Make it shorter');
  });
  it('knows when the work itself was changed, and when it was only read', () => {
    expect(askTurn([user('x'), tool('1', 'files.edit', 'done'), said('Done.')], false)!.changed).toBe(true);
    expect(askTurn([user('x'), tool('1', 'files.read', 'done'), said('Two things.')], false)!).toMatchObject({ changed: false, answer: 'Two things.' });
    expect(askTurn([user('x'), tool('1', 'files.edit', 'failed')], false)!.changed).toBe(false);
  });
});
