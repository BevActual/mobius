import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type RefObject } from 'react';
import type { FoundEntry } from '@mobius/shared';
import { Button, Dialog } from '../../ui';
import { Look } from '../library/FilesRecent';
import { goesAs, MOST_BYTES, offered, workbookOf, workspaceFile, type Accept } from './file-out';
import { shownName } from '../library/files-view';
import { appName } from '../../apps';
import { ownerOf } from '../../review/review-view';
import { firstOf } from '../../things';
import { agoLabel } from '../time/home-view';
import './pick-from-mobius.css';

/** What an app asks for: anything or only pictures, one or several, and the most each may weigh. */
export interface FromMobiusAsk { accept?: Accept; many?: boolean; /** In bytes; one over it is refused before it is read. */ most?: number; /** What the button does with them, where it is more than adding: "Send". */ action?: string }
const ASK_EVENT = 'mobius:pick-from-mobius';
interface Asked extends FromMobiusAsk { done: (files: File[]) => void }

/**
 * "From Mobius…": the person picks work kept in Mobius to attach, send or put on a page. Answers with Files as other
 * people and programs take them (file-out.ts), or none when it is closed. It has no button of its own: an app puts it
 * beside "From this computer…" where it already asks for a file, and gives the answer to the code that takes one.
 */
export const pickFromMobius = (ask: FromMobiusAsk = {}): Promise<File[]> => new Promise((done) => {
  // No window to show it (a test, a page outside the app): nothing was picked.
  if (window.dispatchEvent(new CustomEvent<Asked>(ASK_EVENT, { cancelable: true, detail: { ...ask, done } }))) done([]);
});

/** Shows the picker when an app asks. Mounted once, in the main window. */
export function PickFromMobiusHost({ space }: { /** What the open space holds (their references), which comes first. */ space?: readonly string[] | undefined }) {
  const [asked, setAsked] = useState<Asked | null>(null);
  const now = useRef(asked);
  now.current = asked;
  useEffect(() => {
    const on = (e: Event) => { e.preventDefault(); now.current?.done([]); setAsked((e as CustomEvent<Asked>).detail); };
    window.addEventListener(ASK_EVENT, on);
    return () => window.removeEventListener(ASK_EVENT, on);
  }, []);
  if (!asked) return null;
  return <Picker ask={asked} space={space} onDone={(files) => { setAsked(null); asked.done(files); }} />;
}

const called = (e: FoundEntry): string => workbookOf(e.path) ?? shownName(e);
/** How many show at once: past that, a search finds it sooner than scrolling. */
const SHOWN = 60;

function Picker({ ask, space, onDone }: { ask: FromMobiusAsk; space: readonly string[] | undefined; onDone: (files: File[]) => void }) {
  const { accept = 'any', many = false, most = MOST_BYTES, action = 'Add' } = ask;
  const [query, setQuery] = useState('');
  const [recent, setRecent] = useState<FoundEntry[] | null>(null);
  const [named, setNamed] = useState<FoundEntry[]>([]);
  const [picked, setPicked] = useState<readonly string[]>([]);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const field = useRef<HTMLInputElement>(null);
  const closed = useRef(false);
  useEffect(() => { closed.current = false; return () => { closed.current = true; }; }, []);
  useEffect(() => {
    void window.mobius.files?.recent?.(500).then((got) => { if (!closed.current) setRecent('entries' in got ? got.entries : []); }).catch(() => setRecent([]));
  }, []);
  // Older than the recent ones, found by the name of the file.
  const q = query.trim().toLowerCase();
  useEffect(() => {
    setNamed([]);
    if (!q) return undefined;
    let live = true;
    const t = window.setTimeout(() => { void window.mobius.files?.find?.(q, 200).then((got) => { if (live && 'entries' in got) setNamed(got.entries); }).catch(() => undefined); }, 180);
    return () => { live = false; window.clearTimeout(t); };
  }, [q]);
  const list = useMemo(() => {
    const words = q.split(/\s+/).filter(Boolean);
    const near = (recent ?? []).filter((e) => { const text = `${called(e)}\n${e.name}`.toLowerCase(); return words.every((w) => text.includes(w)); });
    const had = new Set(near.map((e) => e.path));
    return firstOf(space, offered([...near, ...named.filter((e) => !had.has(e.path))], accept)).slice(0, SHOWN);
  }, [recent, named, q, accept, space]);

  const use = async (paths: readonly string[]) => {
    if (busy || paths.length === 0) return;
    setBusy(true); setProblem(null);
    try {
      const files: File[] = [];
      for (const path of paths) files.push(await workspaceFile(path, { most }));
      if (!closed.current) onDone(files);
    } catch (e) {
      if (!closed.current) { setProblem(e instanceof Error ? e.message : 'That could not be read.'); setBusy(false); }
    }
  };
  const pick = (path: string) => {
    setProblem(null);
    setPicked((cur) => (cur.includes(path) ? cur.filter((p) => p !== path) : many ? [...cur, path] : [path]));
  };
  return (
    <Dialog open wide className="pick-mobius" title="From Mobius" initialFocus={field} onOpenChange={(o) => { if (!o) onDone([]); }}
      actions={<><Button onClick={() => onDone([])}>Cancel</Button><Button kind="primary" disabled={busy || picked.length === 0} onClick={() => void use(picked)}>{busy ? 'Getting ready…' : picked.length > 1 ? `${action} ${picked.length}` : action}</Button></>}>
      <input ref={field} type="search" className="side-search" aria-label="Search your work" placeholder={accept === 'picture' ? 'Search pictures' : 'Search your work'} value={query}
        onChange={(e) => { setQuery(e.target.value); setPicked([]); }}
        onKeyDown={(e) => { if (e.key === 'Enter' && list[0]) { e.preventDefault(); void use(picked.length ? picked : [list[0].path]); } else if (e.key === 'Escape' && query) { e.stopPropagation(); setQuery(''); } }} />
      {problem && <p className="field-error" role="alert">{problem}</p>}
      <WorkTiles label={q ? 'Found' : 'Recent work'} list={list} busy={busy} loading={recent === null} field={field} picked={picked} many={many} onPress={pick} onDone={(path) => void use(path ? [path] : picked)} />
      {recent !== null && list.length === 0 && <p className="note-empty">{q ? `Nothing in Mobius is called “${query.trim()}”.` : accept === 'picture' ? 'No pictures in Mobius yet.' : 'Nothing here to add yet.'}</p>}
    </Dialog>
  );
}

/**
 * Work as small pictures to choose from, as Files shows it. The arrows go from tile to tile, and from the search field
 * above down into them. With `onDone` a press picks and Enter or a double click is done; without it a press is all.
 */
export function WorkTiles({ label, list, busy, loading, field, picked, many = false, about, onPress, onDone }: {
  label: string; list: readonly FoundEntry[]; busy: boolean; loading: boolean; field: RefObject<HTMLInputElement | null>; picked?: readonly string[]; many?: boolean;
  /** The line under the name, in place of when it was changed. */
  about?: (e: FoundEntry) => string | null; onPress: (path: string) => void; onDone?: (path: string | null) => void;
}) {
  const grid = useRef<HTMLDivElement>(null);
  const go = (by: number) => {
    const tiles = [...(grid.current?.querySelectorAll<HTMLElement>('.pick-mobius-tile') ?? [])];
    const at = tiles.indexOf(document.activeElement as HTMLElement);
    if (at + by < 0) field.current?.focus(); else tiles[Math.min(tiles.length - 1, at + by)]?.focus();
  };
  const across = () => (grid.current ? Math.max(1, getComputedStyle(grid.current).gridTemplateColumns.split(' ').filter(Boolean).length) : 1);
  useEffect(() => {
    const el = field.current;
    const down = (e: KeyboardEvent) => { if (e.key === 'ArrowDown') { e.preventDefault(); grid.current?.querySelector<HTMLElement>('.pick-mobius-tile')?.focus(); } };
    el?.addEventListener('keydown', down);
    return () => el?.removeEventListener('keydown', down);
  }, [field]);
  const when = new Date();
  return (
    <div ref={grid} className="pick-mobius-grid" role={onDone ? 'listbox' : 'group'} aria-label={label} aria-multiselectable={(onDone && many) || undefined} aria-busy={loading || undefined}
      onKeyDown={(e) => {
        const by = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: across(), ArrowUp: -across() }[e.key];
        if (by) { e.preventDefault(); go(by); }
      }}>
      {list.map((e, i) => {
        const owner = ownerOf(e.path), as = goesAs(e.path);
        return (
          <button key={e.path} type="button" {...(onDone ? { role: 'option', 'aria-selected': picked?.includes(e.path) ?? false } : {})} tabIndex={i === 0 ? 0 : -1} className="pick-mobius-tile" data-app={owner ?? undefined} title={e.path} disabled={busy}
            onClick={() => onPress(e.path)} {...(onDone ? { onDoubleClick: () => onDone(e.path),
              onKeyDown: (ev: ReactKeyboardEvent) => { if (ev.key === 'Enter') { ev.preventDefault(); onDone(picked?.length ? null : e.path); } } } : {})}>
            <Look path={e.path} modified={e.modified ?? 0} />
            <span className="files-recent-name">{called(e)}</span>
            <span className="files-recent-about">{[owner ? appName(owner) : null, about ? about(e) : as ? `as ${as}` : e.modified ? agoLabel(e.modified, when) : null].filter(Boolean).join(' · ')}</span>
          </button>
        );
      })}
    </div>
  );
}
