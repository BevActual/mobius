import { describe, expect, it } from 'vitest';
import { goBackPlan, projectTurns } from './code-checkpoints';

const turn = (start: string, when: number, files: string[]) => ({ conversation: `c-${start}`, title: 'Chat', start, when, ask: `ask ${start}`, files });

describe('checkpoints in a Code project', () => {
  const turns = projectTurns([
    turn('a', 100, ['code/app/src/a.ts', 'notes/x.md']),
    turn('b', 200, ['code/app/src/a.ts', 'code/app/src/b.ts']),
    turn('c', 300, ['code/other/z.ts']),
    turn('d', 400, ['code/app/src/c.ts', 'code/app/src/b.ts']),
  ], 'app');

  it('lists only the turns that changed the project, newest first, with paths inside it', () => {
    expect(turns.map((t) => [t.start, t.paths])).toEqual([['d', ['src/c.ts', 'src/b.ts']], ['b', ['src/a.ts', 'src/b.ts']], ['a', ['src/a.ts']]]);
  });

  it('goes back with each file as it was before the earliest turn from there that changed it', () => {
    expect(goBackPlan(turns, turns[1]!)).toEqual([
      { path: 'src/a.ts', conversation: 'c-b', start: 'b' },
      { path: 'src/b.ts', conversation: 'c-b', start: 'b' },
      { path: 'src/c.ts', conversation: 'c-d', start: 'd' },
    ]);
    expect(goBackPlan(turns, turns[2]!).find((p) => p.path === 'src/a.ts')?.start).toBe('a');
    expect(goBackPlan(turns, turns[0]!).map((p) => p.path)).toEqual(['src/b.ts', 'src/c.ts']);
  });
});
