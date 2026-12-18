import { useCallback, useState } from 'react';
import type { CodeCheck } from '@mobius/shared';

/**
 * Code tasks: a task started from the launcher while a Code project is open runs in a git worktree of its own (a
 * branch `mobius/<words>` in a folder beside the project, listed in Code as a project), so Mobius never works over
 * what the person has open. When it is done, its Inbox row walks through the review Raycast Agents and others offer:
 * Commit (keeping what it changed), Open a PR, and Fix CI when the pull request's checks fail; Remove takes the
 * worktree away once it is finished with (its commits stay on the branch).
 */

export interface CodeTask {
  /** The worktree's project in Code, "Kestrel task fix-login". */
  project: string;
  /** The project it was made from. */
  base: string;
  branch: string;
  /** What was asked, its first line: the commit message and the pull request's title. */
  title: string;
  commit?: string;
  pr?: { number: number | null; url: string };
  /** How many times Fix CI was asked. */
  fixes?: number;
}

/** The Inbox row's item for a code task's runs (background.ts `item`): its worktree's project. */
export const CODE_TASK_ITEM = 'code-task:';
export const codeTaskOf = (item: string | undefined): string | null => (item?.startsWith(CODE_TASK_ITEM) ? item.slice(CODE_TASK_ITEM.length) : null);

const KEY = 'mobius.codeTasks';

export function readCodeTasks(): Record<string, CodeTask> {
  try {
    const v = JSON.parse(window.localStorage.getItem(KEY) ?? '{}') as unknown;
    if (!v || typeof v !== 'object') return {};
    return Object.fromEntries(Object.entries(v as Record<string, CodeTask>).filter(([, t]) => t && typeof t.project === 'string' && typeof t.base === 'string' && typeof t.branch === 'string' && typeof t.title === 'string'));
  } catch { return {}; }
}

function writeCodeTasks(tasks: Record<string, CodeTask>): void {
  try { window.localStorage.setItem(KEY, JSON.stringify(tasks)); } catch { /* Kept while Mobius is open. */ }
}

/** What Mobius is asked to do in the worktree. */
export function codeTaskPrompt(ask: string, task: Pick<CodeTask, 'project' | 'base' | 'branch'>): string {
  return [
    ask.trim(),
    '',
    `Work only in the Code project “${task.project}” (files under code/${task.project}/). It is a git worktree of “${task.base}” on its own branch, ${task.branch}, made for this task, so nothing the person has open is touched.`,
    'Make the change, and run the project\'s tests if it has any. Do not commit, push or open a pull request: the person reviews what you changed and does that from the Inbox.',
    'End with a short summary of what you changed and why, fit for a pull request\'s description.',
  ].join('\n');
}

/** What Mobius is asked when the pull request's checks failed. */
export function fixCiPrompt(task: Pick<CodeTask, 'project' | 'branch' | 'pr'>, failing: readonly CodeCheck[]): string {
  const list = failing.map((c) => `- ${c.name}${c.link ? ` (${c.link})` : ''}`).join('\n');
  return [
    `The checks on ${task.pr?.url ? `the pull request ${task.pr.url}` : 'the pull request'} for branch ${task.branch} failed:`,
    list,
    '',
    `Find out why and fix it, working only in the Code project “${task.project}” (files under code/${task.project}/). Run the same commands the failing checks run where you can. Do not commit or push: the person reviews the fix and pushes it from the Inbox.`,
  ].join('\n');
}

/** The next step of a code task's review. */
export type CodeTaskStep = 'commit' | 'pr' | 'checks';
export function codeTaskStep(task: CodeTask, unkept: number): CodeTaskStep {
  if (unkept > 0 || !task.commit) return 'commit';
  return task.pr ? 'checks' : 'pr';
}

/** "Committed on mobius/fix-login", "Pull request #12": where the review stands, for the Inbox row. */
export function codeTaskText(task: CodeTask, unkept: number, checks?: readonly CodeCheck[]): string {
  const step = codeTaskStep(task, unkept);
  if (step === 'commit') return unkept > 0 ? `${unkept === 1 ? '1 change' : `${unkept} changes`} on ${task.branch}, to commit` : `Nothing changed on ${task.branch}`;
  if (step === 'pr') return `Committed on ${task.branch}`;
  const pr = task.pr?.number ? `Pull request #${task.pr.number}` : 'Pull request';
  if (!checks) return pr;
  if (checks.length === 0) return `${pr} · no checks`;
  const failed = checks.filter((c) => c.state === 'fail').length;
  const pending = checks.filter((c) => c.state === 'pending').length;
  return failed ? `${pr} · ${failed === 1 ? '1 check' : `${failed} checks`} failed` : pending ? `${pr} · checks running` : `${pr} · checks pass`;
}

/** The code tasks, kept on this computer. */
export function useCodeTasks() {
  const [tasks, setTasks] = useState<Record<string, CodeTask>>(readCodeTasks);
  const put = useCallback((task: CodeTask) => { const next = { ...readCodeTasks(), [task.project]: task }; writeCodeTasks(next); setTasks(next); }, []);
  const forget = useCallback((project: string) => { const next = { ...readCodeTasks() }; delete next[project]; writeCodeTasks(next); setTasks(next); }, []);
  return { tasks, put, forget };
}
