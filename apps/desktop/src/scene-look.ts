/**
 * A scene drawn off screen from its file, once: for its cover in the lists, and for Mobius to see what it built
 * (`scene.look`, crates/mobius-host/src/scene_tools.rs).
 */
import { isNotesFailure } from '@mobius/shared';
import { FOV, VIEWS, framing, type ViewName } from './cad-view';
import { parseScene, worldBox, type SceneDoc, type SceneObject, type Vec3 } from './scene-format';
import { shapeOf } from './scene-modifiers';
import { solidProblem, solidsReady } from './scene-solids';
import { SceneRenderer, cameraFrame, geometryCache, throughCamera } from './scene-view';

/** The camera a scene's pictures are taken through. */
export const sceneCamera = (doc: SceneDoc): SceneObject | null => doc.objects.find((o) => o.id === doc.camera && o.kind === 'camera') ?? doc.objects.find((o) => o.kind === 'camera') ?? null;

const solid = (o: SceneObject) => !o.hidden && o.kind !== 'camera' && o.kind !== 'light';

async function texturesOf(path: string, doc: SceneDoc): Promise<Map<string, HTMLImageElement>> {
  const out = new Map<string, HTMLImageElement>();
  for (const ref of new Set(doc.objects.flatMap((o) => (solid(o) && o.material?.texture ? [o.material.texture] : [])))) {
    const got = await window.mobius.scene?.asset?.(path, ref).catch(() => null);
    if (!got || isNotesFailure(got)) continue;
    const img = await new Promise<HTMLImageElement | null>((done) => { const i = new Image(); i.onload = () => done(i); i.onerror = () => done(null); i.src = got.dataUrl; });
    if (img) out.set(ref, img);
  }
  return out;
}

/**
 * The scene from each of `views` ("camera": through its own), side by side two to a row, each `size` large; null when
 * there is nothing in it to see. `within`: what the scene becomes, whose edges it is framed to, so it stays still as it
 * grows (The making of).
 */
export async function drawScene(path: string, doc: SceneDoc, size: [number, number], views: readonly (ViewName | 'camera')[], look: 'lit' | 'solid', within = doc): Promise<HTMLCanvasElement | null> {
  const things = doc.objects.filter(solid);
  if (!things.length) return null;
  await solidsReady(doc);
  if (within !== doc) await solidsReady(within);
  const textures = await texturesOf(path, doc), geometry = geometryCache(shapeOf);
  const boxes = within.objects.filter(solid).map((o) => worldBox(o, geometry(o))), own = sceneCamera(doc);
  const edge = (pick: (...of: number[]) => number, side: 'min' | 'max') => [0, 1, 2].map((k) => pick(...boxes.map((b) => b[side][k]!))) as Vec3;
  const min = edge(Math.min, 'min'), max = edge(Math.max, 'max');
  const out = document.createElement('canvas'), across = Math.min(2, views.length), gap = views.length > 1 ? 4 : 0;
  out.width = across * size[0] + (across - 1) * gap;
  out.height = Math.ceil(views.length / 2) * size[1] + (Math.ceil(views.length / 2) - 1) * gap;
  const canvas = document.createElement('canvas'), view = new SceneRenderer(canvas), page = out.getContext('2d')!;
  try {
    view.look = look;
    view.clean = true;
    view.pictures = (ref) => textures.get(ref) ?? null;
    views.forEach((name, i) => {
      const camera = name === 'camera' ? own : null;
      view.draw(doc, geometry, camera ? throughCamera(camera) : framing(min, max, VIEWS[name === 'camera' ? '3d' : name], size[0] / size[1], 0.5), camera ? cameraFrame(camera.camera?.lens ?? 50, ...size).fov : FOV, size);
      page.drawImage(canvas, (i % 2) * (size[0] + gap), Math.floor(i / 2) * (size[1] + gap));
    });
    return out;
  } finally {
    view.dispose();
    canvas.getContext('webgl')?.getExtension('WEBGL_lose_context')?.loseContext();
  }
}

/** Mobius's look at a scene: its picture, and what could not be drawn as the file asks. */
export async function lookAtScene(ask: { path: string; from: 'camera' | 'around'; look: 'lit' | 'solid' }): Promise<{ picture: string; notes: string[] } | { message: string }> {
  const got = await window.mobius.scene?.read(ask.path);
  if (!got || isNotesFailure(got)) return { message: got?.message || 'The scene could not be read.' };
  const doc = parseScene(got.content);
  const around = ask.from === 'around', noCamera = !around && !sceneCamera(doc);
  const canvas = await drawScene(ask.path, doc, around ? [640, 400] : [1280, 720], around ? ['3d', 'front', 'right', 'top'] : ['camera'], ask.look);
  if (!canvas) return { message: 'There is nothing in this scene to see yet: it has no shapes that are shown.' };
  const notes = doc.objects.flatMap((o) => { const why = solid(o) ? solidProblem(o) : null; return why ? [`${o.name} is drawn without its joins and cuts: ${why}`] : []; });
  if (noCamera) notes.unshift('The scene has no camera, so it is seen from a corner.');
  return { picture: canvas.toDataURL('image/jpeg', 0.9), notes };
}
