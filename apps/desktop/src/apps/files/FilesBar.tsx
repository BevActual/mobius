import { useEffect, useState, type ReactNode } from 'react';
import { filesTitle, tagsUsed, type FilesState } from './Files';
import { placeIcon } from '../../common/library/file-icons';
import { isPlace } from './Drives';
import { SORT_ENDS, SORTS } from '../../common/library/files-view';
import { GoToFolderDialog } from './FilesGoTo';
import { BAR_ICONS as I, Dot, Menu, OneBarEnd, OneBarTools, OneTool, useNoSide, useOneBarShell, type BarTool, type MenuEntry, type ToolList } from '../../ui';

/**
 * Files' tools in the one-row bar (docs/design/guide.md, The top bar): Add, and what can be done with what is chosen.
 * Where you are, Back and Forward, Sort and the ways to look (List, Grid, Columns) stand over the files themselves,
 * because they are about the view. Go to is the panel's search, which takes a folder's path too.
 */
export type FilesLook = 'list' | 'grid' | 'columns';
export interface FilesBarParts {
  onNewFolder?: (() => void) | undefined;
  onAdd?: (() => void) | undefined;
  look?: { now: FilesLook; set: (v: FilesLook) => void; /** Left out where there are no folders to go down into: Recents, a tag, a search. */ columns?: boolean };
  sorts?: boolean;
  /** The chosen things' menu, the same as their right-click menu, and how many are chosen. */
  chosen?: { count: number; entries: readonly MenuEntry[] } | null;
  /** The folders on the way here, each a button. */
  trail?: ReactNode;
  /** Tools of the place itself: the Trash's Put back and Empty, a synced folder's. */
  own?: readonly BarTool[];
}
export const LOOKS = [['list', 'List', 'M4 6h12M4 10h12M4 14h12'], ['grid', 'Grid', 'M4 4h5v5H4zM11 4h5v5h-5zM4 11h5v5H4zM11 11h5v5h-5z'], ['columns', 'Columns', 'M3.5 4.5h13v11h-13zM8 4.5v11M12.5 4.5v11']] as const;
/** The chosen things' everyday actions that stand in the bar; the rest is their right-click menu. */
const PICKS: readonly [RegExp, string, ReactNode][] = [
  [/^Rename/, 'Rename', I.rename], [/^Copy( \d+ Items)?$/, 'Copy', I.copy], [/^Cut/, 'Cut', I.cut], [/^Duplicate$/, 'Duplicate', I.duplicate], [/^Move .*to Trash$|^Move to Trash$/, 'Trash', I.trash],
];

/** Where to go, under the name with the Desk on: all files, Mobius's, the Trash, the drives, and the tags in use. */
function placesOf(files: FilesState): MenuEntry[] {
  const { place, setPlace, drives } = files, tags = tagsUsed(files);
  return [
    { label: files.top, icon: placeIcon('workspace'), checked: place.kind === 'folder' && place.path === '', run: () => setPlace({ kind: 'folder', path: '' }) },
    ...(files.can.recent ? [{ label: 'Recents', icon: placeIcon('recent'), checked: place.kind === 'recent', run: () => setPlace({ kind: 'recent' }) }] : []),
    { label: 'Made by Mobius', icon: placeIcon('made'), checked: place.kind === 'made', ...(files.made.files.length ? { keys: String(files.made.files.length) } : {}), run: () => setPlace({ kind: 'made' }) },
    ...(files.can.trash ? [{ label: 'Trash', icon: placeIcon('trash'), checked: place.kind === 'trash', run: () => setPlace({ kind: 'trash' }) }] : []),
    ...(drives.available ? [
      ...[...drives.accounts].sort((a, b) => Number(isPlace(b)) - Number(isPlace(a))).map((a, i) => ({ label: a.name, icon: isPlace(a) ? I.folder : placeIcon('drive'), separated: i === 0, checked: place.kind === 'drive' && place.drive === a.id, run: () => setPlace({ kind: 'drive', drive: a.id, path: '' }) })),
      ...(drives.canAddPlace ? [{ label: 'Add a folder…', icon: I.newFolder, separated: drives.accounts.length === 0, run: () => void drives.addPlace() }] : []),
      { label: 'Add a drive…', icon: placeIcon('drive'), separated: drives.accounts.length === 0 && !drives.canAddPlace, run: () => setPlace({ kind: 'add-drive' }) },
    ] : []),
    ...tags.map((t, i) => ({ label: t.name, icon: <Dot color={t.tone} />, keys: String(t.count), separated: i === 0, checked: place.kind === 'tag' && place.colour === t.id, run: () => setPlace({ kind: 'tag', colour: t.id }) })),
  ];
}

export function FilesBar({ files, shownAs, onNewFolder, onAdd, look, sorts, chosen, trail, own = [] }: FilesBarParts & { files: FilesState; shownAs: (path: string) => string }) {
  const [goTo, setGoTo] = useState(false);
  const noSide = useNoSide(), shown = useOneBarShell().app === 'files';
  const top = files.place.kind === 'folder' && files.place.path === '';
  // Ctrl+Shift+G, as Finder's Go to Folder.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.shiftKey && !e.altKey && e.key.toLowerCase() === 'g' && !e.defaultPrevented) { e.preventDefault(); setGoTo(true); } };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  const { by: sortBy, down } = files.sort;
  const looks = LOOKS.filter(([id]) => id !== 'columns' || look?.columns !== false);
  // A new kind of order starts the way it is mostly wanted: names from A, the newest and the largest first.
  const sortRows: MenuEntry[] = SORTS.map(([by, label]) => ({ label, checked: sortBy === by, run: () => files.setSort({ by, down: sortBy === by ? down : by === 'modified' || by === 'size' }) }));
  const turn: MenuEntry[] = SORT_ENDS[sortBy].map((label, i) => ({ label, checked: down === (i === 1), separated: i === 0, run: () => files.setSort({ by: sortBy, down: i === 1 }) }));
  const sortNow = SORTS.find(([by]) => by === sortBy)![1];
  const add: MenuEntry[] = [
    ...(onNewFolder ? [{ label: 'New folder', icon: I.newFolder, keys: 'Ctrl+Shift+N', run: onNewFolder }] : []),
    ...(onAdd ? [{ label: 'Files from this computer…', icon: I.attach, run: onAdd }] : []),
  ];
  const picks: BarTool[] = chosen ? PICKS.flatMap(([like, label, icon]) => {
    const e = chosen.entries.find((x) => like.test(x.label));
    return e ? [{ label, name: e.label.toLowerCase().includes(label.toLowerCase()) ? e.label : label, title: e.keys ? `${e.label} (${e.keys})` : e.label, icon, run: e.run, ...(e.disabled ? { disabled: true } : {}) }] : [];
  }) : [];
  const goEntry: MenuEntry = { label: 'Go to folder…', icon: I.goTo, keys: 'Ctrl+Shift+G', run: () => setGoTo(true) };
  // Files takes back what was done here, step by step; there is no way to do it again, so there is no Redo.
  const undo: BarTool = { label: 'Undo', title: 'Undo (Ctrl+Z)', disabled: !files.undoable, run: files.undoLast, icon: <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M7.5 6 4 9.5 7.5 13M4.5 9.5H12a4 4 0 0 1 0 8h-2" /></svg> };
  const columns = looks.find(([id]) => id === 'columns');
  const name: MenuEntry[] = noSide ? [...placesOf(files), { ...goEntry, separated: true }, ...(look && columns ? [{ label: 'As columns', checked: look.now === 'columns', icon: <svg viewBox="0 0 20 20" aria-hidden="true"><path d={columns[2]} /></svg>, run: () => look.set('columns') }] : [])] : [goEntry];
  const tools: ToolList[] = [
    ...(chosen ? [{ label: chosen.count > 1 ? `${chosen.count} chosen` : 'Chosen', entries: chosen.entries.map(({ separated: _line, ...e }) => e) }] : []),
    { label: 'Folder', entries: [
      { label: 'Back', keys: 'Alt+Left', disabled: !files.canBack, run: files.back }, { label: 'Forward', keys: 'Alt+Right', disabled: !files.canForward, run: files.forward },
      ...own.map((t) => ({ label: t.name ?? t.label, icon: t.icon, run: t.run!, ...(t.disabled ? { disabled: true } : {}) }))] },
    ...(sorts ? [{ label: 'Sort by', entries: [...sortRows, ...turn.map(({ separated: _line, ...e }) => e)] }] : []),
    ...(look ? [{ label: 'Look', entries: looks.map(([id, label, d]) => ({ label: `As ${id === 'grid' ? (noSide ? 'pictures' : 'a grid') : id === 'list' ? 'a list' : 'columns'}`, checked: look.now === id, icon: <svg viewBox="0 0 20 20" aria-hidden="true"><path d={d} /></svg>, run: () => look.set(id) })) }] : []),
  ];
  return <>
    {goTo && <GoToFolderDialog here={files.place.kind === 'folder' ? files.place.path : ''} shownAs={shownAs} onGo={(path) => { setGoTo(false); files.setPlace({ kind: 'folder', path }); }} onClose={() => setGoTo(false)} />}
    <OneBarTools app="files" add={add} {...(noSide ? { fixed: [undo] } : {})} tools={tools} name={name} groups={chosen && picks.length ? [picks] : [own]} {...(chosen && chosen.count > 1 ? { note: `${chosen.count} chosen` } : {})} />
    {noSide && look && shown && <OneBarEnd><span role="group" aria-label="Look" className="files-looks">{([['grid', 'Pictures'], ['list', 'List']] as const).map(([id, label]) => (
      <OneTool key={id} tool={{ label, title: id === 'grid' ? 'As pictures' : 'As a list', pressed: look.now === id, icon: <svg viewBox="0 0 20 20" aria-hidden="true"><path d={LOOKS.find(([l]) => l === id)![2]} /></svg>, run: () => look.set(id) }} />))}</span></OneBarEnd>}
    <div className="files-over">
      {!(noSide && top) && <span className="files-steps" role="group" aria-label="Back and forward">
        <button type="button" aria-label="Back" title="Back (Alt+Left)" disabled={!files.canBack} onClick={files.back}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M12 5l-5 5 5 5" /></svg></button>
        <button type="button" aria-label="Forward" title="Forward (Alt+Right)" disabled={!files.canForward} onClick={files.forward}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M8 5l5 5-5 5" /></svg></button>
      </span>}
      {/* With the Desk on the name is in the corner's menu, so the page says itself which place it is; a folder's path does. */}
      {noSide && !trail && <h2 className="files-place">{filesTitle(files)}</h2>}
      {trail}
      {sorts && !(noSide && top) && <Menu label="Sort by" align="end" entries={[...sortRows, ...turn]} trigger={<button type="button" className="files-sort" aria-label={`Sort: ${sortNow}`} title="How this folder is sorted">Sort: {sortNow}<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M3 4.500l3 3 3-3" /></svg></button>} />}
      {look && !noSide && <span className="seg files-view" role="radiogroup" aria-label="View">
        {looks.map(([id, label, d]) => <button key={id} type="button" role="radio" className="seg-btn" aria-checked={look.now === id} title={id === 'columns' ? 'In columns' : `As a ${id}`} aria-label={label} onClick={() => look.set(id)}><svg viewBox="0 0 20 20" aria-hidden="true"><path d={d} /></svg></button>)}
      </span>}
    </div>
  </>;
}
