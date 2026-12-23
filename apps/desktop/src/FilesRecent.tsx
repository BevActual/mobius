import { useEffect, useState } from 'react';
import type { FilePeek, FoundEntry } from '@mobius/shared';
import { appName } from './apps';
import { agoLabel } from './desk-view';
import { appOf } from './review-view';
import { FileIcon } from './file-icons';
import { RichText } from './RichText';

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
        const app = appOf(e.path), name = e.name.replace(/\.[^.]+$/, '');
        const about = [app ? appName(app) : null, e.modified ? agoLabel(e.modified, now) : null].filter(Boolean).join(' · ');
        return (
          <button key={e.path} type="button" className="files-recent-card" data-app={app ?? undefined} title={e.path} onClick={() => onOpen(e.path)}>
            <Look path={e.path} />
            <span className="files-recent-name">{name}</span>
            <span className="files-recent-about">{about}</span>
          </button>
        );
      })}
    </section>
  );
}

/** What is inside, small: the picture, the first lines, or the file's icon. */
export function Look({ path }: { path: string }) {
  const [peek, setPeek] = useState<FilePeek | null>(null);
  useEffect(() => {
    let live = true;
    void window.mobius.files?.peek?.(path).then((got) => { if (live) setPeek(got); }).catch(() => undefined);
    return () => { live = false; };
  }, [path]);
  return (
    <span className="files-recent-look" aria-hidden="true">
      {peek?.kind === 'image' ? <img src={peek.src} alt="" draggable={false} />
        : peek?.kind === 'text' && /\.csv$/i.test(path) && peek.text.trim() ? <Cells text={peek.text} />
        : peek?.kind === 'text' && peek.text.trim() ? <span className="files-recent-page">{peek.markdown ? <RichText text={peek.text.slice(0, 700)} /> : peek.text.slice(0, 700)}</span>
        : <FileIcon path={path} type="file" />}
    </span>
  );
}

/** A sheet's first cells. */
function Cells({ text }: { text: string }) {
  const rows = text.trim().split(/\r?\n/).slice(0, 6).map((r) => r.split(',').slice(0, 3));
  const wide = Math.max(...rows.map((r) => r.length));
  return <span className="files-recent-page" data-cells style={{ gridTemplateColumns: `repeat(${wide}, 1fr)` }}>{rows.flatMap((r, i) => Array.from({ length: wide }, (_, n) => <span key={`${i}-${n}`}>{(r[n] ?? '').replace(/^"|"$/g, '')}</span>))}</span>;
}
