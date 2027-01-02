import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { isNotesFailure, type ImageModelChoice, type ModelTake } from '@mobius/shared';
import { useDeviceMaker } from '../../common/media/OnThisComputer';
import { HERE, modelKey } from '../../common/media/photo-make';
import { PICTURED, freshId, freshName, worldBox, type SceneDoc, type SceneObject, type Vec3 } from './scene-format';
import { guessFor, joinedTo, type Character } from './scene-character';
import { GLTF_PICTURE, fromGltf, type PictureBytes } from './scene-gltf';
import { shapeOf } from './scene-modifiers';

/**
 * Make a model, in 3D: a photo, a drawing or a few sides of one thing turned into a shape with its colors, on this
 * computer (crates/mobius-host/src/apps/three_d/model_make.rs). Words, or a change to the picture, first become a picture. The takes
 * stay with the scene's files until one is kept or they are discarded.
 */
export const SIDES = [{ value: 'front', label: 'Front' }, { value: 'left', label: 'Left' }, { value: 'back', label: 'Back' }, { value: 'right', label: 'Right' }] as const;
export type Side = (typeof SIDES)[number]['value'];
export interface SidePicture { id: number; dataUrl: string; name: string; side: Side }
export const DETAILS = [{ value: 'quick', label: 'Quick' }, { value: 'fine', label: 'Fine' }, { value: 'finest', label: 'Finest' }] as const;
export type Detail = (typeof DETAILS)[number]['value'];
export interface ModelForm { from: 'picture' | 'words'; pictures: SidePicture[]; words: string; change: string; detail: Detail; bones: boolean; few: boolean }
const BLANK: ModelForm = { from: 'picture', pictures: [], words: '', change: '', detail: 'fine', bones: false, few: false };
const FORMS = new Map<string, ModelForm>();

/** What is asked of the picture maker: one whole thing, seen well enough to be made in the round. */
export const drawFrom = (words: string): string => `${words.trim()}\nOne thing only, all of it in the picture, seen from the front and a little to one side, on a plain white background, in soft even light, without shadows, words or frames.`;
export const drawChange = (words: string): string => `Change the picture given like this: ${words.trim()}\nKeep everything else about it as it is: the same thing, the same colors and the same view. All of it in the picture, on a plain white background, without words or frames.`;
/** A picture's file name as a name for what it shows. */
export const thingName = (file: string): string => { const t = file.replace(/\.[a-z0-9]{2,5}$/i, '').replace(/[_]+/g, ' ').trim().slice(0, 60); return !t || /^(img|dsc|image|picture|screenshot|pasted)?[\s\d-]*$/i.test(t) ? 'Model' : t[0]!.toUpperCase() + t.slice(1); };
/** The side the next picture most likely shows. */
export const nextSide = (had: readonly SidePicture[]): Side => (['front', 'back', 'left', 'right'] as const).find((s) => !had.some((p) => p.side === s)) ?? 'front';

/** A model read from its file, standing on the ground in the middle of nothing, its pictures as `data:` addresses. */
export interface MadeModel { objects: SceneObject[]; pictures: PictureBytes[]; size: Vec3 }
const base64 = (bytes: Uint8Array): string => { let bin = ''; for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(bin); };
export const dataUrlOf = (p: PictureBytes): string => `data:${p.mime};base64,${base64(p.bytes)}`;

/** How tall something that walks is made, and how long the longest side of anything else is, in metres. */
const TALL = 1.7, LONG = 1;
/**
 * The objects of a made model: put on the ground, at a size a person would expect, its picture on it. `finish` is how
 * rough and how much of a metal it is on the whole: 3D keeps one of each for an object, where the file has a picture.
 */
export function standing(bytes: Uint8Array, name: string, bones: boolean, finish: (picture: PictureBytes, uvs: readonly number[]) => { rough: number; metal: number } | null = () => null): MadeModel {
  const got = fromGltf(bytes, []), objects = got.objects.filter((o) => o.kind === 'mesh' && o.mesh);
  if (!objects.length) throw new Error('What was made has no shape in it. Make it again.');
  const boxes = objects.map((o) => worldBox(o, shapeOf(o))), min = [0, 1, 2].map((k) => Math.min(...boxes.map((b) => b.min[k]!))) as Vec3, max = [0, 1, 2].map((k) => Math.max(...boxes.map((b) => b.max[k]!))) as Vec3;
  const size = max.map((v, k) => v - min[k]!) as Vec3, by = (bones ? TALL / (size[2] || 1) : LONG / (Math.max(...size) || 1));
  const from: Vec3 = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, min[2]], r = (v: number) => Math.round(v * 1e4) / 1e4;
  objects.forEach((o, i) => {
    o.name = objects.length > 1 ? `${name} ${i + 1}` : name;
    o.at = o.at.map((v, k) => r((v - from[k]!) * by)) as Vec3;
    o.mesh = { ...o.mesh!, positions: o.mesh!.positions.map((v) => r(v * by)) };
    const f = got.finishes.find((x) => x.id === o.id);
    if (o.material) {
      const known = f && o.mesh.uvs ? finish(f.picture, o.mesh.uvs) : null;
      Object.assign(o.material, known ?? (f ? { rough: 0.6, metal: 0 } : {}));
      for (const k of PICTURED) {
        const at = o.material[k]?.startsWith(GLTF_PICTURE) ? Number(o.material[k].slice(GLTF_PICTURE.length)) : -1;
        if (at >= 0 && got.pictures[at]) o.material[k] = dataUrlOf(got.pictures[at]); else delete o.material[k];
      }
    }
  });
  return { objects, pictures: got.pictures, size: size.map((v) => v * by) as Vec3 };
}

/** The middle of what a roughness and metal picture says where a shape's corners use it (green is rough, blue is metal). */
export async function finishOf(picture: PictureBytes): Promise<(uvs: readonly number[]) => { rough: number; metal: number }> {
  const SIZE = 256, img = await createImageBitmap(new Blob([picture.bytes as BlobPart], { type: picture.mime })), c = document.createElement('canvas');
  c.width = SIZE; c.height = SIZE;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(img, 0, 0, SIZE, SIZE);
  img.close();
  return meanFinish(g.getImageData(0, 0, SIZE, SIZE).data, SIZE);
}
export const meanFinish = (data: ArrayLike<number>, size: number) => (uvs: readonly number[]): { rough: number; metal: number } => {
  let rough = 0, metal = 0, n = 0;
  const px = (v: number) => Math.min(size - 1, Math.max(0, Math.floor((v - Math.floor(v)) * size)));
  for (let i = 0; i + 1 < uvs.length; i += 2) { const at = (px(uvs[i + 1]!) * size + px(uvs[i]!)) * 4; rough += data[at + 1]!; metal += data[at + 2]!; n++; }
  const r = (v: number) => Math.round((v / 255 / (n || 1)) * 100) / 100;
  return n ? { rough: r(rough), metal: r(metal) } : { rough: 0.6, metal: 0 };
};

/** A made model put at a place in a scene, as new objects of it; with bones, as a character. `refs` are its pictures once kept. */
export function intoScene(made: MadeModel, name: string, at: Vec3, bones: boolean, existing: readonly SceneObject[], refs: ReadonlyMap<string, string> | null = null): { objects: SceneObject[]; character: Character | null } {
  const all = [...existing], groups = existing.flatMap((o) => (o.group ? [{ name: o.group } as SceneObject] : [])), group = bones || made.objects.length > 1 ? freshName([...all, ...groups], name) : null;
  const objects = made.objects.map((o) => {
    const material = o.material && { ...o.material };
    if (refs && material) for (const k of PICTURED) { const kept = refs.get(material[k] ?? ''); if (kept) material[k] = kept; else delete material[k]; }
    const next: SceneObject = { ...o, id: freshId(all), name: freshName(all, o.name), at: o.at.map((v, k) => Math.round((v + at[k]!) * 1e4) / 1e4) as Vec3, ...(material ? { material } : {}), ...(group ? { group } : {}) };
    all.push(next);
    return next;
  });
  return { objects, character: bones && group ? { name: group, joints: joinedTo(guessFor(objects), (p) => p), moves: [], poses: [] } : null };
}

/** A scene with nothing but the model in it, for its small picture. */
export const aloneScene = (made: MadeModel): SceneDoc => ({ version: 1, world: { colour: '#c9c4bc', strength: 1 }, objects: [...made.objects, { id: 'sun', name: 'Sun', kind: 'light', at: [2, -3, 5], turn: [35, 10, 25], scale: [1, 1, 1], light: { type: 'sun', power: 3, colour: '#ffffff' } }] } as SceneDoc);

const nameOf = (t: ModelTake): string => t.words.trim() || 'Model';

export function useModels(path: string | null) {
  const api = window.mobius.scene;
  const [form, setFormNow] = useState<ModelForm>(BLANK);
  const [takes, setTakes] = useState<ModelTake[]>([]);
  const [shown, setShown] = useState<string | null>(null);
  const [made, setMade] = useState<ReadonlyMap<string, MadeModel>>(new Map());
  const [problem, setProblem] = useState('');
  /** What Make is doing before the model itself is on its way. */
  const [step, setStep] = useState<'drawing' | 'starting' | null>(null);
  /** What makes pictures here, and the one chosen: the same as in Photo and in Settings. */
  const [painters, setPainters] = useState<ImageModelChoice[]>([]);
  const [drawsWith, setDrawsWith] = useState<ImageModelChoice | null | undefined>(undefined);
  const now = useRef(path), waiting = useRef(new Set<string>()), reading = useRef(new Set<string>());
  now.current = path;

  const setForm = useCallback((change: Partial<ModelForm>) => setFormNow((f) => { const next = { ...f, ...change }; if (now.current) FORMS.set(now.current, next); return next; }), []);
  const load = useCallback(async () => {
    const of = now.current, got = of ? await api?.takes?.(of).catch(() => null) : null;
    if (of !== now.current) return;
    const list = got && !isNotesFailure(got) ? (got.takes as (ModelTake | { kind?: undefined })[]).filter((t): t is ModelTake => t.kind === 'model') : [];
    setTakes(list);
    // One that was seen being made is shown as it arrives.
    const done = list.find((t) => t.state === 'made' && waiting.current.has(t.id));
    waiting.current = new Set(list.filter((t) => t.state === 'making').map((t) => t.id));
    if (done) setShown(done.id); else setShown((s) => (list.some((t) => t.id === s) ? s : null));
  }, [api]);
  useEffect(() => {
    waiting.current = new Set();
    setShown(null);
    setMade(new Map());
    setProblem('');
    setFormNow((path && FORMS.get(path)) || BLANK);
    void load();
    return api?.onShots?.((c) => { if (c.path === now.current) void load(); });
  }, [path, load, api]);
  // Each made model is read once, for its small picture and to stand in the scene.
  useEffect(() => {
    for (const t of takes) {
      if (!path || t.state !== 'made' || !t.clip || made.has(t.id) || reading.current.has(`${path}\n${t.id}`)) continue;
      reading.current.add(`${path}\n${t.id}`);
      void (async () => {
        const got = await api?.modelFile?.(path, t.clip!);
        if (!got || isNotesFailure(got)) throw new Error(got?.message ?? 'The model could not be read.');
        const bytes = Uint8Array.from(atob(got.base64), (c) => c.charCodeAt(0));
        // How rough it is has to be read from a picture first, which takes a moment.
        const looks = new Map<PictureBytes, Awaited<ReturnType<typeof finishOf>>>(), wanted: PictureBytes[] = [];
        standing(bytes, nameOf(t), t.bones, (p) => { wanted.push(p); return null; });
        for (const p of wanted) { const f = await finishOf(p).catch(() => null); if (f) looks.set(p, f); }
        let i = 0;
        const model = standing(bytes, nameOf(t), t.bones, (_, uvs) => looks.get(wanted[i++]!)?.(uvs) ?? null);
        if (now.current === path) setMade((m) => new Map(m).set(t.id, model));
      })().catch((e: Error) => { if (now.current === path) setProblem(e.message); }).finally(() => reading.current.delete(`${path}\n${t.id}`));
    }
  }, [takes, path, api]); // eslint-disable-line react-hooks/exhaustive-deps
  const loadDraws = useCallback(async () => { const got = await window.mobius.providers?.imageModels?.().catch(() => null); setPainters(got?.choices ?? []); setDrawsWith(got?.choices.find((c) => modelKey(c) === got.chosen) ?? null); return got; }, []);
  const drawWith = useCallback(async (key: string) => {
    const [gateway, model] = key.split('|'), done = await window.mobius.providers?.useImages?.(gateway!, model!).catch((e: Error) => ({ ok: false as const, error: e.message }));
    setProblem(done?.ok ? '' : done?.error ?? 'That cannot be set here.');
    await loadDraws();
  }, [loadDraws]);
  /** Making pictures on this computer has just been set up: it is used, unless something else was chosen. */
  const drawHere = useCallback(async () => { const got = await loadDraws(), free = got?.choices.find((c) => c.gateway === HERE); if (free && !got?.chosen) await drawWith(modelKey(free)); }, [loadDraws, drawWith]);
  useEffect(() => { void loadDraws(); return window.mobius.providers?.onChanged(() => void loadDraws()); }, [loadDraws]);
  const device = useDeviceMaker('models');

  /** Whether a picture has to be made before the model: from words, or from a picture with something to change. */
  const draws = form.from === 'words' || !!form.change.trim();
  const make = useCallback(async () => {
    const of = path;
    if (!of || !api?.makeModel) { setProblem('Making a model needs the Mobius app.'); return; }
    setProblem('');
    const say = (m: string) => { if (of === now.current) setProblem(m); };
    let pictures = form.pictures, name = form.from === 'words' ? form.words.trim().slice(0, 40).replace(/[.,;:\s]+$/, '') : thingName(form.pictures[0]?.name ?? '');
    name = (name[0]?.toUpperCase() ?? '') + name.slice(1);
    try {
      if (draws) {
        setStep('drawing');
        const photos = window.mobius.photos;
        if (!photos?.make) throw new Error('Making a picture needs the Mobius app.');
        const got = await photos.make(form.from === 'words' ? drawFrom(form.words) : drawChange(form.change), 'square', form.from === 'words' ? [] : [form.pictures[0]!.dataUrl]);
        if (!got.ok) throw new Error(got.message);
        const read = await photos.read(got.path);
        if (isNotesFailure(read)) throw new Error(read.message);
        // It takes the place of what was asked for, so another take does not draw it again. A change was to one side only.
        pictures = [{ id: Date.now(), dataUrl: read.dataUrl, name: `${name}.png`, side: 'front' }];
        if (of === now.current) setForm({ from: 'picture', pictures, change: '' });
      }
      setStep('starting');
      const got = await api.makeModel(of, { pictures: pictures.map((p) => ({ dataUrl: p.dataUrl, side: p.side })), name, detail: form.detail, few: form.few, bones: form.bones });
      if (isNotesFailure(got)) throw new Error(got.message);
      if (of === now.current) { waiting.current.add(got.take.id); await load(); }
    } catch (e) { say(e instanceof Error ? e.message : 'The model could not be made.'); }
    setStep(null);
  }, [api, path, form, draws, load, setForm]);
  const forget = useCallback(async (id: string) => {
    if (!path) return;
    const got = await api?.forgetTake?.(path, id);
    if (got && !got.ok) setProblem(got.message);
    await load();
  }, [api, path, load]);
  const take = takes.find((t) => t.id === shown && t.state === 'made') ?? null, model = take && made.get(take.id);
  /** The one standing in the scene until it is kept. */
  const trial = useMemo(() => (take && model ? { take, model, name: nameOf(take) } : null), [take, model]);
  return { form, setForm, takes, made, shown, show: setShown, trial, problem, setProblem, step, draws, drawsWith, painters, drawWith, drawHere, device, make, forget };
}
export type ModelsState = ReturnType<typeof useModels>;
