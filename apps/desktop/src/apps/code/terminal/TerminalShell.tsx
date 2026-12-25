import { useCallback, useEffect, useRef, useState } from 'react';
import type { TerminalSession } from '@mobius/shared';
import { isNotesFailure } from '@mobius/shared';
import type { Terminal as XTerm, ITheme } from '@xterm/xterm';
import type { FitAddon } from '@xterm/addon-fit';
import type { SearchAddon } from '@xterm/addon-search';
import '@xterm/xterm/css/xterm.css';
import { BAR_ICONS, OneBarTools, useKeyboardClaim, type BarModes } from '../../../ui';
import { focusAfterKeyUp, isTerminalReply, newPart, splitAnswered, shellName, sessionTitle, shellKey, TERMINAL_FONT_SIZES, terminalFontSize } from './terminal-shell';

/** The terminal's colours: the dark of the Commands view, with the 16 colours as Mobius draws them there. */
const THEME: ITheme = {
  background: '#1c1c1e', foreground: '#e5e5ea', cursor: '#e5e5ea', cursorAccent: '#1c1c1e', selectionBackground: '#3a3a3c',
  black: '#1c1c1e', red: '#ff6961', green: '#7ad67a', yellow: '#e6c15a', blue: '#6aa7ff', magenta: '#d38fff', cyan: '#5fd0d6', white: '#d1d1d6',
  brightBlack: '#6e6e73', brightRed: '#ff8a80', brightGreen: '#9be89b', brightYellow: '#f5d77a', brightBlue: '#8fbfff', brightMagenta: '#e3b0ff', brightCyan: '#86e3e8', brightWhite: '#ffffff',
};

/** Loaded the first time a terminal opens (xterm.js and its parts, MIT), so other apps don't carry it. */
async function loadXterm() {
  const [{ Terminal }, { FitAddon }, { SearchAddon }, { WebLinksAddon }] = await Promise.all([import('@xterm/xterm'), import('@xterm/addon-fit'), import('@xterm/addon-search'), import('@xterm/addon-web-links')]);
  return { Terminal, FitAddon, SearchAddon, WebLinksAddon };
}

/**
 * Real terminals, as Windows Terminal or iTerm have them: a shell on a pty (ConPTY on Windows) per tab, drawn by xterm.js,
 * so vim, htop, ssh and password prompts work. They are the person's own: Mobius can't read or type into them. A tab's
 * output is kept by Mobius while the window is away, and drawn again when it comes back.
 */
export function ShellPage({ cwd, focusToken, modes }: { cwd: string; focusToken?: number; /** Given on the one-row bar: Shell and Commands, with the tools after them. */ modes?: BarModes }) {
  const api = window.mobius.terminal;
  const [sessions, setSessions] = useState<TerminalSession[]>([]);
  const [shells, setShells] = useState<{ shell: string; name: string }[]>([]);
  const [current, setCurrent] = useState<number | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [finding, setFinding] = useState<string | null>(null);
  const opening = useRef(false);
  const asked = useRef(0);

  const refresh = useCallback(async () => {
    const mine = ++asked.current;
    const list = (await api?.sessions?.()) ?? [];
    // A shell ending and its tab being closed ask at the same moment: an older answer that comes last is not drawn.
    if (mine === asked.current) setSessions(list);
    return list;
  }, [api]);

  const open = useCallback(async (shell = '') => {
    if (!api?.open || opening.current) return;
    opening.current = true;
    const r = await api.open(cwd, shell || (localStorage.getItem(shellKey) ?? ''), 100, 30);
    opening.current = false;
    if (isNotesFailure(r)) { setProblem(r.message); return; }
    setProblem(null);
    await refresh();
    setCurrent(r.id);
  }, [api, cwd, refresh]);

  // The terminals there are (they outlive the window), or a first one.
  useEffect(() => {
    let live = true;
    void api?.shells?.().then((s) => { if (live) setShells(s); });
    void refresh().then((list) => {
      if (!live) return;
      if (list.length === 0) void open();
      else setCurrent((c) => c ?? list[list.length - 1]!.id);
    });
    const off = api?.onExit?.(() => { void refresh(); });
    return () => { live = false; off?.(); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const close = async (id: number) => {
    await api?.close?.(id);
    const list = await refresh();
    if (current === id) setCurrent(list.length ? list[list.length - 1]!.id : null);
  };

  const shown = sessions.find((s) => s.id === current) ?? null;
  /** Opens a shell, and keeps it for the terminals after it. The first there is, is the usual one until another is picked. */
  const openWith = (shell: string) => { localStorage.setItem(shellKey, shell); void open(shell); };
  const usual = (shell: string, i: number) => { const kept = localStorage.getItem(shellKey) ?? ''; return kept ? kept === shell : i === 0; };
  return (
    <div className="term-shell">
      {modes && (
        <OneBarTools app="terminal" modes={modes}
          {...(shells.length > 1
            ? { add: shells.map((s, i) => ({ label: `New ${shellName(s.name)}`, keys: usual(s.shell, i) ? 'Ctrl+Shift+T' : undefined, checked: usual(s.shell, i), run: () => openWith(i === 0 ? '' : s.shell) })) }
            : { first: { label: 'New terminal', title: 'New terminal (Ctrl+Shift+T)', icon: BAR_ICONS.add, run: () => void open() } })}
          groups={[[{ label: 'Find', title: 'Find in this terminal (Ctrl+Shift+F)', icon: BAR_ICONS.find, disabled: !shown, run: () => setFinding((f) => f ?? '') }]]} />
      )}
      <div className="term-shell-tabs" role="tablist" aria-label="Terminals">
        {sessions.map((s, i) => (
          <div key={s.id} className="term-shell-tab" data-current={s.id === current || undefined} data-ended={!s.running || undefined}>
            <button type="button" role="tab" aria-selected={s.id === current} title={`${s.shell} in ~/${s.cwd}${s.running ? '' : ` (ended, code ${s.code ?? '?'})`}${i < 9 ? ` (Ctrl+Shift+${i + 1})` : ''}`} onClick={() => setCurrent(s.id)}>
              {sessionTitle(s)}
            </button>
            <button type="button" className="term-shell-close" aria-label={`Close ${sessionTitle(s)}`} title="Close this terminal (Ctrl+Shift+W)" onClick={() => void close(s.id)}>×</button>
          </div>
        ))}
        <button type="button" className="term-shell-new" aria-label="New terminal" title="New terminal (Ctrl+Shift+T)" onClick={() => void open()}>+</button>
        {shells.length > 1 && !modes && (
          <select className="term-shell-pick" aria-label="Shell for new terminals" value={localStorage.getItem(shellKey) ?? ''} onChange={(e) => openWith(e.target.value)}>
            <option value="">{shellName(shells[0]!.name)} (usual)</option>
            {shells.slice(1).map((s) => <option key={s.shell} value={s.shell}>{shellName(s.name)}</option>)}
          </select>
        )}
      </div>
      {problem && <p className="term-shell-problem" role="alert">{problem}</p>}
      {shown ? (
        <ShellScreen key={shown.id} session={shown} focusToken={focusToken} finding={finding} onFind={setFinding}
          onNew={() => void open()} onClose={() => void close(shown.id)}
          onPick={(n) => { const s = sessions[n]; if (s) setCurrent(s.id); }} onStep={(by) => { const at = sessions.findIndex((s) => s.id === current); const s = sessions[(at + by + sessions.length) % sessions.length]; if (s) setCurrent(s.id); }} />
      ) : (
        !problem && <p className="term-shell-empty">Opening a terminal…</p>
      )}
    </div>
  );
}

function ShellScreen({ session, focusToken, finding, onFind, onNew, onClose, onPick, onStep }: {
  session: TerminalSession; focusToken?: number; finding: string | null; onFind: (q: string | null) => void;
  onNew: () => void; onClose: () => void; onPick: (n: number) => void; onStep: (by: number) => void;
}) {
  const api = window.mobius.terminal;
  const box = useRef<HTMLDivElement>(null);
  const term = useRef<XTerm | null>(null);
  const fit = useRef<FitAddon | null>(null);
  const search = useRef<SearchAddon | null>(null);
  const [focused, setFocused] = useState(false);
  const [size, setSize] = useState(terminalFontSize);
  // While a terminal has the keys, the shell's bare-key shortcuts stand down (Ctrl ones still work).
  useKeyboardClaim(focused);
  const keys = useRef({ onNew, onClose, onPick, onStep, onFind });
  keys.current = { onNew, onClose, onPick, onStep, onFind };

  useEffect(() => {
    let live = true;
    let end = 0;
    const offs: (() => void)[] = [];
    void loadXterm().then(async ({ Terminal, FitAddon, SearchAddon, WebLinksAddon }) => {
      if (!live || !box.current) return;
      const t = new Terminal({ fontFamily: '"JetBrains Mono", ui-monospace, Menlo, Consolas, monospace', fontSize: terminalFontSize(), lineHeight: 1.2, theme: THEME, cursorBlink: true, scrollback: 10_000, allowProposedApi: true, macOptionIsMeta: true, screenReaderMode: false });
      const f = new FitAddon();
      const s = new SearchAddon();
      t.loadAddon(f);
      t.loadAddon(s);
      // Links open as a page tab in Mobius.
      t.loadAddon(new WebLinksAddon((_e, url) => { void window.mobius.browser?.open(url); }));
      t.open(box.current);
      term.current = t;
      fit.current = f;
      search.current = s;
      t.attachCustomKeyEventHandler((e) => {
        if (e.type !== 'keydown') return true;
        const ctrlShift = e.ctrlKey && e.shiftKey && !e.altKey;
        const key = e.key.toUpperCase();
        // Copy with a selection (Windows Terminal), else Ctrl+C goes to the program as ^C.
        if ((ctrlShift && key === 'C') || (e.ctrlKey && !e.shiftKey && key === 'C' && t.hasSelection())) { void navigator.clipboard?.writeText(t.getSelection()); t.clearSelection(); e.preventDefault(); return false; }
        if (ctrlShift && key === 'V') { void navigator.clipboard?.readText().then((text) => t.paste(text)); e.preventDefault(); return false; }
        if (ctrlShift && key === 'T') { keys.current.onNew(); e.preventDefault(); return false; }
        if (ctrlShift && key === 'W') { keys.current.onClose(); e.preventDefault(); return false; }
        if (ctrlShift && key === 'F') { keys.current.onFind(''); e.preventDefault(); return false; }
        if (ctrlShift && /^[1-9]$/.test(e.key)) { keys.current.onPick(Number(e.key) - 1); e.preventDefault(); return false; }
        if (e.ctrlKey && e.key === 'PageDown') { keys.current.onStep(1); e.preventDefault(); return false; }
        if (e.ctrlKey && e.key === 'PageUp') { keys.current.onStep(-1); e.preventDefault(); return false; }
        if (e.ctrlKey && !e.shiftKey && (e.key === '=' || e.key === '+' || e.key === '-' || e.key === '0')) {
          const next = e.key === '0' ? 13 : TERMINAL_FONT_SIZES[Math.max(0, Math.min(TERMINAL_FONT_SIZES.length - 1, (TERMINAL_FONT_SIZES as readonly number[]).indexOf(t.options.fontSize ?? 13) + (e.key === '-' ? -1 : 1)))]!;
          t.options.fontSize = next;
          localStorage.setItem('mobius.terminal.fontSize', String(next));
          setSize(next);
          f.fit();
          e.preventDefault();
          return false;
        }
        // Ctrl+K and the like belong to Mobius, not the shell, unless the shell is the only thing that could want them.
        if (e.ctrlKey && !e.shiftKey && (key === 'K' || e.key === ' ')) return false;
        return true;
      });
      // While what it printed before is drawn again, the terminal's answers to questions already answered (where is the
      // cursor, what terminal is this) are old answers: sent on, the shell reads them as typing (PowerShell lost a key).
      let replaying = false;
      t.onData((data) => { if (replaying && isTerminalReply(data)) return; api?.write?.(session.id, data); });
      t.onResize(({ cols, rows }) => { void api?.resize?.(session.id, cols, rows); });
      const ta = box.current.querySelector('textarea');
      ta?.setAttribute('aria-label', `Terminal: ${sessionTitle(session)}`);
      ta?.addEventListener('focus', () => setFocused(true));
      ta?.addEventListener('blur', () => setFocused(false));
      // What it printed while away, then what comes.
      // Output that comes while the backlog is read waits, then only what is past the backlog is drawn.
      let waiting: { data: string; end: number }[] | null = [];
      const draw = (o: { data: string; end: number }) => { const d = newPart(o, end); if (d) t.write(d); end = Math.max(end, o.end); };
      offs.push(api?.onOutput?.((o) => { if (o.id !== session.id) return; if (waiting) waiting.push(o); else draw(o); }) ?? (() => {}));
      const back = await api?.read?.(session.id);
      if (live && back && !isNotesFailure(back)) {
        // Questions answered before (by this window or one before it) stay unanswered; newer ones get their answer.
        const { old, fresh } = splitAnswered(back.data, back.end, back.answered ?? 0);
        if (old) { replaying = true; t.write(old, () => { replaying = false; }); }
        if (fresh) t.write(fresh);
        end = back.end;
      }
      const held = waiting;
      waiting = null;
      held.forEach(draw);
      if (!live) return;
      f.fit();
      void api?.resize?.(session.id, t.cols, t.rows);
      t.focus();
    });
    return () => { live = false; offs.forEach((o) => o()); term.current?.dispose(); term.current = null; };
  }, [session.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // The terminal fills its box as the window or panels change.
  useEffect(() => {
    const el = box.current;
    if (!el) return undefined;
    const ro = new ResizeObserver(() => { try { fit.current?.fit(); } catch { /* not drawn yet */ } });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  useEffect(() => { term.current?.focus(); }, [focusToken]);
  useEffect(() => { if (term.current && term.current.options.fontSize !== size) term.current.options.fontSize = size; }, [size]);

  const find = (q: string, back = false) => { if (!q) { search.current?.clearDecorations(); return; } if (back) search.current?.findPrevious(q, { decorations: SEARCH_MARKS }); else search.current?.findNext(q, { decorations: SEARCH_MARKS, incremental: true }); };
  return (
    <div className="term-shell-screen">
      {finding !== null && (
        <div className="term-findbar" role="search" aria-label="Find in terminal">
          <input autoFocus aria-label="Find in terminal" placeholder="Find in terminal" value={finding} spellCheck={false}
            onChange={(e) => { onFind(e.target.value); find(e.target.value); }}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); find(finding, e.shiftKey); } if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); e.nativeEvent.stopImmediatePropagation(); search.current?.clearDecorations(); onFind(null); focusAfterKeyUp(window, 'Escape', () => term.current?.focus()); } }} />
          <button type="button" aria-label="Previous match" title="Previous (Shift+Enter)" onClick={() => find(finding, true)}>↑</button>
          <button type="button" aria-label="Next match" title="Next (Enter)" onClick={() => find(finding)}>↓</button>
          <button type="button" aria-label="Close find" title="Close (Esc)" onClick={() => { search.current?.clearDecorations(); onFind(null); term.current?.focus(); }}>✕</button>
        </div>
      )}
      <div ref={box} className="term-shell-box" data-session={session.id} />
      {!session.running && (
        <div className="term-shell-ended" role="status">
          This terminal's shell ended{session.code !== null ? ` (code ${session.code})` : ''}.
          <button type="button" className="btn" onClick={onNew}>New terminal</button>
          <button type="button" className="btn" onClick={onClose}>Close</button>
        </div>
      )}
    </div>
  );
}

const SEARCH_MARKS = { matchBackground: '#5a4a10', activeMatchBackground: '#c9a227', matchOverviewRuler: '#c9a227', activeMatchColorOverviewRuler: '#ffd75f' };
