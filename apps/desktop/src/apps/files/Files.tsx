import { forgetLink, linkOf, moveLink } from './drive-links';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { FileEntry, FilePeek, FilesActionResult, FoundEntry, TrashEntry } from '@mobius/shared';
import { FilesRecent, Look } from '../../common/library/FilesRecent';
import { firstPage, lookAt } from '../../common/library/file-cover';
import { appForFile } from '../../common/between/open-file';
import { RichText } from '../../mobius/RichText';
import { useUndoKeys } from '../../common/basics/undo-keys';
import { describeChange, KEPT_EVENT, keepTurn, keptTurns, turnId } from '../../review/ReviewStrip';
import { ReviewActions, WhyThis } from '../../review/ReviewBar';
import { AppSidebar, BAR_ICONS, Button, Confirm, Dot, IconButton, Menu, PanelTab, PointMenu, SidebarRow, SidebarSearch, SidebarSection, ToolbarControls, UndoToast, useNoSide, useOneBar, useToolbarTabs, type MenuEntry, type SidebarRowDrop } from '../../ui';
import { ownerOf } from '../../review/review-view';
import { appOf } from '../../things';
import { useArrivals } from '../../common/basics/arrive';
import { TURN_FILES_EVENT, type TurnFiles } from '../../mobius/useTurnChanges';
import { appName } from '../../apps';
import { TrashPage } from './FilesTrash';
import { FilesBar, LOOKS, type FilesBarParts } from './FilesBar';
import { changedLabel, FilesFind, FolderCells, overOrUnder, ThingCells, things, useAcross, useLately } from './FilesDesk';
import { SORT_ENDS, SORTS, fileKind, shownName, sortEntries, unusedFolder, type FilesSort } from '../../common/library/files-view';
import { folderTyped, GoToFolderDialog } from './FilesGoTo';
import { TAGS, TAGS_KEY, forgetTags, movedTags, readTags, tagCounts, tagOf, taggedWith, toggleTag, type TagColour, type Tagged } from './files-tags';
import { relativeTime } from '../../common/time/relative-time';
import { EmptyState } from '../../common/basics/EmptyState';
import { showPiece } from '../../common/between/pieces';
import { MobiusMark } from '../../common/basics/MobiusMark';
import { FileIcon, GLYPH, placeIcon, size } from '../../common/library/file-icons';
import { AddDrivePage, DriveBars, DrivePage, isPlace, useDrives, type DrivePlace } from './Drives';
import { PairDialog, SignInDialog, SyncConflicts, SyncDeletes, SyncGlyph, SyncSub, useSync } from './Sync';
import { conflictStem, pairFor } from './sync-view';
import { useFolderSharing } from '../../common/people/folder-sharing';
import { RenameManyDialog } from './FilesRenameMany';
import { useBoxSelect } from './files-box-select';
import { discardFiles } from '../../review/discard-file';
import { copyForPaste } from '../../common/between/file-paste';
import { emailFile } from '../../common/between/email-file';
import { fileAsBase64, goesOut } from '../../common/between/file-out';
import './files.css';

/** Where Files is looking: a folder of the workspace, what Mobius made, or the Trash. */
export type FilesPlace = { kind: 'folder'; path: string } | { kind: 'made' } | { kind: 'trash' } | { kind: 'recent' } | { kind: 'tag'; colour: TagColour } | DrivePlace;

const samePlace = (a: FilesPlace, b: FilesPlace) => JSON.stringify(a) === JSON.stringify(b);

/** The Files app: the whole workspace as a drive, and what Mobius made, dashed until it is kept. */
export function useFiles(conversation: string, busy: boolean) {
  // Back and Forward, as in Finder: every place visited, and where in that list Files is now.
  const [trail, setTrail] = useState<{ places: FilesPlace[]; at: number }>({ places: [{ kind: 'folder', path: '' }], at: 0 });
  const place = trail.places[trail.at]!;
  const setPlace = useCallback((next: FilesPlace) => {
    setTrail((t) => (samePlace(t.places[t.at]!, next) ? t : { places: [...t.places.slice(0, t.at + 1), next], at: t.at + 1 }));
  }, []);
  const back = useCallback(() => setTrail((t) => (t.at > 0 ? { ...t, at: t.at - 1 } : t)), []);
  const forward = useCallback(() => setTrail((t) => (t.at < t.places.length - 1 ? { ...t, at: t.at + 1 } : t)), []);
  // The person's own servers (WebDAV), beside the workspace.
  const drives = useDrives(place, setPlace);
  // Folders synced both ways with a drive folder; off until the person pairs one.
  const sync = useSync(drives.accounts);
  const [syncDialog, setSyncDialog] = useState<{ kind: 'pair'; folder: string } | { kind: 'signIn'; drive: string } | null>(null);
  const [entries, setEntries] = useState<FileEntry[]>([]);
  // Which folder `entries` are of: for a moment after opening another, they are still the last one's.
  const [listedFor, setListedFor] = useState<string | null>(null);
  // What Mobius last put in the open folder (paths), to be seen arriving (arrive.ts).
  const [arrived, setArrived] = useState<ReadonlySet<string>>(new Set());
  const now = useRef({ entries, listedFor });
  now.current = { entries, listedFor };
  const [roots, setRoots] = useState<FileEntry[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  const [made, setMade] = useState<{ files: string[]; turn: string | null }>({ files: [], turn: null });
  const [sort, sortAs] = useState<FilesSort>({ by: 'name', down: false });
  // Whether the person chose an order: until then the start of Files with the Desk on has the newest first.
  const [sorted, setSorted] = useState(false);
  const setSort = useCallback((next: FilesSort) => { setSorted(true); sortAs(next); }, []);
  // What the whole workspace is called: "All files" with the Desk on (FilesPage says so).
  const [top, setTop] = useState('Workspace');
  const [query, setQuery] = useState('');
  const folder = place.kind === 'folder' ? place.path : '';
  // True from opening a folder until its first listing arrives: the list shows placeholder bars meanwhile.
  const [loading, setLoading] = useState(true);
  // Lists overlap (copying or renaming several files lists the folder after each): only the newest is shown, so an
  // older answer arriving late cannot leave out a file made since.
  const listed = useRef(0);
  const list = useCallback(async (byMobius = false) => {
    const read = ++listed.current;
    const result = await window.mobius.files?.list(folder).catch(() => null);
    if (read !== listed.current) return;
    setLoading(false);
    if (!result) { setEntries([]); setProblem(window.mobius.files ? 'That folder could not be read.' : null); return; }
    if ('error' in result) { setEntries([]); setProblem(result.error); return; }
    const shown = folder === '' ? result.entries.filter((e) => !unusedFolder(e)) : result.entries;
    if (byMobius && now.current.listedFor === folder) {
      const had = new Set(now.current.entries.map((e) => e.name));
      setArrived(new Set(shown.filter((e) => !had.has(e.name)).map((e) => (folder ? `${folder}/${e.name}` : e.name))));
    }
    setEntries(shown); setListedFor(folder); setProblem(null);
    if (folder === '') setRoots(shown.filter((e) => e.type === 'folder'));
  }, [folder]);
  // The sidebar's folders are the workspace's top level, wherever Files is looking.
  const listRoots = useCallback(async () => {
    const result = await window.mobius.files?.list('').catch(() => null);
    if (result && 'entries' in result) setRoots(result.entries.filter((e) => e.type === 'folder' && !unusedFolder(e)));
  }, []);
  const loadMade = useCallback(async () => {
    const result = await window.mobius.changes?.lastTurn(conversation).catch(() => null);
    const turn = result && 'files' in result ? turnId(conversation, result.checkpoint) : null;
    setMade(result && 'files' in result && !(turn && keptTurns().includes(turn)) ? { files: result.files, turn } : { files: [], turn: null });
  }, [conversation]);
  // A new folder starts with no search, unless it was opened to compare a conflict's two files side by side.
  const nextQuery = useRef('');
  useEffect(() => { setLoading(true); void list(); setQuery(nextQuery.current); nextQuery.current = ''; }, [list]);
  /** Shows a sync conflict's file and its copy together: their folder, narrowed to their name. */
  const compare = (path: string) => {
    const folderOf = parentOf(path);
    if (place.kind === 'folder' && place.path === folderOf) setQuery(conflictStem(path));
    else { nextQuery.current = conflictStem(path); setPlace({ kind: 'folder', path: folderOf }); }
  };
  /** Its folder, narrowed to its name: where a file shown beside lives (its piece's Open in Files). */
  const reveal = (path: string) => {
    const folderOf = parentOf(path);
    const name = path.slice(path.lastIndexOf('/') + 1);
    // Found by Search everywhere, it is shown in its own folder.
    setEverywhere(false);
    if (place.kind === 'folder' && place.path === folderOf) setQuery(name);
    else { nextQuery.current = name; setPlace({ kind: 'folder', path: folderOf }); }
  };
  useEffect(() => { if (!busy) { void loadMade(); void list(true); void listRoots(); } }, [busy, loadMade, list, listRoots]);
  // While a turn runs, each call that changes files lists the folder again and marks what Mobius changed, so its
  // moves show dashed as they land rather than when the turn ends.
  useEffect(() => {
    const said = (e: Event) => {
      if ((e as CustomEvent<TurnFiles>).detail.conversation !== conversation) return;
      void loadMade(); void list(true); void listRoots();
    };
    window.addEventListener(TURN_FILES_EVENT, said);
    return () => window.removeEventListener(TURN_FILES_EVENT, said);
  }, [conversation, loadMade, list, listRoots]);
  useEffect(() => {
    const again = () => void loadMade();
    window.addEventListener(KEPT_EVENT, again);
    return () => window.removeEventListener(KEPT_EVENT, again);
  }, [loadMade]);
  const keep = () => { if (made.turn) keepTurn(made.turn); else window.dispatchEvent(new CustomEvent(KEPT_EVENT)); };
  const discard = async () => {
    if (await discardFiles(conversation, made.files)) keep(); else window.dispatchEvent(new CustomEvent(KEPT_EVENT));
    void list();
  };
  // The person's own changes: each re-lists, and says what went wrong in the bar instead of failing quietly.
  const [notice, setNotice] = useState<string | null>(null);
  const [trashed, setTrashed] = useState<{ held: string; path: string }[] | null>(null);
  const trashedTags = useRef(new Map<string, Tagged>());
  // The folder showing by now: an undo pressed later lists that one, not the one it was made in.
  const listNow = useRef(list);
  listNow.current = list;
  // What was done here, newest last, for Ctrl+Z: it outlives the notice, whose own Undo takes back the same step.
  const steps = useRef<{ what: object; undo: () => Promise<void> }[]>([]);
  const [undoable, setUndoable] = useState(false);
  const did = (what: object, undo: () => Promise<void>) => { steps.current = [...steps.current.slice(-19), { what, undo }]; setUndoable(true); };
  const takeBack = async (what: object | null | undefined) => {
    const step = steps.current.find((s) => s.what === what);
    if (!step) return;
    steps.current = steps.current.filter((s) => s !== step);
    setUndoable(steps.current.length > 0);
    await step.undo();
  };
  const undoLast = () => { void takeBack(steps.current.at(-1)?.what); };
  const after = async (done: Promise<FilesActionResult> | undefined): Promise<string | null> => {
    const result = await done?.catch(() => null);
    void listNow.current(); void listRoots();
    if (!result) { setNotice('That could not be done here.'); return null; }
    if (!result.ok) { setNotice(`${result.error.charAt(0).toUpperCase()}${result.error.slice(1)}.`); return null; }
    setNotice(null);
    return result.path;
  };
  const newFolder = async (): Promise<string | null> => {
    const taken = new Set(entries.map((e) => e.name.toLowerCase()));
    let name = 'New folder';
    for (let n = 2; taken.has(name.toLowerCase()); n++) name = `New folder ${n}`;
    return after(window.mobius.files?.newFolder?.(folder, name));
  };
  // A copy of a drive's file keeps its link to that file when renamed or moved, and loses it in the Trash.
  const renamed = (from: string, to: string) => { moveLink(from, to); setTags((t) => movedTags(t, from, to)); };
  const rename = async (path: string, name: string) => {
    const to = await after(window.mobius.files?.rename?.(path, name));
    if (to) { renamed(path, to); did({ path: to }, async () => { const back = await after(window.mobius.files?.rename?.(to, path.split('/').pop()!)); if (back) renamed(to, back); }); }
    return to;
  };
  /** To the Trash, one or many at once; Undo puts all of them back. */
  const trash = async (paths: string | readonly string[]) => {
    const done: { held: string; path: string }[] = [];
    for (const path of typeof paths === 'string' ? [paths] : paths) {
      const held = await after(window.mobius.files?.trash?.(path));
      if (!held) break;
      forgetLink(path);
      // Its tags wait with it: Undo puts them back with the file.
      setTags((t) => { const kept = Object.fromEntries(Object.entries(t).filter(([p]) => p === path || p.startsWith(`${path}/`))); if (Object.keys(kept).length) trashedTags.current.set(path, kept); return forgetTags(t, path); });
      done.push({ held, path });
    }
    setTrashed(done.length > 0 ? done : null);
    if (done.length > 0) { did(done, () => putBackAll(done)); setMoved(null); setCopied(null); setClip((c) => (c && c.paths.some((p) => done.some((d) => d.path === p)) ? null : c)); }
  };
  // Moving into another folder, by dragging or by Cut and Paste. Undo moves them back where they were.
  const [moved, setMoved] = useState<{ items: { path: string; from: string }[]; to: string } | null>(null);
  const moveAll = async (paths: readonly string[], into: string): Promise<string[]> => {
    const items: { path: string; from: string }[] = [];
    for (const path of paths) {
      if (!canMoveInto(path, into)) continue;
      const to = await after(window.mobius.files?.move?.(path, into));
      if (!to) break;
      renamed(path, to);
      items.push({ path: to, from: parentOf(path) });
    }
    if (items.length > 0) { const made = { items, to: into }; did(made, () => moveBack(made)); setTrashed(null); setCopied(null); setMoved(made); }
    return items.map((i) => i.path);
  };
  const moveTo = async (path: string, into: string): Promise<string | null> => (await moveAll([path], into))[0] ?? null;
  const moveBack = async (made: { items: { path: string; from: string }[] }) => {
    for (const item of made.items) {
      const back = await after(window.mobius.files?.move?.(item.path, item.from));
      if (back) renamed(item.path, back);
    }
    setMoved(null);
  };
  const undoMove = () => takeBack(moved);
  // Copies, by Copy and Paste or Duplicate, as Explorer makes them ("name - Copy.ext" beside the first). Undo moves
  // the copies to the Trash quietly: nothing the person had is lost.
  const [copied, setCopied] = useState<{ paths: string[]; to: string } | null>(null);
  const copyAll = async (paths: readonly string[], into: string | null): Promise<string[]> => {
    const made: string[] = [];
    for (const path of paths) {
      const to = await after(window.mobius.files?.copy?.(path, into ?? parentOf(path)));
      if (!to) break;
      made.push(to);
    }
    if (made.length > 0) { const copies = { paths: made, to: into ?? parentOf(paths[0]!) }; did(copies, () => takeAway(made)); setTrashed(null); setMoved(null); setCopied(copies); }
    return made;
  };
  const takeAway = async (paths: readonly string[]) => {
    for (const path of paths) await window.mobius.files?.trash?.(path)?.catch(() => null);
    setCopied(null); setAdded(null);
    void listNow.current(); void listRoots();
  };
  const undoCopy = () => takeBack(copied);
  // What is being dragged (the row under the pointer, and every row picked with it), and the folder it hovers over:
  // a drag's data cannot be read until the drop.
  const [dragging, setDragging] = useState<string | null>(null);
  const draggingAll = useRef<readonly string[]>([]);
  const [over, setOver] = useState<string | null>(null);
  // Cut (Ctrl+X) or Copy (Ctrl+C) marks what is picked; Paste (Ctrl+V) moves or copies it into the folder open.
  const [clip, setClip] = useState<{ paths: string[]; mode: 'cut' | 'copy' } | null>(null);
  const drag = (path: string, all: readonly string[] = [path]) => ({
    draggable: true,
    onDragStart: (e: React.DragEvent) => { e.dataTransfer.setData('text/plain', path); e.dataTransfer.effectAllowed = 'copyMove'; draggingAll.current = all.includes(path) ? all : [path]; setDragging(path); },
    onDragEnd: () => { setDragging(null); setOver(null); },
  });
  const drop = (into: string): SidebarRowDrop<HTMLElement> => {
    // A file from a drive is copied into the workspace folder; one of the workspace's own moves.
    const fromDrive = drives.dragging && !drives.dragging.folder && drives.canCopy ? drives.dragging : null;
    return {
      'data-drop': over === into || undefined,
      onDragOver: (e) => {
        if (fromDrive) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; if (over !== into) setOver(into); return; }
        // Files from this computer (Explorer, Finder, the desktop) are copied in.
        if (!dragging && !drives.dragging && e.dataTransfer.types.includes('Files')) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; if (over !== into) setOver(into); return; }
        if (!dragging || !canMoveInto(dragging, into)) return;
        e.preventDefault(); e.dataTransfer.dropEffect = 'move';
        if (over !== into) setOver(into);
      },
      onDragLeave: (e) => { if (over === into && !e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(null); },
      onDrop: (e) => {
        e.preventDefault();
        const path = dragging;
        setDragging(null); setOver(null);
        if (fromDrive) { drives.setDragging(null); void drives.download(fromDrive.drive, fromDrive.path, into).then((to) => { if (to) { void list(); void listRoots(); } }); return; }
        if (!path && e.dataTransfer.files.length > 0) { void addFiles(Array.from(e.dataTransfer.files), into); return; }
        if (path && canMoveInto(path, into)) void moveAll(draggingAll.current, into);
      },
    };
  };
  /** Paste: what was cut moves here (and the clipboard empties), what was copied is copied here (and stays to paste again). */
  const paste = async (into: string): Promise<string[]> => {
    if (!clip) return [];
    if (clip.mode === 'copy') return copyAll(clip.paths, into);
    const to = await moveAll(clip.paths, into);
    if (to.length > 0) setClip(null);
    return to;
  };
  const putBackAll = async (gone: readonly { held: string; path: string }[]) => {
    for (const t of gone) {
      const back = await after(window.mobius.files?.putBack?.(t.held, t.path));
      const kept = trashedTags.current.get(t.path);
      if (back && kept) { trashedTags.current.delete(t.path); setTags((cur) => movedTags({ ...cur, ...kept }, t.path, back)); }
    }
    setTrashed(null);
  };
  const putBack = () => takeBack(trashed);
  // The Trash: what it holds, putting one thing back where it was, and deleting for good once the person confirms.
  const [trashItems, setTrashItems] = useState<TrashEntry[]>([]);
  const loadTrash = useCallback(async () => {
    const result = await window.mobius.files?.trashList?.().catch(() => null);
    setTrashItems(result && 'entries' in result ? result.entries : []);
  }, []);
  useEffect(() => { void loadTrash(); }, [loadTrash, trashed, place]);
  const putBackItem = async (held: string) => {
    const back = await after(window.mobius.files?.putBack?.(held, ''));
    void loadTrash();
    return back;
  };
  const emptyTrash = async (held = '') => {
    const result = await window.mobius.files?.emptyTrash?.(held).catch(() => null);
    if (!result) setNotice('That could not be done here.');
    else if (!result.ok) setNotice(`${result.error.charAt(0).toUpperCase()}${result.error.slice(1)}.`);
    else setNotice(null);
    // Deleted for good: there is nothing left for Ctrl+Z to put back.
    steps.current = steps.current.filter((s) => !(Array.isArray(s.what) && (!held || (s.what as { held: string }[]).some((t) => t.held === held))));
    setUndoable(steps.current.length > 0);
    if (trashed && (!held || trashed.some((t) => t.held === held))) setTrashed(null);
    void loadTrash();
  };
  // Which top-level folders the person has opened since Mobius's last turn, kept per turn so a new turn's dots show again.
  const seenKey = `mobius-files-seen:${made.turn ?? ''}`;
  const [seen, setSeen] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => {
    try { setSeen(new Set(JSON.parse(localStorage.getItem(seenKey) ?? '[]') as string[])); } catch { setSeen(new Set()); }
  }, [seenKey]);
  useEffect(() => {
    if (place.kind !== 'folder' || !place.path) return;
    const root = place.path.split('/')[0]!;
    setSeen((before) => {
      if (before.has(root)) return before;
      const next = new Set(before).add(root);
      try { localStorage.setItem(seenKey, JSON.stringify([...next])); } catch { /* the dot just shows again next time */ }
      return next;
    });
  }, [place, seenKey]);
  const show = (path: string) => void window.mobius.files?.show?.(path);
  // Favourites: folders pinned to the sidebar, as Finder's Favorites and Explorer's Quick access; kept on this computer.
  // Colour tags (files-tags.ts): kept on this computer by path; renames, moves and the Trash keep them in step.
  const [tags, setTagsState] = useState<Tagged>(() => { try { return readTags(localStorage.getItem(TAGS_KEY)); } catch { return {}; } });
  const setTags = useCallback((fn: (t: Tagged) => Tagged) => setTagsState((cur) => {
    const next = fn(cur);
    if (next !== cur) { try { localStorage.setItem(TAGS_KEY, JSON.stringify(next)); } catch { /* kept until Mobius closes */ } }
    return next;
  }), []);
  /** `colour` on every path given if any lacks it, else off them all (Finder's tag menu on a selection). */
  const tagAll = useCallback((items: readonly { path: string; folder: boolean }[], colour: TagColour) => setTags((t) => {
    const on = items.every((i) => t[i.path]?.tags.includes(colour));
    let next = t;
    for (const i of items) if ((next[i.path]?.tags.includes(colour) ?? false) === on) next = toggleTag(next, i.path, colour, i.folder);
    return next;
  }), [setTags]);
  const [favourites, setFavourites] = useState<string[]>(readFavourites);
  const toggleFavourite = useCallback((path: string) => setFavourites((cur) => {
    const next = cur.includes(path) ? cur.filter((p) => p !== path) : [...cur, path];
    try { localStorage.setItem(FAVOURITES_KEY, JSON.stringify(next)); } catch { /* kept until Mobius closes */ }
    return next;
  }), []);
  // Recents, and Search everywhere: files from anywhere in the workspace, each with where it is.
  const [everywhere, setEverywhere] = useState(false);
  const [found, setFound] = useState<FoundEntry[] | null>(null);
  const [foundMore, setFoundMore] = useState(false);
  const searching = everywhere && query.trim() !== '' && place.kind === 'folder';
  const loadFound = useCallback(async () => {
    if (place.kind === 'recent') {
      const got = await window.mobius.files?.recent?.(100).catch(() => null);
      setFound(got && 'entries' in got ? got.entries : []); setFoundMore(false);
    }
    if (place.kind === 'tag') {
      // Each tagged thing as its folder lists it (its date and size), read once per folder; gone ones are left out.
      const wanted = taggedWith(tags, place.colour);
      const folders = [...new Set(wanted.map((w) => parentOf(w.path)))];
      const listed = new Map<string, FileEntry[]>();
      await Promise.all(folders.map(async (f) => { const got = await window.mobius.files?.list(f).catch(() => null); listed.set(f, got && 'entries' in got ? got.entries : []); }));
      const out: FoundEntry[] = [];
      for (const w of wanted) {
        const name = w.path.slice(w.path.lastIndexOf('/') + 1);
        const e = listed.get(parentOf(w.path))?.find((x) => x.name === name);
        if (e) out.push({ ...e, path: w.path });
      }
      setFound(out); setFoundMore(false);
    }
  }, [place, tags]);
  const placeKey = place.kind === 'tag' ? `tag:${place.colour}` : place.kind;
  useEffect(() => { if (place.kind === 'recent' || place.kind === 'tag') { void loadFound(); } }, [placeKey, loadFound]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setFound(null); }, [placeKey]);
  useEffect(() => { if (searching) setFound(null); }, [searching]);
  useEffect(() => {
    if (!searching) return undefined;
    let live = true;
    // Read as the person types, a moment after the last key.
    const t = window.setTimeout(() => {
      void window.mobius.files?.find?.(query.trim(), 200).then((got) => {
        if (!live) return;
        setFound('entries' in got ? got.entries : []); setFoundMore('truncated' in got && got.truncated);
      }).catch(() => { if (live) setFound([]); });
    }, 180);
    return () => { live = false; window.clearTimeout(t); };
  }, [searching, query]);
  // Files from this computer, dropped on a folder or chosen with Add Files: copied in, with Undo.
  const [added, setAdded] = useState<{ paths: string[]; to: string } | null>(null);
  const addFiles = async (list: readonly File[], into: string): Promise<string[]> => {
    const made: string[] = [];
    for (const file of list) {
      const data = await fileAsBase64(file).catch(() => null);
      if (data === null) { setNotice(`“${file.name}” could not be read.`); continue; }
      const path = await after(window.mobius.files?.addFile?.(into, file.name, data));
      if (path) made.push(path);
    }
    if (made.length > 0) { const files = { paths: made, to: into }; did(files, () => takeAway(made)); setAdded(files); }
    return made;
  };
  const undoAdd = () => takeBack(added);
  // A .zip made from what is picked, beside it, and a .zip unpacked into a folder of its name.
  const compress = async (paths: string[], into: string): Promise<string | null> => after(window.mobius.files?.compress?.(paths, into));
  const extract = async (path: string): Promise<string | null> => after(window.mobius.files?.extract?.(path));
  const can = { recent: typeof window.mobius.files?.recent === 'function', find: typeof window.mobius.files?.find === 'function', add: typeof window.mobius.files?.addFile === 'function', zip: typeof window.mobius.files?.compress === 'function', change: typeof window.mobius.files?.rename === 'function', move: typeof window.mobius.files?.move === 'function', copy: typeof window.mobius.files?.copy === 'function', show: typeof window.mobius.files?.show === 'function', trash: typeof window.mobius.files?.trashList === 'function' };
  return {
    /** Mobius's turn is still running: its changes show, and Keep and Discard wait for the end. */
    working: busy,
    place, setPlace, back, forward, canBack: trail.at > 0, canForward: trail.at < trail.places.length - 1,
    entries, listedFor, arrived, roots, problem, made, conversation, keep, discard, sort, setSort, sorted, top, setTop, undoable, query, setQuery,
    drives, sync, syncDialog, setSyncDialog, compare, reveal,
    newFolder, rename, trash, putBack, undoLast, show, trashed, moved, moveTo, moveAll, undoMove, dismissMoved: () => setMoved(null), copied, copyAll, undoCopy, dismissCopied: () => setCopied(null), drag, drop, dragging, clip, setClip, paste, trashItems, putBackItem, emptyTrash, seen, loading, dismissTrashed: () => setTrashed(null), notice, dismissNotice: () => setNotice(null), can,
    favourites, toggleFavourite, tags, tagAll, everywhere, setEverywhere, searching, found, foundMore, loadFound, added, addFiles, undoAdd, dismissAdded: () => setAdded(null), compress, extract,
    available: window.mobius.files !== undefined,
  };
}
const FAVOURITES_KEY = 'mobius.files.favourites';
const readFavourites = (): string[] => {
  try { const v: unknown = JSON.parse(localStorage.getItem(FAVOURITES_KEY) ?? '[]'); return Array.isArray(v) ? v.filter((p): p is string => typeof p === 'string') : []; } catch { return []; }
};
export type FilesState = ReturnType<typeof useFiles>;

/** Things acted on, in a toast: “Plan.md” for one, “3 items” for more. */
const itemsName = (paths: readonly string[]) => (paths.length === 1 ? `“${paths[0]!.split('/').pop()}”` : `${paths.length} items`);
/** The folder something is in ('' for the workspace itself). */
const parentOf = (path: string) => (path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '');
/** Where a path may be moved: another folder, never itself, inside itself, or where it already is. */
const canMoveInto = (path: string, folder: string) => folder !== path && !folder.startsWith(`${path}/`) && parentOf(path) !== folder;
/** A folder as the person knows it: Workspace, an app's own folder by the app, otherwise its name. */
const placeName = (folder: string) => (folder === '' ? 'Workspace' : folder.includes('/') ? folder.slice(folder.lastIndexOf('/') + 1) : folderName(folder));
/** A top-level folder by the app it holds ("Notes" for notes/), otherwise by its own name. */
export const folderName = (name: string) => { const app = appOf(name); return app && !name.includes('/') ? appName(app) : name; };

/** What the toolbar's title says in Files: the open folder's name, Workspace at the top, or Made by Mobius. */
export function filesTitle(files: FilesState): string {
  if (files.place.kind === 'made') return 'Made by Mobius';
  if (files.place.kind === 'trash') return 'Trash';
  if (files.place.kind === 'recent') return 'Recents';
  if (files.place.kind === 'tag') return tagOf(files.place.colour).name;
  if (files.place.kind === 'add-drive') return 'Add a drive';
  if (files.place.kind === 'drive') return files.place.path ? files.place.path.slice(files.place.path.lastIndexOf('/') + 1) : files.drives.account?.name ?? 'Drive';
  const parts = files.place.path ? files.place.path.split('/') : [];
  return parts.length === 0 ? files.top : parts.length === 1 ? folderName(parts[0]!) : parts[parts.length - 1]!;
}
/**
 * The title inside a nested folder: its path as a breadcrumb, as Finder's path bar ("Workspace › notes › P2 build").
 * Each part above opens that folder; the last is where you are, in ink. At the top or one folder down, the plain title.
 */
export function FilesCrumbs({ files }: { files: FilesState }): ReactNode {
  if (files.place.kind !== 'folder') return filesTitle(files);
  const parts = files.place.path ? files.place.path.split('/') : [];
  if (parts.length < 2) return filesTitle(files);
  const go = (to: string) => files.setPlace({ kind: 'folder', path: to });
  return (
    <nav className="files-title-path" aria-label="Folder path">
      <button type="button" className="files-crumb" onClick={() => go('')}>Workspace</button>
      {parts.map((part, i) => {
        const last = i === parts.length - 1;
        const name = i === 0 ? folderName(part) : part;
        return (
          <span key={i} className="files-crumb-step">
            <span className="files-crumb-sep" aria-hidden="true">›</span>
            {last ? <span className="files-crumb" aria-current="page">{name}</span> : <button type="button" className="files-crumb" onClick={() => go(parts.slice(0, i + 1).join('/'))}>{name}</button>}
          </span>
        );
      })}
    </nav>
  );
}
/** The grey line under the title: how many things are here, as Finder's status bar says. */
export function filesSub(files: FilesState): ReactNode {
  // All files is everything: how many folders stand at its top says nothing.
  if (files.top === 'All files' && files.place.kind === 'folder' && files.place.path === '') return undefined;
  if (!files.available || (files.place.kind === 'folder' && files.problem) || files.place.kind === 'add-drive') return undefined;
  if (files.place.kind === 'drive') { if (files.drives.problem || files.drives.loading) return undefined; const n = files.drives.entries.length; return n === 0 ? 'Empty' : n === 1 ? '1 item' : `${n} items`; }
  const n = files.place.kind === 'made' ? files.made.files.length : files.place.kind === 'trash' ? files.trashItems.length : files.place.kind === 'tag' || files.place.kind === 'recent' ? (files.found?.length ?? 0) : files.entries.length;
  const count = n === 0 ? 'Empty' : n === 1 ? '1 item' : `${n} items`;
  // A synced folder adds its sync line: the one most urgent state, with its fix one click away.
  const pair = files.place.kind === 'folder' ? pairFor(files.sync.pairs, files.place.path) : null;
  if (!pair) return count;
  return <>{count} · <SyncSub sync={files.sync} pair={pair} onSignIn={() => files.setSyncDialog({ kind: 'signIn', drive: pair.drive })} /></>;
}

/** What the search looks through, by the place that is open. */
const findLabel = (files: FilesState): string => (files.place.kind === 'made' ? 'Search Made by Mobius' : files.place.kind === 'trash' ? 'Search the Trash' : files.place.kind === 'recent' ? 'Search Recents' : files.place.kind === 'tag' ? `Search ${tagOf(files.place.colour).name}` : files.everywhere ? 'Search everywhere' : 'Search this folder');
/** Enter on a folder's path ("notes/P2 build") goes there; other words stay a search. */
function goToTyped(files: FilesState): void {
  if (!files.query.includes('/')) return;
  void folderTyped(files.query, folderName).then((got) => { if ('path' in got) { files.setQuery(''); files.setPlace({ kind: 'folder', path: got.path }); } });
}
/** The tags in use, for the name's menu. */
export const tagsUsed = (files: FilesState) => { const n = tagCounts(files.tags); return TAGS.filter((t) => n[t.id] > 0).map((t) => ({ ...t, count: n[t.id] })); };

/** Files' sidebar: search, the drive, the workspace's folders, and Made by Mobius with how many things wait. */
export function FilesSidebar({ files, pin }: { files: FilesState; pin?: ReactNode }) {
  const here = files.place.kind === 'folder' ? files.place.path : null;
  // A dot only on a folder holding something new from Mobius that the person has not looked in since.
  // What Mobius made in each top folder and nobody has kept: a count at the row's end, as other apps show waiting
  // things. The list itself marks the folder with Mobius's dot, so the dot is not shown twice.
  const held = new Map<string, number>();
  for (const f of files.made.files) { const r = f.split('/')[0]!; if (!files.seen.has(r)) held.set(r, (held.get(r) ?? 0) + 1); }
  const [favMenu, setFavMenu] = useState<{ path: string; x: number; y: number } | null>(null);
  const counts = tagCounts(files.tags);
  const one = useOneBar();
  // With the Desk on, the one field at the foot of the files finds things (FilesFind).
  const noSide = useNoSide(), shownTags = TAGS.filter((t) => !noSide || counts[t.id] > 0 || (files.place.kind === 'tag' && files.place.colour === t.id));
  return (
    <AppSidebar label="Places">
      {!noSide && <SidebarSearch label={findLabel(files)} value={files.query} onChange={files.setQuery} {...(one ? { placeholder: 'Search or type a folder', onEnter: () => goToTyped(files) } : {})} />}
      {/* Recents, and the folders the person pinned, first, as Finder's Favorites and Explorer's Quick access. */}
      <SidebarSection title="Favorites">
        {files.can.recent && <SidebarRow icon={placeIcon('recent')} label="Recents" current={files.place.kind === 'recent'} onSelect={() => files.setPlace({ kind: 'recent' })} />}
        {files.favourites.map((f) => (
          <SidebarRow key={f} icon={<FileIcon path={f} type="folder" size="side" />} label={placeName(f)} title={f} current={here === f}
            onSelect={() => files.setPlace({ kind: 'folder', path: f })} drop={files.can.move ? files.drop(f) : undefined}
            onContextMenu={(e) => { e.preventDefault(); setFavMenu({ path: f, x: e.clientX, y: e.clientY }); }} />
        ))}
      </SidebarSection>
      {favMenu && <PointMenu x={favMenu.x} y={favMenu.y} label={placeName(favMenu.path)} onClose={() => setFavMenu(null)} entries={[
        { label: 'Open', run: () => files.setPlace({ kind: 'folder', path: favMenu.path }) },
        { label: 'Remove from Favorites', run: () => files.toggleFavourite(favMenu.path) },
      ]} />}
      {/* Adding a place is a + on its group's header, so the lists show only places (the panel look). */}
      <SidebarSection title="This computer" {...(pin || files.drives.canAddPlace ? { action: <>{pin}{files.drives.canAddPlace && <AddPlace label="Add a folder…" title="Show a folder on this computer in Files" onAdd={() => void files.drives.addPlace()} />}</> } : {})}>
        <SidebarRow icon={placeIcon('workspace')} label={files.top} current={here === ''} onSelect={() => files.setPlace({ kind: 'folder', path: '' })} drop={files.can.move ? files.drop('') : undefined} />
        {files.drives.available && <DriveRows files={files} local />}
      </SidebarSection>
      {files.roots.length > 0 && (
        <SidebarSection title="Folders">
          {files.roots.map((r) => (
            <SidebarRow key={r.name} icon={<FileIcon path={r.name} type="folder" size="side" />} label={folderName(r.name)} count={held.get(r.name) ?? 0}
              title={held.has(r.name) ? `${held.get(r.name) === 1 ? '1 change' : `${held.get(r.name)} changes`} from Mobius, not kept yet` : undefined}
              current={here !== null && (here === r.name || here.startsWith(`${r.name}/`))} onSelect={() => files.setPlace({ kind: 'folder', path: r.name })}
              drop={files.can.move ? files.drop(r.name) : undefined} trail={syncTrail(files, r.name)} />
          ))}
        </SidebarSection>
      )}
      {files.drives.available && <SidebarSection title="Drives" action={<AddPlace label="Add a drive" title="Add a drive: Nextcloud or another WebDAV server" pressed={files.place.kind === 'add-drive'} onAdd={() => files.setPlace({ kind: 'add-drive' })} />}><DriveRows files={files} /></SidebarSection>}
      {/* Finder's Tags: every colour, each a place listing what wears it. With the Desk on only those in use, as under the name. */}
      {(!noSide || shownTags.length > 0) && <SidebarSection title="Tags">
        {shownTags.map((t) => (
          <SidebarRow key={t.id} icon={<span className="files-tag-icon"><Dot color={t.tone} /></span>} label={t.name} count={counts[t.id]} title={counts[t.id] === 1 ? `1 item tagged ${t.name}` : `${counts[t.id]} items tagged ${t.name}`}
            current={files.place.kind === 'tag' && files.place.colour === t.id} onSelect={() => files.setPlace({ kind: 'tag', colour: t.id })} />
        ))}
      </SidebarSection>}
      <SidebarSection title="From Mobius">
        <SidebarRow icon={placeIcon('made')} label="Made by Mobius" count={files.made.files.length} title={files.made.files.length === 1 ? '1 file Mobius made or changed' : `${files.made.files.length} files Mobius made or changed`} current={files.place.kind === 'made'} onSelect={() => files.setPlace({ kind: 'made' })} />
      </SidebarSection>
      {/* The Trash last, on its own, as Finder and Explorer keep it. */}
      {files.can.trash && (
        <ul role="list" className="ui-side-list files-side-trash" aria-label="Trash">
          <SidebarRow icon={placeIcon('trash')} label="Trash" current={files.place.kind === 'trash'} onSelect={() => files.setPlace({ kind: 'trash' })} />
        </ul>
      )}
    </AppSidebar>
  );
}

/** A group header's +: adds a place to that group (a folder on this computer, a drive). Seen on the header's hover. */
function AddPlace({ label, title, pressed, onAdd }: { label: string; title: string; pressed?: boolean; onAdd: () => void }) {
  return (
    <button type="button" className="strip-btn" aria-label={label} title={title} aria-pressed={pressed} onClick={onAdd}>
      <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 5v10M5 10h10" /></svg>
    </button>
  );
}

/** A synced folder's glyph, after its name. */
function syncTrail(files: FilesState, folder: string): ReactNode {
  const pair = files.sync.pairs.find((p) => p.folder === folder);
  return pair ? <SyncGlyph line={files.sync.line(pair)} drive={files.sync.driveName(pair.drive)} /> : undefined;
}

/** Drives: the person's own servers, each a row to open; a workspace file dropped on one is copied to its top. */
/**
 * The rows for drives, or (`local`) for folders on this computer, which sit under This computer as Explorer's Quick
 * access does. A local folder taken off the list stays on the disk; a drive taken off forgets its password.
 */
function DriveRows({ files, local = false }: { files: FilesState; local?: boolean }) {
  const drives = files.drives;
  const shown = drives.accounts.filter((a) => isPlace(a) === local);
  const [menu, setMenu] = useState<{ id: string; name: string; x: number; y: number } | null>(null);
  const [removing, setRemoving] = useState<{ id: string; name: string } | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const here = files.place.kind === 'drive' ? files.place.drive : null;
  const drop = (id: string): SidebarRowDrop<HTMLElement> | undefined => {
    const path = files.dragging;
    if (!path || !drives.canCopy) return undefined;
    return {
      'data-drop': over === id || undefined,
      onDragOver: (e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; if (over !== id) setOver(id); },
      onDragLeave: (e) => { if (over === id && !e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(null); },
      onDrop: (e) => { e.preventDefault(); setOver(null); void drives.upload(id, path, ''); },
    };
  };
  return (
    <>
      {shown.map((a) => (
        <SidebarRow key={a.id} icon={local ? <FileIcon path={a.name} type="folder" size="side" /> : placeIcon('drive')} label={a.name} title={a.url} current={here === a.id}
          onSelect={() => files.setPlace({ kind: 'drive', drive: a.id, path: '' })} drop={drop(a.id)}
          onContextMenu={(e) => { e.preventDefault(); setMenu({ id: a.id, name: a.name, x: e.clientX, y: e.clientY }); }} />
      ))}
      {menu && <PointMenu x={menu.x} y={menu.y} label={menu.name} entries={[
        { label: 'Open', run: () => files.setPlace({ kind: 'drive', drive: menu.id, path: '' }) },
        { label: local ? 'Remove from this computer…' : 'Remove drive…', danger: true, separated: true, run: () => setRemoving({ id: menu.id, name: menu.name }) },
      ]} onClose={() => setMenu(null)} />}
      <Confirm open={removing !== null} title={`Remove “${removing?.name ?? ''}”?`}
        description={local ? 'Files stops showing it. The folder and its files stay on this computer as they are.' : 'Files stops showing it and forgets its password. Everything on the server stays as it is.'}
        action={local ? 'Remove' : 'Remove drive'} onCancel={() => setRemoving(null)} onConfirm={() => { const r = removing; setRemoving(null); if (r) void drives.remove(r.id); }} />
    </>
  );
}

/** Info (right, hidden until asked for): what the picked file or folder is, or the open folder when nothing is picked. */
type FilesLook = 'list' | 'grid' | 'columns';
const VIEW_KEY = 'mobius.files.view';
/** The look the person chose, or null while they chose none. */
const readView = (): FilesLook | null => { try { const v = window.localStorage.getItem(VIEW_KEY); return v === 'grid' || v === 'columns' || v === 'list' ? v : null; } catch { return null; } };

/**
 * One column of Finder's column view that is not the open folder's: a folder on the way down to it (the one below
 * marked), or the chosen folder's contents after it. Choosing a row opens its folder with that row chosen.
 */
function FolderColumn({ folder, chosen, sort, tags, onChoose }: { folder: string; chosen: string | null; sort: FilesSort; tags: Tagged; onChoose: (path: string) => void }) {
  const [entries, setEntries] = useState<FileEntry[] | null>(null);
  useEffect(() => {
    let live = true;
    void window.mobius.files?.list(folder).then((got) => { if (live) setEntries('entries' in got ? got.entries : []); }).catch(() => { if (live) setEntries([]); });
    return () => { live = false; };
  }, [folder]);
  const join = (name: string) => (folder ? `${folder}/${name}` : name);
  return (
    <div className="files-column" role="list" aria-label={folder ? (folder.includes('/') ? folder.slice(folder.lastIndexOf('/') + 1) : folderName(folder)) : 'Workspace'}>
      {sortEntries(entries ?? [], sort, folder).map((e) => {
        const path = join(e.name);
        const label = e.type === 'folder' && path === e.name ? folderName(e.name) : e.name;
        return (
          <button key={e.name} type="button" role="listitem" className="files-row files-column-row" aria-current={path === chosen ? 'true' : undefined} aria-label={label} title={path}
            onClick={() => onChoose(path)}>
            <FileIcon path={path} type={e.type} /><span className="files-label">{label}</span><TagDots tags={tags[path]?.tags} />
            {e.type === 'folder' && <span className="files-column-more" aria-hidden="true">›</span>}
          </button>
        );
      })}
    </div>
  );
}
/** A row's colour tags, as Finder shows them: small overlapping dots after the name. */
function TagDots({ tags }: { tags: readonly TagColour[] | undefined }) {
  if (!tags?.length) return null;
  const names = tags.map((t) => tagOf(t).name).join(', ');
  return <span className="files-tags" role="img" aria-label={`Tags: ${names}`} title={names}>{tags.map((t) => <Dot key={t} color={tagOf(t).tone} />)}</span>;
}
/** A grid tile: what is inside the file, drawn small once it is on screen (FilesRecent's Look), or a folder's icon. */
function FileTile({ path, type, modified }: { path: string; type: FileEntry['type']; modified: number | null | undefined }) {
  return <span className="files-tile" data-app={appOf(path) ?? undefined} aria-hidden="true">{type === 'file' && window.mobius.files?.peek ? <Look path={path} modified={modified ?? 0} /> : <FileIcon path={path} type={type} />}</span>;
}

/** Space's look at a file, over the list: Markdown drawn, other text as it is, a picture fitted; Space or Esc closes. */
function FilePeekView({ path, onClose, onOpen, inApp }: { path: string; onClose: () => void; /** Left out when no app of Mobius's opens it: the preview is all there is. */ onOpen?: () => void; /** The app it opens in, for a file kept in no app's folder. */ inApp?: string | undefined }) {
  const [peek, setPeek] = useState<FilePeek | null>(null);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let live = true;
    setPeek(null);
    void lookAt(path).then((got) => { if (live) setPeek(got); }).catch(() => undefined);
    return () => { live = false; };
  }, [path]);
  useEffect(() => { box.current?.focus(); }, []);
  const name = path.slice(path.lastIndexOf('/') + 1);
  return (
    <div className="files-peek-scrim" onPointerDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={box} className="files-peek" role="dialog" aria-label={`Preview of ${name}`} tabIndex={-1}
        onKeyDown={(e) => { if (e.key === ' ' || e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose(); } else if (e.key === 'Enter') { e.preventDefault(); onOpen?.(); } }}>
        <header className="files-peek-head">
          <FileIcon path={path} type="file" />
          <span className="files-peek-name">{name}</span>
          {onOpen && <Button kind="quiet" onClick={onOpen}>{inApp ? `Open in ${inApp}` : 'Open'}</Button>}
          <IconButton label="Close preview" icon={<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 5l10 10M15 5 5 15" /></svg>} onClick={onClose} />
        </header>
        <div className="files-peek-body"><PeekBody peek={peek} name={name} rest="The rest is in the file. Press Enter to open it." /></div>
      </div>
    </div>
  );
}

/** A PDF's first page; what follows is a press of Enter away. */
function FirstPage({ pdf, name }: { pdf: string; name: string }) {
  const [src, setSrc] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    setSrc(undefined);
    void firstPage(pdf, 1400).catch(() => null).then((got) => { if (live) setSrc(got); });
    return () => { live = false; };
  }, [pdf]);
  if (src === undefined) return null;
  return src ? <img src={src} alt={`The first page of ${name}`} /> : <p className="files-peek-none">This PDF cannot be shown here. Press Enter to open it.</p>;
}

/** A file as Space shows it: Markdown drawn, other text as it is, a picture fitted, or why there is nothing to show. */
export function PeekBody({ peek, name, rest }: { peek: FilePeek | null; name: string; rest: string }) {
  if (peek === null) return null;
  return (
    <>
      {peek.kind === 'image' ? <img src={peek.src} alt={name} />
        : peek.kind === 'pdf' ? <FirstPage pdf={peek.src} name={name} />
        : peek.kind === 'text' ? (peek.markdown ? <div className="files-peek-md"><RichText text={peek.text} /></div> : <pre className="files-peek-text">{peek.text}</pre>)
        : <p className="files-peek-none">{peek.reason}</p>}
      {peek.kind === 'text' && peek.cut && <p className="files-peek-none">{rest}</p>}
    </>
  );
}

/**
 * A file beside any app (docs/design/pieces.md, round 7): what Space shows of it in Files, read again after each step
 * of a turn that changes files and when the window comes back to the front. Read only; it opens in its app from the
 * piece's header.
 */
export function FilePiece({ path }: { path: string }) {
  const [peek, setPeek] = useState<FilePeek | null>(null);
  useEffect(() => {
    let live = true;
    let n = 0;
    const read = () => {
      const mine = ++n;
      void window.mobius.files?.peek?.(path).then((got) => { if (live && mine === n) setPeek(got); }).catch(() => undefined);
    };
    read();
    const changed = (e: Event) => { if ((e as CustomEvent<TurnFiles>).detail.files.includes(path)) read(); };
    window.addEventListener(TURN_FILES_EVENT, changed);
    window.addEventListener(KEPT_EVENT, read);
    window.addEventListener('focus', read);
    return () => { live = false; window.removeEventListener(TURN_FILES_EVENT, changed); window.removeEventListener(KEPT_EVENT, read); window.removeEventListener('focus', read); };
  }, [path]);
  if (peek === null) return <ul className="notes-loading" aria-hidden="true"><li /><li /></ul>;
  return <div className="file-piece"><PeekBody peek={peek} name={path.slice(path.lastIndexOf('/') + 1)} rest="The rest is in the file: open it to read on." /></div>;
}

function FileInfo({ entry, here, count, onOpen, onCopyPath }: { entry: (FileEntry & { path: string }) | null; here: string; count: number; onOpen?: () => void; onCopyPath: (path: string) => void }) {
  const path = entry ? entry.path : here;
  const name = entry ? entry.name : (here.split('/').pop() || 'Workspace');
  const facts: [string, string][] = entry
    ? [['Kind', fileKind(entry.path, entry.type)], ...(entry.type === 'file' ? [['Size', size(entry.bytes)] as [string, string]] : []), ['Modified', entry.modified ? new Date(entry.modified).toLocaleString() : '—'], ['Where', entry.path.includes('/') ? entry.path.slice(0, entry.path.lastIndexOf('/')) : 'Workspace']]
    : [['Kind', 'Folder'], ['Holds', count === 1 ? '1 item' : `${count} items`], ['Where', here || 'Workspace']];
  return (
    <div className="files-info" aria-label={`About ${name}`}>
      <div className="files-info-head"><FileIcon path={path || 'workspace'} type={entry?.type ?? 'folder'} /><strong>{name}</strong></div>
      <dl className="files-info-facts">{facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      <div className="files-info-actions">
        {entry && onOpen && <Button kind="quiet" onClick={onOpen}>Open</Button>}
        {path && <Button kind="quiet" onClick={() => onCopyPath(path)}>Copy path</Button>}
      </div>
    </div>
  );
}

/** Info for several picked rows, as Finder's Get Info on many: how many, of what, and how big the files are together. */
function PickedInfo({ rows }: { rows: readonly (FileEntry & { path: string })[] }) {
  const folders = rows.filter((r) => r.type === 'folder').length;
  const fileRows = rows.filter((r) => r.type === 'file');
  const bytes = fileRows.reduce((sum, r) => sum + (r.bytes ?? 0), 0);
  const facts: [string, string][] = [
    ['Picked', `${rows.length} items`],
    ...(folders > 0 ? [['Folders', String(folders)] as [string, string]] : []),
    ...(fileRows.length > 0 ? [['Files', `${fileRows.length}, ${size(bytes)} together`] as [string, string]] : []),
  ];
  return (
    <div className="files-info" aria-label={`About ${rows.length} items`}>
      <div className="files-info-head"><FileIcon path="workspace" type="folder" /><strong>{rows.length} items</strong></div>
      <dl className="files-info-facts">{facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
    </div>
  );
}

/** A folder's size, as Finder says it: how many things it holds. Blank when that is not known. */
const itemCount = (n: number | undefined) => (n === undefined ? '' : n === 1 ? '1 item' : `${n} items`);

/** Explorer on Windows and Linux file managers alike say Explorer-ish words; Finder on a Mac. */
const SHOW_IN = typeof navigator !== 'undefined' && /Mac/i.test(navigator.platform) ? 'Show in Finder' : 'Show in Explorer';


const FILES_TABS = [{ id: 'home', label: 'Home', key: 'H' }] as const;
function FilesTabs() {
  useToolbarTabs(FILES_TABS);
  return null;
}
/** The right-click menu's entries that also sit in the bar while one thing is picked. */
const BAR_ACTIONS = /^(Open|Rename|Duplicate|Copy path|Show in Finder|Show in Explorer|Move to Trash)$/;

/** Where a search looks, as Finder's "Search: This Mac | folder": the folder open, or the whole workspace. */
function SearchScope({ files }: { files: FilesState }) {
  return (
    <div className="files-scope" role="radiogroup" aria-label="Search in">
      <span className="files-scope-label">Search</span>
      <button type="button" role="radio" className="files-scope-btn" aria-checked={!files.everywhere} onClick={() => files.setEverywhere(false)}>{files.place.kind === 'folder' ? (files.place.path ? placeName(files.place.path) : files.top) : 'This folder'}</button>
      <button type="button" role="radio" className="files-scope-btn" aria-checked={files.everywhere} onClick={() => files.setEverywhere(true)}>Everywhere</button>
    </div>
  );
}

/** Back, Forward and (in a folder) New folder, in the toolbar: Files has no bar of its own above the list. */
/** List, grid or columns, as Finder and Drive switch: one control. */
function ViewChoice({ now, set, columns = true }: { now: FilesLook; set: (v: FilesLook) => void; columns?: boolean }) {
  return (
    <span className="seg files-view" role="radiogroup" aria-label="View">
      {LOOKS.filter(([id]) => columns || id !== 'columns').map(([id, label, d]) => <button key={id} type="button" role="radio" className="seg-btn" aria-checked={now === id} title={id === 'columns' ? 'In columns' : `As a ${id}`} aria-label={label} onClick={() => set(id)}><svg viewBox="0 0 20 20" aria-hidden="true"><path d={d} /></svg></button>)}
    </span>
  );
}

function FilesTools({ files, onNewFolder, children, ...bar }: { files: FilesState; children?: ReactNode } & FilesBarParts) {
  const one = useOneBar();
  const [goTo, setGoTo] = useState(false);
  const goBtn = useRef<HTMLButtonElement>(null);
  // Ctrl+Shift+G, as Finder's Go to Folder: only while Files' tools are in the toolbar.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.shiftKey && !e.altKey && e.key.toLowerCase() === 'g' && goBtn.current?.isConnected && [...document.querySelectorAll<HTMLElement>('.files-page')].some((el) => el.offsetParent !== null) && !e.defaultPrevented) { e.preventDefault(); setGoTo(true); } };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  if (one) return <FilesBar files={files} shownAs={folderName} onNewFolder={onNewFolder} {...bar} />;
  return (
    <ToolbarControls label="Files">
      {goTo && <GoToFolderDialog here={files.place.kind === 'folder' ? files.place.path : ''} shownAs={folderName} onGo={(path) => { setGoTo(false); files.setPlace({ kind: 'folder', path }); }} onClose={() => setGoTo(false)} />}
      <button type="button" className="strip-btn files-tool" aria-label="Back" title="Back (Alt+Left)" disabled={!files.canBack} onClick={files.back}><svg viewBox="0 0 20 20" aria-hidden="true">{GLYPH.back}</svg></button>
      <button type="button" className="strip-btn files-tool" aria-label="Forward" title="Forward (Alt+Right)" disabled={!files.canForward} onClick={files.forward}><svg viewBox="0 0 20 20" aria-hidden="true">{GLYPH.forward}</svg></button>
      {onNewFolder && <button type="button" className="strip-btn bar-tool-btn files-tool" aria-label="New folder" title="New folder (Ctrl+Shift+N)" onClick={onNewFolder}><svg viewBox="0 0 20 20" aria-hidden="true">{GLYPH.newFolder}</svg><span>New folder</span></button>}
      <button ref={goBtn} type="button" className="strip-btn files-tool" aria-label="Go to folder" title="Go to folder (Ctrl+Shift+G): type where" onClick={() => setGoTo(true)}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 6.5V15h14V8H9.5L8 6.5zM10 11.5h4.5M12.5 9.5l2 2-2 2" /></svg></button>
      {children}
    </ToolbarControls>
  );
}

/** A thing in the list: one of the open folder's, or (on All files with the Desk on) a late one from anywhere. */
type FileRow = FileEntry & { path: string; title?: string };
const oneFolder = (paths: readonly string[]): boolean => paths.every((p) => parentOf(p) === parentOf(paths[0]!));
/** Files from many folders in the chosen order; `sortEntries` reads a file's kind from the one folder it is given. */
const sortFiles = (files: readonly FileRow[], sort: FilesSort): FileRow[] => {
  const kinds = [...files].sort((a, b) => (sort.down ? -1 : 1) * fileKind(a.path, a.type).localeCompare(fileKind(b.path, b.type)));
  return sort.by === 'kind' ? kinds : sortEntries(files, sort, '') as FileRow[];
};

/** Files' page and, with the Desk on, the one field at its foot. */
export function FilesPage(props: { files: FilesState; onOpenFile: (path: string) => void; onAsk?: ((prompt: string) => void) | undefined }) {
  const { files } = props, noSide = useNoSide(), { setTop } = files;
  useEffect(() => { setTop(noSide ? 'All files' : 'Workspace'); }, [noSide, setTop]);
  const folder = files.place.kind === 'folder';
  return <>
    <FilesView {...props} />
    {noSide && files.available && files.place.kind !== 'add-drive' && <FilesFind label={folder ? 'Find a file' : files.place.kind === 'drive' ? 'Search this folder' : findLabel(files)}
      example={folder && files.can.find ? 'Find any file, like “budget pdf”' : files.place.kind === 'drive' ? 'Search this folder' : findLabel(files)} value={files.query}
      // Words typed here look through everything; what narrows a folder (Show in folder) stays in that folder.
      onChange={(v) => { if (folder && files.can.find && !files.query) files.setEverywhere(true); files.setQuery(v); }} onPath={() => goToTyped(files)} />}
  </>;
}

/** The open folder of the drive, or Made by Mobius. Click selects, double-click or Enter opens: files open in their own app. */
function FilesView({ files, onOpenFile, onAsk }: { files: FilesState; onOpenFile: (path: string) => void; onAsk?: ((prompt: string) => void) | undefined }) {
  const one = useOneBar();
  const [peeking, setPeeking] = useState<string | null>(null);
  /** Finder's tag row: each colour, ticked when everything chosen wears it; choosing one puts it on them all or takes it off. */
  const tagEntries = (items: readonly { path: string; folder: boolean }[]): MenuEntry[] => TAGS.map((t, i) => ({
    label: t.name, icon: <Dot color={t.tone} />, separated: i === 0, checked: items.length > 0 && items.every((x) => files.tags[x.path]?.tags.includes(t.id)),
    run: () => files.tagAll(items, t.id),
  }));
  const noSide = useNoSide();
  const [chosenView, setView] = useState<FilesLook | null>(readView);
  const view: FilesLook = chosenView ?? (noSide ? 'grid' : 'list');
  /** With the Desk on, the grid is pictures standing on a line (FilesDesk.tsx). */
  const pictures = noSide && view === 'grid';
  const changeView = (v: FilesLook) => { setView(v); try { window.localStorage.setItem(VIEW_KEY, v); } catch { /* kept for now */ } };
  // The row the keyboard is on, and every row picked with it (Ctrl+click, Shift+click, Shift+arrows, Ctrl+A), as in
  // Explorer and Finder. A plain click or arrow picks just the one row.
  const [selected, setOne] = useState<string | null>(null);
  const [picked, setPicked] = useState<ReadonlySet<string>>(() => new Set());
  const anchor = useRef<string | null>(null);
  // What was typed to go to a name, and when (a pause of a second starts again).
  const typed = useRef({ text: '', at: 0 });
  const setSelected = (path: string | null) => { setOne(path); setPicked(path ? new Set([path]) : new Set()); anchor.current = path; };
  const [menu, setMenu] = useState<{ path: string; type: FileEntry['type']; x: number; y: number } | null>(null);
  // Share… on a folder, through the person's Mobius server; what is shared is read again each time a menu opens.
  const sharing = useFolderSharing();
  const menuOpen = !!menu;
  useEffect(() => { if (menuOpen) void sharing.reload(); }, [menuOpen]); // eslint-disable-line react-hooks/exhaustive-deps
  const [renaming, setRenaming] = useState<string | null>(null);
  /** The picked items being renamed together (Rename N Items…). */
  const [renamingMany, setRenamingMany] = useState<string[] | null>(null);
  const [foundAt, setFoundAt] = useState<{ entry: FoundEntry; x: number; y: number } | null>(null);
  const adding = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  // A box dragged over items picks them. Columns open a folder as soon as it is picked, so there it stays off.
  const boxing = useBoxSelect({
    list: listRef, picked, off: view === 'columns',
    onPick: (paths) => { setPicked(new Set(paths)); setOne(paths.at(-1) ?? null); anchor.current = paths[0] ?? null; },
    onClear: () => setSelected(null),
    onDone: () => listRef.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.focus({ preventScroll: true }),
  });
  const here = files.place.kind === 'folder' ? files.place.path : '';
  useArrivals(listRef, `${files.listedFor} ${view} ${files.query}`, files.arrived, view === 'grid' ? 'card' : 'row', (root, path) => root.querySelector(`[data-path="${CSS.escape(path)}"]`));
  useEffect(() => { setSelected(null); setRenaming(null); }, [files.place]); // eslint-disable-line react-hooks/exhaustive-deps
  // Alt+Left and Alt+Right go Back and Forward, as in Explorer and a browser.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.shiftKey && (e.key === 'N' || e.key === 'n') && files.place.kind === 'folder' && files.can.change) { e.preventDefault(); void startNewFolder(); return; }
      const t = e.target as HTMLElement | null;
      const typing = Boolean(t && (t.isContentEditable || t.tagName === 'INPUT' || t.tagName === 'TEXTAREA'));
      // Paste works in the folder open even when the list is empty or does not have the keyboard (the list handles
      // its own first).
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && (e.key === 'v' || e.key === 'V') && !e.defaultPrevented && !typing && files.clip && files.place.kind === 'folder') {
        e.preventDefault(); void files.paste(here).then(pickMade); return;
      }
      if (!e.altKey || e.ctrlKey || e.metaKey) return;
      // Typing keeps Alt+arrows for moving by word.
      if (typing) return;
      if (e.key === 'ArrowLeft') { e.preventDefault(); files.back(); }
      if (e.key === 'ArrowRight') { e.preventDefault(); files.forward(); }
      // Alt+Up goes up a folder, as in Explorer.
      if (e.key === 'ArrowUp' && files.place.kind === 'folder' && here) { e.preventDefault(); cameFrom.current = here; files.setPlace({ kind: 'folder', path: here.includes('/') ? here.slice(0, here.lastIndexOf('/')) : '' }); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });
  // The picked row, for the bar's Selection group: none while several are picked or a name is being typed.
  const pickedRowOf = () => (picked.size <= 1 && selected ? rows.find((r) => r.path === selected) ?? null : null);
  // With the Desk on, All files starts with what was worked on lately, then the folders, then the rest, newest first
  // until an order is chosen. The rest is the older of the latest files, and any other file at the top.
  const home = noSide && files.place.kind === 'folder' && here === '' && view !== 'columns' && !files.query.trim();
  const { ref: widthRef, across: perLine } = useAcross(noSide);
  const recents = useLately(home, files.entries);
  const latest = useMemo<readonly FoundEntry[]>(() => (home ? (recents ?? []).slice(0, perLine) : []), [home, recents, perLine]);
  const order: FilesSort = home && !files.sorted ? { by: 'modified', down: true } : files.sort;
  const rows = useMemo<FileRow[]>(() => {
    const q = files.query.trim().toLowerCase();
    const join = (name: string) => (here ? `${here}/${name}` : name);
    const listed: FileRow[] = sortEntries(files.entries.filter((e) => !q || e.name.toLowerCase().includes(q)), home && !files.sorted ? { by: 'name', down: false } : files.sort, here).map((e) => ({ ...e, path: join(e.name) }));
    if (!home) return listed;
    const had = new Set(latest.map((e) => e.path));
    const loose = listed.filter((e) => e.type === 'file' && !had.has(e.path));
    const also = new Set(loose.map((e) => e.path));
    const older = (recents ?? []).slice(perLine, 40).filter((e) => !also.has(e.path));
    return [...latest, ...listed.filter((e) => e.type === 'folder'), ...sortFiles([...loose, ...older], order)];
  }, [files.entries, files.query, files.sort, files.sorted, here, home, latest, recents, perLine]); // eslint-disable-line react-hooks/exhaustive-deps
  // An app's own folder is shown by the app's name, as in the sidebar ("Music", not "studio"); in pictures, work goes by
  // what its app calls it, as in Recents. A document goes by its file, so a new name typed here is the name seen.
  const called = (e: FileRow): string => (e.type === 'folder' && e.path === e.name ? folderName(e.name) : e.type === 'file' && (pictures || latest.some((x) => x.path === e.path)) ? shownName(/\.md$/i.test(e.name) ? { name: e.name, path: e.path, type: e.type } : e as FoundEntry) : e.name);
  const pickedRow = pickedRowOf();
  // The same for the one-row bar, which also serves several picked at once.
  const chosenRow = renaming ? null : pickedRow ?? (picked.size > 1 ? rows.find((r) => picked.has(r.path)) ?? null : null);
  // Opening Files, or going into or out of a folder, leaves the keyboard on the list (as in Explorer and Finder), so
  // the arrows, Enter and Backspace work at once; never taken from something else that has it.
  const cameFrom = useRef<string | null>(null);
  /** In columns: a row of another column chosen, as Finder does it here: its folder opens with that row picked. */
  const chooseIn = (path: string) => { cameFrom.current = path; files.setPlace({ kind: 'folder', path: parentOf(path) }); };
  const chosenFolder = view === 'columns' && picked.size <= 1 && selected ? (rows.find((r) => r.path === selected && r.type === 'folder')?.path ?? null) : null;
  // Columns scroll to show the open folder's, the last, as Finder's do.
  const columnsRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => { const el = columnsRef.current; if (el && view === 'columns') el.scrollLeft = el.scrollWidth; }, [view, here, files.loading, chosenFolder]);
  // Before any early return below: a hook after one would break the other places (Trash, a drive, Made by Mobius).
  const listShown = files.available && files.place.kind === 'folder' && !files.problem && !files.loading && rows.length > 0 && !(home && recents === null);
  useEffect(() => {
    // Nothing has it: the page itself, or the stage an app opened from Ctrl+K hands the keyboard to.
    const on = document.activeElement;
    // Back out of a folder (or a row chosen in another column), the keyboard is on that row: once this folder is listed.
    if (cameFrom.current && listShown && files.listedFor === here) {
      const back = rows.find((r) => r.path === cameFrom.current);
      cameFrom.current = null;
      if (back) { setSelected(back.path); listRef.current?.querySelector<HTMLElement>(`[data-path="${CSS.escape(back.path)}"]`)?.focus({ preventScroll: true }); return; }
    }
    if (!listShown || (on && on !== document.body && !on.matches('main.stage'))) return;
    listRef.current?.querySelector<HTMLElement>('[role=row][tabindex="0"]')?.focus({ preventScroll: true });
  }, [listShown, here, rows[0]?.path, files.listedFor]);
  useUndoKeys('.files-page', files.undoLast, () => undefined);
  // The folder whose sync is about to be stopped. Before the return below, as every hook must be.
  const [stopping, setStopping] = useState<string | null>(null);
  if (!files.available) return <section className="skills-page empty" aria-label="Files"><p className="note-empty">Files are not available here.</p></section>;
  const proposed = new Set(files.made.files);
  const open = (path: string, type: FileEntry['type']) => {
    if (type === 'folder') files.setPlace({ kind: 'folder', path });
    // A file no app keeps (a render beside a CAD part, anything in Downloads) is looked at here. A Word, Excel or
    // PowerPoint file has nothing to look at, so it opens at once.
    else if (!ownerOf(path) && !/\.(docx|xls[xm]|pptx|[ct]sv)$/i.test(path) && !path.startsWith('pages/') && window.mobius.files?.peek) setPeeking(path);
    else onOpenFile(path);
  };
  const peekView = peeking && <FilePeekView path={peeking} onClose={() => { setPeeking(null); listRef.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.focus(); }} inApp={ownerOf(peeking) ? undefined : appForFile(peeking)?.name}
    {...(ownerOf(peeking) || appForFile(peeking) ? { onOpen: () => { setPeeking(null); onOpenFile(peeking); } } : {})} />;
  // An app's own folder (notes/, docs/...) holds that app: it can be opened, never renamed or thrown away from here.
  const fixed = (path: string) => !path.includes('/') && appOf(path) !== null;
  const changeable = (path: string) => files.can.change && !fixed(path);
  // What Mobius made waits where it is until the person keeps or discards it, so Keep and Discard still find it.
  const movable = (path: string) => changeable(path) && files.can.move && !files.made.files.some((f) => f === path || f.startsWith(`${path}/`));
  /** What an action takes: every picked row when the one acted on is among them, else just that one. */
  const chosenWith = (path: string): string[] => (picked.has(path) && picked.size > 1 ? rows.filter((r) => picked.has(r.path)).map((r) => r.path) : [path]);
  const trash = (paths: string[]) => { const ok = paths.filter(changeable); if (ok.length === 0) return; setSelected(null); void files.trash(ok); };
  const cutAll = (paths: string[]) => { const ok = paths.filter(movable); if (ok.length > 0) files.setClip({ paths: ok, mode: 'cut' }); };
  const copyAll = (paths: string[]) => { if (files.can.copy && paths.length > 0) { files.setClip({ paths, mode: 'copy' }); copyForPaste(paths); } };
  /** Email…: a new message in Mail with them on it, as other people can open them. Nothing is sent. */
  const emailEntry = (items: readonly { path: string; folder: boolean }[]): MenuEntry[] => (window.mobius.files?.copyOut && window.mobius.mail?.attach && items.every((i) => !i.folder && goesOut(i.path))
    ? [{ label: 'Email…', run: () => emailFile({ files: items.map((i) => i.path), file: '', title: '' }) }] : []);
  /** After Paste or Duplicate, what was made is picked, the keyboard on the first of it. */
  const pickMade = (made: string[]) => {
    const inHere = made.filter((p) => parentOf(p) === here);
    if (inHere.length === 0) return;
    setOne(inHere[0]!); setPicked(new Set(inHere)); anchor.current = inHere[0]!;
  };
  const duplicate = (paths: string[]) => { if (files.can.copy && paths.length > 0) void files.copyAll(paths, null).then(pickMade); };
  const copyPath = (path: string) => void navigator.clipboard?.writeText(path).catch(() => undefined);
  const clipName = files.clip ? (files.clip.paths.length === 1 ? `“${files.clip.paths[0]!.split('/').pop()}”` : `${files.clip.paths.length} items`) : '';
  const menuItems = (path: string, type: FileEntry['type']): MenuEntry[] => {
    const all = chosenWith(path);
    const many = all.length > 1;
    const typed = all.map((p) => ({ path: p, folder: (p === path ? type : rows.find((r) => r.path === p)?.type) === 'folder' }));
    return [
    ...(many ? [] : [{ label: 'Open', keys: 'Enter', run: () => open(path, type) }]),
    ...(!many && changeable(path) ? [{ label: 'Rename', keys: 'F2', run: () => setRenaming(path) }] : []),
    ...(many && all.every(changeable) && oneFolder(all) ? [{ label: `Rename ${all.length} Items…`, keys: 'F2', run: () => setRenamingMany(all) }] : []),
    ...(all.some(movable) ? [{ label: many ? `Cut ${all.length} Items` : 'Cut', keys: 'Ctrl+X', run: () => cutAll(all) }] : []),
    ...(files.can.copy ? [{ label: many ? `Copy ${all.length} Items` : 'Copy', keys: 'Ctrl+C', run: () => copyAll(all) }] : []),
    ...(files.can.copy ? [{ label: 'Duplicate', keys: 'Ctrl+D', run: () => duplicate(all) }] : []),
    ...(files.can.zip && files.place.kind === 'folder' ? [{ label: many ? `Compress ${all.length} Items` : 'Compress', run: () => void files.compress(all, oneFolder(all) ? parentOf(all[0]!) : here).then((made) => { if (made) pickMade([made]); }) }] : []),
    ...(!many && files.can.zip && type === 'file' && /\.zip$/i.test(path) ? [{ label: 'Extract', run: () => void files.extract(path).then((made) => { if (made) pickMade([made]); }) }] : []),
    ...(!many && type === 'folder' ? [{ label: files.favourites.includes(path) ? 'Remove from Favorites' : 'Add to Favorites', run: () => files.toggleFavourite(path) }] : []),
    ...(!many && type === 'folder' && files.clip && files.clip.paths.some((c) => files.clip!.mode === 'copy' || canMoveInto(c, path)) ? [{ label: `${files.clip.mode === 'cut' ? 'Move' : 'Paste'} ${clipName} Here`, run: () => void files.paste(path) }] : []),
    ...(many ? [] : [{ label: 'Copy path', keys: 'Ctrl+Shift+C', run: () => copyPath(path) }]),
    ...(!many && type === 'file' && files.place.kind === 'folder' && window.mobius.files?.peek ? [{ label: 'Show beside', run: () => showPiece('files.file', path) }] : []),
    // A copy of a drive's file goes back over it, as long as no one has changed it there since.
    ...(!many && type !== 'folder' && files.drives.canSaveBack && linkOf(path) ? [{ label: `Save back to ${files.drives.nameOfDrive(linkOf(path)!.drive)}`, run: () => void files.drives.saveBack(path) }] : []),
    ...emailEntry(typed),
    ...(!many && files.can.show ? [{ label: SHOW_IN, run: () => files.show(path) }] : []),
    ...tagEntries(typed),
    ...(onAsk ? [{ label: 'Ask Mobius about this', separated: true, run: () => onAsk(many ? `Tell me about these: ${all.join(', ')}.` : type === 'folder' ? `What is in the folder ${path}/?` : `Tell me about ${path}.`) }] : []),
    ...(!many && type === 'folder' && files.place.kind === 'folder' ? sharing.entries(path) : []),
    ...(!many && type === 'file' && files.place.kind === 'folder' ? sharing.fileEntries(path) : []),
    ...(!many && type === 'folder' ? syncItems(path) : []),
    ...(all.some(changeable) ? [{ label: many ? `Move ${all.length} items to Trash` : 'Move to Trash', keys: 'Delete', danger: true, separated: true, run: () => trash(all) }] : []),
  ];
  };
  // Sync: pair a folder with a drive folder, or pause, sync now and stop a paired one.
  const syncItems = (path: string): MenuEntry[] => {
    if (!files.sync.available) return [];
    const pair = files.sync.pairs.find((p) => p.folder === path);
    if (pair) {
      return [
        { label: pair.paused ? 'Resume syncing' : 'Pause syncing', separated: true, run: () => void files.sync.pause(pair, !pair.paused) },
        { label: 'Sync now', run: () => void files.sync.syncNow(pair) },
        { label: 'Stop syncing…', run: () => setStopping(pair.id) },
      ];
    }
    return files.drives.accounts.some((a) => !isPlace(a)) && files.sync.canPair(path) ? [{ label: 'Sync with a drive…', separated: true, run: () => files.setSyncDialog({ kind: 'pair', folder: path }) }] : [];
  };
  const startNewFolder = async () => {
    const path = await files.newFolder();
    if (path) { setSelected(path); setRenaming(path); }
  };
  /** Many names at once; names swapped among them go by a passing name first, so none lands on another. */
  const renameMany = async (paths: string[], names: string[]) => {
    const olds = paths.map((p) => (p.split('/').pop() ?? '').toLowerCase());
    let now = [...paths];
    if (names.some((n, i) => olds.some((o, j) => j !== i && o === n.toLowerCase()))) {
      for (let i = 0; i < now.length; i++) {
        const passing = await files.rename(now[i]!, `Renaming ${Date.now().toString(36)} ${i}`);
        if (!passing) return;
        now = now.map((p, j) => (j === i ? passing : p));
      }
    }
    const made: string[] = [];
    for (let i = 0; i < now.length; i++) {
      if (now[i]!.split('/').pop() === names[i]) { made.push(now[i]!); continue; }
      const to = await files.rename(now[i]!, names[i]!);
      if (to) made.push(to);
    }
    pickMade(made);
  };
  const finishRename = async (path: string, name: string) => {
    setRenaming(null);
    if (!name.trim() || name.trim() === path.split('/').pop()) return;
    const to = await files.rename(path, name.trim());
    if (to) setSelected(to);
  };
  const nameCell = (path: string, label: string, name = label) => (renaming === path ? (
    <input className="files-rename" autoFocus aria-label={`New name for ${label}`} defaultValue={name}
      onFocus={(e) => { const dot = name.lastIndexOf('.'); e.currentTarget.setSelectionRange(0, dot > 0 ? dot : name.length); }}
      onClick={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') void finishRename(path, e.currentTarget.value); if (e.key === 'Escape') setRenaming(null); }}
      onBlur={(e) => void finishRename(path, e.currentTarget.value)} />
  ) : <span className="files-label">{label}</span>);
  const herePair = files.place.kind === 'folder' ? pairFor(files.sync.pairs, here) : null;
  const bars = (
    <>
      {files.notice && <p className="field-error files-notice" role="alert">{files.notice} <button type="button" className="review-btn" onClick={files.dismissNotice}>OK</button></p>}
      {files.moved && <UndoToast text={`Moved ${itemsName(files.moved.items.map((i) => i.path))} to ${placeName(files.moved.to)}`} onUndo={() => void files.undoMove()} onDismiss={files.dismissMoved} />}
      {files.copied && <UndoToast text={`Copied ${itemsName(files.copied.paths)} to ${placeName(files.copied.to)}`} onUndo={() => void files.undoCopy()} onDismiss={files.dismissCopied} />}
      {files.added && <UndoToast text={`Added ${itemsName(files.added.paths)} to ${placeName(files.added.to)}`} onUndo={() => void files.undoAdd()} onDismiss={files.dismissAdded} />}
      {files.trashed && <UndoToast text={`Moved ${itemsName(files.trashed.map((t) => t.path))} to the Trash`} onUndo={() => void files.putBack()} onDismiss={files.dismissTrashed} />}
      <DriveBars drives={files.drives} />
      {files.sync.notice && <p className="field-error files-notice" role="alert">{files.sync.notice} <button type="button" className="review-btn" onClick={files.sync.dismissNotice}>OK</button></p>}
      {sharing.problem && <p className="field-error files-notice" role="alert">{sharing.problem} <button type="button" className="review-btn" onClick={sharing.clearProblem}>OK</button></p>}
      {sharing.dialogs}
      {herePair && <SyncConflicts sync={files.sync} pair={herePair} onCompare={files.compare} />}
    </>
  );
  // What sync asks of the person, wherever in Files they are: a pairing, a sign-in, deletes to allow, a stop to confirm.
  const asking = files.sync.pairs.find((p) => p.status.ask);
  const stopPair = files.sync.pairs.find((p) => p.id === stopping);
  const syncLayer = (
    <>
      {files.syncDialog?.kind === 'pair' && <PairDialog sync={files.sync} accounts={files.drives.accounts.filter((a) => !isPlace(a))} folder={files.syncDialog.folder} folderName={placeName(files.syncDialog.folder)} onClose={() => files.setSyncDialog(null)} />}
      {files.syncDialog?.kind === 'signIn' && <SignInDialog sync={files.sync} drive={files.syncDialog.drive} onClose={() => files.setSyncDialog(null)} />}
      {asking && <SyncDeletes sync={files.sync} pair={asking} folderName={placeName(asking.folder)} onClose={() => undefined} />}
      <Confirm open={stopPair !== undefined} title={`Stop syncing ${stopPair ? placeName(stopPair.folder) : ''}?`} description="No files change on either side. Both stay as they are now." action="Stop syncing"
        onCancel={() => setStopping(null)} onConfirm={() => { const p = stopPair; setStopping(null); if (p) void files.sync.remove(p); }} />
      {renamingMany && <RenameManyDialog items={renamingMany.map((p) => ({ name: p.split('/').pop() ?? p, folder: rows.find((r) => r.path === p)?.type === 'folder' }))}
        others={rows.filter((r) => !renamingMany.includes(r.path)).map((r) => r.path.split('/').pop() ?? r.path)}
        onRename={(names) => { const paths = renamingMany; void renameMany(paths, names); }} onClose={() => setRenamingMany(null)} />}
    </>
  );
  const fileMenu = menu && <PointMenu x={menu.x} y={menu.y} label={menu.path.split('/').pop() ?? menu.path} entries={menuItems(menu.path, menu.type)} onClose={() => setMenu(null)} />;

  if (files.place.kind === 'trash') return <TrashPage files={files} bars={bars} />;
  if (files.place.kind === 'add-drive') return <AddDrivePage drives={files.drives} tools={<FilesTools files={files} />} />;
  if (files.place.kind === 'drive') {
    return <DrivePage drives={files.drives} tools={(onNewFolder) => <FilesTools files={files} onNewFolder={onNewFolder} />} sort={files.sort} setSort={files.setSort} query={files.query}
      workspaceDrag={files.dragging} onOpenFile={onOpenFile} onPlace={files.setPlace} />;
  }

  if (files.place.kind === 'made') {
    return (
      <section className="skills-page files-page" aria-label="Made by Mobius">
        <FilesTools files={files} />
        {bars}
        {files.made.files.length === 0 ? (
          <EmptyState icon={GLYPH.made} title="Nothing is waiting" line="What Mobius makes shows here until you keep it." />
        ) : (
          <>
            <div className="files-review" role="group" aria-label="Mobius's change">
              <span>{files.made.files.length === 1 ? 'One file from Mobius' : `${files.made.files.length} files from Mobius`}<WhyThis conversation={files.conversation} /></span>
              {!files.working && <ReviewActions onKeep={files.keep} onDiscard={files.discard} />}
            </div>
            <div className="files-table" role="listbox" aria-label="Made by Mobius">
              {files.made.files.filter((path) => !files.query.trim() || path.toLowerCase().includes(files.query.trim().toLowerCase())).map((path) => {
                const what = describeChange(path);
                return (
                  <div key={path} role="option" tabIndex={-1} aria-selected={selected === path} className="files-row" data-proposed aria-label={`${what.name}, from Mobius`}
                    onClick={() => setSelected(path)} onDoubleClick={() => open(path, 'file')} onKeyDown={(e) => { if (e.key === 'Enter') open(path, 'file'); }}
                    onContextMenu={(e) => { e.preventDefault(); setSelected(path); setMenu({ path, type: 'file', x: e.clientX, y: e.clientY }); }}>
                    <span className="files-cell files-name"><FileIcon path={path} type="file" /><span className="files-label">{what.name}</span></span>
                    <span className="files-cell files-kind">{what.kind}</span>
                    <span className="files-cell files-where">{path.split('/').slice(0, -1).join('/')}</span>
                  </div>
                );
              })}
            </div>
          </>
        )}
        {fileMenu}
        {peekView}
      </section>
    );
  }

  // Recents, and Search everywhere: files from anywhere, each saying where it is. Opening goes to it; Show in
  // Folder goes to its folder with it picked.
  if (files.place.kind === 'recent' || files.place.kind === 'tag' || files.searching) {
    const listing = files.place.kind === 'recent' || files.place.kind === 'tag';
    const q = listing ? files.query.trim().toLowerCase() : '';
    // Recents calls work as its app does; what was searched for or tagged is shown by the name it was found by.
    const called = (e: FoundEntry) => (files.place.kind === 'recent' ? shownName(e) : e.name);
    const list = (files.found ?? []).filter((e) => !q || `${called(e)}\n${e.name}`.toLowerCase().includes(q));
    const label = files.place.kind === 'recent' ? 'Recents' : files.place.kind === 'tag' ? `Tagged ${tagOf(files.place.colour).name}` : 'Found everywhere';
    const foundMenu = (e: FoundEntry): MenuEntry[] => [
      { label: 'Open', keys: 'Enter', run: () => open(e.path, e.type) },
      { label: 'Show in folder', run: () => files.reveal(e.path) },
      ...(files.can.copy ? [{ label: 'Copy', keys: 'Ctrl+C', run: () => copyAll([e.path]) }] : []),
      ...emailEntry([{ path: e.path, folder: e.type === 'folder' }]),
      { label: 'Copy path', run: () => copyPath(e.path) },
      ...(files.can.show ? [{ label: SHOW_IN, run: () => files.show(e.path) }] : []),
      ...tagEntries([{ path: e.path, folder: e.type === 'folder' }]),
    ];
    // The same choice as in a folder; columns are for folders inside folders, so here they are a list.
    const grid = view === 'grid';
    const pics = pictures ? { data: 'pictures' } : { data: grid ? 'grid' : undefined };
    const across = () => (grid && listRef.current ? Math.max(1, getComputedStyle(listRef.current).gridTemplateColumns.split(' ').filter(Boolean).length) : 1);
    const step = (by: number) => {
      const at = list.findIndex((e) => e.path === selected);
      const next = list[Math.max(0, Math.min(list.length - 1, at < 0 ? 0 : at + by))];
      if (!next) return;
      setSelected(next.path);
      listRef.current?.querySelector<HTMLElement>(`[data-path="${CSS.escape(next.path)}"]`)?.focus();
    };
    return (
      <section ref={widthRef} className="skills-page files-page" aria-label={label}>
        <FilesTools files={files} look={{ now: grid ? 'grid' : 'list', set: changeView, columns: false }}>
          <ViewChoice now={grid ? 'grid' : 'list'} set={changeView} columns={false} />
        </FilesTools>
        <FilesTabs />
        {files.searching && !(noSide && here === '') && <SearchScope files={files} />}
        {bars}
        {files.found === null ? (
          <div className="files-loading" role="status" aria-label="Loading">{['46%', '32%', '58%'].map((w) => <span key={w} style={{ '--w': w } as React.CSSProperties} />)}</div>
        ) : list.length === 0 ? (
          files.place.kind === 'recent'
            ? <EmptyState icon={GLYPH.recent} title="Nothing yet" line="Files you change show here, newest first." />
            : files.place.kind === 'tag'
            ? <EmptyState icon={<Dot color={tagOf(files.place.colour).tone} />} title={`Nothing tagged ${tagOf(files.place.colour).name}`} line="Right-click a file or folder to give it a color tag." />
            : <p className="note-empty files-none">Nothing in the workspace is called “{files.query}”.</p>
        ) : (
          <div className="files-table files-found" data-view={pics.data} style={{ '--files-n': perLine } as React.CSSProperties} role="grid" aria-label={label}>
            <div className="files-head" role="row"><span role="columnheader" className="files-col">Name</span><span role="columnheader" className="files-col">Modified</span><span role="columnheader" className="files-col">Where</span><span role="columnheader" className="files-col">Size</span></div>
            <div ref={listRef} role="rowgroup" className={pictures ? 'files-line' : undefined} onKeyDown={(ev) => {
              if (pictures && (ev.key === 'ArrowDown' || ev.key === 'ArrowUp')) {
                ev.preventDefault();
                const to = overOrUnder(listRef.current, selected ?? (document.activeElement as HTMLElement | null)?.dataset?.path ?? null, ev.key === 'ArrowDown');
                if (to) { setSelected(to); listRef.current?.querySelector<HTMLElement>(`[data-path="${CSS.escape(to)}"]`)?.focus(); }
              } else if (ev.key === 'ArrowDown') { ev.preventDefault(); step(across()); }
              else if (ev.key === 'ArrowUp') { ev.preventDefault(); step(-across()); }
              else if (grid && (ev.key === 'ArrowRight' || ev.key === 'ArrowLeft')) { ev.preventDefault(); step(ev.key === 'ArrowRight' ? 1 : -1); }
              else if (ev.key === 'Enter') { const e = list.find((x) => x.path === (selected ?? (noSide ? (document.activeElement as HTMLElement | null)?.dataset?.path : null))); if (e) { ev.preventDefault(); open(e.path, e.type); } }
              else if ((ev.ctrlKey || ev.metaKey) && !ev.shiftKey && !ev.altKey && ev.key.toLowerCase() === 'c' && selected) { ev.preventDefault(); copyAll([selected]); }
            }}>
              {list.map((e, i) => (
                <div key={e.path} role="row" tabIndex={selected === e.path || (!selected && i === 0) ? 0 : -1} data-path={e.path} aria-selected={selected === e.path} className={pictures ? 'files-row files-thing' : 'files-row'} aria-label={called(e)}
                  title={e.path} onClick={() => setSelected(e.path)} onDoubleClick={() => open(e.path, e.type)}
                  onContextMenu={(ev) => { ev.preventDefault(); setSelected(e.path); setFoundAt({ entry: e, x: ev.clientX, y: ev.clientY }); }}>
                  {pictures ? <ThingCells path={e.path} type={e.type} modified={e.modified} name={<><span className="files-label">{called(e)}</span><TagDots tags={files.tags[e.path]?.tags} /></>}
                    about={files.place.kind === 'recent' ? (e.modified ? changedLabel(e.modified, new Date()) : '') : <button type="button" className="files-where-link" title="Show in its folder" onClick={(ev) => { ev.stopPropagation(); files.reveal(e.path); }}>{parentOf(e.path) ? placeName(parentOf(e.path)) : files.top}</button>} /> : <>
                  <span role="gridcell" className="files-cell files-name">{grid ? <FileTile path={e.path} type={e.type} modified={e.modified} /> : <FileIcon path={e.path} type={e.type} />}<span className="files-label">{called(e)}</span><TagDots tags={files.tags[e.path]?.tags} /></span>
                  <span role="gridcell" className="files-cell files-date">{e.modified ? relativeTime(e.modified, Date.now()) : '—'}</span>
                  <span role="gridcell" className="files-cell files-where"><button type="button" className="files-where-link" title="Show in its folder" onClick={(ev) => { ev.stopPropagation(); files.reveal(e.path); }}>{placeName(parentOf(e.path))}</button></span>
                  <span role="gridcell" className="files-cell files-size">{e.type === 'folder' ? '—' : size(e.bytes)}</span>
                  </>}
                </div>
              ))}
              {files.foundMore && <p className="note-empty files-none">Showing the first {list.length}. Type more to narrow it.</p>}
            </div>
          </div>
        )}
        {peekView}
        {foundAt && <PointMenu x={foundAt.x} y={foundAt.y} label={called(foundAt.entry)} entries={foundMenu(foundAt.entry)} onClose={() => setFoundAt(null)} />}
      </section>
    );
  }

  const parts = here ? here.split('/') : [];
  /** What stands after the latest things. */
  const after = rows.slice(latest.length);
  const trail = parts.length > 0 && <nav className="files-crumbs files-path" aria-label="Folder">
    <button type="button" className="review-btn" aria-current={parts.length === 0 ? 'page' : undefined} onClick={() => files.setPlace({ kind: 'folder', path: '' })} {...(files.can.move ? files.drop('') : {})}>{files.top}</button>
    {parts.map((p, i) => (
      <span key={i}>
        <span aria-hidden="true"> › </span>
        <button type="button" className="review-btn" aria-current={i === parts.length - 1 ? 'page' : undefined} onClick={() => files.setPlace({ kind: 'folder', path: parts.slice(0, i + 1).join('/') })} {...(files.can.move ? files.drop(parts.slice(0, i + 1).join('/')) : {})}>{i === 0 ? folderName(p) : p}</button>
      </span>
    ))}
  </nav>;
  const sortBy = (by: FilesSort['by']) => files.setSort(order.by === by ? { by, down: !order.down } : { by, down: false });
  const head = (by: FilesSort['by'], label: string) => (
    <button type="button" role="columnheader" className="files-col" data-col={by} aria-sort={order.by === by ? (order.down ? 'descending' : 'ascending') : 'none'} onClick={() => sortBy(by)}>
      {label}{order.by === by && <span className="files-sort" aria-hidden="true">{order.down ? '▾' : '▴'}</span>}
    </button>
  );
  /** Every row from the anchor to `path`, picked; the keyboard on `path`. */
  const pickTo = (path: string, add = false) => {
    const from = rows.findIndex((r) => r.path === (anchor.current ?? selected ?? path));
    const to = rows.findIndex((r) => r.path === path);
    if (from < 0 || to < 0) { setSelected(path); return; }
    const range = rows.slice(Math.min(from, to), Math.max(from, to) + 1).map((r) => r.path);
    setOne(path);
    setPicked((cur) => new Set(add ? [...cur, ...range] : range));
  };
  const move = (step: number, extend = false) => {
    if (rows.length === 0) return;
    // With nothing chosen yet, from the row the keyboard is on (the first, once Files is open).
    const on = (document.activeElement as HTMLElement | null)?.dataset?.path;
    const at = rows.findIndex((r) => r.path === (selected ?? on));
    const next = rows[Math.max(0, Math.min(rows.length - 1, at < 0 ? 0 : at + step))]!;
    if (extend) { if (!anchor.current) anchor.current = selected ?? on ?? next.path; pickTo(next.path); } else setSelected(next.path);
    listRef.current?.querySelector<HTMLElement>(`[data-path="${CSS.escape(next.path)}"]`)?.focus();
  };
  // Typing a name goes to it, as in Explorer and Finder: the letters typed within a second, from the start of a name.
  const jumpTo = (key: string) => {
    const now = Date.now();
    const text = (now - typed.current.at < 1000 ? typed.current.text : '') + key.toLowerCase();
    typed.current = { text, at: now };
    // The same letter again goes on to the next name that starts with it, round to the first, as Explorer does.
    const again = [...text].every((c) => c === text[0]);
    const starts = (prefix: string) => rows.filter((r) => called(r).toLowerCase().startsWith(prefix));
    let hit = again ? undefined : starts(text)[0];
    if (again) {
      const all = starts(text[0]!);
      const at = all.findIndex((r) => r.path === selected);
      hit = text.length === 1 && at < 0 ? all[0] : all[(at + 1) % Math.max(1, all.length)];
    }
    if (!hit) return;
    setSelected(hit.path);
    listRef.current?.querySelector<HTMLElement>(`[data-path="${CSS.escape(hit.path)}"]`)?.focus();
  };
  // How many tiles a grid row holds, for ↑ and ↓.
  const gridColumns = () => { const el = listRef.current; if (!el) return 1; return Math.max(1, getComputedStyle(el).gridTemplateColumns.split(' ').filter(Boolean).length); };
  /** ↑ and ↓ with the Desk on, where lines are not all alike: to the nearest thing on the next one. */
  const moveLine = (down: boolean, extend: boolean) => {
    const to = overOrUnder(listRef.current, selected ?? (document.activeElement as HTMLElement | null)?.dataset?.path ?? null, down);
    if (to) move(rows.findIndex((r) => r.path === to) - Math.max(0, rows.findIndex((r) => r.path === (selected ?? (document.activeElement as HTMLElement | null)?.dataset?.path))), extend);
  };
  const lined = noSide && view !== 'columns';
  const onListKey = (e: React.KeyboardEvent) => {
    // The column headings stand among the rows with the Desk on; their keys are their own.
    if ((e.target as HTMLElement).closest('.files-head')) return;
    // Space: a look at the selected file over the list, as Finder's Quick Look; Space or Esc puts it away.
    if (e.key === ' ' && !e.ctrlKey && !e.metaKey && !e.altKey && selected && window.mobius.files?.peek) {
      const r = rows.find((x) => x.path === selected);
      if (r && r.type === 'file') { e.preventDefault(); setPeeking((cur) => (cur === r.path ? null : r.path)); return; }
    }
    const ctrl = (e.ctrlKey || e.metaKey) && !e.altKey;
    const k = e.key.toLowerCase();
    // The keys act on what is picked (Ctrl+click can leave the keyboard on a row it just took out).
    const all = picked.size > 0 ? rows.filter((r) => picked.has(r.path)).map((r) => r.path) : selected ? [selected] : [];
    if (lined && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) { e.preventDefault(); moveLine(e.key === 'ArrowDown', e.shiftKey); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); move(view === 'grid' ? gridColumns() : 1, e.shiftKey); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); move(view === 'grid' ? -gridColumns() : -1, e.shiftKey); }
    else if ((view === 'grid' || (lined && latest.some((x) => x.path === selected))) && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) { e.preventDefault(); move(e.key === 'ArrowRight' ? 1 : -1, e.shiftKey); }
    // Columns, as Finder's: → goes into the chosen folder, ← back to the column before with this folder chosen.
    else if (view === 'columns' && e.key === 'ArrowRight') { const r = rows.find((x) => x.path === (selected ?? (document.activeElement as HTMLElement | null)?.dataset?.path)); if (r?.type === 'folder') { e.preventDefault(); files.setPlace({ kind: 'folder', path: r.path }); } }
    else if (view === 'columns' && e.key === 'ArrowLeft' && parts.length > 0) { e.preventDefault(); cameFrom.current = here; files.setPlace({ kind: 'folder', path: parts.slice(0, -1).join('/') }); }
    else if (e.key === 'Home') { e.preventDefault(); move(-rows.length, e.shiftKey); }
    else if (e.key === 'End') { e.preventDefault(); move(rows.length, e.shiftKey); }
    else if (e.key === 'Enter') { const r = rows.find((x) => x.path === (selected ?? (noSide ? (document.activeElement as HTMLElement | null)?.dataset?.path : null))); if (r && all.length <= 1) { e.preventDefault(); open(r.path, r.type); } }
    else if (e.key === 'F2' && selected && all.length <= 1 && changeable(selected)) { e.preventDefault(); setRenaming(selected); }
    else if (e.key === 'F2' && all.length > 1 && all.every(changeable) && oneFolder(all)) { e.preventDefault(); setRenamingMany(all); }
    else if (ctrl && !e.shiftKey && k === 'a') { e.preventDefault(); setPicked(new Set(rows.map((r) => r.path))); if (!selected && rows[0]) setOne(rows[0].path); }
    else if (ctrl && e.shiftKey && k === 'c' && selected) { e.preventDefault(); copyPath(selected); }
    else if (ctrl && !e.shiftKey && k === 'c' && all.length > 0 && files.can.copy) { e.preventDefault(); copyAll(all); }
    else if (ctrl && !e.shiftKey && k === 'x' && all.some(movable)) { e.preventDefault(); cutAll(all); }
    else if (ctrl && !e.shiftKey && k === 'd' && all.length > 0 && files.can.copy) { e.preventDefault(); duplicate(all); }
    else if (ctrl && !e.shiftKey && k === 'v' && files.clip) { e.preventDefault(); void files.paste(here).then(pickMade); }
    else if (e.key === 'Escape' && files.clip) { e.preventDefault(); files.setClip(null); }
    else if (e.key === 'Escape' && picked.size > 1 && selected) { e.preventDefault(); setSelected(selected); }
    else if (e.key === 'Delete' && all.some(changeable)) { e.preventDefault(); trash(all); }
    else if (e.key === 'Backspace' && parts.length > 0) { e.preventDefault(); cameFrom.current = here; files.setPlace({ kind: 'folder', path: parts.slice(0, -1).join('/') }); }
    else if (e.key.length === 1 && e.key !== ' ' && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); jumpTo(e.key); }
  };
  /** A row, as a line of the list, a picture (one of the latest or any other) or a folder. */
  const rowOf = (e: FileRow, as: 'row' | 'late' | 'thing' | 'folder' = 'row') => {
    // An app's own folder is shown by the app's name, as in the sidebar ("Music", not "studio").
    const label = called(e);
    // A file from Mobius is dashed until kept; a folder only says how many such files it holds, so a drive
    // where Mobius made a little everywhere does not turn every row dashed.
    const held = e.type === 'folder' ? files.made.files.filter((f) => f.startsWith(`${e.path}/`)).length : 0;
    const mine = e.type === 'file' ? proposed.has(e.path) : held > 0;
    // A row can be dragged into a folder unless it is an app's own folder, waits on the person's Keep, or its
    // name is being typed; a folder row takes a drop.
    const draggable = movable(e.path) && renaming !== e.path;
    const marks = <><TagDots tags={files.tags[e.path]?.tags} />{e.type === 'folder' && syncTrail(files, e.path)}{held > 0 && <span className="files-held" role="img" aria-label={`${held} from Mobius`} title={held === 1 ? 'Mobius changed 1 file here, not kept yet' : `Mobius changed ${held} files here, not kept yet`}><MobiusMark size={14} /></span>}</>;
    return (
      <div key={e.path} role="row" tabIndex={selected === e.path || (!selected && e === rows[0]) ? 0 : -1} data-path={e.path} aria-selected={picked.has(e.path)}
        {...(draggable ? files.drag(e.path, chosenWith(e.path).filter(movable)) : {})} {...(e.type === 'folder' && files.can.move ? files.drop(e.path) : {})}
        data-dragging={(files.dragging !== null && (files.dragging === e.path || (picked.has(e.path) && picked.has(files.dragging)))) || undefined}
        data-cut={(files.clip?.mode === 'cut' && files.clip.paths.includes(e.path)) || undefined}
        className={as === 'row' ? 'files-row' : as === 'folder' ? 'files-row files-folder' : 'files-row files-thing'} title={as === 'row' && !home ? undefined : e.path} data-proposed={(mine && e.type === 'file') || undefined} aria-label={mine ? `${label}, from Mobius` : label}
        onClick={(ev) => {
          if (ev.shiftKey) { ev.preventDefault(); pickTo(e.path, ev.ctrlKey || ev.metaKey); }
          else if (ev.ctrlKey || ev.metaKey) { setOne(e.path); anchor.current = e.path; setPicked((cur) => { const next = new Set(cur); if (next.has(e.path)) next.delete(e.path); else next.add(e.path); return next; }); }
          // The latest things are the way back to work: one click opens them, as on the Desk.
          else { setSelected(e.path); if (as === 'late') open(e.path, e.type); }
        }} onDoubleClick={() => { if (as !== 'late') open(e.path, e.type); }}
        onContextMenu={(ev) => { ev.preventDefault(); if (!picked.has(e.path)) setSelected(e.path); else setOne(e.path); setMenu({ path: e.path, type: e.type, x: ev.clientX, y: ev.clientY }); }}>
        {as === 'folder' ? <FolderCells path={e.path} name={<>{nameCell(e.path, label, e.name)}{marks}</>} about={things(e.items)} />
          : as !== 'row' ? <ThingCells path={e.path} type={e.type} modified={e.modified} name={<>{nameCell(e.path, label, e.name)}{marks}</>} about={e.modified ? changedLabel(e.modified, new Date(), mine) : ''} />
          : <>
            <span role="gridcell" className="files-cell files-name">{view === 'grid' ? <FileTile path={e.path} type={e.type} modified={e.modified} /> : <FileIcon path={e.path} type={e.type} />}{nameCell(e.path, label)}{marks}</span>
            <span role="gridcell" className="files-cell files-date">{e.modified ? relativeTime(e.modified, Date.now()) : '—'}</span>
            <span role="gridcell" className="files-cell files-kind">{fileKind(e.path, e.type)}</span>
            <span role="gridcell" className="files-cell files-size">{e.type === 'folder' ? itemCount(e.items) : size(e.bytes)}</span>
          </>}
      </div>
    );
  };
  return (
    <section ref={widthRef} className="skills-page files-page" aria-label="Files" onPointerDown={boxing.onPointerDown} {...(files.can.add && files.can.change ? files.drop(here) : {})}>
      <FilesTools files={order === files.sort ? files : { ...files, sort: order }} onNewFolder={files.can.change ? () => void startNewFolder() : undefined} onAdd={files.can.add && files.can.change ? () => adding.current?.click() : undefined}
        look={{ now: view, set: changeView }} sorts trail={trail} chosen={chosenRow ? { count: Math.max(1, picked.size), entries: menuItems(chosenRow.path, chosenRow.type) } : null}
        own={herePair ? [{ label: herePair.paused ? 'Resume' : 'Pause', name: herePair.paused ? 'Resume syncing' : 'Pause syncing', icon: BAR_ICONS.sync, run: () => void files.sync.pause(herePair, !herePair.paused) }, { label: 'Sync now', icon: BAR_ICONS.check, disabled: herePair.paused, run: () => void files.sync.syncNow(herePair) }] : []}>
        <ViewChoice now={view} set={changeView} />
        {files.can.add && files.can.change && <IconButton label="Add files" text="Add Files" title="Add files from this computer" icon={<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 13.5V4.5M6.5 8 10 4.5 13.5 8M4.5 12.5v2a1 1 0 0 0 1 1h9a1 1 0 0 0 1-1v-2" /></svg>} onClick={() => adding.current?.click()} />}
        {herePair && <>
          <IconButton label={herePair.paused ? 'Resume syncing' : 'Pause syncing'} icon={<svg viewBox="0 0 20 20" aria-hidden="true">{herePair.paused ? <path d="M7 5.5v9l7.5-4.5z" /> : <path d="M7.5 5.5v9M12.5 5.5v9" />}</svg>} onClick={() => void files.sync.pause(herePair, !herePair.paused)} />
          <Button kind="quiet" disabled={herePair.paused} onClick={() => void files.sync.syncNow(herePair)}>Sync now</Button>
        </>}
      </FilesTools>
      <FilesTabs />
      <input ref={adding} type="file" multiple hidden aria-label="Files to add" onChange={(e) => { const list = Array.from(e.target.files ?? []); e.target.value = ''; if (list.length) void files.addFiles(list, here).then(pickMade); }} />
      {files.query.trim() && files.can.find && !(noSide && here === '' && files.everywhere) && <SearchScope files={files} />}
      {/* What is picked: its everyday actions, the same as its right-click menu's, beside Back and Forward. */}
      {pickedRow && (
        <ToolbarControls label="Selection">
          {menuItems(pickedRow.path, pickedRow.type).filter((m) => BAR_ACTIONS.test(m.label ?? '')).map((m) => (
            <button key={m.label} type="button" className="strip-btn bar-text-btn" title={m.keys ? `${m.label} (${m.keys})` : m.label} disabled={m.disabled} onMouseDown={(e) => e.preventDefault()} onClick={() => m.run?.()}>{m.label}</button>
          ))}
        </ToolbarControls>
      )}
      {syncLayer}
      {bars}
      {one && !noSide && here === '' && !files.query.trim() && !files.problem && <><FilesRecent onOpen={(path) => open(path, 'file')} version={files.entries} /><h2 className="files-all">Everything here</h2></>}
      {files.problem && <p className="field-error" role="alert">{files.problem}</p>}
      {!files.problem && (files.loading || (home && recents === null)) && (
        <div className="files-loading" role="status" aria-label="Loading this folder">{['46%', '32%', '58%', '38%', '50%'].map((w) => <span key={w} style={{ '--w': w } as React.CSSProperties} />)}</div>
      )}
      {!files.problem && !files.loading && files.entries.length === 0 && (
        <EmptyState icon={GLYPH.folder} title="This folder is empty" line={files.can.change ? 'Drop files here, or make a new folder.' : undefined} {...(files.can.change ? { action: { label: 'New folder', keys: 'Ctrl+Shift+N', run: () => void startNewFolder() } } : {})} />
      )}
      {/* Columns view: a column for each folder on the way down, then the open folder's own list. Otherwise this wrapper
          takes no room (display: contents). */}
      {lined && listShown && (
        <div ref={listRef} className="files-table" data-view={pictures ? 'pictures' : 'list'} style={{ '--files-n': perLine } as React.CSSProperties} role="grid" aria-label="Files in this folder" aria-multiselectable="true" aria-rowcount={rows.length} onKeyDown={onListKey}>
          {latest.length > 0 && <div role="rowgroup" aria-label="Lately"><div className="files-lately" aria-hidden="true">Lately</div><div className="files-line" role="presentation">{rows.slice(0, latest.length).map((e) => rowOf(e, 'late'))}</div></div>}
          {!pictures && <div className="files-head" role="row">{head('name', 'Name')}{head('modified', 'Modified')}{head('kind', 'Kind')}{head('size', 'Size')}</div>}
          {pictures ? <>
            {after.some((e) => e.type === 'folder') && <div className="files-line" role="rowgroup" aria-label="Folders">{after.filter((e) => e.type === 'folder').map((e) => rowOf(e, 'folder'))}</div>}
            {after.some((e) => e.type === 'file') && <div className="files-line" role="rowgroup" aria-label="Files">{after.filter((e) => e.type === 'file').map((e) => rowOf(e, 'thing'))}</div>}
          </> : <div role="rowgroup">{after.map((e) => rowOf(e))}</div>}
        </div>
      )}
      {lined && !files.problem && !files.loading && files.entries.length > 0 && rows.length === 0 && <p className="note-empty files-none">Nothing here matches “{files.query}”.</p>}
      {!lined && <div className="files-columns" data-on={view === 'columns' || undefined} ref={columnsRef}>
        {view === 'columns' && !files.problem && parts.map((_, i) => (
          <FolderColumn key={i} folder={parts.slice(0, i).join('/')} chosen={parts.slice(0, i + 1).join('/')} sort={files.sort} tags={files.tags}
            onChoose={chooseIn} />
        ))}
      {!files.problem && !files.loading && files.entries.length > 0 && (
        <>
        {view === 'grid' && !one && (
          <div className="files-sortbar">
            <Menu label="Sort by" align="end" entries={[
              ...SORTS.map(([by, name]) => ({ label: name, checked: files.sort.by === by, run: () => files.setSort({ by, down: files.sort.down }) })),
              { label: SORT_ENDS[files.sort.by][0], separated: true, checked: !files.sort.down, run: () => files.setSort({ by: files.sort.by, down: false }) },
              { label: SORT_ENDS[files.sort.by][1], checked: files.sort.down, run: () => files.setSort({ by: files.sort.by, down: true }) },
            ]} trigger={<button type="button" className="files-sort-pick" title="Change the order">Sorted by {SORTS.find(([by]) => by === files.sort.by)![1].toLowerCase()} <span aria-hidden="true">{files.sort.down ? '▾' : '▴'}</span></button>} />
          </div>
        )}
        <div className="files-table" data-view={view} role="grid" aria-label="Files in this folder" aria-multiselectable="true" aria-rowcount={rows.length + 1}>
          <div className="files-head" role="row">{head('name', 'Name')}{head('modified', 'Modified')}{head('kind', 'Kind')}{head('size', 'Size')}</div>
          <div ref={listRef} role="rowgroup" onKeyDown={onListKey}>
            {rows.length === 0 && <p className="note-empty files-none">Nothing here matches “{files.query}”.</p>}
            {rows.map((e) => rowOf(e))}
          </div>
        </div>
        </>
      )}
      {view === 'columns' && chosenFolder && <FolderColumn key={chosenFolder} folder={chosenFolder} chosen={null} sort={files.sort} tags={files.tags} onChoose={chooseIn} />}
      </div>}
      {!one && trail}
      {fileMenu}
      {boxing.box}
      {peekView}
      <PanelTab id="info" name="Info">{(() => {
        if (picked.size > 1) return <PickedInfo rows={rows.filter((r) => picked.has(r.path))} />;
        // The one row picked (Ctrl+click can leave the keyboard on a row it took out), or none: the folder itself.
        const one = picked.size === 1 ? [...picked][0] : null;
        const e = rows.find((x) => x.path === one) ?? null;
        return <FileInfo entry={e} here={here} count={files.entries.length} onOpen={e ? () => open(e.path, e.type) : undefined} onCopyPath={copyPath} />;
      })()}</PanelTab>
    </section>
  );
}
