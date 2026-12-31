import { isNotesFailure, type FilmPart, type FilmPlan, type NotesFailure, type ShotTake } from '@mobius/shared';
import { mediaUrl, parseCut, writeCut, type Cut, type Shape } from '../../common/media/cut-format';
import { beforeOf, followerFor, isShown, kept, lengthOf, planCut, putMusic, putShot, putSound, quoteOf, songMaker, willMake, withPart, withoutCards, type FilmMeans } from './film-plan';
import { followerKey, isShot, SENT } from '../3d/scene-finish';
import { lengthAt, nearestSeconds, pictureAt, shotShape } from './video-shots';

/**
 * Makes the parts of a planned film (film-plan.ts) and puts each in the film as it comes. It belongs to the window, not
 * to an app, so going to another app stops nothing. What each part has come to is kept with the plan, so after Mobius
 * was closed the shots a service went on making are found again, and the rest can be made.
 */

/** The film open in this window's Video, so a part goes in through what the person is editing (useVideo). */
let open: { project: string; cut: () => Cut; change: (next: Cut) => void } | null = null;
export const setOpenFilm = (film: typeof open): void => { open = film; };

const said = (got: NotesFailure | { ok: false; message: string }, or: string): Error => new Error(got.message || or);
/** The answer, or its refusal thrown. */
async function need<T extends object>(asked: Promise<T | NotesFailure> | undefined, or: string): Promise<T> {
  const got = await asked;
  if (!got) throw new Error(or);
  if (isNotesFailure(got)) throw said(got, or);
  return got;
}

/** One change to a project's film, one after the other: through Video where it is open here, else in its file. */
let saving: Promise<unknown> = Promise.resolve();
function changeFilm(project: string, make: (cut: Cut) => Cut): Promise<void> {
  const one = async () => {
    if (open?.project === project) { open.change(make(open.cut())); return; }
    const api = window.mobius.video;
    for (let tries = 0; ; tries++) {
      const was = await need(api?.readCut(project), 'The film could not be read.');
      const done = await api!.saveCut(project, writeCut(make(parseCut(was.text))), was.modified);
      if (!isNotesFailure(done)) return;
      // Changed somewhere else since: read it again.
      if (!done.conflict || tries >= 3) throw said(done, 'The film could not be saved.');
    }
  };
  const next = saving.then(one, one);
  saving = next.catch(() => undefined);
  return next;
}

interface Run { project: string; plan: FilmPlan; stop: AbortController; done: Promise<void> }
const RUNS = new Map<string, Run>();
/** Whether the film is being made, in this window or another. */
export async function isMaking(project: string): Promise<boolean> {
  if (RUNS.has(project)) return true;
  const held = await navigator.locks?.query().catch(() => null);
  return held?.held?.some((l) => l.name === lockName(project)) ?? false;
}
const lockName = (project: string) => `mobius.film.${project}`;
export const stopFilm = (project: string): void => RUNS.get(project)?.stop.abort();

let keeping: Promise<unknown> = Promise.resolve();
/** Keeps a plan as it is now. One after the other, so the last one said is the one that stays. */
export function keepPlan(project: string, plan: FilmPlan): Promise<void> {
  const next = keeping.then(async () => { await window.mobius.video?.savePlan?.(project, plan); });
  keeping = next.catch(() => undefined);
  return next.catch(() => undefined);
}
function keep(run: Run, plan: FilmPlan): Promise<void> {
  run.plan = plan;
  return keepPlan(run.project, plan);
}

/** Puts the plan's film in the project and makes its parts. Resolves once it has begun. */
export async function makeFilm(project: string, shown: FilmPlan, means: FilmMeans): Promise<void> {
  if (await isMaking(project)) return;
  // The choices as they are kept, not as they were drawn when Make it was pressed: the last one may still be on its way.
  await keeping;
  const now = await window.mobius.video?.plan?.(project).catch(() => null);
  const plan = now && !isNotesFailure(now) && now.plan ? now.plan : shown;
  const parts = willMake(plan, means), left = kept(plan).filter((p) => !parts.includes(p));
  if (!parts.some(isShown)) throw new Error('There is no shot left to make a film of.');
  const was = open?.project === project ? writeCut(open.cut()) : (await need(window.mobius.video?.readCut(project), 'The film could not be read.')).text;
  let next: FilmPlan = { ...plan, state: 'making', before: beforeOf(was) };
  for (const p of parts) next = withPart(next, p.id, { state: p.kind === 'footage' || p.kind === 'title' ? 'made' : 'waiting' });
  // What cannot be made here is left out, and says so.
  for (const p of left) next = withPart(next, p.id, { out: true, message: quoteOf(p, means).cannot ?? '' });
  await changeFilm(project, () => planCut(next, parts));
  begin(project, next, means);
}

/** Makes what is unfinished: after Mobius was closed, or a part that was refused. */
export async function goOn(project: string, plan: FilmPlan, means: FilmMeans, only?: string): Promise<void> {
  if (await isMaking(project)) return;
  let next: FilmPlan = { ...plan, state: 'making' };
  for (const p of kept(plan)) if (p.state && p.state !== 'made' && (!only || p.id === only)) {
    const { message: _message, ...rest } = p;
    next = { ...next, parts: next.parts.map((x) => (x.id === p.id ? { ...rest, state: 'waiting', ...(p.state === 'failed' ? { take: undefined } : {}) } as FilmPart : x)) };
  }
  begin(project, next, means);
}

/** The film as it was before the plan's was put in its place. */
export async function putBack(project: string, plan: FilmPlan): Promise<void> {
  if (!plan.before) return;
  const before = plan.before;
  await changeFilm(project, () => parseCut(before));
  await window.mobius.video?.savePlan?.(project, { ...plan, state: 'left' });
}

function begin(project: string, plan: FilmPlan, means: FilmMeans): void {
  const run: Run = { project, plan, stop: new AbortController(), done: Promise.resolve() };
  RUNS.set(project, run);
  const work = async () => {
    await keep(run, plan);
    try { await makeParts(run, means); } finally {
      RUNS.delete(project);
      // Cards of what did not come stay in the film while they can still be tried again.
      await keep(run, { ...run.plan, state: 'made' });
    }
  };
  // Held for as long as it is being made, so another window does not make it as well.
  run.done = navigator.locks ? navigator.locks.request(lockName(project), work).then(() => undefined) : work();
  run.done.catch(() => undefined);
}

async function makeParts(run: Run, means: FilmMeans): Promise<void> {
  const { signal } = run.stop, now = (id: string) => run.plan.parts.find((p) => p.id === id)!;
  const todo = kept(run.plan).filter((p) => p.state === 'waiting');
  const waits = new Map<string, Promise<void>>();
  /** Makes one part and says how it went. It never fails the others. */
  const one = (p: FilmPart, make: (p: FilmPart) => Promise<Partial<FilmPart> | void>) => async () => {
    if (signal.aborted) { await keep(run, withPart(run.plan, p.id, { state: 'failed', message: 'Stopped before it was made.' })); return; }
    await keep(run, withPart(run.plan, p.id, { state: 'making' }));
    try {
      const done = await make(now(p.id));
      await keep(run, withPart(run.plan, p.id, { state: 'made', ...done }));
    } catch (e) {
      const stopped = e instanceof DOMException && e.name === 'AbortError';
      await keep(run, withPart(run.plan, p.id, { state: 'failed', message: stopped ? 'Stopped before it was made.' : e instanceof Error && e.message ? e.message : 'It could not be made.' }));
    }
  };
  /** One after the other. */
  const lane = (parts: FilmPart[], make: (p: FilmPart) => Promise<Partial<FilmPart> | void>) => {
    let last: Promise<void> = Promise.resolve();
    for (const p of parts) { last = last.then(one(p, make)); waits.set(p.id, last); }
  };
  const of = (...kinds: FilmPart['kind'][]) => todo.filter((p) => kinds.includes(p.kind));
  const { project } = run;
  const place = async (p: FilmPart, clip: string) => {
    const long = await lengthAt(await playFrom(project, clip));
    await changeFilm(project, (cut) => putShot(cut, p, clip, long));
    return { clip };
  };
  // What is drawn here is drawn one at a time. A scene made real is filmed here and then waited for beside the rest.
  const real = todo.filter((p) => p.kind === 'scene' && p.real);
  lane(todo.filter((p) => p.kind === 'animation' || p.kind === 'picture' || (p.kind === 'scene' && !p.real)), async (p) => {
    const film = await filmOf(p, run.plan.shape ?? '16:9', signal);
    return place(p, await addTo(project, `${p.name}.${film.ext}`, film.blob));
  });
  for (const p of real) waits.set(p.id, one(p, async (part) => { const made = await makeReal(run, part, means, signal); return { ...await place(part, made.clip), cost: made.cost }; })());
  // Made on this computer or for the ear: the song and the sounds share the graphics card, so they take turns.
  lane(of('line'), async (p) => {
    const got = await window.mobius.voice?.speak?.(p.text ?? '');
    if (!got?.ok) throw new Error(got?.error || 'There is no voice to read it with.');
    // Read as it stands, not fetched: the window's own rules (connect-src in interface_files.rs) don't allow a data address.
    const [kind = '', audio = ''] = got.audio.split(',');
    const clip = await addTo(project, `${p.name.replace(/[^\p{L}\p{N} ]/gu, '').slice(0, 40).trim() || 'Line'}.${/mpeg|mp3/.test(kind) ? 'mp3' : 'wav'}`, audio);
    const long = await lengthAt(await playFrom(project, clip));
    await changeFilm(project, (cut) => putSound(cut, p, clip, long));
    return { clip };
  });
  lane(of('sound', 'song'), async (p) => {
    if (p.kind === 'song') return makeSong(run, p, means);
    const got = await window.mobius.video?.makeSound?.(project, { prompt: p.words ?? '', seconds: p.seconds ?? 4, takes: 1, seed: Math.floor(Math.random() * 1e9) });
    if (!got?.ok) throw said(got ?? { ok: false, message: '' }, 'The sound could not be made.');
    const long = await lengthAt(await playFrom(project, got.clip));
    await changeFilm(project, (cut) => putSound(cut, p, got.clip, long));
    return { clip: got.clip };
  });
  // New shots are made side by side by the service. One that starts or ends on a shot still being made waits for it.
  const shown = kept(run.plan).filter(isShown);
  for (const p of of('new')) {
    const i = shown.findIndex((x) => x.id === p.id), beside = p.joins ? [shown[i - 1], shown[i + 1]] : [];
    waits.set(p.id, Promise.all(beside.map((b) => (b && b.kind !== 'new' ? waits.get(b.id) : undefined))).then(one(p, async (part) => {
      const take = await askShot(run, part, means, beside.map((b) => b && now(b.id)), signal);
      // It has its place in the film, so Make a shot has no choosing left to do.
      await window.mobius.video?.keepTake?.(project, take.id);
      return { ...await place(part, take.clip!), cost: take.cost ?? take.about };
    })));
  }
  await Promise.all(waits.values());
}

/** Takes the cards of parts that did not come out of the film, once the person says so. */
export async function leaveOut(project: string, plan: FilmPlan, ids: string[]): Promise<void> {
  await changeFilm(project, (cut) => withoutCards(cut, ids));
  await window.mobius.video?.savePlan?.(project, { ...plan, parts: plan.parts.map((p) => (ids.includes(p.id) ? { ...p, out: true } : p)) });
}

/** Where a clip plays from. Linux plays it from memory, as Video does (useVideo). */
async function playFrom(project: string, clip: string): Promise<string> {
  const direct = mediaUrl(project, clip, window.mobius.platform);
  if (window.mobius.platform !== 'linux') return direct;
  return fetch(direct).then((r) => (r.ok ? r.blob() : Promise.reject(new Error(String(r.status))))).then((b) => URL.createObjectURL(b)).catch(() => direct);
}
async function addTo(project: string, name: string, film: Blob | string): Promise<string> {
  const base64 = typeof film === 'string' ? film : await (await import('../3d/scene-film')).base64Of(film);
  return (await need(window.mobius.video?.addClip(project, name.replace(/[\\/:*?"<>|]/g, ' '), base64), 'Video could not keep it.')).clip;
}

/** Waits for a shot a service is making, told of each change. */
async function waitFor(id: string, takes: () => Promise<ShotTake[]>, listen: (again: () => void) => (() => void) | undefined, signal: AbortSignal): Promise<ShotTake> {
  for (;;) {
    let wake = () => undefined as void;
    const told = new Promise<void>((ok) => { wake = ok; });
    const off = listen(wake), timer = window.setTimeout(wake, 20_000);
    signal.addEventListener('abort', wake, { once: true });
    try {
      const take = (await takes()).find((t) => t.id === id);
      if (!take) throw new Error('The shot is no longer there.');
      if (take.state === 'failed') throw new Error(take.message || 'The service could not make it.');
      if (take.state === 'made' && take.clip) return take;
      await told;
      // What was asked for is paid for: it goes on, and waits in Make a shot.
      if (signal.aborted) throw new DOMException('Stopped', 'AbortError');
    } finally { off?.(); window.clearTimeout(timer); signal.removeEventListener('abort', wake); }
  }
}

async function askShot(run: Run, p: FilmPart, means: FilmMeans, beside: (FilmPart | undefined)[], signal: AbortSignal): Promise<ShotTake> {
  const api = window.mobius.video, { project } = run;
  let id = p.take;
  if (!id) {
    if (!means.model) throw new Error('No video model is connected.');
    const frame = async (b: FilmPart | undefined, end: boolean) => {
      if (!b?.clip || b.kind === 'new') return undefined;
      const from = b.kind === 'footage' ? b.in ?? 0 : 0;
      return pictureAt(await playFrom(project, b.clip), end ? from + lengthOf(b) - 0.04 : from);
    };
    const first = await frame(beside[0], true), last = first ? await frame(beside[1], false) : undefined;
    if (!first && !p.words) throw new Error('The shot before it has no picture to start on.');
    const shape: Shape = run.plan.shape ?? shotShape({ version: 1, shots: [] }, 1.78);
    const got = await api?.makeShot?.(project, { words: p.words || 'The camera moves smoothly from the first picture to the last.', seconds: nearestSeconds(means.model, lengthOf(p)), shape, sound: false, ...(first ? { first } : {}), ...(last ? { last } : {}) });
    if (!got?.ok) throw said(got ?? { ok: false, message: '' }, 'The shot could not be asked for.');
    id = got.take.id;
    await keep(run, withPart(run.plan, p.id, { take: id }));
  }
  return waitFor(id, async () => (await need(api?.takes?.(project), 'The shots could not be read.')).takes, (again) => api?.onShots?.((c) => { if (c.project === project) again(); }), signal);
}

const inKind = (file = '') => file.slice(file.indexOf('/') + 1);

/** A scene, an animation or a picture as a film. The drawing code of three apps is loaded when it is first needed. */
async function filmOf(p: FilmPart, shape: Shape, signal: AbortSignal): Promise<{ blob: Blob; ext: string }> {
  if (p.kind === 'scene') return filmScene(p, signal);
  const { loadPictures, recordDrawn, recordMotion } = await import('./motion/motion-render');
  const path = inKind(p.file);
  if (p.kind === 'animation') {
    const { parseComposition } = await import('./motion/motion-format');
    const got = parseComposition((await need(window.mobius.motion?.read(path), 'The animation could not be read.')).content);
    if ('problem' in got) throw new Error(got.problem);
    const urls: Record<string, string> = {};
    for (const l of got.comp.layers) {
      if (l.kind !== 'picture' || !l.src || urls[l.src]) continue;
      const file = await window.mobius.motion?.asset?.(path, l.src).catch(() => null);
      if (file && !isNotesFailure(file)) urls[l.src] = file.dataUrl;
    }
    return recordMotion(got.comp, await loadPictures(urls), () => undefined, signal);
  }
  const drawn = await (await import('../photo/Photo')).drawerFor((at, small) => window.mobius.photos?.read(at, small))(path, 2400, false);
  const still = drawn && (await loadPictures({ picture: drawn.url })).get('picture');
  if (!still) throw new Error('The picture could not be read.');
  const [width, height] = shape === '9:16' ? [1080, 1920] : shape === '1:1' ? [1080, 1080] : [1920, 1080];
  const seconds = lengthOf(p), fill = Math.max(width / still.width, height / still.height);
  return recordDrawn({ width, height, fps: 30, seconds, draw: (g, t) => {
    // Pushed in slowly, eased at both ends.
    const u = Math.min(1, t / seconds), k = fill * (1 + 0.08 * u * u * (3 - 2 * u)), w = still.width * k, h = still.height * k;
    g.drawImage(still, (width - w) / 2, (height - h) / 2, w, h);
  } }, () => undefined, signal);
}

async function filmScene(p: FilmPart, signal: AbortSignal, size?: [number, number]): Promise<{ blob: Blob; ext: string; seconds: number; camera: string }> {
  const [{ parseScene }, { DEFAULT_ANIMATION }, { filmSeconds, recordScene }, { geometryCache }, { shapeOf }, { loadPictures }, { solidsReady }, { fallen }, { ourPicture, peopleIn }, { madeWorlds }] = await Promise.all([
    import('../3d/scene-format'), import('../3d/scene-anim'), import('../3d/scene-film'), import('../3d/scene-view'), import('../3d/scene-modifiers'), import('./motion/motion-render'), import('../3d/scene-solids'), import('../3d/scene-falls'), import('../3d/scene-people'), import('../3d/scene-worlds')]);
  const path = inKind(p.file), text = (await need(window.mobius.scene?.read(path), 'The scene could not be read.')).content;
  await peopleIn(text);
  const doc = parseScene(text);
  const camera = doc.objects.find((o) => o.id === doc.camera) ?? doc.objects.find((o) => o.kind === 'camera');
  if (!camera) throw new Error('The scene has no camera to film it through.');
  // Shapes joined or cut and places made by rule are worked out first, and so is where what falls has got to in each frame.
  await solidsReady(doc);
  const urls: Record<string, string> = {};
  for (const ref of new Set(madeWorlds(doc).objects.flatMap((o) => (o.material?.texture ? [o.material.texture] : [])))) {
    const ours = ourPicture(ref), got = ours ? { dataUrl: ours } : await window.mobius.scene?.asset?.(path, ref).catch(() => null);
    if (got && !isNotesFailure(got)) urls[ref] = got.dataUrl;
  }
  const pictures = await loadPictures(urls), anim = doc.animation ?? DEFAULT_ANIMATION;
  const film = await recordScene(await fallen(doc), anim, camera, geometryCache(shapeOf), () => undefined, signal, (ref) => pictures.get(ref) ?? null, 'lit', ...(size ? [size] as const : []));
  return { ...film, seconds: filmSeconds(anim), camera: camera.id };
}

/** Finish this shot, for a scene of the film: its film followed by a video model, and what comes back put with the footage. */
async function makeReal(run: Run, p: FilmPart, means: FilmMeans, signal: AbortSignal): Promise<{ clip: string; cost: number }> {
  const api = window.mobius.scene, path = inKind(p.file);
  let id = p.take;
  if (!id) {
    const by = followerFor(means, lengthOf(p));
    if (!by) throw new Error('No connected model can follow it.');
    const { base64Of } = await import('../3d/scene-film');
    const film = await filmScene(p, signal, SENT);
    if (film.ext !== 'mp4') throw new Error('The film has to be an MP4, and this computer could not make one.');
    const got = await api?.finish?.(path, followerKey(by), { words: p.words ?? '', film: `data:video/mp4;base64,${await base64Of(film.blob)}`, seconds: film.seconds, camera: film.camera, pictures: [] });
    if (!got?.ok) throw said(got ?? { ok: false, message: '' }, 'The shot could not be asked for.');
    id = got.take.id;
    await keep(run, withPart(run.plan, p.id, { take: id }));
  }
  const take = await waitFor(id, async () => (await need(api?.takes?.(path), 'The shots could not be read.')).takes.filter(isShot), (again) => api?.onShots?.((c) => { if (c.path === path) again(); }), signal);
  const brought = await need(api?.takeTo?.(path, take.id, run.project), 'Video could not keep the shot.');
  if (!brought.take.clip) throw new Error('Video could not keep the shot.');
  return { clip: brought.take.clip, cost: take.cost ?? take.about };
}

const SONGS = 'Songs';
/** The film's song: a song of its own in Music, with its parts on their own tracks, and its sound under the film. */
async function makeSong(run: Run, p: FilmPart, means: FilmMeans): Promise<Partial<FilmPart>> {
  const songs = window.mobius.songs, by = songMaker(means), { project } = run;
  if (!by) throw new Error('There is nothing here to make a song with.');
  const lists = await need(songs?.list(), 'Music could not be read.');
  if (!lists.some((n) => n.name === SONGS)) await songs!.createNotebook(SONGS);
  const page = await need(songs!.createPage(SONGS, project), 'The song could not be kept in Music.');
  try {
    const seconds = Math.max(45, Math.round(p.seconds ?? 60));
    const made = await window.mobius.music?.makeSong?.(page.path, { with: by.with, prompt: p.words ?? '', words: p.lyrics ?? '[Instrumental]', seconds, seed: Math.floor(Math.random() * 1e9) });
    if (!made?.ok) throw said(made ?? { ok: false, message: '' }, 'The song could not be made.');
    const [{ parseSong, writeSong }, { putSong }] = await Promise.all([import('../music/song-format'), import('../music/song-made')]);
    const got = parseSong(page.content);
    if ('song' in got) { putSong(got.song, made, 0); await need(songs!.save(page.path, writeSong(got.song), page.modified), 'The song could not be kept in Music.'); }
    const clip = (await need(window.mobius.video?.bringSong?.(project, page.path, made.file), 'The song could not be put in the film.')).clip;
    const read = kept(run.plan).some((x) => x.kind === 'line');
    await changeFilm(project, (cut) => putMusic(cut, clip, read));
    return { clip, song: page.path, cost: made.cost ?? by.song };
  } catch (e) {
    // Nothing was made: the empty song goes to the Trash.
    if (!(await songs!.read(page.path).then((s) => !isNotesFailure(s) && s.content.includes('"sung"')).catch(() => true))) await songs!.trash?.(page.path);
    throw e;
  }
}
