/**
 * PDF (docs/design/pdf-app.md): read, mark up, fill in and sign PDFs, and put their pages in order. A PDF is kept as
 * it is in `pdf/<folder>/<file>.pdf`. pdf.js (Apache-2.0) shows it and makes highlights, drawings, text and filled-in
 * fields as real PDF annotations; pdf-lib (MIT) changes its pages and draws signatures (pdf-ops.ts). Changes are kept
 * by themselves a moment after they are made, and never over a file that changed elsewhere meanwhile.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AnnotationEditorType, AnnotationMode, GlobalWorkerOptions, getDocument, type PDFDocumentProxy } from 'pdfjs-dist';
import { EventBus, PDFFindController, PDFLinkService, PDFViewer } from 'pdfjs-dist/web/pdf_viewer.mjs';
import 'pdfjs-dist/web/pdf_viewer.css';
import { pagesToPrint, printDoc } from '../../../common/pages/print-doc';
import { OPEN_PDF_EVENT, takeLanding } from '../../../common/pages/save-pdf';
import { onPrintKey } from '../../../ui/find-box';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { isNotesFailure } from '@mobius/shared';
import { NotesSidebar, newItemIn } from '../../../common/library/NotesSidebar';
import { PDF_WORDS } from '../../../common/people/guest-words';
import { EmptyState } from '../../../common/basics/EmptyState';
import type { NotesState } from '../../../common/library/useNotes';
import { AppMenu, BAR_ICONS, Button, Dialog, IconButton, Menu, OneBarTools, OverViews, Segmented, ToolbarControls, ToolbarUndoFrom, useOneBar, type BarTool, type MenuEntry } from '../../../ui';
import { arrange, extractPages, insertPdf, movePages, removePages, rotatePages, stampPicture } from './pdf-ops';
import { ChangeBar } from '../../../review/ReviewBar';
import { fieldsOn, fieldsText, fillFields, fillPrompt, hasFormFields, type RawText, type RawWidget } from './pdf-fill';
import { KIND_WORDS, addComment, marksOn, removeMark, replyTo, setDone, threadsOf, whenWords, type RawAnnotation, type Thread } from './pdf-comments';
import { currentLine, readContents, type ContentsLine } from './pdf-outline';
import './pdf-app.css';

GlobalWorkerOptions.workerSrc = workerUrl;

// pdf.js draws a note with no picture of its own from an icon file next to the page ("annotation-comment.svg"): ours
// are bundled, so each such icon is pointed at its bundled copy once its page's marks are in.
const NOTE_ICONS: Record<string, string> = Object.fromEntries(Object.entries(
  import.meta.glob('../../../../../../node_modules/pdfjs-dist/web/images/annotation-*.svg', { eager: true, query: '?url', import: 'default' }) as Record<string, string>,
).map(([file, url]) => [file.slice(file.lastIndexOf('/') + 1), url]));

export function PdfSidebar(props: { pdfs: NotesState; pin: ReactNode }) {
  const { pdfs, ...rest } = props;
  return <NotesSidebar notes={pdfs} words={PDF_WORDS} {...rest} />;
}

type Tool = 'select' | 'highlight' | 'draw' | 'text' | 'comment' | 'sign';
const EDITOR_OF: Record<Exclude<Tool, 'sign' | 'comment'>, number> = {
  select: AnnotationEditorType.NONE, highlight: AnnotationEditorType.HIGHLIGHT, draw: AnnotationEditorType.INK, text: AnnotationEditorType.FREETEXT,
};
/** How finely a page is drawn for paper: sharp text without a very large print job. */
const PRINT_DPI = 200;
const SIGNATURE_KEY = 'mobius.pdf.signature';
/** The name written on comments and replies. */
const NAME_KEY = 'mobius.pdf.name';
/** How long after a change it is kept. */
const KEEP_AFTER = 1200;
/** How wide a signature goes on the page, in points (about 6 cm). */
const SIGNATURE_WIDTH = 170;

const toBase64 = (bytes: Uint8Array): string => {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
};
const fromBase64 = (text: string): Uint8Array => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
const dataUrlBytes = (url: string): Uint8Array => fromBase64(url.slice(url.indexOf(',') + 1));

/** Page numbers as people say them: "1", "2-4", "1, 3, 5-6". */
export function pagesWords(pages: readonly number[]): string {
  const sorted = [...new Set(pages)].sort((a, b) => a - b).map((p) => p + 1);
  const runs: string[] = [];
  for (let i = 0; i < sorted.length; ) {
    let j = i;
    while (j + 1 < sorted.length && sorted[j + 1] === sorted[j]! + 1) j++;
    runs.push(i === j ? `${sorted[i]}` : `${sorted[i]}-${sorted[j]}`);
    i = j + 1;
  }
  return runs.join(', ');
}

const ICONS = {
  select: <path d="M5 3l9 5-4 1.2L12.5 14l-1.8.9L8.2 10.3 5 13z" />,
  highlight: <><path d="M4 13l2-2 5-5 3 3-5 5-2 2H4z" /><path d="M3 16.5h11" /></>,
  draw: <path d="M3 13c2-4 4-6 5-4s0 5 2 4 3-5 5-6" />,
  text: <><path d="M4 4.5h10M9 4.5v10" /><path d="M7 14.5h4" /></>,
  comment: <><path d="M3.5 4h11v8h-6l-3 2.5V12h-2z" /></>,
  marks: <><path d="M3 4.5h12M3 9h12M3 13.5h7" /></>,
  contents: <><path d="M3 4.5h1.5M7 4.5h8M5 9h1.5M9 9h6M5 13.5h1.5M9 13.5h6" /></>,
  sign: <><path d="M3 13.5c1.5-3 3-7 4.5-7S6 13 8 13s2.5-3 3.5-3 0 3 1 3 1.5-1 2.5-1.5" /><path d="M3 16h12" /></>,
  zoomOut: <><circle cx="8" cy="8" r="4.5" /><path d="M11.5 11.5 15 15M6 8h4" /></>,
  zoomIn: <><circle cx="8" cy="8" r="4.5" /><path d="M11.5 11.5 15 15M6 8h4M8 6v4" /></>,
  fit: <><path d="M3 6V3h3M12 3h3v3M15 12v3h-3M6 15H3v-3" /></>,
  left: <><rect x="8" y="7.5" width="7" height="8" rx="1" /><path d="M11 3.5H8a4 4 0 0 0-4 4V10" /><path d="M2.5 8.5 4 10l1.5-1.5" /></>,
  right: <><rect x="3" y="7.5" width="7" height="8" rx="1" /><path d="M7 3.5h3a4 4 0 0 1 4 4V10" /><path d="M12.5 8.5 14 10l1.5-1.5" /></>,
  remove: <><path d="M4 5.5h10M7.5 5.5V4h3v1.5M5.5 5.5l.8 9h5.4l.8-9" /></>,
  extract: <><path d="M5 2.5h5l3 3v9H5z" /><path d="M9 8v5M7 11l2 2 2-2" /></>,
  insert: <><path d="M5 2.5h5l3 3v9H5z" /><path d="M9 7.5v5M6.5 10h5" /></>,
  find: <><circle cx="8" cy="8" r="4.5" /><path d="M11.5 11.5 15 15" /></>,
};
/** The same drawings at the bar's 20 units. */
const barSvg = (d: ReactNode) => <svg viewBox="-1 -1 20 20" aria-hidden="true">{d}</svg>;
const icon = (d: ReactNode) => <svg viewBox="0 0 18 18" aria-hidden="true">{d}</svg>;

export function PdfView({ pdfs: notes, onAsk }: { pdfs: NotesState; onAsk?: (prompt: string, text: string) => void }) {
  const one = useOneBar();
  const path = notes.page?.path ?? null;
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [view, setView] = useState<'read' | 'pages'>('read');
  const [tool, setTool] = useState<Tool>('select');
  const [page, setPage] = useState(1);
  const [scale, setScale] = useState(1);
  const [saving, setSaving] = useState<'kept' | 'waiting' | 'keeping'>('kept');
  const [signing, setSigning] = useState(false);
  const [signature, setSignature] = useState<string | null>(() => localStorage.getItem(SIGNATURE_KEY));
  const [finding, setFinding] = useState(false);
  const [found, setFound] = useState<{ current: number; total: number } | null>(null);
  const [query, setQuery] = useState('');
  const [chosen, setChosen] = useState<ReadonlySet<number>>(new Set());
  const [editorUndo, setEditorUndo] = useState({ undo: false, redo: false });
  // The marks list: open or not, what is in the file, and a comment being written where the page was clicked.
  const [listing, setListing] = useState(() => localStorage.getItem('mobius.pdf.marks') === '1');
  const [threads, setThreads] = useState<Thread[]>([]);
  // The PDF's own contents (its outline), at the left: open or not, and its lines with their pages.
  const [contentsOpen, setContentsOpen] = useState(() => localStorage.getItem('mobius.pdf.contents') === '1');
  const [contents, setContents] = useState<ContentsLine[] | null>(null);
  const [fileTick, setFileTick] = useState(0);
  const [drafting, setDrafting] = useState<{ page: number; x: number; y: number; left: number; top: number } | null>(null);
  const [myName, setMyName] = useState(() => localStorage.getItem(NAME_KEY) ?? '');
  // A form: whether it has fields, and Mobius's answers just put in (dashed until kept or discarded).
  const [hasFields, setHasFields] = useState(false);
  const [filling, setFilling] = useState<{ names: string[]; skipped: { name: string; why: string }[] } | null>(null);

  // What is on disk: its bytes and when it last changed (saving over a newer file is refused).
  const bytes = useRef<Uint8Array | null>(null);
  const base = useRef<number | undefined>(undefined);
  // Page changes and signatures, each the PDF as it was before, for Undo; Redo the ones undone.
  const back = useRef<Uint8Array[]>([]);
  const ahead = useRef<Uint8Array[]>([]);
  const [, setHistory] = useState(0);

  const container = useRef<HTMLDivElement>(null);
  const viewerEl = useRef<HTMLDivElement>(null);
  const viewer = useRef<PDFViewer | null>(null);
  const bus = useRef<EventBus | null>(null);
  const find = useRef<PDFFindController | null>(null);
  const uiManager = useRef<{ undo(): void; redo(): void } | null>(null);
  // Marks or fields changed since they were last kept.
  const changedSince = useRef(false);
  const keepTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const docNow = useRef(doc);
  docNow.current = doc;
  const pathNow = useRef(path);
  pathNow.current = path;

  useEffect(() => { localStorage.setItem('mobius.pdf.contents', contentsOpen ? '1' : '0'); }, [contentsOpen]);
  useEffect(() => {
    if (!contentsOpen || !doc) { setContents(null); return undefined; }
    let live = true;
    void readContents(doc).then((c) => { if (live) setContents(c); }, () => { if (live) setContents([]); });
    return () => { live = false; };
  }, [contentsOpen, doc]);
  const readingLine = contents ? currentLine(contents, page) : -1;
  const goToLine = (l: ContentsLine) => {
    const v = viewer.current;
    if (!v) return;
    if (l.dest) void (v as unknown as { linkService: PDFLinkService }).linkService.goToDestination(l.dest as never);
    else if (l.page) v.currentPageNumber = l.page;
  };

  /** Opens bytes as the document shown, keeping the page and zoom when it is the same file again. */
  const show = useCallback(async (data: Uint8Array, keepPlace: boolean) => {
    const at = keepPlace ? viewer.current?.currentPageNumber : (takeLanding(pathNow.current ?? '') ?? undefined);
    const zoom = keepPlace ? viewer.current?.currentScaleValue : undefined;
    // pdf.js takes the buffer it is given to its worker: it gets a copy, so ours stays whole for pdf-lib and saving.
    const task = getDocument({ data: data.slice(), enableXfa: false });
    let opened: PDFDocumentProxy;
    try {
      opened = await task.promise;
    } catch (e) {
      const name = (e as { name?: string }).name;
      setProblem(name === 'PasswordException' ? 'This PDF is locked with a password. Opening locked PDFs comes later.' : 'This file could not be read as a PDF.');
      setDoc(null);
      return;
    }
    const old = docNow.current;
    setProblem(null);
    setDoc(opened);
    setFileTick((n) => n + 1);
    void hasFormFields(data).then(setHasFields);
    setEditorUndo({ undo: false, redo: false });
    (opened.annotationStorage as unknown as { onSetModified: (() => void) | null }).onSetModified = () => { changedSince.current = true; setSaving('waiting'); scheduleKeep(); };
    if (viewer.current) {
      viewer.current.setDocument(opened);
      find.current?.setDocument(opened);
      (viewer.current as unknown as { linkService: PDFLinkService }).linkService.setDocument(opened, null);
      if (at || zoom) bus.current?.on('pagesinit', function again() {
        bus.current?.off('pagesinit', again);
        if (zoom) viewer.current!.currentScaleValue = zoom;
        if (at) viewer.current!.currentPageNumber = Math.min(at, opened.numPages);
      });
    }
    if (old && old !== opened) void (old as unknown as { loadingTask: { destroy(): Promise<void> } }).loadingTask.destroy();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // The viewer, made once; documents come and go in it.
  // PDF.js refuses a container that is not absolutely placed, and this can run before the app's stylesheet has arrived:
  // so that is said on the element itself.
  useEffect(() => {
    if (!container.current || !viewerEl.current) return undefined;
    const eventBus = new EventBus();
    const linkService = new PDFLinkService({ eventBus });
    const findController = new PDFFindController({ eventBus, linkService });
    const v = new PDFViewer({
      container: container.current, viewer: viewerEl.current, eventBus, linkService, findController,
      annotationMode: AnnotationMode.ENABLE_FORMS, annotationEditorMode: AnnotationEditorType.NONE, removePageBorders: false,
    });
    linkService.setViewer(v);
    bus.current = eventBus;
    find.current = findController;
    viewer.current = v;
    eventBus.on('pagesinit', () => { v.currentScaleValue = 'page-width'; });
    eventBus.on('pagechanging', (e: { pageNumber: number }) => setPage(e.pageNumber));
    eventBus.on('annotationlayerrendered', () => {
      for (const img of container.current?.querySelectorAll<HTMLImageElement>('.annotationLayer img[src^="annotation-"]') ?? []) {
        const url = NOTE_ICONS[img.getAttribute('src') ?? ''];
        if (url) img.src = url;
      }
      markFilled();
    });
    eventBus.on('scalechanging', (e: { scale: number }) => setScale(e.scale));
    eventBus.on('annotationeditoruimanager', (e: { uiManager: { undo(): void; redo(): void } }) => { uiManager.current = e.uiManager; });
    eventBus.on('annotationeditorstateschanged', (e: { details: { hasSomethingToUndo?: boolean; hasSomethingToRedo?: boolean } }) => {
      setEditorUndo((cur) => ({ undo: e.details.hasSomethingToUndo ?? cur.undo, redo: e.details.hasSomethingToRedo ?? cur.redo }));
    });
    eventBus.on('updatefindmatchescount', (e: { matchesCount: { current: number; total: number } }) => setFound(e.matchesCount));
    eventBus.on('updatefindcontrolstate', (e: { matchesCount?: { current: number; total: number } }) => { if (e.matchesCount) setFound(e.matchesCount); });
    if (docNow.current) { v.setDocument(docNow.current); findController.setDocument(docNow.current); linkService.setDocument(docNow.current, null); }
    return () => { viewer.current = null; bus.current = null; find.current = null; uiManager.current = null; v.cleanup(); };
  }, [view, path !== null]); // eslint-disable-line react-hooks/exhaustive-deps

  // A file opened: its bytes read, shown from the first page.
  useEffect(() => {
    const api = window.mobius.pdf;
    clearTimeout(keepTimer.current);
    back.current = []; ahead.current = []; setHistory((n) => n + 1);
    setChosen(new Set()); setTool('select'); setNote(null); setSaving('kept'); setFilling(null);
    if (!path || !api) { bytes.current = null; setDoc(null); return undefined; }
    let live = true;
    void api.readBytes(path).then((got) => {
      if (!live) return;
      if (isNotesFailure(got)) { setProblem(got.message); return; }
      const data = fromBase64(got.base64);
      bytes.current = data;
      base.current = got.modified;
      void show(data, false);
    });
    return () => { live = false; void keepNow(); };
  }, [path]); // eslint-disable-line react-hooks/exhaustive-deps

  // Asked for at a page while it is already open.
  useEffect(() => {
    const on = () => { const at = docNow.current && pathNow.current ? takeLanding(pathNow.current) : null; if (at && viewer.current) viewer.current.currentPageNumber = Math.min(at, docNow.current!.numPages); };
    window.addEventListener(OPEN_PDF_EVENT, on);
    return () => window.removeEventListener(OPEN_PDF_EVENT, on);
  }, []);

  // Changed by another program or by Mobius while open (and not by us): read again, unless we have changes waiting.
  useEffect(() => window.mobius.pdf?.onChanged((c) => {
    if (c.by === 'person' || !path || c.path !== path || saving !== 'kept') return;
    void window.mobius.pdf?.readBytes(path).then((got) => {
      if (isNotesFailure(got) || got.modified === base.current) return;
      bytes.current = fromBase64(got.base64);
      base.current = got.modified;
      void show(bytes.current, true);
      setNote('This PDF changed elsewhere and was read again.');
    });
  }), [path, saving, show]);

  /** The PDF with the marks and filled-in fields not yet kept put in it. */
  const current = async (): Promise<Uint8Array | null> => {
    const d = docNow.current;
    if (!d || !bytes.current) return bytes.current;
    if (d.annotationStorage.size === 0) return bytes.current;
    return d.saveDocument();
  };

  /** Writes `data` as the file, refused when the file changed elsewhere since it was read. */
  const write = async (data: Uint8Array): Promise<boolean> => {
    const p = pathNow.current;
    const api = window.mobius.pdf;
    if (!p || !api) return false;
    const got = await api.saveBytes(p, toBase64(data), base.current);
    if (isNotesFailure(got)) {
      setProblem(got.message === 'changed elsewhere' ? 'This PDF changed elsewhere since it was opened, so your latest change was not kept. Open it again to see it as it is now.' : got.message);
      return false;
    }
    bytes.current = data;
    base.current = got.modified;
    setFileTick((n) => n + 1);
    return true;
  };

  const keepNow = async () => {
    clearTimeout(keepTimer.current);
    const d = docNow.current;
    if (!d || d.annotationStorage.size === 0 || !changedSince.current) { setSaving('kept'); return; }
    setSaving('keeping');
    const data = await d.saveDocument();
    // Saving puts the marks in the bytes; the document shown keeps them as they are, so editing carries on.
    changedSince.current = false;
    if (await write(data)) setSaving('kept');
    else { changedSince.current = true; setSaving('waiting'); return; }
    d.annotationStorage.resetModified();
  };
  const scheduleKeep = () => {
    clearTimeout(keepTimer.current);
    keepTimer.current = setTimeout(() => void keepNow(), KEEP_AFTER);
  };

  /** A change to the pages (or a signature): the marks first, then the change, kept and shown, with Undo. */
  const change = async (how: (data: Uint8Array) => Promise<Uint8Array>, done?: string) => {
    const before = await current();
    if (!before) return;
    let after: Uint8Array;
    try {
      after = await how(before);
    } catch (e) {
      setNote(e instanceof Error ? e.message : String(e));
      return;
    }
    if (after === before) return;
    if (!(await write(after))) return;
    back.current = [...back.current, before].slice(-20);
    ahead.current = [];
    setHistory((n) => n + 1);
    setSaving('kept');
    await show(after, true);
    if (done) setNote(done);
  };

  const undo = () => {
    if (editorUndo.undo && uiManager.current) { uiManager.current.undo(); return; }
    undoChange();
  };
  /** The last page change (or signature, or fill) taken back. */
  const undoChange = () => {
    const prev = back.current.pop();
    if (!prev || !bytes.current) return;
    const now = bytes.current;
    void write(prev).then((ok) => { if (ok) { ahead.current.push(now); setHistory((n) => n + 1); void show(prev, true); } else back.current.push(prev); });
  };
  const redo = () => {
    if (editorUndo.redo && uiManager.current) { uiManager.current.redo(); return; }
    const next = ahead.current.pop();
    if (!next || !bytes.current) return;
    const now = bytes.current;
    void write(next).then((ok) => { if (ok) { back.current.push(now); setHistory((n) => n + 1); void show(next, true); } else ahead.current.push(next); });
  };

  // The tool: pdf.js's own editors for marks; signing is ours (a click puts the signature where it lands).
  useEffect(() => {
    const v = viewer.current;
    if (!v || !doc) return;
    const mode = tool === 'sign' || tool === 'comment' ? AnnotationEditorType.NONE : EDITOR_OF[tool];
    try { v.annotationEditorMode = { mode }; } catch { /* still setting up the pages: the next tool change sets it */ }
  }, [tool, doc]);

  // The marks in the file as kept, read again whenever it is written or opened, while the list is open.
  useEffect(() => {
    localStorage.setItem('mobius.pdf.marks', listing ? '1' : '0');
    const data = bytes.current;
    if (!listing || !data) { setThreads([]); return undefined; }
    let live = true;
    const task = getDocument({ data: data.slice(), enableXfa: false });
    void (async () => {
      try {
        const d = await task.promise;
        const all = [];
        for (let n = 1; n <= d.numPages && live; n++) all.push(...marksOn(n, (await (await d.getPage(n)).getAnnotations({ intent: 'any' })) as RawAnnotation[]));
        if (live) setThreads(threadsOf(all));
      } catch { if (live) setThreads([]); }
    })();
    return () => { live = false; void task.destroy(); };
  }, [listing, fileTick]);

  const goToMark = (t: Thread) => {
    const [x, , , top] = t.mark.rect;
    viewer.current?.scrollPageIntoView({ pageNumber: t.mark.page, destArray: [null, { name: 'XYZ' }, Math.max(0, x - 40), top + 40, null] });
  };
  const nameMine = (name: string) => { setMyName(name); localStorage.setItem(NAME_KEY, name); };

  /** A click with the Comment tool: a box to write the comment in, where the click landed. */
  const startComment = (e: React.MouseEvent) => {
    const pageDiv = (e.target as HTMLElement).closest<HTMLElement>('.page');
    const n = Number(pageDiv?.dataset.pageNumber);
    if (!pageDiv || !n || !viewer.current || !container.current) return;
    const pageView = viewer.current.getPageView(n - 1) as { viewport: { convertToPdfPoint(x: number, y: number): number[] } };
    const r = pageDiv.getBoundingClientRect();
    const [x, y] = pageView.viewport.convertToPdfPoint(e.clientX - r.left, e.clientY - r.top);
    const stage = container.current.getBoundingClientRect();
    setDrafting({ page: n, x: x!, y: y!, left: e.clientX - stage.left, top: e.clientY - stage.top });
  };
  const keepComment = async (words: string) => {
    const at = drafting;
    if (!at) return;
    setDrafting(null);
    setTool('select');
    if (!listing) setListing(true);
    await change((data) => addComment(data, at.page - 1, { x: at.x, y: at.y }, words, myName), `Comment added on page ${at.page}.`);
  };

  const placeSignature = async (e: React.MouseEvent) => {
    if (tool === 'comment') { startComment(e); return; }
    if (tool !== 'sign' || !signature || !viewer.current) return;
    const pageDiv = (e.target as HTMLElement).closest<HTMLElement>('.page');
    const n = Number(pageDiv?.dataset.pageNumber);
    if (!pageDiv || !n) return;
    const pageView = viewer.current.getPageView(n - 1) as { viewport: { convertToPdfPoint(x: number, y: number): number[] } };
    const r = pageDiv.getBoundingClientRect();
    const [x, y] = pageView.viewport.convertToPdfPoint(e.clientX - r.left, e.clientY - r.top);
    const img = new Image();
    img.src = signature;
    await img.decode().catch(() => undefined);
    const height = img.width ? (img.height / img.width) * SIGNATURE_WIDTH : SIGNATURE_WIDTH / 3;
    setTool('select');
    await change((data) => stampPicture(data, n - 1, dataUrlBytes(signature), { x: x! - SIGNATURE_WIDTH / 2, y: y! - height / 2, width: SIGNATURE_WIDTH }), `Signed on page ${n}.`);
  };

  const runFind = (again: 'again' | 'previous' | null) => {
    bus.current?.dispatch('find', { source: null, type: again ? 'again' : '', query, caseSensitive: false, entireWord: false, highlightAll: true, findPrevious: again === 'previous', matchDiacritics: false });
  };
  useEffect(() => {
    if (!finding) { bus.current?.dispatch('findbarclose', { source: null }); setFound(null); }
  }, [finding]);

  // Keys: Ctrl+F finds, Esc puts the tool or find away.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!path) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f' && !e.shiftKey) { e.preventDefault(); setFinding(true); return; }
      if (e.key === 'Escape' && !(e.target as HTMLElement | null)?.closest('[role="dialog"], .freeTextEditor, input, textarea')) {
        if (finding) setFinding(false); else if (tool !== 'select') setTool('select');
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [path, finding, tool]);

  // Print (Ctrl+P): each page drawn for paper with the marks and answers on it, saved yet or not, one to a sheet its own size.
  const printing = useRef(false);
  const print = async () => {
    const d = docNow.current;
    if (!d || printing.current) return;
    printing.current = true;
    try {
      const pages = [];
      const canvas = document.createElement('canvas');
      for (let n = 1; n <= d.numPages; n++) {
        if (d.numPages > 3) setNote(`Getting page ${n} of ${d.numPages} ready to print…`);
        const p = await d.getPage(n);
        const { width, height } = p.getViewport({ scale: 1 });
        const viewport = p.getViewport({ scale: PRINT_DPI / 72 });
        canvas.width = Math.round(viewport.width);
        canvas.height = Math.round(viewport.height);
        await p.render({ canvas, viewport, intent: 'print', annotationMode: AnnotationMode.ENABLE_STORAGE, printAnnotationStorage: d.annotationStorage.print }).promise;
        pages.push({ src: canvas.toDataURL('image/png'), width, height });
      }
      setNote(null);
      await printDoc(pagesToPrint(notes.page?.title ?? 'PDF', pages));
    } catch {
      setNote('This PDF couldn’t be printed.');
    } finally {
      printing.current = false;
    }
  };
  const printNow = useRef(print);
  printNow.current = print;
  useEffect(() => onPrintKey(() => document.querySelector('.pdf-app'), () => void printNow.current()), []);

  // Bring in PDFs: picked or dropped, into the open PDF's folder (or the first one).
  const picker = useRef<HTMLInputElement>(null);
  const insertPicker = useRef<HTMLInputElement>(null);
  const bringIn = async (files: readonly File[]) => {
    const api = window.mobius.pdf;
    if (!api) return;
    const folder = path?.split('/')[0] ?? notes.notebooks[0]?.name ?? (await notes.createNotebook(PDF_WORDS.defaultGroup!));
    if (!folder) return;
    let last: string | null = null;
    for (const f of files) {
      if (!/\.pdf$/i.test(f.name) && f.type !== 'application/pdf') { setNote(`${f.name} is not a PDF.`); continue; }
      const got = await api.addBytes(folder, f.name, toBase64(new Uint8Array(await f.arrayBuffer())));
      if (isNotesFailure(got)) { setNote(got.message); continue; }
      last = got.path;
    }
    if (last) await notes.open(last);
  };
  const [dropping, setDropping] = useState(false);

  // Pages: chosen ones act together; with none chosen, the page being read.
  const total = doc?.numPages ?? 0;
  const acting = useMemo(() => (chosen.size ? [...chosen].sort((a, b) => a - b) : [Math.max(0, page - 1)]), [chosen, page]);
  const rotate = (by: 90 | -90) => void change((d) => rotatePages(d, new Set(acting), by));
  const remove = () => void change((d) => removePages(d, total, new Set(acting)), `Took out page${acting.length === 1 ? '' : 's'} ${pagesWords(acting)}. Undo puts ${acting.length === 1 ? 'it' : 'them'} back.`).then(() => setChosen(new Set()));
  const extract = async () => {
    const data = await current();
    const api = window.mobius.pdf;
    if (!data || !path || !api) return;
    const stem = path.split('/').pop()!.replace(/\.pdf$/i, '');
    const got = await api.addBytes(path.split('/')[0]!, `${stem} pages ${pagesWords(acting)}`, toBase64(await extractPages(data, acting)));
    if (isNotesFailure(got)) { setNote(got.message); return; }
    setNote(`Pages ${pagesWords(acting)} are now their own PDF, “${got.path.split('/').pop()!.replace(/\.pdf$/i, '')}”.`);
  };
  const insertFrom = async (other: Uint8Array, name: string) => {
    const at = chosen.size ? Math.max(...chosen) + 1 : total;
    await change((d) => insertPdf(d, other, at), `Put in the pages of ${name}.`);
  };
  const insertFile = async (f: File) => insertFrom(new Uint8Array(await f.arrayBuffer()), f.name);
  const insertKept = async (other: string, title: string) => {
    const got = await window.mobius.pdf?.readBytes(other);
    if (!got || isNotesFailure(got)) { setNote(got?.message ?? 'That PDF could not be read.'); return; }
    await insertFrom(fromBase64(got.base64), title);
  };
  const others: MenuEntry[] = notes.notebooks.flatMap((nb) => nb.pages.filter((p) => p.path !== path).map((p) => ({ label: `${nb.name} › ${p.title}`, run: () => void insertKept(p.path, p.title) })));
  const [dragFrom, setDragFrom] = useState<number[] | null>(null);
  const dropBefore = (before: number) => {
    if (!dragFrom) return;
    const order = movePages(total, dragFrom, before);
    setDragFrom(null);
    void change((d) => arrange(d, order)).then(() => setChosen(new Set(order.map((from, at) => (dragFrom.includes(from) ? at : -1)).filter((at) => at >= 0))));
  };

  // Mobius's answers for this PDF's fields (pdf.fill): put in with pdf-lib as one Undo step, shown dashed.
  const fillingNow = useRef(filling);
  fillingNow.current = filling;
  const markFilled = () => {
    const names = new Set(fillingNow.current?.names ?? []);
    for (const el of container.current?.querySelectorAll<HTMLElement>('.annotationLayer [name]') ?? []) {
      if (names.has(el.getAttribute('name') ?? '')) el.dataset.mobiusFill = ''; else delete el.dataset.mobiusFill;
    }
  };
  useEffect(markFilled, [filling, fileTick]); // eslint-disable-line react-hooks/exhaustive-deps
  const applyFill = async (values: Record<string, string | boolean>) => {
    let result: Awaited<ReturnType<typeof fillFields>> | null = null;
    await change(async (data) => { result = await fillFields(data, values); return result.bytes; });
    const r = result as Awaited<ReturnType<typeof fillFields>> | null;
    if (!r) return;
    if (r.filled.length === 0) { setNote(`Mobius's answers did not fit this form${r.skipped[0] ? ` (${r.skipped[0].name}: ${r.skipped[0].why})` : ''}.`); return; }
    setFilling({ names: r.filled, skipped: r.skipped });
  };
  const takeFill = async (p: string) => {
    const got = await window.mobius.pdf?.takeFill?.(p);
    if (got && pathNow.current === p && Object.keys(got.values).length) await applyFill(got.values);
  };
  useEffect(() => {
    if (!path || !doc) return undefined;
    void takeFill(path);
    return window.mobius.pdf?.onFill?.((f) => { if (f.path === pathNow.current) void takeFill(f.path); });
  }, [path, doc !== null]); // eslint-disable-line react-hooks/exhaustive-deps
  const keepFill = () => { setFilling(null); setNote('Kept Mobius\'s answers.'); };
  const discardFill = () => { setFilling(null); undoChange(); setNote('Mobius\'s answers were taken out.'); };

  /** Reads the PDF's bytes in a copy of its own: the document on screen is replaced after each change, and a reading of it
   *  that was under way then ended with nothing said. */
  const reading = async (work: (pdf: PDFDocumentProxy) => Promise<void>) => {
    if (!bytes.current) return;
    const task = getDocument({ data: bytes.current.slice(), enableXfa: false });
    try { await work(await task.promise); } catch { setNote('This PDF could not be read. Try again.'); } finally { void task.destroy(); }
  };

  /** Asks Mobius to fill in the form: its fields (with the words beside each) and its words go with the ask. */
  const askFill = () => reading(async (pdf) => {
    if (!onAsk || !path) return;
    const fields = [];
    let text = '';
    for (let i = 1; i <= pdf.numPages && text.length < 200_000; i++) {
      const page = await pdf.getPage(i);
      const content = await page.getTextContent();
      fields.push(...fieldsOn(i, (await page.getAnnotations()) as RawWidget[], content.items as RawText[]));
      text += `\n--- Page ${i} ---\n${content.items.map((it) => ('str' in it ? it.str + (it.hasEOL ? '\n' : '') : '')).join('')}`;
    }
    if (fields.length === 0) { setNote('This PDF has no fields to fill in.'); return; }
    onAsk(fillPrompt(`pdf/${path}`), `Fields (${fields.length}):\n${fieldsText(fields)}\n\nThe PDF's words:${text}`);
  });

  const ask = () => reading(async (pdf) => {
    if (!onAsk) return;
    let text = '';
    for (let i = 1; i <= pdf.numPages && text.length < 200_000; i++) {
      const content = await (await pdf.getPage(i)).getTextContent();
      text += `\n--- Page ${i} ---\n${content.items.map((it) => ('str' in it ? it.str + (it.hasEOL ? '\n' : '') : '')).join('')}`;
    }
    onAsk('Sum up this PDF: what it is, its main points, and anything it asks of me (dates, sums, forms to fill in).', text.trim() || '(This PDF has no text: it may be scanned pages.)');
  });

  if (!path) {
    return (
      <div className="pdf-app pdf-empty">
        <EmptyState waiting={!notes.arrived} app="pdf" label="No PDF open" title={notes.notebooks.some((n) => n.pages.length) ? 'No PDF open' : 'No PDFs yet'}
          line="Bring in a PDF to read and mark it up, fill in and sign a form, or put its pages in order."
          action={{ label: 'Bring in a PDF', run: () => picker.current?.click() }} />
        <Button onClick={() => newItemIn(notes, null, PDF_WORDS.defaultGroup)}>New blank PDF</Button>
        <input ref={picker} type="file" accept="application/pdf,.pdf" multiple hidden aria-label="PDFs to bring in" onChange={(e) => { const f = [...(e.target.files ?? [])]; e.target.value = ''; void bringIn(f); }} />
      </div>
    );
  }

  const choose = (t: Tool) => {
    if (t === 'sign' && !signature) { setSigning(true); return; }
    setTool(tool === t ? 'select' : t);
  };
  const forgetSignature = () => { localStorage.removeItem(SIGNATURE_KEY); setSignature(null); if (tool === 'sign') setTool('select'); };
  const toolButton = (t: Tool, label: string, keys?: string) => (
    <IconButton label={label} {...(keys ? { keys } : {})} icon={icon(ICONS[t])} pressed={tool === t} onClick={() => choose(t)} />
  );

  const views = <Segmented label="Show" value={view} onChange={(v) => { void keepNow(); setView(v); }} choices={[{ value: 'read', label: 'Read' }, { value: 'pages', label: 'Pages' }]} />;
  const marks: BarTool[] = [
    { label: 'Highlight', icon: barSvg(ICONS.highlight), pressed: tool === 'highlight', run: () => choose('highlight') },
    { label: 'Draw', icon: barSvg(ICONS.draw), pressed: tool === 'draw', run: () => choose('draw') },
    { label: 'Text', title: 'Text: write on the page', icon: barSvg(ICONS.text), pressed: tool === 'text', run: () => choose('text') },
    { label: 'Comment', icon: barSvg(ICONS.comment), pressed: tool === 'comment', run: () => choose('comment') },
    { label: signature ? 'Sign' : 'Sign…', icon: barSvg(ICONS.sign), pressed: tool === 'sign', run: () => choose('sign') },
  ];
  const readTools: BarTool[] = [
    { label: 'Contents', icon: barSvg(ICONS.contents), pressed: contentsOpen, run: () => setContentsOpen(!contentsOpen) },
    { label: 'Comments and marks', icon: barSvg(ICONS.marks), pressed: listing, run: () => setListing(!listing) },
  ];
  const paging: BarTool[] = [
    { label: 'Rotate left', icon: barSvg(ICONS.left), run: () => rotate(-90) },
    { label: 'Rotate right', icon: barSvg(ICONS.right), run: () => rotate(90) },
    { label: 'Extract as a new PDF', icon: barSvg(ICONS.extract), run: () => void extract() },
    { label: 'Delete pages', icon: BAR_ICONS.trash, disabled: total <= acting.length, run: remove },
  ];
  const zooms: MenuEntry[] = [
    { label: 'Zoom in', run: () => viewer.current?.increaseScale() }, { label: 'Zoom out', run: () => viewer.current?.decreaseScale() },
    { label: 'Fit the width', run: () => { if (viewer.current) viewer.current.currentScaleValue = 'page-width'; } },
  ];
  const asRows = (tools: readonly BarTool[]): MenuEntry[] => tools.map((t) => ({ label: t.label, disabled: t.disabled ?? false, run: t.run! }));

  return (
    <div className="pdf-app" data-dropping={dropping || undefined}
      onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setDropping(true); } }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropping(false); }}
      onDrop={(e) => { if (e.dataTransfer.files.length) { e.preventDefault(); setDropping(false); void bringIn([...e.dataTransfer.files]); } }}>
      <ToolbarUndoFrom undo={undo} redo={redo} canUndo={editorUndo.undo || back.current.length > 0} canRedo={editorUndo.redo || ahead.current.length > 0} />
      {one && <OneBarTools app="pdf" {...(view === 'pages' ? { add: [{ label: 'Pages from a PDF on this computer…', run: () => insertPicker.current?.click() }, ...others.map((o, i) => ({ ...o, label: `Pages from ${o.label}`, separated: i === 0 }))] } : {})}
        groups={view === 'read' ? [marks, readTools] : [paging]}
        name={[
          { label: 'Print…', keys: 'Ctrl+P', run: () => void print() },
          ...(onAsk ? [...(hasFields ? [{ label: 'Fill in with Mobius', separated: true, run: () => void askFill() }] : []), { label: 'Ask about this PDF', separated: !hasFields, run: () => void ask() }] : []),
          ...(signature ? [{ label: 'Change my signature…', separated: true, run: () => setSigning(true) }, { label: 'Forget my signature', run: forgetSignature }] : []),
        ]}
        tools={view === 'read' ? [{ label: 'Mark up', entries: asRows(marks) }, { label: 'View', entries: [{ label: 'Find in this PDF', keys: 'Ctrl+F', run: () => setFinding(true) }, ...zooms, ...asRows(readTools)] }] : [{ label: 'Pages', entries: asRows(paging) }]} />}
      {!one && <>
      {view === 'read' ? (
        <ToolbarControls label="Mark up">
          {toolButton('select', 'Select', 'Esc')}
          {toolButton('highlight', 'Highlight')}
          {toolButton('draw', 'Draw')}
          {toolButton('text', 'Text')}
          {toolButton('comment', 'Comment')}
          {toolButton('sign', signature ? 'Sign' : 'Sign…')}
          {signature && <Menu label="Signature" entries={[{ label: 'Change my signature…', run: () => setSigning(true) }, { label: 'Forget my signature', run: forgetSignature }]}
            trigger={<button type="button" className="strip-btn bar-tool-btn pdf-more" aria-label="Signature options">⌄</button>} />}
        </ToolbarControls>
      ) : (
        <ToolbarControls label="Pages">
          <IconButton label="Rotate left" icon={icon(ICONS.left)} onClick={() => rotate(-90)} />
          <IconButton label="Rotate right" icon={icon(ICONS.right)} onClick={() => rotate(90)} />
          <IconButton label="Delete pages" icon={icon(ICONS.remove)} onClick={remove} disabled={total <= acting.length} />
          <IconButton label="Extract as a new PDF" icon={icon(ICONS.extract)} onClick={() => void extract()} />
          <Menu label="Put in pages from" entries={[{ label: 'A PDF on this computer…', run: () => insertPicker.current?.click() }, ...(others.length ? [{ label: 'Your PDFs', separated: true, disabled: true, run: () => undefined }, ...others] : [])]}
            trigger={<button type="button" className="strip-btn bar-tool-btn" aria-label="Put in pages from another PDF">{icon(ICONS.insert)}<span>Put in pages</span></button>} />
        </ToolbarControls>
      )}
      <ToolbarControls label="Zoom" place="view">
        {view === 'read' && <>
          <IconButton label="Find" keys="Ctrl+F" icon={icon(ICONS.find)} pressed={finding} onClick={() => setFinding(!finding)} />
          <IconButton label="Zoom out" icon={icon(ICONS.zoomOut)} onClick={() => viewer.current?.decreaseScale()} />
          <span className="pdf-zoom" aria-label="Zoom">{Math.round(scale * 100)}%</span>
          <IconButton label="Zoom in" icon={icon(ICONS.zoomIn)} onClick={() => viewer.current?.increaseScale()} />
          <IconButton label="Fit the width" icon={icon(ICONS.fit)} onClick={() => { if (viewer.current) viewer.current.currentScaleValue = 'page-width'; }} />
          <IconButton label="Contents" icon={icon(ICONS.contents)} pressed={contentsOpen} onClick={() => setContentsOpen(!contentsOpen)} />
          <IconButton label="Comments and marks" icon={icon(ICONS.marks)} pressed={listing} onClick={() => setListing(!listing)} />
        </>}
        <AppMenu label="PDF" entries={[{ label: 'Print…', keys: 'Ctrl+P', run: () => void print() }]} />
        {views}
      </ToolbarControls>
      {onAsk && <ToolbarControls label="Mobius" place="mobius">
        {hasFields && <button type="button" className="strip-btn bar-tool-btn" title="Mobius fills in the form's fields from what it knows; its answers wait, dashed, for you to keep" onClick={() => void askFill()}>Fill in with Mobius</button>}
        <button type="button" className="strip-btn bar-tool-btn" onClick={() => void ask()}>Ask about this PDF</button>
      </ToolbarControls>}
      </>}

      <div className="pdf-status" role="status">
        <span className="pdf-where">{total ? `Page ${page} of ${total}` : ''}</span>
        {one && view === 'read' && <span className="pdf-zooms" role="group" aria-label="Zoom">
          <IconButton label="Zoom out" icon={icon(ICONS.zoomOut)} onClick={() => viewer.current?.decreaseScale()} />
          <Menu label="Zoom" entries={zooms} trigger={<button type="button" className="over-menu" aria-label={`Zoom: ${Math.round(scale * 100)}%`}>{Math.round(scale * 100)}%</button>} />
          <IconButton label="Zoom in" icon={icon(ICONS.zoomIn)} onClick={() => viewer.current?.increaseScale()} />
        </span>}
        {one && <OverViews>{views}</OverViews>}
        {tool === 'sign' && <span className="pdf-hint">Click where the signature goes.</span>}
        {tool === 'highlight' && <span className="pdf-hint">Select words to highlight them, or drag over a picture.</span>}
        {tool === 'text' && <span className="pdf-hint">Click on the page to write there.</span>}
        {tool === 'comment' && <span className="pdf-hint">Click where the comment goes.</span>}
        <span className="spacer" />
        {note && <span className="pdf-note">{note}</span>}
        {one && onAsk && hasFields && view === 'read' && !filling && <Button kind="quiet" title="Mobius fills in the form's fields from what it knows; its answers wait, dashed, for you to keep" onClick={() => void askFill()}>Fill in with Mobius</Button>}
        <span className="pdf-saved">{saving === 'kept' ? 'Kept' : saving === 'keeping' ? 'Keeping…' : 'Changed'}</span>
      </div>
      {problem && <p className="pdf-problem" role="alert">{problem}</p>}
      {filling && view === 'read' && (
        <div className="pdf-fill-bar">
          <ChangeBar who={`Mobius filled in ${filling.names.length} field${filling.names.length === 1 ? '' : 's'}${filling.skipped.length ? `; ${filling.skipped.length} did not fit` : ''}`}
            onKeep={keepFill} onDiscard={discardFill} keepTitle="Keep Mobius's answers in the form" discardTitle="Take Mobius's answers out" />
          {filling.skipped.length > 0 && <ul className="pdf-fill-skipped" aria-label="Answers that did not fit">{filling.skipped.slice(0, 5).map((k) => <li key={k.name}>{k.name}: {k.why}</li>)}</ul>}
        </div>
      )}
      {finding && view === 'read' && (
        <form className="pdf-find" role="search" onSubmit={(e) => { e.preventDefault(); runFind('again'); }}>
          <input autoFocus aria-label="Find in this PDF" placeholder="Find in this PDF" value={query} onChange={(e) => { setQuery(e.target.value); }} onKeyDown={(e) => {
            if (e.key === 'Enter') { e.preventDefault(); runFind(e.shiftKey ? 'previous' : found ? 'again' : null); }
            if (e.key === 'Escape') { e.preventDefault(); setFinding(false); }
          }} onBlur={() => undefined} />
          <span className="pdf-found" aria-live="polite">{query && found ? (found.total ? `${found.current} of ${found.total}` : 'Not found') : ''}</span>
          <IconButton label="Close find" icon={icon(<path d="M5 5l8 8M13 5l-8 8" />)} onClick={() => setFinding(false)} />
        </form>
      )}
      {view === 'read' ? (
        <div className="pdf-stage" data-listing={listing || undefined} data-contents={contentsOpen || undefined}>
          {contentsOpen && (
            <nav className="pdf-contents" aria-label="Contents">
              <h2 className="pdf-contents-head">Contents</h2>
              {contents === null ? null : contents.length === 0 ? <p className="pdf-contents-none">This PDF has no contents list.</p> : (
                <ul>
                  {contents.map((l, i) => (
                    <li key={i}>
                      <button type="button" className="pdf-contents-line" style={{ paddingLeft: `calc(var(--sp-2) + ${l.depth} * 14px)` }} aria-current={i === readingLine ? 'location' : undefined}
                        onClick={() => goToLine(l)} title={l.page ? `${l.title}, page ${l.page}` : l.title}>
                        <span className="pdf-contents-title">{l.title}</span>
                        {l.page !== null && <span className="pdf-contents-page">{l.page}</span>}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </nav>
          )}
          <div ref={container} className="pdf-scroll" style={{ position: 'absolute' }} data-tool={tool} aria-label="PDF pages" onClick={(e) => void placeSignature(e)}>
            <div ref={viewerEl} className="pdfViewer" />
          </div>
          {drafting && <CommentBox at={drafting} onCancel={() => setDrafting(null)} onKeep={(w) => void keepComment(w)} />}
          {listing && <MarksList threads={threads} myName={myName} onName={nameMine} onGo={goToMark}
            onReply={(t, w) => change((d) => replyTo(d, t.mark.id, w, myName), 'Reply added.')}
            onDone={(t) => change((d) => setDone(d, t.mark.id, !t.done, myName), t.done ? 'Open again.' : 'Marked done.')}
            onRemove={(t) => change((d) => removeMark(d, t.mark.id), `${KIND_WORDS[t.mark.kind]} deleted. Undo puts it back.`)} />}
        </div>
      ) : (
        doc && <PageGrid doc={doc} chosen={chosen} onChoose={setChosen} onOpen={(n) => { setView('read'); setTimeout(() => { if (viewer.current) viewer.current.currentPageNumber = n + 1; }, 300); }}
          dragging={dragFrom} onDrag={(from) => setDragFrom(chosen.has(from) ? [...chosen] : [from])} onDrop={dropBefore} />
      )}
      <input ref={insertPicker} type="file" accept="application/pdf,.pdf" hidden aria-label="A PDF to put in" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void insertFile(f); }} />
      {signing && <SignatureDialog onClose={() => setSigning(false)} onDone={(url) => { localStorage.setItem(SIGNATURE_KEY, url); setSignature(url); setSigning(false); setTool('sign'); }} />}
    </div>
  );
}

/** Where a comment is written: a small box at the click, Enter keeps it (Shift+Enter for a new line), Esc drops it. */
function CommentBox({ at, onCancel, onKeep }: { at: { left: number; top: number }; onCancel: () => void; onKeep: (words: string) => void }) {
  const [words, setWords] = useState('');
  return (
    <form className="pdf-comment-box" role="dialog" aria-label="New comment" style={{ left: at.left, top: at.top }} onSubmit={(e) => { e.preventDefault(); if (words.trim()) onKeep(words); }}>
      <textarea autoFocus aria-label="Comment" placeholder="Write a comment" rows={3} value={words} onChange={(e) => setWords(e.target.value)} onKeyDown={(e) => {
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onCancel(); }
        if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); if (words.trim()) onKeep(words); }
      }} />
      <div className="pdf-comment-actions">
        <Button kind="quiet" onClick={onCancel}>Cancel</Button>
        <Button kind="primary" type="submit" disabled={!words.trim()}>Comment</Button>
      </div>
    </form>
  );
}

/** Every comment and mark in the PDF, by page, with replies under each; open ones only, or all. */
function MarksList({ threads, myName, onName, onGo, onReply, onDone, onRemove }: {
  threads: readonly Thread[]; myName: string; onName: (name: string) => void; onGo: (t: Thread) => void;
  onReply: (t: Thread, words: string) => Promise<void>; onDone: (t: Thread) => Promise<void>; onRemove: (t: Thread) => Promise<void>;
}) {
  const [show, setShow] = useState<'open' | 'all'>('all');
  const [replying, setReplying] = useState<string | null>(null);
  const [reply, setReply] = useState('');
  const shown = threads.filter((t) => show === 'all' || !t.done);
  const pages = [...new Set(shown.map((t) => t.mark.page))];
  const open = threads.filter((t) => !t.done).length;
  return (
    <aside className="pdf-marks" aria-label="Comments and marks">
      <header className="pdf-marks-head">
        <h2>Comments</h2>
        <Segmented label="Which" value={show} onChange={setShow} choices={[{ value: 'all', label: `All ${threads.length}` }, { value: 'open', label: `Open ${open}` }]} />
      </header>
      <label className="pdf-marks-name"><span>Your name</span><input value={myName} placeholder="On your comments" onChange={(e) => onName(e.target.value)} /></label>
      {shown.length === 0 && <p className="pdf-marks-empty">{threads.length ? 'Every comment is done.' : 'No comments or marks yet. Choose Comment, then click on a page.'}</p>}
      {pages.map((p) => (
        <section key={p} aria-label={`Page ${p}`}>
          <h3>Page {p}</h3>
          <ul>
            {shown.filter((t) => t.mark.page === p).map((t) => (
              <li key={t.mark.id} className="pdf-mark" data-done={t.done || undefined} aria-label={`${KIND_WORDS[t.mark.kind]}${t.mark.text ? `: ${t.mark.text}` : ''}`}>
                <button type="button" className="pdf-mark-main" onClick={() => onGo(t)}>
                  <span className="pdf-mark-kind" data-kind={t.mark.kind}>{KIND_WORDS[t.mark.kind]}</span>
                  {t.mark.author && <span className="pdf-mark-who">{t.mark.author}</span>}
                  <span className="pdf-mark-when">{whenWords(t.mark.date)}</span>
                  {t.mark.text && <span className="pdf-mark-text">{t.mark.text}</span>}
                </button>
                {t.replies.length > 0 && <ul className="pdf-replies">
                  {t.replies.map((r) => <li key={r.id}><span className="pdf-mark-who">{r.author || 'Reply'}</span> <span className="pdf-mark-when">{whenWords(r.date)}</span><span className="pdf-mark-text">{r.text}</span></li>)}
                </ul>}
                {replying === t.mark.id ? (
                  <form className="pdf-reply" onSubmit={(e) => { e.preventDefault(); if (!reply.trim()) return; void onReply(t, reply).then(() => { setReply(''); setReplying(null); }); }}>
                    <input autoFocus aria-label="Reply" placeholder="Reply" value={reply} onChange={(e) => setReply(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); setReplying(null); } }} />
                    <Button kind="primary" type="submit" disabled={!reply.trim()}>Reply</Button>
                  </form>
                ) : (
                  <div className="pdf-mark-actions">
                    <button type="button" onClick={() => { setReply(''); setReplying(t.mark.id); }}>Reply</button>
                    <button type="button" aria-pressed={t.done} onClick={() => void onDone(t)}>{t.done ? 'Done ✓' : 'Mark done'}</button>
                    <button type="button" onClick={() => void onRemove(t)} aria-label={`Delete ${KIND_WORDS[t.mark.kind].toLowerCase()}`}>Delete</button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </aside>
  );
}

/** Every page small, to choose (click, Ctrl+click, Shift+click), open (double-click) and drag into a new order. */
function PageGrid({ doc, chosen, onChoose, onOpen, dragging, onDrag, onDrop }: {
  doc: PDFDocumentProxy; chosen: ReadonlySet<number>; onChoose: (s: ReadonlySet<number>) => void; onOpen: (n: number) => void;
  dragging: number[] | null; onDrag: (from: number) => void; onDrop: (before: number) => void;
}) {
  const [anchor, setAnchor] = useState<number | null>(null);
  const [over, setOver] = useState<number | null>(null);
  const pages = Array.from({ length: doc.numPages }, (_, i) => i);
  const click = (i: number, e: React.MouseEvent) => {
    if (e.shiftKey && anchor !== null) { const [a, b] = [Math.min(anchor, i), Math.max(anchor, i)]; onChoose(new Set(pages.slice(a, b + 1))); return; }
    if (e.ctrlKey || e.metaKey) { const next = new Set(chosen); if (next.has(i)) next.delete(i); else next.add(i); onChoose(next); setAnchor(i); return; }
    onChoose(new Set([i])); setAnchor(i);
  };
  return (
    <ul className="pdf-grid" aria-label="Pages" aria-multiselectable="true" role="listbox" onKeyDown={(e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') { e.preventDefault(); onChoose(new Set(pages)); } }}>
      {pages.map((i) => (
        <li key={i} role="option" aria-selected={chosen.has(i)} aria-label={`Page ${i + 1}`} tabIndex={0} className="pdf-tile" data-over={over === i || undefined}
          draggable onDragStart={(e) => { e.dataTransfer.effectAllowed = 'move'; onDrag(i); }}
          onDragOver={(e) => { if (dragging) { e.preventDefault(); setOver(i); } }} onDragLeave={() => setOver(null)}
          onDrop={(e) => { e.preventDefault(); setOver(null); const r = e.currentTarget.getBoundingClientRect(); onDrop(e.clientX > r.left + r.width / 2 ? i + 1 : i); }}
          onClick={(e) => click(i, e)} onDoubleClick={() => onOpen(i)} onKeyDown={(e) => { if (e.key === 'Enter') onOpen(i); if (e.key === ' ') { e.preventDefault(); click(i, e as unknown as React.MouseEvent); } }}>
          <Thumb doc={doc} index={i} />
          <span className="pdf-tile-number">{i + 1}</span>
        </li>
      ))}
    </ul>
  );
}

/** One page drawn small, when it scrolls into view. */
function Thumb({ doc, index }: { doc: PDFDocumentProxy; index: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const el = canvas.current;
    if (!el) return undefined;
    let cancelled = false;
    let task: { cancel(): void; promise: Promise<void> } | null = null;
    const io = new IntersectionObserver((entries) => {
      if (!entries.some((e) => e.isIntersecting) || task) return;
      io.disconnect();
      void doc.getPage(index + 1).then((p) => {
        if (cancelled) return;
        const vp = p.getViewport({ scale: 1 });
        const scale = (150 * (window.devicePixelRatio || 1)) / Math.max(vp.width, vp.height);
        const v = p.getViewport({ scale });
        el.width = Math.round(v.width);
        el.height = Math.round(v.height);
        task = p.render({ canvas: el, viewport: v, annotationMode: AnnotationMode.ENABLE });
        task.promise.catch(() => undefined);
      });
    }, { rootMargin: '200px' });
    io.observe(el);
    return () => { cancelled = true; io.disconnect(); task?.cancel(); };
  }, [doc, index]);
  return <canvas ref={canvas} className="pdf-thumb" aria-hidden="true" />;
}

/** Make a signature: drawn with the mouse, pen or finger, or typed in a handwriting face. Kept on this computer only. */
function SignatureDialog({ onClose, onDone }: { onClose: () => void; onDone: (pngDataUrl: string) => void }) {
  const [how, setHow] = useState<'draw' | 'type'>('draw');
  const [name, setName] = useState('');
  const [drawn, setDrawn] = useState(false);
  const pad = useRef<HTMLCanvasElement>(null);
  const last = useRef<{ x: number; y: number } | null>(null);
  useEffect(() => {
    const c = pad.current;
    if (!c) return;
    const ratio = window.devicePixelRatio || 1;
    c.width = 480 * ratio;
    c.height = 160 * ratio;
    const g = c.getContext('2d')!;
    g.scale(ratio, ratio);
    g.lineWidth = 2.2;
    g.lineCap = 'round';
    g.lineJoin = 'round';
    g.strokeStyle = '#1a2b6b';
    setDrawn(false);
  }, [how]);
  const point = (e: React.PointerEvent) => { const r = pad.current!.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  const typed = (): string | null => {
    if (!name.trim()) return null;
    const c = document.createElement('canvas');
    c.width = 960; c.height = 240;
    const g = c.getContext('2d')!;
    g.fillStyle = '#1a2b6b';
    g.font = 'italic 110px "Segoe Script", "Brush Script MT", "Snell Roundhand", cursive';
    g.textBaseline = 'middle';
    const w = Math.min(g.measureText(name).width, 920);
    g.fillText(name, (960 - w) / 2, 120, 920);
    return trim(c);
  };
  const done = () => { const url = how === 'draw' ? (drawn ? trim(pad.current!) : null) : typed(); if (url) onDone(url); };
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }} title="Your signature" description="Kept on this computer only, to sign with a click."
      actions={<><Button onClick={onClose}>Cancel</Button><Button kind="primary" disabled={how === 'draw' ? !drawn : !name.trim()} onClick={done}>Use this signature</Button></>}>
      <div className="pdf-sign">
        <Segmented label="How" value={how} onChange={setHow} choices={[{ value: 'draw', label: 'Draw' }, { value: 'type', label: 'Type' }]} />
        {how === 'draw' ? (
          <>
            <canvas ref={pad} className="pdf-sign-pad" aria-label="Draw your signature" style={{ width: 480, height: 160 }}
              onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); last.current = point(e); }}
              onPointerMove={(e) => {
                if (!last.current) return;
                const g = pad.current!.getContext('2d')!;
                const p = point(e);
                g.beginPath(); g.moveTo(last.current.x, last.current.y); g.lineTo(p.x, p.y); g.stroke();
                last.current = p; setDrawn(true);
              }}
              onPointerUp={() => { last.current = null; }} />
            <Button onClick={() => setHow((h) => { const c = pad.current; c?.getContext('2d')?.clearRect(0, 0, c.width, c.height); setDrawn(false); return h; })} disabled={!drawn}>Clear</Button>
          </>
        ) : (
          <>
            <input className="pdf-sign-name" aria-label="Type your name" placeholder="Your name" value={name} onChange={(e) => setName(e.target.value)} autoFocus />
            <p className="pdf-sign-preview" aria-hidden="true">{name || ' '}</p>
          </>
        )}
      </div>
    </Dialog>
  );
}

/** The drawing cut to what was drawn, with a little room, as a PNG. */
function trim(c: HTMLCanvasElement): string {
  const g = c.getContext('2d')!;
  const { data, width, height } = g.getImageData(0, 0, c.width, c.height);
  let [x0, y0, x1, y1] = [width, height, -1, -1];
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    if (data[(y * width + x) * 4 + 3]! > 8) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  }
  if (x1 < 0) return c.toDataURL('image/png');
  const pad = 6;
  const out = document.createElement('canvas');
  out.width = x1 - x0 + pad * 2;
  out.height = y1 - y0 + pad * 2;
  out.getContext('2d')!.drawImage(c, x0 - pad, y0 - pad, out.width, out.height, 0, 0, out.width, out.height);
  return out.toDataURL('image/png');
}
