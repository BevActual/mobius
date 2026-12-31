import { fileNamed, pictureFile } from '../../common/between/handing';
import { geometryOf, type SceneDoc } from '../3d/scene-format';
import { toGlb } from '../3d/scene-gltf';
import { PICTURE, SceneRenderer, cameraFrame, geometryCache, throughCamera } from '../3d/scene-view';
import { atHour } from './rooms-day';
import { parseHome } from './rooms-format';
import { toScene } from './rooms-scene';
import { surfacePicture } from './rooms-surfaces';

/* A home as other apps are given it ("Use in…"): a picture or a shape. */

/** A surface's picture as a PNG file. */
export function surfaceBytes(ref: string): Uint8Array | null {
  const url = surfacePicture(ref)?.toDataURL('image/png');
  return url ? Uint8Array.from(atob(url.slice(url.indexOf(',') + 1)), (c) => c.charCodeAt(0)) : null;
}
/** The home as one glTF file (.glb), with its surfaces inside. */
export const homeGlb = (doc: SceneDoc, title: string): Uint8Array =>
  toGlb(doc, geometryCache(geometryOf), title, (ref) => { const got = surfaceBytes(ref); return got && { mime: 'image/png', bytes: got }; });
export const homeShape = async (doc: SceneDoc, title: string): Promise<File> =>
  new File([homeGlb(doc, title) as Uint8Array<ArrayBuffer>], fileNamed(title, 'glb', 'Home'), { type: 'model/gltf-binary' });

/** The home from the south-west, by day. */
export async function homePicture(doc: SceneDoc, title: string, hour = 10): Promise<File> {
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = PICTURE;
  let r: SceneRenderer;
  try { r = new SceneRenderer(canvas); } catch { throw new Error('This computer could not draw in 3D here (WebGL is off).'); }
  try {
    const camera = doc.objects.find((o) => o.kind === 'camera')!;
    r.look = 'lit'; r.clean = true; r.pictures = surfacePicture;
    r.draw(atHour(doc, hour), geometryCache(geometryOf), throughCamera(camera), cameraFrame(camera.camera?.lens ?? 35, ...PICTURE).fov, PICTURE);
    return await pictureFile(canvas, title);
  } finally { r.dispose(); }
}

/** A home as its file has it, in 3D. */
export function homeScene(text: string): SceneDoc {
  const read = parseHome(text);
  if ('problem' in read) throw new Error(read.problem);
  return toScene(read.home);
}
