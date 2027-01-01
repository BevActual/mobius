import { useCallback, useEffect, useRef, useState } from 'react';
import { isNotesFailure, type ModelTake, type ShotTake, type VideoFollower } from '@mobius/shared';
import { mediaUrl } from '../../common/media/cut-format';
import type { Reference } from '../../common/media/photo-make';

/**
 * Finish this shot, in 3D: the scene's film sent to a video model that keeps the camera, the shapes and their timing and
 * makes the light and the surfaces (crates/mobius-center/src/making/shots.rs). The takes stay with the scene's files.
 */
export interface FinishForm { real: boolean; words: string; pictures: Reference[] }
const BLANK: FinishForm = { real: true, words: '', pictures: [] };
/** The size the film is sent at: what the models work in. */
export const SENT: [number, number] = [1280, 720];
const MODEL_KEY = 'mobius.scene.finish-with';
/** What was typed for each scene, for as long as Mobius is open. */
const FORMS = new Map<string, FinishForm>();

/** A finished shot, and not a model made for the scene: both are kept with it. */
export const isShot = (t: ShotTake | ModelTake): t is ShotTake => !('kind' in t);
export const followerKey = (m: Pick<VideoFollower, 'gateway' | 'model'>): string => `${m.gateway}|${m.model}`;
export const secondsWords = (s: number): string => `${Math.round(s * 10) / 10} s`;
/** Why this model cannot follow a film this long, or null when it can. */
export function cannotFollow(m: VideoFollower, seconds: number): string | null {
  if (seconds < 1) return 'The animation is shorter than a second. Give it more frames in Animate.';
  if (seconds > m.longest) return `${m.label} follows up to ${secondsWords(m.longest)}, and this animation is ${secondsWords(seconds)}. Make it shorter, or choose another below.`;
  return null;
}
/** Where a finished shot plays from. Linux plays it from memory, as Video does (useVideo). */
export async function takeSource(path: string, clip: string): Promise<string> {
  const direct = (await window.mobius.scene?.clipUrl?.(path, clip)) ?? mediaUrl('@scene', `${path}\n${clip}`, window.mobius.platform);
  if (window.mobius.platform !== 'linux' || direct.startsWith('blob:')) return direct;
  return fetch(direct).then((r) => (r.ok ? r.blob() : Promise.reject(new Error(String(r.status))))).then((b) => URL.createObjectURL(b)).catch(() => direct);
}

export function useFinish(path: string | null) {
  const api = window.mobius.scene;
  const [form, setFormNow] = useState<FinishForm>(BLANK);
  const [takes, setTakes] = useState<ShotTake[]>([]);
  const [models, setModels] = useState<VideoFollower[] | null>(null);
  const [chosen, setChosen] = useState(() => { try { return localStorage.getItem(MODEL_KEY) ?? ''; } catch { return ''; } });
  /** The take shown beside the scene. */
  const [shown, setShown] = useState<string | null>(null);
  const [problem, setProblem] = useState('');
  const now = useRef(path);
  now.current = path;
  const waiting = useRef(new Set<string>());

  const setForm = useCallback((change: Partial<FinishForm>) => setFormNow((f) => { const next = { ...f, ...change }; if (now.current) FORMS.set(now.current, next); return next; }), []);
  const load = useCallback(async () => {
    const of = now.current;
    const got = of ? await api?.takes?.(of).catch(() => null) : null;
    if (of !== now.current) return;
    const list = got && !isNotesFailure(got) ? got.takes.filter(isShot) : [];
    setTakes(list);
    // One that was seen being made is shown as it arrives.
    const done = list.find((t) => t.state === 'made' && waiting.current.has(t.id));
    waiting.current = new Set(list.filter((t) => t.state === 'making').map((t) => t.id));
    if (done) setShown(done.id);
    else setShown((s) => (list.some((t) => t.id === s) ? s : null));
  }, [api]);
  useEffect(() => {
    waiting.current = new Set();
    setShown(null);
    setProblem('');
    setFormNow((path && FORMS.get(path)) || BLANK);
    void load();
    return api?.onShots?.((c) => { if (c.path === now.current) void load(); });
  }, [path, load, api]);
  const loadModels = useCallback(async () => { setModels((await window.mobius.providers?.videoModels?.().catch(() => null))?.followers ?? []); }, []);
  useEffect(() => { void loadModels(); return window.mobius.providers?.onChanged(() => void loadModels()); }, [loadModels]);
  const model = models?.find((m) => followerKey(m) === chosen) ?? models?.[0] ?? null;
  const choose = useCallback((key: string) => { setChosen(key); try { localStorage.setItem(MODEL_KEY, key); } catch { /* For now only. */ } }, []);

  /** Sends the film. Says whether it was taken. */
  const send = useCallback(async (of: string, by: VideoFollower, film: { dataUrl: string; seconds: number; camera: string }, asked: FinishForm): Promise<boolean> => {
    if (!api?.finish) { setProblem('Finishing a shot needs the Mobius app.'); return false; }
    const got = await api.finish(of, followerKey(by), { words: asked.words.trim(), film: film.dataUrl, seconds: film.seconds, camera: film.camera, pictures: by.pictures ? asked.pictures.slice(0, by.pictures).map((p) => p.dataUrl) : [] })
      .catch((e: Error) => ({ ok: false as const, message: e.message }));
    if (of !== now.current) return got.ok;
    setProblem(got.ok ? '' : got.message);
    if (got.ok) waiting.current.add(got.take.id);
    await load();
    return got.ok;
  }, [api, load]);
  const forget = useCallback(async (id: string) => {
    if (!path) return;
    const got = await api?.forgetTake?.(path, id);
    if (got && !got.ok) setProblem(got.message);
    await load();
  }, [api, path, load]);
  return { form, setForm, takes, models, model, choose, shown: takes.find((t) => t.id === shown && t.state === 'made') ?? null, show: setShown, problem, setProblem, send, forget };
}
export type FinishState = ReturnType<typeof useFinish>;
