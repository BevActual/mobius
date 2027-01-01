import type { ReactNode } from 'react';
import { useEditorState, type Editor } from '@tiptap/react';
import { BAR_ICONS as I, FootTools, OneBarEnd, OneBarTools, OneTool, ToolbarUndoFrom, type BarTool, type MenuEntry, type ToolList } from '../../ui';
// Style's panel is Docs' (DocStylePanel): the same look, with what a note has.
import '../../common/pages/docs-one.css';
import { sendCommand } from '../../common/basics/commands';

/**
 * Notes' tools in the one-row bar (docs/design/guide.md, The top bar): Add, Style and Checklist, as a note needs, and
 * Share at the end. What is done to the whole note is under its name; the marks for chosen words stand beside them.
 */
const KINDS = [['h1', 'Title', '1'], ['h2', 'Heading', '2'], ['h3', 'Subheading', '3'], ['p', 'Body', '0'], ['mono', 'Mono', 'C']] as const;
type Chain = ReturnType<Editor['chain']>;

/** What the caret or the chosen words are in, and what each mark does. */
function useNoteWords(editor: Editor) {
  const s = useEditorState({ editor, selector: ({ editor: e }) => ({
    style: e.isActive('heading', { level: 1 }) ? 'h1' : e.isActive('heading', { level: 2 }) ? 'h2' : e.isActive('heading', { level: 3 }) ? 'h3' : e.isActive('codeBlock') ? 'mono' : 'p',
    bold: e.isActive('bold'), italic: e.isActive('italic'), underline: e.isActive('underline'), highlight: e.isActive('highlight'), strike: e.isActive('strike'), code: e.isActive('code'), link: e.isActive('link'),
    bullet: e.isActive('bulletList'), ordered: e.isActive('orderedList'), task: e.isActive('taskList'), quote: e.isActive('blockquote'), table: e.isActive('table'),
    undo: e.can().undo(), redo: e.can().redo(),
  }) });
  const run = (f: (c: Chain) => Chain) => () => { f(editor.chain().focus()).run(); };
  const style = (id: string) => run((c) => (id === 'p' ? c.setParagraph() : id === 'mono' ? c.setCodeBlock() : c.setHeading({ level: Number(id.slice(1)) as 1 | 2 | 3 })));
  return { s, run, style };
}
type Words = ReturnType<typeof useNoteWords>;
interface Mark { label: string; on: boolean; icon?: ReactNode; keys?: string; run: () => void }
const marksOf = ({ s, run }: Words, mod: string): Mark[] => [
  { label: 'Bold', on: s.bold, icon: I.bold, keys: `${mod}+B`, run: run((c) => c.toggleBold()) },
  { label: 'Italic', on: s.italic, icon: I.italic, keys: `${mod}+I`, run: run((c) => c.toggleItalic()) },
  { label: 'Underline', on: s.underline, icon: I.underline, keys: `${mod}+U`, run: run((c) => c.toggleUnderline()) },
  { label: 'Highlight', on: s.highlight, icon: I.highlight, keys: `${mod}+Shift+H`, run: run((c) => c.toggleHighlight()) },
];

function NoteStylePanel({ words, mod, close }: { words: Words; mod: string; close: () => void }) {
  const { s, run, style } = words;
  const pick = (act: () => void) => () => { close(); act(); };
  const button = (m: Mark) => <button key={m.label} type="button" aria-label={m.label} title={m.keys ? `${m.label} (${m.keys})` : m.label} aria-pressed={m.on} onClick={pick(m.run)}>{m.icon}</button>;
  return (
    <div className="doc-style">
      <div className="doc-style-row" role="group" aria-label="Words">
        {[...marksOf(words, mod), { label: 'Strikethrough', on: s.strike, icon: I.strike, run: run((c) => c.toggleStrike()) }].map(button)}
      </div>
      <div className="doc-style-kinds" role="group" aria-label="Paragraph style">
        {KINDS.map(([id, label, key]) => <button key={id} type="button" data-kind={id === 'mono' ? 'code' : id} title={id === 'mono' ? label : `${label} (${mod}+Alt+${key})`} aria-pressed={s.style === id && !(id === 'p' && s.quote)} onClick={pick(style(id))}>{label}</button>)}
        <button type="button" data-kind="quote" title="Quote" aria-pressed={s.quote} onClick={pick(run((c) => c.toggleBlockquote()))}>Quote</button>
      </div>
      <div className="doc-style-row" role="group" aria-label="Lists">
        {[{ label: 'Bulleted list', on: s.bullet, icon: I.list, keys: `${mod}+Shift+8`, run: run((c) => c.toggleBulletList()) },
          { label: 'Numbered list', on: s.ordered, icon: I.ordered, keys: `${mod}+Shift+7`, run: run((c) => c.toggleOrderedList()) },
          { label: 'Checklist', on: s.task, icon: I.task, keys: `${mod}+Shift+9`, run: run((c) => c.toggleTaskList()) }].map(button)}
      </div>
    </div>
  );
}

interface NotesBarParts {
  mod: string;
  /** With the Desk on, the tools for writing stand at the foot of the page, and the bar has what is for all notes. */
  foot: { /** Back to all notes. */ all: () => void; make: () => void; /** Null while Mobius listens already. */ dictate: (() => void) | null; meeting: (() => void) | null } | null;
  /** What Add puts in the note. */
  add: readonly MenuEntry[];
  share: readonly MenuEntry[];
  onChecklist: () => void;
  /** The table the caret is in, for another app. */
  onUseTable: () => void;
  onListen: () => void;
  /** Showing or typing the Markdown itself. */
  markdown: { on: boolean; toggle: () => void };
  /** What Mobius is listening to, with the way to stop it. */
  stops: ReactNode;
  /** The comments on the note, in their panel; null where they are not kept. */
  comments: { count: number; open: boolean; toggle: () => void } | null;
}

const MIC = <svg viewBox="0 0 20 20" aria-hidden="true"><rect x="7.500" y="3" width="5" height="9" rx="2.500" /><path d="M5 9.500a5 5 0 0 0 10 0M10 14.500V17" /></svg>;

function Bar({ words, mod, foot, add, share, onChecklist, onUseTable, onListen, markdown, stops, comments }: NotesBarParts & { words: Words | null }) {
  const s = words?.s;
  const checklist: BarTool = { label: 'Checklist', title: `Checklist (${mod}+Shift+9)`, icon: I.task, ...(s ? { pressed: s.task } : {}), run: onChecklist };
  const fixed: BarTool[] = [...(words ? [{ label: 'Style', title: 'Style: headings, marks and lists', icon: I.style, panel: (close: () => void) => <NoteStylePanel words={words} mod={mod} close={close} /> }] : []), checklist];
  const run = words?.run;
  // The row and column tools of the table the caret is in, only while it is there.
  const table: BarTool[] = s?.table && run ? [{ label: 'Table', title: 'Rows and columns of this table', icon: I.table, menu: [
    { label: 'Add a row above', run: run((c) => c.addRowBefore()) }, { label: 'Add a row below', run: run((c) => c.addRowAfter()) }, { label: 'Delete the row', run: run((c) => c.deleteRow()) },
    { label: 'Add a column before', separated: true, run: run((c) => c.addColumnBefore()) }, { label: 'Add a column after', run: run((c) => c.addColumnAfter()) }, { label: 'Delete the column', run: run((c) => c.deleteColumn()) },
    { label: 'Use in…', separated: true, run: onUseTable },
    { label: 'Delete the table', separated: true, run: run((c) => c.deleteTable()) },
  ] }] : [];
  const tools: ToolList[] = [
    ...(words ? [{ label: 'Style', entries: [
      ...KINDS.map(([id, label]) => ({ label, checked: words.s.style === id, run: words.style(id) })),
      ...marksOf(words, mod).map((m) => ({ label: m.label, checked: m.on, run: m.run, ...(m.keys ? { keys: m.keys } : {}) })),
      { label: 'Strikethrough', checked: words.s.strike, run: words.run((c) => c.toggleStrike()) }, { label: 'Code', checked: words.s.code, run: words.run((c) => c.toggleCode()) },
      { label: 'Bulleted list', checked: words.s.bullet, run: words.run((c) => c.toggleBulletList()) }, { label: 'Numbered list', checked: words.s.ordered, run: words.run((c) => c.toggleOrderedList()) },
      { label: 'Quote', checked: words.s.quote, run: words.run((c) => c.toggleBlockquote()) },
    ] }] : []),
    { label: 'Note', entries: [{ label: 'Checklist', icon: I.task, run: onChecklist }] },
    { label: 'Share', entries: share.map(({ separated: _line, ...e }) => e) },
  ];
  const make: BarTool | null = foot && { label: 'New note', title: `New note (${mod}+N)`, icon: I.write, run: foot.make };
  // At the foot, by hand: what words look like, a list to tick, what goes in the page, and what is said aloud.
  const writing: BarTool[] = foot && make ? [
    ...(words ? [{ label: 'Style', title: 'Style: headings, marks and lists', icon: I.style, menu: tools[0]!.entries }] : []),
    checklist,
    { label: 'Add to the note', title: 'Add a picture, a file, a table, a link', icon: I.attach, menu: add.filter((e) => !/^(Dictate|Record a meeting)$/.test(e.label)) },
    { label: 'Listen', title: 'Say it, or record a meeting', icon: MIC, menu: [{ label: 'Dictate', disabled: !foot.dictate, run: foot.dictate ?? (() => undefined) }, { label: 'Record a meeting', disabled: !foot.meeting, run: foot.meeting ?? (() => undefined) }] },
    make,
  ] : [];
  return <>
    {foot && !markdown.on && <FootTools label="Write" tools={writing} />}
    <OneBarEnd>{stops}{comments && <OneTool tool={{ label: 'Comments', title: 'Comments on this note', icon: I.comment, pressed: comments.open, run: comments.toggle, ...(comments.count > 0 ? { count: comments.count, name: comments.count === 1 ? '1 comment' : `${comments.count} comments` } : {}) }} />}</OneBarEnd>
    {markdown.on && <OneBarEnd><button type="button" className="note-insert-btn" aria-pressed title="Back to the formatted note" onClick={markdown.toggle}>Markdown</button></OneBarEnd>}
    <OneBarEnd last><OneTool align="end" tool={{ label: 'Share', title: 'Share: copy, export or print', icon: I.share, menu: share }} /></OneBarEnd>
    {foot && make && !markdown.on
      ? <OneBarTools app="notes" first={make} fixed={[{ label: 'Search', name: 'Search notes', title: `Search notes (${mod}+O)`, icon: I.find, run: () => sendCommand('open-note') }]} groups={[table]} name={[{ label: 'All notes', run: foot.all }, { label: 'Read aloud', separated: true, run: onListen }]} tools={[{ label: 'Add', entries: add }, ...tools]} />
      : <OneBarTools app="notes" add={add} fixed={fixed} groups={[table]} name={[...(foot ? [{ label: 'All notes', run: foot.all }] : []), { label: 'Read aloud', run: onListen }]} tools={tools} />}
  </>;
}

function EditorBar({ editor, ...rest }: NotesBarParts & { editor: Editor }) {
  const words = useNoteWords(editor);
  return <>
    <ToolbarUndoFrom undo={words.run((c) => c.undo())} redo={words.run((c) => c.redo())} canUndo={words.s.undo} canRedo={words.s.redo} />
    <Bar words={words} {...rest} />
  </>;
}
/** `editor` is null while the note is shown as its Markdown, where the marks are typed. */
export function NotesBar({ editor, ...rest }: NotesBarParts & { editor: Editor | null }) {
  return editor ? <EditorBar editor={editor} {...rest} /> : <Bar words={null} {...rest} />;
}

/** The marks for the chosen words, at the start of the small bar beside them. */
export function NoteMarks({ editor, mod, onLink }: { editor: Editor; mod: string; onLink: () => void }) {
  const words = useNoteWords(editor);
  return (
    <span className="selection-marks" role="group" aria-label="Marks">
      {[...marksOf(words, mod), { label: words.s.link ? 'Remove the link' : 'Link', on: words.s.link, icon: I.link, keys: `${mod}+K`, run: () => (words.s.link ? editor.chain().focus().unsetLink().run() : onLink()) }].map((m) => (
        <button key={m.label} type="button" className="selection-btn" aria-label={m.label} title={`${m.label} (${m.keys})`} aria-pressed={m.on} onPointerDown={(e) => e.preventDefault()} onClick={m.run}>{m.icon}</button>
      ))}
    </span>
  );
}
