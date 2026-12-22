import { useEffect, useState, type ReactNode } from 'react';
import type { FilesState } from './Files';
import type { FilesSort } from './files-view';
import { GoToFolderDialog } from './FilesGoTo';
import { BAR_ICONS as I, Menu, OneBarTools, type BarTool, type MenuEntry, type ToolList } from './ui';

/**
 * Files' tools in the one-row bar (docs/design/guide.md, The top bar): Add, and what can be done with what is chosen.
 * Where you are, Back and Forward, Sort and the ways to look (List, Grid, Columns) stand over the files themselves,
 * because they are about the view. Go to is the panel's search, which takes a folder's path too.
 */
export type FilesLook = 'list' | 'grid' | 'columns';
export interface FilesBarParts {
  onNewFolder?: (() => void) | undefined;
  onAdd?: (() => void) | undefined;
  look?: { now: FilesLook; set: (v: FilesLook) => void };
  sorts?: boolean;
  /** The chosen things' menu, the same as their right-click menu, and how many are chosen. */
  chosen?: { count: number; entries: readonly MenuEntry[] } | null;
  /** The folders on the way here, each a button. */
  trail?: ReactNode;
  /** Tools of the place itself: the Trash's Put Back and Empty, a synced folder's. */
  own?: readonly BarTool[];
}
const SORTS: readonly { by: FilesSort['by']; label: string }[] = [{ by: 'name', label: 'Name' }, { by: 'modified', label: 'Date changed' }, { by: 'kind', label: 'Kind' }, { by: 'size', label: 'Size' }];
const LOOKS = [['list', 'List', 'M4 6h12M4 10h12M4 14h12'], ['grid', 'Grid', 'M4 4h5v5H4zM11 4h5v5h-5zM4 11h5v5H4zM11 11h5v5h-5z'], ['columns', 'Columns', 'M3.5 4.5h13v11h-13zM8 4.5v11M12.5 4.5v11']] as const;
/** The chosen things' everyday actions that stand in the bar; the rest is their right-click menu. */
const PICKS: readonly [RegExp, string, ReactNode][] = [
  [/^Rename/, 'Rename', I.rename], [/^Copy( \d+ Items)?$/, 'Copy', I.copy], [/^Cut/, 'Cut', I.cut], [/^Duplicate$/, 'Duplicate', I.duplicate], [/^Move .*to Trash$|^Move to Trash$/, 'Trash', I.trash],
];

export function FilesBar({ files, shownAs, onNewFolder, onAdd, look, sorts, chosen, trail, own = [] }: FilesBarParts & { files: FilesState; shownAs: (path: string) => string }) {
  const [goTo, setGoTo] = useState(false);
  // Ctrl+Shift+G, as Finder's Go to Folder.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.shiftKey && !e.altKey && e.key.toLowerCase() === 'g' && !e.defaultPrevented) { e.preventDefault(); setGoTo(true); } };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  const sortRows: MenuEntry[] = SORTS.map((s) => ({ label: s.label, checked: files.sort.by === s.by, run: () => files.setSort({ by: s.by, down: files.sort.by === s.by ? files.sort.down : s.by === 'modified' || s.by === 'size' }) }));
  const turn: MenuEntry = { label: 'The other way round', checked: files.sort.down, separated: true, run: () => files.setSort({ ...files.sort, down: !files.sort.down }) };
  const sortNow = SORTS.find((x) => x.by === files.sort.by)?.label ?? 'Name';
  const add: MenuEntry[] = [
    ...(onNewFolder ? [{ label: 'New folder', icon: I.newFolder, keys: 'Ctrl+Shift+N', run: onNewFolder }] : []),
    ...(onAdd ? [{ label: 'Files from this computer…', icon: I.attach, run: onAdd }] : []),
  ];
  const picks: BarTool[] = chosen ? PICKS.flatMap(([like, label, icon]) => {
    const e = chosen.entries.find((x) => like.test(x.label));
    return e ? [{ label, name: e.label.toLowerCase().includes(label.toLowerCase()) ? e.label : label, title: e.keys ? `${e.label} (${e.keys})` : e.label, icon, run: e.run, ...(e.disabled ? { disabled: true } : {}) }] : [];
  }) : [];
  const goEntry: MenuEntry = { label: 'Go to folder…', icon: I.goTo, keys: 'Ctrl+Shift+G', run: () => setGoTo(true) };
  const tools: ToolList[] = [
    ...(chosen ? [{ label: chosen.count > 1 ? `${chosen.count} chosen` : 'Chosen', entries: chosen.entries.map(({ separated: _line, ...e }) => e) }] : []),
    { label: 'Folder', entries: [
      { label: 'Back', keys: 'Alt+Left', disabled: !files.canBack, run: files.back }, { label: 'Forward', keys: 'Alt+Right', disabled: !files.canForward, run: files.forward },
      ...own.map((t) => ({ label: t.name ?? t.label, icon: t.icon, run: t.run!, ...(t.disabled ? { disabled: true } : {}) }))] },
    ...(sorts ? [{ label: 'Sort by', entries: [...sortRows, { ...turn, separated: false }] }] : []),
    ...(look ? [{ label: 'Look', entries: LOOKS.map(([id, label, d]) => ({ label: `As ${id === 'grid' ? 'a grid' : id === 'list' ? 'a list' : 'columns'}`, checked: look.now === id, icon: <svg viewBox="0 0 20 20" aria-hidden="true"><path d={d} /></svg>, run: () => look.set(id) })) }] : []),
  ];
  return <>
    {goTo && <GoToFolderDialog here={files.place.kind === 'folder' ? files.place.path : ''} shownAs={shownAs} onGo={(path) => { setGoTo(false); files.setPlace({ kind: 'folder', path }); }} onClose={() => setGoTo(false)} />}
    <OneBarTools app="files" add={add} tools={tools} name={[goEntry]} groups={chosen && picks.length ? [picks] : [own]} {...(chosen && chosen.count > 1 ? { note: `${chosen.count} chosen` } : {})} />
    <div className="files-over">
      <span className="files-steps" role="group" aria-label="Back and forward">
        <button type="button" aria-label="Back" title="Back (Alt+Left)" disabled={!files.canBack} onClick={files.back}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M12 5l-5 5 5 5" /></svg></button>
        <button type="button" aria-label="Forward" title="Forward (Alt+Right)" disabled={!files.canForward} onClick={files.forward}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M8 5l5 5-5 5" /></svg></button>
      </span>
      {trail}
      {sorts && <Menu label="Sort by" align="end" entries={[...sortRows, turn]} trigger={<button type="button" className="files-sort" aria-label={`Sort: ${sortNow}`} title="How this folder is sorted">Sort: {sortNow}<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M3 4.500l3 3 3-3" /></svg></button>} />}
      {look && <span className="seg files-view" role="radiogroup" aria-label="View">
        {LOOKS.map(([id, label, d]) => <button key={id} type="button" role="radio" className="seg-btn" aria-checked={look.now === id} title={id === 'columns' ? 'In columns' : `As a ${id}`} aria-label={label} onClick={() => look.set(id)}><svg viewBox="0 0 20 20" aria-hidden="true"><path d={d} /></svg></button>)}
      </span>}
    </div>
  </>;
}
