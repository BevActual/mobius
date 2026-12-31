import { describe, expect, it } from 'vitest';
import type { AgentJob } from '@mobius/shared';
import { jobLine, jobStateWord, jobWaits } from './server-jobs';

const job = (over: Partial<AgentJob>): AgentJob => ({
  id: 'j1', ask: 'Tidy the plan', from: 'desk', at: 1, state: 'waiting', updated: 1, here: false, ...over,
} as AgentJob);

describe('server jobs', () => {
  it('waits on the person only when done or stopped on a question', () => {
    expect(jobWaits(job({ state: 'done' }))).toBe(true);
    expect(jobWaits(job({ state: 'needs-you' }))).toBe(true);
    for (const s of ['waiting', 'running', 'failed', 'kept', 'discarded', 'undone'] as const) expect(jobWaits(job({ state: s }))).toBe(false);
  });

  it('says what a job did in one line', () => {
    expect(jobLine(job({ state: 'done', result: '\n  Wrote the summary.\nMore' }))).toBe('Wrote the summary.');
    expect(jobLine(job({ state: 'done', changed: ['a.md', 'b.md'] }))).toBe('Changed 2 files');
    expect(jobLine(job({ state: 'done', changed: ['a.md'] }))).toBe('Changed 1 file');
    expect(jobLine(job({ state: 'needs-you' }))).toBe('Stopped to ask you something');
    expect(jobLine(job({ state: 'failed' }))).toBe('It could not finish');
    expect(jobLine(job({ state: 'running', from: 'laptop' }))).toBe('Sent from laptop');
  });

  it('names the app and a job sent from chat, never the Agent app', () => {
    expect(jobLine(job({ state: 'waiting', app: 'docs', from: 'chat' }))).toMatch(/^Sent from a thread · .+$/);
    expect(jobLine(job({ state: 'waiting', app: 'agent', from: 'chat' }))).toBe('Sent from a thread');
    expect(jobStateWord('undone')).toBe('Put back');
  });
});
