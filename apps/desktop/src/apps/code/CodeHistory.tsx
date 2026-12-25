// History, in Code's bottom dock: the commits of a branch, of one file or of every branch, with the lines that join them.
import { useEffect, useMemo, useRef, useState } from 'react';
import { isNotesFailure, type CodeBranch, type CodeCommit } from '@mobius/shared';
import { childrenFirst, graphRows, lanesIn, onThisBranch, type GraphRow } from './code-graph';
import { relativeTime } from '../../common/time/relative-time';
import { Button, Select } from '../../ui';
import type { CodeState } from './useCode';

/** "This branch" in History's list of branches: no branch's name holds a space. */
const HERE = ' here';
/** Every branch, as the host takes it. */
const ALL = '*';
/** How wide a lane of the graph is, how tall a commit's row, and how many lanes are drawn before the rest share the last. */
const LANE = 12;
const ROW = 26;
const MOST_LANES = 10;
const COLOURS = ['blue', 'coral', 'teal', 'amber', 'pink', 'green', 'violet'] as const;

const laneX = (lane: number) => Math.min(lane, MOST_LANES - 1) * LANE + LANE / 2 + 2;
const graphWidth = (lanes: number) => Math.min(lanes, MOST_LANES) * LANE + 4;
const lineColour = (n: number) => `var(--chart-${COLOURS[n % COLOURS.length]})`;

/** A commit's piece of the graph. The lines run on beside an opened commit, down to the next one. */
function Graph({ row, lanes, merge, here }: { row: GraphRow; lanes: number; merge: boolean; here: boolean }) {
  const mid = ROW / 2;
  const x = laneX(row.lane);
  const curve = (x1: number, y1: number, x2: number, y2: number) => `M${x1} ${y1}C${x1} ${(y1 + y2) / 2} ${x2} ${(y1 + y2) / 2} ${x2} ${y2}`;
  return (
    <svg className="code-graph" style={{ width: graphWidth(lanes) }} aria-hidden="true">
      {row.above.map((l) => <path key={`a${l.from}`} d={curve(laneX(l.from), 0, laneX(l.to), mid)} stroke={lineColour(l.colour)} />)}
      {row.below.map((l) => (
        <g key={`b${l.from}-${l.to}`} stroke={lineColour(l.colour)}>
          <path d={curve(laneX(l.from), mid, laneX(l.to), ROW)} />
          <line x1={laneX(l.to)} x2={laneX(l.to)} y1={ROW} y2="100%" />
        </g>
      ))}
      <circle cx={x} cy={mid} r={merge ? 3 : 4} stroke={lineColour(row.colour)} fill={here || merge ? 'var(--panel)' : lineColour(row.colour)} />
    </svg>
  );
}

/** History (bottom dock, beside Tests): the branch's commits, newest first; one opens to its message and files. */
export function HistoryPanel({ code, ask }: { code: CodeState; /** From the editor (File history, a click on a line's blame): the open file's history, with a commit opened. */ ask?: { n: number; path: string; commit?: string } | null }) {
  const [commits, setCommits] = useState<CodeCommit[] | null>(null);
  const [open, setOpen] = useState<{ id: string; message: string; files: { path: string; added: number | null; removed: number | null }[] } | null>(null);
  // The branch's commits, or only those that changed one file.
  const [file, setFile] = useState<string | null>(ask?.path ?? null);
  // Another branch's commits that this one does not have, to pick from.
  const [other, setOther] = useState<string | null>(null);
  const [branches, setBranches] = useState<CodeBranch[]>([]);
  const [busy, setBusy] = useState(false);
  const asked = useRef<string | null>(null);
  // The name being typed for a new branch at a commit.
  const [naming, setNaming] = useState<{ id: string; name: string } | null>(null);
  const current = code.git.repo ? code.git.branch : '';
  useEffect(() => {
    // Every branch stays shown over a switch; another branch's own list would now mean something else.
    setOther((was) => (was === ALL ? was : null));
    const project = code.project;
    if (!project || !window.mobius.code?.gitBegin) return undefined;
    let on = true;
    void window.mobius.code.branches?.(project).catch(() => null).then((got) => { if (on) setBranches(got && 'branches' in got ? got.branches.filter((b) => !b.current) : []); });
    return () => { on = false; };
  }, [code.project, current]);
  /** Undoes a commit with a new one, or brings another branch's commit into this one. */
  const begin = async (kind: 'revert' | 'cherry-pick', commit: CodeCommit) => {
    const project = code.project;
    if (!project || !window.mobius.code?.gitBegin) return;
    setBusy(true);
    const done = await window.mobius.code.gitBegin(project, kind, commit.id).catch(() => null);
    setBusy(false);
    if (!done || isNotesFailure(done)) { code.setMessage(done?.message ?? 'Git would not do that.'); return; }
    code.setMessage(done.conflicts > 0 ? `${done.conflicts === 1 ? 'One file conflicts' : `${done.conflicts} files conflict`}: settle each, then finish in Changes.` : kind === 'revert' ? `Reverted “${commit.subject}” with a new commit.` : `Brought “${commit.subject}” into ${current || 'this branch'}.`);
    await code.reload();
  };
  /** Switches to a branch on a commit, or starts one there (`from`). */
  const switchTo = async (name: string, from?: string) => {
    const project = code.project;
    if (!project || !window.mobius.code?.switchBranch) return;
    setBusy(true);
    const done = await window.mobius.code.switchBranch(project, name, from !== undefined, from).catch(() => null);
    setBusy(false);
    if (!done || isNotesFailure(done)) { code.setMessage(done?.message ?? 'Git would not switch branches.'); return; }
    setNaming(null);
    code.setMessage('');
    await code.refreshGit();
  };
  useEffect(() => { if (ask) { setFile(ask.path); if (ask.commit) void show(ask.commit, true); } }, [ask?.n]); // eslint-disable-line react-hooks/exhaustive-deps
  const openPath = code.open?.path ?? null;
  const key = code.git.repo ? `${code.git.branch}\u0001${code.git.head ?? ''}\u0001${code.git.ahead ?? ''}\u0001${code.git.behind ?? ''}\u0001${code.git.changes.length}` : '';
  useEffect(() => {
    const project = code.project;
    if (!project || !window.mobius.code?.history) return undefined;
    let on = true;
    setCommits(null);
    void window.mobius.code.history(project, file ?? undefined, file === null ? other ?? undefined : undefined).catch(() => null).then((got) => { if (on) setCommits(got && 'repo' in got && got.repo ? childrenFirst(got.commits) : []); });
    return () => { on = false; };
  }, [code.project, key, file, other]);
  const every = file === null && other === ALL;
  const graph = useMemo(() => {
    // One file's commits, or what only another branch has, are picked from the history: no lines join them.
    if (!commits || file !== null || (other !== null && other !== ALL) || !commits.some((c) => c.parents)) return null;
    const rows = graphRows(commits);
    return { rows, lanes: lanesIn(rows) };
  }, [commits, file, other]);
  const mine = useMemo(() => (every && commits ? onThisBranch(commits) : null), [every, commits]);
  const show = async (id: string, keepOpen = false) => {
    if (open?.id === id && !keepOpen) { asked.current = null; setOpen(null); setNaming(null); return; }
    // The one open closes at once, so what is under the pointer is never another commit's button.
    asked.current = id;
    setOpen(null);
    setNaming(null);
    const got = code.project ? await window.mobius.code?.showCommit?.(code.project, id).catch(() => null) : null;
    if (got && !isNotesFailure(got) && asked.current === id) setOpen(got);
  };
  const modes = (
    <div className="code-history-modes" role="group" aria-label="Whose history">
      <button type="button" className="btn" aria-pressed={file === null && other === null} onClick={() => { setFile(null); setOther(null); }}>Branch</button>
      <button type="button" className="btn" aria-pressed={file !== null} disabled={!openPath && file === null} title={file ?? openPath ?? undefined} onClick={() => setFile(openPath ?? file)}>{file ? (file.split('/').pop() ?? file) : 'This file'}</button>
      <Select label="Commits on" inline value={file === null && other ? other : HERE} choices={[{ value: HERE, label: 'This branch' }, { value: ALL, label: 'All branches' }, ...branches.map((b) => ({ value: b.name, label: b.name }))]} onChange={(name) => { setFile(null); setOther(name === HERE ? null : name); }} />
    </div>
  );
  if (commits === null) return <div className="code-panel code-history">{modes}<p className="code-problems-empty">Reading the history…</p></div>;
  if (commits.length === 0) return <div className="code-panel code-history">{modes}<p className="code-problems-empty">{file ? `No commits have changed ${file} yet.` : other && !every ? `${other} has no commits that this branch does not.` : 'No commits on this branch yet. Commit from Changes, in the Explorer.'}</p></div>;
  const now = Date.now();
  return (
    <div className="code-panel code-history">
      {modes}
      <ul aria-label={file ? `Commits that changed ${file}` : every ? 'Commits on all branches' : other ? `Commits only on ${other}` : 'Commits'}>
        {commits.map((c, i) => (
          <li key={c.id} data-graph={graph ? '' : undefined} style={graph ? { paddingLeft: graphWidth(graph.lanes) + 8 } : undefined}>
            {graph?.rows[i] && <Graph row={graph.rows[i]} lanes={graph.lanes} merge={(c.parents?.length ?? 0) > 1} here={c.refs?.some((r) => r.here) ?? false} />}
            <button type="button" className="code-commit" aria-expanded={open?.id === c.id} onClick={() => void show(c.id)}>
              {c.refs?.map((r) => <span key={`${r.kind} ${r.name}`} className="code-commit-ref" data-kind={r.kind} data-here={r.here ? '' : undefined} title={r.here ? `${r.name}, checked out` : r.kind === 'remote' ? `${r.name}, on the remote` : r.kind === 'tag' ? `Tag ${r.name}` : r.name}>{r.name}</span>)}
              <span className="code-commit-subject">{c.subject}</span>
              {(!other || every) && !c.pushed && code.git.repo && code.git.ahead != null && <span className="code-commit-tag" title="On this computer only">Not pushed</span>}
              <span className="code-commit-where">{c.author} · {relativeTime(c.when * 1000, now)} · <code>{c.id}</code></span>
            </button>
            {open?.id === c.id && (
              <div className="code-commit-open">
                {window.mobius.code?.gitBegin && code.git.repo && !code.git.doing && (
                  <div className="code-commit-do">
                    {c.refs?.filter((r) => r.kind === 'branch' && !r.here).slice(0, 4).map((r) => <Button key={r.name} kind="quiet" disabled={busy} onClick={() => void switchTo(r.name)}>Switch to {r.name}</Button>)}
                    {(every ? mine !== null && !mine.has(c.id) : other !== null && file === null)
                      ? <Button kind="quiet" disabled={busy} title="Cherry-pick: make this commit's change on the current branch too" onClick={() => void begin('cherry-pick', c)}>Bring into {current || 'this branch'}</Button>
                      : (!every || mine?.has(c.id)) && <Button kind="quiet" disabled={busy} title="Revert: undo this commit's change with a new commit" onClick={() => void begin('revert', c)}>Revert</Button>}
                    {naming?.id === c.id ? (
                      <form onSubmit={(e) => { e.preventDefault(); if (naming.name.trim()) void switchTo(naming.name.trim(), c.id); }}>
                        <input autoFocus aria-label="New branch name" placeholder="New branch, from this commit" value={naming.name} maxLength={200} onChange={(e) => setNaming({ id: c.id, name: e.target.value })} onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setNaming(null); } }} />
                        <Button kind="primary" type="submit" disabled={busy || !naming.name.trim()}>Start</Button>
                      </form>
                    ) : <Button kind="quiet" disabled={busy} title="Start a branch from this commit and switch to it" onClick={() => setNaming({ id: c.id, name: '' })}>New branch here…</Button>}
                  </div>
                )}
                {open.message.trim().split('\n').slice(1).join('\n').trim() && <p className="code-commit-body">{open.message.trim().split('\n').slice(1).join('\n').trim()}</p>}
                <ul aria-label={`Files in ${c.id}`}>
                  {open.files.map((f) => (
                    <li key={f.path}>
                      <button type="button" className="code-commit-file" onClick={() => void code.openFile(f.path)}>
                        <span>{f.path}</span>
                        <span className="code-commit-count">{f.added === null ? 'binary' : <><span data-kind="add">+{f.added}</span> <span data-kind="del">−{f.removed}</span></>}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
