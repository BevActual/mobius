import { listOf } from '../../common/between/handing';
import { givePicked } from '../../common/between/from-page';
import { useHanded } from '../../common/between/useHanded';
import { settleGone, settleIn, settleKept } from '../../common/pages/settle';
import { notePlace, placeOf } from '../../common/pages/doc-places';
import { useContext, useEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent } from 'react';
import { openWebLink } from '../../common/between/web-link';
import { createPortal } from 'react-dom';
import { EditorContent, useEditorState, type Editor } from '@tiptap/react';
import { Extension, generateHTML } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { Markdown } from '@tiptap/markdown';
import { TaskItem } from '@tiptap/extension-list';
import { PageTaskList } from '../../common/pages/list-read';
import { BulletToTask } from '../../common/pages/task-shortcut';
import { Placeholder } from '@tiptap/extensions';
import { Plugin, PluginKey, TextSelection } from '@tiptap/pm/state';
import { KeptStates, keepLeft, loadIntoEditor, replaceAsEdit, replacedText } from '../../editor/editor-load';
import { useLiveLink } from '../../editor/live-editor';

/** Each document's editor state, kept while Mobius is open (KeptStates): across documents and across leaving Docs. */
const DOC_STATES = new KeptStates();
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import type { Node as PmNode } from '@tiptap/pm/model';
import { KEPT_EVENT, keepTurn, keptTurns, turnId, useDiscardTurn } from '../../review/ReviewStrip';
import { turnShown } from '../../review/shown-turn';
import { readBefore } from '../../review/readBefore';
import { useLanded } from '../../editor/landed';
import { beforeOf, carryEdits, changeGroups, diffCounts, diffLines, undoGroup, type DiffLine } from '../../editor/line-diff';
import { liveTitle } from '../../common/library/notes-state';
import { newItemIn, startPage } from '../../common/library/NotesSidebar';
import { untitledHeading } from '../notes/NoteEditor';
import { CarryOn } from '../../common/pages/CarryOn';
import { EmptyState } from '../../common/basics/EmptyState';
import { PagePreview } from '../../common/library/StartChoices';
import { DOC_STARTS } from '../../common/library/starts';
import { pageKey, pathOfKey, type NotesState } from '../../common/library/useNotes';
import { useWayMarks } from '../../common/pages/useWayMarks';
import type { ReactNode } from 'react';
import { isNotesFailure, type NoteComment } from '@mobius/shared';
import { ReviewActions, TryAnotherContext, WhyThis, useTurnAsk, useTurnSaid, whyLine } from '../../review/ReviewBar';
import { SecondLookCard, showRange, showWords } from '../../mobius/SecondLook';
import { heldChecks, lookAt, type Check } from '../../mobius/second-look';
import { swapWords } from '../../mobius/second-look-edit';
import { changeBlocks, useTallChanges, type ChangeView } from '../../editor/change-blocks';
import { usePublishSuggestions } from '../../common/pages/Comments';
import { headingsOf, markdownOf, type PageHeading } from '../../editor/editor-markdown';
import { redrawMarks, useSteadyEditor } from '../../editor/editor-steady';
import { useWhenPaused } from '../../common/basics/use-when-paused';
import { fileAddress, fileMarkdown, ownMarked, readFile } from '../../common/library/note-files';
import { chosenRange, markChosen } from '../../common/pages/chosen-words';
import { DocMargin } from './DocMargin';
import { DocBeside } from './DocBeside';
import { DocsBar } from './DocsBar';
import { DocPageSetup } from './DocPageSetup';
import { ASK_HERE } from '../../mobius/AskBox';
import { CommentComposer, CommentList, commentLine, useNoteComments } from '../../common/pages/NoteComments';
import { NoteHistory, dayOf } from '../../common/pages/NoteHistory';
import { onShowVersion } from '../../common/library/words-kept';
import { ThroughTime } from '../../common/pages/ThroughTime';
import { copyFormatted, copyText, pageAsHtml } from '../../common/pages/note-share';
import { FindMarks } from '../../common/pages/doc-find';
import { Footnote, FootnoteRef } from '../../common/pages/note-kept';
import { DocFind, findKeyOf } from '../../common/pages/DocFind';
import { linkTo, pageOfLink, pagesMatching } from '../../common/pages/note-links';
import { missingLinks, titleOfPath, typedWikiLink, wikiLink, wikiTarget } from '../notes/knowledge/wiki-links';
import { isTemplate, acceptGroup, COUNT_ORDER, countLabel, docStats, headingInView, headingSlug, tocMarkdown, type CountShown } from '../../common/pages/docs-view';
import { ContextMenu, type ContextMenuItem } from '../../common/basics/ContextMenu';
import { AppMenu, BAR_ICONS, barHeight, type BarTool, Button, Dialog, ListenButton, OneBarEnd, OneBarTools, OneTool, TextField, Menu, PanelTab, PointMenu, Segmented, ToolbarControls, ToolbarItem, ToolbarMode, ToolbarUndoFrom, UndoToast, useContextualTab, useNoSide, useOneBar, useInspector, useToolbarTabs, type MenuEntry } from '../../ui';
import { APP_ICONS } from '../../common/basics/Rail';
import { timeLabel } from '../../common/time/dates';
import { relativeTime } from '../../common/time/relative-time';
import { publishOutline, toHeading } from '../../common/pages/docs-outline';
import { DocTicks } from './DocTicks';
import { DocOutlinePanel } from '../../common/pages/DocOutlinePanel';
import { docPictures } from './publish/publish-layout';
import { picturesForOffice } from '../../common/media/drawn-picture';
import { loadSetup, pageRule, saveSetup, textWidth, type PageSetup } from './doc-page-setup';
import { Highlight } from '../../common/pages/note-highlight';
import { DOC_COLOURS, DOC_FONTS, DOC_SIZES, WordsLookMark } from './doc-look';
import { Footnotes, docMarks } from './doc-marks';
import { docMath } from './doc-math';
import { DocFroms, figureChecks } from './DocFrom';
import { DocRepeat } from './DocRepeat';
import { docFrom, putLinked, withoutFrom, type FromHere } from './doc-from';
import { linkOf, sourceOfPasted } from '../../common/between/number-source';
import { CiteBook, citeOnPage, docCite } from './doc-cite';
import { DocCiting } from './DocCite';
import { DocWatermark, WATERMARKS, watermarkOf } from './doc-watermark';
import { goalShare, MOST_GOAL, setWordGoal, wordGoal } from './doc-goal';
import { DocCaption } from './doc-caption';
import { AlignedHeading, AlignedParagraph, DocAlignment, alignAt, type DocAlign } from './doc-align';
import { chosenPicture, docImage, DocPictureInLine, DocPictureLook, PICTURE_PLACES, PICTURE_WIDTHS, placedLook } from '../../common/pages/doc-picture';
import { DocTableKit, DocTableLook } from './doc-table';
import { DocListLook, DocOrderedList } from './doc-list';
import { DocSectionBreak, type SectionLook } from './doc-section';
import { dateText } from './doc-symbols';
import { DocSymbols } from './DocSymbols';
import { DOC_MODES, SuggestAdd, SuggestDel, countSuggestions, settleAll, settleSuggestion, suggesting, suggestionAt, type DocMode } from './doc-suggest';
import './docs.css';
import '../../common/pages/doc-picture.css';
import '../../common/pages/picture-grips.css';
import '../../common/pages/docs-one.css';
import { afterPaint, askingMobius, focusOpened } from '../../ui/frame';
import { EMAIL_NEEDS_ACCOUNT, emailFile } from '../../common/between/email-file';
import { saveToPdfs } from '../../common/pages/save-pdf';
import { useMadeWorld } from '../../common/made/made-data';
import { docChecks } from './doc-checks';

export const DEFAULT_FOLDER = 'Documents';

/** Docs' sidebar is in its own file, on the shared frame. */
export { DocsSidebar } from './DocsSidebar';

/** What Mobius's writing tools do: each is a request to the agent, about the selection or the whole document. */
/** `comment` asks Mobius to answer a comment: its selection is the comment thread, as commentLine writes it. */
export type WritingTool = 'proofread' | 'friendlier' | 'shorter' | 'summarise' | 'comment';
export const WRITING_TOOLS: { id: WritingTool; label: string }[] = [
  { id: 'proofread', label: 'Proofread' },
  { id: 'friendlier', label: 'Rewrite · friendlier' },
  { id: 'shorter', label: 'Make it shorter' },
  { id: 'summarise', label: 'Summarize the doc' },
];

/** The ways a paragraph can sit, as Word names them, each with its lines drawn that way. */
/** The section breaks the Insert tab offers: how the new section starts, or what changes from it. */
const SECTION_WAYS: readonly { label: string; look: Partial<SectionLook> }[] = [
  { label: 'On a new page', look: {} },
  { label: 'On the same page', look: { start: 'continuous' } },
  { label: 'Landscape pages from here', look: { landscape: true } },
  { label: 'Upright pages from here', look: { landscape: false } },
  { label: 'Two columns from here', look: { start: 'continuous', columns: 2 } },
  { label: 'One column from here', look: { start: 'continuous', columns: 1 } },
];

const ALIGN_WAYS: readonly { id: DocAlign | 'left'; label: string; icon: string }[] = [
  { id: 'left', label: 'Left', icon: 'M4 5.5h12M4 8.5h7M4 11.5h12M4 14.5h7' },
  { id: 'center', label: 'Center', icon: 'M4 5.5h12M6.5 8.5h7M4 11.5h12M6.5 14.5h7' },
  { id: 'right', label: 'Right', icon: 'M4 5.5h12M9 8.5h7M4 11.5h12M9 14.5h7' },
  { id: 'justify', label: 'Justify', icon: 'M4 5.5h12M4 8.5h12M4 11.5h12M4 14.5h12' },
];

export const countWords = (text: string) => (text.match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) ?? []).length;

/** The paragraph styles, with the editor's own keys for each (Ctrl+Alt and a number, or C for code). */
const STYLES = [
  { id: 'p', label: 'Body', key: '0' },
  { id: 'h1', label: 'Title', key: '1' },
  { id: 'h2', label: 'Heading', key: '2' },
  { id: 'h3', label: 'Subheading', key: '3' },
  { id: 'code', label: 'Code', key: 'C' },
] as const;

/** The document's typeface: the app's sans-serif, as in Notes, or a serif for those who write long pieces in one. Per device. */
type DocFont = 'sans' | 'serif';
const FONT_KEY = 'mobius.docs.font';
const readFont = (): DocFont => { try { return window.localStorage.getItem(FONT_KEY) === 'serif' ? 'serif' : 'sans'; } catch { return 'sans'; } };

/** Whether the outline shows beside the page. Per device; shown unless hidden. */
const OUTLINE_KEY = 'mobius.docs.outline';
const readOutline = () => { try { return window.localStorage.getItem(OUTLINE_KEY) !== '0'; } catch { return true; } };

/** What the foot counts, one at a time as in Pages: a click shows the next. Per device. */
const COUNT_NEXT: Record<CountShown, string> = { words: 'characters', characters: 'reading time', minutes: 'words' };
const COUNT_KEY = 'mobius.docs.count';
const readCount = (): CountShown => { try { const v = window.localStorage.getItem(COUNT_KEY); return COUNT_ORDER.includes(v as CountShown) ? v as CountShown : 'words'; } catch { return 'words'; } };

/** The quiet line under the title ("Edited just now · 148 words"), drawn in the page after the first heading, as the
 *  timeless mock has it. Its count is a button that shows the next count. Read from `look` when told to look again. */
interface MetaLine { text: string; count: string; next: string; onCount: () => void; /** How far along the word goal, 0 to 1, when there is one and words are counted. */ goal?: number }
const metaKey = new PluginKey<DecorationSet>('doc-meta');
function metaDecorations(doc: PmNode, look: () => MetaLine | null): DecorationSet {
  const line = look();
  if (!line) return DecorationSet.empty;
  const first = doc.firstChild;
  // After the title when the document starts with one; otherwise at the top.
  const at = first && first.type.name === 'heading' && Number(first.attrs.level) === 1 ? first.nodeSize : 0;
  const draw = () => {
    const p = document.createElement('p');
    p.className = 'doc-meta';
    p.contentEditable = 'false';
    if (line.text) p.append(`${line.text} · `);
    const count = document.createElement('button');
    count.type = 'button';
    count.className = 'doc-meta-count';
    count.title = `Show ${line.next} instead`;
    count.textContent = line.count;
    if (line.goal !== undefined) { count.dataset.goal = line.goal >= 1 ? 'met' : 'under'; count.style.setProperty('--goal', `${Math.round(line.goal * 100)}%`); }
    count.addEventListener('mousedown', (e) => e.preventDefault());
    count.addEventListener('click', () => look()?.onCount());
    p.append(count);
    return p;
  };
  return DecorationSet.create(doc, [Decoration.widget(at, draw, { side: -10, key: `meta:${line.text}:${line.count}:${line.goal ?? ''}`, ignoreSelection: true, stopEvent: () => true })]);
}
const docMeta = (look: () => MetaLine | null) => Extension.create({
  name: 'docMeta',
  addProseMirrorPlugins() {
    return [new Plugin<DecorationSet>({
      key: metaKey,
      state: {
        init: (_, state) => metaDecorations(state.doc, look),
        apply: (tr, old) => (tr.docChanged || tr.getMeta(metaKey) ? metaDecorations(tr.doc, look) : old),
      },
      props: { decorations: (state) => metaKey.getState(state) },
    })];
  },
});

/** The words open comments are about, marked in the page. `quotes` is read when the plugin is told to look again. */
const commentKey = new PluginKey<DecorationSet>('doc-comments');
function commentDecorations(doc: PmNode, quotes: readonly string[]): DecorationSet {
  const marks: Decoration[] = [];
  const left = new Set(quotes.filter((q) => q.trim()));
  doc.descendants((node, pos) => {
    if (!left.size) return false;
    if (!node.isTextblock) return true;
    const text = node.textContent;
    for (const q of [...left]) {
      const at = text.indexOf(q);
      if (at < 0) continue;
      marks.push(Decoration.inline(pos + 1 + at, pos + 1 + at + q.length, { class: 'note-commented', 'data-quote': q }));
      left.delete(q);
    }
    return false;
  });
  return DecorationSet.create(doc, marks);
}
const docComments = (quotes: () => readonly string[]) => Extension.create({
  name: 'docComments',
  addProseMirrorPlugins() {
    return [new Plugin<DecorationSet>({
      key: commentKey,
      state: {
        init: (_, state) => commentDecorations(state.doc, quotes()),
        apply: (tr, old) => (tr.docChanged || tr.getMeta(commentKey) ? commentDecorations(tr.doc, quotes()) : old),
      },
      props: { decorations: (state) => commentKey.getState(state) },
    })];
  },
});

const keep = (e: { preventDefault: () => void }) => e.preventDefault();

/** Alt+Shift+D puts today's date at the caret, as in Word. */
const todayKey = Extension.create({
  name: 'docToday',
  // By the key's place (KeyD), not its letter: Alt changes the letter on a Mac, and a shortcut map named by letters
  // here took Enter's place in the keymaps after it.
  addProseMirrorPlugins() {
    return [new Plugin({
      key: new PluginKey('docToday'),
      props: {
        handleKeyDown: (view, e) => {
          if (!e.altKey || !e.shiftKey || e.ctrlKey || e.metaKey || e.code !== 'KeyD') return false;
          view.dispatch(view.state.tr.insertText(dateText(new Date())).scrollIntoView());
          return true;
        },
      },
    })];
  },
});
const Icon = ({ d, children }: { d?: string; children?: ReactNode }) => <svg viewBox="0 0 20 20" aria-hidden="true">{d ? <path d={d} /> : children}</svg>;

/** Aa's panel: the styles and marks, under its button, closed by a click away or Escape. Stays open while formatting. */
function Panel({ label, buttonLabel, title, button, marked, children }: { label: string; buttonLabel: string; title: string; button: ReactNode; marked: boolean; children: () => ReactNode }) {
  const [open, setOpen] = useState(false);
  const at = useRef<HTMLButtonElement>(null);
  const r = open ? at.current?.getBoundingClientRect() : undefined;
  return (
    <>
      <button ref={at} type="button" className="doc-tool doc-aa-btn" aria-label={buttonLabel} title={title} aria-haspopup="dialog" aria-expanded={open} data-marked={marked || undefined} onPointerDown={keep} onClick={() => setOpen((o) => !o)}>{button}</button>
      {open && createPortal(
        <>
          <div className="doc-writing-scrim" onMouseDown={() => setOpen(false)} />
          <div className="doc-aa-panel glass" role="dialog" aria-label={label} style={{ top: (r?.bottom ?? 0) + 8, left: Math.max(8, Math.min(r?.left ?? 0, window.innerWidth - 280)) }}
            onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(false); at.current?.focus(); } }}>
            {children()}
          </div>
        </>,
        document.body,
      )}
    </>
  );
}

/** The styles in the Aa panel, biggest first, as Apple Notes and Pages list them. */
const STYLES_SHOWN = [STYLES[1], STYLES[2], STYLES[3], STYLES[0], STYLES[4]];

/** Docs' tabs in the window's top bar, with their Alt letters. */
const DOC_TABS = [{ id: 'home', label: 'Home', key: 'H' }, { id: 'insert', label: 'Insert', key: 'N' }, { id: 'layout', label: 'Layout', key: 'P' }, { id: 'review', label: 'Review', key: 'R' }] as const;
/** Share's choices: a copy, a file in another form, or paper. */
const shareRows = (onShare: (how: ShareHow) => void, canEmail = false, canRepeat = false): MenuEntry[] => [
  { label: 'Copy', run: () => onShare('formatted') },
  { label: 'Copy as Markdown', run: () => onShare('markdown') },
  ...(canEmail ? [{ label: 'Email as Word', run: () => onShare('email-docx'), separated: true }, { label: 'Email as PDF', run: () => onShare('email-pdf') }] : [{ ...EMAIL_NEEDS_ACCOUNT, separated: true }]),
  { label: 'Export as web page', run: () => onShare('html'), separated: true },
  { label: 'Export as Markdown', run: () => onShare('md') },
  { label: 'Export as Word (.docx)', run: () => onShare('docx') },
  ...(canRepeat ? [{ label: 'Share so others can repeat it…', run: () => onShare('repeat') }] : []),
  { label: 'Print or save as PDF…', run: () => onShare('print'), separated: true },
  { label: 'Save to PDFs', run: () => onShare('pdf') },
];

/** Declares Docs' tabs, only while its toolbar is the window's (the wiki keeps its bar on the page). */
function DocTabs() {
  useToolbarTabs(DOC_TABS);
  return null;
}

/** Earlier versions' key, as in Google Docs: Ctrl+Alt+Shift+H (⌘⌥⇧H on a Mac). */
const HISTORY_KEYS = /Mac|iPhone|iPad/.test(typeof navigator === 'undefined' ? '' : navigator.platform) ? '⌘⌥⇧H' : 'Ctrl+Alt+Shift+H';
const docMod = HISTORY_KEYS.startsWith('⌘') ? '⌘' : 'Ctrl+';
const isHistoryKey = (e: KeyboardEvent) => (e.ctrlKey || e.metaKey) && e.altKey && e.shiftKey && e.code === 'KeyH';

/**
 * The format bar in one row, as Notes has it: Aa opens a panel with the styles, marks and lists; the bar keeps what is
 * reached for while writing (checklist, link, insert, and the table's rows and columns while in one), then the
 * document's own things on the right. In Docs it is the window's toolbar (`inFrame`); the wiki keeps it on the page.
 * On the frame, Outline (the right dock's panel) and History are in the window's ⋯, and when the toolbar is short Checklist gives way
 * (it is in Aa's lists too) and Writing tools shows only its pen.
 */
function Toolbar({ editor, onTool, busy, extras, trailing, own, inFrame, flush = false }: {
  own?: DocBarOwn;
  /** In the top bar, the tools start right after the title rather than in its middle (Knowledge, as Sheets). */
  flush?: boolean;
  editor: Editor;
  onTool?: (tool: WritingTool, selection: string | null) => void;
  busy: boolean;
  /** What the document can do beyond writing; absent where the folder does not keep these (the wiki). */
  extras: { /** Whether it can be shared as a folder others can repeat (DocRepeat.tsx). */ canRepeat?: boolean; /** What is done to the whole document: rename, move, trash. */ file?: readonly MenuEntry[]; onLink: () => void; onFile?: () => void; /** The card that finds a paper to cite (DocCite.tsx). */ onCite?: () => void; onHistory?: () => void; onShare?: (how: ShareHow) => void; canEmail?: boolean; outline: boolean; onOutline: () => void; comments: number; commentsOpen: boolean; onComments?: () => void; onComment?: () => void; onNextComment?: () => void; font: DocFont; onFont: (font: DocFont) => void; mode?: DocMode; onMode?: (mode: DocMode) => void; /** The page's own settings, for Style at the side. */ page?: ReactNode; onPageSetup?: () => void; onFind?: () => void; onSymbol?: () => void; onGoal?: () => void; count?: { label: string; next: string; onNext: () => void } };
  /** The folder's own controls at the end of the row (Knowledge's versions). */
  trailing?: ReactNode;
  /** Drawn in the window's toolbar (zone 3 of the frame) rather than above the page. */
  inFrame: boolean;
}) {
  const state = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      style: e.isActive('heading', { level: 1 }) ? 'h1' : e.isActive('heading', { level: 2 }) ? 'h2' : e.isActive('heading', { level: 3 }) ? 'h3' : e.isActive('codeBlock') ? 'code' : 'p',
      bold: e.isActive('bold'), italic: e.isActive('italic'), underline: e.isActive('underline'), strike: e.isActive('strike'), code: e.isActive('code'), link: e.isActive('link'),
      undo: e.can().undo(), redo: e.can().redo(),
      highlight: e.isActive('highlight'), sup: e.isActive('superscript'), sub: e.isActive('subscript'),
      look: { color: (e.getAttributes('wordsLook').color as string | null) ?? null, font: (e.getAttributes('wordsLook').font as string | null) ?? null, size: (e.getAttributes('wordsLook').size as number | null) ?? null },
      bullet: e.isActive('bulletList'), ordered: e.isActive('orderedList'), task: e.isActive('taskList'), quote: e.isActive('blockquote'), table: e.isActive('table'),
      image: e.isActive('image'), picture: chosenPicture(e.state), alt: e.isActive('image') ? String(e.getAttributes('image').alt ?? '') : '',
      align: alignAt(e),
      empty: e.state.selection.empty,
      suggestions: countSuggestions(e.state.doc),
    }),
  });
  const run = (f: (c: ReturnType<Editor['chain']>) => ReturnType<Editor['chain']>) => () => { f(editor.chain().focus()).run(); };
  const setStyle = (id: string) => {
    const c = editor.chain().focus();
    if (id === 'p') c.setParagraph().run();
    else if (id === 'code') c.toggleCodeBlock().run();
    else c.setHeading({ level: Number(id.slice(1)) as 1 | 2 | 3 }).run();
  };
  const selectedText = () => {
    const { from, to, empty } = editor.state.selection;
    return empty ? null : editor.state.doc.textBetween(from, to, '\n');
  };
  const mod = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl+';
  const marked = state.bold || state.italic || state.strike || state.code || state.highlight || state.sup || state.sub || state.style !== 'p' || state.bullet || state.ordered || state.quote || state.task;
  const tableIcon = <Icon><rect x="3.5" y="4.5" width="13" height="11" rx="1.5" /><path d="M3.5 8.5h13M3.5 12h13M8 4.5v11M12 4.5v11" /></Icon>;
  const tableRows: MenuEntry[] = [
    { label: 'Add a row above', run: run((c) => c.addRowBefore()) },
    { label: 'Add a row below', run: run((c) => c.addRowAfter()) },
    { label: 'Add a column before', run: run((c) => c.addColumnBefore()) },
    { label: 'Add a column after', run: run((c) => c.addColumnAfter()) },
    { label: 'Delete the row', run: run((c) => c.deleteRow()), separated: true },
    { label: 'Delete the column', run: run((c) => c.deleteColumn()) },
    { label: 'Delete the table', run: run((c) => c.deleteTable()), danger: true },
  ];
  const imageIcon = <Icon><rect x="3.5" y="4.5" width="13" height="11" rx="1.5" /><circle cx="7.5" cy="8.5" r="1.2" /><path d="m4 14 4-3.5 3 2.5 2-1.5 3.5 2.5" /></Icon>;
  // The tabs (the window's top bar, docs/design/guide.md): Home for writing, Insert, Layout for the page, and Review for
  // the document's mode, suggestions, comments, versions and Mobius's read of it.
  // While the caret is in a table, the Table tab comes and is chosen; leaving the table goes back to the tab before.
  const one = useOneBar() && inFrame;
  // Read aloud, chosen from Review: its button stands in the bar while it is wanted.
  const [reading, setReading] = useState(false);
  useContextualTab({ id: 'table', label: 'Table', icon: tableIcon, key: 'T', when: inFrame && !one && state.table });
  // A picture chosen on the page: its Picture tab.
  useContextualTab({ id: 'image', label: 'Picture', icon: imageIcon, key: 'J', when: inFrame && !one && state.image });
  if (inFrame) {
    // The timeless toolbar (Docs on the frame): the style, B I U, then lists, table and link, then Share. What is used
    // less often is at the top of the window's one ⋯ (AppMenu): the other lists and marks, Insert, Mobius's writing tools
    // and the document's options.
    const styleName = STYLES.find((s) => s.id === state.style)?.label ?? 'Body';
    const mobiusIcon = <svg viewBox="0 0 20 20" aria-hidden="true">{APP_ICONS.agent}</svg>;
    // The less-used tools give way first when the top bar is short of room: they drop into its ⋯ menu.
    const btn = (label: string, title: string, pressed: boolean | undefined, onClick: () => void, icon: ReactNode, extra: { gives?: boolean } = {}) => {
      const b = <button type="button" className="strip-btn doc-bar-btn" aria-label={label} title={title} {...(pressed === undefined ? {} : { 'aria-pressed': pressed })} onPointerDown={keep} onClick={onClick}>{icon}</button>;
      return extra.gives ? <ToolbarItem priority="low">{b}</ToolbarItem> : b;
    };
    const viewing = extras.mode === 'viewing';
    const alignNow = ALIGN_WAYS.find((w) => w.id === (state.align ?? 'left')) ?? ALIGN_WAYS[0]!;
    // A table of contents at the caret, made from the headings now; inserted again, it is up to date.
    const insertToc = () => {
      const toc = tocMarkdown(headingsOf(editor.state.doc));
      if (!toc) { editor.commands.focus(); return; }
      editor.chain().focus().insertContent(toc, { contentType: 'markdown' }).run();
    };
    const formats: MenuEntry[] = viewing ? [] : [
      { label: 'Numbered list', checked: state.ordered, keys: `${mod}Shift+7`, run: run((c) => c.toggleOrderedList()) },
      { label: 'Checklist', checked: state.task, keys: `${mod}Shift+9`, run: run((c) => c.toggleTaskList()) },
      { label: 'Quote', checked: state.quote, keys: `${mod}Shift+B`, run: run((c) => c.toggleBlockquote()) },
      { label: 'Strikethrough', checked: state.strike, keys: `${mod}Shift+S`, run: run((c) => c.toggleStrike()) },
      { label: 'Code', checked: state.code, keys: `${mod}E`, run: run((c) => c.toggleCode()) },
      // Also here for when the toolbar is too narrow for its own Underline, Table and Link.
      { label: 'Underline', checked: state.underline, keys: `${mod}U`, run: run((c) => c.toggleUnderline()) },
      { label: 'Highlight', checked: state.highlight, keys: `${mod}Shift+H`, run: run((c) => c.toggleHighlight()) },
      { label: 'Superscript', checked: state.sup, keys: `${mod}.`, run: run((c) => c.toggleSuperscript()) },
      { label: 'Subscript', checked: state.sub, keys: `${mod},`, run: run((c) => c.toggleSubscript()) },
      { label: state.link ? 'Remove the link' : 'Add a link…', run: () => (state.link ? editor.chain().focus().extendMarkRange('link').unsetLink().run() : extras.onLink()), separated: true },
      { label: 'Insert a table', icon: tableIcon, run: run((c) => c.insertTable({ rows: 3, cols: 3, withHeaderRow: true })) },
      ...(extras.onFile ? [{ label: 'Insert a picture or file…', run: extras.onFile }] : []),
      { label: 'Insert a divider', run: run((c) => c.setHorizontalRule()) },
      { label: 'Insert a code block', keys: `${mod}Alt+C`, run: run((c) => c.toggleCodeBlock()) },
      { label: 'Insert a table of contents', run: insertToc, disabled: headingsOf(editor.state.doc).length < 2 },
      { label: 'Insert a page break', keys: `${mod}Enter`, run: run((c) => c.setPageBreak()) },
      { label: 'Insert a section break', run: run((c) => c.setSectionBreak()) },
      { label: 'Insert a footnote', keys: 'Ctrl+Alt+F', run: run((c) => c.insertFootnote()) },
      ...(extras.onCite ? [{ label: 'Insert a citation…', keys: `${mod}Alt+R`, run: extras.onCite }] : []),
      { label: 'Insert a caption', run: run((c) => c.insertCaption()) },
      { label: 'Insert an equation', keys: 'Alt+=', run: run((c) => c.insertMath(false)) },
      { label: 'Insert an equation on its own line', run: run((c) => c.insertMath(true)) },
      ...(extras.onSymbol ? [{ label: 'Insert a symbol…', run: extras.onSymbol }] : []),
      { label: 'Insert today’s date', keys: 'Alt+Shift+D', run: run((c) => c.insertContent(dateText(new Date()))) },
    ];
    const more: MenuEntry[] = [
      ...formats,
      // Suggestions, all at once (one at a time from the page's right-click menu).
      ...(state.suggestions > 0 ? [
        { label: `Accept all suggestions (${state.suggestions})`, separated: true, run: () => { settleAll(editor, true); } },
        { label: 'Reject all suggestions', run: () => { settleAll(editor, false); } },
      ] : []),
      // Mobius's writing tools: on the chosen words, or the whole document when none are chosen.
      ...(onTool && !viewing ? WRITING_TOOLS.map((t, i) => ({ label: t.label, icon: mobiusIcon, disabled: busy, separated: i === 0, run: () => onTool(t.id, t.id === 'summarise' ? null : selectedText()) })) : []),
      ...(extras.onComments ? [{ label: extras.commentsOpen ? 'Hide comments in the margin' : extras.comments ? `Show comments in the margin (${extras.comments} open)` : 'Show comments in the margin', run: extras.onComments, separated: true }] : []),
      { label: extras.outline ? 'Hide the outline' : 'Show the outline', run: extras.onOutline, separated: !extras.onComments },
      ...(extras.onHistory ? [{ label: 'Earlier versions…', keys: HISTORY_KEYS, run: extras.onHistory }] : []),
      ...(extras.onPageSetup ? [{ label: 'Page setup…', run: extras.onPageSetup }] : []),
      ...(extras.onGoal ? [{ label: 'Word goal…', run: extras.onGoal }] : []),
      extras.font === 'serif'
        ? { label: 'Use the sans-serif font', run: () => extras.onFont('sans') }
        : { label: 'Use a serif font', run: () => extras.onFont('serif') },
    ];
    const text = (label: string, title: string, onClick: () => void, extra: { pressed?: boolean; disabled?: boolean; danger?: boolean } = {}) => (
      <button type="button" className="strip-btn bar-text-btn" title={title} disabled={extra.disabled} data-danger={extra.danger || undefined}
        {...(extra.pressed === undefined ? {} : { 'aria-pressed': extra.pressed })} onPointerDown={keep} onClick={onClick}>{label}</button>
    );
    const share = extras.onShare && (() => {
      const onShare = extras.onShare;
      return (
        <Menu label="Share" align="end" entries={shareRows(onShare, extras.canEmail, extras.canRepeat)} trigger={<button type="button" className="strip-btn doc-bar-btn" aria-label="Share" title="Copy, export or print this document"><Icon d="M10 3.5v9M6.5 7 10 3.5 13.5 7M5.5 10.5v5h9v-5" /></button>} />
      );
    })();
    const link = () => (state.link ? editor.chain().focus().extendMarkRange('link').unsetLink().run() : extras.onLink());
    // The one-row bar: Add, Style and Review; what is for the whole document is under its name (DocsBar.tsx).
    if (one) {
      const modes: MenuEntry[] = extras.mode && extras.onMode ? DOC_MODES.map((m) => ({ label: m.id === 'editing' ? 'Edit the document' : m.id === 'suggesting' ? 'Suggest changes' : 'Just read', checked: m.id === extras.mode, run: () => extras.onMode!(m.id) })) : [];
      const addable = new Map([['Insert a picture or file…', 'Picture or file…'], ['Insert a table', 'Table'], ['Insert a divider', 'Line across the page'], ['Insert a code block', 'Code block'], ['Insert a table of contents', 'Table of contents'], ['Insert a page break', 'Page break'], ['Insert a citation…', 'Citation…'], ['Insert a footnote', 'Footnote'], ['Insert an equation', 'Equation'], ['Insert a symbol…', 'Symbol…'], ['Insert today’s date', 'Today’s date']]);
      const pictures: Record<string, ReactNode> = { 'Picture or file…': BAR_ICONS.picture, Table: BAR_ICONS.table, 'Code block': BAR_ICONS.code };
      const order = [...addable.values()];
      const insert = [
        ...formats.filter((e) => e.label.startsWith('Insert ')).map(({ separated: _line, ...e }) => {
          const name = addable.get(e.label);
          return { ...e, label: name ?? (e.label.slice(7).replace(/^an? /, '').replace(/^./, (c) => c.toUpperCase())), ...(name ? { add: true, ...(pictures[name] ? { icon: pictures[name] } : {}) } : {}) };
        }).sort((a, b) => (order.indexOf(a.label) + 1 || 99) - (order.indexOf(b.label) + 1 || 99)),
        ...SECTION_WAYS.map((w) => ({ label: w.label.startsWith('On ') ? `New section ${w.label.replace('On', 'on')}` : w.label, run: run((c) => c.setSectionBreak(w.look)) })),
      ];
      const shares = extras.onShare ? shareRows(extras.onShare, extras.canEmail, extras.canRepeat) : [];
      return (<>
        {!viewing && <ToolbarUndoFrom undo={run((c) => c.undo())} redo={run((c) => c.redo())} canUndo={state.undo} canRedo={state.redo} />}
        <OneBarEnd>
          {reading && <ListenButton id="docs" text={() => editor.getText({ blockSeparator: '\n\n' })} className="one-tool one-listen" startNow />}
          {extras.mode && extras.mode !== 'editing' && <button type="button" className="one-pill one-mode" title="Back to editing" onClick={() => extras.onMode?.('editing')}>{viewing ? 'Just reading' : 'Suggesting'}<svg viewBox="0 0 12 12" aria-hidden="true"><path d="m3.5 3.5 5 5M8.5 3.5l-5 5" /></svg></button>}
          {extras.onComments && <OneTool tool={extras.comments > 0 && extras.onNextComment
            ? { label: 'Comments', name: `${extras.comments} ${extras.comments === 1 ? 'comment' : 'comments'} waiting`, title: 'Go to the next comment', icon: BAR_ICONS.comment, count: extras.comments, run: extras.onNextComment }
            : { label: 'Comments', title: 'All comments, with the done ones', icon: BAR_ICONS.comment, pressed: extras.commentsOpen, run: extras.onComments }} />}
        </OneBarEnd>
        {shares.length > 0 && <OneBarEnd last><OneTool align="end" tool={{ label: 'Share', title: 'Share: copy, export or print', icon: BAR_ICONS.share, menu: shares }} /></OneBarEnd>}
        <DocsBar {...(own ? { app: own.app, extra: own.tools } : {})} state={state} share={shares.filter((e) => !e.label.startsWith('Print'))} viewing={viewing} mod={mod} aligns={ALIGN_WAYS} page={extras.page} insert={own ? [...insert, ...own.add.map((e) => ({ ...e, add: true }))] : insert}
          does={{
            bold: run((c) => c.toggleBold()), italic: run((c) => c.toggleItalic()), underline: run((c) => c.toggleUnderline()), strike: run((c) => c.toggleStrike()), code: run((c) => c.toggleCode()), highlight: run((c) => c.toggleHighlight()), sup: run((c) => c.toggleSuperscript()), sub: run((c) => c.toggleSubscript()),
            bullet: run((c) => c.toggleBulletList()), ordered: run((c) => c.toggleOrderedList()), task: run((c) => c.toggleTaskList()), quote: run((c) => c.toggleBlockquote()), link: () => { link(); },
            style: setStyle, align: (id) => { run((c) => c.setDocAlign(id as DocAlign | null))(); }, look: (change) => { run((c) => c.setWordsLook(change))(); },
          }}
          file={[
            ...(extras.file ?? []),
            ...(own?.name ?? []),
            ...(extras.onPageSetup ? [{ label: 'Page setup…', separated: true, run: extras.onPageSetup }] : []),
            ...(extras.onHistory ? [{ label: 'Earlier versions…', keys: HISTORY_KEYS, run: extras.onHistory }] : []),
            ...(extras.onShare ? [{ label: 'Print…', run: () => extras.onShare!('print') }] : []),
            { label: 'Outline', checked: extras.outline, separated: true, run: extras.onOutline },
            { label: 'Serif font', checked: extras.font === 'serif', run: () => extras.onFont(extras.font === 'serif' ? 'sans' : 'serif') },
            ...(extras.onGoal ? [{ label: 'Word goal…', run: extras.onGoal }] : []),
            ...(extras.count ? [{ label: `Show ${extras.count.next} under the title`, run: extras.count.onNext }] : []),
          ]}
          review={[
            ...(state.suggestions > 0 ? [{ label: `Accept all suggestions (${state.suggestions})`, icon: BAR_ICONS.tick, run: () => { settleAll(editor, true); } }, { label: 'Reject all suggestions', icon: BAR_ICONS.cross, run: () => { settleAll(editor, false); } }] : []),
            ...modes.map((m, i) => ({ ...m, separated: i === 0 })),
            ...(extras.onComment ? [{ label: 'Comment on the chosen words', separated: true, disabled: state.empty, run: extras.onComment }] : []),
            ...(extras.onComments ? [{ label: 'All comments', checked: extras.commentsOpen, run: extras.onComments }] : []),
            ...(extras.onFind ? [{ label: 'Find and replace…', separated: true, keys: `${mod}F`, run: extras.onFind }] : []),
            { label: 'Read aloud', checked: reading, run: () => setReading((on) => !on) },
          ]} />
      </>);
    }
    return (<>
      <DocTabs />
      {/* Undo and Redo are the shell's, pinned at the tool row's start on every tab: they press the document's own. */}
      {!viewing && <ToolbarUndoFrom undo={run((c) => c.undo())} redo={run((c) => c.redo())} canUndo={state.undo} canRedo={state.redo} />}
      {extras.mode === 'suggesting' && <ToolbarMode><span>Suggesting</span></ToolbarMode>}
      <ToolbarControls label="Text">
        <div className="doc-toolbar doc-bar" data-frame data-flush={flush || undefined} data-mode={extras.mode} role="toolbar" aria-label="Format">
          {!viewing && <>
          <span className="doc-bar-group">
            <Menu label="Paragraph style" entries={STYLES_SHOWN.map((s) => ({ label: s.label, checked: state.style === s.id, keys: `${mod}Alt+${s.key}`, run: () => setStyle(s.id) }))}
              trigger={<button type="button" className="doc-bar-style" aria-label={`Paragraph style: ${styleName}`} title="Paragraph style"><span>{styleName}</span><svg viewBox="0 0 12 12" aria-hidden="true"><path d="M3.5 5 6 7.5 8.5 5" /></svg></button>} />
            <Menu label="Font" entries={[{ label: 'Document font', checked: !state.look.font, run: run((c) => c.setWordsLook({ font: undefined })) }, ...DOC_FONTS.map((f, i) => ({ label: f, checked: state.look.font === f, separated: i === 0, run: run((c) => c.setWordsLook({ font: f })) }))]}
              trigger={<button type="button" className="doc-bar-style doc-bar-font" aria-label={`Font: ${state.look.font ?? 'Document font'}`} title="Font"><span>{state.look.font ?? 'Font'}</span><svg viewBox="0 0 12 12" aria-hidden="true"><path d="M3.5 5 6 7.5 8.5 5" /></svg></button>} />
            <ToolbarItem priority="low"><Menu label="Size" entries={[{ label: 'Document size', checked: state.look.size === null, run: run((c) => c.setWordsLook({ size: undefined })) }, ...DOC_SIZES.map((n, i) => ({ label: `${n}`, checked: state.look.size === n, separated: i === 0, run: run((c) => c.setWordsLook({ size: n })) }))]}
              trigger={<button type="button" className="doc-bar-style doc-bar-size" aria-label={`Size: ${state.look.size ?? 'Document size'}`} title="Size"><span>{state.look.size ?? '–'}</span><svg viewBox="0 0 12 12" aria-hidden="true"><path d="M3.5 5 6 7.5 8.5 5" /></svg></button>} /></ToolbarItem>
            {btn('Bold', `Bold (${mod}B)`, state.bold, run((c) => c.toggleBold()), <b>B</b>)}
            {btn('Italic', `Italic (${mod}I)`, state.italic, run((c) => c.toggleItalic()), <i>I</i>)}
            {btn('Underline', `Underline (${mod}U)`, state.underline, run((c) => c.toggleUnderline()), <u>U</u>, { gives: true })}
            {btn('Strikethrough', `Strikethrough (${mod}Shift+S)`, state.strike, run((c) => c.toggleStrike()), <s>S</s>, { gives: true })}
            {btn('Highlight', `Highlight (${mod}Shift+H)`, state.highlight, run((c) => c.toggleHighlight()),
              <Icon d="m11.5 4 4.5 4.5-6 6H5.5v-4.5zM9 6.5l4.5 4.5M4 16.5h12" />, { gives: true })}
            <ToolbarItem priority="low"><Menu label="Text color" entries={[{ label: 'Automatic', checked: !state.look.color, run: run((c) => c.setWordsLook({ color: undefined })) }, ...DOC_COLOURS.map((k, i) => ({ label: k.name, checked: state.look.color === k.value, separated: i === 0, icon: <span className="doc-swatch" style={{ background: k.value }} aria-hidden="true" />, run: run((c) => c.setWordsLook({ color: k.value })) }))]}
              trigger={<button type="button" className="strip-btn doc-bar-btn doc-bar-colour" aria-label={`Text color: ${DOC_COLOURS.find((k) => k.value === state.look.color)?.name ?? 'Automatic'}`} title="Text color"><span className="doc-colour-a">A</span><span className="doc-colour-bar" style={{ background: state.look.color ?? 'currentColor' }} aria-hidden="true" /></button>} /></ToolbarItem>
            {btn('Superscript', `Superscript (${mod}.)`, state.sup, run((c) => c.toggleSuperscript()), <Icon d="M3.5 7.5 9.5 15M9.5 7.5 3.5 15M12 4.6c0-.9.7-1.6 1.6-1.6s1.6.6 1.6 1.4c0 1.3-3.2 2.4-3.2 3.6h3.4" />, { gives: true })}
            {btn('Subscript', `Subscript (${mod},)`, state.sub, run((c) => c.toggleSubscript()), <Icon d="M3.5 5 9.5 12.5M9.5 5 3.5 12.5M12 12.6c0-.9.7-1.6 1.6-1.6s1.6.6 1.6 1.4c0 1.3-3.2 2.4-3.2 3.6h3.4" />, { gives: true })}
          </span>
          <span className="doc-bar-group">
            {btn('Bulleted list', `Bulleted list (${mod}Shift+8)`, state.bullet, run((c) => c.toggleBulletList()),
              <Icon><circle cx="5" cy="6" r="1" /><circle cx="5" cy="10" r="1" /><circle cx="5" cy="14" r="1" /><path d="M8.5 6h7M8.5 10h7M8.5 14h7" /></Icon>)}
            {btn('Numbered list', `Numbered list (${mod}Shift+7)`, state.ordered, run((c) => c.toggleOrderedList()),
              <Icon d="M4 5h1.5v3M4 8h3M4 12.5c.5-.8 2.5-.8 2.5.3 0 .8-2.5 1.5-2.5 2.2h2.6M9.5 6h6M9.5 10h6M9.5 14h6" />, { gives: true })}
            {btn('Checklist', `Checklist (${mod}Shift+9)`, state.task, run((c) => c.toggleTaskList()),
              <Icon d="M4 5.5h3v3H4zM4 11.5h3v3H4zM9.5 7h6M9.5 13h6" />, { gives: true })}
            {btn('Quote', `Quote (${mod}Shift+B)`, state.quote, run((c) => c.toggleBlockquote()),
              <Icon d="M5 8.5c0-2 1-3 2.5-3.5M5 8.5h2.5v3H5zM11 8.5c0-2 1-3 2.5-3.5M11 8.5h2.5v3H11z" />, { gives: true })}
            {/* How the paragraph sits between the page's edges: one button that shows it, with the four ways under it. */}
            <ToolbarItem priority="low">
              <Menu label="Align" entries={ALIGN_WAYS.map((w) => ({ label: w.label, checked: (state.align ?? 'left') === w.id, run: run((c) => c.setDocAlign(w.id === 'left' ? null : w.id)) }))}
                trigger={<button type="button" className="strip-btn doc-bar-btn" aria-label={`Align: ${alignNow.label}`} title="Align the paragraph"><Icon d={alignNow.icon} /></button>} />
            </ToolbarItem>
            {/* Table inserts one; in a table, it has the rows and columns. */}
            {state.table
              ? <Menu label="Table" entries={tableRows} trigger={<button type="button" className="strip-btn doc-bar-btn" aria-label="Table" aria-pressed title="Rows and columns">{tableIcon}</button>} />
              : btn('Table', 'Insert a table', undefined, run((c) => c.insertTable({ rows: 3, cols: 3, withHeaderRow: true })), tableIcon, { gives: true })}
            {btn('Link', state.link ? 'Remove the link' : 'Link to a web page or another document', state.link, link,
              <Icon d="M8.5 11.5a3 3 0 0 0 4.2 0l2.5-2.5a3 3 0 0 0-4.2-4.2l-.8.8M11.5 8.5a3 3 0 0 0-4.2 0L4.8 11a3 3 0 0 0 4.2 4.2l.8-.8" />, { gives: true })}
          </span>
          </>}
          {trailing}
          {/* Everything Docs does, in one list, as the App menu on Home. */}
          <AppMenu label="Docs" entries={more} />
        </div>
      </ToolbarControls>
      {/* Find and Share are about the whole document, not the words picked: at the row's end, apart from formatting. */}
      {(extras.onFind || share) && (
        <ToolbarControls label="Document" place="end">
          {extras.onFind && btn('Find', `Find and replace (${mod}F)`, undefined, extras.onFind, <Icon d="M8.5 13.5a5 5 0 1 0 0-10 5 5 0 0 0 0 10ZM12 12l4 4" />, { gives: true })}
          {share}
        </ToolbarControls>
      )}
      {/* The other tabs: each group is its own, named, and its buttons give way one by one into ⋯ when short of room. */}
      {!viewing && <>
        <ToolbarControls label="Insert" tab="insert">
          {text('Table', 'Insert a table of three rows and three columns', run((c) => c.insertTable({ rows: 3, cols: 3, withHeaderRow: true })))}
          {extras.onFile && text('Picture or file…', 'Put a picture or file from this computer in the document', extras.onFile)}
          {text('Link…', 'Link the chosen words to a web page or another document', link, { pressed: state.link })}
        </ToolbarControls>
        <ToolbarControls label="Blocks" tab="insert">
          {text('Divider', 'A line across the page', run((c) => c.setHorizontalRule()))}
          {text('Code block', `A block of code (${mod}Alt+C)`, run((c) => c.toggleCodeBlock()), { pressed: state.style === 'code' })}
          {text('Quote', 'A quoted passage', run((c) => c.toggleBlockquote()), { pressed: state.quote })}
          {text('Checklist', 'A list to tick off', run((c) => c.toggleTaskList()), { pressed: state.task })}
          {text('Table of contents', 'A list of the headings, each a link to its place', insertToc)}
          {text('Page break', `The rest starts on a new page when printed or saved as PDF or Word (${mod}Enter)`, run((c) => c.setPageBreak()))}
          <Menu label="Section break" entries={SECTION_WAYS.map((w) => ({ label: w.label, run: run((c) => c.setSectionBreak(w.look)) }))}
            trigger={<button type="button" className="strip-btn bar-text-btn" title="A new section from here: on a new page or the same one, with its pages turned or in columns (kept in Word)">Section break</button>} />
        </ToolbarControls>
        <ToolbarControls label="Characters" tab="insert">
          {extras.onSymbol && text('Symbol…', 'A dash, arrow, sign or letter that is not on the keyboard', extras.onSymbol)}
          {text('Date', 'Today’s date at the caret (Alt+Shift+D)', run((c) => c.insertContent(dateText(new Date()))))}
        </ToolbarControls>
        <ToolbarControls label="Notes" tab="insert">
          {text('Footnote', `A number here and a note at the end; in Word, at the foot of the page (Ctrl+Alt+F)`, run((c) => c.insertFootnote()))}
        </ToolbarControls>
        <ToolbarControls label="Captions and equations" tab="insert">
          {text('Caption', 'A numbered caption: under a picture (Figure 1), over a table (Table 1). Numbered again as they move, and in Word too', run((c) => c.insertCaption()))}
          {text('Equation', 'An equation in LaTeX, in the line (Alt+=, as Word); type $x^2$ for one, or $$ and a space on an empty line for one on its own line. In Word, a Word equation', run((c) => c.insertMath(false)))}
        </ToolbarControls>
      </>}
      <ToolbarControls label="Page" tab="layout">
        {extras.onPageSetup && text('Page setup…', 'The paper size and margins the page is as wide as and prints on', extras.onPageSetup)}
        <Segmented label="Font" value={extras.font} onChange={extras.onFont} choices={[{ value: 'sans', label: 'Sans serif' }, { value: 'serif', label: 'Serif' }]} />
      </ToolbarControls>
      <ToolbarControls label="Outline" tab="layout">
        {text('Outline', extras.outline ? 'Hide the outline' : 'Show the outline of headings', extras.onOutline, { pressed: extras.outline })}
      </ToolbarControls>
      {/* Editing, Suggesting or Viewing, as Google Docs names them: the mode's name, with the other two under it. */}
      {extras.mode && extras.onMode && (() => {
        const onMode = extras.onMode;
        const now = DOC_MODES.find((m) => m.id === extras.mode) ?? DOC_MODES[0]!;
        const rows = DOC_MODES.map((m) => ({ label: m.label, detail: m.line, checked: m.id === now.id, run: () => onMode(m.id) }));
        return (
          <ToolbarControls label="Mode" tab="review">
            <ToolbarItem priority="keep" menu={rows}>
              <Menu label="Document mode" entries={rows}
                trigger={<button type="button" className="doc-bar-style doc-bar-mode" data-mode={now.id} aria-label={`Document mode: ${now.label}`} title="Editing, Suggesting or Viewing"><span>{now.label}</span><svg viewBox="0 0 12 12" aria-hidden="true"><path d="M3.5 5 6 7.5 8.5 5" /></svg></button>} />
            </ToolbarItem>
          </ToolbarControls>
        );
      })()}
      <ToolbarControls label="Suggestions" tab="review">
        {text(state.suggestions > 0 ? `Accept all (${state.suggestions})` : 'Accept all', 'Keep every suggestion as written', () => { settleAll(editor, true); }, { disabled: state.suggestions === 0 })}
        {text('Reject all', 'Take every suggestion back', () => { settleAll(editor, false); }, { disabled: state.suggestions === 0 })}
      </ToolbarControls>
      <ToolbarControls label="Comments and versions" tab="review">
        {extras.onComments && text(extras.comments ? `Comments (${extras.comments})` : 'Comments', extras.commentsOpen ? 'Hide comments in the margin' : 'Show comments in the margin', extras.onComments, { pressed: extras.commentsOpen })}
        {extras.onHistory && text('Earlier versions…', `Earlier versions of this document (${HISTORY_KEYS})`, extras.onHistory)}
        {extras.count && <ToolbarItem priority="low">{text(extras.count.label, `Show ${extras.count.next} instead`, extras.count.onNext)}</ToolbarItem>}
        {extras.onGoal && <ToolbarItem priority="low">{text('Word goal…', 'A number of words to write toward: the count shows how far along you are', extras.onGoal)}</ToolbarItem>}
        <ListenButton id="docs" text={() => editor.getText({ blockSeparator: '\n\n' })} className="strip-btn doc-bar-btn" />
      </ToolbarControls>
      {onTool && !viewing && (
        <ToolbarControls label="Mobius" tab="review">
          {WRITING_TOOLS.map((t) => (
            <ToolbarItem key={t.id} priority="low">
              <button type="button" className="strip-btn bar-text-btn" disabled={busy} title={t.id === 'summarise' ? 'Have Mobius summarize the document' : `Have Mobius ${t.label.toLowerCase()}: the chosen words, or the whole document`}
                onPointerDown={keep} onClick={() => onTool(t.id, t.id === 'summarise' ? null : selectedText())}>{t.label}</button>
            </ToolbarItem>
          ))}
        </ToolbarControls>
      )}
      {/* The Picture tab, while a picture is chosen: what it says to someone who can't see it, and taking it out. */}
      {state.image && !viewing && (
        <ToolbarControls label="Picture" tab="image">
          <label className="doc-bar-alt">
            <span>Description</span>
            <input key={state.alt} defaultValue={state.alt} placeholder="What the picture shows" maxLength={300}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); } }}
              onBlur={(e) => { const alt = e.currentTarget.value.trim(); if (alt !== state.alt) editor.chain().updateAttributes('image', { alt }).run(); }} />
          </label>
          {text('Crop', 'Choose the part of the picture that shows (double-click it)', run((c) => c.startCrop()))}
          <Menu label="Picture size" entries={PICTURE_WIDTHS.map((w) => ({ label: w.label, checked: state.picture?.width === w.width, run: run((c) => c.setPictureLook({ width: w.width })) }))}
            trigger={<button type="button" className="strip-btn bar-text-btn" title="How wide the picture is on the page">Size</button>} />
          <Menu label="Picture place" entries={PICTURE_PLACES.map((p) => ({ label: p.label, checked: state.picture?.place === p.place, run: run((c) => c.setPictureLook(placedLook(state.picture, p.place))) }))}
            trigger={<button type="button" className="strip-btn bar-text-btn" title="Where the picture stands, and whether words run beside it">Place</button>} />
          {text('Remove picture', 'Take the picture out of the document', run((c) => c.deleteSelection()), { danger: true })}
        </ToolbarControls>
      )}
      {/* The Table tab, while the caret is in a table: its rows and columns as buttons. */}
      {state.table && (
        <ToolbarControls label="Table" tab="table">
          <div className="doc-toolbar doc-bar" data-frame role="toolbar" aria-label="Table">
            <span className="doc-bar-group" role="group" aria-label="Rows and columns">
              {(['Row above', 'Row below', 'Column before', 'Column after'] as const).map((label, i) => (
                <button key={label} type="button" className="strip-btn bar-text-btn" title={tableRows[i]!.label} onMouseDown={(e) => e.preventDefault()} onClick={tableRows[i]!.run}>{label}</button>
              ))}
            </span>
            <span className="doc-bar-group" role="group" aria-label="Delete">
              {(['Delete row', 'Delete column', 'Delete table'] as const).map((label, i) => (
                <button key={label} type="button" className="strip-btn bar-text-btn" data-danger={i === 2 || undefined} title={tableRows[4 + i]!.label} onMouseDown={(e) => e.preventDefault()} onClick={tableRows[4 + i]!.run}>{label}</button>
              ))}
            </span>
          </div>
        </ToolbarControls>
      )}
    </>);
  }
  const bar = (
    <div className="doc-toolbar" data-frame={inFrame || undefined} role="toolbar" aria-label="Format">
      <Panel label="Text format" title="Styles, bold, italic and lists" marked={marked} button={<span className="doc-aa" aria-hidden="true">Aa</span>} buttonLabel="Format text">
        {() => (
          <>
            <div className="doc-aa-styles" role="group" aria-label="Paragraph style">
              {STYLES_SHOWN.map((s) => (
                <button key={s.id} type="button" className="doc-aa-style" data-style={s.id} aria-pressed={state.style === s.id} onPointerDown={keep} onClick={() => setStyle(s.id)}>{s.label}</button>
              ))}
            </div>
            <div className="doc-aa-row">
              <div className="doc-aa-group" role="group" aria-label="Marks">
                <button type="button" className="doc-tool" aria-label="Bold" aria-pressed={state.bold} title={`Bold (${mod}B)`} onPointerDown={keep} onClick={run((c) => c.toggleBold())}><b>B</b></button>
                <button type="button" className="doc-tool" aria-label="Italic" aria-pressed={state.italic} title={`Italic (${mod}I)`} onPointerDown={keep} onClick={run((c) => c.toggleItalic())}><i>I</i></button>
                <button type="button" className="doc-tool" aria-label="Strikethrough" aria-pressed={state.strike} title={`Strikethrough (${mod}Shift+S)`} onPointerDown={keep} onClick={run((c) => c.toggleStrike())}><s>S</s></button>
                <button type="button" className="doc-tool" aria-label="Code" aria-pressed={state.code} title={`Code (${mod}E)`} onPointerDown={keep} onClick={run((c) => c.toggleCode())}><Icon d="M7.5 6 3.5 10l4 4M12.5 6l4 4-4 4" /></button>
              </div>
              <div className="doc-aa-group" role="group" aria-label="Lists">
                <button type="button" className="doc-tool" aria-label="Bulleted list" aria-pressed={state.bullet} title={`Bulleted list (${mod}Shift+8)`} onPointerDown={keep} onClick={run((c) => c.toggleBulletList())}>
                  <Icon><circle cx="5" cy="6" r="1" /><circle cx="5" cy="10" r="1" /><circle cx="5" cy="14" r="1" /><path d="M8.5 6h7M8.5 10h7M8.5 14h7" /></Icon>
                </button>
                <button type="button" className="doc-tool" aria-label="Numbered list" aria-pressed={state.ordered} title={`Numbered list (${mod}Shift+7)`} onPointerDown={keep} onClick={run((c) => c.toggleOrderedList())}>
                  <Icon d="M4 5h1.5v3M4 8h3M4 12.5c.5-.8 2.5-.8 2.5.3 0 .8-2.5 1.5-2.5 2.2h2.6M9.5 6h6M9.5 10h6M9.5 14h6" />
                </button>
                <button type="button" className="doc-tool" aria-label="Checklist" aria-pressed={state.task} title={`Checklist (${mod}Shift+9)`} onPointerDown={keep} onClick={run((c) => c.toggleTaskList())}>
                  <Icon><circle cx="5.5" cy="6" r="2.2" /><path d="m4.4 6 .8.8 1.4-1.6" /><circle cx="5.5" cy="13.5" r="2.2" /><path d="M10 6h6.5M10 13.5h6.5" /></Icon>
                </button>
                <button type="button" className="doc-tool" aria-label="Quote" aria-pressed={state.quote} title={`Quote (${mod}Shift+B)`} onPointerDown={keep} onClick={run((c) => c.toggleBlockquote())}><Icon d="M5 6v8M9 7h7M9 10h7M9 13h5" /></button>
              </div>
            </div>
          </>
        )}
      </Panel>
      <button type="button" className="doc-tool" data-gives-way aria-label="Checklist" aria-pressed={state.task} title={`Checklist (${mod}Shift+9)`} onPointerDown={keep} onClick={run((c) => c.toggleTaskList())}>
        <Icon><circle cx="5.5" cy="6" r="2.2" /><path d="m4.4 6 .8.8 1.4-1.6" /><circle cx="5.5" cy="13.5" r="2.2" /><path d="M10 6h6.5M10 13.5h6.5" /></Icon>
      </button>
      <button type="button" className="doc-tool" aria-label="Link" aria-pressed={state.link} title={state.link ? 'Remove the link' : 'Link to a web page or another document'} onPointerDown={keep} onClick={() => (state.link ? editor.chain().focus().extendMarkRange('link').unsetLink().run() : extras.onLink())}>
        <Icon d="M8.5 11.5a3 3 0 0 0 4.2 0l2.5-2.5a3 3 0 0 0-4.2-4.2l-.8.8M11.5 8.5a3 3 0 0 0-4.2 0L4.8 11a3 3 0 0 0 4.2 4.2l.8-.8" />
      </button>
      <Menu label="Insert" entries={[
        { label: 'Table', icon: tableIcon, run: run((c) => c.insertTable({ rows: 3, cols: 3, withHeaderRow: true })) },
        ...(extras.onFile ? [{ label: 'Picture or file…', run: extras.onFile }] : []),
        { label: 'Divider', run: run((c) => c.setHorizontalRule()) },
        { label: 'Code block', run: run((c) => c.toggleCodeBlock()) },
      ]} trigger={<button type="button" className="doc-tool" aria-label="Insert" title="Insert a table, a picture, a divider or code"><Icon d="M10 4v12M4 10h12" /></button>} />
      {/* While the caret is in a table, its rows and columns are one button away. */}
      {state.table && (
        <Menu label="Table" entries={[
          { label: 'Add a row above', run: run((c) => c.addRowBefore()) },
          { label: 'Add a row below', run: run((c) => c.addRowAfter()) },
          { label: 'Add a column before', run: run((c) => c.addColumnBefore()) },
          { label: 'Add a column after', run: run((c) => c.addColumnAfter()) },
          { label: 'Delete the row', run: run((c) => c.deleteRow()), separated: true },
          { label: 'Delete the column', run: run((c) => c.deleteColumn()) },
          { label: 'Delete the table', run: run((c) => c.deleteTable()), danger: true },
        ]} trigger={<button type="button" className="doc-tool" aria-label="Table" aria-pressed title="Rows and columns">{tableIcon}</button>} />
      )}
      <span className="spacer" />
      {!inFrame && <button type="button" className="doc-tool" aria-label="Outline" aria-pressed={extras.outline} title={extras.outline ? 'Hide the outline' : 'Show the outline'} onClick={extras.onOutline}>
        <Icon d="M4 5.5h12M6.5 10H16M9 14.5h7" />
      </button>}
      {/* On the page bar (the wiki has none) the margin's comments have their own button; on the frame there is one
          Comments button, the window's, and the margin is shown or hidden from Document options. */}
      {extras.onComments && !inFrame && (
        <button type="button" className="doc-tool doc-tool-count" aria-label={extras.comments ? `Comments, ${extras.comments} open` : 'Comments'} aria-pressed={extras.commentsOpen} title={extras.commentsOpen ? 'Hide comments' : 'Show comments'} onClick={extras.onComments}>
          <Icon d="M4.5 5.5h11a1 1 0 0 1 1 1v6.5a1 1 0 0 1-1 1H9l-3.5 2.5V14h-1a1 1 0 0 1-1-1V6.5a1 1 0 0 1 1-1Z" />
          {extras.comments > 0 && <span className="doc-count">{extras.comments}</span>}
        </button>
      )}
      {extras.onHistory && !inFrame && <button type="button" className="doc-tool" aria-label="History" title="Earlier versions of this document" onClick={extras.onHistory}><Icon d="M4 10a6 6 0 1 0 1.8-4.3M4 4v3.5h3.5M10 6.5V10l2.5 1.5" /></button>}
      {trailing}
      <ListenButton id="docs" text={() => editor.getText({ blockSeparator: '\n\n' })} />
      {extras.onShare && (() => {
        const share = extras.onShare;
        return (
          <Menu label="Share" align="end" entries={[
            { label: 'Copy', run: () => share('formatted') },
            { label: 'Copy as Markdown', run: () => share('markdown') },
            { label: 'Export as web page', run: () => share('html'), separated: true },
            { label: 'Export as Markdown', run: () => share('md') },
            { label: 'Export as Word (.docx)', run: () => share('docx') },
            { label: 'Print or save as PDF…', run: () => share('print'), separated: true },
            { label: 'Save to PDFs', run: () => share('pdf') },
          ]} trigger={<button type="button" className="doc-tool" aria-label="Share" title="Copy, export or print this document"><Icon d="M10 3.5v9M6.5 7 10 3.5 13.5 7M5.5 10.5v5h9v-5" /></button>} />
        );
      })()}
      {/* The document's view options. Not a second ⋯: the window's ⋯ beside it holds the app's menus. */}
      <Menu label="Document options" align="end" entries={[
        { label: extras.outline ? 'Hide the outline' : 'Show the outline', run: extras.onOutline },
        ...(extras.onComments && inFrame ? [{ label: extras.commentsOpen ? 'Hide comments' : extras.comments ? `Show comments (${extras.comments} open)` : 'Show comments', run: extras.onComments }] : []),
        ...(extras.onHistory ? [{ label: 'Earlier versions…', keys: HISTORY_KEYS, run: extras.onHistory }] : []),
        extras.font === 'serif'
          ? { label: 'Use the sans-serif font', run: () => extras.onFont('sans'), separated: true }
          : { label: 'Use a serif font', run: () => extras.onFont('serif'), separated: true },
      ]} trigger={
        <button type="button" className="doc-tool" aria-label="Document options" title="Outline, comments, earlier versions and the typeface">
          <Icon><path d="M4 6.5h6M14 6.5h2M4 13.5h2M10 13.5h6" /><circle cx="12" cy="6.5" r="1.8" /><circle cx="8" cy="13.5" r="1.8" /></Icon>
        </button>
      } />
      {onTool && (
        <Menu label="Writing tools" align="end" entries={WRITING_TOOLS.map((t) => ({ label: t.label, disabled: busy, run: () => onTool(t.id, t.id === 'summarise' ? null : selectedText()) }))}
          trigger={<button type="button" className="doc-tool doc-tool-writing" aria-label="Writing tools" title={`Ask Mobius to proofread, rewrite or summarize. It sees ${state.empty ? 'the whole document' : 'the selected text'}.`}><Icon d="m4.5 15.5 1-3.5 7.8-7.8a1.6 1.6 0 0 1 2.3 2.3l-7.8 7.8zM12 5.5 14.5 8" /><span className="doc-tool-mobius">Writing tools</span></button>} />
      )}
    </div>
  );
  return bar;
}

type ShareHow = 'markdown' | 'formatted' | 'html' | 'md' | 'docx' | 'print' | 'pdf' | 'email-docx' | 'email-pdf' | 'repeat';

/**
 * The open document: a page you write on (headings, lists, checklists, tables, pictures, links to other documents),
 * kept as Markdown and saved as you type, with its outline and its comments beside it (in the window, the inspector's Outline and Comments panels). History puts an
 * earlier version back; Share copies, exports or prints it. A document the agent changed shows those changes as
 * proposals to keep or discard.
 */
/** What another app adds to this editor's one-row bar. */
export interface DocBarOwn { app: string; tools: readonly BarTool[]; add: readonly MenuEntry[]; name: readonly MenuEntry[] }

export function DocEditor({ docs, canEmail = false, autoFocus = true, review, onTool, onAsk, onComments, busy = false, toolbarEnd, barOwn, inFrame = false, afterPage, besidePage, flush = false }: {
  /** The format tools start right after the title in the top bar (Knowledge). */
  flush?: boolean;
  docs: NotesState;
  /** Mail has an account: Share offers the document on a new message. */
  canEmail?: boolean;
  /** What goes under the page, in its scroll (Knowledge's Linked from). */
  afterPage?: ReactNode;
  /** What goes beside the page's text, at its top right (Knowledge's info box). */
  besidePage?: ReactNode;
  /** The format bar goes in the window's toolbar (Docs, on the frame); without it, it stays above the page (the wiki). */
  inFrame?: boolean;
  /** The folder's own controls, at the end of the format bar (Knowledge's versions), so the page keeps one bar. */
  toolbarEnd?: ReactNode;
  /** The same on the one-row bar, for an app that shows its own pages in this editor (Knowledge). */
  barOwn?: DocBarOwn;
  autoFocus?: boolean;
  review?: { conversation: string } | null;
  onTool?: (tool: WritingTool, selection: string | null) => void;
  /** Starts a message to Mobius with this text in the composer (the selection bar's Ask Mobius). */
  onAsk?: (text: string) => void;
  /** The open document's comments, as they change, so Mobius knows they are there. */
  onComments?: (comments: NoteComment[]) => void;
  busy?: boolean;
}) {
  const path = docs.page?.path ?? null;
  const key = pageKey(docs.page);
  // History, comments, files and export are kept for Docs' own documents; the wiki keeps its own history.
  const own = docs.kind === 'docs' ? window.mobius.docs : undefined;
  const section = useRef<HTMLElement>(null);
  // Find (Ctrl+F) and Replace (Ctrl+H): open while set; the token puts the cursor back in the bar on a second press.
  const [finding, setFinding] = useState<{ replacing: boolean; token: number } | null>(null);
  const pathNow = useRef(path);
  pathNow.current = path;
  // The Markdown the editor last gave or was given, so a change from elsewhere is told from the person's typing.
  const known = useRef<string | null>(null);
  const filesIn = useRef<(files: File[]) => void>(() => undefined);
  const openPage = useRef<(page: string) => void>(() => undefined);
  // Knowledge: links to pages not written yet show red, and `[[Name]]` becomes a link (wiki-links.ts).
  const isWiki = docs.kind === 'wiki';
  const notebooksNow = useRef(docs.notebooks);
  notebooksNow.current = docs.notebooks;
  const image = useMemo(() => docImage(() => pathNow.current ?? undefined), []);
  const commentState = useNoteComments(own ? path ?? undefined : undefined, 'docs');
  // Whether comments stand in the margin, and those there now, for the page's own click.
  const oneNow = useRef(false);
  const threadsNow = useRef<NoteComment[]>([]);
  const toThread = useRef<(quote: string) => void>(() => {});
  const quotesNow = useRef<string[]>([]);
  quotesNow.current = commentState.comments.filter((c) => !c.resolved).map((c) => c.quote);
  const commentMarks = useMemo(() => docComments(() => quotesNow.current), []);
  const changesNow = useRef<ChangeView | null>(null);
  const tryAnother = useContext(TryAnotherContext);
  const changeMarks = useMemo(() => changeBlocks(() => changesNow.current), []);
  const metaNow = useRef<MetaLine | null>(null);
  const metaMarks = useMemo(() => docMeta(() => metaNow.current), []);
  // Editing, Suggesting or Viewing (docs/design/docs.md). Suggesting keeps what is typed as suggestions; Viewing reads.
  const [mode, setMode] = useState<DocMode>('editing');
  const modeNow = useRef(mode);
  modeNow.current = mode;
  const suggestMarks = useMemo(() => suggesting(() => modeNow.current === 'suggesting'), []);
  // Page setup: the paper and margins the page is as wide as, and that it prints on.
  const [setup, setSetupState] = useState<PageSetup>(loadSetup);
  const setSetup = (next: PageSetup) => { setSetupState(next); saveSetup(next); };
  const [settingUp, setSettingUp] = useState(false);
  const [goalOpen, setGoalOpen] = useState(false);
  const [moving, setMoving] = useState<{ x: number; y: number } | null>(null);
  const [goal, setGoalState] = useState<number | null>(() => wordGoal(path));
  useEffect(() => { setGoalState(wordGoal(path)); }, [path]);
  const setGoal = (n: number | null) => { if (!path) return; setWordGoal(path, n); setGoalState(wordGoal(path)); };
  const [symbols, setSymbols] = useState(false);
  useEffect(() => { onComments?.(commentState.comments); }, [commentState.comments, onComments]);
  const askAbout = onTool ? (c: NoteComment) => onTool('comment', commentLine(c, commentState.comments)) : undefined;
  // The selection bar sits just above the chosen words.
  const [selection, setSelection] = useState<{ text: string; top: number; left: number; below: number } | null>(null);
  // The bar for selected words sits just above them; a comment on them opens just below them, so neither hides them.
  // Placed again when the mouse comes up, as a triple-click can settle its selection only then.
  const placeSelection = (e: Editor) => {
    const { from, to, empty } = e.state.selection;
    const text = empty ? '' : e.state.doc.textBetween(from, to, '\n');
    // Measured only when the bar is to show, so a caret put back on opening does not lay the window out again.
    const box = text.trim().length >= 2 && e.view.hasFocus() ? section.current?.getBoundingClientRect() : undefined;
    if (!box) { setSelection(null); return; }
    const at = e.view.coordsAtPos(from);
    const end = e.view.coordsAtPos(to);
    setSelection({ text, top: Math.max(8, at.top - box.top - 44), left: Math.min(Math.max(8, at.left - box.left - 40), Math.max(8, box.width - 380)), below: end.bottom - box.top + 10 });
  };
  const [book] = useState(() => new CiteBook());
  // The linked number pressed last (doc-from.ts): its card says where it comes from.
  const [fromHere, setFromHere] = useState<FromHere | null>(null);
  const editor = useSteadyEditor({
    // Tiptap's own few rules are in editor-base.css, always loaded: injected, they were taken out when the last editor
    // closed and put back when the next one opened, and each time the whole window was styled again (editor-base.css).
    injectCSS: false,
    extensions: [
      // Paragraphs and headings that can be centred, set right or justified (doc-align.ts), in place of the kit's own.
      StarterKit.configure({ link: { openOnClick: false, autolink: true }, paragraph: false, heading: false, orderedList: false }),
      DocOrderedList,
      DocListLook,
      DocSectionBreak,
      AlignedParagraph,
      AlignedHeading,
      DocAlignment,
      // Tables keep their own widths and style from Word on a comment line above them (doc-table.ts).
      ...DocTableKit,
      DocTableLook,
      PageTaskList,
      TaskItem.configure({ nested: true }),
      BulletToTask,
      // A Markdown reader of its own: the shared one keeps every editor's tokenizers, and with them every editor that
      // was ever open (about 100 DOM nodes a visit to Docs in the speed test).
      Markdown.configure({ marked: ownMarked() }),
      Placeholder.configure({ placeholder: ({ node }) => (node.type.name === 'heading' ? 'Title' : 'Write here…') }),
      image,
      // How a picture is shown: its width, crop and place, on a comment line above it (doc-picture.ts).
      DocPictureLook,
      DocPictureInLine,
      commentMarks,
      changeMarks,
      FindMarks,
      // Highlight (`==words==`, as Notes), raised and lowered words, page breaks; today's date on Alt+Shift+D, as Word.
      Highlight,
      // Words' own colour, font and size, as a span (doc-look.ts).
      WordsLookMark,
      ...docMarks,
      todayKey,
      // Footnotes, `[^1]` in the text and `[^1]: …` at the end (Ctrl+Alt+F); in Knowledge, numbered sources.
      FootnoteRef, Footnote, Footnotes,
      // Equations in LaTeX, `$…$` and `$$ … $$` (doc-math.ts); Word equations in .docx.
      ...docMath,
      // Faint words across every page, kept as a line at the end (doc-watermark.ts); in Word, its watermark.
      DocWatermark,
      // Papers cited, `[@key]`, and the reference list they make (doc-cite.ts).
      ...docCite(book),
      ...docFrom((here) => setFromHere(here)),
      // Numbered captions, "Figure 1: …" and "Table 1: …" (doc-caption.ts); in Word, its Caption style and SEQ fields.
      DocCaption,
      SuggestAdd,
      SuggestDel,
      suggestMarks,
      ...(inFrame ? [metaMarks] : []),
    ],
    content: '',
    editorProps: {
      attributes: { class: 'doc-page', 'aria-label': 'Document text', role: 'textbox', 'aria-multiline': 'true', spellcheck: 'true' },
      handlePaste: (view, event) => {
        const files = [...(event.clipboardData?.files ?? [])];
        // A number copied from a sheet or a notebook comes with where it is from, so it can keep up.
        const copied = files.length || isWiki ? null : sourceOfPasted(event.clipboardData?.getData('text/plain') ?? '');
        if (copied && view.state.selection.$from.parent.inlineContent && !view.state.selection.$from.parent.type.spec.code) {
          void linkOf(copied.from).then((from) => { const tr = from ? putLinked(view.state, copied.text, from) : null; view.dispatch(tr ?? view.state.tr.insertText(copied.text)); });
          return true;
        }
        if (!files.length) return false;
        filesIn.current(files);
        return true;
      },
      handleDrop: (view, event) => {
        const files = [...(event.dataTransfer?.files ?? [])];
        if (!files.length) return false;
        const at = view.posAtCoords({ left: event.clientX, top: event.clientY });
        if (at) view.dispatch(view.state.tr.setSelection(TextSelection.near(view.state.doc.resolve(at.pos))));
        filesIn.current(files);
        return true;
      },
      // Knowledge: `[[Name]]` becomes a link to the page of that name, or to a page to write (red until written).
      handleTextInput: (view, from, to, text) => {
        if (!isWiki || text !== ']' || !pathNow.current) return false;
        const $from = view.state.doc.resolve(from);
        const name = typedWikiLink($from.parent.textBetween(0, $from.parentOffset, undefined, '\ufffc'));
        if (!name) return false;
        const link = wikiLink(notebooksNow.current, name, pathNow.current);
        const start = from - name.length - 3;
        const mark = view.state.schema.marks.link?.create({ href: link.href });
        if (!mark) return false;
        view.dispatch(view.state.tr.replaceWith(start, to, view.state.schema.text(link.text, [mark])).setStoredMarks([]));
        return true;
      },
      // A link to another document opens it.
      handleClick: (_view, _pos, event) => {
        // Words with a comment on them: the Comments panel opens at that thread (the caret still lands where pressed).
        const tinted = (event.target as HTMLElement | null)?.closest<HTMLElement>('.note-commented');
        if (tinted?.dataset.quote) toThread.current(tinted.dataset.quote);
        // A footnote's number goes to its line at the end (in Knowledge, a source's line among the sources).
        const cite = (event.target as HTMLElement | null)?.closest<HTMLElement>('sup[data-footnote]');
        if (cite) {
          const line = _view.dom.querySelector<HTMLElement>(`p[data-footnote="${CSS.escape(cite.dataset.footnote ?? '')}"]`);
          if (line) { line.scrollIntoView({ block: 'center', behavior: 'smooth' }); return true; }
        }
        const a = (event.target as HTMLElement | null)?.closest<HTMLAnchorElement>('a[href]');
        const href = a?.getAttribute('href') ?? '';
        // A web link (a research report's sources, say) opens in the Browser with Ctrl+click (Cmd on a Mac), as in Google
        // Docs and Word; a plain click only places the caret, so the text stays easy to edit.
        if (/^https?:\/\//i.test(href) && (event.ctrlKey || event.metaKey)) {
          event.preventDefault();
          // In its open tab or a new one (never twice), without leaving the document.
          openWebLink(href, true);
          return true;
        }
        // A link to a heading of this document (a table of contents' entry) goes there.
        if (href.startsWith('#') && href.length > 1) {
          const wanted = decodeURIComponent(href.slice(1));
          const seen = new Map<string, number>();
          let at: number | null = null;
          _view.state.doc.descendants((node, pos) => {
            if (at !== null) return false;
            if (node.type.name !== 'heading') return true;
            const base = headingSlug(node.textContent);
            const n = seen.get(base) ?? 0;
            seen.set(base, n + 1);
            if ((n ? `${base}-${n}` : base) === wanted) at = pos;
            return false;
          });
          if (at === null) return false;
          event.preventDefault();
          const to = at as number;
          _view.dispatch(_view.state.tr.setSelection(TextSelection.near(_view.state.doc.resolve(to + 1))).scrollIntoView());
          (_view.domAtPos(to + 1).node as HTMLElement | null)?.parentElement?.scrollIntoView?.({ block: 'start', behavior: 'smooth' });
          return true;
        }
        const page = a && pathNow.current ? pageOfLink(href, pathNow.current) : null;
        if (!page) return false;
        event.preventDefault();
        openPage.current(page);
        return true;
      },
    },
    onUpdate: ({ editor: e, transaction }) => {
      if (transaction.getMeta('mobius-load') || !transaction.docChanged) return; // only the editor's own additions: not an edit
      const md = replacedText(e) ?? markdownOf(e);
      known.current = md;
      docs.edit(md);
    },
    onSelectionUpdate: ({ editor: e }) => placeSelection(e),
    onBlur: () => setSelection(null),
  });
  // The document's text, from the store: put into the editor when it did not come from the editor itself.
  // The document the cursor was last placed in: a document just opened starts at its top, as Pages opens one; the same
  // document changed from elsewhere (by Mobius) keeps the cursor about where it was, so the page does not jump.
  const placed = useRef<string | null>(null);
  const keptStates = useRef(DOC_STATES);
  // The document's live copy (live-documents.md): one for every tab and window that shows it. The window that opened it
  // first saves it; in the others it is followed (useNotes `follow`), not saved.
  const followNow = useRef(docs.follow);
  followNow.current = docs.follow;
  // Its copy is known by the app's folder and the page's path (`notes/Home/Garden.md`).
  const liveLink = useLiveLink(editor, (at, owner, left) => followNow.current(owner ? null : pathOfKey(at.slice(at.indexOf('/') + 1)), left ? 'left' : 'took'));
  // Leaving Docs for another app takes its editor away: what this document was is kept, undo history and all, for when
  // Docs comes back (`restoreKept` moves it onto the new editor).
  useEffect(() => {
    if (!editor) return;
    return () => {
      const key = placed.current;
      const text = known.current;
      try { if (key && text !== null && !editor.isDestroyed) keepLeft(DOC_STATES, key, editor.state, text); } catch { /* gone already */ }
    };
  }, [editor]);
  useEffect(() => { if (editor && !editor.isDestroyed) editor.setEditable(mode !== 'viewing', false); }, [editor, mode]);
  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    // The same words in the other way of this page, or the page has another name now: nothing to put in, and what is
    // typed next is that way's, or goes to that name.
    if (docs.text === known.current && placed.current && key && placed.current !== key && docs.nowAt(pathOfKey(placed.current)) === path) placed.current = key;
    if (docs.text === known.current) return;
    // Typed on since this was drawn: the newer text is drawn next, and putting this one in would take those keys away.
    if (docs.text !== docs.textNow()) return;
    const left = placed.current && known.current !== null ? { key: placed.current, text: known.current } : null;
    known.current = docs.text;
    const opened = placed.current !== key;
    // The document being left leaves its live copy first: putting the next one in the editor is not an edit of it.
    if (opened) liveLink.to(null);
    // A document left for another keeps its state (undo history) for when its tab brings it back.
    loadIntoEditor(editor, docs.text, opened, { states: keptStates.current, left, key: key ?? null });
    placed.current = key;
    // Where this document was left, when it has been open before (doc-places.ts): going back to it by its tab shows
    // it as it was, not from its top.
    const kept = opened && path ? placeOf(`docs:${path}`, editor.state.doc.content.size) : null;
    if (kept) {
      try { editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, kept.from, kept.to)).setMeta('mobius-load', true).setMeta('addToHistory', false)); } catch { /* the place no longer holds text: the start stands */ }
      const scroller = section.current?.querySelector('.doc-scroll');
      scroller?.scrollTo({ top: kept.top });
      // Again once the page is laid out: pictures and tables give it its height after the text is in.
      requestAnimationFrame(() => { if (placed.current === key) scroller?.scrollTo({ top: kept.top }); });
    } else if (opened) {
      // At the top, focused or not, so the outline and the toolbar speak of the start of the document.
      editor.view.dispatch(editor.state.tr.setSelection(TextSelection.atStart(editor.state.doc)).setMeta('mobius-load', true).setMeta('addToHistory', false));
      section.current?.querySelector('.doc-scroll')?.scrollTo({ top: 0 });
    }
    // Not while a dialog is open (the launcher): a page that loads late must not take the keys from it.
    if (!autoFocus || document.querySelector('dialog[open]:not([data-leaving])')) return;
    if (opened && askingMobius()) return;
    // A new document: its title is chosen, so what is typed first names it.
    const at = untitledHeading(editor);
    if (at) { editor.commands.setTextSelection(at); focusOpened(editor, true); }
    else if (opened) focusOpened(editor); // its cursor was placed above: where it was left, or at the start
    // Changed from outside while open: only what changed was put in, so the cursor is still in its words.
  }, [editor, docs.text, key]); // eslint-disable-line react-hooks/exhaustive-deps
  // Once the editor shows the document, it joins the document's live copy.
  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    liveLink.to(key && placed.current === key ? `docs/${key}` : null);
  }, [editor, liveLink, key, docs.text]);
  useWayMarks(editor, path && `docs/${path}`, docs.page?.way, docs.text);
  const quoteKey = quotesNow.current.join('\u0000');
  useEffect(() => { redrawMarks(editor, commentKey); }, [editor, quoteKey]);
  const view = useEditorState({
    editor,
    selector: ({ editor: e }) => {
      if (!e) return { outline: [] as PageHeading[], chosen: '' };
      const { from, to, empty } = e.state.selection;
      return { outline: headingsOf(e.state.doc), chosen: empty ? '' : e.state.doc.textBetween(from, to, ' ') };
    },
  }) ?? { outline: [], chosen: '' };
  const outline = view.outline;
  // The heading the outline marks: the one whose part of the document is in view, followed as the page scrolls.
  const [scroller, setScroller] = useState<HTMLDivElement | null>(null);
  const [current, setCurrent] = useState(-1);
  const [atTop, setAtTop] = useState(true);
  useEffect(() => {
    if (!scroller || !editor) return undefined;
    const look = () => {
      if (editor.isDestroyed) return;
      const box = scroller.getBoundingClientRect();
      const tops = outline.map((h) => {
        const el = editor.view.nodeDOM(h.pos);
        return el instanceof HTMLElement ? el.getBoundingClientRect().top - box.top : Number.POSITIVE_INFINITY;
      });
      setAtTop(scroller.scrollTop < 24);
      const atEnd = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 2 && scroller.scrollTop > 0;
      setCurrent(headingInView(tops, scroller.clientHeight, atEnd));
    };
    look();
    scroller.addEventListener('scroll', look, { passive: true });
    return () => scroller.removeEventListener('scroll', look);
  }, [scroller, editor, outline]);
  // Where you are in the document is kept as you move (doc-places.ts), once the document is the one in the editor.
  useEffect(() => {
    if (!scroller || !editor || !path) return undefined;
    const keep = () => {
      if (editor.isDestroyed || placed.current !== key) return;
      notePlace(`docs:${path}`, { top: scroller.scrollTop, from: editor.state.selection.from, to: editor.state.selection.to });
    };
    scroller.addEventListener('scroll', keep, { passive: true });
    editor.on('selectionUpdate', keep);
    return () => { scroller.removeEventListener('scroll', keep); editor.off('selectionUpdate', keep); };
  }, [scroller, editor, path, key]);
  // Counted when typing rests, not on every key: a long document's count takes longer than the key does.
  const counted = useWhenPaused(withoutFrom(docs.text), docs.page?.path);
  const stats = useMemo(() => docStats(counted), [counted]);
  const chosenWords = view.chosen ? countWords(view.chosen) : 0;

  const [count, setCount] = useState<CountShown>(readCount);
  const nextCount = () => setCount((c) => { const next = COUNT_ORDER[(COUNT_ORDER.indexOf(c) + 1) % COUNT_ORDER.length]!; try { window.localStorage.setItem(COUNT_KEY, next); } catch { /* Not kept. */ } return next; });
  const [font, setFontState] = useState<DocFont>(readFont);
  const setFont = (f: DocFont) => { setFontState(f); try { window.localStorage.setItem(FONT_KEY, f); } catch { /* Not kept. */ } };
  // On the frame, the outline is the Outline panel (docs-outline), and the count is in the line
  // under the title, with when it was last edited.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = window.setInterval(() => setNow(Date.now()), 30_000); return () => window.clearInterval(t); }, []);
  const modified = docs.notebooks.flatMap((nb) => nb.pages).find((pg) => pg.path === path)?.modified ?? 0;
  const edited = relativeTime(modified, Math.max(now, modified));
  metaNow.current = inFrame && path ? { text: edited ? `Edited ${edited.replace(/^(Just|Yesterday)/, (w) => w.toLowerCase())}` : '', count: countLabel(count, stats, chosenWords, goal), next: COUNT_NEXT[count], onCount: nextCount, ...(goal && count === 'words' ? { goal: goalShare(stats.words, goal) } : {}) } : null;
  const metaText = metaNow.current ? `${metaNow.current.text}|${metaNow.current.count}|${metaNow.current.goal ?? ''}` : '';
  useEffect(() => { redrawMarks(editor, metaKey); }, [editor, metaText]);
  const outlineFrom = outline.length > 0 && outline[0]!.level === 1 && outline[0]!.pos === 0 ? 1 : 0;
  const outlineNow = useRef(outline);
  outlineNow.current = outline;
  const outlineKey = outline.slice(outlineFrom).map((h) => `${h.level}${h.text}`).join('\u0000');
  useEffect(() => {
    if (!inFrame || !path) return undefined;
    publishOutline({
      path,
      items: outlineNow.current.slice(outlineFrom).map((h) => ({ level: h.level, text: h.text })),
      current: current - outlineFrom,
      go: (i) => { const h = outlineNow.current[i + outlineFrom]; if (h && editor && !editor.isDestroyed) toHeading(editor, h.pos); },
    });
    return undefined;
  }, [inFrame, path, outlineKey, outlineFrom, current, editor]);
  useEffect(() => (inFrame ? () => publishOutline(null) : undefined), [inFrame]);
  const [outlineOpen, setOutlineOpen] = useState(readOutline);
  const toggleOutline = () => setOutlineOpen((o) => { try { window.localStorage.setItem(OUTLINE_KEY, o ? '0' : '1'); } catch { /* Not kept. */ } return !o; });
  // Ctrl+Alt+Shift+H opens the earlier versions, as in Google Docs.
  const canHistory = Boolean(own?.versions);
  useEffect(() => {
    if (!canHistory) return undefined;
    const onKey = (e: KeyboardEvent) => { if (isHistoryKey(e)) { e.preventDefault(); setHistory('time'); } };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [canHistory]);
  const openComments = commentState.comments.filter((c) => !c.resolved).length;
  const [marginOpen, setMarginOpen] = useState(true);
  // In the window, comments are the inspector's Comments panel (right, beside the outline); elsewhere, a margin.
  const inspector = useInspector(), keepOnDesk = useMadeWorld().keep;
  const commentsOpen = inFrame ? inspector.open && inspector.active === 'comments' : marginOpen;
  const setCommentsOpen = (open: boolean) => {
    if (!inFrame) setMarginOpen(open);
    else if (open) inspector.show('comments');
    else inspector.setOpen(false);
  };
  toThread.current = (quote: string) => {
    if (oneNow.current) { setActiveComment(threadsNow.current.find((c) => c.quote === quote)?.id ?? null); return; }
    setCommentsOpen(true);
    // The panel may only now be drawn: find the thread once it is, bring it into view and mark it for a moment.
    window.setTimeout(() => {
      const card = [...document.querySelectorAll<HTMLElement>('.note-comment[data-quote]')].find((el) => el.dataset.quote === quote);
      if (!card) return;
      card.scrollIntoView({ block: 'nearest' });
      card.setAttribute('data-flash', '');
      window.setTimeout(() => card.removeAttribute('data-flash'), 1200);
    }, 60);
  };
  // The one-row bar (Docs in the window): comments stand beside their words, not in a panel (DocMargin.tsx).
  const oneBar = useOneBar() && !!inFrame;
  const noSide = useNoSide() && oneBar;
  const [activeComment, setActiveComment] = useState<string | null>(null);
  const openThreads = commentState.comments.filter((c) => !c.resolved && !c.replyTo);
  /** The words a comment is about, brought into view without taking the keyboard from where it is. */
  const revealQuote = (quote: string) => {
    const mark = [...(editor?.view.dom.querySelectorAll<HTMLElement>('.note-commented') ?? [])].find((el) => el.dataset.quote === quote);
    mark?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  };
  oneNow.current = oneBar;
  threadsNow.current = openThreads;
  const nextComment = () => {
    const at = openThreads.findIndex((c) => c.id === activeComment);
    const next = openThreads[(at + 1) % openThreads.length];
    if (next) { setActiveComment(next.id); revealQuote(next.quote); }
  };
  const compose = () => {
    if (!editor || !section.current) return;
    const { from, to, empty } = editor.state.selection;
    const quote = empty ? '' : editor.state.doc.textBetween(from, to, '\n').trim();
    if (quote.length < 2) return;
    const box = section.current.getBoundingClientRect();
    setComposing({ quote, top: editor.view.coordsAtPos(to).bottom - box.top + 10, left: Math.min(Math.max(8, editor.view.coordsAtPos(from).left - box.left - 40), Math.max(8, box.width - 380)) });
    if (!oneBar) setCommentsOpen(true);
    markChosen(chosenRange());
    setSelection(null);
  };
  const [composing, setComposing] = useState<{ quote: string; top: number; left: number } | null>(null);
  // The page's own right-click menu, in place of the web view's (which offers Inspect Element and the like).
  const [editMenu, setEditMenu] = useState<{ x: number; y: number } | null>(null);
  const editItems = (): ContextMenuItem[] => {
    if (!editor) return [];
    const { from, to, empty } = editor.state.selection;
    const words = empty ? '' : editor.state.doc.textBetween(from, to, '\n');
    const items: ContextMenuItem[] = [
      { action: 'cut', disabled: !words, run: () => { void navigator.clipboard?.writeText(words).then(() => editor.chain().focus().deleteSelection().run()).catch(() => {}); } },
      { action: 'copy', disabled: !words, run: () => { void navigator.clipboard?.writeText(words).catch(() => {}); editor.commands.focus(); } },
      { action: 'paste', run: () => { void navigator.clipboard?.readText().then((t) => { if (t) editor.chain().focus().insertContent(t, { contentType: 'markdown' }).run(); }).catch(() => editor.commands.focus()); } },
    ];
    if (words.trim().length >= 2 && own && commentState.available) {
      items.push({ label: 'Comment', separated: true, run: compose });
    }
    if (words.trim() && mode !== 'viewing') items.push({ label: 'Link…', separated: items.length === 3, run: () => setLinking('') });
    const at = editMenu ? editor.view.posAtCoords({ left: editMenu.x, top: editMenu.y })?.pos : undefined;
    const out = path ? givePicked(editor.state, { title: docTitle(), path: `docs/${path}` }, at) : null;
    if (out) items.push({ label: 'Use in…', separated: items.length === 3, run: out });
    // A suggestion where the page was right-clicked: accept or reject it there.
    const suggestion = at === undefined ? null : suggestionAt(editor.state, at);
    if (suggestion && at !== undefined && mode !== 'viewing') {
      const what = suggestion.kind === 'add' ? 'addition' : 'removal';
      items.unshift(
        { label: `Accept the ${what}`, run: () => { settleSuggestion(editor, true, at); editor.commands.focus(); } },
        { label: `Reject the ${what}`, run: () => { settleSuggestion(editor, false, at); editor.commands.focus(); } },
      );
      items[2] = { ...items[2]!, separated: true };
    }
    return items;
  };
  useEffect(() => { setComposing(null); setSelection(null); }, [path]);
  const showQuote = (quote: string) => {
    if (!editor || editor.isDestroyed) return;
    let found: { from: number; to: number } | null = null;
    editor.state.doc.descendants((node, pos) => {
      if (found) return false;
      if (!node.isTextblock) return true;
      const at = node.textContent.indexOf(quote);
      if (at >= 0) found = { from: pos + 1 + at, to: pos + 1 + at + quote.length };
      return false;
    });
    if (found) editor.chain().focus().setTextSelection(found).scrollIntoView().run();
  };

  // Linking: a web address, or another document by its name.
  const [linking, setLinking] = useState<string | null>(null);
  const [linkChoice, setLinkChoice] = useState(0);
  useEffect(() => setLinking(null), [path]);
  const looksLikeAddress = (t: string) => /^(https?:|mailto:|www\.)|\.[a-z]{2,}(\/|$)/i.test(t.trim());
  const linkPages = useMemo(() => {
    if (linking === null || !(own || isWiki) || looksLikeAddress(linking)) return [];
    const found: { path: string; title: string; notebook: string; isNew?: boolean }[] = pagesMatching(docs.notebooks, linking, path ?? undefined, 6);
    // Knowledge: a name no page has yet can still be linked, as a page to write (a red link).
    const name = linking.trim();
    if (isWiki && name && !found.some((pg) => pg.title.toLowerCase() === name.toLowerCase())) found.push({ path: wikiTarget(docs.notebooks, name), title: name, notebook: 'New page', isNew: true });
    return found;
  }, [linking, docs.notebooks, path, own, isWiki]);
  useEffect(() => setLinkChoice(0), [linking]);
  const linkPage = (pg: { path: string; title: string }) => {
    setLinking(null);
    if (!editor || !path) return;
    const href = linkTo(path, pg.path);
    const chain = editor.chain().focus();
    if (editor.state.selection.empty) chain.insertContent({ type: 'text', text: pg.title, marks: [{ type: 'link', attrs: { href } }] }).run();
    else chain.extendMarkRange('link').setLink({ href }).run();
  };
  const addLink = (event: FormEvent) => {
    event.preventDefault();
    const pick = linkPages[linkChoice];
    if (pick) { linkPage(pick); return; }
    const href = (linking ?? '').trim();
    setLinking(null);
    if (!href || !editor) return;
    const full = /^(https?:|mailto:)/i.test(href) ? href : `https://${href}`;
    const chain = editor.chain().focus();
    if (editor.state.selection.empty) chain.insertContent({ type: 'text', text: href, marks: [{ type: 'link', attrs: { href: full } }] }).run();
    else chain.extendMarkRange('link').setLink({ href: full }).run();
  };
  openPage.current = (pg) => {
    const found = docs.notebooks.flatMap((nb) => nb.pages).find((p) => p.path === pg);
    // Knowledge: a red link writes its page, as on Wikipedia, in the folder it points at.
    if (!found && isWiki) {
      const [book] = pg.split('/');
      const title = titleOfPath(pg);
      void (async () => {
        if (!docs.notebooks.some((nb) => nb.name === book)) await docs.createNotebook(book!);
        await docs.createPage(book!, title, `# ${title}\n\n`);
      })();
      return;
    }
    void docs.open(pg, found?.title ?? '');
  };
  // Red links: a style rule per link to a page not written yet, so the page's text is left exactly as written.
  const redLinks = useMemo(() => (isWiki && path ? missingLinks(docs.text, path, docs.notebooks) : []), [isWiki, path, docs.text, docs.notebooks]);

  // Pictures and files, kept beside the document and put in where the cursor is.
  const picker = useRef<HTMLInputElement>(null);
  const [adding, setAdding] = useState(0);
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => { if (!note) return undefined; const t = window.setTimeout(() => setNote(null), 6000); return () => window.clearTimeout(t); }, [note]);
  const addFiles = async (files: File[], atEnd = false, from?: string) => {
    const page = pathNow.current;
    const attach = own?.attach;
    if (!page || !attach || !files.length) return;
    setAdding((n) => n + files.length);
    const added: string[] = [];
    for (const file of files) {
      try {
        if (file.size > 20 * 1024 * 1024) { setNote(`${file.name} is too big to add (20 MB at most).`); continue; }
        const got = await attach(page, file.name || 'Pasted', await readFile(file));
        if ('ref' in got) added.push(`${from && got.image ? `<!-- picture: from ${from} -->\n` : ''}${fileMarkdown(got.ref, got.name, got.image)}`);
        else setNote(`${file.name} could not be added: ${got.message}.`);
      } catch {
        setNote(`${file.name} could not be read.`);
      } finally {
        setAdding((n) => n - 1);
      }
    }
    if (added.length && pathNow.current === page && editor && !editor.isDestroyed) editor.chain().focus(atEnd ? 'end' : undefined).insertContent(added.join('\n\n'), { contentType: 'markdown' }).run();
  };
  filesIn.current = (files) => void addFiles(files);
  useHanded('docs', own ? path : null, !!editor, ({ files, lines, words, from }) => {
    if (files.length) void addFiles([...files], true, files.length === 1 ? from?.figure : undefined);
    if ((lines.length || words) && editor && !editor.isDestroyed) editor.chain().focus('end').insertContent(words || listOf(lines), { contentType: 'markdown' }).run();
  });

  // Earlier versions: the page slid back through time, or every version in a list; and the last restore, which can be undone.
  const [history, setHistory] = useState<false | 'time' | 'list'>(false);
  const [restored, setRestored] = useState<{ was: string; label: string } | null>(null);
  useEffect(() => { setHistory(false); setRestored(null); }, [path]);
  // One version asked for by the line that says it was kept (words-kept.ts).
  const [firstAt, setFirstAt] = useState<number | null>(null);
  useEffect(() => { if (!history) setFirstAt(null); }, [history]);
  useEffect(() => (path && editor ? onShowVersion(`docs/${path}`, (when) => { setFirstAt(when); setHistory('time'); }) : undefined), [path, editor]);
  /** Another whole text for this page, as one step Ctrl+Z takes back. */
  const putWhole = (text: string) => {
    if (editor && !editor.isDestroyed) { replaceAsEdit(editor, docs.text, text); known.current = text; }
    docs.edit(text);
  };
  // Taken back with Ctrl+Z: there is nothing left for the message's Undo to do.
  useEffect(() => { if (restored && docs.text === restored.was) setRestored(null); }, [docs.text]); // eslint-disable-line react-hooks/exhaustive-deps
  const restore = (content: string, whenMs: number) => {
    const at = timeLabel(whenMs);
    setRestored({ was: docs.text, label: `${dayOf(whenMs, Date.now())}, ${at}` });
    putWhole(content);
    setHistory(false);
    window.setTimeout(() => { if (editor && !editor.isDestroyed) editor.commands.focus(undefined, { scrollIntoView: false }); });
  };

  // Ctrl+P prints the document (or saves it as PDF from the print dialog), as in Word.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'p' && pathNow.current && document.querySelector('.doc-paper')) { e.preventDefault(); afterPaint(() => window.print()); } };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  const docTitle = () => liveTitle(docs.text, docs.page?.title || 'Document');
  // Second look: what does not add up is asked before a document is exported or printed. A copy stays with the person.
  const [checking, setChecking] = useState<{ checks: Check[]; how: ShareHow } | null>(null);
  useEffect(() => setChecking(null), [path]);
  /** What a check offers, done on the page. */
  const putRight = async (c: Check): Promise<boolean | Check[]> => {
    if (c.fix?.do === 'swap') return swapWords(editor, c.words, c.fix.to, c.text);
    if (c.fix?.do === 'papers') {
      const said = await window.mobius.papers?.check(c.fix.ids);
      return said && !isNotesFailure(said) ? heldChecks(said.papers, docs.text) : false;
    }
    if (c.figure !== undefined) { editor?.view.nodeDOM(c.figure)?.parentElement?.querySelector('.doc-picture')?.scrollIntoView({ block: 'center' }); return true; }
    const cited = c.paper && editor ? citeOnPage(editor.view.dom, c.paper) : null;
    return cited ? showRange(cited) : showWords(editor?.view.dom ?? null, c);
  };
  // A paper left as it is, or shared without looking, is not asked about each time.
  const leavePapers = (c: Check) => { const ids = c.fix?.do === 'papers' ? c.fix.ids : c.paper ? [c.paper] : []; if (ids.length) void window.mobius.papers?.leave(ids); };
  // The folder others can repeat: its dialog, and then the saving, once the dialog is off the page its PDF is made of.
  const [repeating, setRepeating] = useState<string | null>(null);
  const wordLook = async (page: string) => ({ ...setup, pictures: await picturesForOffice(docPictures(docs.text), (ref) => fileAddress(page, ref, 'docs')) });
  const share = async (how: ShareHow, checked = false) => {
    const page = pathNow.current;
    if (!page) return;
    if (own && !checked && how !== 'markdown' && how !== 'formatted') {
      const checks = await Promise.race([Promise.all([lookAt({ text: docs.text, subject: docTitle(), path: `docs/${page}` }, true), editor ? figureChecks(editor) : []]).then((all) => all.flat()), new Promise<Check[]>((r) => { window.setTimeout(() => r([]), 1500); })]);
      if (checks.length > 0 && pathNow.current === page) { setChecking({ checks, how }); return; }
    }
    if (how === 'markdown') { setNote((await copyText(withoutFrom(docs.text))) ? 'Copied as Markdown.' : 'The document could not be copied.'); return; }
    if (how === 'formatted') { setNote((await copyFormatted(editor?.getHTML() ?? withoutFrom(docs.text), withoutFrom(docs.text))) ? 'Copied. It pastes with its formatting.' : 'The document could not be copied.'); return; }
    if (how === 'print') { afterPaint(() => window.print()); return; }
    if (how === 'pdf') { afterPaint(() => void saveToPdfs(docTitle(), setNote)); return; }
    if (how === 'email-pdf') { afterPaint(() => void saveToPdfs(docTitle(), setNote, true)); return; }
    const exportIt = own?.export;
    if (!exportIt) return;
    if (docs.status !== 'saved') await new Promise((r) => window.setTimeout(r, 900));
    if (how === 'repeat') { setRepeating(page); return; }
    const html = how === 'html' ? await pageAsHtml(docTitle(), editor?.getHTML() ?? '', page, 'docs') : undefined;
    // The Word copy is on the same paper, with the same page numbers and title, as the printed one.
    // Drawings and other pictures Word can't be counted on to show go drawn.
    const look = how === 'docx' || how === 'email-docx' ? await wordLook(page) : undefined;
    const done = await exportIt(page, how === 'email-docx' ? 'docx' : how, html, look).catch(() => ({ ok: false as const, message: 'it could not be saved' }));
    if (how === 'email-docx' && 'saved' in done) { emailFile({ file: done.saved, title: docTitle() }); return; }
    setNote('saved' in done ? `Saved to ${done.saved}.` : `The copy could not be saved: ${done.message}.`);
  };

  // Review of the agent's last turn, shown as proposals in the page.
  const [diff, setDiff] = useState<DiffLine[] | null>(null);
  const [before, setBefore] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [kept, setKept] = useState(false);
  useEffect(() => {
    let live = true;
    const check = async () => {
      if (!review) { setKept(false); return; }
      const last = await window.mobius.changes?.lastTurn(review.conversation).catch(() => null);
      const id = last && 'checkpoint' in last ? turnId(review.conversation, last.checkpoint) : null;
      if (live) setKept(id !== null && keptTurns('docs').includes(id));
    };
    void check();
    window.addEventListener(KEPT_EVENT, check);
    return () => { live = false; window.removeEventListener(KEPT_EVENT, check); };
    // Checked again when the page changes: a new turn's change is not kept yet.
  }, [review?.conversation, path, docs.page?.base]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setDiff(null); setBefore(null); setProblem(null); }, [path, review?.conversation]);
  const compare = (was: string | null, now: string): DiffLine[] => (was === null ? now.split('\n').map((text) => ({ kind: 'added' as const, text })) : diffLines(was, now));
  // Worked out again each time Mobius's change reads the page again, so its changes show as each call lands (and a
  // last one read just after the turn ends is not missed). Kept or put back one by one, they are left as they are.
  const reckoned = useRef(-1);
  /** What the page was before the turn is still to be read: a Discard pressed now waits for it. */
  const [reading, setReading] = useState(true);
  useEffect(() => { setReading(true); }, [path, review?.conversation]);
  const landed = useLanded(docs);
  // What you type while a change waits: inside it, it becomes part of the change, and Keep keeps your version; anywhere
  // else it is yours, and Discard leaves it alone. A page read again is compared again just below instead.
  useEffect(() => {
    if (busy || !diff || before === null || reckoned.current !== docs.reloads) return;
    const next = carryEdits(diff, docs.text);
    if (next.length === diff.length && next.every((l, i) => l === diff[i])) return;
    if (!next.some((l) => l.kind !== 'same')) { void keepAll(); return; }
    setBefore(beforeOf(next));
    setDiff(next);
  }, [docs.text]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!review || kept || !path || (diff && reckoned.current === docs.reloads)) return;
    reckoned.current = docs.reloads;
    // Read again with nothing changed: compared from the file now, words the person typed and saved since the turn
    // would count as Mobius's, and Discard would take them away.
    if (diff && docs.sameAgain.current) return;
    setReading(true);
    return readBefore(review.conversation, `docs/${path}`, (text) => {
      setReading(false);
      const { was, lines: d } = text === null ? { was: null, lines: compare(null, docs.text) } : landed(text);
      setBefore(was);
      if (d.some((l) => l.kind !== 'same')) setDiff(d);
    }, () => { setReading(false); });
  }, [review?.conversation, kept, path, docs.reloads]); // eslint-disable-line react-hooks/exhaustive-deps
  const reviewBar = useRef<HTMLDivElement>(null);
  const keepAll = async () => {
    if (!review) return;
    const id = await turnShown(review.conversation, 'docs');
    if (id) keepTurn(id, 'docs');
    setDiff(null);
    setKept(true);
  };
  const discardAll = async () => {
    if (!review || !path) return;
    const result = await window.mobius.changes.undoFile(review.conversation, `docs/${path}`).catch(() => ({ ok: false as const, error: 'That could not be undone.' }));
    if (!result.ok) setProblem(result.error);
    setDiff(null);
  };
  const discardOne = (group: number) => {
    if (!diff) return;
    const next = undoGroup(diff, group);
    docs.edit(next);
    const rest = compare(before, next);
    // Every change put back: nothing is left to decide, so the turn is settled and its bar goes. Counted from the
    // changes shown, not from comparing texts again, which a save's small tidying could make differ.
    if (lastChange(diff) || !rest.some((line) => line.kind !== 'same')) void keepAll(); else setDiff(rest);
  };
  // Every change discarded from the Ask box: put back in the page, as Discard on each one does.
  useDiscardTurn(review?.conversation, path ? `docs/${path}` : null, diff && before !== null && !kept ? async () => { docs.edit(before); await keepAll(); } : null, !kept && reading);
  const lastChange = (lines: DiffLine[]) => new Set(changeGroups(lines).filter((g) => g !== null)).size <= 1;
  // Keeping one change takes it into "before", so it stops showing; the last one kept keeps the whole turn.
  const keepOne = (group: number) => {
    if (!diff) return;
    const was = acceptGroup(diff, changeGroups(diff), group);
    setBefore(was);
    const rest = compare(was, docs.text);
    if (lastChange(diff) || !rest.some((line) => line.kind !== 'same')) void keepAll(); else setDiff(rest);
  };
  // The page is told to mark the changes again whenever what it should show changes.
  changesNow.current = null;
  // Which changes are taller than the view, measured once they are drawn; told to the page when that changes.
  // Mobius's open suggestions here count on the window's Comments badge.
  usePublishSuggestions(review ? 'docs' : null, review && !kept && diff ? (before === null ? 1 : new Set(changeGroups(diff).filter((g) => g !== null)).size) : 0);
  // What was asked, for each change bar's Why.
  const ask = useTurnAsk(review && !kept ? review.conversation : null, path ? `docs/${path}` : undefined);
  const said = useTurnSaid(review && !kept && !busy ? review.conversation : null);
  const changesKey = review && !kept && diff && before !== null ? `${path}:${before.length}:${diff.length}:${diff.map((l) => l.kind[0]).join('')}:${busy ? 'w' : ''}:${ask ? 'y' : ''}${said ? 's' : ''}` : '';
  const tallGroups = useTallChanges(editor, scroller, changesKey, changesNow, diff);

  if (!docs.page) {
    // The editor stays mounted (hidden), so it is ready the moment a document opens.
    const action = { label: 'New document', run: () => newItemIn(docs, null, DEFAULT_FOLDER) };
    const starts = DOC_STARTS.map((s) => ({ id: s.id, name: s.name, preview: <PagePreview markdown={s.content} />, run: () => void startPage(docs, s, DEFAULT_FOLDER) }));
    return (
      <section className="doc-editor empty" aria-label="Document">
        {oneBar && <OneBarTools app="docs" first={{ label: 'New', name: 'New document', title: 'Start a new document (Ctrl+N)', icon: BAR_ICONS.write, run: () => newItemIn(docs, null, DEFAULT_FOLDER) }} />}
        {docs.notebooks.some((n) => n.pages.some((p) => !isTemplate(p.path)))
          ? <CarryOn notes={docs} label="No document open" action={action} starts={starts} />
          : <EmptyState app="docs" label="No document open" title="No documents yet" line="Start a new one." action={action} starts={starts} />}
        <EditorContent editor={editor} hidden />
        {docs.justTrashed && <UndoToast text={docs.justTrashed.text} onUndo={() => void docs.restore(docs.justTrashed!.id)} onDismiss={docs.clearJustTrashed} />}
      </section>
    );
  }
  const title = liveTitle(docs.text, docs.page.title || path?.split('/')[1]?.replace(/\.md$/, '') || '');
  // A document Mobius wrote from nothing is shown as the page itself, outlined, not as a list of added lines.
  const wholeNew = Boolean(review && !kept && diff && before === null);
  const showing = review && !kept && diff && !wholeNew;
  // Markdown as this editor would draw it, through its own schema, so nothing outside a document's own kinds of node shows.
  const renderMarkdown = (markdown: string): string | null => {
    if (!editor || editor.isDestroyed || !editor.markdown || !markdown.trim()) return null;
    try { return generateHTML(editor.markdown.parse(markdown), editor.extensionManager.extensions); } catch { return null; }
  };
  if (showing) changesNow.current = { diff, render: renderMarkdown, keep: keepOne, discard: discardOne, again: tryAnother ? (g) => { discardOne(g); tryAnother(); } : undefined, keepAll: () => void keepAll(), waiting: busy, tall: tallGroups.current, why: ask ? whyLine(ask, said) : null };
  const saving = docs.status === 'saving' || docs.status === 'unsaved' ? 'Saving…' : docs.status === 'error' ? 'Not saved' : 'Saved';
  // Under the document's name in the one-row bar: what is done to the whole of it.
  const folderNow = path?.split('/')[0];
  // A few spaces are rows of their own; with more, one row opens them all, where typing a name goes to it.
  const movesTo: MenuEntry[] = docs.move && path ? docs.notebooks.filter((nb) => nb.name !== folderNow).map((nb) => ({ label: nb.name, run: () => void docs.move!(path, nb.name) })) : [];
  const moveRows: MenuEntry[] = movesTo.length <= 4 ? movesTo.map((row) => ({ ...row, label: `Move to ${row.label}` }))
    : [{ label: 'Move to…', run: () => { const at = section.current?.getBoundingClientRect(); setMoving({ x: (at?.left ?? 0) + 12, y: (at?.top ?? 0) + barHeight(section.current) }); } }];
  const wholeDocument: MenuEntry[] = !oneBar || !path || !editor ? [] : [
    { label: 'Rename', icon: BAR_ICONS.rename, run: () => { const first = editor.state.doc.firstChild; if (first) editor.chain().focus().setTextSelection({ from: 1, to: Math.max(1, first.nodeSize - 1) }).scrollIntoView().run(); } },
    { label: 'Duplicate', icon: BAR_ICONS.duplicate, run: () => void docs.duplicate(path) },
    ...(keepOnDesk && docChecks(docs.text).length > 0 ? [{ label: 'Keep its checklist on the Desk', icon: BAR_ICONS.task, run: () => keepOnDesk({ title: title.slice(0, 60), shows: { from: 'docs/list', of: `docs/${path}` } }) }] : []),
    ...moveRows.map((row, i) => ({ ...row, ...(i === 0 ? { separated: true } : {}) })),
    ...(docs.trash ? [{ label: 'Move to Trash', icon: BAR_ICONS.trash, separated: true, run: () => void docs.trash!(path) }] : []),
  ];
  // Beside the page: what is there is what is open, being written, or can be commented on (some words are chosen).
  const beside = oneBar && !!own && commentState.available;
  const besideWide = beside && (openThreads.length > 0 || !!composing);
  const margin = !inFrame && own && commentState.available && commentsOpen && commentState.comments.length > 0;
  return (
    <section ref={section} className="doc-editor" data-frame={inFrame || undefined} aria-label={`Document: ${title}`} data-margin={margin || undefined} data-font={font}
      style={inFrame ? { '--doc-text-w': `${textWidth(setup)}px` } as CSSProperties : undefined}
      onKeyDown={(e) => { const k = findKeyOf(e); if (!k || !editor || e.defaultPrevented) return; e.preventDefault(); e.stopPropagation(); setFinding((f) => ({ replacing: k === 'replace' || (f?.replacing ?? false), token: (f?.token ?? 0) + 1 })); }}>
      {inFrame && <style>{pageRule(setup, docTitle())}</style>}
      {moving && <PointMenu {...moving} label="Move to" entries={movesTo} onClose={() => setMoving(null)} />}
      {goalOpen && <WordGoalDialog goal={goal} words={stats.words} onSet={(n) => { setGoal(n); setGoalOpen(false); }} onClose={() => setGoalOpen(false)} />}
      {inFrame && (
        <Dialog open={settingUp} onOpenChange={setSettingUp} title="Page setup" description="The page is as wide as the paper's text. Printing, PDFs and Word copies use the same paper, numbers and title. For every document on this device."
          actions={<Button kind="primary" onClick={() => setSettingUp(false)}>Done</Button>}>
          <DocPageSetup setup={setup} onChange={setSetup} />
          {editor && <WatermarkField editor={editor} />}
        </Dialog>
      )}
      {inFrame && editor && <DocSymbols open={symbols} onOpenChange={(o) => { setSymbols(o); if (!o) editor.commands.focus(); }} onPick={(char) => editor.chain().focus().insertContent(char).run()} />}
      {editor && path && window.mobius.follow && !isWiki && <DocFroms editor={editor} path={path} text={docs.text} viewing={mode === 'viewing' || !!history} onAttach={own?.attach ? async (file) => { const got = await own.attach!(path, file.name, await readFile(file)); return 'ref' in got ? got.ref : null; } : undefined} pressed={fromHere} onPressed={setFromHere} />}
      {editor && window.mobius.papers && !isWiki && <DocCiting editor={editor} book={book} viewing={mode === 'viewing' || !!history} />}
      {finding && editor && <DocFind editor={editor} replacing={finding.replacing} focusToken={finding.token} onClose={() => setFinding(null)} />}
      {docs.status === 'conflict' && (
        <div className="note-conflict" role="alert">
          <span>This document was changed somewhere else while you were editing it.</span>
          <button type="button" className="btn" onClick={() => void docs.resolve(false)}>Use that version</button>
          <button type="button" className="btn primary" onClick={() => void docs.resolve(true)}>Keep mine</button>
        </div>
      )}
      {editor && (
        <Toolbar editor={editor} busy={busy} inFrame={inFrame} flush={flush} {...(onTool ? { onTool } : {})} trailing={toolbarEnd} {...(barOwn ? { own: barOwn } : {})} extras={{
          font, onFont: setFont,
          ...(inFrame ? { page: <><h3>Page</h3><DocPageSetup setup={setup} onChange={setSetup} /></>, onPageSetup: () => setSettingUp(true), onSymbol: () => setSymbols(true), onFind: () => setFinding((f) => ({ replacing: f?.replacing ?? false, token: (f?.token ?? 0) + 1 })), count: { label: countLabel(count, stats, chosenWords, goal), next: COUNT_NEXT[count], onNext: nextCount } } : {}), ...(path ? { onGoal: () => setGoalOpen(true) } : {}),
          ...(inFrame && own ? { mode: history ? 'viewing' : mode, onMode: (m: DocMode) => { setHistory(false); setMode(m); if (m !== 'viewing') editor.commands.focus(); } } : {}),
          file: wholeDocument,
          onLink: () => setLinking(''),
          ...(window.mobius.papers && !isWiki ? { onCite: () => { book.onFind(false); } } : {}),
          ...(own?.attach ? { onFile: () => picker.current?.click() } : {}),
          ...(own?.versions ? { onHistory: () => setHistory('time') } : {}),
          ...(own ? { onShare: (how: ShareHow) => void share(how), canEmail, canRepeat: !isWiki && Boolean(window.mobius.follow?.repeatPlan) } : {}),
          outline: inFrame ? inspector.open && inspector.active === 'outline' : outlineOpen,
          onOutline: inFrame ? () => (inspector.open && inspector.active === 'outline' ? inspector.setOpen(false) : inspector.show('outline')) : toggleOutline,
          comments: oneBar ? openThreads.length : openComments, commentsOpen: commentsOpen && (inFrame || commentState.comments.length > 0),
          ...(own && commentState.available ? { onComment: compose, onNextComment: nextComment } : {}),
          ...(own && commentState.available ? { onComments: () => setCommentsOpen(!commentsOpen) } : {}),
        }} />
      )}
      <input ref={picker} type="file" multiple hidden onChange={(e) => { const files = [...(e.target.files ?? [])]; e.target.value = ''; void addFiles(files); }} />
      {linking !== null && (
        <form className="doc-linkbar" onSubmit={addLink}>
          <input autoFocus aria-label="Link to" placeholder={own ? 'Paste a link, or type a document’s name' : isWiki ? 'Paste a link, or type a page’s name' : 'Paste a link'} value={linking} role="combobox" aria-expanded={linkPages.length > 0} aria-controls="doc-link-pages" aria-activedescendant={linkPages[linkChoice] ? `doc-link-${linkChoice}` : undefined}
            onChange={(e) => setLinking(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') { e.preventDefault(); setLinking(null); editor?.commands.focus(); }
              if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); setLinkChoice((c) => (linkPages.length ? (c + (e.key === 'ArrowDown' ? 1 : linkPages.length - 1)) % linkPages.length : 0)); }
            }} />
          <button type="button" className="btn" onClick={() => { setLinking(null); editor?.commands.focus(); }}>Cancel</button>
          <button type="submit" className="btn primary" disabled={!linking.trim() && !linkPages.length}>Link</button>
          {linkPages.length > 0 && (
            <ul id="doc-link-pages" className="doc-link-pages" role="listbox" aria-label="Documents to link">
              {linkPages.map((pg, i) => (
                <li key={pg.path} id={`doc-link-${i}`} role="option" aria-selected={i === linkChoice} onPointerDown={(e) => e.preventDefault()} onClick={() => linkPage(pg)}>
                  <span>{'isNew' in pg && pg.isNew ? `New page “${pg.title}”` : pg.title}</span><span className="doc-link-folder">{'isNew' in pg && pg.isNew ? 'Not written yet' : pg.notebook}</span>
                </li>
              ))}
            </ul>
          )}
        </form>
      )}
      {/* The outline, as the right dock's Outline panel (as Notes has it), never a column drawn beside the page. */}
      {inFrame && <PanelTab id="outline" name="Outline"><DocOutlinePanel /></PanelTab>}
      {/* Comments, as the inspector's Comments panel: each opens its words in the page. Hidden until asked for. */}
      {inFrame && own && commentState.available && (
        <PanelTab id="comments" name="Comments">
          <div className="doc-comments-panel">
            {commentState.comments.length === 0 && !commentState.problem && <p className="doc-outline-empty">Select words and choose Comment to add one.</p>}
            <CommentList state={commentState} text={editor?.state.doc.textContent ?? ''} onShow={showQuote} {...(askAbout ? { onAsk: askAbout } : {})} />
          </div>
        </PanelTab>
      )}
      {history === 'list' && path ? <NoteHistory path={path} text={docs.text} kind="docs" onRestore={restore} onClose={() => setHistory(false)} /> : (
        <div className="doc-body">
          {outlineOpen && !inFrame && (
            <nav className="doc-outline" aria-label="Outline">
              <span className="doc-outline-title">Outline</span>
              {outline.length === 0 && <span className="doc-outline-empty">Headings show here as you add them.</span>}
              {outline.map((h, i) => (
                <button key={`${h.pos}:${i}`} type="button" className="doc-outline-item" style={{ paddingLeft: 8 + (h.level - 1) * 12 }} data-level={h.level} aria-current={i === current || undefined}
                  onClick={() => { if (editor) toHeading(editor, h.pos); }}>{h.text || 'Untitled'}</button>
              ))}
            </nav>
          )}
          {noSide && !history && <DocTicks title={outlineFrom ? outline[0]!.text : null} atTop={atTop} onTop={() => { if (editor && !editor.isDestroyed) toHeading(editor, 0); scroller?.scrollTo({ top: 0 }); }} />}
          <div className="doc-scroll" ref={setScroller}>
            {review && !kept && !showing && !busy && !history && (
              <div ref={reviewBar} className="note-review doc-review" role="status">
                <span className="review-dot" aria-hidden="true" />
                <span className="note-review-text">{diff ? (() => { const c = diffCounts(diff); return wholeNew ? 'Mobius wrote this document in its last turn.' : `Mobius changed ${c.added + c.removed === 1 ? 'one line' : `${c.added + c.removed} lines`} here in its last turn.`; })() : 'Mobius changed this document in its last turn.'}<WhyThis conversation={review.conversation} /></span>
                <ReviewActions
                  onKeep={async () => { const page = reviewBar.current?.parentElement; await Promise.all([settleKept(reviewBar.current), ...[...(page?.querySelectorAll('.doc-change') ?? [])].map((n) => settleKept(n))]); await keepAll(); }}
                  onDiscard={async () => { const paper = reviewBar.current?.parentElement?.querySelector('.doc-sheet'); await settleGone(paper); await discardAll(); settleIn(paper); }} />
              </div>
            )}
            {problem && <p className="tasks-message" role="alert">{problem}</p>}
            {redLinks.length > 0 && <style>{`${redLinks.map((h) => `.wiki-doc .doc-page a[href="${CSS.escape(h)}"]`).join(', ')} { color: var(--red); text-decoration-style: dotted; }`}</style>}
            <div className="doc-sheet" data-new={wholeNew || undefined} data-beside={beside || undefined} data-comments={besideWide || undefined}>
              {history === 'time' && path && editor && <ThroughTime key={`${path} ${firstAt ?? ''}`} first={firstAt} kind="docs" path={path} text={docs.text} editor={editor} over={section.current} onRestore={restore} onList={() => setHistory('list')} onClose={() => { setHistory(false); window.setTimeout(() => editor.commands.focus(undefined, { scrollIntoView: false })); }} onNote={setNote} />}
              <EditorContent editor={editor} className="doc-paper" hidden={!!history} onMouseUp={() => { if (editor) window.setTimeout(() => placeSelection(editor), 0); }}
                onContextMenu={(e) => { if (!editor) return; e.preventDefault(); setEditMenu({ x: e.clientX, y: e.clientY }); }} />
              {!history && besidePage}
              {oneBar && editor && !history && <DocBeside editor={editor} viewing={mode === 'viewing'} busy={!!composing || linking !== null} mod={docMod}
                onLink={() => { if (editor.isActive('link')) editor.chain().focus().extendMarkRange('link').unsetLink().run(); else setLinking(''); }}
                onComment={beside ? compose : undefined} onAsk={onAsk ? () => window.dispatchEvent(new Event(ASK_HERE)) : undefined} onFile={own?.attach ? () => picker.current?.click() : undefined} />}
              {beside && !history && (
                <DocMargin state={commentState} text={editor?.state.doc.textContent ?? ''} page={editor && !editor.isDestroyed ? editor.view.dom : null} composing={composing} active={activeComment}
                  onActive={setActiveComment} onClose={() => { setComposing(null); editor?.commands.focus(); }} onShow={revealQuote} {...(askAbout ? { onAsk: askAbout } : {})} />
              )}
              {margin && !history && (
                <aside className="doc-margin" aria-label="Comments on this document">
                  <CommentList state={commentState} text={editor?.state.doc.textContent ?? ''} onShow={showQuote} {...(askAbout ? { onAsk: askAbout } : {})} />
                </aside>
              )}
            </div>
            {afterPage}
          </div>
        </div>
      )}
      {selection && !history && !oneBar && (
        <div className="selection-bar doc-selection" role="toolbar" aria-label="Selected text" style={{ top: selection.top, left: selection.left }}>
          {own && commentState.available && (
            <button type="button" className="selection-btn" data-action="comment" title="Comment on these words" onPointerDown={keep}
              onClick={() => { setComposing({ quote: selection.text.trim(), top: selection.below, left: selection.left }); setCommentsOpen(true); setSelection(null); }}>Comment</button>
          )}
          {mode !== 'viewing' && <button type="button" className="selection-btn" title="Link these words to a web page or another document" onPointerDown={keep} onClick={() => { setLinking(''); setSelection(null); }}>Link</button>}
          {onTool && mode !== 'viewing' && (
            <>
              <span className="selection-sep" aria-hidden="true" />
              <button type="button" className="selection-btn" data-action="proofread" title="Have Mobius proofread these words" disabled={busy} onPointerDown={keep} onClick={() => { onTool('proofread', selection.text); setSelection(null); }}>Proofread</button>
              <button type="button" className="selection-btn" data-action="shorter" title="Have Mobius make these words shorter" disabled={busy} onPointerDown={keep} onClick={() => { onTool('shorter', selection.text); setSelection(null); }}>Shorter</button>
              <button type="button" className="selection-btn" data-action="friendlier" title="Have Mobius rewrite these words to sound friendlier" disabled={busy} onPointerDown={keep} onClick={() => { onTool('friendlier', selection.text); setSelection(null); }}>Friendlier</button>
            </>
          )}
          {onAsk && (
            <button type="button" className="selection-btn" data-action="ask" title="Start a message to Mobius about these words" onPointerDown={keep}
              onClick={() => { onAsk(`About this passage:\n\n> ${selection.text.replace(/\s+/g, ' ').trim()}\n\n`); setSelection(null); }}>Ask Mobius</button>
          )}
        </div>
      )}
      {editMenu && createPortal(<ContextMenu x={editMenu.x} y={editMenu.y} label="Edit" items={editItems()} onClose={() => setEditMenu(null)} />, document.body)}
      {composing && !oneBar && <CommentComposer quote={composing.quote} top={composing.top} left={composing.left} add={commentState.add} onDone={() => setComposing(null)}
        {...(onTool ? { onAsk: (quote: string, text: string) => onTool('comment', commentLine({ id: '', quote, text, by: 'you', whenMs: 0, resolved: false }, [])) } : {})} />}
      {docs.justTrashed && !restored && <UndoToast text={docs.justTrashed.text} onUndo={() => void docs.restore(docs.justTrashed!.id)} onDismiss={docs.clearJustTrashed} />}
      {restored && <UndoToast text={`Restored the version from ${restored.label}`} onUndo={() => { putWhole(restored.was); setRestored(null); }} onDismiss={() => setRestored(null)} />}
      {repeating && <DocRepeat path={repeating} onClose={() => setRepeating(null)} onSave={(tried) => {
        const page = repeating;
        setRepeating(null);
        setNote('Making the folder…');
        afterPaint(() => void wordLook(page).then((look) => window.mobius.follow!.repeatSave!(page, look, tried)).catch(() => null).then((got) => setNote(got && 'saved' in got ? `Saved to ${got.saved}.` : `The folder could not be saved: ${got?.message ?? 'something went wrong'}.`)));
      }} />}
      {checking && createPortal(<SecondLookCard title="Before you share" checks={checking.checks} goText="Share" anywayText="Share anyway" onLeave={leavePapers} onFix={putRight}
        onUndo={async (c) => { if (c.fix?.do === 'swap') swapWords(editor, c.fix.to, c.words, c.text); }}
        onGo={() => { const how = checking.how; checking.checks.filter((c) => c.fix?.do === 'papers').forEach(leavePapers); setChecking(null); void share(how, true); }} onClose={() => setChecking(null)} />, document.body)}
      {note && <div className="doc-toast" role="status"><span>{note}</span><button type="button" className="review-btn" onClick={() => setNote(null)}>OK</button></div>}
      {/* On the frame there is no status bar: the count is under the title and whether it is saved is in the toolbar.
          It shows only while files are being added. */}
      {(!inFrame || adding > 0) && (
        <footer className="doc-status">
          {!inFrame && <button type="button" className="doc-count-btn" title={`Show ${COUNT_NEXT[count]} instead`} onClick={nextCount}>{countLabel(count, stats, chosenWords, goal)}</button>}
          {adding > 0 && <span>Adding {adding === 1 ? 'a file' : `${adding} files`}…</span>}
          {!inFrame && <><span className="spacer" /><span className="doc-saved" data-state={docs.status}>{saving}</span></>}
        </footer>
      )}
    </section>
  );
}

/** A word goal for this document: the number to write toward, or none. */
function WordGoalDialog({ goal, words, onSet, onClose }: { goal: number | null; words: number; onSet: (goal: number | null) => void; onClose: () => void }) {
  const [value, setValue] = useState(goal ? String(goal) : '');
  const n = Number(value.replace(/[,\s]/g, ''));
  const ok = value.trim() !== '' && Number.isInteger(n) && n > 0 && n <= MOST_GOAL;
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }} title="Word goal"
      description={`A number of words to write toward. The count under the title shows how far along you are (${words} now). For this document, on this device.`}
      actions={<>{goal && <Button onClick={() => onSet(null)}>Remove goal</Button>}<Button onClick={onClose}>Cancel</Button><Button kind="primary" disabled={!ok} onClick={() => onSet(n)}>Set goal</Button></>}>
      <form onSubmit={(e) => { e.preventDefault(); if (ok) onSet(n); }}>
        <TextField label="Words" value={value} onChange={setValue} inputMode="numeric" autoFocus />
      </form>
    </Dialog>
  );
}

/** This document's watermark, in Page setup: a few of Word's own, or any words; None takes it off. */
function WatermarkField({ editor }: { editor: Editor }) {
  const [words, setWords] = useState(() => watermarkOf(editor.state.doc) ?? '');
  const put = (next: string) => {
    setWords(next);
    editor.chain().setWatermark(next.trim() || null).run();
  };
  const now = watermarkOf(editor.state.doc) ?? '';
  return (
    <div className="doc-setup-mark">
      <TextField label="Watermark (this document)" placeholder="None" value={words} maxLength={80}
        onChange={setWords} onBlur={() => { if (words.trim() !== now) put(words); }}
        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); put(words); } }} />
      <div className="doc-setup-marks" role="group" aria-label="Watermarks">
        {WATERMARKS.map((w) => <button key={w} type="button" className="btn" aria-pressed={now === w} onClick={() => put(w)}>{w.charAt(0) + w.slice(1).toLowerCase()}</button>)}
        <button type="button" className="btn" disabled={!now} onClick={() => put('')}>None</button>
      </div>
    </div>
  );
}
