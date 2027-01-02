import { useCallback, useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { isNotesFailure, type PaintInfo, type VideoProject } from '@mobius/shared';
import { onPaint, paintClip, paintOf, renamedIn } from '../../common/media/paint-link';
import { isPictureFile, mediaUrl, parseCut, writeCut, type Cut } from '../../common/media/cut-format';
import { pictureAddress } from '../../common/media/picture-address';
import { mergeFile } from '../../common/pages/text-merge';
import { setOpenFilm } from './film-maker';

const LAST_KEY = 'mobius.video.last';
const SAVE_DELAY_MS = 400;

/** The Video app's state: projects, the open one's cut as changed here (saved shortly after), and its clips' lengths. */
export function useVideo(active = true) {
  const api = window.mobius.video;
  const [projects, setProjects] = useState<VideoProject[]>([]);
  const [project, setProject] = useState<string | null>(null);
  const [cut, setCut] = useState<Cut>({ version: 1, shots: [] });
  const [base, setBase] = useState<number | null>(null);
  const [saved, setSaved] = useState(true);
  const [message, setMessage] = useState('');
  /** The project whose cut is read: a moment after it is opened, until when the cut is still the last one's. */
  const [readFor, setReadFor] = useState<string | null>(null);
  /** Each clip's length in seconds, read from the file by the player. */
  const [lengths, setLengths] = useState<Record<string, number>>({});
  const live = useRef({ project, cut, base, saved });
  live.current = { project, cut, base, saved };
  /** The cut as its file has it: what a change made elsewhere and the one here are both measured from. */
  const inFile = useRef('');
  const timer = useRef<number | undefined>(undefined);
  /** Counts the changes made here, so a film read again meanwhile does not take one out. */
  const changes = useRef(0);
  const url = useCallback((clip: string) => (project ? mediaUrl(project, clip, window.mobius.platform) : ''), [project]);
  // Linux's player does not read the media address itself, so there the clip is read through it once and played
  // from memory. Elsewhere the player reads it directly, in parts. A picture is read whole everywhere (picture-address.ts).
  const blobs = useRef(new Map<string, Promise<string>>());
  const playable = useCallback((clip: string): Promise<string> => {
    const direct = url(clip);
    const still = isPictureFile(clip);
    if ((window.mobius.platform !== 'linux' && !still) || !direct) return Promise.resolve(direct);
    let got = blobs.current.get(direct);
    if (!got) {
      got = still ? pictureAddress(direct).catch(() => { blobs.current.delete(direct); return direct; }) : fetch(direct).then((r) => (r.ok ? r.blob() : Promise.reject(new Error(String(r.status))))).then((b) => URL.createObjectURL(b)).catch(() => direct);
      blobs.current.set(direct, got);
    }
    return got;
  }, [url]);

  const refresh = useCallback(async () => {
    const list = await api?.projects();
    const ok = list && !isNotesFailure(list) ? list : [];
    setProjects(ok);
    return ok;
  }, [api]);

  const loadCut = useCallback(async (name: string, again = false) => {
    const before = changes.current;
    const got = await api?.readCut(name);
    // Changed here while the file was read: that change stays, and saving it takes in what the file has (save).
    if (again && (changes.current !== before || live.current.project !== name)) return;
    if (!got || isNotesFailure(got)) { if (got) setMessage(got.message); return; }
    const read = parseCut(got.text);
    inFile.current = writeCut(read);
    setCut(read);
    setBase(got.modified);
    setSaved(true);
    setReadFor(name);
  }, [api]);

  const open = useCallback(async (name: string) => {
    setProject(name);
    setMessage('');
    try { window.localStorage.setItem(LAST_KEY, name); } catch { /* Not kept. */ }
    await loadCut(name);
  }, [loadCut]);

  // Clip lengths, read once per clip from the file's own header.
  const clips = projects.find((p) => p.name === project)?.clips ?? [];
  useEffect(() => {
    if (!project) return;
    for (const c of clips) {
      if (c.kind === 'picture') continue;
      const key = `${project}/${c.name}`;
      if (lengths[key] !== undefined) continue;
      const el = document.createElement(c.kind === 'audio' ? 'audio' : 'video');
      el.preload = 'metadata';
      const got = () => { setLengths((was) => ({ ...was, [key]: Math.round(el.duration * 100) / 100 })); el.removeAttribute('src'); };
      // Some files (recorded WebM, for one) only know their length once read to the end: seek there and ask again.
      el.onloadedmetadata = () => {
        if (Number.isFinite(el.duration)) { got(); return; }
        el.ondurationchange = () => { if (Number.isFinite(el.duration)) { el.ondurationchange = null; got(); } };
        el.currentTime = 1e7;
      };
      el.onerror = () => setLengths((was) => ({ ...was, [key]: 0 }));
      void playable(c.name).then((src) => { el.src = src; });
    }
  }, [project, clips.map((c) => c.name).join('|')]); // eslint-disable-line react-hooks/exhaustive-deps

  const saveSaid = useRef(false);
  const save = useCallback(async () => {
    window.clearTimeout(timer.current);
    let now = live.current;
    const name = now.project;
    if (!api || !name) return;
    let text = writeCut(now.cut);
    let done = await api.saveCut(name, text, now.base);
    // Changed elsewhere (another computer, Mobius) since it was read: both are kept.
    for (let tries = 0; tries < 3 && isNotesFailure(done) && done.conflict; tries++) {
      const there = await api.readCut(name);
      if (live.current.project !== name) return;
      if (isNotesFailure(there)) break;
      const theirs = writeCut(parseCut(there.text));
      const both = mergeFile(inFile.current, writeCut(live.current.cut), theirs);
      if (both === null) break;
      now = { ...live.current, cut: parseCut(both), base: there.modified };
      live.current = now;
      inFile.current = theirs;
      text = both;
      flushSync(() => { setCut(now.cut); setBase(there.modified); });
      done = await api.saveCut(name, text, there.modified);
    }
    if (isNotesFailure(done)) { saveSaid.current = true; setMessage(done.conflict ? 'The cut changed elsewhere. Open the project again to see it.' : done.message); return; }
    inFile.current = text;
    // What was said of the last try is over; anything else said stays to be read.
    if (saveSaid.current) { saveSaid.current = false; setMessage(''); }
    setBase(done.modified);
    if (live.current.cut === now.cut) setSaved(true);
  }, [api]);

  const change = useCallback((next: Cut) => {
    changes.current++;
    live.current = { ...live.current, cut: next, saved: false };
    setCut(next);
    setSaved(false);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => void save(), SAVE_DELAY_MS);
  }, [save]);

  // A planned film's parts go in through what is being edited here (film-maker.ts); from another window, the film is
  // read again as each goes in.
  useEffect(() => {
    setOpenFilm(project ? { project, cut: () => live.current.cut, change } : null);
    return () => setOpenFilm(null);
  }, [project, change]);
  useEffect(() => (active ? api?.onPlan?.((c) => { const now = live.current; if (c.project === now.project && now.saved) void loadCut(c.project, true); void refresh(); }) : undefined), [active, api, loadCut, refresh]);

  /** No project open, also when this is before the first look, which then opens none by itself. */
  const startClear = useRef(false);
  const clear = useCallback(async () => {
    startClear.current = true;
    if (!live.current.saved) await save();
    live.current = { ...live.current, project: null };
    setProject(null);
    setMessage('');
    return false;
  }, [save]);

  useEffect(() => {
    // Nothing is read until the app is first opened (Abilities: apps load when they are used).
    if (!active) return undefined;
    void refresh().then((list) => {
      if (live.current.project || startClear.current) return;
      let last: string | null = null;
      try { last = window.localStorage.getItem(LAST_KEY); } catch { /* None. */ }
      const first = list.find((p) => p.name === last)?.name ?? list[0]?.name;
      if (first) void open(first);
    });
    return api?.onChanged((c) => {
      void refresh();
      const now = live.current;
      if (now.project && (c.project === null || c.project === now.project) && c.by !== 'person' && now.saved) void loadCut(now.project, true);
    });
  }, [active, api]); // eslint-disable-line react-hooks/exhaustive-deps

  // Paint's animations, to be put over the shots: read again when one is kept there, or Mobius changes one.
  const [animations, setAnimations] = useState<PaintInfo[]>([]);
  useEffect(() => {
    if (!active) return undefined;
    let live = true;
    const read = () => void window.mobius.paint?.list().then((got) => { if (live && !isNotesFailure(got)) setAnimations(got.filter((p) => p.animation)); }).catch(() => undefined);
    read();
    const own = onPaint(read);
    const mobius = window.mobius.paint?.onChanged?.(read);
    return () => { live = false; own(); mobius?.(); };
  }, [active]);
  // A picture given a new name in Paint is still the one in the film: every cut that has it follows.
  useEffect(() => onPaint(({ name, to }) => {
    if (!api || !to) return;
    const now = live.current;
    const next = renamedIn(now.cut, name, to);
    if (now.project && next !== now.cut) change(next);
    void (async () => {
      const list = await api.projects();
      if (isNotesFailure(list)) return;
      for (const p of list) {
        if (p.name === live.current.project) continue;
        const got = await api.readCut(p.name);
        if (isNotesFailure(got) || !got.text?.includes('@paint/')) continue;
        const was = parseCut(got.text), renamed = renamedIn(was, name, to);
        if (renamed !== was) await api.saveCut(p.name, writeCut(renamed), got.modified);
      }
    })().catch(() => undefined);
  }), [api, change]);
  /** How a clip goes over the shots: a drawing falls on them with a shadow, and is heard when it has a sound. */
  const drawnAs = useCallback((clip: string) => (paintOf(clip) ? { shadow: true, volume: animations.find((a) => paintClip(a.name) === clip)?.sound ? 1 : 0 } : {}), [animations]);
  /** Puts a clip over the shots at the playhead; there while the film is on screen. */
  const place = useRef<((clip: string) => void) | null>(null);
  /** Where the open film is, in seconds. */
  const playhead = useRef(0);

  const createProject = useCallback(async (name: string) => {
    const made = await api?.createProject(name);
    if (!made || isNotesFailure(made)) { if (made) setMessage(made.message); return null; }
    await refresh();
    await open(made.name);
    return made.name;
  }, [api, refresh, open]);

  /** Puts files with the footage. What each is called there, or null for one that could not come in. */
  const addFiles = useCallback(async (files: readonly File[]): Promise<(string | null)[]> => {
    const now = live.current, names: (string | null)[] = [];
    if (!api || !now.project) return names;
    for (const f of files) {
      const data = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result).replace(/^data:[^,]*,/, ''));
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(f);
      }).catch(() => null);
      if (data === null) { names.push(null); continue; }
      const added = await api.addClip(now.project, f.name, data);
      if (isNotesFailure(added)) setMessage(added.message);
      names.push(isNotesFailure(added) ? null : added.clip);
    }
    await refresh();
    return names;
  }, [api, refresh]);

  const lengthOf = useCallback((clip: string) => (paintOf(clip) ? animations.find((a) => paintClip(a.name) === clip)?.animation : project ? lengths[`${project}/${clip}`] : undefined), [project, lengths, animations]);
  return { drawnAs, animations, place, playhead, available: api !== undefined, ready: project !== null && readFor === project, projects, project, clips, cut, base, change, saved, message, setMessage, open, clear, refresh, reload: () => (project ? loadCut(project) : Promise.resolve()), createProject, addFiles, url, playable, lengthOf, showFolder: () => (project ? api?.showFolder(project) : undefined), saveExport: (name: string, data: string) => (project && api ? api.saveExport(project, name, data) : Promise.resolve(undefined)), showExports: () => (project ? api?.showExports(project) : undefined) };
}
export type VideoState = ReturnType<typeof useVideo>;
