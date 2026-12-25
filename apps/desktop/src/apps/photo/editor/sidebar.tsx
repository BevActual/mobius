// The list of albums at the left.
import { createPortal } from 'react-dom';
import { RowMark } from '../../../common/library/RowMark';
import { ContextMenu } from '../../../common/basics/ContextMenu';
import { FromMobius } from '../../../common/between/FromMobius';
import { SideNew } from '../../../common/library/SideNew';
import { type ReactNode, useState, type DragEvent, type FormEvent, useEffect } from 'react';
import type { SmartAlbum } from '../photo-view';
import { type PhotosState, ALL_PHOTOS, SMART_PREFIX, RECENTLY_DELETED } from '../usePhotos';
import { AppSidebar, SidebarSearch, SidebarSection } from '../../../ui';
import { Icon, DRAG_TYPE, typing, PLUS } from './parts';
import { useThumbs, RenameField, SmartAlbumDialog } from './grid';


/** An album's first photo beside its name, as it looks now; a plain square until it is read, or with none in it. */
export function AlbumCover({ src }: { src: string | undefined }) {
  return src ? <img className="photo-album-cover" src={src} alt="" draggable={false} /> : <span className="photo-album-cover" aria-hidden="true"><Icon d="M3.5 5h13v10h-13zM3.5 13l4-4 3.5 3.5 2-2 3.5 3.5" /></span>;
}

export function PhotoSidebar({ photos, pin, changed }: { photos: PhotosState; pin?: ReactNode; changed?: ReadonlySet<string> }) {
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState('');
  const [menu, setMenu] = useState<{ album: string; x: number; y: number } | null>(null);
  // Smart albums: the one being made or changed (null: a new one), and its row's menu.
  const [editing, setEditing] = useState<SmartAlbum | null | undefined>(undefined);
  const [smartMenu, setSmartMenu] = useState<{ name: string; x: number; y: number } | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const dropOn = (album: string) => ({
    onDragOver: (e: DragEvent) => { if (e.dataTransfer.types.includes(DRAG_TYPE)) { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; setOver(album); } },
    onDragLeave: () => setOver((o) => (o === album ? null : o)),
    onDrop: (e: DragEvent) => { const path = e.dataTransfer.getData(DRAG_TYPE); setOver(null); if (path) { e.preventDefault(); void photos.movePhoto(path, album); } },
  });
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const made = await photos.createAlbum(name.trim() || 'Album');
    if (made) { setNaming(false); setName(''); photos.showAlbum(made); }
  };
  // Ctrl+N starts a new album here, as New does in every app's list.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'n' && !typing(e.target)) { e.preventDefault(); setNaming(true); } };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  // The search narrows the albums by name, as the sidebar's search does in every app.
  const [query, setQuery] = useState('');
  const coverIn = (name: string) => photos.photosIn(name)[0];
  const covers = [ALL_PHOTOS, ...photos.smart.map((s) => SMART_PREFIX + s.name), ...photos.albums.map((a) => a.name)].flatMap((n) => coverIn(n) ?? []);
  const thumb = useThumbs(photos.read, covers);
  const cover = (name: string) => { const p = coverIn(name); return <AlbumCover src={p && thumb(p)} />; };
  const shownAlbums = query.trim() ? photos.albums.filter((a) => a.name.toLowerCase().includes(query.trim().toLowerCase())) : photos.albums;
  return (
    <AppSidebar label="Albums" className="photo-side">
      <SideNew item="album" onNew={() => setNaming(true)} />
      <SidebarSearch label="Search albums" placeholder="Search albums" value={query} onChange={setQuery} />
      {(photos.albums.length > 0 || photos.deleted.length > 0) && (
        <SidebarSection title="Library">
          {photos.albums.length > 0 && (
            <li>
              <button type="button" className="list-row photo-album-row" aria-current={photos.album === ALL_PHOTOS ? 'page' : undefined} onClick={() => photos.showAlbum(ALL_PHOTOS)}>
                {cover(ALL_PHOTOS)}<span className="list-name">All Photos</span>
                <span className="photo-album-count">{photos.albums.reduce((n, a) => n + a.photos.length, 0)}</span>
              </button>
            </li>
          )}
          <li>
            <button type="button" className="list-row photo-album-row" aria-current={photos.album === RECENTLY_DELETED ? 'page' : undefined} onClick={() => { void photos.refreshDeleted(); photos.showAlbum(RECENTLY_DELETED); }}>
              <span className="photo-album-cover" aria-hidden="true"><Icon d="M4.5 6h11M8 6V4h4v2M6 6l.8 10h6.4L14 6M8.7 9v4.5M11.3 9v4.5" /></span><span className="list-name">Recently Deleted</span>
              {photos.deleted.length > 0 && <span className="photo-album-count">{photos.deleted.length}</span>}
            </button>
          </li>
        </SidebarSection>
      )}
      {photos.albums.length > 0 && (
        <SidebarSection title="Smart albums" action={<button type="button" className="strip-btn" aria-label="New smart album" title="New smart album: photos from every album that match rules" onClick={() => setEditing(null)}><Icon d={PLUS} /></button>}>
          {photos.smart.length === 0 && <li className="side-empty">Photos that match rules, from every album.</li>}
          {photos.smart.map((s) => (
            <li key={s.name}>
              <button
                type="button" className="list-row photo-album-row" aria-current={photos.album === SMART_PREFIX + s.name ? 'page' : undefined} onClick={() => photos.showAlbum(SMART_PREFIX + s.name)}
                onContextMenu={(e) => { e.preventDefault(); setSmartMenu({ name: s.name, x: e.clientX, y: e.clientY }); }}
                onDoubleClick={() => setEditing(s)}
              >
                {cover(SMART_PREFIX + s.name)}<span className="list-name">{s.name}</span>
                <span className="photo-album-count">{photos.photosIn(SMART_PREFIX + s.name).length}</span>
              </button>
            </li>
          ))}
        </SidebarSection>
      )}
      {/* "Albums" heads the list only beside the Library and Smart albums; alone, the panel's own title says it. */}
      {(() => {
        const rows = (
          <>
        {naming && (
          <li>
            <form className="notes-name" onSubmit={(e) => void submit(e)}>
              <input autoFocus aria-label="Album name" placeholder="Album name" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') setNaming(false); }} />
              <button type="submit" className="btn primary">Create</button>
            </form>
          </li>
        )}
        {query.trim() && shownAlbums.length === 0 && <li className="side-empty">No albums match.</li>}
        {shownAlbums.map((a) => (
          <li key={a.name} {...dropOn(a.name)} data-drop={over === a.name || undefined}>
            {renaming === a.name ? (
              <div className="list-row photo-album-row" data-renaming>
                <RenameField label="Album name" value={a.name} onDone={(n) => { setRenaming(null); if (n) void photos.renameAlbum(a.name, n); }} />
              </div>
            ) : <button
              type="button" className="list-row photo-album-row" aria-current={a.name === photos.album ? 'page' : undefined} onClick={() => photos.showAlbum(a.name)}
              onContextMenu={(e) => { e.preventDefault(); setMenu({ album: a.name, x: e.clientX, y: e.clientY }); }}
              onKeyDown={(e) => { if (e.key === 'F2') { e.preventDefault(); setRenaming(a.name); } }}
            >
              {cover(a.name)}<span className="list-name">{a.name}</span>
              {a.photos.some((p) => changed?.has(p.path))
                ? <RowMark changed changedTitle="Edited by Mobius in its last turn" />
                : <span className="photo-album-count">{a.photos.length}</span>}
            </button>}
          </li>
        ))}
          </>
        );
        return photos.albums.length > 0 || photos.deleted.length > 0
          ? <SidebarSection title="Albums" {...(pin ? { action: pin } : {})}>{rows}</SidebarSection>
          : <ul role="list" className="ui-side-list" aria-label="Albums">{rows}</ul>;
      })()}
      {menu && createPortal(
        <ContextMenu x={menu.x} y={menu.y} label={menu.album} onClose={() => setMenu(null)} items={[
          { action: 'rename', label: 'Rename album', keys: 'F2', run: () => setRenaming(menu.album) },
          { action: 'delete', label: 'Delete album', danger: true, separated: true, run: () => void photos.deleteAlbum(menu.album) },
        ]} />,
        document.body,
      )}
      {smartMenu && createPortal(
        <ContextMenu x={smartMenu.x} y={smartMenu.y} label={smartMenu.name} onClose={() => setSmartMenu(null)} items={[
          { label: 'Edit smart album', run: () => setEditing(photos.smart.find((s) => s.name === smartMenu.name) ?? null) },
          {
            action: 'delete', label: 'Delete smart album', danger: true, separated: true,
            run: () => { const name = smartMenu.name; void photos.saveSmart(photos.smart.filter((s) => s.name !== name)).then((ok) => { if (ok && photos.album === SMART_PREFIX + name) photos.showAlbum(ALL_PHOTOS); }); },
          },
        ]} />,
        document.body,
      )}
      {editing !== undefined && <SmartAlbumDialog photos={photos} album={editing} onClose={() => setEditing(undefined)} />}
      <FromMobius items={photos.albums.flatMap((a) => a.photos.filter((p) => changed?.has(p.path)).map((p) => ({ key: p.path, name: p.name, where: a.name, current: photos.open?.path === p.path, onOpen: () => void photos.openPhoto(p.path) })))} />
    </AppSidebar>
  );
}
