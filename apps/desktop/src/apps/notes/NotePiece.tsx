import { useEffect, useRef, useState, type FormEvent } from 'react';
import { isNotesFailure, type NoteContent } from '@mobius/shared';
import { RichText } from '../../mobius/RichText';
import { NOTE_ADDED_EVENT } from '../../common/between/pieces';

/** The page without its front matter, nor its title line (the piece's header names it): what a person reads. */
export function pageBody(content: string): string {
  const m = /^---\r?\n[\s\S]*?\r?\n---\r?\n?/.exec(content);
  return (m ? content.slice(m[0].length) : content).trim().replace(/^# [^\n]*\n*/, '').trim();
}

/** The page with a line jotted at its end, after one blank line. */
export function withLine(content: string, line: string): string {
  const body = content.replace(/\s+$/, '');
  return `${body}${body ? '\n\n' : ''}${line.trim()}\n`;
}

/**
 * A note beside any app (docs/design/pieces.md, round 6): the page as it reads, kept current as it changes anywhere,
 * and a line at its foot to jot something onto its end without leaving the app you are in. Editing the page itself
 * stays in Notes ("Open in Notes"), so the same words are never being changed in two places at once. A document from
 * Docs (round 8) is shown the same way, to read only: a document is written with care, in Docs.
 */
export function NotePiece({ path, onGone, store = 'notes' }: { path: string; /** The page is no longer there: the piece goes. */ onGone?: () => void; store?: 'notes' | 'docs' }) {
  const [page, setPage] = useState<NoteContent | null | 'gone'>(null);
  const [line, setLine] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const gone = useRef(onGone);
  gone.current = onGone;
  const reads = useRef(0);
  const read = async (): Promise<NoteContent | null> => {
    const n = ++reads.current;
    const got = await window.mobius[store]?.read(path).catch(() => null);
    if (n !== reads.current) return null;
    if (!got || isNotesFailure(got)) { setPage('gone'); gone.current?.(); return null; }
    setPage(got);
    return got;
  };
  useEffect(() => {
    void read();
    return window.mobius[store]?.onChanged((c) => { if (c.path === null || c.path === path) void read(); });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- read follows `path` and `store`.
  }, [path, store]);
  const add = async (event: FormEvent) => {
    event.preventDefault();
    const text = line.trim();
    if (!text || saving || !page || page === 'gone') return;
    setSaving(true);
    setProblem(null);
    // Saved against the page as last read; changed meanwhile, it is read again and the line goes on the newer page.
    let base = page;
    for (let tries = 0; tries < 2; tries++) {
      const saved = await window.mobius.notes?.save(path, withLine(base.content, text), base.modified).catch(() => null);
      if (saved && !isNotesFailure(saved)) {
        setLine(''); setSaving(false); void read();
        window.dispatchEvent(new CustomEvent<string>(NOTE_ADDED_EVENT, { detail: path }));
        return;
      }
      if (!saved || !saved.conflict) { setProblem(saved?.message ?? 'It could not be added.'); break; }
      const again = await read();
      if (!again) break;
      base = again;
    }
    setSaving(false);
  };
  if (page === null) return <ul className="notes-loading" aria-hidden="true"><li /><li /></ul>;
  if (page === 'gone') return <p className="note-piece-gone">This page is no longer here.</p>;
  const body = pageBody(page.content);
  return (
    <div className="note-piece">
      <div className="note-piece-text">{body ? <RichText text={body} /> : <p className="note-piece-empty">{store === 'docs' ? 'Nothing in this document yet.' : 'Nothing on this page yet.'}</p>}</div>
      {store === 'notes' && <form className="note-piece-add" onSubmit={(e) => void add(e)}>
        <input type="text" data-bare aria-label="Add to this note" placeholder="Add a line…" value={line} disabled={saving} onChange={(e) => { setLine(e.target.value); setProblem(null); }} />
      </form>}
      {problem && <p className="field-error" role="alert">{problem}</p>}
    </div>
  );
}
