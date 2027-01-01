import { useEffect, useState } from 'react';
import type { Notebook } from '@mobius/shared';
import { Dialog } from '../../ui';
import { fileAddress, isFilmFile, isPageFile } from '../../common/library/note-files';

/** A picture or file a note shows or links to, kept beside it. */
export interface NoteAttachment { page: string; title: string; ref: string; name: string; image: boolean }

const IMAGE = /\.(png|jpe?g|gif|webp|avif|bmp|svg)$/i;
/** The files a note's Markdown puts in it (`![](Plan files/a.png)`, `[report.pdf](Plan files/report.pdf)`), in order,
 *  each once; links to the web, other notes (`.md`) and anchors are not files. */
export function attachmentsIn(markdown: string, page: string, title: string): NoteAttachment[] {
  const out: NoteAttachment[] = [];
  const seen = new Set<string>();
  for (const m of markdown.matchAll(/(!?)\[([^\]]*)\]\(<?([^)>]+?)>?(?:\s+"[^"]*")?\)/g)) {
    const ref = m[3]!.trim();
    if (!isPageFile(ref) || /\.md$/i.test(ref.split('#')[0]!) || seen.has(ref)) continue;
    seen.add(ref);
    let file = ref.split('/').pop() ?? ref;
    try { file = decodeURIComponent(file); } catch { /* as written */ }
    out.push({ page, title, ref, name: m[2]!.trim() || file, image: m[1] === '!' || IMAGE.test(ref) });
  }
  return out;
}

/** Every note's pictures and files in one place, as Apple Notes' View Attachments: pictures as a grid, other files as
 *  rows; choosing one opens its note. Notes are read a few at a time, and the list fills in as they arrive. */
export function NoteAttachments({ open, notebooks, onClose, onOpen }: { open: boolean; notebooks: readonly Notebook[]; onClose: () => void; onOpen: (path: string, title: string) => void }) {
  const [found, setFound] = useState<NoteAttachment[] | null>(null);
  useEffect(() => {
    if (!open) return undefined;
    let live = true;
    setFound(null);
    const read = window.mobius.notes?.read;
    const pages = notebooks.flatMap((nb) => nb.pages).slice(0, 2000);
    void (async () => {
      const all: NoteAttachment[] = [];
      for (let i = 0; i < pages.length && live; i += 8) {
        const got = await Promise.all(pages.slice(i, i + 8).map(async (p) => {
          const r = read ? await read(p.path).catch(() => null) : null;
          return r && 'content' in r ? attachmentsIn(r.content, p.path, p.title) : [];
        }));
        all.push(...got.flat());
      }
      if (live) setFound(all);
    })();
    return () => { live = false; };
  }, [open, notebooks]);
  const pictures = found?.filter((a) => a.image && !isFilmFile(a.ref)) ?? [];
  const files = found?.filter((a) => !a.image || isFilmFile(a.ref)) ?? [];
  const go = (a: NoteAttachment) => { onClose(); onOpen(a.page, a.title); };
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose(); }} title="Attachments" wide className="note-attachments"
      description={found === null ? 'Looking through your notes…' : found.length === 0 ? 'No note has a picture or file yet.' : `${pictures.length === 1 ? '1 picture' : `${pictures.length} pictures`} and ${files.length === 1 ? '1 file' : `${files.length} files`} in your notes.`}>
      {pictures.length > 0 && (
        <ul className="note-attachments-grid" aria-label="Pictures">
          {pictures.map((a) => <li key={`${a.page}\n${a.ref}`}><AttachmentPicture a={a} onOpen={() => go(a)} /></li>)}
        </ul>
      )}
      {files.length > 0 && (
        <ul className="note-attachments-files" aria-label="Files">
          {files.map((a) => (
            <li key={`${a.page}\n${a.ref}`}>
              <button type="button" className="note-attachments-file" title={`Open ${a.title}`} onClick={() => go(a)}>
                <span className="note-attachments-name">{a.name}</span>
                <span className="note-attachments-from">{a.title}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </Dialog>
  );
}

function AttachmentPicture({ a, onOpen }: { a: NoteAttachment; onOpen: () => void }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => { let live = true; void fileAddress(a.page, a.ref).then((s) => { if (live) setSrc(s); }); return () => { live = false; }; }, [a.page, a.ref]);
  return (
    <button type="button" className="note-attachments-pic" aria-label={`${a.name}, in ${a.title}`} title={`Open ${a.title}`} onClick={onOpen}>
      {src ? <img src={src} alt="" draggable={false} /> : <span className="note-attachments-missing" aria-hidden="true" />}
      <span className="note-attachments-from">{a.title}</span>
    </button>
  );
}
