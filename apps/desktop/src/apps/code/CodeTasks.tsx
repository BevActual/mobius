import { useEffect, useRef, useState, type ReactNode } from 'react';

/** One of the project's background tasks, as Code lists it: each runs in its own worktree, side by side with the rest. */
export interface CodeTaskRow {
  /** The worktree's project. */
  project: string;
  title: string;
  branch: string;
  state: 'working' | 'needs-you' | 'done' | 'failed';
  /** What it is doing, or where its review stands ("2 changes on mobius/fix-login, to commit"). */
  detail: string;
  /** Its review's buttons, once it is done: Commit, Open a PR, Fix CI, Remove. */
  acts?: ReactNode;
  /** Shows its conversation. */
  onChat?: () => void;
}

export interface CodeTasksProps {
  rows: readonly CodeTaskRow[];
  /** Starts a task in a new worktree of the open project; refused (with a reason) when the project is not a repository. */
  start: (text: string) => void;
  /** Why a task cannot start here, when it cannot. */
  why?: string;
  /** Opens a task's worktree as the project. */
  open: (project: string) => void;
}

const STATE_WORDS: Record<CodeTaskRow['state'], string> = { working: 'Working', 'needs-you': 'Needs you', done: 'Done', failed: 'Stopped' };

/**
 * Background tasks: Mobius works on several things at once, each in a worktree of its own (a branch beside the project),
 * so nothing open is touched. Start one here; each row shows what it is doing, and once done, its review.
 */
export function CodeTasksPanel({ tasks, focus }: { tasks: CodeTasksProps; /** Changes when the box should take the keys. */ focus: number }) {
  const [text, setText] = useState('');
  const box = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { if (focus > 0) requestAnimationFrame(() => box.current?.focus()); }, [focus]);
  const go = () => { const t = text.trim(); if (!t) return; tasks.start(t); setText(''); };
  const working = tasks.rows.filter((r) => r.state === 'working' || r.state === 'needs-you').length;
  return (
    <div className="code-tasks code-panel">
      <form className="code-tasks-new" onSubmit={(e) => { e.preventDefault(); go(); }}>
        <textarea ref={box} rows={2} aria-label="New background task" placeholder={tasks.why ?? 'What should Mobius do? It works on its own branch.'} disabled={Boolean(tasks.why)} value={text}
          onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); go(); } }} />
        <div className="code-tasks-new-row">
          <span className="muted">{working === 0 ? 'Tasks run side by side, each in a worktree.' : working === 1 ? '1 task running' : `${working} tasks running`}</span>
          <button type="submit" className="btn" disabled={Boolean(tasks.why) || !text.trim()}>Start</button>
        </div>
      </form>
      {tasks.rows.length === 0
        ? <p className="code-cp-empty muted">No background tasks for this project yet.</p>
        : (
          <ol className="code-cp-list" aria-label="Background tasks">
            {tasks.rows.map((r) => (
              <li key={r.project} className="code-cp-row" aria-label={r.title}>
                <div className="code-cp-head">
                  <span className="code-tasks-dot" data-state={r.state} aria-hidden="true" />
                  <span className="code-cp-ask" title={r.title}>{r.title}</span>
                  <span className="code-cp-when">{STATE_WORDS[r.state]}</span>
                </div>
                <div className="code-tasks-detail muted" role="status">{r.detail}</div>
                <div className="code-cp-meta code-tasks-acts">
                  <button type="button" className="btn quiet" title={`Open the worktree on ${r.branch} as the project`} onClick={() => tasks.open(r.project)}>Open</button>
                  {r.onChat && <button type="button" className="btn quiet" onClick={r.onChat}>Thread</button>}
                  <span className="code-cp-gap" />
                  {r.acts}
                </div>
              </li>
            ))}
          </ol>
        )}
    </div>
  );
}
