import { useCallback, useEffect, useMemo, useState } from 'react';
import { isNotesFailure, type FilmPart, type FilmPlan, type VideoModelChoice } from '@mobius/shared';
import { isMaking } from './film-maker';
import type { FilmMeans } from './film-plan';

/** The film Mobius planned for a project (film-plan.ts), and whether it is being made now, here or in another window. */
export function useFilm(project: string | null) {
  const api = window.mobius.video;
  const [plan, setPlan] = useState<FilmPlan | null>(null);
  const [making, setMaking] = useState(false);
  const load = useCallback(async () => {
    const got = project ? await api?.plan?.(project).catch(() => null) : null;
    const busy = project ? await isMaking(project) : false;
    setPlan(got && !isNotesFailure(got) ? got.plan : null);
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
  const change = useCallback((id: string, to: Partial<FilmPart>) => {
    if (!plan || !project) return;
    const next = { ...plan, parts: plan.parts.map((p) => (p.id === id ? { ...p, ...to } : p)) };
    setPlan(next);
    void api?.savePlan?.(project, next);
  }, [api, plan, project]);
  const save = useCallback((next: FilmPlan) => { setPlan(next); if (project) void api?.savePlan?.(project, next); }, [api, project]);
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
