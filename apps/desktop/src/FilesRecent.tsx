import { useEffect, useState } from 'react';
import type { FilePeek, FoundEntry } from '@mobius/shared';
import { appName } from './apps';
import { agoLabel } from './desk-view';
import { appOf } from './review-view';
import { FileIcon } from './file-icons';
import { RichText } from './RichText';
import { shownName } from './files-view';
import { parseCsv } from './sheets-view';
import { useCover, type CoverKind } from './work-cover';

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
        const app = appOf(e.path), name = shownName(e).replace(/\.[a-z0-9]{1,5}$/i, '');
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
const DRAWN: Record<string, CoverKind> = { designs: 'designs', boards: 'boards', cad: 'cad', scene: 'scene' };

/** What is inside, small: the work itself drawn, the picture, the first lines, or the file's icon. */
export function Look({ path, modified = 0 }: { path: string; modified?: number }) {
  const at = path.indexOf('/'), kind = DRAWN[path.slice(0, Math.max(0, at))];
  if (kind && /\.json$/i.test(path)) return <Drawn kind={kind} path={path} inside={path.slice(at + 1)} modified={modified} />;
  return <Peeked path={path} />;
}

function Drawn({ kind, path, inside, modified }: { kind: CoverKind; path: string; inside: string; modified: number }) {
  const { ref, url } = useCover(kind, inside, modified);
  return <span ref={ref} className="files-recent-look" data-kind={kind} aria-hidden="true">{url ? <img src={url} alt="" draggable={false} /> : <FileIcon path={path} type="file" />}</span>;
}

function Peeked({ path }: { path: string }) {
  const [peek, setPeek] = useState<FilePeek | null>(null);
  useEffect(() => {
    let live = true;
    void window.mobius.files?.peek?.(path).then((got) => { if (live) setPeek(got); }).catch(() => undefined);
    return () => { live = false; };
  }, [path]);
  return (
    <span className="files-recent-look" aria-hidden="true">
      {peek?.kind === 'image' ? <img src={peek.src} alt="" draggable={false} />
        : peek?.kind === 'text' && /\.csv$/i.test(path) && peek.text.trim() ? <Cells path={path} text={peek.text} />
        // Data an app keeps (a song, a room) says nothing as text: its app's icon does.
        : /\.json$/i.test(path) && appOf(path) ? <FileIcon path={path} type="file" />
        : peek?.kind === 'text' && peek.text.trim() ? <span className="files-recent-page">{peek.markdown ? <RichText text={peek.text.slice(0, 700)} /> : peek.text.slice(0, 700)}</span>
        : <FileIcon path={path} type="file" />}
    </span>
  );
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
