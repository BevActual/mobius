import { useCallback, useEffect, useRef, useState } from 'react';
import { isNotesFailure, type ShotAsk, type ShotTake, type VideoModelChoice } from '@mobius/shared';
import { freshShotId, isCard, type Cut, type Shape, type Shot } from '../../common/media/cut-format';
import { loadPicture } from '../../common/media/picture-clip';

/**
 * Make a shot in Video: what is asked for, the shots being made and made, and trying one in the film. The core asks the
 * service and waits for it (crates/mobius-center/src/making/shots.rs), so a shot arrives even when Mobius was closed meanwhile.
 */
export type ShotFrom = 'words' | 'picture' | 'join';
export interface ShotForm { words: string; from: ShotFrom; seconds: number; sound: boolean; count: number; /** The picture it starts on. */ picture: { dataUrl: string; name: string } | null }
const BLANK: ShotForm = { words: '', from: 'words', seconds: 6, sound: true, count: 2, picture: null };
export const MAX_AT_ONCE = 4;

/** The shape shots are asked for in: the film's own, or the nearest one there is to its first clip's. */
export const shotShape = (cut: Cut, aspect: number): Shape => cut.shape ?? (cut.shots.length === 0 || aspect > 1.2 ? '16:9' : aspect < 0.85 ? '9:16' : '1:1');
export const SHAPE_WORDS: Record<Shape, string> = { '16:9': 'wide', '9:16': 'tall', '1:1': 'square' };
/** About what `count` shots cost, in US dollars. */
export const shotsCost = (m: VideoModelChoice, seconds: number, sound: boolean, count: number): number => (sound ? m.sound : m.silent) * seconds * count;
/** The length a model makes that is nearest to the one wanted. */
export const nearestSeconds = (m: VideoModelChoice, seconds: number): number => m.seconds.reduce((best, s) => (Math.abs(s - seconds) < Math.abs(best - seconds) ? s : best), m.seconds[0] ?? seconds);

/** The two shots a new one would join: the one at `index` and the next, neither a title card. */
export function joined(cut: Cut, index: number): { a: Shot; b: Shot; index: number } | null {
  const a = cut.shots[index], b = cut.shots[index + 1];
  return a && b && !isCard(a) && !isCard(b) ? { a, b, index } : null;
}
/** The shot being tried in the film, if there is one. */
export const draftOf = (cut: Cut): Shot | undefined => cut.shots.find((s) => s.draft);
/**
 * Tries a take in the film: in place of the one being tried, or after the shot `after` (the end when that is gone). One
 * that joins two shots takes the color of the first, since it was made from the picture as it was filmed.
 */
export function tryTake(cut: Cut, take: Pick<ShotTake, 'clip' | 'seconds'>, after: string | null, like: boolean, length?: number): { cut: Cut; id: string } | null {
  if (!take.clip) return null;
  const out = length && length > 0.1 ? length : take.seconds;
  const now = draftOf(cut);
  if (now) return { cut: { ...cut, shots: cut.shots.map((s) => (s.id === now.id ? { ...s, clip: take.clip!, in: 0, out } : s)) }, id: now.id };
  const id = freshShotId(cut), i = cut.shots.findIndex((s) => s.id === after), from = i >= 0 ? cut.shots[i] : undefined;
  const shot: Shot = { id, clip: take.clip, in: 0, out, title: '', draft: true };
  if (like && from && !isCard(from)) {
    if (from.look) shot.look = from.look;
    if (from.adjust) shot.adjust = from.adjust;
    if (from.grade) shot.grade = from.grade;
  }
  const at = i >= 0 ? i + 1 : cut.shots.length;
  return { cut: { ...cut, shots: [...cut.shots.slice(0, at), shot, ...cut.shots.slice(at)] }, id };
}
/** The take being tried is kept: an ordinary shot from now on. */
export const keepDraft = (cut: Cut): Cut => ({ ...cut, shots: cut.shots.map((s) => { if (!s.draft) return s; const { draft: _draft, ...rest } = s; return rest; }) });

const FRAME_MAX = 1280;
function framed(from: CanvasImageSource, w: number, h: number): string {
  const k = Math.min(1, FRAME_MAX / Math.max(w, h)), c = document.createElement('canvas');
  c.width = Math.round(w * k);
  c.height = Math.round(h * k);
  c.getContext('2d')!.drawImage(from, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.92);
}
/** One picture of a clip, as it was filmed, to start or end a shot on. */
export async function pictureAt(src: string, seconds: number, still = false): Promise<string> {
  if (still) { const img = await loadPicture(src); return framed(img, img.naturalWidth, img.naturalHeight); }
  const el = document.createElement('video');
  // The clip is served from another address than the window (on Windows), and its picture is read back.
  el.crossOrigin = 'anonymous';
  el.muted = true;
  el.preload = 'auto';
  try {
    el.setAttribute('src', src);
    await new Promise<void>((ok, fail) => { el.onloadeddata = () => ok(); el.onerror = () => fail(new Error('The clip could not be opened, so its picture cannot be used.')); });
    await new Promise<void>((ok) => { el.onseeked = () => ok(); window.setTimeout(ok, 2500); el.currentTime = Math.max(0, Math.min(seconds, (Number.isFinite(el.duration) ? el.duration : seconds) - 0.04)); });
    if (!el.videoWidth) throw new Error('The clip has no picture to use.');
    return framed(el, el.videoWidth, el.videoHeight);
  } finally { el.removeAttribute('src'); }
}

/** How long a clip really is: a service's six seconds can be a little more or less. 0 when it cannot be opened. */
export async function lengthAt(src: string): Promise<number> {
  const el = document.createElement('video');
  el.preload = 'metadata';
  try {
    return await new Promise<number>((ok) => {
      el.onloadedmetadata = () => ok(Number.isFinite(el.duration) ? el.duration : 0);
      el.onerror = () => ok(0);
      window.setTimeout(() => ok(0), 4000);
      el.setAttribute('src', src);
    });
  } finally { el.removeAttribute('src'); }
}

/** What was typed for each project, for as long as Mobius is open: going to another app loses nothing. */
const FORMS = new Map<string, ShotForm>();
/** Where each take asked for here goes in the film, by project and take. */
const PLACES = new Map<string, { after: string | null; like: boolean }>();

/** `onArrived` is told of each shot that arrives while this is open, with the place in the film it was asked for. */
export function useShots(project: string | null, onArrived: (take: ShotTake, place: { after: string | null; like: boolean }) => void) {
  const api = window.mobius.video;
  const [form, setFormNow] = useState<ShotForm>(BLANK);
  const [takes, setTakes] = useState<ShotTake[]>([]);
  const [models, setModels] = useState<VideoModelChoice[] | null>(null);
  const [chosen, setChosen] = useState('');
  const [asking, setAsking] = useState(false);
  const [problem, setProblem] = useState('');
  const arrived = useRef(onArrived);
  arrived.current = onArrived;
  const waiting = useRef(new Set<string>());
  const now = useRef(project);
  now.current = project;

  const setForm = useCallback((change: Partial<ShotForm>) => setFormNow((f) => { const next = { ...f, ...change }; if (now.current) FORMS.set(now.current, next); return next; }), []);
  const load = useCallback(async () => {
    const name = now.current;
    const got = name ? await api?.takes?.(name).catch(() => null) : null;
    if (name !== now.current) return;
    const list = got && !isNotesFailure(got) ? got.takes : [];
    setTakes(list);
    // Only what was asked for here and seen being made goes into the film; one Mobius asked for, or one made while this
    // was closed, waits in the list.
    const done = list.filter((t) => t.state === 'made' && waiting.current.has(t.id));
    waiting.current = new Set(list.filter((t) => t.state === 'making').map((t) => t.id));
    for (const t of done) { const place = PLACES.get(`${name}/${t.id}`); if (place) arrived.current(t, place); }
  }, [api]);
  useEffect(() => {
    waiting.current = new Set();
    setProblem('');
    setFormNow((project && FORMS.get(project)) || BLANK);
    void load();
    return api?.onShots?.((c) => { if (c.project === now.current) void load(); });
  }, [project, load, api]);

  const loadModels = useCallback(async () => {
    const got = await window.mobius.providers?.videoModels?.().catch(() => null);
    setModels(got?.choices ?? []);
    setChosen(got?.chosen ?? '');
  }, []);
  useEffect(() => { void loadModels(); return window.mobius.providers?.onChanged(() => void loadModels()); }, [loadModels]);
  const model = models?.find((m) => `${m.gateway}|${m.model}` === chosen) ?? null;
  const choose = useCallback(async (key: string) => {
    const at = key.indexOf('|');
    const done = await window.mobius.providers?.useVideo?.(key.slice(0, at), key.slice(at + 1));
    setProblem(done?.ok ? '' : done?.error ?? 'That cannot be set here.');
    await loadModels();
  }, [loadModels]);

  /** Asks for `count` shots. One the service refuses stops the rest, so nobody pays to be told the same twice. */
  const make = useCallback(async (ask: ShotAsk, count: number, place: { after: string | null; like: boolean }) => {
    const name = now.current;
    if (!name || !api?.makeShot) { setProblem('Making shots needs the Mobius app.'); return; }
    setAsking(true);
    setProblem('');
    for (let i = 0; i < count; i++) {
      const got = await api.makeShot(name, ask).catch((e: Error) => ({ ok: false as const, message: e.message }));
      if (!got.ok) { if (name === now.current) setProblem(got.message); break; }
      PLACES.set(`${name}/${got.take.id}`, place);
      if (name === now.current) waiting.current.add(got.take.id);
    }
    setAsking(false);
    await load();
  }, [api, load]);
  const keep = useCallback(async (id: string) => { if (project) await api?.keepTake?.(project, id); await load(); }, [api, project, load]);
  const forget = useCallback(async (id: string) => {
    if (!project) return;
    const got = await api?.forgetTake?.(project, id);
    if (got && !got.ok) setProblem(got.message);
    await load();
  }, [api, project, load]);
  /** What a clip in the film was made from, when Mobius made it. */
  const madeFrom = useCallback((clip: string) => takes.find((t) => t.clip === clip), [takes]);
  return { form, setForm, takes: takes.filter((t) => !t.kept), madeFrom, loadModels, models, model, chosen, choose, asking, problem, setProblem, make, keep, forget };
}
export type ShotsState = ReturnType<typeof useShots>;
