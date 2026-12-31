import { useEffect, useRef, useState } from 'react';
import type { CodeState } from './useCode';
import { changesSaid, testsSaid } from './code-foot';
import { Menu, type MenuEntry } from '../../ui';
import { useOneBarShell } from '../../ui/AppFrame';

const PLAY = <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M7 4.500 15 10l-8 5.500z" fill="currentColor" /></svg>;
const STOP = <svg viewBox="0 0 20 20" aria-hidden="true"><rect x="6" y="6" width="8" height="8" rx="1.500" fill="currentColor" /></svg>;
const DOWN = <svg viewBox="0 0 20 20" aria-hidden="true"><path d="m6.500 8.500 3.500 3.500 3.500-3.500" /></svg>;
const MARKS = { passed: <path d="m4.500 10.500 3.500 3.500 7.500-8" />, failed: <path d="m5.500 5.500 9 9M14.500 5.500l-9 9" /> };

/** Whether files of the project changed after its last test run, so what that run said is about before. */
function useOldRun(code: CodeState): boolean {
  const [old, setOld] = useState(false);
  const { last, running } = code.tests;
  // A run writes files of its own (coverage, a build), and the watcher tells of them a moment later.
  const quietUntil = useRef(0);
  const now = useRef({ project: code.project, running });
  now.current = { project: code.project, running };
  useEffect(() => { setOld(false); quietUntil.current = Date.now() + 1500; }, [last, running, code.project]);
  useEffect(() => window.mobius.code?.onChanged?.((change) => {
    if (now.current.running || Date.now() < quietUntil.current || (change.project && change.project !== now.current.project)) return;
    setOld(true);
  }), []);
  // What is saved here is not told as a change from outside: the open file's own time says so.
  const file = `${code.project} ${code.open?.path}`, at = code.open?.modified;
  const saw = useRef({ file, at });
  useEffect(() => {
    if (saw.current.file === file && at !== undefined && saw.current.at !== undefined && saw.current.at !== at && !now.current.running) setOld(true);
    saw.current = { file, at };
  }, [file, at]);
  return old && last !== null;
}

/** A panel of the open app by its id, shown or hidden from outside it. */
function usePanel(id: string) {
  const panels = useOneBarShell().panels;
  const panel = panels?.panels.find((p) => p.id === id);
  return panel ? { shown: panel.shown, toggle: () => panels!.toggle(id) } : null;
}

export interface CodeFootProps {
  code: CodeState;
  /** What Run does now: its words for the tip, and the press. `stop`: it is running, and the press ends it. */
  run: { title: string; stop: boolean; disabled?: boolean; go: () => void };
  /** The other ways to run it: another task, the debugger, the page, the console. */
  ways: readonly MenuEntry[];
}

/**
 * The one capsule at the foot of Code (docs/design/apps-and-the-desk.md): Run, whether the tests pass, how many changes
 * there are, and the terminal. Each opens what it names, where it stays until it is put away.
 */
export function CodeFoot({ code, run, ways }: CodeFootProps) {
  const old = useOldRun(code);
  const tests = testsSaid(code.tests, old);
  const panel = { tests: usePanel('tests'), changes: usePanel('changes'), terminal: usePanel('terminal') };
  const mark = tests.state === 'passed' || tests.state === 'failed' ? <svg viewBox="0 0 20 20" aria-hidden="true">{MARKS[tests.state]}</svg> : null;
  return (
    <div className="ui-foot-tools glass-over code-foot" role="toolbar" aria-label="Run and check">
      <span className="code-foot-run">
        <button type="button" title={run.title} disabled={run.disabled} onClick={run.go}>{run.stop ? STOP : PLAY}<span>{run.stop ? 'Stop' : 'Run'}</span></button>
        <Menu label="Ways to run" entries={ways} trigger={<button type="button" className="code-foot-ways" aria-label="Ways to run" title="Another task, the debugger, the page, the console">{DOWN}</button>} />
      </span>
      {panel.tests && <button type="button" className="code-foot-tests" data-state={tests.state} data-old={old || undefined} aria-pressed={panel.tests.shown} title={old ? 'Tests: files changed since this run' : 'Tests: the project’s tests and what they found'} onClick={panel.tests.toggle}>{mark}<span>{tests.words}</span></button>}
      {panel.changes && code.git.repo && <button type="button" aria-pressed={panel.changes.shown} title="Changes: what is different since the last commit, to commit and push" onClick={panel.changes.toggle}><span>{changesSaid(code.git.changes.length)}</span></button>}
      {panel.terminal && <button type="button" className="code-foot-terminal" aria-pressed={panel.terminal.shown} title="Terminal, in the project’s folder (Ctrl+`)" onClick={panel.terminal.toggle}><span>Terminal</span></button>}
    </div>
  );
}
