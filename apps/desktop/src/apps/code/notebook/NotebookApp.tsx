/**
 * Notebook: Jupyter-style pages of text, code and what the code gave back (tables, charts, figures). Notebooks are
 * `.ipynb` files in `notebooks/<folder>/<name>.ipynb`, so they open in Jupyter or VS Code as they are. Code cells run
 * in the person's own Python or Node.js (Mobius installs nothing), in the notebook's folder, so files beside it can be
 * read; SQL cells (`%%sql <database>`) read the person's databases, and `%%sql sheet:<workbook>` a workbook's sheets. A table can be shown as a chart.
 */
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { NotebookVar } from '@mobius/shared';
import { NotesSidebar, newItemIn, startPage } from '../../../common/library/NotesSidebar';
import { NOTEBOOK_WORDS } from '../../../common/people/guest-words';
import { EmptyState } from '../../../common/basics/EmptyState';
import { BarsPreview } from '../../../common/library/StartChoices';
import { NOTEBOOK_STARTS } from './notebook-starts';
import { useUndo } from '../../../common/basics/useUndo';
import { useUndoKeys } from '../../../common/basics/undo-keys';
import type { NotesState } from '../../../common/library/useNotes';
import { AppMenu, BAR_ICONS, barIcon, Button, Dialog, OneBarEnd, OneBarTools, OneTool, Segmented, ToolbarControls, ToolbarUndoFrom, useOneBar, type MenuEntry } from '../../../ui';
import { LANG_NAMES, NotebookCells, type NotebookControls, type NotebookRunner, type NotebookSql, SHEET_SQL } from './Notebook';
import { notebookFind, notebookHeadings, notebookOutline, notebookReplace, parseNotebook, serializeNotebook, withoutOutputs, type NbLang } from '../code-notebook';
import { exportName, mathOf, notebookHtml, notebookScript } from './notebook-export';
import { FindReplaceDialog } from '../../../common/pages/FindReplace';
import { onFindKey } from '../../../ui/find-box';
import '../code.css';
import './notebook-app.css';

export function NotebookSidebar(props: { notebooks: NotesState; pin: ReactNode; changed?: ReadonlySet<string>; starts?: readonly import('../../../common/library/SideNew').Start[]; onStart?: (prompt: string) => void }) {
  const { notebooks, ...rest } = props;
  return <NotesSidebar notes={notebooks} words={NOTEBOOK_WORDS} {...rest} />;
}

/** What Mobius is asked when the person says what the notebook should find out or do. */
export function notebookPrompt(words: string, outline: string, databases: readonly string[], workbooks: readonly string[] = []): string {
  return [
    `Work in this notebook: "${words.trim()}".`,
    'Read skills.read app:notebook for the format, then add or change cells in the .ipynb file: Markdown cells that say what each step does, and code cells the person runs (Shift+Enter, or Run all). Keep cells short, one step each, and keep the ids of cells you leave alone.',
    databases.length ? `SQL cells start with %%sql <database> and read one of these databases: ${databases.join(', ')}.` : '',
    workbooks.length ? `A SQL cell that starts with %%sql sheet:<workbook> reads a workbook from Sheets: each sheet is a table named as the sheet, its first row the column names, and "Sheet!A1:D40" is a table of that range alone. Workbooks: ${workbooks.join(', ')}.` : '',
    `The notebook now:\n${outline.slice(0, 12_000)}`,
  ].filter(Boolean).join('\n');
}
export const NOTEBOOK_IDEAS = [
  'Load the CSV beside this notebook and show a summary of each column',
  'Chart the totals by month from my database',
  'Explain what each cell does in a Markdown cell above it',
  'Find the rows that look wrong and say why',
];

/** Hands a file to the person (it lands in Downloads), as Calendar's export does. */
function download(name: string, text: string, type: string): void {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
const VARS_KEY = 'mobius.notebook.variables';
const CONTENTS_KEY = 'mobius.notebook.contents';
/** The person's workbooks in Sheets, by name, for `%%sql sheet:<workbook>`. */
async function workbooks(): Promise<string[]> {
  const got = await window.mobius.sheets?.list().catch(() => null);
  return Array.isArray(got) ? got.map((w) => w.name) : [];
}

const LANGS: readonly NbLang[] = ['python', 'javascript'];
const RUN_ICON = barIcon('M6.500 4.500v11l9-5.500z');
const STOP_ICON = barIcon('M6 6h8v8H6z');

export function NotebookView({ notebooks: notes, onAsk }: { notebooks: NotesState; onAsk?: (prompt: string) => void }) {
  const path = notes.page?.path ?? null;
  const [asking, setAsking] = useState(false);
  const [finding, setFinding] = useState(false);
  const [showVars, setShowVars] = useState(() => localStorage.getItem(VARS_KEY) === '1');
  const [vars, setVars] = useState<NotebookVar[]>([]);
  const [showContents, setShowContents] = useState(() => localStorage.getItem(CONTENTS_KEY) === '1');
  const toggleContents = () => setShowContents((on) => { localStorage.setItem(CONTENTS_KEY, on ? '0' : '1'); return !on; });
  const toggleVars = () => setShowVars((on) => { localStorage.setItem(VARS_KEY, on ? '0' : '1'); return !on; });
  // The kernel's variables, asked after each run while the panel is open (never starting a kernel).
  const refreshVars = useCallback(() => {
    if (!path || !showVars) return;
    void window.mobius.notebooks?.vars(path).then((got) => { if ('vars' in got && !got.busy) setVars(got.vars); }).catch(() => undefined);
  }, [path, showVars]);
  useEffect(() => { setVars([]); refreshVars(); }, [refreshVars]);
  const [databases, setDatabases] = useState<string[]>([]);
  const [books, setBooks] = useState<string[]>([]);
  const history = useUndo('notebook', path, notes.text, notes.edit);
  useUndoKeys('.notebook-view', () => history.undo(), () => history.redo());
  // The databases SQL cells can read, for the Ask dialog and a cell's "which database?".
  useEffect(() => { void window.mobius.databases?.list().then((l) => setDatabases(l.map((d) => d.name))).catch(() => setDatabases([])); }, [path]);
  useEffect(() => { if (window.mobius.sheets?.sql) void workbooks().then(setBooks); }, [path]);
  // A notebook's kernel ends when another notebook opens or the app closes.
  useEffect(() => () => { if (path) void window.mobius.notebooks?.stop(path); }, [path]);

  const runner = useMemo<NotebookRunner | null>(() => {
    const api = window.mobius.notebooks;
    if (!api || !path) return null;
    return { run: (code, lang) => api.run(path, lang, code), stop: () => { void api.stop(path); } };
  }, [path]);
  const sql = useMemo<NotebookSql | undefined>(() => {
    const db = window.mobius.databases;
    const sheets = window.mobius.sheets;
    if (!db?.read && !sheets?.sql) return undefined;
    return {
      names: async () => [...(db?.read ? (await db.list()).map((d) => d.name) : []), ...(sheets?.sql ? await workbooks() : []).map((w) => `${SHEET_SQL}${w}`)],
      read: (name, q) => name.startsWith(SHEET_SQL) ? sheets!.sql!(name.slice(SHEET_SQL.length), q) : db!.read!(name, q),
    };
  }, []);

  const one = useOneBar();
  // Ctrl+F finds across the cells; inside a cell's code, the code's own find bar answers first.
  const canFind = !!notes.page;
  useEffect(() => (canFind ? onFindKey(() => document.querySelector('.notebook-view'), () => setFinding(true)) : undefined), [canFind]);

  if (!notes.page || !path) {
    return (
      <section className="notebook-view notebook-empty-view" aria-label="Notebook">
        <EmptyState waiting={!notes.arrived} app="notebook" label="No notebook open" title={notes.notebooks.some((n) => n.pages.length) ? 'No notebook open' : 'No notebooks yet'} line="Notes, code and charts that run: Python, JavaScript or SQL on your databases and sheets, with tables and charts under each cell." action={{ label: 'New notebook', run: () => newItemIn(notes, null, NOTEBOOK_WORDS.defaultGroup), keys: 'Ctrl+N' }}
          starts={NOTEBOOK_STARTS.map((s) => ({ id: s.id, name: s.name, preview: <BarsPreview bars={s.bars} />, run: () => void startPage(notes, { id: s.id, name: s.name, title: s.name, content: s.content }, NOTEBOOK_WORDS.defaultGroup ?? 'Notebooks') }))} />
      </section>
    );
  }
  const parsed = parseNotebook(notes.text);
  const title = notes.page.title;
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
      { label: 'Add known answers', run: () => c.add('known') },
      { label: 'Find and replace…', separated: true, disabled: !parsed, run: () => setFinding(true) },
      { label: 'Clear all outputs', disabled: !parsed?.cells.some((x) => x.outputs.length || x.count !== null), run: () => { if (parsed) onText(serializeNotebook(withoutOutputs(parsed)), 'step'); } },
      { label: showVars ? 'Hide variables' : 'Show variables', run: toggleVars },
      { label: showContents ? 'Hide contents' : 'Show contents', run: toggleContents },
      { label: `Export as ${c.lang === 'javascript' ? 'JavaScript (.js)' : 'Python (.py)'}`, separated: true, disabled: !parsed, run: () => { if (!parsed) return; const out = notebookScript(parsed, title); download(exportName(title, out.ext), out.text, 'text/plain'); } },
      { label: 'Export as web page (.html)', disabled: !parsed, run: () => { if (parsed) void mathOf(parsed).then((math) => download(exportName(title, 'html'), notebookHtml(parsed, title, math), 'text/html')); } },
    ];
    const exports = menu.filter((m) => m.label.startsWith('Export'));
    return (
      <>
        <ToolbarUndoFrom undo={() => history.undo()} redo={() => history.redo()} canUndo={history.canUndo} canRedo={history.canRedo} />
        {one && <>
          <OneBarTools app="notebook" add={[{ label: 'Code cell', run: () => c.add('code') }, { label: 'SQL cell', run: () => c.add('sql') }, { label: 'Text cell', run: () => c.add('markdown') }, { label: 'Known answers', run: () => c.add('known') }]}
            fixed={[c.busy ? { label: 'Stop', icon: STOP_ICON, run: c.stop } : { label: 'Run all', title: 'Run every cell, top to bottom', icon: RUN_ICON, run: c.runAll }]}
            groups={[[
              { label: 'Contents', title: 'Contents: go to a heading', icon: BAR_ICONS.list, pressed: showContents, run: toggleContents },
              { label: 'Variables', title: 'Variables: what each name holds now', icon: BAR_ICONS.table, pressed: showVars, run: toggleVars },
            ]]}
            name={[
              ...LANGS.map((l) => ({ label: `Write in ${LANG_NAMES[l]}`, checked: c.lang === l, run: () => c.setLang(l) })),
              { label: `Restart ${LANG_NAMES[c.lang]}`, separated: true, disabled: c.busy, run: c.restart },
              ...menu.filter((m) => m.label.startsWith('Find') || m.label.startsWith('Clear')),
              ...(onAsk ? [{ label: 'Notebook with Mobius…', separated: true, run: () => setAsking(true) }] : []),
            ]}
            tools={[{ label: 'Notebook', entries: [{ label: 'Run all', disabled: c.busy, run: c.runAll }, ...menu.filter((m) => /^(Stop|Show|Hide)/.test(m.label))] }, { label: 'Share', entries: exports.map((m) => ({ ...m, separated: false })) }]} />
          <OneBarEnd last><OneTool align="end" tool={{ label: 'Share', title: 'Share: export the notebook', icon: BAR_ICONS.share, menu: exports.map((m) => ({ ...m, separated: false })) }} /></OneBarEnd>
        </>}
        {!one && <>
        <AppMenu label="Notebook" entries={menu} />
        <ToolbarControls label="Run">
          <button type="button" className="strip-btn bar-tool-btn" disabled={c.busy} title="Run every cell, top to bottom" onClick={c.runAll}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M6 4.5v11l9-5.5z" /></svg><span>Run all</span></button>
          {c.busy
            ? <button type="button" className="strip-btn bar-text-btn" onClick={c.stop}>Stop</button>
            : <button type="button" className="strip-btn bar-text-btn" title={`Start ${LANG_NAMES[c.lang]} again, the notebook's variables cleared`} onClick={c.restart}>Restart</button>}
        </ToolbarControls>
        <ToolbarControls label="Add">
          <button type="button" className="strip-btn bar-tool-btn" title="A cell of code, at the end" onClick={() => c.add('code')}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 4v12M4 10h12" /></svg><span>Code</span></button>
          <button type="button" className="strip-btn bar-tool-btn" title="A query on one of your databases or workbooks, read-only" onClick={() => c.add('sql')}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 4v12M4 10h12" /></svg><span>SQL</span></button>
          <button type="button" className="strip-btn bar-tool-btn" title="A cell of Markdown text" onClick={() => c.add('markdown')}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 4v12M4 10h12" /></svg><span>Text</span></button>
        </ToolbarControls>
        <ToolbarControls label="Language">
          <Segmented<NbLang> label="Language" value={c.lang} onChange={c.setLang} choices={[{ value: 'python', label: 'Python' }, { value: 'javascript', label: 'JavaScript' }]} />
        </ToolbarControls>
        <ToolbarControls label="Show">
          <button type="button" className="strip-btn bar-text-btn" disabled={!parsed} title="Find and replace text in every cell" onClick={() => setFinding(true)}>Find</button>
          <button type="button" className="strip-btn bar-text-btn" aria-pressed={showContents} title="The notebook's headings: go to a part" onClick={toggleContents}>Contents</button>
          <button type="button" className="strip-btn bar-text-btn" aria-pressed={showVars} title="The notebook's variables: names, types, sizes and values" onClick={toggleVars}>Variables</button>
        </ToolbarControls>
        {onAsk && <ToolbarControls label="Mobius">
          <button type="button" className="strip-btn bar-text-btn" title="Say what to find out or do; Mobius writes the cells" onClick={() => setAsking(true)}>With Mobius…</button>
        </ToolbarControls>}
        </>}
      </>
    );
  };
  return (
    <section className="notebook-view" aria-label={`Notebook: ${notes.page.title}`}>
      <div className="notebook-main">
        {showContents && parsed && <ContentsPanel headings={notebookHeadings(parsed)} onClose={toggleContents} />}
        <NotebookCells text={notes.text} path={path} file={`notebooks/${path}`} onText={onText} runner={runner} sql={sql} controls={controls} onRan={refreshVars} />
        {showVars && <VariablesPanel vars={vars} onClose={toggleVars} />}
      </div>
      {finding && parsed && (
        <FindReplaceDialog description="Text in every cell of this notebook, code and text. Outputs stay as the last run left them." unit={['cell', 'cells']}
          search={(find, matchCase) => notebookFind(parsed, find, matchCase).map((f) => ({ key: String(f.cell), label: parsed.cells[f.cell]!.source.trim().split('\n')[0]!.slice(0, 60), where: `Cell ${f.cell + 1}`, count: f.count }))}
          onReplace={(find, repl, matchCase) => { onText(serializeNotebook(notebookReplace(parsed, find, repl, matchCase).nb), 'step'); setFinding(false); }}
          onShow={(key) => { setFinding(false); const el = document.querySelector<HTMLElement>(`.notebook-view .nb-cells > li:nth-child(${Number(key) + 1})`); el?.scrollIntoView({ block: 'center' }); el?.focus({ preventScroll: true }); }}
          onClose={() => setFinding(false)} />
      )}
      <AskDialog open={asking} onOpenChange={setAsking} onAsk={(words) => {
        setAsking(false);
        if (parsed) onAsk?.(notebookPrompt(words, notebookOutline(parsed), databases, books));
      }} />
    </section>
  );
}

/** The notebook's headings, as Jupyter's Table of Contents: choosing one brings its cell into view and chooses it. */
function ContentsPanel({ headings, onClose }: { headings: readonly { cell: number; level: number; text: string }[]; onClose: () => void }) {
  const go = (cell: number) => {
    const el = document.querySelector<HTMLElement>(`.notebook-view .nb-cells > li:nth-child(${cell + 1})`);
    el?.scrollIntoView({ block: 'start', behavior: 'smooth' });
    el?.focus({ preventScroll: true });
  };
  const top = Math.min(...headings.map((h) => h.level));
  return (
    <nav className="notebook-vars notebook-contents" aria-label="Contents">
      <header><span>Contents</span><button type="button" className="strip-btn" aria-label="Hide contents" title="Hide" onClick={onClose}>×</button></header>
      {headings.length === 0 ? <p className="notebook-vars-empty">No headings yet. Start a line of a text cell with # to make one.</p> : (
        <ol>
          {headings.map((h, i) => (
            <li key={i} style={{ paddingLeft: `calc(${h.level - top} * var(--sp-3))` }}>
              <button type="button" onClick={() => go(h.cell)}>{h.text}</button>
            </li>
          ))}
        </ol>
      )}
    </nav>
  );
}

/** The notebook's variables, as VS Code's Jupyter Variables view: what each name holds now. */
function VariablesPanel({ vars, onClose }: { vars: readonly NotebookVar[]; onClose: () => void }) {
  return (
    <aside className="notebook-vars" aria-label="Variables">
      <header><span>Variables</span><button type="button" className="strip-btn" aria-label="Hide variables" title="Hide" onClick={onClose}>×</button></header>
      {vars.length === 0
        ? <p className="notebook-vars-empty">No variables yet. Run a cell, and the names it makes show here.</p>
        : (
          <table aria-label="The notebook's variables">
            <thead><tr><th scope="col">Name</th><th scope="col">Type</th><th scope="col">Size</th><th scope="col">Value</th></tr></thead>
            <tbody>{vars.map((v) => <tr key={v.name}><td className="nb-var-name">{v.name}</td><td>{v.type}</td><td>{v.size}</td><td className="nb-var-value" title={v.value}>{v.value}</td></tr>)}</tbody>
          </table>
        )}
    </aside>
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
