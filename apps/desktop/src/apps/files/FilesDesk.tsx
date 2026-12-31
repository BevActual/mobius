import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { FoundEntry } from '@mobius/shared';
import { Look } from '../../common/library/FilesRecent';
import { FileIcon } from '../../common/library/file-icons';
import { dayLabel, daysFrom, nearDayLabel, timeLabel, weekdayLabel } from '../../common/time/dates';
import { appOf } from '../../things';
import { SayField } from '../../composer/SayField';
import { onFindKey } from '../../ui/find-box';

/**
 * Files with the Desk on (docs/design/apps-and-the-desk.md): what was worked on lately stands on one line as it looks,
 * then the folders, then the rest, and one field at the foot finds anything. The rows, their menus and keys are those of
 * FilesPage; here is only how they are drawn.
 */

/** How many pictures stand side by side: five in a wide window, down to two in a very narrow one. */
export const acrossFor = (width: number): number => (width >= 1080 ? 5 : width >= 800 ? 4 : width >= 480 ? 3 : 2);
export function useAcross(on: boolean): { ref: (el: HTMLElement | null) => void; across: number } {
  const [el, setEl] = useState<HTMLElement | null>(null);
  const [across, setAcross] = useState(5);
  useEffect(() => {
    if (!on || !el) return undefined;
    const fit = () => { if (el.clientWidth > 0) setAcross(acrossFor(el.clientWidth)); };
    fit();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const sizes = new ResizeObserver(fit);
    sizes.observe(el);
    return () => sizes.disconnect();
  }, [on, el]);
  return { ref: setEl, across };
}

/** The latest files anywhere in the workspace, newest first; null until they are read. Read again when `version` changes. */
export function useLately(on: boolean, version: unknown): readonly FoundEntry[] | null {
  const [list, setList] = useState<readonly FoundEntry[] | null>(null);
  useEffect(() => {
    if (!on) return undefined;
    let live = true;
    const got = (entries: readonly FoundEntry[]) => { if (live) setList(entries.filter((e) => e.type === 'file' && !e.name.startsWith('.'))); };
    void (window.mobius.files?.recent?.(60) ?? Promise.resolve({ entries: [] })).then((r) => got('entries' in r ? r.entries : [])).catch(() => got([]));
    return () => { live = false; };
  }, [on, version]);
  return list;
}

/** When a thing last changed: "Today, 9:12 AM", "Yesterday", "Tuesday", then the date. */
export function changedLabel(ms: number, now: Date, byMobius = false): string {
  const at = new Date(ms), today = nearDayLabel(at, now) === 'Today';
  const when = today ? `Today, ${timeLabel(at)}` : nearDayLabel(at, now) ?? (daysFrom(at, now) > -7 && at < now ? weekdayLabel(at, 'long') : dayLabel(at, { now }));
  if (!byMobius) return when;
  return `Changed by Mobius, ${today ? timeLabel(at) : when === 'Yesterday' ? 'yesterday' : when}`;
}

/** What a file's picture is shaped like: a page stands tall, a deck lies wide, a photo keeps its own shape. */
export type Shape = 'page' | 'cells' | 'deck' | 'picture' | 'plain';
export function shapeOf(path: string): Shape {
  if (/^slides\/.*\.md$/i.test(path)) return 'deck';
  if (/\.csv$/i.test(path)) return 'cells';
  if (/\.(md|txt|pdf)$/i.test(path)) return 'page';
  if (/\.(png|jpe?g|gif|webp|svg|bmp|ora)$/i.test(path)) return 'picture';
  return 'plain';
}

/** A file as it looks, with its name (which can be typed over) and a line about it underneath. */
export function ThingCells({ path, type, modified, name, about }: { path: string; type: 'file' | 'folder'; modified: number | null | undefined; name: ReactNode; about: ReactNode }) {
  return <>
    <span role="gridcell" className="files-cell files-thing-main">
      <span className="files-pic" data-shape={type === 'file' ? shapeOf(path) : 'plain'} data-app={appOf(path) ?? undefined} aria-hidden="true">
        {type === 'file' && window.mobius.files?.peek ? <Look path={path} modified={modified ?? 0} /> : <FileIcon path={path} type={type} />}
      </span>
      <span className="files-thing-name">{name}</span>
    </span>
    <span role="gridcell" className="files-cell files-about">{about}</span>
  </>;
}

/** A folder as it looks: in its app's color, with a sheet showing at its mouth. */
const Folder = ({ path }: { path: string }) => (
  <svg className="files-folder-look" data-app={appOf(path) ?? 'files'} viewBox="0 0 44 34" aria-hidden="true">
    <path d="M1 6a5 5 0 0 1 5-5h9.2a5 5 0 0 1 3.5 1.5L21 5h17a5 5 0 0 1 5 5v12H1z" />
    <rect x="5" y="9" width="34" height="14" rx="2" />
    <path d="M1 16h42v12a5 5 0 0 1-5 5H6a5 5 0 0 1-5-5z" />
  </svg>
);

/** A folder: its picture, its name, and how many things it holds. */
export function FolderCells({ path, name, about, end }: { path: string; name: ReactNode; about: ReactNode; end?: ReactNode }) {
  return <>
    <Folder path={path} />
    <span role="gridcell" className="files-cell files-thing-name">{name}</span>
    <span role="gridcell" className="files-cell files-about">{about}</span>
    {end}
  </>;
}
export const things = (n: number | undefined): string => (n === undefined ? '' : n === 1 ? '1 thing' : `${n} things`);

/**
 * The thing above or below the one the keyboard is on. Things of one line stand on the same foot and are not equally
 * tall, so a line is told by its foot; of the next line it is the one nearest across.
 */
export function overOrUnder(list: HTMLElement | null, path: string | null, down: boolean): string | null {
  const all = [...(list?.querySelectorAll<HTMLElement>('[data-path]') ?? [])].map((el) => ({ path: el.dataset.path!, at: el.getBoundingClientRect() }));
  const from = all.find((x) => x.path === path)?.at;
  if (!from) return all[0]?.path ?? null;
  const beyond = all.filter((x) => (down ? x.at.bottom > from.bottom + 4 : x.at.bottom < from.bottom - 4));
  if (beyond.length === 0) return null;
  const foot = down ? Math.min(...beyond.map((x) => x.at.bottom)) : Math.max(...beyond.map((x) => x.at.bottom));
  const middle = (r: DOMRect) => r.left + r.width / 2;
  return beyond.filter((x) => Math.abs(x.at.bottom - foot) <= 4).sort((a, b) => Math.abs(middle(a.at) - middle(from)) - Math.abs(middle(b.at) - middle(from)))[0]!.path;
}

/** The one field: what is typed finds files and folders by name; Enter or ↓ goes to what was found. */
export function FilesFind({ label, example, value, onChange, onPath }: {
  label: string; example: string; value: string; onChange: (v: string) => void;
  /** Enter on a folder's path goes there. */
  onPath: () => void;
}) {
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => onFindKey(() => document.querySelector('.files-page'), () => { field.current?.focus(); field.current?.select(); }), []);
  const toFound = () => { const row = document.querySelector<HTMLElement>('.files-page .files-table .files-row[tabindex="0"]'); row?.focus(); };
  return <>
    <div className="files-fade" aria-hidden="true" />
    <div className="files-find" onKeyDown={(e) => { if (e.key === 'ArrowDown' && value.trim()) { e.preventDefault(); toFound(); } }}>
      <SayField icon="find" label={label} example={example} value={value} onChange={onChange} inputRef={field} onEnter={() => { if (value.includes('/')) onPath(); else if (value.trim()) toFound(); }} />
    </div>
  </>;
}
