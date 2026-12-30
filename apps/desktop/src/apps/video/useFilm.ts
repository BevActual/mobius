import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { isNotesFailure, type FilmPart, type FilmPlan, type VideoModelChoice } from '@mobius/shared';
import { isMaking, keepPlan } from './film-maker';
import type { FilmMeans } from './film-plan';

/** The film Mobius planned for a project (film-plan.ts), and whether it is being made now, here or in another window. */
export function useFilm(project: string | null) {
  const api = window.mobius.video;
  const [plan, setPlan] = useState<FilmPlan | null>(null);
  const [making, setMaking] = useState(false);
  // How many choices were made here, and how many are still being saved. A plan read before the last of them is older than
  // what is shown: taken, it would undo the choice, and Make it would make, and pay for, what was just left out.
  const choices = useRef({ made: 0, saving: 0 });
  const load = useCallback(async () => {
    const from = choices.current.made;
    const got = project ? await api?.plan?.(project).catch(() => null) : null;
    const busy = project ? await isMaking(project) : false;
    if (choices.current.made === from && choices.current.saving === 0) setPlan(got && !isNotesFailure(got) ? got.plan : null);
    setMaking(busy);
  }, [api, project]);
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
    const at = choices.current;
    at.made += 1;
    at.saving += 1;
    void keepPlan(project, next).then(() => { at.saving -= 1; if (at.saving === 0) void load(); });
  }, [project, load]);
  const change = useCallback((id: string, to: Partial<FilmPart>) => {
    if (plan) save({ ...plan, parts: plan.parts.map((p) => (p.id === id ? { ...p, ...to } : p)) });
  }, [plan, save]);
  return { plan, making, change, save, load };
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
