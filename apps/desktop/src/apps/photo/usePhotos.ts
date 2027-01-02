import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { isNotesFailure, type CameraInfo, type PhotoAlbum, type PhotoInfo } from '@mobius/shared';
import { freshLookName, lookText, parseEdits, parseLook, pasteEdits, readKeywords, namesIn, withMarks, writeEdits, type Adjustment, type CopiedEdits, type Look, type Marks, type PhotoEdits } from './photo-edit';
import { usePhotoMake } from '../../common/media/photo-make';
import { mergeFile } from '../../common/pages/text-merge';
import { inSmartAlbum, parseSmartAlbums, writeSmartAlbums, type SmartAlbum, emptyHistory, newestFirst, photoName, recorded, redone, sortPhotos, undone, type History, type PhotoSort } from './photo-view';
import { Went, nameAfter, onMoved } from '../../common/library/moved';

const LAST_KEY = 'mobius.photos.last';
const SAVE_DELAY_MS = 400;
/** The album shown when Recently Deleted is open: no real album's name starts with a dot. */
export const RECENTLY_DELETED = '.deleted';
/** The album shown when All Photos is open: every album's photos, newest first. */
export const ALL_PHOTOS = '.all';
/** A smart album is shown as `.smart:<name>`: photos from every album that match its rules. */
export const SMART_PREFIX = '.smart:';
/** Whether the album shown spans the whole library (All Photos or a smart album), so a photo opened there stays in it. */
export const spansLibrary = (album: string | null): boolean => album === ALL_PHOTOS || !!album?.startsWith(SMART_PREFIX);
/** The album shown, in words: All Photos, Recently Deleted, a smart album's name, or the album's own. */
export const albumTitle = (album: string | null): string => (album === ALL_PHOTOS ? 'All Photos' : album === RECENTLY_DELETED ? 'Recently Deleted' : album?.startsWith(SMART_PREFIX) ? album.slice(SMART_PREFIX.length) : album ?? '');
const SORT_KEY = 'mobius.photos.sort';
export type DeletedPhoto = PhotoInfo & { album: string };
export interface OpenPhoto { path: string; dataUrl: string; base: number | null }

/** The Photo app's state: albums, the open photo, its edits as changed here (saved shortly after), and what it looks like. */
export function usePhotos(active = true) {
  const api = window.mobius.photos;
  const [albums, setAlbums] = useState<PhotoAlbum[]>([]);
  const [open, setOpen] = useState<OpenPhoto | null>(null);
  // What the open photo's camera wrote in it.
  const [info, setInfo] = useState<CameraInfo>({});
  // How albums are ordered: by name or by date taken; kept for next time.
  const [sort, setSortState] = useState<PhotoSort>(() => { try { return window.localStorage.getItem(SORT_KEY) === 'taken' ? 'taken' : 'name'; } catch { return 'name'; } });
  const setSort = useCallback((s: PhotoSort) => { setSortState(s); try { window.localStorage.setItem(SORT_KEY, s); } catch { /* Not kept. */ } }, []);
  const [edits, setEdits] = useState<PhotoEdits>({ version: 1, adjustments: [] });
  const [saved, setSaved] = useState(true);
  const [message, say] = useState('');
  // The computer's own reasons come in small letters ("that photo is too big"); here they stand as a line of their own.
  const setMessage = useCallback((words: string) => say(words.charAt(0).toUpperCase() + words.slice(1)), []);
  const [selected, setSelected] = useState<string | null>(null);
  /** The photo in words (size, average colours), for the agent: it reads the edits but cannot see the picture. */
  const [described, setDescribed] = useState('');
  /** The album shown, and whether its photos are shown as a grid rather than one photo. */
  const [album, setAlbum] = useState<string | null>(null);
  const [browsing, setBrowsing] = useState(false);
  /** Undo for each photo's edits, kept while the app is open. */
  const histories = useRef(new Map<string, History<PhotoEdits>>());
  const [, setStamp] = useState(0);
  // Edits copied from a photo, to paste on others (kept while Mobius is open, as Lightroom keeps them for the session).
  const [copied, setCopied] = useState<CopiedEdits | null>(null);
  const live = useRef({ open, edits, saved, albums });
  live.current = { open, edits, saved, albums };
  /** The open photo's edits as their file has them: what a change made elsewhere and the one here are both measured from. */
  const inFile = useRef('');
  /** Where the open photo went while a save of its edits was on its way. */
  const went = useRef(new Went());
  const timer = useRef<number | undefined>(undefined);

  const refresh = useCallback(async () => {
    const list = await api?.albums();
    const ok = list && !isNotesFailure(list) ? list : [];
    setAlbums(ok);
    return ok;
  }, [api]);

  const load = useCallback(async (path: string, keepSelection = false) => {
    if (!api) return false;
    const got = await api.read(path);
    if (isNotesFailure(got)) { setMessage(got.message); return false; }
    went.current.opened(path);
    setOpen({ path, dataUrl: got.dataUrl, base: got.editsModified });
    setInfo(got.info ?? {});
    // Opened from All Photos, it stays there, so the arrows and the way back go through the whole library.
    setAlbum((cur) => (spansLibrary(cur) ? cur : path.split('/')[0] ?? null));
    const parsed = parseEdits(got.edits);
    inFile.current = writeEdits(parsed);
    setEdits(parsed);
    setSaved(true);
    setMessage('');
    if (!keepSelection) setSelected(parsed.adjustments[parsed.adjustments.length - 1]?.id ?? null);
    try { window.localStorage.setItem(LAST_KEY, path); } catch { /* Not kept. */ }
    return true;
  }, [api]);

  const save = useCallback(async () => {
    window.clearTimeout(timer.current);
    const { open: o } = live.current;
    let { edits: e } = live.current;
    if (!api || !o) return true;
    let done = await api.saveEdits(o.path, writeEdits(e), o.base);
    // Renamed while they were written: it is the same photo at its new place.
    const at = () => went.current.now(o.path);
    // Changed elsewhere (another computer, Mobius) since they were read: both are kept.
    for (let tries = 0; tries < 3 && isNotesFailure(done) && done.conflict; tries++) {
      const there = await api.read(at());
      if (live.current.open?.path !== at()) return true;
      if (isNotesFailure(there)) break;
      const theirs = writeEdits(parseEdits(there.edits));
      const both = mergeFile(inFile.current, writeEdits(live.current.edits), theirs);
      if (both === null) break;
      e = parseEdits(both);
      inFile.current = theirs;
      const merged = e;
      flushSync(() => { setEdits(merged); setOpen((cur) => (cur && cur.path === at() ? { ...cur, base: there.editsModified } : cur)); });
      done = await api.saveEdits(at(), writeEdits(e), there.editsModified);
    }
    if (isNotesFailure(done)) {
      setMessage(done.conflict ? 'These edits changed elsewhere. Open the photo again to see them.' : done.message);
      return false;
    }
    const kept = done.editsModified;
    inFile.current = writeEdits(e);
    setOpen((cur) => (cur && cur.path === at() ? { ...cur, base: kept } : cur));
    if (live.current.edits === e) setSaved(true);
    // Stars or a flag set on the open photo show on its tile once they are kept.
    const listed = live.current.albums.flatMap((a) => a.photos).find((p) => p.path === at());
    if (listed && ((listed.rating ?? 0) !== (e.rating ?? 0) || listed.flag !== e.flag || (listed.keywords ?? []).join('\n') !== (e.keywords ?? []).join('\n'))) void refresh();
    return true;
  }, [api]);

  const schedule = useCallback((next: PhotoEdits) => {
    setEdits(next);
    setSaved(false);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => void save(), SAVE_DELAY_MS);
  }, [save]);

  /** A change made here; `tag` joins changes close together into one undo (a slider dragged, a name typed). */
  const change = useCallback((next: PhotoEdits, tag = '') => {
    const o = live.current.open;
    if (writeEdits(next) === writeEdits(live.current.edits)) return;
    if (o) histories.current.set(o.path, recorded(histories.current.get(o.path) ?? emptyHistory(), live.current.edits, tag, Date.now()));
    schedule(next);
    setStamp((n) => n + 1);
  }, [schedule]);
  const step = useCallback((back: boolean) => {
    const o = live.current.open;
    if (!o) return false;
    const h = histories.current.get(o.path) ?? emptyHistory<PhotoEdits>();
    const got = back ? undone(h, live.current.edits) : redone(h, live.current.edits);
    if (!got) return false;
    histories.current.set(o.path, got.history);
    schedule(got.value);
    setStamp((n) => n + 1);
    return true;
  }, [schedule]);
  const here = open ? histories.current.get(open.path) : undefined;

  // Making pictures: its page stands in place of the album or photo until it is left, or something else is opened.
  const maker = usePhotoMake(refresh);
  const leaveMaking = maker.setOpen;
  /** The way of editing the next photo opened starts in (Change a part opens Fill). */
  const [firstTab, setFirstTab] = useState<'fill' | null>(null);

  const openPhoto = useCallback(async (path: string) => {
    leaveMaking(false);
    setBrowsing(false);
    if (live.current.open?.path === path) return;
    if (!live.current.saved) await save();
    await load(path);
  }, [load, save, leaveMaking]);

  /** No photo open, the albums showing, also when this is before the first look, which then opens none by itself. */
  const startClear = useRef(false);
  const clear = useCallback(async () => {
    startClear.current = true;
    leaveMaking(false);
    if (!live.current.saved) await save();
    live.current = { ...live.current, open: null };
    setOpen(null);
    setAlbum(ALL_PHOTOS);
    setBrowsing(true);
    return false;
  }, [save, leaveMaking]);

  useEffect(() => {
    // Nothing is read until the app is first opened (Abilities: apps load when they are used).
    if (!active) return undefined;
    void refresh().then((list) => {
      if (live.current.open || startClear.current) return;
      let last: string | null = null;
      try { last = window.localStorage.getItem(LAST_KEY); } catch { /* None. */ }
      const all = list.flatMap((a) => a.photos.map((p) => p.path));
      const first = last && all.includes(last) ? last : all[0];
      if (first) void load(first);
    });
    return api?.onChanged((c) => {
      void refresh();
      const now = live.current;
      if (now.open && (c.path === null || c.path === now.open.path) && c.by !== 'person' && now.saved) void load(now.open.path, true);
    });
  }, [active, api]); // eslint-disable-line react-hooks/exhaustive-deps

  const createAlbum = useCallback(async (name: string) => {
    const made = await api?.createAlbum(name);
    if (!made || isNotesFailure(made)) { if (made) setMessage(made.message); return null; }
    setMessage('');
    await refresh();
    return made.name;
  }, [api, refresh]);

  const addFiles = useCallback(async (album: string, files: readonly File[], /** What was done to it already, for a photo that comes with that. */ edits?: string) => {
    if (!api) return;
    let last: string | null = null;
    for (const f of files) {
      const data = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result).replace(/^data:[^,]*,/, ''));
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(f);
      }).catch(() => null);
      if (data === null) continue;
      const added = await api.add(album, f.name, data);
      if (isNotesFailure(added)) setMessage(added.message); else last = added.path;
    }
    if (last && edits) await api.saveEdits(last, edits, null);
    await refresh();
    if (last) await openPhoto(last);
  }, [api, refresh, openPhoto]);

  /** Saves a new picture beside the open photo, or beside `path` when it is exported from the album's grid; `quiet`
   *  leaves the album as listed (a run of exports refreshes it once at the end). */
  const exportPicture = useCallback(async (base64: string, path?: string, ext?: 'jpg' | 'png' | 'webp', quiet = false) => {
    const from = path ?? live.current.open?.path;
    if (!api || !from) return null;
    const done = await api.export(from, base64, ext);
    if (isNotesFailure(done)) { setMessage(done.message); return null; }
    if (!quiet) await refresh();
    return done.path;
  }, [api, refresh]);

  /** The folder on this computer exports can go to: the person's last pick, or null. */
  const [exportFolder, setExportFolder] = useState<string | null>(null);
  useEffect(() => {
    if (active) void api?.exportFolder?.().then((got) => { if (!isNotesFailure(got)) setExportFolder(got.folder); }).catch(() => {});
  }, [active, api]);
  /** Asks for that folder; false when none was chosen. Null where this computer's folders can't be reached. */
  const chooseExportFolder = useMemo(() => (api?.chooseExportFolder ? async () => {
    const got = await api.chooseExportFolder!();
    if (isNotesFailure(got)) { setMessage(got.message); return false; }
    if (got.folder) setExportFolder(got.folder);
    return got.folder !== null;
  } : null), [api]);
  /** Saves a picture made from photo `path` in that folder (`folder`), or for a new email (`send`): its name, or null with
   *  the reason shown. */
  const exportOut = useCallback(async (to: 'folder' | 'send', path: string, data: string, ext: 'jpg' | 'png' | 'webp') => {
    const got = await (to === 'folder' ? api?.exportToFolder : api?.exportToSend)?.(path, data, ext);
    if (!got || isNotesFailure(got)) { setMessage(got?.message ?? 'This needs the Mobius app.'); return null; }
    return got.file;
  }, [api]);

  /** Generative fill: the image model's picture as base64, or null with the reason shown as the message. */
  const fill = useCallback(async (picture: string, mask: string, marked: string, prompt: string) => {
    if (!api?.fill) { setMessage('Fill needs the Mobius app.'); return null; }
    const made = await api.fill(picture, mask, marked, prompt).catch((e: Error) => ({ ok: false as const, message: e.message }));
    if (!made.ok) { setMessage(made.message); return null; }
    return made.data;
  }, [api]);
  /** Keeps a picture made for the open photo (base64) in its album's hidden layers folder; answers with how the edits
   *  place it (`.layers/<name>`, numbered when taken). */
  const addLayer = useCallback(async (name: string, data: string) => {
    const from = live.current.open?.path;
    if (!api?.addLayer || !from) return null;
    const added = await api.addLayer(from.split('/')[0]!, name, data);
    if (isNotesFailure(added)) { setMessage(added.message); return null; }
    return added.file;
  }, [api]);
  /** The faces in an RGB picture (base64, at most 640 each way), found on this computer; null when they could not be. */
  const findFaces = useCallback(async (rgb: string, width: number, height: number) => {
    if (!api?.faces) { setMessage('Finding faces needs the Mobius app.'); return null; }
    const got = await api.faces(rgb, width, height).catch((e: Error) => ({ ok: false as const, message: e.message }));
    if (!got.ok) { setMessage(got.message); return null; }
    return got.faces;
  }, [api]);
  /** Where the subject of an RGB picture (base64, at most 640 each way) is, found on this computer: base64 bytes, one a
   *  pixel; null when it could not be found. `quiet`: looked for without being asked, so nothing is said when it can't. */
  const findSubject = useCallback(async (rgb: string, width: number, height: number, quiet = false) => {
    if (!api?.subject) { if (!quiet) setMessage('Select subject needs the Mobius app.'); return null; }
    const got = await api.subject(rgb, width, height).catch((e: Error) => ({ ok: false as const, message: e.message }));
    if (!got.ok) { if (!quiet) setMessage(got.message); return null; }
    return got.mask;
  }, [api]);
  // The person's own filters: looks saved from an adjustment, kept in Photos' hidden presets folder.
  const [looks, setLooks] = useState<Look[]>([]);
  const loadLooks = useCallback(async () => {
    const got = await api?.presets?.().catch(() => null);
    if (!got || !got.ok) return;
    setLooks(got.presets.map((p) => parseLook(p.file, p.look)).filter((l): l is Look => l !== null));
  }, [api]);
  useEffect(() => { void loadLooks(); }, [loadLooks]);
  /** Keeps an adjustment's look as a filter; answers with its name, or null when it was not kept. */
  const saveLook = useCallback(async (a: Adjustment) => {
    if (!api?.savePreset) { setMessage('Saving a filter needs the Mobius app.'); return null; }
    const name = freshLookName(a.name, looks);
    const saved = await api.savePreset(lookText(a, name)).catch((e: Error) => ({ ok: false as const, message: e.message }));
    if (isNotesFailure(saved)) { setMessage(saved.message); return null; }
    await loadLooks();
    return name;
  }, [api, looks, loadLooks]);
  const removeLook = useCallback(async (file: string) => {
    const gone = await api?.removePreset?.(file).catch((e: Error) => ({ ok: false as const, message: e.message }));
    if (gone && isNotesFailure(gone)) setMessage(gone.message);
    await loadLooks();
  }, [api, loadLooks]);
  /** Deletes a layer that was not kept (`album/.layers/<name>`). */
  const deleteLayer = useCallback(async (path: string) => { await api?.deleteLayer?.(path).catch(() => null); }, [api]);

  const showAlbum = useCallback((name: string) => { leaveMaking(false); setMessage(''); setAlbum(name); setBrowsing(true); }, [leaveMaking]);

  // Smart albums: rules kept in one hidden file, matched against the library here.
  const [smart, setSmart] = useState<SmartAlbum[]>([]);
  useEffect(() => {
    if (!active) return;
    void api?.smartAlbums?.().then((got) => { if (got && !isNotesFailure(got)) setSmart(parseSmartAlbums(got.text)); }).catch(() => {});
  }, [active, api]);
  /** Keeps the smart albums as given; answers whether they were kept. */
  const saveSmart = useCallback(async (list: SmartAlbum[]) => {
    if (!api?.saveSmartAlbums) { setMessage('Smart albums need the Mobius app.'); return false; }
    const done = await api.saveSmartAlbums(writeSmartAlbums(list)).catch((e: Error) => ({ ok: false as const, message: e.message }));
    if (isNotesFailure(done)) { setMessage(done.message); return false; }
    setSmart(list);
    return true;
  }, [api]);

  // Managing the library: renaming, moving and deleting photos and albums. Deleted photos wait in Recently Deleted.
  const [deleted, setDeleted] = useState<DeletedPhoto[]>([]);
  const refreshDeleted = useCallback(async () => {
    const list = await api?.deleted?.().catch(() => null);
    setDeleted(list && !isNotesFailure(list) ? list : []);
  }, [api]);
  useEffect(() => { if (active) void refreshDeleted(); }, [active, refreshDeleted]);
  const failed = (r: unknown): r is { message: string } => { if (r && isNotesFailure(r as never)) { setMessage((r as { message: string }).message); return true; } return false; };
  /** A photo now at `to` instead of `from`: the open photo follows it, keeping its undo. */
  const relocated = useCallback(async (from: string, to: string) => {
    const h = histories.current.get(from);
    if (h) { histories.current.set(to, h); histories.current.delete(from); }
    if (live.current.open?.path === from) await load(to, true);
  }, [load]);
  // Renamed or moved by Mobius, in Files or in another window: the open photo follows. A file moved on its own leaves its
  // edits behind, so the ones here, saved or not, are kept with it at its new place.
  useEffect(() => onMoved((moves) => {
    if (!api || !moves.some((m) => m.from.startsWith('photos/'))) return;
    const after = (path: string) => nameAfter('photos', path, moves) ?? path;
    try { const last = window.localStorage.getItem(LAST_KEY); if (last && after(last) !== last) window.localStorage.setItem(LAST_KEY, after(last)); } catch { /* Not kept. */ }
    for (const [path, h] of [...histories.current]) if (after(path) !== path) { histories.current.delete(path); histories.current.set(after(path), h); }
    const o = live.current.open, now = o && after(o.path);
    void refresh();
    if (!o || !now || now === o.path) return;
    window.clearTimeout(timer.current);
    went.current.went(o.path, now);
    live.current = { ...live.current, open: { ...o, path: now } };
    setOpen((cur) => (cur && cur.path === o.path ? { ...cur, path: now } : cur));
    setAlbum((cur) => (cur !== null && cur === o.path.split('/')[0] ? now.split('/')[0]! : cur));
    void api.read(now).then((got) => {
      if (isNotesFailure(got) || live.current.open?.path !== now) return;
      const theirs = writeEdits(parseEdits(got.edits));
      inFile.current = theirs;
      live.current = { ...live.current, open: { ...live.current.open, base: got.editsModified } };
      setOpen((cur) => (cur && cur.path === now ? { ...cur, base: got.editsModified } : cur));
      if (theirs !== writeEdits(live.current.edits)) schedule(live.current.edits);
    }).catch(() => undefined);
  }), [api, refresh, schedule]);
  const settleOpen = useCallback(async (path: string) => {
    if (live.current.open?.path === path && !live.current.saved) await save();
  }, [save]);
  const renamePhoto = useCallback(async (path: string, name: string) => {
    if (!api?.rename) return null;
    await settleOpen(path);
    const r = await api.rename(path, name);
    if (failed(r)) return null;
    await relocated(path, r.path);
    await refresh();
    return r.path;
  }, [api, refresh, relocated, settleOpen]); // eslint-disable-line react-hooks/exhaustive-deps
  const movePhoto = useCallback(async (path: string, to: string) => {
    if (!api?.move) return null;
    await settleOpen(path);
    const r = await api.move(path, to);
    if (failed(r)) return null;
    await relocated(path, r.path);
    await refresh();
    setMessage(`Moved to ${to}.`);
    return r.path;
  }, [api, refresh, relocated, settleOpen]); // eslint-disable-line react-hooks/exhaustive-deps
  /** Makes a copy of photo `path` (Lightroom's virtual copy: the same picture, edits of its own) and opens it. */
  const duplicatePhoto = useCallback(async (path: string) => {
    if (!api?.duplicate) { setMessage('Making a copy needs the Mobius app.'); return null; }
    await settleOpen(path);
    const r = await api.duplicate(path);
    if (failed(r)) return null;
    await refresh();
    await openPhoto(r.path);
    setMessage(`Made ${photoName(r.path)}: change it without changing the photo.`);
    return r.path;
  }, [api, refresh, openPhoto, settleOpen]); // eslint-disable-line react-hooks/exhaustive-deps
  const deletePhoto = useCallback(async (path: string) => {
    if (!api?.delete) return false;
    await settleOpen(path);
    const r = await api.delete(path);
    if (failed(r)) return false;
    histories.current.delete(path);
    if (live.current.open?.path === path) { setOpen(null); setBrowsing(true); }
    await Promise.all([refresh(), refreshDeleted()]);
    return true;
  }, [api, refresh, refreshDeleted, settleOpen]); // eslint-disable-line react-hooks/exhaustive-deps
  const recoverPhoto = useCallback(async (path: string) => {
    if (!api?.recover) return null;
    const r = await api.recover(path);
    if (failed(r)) return null;
    await Promise.all([refresh(), refreshDeleted()]);
    setMessage(`Put back in ${r.path.split('/')[0]}.`);
    return r.path;
  }, [api, refresh, refreshDeleted]); // eslint-disable-line react-hooks/exhaustive-deps
  const emptyDeleted = useCallback(async () => {
    if (!api?.emptyDeleted) return;
    const r = await api.emptyDeleted();
    if (failed(r)) return;
    await refreshDeleted();
  }, [api, refreshDeleted]); // eslint-disable-line react-hooks/exhaustive-deps
  const renameAlbum = useCallback(async (from: string, name: string) => {
    if (!api?.renameAlbum) return null;
    const o = live.current.open;
    if (o && o.path.startsWith(`${from}/`) && !live.current.saved) await save();
    const r = await api.renameAlbum(from, name);
    if (failed(r)) return null;
    for (const [k, h] of [...histories.current]) if (k.startsWith(`${from}/`)) { histories.current.set(`${r.name}/${k.slice(from.length + 1)}`, h); histories.current.delete(k); }
    if (o && o.path.startsWith(`${from}/`)) await load(`${r.name}/${o.path.slice(from.length + 1)}`, true);
    setAlbum((cur) => (cur === from ? r.name : cur));
    await refresh();
    return r.name;
  }, [api, load, refresh, save]); // eslint-disable-line react-hooks/exhaustive-deps
  const deleteAlbum = useCallback(async (name: string) => {
    if (!api?.deleteAlbum) return false;
    const o = live.current.open;
    if (o && o.path.startsWith(`${name}/`) && !live.current.saved) await save();
    const r = await api.deleteAlbum(name);
    if (failed(r)) return false;
    if (o && o.path.startsWith(`${name}/`)) setOpen(null);
    const list = await refresh();
    await refreshDeleted();
    setAlbum((cur) => (cur === name ? (list[0]?.name ?? null) : cur));
    setBrowsing(true);
    if (r.deleted > 0) setMessage(`${r.deleted === 1 ? '1 photo' : `${r.deleted} photos`} moved to Recently Deleted.`);
    return true;
  }, [api, refresh, refreshDeleted, save]); // eslint-disable-line react-hooks/exhaustive-deps
  const readDeleted = (path: string) => api?.readDeleted?.(path);
  /** Sets photo `path`'s stars, flag (Lightroom's 0 to 5, P, X and U) or keywords: on the open photo as one undoable
   *  change, on any other straight into its edits file. The grid shows it at once. */
  // Each photo's mark being written, so the next waits for it.
  const marking = useRef(new Map<string, Promise<void>>());
  const mark = useCallback(async (path: string, marks: Marks) => {
    setAlbums((list) => list.map((a) => ({ ...a, photos: a.photos.map((p) => {
      if (p.path !== path) return p;
      const next = { ...p };
      if (marks.rating !== undefined) { if (marks.rating > 0) next.rating = marks.rating; else delete next.rating; }
      if (marks.flag !== undefined) { if (marks.flag) next.flag = marks.flag; else delete next.flag; }
      if (marks.label !== undefined) { if (marks.label) next.label = marks.label; else delete next.label; }
      if (marks.keywords !== undefined) { const k = readKeywords(marks.keywords); if (k.length) next.keywords = k; else delete next.keywords; }
      if (marks.people !== undefined) { const n = namesIn(marks.people ?? []); if (n.length) next.people = n; else delete next.people; }
      return next;
    }) })));
    if (live.current.open?.path === path) { change(withMarks(live.current.edits, marks)); return; }
    if (!api) return;
    // One photo's marks are written one after another: P then 3 pressed quickly both land, neither reads the file before the other is kept.
    const write = async () => {
      const got = await api.read(path);
      if (isNotesFailure(got)) { setMessage(got.message); return; }
      const done = await api.saveEdits(path, writeEdits(withMarks(parseEdits(got.edits), marks)), got.editsModified);
      if (isNotesFailure(done)) setMessage(done.message);
    };
    const queue = marking.current;
    const run = (queue.get(path) ?? Promise.resolve()).then(write, write);
    queue.set(path, run);
    await run.catch(() => {});
    if (queue.get(path) === run) queue.delete(path);
    await refresh();
  }, [api, change, refresh]);

  /** Pastes the copied edits on photo `path`: the open one as one undoable change, any other straight into its file. */
  const paste = useCallback(async (path: string, c: CopiedEdits) => {
    if (live.current.open?.path === path) { change(pasteEdits(live.current.edits, c), `paste:${Date.now()}`); return true; }
    if (!api) return false;
    const got = await api.read(path);
    if (isNotesFailure(got)) { setMessage(got.message); return false; }
    const done = await api.saveEdits(path, writeEdits(pasteEdits(parseEdits(got.edits), c)), got.editsModified);
    if (isNotesFailure(done)) { setMessage(done.message); return false; }
    await refresh();
    return true;
  }, [api, change, refresh]);

  /** The photos an album shows, in the order chosen (All Photos: the whole library, newest first). */
  const photosIn = useCallback((name: string | null): PhotoInfo[] => {
    if (name === ALL_PHOTOS) return newestFirst(albums.flatMap((a) => a.photos));
    if (name?.startsWith(SMART_PREFIX)) {
      const s = smart.find((x) => x.name === name.slice(SMART_PREFIX.length));
      const now = Date.now();
      return s ? newestFirst(albums.flatMap((a) => a.photos).filter((p) => inSmartAlbum(p, s, now))) : [];
    }
    return sortPhotos(albums.find((a) => a.name === name)?.photos ?? [], sort);
  }, [albums, sort, smart]);
  return { maker, firstTab, setFirstTab, smart, saveSmart, info, sort, setSort, photosIn, copied, setCopied, paste, available: api !== undefined, albums, album: album ?? albums[0]?.name ?? null, browsing, showAlbum, setBrowsing, clear, undo: () => step(true), redo: () => step(false), canUndo: (here?.past.length ?? 0) > 0, canRedo: (here?.future.length ?? 0) > 0, read: (path: string, small = false) => api?.read(path, small), open, edits, change, saved, message, setMessage, selected, setSelected, described, setDescribed, openPhoto, reload: () => (live.current.open ? load(live.current.open.path, true) : Promise.resolve(false)), createAlbum, addFiles, exportPicture, exportFolder, chooseExportFolder, exportOut, fill, addLayer, deleteLayer, findFaces, findSubject, looks, saveLook, removeLook, refresh, deleted, refreshDeleted, readDeleted, renamePhoto, movePhoto, duplicatePhoto, deletePhoto, recoverPhoto, emptyDeleted, renameAlbum, deleteAlbum, mark };
}
export type PhotosState = ReturnType<typeof usePhotos>;
