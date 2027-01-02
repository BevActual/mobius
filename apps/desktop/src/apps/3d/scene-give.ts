import { isNotesFailure } from '@mobius/shared';
import { fileNamed, madeFile, pictureFile, type Making } from '../../common/between/handing';
import { bytesOf } from '../../common/media/bytes-of';
import { loadPictures } from '../video/motion/motion-render';
import { DEFAULT_ANIMATION, posedScene } from './scene-anim';
import { bakeSurfaces } from './scene-bake';
import { keptHanging } from './scene-cloth';
import { fallen, keptAsKeys } from './scene-falls';
import { filmSeconds, recordScene } from './scene-film';
import { parseScene, picturesOf, type SceneDoc } from './scene-format';
import type { ForGame } from './scene-game';
import { toGlb, type PictureBytes } from './scene-gltf';
import { drawScene, sceneCamera } from './scene-look';
import { shapeOf } from './scene-modifiers';
import { movesReady } from './scene-moves';
import { asPng, ourPicture, peopleIn } from './scene-people';
import { grownScene } from './scene-places';
import { solidsReady } from './scene-solids';
import { geometryCache, PICTURE } from './scene-view';
import { madeWorlds } from './scene-worlds';

/* A scene as other apps are given it ("Use in…"): a picture, a film or a shape. */

/** The scene as a picture for another app ("Use in…"): through its camera, or from its corner when it has none, lit. */
export async function scenePicture(path: string, doc: SceneDoc, title: string): Promise<File> {
  const canvas = await drawScene(path, doc, [PICTURE[0], PICTURE[1]], [sceneCamera(doc) ? 'camera' : '3d'], 'lit');
  if (!canvas) throw new Error(`There is nothing to see in “${title}” yet.`);
  return pictureFile(canvas, title);
}

/** A scene as its file has it, ready to be drawn. */
export async function sceneOf(path: string): Promise<SceneDoc> {
  const got = await window.mobius.scene?.read(path);
  if (!got || isNotesFailure(got)) throw new Error(got?.message || 'The scene could not be read.');
  await peopleIn(got.content);
  return parseScene(got.content);
}

/** The scene's animation, filmed through its camera, lit. */
export async function filmScene(path: string, doc: SceneDoc, { progress, signal }: Making, size?: [number, number]): Promise<{ blob: Blob; ext: string; seconds: number; camera: string }> {
  const camera = doc.objects.find((o) => o.id === doc.camera) ?? doc.objects.find((o) => o.kind === 'camera');
  if (!camera) throw new Error('The scene has no camera to film it through.');
  // Shapes joined or cut and places made by rule are worked out first, and so is where what falls has got to in each frame.
  await solidsReady(doc);
  const urls: Record<string, string> = {};
  for (const ref of new Set(madeWorlds(doc).objects.flatMap((o) => (picturesOf(o.material))))) {
    const ours = await ourPicture(ref), got = ours ? { dataUrl: ours } : await window.mobius.scene?.asset?.(path, ref).catch(() => null);
    if (got && !isNotesFailure(got)) urls[ref] = got.dataUrl;
  }
  const pictures = await loadPictures(urls), anim = doc.animation ?? DEFAULT_ANIMATION;
  const film = await recordScene(await fallen(doc), anim, camera, geometryCache(shapeOf), progress, signal, (ref) => pictures.get(ref) ?? null, 'lit', ...(size ? [size] as const : []));
  return { ...film, seconds: filmSeconds(anim), camera: camera.id };
}
export async function sceneFilm(path: string, doc: SceneDoc, title: string, how: Making): Promise<File> {
  const film = await filmScene(path, doc, how);
  return madeFile(film.blob, title, film.ext);
}

/** The scene as one glTF file (.glb), as it stands at `frame`; what moves by keys goes on moving. With `game`, its people bring
 *  each move as an animation by its name, and its shapes a lighter copy when asked (scene-game.ts). */
export async function sceneGlb(path: string, doc: SceneDoc, title: string, frame = doc.animation?.start ?? DEFAULT_ANIMATION.start, game: ForGame | null = null): Promise<Uint8Array> {
  if (!doc.objects.some((o) => !o.hidden)) throw new Error('Add an object first: there is nothing in it yet.');
  await solidsReady(doc);
  if (game && doc.characters?.length) await movesReady();
  // Characters go out as they were built, with their bones, their weights and every frame of what they do.
  const run = keptAsKeys(await fallen(doc)), geometry = geometryCache(shapeOf), goes = grownScene(posedScene(keptHanging(run, run.run, frame), frame, true));
  // The pictures materials show, read from the scene's files to go inside the file.
  const kept = new Map<string, PictureBytes>(), holed = new Set(goes.objects.flatMap((o) => (o.material?.cut ? picturesOf(o.material) : [])));
  for (const ref of new Set(goes.objects.flatMap((o) => (o.hidden ? [] : picturesOf(o.material))))) {
    const ours = await ourPicture(ref, true), got = await (ours ? (ours.startsWith('data:image/jpeg') && !(game && ref.startsWith('people:')) ? Promise.resolve({ dataUrl: ours }) : game && ref.startsWith('people:') ? asPng(ours, ref.includes('face') && !holed.has(ref) ? 2048 : 1024, !holed.has(ref)) : asPng(ours)) : window.mobius.scene?.asset?.(path, ref))?.catch(() => null);
    if (!got || isNotesFailure(got)) continue;
    const m = /^data:([^;,]*)[^,]*;base64,(.*)$/.exec(got.dataUrl);
    if (m) kept.set(ref, { mime: m[1]!, bytes: bytesOf(m[2]!) });
  }
  // Wood, brick and the rest become pictures, so they look the same there.
  return toGlb(goes, geometry, title, (ref) => kept.get(ref) ?? null, await bakeSurfaces(goes, geometry), game);
}
export const sceneShape = async (path: string, doc: SceneDoc, title: string, frame?: number): Promise<File> =>
  new File([await sceneGlb(path, doc, title, frame) as Uint8Array<ArrayBuffer>], fileNamed(title, 'glb', 'Scene'), { type: 'model/gltf-binary' });
