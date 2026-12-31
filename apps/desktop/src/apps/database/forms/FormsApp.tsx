/**
 * Forms (docs/design/new-apps.md): surveys, sign-ups, quizzes, checklists and inspections. A form is
 * `forms/<folder>/<form>.json` (forms-format.ts); its answers are one CSV beside it (`<form> files/answers.csv`), a row
 * an answer, and may also go on to a Sheets sheet or a Database table. Build it in Edit, fill it in Mobius in Fill, read
 * what came back in Answers. "Save as a web page" makes one HTML file that works anywhere with no server: whoever fills
 * it in sends back a small answer file, and "Bring in answers" adds it.
 */
import { withSteps } from '@mobius/shared';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { NotesSidebar, newItemIn, startPage } from '../../../common/library/NotesSidebar';
import { FORMS_WORDS } from '../../../common/people/guest-words';
import { EmptyState } from '../../../common/basics/EmptyState';
import { FormPreview } from '../../../common/library/StartChoices';
import type { NotesState } from '../../../common/library/useNotes';
import { useUndo } from '../../../common/basics/useUndo';
import { useUndoKeys } from '../../../common/basics/undo-keys';
import { AppMenu, BAR_ICONS, Button, Dialog, FootTools, Menu, OneBarAct, OneBarEnd, OneBarTools, OneTool, OverViews, Segmented, ToolbarControls, useNoSide, useOneBar, useStepBack, ToolbarUndoFrom, type MenuEntry } from '../../../ui';
import { FORM_TEMPLATES, KIND_WORDS, KINDS, addAnswers, blankQuestion, pollStarter, timeOf, timeWords, columnsOf, keptName, optionsOf, parseForm, pathOf, readAnswerFile, readAnswers, rowOf, stamp, writeCsv, writeForm, type Answers, type Form, type Kind, type Question, type Send, type Table } from './forms-format';
import { AnswersView, Present } from './FormAnswers';
import { Editor } from './FormEdit';
import { Fill } from './FormFill';
import { FormsDesk } from './FormsDesk';
import { formPage } from './forms-html';
import './forms-app.css';

export function FormsSidebar(props: { forms: NotesState; pin: ReactNode; changed?: ReadonlySet<string>; starts?: readonly import('../../../common/library/SideNew').Start[]; onStart?: (prompt: string) => void }) {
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
  const one = useOneBar(), desk = useNoSide() && one;
  const formName = notes.page?.title ?? '';
  useStepBack('forms', desk && path && view !== 'edit' ? { label: formName, run: () => setView('edit') } : null);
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
    if (!desk) setView('answers');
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
    <section className="forms-view" data-desk={desk || undefined} aria-label={`Forms: ${title}`}>
      <ToolbarUndoFrom undo={() => { lastEdit.current = null; history.undo(); }} redo={() => { lastEdit.current = null; history.redo(); }} canUndo={history.canUndo} canRedo={history.canRedo} />
      {one && <>
        <OneBarTools app="forms" add={desk ? [
          { label: 'New form', run: () => newItemIn(notes, folder, FORMS_WORDS.defaultGroup) },
          ...templates.map((t, i) => ({ label: `New from ${t.label}`, run: t.run, separated: i === 0 })),
          ...polls.map((t, i) => ({ label: `New poll: ${t.label}`, run: t.run, separated: i === 0 })),
        ] : kinds.map((k) => ({ ...k, run: () => { setView('edit'); k.run(); } }))} name={[
          ...(desk ? [
            ...(view !== 'fill' ? [{ label: 'Fill it in yourself', run: () => setView('fill') }] : []),
            ...(view !== 'answers' ? [{ label: 'All answers as a table', run: () => setView('answers') }] : []),
          ] : []),
          { label: 'Bring in answers…', run: () => picker.current?.click() },
          ...menu.filter((m) => m.checked !== undefined || /quiz|plain form/.test(m.label)).map((m, i) => ({ ...m, separated: i === 0 })),
          ...(desk ? [] : templates.map((t, i) => ({ label: `New from ${t.label}`, run: t.run, separated: i === 0 }))),
          ...(desk ? [] : polls.map((t) => ({ label: `New poll: ${t.label}`, run: t.run }))),
          ...(onAsk ? [{ label: 'Forms with Mobius…', run: () => setAsking(true), separated: true }] : []),
        ]} tools={[...(desk ? [{ label: 'Add a question', entries: kinds }] : []), { label: 'Share', entries: shares }]} />
        {desk ? <OneBarAct label="Share" title="Share: a page to fill in, and where answers go" menu={shares} />
          : <OneBarEnd last><OneTool align="end" tool={{ label: 'Share', title: 'Share: a page to fill in, and where answers go', icon: BAR_ICONS.share, menu: shares }} /></OneBarEnd>}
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
        {one && !desk && <OverViews>{views}</OverViews>}
        {view === 'edit' && desk ? <FormsDesk key={path} form={form} title={title} chosen={chosen} table={answers} onChoose={setChosen} onChange={change} onAnswers={() => setView('answers')} onAddEvent={addEvent}
          onSumUp={onAsk && ((q) => onAsk(withSteps(`Say in a few lines what people answered to "${q.title}", and change nothing`, formsPrompt(`Say in a few lines what people answered to "${q.title}", and change nothing`, path, form, table))))} />
          : view === 'edit' ? <Editor form={form} title={title} chosen={chosen} onChoose={setChosen} onChange={change} onAdd={add} />
          : view === 'fill' ? <Fill key={path} form={form} title={title} onSubmit={submit} results={table} onAddEvent={addEvent} />
          : <AnswersView first={desk ? 'each' : 'summary'} form={form} table={table} loading={answers === null} onSend={() => setSending(true)} onFill={() => setView('fill')} onSave={() => void saveWebPage()} onPresent={() => setPresenting(true)} onAddEvent={addEvent} onDelete={(row) => void deleteAnswer(row)} />}
      </div>
      {desk && view === 'edit' && <FootTools label="Add to the form" tools={[{ label: 'Add a question', title: 'Add a question after the one chosen', icon: <span className="forms-add-word">{BAR_ICONS.add ?? null}Add a question</span>, menu: kinds }]} />}
      {note && <p className="forms-note" role="status">{note}{putBack && note === 'Deleted one answer.' && <button type="button" className="forms-note-undo" onClick={() => { const t = putBack; setPutBack(null); setNote(null); void writeAnswers(t); }}>Undo</button>}</p>}
      {presenting && <Present form={form} title={title} table={table} onClose={() => setPresenting(false)} />}

      <AskDialog open={asking} onOpenChange={setAsking} onAsk={(words) => { setAsking(false); onAsk?.(withSteps(words, formsPrompt(words, path, form, table))); }} />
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
