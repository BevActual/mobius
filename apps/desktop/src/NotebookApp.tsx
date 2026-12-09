/**
 * Notebook: Jupyter-style pages of text, code and what the code gave back (tables, charts, figures). Notebooks are
 * `.ipynb` files in `notebooks/<folder>/<name>.ipynb`, so they open in Jupyter or VS Code as they are. Code cells run
 * in the person's own Python or Node.js (Mobius installs nothing), in the notebook's folder, so files beside it can be
 * read; SQL cells (`%%sql <database>`) read the person's databases. A table can be shown as a chart.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { onCommand } from './commands';
import { NotesSidebar, newItemIn, type SidebarWords } from './NotesSidebar';
import { EmptyState } from './EmptyState';
import { useUndo } from './useUndo';
import type { NotesState } from './useNotes';
import { AppMenu, Button, Dialog, Segmented, ToolbarControls, ToolbarUndoFrom, type MenuEntry } from './ui';
import { LANG_NAMES, NotebookCells, type NotebookControls, type NotebookRunner, type NotebookSql } from './Notebook';
import { notebookOutline, parseNotebook, type NbLang } from './code-notebook';
import './code.css';
import './notebook-app.css';

export const NOTEBOOK_WORDS: SidebarWords = {
  app: 'Notebook', group: 'folder', groups: 'Folders', item: 'notebook', items: 'notebooks', defaultGroup: 'Notebooks',
  about: 'Notebooks are Jupyter files (.ipynb) in your workspace, so they open in Jupyter or VS Code as they are. Code runs in your own Python or Node.js, in the notebook\'s folder.',
};

export function NotebookSidebar(props: { notebooks: NotesState; pin: ReactNode; changed?: ReadonlySet<string>; starts?: readonly import('./SideNew').Start[]; onStart?: (prompt: string) => void }) {
  const { notebooks, ...rest } = props;
  return <NotesSidebar notes={notebooks} words={NOTEBOOK_WORDS} {...rest} />;
}

/** What Mobius is asked when the person says what the notebook should find out or do. */
export function notebookPrompt(words: string, outline: string, databases: readonly string[]): string {
  return [
    `Work in this notebook: "${words.trim()}".`,
    'Read skills.read app:notebook for the format, then add or change cells in the .ipynb file: Markdown cells that say what each step does, and code cells the person runs (Shift+Enter, or Run all). Keep cells short, one step each, and keep the ids of cells you leave alone.',
    databases.length ? `SQL cells start with %%sql <database> and read one of these databases: ${databases.join(', ')}.` : '',
    `The notebook now:\n${outline.slice(0, 12_000)}`,
  ].filter(Boolean).join('\n');
}
export const NOTEBOOK_IDEAS = [
  'Load the CSV beside this notebook and show a summary of each column',
  'Chart the totals by month from my database',
  'Explain what each cell does in a Markdown cell above it',
  'Find the rows that look wrong and say why',
];

export function NotebookView({ notebooks: notes, onAsk }: { notebooks: NotesState; onAsk?: (prompt: string) => void }) {
  const path = notes.page?.path ?? null;
  const [asking, setAsking] = useState(false);
  const [databases, setDatabases] = useState<string[]>([]);
  const history = useUndo(path, notes.text, notes.edit);
  const historyNow = useRef(history);
  historyNow.current = history;
  useEffect(() => {
    const offUndo = onCommand('undo', () => { historyNow.current.undo(); });
    const offRedo = onCommand('redo', () => { historyNow.current.redo(); });
    return () => { offUndo(); offRedo(); };
  }, []);
  // The databases SQL cells can read, for the Ask dialog and a cell's "which database?".
  useEffect(() => { void window.mobius.databases?.list().then((l) => setDatabases(l.map((d) => d.name))).catch(() => setDatabases([])); }, [path]);
  // A notebook's kernel ends when another notebook opens or the app closes.
  useEffect(() => () => { if (path) void window.mobius.notebooks?.stop(path); }, [path]);

  const runner = useMemo<NotebookRunner | null>(() => {
    const api = window.mobius.notebooks;
    if (!api || !path) return null;
    return { run: (code, lang) => api.run(path, lang, code), stop: () => { void api.stop(path); } };
  }, [path]);
  const sql = useMemo<NotebookSql | undefined>(() => {
    const db = window.mobius.databases;
    if (!db?.read) return undefined;
    return { names: async () => (await db.list()).map((d) => d.name), read: (name, q) => db.read!(name, q) };
  }, []);

  if (!notes.page || !path) {
    return (
      <section className="notebook-view notebook-empty-view" aria-label="Notebook">
        <EmptyState app="notebook" label="No notebook open" title={notes.notebooks.some((n) => n.pages.length) ? 'No notebook open' : 'No notebooks yet'} line="Notes, code and charts that run: Python, JavaScript or SQL on your databases, with tables and charts under each cell." action={{ label: 'New notebook', run: () => newItemIn(notes, null, NOTEBOOK_WORDS.defaultGroup), keys: 'Ctrl+N' }} />
      </section>
    );
  }
  const parsed = parseNotebook(notes.text);
  const onText = (text: string, how: 'step' | 'typing' | 'output') => {
    if (text === notes.text) return;
    history.record(notes.text, text, how !== 'step');
    notes.edit(text);
  };
  const controls = (c: NotebookControls) => {
    const menu: MenuEntry[] = [
      ...(onAsk ? [{ label: 'Notebook with Mobius…', run: () => setAsking(true) }] : []),
      { label: 'Run all cells', disabled: c.busy, run: c.runAll, separated: !!onAsk },
      { label: c.busy ? 'Stop' : `Restart ${LANG_NAMES[c.lang]}`, run: c.busy ? c.stop : c.restart },
      { label: 'Add a code cell', run: () => c.add('code'), separated: true },
      { label: 'Add a SQL cell', run: () => c.add('sql') },
      { label: 'Add a text cell', run: () => c.add('markdown') },
    ];
    return (
      <>
        <ToolbarUndoFrom undo={() => history.undo()} redo={() => history.redo()} />
        <AppMenu label="Notebook" entries={menu} />
        <ToolbarControls label="Run">
          <button type="button" className="strip-btn bar-tool-btn" disabled={c.busy} title="Run every cell, top to bottom" onClick={c.runAll}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M6 4.5v11l9-5.5z" /></svg><span>Run all</span></button>
          {c.busy
            ? <button type="button" className="strip-btn bar-text-btn" onClick={c.stop}>Stop</button>
            : <button type="button" className="strip-btn bar-text-btn" title={`Start ${LANG_NAMES[c.lang]} again, the notebook's variables cleared`} onClick={c.restart}>Restart</button>}
        </ToolbarControls>
        <ToolbarControls label="Add">
          <button type="button" className="strip-btn bar-tool-btn" title="A cell of code, at the end" onClick={() => c.add('code')}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 4v12M4 10h12" /></svg><span>Code</span></button>
          <button type="button" className="strip-btn bar-tool-btn" title="A query on one of your databases, read-only" onClick={() => c.add('sql')}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 4v12M4 10h12" /></svg><span>SQL</span></button>
          <button type="button" className="strip-btn bar-tool-btn" title="A cell of Markdown text" onClick={() => c.add('markdown')}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 4v12M4 10h12" /></svg><span>Text</span></button>
        </ToolbarControls>
        <ToolbarControls label="Language">
          <Segmented<NbLang> label="Language" value={c.lang} onChange={c.setLang} choices={[{ value: 'python', label: 'Python' }, { value: 'javascript', label: 'JavaScript' }]} />
        </ToolbarControls>
        {onAsk && <ToolbarControls label="Mobius">
          <button type="button" className="strip-btn bar-text-btn" title="Say what to find out or do; Mobius writes the cells" onClick={() => setAsking(true)}>With Mobius…</button>
        </ToolbarControls>}
      </>
    );
  };
  return (
    <section className="notebook-view" aria-label={`Notebook: ${notes.page.title}`}>
      <NotebookCells text={notes.text} path={path} onText={onText} runner={runner} sql={sql} controls={controls} />
      <AskDialog open={asking} onOpenChange={setAsking} onAsk={(words) => {
        setAsking(false);
        if (parsed) onAsk?.(notebookPrompt(words, notebookOutline(parsed), databases));
      }} />
    </section>
  );
}

function AskDialog({ open, onOpenChange, onAsk }: { open: boolean; onOpenChange: (o: boolean) => void; onAsk: (words: string) => void }) {
  const [words, setWords] = useState('');
  useEffect(() => { if (open) setWords(''); }, [open]);
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="Notebook with Mobius" description="Say what to find out or do. Mobius writes the cells, and you keep or discard them, then run them."
      actions={<><Button onClick={() => onOpenChange(false)}>Cancel</Button><Button kind="primary" disabled={!words.trim()} onClick={() => onAsk(words)}>Ask Mobius</Button></>}>
      <label className="notebook-words">
        <span>What should it do?</span>
        <textarea rows={3} value={words} maxLength={1000} placeholder="Which products sold best last quarter?" onChange={(e) => setWords(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && words.trim()) { e.preventDefault(); onAsk(words); } }} />
      </label>
      <div className="notebook-ideas" role="group" aria-label="Ideas">
        {NOTEBOOK_IDEAS.map((idea) => <Button key={idea} kind="quiet" onClick={() => setWords(idea)}>{idea}</Button>)}
      </div>
    </Dialog>
  );
}
