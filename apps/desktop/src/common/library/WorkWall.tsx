import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { APP_ICONS } from '../basics/Rail';
import { Starts, type Start } from './StartChoices';
import { relativeTime } from '../time/relative-time';
import { useOwnWork } from './own-work';
import type { NotesState } from './useNotes';
import { useCover, type CoverKind } from './work-cover';
import { goesBack, opensFrom, useOpens } from './use-opens';
import './work-wall.css';

/** How many files the wall shows before the list on the left has to do. */
const MOST = 11;

/** A file as a small picture beside its name in a list. */
export function RowCover({ kind, app, path, modified, way }: { kind: CoverKind; app: string; path: string; modified: number; way?: string | undefined }) {
  return <Cover className="row-cover" kind={kind} app={app} path={path} modified={modified} way={way} />;
}

/** A file's picture; the app's own sign stands there until it is drawn, and when the file is empty. */
function Cover({ className, kind, app, path, modified, way }: { className: string; kind: CoverKind; app: string; path: string; modified: number; way?: string | undefined }) {
  const { ref, url } = useCover(kind, path, modified, way);
  return (
    <span ref={ref} className={className} data-kind={kind} data-drawn={url ? true : undefined} aria-hidden="true">
      {url ? <img src={url} alt="" draggable={false} /> : <svg viewBox="0 0 20 20">{APP_ICONS[app]}</svg>}
    </span>
  );
}

/** Any work there is to show on the wall. */
export const hasWork = (notes: NotesState) => notes.notebooks.some((n) => n.pages.length > 0);

/**
 * The wall over an open file (All Designs in the name's menu), until a file is chosen: another one, or the same one
 * again on the wall or in the list at the left.
 */
export function useWall(path: string | undefined): { open: boolean; show: () => void; hide: () => void } {
  const [over, setOver] = useState<string | null>(null);
  const open = over !== null && over === path;
  const show = useCallback(() => { goesBack(); setOver(path ?? null); }, [path]);
  const hide = useCallback(() => setOver(null), []);
  useEffect(() => {
    if (!open) return undefined;
    // The list opens a file that is not open already, so the open one chosen there again is caught here.
    const chosen = (e: MouseEvent) => { if ((e.target as Element).closest('.side .list-row[aria-current="page"]')) hide(); };
    document.addEventListener('click', chosen);
    return () => document.removeEventListener('click', chosen);
  }, [open, hide]);
  return { open, show, hide };
}

/**
 * An app with nothing open: the files there are as pictures, newest first, with a new one before them, and what a new
 * one can start from below. Every app that makes something to look at shows its work this way.
 */
export function WorkWall({ notes, app, item, items, onNew, onOpen, starts = [], cover }: {
  notes: NotesState;
  app: string;
  /** What one file is called: "design", and more of them: "designs". */
  item: string;
  items: string;
  onNew: () => void;
  onOpen: (file: { path: string; title: string }) => void;
  starts?: readonly Start[];
  /** The kind of picture work-cover-draw.ts makes, or the app's own way of drawing one. */
  cover: CoverKind | ((file: { path: string; modified: number; way?: string }) => ReactNode);
}) {
  const now = Date.now();
  const wall = useRef<HTMLDivElement>(null);
  useOpens(() => wall.current?.querySelector<HTMLElement>('.wall-tile[aria-current] > .wall-cover') ?? null);
  // In a space, its own; every one there is when all were asked for over an open one, and in the app's list.
  const space = useOwnWork(), own = notes.page ? null : space;
  const title = own ? `${items[0]!.toUpperCase()}${items.slice(1)} in ${own.name}` : `Your ${items}`;
  const files = notes.notebooks.flatMap((n) => n.pages).filter((f) => !own || own.holds(notes.kind, f.path)).sort((a, b) => b.modified - a.modified).slice(0, MOST);
  return (
    <div ref={wall} className="wall" data-app={app}>
      <h2 className="wall-title">{title}</h2>
      <div className="wall-grid" role="group" aria-label={title}>
        <button type="button" className="wall-tile" onClick={onNew}>
          <span className="wall-cover" data-new="true"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 4v12M4 10h12" /></svg></span>
          <span className="wall-tile-name">{`New ${item}`}</span>
        </button>
        {files.map((f) => (
          <button key={f.path} type="button" className="wall-tile" aria-current={f.path === notes.page?.path ? 'page' : undefined} onClick={(e) => { opensFrom(e.currentTarget.querySelector('.wall-cover')); onOpen(f); }}>
            {typeof cover === 'function' ? cover(f) : <Cover className="wall-cover" kind={cover} app={app} path={f.path} modified={f.modified} way={f.way} />}
            <span className="wall-tile-name">{f.title}</span>
            <span className="wall-tile-when">{`Edited ${relativeTime(f.modified, Math.max(now, f.modified)).replace(/^(Just|Yesterday)/, (w) => w.toLowerCase())}`}</span>
          </button>
        ))}
      </div>
      {starts.length > 0 && <Starts starts={starts} label="Or start from" />}
    </div>
  );
}
