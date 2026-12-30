import { pictureFile } from '../../common/between/handing';
import type { SceneDoc } from './scene-format';
import { drawScene, sceneCamera } from './scene-look';
import { PICTURE } from './scene-view';

/** The scene as a picture for another app ("Use in…"): through its camera, or from its corner when it has none, lit. */
export async function scenePicture(path: string, doc: SceneDoc, title: string): Promise<File> {
  const canvas = await drawScene(path, doc, [PICTURE[0], PICTURE[1]], [sceneCamera(doc) ? 'camera' : '3d'], 'lit');
  if (!canvas) throw new Error(`There is nothing to see in “${title}” yet.`);
  return pictureFile(canvas, title);
}
