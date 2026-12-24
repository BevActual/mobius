/**
 * What the Rendered look is asked for: a scene and an eye go in, and a picture that grows cleaner comes out
 * (scene-trace-gl.ts draws it). The view, a finished picture and a film all go through here, so they look the same.
 */
import { FOV, eyeOf, rayAt, type Camera } from './cad-view';
import { fineGeometryOf, type Geometry, type SceneDoc, type SceneObject, type Vec3 } from './scene-format';
import { activeModifiers, shapeOf } from './scene-modifiers';
import { mistOf } from './scene-places';
import { focusOf, skyPicture, sunOf, traceLights, traceMaterials, traceScene, type Traced } from './scene-trace';
import { SceneTracer } from './scene-trace-gl';
import { cameraFrame, geometryKey, hex, linear, throughCamera } from './scene-view';

/** An object's shape for the Rendered look: round things rounder than the plain looks need them. */
export const renderShape = (o: SceneObject): Geometry | null => (activeModifiers(o).length ? shapeOf(o) : fineGeometryOf(o));

const solid = (o: SceneObject) => !o.hidden && o.kind !== 'light' && o.kind !== 'camera';
/** What the shapes and the light they give off depend on: while this is the same, only colors and finishes can differ. */
export const shapesKey = (doc: SceneDoc): string => JSON.stringify(doc.objects.filter(solid).map((o) => {
  const m = o.material;
  return [o.id, geometryKey(o), o.at, o.turn, o.scale, m?.texture, (m?.glass ?? 0) > 0.5, m?.cut, m?.emit ? [m.emit, m.colour] : 0];
}));
const stuffKey = (doc: SceneDoc): string => JSON.stringify(doc.objects.filter(solid).map((o) => o.material));
const lightsKey = (doc: SceneDoc): string => JSON.stringify(doc.objects.filter((o) => o.kind === 'light' && !o.hidden).map((o) => [o.at, o.turn, o.scale, o.light]));

export type Pictures = (ref: string) => TexImageSource | null;

export class SceneRender {
  readonly tracer: SceneTracer;
  private keys = { shapes: '', stuff: '', lights: '', sky: '', pictures: '', eye: '' };
  private traced: Traced | null = null;
  constructor(canvas: HTMLCanvasElement) { this.tracer = new SceneTracer(canvas); }
  get ready() { return this.tracer.ready; }

  /** The scene to show; only what differs from the last one is prepared again. */
  put(doc: SceneDoc, geometry: (o: SceneObject) => Geometry | null, pictures: Pictures) {
    const T = this.tracer, k = this.keys;
    const shapes = shapesKey(doc), stuff = stuffKey(doc), lights = lightsKey(doc);
    if (shapes !== k.shapes || !this.traced) { this.traced = traceScene(doc, geometry); T.setShapes(this.traced); this.keys = { ...k, shapes, stuff, eye: '' }; }
    else if (stuff !== k.stuff) { this.traced = { ...this.traced, ...traceMaterials(doc) }; T.setStuff(this.traced); this.keys.stuff = stuff; }
    if (lights !== k.lights) { const l = traceLights(doc); T.setLights(l.lights, l.count); this.keys.lights = lights; }
    const kind = doc.world.sky ?? 'plain', sun = sunOf(doc), w = doc.world, sky = JSON.stringify([w, kind === 'day' ? sun : 0]);
    if (sky !== k.sky) {
      T.setSky(skyPicture(kind, w.colour, w.strength, sun), ({ plain: 0, studio: 1, day: 2 } as const)[kind], linear(hex(w.colour)).map((v) => v * w.strength) as Vec3, mistOf(w));
      this.keys.sky = sky;
    }
    const images = this.traced.pictures.map(pictures), holes = this.traced.pictures.map((ref) => doc.objects.some((o) => o.material?.cut && o.material.texture === ref)), have = this.traced.pictures.map((ref, i) => `${ref}${images[i] ? 1 : 0}${holes[i] ? 1 : 0}`).join('\n');
    if (have !== k.pictures) { T.setPictures(images as (CanvasImageSource | null)[], holes); this.keys.pictures = have; }
  }

  /** Where it is seen from: a view `w` × `h`, with the lens and exposure of the camera looked through, if any. */
  from(cam: Camera, fov: number, w: number, h: number, camera: SceneObject['camera'] | null) {
    const key = JSON.stringify([cam, fov, w / h, camera?.fstop, camera?.focus, camera?.lens]);
    const exposure = 2 ** (camera?.exposure ?? 0);
    if (key === this.keys.eye) { this.tracer.eye.exposure = exposure; return; }
    const eye = eyeOf(cam), slope = Math.tan(fov / 2);
    const look = rayAt(cam, 1, 0, 0, FOV).d, right: Vec3 = [-Math.sin(cam.yaw), Math.cos(cam.yaw), 0];
    const up: Vec3 = [right[1] * look[2] - right[2] * look[1], right[2] * look[0] - right[0] * look[2], right[0] * look[1] - right[1] * look[0]];
    const open = camera?.fstop ? camera.lens / 1000 / camera.fstop : 0;
    this.tracer.eye = { eye, right, up, look, slope, open, focus: this.traced ? focusOf(camera ?? undefined, eye, look, this.traced) : 5, exposure };
    this.keys.eye = key;
    this.tracer.restart();
  }
  dispose() { this.tracer.dispose(); }
}

const stopped = () => new DOMException('Stopped', 'AbortError');
/** A moment for the window; while it cannot be seen, its frames stop, so the picture goes on by the clock. */
const breath = () => new Promise<void>((r) => { if (document.visibilityState === 'visible') { let went = false; const go = () => { if (!went) { went = true; r(); } }; requestAnimationFrame(go); window.setTimeout(go, 40); } else window.setTimeout(r, 4); });

/** Pictures through a camera, one after another (a film's frames), each `samples` deep. */
export class PictureMaker {
  readonly canvas = document.createElement('canvas');
  private render = new SceneRender(this.canvas);
  constructor(private size: [number, number], private samples: number, private geometry: (o: SceneObject) => Geometry | null, private pictures: Pictures) {}
  async take(doc: SceneDoc, camera: SceneObject | null, view: { cam: Camera; fov: number }, signal: AbortSignal, progress: (u: number) => void = () => undefined, lens: SceneObject['camera'] | null = null): Promise<HTMLCanvasElement> {
    const [w, h] = this.size, r = this.render, n = this.samples;
    r.put(doc, this.geometry, this.pictures);
    while (!r.ready) { if (signal.aborted) throw stopped(); await breath(); }
    r.from(camera ? throughCamera(camera) : view.cam, camera ? cameraFrame(camera.camera?.lens ?? 50, w, h).fov : view.fov, w, h, camera?.camera ?? lens);
    r.tracer.restart();
    for (;;) {
      if (signal.aborted) throw stopped();
      if (r.tracer.lost) throw new Error('The graphics card stopped the picture. Try again.');
      if (r.tracer.step('picture', w, h, n) >= n) break;
      progress(r.tracer.progress('picture') / n);
      await breath();
    }
    r.tracer.show('picture');
    return this.canvas;
  }
  dispose() { this.render.dispose(); }
}
