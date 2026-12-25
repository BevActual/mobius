import { describe, expect, it } from 'vitest';
import { codeTaskOf, codeTaskPrompt, codeTaskStep, codeTaskText, fixCiPrompt, type CodeTask } from './code-task';

const task: CodeTask = { project: 'Kestrel task fix-login', base: 'Kestrel', branch: 'mobius/fix-login', title: 'Fix the login bug' };

describe('code tasks', () => {
  it('asks Mobius to work only in the worktree, and not to commit', () => {
    const p = codeTaskPrompt('Fix the login bug', task);
    expect(p).toContain('code/Kestrel task fix-login/');
    expect(p).toContain('mobius/fix-login');
    expect(p).toContain('Do not commit, push or open a pull request');
  });

  it('walks Commit, then Open a PR, then the checks', () => {
    expect(codeTaskStep(task, 3)).toBe('commit');
    expect(codeTaskText(task, 3)).toBe('3 changes on mobius/fix-login, to commit');
    const committed = { ...task, commit: 'abc123' };
    expect(codeTaskStep(committed, 0)).toBe('pr');
    expect(codeTaskText(committed, 0)).toBe('Committed on mobius/fix-login');
    // Changes not kept yet (a fix) go back to Commit, even with a commit made before.
    expect(codeTaskStep(committed, 1)).toBe('commit');
    const open = { ...committed, pr: { number: 12, url: 'https://github.com/o/r/pull/12' } };
    expect(codeTaskStep(open, 0)).toBe('checks');
    expect(codeTaskText(open, 0)).toBe('Pull request #12');
    expect(codeTaskText(open, 0, [{ name: 'test', state: 'fail', link: '' }, { name: 'lint', state: 'pass', link: '' }])).toBe('Pull request #12 · 1 check failed');
    expect(codeTaskText(open, 0, [{ name: 'test', state: 'pending', link: '' }])).toBe('Pull request #12 · checks running');
    expect(codeTaskText(open, 0, [{ name: 'test', state: 'pass', link: '' }])).toBe('Pull request #12 · checks pass');
  });

  it('names the failing checks when asked to fix CI, and reads its row\'s item', () => {
    const p = fixCiPrompt({ ...task, pr: { number: 12, url: 'https://github.com/o/r/pull/12' } }, [{ name: 'test (ubuntu)', state: 'fail', link: 'https://github.com/o/r/actions/runs/1' }]);
    expect(p).toContain('- test (ubuntu) (https://github.com/o/r/actions/runs/1)');
    expect(p).toContain('code/Kestrel task fix-login/');
    expect(codeTaskOf('code-task:Kestrel task fix-login')).toBe('Kestrel task fix-login');
    expect(codeTaskOf('ability:x')).toBeNull();
  });
});
