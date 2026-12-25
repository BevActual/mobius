import { useEffect, useState } from 'react';
import { Button, Dialog } from '../../ui';
import { dHash, duplicateGroups, greyOf } from './photo-dupes';
import type { PhotosState } from './usePhotos';

type Listed = { path: string; name: string; taken?: string; rating?: number; flag?: 'pick' | 'reject'; edited: boolean };

/** A photo's small picture and its hash: read once while the window is open. */
const SEEN = new Map<string, { src: string; hash: string | null; w: number; h: number }>();
async function look(read: PhotosState['read'], path: string, modified: number): Promise<{ src: string; hash: string | null; w: number; h: number }> {
  const key = `${path}@${modified}`;
  const got = SEEN.get(key);
  if (got) return got;
  const file = await read(path, true)?.catch(() => null);
  const none = { src: '', hash: null, w: 0, h: 0 };
  if (!file || !('dataUrl' in file)) { SEEN.set(key, none); return none; }
  const img = await new Promise<HTMLImageElement | null>((ok) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ok(null); i.src = file.dataUrl; });
  if (!img) { SEEN.set(key, none); return none; }
  const c = document.createElement('canvas');
  c.width = 72; c.height = 64;
  const g = c.getContext('2d', { willReadFrequently: true });
  if (!g) return none;
  g.drawImage(img, 0, 0, 72, 64);
  const out = { src: file.dataUrl, hash: dHash(greyOf(g.getImageData(0, 0, 72, 64).data, 72, 64), 72, 64), w: img.naturalWidth, h: img.naturalHeight };
  SEEN.set(key, out);
  return out;
}

/**
 * Duplicates, as Apple Photos': photos in what is shown that look the same, a group to a row. Each can be opened, or
 * moved to Recently Deleted (where it waits 30 days); the rest stay. Nothing is moved without a click.
 */
export function DupesSheet({ photos, list, onOpen, onClose }: { photos: PhotosState; list: readonly (Listed & { modified: number })[]; onOpen: (path: string) => void; onClose: () => void }) {
  const [seen, setSeen] = useState<ReadonlyMap<string, { src: string; hash: string | null; w: number; h: number }>>(new Map());
  const [done, setDone] = useState(0);
  const [moved, setMoved] = useState<ReadonlySet<string>>(new Set());
  // Read again only when the photos themselves change, not each time the list is made anew.
  const key = list.map((p) => `${p.path}@${p.modified}`).join('|');
  useEffect(() => {
    let live = true;
    setDone(0);
    void (async () => {
      const map = new Map<string, { src: string; hash: string | null; w: number; h: number }>();
      for (const p of list) {
        if (!live) return;
        map.set(p.path, await look(photos.read, p.path, p.modified));
        setDone((n) => n + 1);
      }
      if (live) setSeen(map);
    })();
    return () => { live = false; };
  }, [key, photos.read]); // eslint-disable-line react-hooks/exhaustive-deps
  const reading = list.some((p) => !seen.has(p.path));
  const groups = reading ? [] : duplicateGroups(list.filter((p) => !moved.has(p.path)), (p) => seen.get(p.path)?.hash);
  const remove = async (path: string) => { if (await photos.deletePhoto(path)) setMoved((m) => new Set([...m, path])); };
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }} title="Duplicates" wide className="photo-dupes-sheet"
      description="Photos here that look the same: the same picture saved twice, or at another size. Move the ones you don't need to Recently Deleted."
      actions={<>
        <span className="photo-print-count" aria-live="polite">{reading ? `Looking at ${done} of ${list.length}…` : groups.length === 0 ? 'No duplicates' : `${groups.length} ${groups.length === 1 ? 'group' : 'groups'}`}</span>
        <Button kind="primary" onClick={onClose}>Done</Button>
      </>}>
      {!reading && groups.length === 0 && <p className="photo-dupes-none">No two photos here look the same.{moved.size > 0 ? ` ${moved.size} moved to Recently Deleted.` : ''}</p>}
      <ul className="photo-dupes" aria-label="Duplicate groups">
        {groups.map((g, gi) => (
          <li key={g[0]!.path} className="photo-dupes-group" aria-label={`Group ${gi + 1}, ${g.length} photos`}>
            {g.map((p) => {
              const s = seen.get(p.path);
              return (
                <figure key={p.path} className="photo-dupe">
                  <button type="button" className="photo-dupe-pic" aria-label={`Open ${p.name}`} onClick={() => onOpen(p.path)}>{s?.src ? <img src={s.src} alt="" /> : null}</button>
                  <figcaption>
                    <span className="photo-dupe-name" title={p.path}>{p.name}</span>
                    <span className="photo-dupe-meta">{[s?.w ? `${s.w} × ${s.h}` : '', p.path.split('/')[0], p.edited ? 'Edited' : '', p.rating ? '★'.repeat(p.rating) : '', p.flag === 'pick' ? 'Pick' : ''].filter(Boolean).join(' · ')}</span>
                    <button type="button" className="btn" aria-label={`Move ${p.name} to Recently Deleted`} onClick={() => void remove(p.path)}>Move to Recently Deleted</button>
                  </figcaption>
                </figure>
              );
            })}
          </li>
        ))}
      </ul>
    </Dialog>
  );
}
