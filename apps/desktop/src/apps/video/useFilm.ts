import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { isNotesFailure, type FilmPart, type FilmPlan, type VideoModelChoice } from '@mobius/shared';
import { isMaking, keepPlan } from './film-maker';
import type { FilmMeans } from './film-plan';

/** The film Mobius planned for a project (film-plan.ts), and whether it is being made now, here or in another window. */
export function useFilm(project: string | null) {
  const api = window.mobius.video;
  const [plan, show] = useState<FilmPlan | null>(null);
  // The plan with the last choice in it, for another made before the window has drawn that one.
  const latest = useRef<FilmPlan | null>(null);
  const setPlan = useCallback((next: FilmPlan | null) => { latest.current = next; show(next); }, []);
  const [making, setMaking] = useState(false);
  // Plans are read again and again while choices are made. One asked for before the last choice was saved, or before the
  // one shown, is old: taken, it would undo the choice, and Make it would make, and pay for, what was just left out.
  const reads = useRef({ asked: 0, old: 0, saving: 0 });
  const load = useCallback(async () => {
    const at = reads.current, asked = ++at.asked;
    const got = project ? await api?.plan?.(project).catch(() => null) : null;
    const busy = project ? await isMaking(project) : false;
    if (asked > at.old && at.saving === 0) {
      at.old = asked;
      setPlan(got && !isNotesFailure(got) ? got.plan : null);
    }
    setMaking(busy);
  }, [api, project, setPlan]);
  useEffect(() => {
    let live = true;
    void load();
    const off = api?.onPlan?.((c) => { if (live && c.project === project) void load(); });
    return () => { live = false; off?.(); };
  }, [api, project, load]);
  // The last change is told just before the work is let go of; and another window that made it may have been closed.
  const watching = plan?.state === 'making' || making;
  useEffect(() => {
    if (!watching) return undefined;
    const timer = window.setInterval(() => void load(), 1500);
    return () => window.clearInterval(timer);
  }, [watching, load]);
  const save = useCallback((next: FilmPlan) => {
    setPlan(next);
    if (!project) return;
    const at = reads.current;
    at.saving += 1;
    void keepPlan(project, next).then(() => {
      at.saving -= 1;
      at.old = at.asked;
      if (at.saving === 0) void load();
    });
  }, [project, load, setPlan]);
  const change = useCallback((id: string, to: Partial<FilmPart>) => {
    const now = latest.current;
    if (now) save({ ...now, parts: now.parts.map((p) => (p.id === id ? { ...p, ...to } : p)) });
  }, [save]);
  /** Leaves parts out, or puts them back. */
  const without = useCallback((ids: string[], out: boolean) => {
    const now = latest.current;
    if (now) save({ ...now, parts: now.parts.map((p) => (ids.includes(p.id) ? { ...p, out } : p)) });
  }, [save]);
  return { plan, making, change, save, without, load };
}
export type FilmState = ReturnType<typeof useFilm>;

/** What can make the parts of a film here, read when there is a plan to price. Null until it is known. */
export function useFilmMeans(wanted: boolean) {
  const [means, setMeans] = useState<FilmMeans | null>(null);
  const [models, setModels] = useState<VideoModelChoice[]>([]);
  const load = useCallback(async () => {
    const [video, songs, sound, prefs] = await Promise.all([
      window.mobius.providers?.videoModels?.().catch(() => null),
      window.mobius.music?.songMakers?.().catch(() => null),
      window.mobius.music?.soundStatus?.().catch(() => null),
      window.mobius.preferences?.get().catch(() => null),
    ]);
    const speak = prefs?.speakWith ?? 'off';
    setModels(video?.choices ?? []);
    setMeans({
      model: video?.choices.find((m) => `${m.gateway}|${m.model}` === video.chosen) ?? null,
      followers: video?.followers ?? [],
      songs: songs?.ok ? { here: songs.here, makers: songs.makers } : { here: false, makers: [] },
      // A sound server of the person's own does as well as the one on this computer.
      sounds: Boolean(prefs?.soundUrl) || (sound !== null && sound !== undefined && 'state' in sound && sound.state === 'ready'),
      voice: speak === 'off' ? 'none' : speak === 'elevenlabs' ? 'account' : 'here',
    });
  }, []);
  useEffect(() => { if (!wanted) return undefined; void load(); return window.mobius.providers?.onChanged(() => void load()); }, [wanted, load]);
  const choose = useCallback(async (key: string) => { const at = key.indexOf('|'); await window.mobius.providers?.useVideo?.(key.slice(0, at), key.slice(at + 1)); await load(); }, [load]);
  return useMemo(() => ({ means, models, choose, reload: load }), [means, models, choose, load]);
}
