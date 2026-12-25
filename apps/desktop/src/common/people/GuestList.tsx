import { useEffect, useState } from 'react';
import { ContextMenu } from '../basics/ContextMenu';
import { makeGuest, type Guest } from './guest-pages';

/** Whether a page answers what is searched for: by its title, its folder, or the words in it (`found`). */
const answers = (words: string, title: string, folder: string, inside: boolean) => {
  const q = words.trim().toLowerCase();
  return !q || inside || title.toLowerCase().includes(q) || folder.toLowerCase().includes(q);
};

/**
 * Another app's things as one section of a list that is not made of folders (Forms in Database's Tables, notebooks in Code's Explorer). A thing's
 * folder is said beside its name once there is more than one. `naming` asks for a new folder's name in the section.
 */
export function GuestList({ guest, title, query, naming, onNamed, onFolder }: { guest: Guest; title: string; query: string; naming: boolean; onNamed: () => void; /** Asks for a new folder here, when the list has no New menu to ask from. */ onFolder?: () => void }) {
  const { state, words } = guest;
  const [found, setFound] = useState<ReadonlySet<string>>(new Set());
  const [menu, setMenu] = useState<{ x: number; y: number; path: string; title: string } | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [name, setName] = useState('');
  useEffect(() => {
    if (!query.trim()) { setFound(new Set()); return undefined; }
    let live = true;
    const t = window.setTimeout(() => void state.search(query).then((hits) => { if (live) setFound(new Set(hits.map((h) => h.path))); }), 150);
    return () => { live = false; window.clearTimeout(t); };
  }, [query, state.search, state.notebooks]);
  const folders = state.notebooks.filter((nb) => nb.pages.length > 0);
  const pages = folders.flatMap((nb) => nb.pages.map((pg) => ({ ...pg, folder: nb.name }))).sort((a, b) => b.modified - a.modified)
    .filter((pg) => answers(query, pg.title, pg.folder, found.has(pg.path)));
  const open = guest.showing ? state.page?.path ?? null : null;
  const folder = open?.split('/')[0];
  if (query.trim() && pages.length === 0) return null;
  return (
    <>
      <div className="side-head">
        <span className="side-title">{title}</span>
        <span className="side-actions">
          {onFolder && (
            <button type="button" className="strip-btn" aria-label={`New folder for ${words.items}`} title={`New folder for ${words.items}`} onClick={onFolder}>
              <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M2.5 5.5A1.5 1.5 0 0 1 4 4h3.6l1.6 1.8H16a1.5 1.5 0 0 1 1.5 1.5v7.2A1.5 1.5 0 0 1 16 16H4a1.5 1.5 0 0 1-1.5-1.5zM10 8.5v5M7.5 11h5" /></svg>
            </button>
          )}
          <button type="button" className="strip-btn" aria-label={`New ${words.item}`} title={`New ${words.item}`} onClick={() => void makeGuest(guest, folder)}>
            <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 4.5v11M4.5 10h11" /></svg>
          </button>
        </span>
      </div>
      {naming && (
        <form className="notes-name" onSubmit={(e) => { e.preventDefault(); if (name.trim()) { onNamed(); setName(''); void makeGuest(guest, name.trim()); } }}>
          <input autoFocus aria-label={`Folder for ${words.items}`} placeholder="Folder name" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') { setName(''); onNamed(); } }} />
          <button type="submit" className="btn primary">Create</button>
        </form>
      )}
      <ul className="db-list" aria-label={title}>
        {pages.length === 0 && <li className="db-none">No {words.items} yet</li>}
        {pages.map((pg) => (
          <li key={pg.path} className="db-item db-line">
            <button type="button" className="note-row db-row" aria-current={open === pg.path ? 'page' : undefined} data-changed={guest.changed?.has(pg.path) || undefined} title={`In ${pg.folder}`}
              onClick={() => { guest.enter(); void state.open(pg.path, pg.title); }}
              onContextMenu={(e) => { e.preventDefault(); setMenu({ x: e.clientX, y: e.clientY, path: pg.path, title: pg.title }); }}>
              {guest.icon}
              <span className="db-name">{pg.title}</span>
              {folders.length > 1 && confirming !== pg.path && <span className="db-count">{pg.folder}</span>}
            </button>
            {confirming === pg.path && <button type="button" autoFocus className="note-delete confirm" aria-label={`Confirm delete ${pg.title}`} onClick={() => { setConfirming(null); void state.remove(pg.path); }} onBlur={() => setConfirming(null)}>Delete</button>}
          </li>
        ))}
      </ul>
      {menu && <ContextMenu x={menu.x} y={menu.y} label={menu.title} onClose={() => setMenu(null)} items={[
        { action: 'open', run: () => { guest.enter(); void state.open(menu.path, menu.title); } },
        { action: 'delete', label: `Delete ${words.item}…`, danger: true, run: () => setConfirming(menu.path) },
      ]} />}
    </>
  );
}
