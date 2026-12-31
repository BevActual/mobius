import type { ReactNode } from 'react';
import type { CodeWay } from './code-part';
import { BAR_ICONS as I, barIcon, OneBarEnd, OneBarTools, usePanelEntries, type BarTool, type MenuEntry } from '../../ui';
import { useOneBarShell } from '../../ui/AppFrame';

/**
 * Code's tools in the one-row bar (docs/design/guide.md, The top bar): Run, Split and the terminal stay put, then Write,
 * Changes and Run as words to switch between, each with its own tools and its own list at the left.
 */
const ICONS = {
  play: barIcon('M7 4.500 15 10l-8 5.500z'),
  split: barIcon('M10 4v12', <rect x="3" y="4" width="14" height="12" rx="1.500" />),
  terminal: barIcon('M6 8l2.200 2L6 12M10 12.500h4', <rect x="3" y="4" width="14" height="12" rx="1.500" />),
  search: barIcon('M12.700 12.700 16.500 16.500', <circle cx="8.700" cy="8.700" r="5.200" />),
  problems: barIcon('M10 3.800 17 16H3zM10 8.500v3.500M10 14v.1'),
  read: barIcon('M10 5.500C8.500 4.300 6 4 3.500 4.300v10.400C6 14.400 8.500 14.700 10 16c1.500-1.300 4-1.600 6.500-1.300V4.300C14 4 11.500 4.300 10 5.500zM10 5.500V16'),
  compare: barIcon('M10 3.500v13M5.500 8h2M12.500 8h2M13.500 7v2M5.500 12h2M12.500 12h2', <rect x="3" y="4.500" width="14" height="11" rx="1.500" />),
  history: barIcon('M10 6.500V10l2.500 1.500M4 10a6 6 0 1 0 2-4.500M4 4v3h3'),
  pulls: barIcon('M6 6.300v7.400M14 13.700V9a2.500 2.500 0 0 0-2.500-2.500H9.500M11.300 4.500l-2 2 2 2', <><circle cx="6" cy="4.700" r="1.600" /><circle cx="6" cy="15.300" r="1.600" /><circle cx="14" cy="15.300" r="1.600" /></>),
  saves: barIcon('M4 6.500h12M4 10h12M4 13.500h7M13.500 12v3l1.800 1'),
  tests: barIcon('M8 3.500h4M8.800 3.500v4.700L5 15a1 1 0 0 0 .9 1.500h8.200A1 1 0 0 0 15 15l-3.800-6.800V3.500M7 12h6'),
  debug: barIcon('M7 7.500a3 3 0 0 1 6 0v4a3 3 0 0 1-6 0zM10 7.500v7M4 10h3M13 10h3M5 5.500l2 1.500M15 5.500l-2 1.500M5 15l2-1.500M15 15l-2-1.500'),
  preview: barIcon('M3 7.500h14M5.200 6h.1M7.200 6h.1', <rect x="3" y="4" width="14" height="12" rx="1.500" />),
  pick: barIcon('M8.500 8.500 16 11.300l-3.200 1.500-1.500 3.200zM4 7V5a1 1 0 0 1 1-1h2M11 4h2a1 1 0 0 1 1 1v1.500M4 10.500v2a1 1 0 0 0 1 1h2'),
  screen: barIcon('M8.500 14h3', <rect x="6" y="3.500" width="8" height="13" rx="1.500" />),
  console: barIcon('M4 5.500h12M4 9h8M4 12.500h10M4 16h5'),
  background: barIcon('M6.500 5V3.500h9.500V13h-1.500', <rect x="3.500" y="6" width="10" height="10.500" rx="1.500" />),
};
const NONE: readonly BarTool[] = [];
const row = (t: BarTool): MenuEntry => ({ label: t.name ?? t.label, icon: t.icon, run: t.run ?? (() => undefined), ...(t.disabled ? { disabled: true } : {}), ...(t.pressed === undefined ? {} : { checked: t.pressed }) });
const PARTS: readonly { id: CodeWay; label: string; title: string }[] = [
  { id: 'write', label: 'Write', title: 'Write: the files and the editor' },
  { id: 'changes', label: 'Changes', title: 'Changes: what is different since the last commit, to commit and push' },
  { id: 'run', label: 'Run', title: 'Run: tasks, tests, the debugger and the page preview' },
];

/** Under Add or in the bar already, so not again under the file's name. */
const ELSEWHERE = ['Open folder…', 'Add folder to this project…', 'Clone repository…', 'Run tests', 'Run task…', 'Search', 'Problems', 'Terminal', 'Tests', 'Console', 'Debug', 'History', 'Pull requests', 'Local history', 'Background tasks'];

/** With the Desk on: at the foot or in the bar, so not under the name. */
const AT_FOOT = ['Open folder…', 'Add folder to this project…', 'Clone repository…', 'Run tests', 'Run task…', 'Search', 'Terminal', 'Tests', 'Console', 'Debug', 'Debug console', 'Changes', 'Background tasks'];

/** A tool's presses, each null (or left out) while there is nothing for it to do. */
export interface CodeBarProps {
  /** The Desk is on: running, tests, changes and the terminal are at the foot (CodeFoot.tsx), and the bar keeps what is for the file. */
  desk?: boolean;
  part: CodeWay;
  onPart: (part: CodeWay) => void;
  changes: number;
  /** The folders in Projects, to switch between under the file's name. */
  projects: readonly MenuEntry[];
  add: readonly MenuEntry[];
  /** What is done to the open file: Revert, Close. */
  file: readonly MenuEntry[];
  mod: string;
  onRunTask: () => void;
  onSplit: (() => void) | null;
  onOpen: () => void;
  onSearch?: (() => void) | undefined;
  onProblems: () => void;
  /** A Markdown file, read as it looks. */
  reading?: { on: boolean; toggle: () => void } | undefined;
  /** What Mobius changed in its last turn, file by file. */
  mobius?: { count: number; on: boolean; toggle: () => void } | undefined;
  compare?: { on: boolean; toggle: () => void } | undefined;
  onHistory?: (() => void) | undefined;
  onPulls?: (() => void) | undefined;
  onSaves?: (() => void) | undefined;
  onTests: () => void;
  debug?: { title: string; starting: boolean; run: () => void } | undefined;
  onConsole: () => void;
  onBackground?: (() => void) | undefined;
  preview?: { on: boolean; toggle: () => void; pick: { on: boolean; toggle: () => void } | null; screen: { label: string; menu: readonly MenuEntry[] } | null } | undefined;
  /** Not saved yet: Save stands at the bar's end until it is. */
  save: { needed: boolean; run: () => void };
}

export function CodeBar(p: CodeBarProps) {
  const shell = useOneBarShell();
  const terminal = usePanelEntries({ app: shell.panels, shell: [] }).find((e) => e.label === 'Terminal');
  const some = (...tools: (BarTool | false | null | undefined)[]): BarTool[] => tools.filter((t): t is BarTool => Boolean(t));
  const fixed = some(
    { label: 'Run…', title: 'Run a task: a script, a build, the tests (Ctrl+Shift+B)', icon: ICONS.play, run: p.onRunTask },
    { label: 'Split', title: `Split: another editor beside this one (${p.mod}\\)`, icon: ICONS.split, disabled: !p.onSplit, run: p.onSplit ?? (() => undefined) },
    terminal && { label: 'Terminal', title: 'Terminal, in the project’s folder (Ctrl+`)', icon: ICONS.terminal, pressed: terminal.checked ?? false, run: terminal.run },
  );
  const review: BarTool | undefined = p.mobius && { label: 'Mobius’s changes', name: `Mobius's changes (${p.mobius.count})`, title: 'Every file Mobius changed in its last turn, to keep or put back', icon: I.review, count: p.mobius.count, pressed: p.mobius.on, run: p.mobius.toggle };
  const write = some(
    p.onSearch && { label: 'Search', title: 'Search in every file (Ctrl+Shift+F)', icon: ICONS.search, run: p.onSearch },
    { label: 'Problems', title: 'Problems: what the language tools found wrong', icon: ICONS.problems, run: p.onProblems },
    p.reading && { label: 'Preview', title: `${p.reading.on ? 'Back to the text' : 'Preview: the file as it reads'} (${p.mod}Shift+V)`, icon: ICONS.read, pressed: p.reading.on, run: p.reading.toggle },
  );
  const changes = some(
    { label: 'Compare', title: 'Compare the open file with the last commit, side by side', icon: ICONS.compare, pressed: p.compare?.on ?? false, disabled: !p.compare, run: p.compare?.toggle ?? (() => undefined) },
    p.onHistory && { label: 'History', title: 'History: the project’s commits', icon: ICONS.history, run: p.onHistory },
    p.onPulls && { label: 'Pull requests', icon: ICONS.pulls, run: p.onPulls },
    p.onSaves && { label: 'Local history', title: 'Local history: earlier saves of the open file, kept here', icon: ICONS.saves, run: p.onSaves },
  );
  const running = some(
    { label: 'Tests', title: 'Tests: the project’s tests and what they found', icon: ICONS.tests, run: p.onTests },
    p.debug && { label: 'Debug', title: p.debug.title, icon: ICONS.debug, disabled: p.debug.starting, run: p.debug.run },
    { label: 'Console', title: 'Console: what the project’s runs printed', icon: ICONS.console, run: p.onConsole },
  );
  const page = some(
    p.preview && { label: 'Preview', title: 'Preview: the project’s page beside Code; saving reloads it', icon: ICONS.preview, pressed: p.preview.on, run: p.preview.toggle },
    p.preview?.pick && { label: 'Pick', title: 'Pick: click an element on the page to go to its code', icon: ICONS.pick, pressed: p.preview.pick.on, run: p.preview.pick.toggle },
    p.preview?.screen && { label: 'Screen', name: p.preview.screen.label, title: 'The screen the page is shown on: its width, light or dark', icon: ICONS.screen, menu: p.preview.screen.menu },
  );
  const background = some(p.onBackground && { label: 'Background task…', title: 'Background task: Mobius works on something on its own branch, beside you', icon: ICONS.background, run: p.onBackground });
  const groups: Record<CodeWay, BarTool[][]> = { write: [write, some(review)], changes: [changes, some(review)], run: [running, page, background] };
  const parts = PARTS.map((x) => (x.id === 'changes' && p.changes > 0 ? { ...x, label: `Changes ${p.changes > 99 ? '99+' : p.changes}` } : x));
  // With the Desk on, Split and Compare are done to the file, so they are under its name.
  const deskBar = [some(write.find((t) => t.label === 'Search'), write.find((t) => t.label === 'Preview')), some(review)];
  const toFile = p.desk ? [fixed.find((t) => t.label === 'Split')!, ...changes.filter((t) => t.label === 'Compare')].map((t) => ({ ...row(t), icon: undefined, label: t.label === 'Split' ? 'Split the editor' : 'Compare with the last commit' })) : [];
  const ways = p.desk ? {} : { modes: { label: 'Work on', now: p.part, items: parts, choose: (id: string) => p.onPart(id as CodeWay) } };
  return <>
    <OneBarTools app="code" add={p.add} fixed={p.desk ? NONE : fixed} {...ways} groups={p.desk ? deskBar : groups[p.part]} name={[...p.file, ...toFile, ...p.projects]} omit={p.desk ? AT_FOOT : ELSEWHERE}
      tools={[
        { label: 'Code', entries: [...fixed.map(row), { label: 'Open a file…', keys: `${p.mod}P`, run: p.onOpen }, ...write.map(row), ...(review ? [row(review)] : [])] },
        { label: 'Changes', entries: changes.map(row) },
        { label: 'Run', entries: [...running, ...page.filter((t) => t.run && t.label !== 'Preview'), ...background].map(row).concat(p.preview ? [{ label: 'Preview the page', icon: ICONS.preview, checked: p.preview.on, run: p.preview.toggle }] : []) },
        ...(p.desk ? [] : [{ label: 'Work on', entries: PARTS.map((x) => ({ label: x.label, checked: x.id === p.part, run: () => p.onPart(x.id) })) }]),
      ]} />
    <OneBarEnd>{p.save.needed && <><span className="sr-only" role="status">Not saved</span><button type="button" className="btn primary code-save" title={`Save (${p.mod}S)`} onClick={p.save.run}>Save</button></>}</OneBarEnd>
  </>;
}

/** The debugger's own buttons, over the editor while a program runs under it. */
export const DebugOver = ({ children }: { children: ReactNode }) => <div className="code-debug-over">{children}</div>;
