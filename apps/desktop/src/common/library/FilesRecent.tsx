import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { FilePeek, FoundEntry } from '@mobius/shared';
import { appName } from '../../apps';
import { agoLabel } from '../time/home-view';
import { ownerOf } from '../../review/review-view';
import { appOf } from '../../things';
import { FileIcon } from './file-icons';
import { RichText } from '../../mobius/RichText';
import { shownName } from './files-view';
import { eventsIn, personIn } from './file-cards';
import { Avatar } from '../../ui';
import { parseCsv } from '../../apps/sheets/sheets-view';
import { isLockedNote } from './note-lock';
import { DeckCover } from '../../apps/slides/Slides';
import { useCover, type CoverKind, type FileCover } from './work-cover';

/**
 * The top of the workspace in Files, on the one-row bar: what was worked on last as cards that show what is inside, so
 * the way back to it is one click. Only in the workspace itself, never in a folder, where the list is the point.
 */
const MOST = 4;

export function FilesRecent({ onOpen, version }: { onOpen: (path: string) => void; /** Changes when the workspace's files do. */ version: unknown }) {
  const [list, setList] = useState<readonly FoundEntry[]>([]);
  useEffect(() => {
    let live = true;
    void window.mobius.files?.recent?.(12).then((got) => {
      if (live && !('error' in got)) setList(got.entries.filter((e) => e.type === 'file' && !e.name.startsWith('.')).slice(0, MOST));
    }).catch(() => undefined);
    return () => { live = false; };
  }, [version]);
  if (list.length < 2) return null;
  const now = new Date();
  return (
    <section className="files-recent" aria-label="Recent work">
      {list.map((e) => {
        const app = ownerOf(e.path), name = shownName(e).replace(/\.[a-z0-9]{1,5}$/i, '');
        const about = [app ? appName(app) : null, e.modified ? agoLabel(e.modified, now) : null].filter(Boolean).join(' · ');
        return (
          <button key={e.path} type="button" className="files-recent-card" data-app={app ?? undefined} title={e.path} onClick={() => onOpen(e.path)}>
            <Look path={e.path} modified={e.modified ?? 0} />
            <span className="files-recent-name">{name}</span>
            <span className="files-recent-about">{about}</span>
          </button>
        );
      })}
    </section>
  );
}

/** The apps' own files that are drawn as pictures (work-cover-draw.ts), by the folder they are in. */
const DRAWN: Record<string, CoverKind> = { designs: 'designs', boards: 'boards', cad: 'cad', scene: 'scene', circuits: 'circuits' };

/** A picture, a PDF and a film, wherever they are. */
const WHOLE: readonly [RegExp, FileCover][] = [[/\.(png|jpe?g|gif|webp|svg|bmp|ora)$/i, 'picture'], [/\.pdf$/i, 'pdf'], [/\.(mp4|webm|mov|m4v)$/i, 'video']];

/** What is inside, small: the work itself drawn, the picture, the first lines, or the file's icon. */
export function Look({ path, modified: changed }: { path: string; /** When it last changed; not known, it is drawn afresh each time it comes on screen. */ modified?: number }) {
  const [now] = useState(() => Date.now());
  // A photo's edits are a file of their own, so its date says nothing of them: it is drawn afresh.
  const modified = path.startsWith('photos/') ? Math.max(now, changed ?? 0) : changed ?? now;
  const at = path.indexOf('/'), top = path.slice(0, Math.max(0, at)), kind = DRAWN[top];
  if (kind && /\.json$/i.test(path)) return <Drawn kind={kind} path={path} inside={path.slice(at + 1)} modified={modified} />;
  const whole = WHOLE.find(([like]) => like.test(path))?.[1];
  if (whole) return <Drawn kind={whole} path={path} inside={path} modified={modified} />;
  return <Peeked path={path} modified={modified} deck={top === 'slides' && /\.md$/i.test(path)} />;
}

function Drawn({ kind, path, inside, modified }: { kind: CoverKind | FileCover; path: string; inside: string; modified: number }) {
  const { ref, url } = useCover(kind, inside, modified);
  return <span ref={ref} className="files-recent-look" data-kind={kind} aria-hidden="true">{url ? <img src={url} alt="" draggable={false} /> : <FileIcon path={path} type="file" />}</span>;
}

/** What was read last, so a card drawn again somewhere else does not start as an empty one. */
const lastPeek = new Map<string, FilePeek>();
/** Read once it is on screen, so a long folder reads only what is looked at. */
function Peeked({ path, modified, deck }: { path: string; modified: number; deck: boolean }) {
  const box = useRef<HTMLSpanElement>(null);
  const [seen, setSeen] = useState(false);
  const [peek, setPeek] = useState<FilePeek | null>(() => lastPeek.get(path) ?? null);
  useEffect(() => {
    if (seen || !box.current) return undefined;
    if (typeof IntersectionObserver === 'undefined') { setSeen(true); return undefined; }
    const watch = new IntersectionObserver((items) => { if (items.some((i) => i.isIntersecting)) setSeen(true); });
    watch.observe(box.current);
    return () => watch.disconnect();
  }, [seen]);
  useEffect(() => {
    if (!seen || deck) return undefined;
    let live = true;
    void window.mobius.files?.peek?.(path).then((got) => {
      lastPeek.delete(path);
      lastPeek.set(path, got);
      if (lastPeek.size > 60) lastPeek.delete(lastPeek.keys().next().value!);
      if (live) setPeek(got);
    }).catch(() => undefined);
    return () => { live = false; };
  }, [path, seen, deck, modified]);
  return <span ref={box} className="files-recent-look" data-kind={deck ? 'deck' : undefined} aria-hidden="true">{deck ? seen && <DeckCover path={path.slice(path.indexOf('/') + 1)} modified={modified} /> : inside(path, peek)}</span>;
}

function inside(path: string, peek: FilePeek | null): ReactNode {
  // Data an app keeps (a song, a room) says nothing as text, and a locked note keeps its words to itself: their icon stands for them.
  if (peek?.kind !== 'text' || !peek.text.trim() || (/\.json$/i.test(path) && appOf(path)) || isLockedNote(peek.text)) return <FileIcon path={path} type="file" />;
  if (/\.csv$/i.test(path)) return <Cells path={path} text={peek.text} />;
  if (/\.ics$/i.test(path)) {
    const events = eventsIn(peek.text, new Date());
    if (events.length === 0) return <FileIcon path={path} type="file" />;
    return <span className="files-recent-page" data-events>{events.map((e, i) => <span key={i}><b>{e.at.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</b>{e.title}</span>)}</span>;
  }
  if (/\.vcf$/i.test(path)) {
    const who = personIn(peek.text);
    if (!who) return <FileIcon path={path} type="file" />;
    return <span className="files-recent-page" data-person><Avatar name={who.name} size="large" /><b>{who.name}</b>{who.lines.map((l) => <span key={l}>{l}</span>)}</span>;
  }
  return <span className="files-recent-page">{peek.markdown ? <RichText text={peek.text.slice(0, 700)} /> : peek.text.slice(0, 700)}</span>;
}

/** A sheet's first cells: what they show, not the formulas behind them. */
function Cells({ path, text }: { path: string; text: string }) {
  const [values, setValues] = useState<string[][] | null>(null);
  const [top, workbook, sheet, ...deeper] = path.split('/');
  const worked = top === 'sheets' && !!workbook && !!sheet && deeper.length === 0 && /(^|,|\n)"?=/.test(text);
  useEffect(() => {
    if (!worked) return undefined;
    let live = true;
    void window.mobius.sheets?.read(workbook!, sheet!.replace(/\.csv$/i, '')).then((got) => { if (live && 'values' in got) setValues(got.values); }).catch(() => undefined);
    return () => { live = false; };
  }, [worked, workbook, sheet]);
  const rows = (values ?? parseCsv(text.trim())).slice(0, 6).map((r) => r.slice(0, 3).map((v) => (v.startsWith('=') ? '' : v)));
  const wide = Math.max(...rows.map((r) => r.length));
  return <span className="files-recent-page" data-cells style={{ gridTemplateColumns: `repeat(${wide}, 1fr)` }}>{rows.flatMap((r, i) => Array.from({ length: wide }, (_, n) => <span key={`${i}-${n}`}>{r[n] ?? ''}</span>))}</span>;
}
