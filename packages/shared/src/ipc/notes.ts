/** Documents: Notes, Docs, Knowledge, Reader, PDF, Cards, Forms and Notebook. */
import type { MobiusBridge } from '../ipc';
import type { CodeCellFailure, CodeCellResult } from './code';
import type { WayHere } from './ways';

/** `preview` is the first line under the title and `tags` its `#tags`, for Markdown pages (notes, docs, wiki). */
/** `created`: when the page was made (Notes keeps it through saves and moves); missing from apps that do not. */
export interface NotePage { path: string; title: string; modified: number; created?: number; preview?: string; tags?: string[]; links?: string[]; /** A Knowledge page's kind, from `kind:` in its front matter (knowledge-page.ts). */ kind?: string; /** Of the other way being tried (ipc/ways.ts): which way, and when it was changed there. Its dates are the real page's. */ way?: string }
export interface Notebook { name: string; pages: NotePage[] }
/** `way` when it was read from the other way being tried, not the real page (ipc/ways.ts). */
export interface NoteContent { path: string; content: string; modified: number; way?: WayHere }
export interface NoteHit { path: string; title: string; notebook: string; line: string }
/** A page or notebook in the Trash. `from` is the page's path or the notebook's name; `pages` counts a notebook's pages. */
export interface DeletedNote { id: string; kind: 'page' | 'notebook'; title: string; from: string; deletedMs: number; pages?: number }
export interface NotesFailure { ok: false; message: string; conflict?: boolean }
/** `undo` is something put back from the review strip: open pages reload, as for the assistant, without new marks. */
export interface NotesChange { path: string | null; by: 'person' | 'assistant' | 'another app' | 'undo' }
export const isNotesFailure = (value: unknown): value is NotesFailure =>
  typeof value === 'object' && value !== null && (value as { ok?: unknown }).ok === false;
/** A change offered to the Wiki: a line for a page, waiting in Shared with this wiki until it is kept or declined. */
export interface WikiChange { id: string; from: string; page: string; text: string; whenMs: number }
/** A page as it was earlier: kept as the person typed, or read from a workspace checkpoint. */
export interface NoteVersion { whenMs: number; content: string; source?: 'kept' | 'checkpoint'; checkpoint?: string; /** Given in Design's version history: kept for good. */ name?: string }
/**
 * A comment on a page: the words it is about (`quote`), what was said, and by whom (`you` or `Mobius`). `replyTo` is the
 * id of the comment a reply answers: replies sit under it.
 */
export interface NoteComment { id: string; quote: string; text: string; by: string; whenMs: number; resolved: boolean; replyTo?: string }
export interface NoteAttachment { path: string; ref: string; name: string; image: boolean }
/** A wiki page as it was at a checkpoint. */
export interface WikiVersion { checkpoint: string; whenMs: number; content: string }
/** One of a notebook kernel's variables: its type's name, its size (rows × columns, items) and a short look at it. */
export interface NotebookVar { name: string; type: string; size: string; value: string }

/** What the bridge does for this area (a part of `MobiusBridge`). */
export interface NotesBridge {
  /** The Docs app: documents kept like notes, as Markdown in `docs/<folder>/<doc>.md`. Only the Tauri shell has it. */
  docs?: NonNullable<MobiusBridge['notes']>;
  /** The Wiki app: pages kept like notes, as Markdown in `wiki/<folder>/<page>.md`, and the changes offered to it. */
  wiki?: Omit<NonNullable<MobiusBridge['notes']>, 'versions'> & {
    versions?(path: string): Promise<WikiVersion[] | NotesFailure>;
    incoming?(): Promise<WikiChange[]>;
    offer?(from: string, text: string, page?: string): Promise<WikiChange | NotesFailure>;
    /** Keep a change: its line (or `text`, edited first) is added to its page. */
    keepChange?(id: string, text?: string): Promise<{ ok: true; change: WikiChange; line: string } | NotesFailure>;
    declineChange?(id: string): Promise<{ ok: true; change: WikiChange } | NotesFailure>;
    /** Undo a keep (`keptLine` is taken back out of the page) or a decline: the change waits again. */
    undoChange?(change: WikiChange, keptLine: string | null): Promise<{ ok: true } | NotesFailure>;
  };
  /** Page layout: publications kept like notes, as JSON in `publish/<folder>/<name>.json`. Only the Tauri shell has it. */
  publish?: NonNullable<MobiusBridge['notes']>;
  /** The Notebook app: Jupyter notebooks kept like notes, as `.ipynb` in `notebooks/<folder>/<name>.ipynb`. Only the Tauri shell has it. */
  notebooks?: NonNullable<MobiusBridge['notes']> & {
    /** Runs one cell in the notebook's own kernel (Python or Node.js on this computer, by `lang`, the notebook's kernel name), in its folder. */
    run(path: string, lang: string, code: string): Promise<CodeCellResult | CodeCellFailure>;
    /** Ends the notebook's kernel, a running cell with it; its variables are gone. */
    stop(path: string): Promise<unknown>;
    /** The variables of the notebook's kernel (none when it has no kernel yet, or a cell is running). */
    vars(path: string): Promise<{ ok: true; vars: NotebookVar[]; busy?: boolean } | NotesFailure>;
  };
  /** The Cards app: flashcard decks kept like notes, as JSON in `cards/<folder>/<deck>.json`, every review one row of `<deck> files/reviews.csv`. Only the Tauri shell has it. */
  cards?: NonNullable<MobiusBridge['notes']> & {
    /** The deck's review history, or an empty text before the first review. */
    reviews(path: string): Promise<{ text: string } | NotesFailure>;
    /** Writes the review history whole. */
    setReviews(path: string, text: string): Promise<{ ok: true } | NotesFailure>;
    /** An Anki package (`.apkg`, base64) brought in: each of its decks a deck of its own in `folder`, with its pictures. */
    bringAnki?(base64: string, folder: string): Promise<{ ok: true; decks: { path: string; name: string; cards: number; pictures: number }[]; skipped: number } | NotesFailure>;
  };
  /** The Type app: typefaces kept like notes, as JSON in `type/<folder>/<family>.json`; fonts it exports go beside each in `<family> files/`. Only the Tauri shell has it. */
  type?: NonNullable<MobiusBridge['notes']> & {
    /** Writes an exported font (`.ttf`/`.otf`, base64) beside the typeface, in place of the last one. */
    exportFont(path: string, file: string, base64: string): Promise<{ ok: true; path: string } | NotesFailure>;
    /** Installs a font exported beside the typeface for this Windows user (`full` is its full name). Elsewhere it says to open the file. */
    installFont?(path: string, file: string, full: string): Promise<{ ok: true } | { ok: false; message: string }>;
    /** Writes a UFO folder (`<Family>.ufo`, its files by path inside it) beside the typeface, in place of the last one. */
    exportUfo(path: string, folder: string, files: Record<string, string>): Promise<{ ok: true; path: string } | NotesFailure>;
    /** Asks the person to pick a UFO folder and reads its text files (plists and glyphs) for bringing in. */
    readUfo(): Promise<{ ok: true; name: string; files: Record<string, string> } | { ok: false; cancelled: true } | NotesFailure>;
  };
  /** The PDF app: PDFs kept as they are in `pdf/<folder>/<file>.pdf`, read and written whole as bytes (read as text, a PDF is empty). Only the Tauri shell has it. */
  pdf?: NonNullable<MobiusBridge['notes']> & {
    /** The file's bytes (base64) and when it last changed, the base for saving it. */
    readBytes(path: string): Promise<{ path: string; base64: string; modified: number } | NotesFailure>;
    /** Writes the file whole; refused ("changed elsewhere") if it changed since `base`. */
    saveBytes(path: string, base64: string, base?: number): Promise<{ path: string; modified: number } | NotesFailure>;
    /** A PDF brought in (from the computer, or made from others) as a new file in `folder`; a taken name gets a number. */
    addBytes(folder: string, name: string, base64: string): Promise<{ path: string; modified: number } | NotesFailure>;
    /** Mobius's answers for the PDF's fields (its pdf.fill), handed over once; null when there are none waiting. */
    takeFill?(path: string): Promise<{ path: string; values: Record<string, string | boolean> } | null>;
    /** Mobius has answers waiting for a PDF's fields. */
    onFill?(listener: (fill: { path: string }) => void): () => void;
    /** The window's page as printed (its print styles), kept as a new PDF in the Saved folder; refused where the window cannot make one. */
    fromWindow?(name: string): Promise<{ ok: true; path: string } | NotesFailure>;
  };
  /** The Forms app: forms kept like notes, as JSON in `forms/<folder>/<form>.json`, the answers one CSV beside each (`<form> files/answers.csv`). Only the Tauri shell has it. */
  forms?: NonNullable<MobiusBridge['notes']> & {
    /** The form's answers file, or an empty text when none came yet. */
    answers(path: string): Promise<{ text: string } | NotesFailure>;
    /** Writes the answers file whole. */
    setAnswers(path: string, text: string): Promise<{ ok: true } | NotesFailure>;
    /** A file someone attached to an answer, kept with the form's files under this name. */
    keep(path: string, file: string, base64: string): Promise<NoteAttachment | NotesFailure>;
  };
  reading?: NonNullable<MobiusBridge['notes']> & {
    fetch(url: string): Promise<{ ok: true; url: string; title: string; text: string } | { ok: false; message: string }>;
    /** Reader's feeds file (`reading/feeds.json`), empty text when there is none yet. */
    feeds?(): Promise<{ text: string }>;
    /** Writes the feeds file whole (a JSON object). */
    setFeeds?(text: string): Promise<{ ok: true } | { ok: false; message: string }>;
    /** Saves the feeds as OPML in Exports, for another feed reader. */
    exportFeeds?(opml: string): Promise<{ ok: true; path: string } | { ok: false; message: string }>;
  };
  /** The Notes app. Only the Tauri shell has it. */
  notes?: {
    list(): Promise<Notebook[] | NotesFailure>;
    read(path: string): Promise<NoteContent | NotesFailure>;
    /** `base` is the `modified` the page had when read; the save is refused if it changed since. */
    save(path: string, content: string, base: number | null): Promise<{ path: string; modified: number } | NotesFailure>;
    createNotebook(name: string): Promise<{ name: string } | NotesFailure>;
    createPage(notebook: string, title: string): Promise<NoteContent | NotesFailure>;
    remove(path: string): Promise<{ ok: true } | NotesFailure>;
    search(query: string): Promise<NoteHit[] | NotesFailure>;
    /** The notebook under a new name; links to its pages from other pages are written to it. */
    renameNotebook?(from: string, to: string): Promise<{ name: string; relinked: string[] } | NotesFailure>;
    /** The page moved to another notebook with its files, comments and versions; links to it follow it. */
    move?(path: string, notebook: string): Promise<{ path: string; relinked: string[] } | NotesFailure>;
    /** The page, or a whole notebook, moved to the Trash, where it is kept 30 days. */
    trash?(path: string): Promise<{ id: string; path: string } | NotesFailure>;
    trashNotebook?(name: string): Promise<{ id: string; name: string } | NotesFailure>;
    /** What is in the Trash, newest first. */
    deleted?(): Promise<DeletedNote[] | NotesFailure>;
    /** Puts it back where it was (a number added if the name was taken meanwhile). */
    restore?(id: string): Promise<{ kind: 'page'; path: string } | { kind: 'notebook'; name: string } | NotesFailure>;
    /** One thing in the Trash, or with null everything in it, gone for good. */
    forget?(id: string | null): Promise<{ ok: true } | NotesFailure>;
    /** The page's earlier versions, newest first: kept as the person typed, and from the workspace checkpoints. */
    versions?(path: string): Promise<NoteVersion[] | NotesFailure>;
    /** A text of the page put among its versions: the one not chosen after a change made somewhere else. Fails for a locked page. */
    keepVersion?(path: string, text: string): Promise<{ whenMs: number } | NotesFailure>;
    /** Add a file (base64) to the page's files folder; `ref` is the link to put in the page. */
    attach?(path: string, name: string, base64: string): Promise<NoteAttachment | NotesFailure>;
    /** One of the page's files, as a `data:` address to show. */
    asset?(path: string, ref: string): Promise<{ dataUrl: string; size: number } | NotesFailure>;
    /** The page's comments, kept beside it (`.comments/`), and keeping them. */
    comments?(path: string): Promise<NoteComment[] | NotesFailure>;
    setComments?(path: string, comments: NoteComment[]): Promise<{ path: string; comments: NoteComment[] } | NotesFailure>;
    /** A copy of the page in the workspace's Exports folder: `html` is made by the window, `md` takes the page's files along. */
    /** `look`: Docs' page setup, for the Word copy (paper, margins, page numbers, the title at the top). */
    export?(path: string, kind: 'html' | 'md' | 'docx', html?: string, look?: { paper: string; orientation: string; margins: string; numbers?: string; title?: boolean; skipFirst?: boolean; pictures?: Record<string, { png: string; w: number; h: number }> }): Promise<{ path: string; saved: string; name: string } | NotesFailure>;
    /** A Word file (base64) made into a new page of `notebook`, its pictures in the page's files folder. */
    importDocx?(notebook: string, name: string, base64: string): Promise<{ path: string; title: string; /** Word comments brought in as the page's comments. */ comments?: number } | NotesFailure>;
    /** Slides: the deck as a PowerPoint file in Exports; `deck` is the JSON slides-pptx.ts makes. */
    exportPptx?(path: string, deck: string): Promise<{ path: string; saved: string; name: string } | NotesFailure>;
    /** Slides: a PowerPoint file (base64) made into a new deck of `notebook`, its pictures in the deck's files folder. */
    importPptx?(notebook: string, name: string, base64: string): Promise<{ path: string; title: string; slides: number } | NotesFailure>;
    onChanged(listener: (change: NotesChange) => void): () => void;
  };
}
