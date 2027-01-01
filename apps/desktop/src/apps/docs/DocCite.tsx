import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { isNotesFailure, type NotesFailure, type Paper, type PaperFound, type PaperPerson } from '@mobius/shared';
import type { Editor } from '@tiptap/react';
import { AnchoredPopover, Button, Confirm, Dialog, PointMenu, PopoverTitle, Select, TextField } from '../../ui';
import { citeHere, citeParts, citeSource, keepStyle, namesOnePaper, paperLine, paperLink, papersMatching, paperTitle, placeShown, placeWritten, styleToStart, yearOf, type CiteBook, type CitePart } from './doc-cite';
import { readFile } from '../../common/library/note-files';
import { openPdf } from '../../common/pages/save-pdf';
import { CitePassage } from './CitePassage';
import { CITE_HOLE, citedSentence, pagesCited } from './doc-passage';
import { useWhenPaused } from '../../common/basics/use-when-paused';
import { openWebLink } from '../../common/between/web-link';
import './doc-cite.css';

/**
 * Citing papers in Docs (doc-cite.ts): the card at the cursor that finds one, the small card on a citation, and the
 * reference list's style menu. Nothing of it is on screen until it is asked for.
 */

type Row = { key: string; title: string; line: string; from?: string; run: () => void };
const NOTHING = { pages: [], pdfs: [] };
const said = (message: string) => `${message.charAt(0).toUpperCase()}${message.slice(1)}${/[.!?]$/.test(message) ? '' : '.'}`;

/** Opens a paper: its own PDF in PDFs, or its page in the Browser. */
function openPaper(p: Paper, page?: number): void {
  const file = p.custom?.file;
  const link = paperLink(p);
  if (file?.startsWith('pdf/')) openPdf({ path: file.slice(4), title: file.split('/').pop()!.replace(/\.pdf$/i, ''), ...(page ? { page } : {}) });
  else if (link) openWebLink(link);
}
const canOpen = (p: Paper): boolean => Boolean(p.custom?.file?.startsWith('pdf/') || paperLink(p));

function FindPaper({ where, onPick, onWrite, onClose }: { where: () => DOMRect; onPick: (paper: Paper) => void; /** Its details typed by hand, starting from these words. */ onWrite: (typed: string) => void; onClose: () => void }) {
  const [typed, setTyped] = useState('');
  const [mine, setMine] = useState<Paper[]>([]);
  const [near, setNear] = useState<{ pages: { id: string; title: string; url: string }[]; pdfs: string[] }>(NOTHING);
  /** Papers it could be, from the web, for the words they were asked with. */
  const [could, setCould] = useState<{ papers: Paper[]; file?: string } | null>(null);
  const [working, setWorking] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [at, setAt] = useState(0);
  const field = useRef<HTMLInputElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const live = useRef(true);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  const api = window.mobius.papers!;
  const load = useCallback(() => api.list().then((all) => { if (!live.current) return; if (isNotesFailure(all)) setNote(said(all.message)); else setMine(all); }).catch(() => undefined), [api]);
  useEffect(() => { void load(); }, [load]);
  const paused = useWhenPaused(typed.trim(), '');
  useEffect(() => {
    if (namesOnePaper(paused)) { setNear(NOTHING); return; }
    let now = true;
    void api.near(paused).then((got) => { if (now) setNear(got); }).catch(() => undefined);
    return () => { now = false; };
  }, [api, paused]);
  const change = (next: string) => { setTyped(next); setCould(null); setNote(null); setAt(0); };

  const keep = async (paper: Paper) => {
    const got = await api.add(paper);
    if (!live.current) return;
    if (isNotesFailure(got)) { setNote(said(got.message)); return; }
    onPick(got);
  };
  /** Asks for a paper and cites it; where it could be one of several, they are listed to choose from. */
  const get = async (what: string, ask: () => Promise<PaperFound | NotesFailure>, file?: string) => {
    if (working) return;
    setWorking(what);
    setNote(null);
    try {
      const got = await ask();
      if (!live.current) return;
      if (isNotesFailure(got)) setNote(said(got.message));
      else if ('paper' in got) await keep(got.paper);
      else if (got.choices.length) { setCould({ papers: got.choices, ...(file ? { file } : {}) }); setAt(0); }
      else setNote('No paper was found by those words.');
    } catch {
      if (live.current) setNote('That paper could not be read.');
    } finally {
      if (live.current) setWorking(null);
    }
  };
  const lookUp = (text: string) => void get('Looking on the web…', () => api.lookUp(text));
  // One chosen from Crossref's list is asked for by its DOI: its own record says more than the list does.
  const choose = (paper: Paper) => void get('Adding it…', async () => {
    if (!paper.DOI) return { paper };
    const full = await api.lookUp(paper.DOI).catch(() => null);
    return { paper: full && 'paper' in full ? { ...full.paper, ...(paper.custom ? { custom: paper.custom } : {}) } : paper };
  });
  const addFile = async (file: File) => {
    if (/\.pdf$/i.test(file.name)) {
      const kept = await window.mobius.pdf?.addBytes('Papers', file.name, await readFile(file));
      if (!kept || isNotesFailure(kept)) { setNote(kept ? said(kept.message) : 'That PDF could not be added.'); return; }
      const path = `pdf/${kept.path}`;
      await get('Reading the PDF…', () => api.fromPdf(path), path);
      return;
    }
    const got = await api.import(await file.text());
    if (isNotesFailure(got)) { setNote(said(got.message)); return; }
    await load();
    change('');
    setNote(`${got.added === 1 ? '1 paper was added' : `${got.added} papers were added`}${got.had ? `, and ${got.had} ${got.had === 1 ? 'was' : 'were'} here already` : ''}.`);
  };

  const one = namesOnePaper(typed);
  const found = useMemo(() => (one ? [] : papersMatching(mine, typed).slice(0, typed.trim() ? 6 : 4)), [mine, typed, one]);
  const row = (p: Paper, run: () => void, i: number): Row => ({ key: `${p.id ?? p.DOI ?? ''}:${i}`, title: paperTitle(p), line: paperLine(p), run });
  const groups: { name: string; rows: Row[] }[] = could
    ? [{ name: 'Which one is it?', rows: could.papers.map((p, i) => row(p, () => choose(p), i)) }]
    : [
      { name: 'Your papers', rows: found.map((p, i) => row(p, () => onPick(p), i)) },
      { name: 'Open pages and PDFs', rows: one ? [] : [
        ...near.pages.map((t) => ({ key: `tab:${t.id}`, title: t.title, line: hostOf(t.url), from: 'Browser', run: () => void get('Reading the page…', () => api.fromTab(t.id)) })),
        ...near.pdfs.map((path) => ({ key: path, title: path.split('/').pop()!, line: folderOf(path), from: path.startsWith('pdf/') ? 'PDF' : 'Files', run: () => void get('Reading the PDF…', () => api.fromPdf(path), path) })),
      ] },
    ].filter((g) => g.rows.length);
  const last: Row[] = [
    ...(typed.trim() && !could ? [{ key: 'web', title: one ? 'Get this paper' : `Look up “${typed.trim()}” on the web`, line: '', run: () => lookUp(typed.trim()) }] : []),
    { key: 'file', title: 'Add from a file…', line: '', run: () => picker.current?.click() },
    { key: 'write', title: 'Type its details…', line: '', run: () => onWrite(one ? '' : typed.trim()) },
  ];
  const rows = [...groups.flatMap((g) => g.rows), ...last];
  const chosen = Math.min(at, rows.length - 1);
  useEffect(() => { document.getElementById(`doc-find-${chosen}`)?.scrollIntoView({ block: 'nearest' }); }, [chosen]);
  let n = -1;
  const drawn = (r: Row) => {
    n += 1;
    const i = n;
    return (
      <div key={r.key} id={`doc-find-${i}`} role="option" aria-selected={i === chosen} className="doc-find-row" data-plain={r.line ? undefined : true}
        onPointerMove={() => setAt(i)} onMouseDown={(e) => e.preventDefault()} onClick={() => { if (!working) r.run(); }}>
        <span className="doc-find-title">{r.title}</span>
        {r.from && <span className="doc-find-from">{r.from}</span>}
        {r.line && <span className="doc-find-line">{r.line}</span>}
      </div>
    );
  };
  return (
    <AnchoredPopover label="Cite a paper" where={where} onClose={onClose} className="doc-find-paper" initialFocus={field}>
      <input ref={field} className="doc-find-field" aria-label="Find a paper" placeholder="Title, author, DOI or link" value={typed} spellCheck={false}
        role="combobox" aria-expanded="true" aria-controls="doc-find-rows" aria-activedescendant={`doc-find-${chosen}`}
        onChange={(e) => change(e.target.value)}
        onPaste={(e) => {
          const text = e.clipboardData.getData('text/plain').trim();
          // A DOI or a link pasted into the empty field is asked for at once.
          if (!typed && namesOnePaper(text)) { e.preventDefault(); change(text); lookUp(text); }
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); setAt((chosen + (e.key === 'ArrowDown' ? 1 : rows.length - 1)) % rows.length); }
          else if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); if (!working) rows[chosen]?.run(); }
        }} />
      <div id="doc-find-rows" className="doc-find-rows" role="listbox" aria-label="Papers" aria-busy={working ? true : undefined}>
        {groups.map((g) => (
          <div key={g.name} role="group" aria-label={g.name}><PopoverTitle>{g.name}</PopoverTitle>{g.rows.map(drawn)}</div>
        ))}
        <div className="doc-find-last" role="group" aria-label="Another paper">{last.map(drawn)}</div>
      </div>
      {(working || note) && <p className="doc-find-note" role="status">{working ?? note}</p>}
      <input ref={picker} type="file" accept=".pdf,.bib,.bibtex,.ris,.json" hidden aria-label="A PDF, or papers from another program" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void addFile(f).catch(() => setNote('That file could not be read.')); }} />
    </AnchoredPopover>
  );
}

function hostOf(url: string): string { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return url; } }
const folderOf = (path: string): string => path.split('/').slice(path.startsWith('pdf/') ? 1 : 0, -1).join(' › ');

/** One paper of a citation, on its card: what it is, the page cited, and what can be done. */
function CitedPaper({ part, paper, claim, viewing, onPart, onEdit, onRemove }: { part: CitePart; paper: Paper | undefined; /** The sentence it is cited for. */ claim: string; viewing: boolean; onPart: (part: CitePart) => void; onEdit: () => void; onRemove: () => void }) {
  const [place, setPlace] = useState(placeShown(part.rest));
  const [page, setPage] = useState<number>();
  const put = () => { const rest = placeWritten(place); if (rest !== part.rest) onPart({ ...part, rest }); };
  return (
    <section className="doc-cited" aria-label={paper ? paperTitle(paper) : part.key}>
      <h3>{paper ? paperTitle(paper) : 'This paper is not in your library'}</h3>
      <p>{paper ? paperLine(paper) : `It is cited here as “${part.key}”. Add it to your papers, or take it out.`}</p>
      {paper && <CitePassage paper={paper} claim={claim} pages={pagesCited(part.rest, paper.page as string | undefined)} onPage={setPage} />}
      {!viewing && (
        <div className="doc-cited-place">
          <label>Page <input value={place} placeholder="None" onChange={(e) => setPlace(e.target.value)} onBlur={put} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); put(); } }} /></label>
          <label title="For a sentence that already names the author"><input type="checkbox" checked={part.yearOnly} onChange={(e) => onPart({ ...part, rest: placeWritten(place), yearOnly: e.target.checked })} /> Only the year</label>
        </div>
      )}
      <div className="doc-cited-acts">
        {paper && canOpen(paper) && <button type="button" onClick={() => openPaper(paper, page)}>Open paper</button>}
        {!viewing && <button type="button" onClick={onEdit}>{paper ? 'Edit details…' : 'Add it…'}</button>}
        {!viewing && <button type="button" className="doc-cited-remove" onClick={onRemove}>Remove</button>}
      </div>
    </section>
  );
}

const KINDS = [
  { value: 'article-journal', label: 'Journal article' }, { value: 'article', label: 'Preprint' }, { value: 'paper-conference', label: 'Conference paper' }, { value: 'book', label: 'Book' },
  { value: 'chapter', label: 'Book chapter' }, { value: 'thesis', label: 'Thesis' }, { value: 'report', label: 'Report' }, { value: 'webpage', label: 'Web page' }, { value: 'document', label: 'Something else' },
];
/** Authors as one line each, "Whittingham, M. Stanley"; a group as its name. */
const peopleTyped = (people: readonly PaperPerson[] = []): string => people.map((a) => a.literal ?? [a.family, a.given].filter(Boolean).join(', ')).join('\n');
export function peopleRead(typed: string): PaperPerson[] {
  return typed.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => {
    const comma = l.indexOf(',');
    if (comma < 0) return { literal: l };
    const given = l.slice(comma + 1).trim();
    return { family: l.slice(0, comma).trim(), ...(given ? { given } : {}) };
  });
}

function PaperDetails({ paper, isNew, onSave, onRemove, onClose }: { paper: Paper; isNew: boolean; onSave: (paper: Paper) => Promise<string | null>; onRemove?: () => void; onClose: () => void }) {
  const text = (k: string) => (typeof paper[k] === 'string' ? (paper[k] as string) : '');
  const [now, setNow] = useState<Record<string, string>>(() => ({
    title: text('title'), people: peopleTyped(paper.author), year: yearOf(paper), 'container-title': text('container-title'), publisher: text('publisher'),
    volume: text('volume'), issue: text('issue'), page: text('page'), DOI: text('DOI'), URL: text('URL'),
  }));
  const [kind, setKind] = useState(paper.type ?? 'article-journal');
  const [problem, setProblem] = useState<string | null>(null);
  const [removing, setRemoving] = useState(false);
  const field = (k: string, label: string, more: { placeholder?: string; autoFocus?: boolean } = {}) => <TextField label={label} value={now[k] ?? ''} onChange={(v) => setNow((w) => ({ ...w, [k]: v }))} {...more} />;
  const save = async () => {
    const { people, year, ...texts } = now;
    const next: Paper = { ...paper, type: kind };
    for (const [k, v] of Object.entries(texts)) { if (v.trim()) next[k] = v.trim(); else delete next[k]; }
    const authors = peopleRead(people ?? '');
    if (authors.length) next.author = authors; else delete next.author;
    const y = Number((year ?? '').trim());
    // The month and day stay with a year that did not change.
    if (!(year ?? '').trim()) delete next.issued;
    else if (!Number.isInteger(y)) { setProblem('The year is a number, such as 2004.'); return; }
    else if (String(y) !== yearOf(paper)) next.issued = { 'date-parts': [[y]] };
    setProblem(await onSave(next));
  };
  const kinds = KINDS.some((k) => k.value === kind) ? KINDS : [...KINDS, { value: kind, label: kind.replace(/[-_]/g, ' ').replace(/^./, (c) => c.toUpperCase()) }];
  if (removing) return <Confirm open title={`Remove “${paperTitle(paper)}” from your papers?`} description="Documents that cite it will say it is missing." action="Remove paper" onConfirm={() => onRemove?.()} onCancel={() => setRemoving(false)} permanent />;
  return (
    <Dialog open wide onOpenChange={(o) => { if (!o) onClose(); }} title={isNew ? 'Add a paper' : 'Paper details'} description={isNew ? 'Kept in your papers, to cite in any document.' : 'Changed here, it changes in every document that cites it.'}
      actions={<>{onRemove && <Button className="doc-paper-gone" onClick={() => setRemoving(true)}>Remove from your papers…</Button>}<Button onClick={onClose}>Cancel</Button><Button kind="primary" disabled={!now.title?.trim() && !now.URL?.trim()} onClick={() => void save()}>{isNew ? 'Add and cite' : 'Save'}</Button></>}>
      <form className="doc-paper-form" onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <div className="doc-paper-whole">{field('title', 'Title', { autoFocus: true })}</div>
        <label className="ui-field doc-paper-people"><span className="ui-field-label">Authors, one on each line</span>
          <textarea className="ui-field-input" rows={3} value={now.people} placeholder={'Whittingham, M. Stanley'} onChange={(e) => setNow((w) => ({ ...w, people: e.target.value }))} /></label>
        <Select label="Kind" value={kind} choices={kinds} onChange={setKind} />
        {field('year', 'Year')}
        <div className="doc-paper-whole">{field('container-title', kind === 'chapter' ? 'Book' : kind === 'webpage' ? 'Website' : 'Journal')}</div>
        {field('volume', 'Volume')}{field('issue', 'Issue')}{field('page', 'Pages', { placeholder: '4271-4301' })}{field('publisher', 'Publisher')}
        {field('DOI', 'DOI', { placeholder: '10.1021/cr020731c' })}{field('URL', 'Link')}
        <button type="submit" hidden aria-hidden="true" tabIndex={-1} />
      </form>
      {problem && <p className="doc-paper-problem" role="alert">{problem}</p>}
    </Dialog>
  );
}

/** Everything about papers that opens over a document. */
export function DocCiting({ editor, book, viewing }: { editor: Editor; book: CiteBook; viewing: boolean }) {
  const [finding, setFinding] = useState<{ typed: boolean } | null>(null);
  const [cite, setCite] = useState<number | null>(null);
  const [styling, setStyling] = useState<{ pos: number; x: number; y: number } | null>(null);
  const [details, setDetails] = useState<{ paper: Paper; isNew: boolean; key?: string } | null>(null);
  const [papers, setPapers] = useState<Paper[]>([]);
  const now = useRef(viewing);
  now.current = viewing;
  useEffect(() => {
    book.onFind = (typed) => { if (now.current) return false; setCite(null); setFinding({ typed }); return true; };
    book.onStyle = (pos, at) => setStyling({ pos, x: at.left, y: at.bottom + 4 });
    book.onCite = (pos) => {
      setCite(pos);
      void window.mobius.papers?.list().then((all) => { if (!isNotesFailure(all)) setPapers(all); }).catch(() => undefined);
    };
    return () => { book.onFind = () => false; book.onCite = book.onStyle = () => undefined; };
  }, [book]);
  const cursor = useCallback(() => {
    const c = editor.view.coordsAtPos(editor.state.selection.to);
    return DOMRect.fromRect({ x: c.left, y: c.top, width: 0, height: c.bottom - c.top });
  }, [editor]);

  const node = cite === null ? null : editor.state.doc.nodeAt(cite);
  const cited = node?.type.name === 'citation' ? node : null;
  const parts = cited ? citeParts(String(cited.attrs.source)) : [];
  const setParts = (next: CitePart[]) => {
    if (cite === null || !cited) return;
    const { tr } = editor.state;
    editor.view.dispatch(next.length ? tr.setNodeMarkup(cite, undefined, { source: citeSource(next) }) : tr.delete(cite, cite + cited.nodeSize));
    if (!next.length) { setCite(null); editor.commands.focus(); } else setCite(cite);
    setDrawn((d) => d + 1);
  };
  /** The sentence the citation at a place stands in. */
  const claimAt = (pos: number) => {
    const at = editor.state.doc.resolve(pos), words = (a: number, b: number) => at.parent.textBetween(a, b, ' ', CITE_HOLE);
    return citedSentence(words(0, at.parent.content.size), words(0, at.parentOffset).length);
  };
  const [, setDrawn] = useState(0);
  const citeKey = (key: string, typed: boolean) => {
    if (typed) {
      // The `[` that opened the card goes: the citation has its own.
      const { from } = editor.state.selection;
      if (editor.state.doc.textBetween(Math.max(0, from - 1), from) === '[') editor.view.dispatch(editor.state.tr.delete(from - 1, from));
    }
    const tr = citeHere(editor.state, key, styleToStart());
    if (tr) editor.view.dispatch(tr);
    editor.commands.focus(undefined, { scrollIntoView: false });
  };
  const leave = () => {
    // Opened by typing `[@` and left: what was typed stays, letter for letter.
    if (finding?.typed) editor.chain().focus().insertContent('@').run(); else editor.commands.focus();
    setFinding(null);
  };
  const typedNow = useRef(false);

  return (<>
    {finding && <FindPaper where={cursor} onClose={leave} onPick={(p) => { setFinding(null); if (p.id) citeKey(p.id, finding.typed); }}
      onWrite={(title) => { typedNow.current = finding.typed; setFinding(null); setDetails({ paper: { type: 'article-journal', ...(title ? { title } : {}) }, isNew: true }); }} />}
    {cited && cite !== null && (
      <AnchoredPopover label="Citation" className="doc-cite-card" onClose={() => { setCite(null); editor.commands.focus(undefined, { scrollIntoView: false }); }}
        where={() => { const el = editor.view.nodeDOM(cite); return el instanceof HTMLElement ? (el.getClientRects()[0] ?? el.getBoundingClientRect()) : cursor(); }}>
        {parts.map((part, i) => {
          const paper = papers.find((p) => p.id === part.key);
          return <CitedPaper key={part.key} part={part} paper={paper} claim={claimAt(cite)} viewing={viewing} onPart={(p) => setParts(parts.map((q, j) => (j === i ? p : q)))}
            onRemove={() => setParts(parts.filter((_, j) => j !== i))}
            onEdit={() => { setCite(null); if (paper) setDetails({ paper, isNew: false }); else setDetails({ paper: { type: 'article-journal' }, isNew: true, key: part.key }); }} />;
        })}
      </AnchoredPopover>
    )}
    {styling && createPortal(<PointMenu x={styling.x} y={styling.y} label="Reference style" onClose={() => setStyling(null)}
      entries={book.styles.map((s) => ({ label: s.name, checked: String(editor.state.doc.nodeAt(styling.pos)?.attrs.style) === s.id, run: () => {
        if (editor.state.doc.nodeAt(styling.pos)?.type.name !== 'references') return;
        keepStyle(s.id);
        editor.view.dispatch(editor.state.tr.setNodeMarkup(styling.pos, undefined, { style: s.id }));
      } }))} />, document.body)}
    {details && <PaperDetails paper={details.paper} isNew={details.isNew} onClose={() => { setDetails(null); editor.commands.focus(); }}
      {...(details.isNew ? {} : { onRemove: () => { const id = details.paper.id; setDetails(null); if (id) void window.mobius.papers!.remove(id); } })}
      onSave={async (paper) => {
        const api = window.mobius.papers!;
        const got = details.isNew ? await api.add(paper) : await api.edit(details.paper.id!, paper);
        if (isNotesFailure(got)) return said(got.message);
        setDetails(null);
        // One missing here is now in the library under a key of its own: the document cites it by that.
        if (details.key && got.id) renameKey(editor, details.key, got.id);
        else if (details.isNew && got.id) citeKey(got.id, typedNow.current);
        typedNow.current = false;
        return null;
      }} />}
  </>);
}

/** Every citation of one key now cites another. */
function renameKey(editor: Editor, from: string, to: string): void {
  const { tr } = editor.state;
  editor.state.doc.descendants((n, pos) => {
    if (n.type.name !== 'citation') return;
    const parts = citeParts(String(n.attrs.source));
    if (parts.some((p) => p.key === from)) tr.setNodeMarkup(pos, undefined, { source: citeSource(parts.map((p) => (p.key === from ? { ...p, key: to } : p))) });
  });
  if (tr.docChanged) editor.view.dispatch(tr);
}

