import { createPortal } from 'react-dom';
import { fileMatches, offerMentions, type Mention } from '../../composer/mention';
import { useAutoSave, useAutoSaveMode } from './code-autosave';
import { AppGlance, useGlanceSlot } from '../../common/basics/PanelSlots';
import { ContextMenu, type ContextMenuItem } from '../../common/basics/ContextMenu';
import { EmptyState } from '../../common/basics/EmptyState';
import { FromMobius } from '../../common/between/FromMobius';
import { Fragment, createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentProps, type FormEvent, type ReactNode } from 'react';
import { type AppCommand, onCommand, sendCommand } from '../../common/basics/commands';
import { KEPT_EVENT, fileKept, keepTurn, turnId } from '../../review/ReviewStrip';
import { turnShown } from '../../review/shown-turn';
import { readBefore } from '../../review/readBefore';
import { IS_MAC, keyLabel, rankFiles } from './code-edit';
import { codeOutline, colourLines, conflictParts, gitMark, gitMarks, settleConflict, langOf, lineDiff, testLineKind, testsGlance, type GitMark, type Lang } from './code-view';
import { RowMark } from '../../common/library/RowMark';
import { placeKey, placeOf } from './code-folders';
import type { CodeFolder, CodeState, CodeTests } from './useCode';
import { useLanguage, type LanguageState } from './code-lsp';
import { SCREENS, pagePath, pickedLine, sourcePath, useCodePreview, type PreviewState } from './code-preview';
import { useSideFile, type SideFile, MOST_PANES, morePanes, keepMorePanes, paneClass, paneName, TAB_DRAG } from './code-split';
import { matchParts, resultsLine } from './code-search';
import { canDebug, stoppedLine, useDebugger } from './code-debug';
import { DebugBar, DebugConsole, DebugPanel } from './CodeDebug';
import { testArgs, testKey, type TestMark } from './code-run';
import { FIX_TRIES, failureLine, fixPrompt, reviewRequest, testFixPrompt } from './code-mobius';
import { COVERAGE_FILES, coverageArgs, readCoverage, type Coverage } from './code-coverage';
import { linkOutput, packageManager, projectFile, projectTasks, type CodeTask, type OutputPlace } from './code-tasks';
import { START_BRANCH_EVENT, branchWaits, takeBranchName } from './code-branch';
import { EXTENSIONS_CHANGED } from './code-grammar';
import { withSteps, isNotesFailure, type CodeTools, type CodeToolDraft, type CodeExtension, type CodeExtensionFound, type CodeEntry, type CodeSearchQuery, type CodeSearchResult, type CodeFound, type CodeBranch, type CodeCommit, type CodeStash, type CodeProblem, type CodeTestFailure, type ContextItem } from '@mobius/shared';
import { TurnRunningContext } from '../../review/ReviewBar';
import { SideNew, type Start } from '../../common/library/SideNew';
import { GuestList } from '../../common/people/GuestList';
import type { Guest } from '../../common/people/guest-pages';
import { AppSidebar, Button, PanelLayout, SidebarRow, SidebarSection, ToolbarControls, ToolbarItem, useContextualTab, useNoSide, useOneBar, useToolbarTabs, type MenuEntry, type PanelSpec } from '../../ui';
import { CodeBar, DebugOver } from './CodeBar';
import { setCodePart, useCodePart, type CodeWay } from './code-part';
import { CodeFoot } from './CodeFoot';
import { NothingToUndo } from './text/EditorUndo';
import { Compare, Line, Suggestion, forgetKeptParts, type FileParts } from './CodeCompare';
import './code.css';
import { CodeText, type BarMode } from './CodeText';
import { NotebookView } from './notebook/Notebook';
import { CheckpointsPanel } from './CodeCheckpoints';
import { HistoryPanel } from './CodeHistory';
import { LocalHistoryPanel } from './CodeLocalHistory';
import { TurnReview, useTurnFiles } from './CodeTurnReview';
import { CodeTasksPanel, type CodeTasksProps } from './CodeTasks';
import { MarkdownPreview, PictureView, isMarkdown, isPicture } from './CodeViewers';
import { ProjectServersBar } from './CodeProjectServers';
import { KeysPanel } from './CodeKeys';
import { PullRequestsPanel } from './CodePullRequests';
import { discardFiles } from '../../review/discard-file';

/** With the Desk on, what changed since the last commit is a panel of its own (Code's Changes): the list drawn with only that in it. */
const OnlyChanges = createContext(false);
/** Asks the open Code for one of its panels from the list: Changes, or the project's history. */
const CODE_PANEL_EVENT = 'mobius:code-panel';
const askPanel = (panel: 'changes' | 'history') => window.dispatchEvent(new CustomEvent(CODE_PANEL_EVENT, { detail: panel }));

/** Projects, and the open project's files as a tree, with the ones the agent changed in its last turn marked. */
export function CodeSidebar({ code: own, space, notebooks, onCode, pin, changed, starts, onStart, onReview }: { code: CodeState; /** The space the window is in: its projects are listed, and the others a press away. */ space?: { name: string; projects: readonly string[] } | undefined; /** Notebooks, listed under the files (guest-pages.ts). */ notebooks?: Guest; /** Brings Code back on screen, while a notebook is. */ onCode?: () => void; pin?: ReactNode; changed?: ReadonlySet<string>; starts?: readonly Start[]; onStart?: (prompt: string) => void; /** Sends Review with Mobius (answered, nothing changed). */ onReview?: (prompt: string, item: ContextItem) => void }) {
  // With a notebook on screen no file is the open one, and opening or making one brings Code back.
  const code = useMemo((): CodeState => {
    if (!onCode) return own;
    const back = <A extends unknown[], R>(run: (...args: A) => R) => (...args: A): R => { onCode(); return run(...args); };
    return { ...own, open: null, openIn: back(own.openIn), openFile: back(own.openFile), openProject: back(own.openProject), openFolder: back(own.openFolder), openRemote: back(own.openRemote), createProject: back(own.createProject), createFile: back(own.createFile), cloneRepo: back(own.cloneRepo) };
  }, [own, onCode]);
  const [everywhere, setEverywhere] = useState(false);
  useEffect(() => setEverywhere(false), [space?.name]);
  const listed = space && !everywhere ? code.projects.filter((p) => space.projects.includes(p.name) || p.name === code.project) : code.projects;
  const [notebookFolder, setNotebookFolder] = useState(false);
  const [naming, setNaming] = useState<'project' | 'file' | null>(null);
  const [name, setName] = useState('');
  // With the Desk on, Changes stands beside the Explorer from the same parts: what is new is named in the Explorer alone.
  const desk = useNoSide(), onlyChanges = useContext(OnlyChanges);
  const onNew = useCallback((command: AppCommand, run: () => void) => (onlyChanges ? undefined : onCommand(command, run)), [onlyChanges]);
  useEffect(() => onNew('new-project', () => { setNaming('project'); setName(''); }), [onNew]);
  useEffect(() => onNew('new-file', () => { if (code.project) { setNaming('file'); setName(''); } }), [code.project, onNew]);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const ok = naming === 'project' ? (await code.createProject(name.trim() || 'Project')) !== null : await code.createFile(name.trim());
    if (ok) { setNaming(null); setName(''); }
  };
  const [remoteForm, setRemoteForm] = useState(false);
  const [cloneForm, setCloneForm] = useState(false);
  useEffect(() => onNew('clone-repo', () => { setNaming(null); setRemoteForm(false); setCloneForm(true); }), [onNew]);
  const linkedFolder = code.projects.find((p) => p.name === code.project)?.folder;
  const [filter, setFilter] = useState('');
  const [menu, setMenu] = useState<{ project: string; path: string; x: number; y: number } | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const together = code.folders.length > 1;
  // The filter looks in every folder open; Enter opens the first match, this folder's before the others'.
  const firstMatch = () => {
    for (const f of [...code.folders].sort((a, b) => Number(b.name === code.project) - Number(a.name === code.project))) {
      const [found] = rankFiles(filter, f.entries.filter((e) => !e.folder).map((e) => e.path), 1);
      if (found) { void code.openIn(f.name, found); return; }
    }
  };
  const noMatch = useMemo(() => filter.trim() !== '' && !code.folders.some((f) => rankFiles(filter, f.entries.filter((e) => !e.folder).map((e) => e.path), 1).length > 0), [filter, code.folders]);
  /** Folders of the ones open together that are closed up to their names. */
  const [closedUp, setClosedUp] = useState<ReadonlySet<string>>(new Set());
  const [adding, setAdding] = useState<{ x: number; y: number } | null>(null);
  const [addingProject, setAddingProject] = useState<{ x: number; y: number } | null>(null);
  // In the one-row bar, New is Add's, the projects are under the file's name, and the list shows what its way of
  // working needs: the files to write in, what changed to commit, or the tasks to run.
  const one = useOneBar();
  const way = useCodePart();
  const part: CodeWay = onlyChanges ? 'changes' : desk ? 'write' : way;
  useEffect(() => onNew('remote-folder', () => { setNaming(null); setCloneForm(false); setRemoteForm(true); }), [onNew]);
  return (
    <AppSidebar label={onlyChanges ? 'Changes' : 'Explorer'} className="code-side">
      {code.project && !one && (
<SideNew item="file" title="New file, in the folder of the open one" onNew={() => { setNaming('file'); setName(code.open ? code.open.path.split('/').slice(0, -1).concat('').join('/') : ''); }} {...(starts ? { starts } : {})} {...(onStart ? { onStart } : {})} />
      )}
      {code.project && (!one || part !== 'changes') && (
<input className="side-search code-filter" type="search" aria-label="Filter files" placeholder={one ? 'Find a file' : 'Filter'} value={filter} onChange={(e) => setFilter(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') setFilter(''); if (e.key === 'Enter' && filter.trim()) firstMatch(); }} />
      )}
      {naming && (
        <form className="notes-name" onSubmit={(e) => void submit(e)}>
          <input autoFocus aria-label={naming === 'project' ? 'Project name' : 'File name'} placeholder={naming === 'project' ? 'Project name' : 'src/file.ts'} value={name} maxLength={naming === 'project' ? 80 : 300} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') setNaming(null); }} />
          <button type="submit" className="btn primary">Create</button>
        </form>
      )}
      {remoteForm && <RemoteForm code={code} onDone={() => setRemoteForm(false)} />}
      {cloneForm && <CloneForm code={code} onDone={() => setCloneForm(false)} />}
      {code.projects.length === 0 && !naming && (
        <>
          {/* The same New row every app's list starts with, then the quiet line. */}
          <SideNew item="project" onNew={() => setNaming('project')} />
          <button type="button" className="btn quiet code-remote-open" onClick={() => void code.openFolder()}>Open folder…</button>
          {!cloneForm && <button type="button" className="btn quiet code-remote-open" onClick={() => { setRemoteForm(false); setCloneForm(true); }}>Clone repository…</button>}
          {!remoteForm && <button type="button" className="btn quiet code-remote-open" onClick={() => { setCloneForm(false); setRemoteForm(true); }}>Folder on another computer…</button>}
          <p className="side-empty notes-empty">No projects yet.</p>
        </>
      )}
      {code.projects.length > 0 && (!one || !code.project) && (
        <SidebarSection title="Projects" action={<>
          {pin}
          <button type="button" className="strip-btn code-add-project" aria-label="Add a project" title="Open a folder, clone a repository or start a new project" aria-haspopup="menu" onClick={(e) => { const at = e.currentTarget.getBoundingClientRect(); setAddingProject({ x: at.left, y: at.bottom }); }}>
            <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 4v12M4 10h12" /></svg>
          </button>
        </>}>
          {listed.map((p) => <SidebarRow key={p.name} label={p.name} {...(p.folder ? { title: p.folder } : {})} current={p.name === code.project} onSelect={() => { if (p.name !== code.project) void code.openProject(p.name); }} />)}
          {space && listed.length === 0 && <li className="side-empty">No projects in {space.name} yet.</li>}
          {space && listed.length < code.projects.length && <li><button type="button" className="side-space" onClick={() => setEverywhere(true)}>Show every project</button></li>}
        </SidebarSection>
      )}
      {code.project && code.git.repo && (!one || part === 'changes') && <GitBar code={code} {...(onReview ? { onReview } : {})} />}
      {code.project && one && part === 'changes' && !code.git.repo && <p className="side-empty">This project isn’t a Git repository, so there are no changes to show.</p>}
      {code.project && one && part === 'write' && !filter.trim() && <ChangedFiles code={code} />}
      {code.project && one && part === 'run' && !filter.trim() && <TaskList code={code} />}
      {code.project && !onlyChanges && window.mobius.code?.projectServers && <ProjectServersBar project={code.project} />}
      {code.project && (!one || part !== 'changes') && (
        <nav className="ui-side-section code-tree" aria-label="Files">
          <div className="side-head">
            <h3 className="side-title">Files</h3>
            <div className="side-actions">
              <button type="button" className="strip-btn" aria-label="Add a folder" title="Open another folder with this one: its files, tabs and search beside these" onClick={(e) => { const at = e.currentTarget.getBoundingClientRect(); setAdding({ x: at.left, y: at.bottom }); }}>
                <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M2.5 5.5A1.5 1.5 0 0 1 4 4h3.6l1.6 1.8H16a1.5 1.5 0 0 1 1.5 1.5v7.2A1.5 1.5 0 0 1 16 16H4a1.5 1.5 0 0 1-1.5-1.5zM10 8.5v5M7.5 11h5" /></svg>
              </button>
            </div>
          </div>
          {linkedFolder && (
            <div className="code-remote" role="group" aria-label="Folder on this computer">
              <span className="code-remote-label" title={`${linkedFolder}: files are opened and saved where they are`}>In {shortFolder(linkedFolder)}</span>
              <Button kind="quiet" title="Take this folder off the list of projects. Its files stay where they are." onClick={() => void code.forgetFolder(code.project!)}>Remove from list</Button>
            </div>
          )}
          {code.remote && (
            <div className="code-remote" role="group" aria-label="Remote folder">
              <span className="code-remote-label" title={`${code.remote}: commands, tests and the terminal run there, and each saved file is written there`}>On {code.remote}</span>
              <Button kind="quiet" disabled={code.pulling} title="Copy the remote folder here again, over what is here" onClick={() => void code.pullRemote()}>{code.pulling ? 'Pulling…' : 'Pull'}</Button>
            </div>
          )}
          {code.folders.map((f) => {
            const tree = <FolderTree key={f.name} folder={f} openPath={f.name === code.project ? code.open?.path : undefined} filter={filter} {...(changed ? { changed } : {})} onToggle={(path) => code.toggleIn(f.name, path)} onOpen={(path) => void code.openIn(f.name, path)} onMenu={(path, x, y) => setMenu({ project: f.name, path, x, y })} />;
            if (!together) return tree;
            const shut = closedUp.has(f.name) && !filter.trim();
            const changes = f.git.repo ? f.git.changes.length : 0;
            return (
              <section key={f.name} className="code-root" aria-label={`Folder ${f.name}`} data-current={f.name === code.project || undefined}>
                <div className="code-root-head">
                  <button type="button" className="code-root-name" aria-expanded={!shut} title={f.git.repo ? `On ${f.git.branch || 'no branch'}${changes ? `, ${changes === 1 ? '1 change' : `${changes} changes`}` : ''}` : f.name} onClick={() => setClosedUp((was) => { const next = new Set(was); if (next.has(f.name)) next.delete(f.name); else next.add(f.name); return next; })}>
                    <svg className="code-caret" data-open={!shut || undefined} viewBox="0 0 20 20" aria-hidden="true"><path d="m8 5 5 5-5 5" /></svg>
                    <span className="code-file-name">{f.name}</span>
                    {f.git.repo && <span className="code-root-git">{f.git.branch || 'no branch'}{changes > 0 ? ` · ${changes}` : ''}</span>}
                  </button>
                  <button type="button" className="code-root-off" aria-label={`Take ${f.name} out`} title="Take this folder out of the ones open together. It stays in Projects." onClick={() => void code.removeFolder(f.name)}>×</button>
                </div>
                {!shut && tree}
              </section>
            );
          })}
          {noMatch && <p className="side-empty">No file matches “{filter}”.</p>}
          {!filter.trim() && !together && code.entries.length === 0 && (
            <div className="code-tree-empty">
              <span>No files yet.</span>
              <Button kind="quiet" title={`New file (${keyLabel('N')})`} onClick={() => { setNaming('file'); setName(''); }}>New file</Button>
            </div>
          )}
          {removing && (
            <div className="code-confirm" role="alertdialog" aria-label={`Delete ${removing}?`}>
              <p>Delete <b>{removing.split('/').pop()}</b>? It is removed from the project folder.</p>
              <div>
                <button type="button" className="btn" autoFocus onClick={() => setRemoving(null)}>Cancel</button>
                <button type="button" className="btn danger" onClick={() => { const p = removing; setRemoving(null); void code.removeFile(p); }}>Delete</button>
              </div>
            </div>
          )}
        </nav>
      )}
      {desk && !onlyChanges && code.project && code.git.repo && !filter.trim() && <Versions git={code.git} />}
      {notebooks && !onlyChanges && <GuestList guest={notebooks} title="Notebooks" query={filter} naming={notebookFolder} onNamed={() => setNotebookFolder(false)} onFolder={() => setNotebookFolder(true)} />}
      {menu && (
        <FileMenu x={menu.x} y={menu.y} label={menu.path} onClose={() => setMenu(null)} items={[
          { action: 'open', label: 'Open', run: () => void code.openIn(menu.project, menu.path) },
          { action: 'copy', label: 'Copy path', run: () => void navigator.clipboard?.writeText(`${menu.project}/${menu.path}`).catch(() => {}) },
          // A new file or a delete is this folder's; another's file is opened first, so what follows is about it.
          { label: 'New file beside it', run: () => { const m = menu; void (m.project === code.project ? Promise.resolve(true) : code.openIn(m.project, m.path)).then(() => { setNaming('file'); setName(m.path.split('/').slice(0, -1).concat('').join('/')); }); } },
          { action: 'delete', label: 'Delete…', danger: true, separated: true, run: () => { const m = menu; void (m.project === code.project ? Promise.resolve(true) : code.openIn(m.project, m.path)).then(() => setRemoving(m.path)); } },
        ]} />
      )}
      {addingProject && (
        <FileMenu x={addingProject.x} y={addingProject.y} label="Add a project" onClose={() => setAddingProject(null)} items={[
          { label: 'Open folder…', run: () => { setNaming(null); void code.openFolder(); } },
          { label: 'Clone repository…', run: () => { setNaming(null); setRemoteForm(false); setCloneForm(true); } },
          { label: 'Folder on another computer…', run: () => { setNaming(null); setCloneForm(false); setRemoteForm(true); } },
          { label: 'New project…', separated: true, run: () => { setNaming('project'); setName(''); } },
        ]} />
      )}
      {adding && (
        <FileMenu x={adding.x} y={adding.y} label="Add a folder" onClose={() => setAdding(null)} items={[
          ...code.projects.filter((p) => !code.folders.some((f) => f.name === p.name)).slice(0, 12).map((p) => ({ label: p.name, run: () => void code.addFolder(p.name) })),
          { label: 'Folder on this computer…', separated: true, run: () => void code.addFolder() },
        ]} />
      )}
      {code.project && !onlyChanges && <FromMobius items={[...(changed ?? [])].filter((c) => c.startsWith(`${code.project}/`)).map((c) => c.slice(code.project!.length + 1)).map((path) => ({ key: path, name: path.split('/').pop() ?? path, ...(path.includes('/') ? { where: path.split('/').slice(0, -1).join('/') } : {}), current: code.open?.path === path, onOpen: () => void code.openFile(path) }))} />}
    </AppSidebar>
  );
}

/** One folder's files: those whose folders are open, or with a filter the ones that match and the folders above them. */
function FolderTree({ folder, openPath, filter, changed, onToggle, onOpen, onMenu }: { folder: CodeFolder; /** The file the editor shows, when it is one of these. */ openPath: string | undefined; filter: string; /** Files Mobius changed, as `project/path`. */ changed?: ReadonlySet<string>; onToggle: (path: string) => void; onOpen: (path: string) => void; onMenu: (path: string, x: number, y: number) => void }) {
  const { name: project, entries, expanded, git } = folder;
  // Remembered between renders: a big project lists tens of thousands of entries, and typing re-renders this list.
  const matching = useMemo(() => (filter.trim() ? new Set(rankFiles(filter, entries.filter((e) => !e.folder).map((e) => e.path), 500)) : null), [filter, entries]);
  const shown = useMemo(() => {
    if (matching) {
      const above = new Set<string>();
      for (const m of matching) { const parts = m.split('/'); for (let i = 1; i < parts.length; i++) above.add(parts.slice(0, i).join('/')); }
      return entries.filter((e) => (e.folder ? above.has(e.path) : matching.has(e.path)));
    }
    return entries.filter((e) => {
      const cut = e.path.lastIndexOf('/');
      return cut < 0 || (expanded.has(e.path.slice(0, cut)) && e.path.slice(0, cut).split('/').every((_, i, parts) => expanded.has(parts.slice(0, i + 1).join('/'))));
    });
  }, [matching, entries, expanded]);
  const changedHere = (path: string) => changed?.has(`${project}/${path}`) === true;
  const changedInside = (path: string) => [...(changed ?? [])].some((c) => c.startsWith(`${project}/${path}/`));
  const marks = useMemo(() => gitMarks(git.repo ? git.changes : []), [git]);
  return (
    <ul role="tree" aria-label={`Files in ${project}`}>
      {shown.map((e) => {
        const name = e.path.split('/').pop() ?? e.path;
        const isOpen = matching ? true : expanded.has(e.path);
        const mark = e.folder ? (changedInside(e.path) && !isOpen) : changedHere(e.path);
        return (
          <li key={e.path} role="treeitem" aria-expanded={e.folder ? isOpen : undefined} aria-selected={openPath === e.path} aria-label={e.path}>
            <button type="button" className="code-file" data-folder={e.folder || undefined} data-proposed={mark || undefined} aria-current={openPath === e.path ? 'page' : undefined} style={{ paddingLeft: 6 + e.depth * 14 }} onClick={() => (e.folder ? (matching ? undefined : onToggle(e.path)) : onOpen(e.path))} onContextMenu={(ev) => { if (e.folder) return; ev.preventDefault(); onMenu(e.path, ev.clientX, ev.clientY); }}>
              {e.folder ? (
                <>
                  <svg className="code-caret" data-open={isOpen || undefined} viewBox="0 0 20 20" aria-hidden="true"><path d="m8 5 5 5-5 5" /></svg>
                  <svg className="code-folder" viewBox="0 0 20 20" aria-hidden="true"><path d="M2.5 5.5A1.5 1.5 0 0 1 4 4h3.6l1.6 1.8H16a1.5 1.5 0 0 1 1.5 1.5v7.2A1.5 1.5 0 0 1 16 16H4a1.5 1.5 0 0 1-1.5-1.5z" /></svg>
                </>
              ) : <FileGlyph />}
              <span className="code-file-name">{name}</span>
              {mark ? <RowMark changed /> : !e.folder && marks.has(e.path) && <GitLetter mark={marks.get(e.path)!} />}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/** A file's right-click menu: the shared one, opened from a point inside the sidebar. */
/** A file in the tree, tabs and breadcrumb: one grey line icon. The name already says the type. */
function FileGlyph() {
  return <svg className="code-glyph" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 1.75h5L12.25 5v8.5a.75.75 0 0 1-.75.75h-7.5a.75.75 0 0 1-.75-.75V2.5A.75.75 0 0 1 4 1.75Z" /><path d="M9 1.75V5h3.25" /></svg>;
}

function FileMenu({ x, y, label, items, onClose }: { x: number; y: number; label: string; items: ContextMenuItem[]; onClose: () => void }) {
  const side = document.querySelector('.code-side')?.getBoundingClientRect();
  const left = side ? Math.max(side.left + 4, Math.min(x, side.right - 214)) : x;
  return createPortal(<ContextMenu x={left} y={y} label={label} items={items} onClose={onClose} />, document.body);
}

/** Git's mark on a changed file, as Xcode shows it at the end of the row: M, A, D, R, ? or C, with what it means on hover. */
function GitLetter({ mark }: { mark: GitMark }) {
  return <span className="code-git-letter" data-letter={mark.letter} role="img" aria-label={mark.label} title={mark.label}>{mark.letter}</span>;
}

const SHOWN_CHANGES = 6;

/** Under the files with the Desk on: the branch, which opens Changes, and the project's earlier versions. */
function Versions({ git }: { git: Extract<CodeState['git'], { repo: true }> }) {
  const waits = [git.ahead ? `${git.ahead} to push` : '', git.behind ? `${git.behind} to pull` : ''].filter(Boolean).join(', ');
  return (
    <SidebarSection title="Versions">
      <SidebarRow label={git.branch || 'no branch'} title="The branch you are on: switch, start one, commit and push in Changes" {...(waits ? { trail: <span className="code-row-hint">{waits}</span> } : {})} onSelect={() => askPanel('changes')} />
      <SidebarRow label="Earlier versions" title="The project’s commits" onSelect={() => askPanel('history')} />
    </SidebarSection>
  );
}

/** While writing: the files that changed since the last commit, to go back to one. Changes has the rest. */
function ChangedFiles({ code }: { code: CodeState }) {
  const desk = useNoSide();
  const marks = code.git.repo ? [...gitMarks(code.git.changes)].filter(([, m]) => m.letter !== 'D') : [];
  if (marks.length === 0) return null;
  return (
    <SidebarSection title="Changed">
      {marks.slice(0, SHOWN_CHANGES).map(([path, mark]) => (
        <SidebarRow key={path} label={path.split('/').pop() ?? path} title={`${path}, ${mark.label.toLowerCase()}`} trail={<span className="code-row-hint">{mark.letter === '?' || mark.letter === 'A' ? 'New' : mark.letter === 'C' ? 'Conflict' : 'Edited'}</span>} onSelect={() => void code.openFile(path)} />
      ))}
      {marks.length > SHOWN_CHANGES && <SidebarRow label={`${marks.length - SHOWN_CHANGES} more`} onSelect={() => (desk ? askPanel('changes') : setCodePart('changes'))} />}
    </SidebarSection>
  );
}

/** While running: the project's own tasks, the one run last first; a press runs it. */
function TaskList({ code }: { code: CodeState }) {
  const tasks = useProjectTasks(code);
  if (!tasks) return null;
  return (
    <SidebarSection title="Tasks">
      {tasks.slice(0, 8).map((t) => <SidebarRow key={`${t.from}:${t.command}`} label={t.label ?? t.command} title={`Run ${t.command} (${t.from})`} {...(t.keep ? { trail: <span className="code-row-hint">keeps running</span> } : {})} onSelect={() => window.dispatchEvent(new CustomEvent(CODE_RUN_TASK_EVENT, { detail: t }))} />)}
      <SidebarRow label={tasks.length === 0 ? 'Run a command…' : 'Another task…'} onSelect={() => window.dispatchEvent(new Event(CODE_RUN_TASK_EVENT))} />
    </SidebarSection>
  );
}

/** A changed file opened from Changes opens in Compare: the file it is for, until the editor has it open. */
const COMPARE_EVENT = 'mobius:code-compare';
let comparePath: string | null = null;
function askCompare(path: string) {
  comparePath = path;
  window.dispatchEvent(new Event(COMPARE_EVENT));
}

/** The project's branch and what changed since its last commit, with Commit and Push. Mobius asks before either. */
function GitBar({ code, onReview }: { code: CodeState; onReview?: (prompt: string, item: ContextItem) => void }) {
  const [writing, setWriting] = useState(false);
  // Beside the page as its own panel (the Desk), the panel has said Changes already.
  const onlyHere = useContext(OnlyChanges);
  const [reading, setReading] = useState(false);
  const [message, setMessage] = useState('');
  /** The last commit, while the commit being written adds to it (Amend) instead of following it. */
  const [amending, setAmending] = useState<CodeCommit | null>(null);
  /** The branch whose Rebase is waiting for a yes. */
  const [rebasing, setRebasing] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [showAll, setShowAll] = useState(false);
  /** The branch list, open below the branch's name; `naming` is a new branch's name being typed. */
  const [picking, setPicking] = useState(false);
  const [naming, setNaming] = useState<string | null>(null);
  /** The ⋯ menu (Fetch, Pull, Stash and the changes put aside), and a stash's name being typed. */
  const [gitMenu, setGitMenu] = useState<{ x: number; y: number; stashes: CodeStash[] } | null>(null);
  const [stashName, setStashName] = useState<string | null>(null);
  const [list, setList] = useState<CodeBranch[]>([]);
  /** The changed file whose Discard is waiting for a yes. */
  const [confirm, setConfirm] = useState<string | null>(null);
  /** Abort of a merge, waiting for a yes. */
  const [aborting, setAborting] = useState(false);
  const repo = code.git.repo;
  const openBranches = useCallback(async (name: string | null = null) => {
    setPicking(true);
    setNaming(name);
    // The last list may be out of date (a branch since started or switched): rows show only once git has said.
    setList([]);
    const got = code.project ? await window.mobius.code?.branches?.(code.project).catch(() => null) : null;
    setList(got && 'branches' in got ? got.branches : []);
  }, [code.project]);
  // A task asked for a branch (Tasks' Start a branch in Code): New branch opens with its name.
  useEffect(() => {
    if (!repo) return undefined;
    const take = () => { const name = takeBranchName(); if (name) void openBranches(name); };
    take();
    window.addEventListener(START_BRANCH_EVENT, take);
    return () => window.removeEventListener(START_BRANCH_EVENT, take);
  }, [repo, openBranches]);
  if (!code.git.repo) return null;
  const { branch, changes, ahead, doing } = code.git;
  const behind = code.git.behind ?? 0;
  /** Runs a git step that changes the project (pull, stash...), then reads it again; what went wrong is said. */
  const gitRun = async (step: (project: string) => Promise<{ ok: true; conflicts?: number } | { ok: false; message: string } | null | undefined>, said?: (conflicts: number) => string) => {
    const project = code.project;
    if (!project) return false;
    setBusy(true);
    const done = await step(project).catch(() => null);
    setBusy(false);
    if (!done || isNotesFailure(done)) { code.setMessage(done?.message ?? 'Git could not do that.'); return false; }
    const conflicts = 'conflicts' in done ? done.conflicts ?? 0 : 0;
    code.setMessage(conflicts > 0 ? `${conflicts === 1 ? 'One file conflicts' : `${conflicts} files conflict`}: settle each, then finish.` : said?.(conflicts) ?? '');
    // Git's state read again: a fetch changes nothing in the folder, so nothing else would.
    await code.refreshGit();
    return true;
  };
  const api = window.mobius.code;
  const fetchNow = () => void gitRun(async (p) => { const got = await api?.fetch?.(p); return got && !isNotesFailure(got) ? { ok: true as const } : got; }, () => 'Fetched.');
  const pullNow = () => void gitRun(async (p) => api?.pull?.(p));
  const stashNow = (name: string) => { setStashName(null); void gitRun(async (p) => api?.stash?.(p, name), () => 'Changes put aside. Bring them back from ⋯ when you want them.'); };
  const openGitMenu = async (x: number, y: number) => {
    const project = code.project;
    const got = project && api?.stashes ? await api.stashes(project).catch(() => null) : null;
    setGitMenu({ x, y, stashes: got && !isNotesFailure(got) ? got.stashes : [] });
  };
  const gitMenuItems = (stashes: readonly CodeStash[]): ContextMenuItem[] => [
    { label: 'Fetch', disabled: !api?.fetch, run: fetchNow },
    { label: behind > 0 ? `Pull (${behind} new)` : 'Pull', disabled: !api?.pull || Boolean(doing), run: pullNow },
    { label: 'Amend last commit…', separated: true, disabled: !api?.history || Boolean(doing), run: () => void amend() },
    { label: 'Stash changes…', separated: true, disabled: !api?.stash || changes.length === 0, run: () => setStashName('') },
    ...stashes.slice(0, 8).flatMap((st, i): ContextMenuItem[] => [
      { label: `Bring back “${st.message}”`, separated: i === 0, run: () => void gitRun(async (p) => api?.unstash?.(p, st.index, false), () => 'Changes brought back.') },
      { label: `Drop “${st.message}”`, danger: true, run: () => void gitRun(async (p) => api?.dropStash?.(p, st.index)) },
    ]),
  ];
  const switchTo = async (name: string, create: boolean) => {
    const project = code.project;
    if (!project || !window.mobius.code?.switchBranch) return;
    setBusy(true);
    const done = await window.mobius.code.switchBranch(project, name, create).catch(() => null);
    setBusy(false);
    if (!done || isNotesFailure(done)) { code.setMessage(done?.message ?? 'Git would not switch branches.'); return; }
    setPicking(false); setNaming(null);
    code.setMessage('');
    await code.refreshGit();
  };
  const discard = async (path: string) => {
    const project = code.project;
    setConfirm(null);
    if (!project || !window.mobius.code?.discard) return;
    const done = await window.mobius.code.discard(project, path).catch(() => null);
    if (!done || isNotesFailure(done)) { code.setMessage(done?.message ?? 'That file could not be put back.'); return; }
    await code.refreshGit();
  };
  /** Merges a branch into this one; with conflicts the merge stays open to settle, as the banner says. */
  const mergeIn = async (name: string) => {
    const project = code.project;
    if (!project || !window.mobius.code?.merge) return;
    setBusy(true);
    const done = await window.mobius.code.merge(project, name).catch(() => null);
    setBusy(false);
    if (!done || isNotesFailure(done)) { code.setMessage(done?.message ?? 'Git would not merge.'); return; }
    setPicking(false);
    code.setMessage(done.conflicts > 0 ? `${done.conflicts === 1 ? 'One file conflicts' : `${done.conflicts} files conflict`}: settle each, then Finish merge.` : `Merged ${name}.`);
    await code.reload();
  };
  /** Finishes the merge (or rebase, cherry-pick), or gives it up. */
  const settleMerge = async (how: 'finish' | 'abort') => {
    const project = code.project;
    const api = window.mobius.code;
    setAborting(false);
    if (!project || !api?.mergeFinish || !api.mergeAbort) return;
    setBusy(true);
    const done = await (how === 'finish' ? api.mergeFinish(project) : api.mergeAbort(project)).catch(() => null);
    setBusy(false);
    if (!done || isNotesFailure(done)) { code.setMessage(done?.message ?? 'Git would not do that.'); return; }
    const left = (done as { conflicts?: number }).conflicts ?? 0;
    code.setMessage(left > 0 ? `The next commit conflicts as well, in ${left === 1 ? 'one file' : `${left} files`}: settle each, then finish.` : '');
    await code.reload();
  };
  /** Stages files for the next commit, or takes them out of it; nothing else changes. */
  const stage = async (paths: string[], on: boolean) => {
    const project = code.project;
    const api = window.mobius.code;
    if (!project || !api?.stage || !api.unstage || paths.length === 0) return;
    const done = await (on ? api.stage(project, paths) : api.unstage(project, paths)).catch(() => null);
    if (!done || isNotesFailure(done)) { code.setMessage(done?.message ?? 'Git would not change what is staged.'); return; }
    await code.reload();
  };
  // Staged: in the next commit. A file partly staged is in both lists, as git has it. With nothing staged, a commit
  // takes everything.
  const stagedMarks = [...gitMarks(changes.filter((c) => c.staged))];
  const marks = [...gitMarks(changes.filter((c) => c.unstaged ?? !c.staged))];
  const canStage = Boolean(window.mobius.code?.stage);
  const shown = showAll ? marks : marks.slice(0, SHOWN_CHANGES);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    if (await code.commit(message, amending !== null)) { closeCommit(); setMessage(''); }
    setBusy(false);
  };
  const closeCommit = () => { setWriting(false); setAmending(null); };
  const amend = async () => {
    const got = code.project ? await api?.history?.(code.project).catch(() => null) : null;
    const last = got && 'repo' in got && got.repo ? got.commits[0] : undefined;
    if (!last) { code.setMessage('There is no commit to amend yet.'); return; }
    setAmending(last);
    setWriting(true);
  };
  /** Replays this branch's commits after another branch's; conflicts stay open to settle, commit by commit. */
  const rebaseOnto = async (name: string) => {
    setRebasing(null);
    if (await gitRun(async (p) => api?.gitBegin?.(p, 'rebase', name), () => `Rebased onto ${name}.`)) setPicking(false);
  };
  const review = async () => {
    const project = code.project;
    if (!onReview || !project || !window.mobius.code?.gitDiff) return;
    setReading(true);
    const got = await window.mobius.code.gitDiff(project).catch(() => null);
    setReading(false);
    if (!got || !('repo' in got) || !got.repo) { code.setMessage('What changed could not be read.'); return; }
    if (!got.diff.trim()) { code.setMessage('Nothing has changed since the last commit.'); return; }
    const { prompt, item } = reviewRequest(project, branch, got.diff, got.truncated);
    onReview(prompt, item);
  };
  const status = `${changes.length === 0 ? 'Nothing to commit' : stagedMarks.length > 0 ? `${stagedMarks.length} of ${changes.length} staged` : changes.length === 1 ? '1 change' : `${changes.length} changes`}${ahead ? ` · ${ahead} to push` : ''}${behind ? ` · ${behind} to pull` : ''}`;
  // A file in conflict opens to its conflicts; another changed file opens in Compare.
  const open = (path: string, mark?: GitMark) => { void code.openFile(path); if (mark?.letter !== 'C') askCompare(path); };
  const stageButton = (path: string, on: boolean) => (
    <button type="button" className="code-git-stage" aria-label={`${on ? 'Stage' : 'Unstage'} ${path}`} title={on ? 'Stage: put this file in the next commit as it is now' : 'Unstage: leave this file out of the next commit'} onClick={() => void stage([path], on)}>
      <svg viewBox="0 0 20 20" aria-hidden="true">{on ? <path d="M10 5v10M5 10h10" /> : <path d="M5 10h10" />}</svg>
    </button>
  );
  return (
    <section className="ui-side-section code-git" aria-label="Changes">
      <div className="side-head">
        <h3 className={onlyHere ? 'sr-only' : 'side-title'}>Changes</h3>
        <div className="side-actions">
          <Button kind="quiet" disabled={changes.length === 0 || writing} title={stagedMarks.length > 0 ? 'Commit what is staged' : 'Commit every change'} onClick={() => { setAmending(null); setWriting(true); }}>Commit…</Button>
          {behind > 0 && api?.pull && <Button kind="quiet" disabled={busy || Boolean(doing)} title={`Bring in ${behind === 1 ? 'the commit' : `the ${behind} commits`} on the remote branch (git pull)`} onClick={pullNow}>Pull</Button>}
          <Button kind="quiet" disabled={busy} onClick={() => { setBusy(true); void code.push().finally(() => setBusy(false)); }}>Push</Button>
          <button type="button" className="strip-btn code-git-more" aria-label="More git" title="Fetch, Pull, Amend, Stash" aria-haspopup="menu" onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); void openGitMenu(r.left, r.bottom + 4); }}>
            <svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="4" cy="8" r="1.2" /><circle cx="8" cy="8" r="1.2" /><circle cx="12" cy="8" r="1.2" /></svg>
          </button>
        </div>
      </div>
      {doing && (() => {
        const verb = { merge: 'Merging', rebase: 'Rebasing onto', 'cherry-pick': 'Picking', revert: 'Reverting' }[doing.kind];
        const left = changes.filter((c) => gitMark(c.status).letter === 'C').length;
        return (
          <div className="code-git-doing" role="group" aria-label={`${verb} ${doing.from ?? ''}`.trim()}>
            <span className="code-git-doing-text">{verb} {doing.from ?? 'a commit'}{left > 0 ? ` · ${left} in conflict` : ' · ready to finish'}</span>
            {aborting ? (
              <>
                <span className="code-git-where">Put everything back as before?</span>
                <button type="button" className="btn code-git-yes" autoFocus onClick={() => void settleMerge('abort')}>Abort</button>
                <button type="button" className="btn" onClick={() => setAborting(false)}>Keep going</button>
              </>
            ) : (
              <>
                <Button kind={left > 0 ? 'quiet' : 'primary'} disabled={busy || left > 0} title={left > 0 ? 'Settle and stage each file in conflict first' : doing.kind === 'merge' ? 'Make the merge\'s commit' : 'Carry on with what is settled'} onClick={() => void settleMerge('finish')}>Finish {doing.kind === 'merge' ? 'merge' : doing.kind}</Button>
                <Button kind="quiet" disabled={busy} onClick={() => setAborting(true)}>Abort</Button>
              </>
            )}
          </div>
        );
      })()}
      <div className="code-git-head">
        <button type="button" className="code-git-branch" aria-expanded={picking} aria-label={`Branch: ${branch || 'none'}. Switch or start a branch`} title="Switch branch, or start a new one from here" onClick={() => (picking ? setPicking(false) : void openBranches())}><svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="6" cy="4.5" r="1.8" /><circle cx="6" cy="15.5" r="1.8" /><circle cx="14" cy="7" r="1.8" /><path d="M6 6.3v7.4M14 8.8c0 3-3 3.2-8 4.9" /></svg><span>{branch || 'no branch'}</span><svg className="code-git-caret" viewBox="0 0 20 20" aria-hidden="true"><path d="m6 8 4 4 4-4" /></svg></button>
        <span className="code-git-count" role="status">{status}</span>
      </div>
      {picking && (
        <div className="code-git-branches" role="group" aria-label="Branches" onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); setPicking(false); } }}>
          {naming !== null ? (
            <form className="code-git-form" onSubmit={(e) => { e.preventDefault(); if (naming.trim()) void switchTo(naming.trim(), true); }}>
              <input autoFocus aria-label="New branch name" placeholder="New branch, from here" value={naming} maxLength={200} onChange={(e) => setNaming(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); setNaming(null); } }} />
              <Button kind="primary" type="submit" disabled={busy || !naming.trim()}>Start</Button>
            </form>
          ) : (
            <button type="button" className="list-row code-git-new" onClick={() => setNaming('')}>New branch…</button>
          )}
          <ul className="ui-side-list" aria-label="Switch to">
            {list.map((b) => (
              <li key={b.name} className="code-git-row">
                {rebasing === b.name ? (
                  <div className="code-git-confirm" role="group" aria-label={`Rebase ${branch} onto ${b.name}?`}>
                    <span className="code-git-where" title="Each of this branch's own commits is made again after that branch's. Commits already pushed then differ from the remote, and Push will be refused.">Remake {branch}&apos;s commits on {b.name}?</span>
                    <button type="button" className="btn code-git-yes" autoFocus disabled={busy} onClick={() => void rebaseOnto(b.name)}>Rebase</button>
                    <button type="button" className="btn" onClick={() => setRebasing(null)}>Keep</button>
                  </div>
                ) : (<>
                <button type="button" className="list-row code-git-change" aria-current={b.current || undefined} disabled={busy} onClick={() => (b.current ? setPicking(false) : void switchTo(b.name, false))}>
                  <span className="code-git-name">{b.name}</span>
                  {b.current && <span className="code-git-where">current</span>}
                </button>
                {!b.current && window.mobius.code?.merge && !doing && (
                  <button type="button" className="code-git-merge" disabled={busy} aria-label={`Merge ${b.name} into ${branch || 'this branch'}`} title={`Merge ${b.name} into ${branch || 'this branch'}`} onClick={() => void mergeIn(b.name)}>Merge</button>
                )}
                {!b.current && api?.gitBegin && branch && !doing && (
                  <button type="button" className="code-git-merge code-git-rebase" disabled={busy} aria-label={`Rebase ${branch} onto ${b.name}`} title={`Rebase ${branch} onto ${b.name}: its own commits come after that branch's`} onClick={() => setRebasing(b.name)}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M6 16V4M3.5 6.5 6 4l2.5 2.5M11 5h5M11 10h5M11 15h5" /></svg></button>
                )}
                </>)}
              </li>
            ))}
          </ul>
        </div>
      )}
      {gitMenu && createPortal(<ContextMenu x={gitMenu.x} y={gitMenu.y} label="Git" items={gitMenuItems(gitMenu.stashes)} onClose={() => setGitMenu(null)} />, document.body)}
      {stashName !== null && (
        <form className="code-git-form" onSubmit={(e) => { e.preventDefault(); stashNow(stashName); }}>
          <input autoFocus aria-label="Stash name" placeholder="What these changes are (optional)" value={stashName} maxLength={200} onChange={(e) => setStashName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') setStashName(null); }} />
          <Button kind="primary" type="submit" disabled={busy}>Stash</Button>
        </form>
      )}
      {writing && (
        <>
          <form className="code-git-form" onSubmit={(e) => void submit(e)}>
            <input autoFocus aria-label={amending ? 'New message for the last commit' : 'Commit message'} placeholder={amending ? `Keep “${amending.subject}”` : 'What changed, and why'} value={message} maxLength={500} onChange={(e) => setMessage(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') closeCommit(); }} />
            <Button kind="primary" type="submit" disabled={busy || (amending ? !message.trim() && stagedMarks.length === 0 : !message.trim())}>{amending ? 'Amend' : 'Commit'}</Button>
          </form>
          {amending && <p className="code-git-note">{stagedMarks.length > 0 ? 'Adds what is staged to the last commit.' : 'Nothing is staged, so only the message changes.'}{amending.pushed ? ' It is pushed already: amending it makes this branch differ from the remote, and Push will be refused.' : ''}</p>}
        </>
      )}
      {stagedMarks.length > 0 && (
        <>
          <div className="code-git-sub"><span>Staged</span><button type="button" className="code-git-all" onClick={() => void stage(stagedMarks.map(([p]) => p), false)}>Unstage all</button></div>
          <ul className="ui-side-list code-git-changes" aria-label="Staged files">
            {stagedMarks.map(([path, mark]) => {
              const name = path.split('/').pop() ?? path;
              const where = path.includes('/') ? path.slice(0, path.length - name.length - 1) : '';
              return (
                <li key={path} className="code-git-row" data-staged="">
                  <button type="button" className="list-row code-git-change" aria-label={`${path}, ${mark.label.toLowerCase()}, staged`} disabled={mark.letter === 'D'} title={path} onClick={() => open(path, mark)}>
                    <span className="code-git-name">{name}</span>
                    {where && <span className="code-git-where">{where}</span>}
                    <GitLetter mark={mark} />
                  </button>
                  {stageButton(path, false)}
                </li>
              );
            })}
          </ul>
          {marks.length > 0 && <div className="code-git-sub"><span>Not staged</span><button type="button" className="code-git-all" onClick={() => void stage(marks.map(([p]) => p), true)}>Stage all</button></div>}
        </>
      )}
      {shown.length > 0 && (
        <ul className="ui-side-list code-git-changes" aria-label="Changed files">
          {shown.map(([path, mark]) => {
            const name = path.split('/').pop() ?? path;
            const where = path.includes('/') ? path.slice(0, path.length - name.length - 1) : '';
            return (
              <li key={path} className="code-git-row">
                {confirm === path ? (
                  <div className="code-git-confirm" role="group" aria-label={`Discard changes to ${path}?`}>
                    <span className="code-git-where">{mark.letter === '?' || mark.letter === 'A' ? `Delete ${name}?` : `Put back ${name}?`}</span>
                    <button type="button" className="btn code-git-yes" autoFocus onClick={() => void discard(path)}>Discard</button>
                    <button type="button" className="btn" onClick={() => setConfirm(null)}>Keep</button>
                  </div>
                ) : (
                  <>
                    <button type="button" className="list-row code-git-change" aria-current={code.open?.path === path || undefined} aria-label={`${path}, ${mark.label.toLowerCase()}`} disabled={mark.letter === 'D'} title={path} onClick={() => open(path, mark)}>
                      <span className="code-git-name">{name}</span>
                      {where && <span className="code-git-where">{where}</span>}
                      <GitLetter mark={mark} />
                    </button>
                    <button type="button" className="code-git-discard" aria-label={`Discard changes to ${path}`} title="Discard changes: put the file back as the last commit has it" onClick={() => setConfirm(path)}>
                      <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 8h7a3.5 3.5 0 0 1 0 7H8" /><path d="m8 5-3 3 3 3" /></svg>
                    </button>
                    {canStage && stageButton(path, true)}
                  </>
                )}
              </li>
            );
          })}
          {marks.length > SHOWN_CHANGES && (
            <li><button type="button" className="list-row code-git-more" onClick={() => setShowAll((all) => !all)}>{showAll ? 'Show fewer' : `${marks.length - SHOWN_CHANGES} more`}</button></li>
          )}
        </ul>
      )}
      {onReview && shown.length > 0 && (
        <button type="button" className="list-row code-git-review" disabled={reading} title="Mobius reads what changed since the last commit and says what it would fix. It changes nothing." onClick={() => void review()}>
          <span className="code-git-name">{reading ? 'Reading the changes…' : 'Review with Mobius'}</span>
        </button>
      )}
    </section>
  );
}

/**
 * A file git left in conflict: each conflict with its two sides, this branch's and the one coming in, and Keep this /
 * Keep incoming / Keep both. Each choice saves the file; once none is left, Mark as settled stages it for the merge.
 */
function Conflicts({ text, lang, incoming, onWrite, onSettled, onEdit }: { text: string; lang: Lang; incoming: string; onWrite: (text: string) => void; onSettled: () => void; onEdit: () => void }) {
  const parts = useMemo(() => conflictParts(text), [text]);
  const total = parts?.filter((p) => p.kind === 'conflict').length ?? 0;
  let n = -1;
  return (
    <div className="code-conflicts" role="region" aria-label="Conflicts" tabIndex={-1} onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); onEdit(); } }}>
      <div className="code-conflicts-bar" role="status">
        {total > 0 ? <span>{total === 1 ? 'One conflict' : `${total} conflicts`} with {incoming}: choose what stays in each</span> : <span>No conflicts left in this file</span>}
        {total === 0 && <Button kind="primary" onClick={onSettled}>Mark as settled</Button>}
        <Button kind="quiet" title="Edit the file as text, markers and all (Esc)" onClick={onEdit}>Edit as text</Button>
      </div>
      {parts?.map((p, i) => {
        if (p.kind === 'text') return <div key={i} className="code-conflicts-text">{p.lines.map((l, k) => <div key={k} className="code-conflicts-line"><Line text={l} lang={lang} /></div>)}</div>;
        n += 1;
        const at = n;
        return (
          <div key={i} className="code-conflict" role="group" aria-label={`Conflict ${at + 1} of ${total}`}>
            <div className="code-conflict-side" data-side="ours">
              <div className="code-conflict-head"><span>This branch{p.oursName && p.oursName !== 'HEAD' ? ` (${p.oursName})` : ''}</span><button type="button" className="review-btn" onClick={() => onWrite(settleConflict(parts, at, 'ours'))}>Keep this</button></div>
              {p.ours.map((l, k) => <div key={k} className="code-conflicts-line"><Line text={l} lang={lang} /></div>)}
            </div>
            <div className="code-conflict-side" data-side="theirs">
              <div className="code-conflict-head"><span>Incoming{p.theirsName ? ` (${p.theirsName})` : ''}</span><button type="button" className="review-btn" onClick={() => onWrite(settleConflict(parts, at, 'theirs'))}>Keep incoming</button></div>
              {p.theirs.map((l, k) => <div key={k} className="code-conflicts-line"><Line text={l} lang={lang} /></div>)}
            </div>
            <div className="code-conflict-both"><button type="button" className="review-btn" onClick={() => onWrite(settleConflict(parts, at, 'both'))}>Keep both</button></div>
          </div>
        );
      })}
    </div>
  );
}

/** The Code menu's Run task…, heard by the open Code app. */
export const CODE_RUN_TASK_EVENT = 'mobius:code-run-task';
/** Code › Project snippets: opens the project's own snippet file (VS Code's .vscode/*.code-snippets), made on first use. */
export const CODE_SNIPPETS_EVENT = 'mobius:code-snippets';
/** Zen mode: the open file alone, full screen, centred (Code menu › Zen mode). */
export const CODE_ZEN_EVENT = 'mobius:code-zen';
const SNIPPET_FILE = '.vscode/project.code-snippets';
const SNIPPET_STARTER = `{
  // The project's own snippets: type a prefix in the editor and pick it from the list.
  // $1, $2 are places Tab goes to; \${1:name} starts with "name"; $0 is where the cursor ends.
  // "scope" names the languages (javascript, typescript, python...); leave it out for every language.
  "Log a value": {
    "prefix": "log",
    "body": ["console.log('$1', $1)$0"],
    "scope": "javascript,typescript",
    "description": "Print a value with its name"
  }
}
`;
const LAST_TASK_KEY = 'mobius.code.lastTask';
const lastTasks = (): Record<string, string> => { try { const v = JSON.parse(window.localStorage.getItem(LAST_TASK_KEY) ?? '{}') as unknown; return v && typeof v === 'object' ? v as Record<string, string> : {}; } catch { return {}; } };

/** Ctrl+\: split the editor. */
const isSplitKey = (e: globalThis.KeyboardEvent) => (e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && (e.key === '\\' || e.code === 'Backslash');

/** What was run last in each project and whether it keeps running, for Run at the foot. */
const LAST_RUN_KEY = 'mobius.code.lastRun';
const lastRuns = (): Record<string, CodeTask> => { try { const v = JSON.parse(window.localStorage.getItem(LAST_RUN_KEY) ?? '{}') as unknown; return v && typeof v === 'object' ? v as Record<string, CodeTask> : {}; } catch { return {}; } };

/** The tasks the open project names, the one run last first; null until its files are read. */
function useProjectTasks(code: CodeState): CodeTask[] | null {
  const [tasks, setTasks] = useState<CodeTask[] | null>(null);
  useEffect(() => {
    const project = code.project;
    const api = window.mobius.code;
    if (!project || !api) { setTasks([]); return; }
    const paths = code.entries.filter((e) => !e.folder).map((e) => e.path);
    const read = (f: string) => (paths.includes(f) ? api.read(project, f).then((r) => (isNotesFailure(r) ? null : r.text ?? null)).catch(() => null) : Promise.resolve(null));
    void Promise.all([read('package.json'), read('Cargo.toml'), read('Makefile'), read('.vscode/tasks.json')]).then(([packageJson, cargoToml, makefile, vscodeTasks]) => {
      const found = projectTasks({ packageJson, cargoToml, makefile, vscodeTasks }, packageManager(paths), /Win/.test(navigator.platform));
      const last = lastTasks()[project];
      setTasks(last ? [...found.filter((t) => t.command === last), ...found.filter((t) => t.command !== last)] : found);
    });
  }, [code.project]); // eslint-disable-line react-hooks/exhaustive-deps
  return tasks;
}

/**
 * Run a task (Ctrl+Shift+B): the commands the project names (package.json scripts, Cargo, Makefile targets), the one
 * run last first. One that keeps running (a dev server, a watcher) starts beside; the rest run in the Console.
 */
function RunTaskPicker({ code, onRun, onClose }: { code: CodeState; onRun: (task: CodeTask) => void; onClose: () => void }) {
  const [query, setQuery] = useState('');
  const [lit, setLit] = useState(0);
  const tasks = useProjectTasks(code);
  const found = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (tasks ?? []).filter((t) => !q || t.command.toLowerCase().includes(q) || (t.label ?? '').toLowerCase().includes(q));
  }, [tasks, query]);
  // What is typed that is not one of them runs as typed.
  const typed = query.trim() && !found.some((t) => t.command === query.trim()) ? { command: query.trim(), from: 'typed' as const, keep: false } : null;
  const rows: (CodeTask | NonNullable<typeof typed>)[] = typed ? [...found, typed] : found;
  const choose = (i: number) => { const t = rows[i]; onClose(); if (t) onRun({ command: t.command, from: t.from === 'typed' ? 'package.json' : t.from, keep: t.keep }); };
  return (
    <div className="code-quick-wrap" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="code-quick" role="dialog" aria-label="Run a task">
        <input
          autoFocus
          aria-label="Task to run"
          placeholder="Run a script, cargo or make target, or type a command"
          value={query}
          spellCheck={false}
          role="combobox"
          aria-expanded
          aria-controls="code-task-list"
          aria-activedescendant={rows[lit] ? `code-task-${lit}` : undefined}
          onChange={(e) => { setQuery(e.target.value); setLit(0); }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') { e.preventDefault(); setLit((i) => Math.min(rows.length - 1, i + 1)); }
            else if (e.key === 'ArrowUp') { e.preventDefault(); setLit((i) => Math.max(0, i - 1)); }
            else if (e.key === 'Enter') { e.preventDefault(); choose(lit); }
            else if (e.key === 'Escape') { e.preventDefault(); onClose(); }
          }}
        />
        <ul id="code-task-list" role="listbox" aria-label="Tasks">
          {rows.map((t, i) => (
            <li key={`${t.from}:${t.command}`} id={`code-task-${i}`} role="option" aria-selected={i === lit} onMouseEnter={() => setLit(i)} onMouseDown={(e) => e.preventDefault()} onClick={() => choose(i)}>
              <span className="code-quick-name">{'label' in t && t.label ? t.label : t.command}</span>
              <span className="code-quick-where">{t.from === 'typed' ? 'run as typed' : `${'label' in t && t.label ? `${t.command} · ` : ''}${t.from}${t.keep ? ' · keeps running' : ''}`}</span>
            </li>
          ))}
          {tasks !== null && rows.length === 0 && <li className="code-quick-none" role="presentation">This project names no tasks. Type a command to run.</li>}
        </ul>
      </div>
    </div>
  );
}

/** What Code gives its terminal: the open project (the terminal starts there) and links from output to its files. */
export interface CodeTerminalTools { project: string | null; linkify: (text: string, cwd: string) => ReactNode }

/** A command's output with the project's places in it (`src/a.ts:3:5`) as links to that line. */
export function LinkedOutput({ text, files, onGo, within = '' }: { text: string; files: ReadonlySet<string>; onGo?: (place: OutputPlace) => void; /** The project folder it was printed from. */ within?: string }) {
  if (!onGo || files.size === 0) return <>{text}</>;
  const lines = text.split('\n');
  return (
    <>
      {lines.map((line, i) => (
        <Fragment key={i}>
          {linkOutput(line, files, within).map((part, k) => (typeof part === 'string'
            ? <Fragment key={k}>{part}</Fragment>
            : <button key={k} type="button" className="code-out-link" title={`Go to ${part.path}, line ${part.line + 1}`} onClick={() => onGo(part)}>{part.text}</button>))}
          {i < lines.length - 1 ? '\n' : null}
        </Fragment>
      ))}
    </>
  );
}

/** Quick open (Ctrl+P): type part of a file's name, then Enter opens it. */
function QuickOpen({ code, onClose }: { code: CodeState; onClose: () => void }) {
  const [query, setQuery] = useState('');
  const [lit, setLit] = useState(0);
  const together = code.folders.length > 1;
  // This folder's files by their own path; the others' with their folder's name first, which can be typed too.
  const files = useMemo(() => {
    const own = code.entries.filter((e) => !e.folder).map((e) => e.path);
    return together ? [...own.map((p) => placeKey(code.project!, p)), ...code.folders.filter((f) => f.name !== code.project).flatMap((f) => f.entries.filter((e) => !e.folder).map((e) => placeKey(f.name, e.path)))] : own;
  }, [code.entries, code.folders, code.project, together]);
  const openTabs = useMemo(() => (together ? code.folders.flatMap((f) => f.tabs.map((t) => placeKey(f.name, t))) : code.tabs), [code.folders, code.tabs, together]);
  const here = together && code.open ? placeKey(code.project!, code.open.path) : code.open?.path;
  const found = useMemo(() => rankFiles(query, query ? files : [...openTabs.filter((t) => t !== here), ...files.filter((f) => !openTabs.includes(f))]), [query, files, openTabs, here]);
  const choose = (key: string | undefined) => { if (key) { const at = placeOf(key, code.project ?? ''); void (at.project === code.project ? code.openFile(at.path) : code.openIn(at.project, at.path)); } onClose(); };
  return (
    <div className="code-quick-wrap" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="code-quick" role="dialog" aria-label="Open a file">
        <input
          autoFocus
          aria-label="File to open"
          placeholder="Open a file by name"
          value={query}
          spellCheck={false}
          role="combobox"
          aria-expanded
          aria-controls="code-quick-list"
          aria-activedescendant={found[lit] ? `code-quick-${lit}` : undefined}
          onChange={(e) => { setQuery(e.target.value); setLit(0); }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') { e.preventDefault(); setLit((i) => Math.min(found.length - 1, i + 1)); }
            else if (e.key === 'ArrowUp') { e.preventDefault(); setLit((i) => Math.max(0, i - 1)); }
            else if (e.key === 'Enter') { e.preventDefault(); choose(found[lit]); }
            else if (e.key === 'Escape') { e.preventDefault(); onClose(); }
          }}
        />
        <ul id="code-quick-list" role="listbox" aria-label="Files">
          {found.map((key, i) => {
            const path = key.replace(/^\/\//, '');
            const name = path.split('/').pop() ?? path;
            const where = path.includes('/') ? path.slice(0, path.length - name.length - 1) : '';
            return (
              <li key={key} id={`code-quick-${i}`} role="option" aria-selected={i === lit} onMouseEnter={() => setLit(i)} onMouseDown={(e) => e.preventDefault()} onClick={() => choose(key)}>
                <FileGlyph />
                <span className="code-quick-name">{name}</span>
                {where && <span className="code-quick-where">{where}</span>}
              </li>
            );
          })}
          {found.length === 0 && <li className="code-quick-none" role="presentation">No file matches “{query}”.</li>}
        </ul>
      </div>
    </div>
  );
}

/** The files open as tabs, as Xcode's and VS Code's tab bars: a dot on one not saved, a middle click closes. */
function FileTabs({ code }: { code: CodeState }) {
  const together = code.folders.length > 1;
  const all = code.folders.flatMap((f) => f.tabs.map((path) => ({ project: f.name, path })));
  if (all.length === 0) return null;
  // The folder is named on a tab when files of more than one are open.
  const named = together && new Set(all.map((t) => t.project)).size > 1;
  return (
    <div className="code-tabs" role="tablist" aria-label="Open files">
      {all.map(({ project, path }) => {
        const name = path.split('/').pop() ?? path;
        const current = project === code.project && code.open?.path === path;
        const unsaved = code.unsavedIn(project, path);
        const whole = together ? `${project}/${path}` : path;
        return (
          <div key={placeKey(project, path)} className="code-tab" data-current={current || undefined} title={whole} draggable onDragStart={(e) => { e.dataTransfer.setData(TAB_DRAG, placeKey(project, path)); e.dataTransfer.effectAllowed = 'copy'; }} onAuxClick={(e) => { if (e.button === 1) { e.preventDefault(); void code.closeTabIn(project, path); } }}>
            <button type="button" role="tab" aria-selected={current} className="code-tab-main" onClick={() => { if (!current) void code.openIn(project, path); }}>
              <FileGlyph />
              <span className="code-tab-name">{name}</span>
              {named && <span className="code-tab-folder">{project}</span>}
            </button>
            <button type="button" className="code-tab-close" data-unsaved={unsaved || undefined} aria-label={`Close ${path}${named ? ` in ${project}` : ''}${unsaved ? ' (not saved)' : ''}`} title={unsaved ? 'Not saved: closing drops what was typed' : 'Close'} onClick={() => void code.closeTabIn(project, path)}>
              <svg viewBox="0 0 20 20" aria-hidden="true"><path d="m6 6 8 8M14 6l-8 8" /></svg>
            </button>
          </div>
        );
      })}
    </div>
  );
}

/** The test command (the person's to choose) and what the last run printed. */
const COVER_KEY = 'mobius.code.coverage';
/** The project's test coverage: read from the file its test tool wrote, again after each test run. */
function useCoverage(code: CodeState) {
  const files = useMemo(() => new Set(code.entries.filter((e) => !e.folder).map((e) => e.path)), [code.entries]);
  const [coverage, setCoverage] = useState<Coverage | null>(null);
  const [script, setScript] = useState<string | undefined>(undefined);
  const [shown, setShownState] = useState<boolean>(() => { try { return window.localStorage.getItem(COVER_KEY) !== '0'; } catch { return true; } });
  const setShown = (on: boolean) => { setShownState(on); try { window.localStorage.setItem(COVER_KEY, on ? '1' : '0'); } catch { /* Not kept. */ } };
  const project = code.project;
  const ranAt = code.tests.last;
  useEffect(() => {
    const api = window.mobius.code;
    if (!api || !project) { setCoverage(null); setScript(undefined); return undefined; }
    let live = true;
    void (async () => {
      const pkg = await api.read(project, 'package.json').catch(() => null);
      try { if (live) setScript(pkg && !isNotesFailure(pkg) && pkg.text ? (JSON.parse(pkg.text) as { scripts?: { test?: string } }).scripts?.test : undefined); } catch { if (live) setScript(undefined); }
      for (const from of COVERAGE_FILES) {
        const got = await api.read(project, from).catch(() => null);
        if (!live) return;
        if (got && !isNotesFailure(got) && typeof got.text === 'string') { setCoverage(readCoverage(from, got.text, files)); return; }
      }
      setCoverage(null);
    })();
    return () => { live = false; };
  }, [project, ranAt, files]);
  const args = code.tests.command ? coverageArgs(code.tests.command, script) : null;
  return { coverage, shown, setShown, args };
}
type CoverageState = ReturnType<typeof useCoverage>;

function TestsPanel({ code, onGo, cover, onFix }: { code: CodeState; onGo?: (place: OutputPlace) => void; cover?: CoverageState; /** Fix with Mobius: starts its edit-and-test loop on what failed. */ onFix?: (failures: CodeTestFailure[]) => void }) {
  const files = useMemo(() => new Set(code.entries.filter((e) => !e.folder).map((e) => e.path)), [code.entries]);
  const { tests } = code;
  const [editing, setEditing] = useState(false);
  const [command, setCommand] = useState('');
  useEffect(() => { setEditing(false); }, [code.project]);
  const start = () => { setCommand(tests.command ?? tests.suggested ?? ''); setEditing(true); };
  const save = async (e: FormEvent) => { e.preventDefault(); if (await code.setTestCommand(command)) setEditing(false); };
  const last = tests.last;
  const summary = tests.running ? 'Running…' : last ? (last.stopped ? `Stopped · ${last.seconds} s` : last.timedOut ? 'Ran out of time' : last.passed ? `Passed · ${last.seconds} s` : `Failed · ${last.seconds} s`) : '';
  return (
    <section className="code-tests code-panel">
      <header className="code-tests-head">
        {summary ? <span className="code-tests-summary" data-state={tests.running ? 'running' : last?.passed ? 'pass' : 'fail'} role="status">{summary}{tests.by === 'assistant' && !tests.running ? ' · run by Mobius' : ''}</span> : <span className="code-tests-summary">{tests.command ? 'Not run yet' : 'No test command'}</span>}
        <span className="code-tests-actions">
          {!editing && tests.command && <code className="code-tests-command" title={tests.ran && !tests.running ? 'What the last run ran: your test command narrowed to one test' : "The command Mobius runs for this project's tests"}>{tests.ran && !tests.running ? tests.ran : tests.command}</code>}
          {!editing && <Button kind="quiet" onClick={start}>{tests.command ? 'Change' : 'Choose command'}</Button>}
          {!editing && tests.command && !tests.running && cover?.args && <button type="button" className="btn" title="Run the tests so they also write which lines they ran, shown in the editor's margin" onClick={() => void code.runTests({ key: '\u0001coverage', args: cover.args })}>Run with coverage</button>}
          {!editing && onFix && last && !last.passed && !last.stopped && !tests.running && <button type="button" className="btn" title={`Mobius changes the code and runs the failing tests until they pass, up to ${FIX_TRIES} tries, then tells you what it found`} onClick={() => onFix(last.failures ?? [])}>Fix with Mobius</button>}
          {!editing && tests.command && (tests.running && tests.by === 'person'
            ? <button type="button" className="btn" onClick={() => void code.stopTests()}>Stop</button>
            : <button type="button" className="btn primary" disabled={tests.running} onClick={() => void code.runTests()}>Run</button>)}
        </span>
      </header>
      {editing && (
        <form className="code-tests-form" onSubmit={(e) => void save(e)}>
          <input autoFocus aria-label="Test command" placeholder="npm test" value={command} maxLength={500} onChange={(e) => setCommand(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') setEditing(false); }} />
          <button type="button" className="btn" onClick={() => setEditing(false)}>Cancel</button>
          <button type="submit" className="btn primary">Save</button>
          <p className="code-tests-note">Runs in the project folder on this computer. Mobius can run it to check its work, but only you choose what it is.</p>
        </form>
      )}
      {!editing && !tests.command && !last && <p className="code-tests-note">Choose the command that runs this project’s tests{tests.suggested ? `, such as ${tests.suggested}` : ''}. Mobius can then run it to check a change before you keep it.</p>}
      {cover?.coverage && cover.coverage.lines > 0 && (
        <p className="code-tests-coverage" role="status" aria-label="Coverage">
          <span>Coverage <strong>{Math.round((cover.coverage.covered / cover.coverage.lines) * 100)}%</strong> · {cover.coverage.covered} of {cover.coverage.lines} lines ran · from <code>{cover.coverage.from}</code></span>
          <button type="button" className="code-status-btn" aria-pressed={cover.shown} title="Show which lines ran (green) and which did not (red) in the editor's margin" onClick={() => cover.setShown(!cover.shown)}>In the margin</button>
        </p>
      )}
      {last && !last.passed && !tests.running && (last.failures?.length ?? 0) > 0 && (
        <ul className="code-tests-failing" aria-label="Failing">
          {last.failures!.slice(0, 20).map((f, i) => {
            const path = f.file ? projectFile(f.file, files) : null;
            const go = path && onGo ? () => onGo({ text: f.file!, path, line: Math.max(0, (f.line ?? 1) - 1), character: 0 }) : undefined;
            return (
              <li key={i}>
                {go ? <button type="button" className="code-tests-fail" onClick={go} title="Open this place">{failureLine(f)}</button> : <span className="code-tests-fail">{failureLine(f)}</span>}
              </li>
            );
          })}
          {last.failures!.length > 20 && <li className="code-tests-note">and {last.failures!.length - 20} more</li>}
        </ul>
      )}
      {last && (
        <pre className="code-tests-output" aria-label="Test output">
          {last.output.split('\n').map((l, i) => <span key={i} data-kind={testLineKind(l)}><LinkedOutput text={l} files={files} {...(onGo ? { onGo } : {})} />{'\n'}</span>)}
        </pre>
      )}
    </section>
  );
}

/** Commands run in the project's folder: the person's, typed here, and Mobius's, each of which it asked to run. */
function ConsolePanel({ code, onGo, onTasks }: { code: CodeState; onGo?: (place: OutputPlace) => void; onTasks?: () => void }) {
  const files = useMemo(() => new Set(code.entries.filter((e) => !e.folder).map((e) => e.path)), [code.entries]);
  const linked = onGo ? { onGo } : {};
  const [command, setCommand] = useState('');
  const [keep, setKeep] = useState(false);
  const out = useRef<HTMLDivElement>(null);
  useEffect(() => { out.current?.scrollTo({ top: out.current.scrollHeight }); }, [code.consoleRuns]);
  const running = code.consoleRuns.some((r) => r.result === null);
  const submit = (e: FormEvent) => { e.preventDefault(); const c = command.trim(); if (!c || (running && !keep)) return; setCommand(''); void (keep ? code.startProcess(c) : code.runCommand(c)); };
  const live = code.processes.filter((p) => p.running || Date.now() - p.started < 600_000);
  return (
    <section className="code-console code-panel">
      {live.length > 0 && (
        <ul className="code-procs" aria-label="Running">
          {live.map((p) => (
            <li key={p.id} className="code-proc" data-running={p.running || undefined}>
              <div className="code-proc-head">
                <span className="code-proc-dot" aria-hidden="true" />
                <span className="code-console-cmd">{p.by === 'assistant' ? 'Mobius › ' : '› '}{p.command}</span>
                <span className="photo-meta" role="status">{p.running ? 'Running' : p.code === null ? 'Stopped' : `Exited with ${p.code}`}</span>
                {p.running && <button type="button" className="btn" aria-label={`Stop ${p.command}`} onClick={() => void code.stopProcess(p.id)}>Stop</button>}
              </div>
              <pre aria-label={`Output of ${p.command}`}><LinkedOutput text={p.output.split('\n').slice(-8).join('\n')} files={files} {...linked} /></pre>
            </li>
          ))}
        </ul>
      )}
      <div className="code-console-out" ref={out} role="log" aria-label="Console output">
        {code.consoleRuns.length === 0 && <p className="code-tests-note">Run a command in the project's folder, such as git status or npm install. Mobius can run one too, and asks you each time.</p>}
        {code.consoleRuns.map((r, i) => (
          <div key={i} className="code-console-run" data-by={r.by}>
            <div className="code-console-cmd"><span aria-hidden="true">{r.by === 'assistant' ? 'Mobius ›' : '›'}</span> {r.command}</div>
            {r.result === null ? <div className="code-tests-note" role="status">Running…</div> : <pre>{r.result.output ? <LinkedOutput text={r.result.output} files={files} {...linked} /> : r.result.passed ? '(no output)' : `exited with ${r.result.code ?? 'no code'}`}</pre>}
          </div>
        ))}
      </div>
      <form className="code-console-form" onSubmit={submit}>
        <span aria-hidden="true">›</span>
        <input aria-label="Command" placeholder="A command to run in this project" value={command} maxLength={2000} spellCheck={false} autoCapitalize="off" onChange={(e) => setCommand(e.target.value)} />
        <label className="code-keep"><input type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} /> Keep running</label>
        <button type="submit" className="btn" disabled={(running && !keep) || !command.trim()}>{keep ? 'Start' : 'Run'}</button>
        {onTasks && <button type="button" className="btn" title={`The project's scripts and targets (${keyLabel('Shift+B')})`} onClick={onTasks}>Tasks…</button>}
      </form>
    </section>
  );
}

function OutlinePanel({ text, lang, onGo }: { text: string; lang: Lang; onGo: (line: number) => void }) {
  const entries = useMemo(() => codeOutline(text, lang), [text, lang]);
  if (!entries.length) return <p className="code-outline-empty muted">Nothing to outline in this file.</p>;
  return (
    <ul className="code-outline" aria-label="What this file defines">
      {entries.map((e) => (
        <li key={`${e.line}:${e.name}`} style={{ paddingLeft: `calc(var(--sp-2) + ${e.depth * 12}px)` }}>
          <button type="button" onClick={() => onGo(e.line)} title={`Line ${e.line}`}>
            <span className="code-outline-kind">{e.kind}</span>
            <span className="code-outline-name">{e.name}</span>
            <span className="code-outline-line">{e.line}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

/** How many files the start page shows, and how many lines of each. */
const START_FILES = 6, START_LINES = 18;

/** The top of a file as a small page, in its own colors. */
function FileFace({ path, text }: { path: string; text: string }) {
  const rows = useMemo(() => { const lines = text.split('\n', START_LINES).map((l) => l.slice(0, 90)); return colourLines(lines, langOf(path)); }, [path, text]);
  return <span className="code-none-face" aria-hidden="true">{rows.map((row, r) => <span key={r}>{row.map((t, k) => <span key={k} className={`tok-${t.k}`}>{t.t}</span>)}{'\n'}</span>)}</span>;
}

/** What shows while no file is open: the files worked on last as small pages, and the few things to do next. */
function NoFileOpen({ code, onQuick }: { code: CodeState; onQuick: () => void }) {
  const files = code.entries.filter((e) => !e.folder);
  const changed = code.git.repo ? code.git.changes.length : 0;
  // Opened lately, then changed, then what a project keeps at its top.
  const shown = useMemo(() => {
    const there = new Set(code.entries.filter((e) => !e.folder).map((e) => e.path));
    const top = [...there].filter((p) => !p.includes('/')).sort((a, b) => Number(/^readme/i.test(b)) - Number(/^readme/i.test(a)));
    return [...new Set([...code.recent, ...(code.git.repo ? code.git.changes.map((c) => c.path) : []), ...top, ...there])].filter((p) => there.has(p)).slice(0, START_FILES);
  }, [code.entries, code.recent, code.git]);
  const [texts, setTexts] = useState<ReadonlyMap<string, string>>(new Map());
  const key = shown.join('\n');
  useEffect(() => {
    const api = window.mobius.code, project = code.project;
    if (!api || !project || !key) return;
    let gone = false;
    void Promise.all(key.split('\n').map((path) => api.read(project, path).then((got) => [path, isNotesFailure(got) ? '' : got.text ?? ''] as const, () => [path, ''] as const)))
      .then((read) => { if (!gone) setTexts(new Map(read)); });
    return () => { gone = true; };
  }, [key, code.project]);
  return (
    <div className="code-none" role="region" aria-label="No file open">
      <div className="code-none-inner">
        <div className="code-none-head">
          <h2 className="code-none-title">{code.project}</h2>
          <p className="code-none-sub">{files.length === 1 ? '1 file' : `${files.length} files`}{code.git.repo ? ` · ${code.git.branch || 'no branch'}${changed ? ` · ${changed === 1 ? '1 change' : `${changed} changes`}` : ''}` : ''}</p>
        </div>
        <div className="code-none-do" role="group" aria-label="Start">
          <button type="button" className="btn primary" title={`Open a file (${keyLabel('P')})`} onClick={onQuick}>Open a file…</button>
          <button type="button" className="btn" title={`New file (${keyLabel('N')})`} onClick={() => sendCommand('new-file')}>New file…</button>
          {code.tests.command && <button type="button" className="btn" title={code.tests.command} disabled={code.tests.running} onClick={() => void code.runTests()}>Run tests</button>}
        </div>
        {shown.length > 0 && (
          <div className="starts-row" role="group" aria-label="Files">
            {shown.map((path) => {
              const name = path.split('/').pop() ?? path;
              return (
                <button key={path} type="button" className="starts-item" title={path} onClick={() => void code.openFile(path)}>
                  <span className="starts-item-face"><FileFace path={path} text={texts.get(path) ?? ''} /></span>
                  <span className="starts-item-name">{name}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

/** The open file: as Mobius changed it (to keep or discard) or as you type it, and the project's tests below. */
/** Code's own tabs in the top bar (View is the shell's): Home, Run and Source; Debug comes while debugging. */
const CODE_TABS = [{ id: 'home', label: 'Home', key: 'H' }, { id: 'run', label: 'Run', key: 'R' }, { id: 'source', label: 'Source', key: 'S' }] as const;
const debugIcon = <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M7 7.5a3 3 0 0 1 6 0v4a3 3 0 0 1-6 0zM10 7.5v7M4 10h3M13 10h3M5 5.5l2 1.5M15 5.5l-2 1.5M5 15l2-1.5M15 15l-2-1.5" /></svg>;
function CodeTabs({ debugging }: { debugging: boolean }) {
  useToolbarTabs(CODE_TABS);
  useContextualTab({ id: 'debug', label: 'Debug', icon: debugIcon, key: 'J', when: debugging });
  return null;
}
const codeText = (label: string, title: string, onClick: () => void, extra: { pressed?: boolean; disabled?: boolean } = {}) => (
  <button type="button" className="strip-btn bar-text-btn" title={title} disabled={extra.disabled}
    {...(extra.pressed === undefined ? {} : { 'aria-pressed': extra.pressed })} onMouseDown={(e) => e.preventDefault()} onClick={onClick}>{label}</button>
);

export function CodeEditor({ code, review, listPanels = [], terminal, onAsk, onDraft, busy = false, background }: { /** Background tasks of this project, each in its own worktree. */ background?: CodeTasksProps; /** Mobius is working: Fix with Mobius waits, and Ctrl+. is left to stop it. */ busy?: boolean; /** Sends a request to Mobius (Fix with Mobius). */ onAsk?: (prompt: string) => void; /** Puts a request in Mobius's box for the person to finish (Ask Mobius about a picked element). */ onDraft?: (prompt: string) => void; code: CodeState; review?: { conversation: string; settled?: boolean } | null; /** The app's list, from the frame: its left panel. */ listPanels?: readonly PanelSpec[]; /** The workspace's terminal, Code's Terminal panel (the Terminal app folded in): given the open project, and links from its output to the project's files. */ terminal?: (tools: CodeTerminalTools) => ReactNode }) {
  const file = code.open && code.project ? `code/${code.project}/${code.open.path}` : null;
  const [bar, setBar] = useState<BarMode | null>(null);
  const [quick, setQuick] = useState(false);
  // Run a task (Ctrl+Shift+B, or the Code menu): the picker, and the Console shown for what it runs.
  const [tasks, setTasks] = useState(false);
  // File history (the editor's menu, a click on a line's blame): the History panel, on the open file.
  const [historyAsk, setHistoryAsk] = useState<{ n: number; path: string; commit?: string } | null>(null);
  const fileHistory = (path: string, commit?: string) => setHistoryAsk((was) => ({ n: (was?.n ?? 0) + 1, path, ...(commit ? { commit } : {}) }));
  const [showConsole, setShowConsole] = useState(0);
  const runTaskRef = useRef<(task: CodeTask) => void>(() => {});
  useEffect(() => {
    // With a task (Run's list), it runs; without one, the picker opens.
    const open = (e: Event) => { const task = (e as CustomEvent<CodeTask | null>).detail; if (task) runTaskRef.current(task); else if (code.project) setTasks(true); };
    window.addEventListener(CODE_RUN_TASK_EVENT, open);
    return () => window.removeEventListener(CODE_RUN_TASK_EVENT, open);
  }, [code.project]);
  useEffect(() => {
    const open = () => {
      if (!code.project) return;
      const own = code.entries.find((e) => !e.folder && /^\.vscode\/[^/]+\.code-snippets$/.test(e.path));
      if (own) { void code.openFile(own.path); return; }
      void code.createFile(SNIPPET_FILE).then((made) => { if (made) code.setDraft(SNIPPET_STARTER); });
    };
    window.addEventListener(CODE_SNIPPETS_EVENT, open);
    return () => window.removeEventListener(CODE_SNIPPETS_EVENT, open);
  }, [code]);
  const runTask = (task: CodeTask) => {
    const project = code.project;
    if (!project) return;
    try { window.localStorage.setItem(LAST_TASK_KEY, JSON.stringify({ ...lastTasks(), [project]: task.command })); window.localStorage.setItem(LAST_RUN_KEY, JSON.stringify({ ...lastRuns(), [project]: task })); } catch { /* Not kept. */ }
    setShowConsole((n) => n + 1);
    void (task.keep ? code.startProcess(task.command) : code.runCommand(task.command));
  };
  runTaskRef.current = runTask;
  // Ctrl+P opens a file by name from anywhere in the app.
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.altKey && e.shiftKey && e.key.toLowerCase() === 'b' && code.project) { e.preventDefault(); setTasks(true); return; }
      if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'p' && code.project) {
        e.preventDefault();
        // In the second editor, Ctrl+P opens a file there.
        // A third or fourth editor opens its own (MorePane).
        if ((document.activeElement as HTMLElement | null)?.closest('.code-pane-more')) return;
        if ((document.activeElement as HTMLElement | null)?.closest('.code-pane-side')) setSideQuick(true); else setQuick(true);
      }
      // F6 and Shift+F6 move the keyboard between the two editors of a split, as in VS Code.
      if (e.key === 'F6' && !e.altKey && !e.ctrlKey && !e.metaKey && document.querySelector('.code-pane-side .ed-input')) {
        e.preventDefault();
        const all = [...document.querySelectorAll<HTMLElement>('.code-main .code-pane')].filter((pane) => pane.querySelector('.ed-input'));
        const at = all.findIndex((pane) => pane.contains(document.activeElement));
        const next = all[((at < 0 ? 0 : at) + (e.shiftKey ? all.length - 1 : 1)) % all.length];
        next?.querySelector<HTMLTextAreaElement>('.ed-input')?.focus({ preventScroll: true });
      }
      // Ctrl+\ splits the editor: the open file beside itself, or the split closed when there is one.
      if (isSplitKey(e) && code.open && !splitFirst.current) {
        e.preventDefault();
        splitRef.current();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [code.project, code.open]); // eslint-disable-line react-hooks/exhaustive-deps
  // With the Desk on that key is the list's too, in every app. In front of an open file it splits, and Alt+L is the
  // list. A layout effect, so it listens before the panels do.
  const splitFirst = useRef(false);
  useLayoutEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (!splitFirst.current || !isSplitKey(e)) return;
      // Another app beside Code, or in front of it, keeps the key.
      const at = e.target instanceof Element ? e.target.closest('.ui-panels') : null;
      if ((at && at.getAttribute('data-app') !== 'code') || !document.querySelector<HTMLElement>('.code-page')?.offsetParent) return;
      e.preventDefault();
      splitRef.current();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);
  useEffect(() => { setBar(null); }, [code.open?.path]);
  // Compare: the open file beside the last commit's. Opened from Changes, or with Compare on the file's bar.
  const [compare, setCompare] = useState(false);
  // Markdown preview (Ctrl+Shift+V, or Preview on the file's bar): the file as it reads, until Edit.
  const [mdPreview, setMdPreview] = useState(false);
  useEffect(() => { setMdPreview(false); }, [code.open?.path]);
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && !e.altKey && e.key.toLowerCase() === 'v' && code.open && isMarkdown(code.open.path) && document.querySelector('.code-page')) { e.preventDefault(); setMdPreview((v) => !v); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [code.open]);
  /** A file in conflict shows its conflicts to settle, until Edit as text. */
  const [rawConflict, setRawConflict] = useState(false);
  useEffect(() => { setRawConflict(false); }, [code.open?.path]);
  const openMark = code.open && code.git.repo ? code.git.changes.find((c) => c.path === code.open!.path) : undefined;
  const inConflict = openMark !== undefined && gitMark(openMark.status).letter === 'C';
  /** Stages the open file once its conflicts are settled: git takes it as resolved. */
  const markSettled = async () => {
    const project = code.project;
    const path = code.open?.path;
    if (!project || !path || !window.mobius.code?.stage) return;
    if (code.dirty) await code.save();
    const done = await window.mobius.code.stage(project, [path]).catch(() => null);
    if (!done || isNotesFailure(done)) { code.setMessage(done?.message ?? 'Git would not take the file.'); return; }
    await code.reload();
  };
  useEffect(() => {
    const take = () => { if (comparePath !== null && comparePath === code.open?.path) { comparePath = null; setCompare(true); } };
    setCompare(false);
    take();
    window.addEventListener(COMPARE_EVENT, take);
    return () => window.removeEventListener(COMPARE_EVENT, take);
  }, [code.open?.path]);
  const splitRef = useRef<() => void>(() => {});
  const one = useOneBar(), desk = useNoSide();
  splitFirst.current = desk && code.open !== null;
  const part = useCodePart();
  // Changes and History, asked for from the list (Versions), and Changes for a task's branch, which it then offers.
  const [showChanges, setShowChanges] = useState(0);
  const historyNow = useRef<() => void>(() => {});
  useEffect(() => {
    if (!desk) return undefined;
    const changes = () => setShowChanges((n) => n + 1);
    const asked = (e: Event) => { if ((e as CustomEvent<string>).detail === 'history') historyNow.current(); else changes(); };
    if (branchWaits()) changes();
    window.addEventListener(CODE_PANEL_EVENT, asked);
    window.addEventListener(START_BRANCH_EVENT, changes);
    return () => { window.removeEventListener(CODE_PANEL_EVENT, asked); window.removeEventListener(START_BRANCH_EVENT, changes); };
  }, [desk]);
  // A command Mobius runs shows where it can be seen: the Console panel opens for it.
  const assistantRuns = code.consoleRuns.filter((r) => r.by === 'assistant').length;
  const [kept, setKept] = useState(false);
  const [before, setBefore] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    const check = async () => {
      if (!review) { setKept(false); return; }
      const last = await window.mobius.changes?.lastTurn(review.conversation).catch(() => null);
      const id = last && 'checkpoint' in last ? turnId(review.conversation, last.checkpoint) : null;
      if (live) setKept(id !== null && file !== null && fileKept(id, file));
    };
    void check();
    window.addEventListener(KEPT_EVENT, check);
    return () => { live = false; window.removeEventListener(KEPT_EVENT, check); };
    // Checked again when the file changes (a new turn's change is not kept yet) and when a turn ends, so a check made
    // while it ran cannot leave its change hidden.
  }, [review?.conversation, review?.settled, file, code.open?.modified]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!review || kept || !file) { setBefore(undefined); return; }
    return readBefore(review.conversation, file, setBefore, () => setBefore(undefined));
  }, [review?.conversation, review?.settled, kept, file, code.open?.modified]); // eslint-disable-line react-hooks/exhaustive-deps
  const rows = useMemo(() => (before !== undefined && code.open?.text != null ? lineDiff(before ?? '', code.open.text) : null), [before, code.open?.text]);
  // What was kept change by change is of one turn: the next one starts with nothing kept.
  useEffect(() => { if (review && review.settled === false) forgetKeptParts(review.conversation); }, [review?.conversation, review?.settled]); // eslint-disable-line react-hooks/exhaustive-deps
  const showSuggestion = rows !== null && rows.some((r) => r.kind !== 'same') && !code.dirty;
  // Review Mobius's changes: every file of this project its last turn changed, one under another.
  const turnFiles = useTurnFiles(code, review);
  const [turnView, setTurnView] = useState(false);
  const showTurn = turnView && !!review && turnFiles.paths.length > 0;
  useEffect(() => { if (turnFiles.paths.length === 0) setTurnView(false); }, [turnFiles.paths.length]);
  const keepAll = async () => {
    if (!review) return;
    const id = await turnShown(review.conversation, 'code');
    if (id) keepTurn(id, 'code');
    setKept(true);
  };
  /** Keeps what the turn did to the open file alone: its other files still wait, each under its own lines. */
  const keepFile = async () => {
    if (!review || !file) return;
    const id = await turnShown(review.conversation, 'code');
    if (id) await window.mobius.changes?.kept?.(review.conversation, id.slice(review.conversation.length + 1), file).catch(() => undefined);
    setKept(true);
  };
  const discardAll = async () => {
    if (!review || !file) return;
    await discardFiles(review.conversation, [file]);
    await code.reload();
  };
  // ⌘⏎ keeps and ⌘⌫ discards while a suggestion is shown, as in the rest of Mobius.
  // Not while Mobius's turn still runs: its change is shown as it lands, and kept or put back once it is whole.
  const running = useContext(TurnRunningContext);
  const jump = useRef<((line: number) => void) | null>(null);
  const lsp = useLanguage(code);
  const cover = useCoverage(code);
  // "@" in Mobius's box attaches the project's files, its problems and the last test run (composer/mention.ts).
  const mentionState = useRef({ code, problems: lsp.problems });
  mentionState.current = { code, problems: lsp.problems };
  useEffect(() => offerMentions((query) => {
    const { code: c, problems } = mentionState.current;
    const project = c.project;
    if (!project) return [];
    const extra: Mention[] = [];
    const words = (w: string) => !query || w.toLowerCase().startsWith(query);
    const counted = [...problems.entries()].filter(([, items]) => items.length > 0);
    if (counted.length > 0 && words('problems')) {
      extra.push({ key: ':problems', label: 'problems', detail: `What the language servers found (${counted.reduce((n, [, i]) => n + i.length, 0)})`, pick: async () => ({ kind: 'file', title: 'Problems', source: `code/${project}/:problems`, text: counted.map(([path, items]) => items.slice(0, 50).map((p) => `${path}:${p.line + 1}:${p.character + 1} ${p.severity}: ${p.message}`).join('\n')).join('\n').slice(0, 20_000) }) });
    }
    const last = c.tests.last;
    if (last && words('tests')) {
      extra.push({ key: ':tests', label: 'tests', detail: `The last test run (${last.passed ? 'passed' : 'failed'})`, pick: async () => ({ kind: 'file', title: 'Last test run', source: `code/${project}/:tests`, text: `${c.tests.command ?? 'Tests'} ${last.passed ? 'passed' : 'failed'}:\n${last.output.slice(-8000)}` }) });
    }
    // This folder's files first, then those of the folders open with it, named with theirs.
    const inFolder = (name: string, list: readonly CodeEntry[]) => fileMatches(list.filter((e) => !e.folder).map((e) => e.path), query).map((path): Mention => ({
      key: name === project ? path : `${name}/${path}`,
      label: path.split('/').pop() ?? path,
      detail: name === project ? path : `${name}/${path}`,
      pick: async () => {
        const got = await window.mobius.code?.read(name, path);
        if (!got || isNotesFailure(got) || got.text === null) return null;
        return { kind: 'file', title: path.split('/').pop() ?? path, source: `code/${name}/${path}`, text: got.text };
      },
    }));
    return [...extra, ...inFolder(project, c.entries), ...c.folders.filter((f) => f.name !== project).flatMap((f) => inFolder(f.name, f.entries))];
  }), []);
  // Auto save (Settings › Code). Leaving the file saves through the language tools, so format and sort on save still
  // happen; a pause in typing saves the text as it is, so nothing moves under the cursor.
  const autoSave = useAutoSaveMode();
  useAutoSave(autoSave, code.open?.path ?? null, code.draft, code.dirty, Boolean(code.clash) || inConflict, () => (autoSave === 'pause' ? code.save() : lsp.save()), () => document.querySelector<HTMLElement>('.code-page .code-editor'));
  // A notebook shows as cells; Edit as JSON shows its file as text until another file opens.
  const [rawNotebook, setRawNotebook] = useState<string | null>(null);
  const termFiles = useMemo(() => new Map(code.folders.map((f) => [f.name, new Set(f.entries.filter((e) => !e.folder).map((e) => e.path))])), [code.folders]);
  const preview = useCodePreview(code);
  const [screenMenu, setScreenMenu] = useState<{ x: number; y: number } | null>(null);
  const base = useGitBase(code);
  const [parts, stageParts] = useFileParts(code, compare);
  // The split: a second editor beside the first (Ctrl+\\), with its own find bar and language smarts.
  const side = useSideFile(code);
  const sideLsp = useLanguage(side.state && !side.shared ? side.state : NO_FILE(code));
  const sideBase = useGitBase(side.state ?? NO_FILE(code));
  const [sideBar, setSideBar] = useState<BarMode | null>(null);
  const [sideQuick, setSideQuick] = useState(false);
  useEffect(() => { setSideBar(null); }, [side.path]);
  /** The first of the folders open together: what the split is remembered for. */
  const lead = code.folders[0]?.name ?? null;
  // Editors beyond the second (the third and fourth), by their slot: 2 and 3. Each keeps its own file.
  const [more, setMore] = useState<{ slot: number; initial?: string }[]>([]);
  useEffect(() => {
    setMore(lead ? Array.from({ length: morePanes(lead) }, (_, i) => ({ slot: i + 2 })) : []);
  }, [lead]);
  const setMoreKept = (next: { slot: number; initial?: string }[]) => { setMore(next); if (lead) keepMorePanes(lead, next.length); };
  const panes = 1 + (side.state ? 1 : 0) + more.length;
  /** Another editor beside the others, on `path`: the second first, then a third and a fourth. */
  const addPane = (path: string) => {
    if (!side.path) { void side.open(path).then(() => requestAnimationFrame(() => document.querySelector<HTMLTextAreaElement>('.code-pane-side .ed-input')?.focus({ preventScroll: true }))); return; }
    if (more.length >= MOST_PANES - 2) return;
    const slot = [2, 3].find((n) => !more.some((m) => m.slot === n)) ?? 2;
    setMoreKept([...more, { slot, initial: path }]);
  };
  const closePane = (slot: number) => setMoreKept(more.filter((m) => m.slot !== slot));
  // A tab dragged from one editor to another opens there; dropped on the edge, it opens in a new editor.
  const [dragging, setDragging] = useState(false);
  useEffect(() => {
    const on = (e: DragEvent) => { if (e.dataTransfer?.types.includes(TAB_DRAG)) setDragging(true); };
    const off = () => setDragging(false);
    window.addEventListener('dragstart', on);
    window.addEventListener('dragend', off);
    window.addEventListener('drop', off);
    return () => { window.removeEventListener('dragstart', on); window.removeEventListener('dragend', off); window.removeEventListener('drop', off); };
  }, []);
  // Zen mode: the first editor alone, full screen where the window allows, centred; Esc (or leaving full screen) ends it.
  const [zen, setZen] = useState(false);
  const mainRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const on = () => setZen((z) => !z);
    window.addEventListener(CODE_ZEN_EVENT, on);
    return () => window.removeEventListener(CODE_ZEN_EVENT, on);
  }, []);
  useEffect(() => {
    if (!zen) { if (document.fullscreenElement && document.fullscreenElement === mainRef.current) void document.exitFullscreen().catch(() => {}); return undefined; }
    void mainRef.current?.requestFullscreen?.().catch(() => {});
    requestAnimationFrame(() => document.querySelector<HTMLTextAreaElement>('.code-pane-main .ed-input')?.focus({ preventScroll: true }));
    let full = false;
    const changed = () => { if (document.fullscreenElement === mainRef.current) full = true; else if (full) setZen(false); };
    // Esc ends it once nothing in the editor took the key (a find bar, a suggestion, a peek).
    const key = (e: globalThis.KeyboardEvent) => { if (e.key === 'Escape' && !e.defaultPrevented) setZen(false); };
    document.addEventListener('fullscreenchange', changed);
    window.addEventListener('keydown', key);
    return () => { document.removeEventListener('fullscreenchange', changed); window.removeEventListener('keydown', key); };
  }, [zen]);
  const dropTo = (open: (path: string) => unknown) => ({
    onDragOver: (e: React.DragEvent) => { if (e.dataTransfer.types.includes(TAB_DRAG)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } },
    onDrop: (e: React.DragEvent) => { const path = e.dataTransfer.getData(TAB_DRAG); if (!path) return; e.preventDefault(); setDragging(false); void open(path); },
  });
  const [showProblems, setShowProblems] = useState(0);
  // Ctrl+Shift+F shows Search with its box ready.
  const [showSearch, setShowSearch] = useState(0);
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && !e.altKey && e.key.toLowerCase() === 'f' && code.project) { e.preventDefault(); setShowSearch((n) => n + 1); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [code.project]);
  const [showTests, setShowTests] = useState(0);
  // The Tests panel waits until there is something to say: it comes up as a run starts, the person's or Mobius's.
  useEffect(() => { if (code.tests.running) setShowTests((n) => n + 1); }, [code.tests.running]);
  // Debugging: breakpoints in the gutter, the Debug panel (left) and Debug console (bottom), F5 and the steps.
  const debug = useDebugger(code);
  const [showDebug, setShowDebug] = useState(0);
  const [showDebugConsole, setShowDebugConsole] = useState(0);
  const [showTools, setShowTools] = useState(0);
  const [showLocalHistory, setShowLocalHistory] = useState(0);
  const [showTasks, setShowTasks] = useState(0);
  // The Terminal and Pull requests panels, brought up from the Run and Source tabs.
  const [showTerminal, setShowTerminal] = useState(0);
  const [showPulls, setShowPulls] = useState(0);
  const [showHistory, setShowHistory] = useState(0);
  const startDebug = (path: string | null) => { setShowDebug((n) => n + 1); setShowDebugConsole((n) => n + 1); void debug.start(path); };
  // Where the program stopped comes into view.
  useEffect(() => {
    const f = debug.stop?.frames[0];
    if (debug.stops === 0) return;
    setShowDebug((n) => n + 1);
    if (f?.path) void lsp.goTo({ path: f.path, line: f.line - 1, character: 0, ...(debug.project ? { project: debug.project } : {}) });
  }, [debug.stops]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (!debug.available || !code.project || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === 'F5' && !e.shiftKey) {
        e.preventDefault();
        if (debug.running) { if (debug.stop) debug.step('continue'); } else if (debug.chosen) startDebug(null); else if (code.open && canDebug(code.open.path)) startDebug(code.open.path);
      } else if (e.key === 'F5' && e.shiftKey && debug.running) { e.preventDefault(); debug.end(); }
      else if (debug.stop && e.key === 'F10' && !e.shiftKey) { e.preventDefault(); debug.step('next'); }
      else if (debug.stop && e.key === 'F11') { e.preventDefault(); debug.step(e.shiftKey ? 'stepOut' : 'stepIn'); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });
  /** The editor's breakpoints and paused line for a file, when its program can be debugged. */
  const debugFor = (path: string | undefined, project: string | null = code.project): ComponentProps<typeof CodeText>['debug'] => (debug.available && path && project === debug.project && canDebug(path) ? {
    breakpoints: debug.breakpoints.get(path) ?? [], at: stoppedLine(debug.stop, debug.frame, path), toggle: (line: number) => debug.toggle(path, line),
    edit: (line: number) => { if (!debug.breakpoints.get(path)?.some((b) => b.line === line)) debug.toggle(path, line); debug.edit({ path, line }); setShowDebug((n) => n + 1); },
  } : undefined);
  /** Fix with Mobius, for a problem in a file (the open one travels with the message; Mobius reads others itself). */
  const fixFor = (path: string, problem: CodeProblem, project = code.project) => { if (onAsk && project) onAsk(withSteps(`Fix this: ${problem.message.split('\n')[0]!.slice(0, 200)}`, fixPrompt(project, path, problem))); };
  const fixIn = (state: CodeState | null) => (onAsk && !busy && state?.open ? (p: CodeProblem) => fixFor(state.open!.path, p, state.project) : undefined);
  /** Run buttons beside a pane's tests: the file saved first, then the project's test command narrowed to that test. */
  const runnerFor = (state: CodeState): ComponentProps<typeof CodeText>['runner'] => {
    // The test command is the open project's: another folder's tests run once a file of it is the one showing.
    if (state.project !== code.project) return undefined;
    const path = state.open?.path ?? '';
    const what = (m: TestMark) => (m.group ? `the tests in “${m.name}”` : `“${m.name}”`);
    return {
      results: code.tests.results,
      running: code.tests.running,
      keyOf: (m: TestMark) => testKey(path, m),
      label: (m: TestMark) => {
        if (!code.tests.command) return `Run ${what(m)} (choose a test command first)`;
        const r = code.tests.results.get(testKey(path, m));
        return r === 'running' ? `Running ${what(m)}… Click to stop` : r === 'passed' ? `Passed. Run ${what(m)} again` : r === 'failed' ? `Failed${code.tests.notes.get(testKey(path, m)) ? `: ${code.tests.notes.get(testKey(path, m))}` : ''}. Run ${what(m)} again` : `Run ${what(m)}`;
      },
      run: (m: TestMark) => void (async () => {
        setShowTests((n) => n + 1);
        if (code.tests.results.get(testKey(path, m)) === 'running') { await code.stopTests(); return; }
        const command = code.tests.command;
        if (!command || !path) return;
        if (state.dirty && !(await state.save())) return;
        await code.runTests({ key: testKey(path, m), args: testArgs(command, path, m, langOf(path)) });
      })(),
    };
  };
  splitRef.current = () => {
    if (side.path) { side.close(); setMoreKept([]); requestAnimationFrame(() => document.querySelector<HTMLTextAreaElement>('.code-pane-main .ed-input')?.focus({ preventScroll: true })); return; }
    if (!code.open) return;
    void side.open(code.open.path).then(() => requestAnimationFrame(() => document.querySelector<HTMLTextAreaElement>('.code-pane-side .ed-input')?.focus({ preventScroll: true })));
  };
  useEffect(() => {
    if (!showSuggestion || running) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'TEXTAREA' || target.tagName === 'INPUT')) return;
      if (e.key === 'Enter') { e.preventDefault(); void (desk ? keepFile() : keepAll()); }
      if (e.key === 'Backspace') { e.preventDefault(); void discardAll(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }); // eslint-disable-line react-hooks/exhaustive-deps

  // Terminal (bottom dock, beside Tests and Console): the workspace's own terminal, there with or without a project.
  // Ctrl+` shows and hides it, as in VS Code; its output's `file:line` places open in the editor.
  // It follows the project opened, not each file: between folders open together it stays where it is.
  const termHome = useRef(code.project);
  if (!code.folders.some((f) => f.name === termHome.current)) termHome.current = code.project;
  const termTools: CodeTerminalTools = {
    project: termHome.current,
    linkify: (text, cwd) => {
      // The folder the output was printed in, else the open one.
      const project = code.folders.find((f) => cwd === `code/${f.name}` || cwd.startsWith(`code/${f.name}/`))?.name ?? code.project;
      const home = `code/${project ?? ''}`;
      const within = project && cwd.startsWith(`${home}/`) ? cwd.slice(home.length + 1) : '';
      return <LinkedOutput text={text} files={termFiles.get(project ?? '') ?? NO_FILES} within={within} onGo={(p) => void lsp.goTo(project ? { ...p, project } : p)} />;
    },
  };
  const terminalPanels: PanelSpec[] = terminal ? [{ id: 'terminal', name: 'Terminal', dock: 'bottom', group: 'run', shown: false, keys: 'Mod+`', reveal: showTerminal, render: () => terminal(termTools) }] : [];
  if (!code.available) return <PanelLayout app="code" panels={[...listPanels, ...terminalPanels]}><section className="code-page empty" aria-label="Code"><EmptyState app="code" title="Code is not available here" /></section></PanelLayout>;
  if (!code.project) return <PanelLayout app="code" panels={[...listPanels, ...terminalPanels]}><section className="code-page empty" aria-label="Code"><EmptyState app="code" title="No project open" line="A project is a folder of files Mobius can read, suggest changes to and test." action={{ label: 'Open folder…', run: () => void code.openFolder() }} /></section></PanelLayout>;
  // Tests and Console (bottom dock, side by side): the test run and a shell in the project.
  const bottomPanels: PanelSpec[] = [
    { id: 'tests', name: 'Tests', dock: 'bottom', group: 'run', shown: false, reveal: showTests, render: () => <TestsPanel code={code} cover={cover} onGo={(p) => void lsp.goTo(p)} {...(onAsk && !busy && code.project ? { onFix: (failures: CodeTestFailure[]) => onAsk(testFixPrompt(code.project!, failures)) } : {})} /> },
    { id: 'console', name: 'Console', dock: 'bottom', group: 'run', shown: false, reveal: assistantRuns + showConsole, render: () => <ConsolePanel code={code} onGo={(p) => void lsp.goTo(p)} onTasks={() => setTasks(true)} /> },
    ...(code.git.repo && window.mobius.code?.prList ? [{ id: 'pulls', name: 'Pull requests', dock: 'bottom' as const, group: 'run', shown: false, reveal: showPulls, render: () => <PullRequestsPanel code={code} /> }] : []),
    ...(code.git.repo ? [{ id: 'history', name: 'History', dock: 'bottom' as const, group: 'run', shown: false, reveal: (historyAsk?.n ?? 0) + showHistory, render: () => <HistoryPanel code={code} ask={historyAsk} /> }] : []),
    ...(debug.available ? [{ id: 'debug-console', name: 'Debug console', dock: 'bottom' as const, group: 'run', shown: false, reveal: showDebugConsole, render: () => <DebugConsole debug={debug} /> }] : []),
    { id: 'problems', name: 'Problems', dock: 'bottom', group: 'run', shown: false, reveal: showProblems, render: () => <ProblemsPanel lsp={lsp} {...(onAsk && !busy ? { onFix: fixFor } : {})} /> },
    ...terminalPanels,
  ];
  // With the Desk on, what changed is a panel of its own beside the code, and the list keeps to the files.
  historyNow.current = () => setShowHistory((n) => n + 1);
  const list = listPanels.find((p) => p.id === 'list');
  const changesPanel: PanelSpec | null = desk && list && code.git.repo ? { id: 'changes', name: 'Changes', dock: 'left', shown: false, reveal: showChanges, render: () => <OnlyChanges.Provider value>{list.render()}</OnlyChanges.Provider> } : null;
  const lang = code.open ? langOf(code.open.path) : 'plain';
  // Outline (right, hidden until asked for): what the open file defines; a click goes to its line.
  const searchPanel: PanelSpec | null = window.mobius.code?.search ? { id: 'search', name: 'Search', dock: 'left', shown: false, reveal: showSearch, render: () => <SearchPanel code={code} focus={showSearch} onGo={(project, path, line, character) => void lsp.goTo({ project, path, line, character })} /> } : null;
  const debugPanel: PanelSpec | null = debug.available ? { id: 'debug', name: 'Debug', dock: 'left', shown: false, reveal: showDebug, render: () => <DebugPanel debug={debug} code={code} onTools={() => setShowTools((n) => n + 1)} onStart={startDebug} onGo={(path, line) => void lsp.goTo({ path, line, character: 0, ...(debug.project ? { project: debug.project } : {}) })} /> } : null;
  // Language tools (right, hidden until asked for): the language servers and debuggers Code uses, and the person's own.
  const toolsPanel: PanelSpec | null = window.mobius.code?.tools ? { id: 'tools', name: 'Language tools', dock: 'right', shown: false, reveal: showTools, render: () => <ToolsPanel project={code.project} openPath={code.open?.path} onChanged={() => void lsp.retry()} /> } : null;
  // Checkpoints (right, hidden until asked for): Mobius's turns that changed this project, to go back to before one.
  const checkpointsPanel: PanelSpec | null = window.mobius.changes ? { id: 'checkpoints', name: 'Checkpoints', dock: 'right', shown: false, render: () => <CheckpointsPanel code={code} version={`${review?.conversation ?? ''}:${String(review?.settled ?? '')}:${code.entries.length}`} /> } : null;
  const localHistoryPanel: PanelSpec | null = window.mobius.code?.localHistory ? { id: 'local-history', name: 'Local history', dock: 'right', shown: false, reveal: showLocalHistory, render: () => <LocalHistoryPanel code={code} /> } : null;
  // Background tasks (right): Mobius on several things at once, each in a worktree of its own.
  const tasksPanel: PanelSpec | null = background ? { id: 'tasks', name: 'Background tasks', dock: 'right', shown: false, reveal: showTasks, render: () => <CodeTasksPanel tasks={background} focus={showTasks} /> } : null;
  const keysPanel: PanelSpec = { id: 'keys', name: 'Keyboard shortcuts', dock: 'right', shown: false, render: () => <KeysPanel /> };
  const outlinePanel: PanelSpec | null = code.open ? { id: 'outline', name: 'Outline', dock: 'right', shown: false, render: () => <OutlinePanel text={code.draft} lang={lang} onGo={(line) => jump.current?.(line)} /> } : null;
  // The one-row bar's three ways of working (CodeBar). Changes opens on what changed, beside the last commit.
  const toPart = (to: CodeWay) => {
    setCodePart(to);
    if (to === 'changes') {
      const marks = code.git.repo ? [...gitMarks(code.git.changes)].filter(([, m]) => m.letter !== 'D') : [];
      if (code.open && marks.some(([path]) => path === code.open?.path)) setCompare(true);
      else if (marks[0]) { void code.openFile(marks[0][0]); askCompare(marks[0][0]); }
    } else setCompare(false);
    if (to === 'run') setShowTests((n) => n + 1);
  };
  const tabCount = code.folders.reduce((n, f) => n + f.tabs.length, 0);
  const asSplit = code.open && code.open.text !== null && panes < MOST_PANES ? () => { if (code.open) addPane(code.open.path); } : null;
  const togglePreview = () => void preview.open().then(() => document.querySelector<HTMLTextAreaElement>('.code-page .ed-input')?.focus({ preventScroll: true }));
  const screens: MenuEntry[] = preview.tab ? [...SCREENS.map((sc) => ({ label: sc.width ? `${sc.name} · ${sc.width}` : sc.name, checked: (preview.tab?.emulation?.width ?? null) === sc.width, run: () => preview.screen({ width: sc.width }) })), { label: "The page's own colors", separated: true, checked: !preview.tab.emulation?.colorScheme, run: () => preview.screen({ colorScheme: null }) }, { label: 'Light', checked: preview.tab.emulation?.colorScheme === 'light', run: () => preview.screen({ colorScheme: 'light' }) }, { label: 'Dark', checked: preview.tab.emulation?.colorScheme === 'dark', run: () => preview.screen({ colorScheme: 'dark' }) }] : [];
  /** The project's page: the open file when it is one, else its index. */
  const page = window.mobius.code?.preview && code.open && (/\.html?$/i.test(code.open.path) || code.entries.some((e) => e.path === 'index.html')) ? togglePreview : null;
  const canStart = debug.available && (debug.chosen || (code.open && canDebug(code.open.path))) && !debug.running;
  const debugTitle = debug.chosen ? `Debug ${debug.chosen.name} (F5); the Debug panel has the other ways to run` : "Run this file's program and stop at its breakpoints; click a line number to set one (F5)";
  // Run at the foot: what was run last in this project, else its page, else the list of what there is to run.
  const last = code.project ? lastRuns()[code.project] : undefined;
  const going = last?.keep ? code.processes.find((p) => p.running && p.command === last.command) : undefined;
  const busyRun = last !== undefined && !last.keep && code.consoleRuns.some((r) => r.result === null && r.command === last.command);
  const run = going ? { title: `Stop ${going.command}`, stop: true, go: () => void code.stopProcess(going.id) }
    : last ? { title: busyRun ? `Running ${last.command}` : `Run ${last.command}`, stop: false, disabled: busyRun, go: () => runTask(last) }
    : page ? { title: 'Run: show the project’s page beside the code', stop: false, go: page }
    : { title: 'Run: choose what to run', stop: false, go: () => setTasks(true) };
  const ways: MenuEntry[] = [
    { label: 'Run something else…', keys: keyLabel('Shift+B'), run: () => setTasks(true) },
    ...(debug.available ? [{ label: 'Debug this file', keys: 'F5', disabled: !canStart || debug.starting, run: () => startDebug(code.open?.path ?? null) }] : []),
    ...(window.mobius.code?.preview && code.open ? [{ label: 'Show the page beside', separated: true, checked: preview.url !== null, run: togglePreview }] : []),
    ...(preview.url ? [{ label: 'Pick something on the page', checked: preview.picking, run: () => void preview.pick() }] : []),
    ...(preview.tab && window.mobius.browser?.emulate ? screens.map((s, i) => ({ ...s, separated: i === 0 || s.separated === true })) : []),
    { label: 'Console', separated: true, run: () => setShowConsole((n) => n + 1) },
    ...(background ? [{ label: 'Background task…', run: () => setShowTasks((n) => n + 1) }] : []),
  ];
  return (
    <PanelLayout app="code" panels={[...listPanels, ...(changesPanel ? [changesPanel] : []), ...(searchPanel ? [searchPanel] : []), ...(debugPanel ? [debugPanel] : []), ...(outlinePanel ? [outlinePanel] : []), ...(toolsPanel ? [toolsPanel] : []), ...(checkpointsPanel ? [checkpointsPanel] : []), ...(localHistoryPanel ? [localHistoryPanel] : []), ...(tasksPanel ? [tasksPanel] : []), keysPanel, ...bottomPanels]}>
    <section className="code-page" aria-label="Code" data-foot={desk || undefined}>
      {one ? <CodeBar desk={desk} part={part} onPart={toPart} changes={code.git.repo ? code.git.changes.length : 0} mod={IS_MAC ? '⌘' : 'Ctrl+'}
        add={[
          { label: 'New file…', keys: keyLabel('N'), run: () => sendCommand('new-file') },
          { label: 'Open folder…', separated: true, run: () => void code.openFolder() }, { label: 'Clone repository…', run: () => sendCommand('clone-repo') },
          { label: 'Folder on another computer…', run: () => sendCommand('remote-folder') }, { label: 'New project…', run: () => sendCommand('new-project') },
          { label: 'Add a folder to this project…', separated: true, run: () => void code.addFolder() },
        ]}
        projects={code.projects.map((p, i) => ({ label: p.name, checked: p.name === code.project, separated: i === 0, run: () => { if (p.name !== code.project) void code.openProject(p.name); } }))}
        file={code.open ? [{ label: 'Revert', disabled: !code.dirty, run: () => code.setDraft(code.open?.text ?? '') }, { label: 'Close file', run: () => void code.closeTabIn(code.project!, code.open!.path) }] : []}
        onRunTask={() => setTasks(true)} onSplit={asSplit} onOpen={() => setQuick(true)} onSearch={window.mobius.code?.search ? () => setShowSearch((n) => n + 1) : undefined} onProblems={() => setShowProblems((n) => n + 1)}
        reading={code.open && code.open.text !== null && isMarkdown(code.open.path) ? { on: mdPreview, toggle: () => setMdPreview((v) => !v) } : undefined}
        mobius={review && turnFiles.paths.length > 0 ? { count: turnFiles.paths.length, on: showTurn, toggle: () => setTurnView((v) => !v) } : undefined}
        compare={code.open && code.open.text !== null && base !== undefined ? { on: compare, toggle: () => setCompare((c) => !c) } : undefined}
        onHistory={code.git.repo ? () => setShowHistory((n) => n + 1) : undefined} onPulls={code.git.repo && window.mobius.code?.prList ? () => setShowPulls((n) => n + 1) : undefined}
        onSaves={window.mobius.code?.localHistory ? () => setShowLocalHistory((n) => n + 1) : undefined}
        onTests={() => setShowTests((n) => n + 1)} debug={canStart ? { title: debugTitle, starting: debug.starting, run: () => startDebug(code.open?.path ?? null) } : undefined} onConsole={() => setShowConsole((n) => n + 1)}
        onBackground={background ? () => setShowTasks((n) => n + 1) : undefined}
        preview={window.mobius.code?.preview && code.open ? { on: preview.url !== null, toggle: togglePreview, pick: preview.url ? { on: preview.picking, toggle: () => void preview.pick() } : null, screen: preview.tab && window.mobius.browser?.emulate ? { label: screenLabel(preview.tab.emulation), menu: screens } : null } : undefined}
        save={{ needed: code.dirty, run: () => void lsp.save() }} /> : <>
      <CodeTabs debugging={debug.running} />
      {/* Home: getting around the project and the open file. */}
      <ToolbarControls label="Files">
        {codeText('Open…', `Open a file by name (${keyLabel('P')})`, () => setQuick(true), { disabled: !code.project })}
        {window.mobius.code?.search && codeText('Search', 'Search every file in the project', () => setShowSearch((n) => n + 1), { disabled: !code.project })}
        {review && turnFiles.paths.length > 0 && codeText(`Mobius's changes (${turnFiles.paths.length})`, 'Every file Mobius changed in its last turn, one under another, to keep or put back', () => setTurnView((v) => !v), { pressed: showTurn })}
        <ToolbarItem priority="low">{codeText('Problems', 'What the language tools found wrong', () => setShowProblems((n) => n + 1))}</ToolbarItem>
      </ToolbarControls>
      {code.open && code.open.text !== null && (
        <ToolbarControls label="Editor">
          {base !== undefined && codeText('Compare', 'Compare with the last commit, side by side', () => setCompare((c) => !c), { pressed: compare })}
          {panes < MOST_PANES && codeText('Split', side.state ? `Another editor beside these, up to ${MOST_PANES}` : `Split the editor: a second file beside this one (${keyLabel('\\')})`, () => { if (code.open) addPane(code.open.path); })}
        </ToolbarControls>
      )}
      {/* Run: tasks, tests, the debugger, the page preview and the terminal. */}
      <ToolbarControls label="Run" tab="run">
        {codeText('Run task…', 'Run one of the project’s tasks (Ctrl+Shift+B)', () => setTasks(true), { disabled: !code.project })}
        {background && codeText('Background task…', 'Ask Mobius to work on something in its own worktree, beside you', () => setShowTasks((n) => n + 1), { disabled: !code.project })}
        {debug.available && (debug.chosen || (code.open && canDebug(code.open.path))) && !debug.running && codeText(debug.starting ? 'Starting…' : 'Debug', debug.chosen ? `Debug ${debug.chosen.name} (F5); the Debug panel has the other ways to run` : "Run this file's program and stop at its breakpoints; click a line number to set one (F5)", () => startDebug(code.open?.path ?? null), { disabled: debug.starting })}
        {codeText('Tests', 'The project’s tests and what they found', () => setShowTests((n) => n + 1))}
        {codeText('Console', 'What the project’s runs printed', () => setShowConsole((n) => n + 1))}
        {terminal && codeText('Terminal', 'A terminal in the project folder (Ctrl+`)', () => setShowTerminal((n) => n + 1))}
      </ToolbarControls>
      {window.mobius.code?.preview && code.open && (
        <ToolbarControls label="Preview" tab="run">
          {codeText('Preview', 'Show the project’s page in the Browser beside Code; saving reloads it', () => void preview.open().then(() => document.querySelector<HTMLTextAreaElement>('.code-page .ed-input')?.focus({ preventScroll: true })), { pressed: preview.url !== null })}
          {preview.url && codeText('Pick', 'Click an element on the page to go to its code', () => void preview.pick(), { pressed: preview.picking })}
          {preview.tab && window.mobius.browser?.emulate && (
            <button type="button" className="strip-btn bar-text-btn" aria-pressed={preview.tab.emulation !== null} aria-haspopup="menu" title="The screen the preview's page is shown on: its width, light or dark" onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); setScreenMenu({ x: r.left, y: r.bottom + 4 }); }}>
              {screenLabel(preview.tab.emulation)}
            </button>
          )}
        </ToolbarControls>
      )}
      {/* Source: what changed and where it came from. */}
      <ToolbarControls label="Source" tab="source">
        {code.git.repo && codeText('History', 'The project’s commits', () => setShowHistory((n) => n + 1))}
        {code.git.repo && window.mobius.code?.prList && codeText('Pull requests', 'The project’s pull requests', () => setShowPulls((n) => n + 1))}
        {window.mobius.code?.localHistory && codeText('Local history', 'Earlier saves of the open file, kept here', () => setShowLocalHistory((n) => n + 1))}
      </ToolbarControls>
      {!code.git.repo && (
        <ToolbarControls label="No repository" tab="source">
          <span className="code-tab-note">This project isn’t a Git repository, so there are no commits yet.</span>
        </ToolbarControls>
      )}
      {/* Debug, while a program runs under the debugger. */}
      {debug.running && <ToolbarControls label="Debugging" tab="debug"><DebugBar debug={debug} /></ToolbarControls>}
      </>}
      {!code.open?.path.endsWith('.ipynb') && <NothingToUndo />}
      {desk && !zen && <CodeFoot code={code} run={run} ways={ways} />}
      {one && debug.running && <DebugOver><DebugBar debug={debug} /></DebugOver>}
      <div ref={mainRef} className="code-main" data-split={panes > 1 && !zen ? '' : undefined} data-panes={panes} data-zen={zen || undefined}>
        {zen && <button type="button" className="code-zen-leave" title="Leave Zen mode (Esc)" onClick={() => setZen(false)}>Leave Zen mode</button>}
       <div className="code-pane code-pane-main" {...dropTo((key) => { const at = placeOf(key, code.project ?? ''); return code.openIn(at.project, at.path); })}>
        {showTurn && review ? (
          <TurnReview code={code} conversation={review.conversation} files={turnFiles} onOpen={(path) => { setTurnView(false); void code.openFile(path); }} onClose={() => setTurnView(false)} />
        ) : code.open ? (
          <>
            {(!one || tabCount > 1) && <FileTabs code={code} />}
            {/* In the one-row bar the file's name, whether it is saved, and what is done to it are the bar's. */}
            {!one && <header className="code-file-head">
              <nav className="code-crumbs" aria-label="Where this file is">
                <span>{code.project}</span>
                {code.open.path.split('/').map((part, i, parts) => (
                  <Fragment key={i}>
                    <svg viewBox="0 0 20 20" aria-hidden="true"><path d="m8 5 5 5-5 5" /></svg>
                    {i === parts.length - 1 ? <span className="code-path"><FileGlyph />{part}</span> : <span>{part}</span>}
                  </Fragment>
                ))}
              </nav>
              {code.dirty && <span className="code-dirty" role="status">Not saved</span>}
              <span className="code-head-actions">
                {isMarkdown(code.open.path) && code.open.text !== null && <button type="button" className="btn quiet" aria-pressed={mdPreview} title={`${mdPreview ? 'Back to the text' : 'The file as it reads'} (${keyLabel('Shift+V')})`} onClick={() => setMdPreview((v) => !v)}>{mdPreview ? 'Edit' : 'Preview'}</button>}
                {code.dirty && <button type="button" className="btn" onClick={() => code.setDraft(code.open?.text ?? '')}>Revert</button>}
                {code.open.text !== null && <Button kind={code.dirty ? 'primary' : 'quiet'} disabled={!code.dirty} title={`Save (${keyLabel('S')})`} onClick={() => void lsp.save()}>Save</Button>}
              </span>
            </header>}
            {code.message && (
              <p className="tasks-message" role="alert">
                {code.message}
                {code.clash && <>
                  {' '}<button type="button" className="btn" title="Show the file as it is on disk; what you typed goes" onClick={() => void code.settleClash('theirs')}>Use theirs</button>
                  {' '}<button type="button" className="btn" title="Write what you typed over the file on disk" onClick={() => void code.settleClash('mine')}>Keep mine</button>
                </>}
              </p>
            )}
            <PreviewNotice code={code} lsp={lsp} preview={preview} {...(onAsk ? { onAsk } : {})} {...(onDraft ? { onDraft } : {})} />
            {code.open.text === null ? (
              isPicture(code.open.path) && code.project ? <PictureView project={code.project} path={code.open.path} /> : <p className="note-empty">This file is {code.open.why ?? 'not shown'}.</p>
            ) : showSuggestion && rows ? (
              <Suggestion key={`${file}|${review?.settled}`} rows={rows} lang={lang} endsWithNewline={code.open.text.endsWith('\n')} onWrite={(t) => code.write(t)} file={file ?? ''} placed={desk} onKeepAll={() => void (desk ? keepFile() : keepAll())} onDiscardAll={() => discardAll()} {...(review ? { conversation: review.conversation } : {})} {...(turnFiles.paths.length > 1 ? { others: turnFiles.paths.length, onAll: () => setTurnView(true) } : {})} />
            ) : inConflict && !rawConflict ? (
              <Conflicts text={code.draft} lang={lang} incoming={code.git.repo && code.git.doing?.from ? code.git.doing.from : 'the incoming change'} onWrite={(t) => void code.save(t)} onSettled={() => void markSettled()} onEdit={() => setRawConflict(true)} />
            ) : code.open.path.endsWith('.ipynb') && rawNotebook !== code.open.path && window.mobius.code?.notebookRun ? (
              <NotebookView code={code} onSave={() => void lsp.save()} onRaw={() => setRawNotebook(code.open?.path ?? null)} />
            ) : mdPreview && isMarkdown(code.open.path) ? (
              <MarkdownPreview text={code.draft} name={code.open.path.split('/').pop() ?? code.open.path} />
            ) : compare && base !== undefined ? (
              <Compare before={base} after={code.draft} lang={lang} parts={code.dirty ? null : parts} onStage={(ids, on) => void stageParts(ids, on)} onPutBack={(t) => void code.save(t)} onEdit={() => setCompare(false)} />
            ) : (
              <CodeText first code={code} lang={lang} bar={bar} setBar={setBar} jump={jump} lsp={lsp} canEdit={!!onAsk && !!code.project} {...(code.git.repo && code.open ? { onHistory: (commit?: string) => fileHistory(code.open!.path, commit) } : {})} onLocalHistory={() => setShowLocalHistory((n) => n + 1)} onShowProblems={() => setShowProblems((n) => n + 1)} onShowTools={() => setShowTools((n) => n + 1)} runner={runnerFor(code)} debug={debugFor(code.open.path)} coverage={cover.shown ? cover.coverage?.files.get(code.open.path) ?? null : null} {...(fixIn(code) ? { onFix: fixIn(code)! } : {})} {...(base !== undefined ? { base } : {})} />
            )}
          </>
        ) : (
          <NoFileOpen code={code} onQuick={() => setQuick(true)} />
        )}
       </div>
        {side.state && <SidePane canEdit={!!onAsk && !!code.project} side={side} lsp={side.shared ? lsp : sideLsp} base={side.shared ? base : sideBase} bar={sideBar} setBar={setSideBar} onQuick={() => setSideQuick(true)} onShowProblems={() => setShowProblems((n) => n + 1)} runner={runnerFor(side.state)} debug={debugFor(side.path ?? undefined, side.home)} onClose={() => { side.close(); setMoreKept([]); }} drop={dropTo((path) => side.open(path))} {...(fixIn(side.state) ? { onFix: fixIn(side.state)! } : {})} />}
        {side.state && more.map((m) => (
          <MorePane key={m.slot} slot={m.slot} {...(m.initial ? { initial: m.initial } : {})} code={code} mainLsp={lsp} mainBase={base} canEdit={!!onAsk && !!code.project} onShowProblems={() => setShowProblems((n) => n + 1)} runnerFor={runnerFor} debugFor={debugFor} fixIn={fixIn} onClose={() => closePane(m.slot)} />
        ))}
        {dragging && code.open && panes < MOST_PANES && (
          <div className="code-pane-new" role="region" aria-label="Drop here for a new editor" {...dropTo((path) => addPane(path))}>New editor</div>
        )}
      </div>
      {quick && <QuickOpen code={code} onClose={() => setQuick(false)} />}
      {tasks && <RunTaskPicker code={code} onRun={runTask} onClose={() => setTasks(false)} />}
      {screenMenu && preview.tab && createPortal(<ContextMenu x={screenMenu.x} y={screenMenu.y} label="Preview screen" onClose={() => setScreenMenu(null)} items={[...SCREENS.map((sc) => ({ label: sc.width ? `${sc.name} · ${sc.width}` : sc.name, checked: (preview.tab?.emulation?.width ?? null) === sc.width, run: () => preview.screen({ width: sc.width }) })), { label: "The page's own colors", separated: true, checked: !preview.tab.emulation?.colorScheme, run: () => preview.screen({ colorScheme: null }) }, { label: 'Light', checked: preview.tab.emulation?.colorScheme === 'light', run: () => preview.screen({ colorScheme: 'light' }) }, { label: 'Dark', checked: preview.tab.emulation?.colorScheme === 'dark', run: () => preview.screen({ colorScheme: 'dark' }) }]} />, document.body)}
      {sideQuick && side.chooser && <QuickOpen code={side.chooser} onClose={() => { setSideQuick(false); requestAnimationFrame(() => document.querySelector<HTMLTextAreaElement>('.code-pane-side .ed-input')?.focus({ preventScroll: true })); }} />}
    </section>
    </PanelLayout>
  );
}

const NO_FILES: ReadonlySet<string> = new Set();

/** Code with no file open, for the second editor's hooks while it shows nothing of its own. */
const NO_FILE = (code: CodeState): CodeState => ({ ...code, open: null });

/** The open file as the last commit has it, for the editor's change marks (read again after each save and commit). */
function useGitBase(code: CodeState): string | undefined {
  const [base, setBase] = useState<string | undefined>(undefined);
  const project = code.project;
  const path = code.open?.path;
  const repo = code.git.repo;
  useEffect(() => {
    const api = window.mobius.code;
    if (!api || !project || !path || !repo) { setBase(undefined); return undefined; }
    let on = true;
    void api.gitBase(project, path).then((r) => { if (on) setBase('repo' in r && r.repo && r.text !== null ? r.text : undefined); }).catch(() => { if (on) setBase(undefined); });
    return () => { on = false; };
  }, [project, path, repo, code.git, code.open?.modified]); // eslint-disable-line react-hooks/exhaustive-deps
  return base;
}

/** The open file's changes for Compare to stage one by one (read again after each save, commit and staging), and staging some. */
function useFileParts(code: CodeState, wanted: boolean): [FileParts | null, (ids: string[], on: boolean) => Promise<void>] {
  const [parts, setParts] = useState<FileParts | null>(null);
  const project = code.project;
  const path = code.open?.path;
  const repo = code.git.repo;
  useEffect(() => {
    const read = window.mobius.code?.parts;
    if (!read || !wanted || !project || !path || !repo) { setParts(null); return undefined; }
    let on = true;
    void read(project, path).then((r) => { if (on) setParts(isNotesFailure(r) ? null : { unstaged: r.unstaged, staged: r.staged }); }).catch(() => { if (on) setParts(null); });
    return () => { on = false; };
  }, [wanted, project, path, repo, code.git, code.open?.modified]); // eslint-disable-line react-hooks/exhaustive-deps
  const stage = async (ids: string[], on: boolean) => {
    if (!project || !path) return;
    const done = await window.mobius.code?.stageParts?.(project, path, ids, on).catch(() => null);
    code.setMessage(!done || isNotesFailure(done) ? done?.message ?? 'Git would not change what is staged.' : '');
    await code.refreshGit();
  };
  return [parts, stage];
}

/** The second editor: its file's name, Open file…, Save and Close, then the file itself. */
function SidePane({ side, lsp, base, bar, setBar, onQuick, onShowProblems, runner, onFix, debug, canEdit, onClose, drop }: { canEdit: boolean; debug: ComponentProps<typeof CodeText>['debug']; side: SideFile; lsp: LanguageState; base: string | undefined; bar: BarMode | null; setBar: (bar: BarMode | null) => void; onQuick: () => void; onShowProblems: () => void; runner: ComponentProps<typeof CodeText>['runner']; onFix?: (problem: CodeProblem) => void; onClose: () => void; drop: { onDragOver: (e: React.DragEvent) => void; onDrop: (e: React.DragEvent) => void } }) {
  const state = side.state;
  if (!state) return null;
  const file = state.open;
  const name = side.path?.split('/').pop() ?? '';
  const ordinal = paneName(side.slot);
  return (
    <div className={`code-pane ${paneClass(side.slot)}`} role="region" aria-label={`${ordinal} editor: ${side.path ?? ''}`} {...drop}>
      <div className="code-tabs" role="tablist" aria-label={`File in the ${ordinal.toLowerCase()} editor`}>
        <div className="code-tab" data-current title={side.path ?? ''} draggable onDragStart={(e) => { if (side.path) { e.dataTransfer.setData(TAB_DRAG, placeKey(side.home ?? '', side.path)); e.dataTransfer.effectAllowed = 'copy'; } }}>
          <button type="button" role="tab" aria-selected className="code-tab-main"><FileGlyph /><span className="code-tab-name">{name}</span></button>
          <button type="button" className="code-tab-close" data-unsaved={state.dirty || undefined} aria-label={`Close the ${ordinal.toLowerCase()} editor`} title={`${side.slot === 1 ? `Close the split (${keyLabel('\\')})` : 'Close this editor'}${state.dirty ? ': drops what was typed' : ''}`} onClick={onClose}>
            <svg viewBox="0 0 20 20" aria-hidden="true"><path d="m6 6 8 8M14 6l-8 8" /></svg>
          </button>
        </div>
      </div>
      <header className="code-file-head">
        <nav className="code-crumbs" aria-label="Where this file is">
          {state.folders.length > 1 && <><span>{state.project}</span><svg viewBox="0 0 20 20" aria-hidden="true"><path d="m8 5 5 5-5 5" /></svg></>}
          {side.path!.split('/').slice(0, -1).map((part, i) => <Fragment key={i}><span>{part}</span><svg viewBox="0 0 20 20" aria-hidden="true"><path d="m8 5 5 5-5 5" /></svg></Fragment>)}
          <span className="code-path"><FileGlyph />{name}</span>
        </nav>
        {state.dirty && <span className="code-dirty" role="status">Not saved</span>}
        <span className="code-head-actions">
          <Button kind="quiet" title={`Open another file here (${keyLabel('P')} while this editor has the keyboard; F6 moves between the editors)`} onClick={onQuick}>Open…</Button>
          {file?.text != null && <Button kind={state.dirty ? 'primary' : 'quiet'} disabled={!state.dirty} title={`Save (${keyLabel('S')})`} onClick={() => void (side.shared ? state.save() : lsp.save())}>Save</Button>}
        </span>
      </header>
      {side.message && <p className="tasks-message" role="alert">{side.message}</p>}
      {file === null ? null : file.text === null ? (
        <p className="note-empty">This file is {file.why ?? 'not shown'}.</p>
      ) : (
        <CodeText code={state} lang={langOf(file.path)} bar={bar} setBar={setBar} lsp={lsp} canEdit={canEdit} onShowProblems={onShowProblems} runner={runner} debug={debug} {...(onFix ? { onFix } : {})} {...(base !== undefined ? { base } : {})} />
      )}
    </div>
  );
}

/** A third or fourth editor: like the second, with its own file, language server, find bar and Open… (Ctrl+P in it). */
function MorePane({ slot, initial, code, mainLsp, mainBase, canEdit, onShowProblems, runnerFor, debugFor, fixIn, onClose }: {
  slot: number; initial?: string; code: CodeState; mainLsp: LanguageState; mainBase: string | undefined; canEdit: boolean; onShowProblems: () => void;
  runnerFor: (state: CodeState) => ComponentProps<typeof CodeText>['runner']; debugFor: (path?: string, project?: string | null) => ComponentProps<typeof CodeText>['debug']; fixIn: (state: CodeState) => ((problem: CodeProblem) => void) | undefined; onClose: () => void;
}) {
  const side = useSideFile(code, slot, initial);
  const ownLsp = useLanguage(side.state && !side.shared ? side.state : NO_FILE(code));
  const ownBase = useGitBase(side.state ?? NO_FILE(code));
  const [bar, setBar] = useState<BarMode | null>(null);
  const [quick, setQuick] = useState(false);
  useEffect(() => { setBar(null); }, [side.path]);
  // One opened just now takes the keyboard once its file is read, as the second editor does.
  const focused = useRef(!initial);
  const ready = initial !== undefined && side.state?.open?.path === placeOf(initial, '').path;
  useEffect(() => {
    if (focused.current || !ready) return;
    focused.current = true;
    requestAnimationFrame(() => document.querySelector<HTMLTextAreaElement>(`.code-pane-${slot + 1} .ed-input`)?.focus({ preventScroll: true }));
  }, [ready, slot]);
  if (!side.state) return null;
  const fix = fixIn(side.state);
  const focusHere = () => requestAnimationFrame(() => document.querySelector<HTMLTextAreaElement>(`.code-pane-${slot + 1} .ed-input`)?.focus({ preventScroll: true }));
  return (
    <>
      <div className="code-pane-keys" onKeyDownCapture={(e) => { if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'p') { e.preventDefault(); e.stopPropagation(); setQuick(true); } }}>
        <SidePane canEdit={canEdit} side={side} lsp={side.shared ? mainLsp : ownLsp} base={side.shared ? mainBase : ownBase} bar={bar} setBar={setBar} onQuick={() => setQuick(true)} onShowProblems={onShowProblems} runner={runnerFor(side.state)} debug={debugFor(side.path ?? undefined, side.home)} onClose={() => { side.close(); onClose(); }} drop={{ onDragOver: (e) => { if (e.dataTransfer.types.includes(TAB_DRAG)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } }, onDrop: (e) => { const p = e.dataTransfer.getData(TAB_DRAG); if (p) { e.preventDefault(); void side.open(p); } } }} {...(fix ? { onFix: fix } : {})} />
      </div>
      {quick && side.chooser && <QuickOpen code={side.chooser} onClose={() => { setQuick(false); focusHere(); }} />}
    </>
  );
}

/** The Screen button's label: the size the preview shows at, and its colours when they are set. */
function screenLabel(e: { width?: number | null; colorScheme?: 'light' | 'dark' | null } | null): string {
  const width = SCREENS.find((sc) => sc.width === (e?.width ?? null))?.name ?? `${e?.width} px`;
  const name = width === 'Full width' ? 'Screen' : width;
  return e?.colorScheme ? `${name} · ${e.colorScheme === 'dark' ? 'Dark' : 'Light'}` : name;
}

/** What the preview reported: the page's last error, or the element just picked, each with a way to its code and to Mobius. */
function PreviewNotice({ code, lsp, preview, onAsk, onDraft }: { code: CodeState; lsp: LanguageState; preview: PreviewState; onAsk?: (prompt: string) => void; onDraft?: (prompt: string) => void }) {
  const error = preview.errors.at(-1);
  const pick = preview.picked;
  const project = code.project ?? '';
  if (preview.message) return <p className="code-preview-note" role="alert">{preview.message}</p>;
  if (preview.picking) return <p className="code-preview-note" role="status">Click an element on the page beside to pick it (Esc on the page stops).</p>;
  if (pick) {
    const page = pagePath(pick.path);
    const what = `<${pick.tag ?? 'element'}>${pick.text ? ` “${pick.text.trim().slice(0, 40)}”` : ''}`;
    const goToCode = async () => {
      const got = await window.mobius.code?.read(project, page).catch(() => null);
      const text = got && 'text' in got && typeof got.text === 'string' ? got.text : null;
      const line = text === null ? -1 : pickedLine(text, pick);
      if (line < 0) { code.setMessage(`That element was not found in ${page}; it may be made by a script.`); return; }
      void lsp.goTo({ path: page, line, character: Math.max(0, (text!.split('\n')[line] ?? '').search(/\S/)) });
    };
    return (
      <div className="code-preview-note" role="status" data-kind="pick">
        <span className="code-preview-text">Picked {what} on {page}</span>
        <Button kind="quiet" onClick={() => void goToCode()}>Go to code</Button>
        {onDraft && <Button kind="quiet" onClick={() => onDraft(`In the preview of the Code project "${project}", on ${page}, this element:\n\n\`\`\`html\n${(pick.html ?? '').slice(0, 1500)}\n\`\`\`\n\n`)}>Ask Mobius</Button>}
        <button type="button" className="ed-peek-close" aria-label="Dismiss" onClick={preview.clearPicked}>×</button>
      </div>
    );
  }
  if (error) {
    const file = sourcePath(error.source, preview.url);
    const where = file ? `${file}${error.line ? `:${error.line}` : ''}` : '';
    const more = preview.errors.length > 1 ? ` (and ${preview.errors.length - 1} more)` : '';
    return (
      <div className="code-preview-note" role="alert" data-kind="error">
        <span className="ed-hover-mark" aria-hidden="true" />
        <span className="code-preview-text">The page has an error: {error.message}{where ? ` · ${where}` : ''}{more}</span>
        {file && <Button kind="quiet" onClick={() => void lsp.goTo({ path: file, line: Math.max(0, (error.line ?? 1) - 1), character: Math.max(0, (error.column ?? 1) - 1) })}>Go to it</Button>}
        {onAsk && <Button kind="quiet" onClick={() => { onAsk(withSteps(`Fix this error on the page: ${error.message.split('\n')[0]!.slice(0, 200)}`, `The preview of the Code project "${project}" shows this error:\n${error.message}${where ? `\nat ${where}${error.column ? `:${error.column}` : ''}` : ''}${error.stack ? `\n${error.stack}` : ''}\nFind the cause in the project and fix it, then check the page with code.preview.`)); preview.clearErrors(); }}>Fix with Mobius</Button>}
        <button type="button" className="ed-peek-close" aria-label="Dismiss" onClick={preview.clearErrors}>×</button>
      </div>
    );
  }
  // Mobius looked at the page itself and it was clean (an error it saw shows above, as the page's own).
  if (preview.checked && preview.checked.errors === 0) {
    return (
      <div className="code-preview-note" role="status" data-kind="checked">
        <span className="code-preview-text">Mobius checked {preview.checked.page}: no errors</span>
        <button type="button" className="ed-peek-close" aria-label="Dismiss" onClick={preview.clearChecked}>×</button>
      </div>
    );
  }
  return null;
}

/**
 * Search (left dock, Ctrl+Shift+F): the project's files searched as you type, with Match case, Whole word and a
 * pattern, only in paths holding "files to include"; each result goes to its place. Replace all asks once.
 */
/**
 * Passages found by meaning, shown as Search shows its results: each file once (best first), each passage a row at
 * the line in it that holds most of the words asked.
 */
export function passagesAsResult(found: readonly CodeFound[], words: string): CodeSearchResult {
  const asked = words.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2).map((w) => w.replace(/(ies|es|s|ing|ed)$/, ''));
  const files: CodeSearchResult['files'] = [];
  for (const f of found) {
    const lines = f.code.split('\n');
    let best = lines.findIndex((l) => l.trim() !== '');
    let most = 0;
    lines.forEach((l, i) => { const low = l.toLowerCase(); const n = asked.filter((w) => low.includes(w)).length; if (n > most) { most = n; best = i; } });
    best = Math.max(0, best);
    const text = lines[best] ?? '';
    const start = text.length - text.trimStart().length;
    const row = { line: f.from - 1 + best, start, end: text.length, text };
    const file = files.find((x) => x.path === f.path);
    if (file) file.matches.push(row); else files.push({ path: f.path, matches: [row] });
  }
  return { files, count: found.length, limited: false };
}

/** What a search found in one of the folders open together. */
interface FoundIn { project: string; result: CodeSearchResult }

function SearchPanel({ code, onGo, focus }: { code: CodeState; onGo: (project: string, path: string, line: number, character: number) => void; focus: number }) {
  const [q, setQ] = useState<CodeSearchQuery>({ query: '' });
  const [replacing, setReplacing] = useState(false);
  const [replacement, setReplacement] = useState('');
  const [found, setFound] = useState<FoundIn[] | null>(null);
  const [problem, setProblem] = useState('');
  const [confirm, setConfirm] = useState(false);
  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set());
  /** By meaning: words for what the code does find the passages that do it (code_index.rs), not the exact text. */
  const [meaning, setMeaning] = useState(false);
  const box = useRef<HTMLInputElement>(null);
  const names = code.folders.map((f) => f.name).join('\n');
  const together = code.folders.length > 1;
  const trees = code.folders.map((f) => f.entries);
  const asked = useRef(0);
  // Ctrl+Shift+F again: the box takes the keyboard, its text chosen.
  useEffect(() => { if (focus > 0) { box.current?.focus(); box.current?.select(); } }, [focus]);
  const run = useCallback(async () => {
    const api = window.mobius.code;
    const mine = ++asked.current;
    if (!names || !api?.search || !q.query) { setFound(null); setProblem(''); return; }
    // Every folder open together, in the order they are listed.
    const { search, find } = api;
    const all = await Promise.all(names.split('\n').map(async (name): Promise<FoundIn | string> => {
      if (meaning && find) {
        const got = await find(name, q.query).catch(() => null);
        return !got || isNotesFailure(got) ? got?.message ?? 'The search did not run.' : { project: name, result: passagesAsResult(got.found, q.query) };
      }
      const got = await search(name, q).catch(() => null);
      return !got || isNotesFailure(got) ? got?.message ?? 'The search did not run.' : { project: name, result: got };
    }));
    // A search asked for since has taken over.
    if (mine !== asked.current) return;
    const failed = all.find((a): a is string => typeof a === 'string');
    setFound(failed === undefined ? all.filter((a): a is FoundIn => typeof a !== 'string') : null);
    setProblem(failed ?? '');
  }, [names, q, meaning]);
  // Searched a moment after typing stops, and again when the project's files change.
  useEffect(() => { const t = window.setTimeout(() => void run(), 250); return () => window.clearTimeout(t); }, [run, ...trees]); // eslint-disable-line react-hooks/exhaustive-deps
  const replaceAll = async () => {
    setConfirm(false);
    const api = window.mobius.code;
    if (!api?.replace || !found) return;
    let count = 0;
    let changed = 0;
    for (const { project } of found) {
      const files = shownFiles.filter((f) => f.project === project).map((f) => f.path);
      if (files.length === 0) continue;
      const done = await api.replace(project, q, replacement, files).catch(() => null);
      if (!done || isNotesFailure(done)) { setProblem(`${done?.message ?? 'Nothing was replaced.'}${count > 0 ? ` ${count} were replaced before that.` : ''}`); return; }
      count += done.count;
      changed += done.files.length;
    }
    code.setMessage(`Replaced ${count} in ${changed} file${changed === 1 ? '' : 's'}.`);
    await code.reload();
    void run();
  };
  const toggle = (key: 'caseSensitive' | 'wholeWord' | 'regex') => setQ((was) => ({ ...was, [key]: !was[key] }));
  const shownFiles = (found ?? []).flatMap((f) => f.result.files.map((x) => ({ ...x, project: f.project }))).filter((f) => !closed.has(placeKey(f.project, f.path)));
  const shownCount = shownFiles.reduce((n, f) => n + f.matches.length, 0);
  return (
    <section className="code-search" aria-label="Search">
      <div className="code-search-row">
        <button type="button" className="code-search-twist" aria-expanded={replacing} aria-label="Replace" title="Replace" disabled={meaning} onClick={() => setReplacing((r) => !r)}><svg viewBox="0 0 20 20" aria-hidden="true"><path d={replacing ? 'm6 8 4 4 4-4' : 'm8 6 4 4-4 4'} /></svg></button>
        <div className="code-search-field">
          <input ref={box} type="search" aria-label="Search the project" placeholder="Search" value={q.query} onChange={(e) => { setQ({ ...q, query: e.target.value }); setClosed(new Set()); }} onKeyDown={(e) => { if (e.key === 'Enter') void run(); if (e.key === 'Escape') setQ({ ...q, query: '' }); }} />
          <span className="code-search-flags">
            <button type="button" aria-pressed={!!q.caseSensitive} title="Match case" aria-label="Match case" onClick={() => toggle('caseSensitive')}>Aa</button>
            <button type="button" aria-pressed={!!q.wholeWord} title="Whole word" aria-label="Whole word" onClick={() => toggle('wholeWord')}><u>ab</u></button>
            <button type="button" aria-pressed={!!q.regex} title="Regular expression" aria-label="Regular expression" disabled={meaning} onClick={() => toggle('regex')}>.*</button>
            {window.mobius.code?.find && <button type="button" aria-pressed={meaning} title="By meaning: describe what the code does, such as “where sessions expire”" aria-label="By meaning" onClick={() => { setMeaning((m) => !m); setReplacing(false); }}>≈</button>}
          </span>
        </div>
      </div>
      {replacing && (
        <div className="code-search-row code-search-replace">
          <input type="text" aria-label="Replace with" placeholder="Replace" value={replacement} onChange={(e) => setReplacement(e.target.value)} />
          <Button kind="quiet" disabled={!found || shownCount === 0} title="Replace every result shown" onClick={() => setConfirm(true)}>Replace all</Button>
        </div>
      )}
      <input className="code-search-include" type="text" aria-label="Files to include" placeholder="Files to include, such as src/ or .ts" value={q.include ?? ''} onChange={(e) => setQ({ ...q, include: e.target.value })} />
      {confirm && (
        <div className="code-git-confirm" role="group" aria-label="Replace all?">
          <span className="code-git-where">Replace {shownCount} in {shownFiles.length} file{shownFiles.length === 1 ? '' : 's'}?</span>
          <button type="button" className="btn code-git-yes" autoFocus onClick={() => void replaceAll()}>Replace</button>
          <button type="button" className="btn" onClick={() => setConfirm(false)}>Cancel</button>
        </div>
      )}
      {problem && <p className="code-search-note" role="alert">{problem}</p>}
      {found && <p className="code-search-note" role="status">{resultsLine({ limited: found.some((f) => f.result.limited), files: shownFiles, count: shownCount })}</p>}
      <ul className="code-search-results" aria-label="Results">
        {shownFiles.map((f) => {
          const name = f.path.split('/').pop() ?? f.path;
          return (
            <li key={placeKey(f.project, f.path)}>
              <div className="code-search-file">
                <span className="code-git-name">{name}</span>
                <span className="code-git-where">{`${together ? `${f.project}/` : ''}${f.path.slice(0, f.path.length - name.length)}`.replace(/\/$/, '')}</span>
                <span className="code-search-count">{f.matches.length}</span>
                <button type="button" className="code-search-dismiss" aria-label={`Leave out ${f.path}`} title="Leave this file out (of Replace all too)" onClick={() => setClosed((was) => new Set([...was, placeKey(f.project, f.path)]))}>×</button>
              </div>
              <ul>
                {f.matches.map((m, i) => {
                  const [before, hit, after] = matchParts(m.text, m.start, m.end);
                  return (
                    <li key={i}>
                      <button type="button" className="list-row code-search-hit" aria-label={`${f.path} line ${m.line + 1}: ${m.text.trim()}`} onClick={() => onGo(f.project, f.path, m.line, m.start)}>
                        <span className="code-search-text">{before}<mark>{hit}</mark>{after}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** Problems (bottom dock, beside Tests): what the project's language servers found, file by file; a click goes there. */
function ProblemsPanel({ lsp, onFix }: { lsp: LanguageState; onFix?: (path: string, problem: CodeProblem) => void }) {
  const files = [...lsp.problems.entries()].sort(([a], [b]) => a.localeCompare(b));
  if (files.length === 0) {
    return (
      <p className="code-panel code-problems-empty">
        {lsp.status.kind === 'failed'
          ? `The ${lsp.status.language} server (${lsp.status.program}) would not start: ${lsp.status.message}`
          : lsp.status.kind === 'missing'
          ? `Problems in ${lsp.status.language} files show here once ${lsp.status.program ?? 'a language server'} is installed on this computer or in this project.`
          : lsp.status.kind === 'server' ? 'No problems found.' : 'Problems show here for files a language server knows.'}
      </p>
    );
  }
  return (
    <div className="code-panel code-problems">
      {files.map(([path, items]) => (
        <section key={path} aria-label={path}>
          <h3>{path} · {items.length}</h3>
          <ul>
            {items.map((p, i) => (
              <li key={i}>
                <button type="button" className="code-problem" data-severity={p.severity} onClick={() => void lsp.goTo({ path, line: p.line, character: p.character })}>
                  <span className="ed-hover-mark" aria-hidden="true" />
                  <span>{p.message}</span>
                  <span className="code-problem-where">{p.source ? `${p.source} · ` : ''}Ln {p.line + 1}, Col {p.character + 1}</span>
                </button>
                {onFix && <button type="button" className="code-problem-fix" aria-label={`Fix with Mobius, line ${p.line + 1}`} title={`Fix with Mobius: ${p.message}`} onClick={() => onFix(path, p)}>Fix</button>}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

/** Code in Glance, after a test run fails: what failed, and Find the cause, which asks Mobius to fix it and run the tests again. */
export function CodeGlance({ tests, onDebug }: { tests: CodeTests; onDebug: () => void }) {
  const slot = useGlanceSlot();
  const facts = testsGlance(tests.last, tests.command);
  if (!slot || !facts || tests.running) return null;
  return <AppGlance slot={slot} title="A test fails" facts={facts} action={{ label: 'Find the cause', run: onDebug }} />;
}

/** One built-in tool: what it is for, and the program it found here or what to install. */
function ToolRow({ row }: { row: { name: string; endings: string; uses: string; found: string | null; install: string } }) {
  return (
    <li className="code-tool">
      <span className="code-tool-name">{row.name} <span className="code-git-where">{row.endings}</span></span>
      {row.found ? <span className="code-tool-found">Uses {row.found}</span> : <span className="code-tool-absent">Not installed. {/^(npm|go|rustup|pip) /.test(row.install) ? <code>{row.install}</code> : row.install}</span>}
    </li>
  );
}

/** Language tools: what Code uses for each language, found here or not, and the person's own servers and debuggers
 * for any file endings (code_tools.rs), in place of an editor's extensions. */
/** Extensions from Open VSX: found by words, installed for their snippets (none of their code runs), removed. */
function ExtensionsSection({ installed, onChanged }: { installed: CodeExtension[]; onChanged: () => Promise<void> }) {
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<CodeExtensionFound[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState('');
  const search = async (e: FormEvent) => {
    e.preventDefault();
    if (!query.trim()) return;
    setBusy('search'); setProblem('');
    const got = await window.mobius.code?.extSearch?.(query).catch(() => null);
    setBusy(null);
    if (!got || isNotesFailure(got)) { setProblem(got?.message ?? 'Open VSX could not be reached.'); setFound(null); return; }
    setFound(got);
  };
  const install = async (id: string) => {
    setBusy(id); setProblem('');
    const done = await window.mobius.code?.extInstall?.(id).catch(() => null);
    setBusy(null);
    if (!done || isNotesFailure(done)) { setProblem(done?.message ?? 'That extension was not installed.'); return; }
    setFound((f) => f?.map((x) => (x.id === id ? { ...x, installed: true } : x)) ?? null);
    window.dispatchEvent(new Event(EXTENSIONS_CHANGED));
    await onChanged();
  };
  const remove = async (id: string) => {
    await window.mobius.code?.extRemove?.(id).catch(() => null);
    setFound((f) => f?.map((x) => (x.id === id ? { ...x, installed: false } : x)) ?? null);
    window.dispatchEvent(new Event(EXTENSIONS_CHANGED));
    await onChanged();
  };
  return (
    <>
      <h3 className="code-debug-title">Extensions</h3>
      <p className="code-debug-note">From Open VSX. Code takes an extension&apos;s snippets, its colors for languages and the file types it names; none of its code runs. Code keeps Mobius&apos;s own themes.</p>
      {installed.length > 0 && (
        <ul className="code-debug-list" aria-label="Installed extensions">
          {installed.map((x) => (
            <li key={x.id} className="code-tool code-debug-break">
              <span className="code-tool-name">{x.name} <span className="code-git-where">{x.version}</span></span>
              <span className="code-tool-summary">{x.summary}</span>
              <button type="button" className="code-search-dismiss" aria-label={`Remove ${x.name}`} title="Remove" onClick={() => void remove(x.id)}>×</button>
            </li>
          ))}
        </ul>
      )}
      <form className="code-ext-search" role="search" aria-label="Search Open VSX" onSubmit={(e) => void search(e)}>
        <input type="search" value={query} spellCheck={false} placeholder="Search Open VSX" aria-label="Search Open VSX" onChange={(e) => setQuery(e.target.value)} />
        <Button kind="quiet" type="submit" disabled={!query.trim() || busy === 'search'}>{busy === 'search' ? 'Searching…' : 'Search'}</Button>
      </form>
      {problem && <p className="code-debug-note" role="alert">{problem}</p>}
      {found && found.length === 0 && <p className="code-debug-note">Nothing found</p>}
      {found && found.length > 0 && (
        <ul className="code-debug-list" aria-label="Found on Open VSX">
          {found.map((x) => (
            <li key={x.id} className="code-tool code-ext-found">
              <span className="code-tool-name">{x.name} <span className="code-git-where">{x.id}{x.downloads > 0 ? ` · ${x.downloads.toLocaleString()} downloads` : ''}</span></span>
              {x.description && <span className="code-tool-summary">{x.description}</span>}
              {x.installed
                ? <span className="code-git-where">Installed</span>
                : <Button kind="quiet" disabled={busy !== null} aria-label={`Install ${x.name}`} onClick={() => void install(x.id)}>{busy === x.id ? 'Installing…' : 'Install'}</Button>}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function ToolsPanel({ project, openPath, onChanged }: { project: string | null; openPath: string | undefined; onChanged: () => void }) {
  const [tools, setTools] = useState<CodeTools | null>(null);
  const ending = openPath?.includes('.') ? `.${openPath.split('.').pop()}` : '';
  const blank = (kind: CodeToolDraft['kind']): CodeToolDraft => ({ kind, name: '', extensions: ending, command: '', languageId: '', launch: '' });
  const [draft, setDraft] = useState<CodeToolDraft | null>(null);
  const [problem, setProblem] = useState('');
  const load = useCallback(async () => {
    const got = await window.mobius.code?.tools?.(project).catch(() => null);
    if (got && !isNotesFailure(got)) setTools(got);
  }, [project]);
  useEffect(() => { void load(); }, [load]);
  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!draft) return;
    const done = await window.mobius.code?.addTool?.(draft).catch(() => null);
    if (!done || isNotesFailure(done)) { setProblem(done?.message ?? 'That tool was not added.'); return; }
    setProblem(''); setDraft(null); await load(); onChanged();
  };
  const remove = async (kind: 'server' | 'debugger', name: string) => {
    await window.mobius.code?.removeTool?.(kind, name).catch(() => null);
    await load(); onChanged();
  };
  return (
    <section className="code-tools" aria-label="Language tools">
      <p className="code-debug-note">Code uses language servers (completions, problems, go to definition) and debuggers already on this computer, and downloads nothing. Add your own for any file type below.</p>
      <h3 className="code-debug-title">Your own</h3>
      {tools && tools.own.length === 0 && !draft && <p className="code-debug-note">None yet</p>}
      {tools && tools.own.length > 0 && (
        <ul className="code-debug-list" aria-label="Your own tools">
          {tools.own.map((t) => (
            <li key={`${t.kind}:${t.name}`} className="code-tool code-debug-break">
              <span className="code-tool-name">{t.name} <span className="code-git-where">{t.kind === 'server' ? 'Language server' : 'Debugger'} · {t.endings}</span></span>
              <code className={t.found ? 'code-tool-found' : 'code-tool-missing'} title={t.found ? undefined : 'This program was not found on this computer'}>{t.command}</code>
              <button type="button" className="code-search-dismiss" aria-label={`Remove ${t.name}`} title="Remove" onClick={() => void remove(t.kind, t.name)}>×</button>
            </li>
          ))}
        </ul>
      )}
      {draft ? (
        <form className="code-tool-form" aria-label={draft.kind === 'server' ? 'Add a language server' : 'Add a debugger'} onSubmit={(e) => void save(e)}>
          <label>Name<input autoFocus value={draft.name} placeholder={draft.kind === 'server' ? 'Go' : 'Delve'} onChange={(e) => setDraft({ ...draft, name: e.target.value })} /></label>
          <label>File endings<input value={draft.extensions} placeholder=".go .mod" onChange={(e) => setDraft({ ...draft, extensions: e.target.value })} /></label>
          <label>Command<input value={draft.command} spellCheck={false} placeholder={draft.kind === 'server' ? 'gopls' : 'my-debugger --dap'} onChange={(e) => setDraft({ ...draft, command: e.target.value })} /></label>
          {draft.kind === 'server'
            ? <label>Language name in the protocol (optional)<input value={draft.languageId ?? ''} spellCheck={false} placeholder="go" onChange={(e) => setDraft({ ...draft, languageId: e.target.value })} /></label>
            : <label>Launch settings, JSON (optional)<textarea rows={3} value={draft.launch ?? ''} spellCheck={false} placeholder={'{ "program": "${file}", "cwd": "${folder}" }'} onChange={(e) => setDraft({ ...draft, launch: e.target.value })} /></label>}
          <p className="code-debug-note">{draft.kind === 'server' ? 'A program that speaks the Language Server Protocol over its input and output.' : 'A program that speaks the Debug Adapter Protocol over its input and output.'} It runs on this computer when a file with these endings is open{draft.kind === 'debugger' ? ' and debugged' : ''}.</p>
          {problem && <p className="code-debug-note" role="alert">{problem}</p>}
          <span className="code-tool-actions">
            <Button kind="primary" type="submit" disabled={!draft.name.trim() || !draft.command.trim()}>Add</Button>
            <Button kind="quiet" onClick={() => { setDraft(null); setProblem(''); }}>Cancel</Button>
          </span>
        </form>
      ) : (
        <span className="code-tool-actions">
          <Button kind="quiet" onClick={() => setDraft(blank('server'))}>Add a language server…</Button>
          <Button kind="quiet" onClick={() => setDraft(blank('debugger'))}>Add a debugger…</Button>
        </span>
      )}
      {tools && window.mobius.code?.extSearch && <ExtensionsSection installed={tools.extensions ?? []} onChanged={async () => { await load(); onChanged(); }} />}
      {tools && (
        <>
          <h3 className="code-debug-title">Language servers</h3>
          <ul className="code-debug-list" aria-label="Language servers">{tools.servers.map((r) => <ToolRow key={r.name} row={r} />)}</ul>
          <h3 className="code-debug-title">Debuggers</h3>
          <ul className="code-debug-list" aria-label="Debuggers">{tools.debuggers.map((r) => <ToolRow key={r.name} row={r} />)}</ul>
        </>
      )}
    </section>
  );
}

/** Opens a folder on another machine as a project: SSH (the system's own ssh, keys only) or WSL on Windows. */
function RemoteForm({ code, onDone }: { code: CodeState; onDone: () => void }) {
  const [kind, setKind] = useState<'ssh' | 'wsl'>('ssh');
  const [target, setTarget] = useState('');
  const [path, setPath] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy || !path.trim()) return;
    setBusy(true);
    const fallback = path.trim().replace(/\/+$/, '').split('/').pop() || 'Remote';
    const made = await code.openRemote(name.trim() || fallback, kind, target.trim(), path.trim());
    setBusy(false);
    if (made) onDone();
  };
  return (
    <form className="code-remote-form" aria-label="Open remote folder" onSubmit={(e) => void submit(e)} onKeyDown={(e) => { if (e.key === 'Escape') onDone(); }}>
      <div className="code-remote-kinds" role="radiogroup" aria-label="Connection">
        {(['ssh', 'wsl'] as const).map((k) => <button key={k} type="button" role="radio" aria-checked={kind === k} className="btn quiet" data-on={kind === k || undefined} onClick={() => setKind(k)}>{k === 'ssh' ? 'SSH' : 'WSL'}</button>)}
      </div>
      <input autoFocus aria-label={kind === 'ssh' ? 'Host' : 'Distribution'} placeholder={kind === 'ssh' ? 'dev@example.com' : 'Ubuntu (empty for the default)'} value={target} maxLength={200} onChange={(e) => setTarget(e.target.value)} />
      <input aria-label="Folder on the remote" placeholder="/home/me/app" value={path} maxLength={500} onChange={(e) => setPath(e.target.value)} />
      <input aria-label="Project name" placeholder="Name here (the folder's own)" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
      <p className="code-remote-note">{kind === 'ssh' ? 'Uses your own ssh and its keys; no passwords are asked or kept.' : 'Runs in WSL on this computer.'}</p>
      <div className="code-remote-actions">
        <button type="button" className="btn" onClick={onDone}>Cancel</button>
        <button type="submit" className="btn primary" disabled={busy || !path.trim() || (kind === 'ssh' && !target.trim())}>{busy ? 'Copying…' : 'Open'}</button>
      </div>
    </form>
  );
}

/** A repository's address (https or ssh), copied into a new project with the system's git. */
function CloneForm({ code, onDone }: { code: CodeState; onDone: () => void }) {
  const [url, setUrl] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy || !url.trim()) return;
    setBusy(true);
    const made = await code.cloneRepo(url.trim(), name.trim() || undefined);
    setBusy(false);
    if (made) onDone();
  };
  return (
    <form className="code-remote-form" aria-label="Clone repository" onSubmit={(e) => void submit(e)} onKeyDown={(e) => { if (e.key === 'Escape' && !busy) onDone(); }}>
      <input autoFocus aria-label="Repository address" placeholder="https://github.com/owner/repo" value={url} maxLength={500} spellCheck={false} autoCapitalize="off" onChange={(e) => setUrl(e.target.value)} />
      <input aria-label="Project name" placeholder="Name here (the repository's own)" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
      <p className="code-remote-note">Uses your own git and its sign-in; no passwords are asked or kept.</p>
      <div className="code-remote-actions">
        <button type="button" className="btn" disabled={busy} onClick={onDone}>Cancel</button>
        <button type="submit" className="btn primary" disabled={busy || !url.trim()}>{busy ? 'Cloning…' : 'Clone'}</button>
      </div>
    </form>
  );
}

/** A folder's last two names, as a narrow list can show it: `…/repos/site` (the whole path is its tooltip). */
function shortFolder(folder: string): string {
  const parts = folder.split(/[\\/]+/).filter(Boolean);
  return parts.length <= 2 ? folder : `…/${parts.slice(-2).join('/')}`;
}
