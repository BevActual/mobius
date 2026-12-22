/**
 * Forms (docs/design/new-apps.md): surveys, sign-ups, quizzes, checklists and inspections. A form is
 * `forms/<folder>/<form>.json` (forms-format.ts); its answers are one CSV beside it (`<form> files/answers.csv`), a row
 * an answer, and may also go on to a Sheets sheet or a Database table. Build it in Edit, fill it in Mobius in Fill, read
 * what came back in Answers. "Save as a web page" makes one HTML file that works anywhere with no server: whoever fills
 * it in sends back a small answer file, and "Bring in answers" adds it.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { NotesSidebar, newItemIn, startPage, type SidebarWords } from './NotesSidebar';
import { EmptyState } from './EmptyState';
import { FormPreview } from './StartChoices';
import type { NotesState } from './useNotes';
import { useUndo } from './useUndo';
import { useUndoKeys } from './undo-keys';
import { AppMenu, BAR_ICONS, Button, Checkbox, Dialog, Menu, OneBarEnd, OneBarTools, OneTool, OverViews, Segmented, ToolbarControls, useOneBar, ToolbarUndoFrom, type MenuEntry } from './ui';
import {
  FORM_TEMPLATES, KIND_WORDS, KINDS, TIME, addAnswers, blankQuestion, hasChoices, pollStarter, sayOn, timeOf, timeWords, withSay, type Say, columnsOf, isRight, keptName, optionsOf, parseForm, pathOf, problems, readAnswerFile, readAnswers, rowOf,
  CHECK_WORDS, answersWhere, checksFor, filterable, scaleEnds, score, shuffled, stamp, summarise, type Check, type CheckKind, writeCsv, writeForm, type Answers, type Form, type Kind, type Question, type Send, type Summary, type Table,
} from './forms-format';
import { formPage } from './forms-html';
import './forms-app.css';

export const FORMS_WORDS: SidebarWords = {
  app: 'Forms', group: 'folder', groups: 'Folders', item: 'form', items: 'forms', defaultGroup: 'Forms',
  about: 'A form is its questions; the answers are kept beside it as a CSV, a row an answer, so they open in Sheets. A form can also send each answer to a sheet or a database table.',
};

export function FormsSidebar(props: { forms: NotesState; pin: ReactNode; changed?: ReadonlySet<string>; starts?: readonly import('./SideNew').Start[]; onStart?: (prompt: string) => void }) {
  const { forms, ...rest } = props;
  return <NotesSidebar notes={forms} words={FORMS_WORDS} {...rest} />;
}

type View = 'edit' | 'fill' | 'answers';
const EMPTY: Table = { columns: [], rows: [] };
/** What a first form can start from: the two templates most asked for, and finding a time to meet. */
const FORM_STARTS = (): { id: string; name: string; form: Form }[] => [
  ...FORM_TEMPLATES.filter((t) => t.id === 'event' || t.id === 'feedback').map((t) => ({ id: t.id, name: t.name, form: t.form() })),
  { id: 'times', name: 'Meeting times', form: pollStarter('times') },
];

/** What Mobius is asked when the person says what they want, with what it needs to start. */
export function formsPrompt(words: string, path: string, form: Form, answers: Table): string {
  const stem = path.replace(/\.json$/, '');
  return [
    `Help with this form: "${words.trim()}".`,
    `Read skills.read app:forms for the format. The form is forms/${path}; its answers are in forms/${stem} files/answers.csv (${answers.rows.length} so far, never change them).`,
    `It has ${form.questions.length} question${form.questions.length === 1 ? '' : 's'}${form.quiz ? ' and is a quiz' : ''}.`,
    'Change only what is asked. Keep the ids of questions you leave alone; new questions get new ids.',
  ].join('\n');
}
export const FORMS_IDEAS = [
  'Write the questions for an event sign-up',
  'Make this a quiz with the right answers',
  'Sum up what people answered',
  'Add a branch: skip the details if they answer No',
];

const Icon = ({ children }: { children: ReactNode }) => <svg viewBox="0 0 20 20" aria-hidden="true">{children}</svg>;

export function FormsView({ forms: notes, onAsk }: { forms: NotesState; onAsk?: (prompt: string) => void }) {
  const path = notes.page?.path ?? null;
  const parsed = useMemo(() => parseForm(notes.text), [notes.text]);
  const form = 'form' in parsed ? parsed.form : null;
  const [view, setView] = useState<View>('edit');
  const [chosen, setChosen] = useState<string | null>(null);
  const [answers, setAnswers] = useState<Table | null>(null);
  const [asking, setAsking] = useState(false);
  const [sending, setSending] = useState(false);
  const [presenting, setPresenting] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [putBack, setPutBack] = useState<Table | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const answersNow = useRef(answers);
  answersNow.current = answers;
  const lastEdit = useRef<string | null>(null);

  const load = useCallback(async (p: string) => {
    const r = await window.mobius.forms?.answers(p);
    setAnswers(r && 'text' in r ? readAnswers(r.text) : EMPTY);
  }, []);
  useEffect(() => { setChosen(null); setAnswers(null); setNote(null); lastEdit.current = null; if (path) void load(path); }, [path, load]);
  useEffect(() => {
    if (!path) return undefined;
    const stem = path.replace(/\.json$/, '');
    return window.mobius.forms?.onChanged((c) => {
      if (c.by === 'person' || !c.path) return;
      if (c.path === path || c.path.startsWith(`${stem} files/`)) void load(path);
    });
  }, [path, load]);
  useEffect(() => { if (!note) return undefined; const t = setTimeout(() => setNote(null), 5000); return () => clearTimeout(t); }, [note]);

  const history = useUndo('forms', path, notes.text, notes.edit);
  /** One change to the form. `typing` names the field being typed in, so a run of keys is one step of Undo. */
  const change = useCallback((next: Form, typing?: string) => {
    const text = writeForm(next);
    if (text === notes.text) return;
    history.record(notes.text, text, !!typing && typing === lastEdit.current);
    lastEdit.current = typing ?? null;
    notes.edit(text);
  }, [notes, history]);
  const one = useOneBar();
  useUndoKeys('.forms-view', () => { lastEdit.current = null; history.undo(); }, () => { lastEdit.current = null; history.redo(); });

  if (!notes.page || !path) {
    return (
      <section className="forms-view forms-empty-view" aria-label="Forms">
        <EmptyState waiting={!notes.arrived} app="forms" label="No form open" title={notes.notebooks.some((n) => n.pages.length) ? 'No form open' : 'No forms yet'} line="Build a survey, a sign-up, a quiz or a checklist. Fill it in here, or save it as a web page anyone can fill in." action={{ label: 'New form', run: () => newItemIn(notes, null, FORMS_WORDS.defaultGroup), keys: 'Ctrl+N' }}
          starts={FORM_STARTS().map((s) => ({ id: s.id, name: s.name, preview: <FormPreview title={s.name} questions={s.form.questions.map((q) => ({ title: q.title, choices: q.kind === 'times' ? q.choices?.map(timeWords) : optionsOf(q) }))} />,
            run: () => void startPage(notes, { id: s.id, name: s.name, title: s.name, content: writeForm(s.form) }, FORMS_WORDS.defaultGroup ?? 'Forms') }))} />
      </section>
    );
  }
  if (!form) return <section className="forms-view" aria-label="Forms"><p className="forms-problem" role="alert">{'problem' in parsed ? parsed.problem : 'This form could not be read.'}</p></section>;
  const title = notes.page.title;
  const table = answers ?? EMPTY;

  const add = (kind: Kind) => {
    const q = blankQuestion(form, kind);
    const at = chosen ? form.questions.findIndex((x) => x.id === chosen) + 1 : form.questions.length;
    const questions = [...form.questions];
    questions.splice(at || questions.length, 0, q);
    change({ ...form, questions });
    setChosen(q.id);
    setView('edit');
  };

  /** Writes the answers file and sends the new rows on, if the form sends them anywhere. */
  /** Keeps a file someone attached with the form's files; gives the name it was kept under. */
  const keepFile = async (name: string, data: string): Promise<string> => {
    const r = await window.mobius.forms?.keep(path, name, data);
    if (r && 'name' in r && typeof r.name === 'string') return r.name;
    setNote(`Could not keep ${name}${r && 'message' in r ? `: ${r.message}` : '.'}`);
    return name;
  };
  const keepAnswers = async (rows: string[][]): Promise<number> => {
    const { table: next, added } = addAnswers(answersNow.current ?? EMPTY, form, rows);
    if (!added) return 0;
    setAnswers(next);
    const r = await window.mobius.forms?.setAnswers(path, writeCsv([next.columns, ...next.rows]));
    if (r && 'ok' in r && r.ok === false) { setNote(`Could not save the answers: ${'message' in r ? r.message : ''}`); return 0; }
    if (form.send) {
      const why = await sendOn(form.send, next, next.rows.slice(-added));
      if (why) setNote(why);
    }
    return added;
  };

  /** Takes one answer out of the answers file; Undo (in the note) puts it back. */
  const writeAnswers = async (next: Table): Promise<boolean> => {
    setAnswers(next);
    const r = await window.mobius.forms?.setAnswers(path, writeCsv([next.columns, ...next.rows]));
    if (r && 'ok' in r && r.ok === false) { setNote(`Could not save the answers: ${'message' in r ? r.message : ''}`); return false; }
    return true;
  };
  const deleteAnswer = async (row: string[]) => {
    const before = answersNow.current ?? EMPTY;
    const next = { columns: before.columns, rows: before.rows.filter((r) => r !== row) };
    if (next.rows.length === before.rows.length) return;
    if (await writeAnswers(next)) { setPutBack(before); setNote('Deleted one answer.'); }
  };

  const submit = async (given: Answers, attached: Record<string, File>): Promise<void> => {
    const when = stamp();
    const final: Answers = { ...given };
    for (const [id, file] of Object.entries(attached)) {
      if (!pathOf(form, given).some((q) => q.id === id)) continue;
      final[id] = await keepFile(keptName(when, file.name), await base64(file));
    }
    await keepAnswers([rowOf(form, final, when)]);
  };

  const bringIn = async (list: FileList | null) => {
    if (!list?.length) return;
    let read = 0; let bad = 0;
    const rows: string[][] = [];
    for (const f of Array.from(list)) {
      if (f.size > 40 * 1024 * 1024) { bad += 1; continue; }
      const got = readAnswerFile(await f.text());
      if (!got) { bad += 1; continue; }
      read += 1;
      const when = got.submitted || stamp(new Date(f.lastModified));
      const a: Answers = { ...got.answers };
      for (const [id, file] of Object.entries(got.files ?? {})) if (typeof a[id] === 'string') a[id] = keptName(when, file.name);
      // A file comes in once: the same answer file brought in again finds its row already here, and keeps nothing.
      if (addAnswers(answersNow.current ?? EMPTY, form, [rowOf(form, a, when)]).added) {
        for (const [id, file] of Object.entries(got.files ?? {})) if (typeof a[id] === 'string') a[id] = await keepFile(keptName(when, file.name), file.data);
      }
      rows.push(rowOf(form, a, when));
    }
    const added = rows.length ? await keepAnswers(rows) : 0;
    setNote([
      read ? `Brought in ${added} answer${added === 1 ? '' : 's'}${read > added ? ` (${read - added} already here)` : ''}.` : '',
      bad ? `${bad} file${bad === 1 ? ' was' : 's were'} not a form's answers.` : '',
    ].filter(Boolean).join(' '));
    setView('answers');
  };

  /** The meeting time a poll picked, put in Calendar (the first calendar) with the poll's name. */
  const addEvent = async (q: Question, time: string) => {
    const cal = window.mobius.calendar;
    const names = await cal?.calendars();
    const into = names && Array.isArray(names) ? names[0] : undefined;
    if (!cal || !into) { setNote('There is no calendar to add it to.'); return; }
    const start = new Date(Number(time.slice(0, 4)), Number(time.slice(5, 7)) - 1, Number(time.slice(8, 10)), Number(time.slice(11, 13)), Number(time.slice(14, 16)));
    const end = new Date(start.getTime() + (q.minutes ?? 60) * 60_000);
    const r = await cal.add(into, { title, start: time, end: timeOf(end) });
    setNote(r && 'id' in r ? `Added ${title} to ${into}, ${timeWords(time)}.` : `Could not add it to Calendar${r && 'message' in r ? `: ${r.message}` : '.'}`);
  };

  const saveWebPage = async () => {
    const r = await window.mobius.forms?.export?.(path, 'html', formPage(title, form));
    if (!r || 'ok' in r) { setNote(`Could not save the page${r && 'message' in r ? `: ${r.message}` : '.'}`); return; }
    setNote(`Saved ${r.saved}. Send it to anyone: their answers come back as a file to bring in.`);
  };

  const menu: MenuEntry[] = [
    ...(onAsk ? [{ label: 'Forms with Mobius…', run: () => setAsking(true) }] : []),
    { label: 'Save as a web page', run: () => void saveWebPage(), separated: !!onAsk },
    { label: 'Bring in answers…', run: () => picker.current?.click() },
    { label: 'Send answers to…', run: () => setSending(true) },
    { label: 'Show results to whoever answers', checked: !!form.poll, run: () => change(form.poll ? (({ poll: _p, ...rest }) => rest)(form) as Form : { ...form, poll: true }), separated: true },
    { label: form.quiz ? 'Make it a plain form' : 'Make it a quiz', run: () => change(form.quiz ? (({ quiz: _q, ...rest }) => rest)(form) as Form : { ...form, quiz: true }), separated: true },
  ];
  const shares: MenuEntry[] = [{ label: 'Save as a web page', run: () => void saveWebPage() }, { label: 'Send answers to…', run: () => setSending(true) }];
  const kinds: MenuEntry[] = KINDS.map((k) => ({ label: KIND_WORDS[k], run: () => add(k), separated: k === 'section' }));
  const folder = path.split('/')[0] ?? FORMS_WORDS.defaultGroup ?? 'Forms';
  const newPoll = (kind: 'one' | 'times' | 'rank', name: string) => void notes.createPage(folder, name, writeForm(pollStarter(kind))).then((made) => { if (made) setView('edit'); });
  const templates: MenuEntry[] = FORM_TEMPLATES.map((t) => ({ label: t.name, detail: t.line, run: () => void notes.createPage(folder, t.name, writeForm(t.form())).then((made) => { if (made) setView('edit'); }) }));
  const polls: MenuEntry[] = [
    { label: 'Quick poll', detail: 'One question; everyone sees the results', run: () => newPoll('one', 'Poll') },
    { label: 'Meeting times', detail: 'Offer times; each person says Yes, If need be or No', run: () => newPoll('times', 'Meeting times') },
    { label: 'Ranking', detail: 'Put choices in order; the points pick a winner', run: () => newPoll('rank', 'Ranking') },
  ];

  const views = <Segmented<View> label="Show" value={view} onChange={setView} choices={[{ value: 'edit', label: 'Edit' }, { value: 'fill', label: 'Fill in' }, { value: 'answers', label: `Answers${table.rows.length ? ` ${table.rows.length}` : ''}` }]} />;
  return (
    <section className="forms-view" aria-label={`Forms: ${title}`}>
      <ToolbarUndoFrom undo={() => { lastEdit.current = null; history.undo(); }} redo={() => { lastEdit.current = null; history.redo(); }} />
      {one && <>
        <OneBarTools app="forms" add={kinds.map((k) => ({ ...k, run: () => { setView('edit'); k.run(); } }))} name={[
          { label: 'Bring in answers…', run: () => picker.current?.click() },
          ...menu.filter((m) => m.checked !== undefined || /quiz|plain form/.test(m.label)).map((m, i) => ({ ...m, separated: i === 0 })),
          ...templates.map((t, i) => ({ label: `New from ${t.label}`, run: t.run, separated: i === 0 })),
          ...polls.map((t) => ({ label: `New poll: ${t.label}`, run: t.run })),
          ...(onAsk ? [{ label: 'Forms with Mobius…', run: () => setAsking(true), separated: true }] : []),
        ]} tools={[{ label: 'Share', entries: shares }]} />
        <OneBarEnd last><OneTool align="end" tool={{ label: 'Share', title: 'Share: a page to fill in, and where answers go', icon: BAR_ICONS.share, menu: shares }} /></OneBarEnd>
      </>}
      {!one && <>
      <ToolbarControls label="Add">
        <Menu label="Add a question" entries={kinds}
          trigger={<button type="button" className="strip-btn bar-tool-btn" title="Add a question after the one chosen"><Icon><path d="M10 4v12M4 10h12" /></Icon><span>Question</span></button>} />
        <Menu label="New from a template" entries={templates}
          trigger={<button type="button" className="strip-btn bar-tool-btn" title="Start a new form from a template: event sign-up, feedback, job application, inspection, contact"><Icon><path d="M5 3.5h7l3 3v10H5z" /><path d="M12 3.5v3h3M7.5 10h5M7.5 13h5" /></Icon><span>Template</span></button>} />
        <Menu label="New poll" entries={polls}
          trigger={<button type="button" className="strip-btn bar-tool-btn" title="Start a new poll: a quick question, meeting times, or a ranking"><Icon><path d="M4 16V9M8.5 16V5M13 16v-5M17 16H3" /></Icon><span>Poll</span></button>} />
        <button type="button" className="strip-btn bar-tool-btn" title="Save the form as one web page anyone can fill in, with no server" onClick={() => void saveWebPage()}>
          <Icon><path d="M3.5 5.5h13v10h-13z" /><path d="M3.5 8h13M6 6.8h.01M8 6.8h.01" /></Icon><span>Web page</span>
        </button>
        <button type="button" className="strip-btn bar-tool-btn" title="Bring in answer files sent back from the form's web page" onClick={() => picker.current?.click()}>
          <Icon><path d="M10 3v9M6 8.5 10 12.5l4-4M4 15.5h12" /></Icon><span>Bring in</span>
        </button>
      </ToolbarControls>
      <ToolbarControls label="Show" place="view">
        {views}
      </ToolbarControls>
      {onAsk && <ToolbarControls label="Mobius">
        <button type="button" className="strip-btn bar-text-btn" title="Say what the form is for; Mobius writes or changes the questions, or sums up the answers" onClick={() => setAsking(true)}>With Mobius…</button>
      </ToolbarControls>}
      <AppMenu label="Forms" entries={menu} />
      </>}
      <input ref={picker} type="file" hidden multiple aria-label="Answer files to bring in" accept=".json,application/json" onChange={(e) => { void bringIn(e.target.files); e.target.value = ''; }} />

      <div className="forms-main">
        {one && <OverViews>{views}</OverViews>}
        {view === 'edit' ? <Editor form={form} title={title} chosen={chosen} onChoose={setChosen} onChange={change} onAdd={add} />
          : view === 'fill' ? <Fill key={path} form={form} title={title} onSubmit={submit} results={table} onAddEvent={addEvent} />
          : <AnswersView form={form} table={table} loading={answers === null} onSend={() => setSending(true)} onFill={() => setView('fill')} onSave={() => void saveWebPage()} onPresent={() => setPresenting(true)} onAddEvent={addEvent} onDelete={(row) => void deleteAnswer(row)} />}
      </div>
      {note && <p className="forms-note" role="status">{note}{putBack && note === 'Deleted one answer.' && <button type="button" className="forms-note-undo" onClick={() => { const t = putBack; setPutBack(null); setNote(null); void writeAnswers(t); }}>Undo</button>}</p>}
      {presenting && <Present form={form} title={title} table={table} onClose={() => setPresenting(false)} />}

      <AskDialog open={asking} onOpenChange={setAsking} onAsk={(words) => { setAsking(false); onAsk?.(formsPrompt(words, path, form, table)); }} />
      {sending && <SendDialog form={form} title={title} onClose={() => setSending(false)} onSave={async (send) => {
        setSending(false);
        const { send: _old, ...rest } = form;
        change(send ? { ...rest, send } : rest);
        if (send && table.rows.length) { const why = await sendOn(send, table, table.rows, true); setNote(why ?? `Sent ${table.rows.length} answer${table.rows.length === 1 ? '' : 's'} on.`); }
      }} />}
    </section>
  );
}

async function base64(file: File): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/** A cell as Sheets should keep it: words that start like a formula stay words. */
const asText = (v: string) => (/^[=+@]/.test(v) ? ` ${v}` : v);
const sqlText = (v: string) => `'${v.replace(/'/g, "''")}'`;
const quoteName = (n: string) => `"${n.replace(/"/g, '""')}"`;

/**
 * Sends answers on to where the form says. A sheet is written whole from the answers file each time (it mirrors it);
 * a database table is made from the answers the first time, and each new answer is added as a row after that.
 * Gives why it could not, or null.
 */
async function sendOn(send: Send, table: Table, fresh: readonly string[][], first = false): Promise<string | null> {
  if ('sheet' in send) {
    const sheets = window.mobius.sheets;
    if (!sheets) return 'Sheets is not available here.';
    const { workbook, sheet } = send.sheet;
    let read = await sheets.read(workbook, sheet);
    if ('ok' in read && read.ok === false) {
      const books = await sheets.list();
      const has = Array.isArray(books) ? books.find((b) => b.name === workbook) : undefined;
      if (!has) {
        const made = await sheets.createWorkbook(workbook);
        if ('ok' in made) return `Could not make the workbook ${workbook}: ${made.message}`;
        if (made.sheet !== sheet) await sheets.renameSheet(made.name, made.sheet, sheet);
      } else {
        const added = await sheets.addSheet(workbook, sheet);
        if ('ok' in added) return `Could not add the sheet ${sheet}: ${added.message}`;
      }
      read = await sheets.read(workbook, sheet);
      if ('ok' in read) return `Could not open ${workbook} › ${sheet}: ${read.message}`;
    }
    if (!('cells' in read)) return `Could not open ${workbook} › ${sheet}.`;
    const all = [table.columns, ...table.rows];
    const cells = all.flatMap((r, row) => r.map((text, col) => ({ row, col, text: asText(text) })));
    // Cells the answers no longer reach (fewer columns than before) are cleared, so the sheet matches the file.
    for (let row = 0; row < read.cells.length; row += 1) {
      for (let col = 0; col < (read.cells[row]?.length ?? 0); col += 1) {
        if ((row >= all.length || col >= (all[row]?.length ?? 0)) && read.cells[row]![col]) cells.push({ row, col, text: '' });
      }
    }
    const r = await sheets.set(workbook, sheet, cells, null);
    return 'ok' in r && r.ok === false ? `Could not write to ${workbook} › ${sheet}: ${r.message}` : null;
  }
  const db = window.mobius.databases;
  if (!db) return 'Database is not available here.';
  const { name, table: tname } = send.database;
  const dbs = await db.list();
  if (!dbs.some((d) => d.name === name)) {
    const made = await db.create(name);
    if ('ok' in made && made.ok === false) return `Could not make the database ${name}: ${made.message}`;
  }
  const there = await db.query(name, `SELECT count(*) FROM sqlite_schema WHERE type = 'table' AND name = ${sqlText(tname)}`);
  if (!there.ok) return `Could not reach ${name}: ${there.message}`;
  if (Number(there.rows[0]?.[0] ?? 0) === 0) {
    const r = await db.importCsv(name, tname, writeCsv([table.columns, ...table.rows]));
    return r.ok ? null : `Could not make the table ${tname}: ${r.message}`;
  }
  if (first) return `${name} already has a table called ${tname}. Pick a new table name, so the answers are not mixed with other rows.`;
  for (const row of fresh) {
    const r = await db.query(name, `INSERT INTO ${quoteName(tname)} VALUES (${row.map(sqlText).join(', ')})`);
    if (!r.ok) return `Could not add the answer to ${tname} (${r.message}). If the questions changed, send answers to a new table.`;
  }
  return null;
}

// ---- Edit --------------------------------------------------------------------------------------------------------

function Editor({ form, title, chosen, onChoose, onChange, onAdd }: { form: Form; title: string; chosen: string | null; onChoose: (id: string | null) => void; onChange: (f: Form, typing?: string) => void; onAdd: (k: Kind) => void }) {
  const set = (q: Question, typing?: string) => onChange({ ...form, questions: form.questions.map((x) => (x.id === q.id ? q : x)) }, typing ? `${q.id}:${typing}` : undefined);
  const move = (q: Question, by: number) => {
    const i = form.questions.indexOf(q); const j = i + by;
    if (j < 0 || j >= form.questions.length) return;
    const questions = [...form.questions];
    [questions[i], questions[j]] = [questions[j]!, questions[i]!];
    onChange({ ...form, questions });
  };
  const remove = (q: Question) => {
    // Jumps to it go on to the next question instead.
    const questions = form.questions.filter((x) => x.id !== q.id).map((x) => {
      if (!x.go || !Object.values(x.go).includes(q.id)) return x;
      const go = Object.fromEntries(Object.entries(x.go).filter(([, to]) => to !== q.id));
      const { go: _g, ...rest } = x;
      return Object.keys(go).length ? { ...rest, go } : rest;
    });
    onChange({ ...form, questions });
    onChoose(null);
  };
  const copy = (q: Question) => {
    const i = form.questions.indexOf(q);
    const dup = { ...structuredClone(q), id: blankQuestion(form, 'text').id };
    delete dup.go;
    const questions = [...form.questions];
    questions.splice(i + 1, 0, dup);
    onChange({ ...form, questions });
    onChoose(dup.id);
  };
  let n = 0;
  return (
    <div className="forms-page">
      <header className="forms-head">
        <h1 className="forms-title">{title}</h1>
        <textarea className="forms-about" aria-label="What the form is for" rows={2} placeholder="What the form is for (shown under its title)" value={form.description ?? ''}
          onChange={(e) => { const { description: _d, ...rest } = form; onChange(e.target.value ? { ...rest, description: e.target.value } : rest, 'description'); }} />
        {form.quiz && <p className="forms-quiz-line">This form is a quiz: give each question its right answer, and each answer gets a score.</p>}
      </header>
      <ol className="forms-questions" aria-label="Questions">
        {form.questions.map((q, i) => {
          if (q.kind !== 'section') n += 1;
          const open = chosen === q.id;
          return (
            <li key={q.id} className="forms-card" data-open={open || undefined} data-section={q.kind === 'section' || undefined}
              aria-label={q.title || (q.kind === 'section' ? 'Untitled section' : `Question ${n}`)}
              onFocusCapture={() => { if (!open) onChoose(q.id); }} onClick={() => { if (!open) onChoose(q.id); }}>
              {open ? <QuestionEdit form={form} q={q} number={q.kind === 'section' ? null : n} onSet={set} />
                : <QuestionGlance form={form} q={q} number={q.kind === 'section' ? null : n} />}
              {open && (
                <div className="forms-card-foot">
                  <Button kind="quiet" disabled={i === 0} onClick={() => move(q, -1)}>Move up</Button>
                  <Button kind="quiet" disabled={i === form.questions.length - 1} onClick={() => move(q, 1)}>Move down</Button>
                  <Button kind="quiet" onClick={() => copy(q)}>Duplicate</Button>
                  <Button kind="quiet" onClick={() => remove(q)}>Delete</Button>
                  {q.kind !== 'section' && <span className="forms-card-end"><Checkbox label="Required" checked={!!q.required} onChange={(on) => { const { required: _r, ...rest } = q; set(on ? { ...rest, required: true } : rest); }} /></span>}
                </div>
              )}
            </li>
          );
        })}
      </ol>
      <div className="forms-add-row">
        <Menu label="Add a question" entries={KINDS.map((k) => ({ label: KIND_WORDS[k], run: () => onAdd(k), separated: k === 'section' }))}
          trigger={<button type="button" className="forms-add">+ Add a question</button>} />
      </div>
    </div>
  );
}

function QuestionGlance({ form, q, number }: { form: Form; q: Question; number: number | null }) {
  if (q.kind === 'section') return <div className="forms-glance"><h2 className="forms-section-title">{q.title || 'Untitled section'}</h2>{q.help && <p className="forms-help">{q.help}</p>}</div>;
  const jumps = q.go ? Object.entries(q.go) : [];
  const name = (id: string) => (id === 'end' ? 'the end' : form.questions.find((x) => x.id === id)?.title || 'a later question');
  return (
    <div className="forms-glance">
      <p className="forms-glance-title"><span className="forms-num">{number}.</span> {q.title || <em className="forms-faint">Untitled question</em>}{q.required && <span className="forms-req" aria-label="required"> *</span>}</p>
      <p className="forms-glance-kind">{KIND_WORDS[q.kind]}{q.choices?.length ? ` · ${(q.kind === 'times' ? q.choices.map(timeWords) : q.choices).join(q.kind === 'rank' ? ' · ' : ', ')}` : ''}{q.kind === 'times' ? ` · ${q.minutes ?? 60} minutes` : ''}{q.kind === 'scale' ? ` · ${scaleEnds(q).join(' to ')}` : ''}</p>
      {jumps.length > 0 && <p className="forms-glance-kind">{jumps.map(([a, to]) => `If ${a}, go to ${name(to)}`).join(' · ')}</p>}
      {form.quiz && q.answer !== undefined && <p className="forms-glance-kind">Answer: {Array.isArray(q.answer) ? q.answer.join(', ') : q.answer}{q.points !== undefined ? ` · ${q.points} points` : ''}</p>}
    </div>
  );
}

function QuestionEdit({ form, q, number, onSet }: { form: Form; q: Question; number: number | null; onSet: (q: Question, typing?: string) => void }) {
  const later = form.questions.slice(form.questions.indexOf(q) + 1);
  const setKind = (kind: Kind) => {
    const fresh = blankQuestion(form, kind);
    const next: Question = { ...fresh, id: q.id, title: q.title, ...(q.help ? { help: q.help } : {}), ...(q.required && kind !== 'section' ? { required: true } : {}) };
    if ((kind === 'one' || kind === 'many' || kind === 'rank') && q.kind !== 'times' && q.choices?.length) next.choices = q.choices;
    onSet(next);
  };
  const opts = optionsOf(q);
  return (
    <div className="forms-edit">
      <div className="forms-edit-top">
        {number !== null && <span className="forms-num">{number}.</span>}
        <input className="forms-q-title" aria-label={q.kind === 'section' ? "Section's title" : 'Question'} placeholder={q.kind === 'section' ? 'Section title' : 'Question'} autoFocus={!q.title}
          value={q.title} onChange={(e) => onSet({ ...q, title: e.target.value }, 'title')} />
        <select className="forms-select" aria-label="Kind of question" value={q.kind} onChange={(e) => setKind(e.target.value as Kind)}>
          {KINDS.map((k) => <option key={k} value={k}>{KIND_WORDS[k]}</option>)}
        </select>
      </div>
      <input className="forms-q-help" aria-label="Help under the question" placeholder="Help text (optional)" value={q.help ?? ''}
        onChange={(e) => { const { help: _h, ...rest } = q; onSet(e.target.value ? { ...rest, help: e.target.value } : rest, 'help'); }} />
      {q.kind === 'times' && <TimesEdit q={q} onSet={onSet} />}
      {(q.kind === 'one' || q.kind === 'many' || q.kind === 'rank') && (
        <div className="forms-choices" role="group" aria-label="Choices">
          {(q.choices ?? []).map((c, i) => (
            <div key={i} className="forms-choice-edit">
              <span className="forms-mark" data-kind={q.kind} aria-hidden="true" />
              <input aria-label={`Choice ${i + 1}`} value={c} onChange={(e) => onSet({ ...q, choices: (q.choices ?? []).map((x, j) => (j === i ? e.target.value : x)) }, `choice${i}`)}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); onSet({ ...q, choices: [...(q.choices ?? []).slice(0, i + 1), '', ...(q.choices ?? []).slice(i + 1)] }); requestAnimationFrame(() => (e.currentTarget.parentElement?.nextElementSibling?.querySelector('input') as HTMLInputElement | null)?.focus()); } }} />
              <button type="button" className="forms-x" aria-label={`Remove choice ${i + 1}`} title="Remove" onClick={() => onSet({ ...q, choices: (q.choices ?? []).filter((_, j) => j !== i) })}>×</button>
            </div>
          ))}
          <Button kind="quiet" onClick={() => onSet({ ...q, choices: [...(q.choices ?? []), `Option ${(q.choices?.length ?? 0) + 1}`] })}>+ Choice</Button>
          {(q.kind === 'one' || q.kind === 'many') && <Checkbox label="Shuffle the choices for each person" checked={!!q.shuffle} onChange={(on) => { const { shuffle: _s, ...rest } = q; onSet(on ? { ...rest, shuffle: true } : rest); }} />}
        </div>
      )}
      {checksFor(q.kind).length > 0 && <CheckEdit q={q} onSet={onSet} />}
      {q.kind === 'scale' && (
        <div className="forms-scale-edit">
          <label>From <select className="forms-select" aria-label="Scale from" value={scaleEnds(q)[0]} onChange={(e) => onSet({ ...q, min: +e.target.value, max: Math.max(+e.target.value + 1, scaleEnds(q)[1]) })}>{[0, 1].map((v) => <option key={v} value={v}>{v}</option>)}</select></label>
          <label>to <select className="forms-select" aria-label="Scale to" value={scaleEnds(q)[1]} onChange={(e) => onSet({ ...q, max: +e.target.value })}>{[3, 4, 5, 6, 7, 8, 9, 10].map((v) => <option key={v} value={v}>{v}</option>)}</select></label>
          <input aria-label="Word for the low end" placeholder="Low end, like Not likely" value={q.low ?? ''} onChange={(e) => { const { low: _l, ...rest } = q; onSet(e.target.value ? { ...rest, low: e.target.value } : rest, 'low'); }} />
          <input aria-label="Word for the high end" placeholder="High end, like Very likely" value={q.high ?? ''} onChange={(e) => { const { high: _h, ...rest } = q; onSet(e.target.value ? { ...rest, high: e.target.value } : rest, 'high'); }} />
        </div>
      )}
      {(q.kind === 'one' || q.kind === 'yesno') && opts.length > 0 && (
        <details className="forms-branch" open={!!q.go}>
          <summary>Go to a question by answer</summary>
          {opts.map((o) => (
            <label key={o} className="forms-branch-row">
              <span>If <strong>{o || '(empty)'}</strong>, go to</span>
              <select className="forms-select" aria-label={`After ${o}`} value={q.go?.[o] ?? ''} onChange={(e) => {
                const go = { ...(q.go ?? {}) };
                if (e.target.value) go[o] = e.target.value; else delete go[o];
                const { go: _g, ...rest } = q;
                onSet(Object.keys(go).length ? { ...rest, go } : rest);
              }}>
                <option value="">The next question</option>
                {later.map((x) => <option key={x.id} value={x.id}>{x.kind === 'section' ? `Section: ${x.title || 'Untitled'}` : x.title || 'Untitled question'}</option>)}
                <option value="end">The end of the form</option>
              </select>
            </label>
          ))}
        </details>
      )}
      {form.quiz && q.kind !== 'section' && q.kind !== 'file' && q.kind !== 'rank' && q.kind !== 'times' && (
        <div className="forms-key">
          <span className="forms-key-label">Right answer</span>
          {q.kind === 'many' ? (
            <div className="forms-key-many">
              {opts.map((o) => {
                const want = Array.isArray(q.answer) ? q.answer : q.answer ? [q.answer] : [];
                return <Checkbox key={o} label={o} checked={want.includes(o)} onChange={(on) => { const list = on ? [...want, o] : want.filter((x) => x !== o); const { answer: _a, ...rest } = q; onSet(list.length ? { ...rest, answer: opts.filter((x) => list.includes(x)) } : rest); }} />;
              })}
            </div>
          ) : opts.length ? (
            <select className="forms-select" aria-label="Right answer" value={typeof q.answer === 'string' ? q.answer : ''} onChange={(e) => { const { answer: _a, ...rest } = q; onSet(e.target.value ? { ...rest, answer: e.target.value } : rest); }}>
              <option value="">None</option>
              {opts.map((o) => <option key={o} value={o}>{o}</option>)}
            </select>
          ) : (
            <input aria-label="Right answer" placeholder="The right answer" value={typeof q.answer === 'string' ? q.answer : ''} onChange={(e) => { const { answer: _a, ...rest } = q; onSet(e.target.value ? { ...rest, answer: e.target.value } : rest, 'answer'); }} />
          )}
          <label className="forms-points">Points <input type="number" min={0} aria-label="Points" value={q.points ?? 1} onChange={(e) => { const p = Math.max(0, Number(e.target.value) || 0); const { points: _p, ...rest } = q; onSet(p === 1 ? rest : { ...rest, points: p }, 'points'); }} /></label>
        </div>
      )}
    </div>
  );
}

/** What a good answer looks like: an email, a web address, a length, a range of numbers, or a pattern. */
function CheckEdit({ q, onSet }: { q: Question; onSet: (q: Question, typing?: string) => void }) {
  const c = q.check;
  const set = (next: Check | undefined, typing?: string) => { const { check: _c, ...rest } = q; onSet(next ? { ...rest, check: next } : rest, typing); };
  const bound = (key: 'min' | 'max', raw: string) => {
    if (!c) return;
    const { [key]: _old, ...rest } = c;
    const n = Number(raw);
    set(raw.trim() !== '' && Number.isFinite(n) ? { ...rest, [key]: n } : rest, `check-${key}`);
  };
  let bad = '';
  if (c?.kind === 'pattern' && c.pattern) { try { new RegExp(c.pattern, 'u'); } catch { bad = 'That pattern cannot be read.'; } }
  return (
    <details className="forms-branch forms-check" open={!!c}>
      <summary>Check answers</summary>
      <div className="forms-check-row">
        <select className="forms-select" aria-label="Answers must be" value={c?.kind ?? ''} onChange={(e) => set(e.target.value ? { kind: e.target.value as CheckKind, ...(e.target.value === 'pattern' ? { pattern: '' } : {}) } : undefined)}>
          <option value="">Anything</option>
          {checksFor(q.kind).map((k) => <option key={k} value={k}>{CHECK_WORDS[k]}</option>)}
        </select>
        {(c?.kind === 'length' || c?.kind === 'range') && <>
          <label>{c.kind === 'length' ? 'At least' : 'From'} <input type="number" aria-label={c.kind === 'length' ? 'Fewest characters' : 'Lowest number'} value={c.min ?? ''} onChange={(e) => bound('min', e.target.value)} /></label>
          <label>{c.kind === 'length' ? 'at most' : 'to'} <input type="number" aria-label={c.kind === 'length' ? 'Most characters' : 'Highest number'} value={c.max ?? ''} onChange={(e) => bound('max', e.target.value)} /></label>
        </>}
        {c?.kind === 'pattern' && <input className="forms-check-pattern" aria-label="Pattern" placeholder="A regular expression, like [A-Z]{2}\d{4}" value={c.pattern ?? ''} onChange={(e) => set({ ...c, pattern: e.target.value }, 'check-pattern')} />}
      </div>
      {c && <input className="forms-check-message" aria-label="Message when an answer does not pass" placeholder="Message when it does not pass (optional)" value={c.message ?? ''} onChange={(e) => { const { message: _m, ...rest } = c; set(e.target.value ? { ...rest, message: e.target.value } : rest, 'check-message'); }} />}
      {bad && <p className="forms-check-bad" role="alert">{bad}</p>}
    </details>
  );
}

/** The times a meeting-times question offers: each a date and time, and how long the meeting is. */
function TimesEdit({ q, onSet }: { q: Question; onSet: (q: Question, typing?: string) => void }) {
  const times = q.choices ?? [];
  const after = (t: string | undefined) => {
    if (!t || !TIME.test(t)) return timeOf(new Date(Date.now() + 86_400_000)).slice(0, 11) + '10:00';
    const d = new Date(Number(t.slice(0, 4)), Number(t.slice(5, 7)) - 1, Number(t.slice(8, 10)) + 1, Number(t.slice(11, 13)), Number(t.slice(14, 16)));
    return timeOf(d);
  };
  return (
    <div className="forms-choices" role="group" aria-label="Times">
      {times.map((t, i) => (
        <div key={i} className="forms-choice-edit">
          <input type="datetime-local" aria-label={`Time ${i + 1}`} value={t} onChange={(e) => { if (TIME.test(e.target.value)) onSet({ ...q, choices: times.map((x, j) => (j === i ? e.target.value : x)) }); }} />
          <button type="button" className="forms-x" aria-label={`Remove time ${i + 1}`} title="Remove" onClick={() => onSet({ ...q, choices: times.filter((_, j) => j !== i) })}>×</button>
        </div>
      ))}
      <div className="forms-times-foot">
        <Button kind="quiet" onClick={() => onSet({ ...q, choices: [...times, after(times[times.length - 1])] })}>+ Time</Button>
        <label>Meeting length <select className="forms-select" aria-label="Meeting length" value={q.minutes ?? 60} onChange={(e) => { const m = Number(e.target.value); const { minutes: _m, ...rest } = q; onSet(m === 60 ? rest : { ...rest, minutes: m }); }}>
          {[15, 30, 45, 60, 90, 120, 180, 240].map((m) => <option key={m} value={m}>{m < 60 ? `${m} minutes` : `${m / 60} hour${m === 60 ? '' : 's'}`}</option>)}
        </select></label>
      </div>
    </div>
  );
}

// ---- Fill in -----------------------------------------------------------------------------------------------------

function Fill({ form, title, onSubmit, results, onAddEvent }: { form: Form; title: string; onSubmit: (a: Answers, files: Record<string, File>) => Promise<void>; results: Table; onAddEvent: (q: Question, time: string) => void }) {
  const [answers, setAnswers] = useState<Answers>({});
  const [files, setFiles] = useState<Record<string, File>>({});
  const [tried, setTried] = useState(false);
  const [done, setDone] = useState<{ got: number; of: number; right: Set<string>; given: Answers } | null>(null);
  const [busy, setBusy] = useState(false);
  const shown = pathOf(form, answers);
  const wrong = tried ? problems(form, answers) : {};
  const set = (id: string, v: string | string[]) => setAnswers((a) => ({ ...a, [id]: v }));
  const send = async () => {
    setTried(true);
    // A ranking left as it came is still an answer: that order.
    const ranked: Answers = { ...answers };
    for (const q of shown) if (q.kind === 'rank' && !(Array.isArray(ranked[q.id]) && ranked[q.id]!.length)) ranked[q.id] = [...(q.choices ?? [])];
    if (Object.keys(problems(form, ranked)).length) {
      requestAnimationFrame(() => document.querySelector('.forms-fill .forms-wrong')?.closest('.forms-fill-q')?.scrollIntoView({ block: 'center' }));
      return;
    }
    setBusy(true);
    try { await onSubmit(ranked, files); } finally { setBusy(false); }
    const s = score(form, ranked);
    setDone({ ...s, right: new Set(shown.filter((q) => isRight(q, ranked[q.id])).map((q) => q.id)), given: ranked });
  };
  const again = () => { setAnswers({}); setFiles({}); setTried(false); setDone(null); };
  if (done) {
    return (
      <div className="forms-page forms-fill forms-done" role="region" aria-label="Sent">
        <h1 className="forms-title">{title}</h1>
        <p className="forms-thanks">{form.thanks?.trim() || 'Thank you. The answer is saved.'}</p>
        {form.quiz && done.of > 0 && (
          <>
            <p className="forms-score" role="status">Score: {done.got} of {done.of}</p>
            <ul className="forms-marked" aria-label="Marked">
              {form.questions.filter((q) => q.answer !== undefined && q.kind !== 'section' && pathOf(form, done.given).includes(q)).map((q) => (
                <li key={q.id} data-right={done.right.has(q.id) || undefined}>
                  <span className="forms-tick" aria-label={done.right.has(q.id) ? 'right' : 'wrong'}>{done.right.has(q.id) ? '✓' : '✗'}</span>
                  {q.title}{!done.right.has(q.id) && <small>Answer: {Array.isArray(q.answer) ? q.answer.join(', ') : q.answer}</small>}
                </li>
              ))}
            </ul>
          </>
        )}
        {form.poll && results.rows.length > 0 && (
          <div className="forms-summary forms-poll-results" aria-label="Results so far">
            <h2 className="forms-section-title">Results so far · {results.rows.length} answer{results.rows.length === 1 ? '' : 's'}</h2>
            {summarise(form, results).filter(({ question }) => question.kind !== 'text' && question.kind !== 'long' && question.kind !== 'file').map(({ question, summary }) => <SummaryCard key={question.id} q={question} s={summary} onAddEvent={onAddEvent} />)}
          </div>
        )}
        <Button kind="primary" onClick={again}>Fill in again</Button>
      </div>
    );
  }
  return (
    <form className="forms-page forms-fill" aria-label={`Fill in ${title}`} onSubmit={(e) => { e.preventDefault(); void send(); }} noValidate>
      <header className="forms-head">
        <h1 className="forms-title">{title}</h1>
        {form.description && <p className="forms-about-text">{form.description}</p>}
      </header>
      {shown.map((q) => q.kind === 'section' ? (
        <div key={q.id} className="forms-fill-section"><h2 className="forms-section-title">{q.title}</h2>{q.help && <p className="forms-help">{q.help}</p>}</div>
      ) : (
        <fieldset key={q.id} className="forms-fill-q" data-wrong={wrong[q.id] ? true : undefined}>
          <legend className="forms-fill-title">{q.title || 'Untitled question'}{q.required && <span className="forms-req" aria-hidden="true"> *</span>}</legend>
          {q.help && <p className="forms-help">{q.help}</p>}
          <Field q={q} value={answers[q.id]} file={files[q.id]} onValue={(v) => set(q.id, v)} onFile={(f) => { setFiles((x) => { const n = { ...x }; if (f) n[q.id] = f; else delete n[q.id]; return n; }); set(q.id, f?.name ?? ''); }} />
          {wrong[q.id] && <p className="forms-wrong" role="alert">{wrong[q.id]}</p>}
        </fieldset>
      ))}
      <div className="forms-fill-end">
        <Button kind="primary" onClick={() => void send()} disabled={busy || !shown.some((q) => q.kind !== 'section')}>Submit</Button>
        <Button kind="quiet" onClick={again}>Clear</Button>
      </div>
    </form>
  );
}

function Field({ q, value, file, onValue, onFile }: { q: Question; value: string | string[] | undefined; file?: File; onValue: (v: string | string[]) => void; onFile: (f: File | null) => void }) {
  const one = typeof value === 'string' ? value : '';
  const label = q.title || 'Untitled question';
  const choiceKey = (q.choices ?? []).join('\n');
  // A shuffling question keeps one order while it is being filled in.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const shown = useMemo(() => (q.shuffle ? shuffled(optionsOf(q)) : optionsOf(q)), [q.kind, q.shuffle, choiceKey]);
  switch (q.kind) {
    case 'long': return <textarea className="forms-input" rows={4} aria-label={label} value={one} onChange={(e) => onValue(e.target.value)} />;
    case 'one': case 'yesno': return (
      <div className="forms-options" role="radiogroup" aria-label={label}>
        {shown.map((o) => <label key={o} className="forms-option"><input type="radio" name={q.id} checked={one === o} onChange={() => onValue(o)} /><span>{o}</span></label>)}
      </div>
    );
    case 'many': {
      const list = Array.isArray(value) ? value : [];
      const opts = optionsOf(q);
      return (
        <div className="forms-options">
          {shown.map((o) => <label key={o} className="forms-option"><input type="checkbox" checked={list.includes(o)} onChange={(e) => onValue(opts.filter((x) => (x === o ? e.target.checked : list.includes(x))))} /><span>{o}</span></label>)}
        </div>
      );
    }
    case 'scale': {
      const [lo, hi] = scaleEnds(q);
      return (
        <div className="forms-scale" role="radiogroup" aria-label={label}>
          {q.low && <span className="forms-scale-end">{q.low}</span>}
          {Array.from({ length: hi - lo + 1 }, (_, i) => String(lo + i)).map((v) => (
            <label key={v} className="forms-scale-step"><input type="radio" name={q.id} aria-label={v} checked={one === v} onChange={() => onValue(v)} /><span aria-hidden="true">{v}</span></label>
          ))}
          {q.high && <span className="forms-scale-end">{q.high}</span>}
        </div>
      );
    }
    case 'rank': {
      const order = Array.isArray(value) && value.length ? value : q.choices ?? [];
      const move = (i: number, by: number) => { const next = [...order]; const [c] = next.splice(i, 1); next.splice(i + by, 0, c!); onValue(next); };
      return (
        <ol className="forms-rank" aria-label={label}>
          {order.map((c, i) => (
            <li key={c}>
              <span className="forms-rank-n" aria-hidden="true">{i + 1}</span><span className="forms-rank-label">{c}</span>
              <button type="button" className="forms-x" aria-label={`Move ${c} up`} disabled={i === 0} onClick={() => move(i, -1)}>↑</button>
              <button type="button" className="forms-x" aria-label={`Move ${c} down`} disabled={i === order.length - 1} onClick={() => move(i, 1)}>↓</button>
            </li>
          ))}
        </ol>
      );
    }
    case 'times': {
      const list = Array.isArray(value) ? value : [];
      const says: [Say, string][] = [['yes', 'Yes'], ['maybe', 'If need be'], ['no', 'No']];
      return (
        <div className="forms-times" role="group" aria-label={label}>
          {(q.choices ?? []).map((t) => (
            <div key={t} className="forms-time" role="radiogroup" aria-label={timeWords(t)}>
              <span className="forms-time-when">{timeWords(t)}</span>
              {says.map(([say, words]) => (
                <label key={say} className="forms-time-say" data-say={say}><input type="radio" name={`${q.id}-${t}`} checked={sayOn(list, t) === say} onChange={() => onValue(withSay(list, t, say, q.choices ?? []))} /><span>{words}</span></label>
              ))}
            </div>
          ))}
        </div>
      );
    }
    case 'file': return (
      <label className="forms-file">
        <input type="file" aria-label={label} onChange={(e) => { const f = e.target.files?.[0] ?? null; onFile(f && f.size <= 20 * 1024 * 1024 ? f : null); }} />
        <span>{file ? file.name : 'Choose a file (20 MB at most)'}</span>
      </label>
    );
    default: return <input className="forms-input" type={q.kind === 'date' ? 'date' : q.kind === 'number' ? 'number' : 'text'} inputMode={q.check?.kind === 'email' ? 'email' : q.check?.kind === 'link' ? 'url' : undefined} step={q.kind === 'number' ? 'any' : undefined} aria-label={label} value={one} onChange={(e) => onValue(e.target.value)} />;
  }
}

// ---- Answers -----------------------------------------------------------------------------------------------------

function AnswersView({ form, table: all, loading, onSend, onFill, onSave, onPresent, onAddEvent, onDelete }: { form: Form; table: Table; loading: boolean; onSend: () => void; onFill: () => void; onSave: () => void; onPresent: () => void; onAddEvent: (q: Question, time: string) => void; onDelete: (row: string[]) => void }) {
  const [show, setShow] = useState<'summary' | 'one' | 'each'>('summary');
  const [where, setWhere] = useState('');
  const [at, setAt] = useState(0);
  const narrowers = filterable(form);
  const [whereQ, whereChoice] = where ? [where.slice(0, where.indexOf('\n')), where.slice(where.indexOf('\n') + 1)] : ['', ''];
  const table = whereQ && narrowers.some((q) => q.id === whereQ) ? answersWhere(form, all, whereQ, whereChoice) : all;
  if (loading) return null;
  const goes = form.send ? ('sheet' in form.send ? `Each answer also goes to Sheets: ${form.send.sheet.workbook} › ${form.send.sheet.sheet}.` : `Each answer also goes to the database ${form.send.database.name}, table ${form.send.database.table}.`) : 'Answers are kept beside the form as a CSV.';
  if (!all.rows.length) {
    return (
      <div className="forms-page forms-welcome">
        <h2>No answers yet</h2>
        <p>Fill the form in here, or save it as a web page and send it to people: their answers come back as small files you bring in. {goes}</p>
        <div className="forms-welcome-actions"><Button kind="primary" onClick={onFill}>Fill it in</Button><Button onClick={onSave}>Save as a web page</Button><Button kind="quiet" onClick={onSend}>Send answers to…</Button></div>
      </div>
    );
  }
  const scores = form.quiz ? table.rows.map((r) => r[table.columns.indexOf('Score')] ?? '').map((s) => s.split('/').map(Number)).filter((p) => p.length === 2 && p[1]! > 0) : [];
  const mean = scores.length ? scores.reduce((a, [g, o]) => a + g! / o!, 0) / scores.length : 0;
  return (
    <div className="forms-page forms-answers">
      <div className="forms-answers-head">
        <h2>{table === all ? '' : `${table.rows.length} of `}{all.rows.length} answer{all.rows.length === 1 ? '' : 's'}</h2>
        <Segmented label="Answers as" value={show} onChange={setShow} choices={[{ value: 'summary', label: 'Summary' }, { value: 'one', label: 'One by one' }, { value: 'each', label: 'Table' }]} />
        {narrowers.length > 0 && (
          <select className="forms-select forms-where-pick" aria-label="Only answers where" value={where} onChange={(e) => { setWhere(e.target.value); setAt(0); }}>
            <option value="">All answers</option>
            {narrowers.map((q) => <optgroup key={q.id} label={q.title || 'Untitled question'}>{optionsOf(q).map((o) => <option key={o} value={`${q.id}\n${o}`}>{`${q.title || 'Untitled question'}: ${o}`}</option>)}</optgroup>)}
          </select>
        )}
        <Button onClick={onPresent} title="Show the results big, one question at a time, for a room or a call">Present</Button>
      </div>
      <p className="forms-where">{goes} <Button kind="quiet" onClick={onSend}>Change…</Button></p>
      {form.quiz && scores.length > 0 && <p className="forms-score">Average score {Math.round(mean * 100)}%</p>}
      {table.rows.length === 0 ? <p className="forms-where">No answers match.</p> : show === 'one' ? (
        <OneAnswer form={form} table={table} at={Math.min(at, table.rows.length - 1)} onAt={setAt} onDelete={onDelete} />
      ) : show === 'summary' ? (
        <div className="forms-summary">
          {summarise(form, table).map(({ question, summary }) => <SummaryCard key={question.id} q={question} s={summary} onAddEvent={onAddEvent} />)}
        </div>
      ) : (
        <div className="forms-table-wrap">
          <table className="forms-table" aria-label="Answers">
            <thead><tr>{table.columns.map((c, i) => <th key={i} scope="col">{c}</th>)}</tr></thead>
            <tbody>{[...table.rows].reverse().map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j} title={c}>{c}</td>)}</tr>)}</tbody>
          </table>
        </div>
      )}
    </div>
  );
}

/** The answers one person gave, newest first, with a way to delete one (a test answer, a double). */
function OneAnswer({ form, table, at, onAt, onDelete }: { form: Form; table: Table; at: number; onAt: (i: number) => void; onDelete: (row: string[]) => void }) {
  const newest = [...table.rows].reverse();
  const row = newest[at]!;
  const titles = columnsOf(form).slice(form.quiz ? 2 : 1);
  const asked = form.questions.filter((q) => q.kind !== 'section');
  const cell = (name: string) => { const i = table.columns.indexOf(name); return i < 0 ? '' : row[i] ?? ''; };
  // Columns the form no longer asks (a question renamed or taken out) still show, after the rest.
  const gone = table.columns.filter((c) => c !== 'Submitted' && c !== 'Score' && !titles.includes(c) && cell(c));
  return (
    <div className="forms-one">
      <div className="forms-one-head">
        <Button kind="quiet" disabled={at === 0} onClick={() => onAt(at - 1)} title="A newer answer">‹ Newer</Button>
        <span className="forms-one-n" role="status">Answer {at + 1} of {newest.length} · {cell('Submitted')}{form.quiz && cell('Score') ? ` · score ${cell('Score')}` : ''}</span>
        <Button kind="quiet" disabled={at >= newest.length - 1} onClick={() => onAt(at + 1)} title="An older answer">Older ›</Button>
        <Button kind="quiet" onClick={() => onDelete(row)} title="Take this answer out of the form's answers">Delete answer</Button>
      </div>
      <dl className="forms-one-list" aria-label="This answer">
        {asked.map((q, i) => <div key={q.id} className="forms-one-row"><dt>{titles[i]}</dt><dd>{cell(titles[i]!) || <span className="forms-faint">No answer</span>}</dd></div>)}
        {gone.map((c) => <div key={c} className="forms-one-row"><dt>{c}</dt><dd>{cell(c)}</dd></div>)}
      </dl>
    </div>
  );
}

function SummaryCard({ q, s, onAddEvent }: { q: Question; s: Summary; onAddEvent?: (q: Question, time: string) => void }) {
  const counts = s.kind === 'counts' ? s.counts : s.kind === 'numbers' ? s.counts : s.kind === 'ranks' ? s.ranks.map((r) => ({ label: r.label, n: r.points })) : undefined;
  const top = counts ? Math.max(1, ...counts.map((c) => c.n)) : 1;
  return (
    <section className="forms-sum" aria-label={q.title || 'Untitled question'}>
      <h3>{q.title || 'Untitled question'}</h3>
      <p className="forms-sum-n">{s.answered} answered{s.kind === 'numbers' && s.answered ? ` · average ${Math.round(s.mean * 10) / 10}${q.kind === 'number' ? ` · ${s.min} to ${s.max}` : ''}` : ''}</p>
      {counts && (
        <ul className="forms-bars">
          {counts.map((c) => (
            <li key={c.label}><span className="forms-bar-label">{c.label}</span><span className="forms-bar" role="meter" aria-label={`${c.label}`} aria-valuemin={0} aria-valuemax={top} aria-valuenow={c.n}><span style={{ width: `${(c.n / top) * 100}%` }} /></span><span className="forms-bar-n">{c.n}</span></li>
          ))}
        </ul>
      )}
      {s.kind === 'ranks' && s.answered > 0 && <p className="forms-sum-n">{s.ranks[0]?.label} leads with {s.ranks[0]?.points} points. A first place is worth {Math.max(0, (q.choices?.length ?? 1) - 1)}, the next one less.</p>}
      {s.kind === 'times' && (
        <>
          <ul className="forms-times-sum" aria-label="Who can make each time">
            {s.times.map((t) => (
              <li key={t.time} data-best={t.time === s.best || undefined}>
                <span className="forms-time-when">{timeWords(t.time)}</span>
                <span className="forms-time-count" aria-label={`${t.yes} yes, ${t.maybe} if need be`}><span data-say="yes">{t.yes} yes</span>{t.maybe > 0 && <span data-say="maybe"> · {t.maybe} if need be</span>}</span>
                {t.time === s.best && <span className="forms-best">Best</span>}
              </li>
            ))}
          </ul>
          {s.best && onAddEvent && <Button onClick={() => onAddEvent(q, s.best!)}>Add {timeWords(s.best)} to Calendar</Button>}
        </>
      )}
      {s.kind === 'words' && (s.latest.length ? <ul className="forms-latest">{s.latest.map((w, i) => <li key={i}>{w}</li>)}</ul> : null)}
    </section>
  );
}

/** The results big, one question at a time, for a room or a call; they change as answers come in. */
function Present({ form, title, table, onClose }: { form: Form; title: string; table: Table; onClose: () => void }) {
  const all = summarise(form, table).filter(({ question }) => question.kind !== 'file');
  const [at, setAt] = useState(0);
  const here = all[Math.min(at, all.length - 1)];
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { box.current?.focus(); }, []);
  return createPortal(
    <div ref={box} className="forms-present" role="dialog" aria-modal="true" aria-label={`Results of ${title}`} tabIndex={-1}
      onKeyDown={(e) => {
        if (e.key === 'Escape') { e.stopPropagation(); onClose(); }
        else if (e.key === 'ArrowRight' || e.key === ' ' || e.key === 'PageDown') { e.preventDefault(); setAt((n) => Math.min(all.length - 1, n + 1)); }
        else if (e.key === 'ArrowLeft' || e.key === 'PageUp') { e.preventDefault(); setAt((n) => Math.max(0, n - 1)); }
      }}>
      <header className="forms-present-head">
        <span>{title} · {table.rows.length} answer{table.rows.length === 1 ? '' : 's'}</span>
        <span className="forms-present-nav">
          <Button kind="quiet" disabled={at <= 0} onClick={() => setAt(at - 1)} aria-label="Previous question">‹</Button>
          <span>{Math.min(at, all.length - 1) + 1} of {all.length}</span>
          <Button kind="quiet" disabled={at >= all.length - 1} onClick={() => setAt(at + 1)} aria-label="Next question">›</Button>
          <Button kind="quiet" onClick={onClose}>Close</Button>
        </span>
      </header>
      {here ? <SummaryCard q={here.question} s={here.summary} /> : <p>No questions.</p>}
    </div>,
    document.body,
  );
}

// ---- Dialogs -------------------------------------------------------------------------------------------------------

function SendDialog({ form, title, onClose, onSave }: { form: Form; title: string; onClose: () => void; onSave: (send: Send | undefined) => void }) {
  const [to, setTo] = useState<'here' | 'sheet' | 'database'>(form.send ? ('sheet' in form.send ? 'sheet' : 'database') : 'here');
  const [workbook, setWorkbook] = useState(form.send && 'sheet' in form.send ? form.send.sheet.workbook : title);
  const [sheet, setSheet] = useState(form.send && 'sheet' in form.send ? form.send.sheet.sheet : 'Answers');
  const [db, setDb] = useState(form.send && 'database' in form.send ? form.send.database.name : 'Forms');
  const [tableName, setTableName] = useState(form.send && 'database' in form.send ? form.send.database.table : title.replace(/[^\w ]+/g, '').trim() || 'Answers');
  const ok = to === 'here' || (to === 'sheet' ? !!workbook.trim() && !!sheet.trim() : !!db.trim() && !!tableName.trim());
  const save = () => onSave(to === 'here' ? undefined : to === 'sheet' ? { sheet: { workbook: workbook.trim(), sheet: sheet.trim() } } : { database: { name: db.trim(), table: tableName.trim() } });
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }} title="Send answers to" description="Answers are always kept beside the form. They can also go to a sheet or a database table, a row each."
      actions={<><Button onClick={onClose}>Cancel</Button><Button kind="primary" disabled={!ok} onClick={save}>Save</Button></>}>
      <div className="forms-send">
        <Segmented label="Send answers to" value={to} onChange={setTo} choices={[{ value: 'here', label: 'Only here' }, { value: 'sheet', label: 'A sheet' }, { value: 'database', label: 'A database' }]} />
        {to === 'sheet' && <div className="forms-send-fields">
          <label><span>Workbook</span><input aria-label="Workbook" value={workbook} onChange={(e) => setWorkbook(e.target.value)} /></label>
          <label><span>Sheet</span><input aria-label="Sheet" value={sheet} onChange={(e) => setSheet(e.target.value)} /></label>
          <p className="forms-faint">The sheet mirrors the answers: it is written again with each one. Made if it is not there yet.</p>
        </div>}
        {to === 'database' && <div className="forms-send-fields">
          <label><span>Database</span><input aria-label="Database" value={db} onChange={(e) => setDb(e.target.value)} /></label>
          <label><span>Table</span><input aria-label="Table" value={tableName} onChange={(e) => setTableName(e.target.value)} /></label>
          <p className="forms-faint">A new table is made from the answers so far; each answer after that is added as a row.</p>
        </div>}
        <p className="forms-faint">Columns: {columnsOf(form).join(', ')}</p>
      </div>
    </Dialog>
  );
}

function AskDialog({ open, onOpenChange, onAsk }: { open: boolean; onOpenChange: (o: boolean) => void; onAsk: (words: string) => void }) {
  const [words, setWords] = useState('');
  useEffect(() => { if (open) setWords(''); }, [open]);
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="Forms with Mobius" description="Say what the form is for, or ask about its answers. What Mobius changes waits for you to keep."
      actions={<><Button onClick={() => onOpenChange(false)}>Cancel</Button><Button kind="primary" disabled={!words.trim()} onClick={() => onAsk(words)}>Ask Mobius</Button></>}>
      <label className="forms-words">
        <span>What would you like?</span>
        <textarea rows={3} value={words} maxLength={1000} placeholder="A sign-up for Saturday's beach clean-up: name, email, T-shirt size, and whether they can drive" onChange={(e) => setWords(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && words.trim()) { e.preventDefault(); onAsk(words); } }} />
      </label>
      <div className="forms-ideas" role="group" aria-label="Ideas">
        {FORMS_IDEAS.map((idea) => <Button key={idea} kind="quiet" onClick={() => setWords(idea)}>{idea}</Button>)}
      </div>
    </Dialog>
  );
}
