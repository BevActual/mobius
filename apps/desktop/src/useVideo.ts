import { useCallback, useEffect, useRef, useState } from 'react';
import { isNotesFailure, type VideoProject } from '@mobius/shared';
import { mediaUrl, parseCut, writeCut, type Cut } from './cut-format';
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
  /** Each clip's length in seconds, read from the file by the player. */
  const [lengths, setLengths] = useState<Record<string, number>>({});
  const live = useRef({ project, cut, base, saved });
  live.current = { project, cut, base, saved };
  const timer = useRef<number | undefined>(undefined);
  const url = useCallback((clip: string) => (project ? mediaUrl(project, clip, window.mobius.platform) : ''), [project]);
  // Linux's player does not read the media address itself, so there the clip is read through it once and played
  // from memory. Elsewhere the player reads it directly, in parts.
  const blobs = useRef(new Map<string, Promise<string>>());
  const playable = useCallback((clip: string): Promise<string> => {
    const direct = url(clip);
    if (window.mobius.platform !== 'linux' || !direct) return Promise.resolve(direct);
    let got = blobs.current.get(direct);
    if (!got) {
      got = fetch(direct).then((r) => (r.ok ? r.blob() : Promise.reject(new Error(String(r.status))))).then((b) => URL.createObjectURL(b)).catch(() => direct);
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

  const loadCut = useCallback(async (name: string) => {
    const got = await api?.readCut(name);
    if (!got || isNotesFailure(got)) { if (got) setMessage(got.message); return; }
    setCut(parseCut(got.text));
    setBase(got.modified);
    setSaved(true);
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

  const save = useCallback(async () => {
    window.clearTimeout(timer.current);
    const now = live.current;
    if (!api || !now.project) return;
    const done = await api.saveCut(now.project, writeCut(now.cut), now.base);
    if (isNotesFailure(done)) { setMessage(done.conflict ? 'The cut changed elsewhere. Open the project again to see it.' : done.message); return; }
    setBase(done.modified);
    if (live.current.cut === now.cut) setSaved(true);
  }, [api]);

  const change = useCallback((next: Cut) => {
    setCut(next);
    setSaved(false);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => void save(), SAVE_DELAY_MS);
  }, [save]);

  // A planned film's parts go in through what is being edited here (film-maker.ts); from another window, the film is
  // read again as each goes in.
  useEffect(() => {
    setOpenFilm(project ? { project, cut: () => live.current.cut, change: (next) => { live.current.cut = next; change(next); } } : null);
    return () => setOpenFilm(null);
  }, [project, change]);
  useEffect(() => (active ? api?.onPlan?.((c) => { const now = live.current; if (c.project === now.project && now.saved) void loadCut(c.project); void refresh(); }) : undefined), [active, api, loadCut, refresh]);

  useEffect(() => {
    // Nothing is read until the app is first opened (Abilities: apps load when they are used).
    if (!active) return undefined;
    void refresh().then((list) => {
      if (live.current.project) return;
      let last: string | null = null;
      try { last = window.localStorage.getItem(LAST_KEY); } catch { /* None. */ }
      const first = list.find((p) => p.name === last)?.name ?? list[0]?.name;
      if (first) void open(first);
    });
    return api?.onChanged((c) => {
      void refresh();
      const now = live.current;
      if (now.project && (c.project === null || c.project === now.project) && c.by !== 'person' && now.saved) void loadCut(now.project);
    });
  }, [active, api]); // eslint-disable-line react-hooks/exhaustive-deps

  const createProject = useCallback(async (name: string) => {
    const made = await api?.createProject(name);
    if (!made || isNotesFailure(made)) { if (made) setMessage(made.message); return null; }
    await refresh();
    await open(made.name);
    return made.name;
  }, [api, refresh, open]);

  const addFiles = useCallback(async (files: readonly File[]) => {
    const now = live.current;
    if (!api || !now.project) return;
    for (const f of files) {
      const data = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result).replace(/^data:[^,]*,/, ''));
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(f);
      }).catch(() => null);
      if (data === null) continue;
      const added = await api.addClip(now.project, f.name, data);
      if (isNotesFailure(added)) setMessage(added.message);
    }
    await refresh();
  }, [api, refresh]);

  const lengthOf = useCallback((clip: string) => (project ? lengths[`${project}/${clip}`] : undefined), [project, lengths]);
  return { available: api !== undefined, projects, project, clips, cut, base, change, saved, message, setMessage, open, refresh, reload: () => (project ? loadCut(project) : Promise.resolve()), createProject, addFiles, url, playable, lengthOf, showFolder: () => (project ? api?.showFolder(project) : undefined), saveExport: (name: string, data: string) => (project && api ? api.saveExport(project, name, data) : Promise.resolve(undefined)), showExports: () => (project ? api?.showExports(project) : undefined) };
}
export type VideoState = ReturnType<typeof useVideo>;
