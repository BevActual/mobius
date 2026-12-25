import { Fragment, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { historyStep, promptPath, tail } from './terminal-view';
import type { TerminalEntry, TerminalState } from './useTerminal';
import { ansiCss, ansiRuns, plainText } from './terminal-ansi';
import { commonStart, completeLine, findAll, searchHistory, suggestion, wordAt } from './terminal-complete';
import { FileIcon, placeIcon } from '../../../common/library/file-icons';
import { BAR_ICONS, OneBarTools, ToolbarControls, ViewSwitch, useOneBar, type BarModes } from '../../../ui';
import { ShellPage } from './TerminalShell';
import './terminal.css';

type TerminalView = 'shell' | 'commands';
/** Where the Terminal's view is kept: real terminals (Shell) or Mobius's command blocks (Commands). */
export const TERMINAL_VIEW_KEY = 'mobius.terminal.view';
const VIEWS = [{ id: 'shell', name: 'Shell' }, { id: 'commands', name: 'Commands' }] as const;
const keptView = (): TerminalView => { try { return localStorage.getItem(TERMINAL_VIEW_KEY) === 'commands' ? 'commands' : 'shell'; } catch { return 'shell'; } };

/**
 * The Terminal app. Shell: real terminals in tabs (a pty each, drawn by xterm.js), for vim, ssh and the rest; the
 * person's own, which Mobius can only read (terminal.read, untrusted) and never type into. Commands: Mobius's command blocks in the workspace, each with its output,
 * Ask Mobius and Copy. Shell needs the desktop app's ptys; without them only Commands is there.
 */
export function TerminalPage(props: Parameters<typeof CommandsPage>[0]) {
  const real = !!window.mobius.terminal?.open;
  const [view, setView] = useState<TerminalView>(keptView);
  const shown: TerminalView = real ? view : 'commands';
  const pick = (v: TerminalView) => { setView(v); try { localStorage.setItem(TERMINAL_VIEW_KEY, v); } catch { /* kept for now */ } };
  // On the one-row bar the two are places to switch between, with the shown one's tools after them.
  const one = useOneBar();
  const modes: BarModes | undefined = real ? { label: 'Terminal view', now: shown, items: VIEWS.map((v) => ({ id: v.id, label: v.name })), choose: (id) => pick(id as TerminalView) } : undefined;
  return (
    <>
      {real && !one && <ToolbarControls label="Show" place="view"><ViewSwitch label="Terminal view" views={VIEWS} value={shown} onChange={pick} /></ToolbarControls>}
      {shown === 'shell' ? (
        <section className="term-page term-page-shell" data-under="dark" aria-label="Terminal"><ShellPage cwd={props.term.cwd} focusToken={props.focusToken} {...(one && modes ? { modes } : {})} /></section>
      ) : <CommandsPage {...props} alone {...(modes ? { modes } : {})} />}
    </>
  );
}

/** Places to go to, and the commands that keep running. */
export function TerminalSidebar({ term, pin }: { term: TerminalState; pin: ReactNode }) {
  const running = term.processes.filter((p) => p.running);
  const [open, setOpen] = useState<number | null>(null);
  return (
    <aside className="side term-side" aria-label="Sessions">
      <div className="side-head">
        <span className="side-title">Places</span>
        <span className="side-actions">{pin}</span>
      </div>
      <ul className="term-places" aria-label="Places">
        {term.places.map((p) => (
          <li key={p.cwd}>
            {/* The side rows every app's list has: 28px, a 16px icon, then the name. */}
            <button type="button" className="list-row term-place" data-within={p.within ? true : undefined} aria-current={term.cwd === p.cwd ? 'page' : undefined} title={promptPath(p.cwd)} onClick={() => void term.go(`/${p.cwd}`)}>
              {p.cwd === '' ? placeIcon('workspace') : <FileIcon path={p.cwd} type="folder" size="side" />}
              <span className="ui-side-name">{p.name}</span>
            </button>
          </li>
        ))}
      </ul>
      {term.processes.length > 0 && (
        <>
          <div className="side-head"><span className="side-title">Running</span></div>
          <ul className="term-procs" aria-label="Running commands">
            {term.processes.map((p) => (
              <li key={p.id} data-running={p.running || undefined}>
                <button type="button" className="term-proc" aria-expanded={open === p.id} onClick={() => setOpen((o) => (o === p.id ? null : p.id))}>
                  <span className="term-dot" aria-hidden="true" />
                  <code>{p.command}</code>
                  <span className="term-state">{p.running ? 'running' : p.code === null ? 'stopped' : `ended (${p.code})`}</span>
                </button>
                {p.running && <button type="button" className="btn" onClick={() => void term.stop(p.id)}>Stop</button>}
                {open === p.id && <pre className="term-proc-out" aria-label={`Output of ${p.command}`}>{tail(p.output, 60).text || '(nothing yet)'}</pre>}
              </li>
            ))}
          </ul>
          {running.length === 0 && <p className="design-hint term-hint">Nothing is running now.</p>}
        </>
      )}
    </aside>
  );
}

/** Output with its colours, and the matches of a find marked (numbered from `count.n`, the current one picked). */
function Printed({ text, cwd, linkify, find, count, current }: { text: string; cwd: string; linkify?: (text: string, cwd: string) => ReactNode; find: string; count: { n: number }; current: number }) {
  const runs = ansiRuns(text);
  return (
    <pre className="term-out">
      {runs.map((r, i) => {
        const css = ansiCss(r.style);
        let body: ReactNode = r.text;
        if (find) {
          const at = findAll(r.text, find);
          if (at.length) {
            const parts: ReactNode[] = [];
            let from = 0;
            for (const a of at) {
              const n = count.n++;
              parts.push(r.text.slice(from, a), <mark key={a} className="term-find" data-current={n === current || undefined}>{r.text.slice(a, a + find.length)}</mark>);
              from = a + find.length;
            }
            parts.push(r.text.slice(from));
            body = parts;
          }
        } else if (linkify) body = linkify(r.text, cwd);
        return Object.keys(css).length ? <span key={i} style={css}>{body}</span> : <Fragment key={i}>{body}</Fragment>;
      })}
    </pre>
  );
}

/** The terminal: what was run and what it printed, and the line to type the next command on. */
function CommandsPage({ term, focusToken, onAsk, onFix, linkify, alone = false, modes }: { /** The app itself, not Code's panel: its tools are the window's. */ alone?: boolean; modes?: BarModes;  term: TerminalState; focusToken?: number; /** Puts a block beside the message box, for a question about it. */ onAsk?: (title: string, text: string) => void; /** Fix with Mobius on a command that failed: Mobius works on the cause and checks with its own tools, never by typing here. */ onFix?: (entry: TerminalEntry) => void; /** Output with places in it as links (Code: `src/a.ts:3` opens that line). */ linkify?: (text: string, cwd: string) => ReactNode }) {
  const [copied, setCopied] = useState<string | null>(null);
  const copy = (key: string, text: string) => { void navigator.clipboard?.writeText(text).then(() => { setCopied(key); window.setTimeout(() => setCopied(null), 1400); }); };
  const [line, setLine] = useState('');
  const [keep, setKeep] = useState(false);
  const [at, setAt] = useState(-1);
  const [busy, setBusy] = useState(false);
  const [folded, setFolded] = useState<ReadonlySet<number>>(new Set());
  const [choices, setChoices] = useState<string[]>([]);
  const [hist, setHist] = useState<{ query: string; pick: number } | null>(null);
  const [find, setFind] = useState<{ query: string; at: number } | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const findBox = useRef<HTMLInputElement>(null);
  const screen = useRef<HTMLDivElement>(null);
  useEffect(() => { input.current?.focus(); }, [focusToken]);
  // The screen follows what was printed last, unless a find is showing a match.
  useLayoutEffect(() => { const s = screen.current; if (s && !find?.query) s.scrollTop = s.scrollHeight; }, [term.entries]); // eslint-disable-line react-hooks/exhaustive-deps
  const ghost = suggestion(term.history, line);
  const found = hist ? searchHistory(term.history, hist.query) : [];
  // The text each block shows, in order, so a find can count its matches before they are drawn.
  const shown = (e: TerminalEntry): string | null => {
    if (folded.has(e.id)) return null;
    if (e.result) return tail(e.result.output.replace(/\s+$/, '')).text;
    if (e.live) return tail(e.live.replace(/\s+$/, '')).text;
    return null;
  };
  const query = find?.query ?? '';
  // Counted run by run, as they are marked: a match across two colours is not one.
  const total = query ? term.entries.reduce((n, e) => { const t = shown(e); return n + (t ? ansiRuns(t).reduce((k, r) => k + findAll(r.text, query).length, 0) : 0); }, 0) : 0;
  const current = total ? ((find!.at % total) + total) % total : -1;
  useLayoutEffect(() => { if (current >= 0) screen.current?.querySelector('mark[data-current]')?.scrollIntoView({ block: 'center' }); }, [current, query]);
  const count = { n: 0 };

  const submit = async () => {
    const text = line;
    setLine('');
    setAt(-1);
    setChoices([]);
    setBusy(true);
    await term.run(text, keep);
    setBusy(false);
    input.current?.focus();
  };
  const putLine = (text: string, cursor = text.length) => {
    setLine(text);
    window.requestAnimationFrame(() => input.current?.setSelectionRange(cursor, cursor));
  };
  /** Tab: the name in the folder the word points into; with more than one, as much as they share, then the choice. */
  const tab = async () => {
    const el = input.current;
    if (!el) return;
    const cursor = el.selectionStart ?? line.length;
    const { word } = wordAt(line, cursor);
    const names = await term.complete(word);
    if (names.length === 0) { setChoices([]); return; }
    const typed = word.slice(Math.max(word.lastIndexOf('/'), word.lastIndexOf('\\')) + 1);
    if (names.length === 1) { const next = completeLine(line, cursor, names[0]!, true); putLine(next.line, next.cursor); setChoices([]); return; }
    const shared = commonStart(names);
    if (shared.length > typed.length) { const next = completeLine(line, cursor, shared, false); putLine(next.line, next.cursor); }
    setChoices(names);
  };
  const choose = (name: string) => {
    const next = completeLine(line, input.current?.selectionStart ?? line.length, name, true);
    putLine(next.line, next.cursor);
    setChoices([]);
    input.current?.focus();
  };
  const openFind = () => { setFind((f) => f ?? { query: '', at: 0 }); window.requestAnimationFrame(() => { findBox.current?.focus(); findBox.current?.select(); }); };

  return (
    <section className="term-page" data-under={alone ? 'dark' : undefined} aria-label="Terminal"
      onKeyDown={(e) => { if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'f') { e.preventDefault(); e.stopPropagation(); openFind(); } }}
      onClick={(e) => { if (e.target === e.currentTarget || (e.target as HTMLElement).classList.contains('term-screen')) input.current?.focus(); }}>
      {alone && <OneBarTools app="terminal" {...(modes ? { modes } : {})} groups={[[
        { label: 'Find in output', title: 'Find in output (Ctrl+F)', icon: BAR_ICONS.find, run: openFind },
        { label: 'Clear', title: 'Clear what was printed (Ctrl+L)', icon: BAR_ICONS.trash, disabled: term.entries.length === 0, run: term.clear },
      ]]} />}
      {find && (
        <div className="term-findbar" role="search" aria-label="Find in output">
          <input ref={findBox} aria-label="Find in output" placeholder="Find in output" value={find.query} spellCheck={false}
            onChange={(e) => setFind({ query: e.target.value, at: 0 })}
            onKeyDown={(e) => {
              if (e.key === 'Enter') { e.preventDefault(); setFind((f) => f && { ...f, at: f.at + (e.shiftKey ? -1 : 1) }); }
              else if (e.key === 'Escape') { e.preventDefault(); setFind(null); input.current?.focus(); }
            }} />
          <span className="term-findcount" aria-live="polite">{query ? (total ? `${current + 1} of ${total}` : 'No matches') : ''}</span>
          <button type="button" aria-label="Previous match" title="Previous (Shift+Enter)" disabled={!total} onClick={() => setFind((f) => f && { ...f, at: f.at - 1 })}>↑</button>
          <button type="button" aria-label="Next match" title="Next (Enter)" disabled={!total} onClick={() => setFind((f) => f && { ...f, at: f.at + 1 })}>↓</button>
          <button type="button" aria-label="Close find" title="Close (Esc)" onClick={() => { setFind(null); input.current?.focus(); }}>✕</button>
        </div>
      )}
      <div className="term-screen" ref={screen} role="log" aria-label="Terminal output">
        {term.entries.length === 0 && <p className="term-welcome">Commands run in your workspace, in the folder on the prompt, one line at a time. <code>cd</code> moves around inside the workspace; Keep running starts a server or a watcher. Tab completes names, → takes a command you ran before, Ctrl+R finds one, Ctrl+F finds in what was printed. Mobius cannot type here; it can read what was printed, to help when a command fails.</p>}
        {term.entries.map((e) => {
          const out = e.result ? tail(e.result.output.replace(/\s+$/, '')) : null;
          const isFolded = folded.has(e.id);
          const lines = e.result ? e.result.output.replace(/\s+$/, '').split('\n').length : 0;
          return (
            <div key={e.id} className="term-entry" data-failed={e.result && !e.result.passed ? true : undefined} data-folded={isFolded || undefined}>
              <div className="term-line">
                <span className="term-prompt">{promptPath(e.cwd)} $</span> <span className="term-command">{e.command}</span>
                {/* Each block's own actions, as in Warp: copy what was run or what it printed, run it again, ask about it. */}
                <span className="term-actions" role="group" aria-label={`Actions for ${e.command}`}>
                  <button type="button" onClick={() => copy(`c${e.id}`, e.command)}>{copied === `c${e.id}` ? 'Copied' : 'Copy command'}</button>
                  {e.result && <button type="button" onClick={() => copy(`o${e.id}`, plainText(e.result!.output))}>{copied === `o${e.id}` ? 'Copied' : 'Copy output'}</button>}
                  {e.result && out?.text && <button type="button" aria-expanded={!isFolded} onClick={() => setFolded((was) => { const next = new Set(was); if (next.has(e.id)) next.delete(e.id); else next.add(e.id); return next; })}>{isFolded ? 'Show output' : 'Fold output'}</button>}
                  <button type="button" disabled={busy} onClick={() => { setBusy(true); void term.run(e.command).finally(() => setBusy(false)); }}>Run again</button>
                  {onFix && e.result && !e.result.passed && !e.stopped && <button type="button" title="Mobius finds the cause and fixes it, checking with the project's tests; it asks before running anything" onClick={() => onFix(e)}>Fix with Mobius</button>}
                  {onAsk && e.result && <button type="button" onClick={() => onAsk(`Terminal: ${e.command}`.slice(0, 120), `$ ${e.command}   (in ${promptPath(e.cwd)})\n${plainText(e.result!.output).slice(-20_000)}\n${e.result!.passed ? 'Exit code 0' : `Exit code ${e.result!.code ?? 'none'}`}`)}>Ask Mobius</button>}
                </span>
              </div>
              {e.note && <div className="term-note">{e.note}</div>}
              {!e.result && e.note === undefined && !e.live && <div className="term-note">Running…</div>}
              {!e.result && e.live && <Printed text={tail(e.live.replace(/\s+$/, '')).text} cwd={e.cwd} linkify={linkify} find={query} count={count} current={current} />}
              {!e.result && e.proc !== undefined && <div className="term-running"><span className="term-note">{e.stopped ? 'Stopping…' : 'Running'}</span><button type="button" disabled={e.stopped} onClick={() => void term.interrupt(e.id)} title="Stop it (Ctrl+C)">Stop</button></div>}
              {out && (
                <>
                  {isFolded
                    ? <div className="term-note">{lines === 1 ? 'One line folded' : `${lines} lines folded`}</div>
                    : <>
                      {out.hidden > 0 && <div className="term-note">{out.hidden} earlier lines not shown</div>}
                      {out.text && <Printed text={out.text} cwd={e.cwd} linkify={linkify} find={query} count={count} current={current} />}
                    </>}
                  {!e.result!.passed && <div className="term-exit">{e.stopped ? 'Stopped' : e.result!.timedOut ? 'Stopped: it took too long' : `Exit code ${e.result!.code ?? 'none'}`}</div>}
                </>
              )}
            </div>
          );
        })}
      </div>
      {choices.length > 0 && (
        <ul className="term-choices" aria-label="Completions">
          {choices.map((c) => <li key={c}><button type="button" onClick={() => choose(c)}>{c}</button></li>)}
        </ul>
      )}
      {hist && (
        <div className="term-history" role="dialog" aria-label="Search history">
          <input autoFocus aria-label="Search history" placeholder="Find a command you ran" value={hist.query} spellCheck={false}
            onChange={(e) => setHist({ query: e.target.value, pick: 0 })}
            onKeyDown={(e) => {
              if (e.key === 'ArrowUp' || (e.key === 'r' && e.ctrlKey)) { e.preventDefault(); setHist((h) => h && { ...h, pick: Math.min(found.length - 1, h.pick + 1) }); }
              else if (e.key === 'ArrowDown') { e.preventDefault(); setHist((h) => h && { ...h, pick: Math.max(0, h.pick - 1) }); }
              else if (e.key === 'Enter') { e.preventDefault(); const pick = found[hist.pick]; if (pick) putLine(pick); setHist(null); input.current?.focus(); }
              else if (e.key === 'Escape') { e.preventDefault(); setHist(null); input.current?.focus(); }
            }} />
          <ul aria-label="Commands found">
            {found.length === 0 && <li className="term-note">Nothing you ran holds that.</li>}
            {found.map((h, i) => <li key={h}><button type="button" aria-current={i === hist.pick || undefined} onClick={() => { putLine(h); setHist(null); input.current?.focus(); }}>{h}</button></li>)}
          </ul>
        </div>
      )}
      <form className="term-input" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
        <label className="term-prompt" htmlFor="term-line">{promptPath(term.cwd)} $</label>
        <span className="term-field">
          <input
            id="term-line"
            ref={input}
            aria-label="Command"
            autoComplete="off"
            spellCheck={false}
            value={line}
            readOnly={busy}
            aria-busy={busy || undefined}
            onChange={(e) => { setLine(e.target.value); setAt(-1); setChoices([]); }}
            onKeyDown={(e) => {
              const running = term.entries.findLast((x) => x.proc !== undefined && !x.result);
              // Ctrl+C stops what is running, when nothing in the line is selected to copy.
              if (e.key === 'c' && e.ctrlKey && !e.shiftKey && running && e.currentTarget.selectionStart === e.currentTarget.selectionEnd) { e.preventDefault(); void term.interrupt(running.id); return; }
              if (e.key === 'r' && e.ctrlKey && !e.shiftKey) { e.preventDefault(); setHist({ query: line, pick: 0 }); return; }
              if (busy) { if (e.key === 'Enter') e.preventDefault(); return; }
              const atEnd = e.currentTarget.selectionStart === line.length && e.currentTarget.selectionEnd === line.length;
              if (e.key === 'Tab' && !e.shiftKey && !e.ctrlKey && !e.altKey) { e.preventDefault(); void tab(); }
              else if ((e.key === 'ArrowRight' || e.key === 'End') && ghost && atEnd) { e.preventDefault(); putLine(line + ghost); }
              else if (e.key === 'Escape' && choices.length) { e.preventDefault(); setChoices([]); }
              else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
                e.preventDefault();
                const n = historyStep(term.history, at, e.key === 'ArrowUp');
                setAt(n);
                setLine(n < 0 ? '' : term.history[n] ?? '');
              } else if (e.key === 'l' && e.ctrlKey) { e.preventDefault(); term.clear(); }
            }}
          />
          {ghost && <span className="term-ghost" aria-hidden="true"><span>{line}</span>{ghost}</span>}
        </span>
        {ghost && <span className="sr-only" aria-live="polite">Suggestion: {line + ghost}. Press the right arrow to take it.</span>}
        <label className="term-keep"><input type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} /> Keep running</label>
      </form>
    </section>
  );
}

/** The project Code's terminal last moved to, so a `cd` elsewhere stays until another project is opened. */
let followed: string | null = null;

/**
 * The terminal as Code's bottom panel (Terminal folded into Code, as in VS Code): the same terminal, with its places
 * and what keeps running beside it.
 */
export function TerminalPanel({ term, onAsk, onFix, project, linkify }: { term: TerminalState; onAsk?: (title: string, text: string) => void; onFix?: (entry: TerminalEntry) => void; /** Code's open project: the terminal moves there once each time another one is opened. */ project?: string | null; linkify?: (text: string, cwd: string) => ReactNode }) {
  useEffect(() => {
    if (!project || followed === project) return;
    followed = project;
    const home = `code/${project}`;
    if (term.cwd === home || term.cwd.startsWith(`${home}/`)) return;
    void term.go(`/${home}`);
  }, [project]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="term-panel">
      <CommandsPage term={term} onAsk={onAsk} {...(onFix ? { onFix } : {})} {...(linkify ? { linkify } : {})} />
      <TerminalSidebar term={term} pin={null} />
    </div>
  );
}
