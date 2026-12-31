import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { TrashEntry } from '@mobius/shared';
import { EmptyState } from '../../common/basics/EmptyState';
import { FileIcon, GLYPH, size } from '../../common/library/file-icons';
import { relativeTime } from '../../common/time/relative-time';
import { BAR_ICONS, PointMenu, ToolbarControls, useOneBar, type MenuEntry } from '../../ui';
import { folderName, type FilesState } from './Files';
import { FilesBar } from './FilesBar';

/** The Trash: what was moved there, where each came from and when. Put back returns it; Empty Trash deletes for good, after asking. */
export function TrashPage({ files, bars }: { files: FilesState; bars: ReactNode }) {
  const one = useOneBar();
  const [selected, setSelected] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<{ held: string; what: string } | null>(null);
  const [menu, setMenu] = useState<{ item: TrashEntry; x: number; y: number } | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const q = files.query.trim().toLowerCase();
  const rows = files.trashItems.filter((t) => !q || t.name.toLowerCase().includes(q));
  const pick = rows.find((r) => r.held === selected) ?? null;
  const putBack = (held: string) => { setSelected(null); void files.putBackItem(held); };
  const ask = (held: string, what: string) => setConfirm({ held, what });
  const emptyAll = () => { if (files.trashItems.length > 0) ask('', files.trashItems.length === 1 ? 'the one item in the Trash' : `all ${files.trashItems.length} items in the Trash`); };
  // Ctrl+Shift+Backspace empties the Trash (after asking), as Cmd+Shift+Delete does in Finder.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Backspace' && e.ctrlKey && e.shiftKey) { e.preventDefault(); emptyAll(); } };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });
  const move = (step: number) => {
    if (rows.length === 0) return;
    const at = rows.findIndex((r) => r.held === selected);
    const next = rows[Math.max(0, Math.min(rows.length - 1, at < 0 ? 0 : at + step))]!;
    setSelected(next.held);
    listRef.current?.querySelector<HTMLElement>(`[data-held="${CSS.escape(next.held)}"]`)?.focus();
  };
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); move(1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); move(-1); }
    else if (e.key === 'Delete' && pick) { e.preventDefault(); ask(pick.held, `“${pick.name}”`); }
    else if (e.key === 'Backspace' && e.ctrlKey && !e.shiftKey && pick?.from) { e.preventDefault(); putBack(pick.held); }
  };
  const where = (from: string) => { if (!from.includes('/')) return from ? 'Workspace' : '—'; const parent = from.slice(0, from.lastIndexOf('/')); return parent.split('/').map((p, i) => (i === 0 ? folderName(p) : p)).join(' › '); };
  const entries = (t: TrashEntry): MenuEntry[] => [
    ...(t.from ? [{ label: 'Put back', keys: 'Ctrl+Backspace', run: () => putBack(t.held) }] : []),
    { label: 'Delete immediately…', keys: 'Delete', danger: true, separated: true, run: () => ask(t.held, `“${t.name}”`) },
  ];
  return (
    <section className="skills-page files-page" aria-label="Trash">
      {one ? <FilesBar files={files} shownAs={folderName} own={[
        { label: 'Put back', title: 'Put back (Ctrl+Backspace)', icon: BAR_ICONS.putBack, disabled: !pick?.from, run: () => { if (pick) putBack(pick.held); } },
        { label: 'Empty', name: 'Empty Trash…', title: 'Empty Trash… (Ctrl+Shift+Backspace)', icon: BAR_ICONS.trash, disabled: files.trashItems.length === 0, run: emptyAll },
      ]} /> : <ToolbarControls label="Files">
        <button type="button" className="strip-btn files-tool" aria-label="Back" title="Back (Alt+Left)" disabled={!files.canBack} onClick={files.back}><svg viewBox="0 0 20 20" aria-hidden="true">{GLYPH.back}</svg></button>
        <button type="button" className="strip-btn files-tool" aria-label="Forward" title="Forward (Alt+Right)" disabled={!files.canForward} onClick={files.forward}><svg viewBox="0 0 20 20" aria-hidden="true">{GLYPH.forward}</svg></button>
        <button type="button" className="strip-btn files-tool" aria-label="Put back" title="Put back (Ctrl+Backspace)" disabled={!pick?.from} onClick={() => { if (pick) putBack(pick.held); }}><svg viewBox="0 0 20 20" aria-hidden="true">{GLYPH.putBack}</svg></button>
        <button type="button" className="strip-btn files-tool" aria-label="Empty Trash…" title="Empty Trash… (Ctrl+Shift+Backspace)" disabled={files.trashItems.length === 0} onClick={emptyAll}><svg viewBox="0 0 20 20" aria-hidden="true">{GLYPH.trash}</svg></button>
      </ToolbarControls>}
      {bars}
      {confirm && (
        <div className="files-confirm" role="alertdialog" aria-label="Delete for good?">
          <p>Delete {confirm.what} for good? This cannot be undone.</p>
          <button type="button" className="btn" autoFocus onClick={() => setConfirm(null)}>Cancel</button>
          <button type="button" className="btn danger" onClick={() => { const held = confirm.held; setConfirm(null); setSelected(null); void files.emptyTrash(held); }}>Delete</button>
        </div>
      )}
      {files.trashItems.length === 0 ? (
        <EmptyState icon={GLYPH.trash} title="The Trash is empty" />
      ) : (
        <div className="files-table files-trash" role="grid" aria-label="In the Trash" aria-rowcount={rows.length + 1}>
          <div className="files-head" role="row"><span role="columnheader" className="files-col">Name</span><span role="columnheader" className="files-col" data-col="modified">Trashed</span><span role="columnheader" className="files-col" data-col="kind">Where it was</span><span role="columnheader" className="files-col">Size</span></div>
          <div ref={listRef} role="rowgroup" onKeyDown={onKey}>
            {rows.length === 0 && <p className="note-empty files-none">Nothing in the Trash matches “{files.query}”.</p>}
            {rows.map((t) => (
              <div key={t.held} role="row" data-held={t.held} tabIndex={selected === t.held || (!selected && t === rows[0]) ? 0 : -1} aria-selected={selected === t.held} aria-label={t.name} className="files-row"
                onClick={() => setSelected(t.held)} onDoubleClick={() => { if (t.from) putBack(t.held); }}
                onContextMenu={(ev) => { ev.preventDefault(); setSelected(t.held); setMenu({ item: t, x: ev.clientX, y: ev.clientY }); }}>
                <span role="gridcell" className="files-cell files-name"><FileIcon path={t.from || t.name} type={t.type} /><span className="files-label">{t.name}</span></span>
                <span role="gridcell" className="files-cell files-date">{t.trashed ? relativeTime(t.trashed, Date.now()) : '—'}</span>
                <span role="gridcell" className="files-cell files-kind">{where(t.from)}</span>
                <span role="gridcell" className="files-cell files-size">{t.type === 'folder' ? '—' : size(t.bytes)}</span>
              </div>
            ))}
          </div>
        </div>
      )}
      {menu && <PointMenu x={menu.x} y={menu.y} label={menu.item.name} entries={entries(menu.item)} onClose={() => setMenu(null)} />}
    </section>
  );
}
