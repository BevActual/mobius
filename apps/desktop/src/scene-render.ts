/**
 * What the Rendered look is asked for: a scene and an eye go in, and a picture that grows cleaner comes out
 * (scene-trace-gl.ts draws it). The view, a finished picture and a film all go through here, so they look the same.
 */
import { FOV, eyeOf, rayAt, type Camera } from './cad-view';
import { fineGeometryOf, type Geometry, type SceneDoc, type SceneObject, type Vec3 } from './scene-format';
import { activeModifiers, shapeOf } from './scene-modifiers';
import { mistOf } from './scene-places';
import { focusOf, partsOf, skyPicture, sunOf, traceFinish, traceLights, traceScene, type Shapes, type Traced } from './scene-trace';
import type { TraceAnswer, TraceAsk } from './scene-trace.worker';
import { SceneTracer } from './scene-trace-gl';
import { cameraFrame, geometryKey, hex, linear, throughCamera } from './scene-view';

/** An object's shape for the Rendered look: round things rounder than the plain looks need them. */
export const renderShape = (o: SceneObject): Geometry | null => (activeModifiers(o).length ? shapeOf(o) : fineGeometryOf(o));

const solid = (o: SceneObject) => !o.hidden && o.kind !== 'light' && o.kind !== 'camera';
/** What the shapes depend on: while this is the same, only colors, finishes and what glows can differ. */
export const shapesKey = (doc: SceneDoc): string => JSON.stringify(doc.objects.filter(solid).map((o) => {
  return [o.id, geometryKey(o), o.at, o.turn, o.scale, (o.material?.glass ?? 0) > 0.5];
}));
const stuffKey = (doc: SceneDoc): string => JSON.stringify(doc.objects.filter(solid).map((o) => o.material));
const lightsKey = (doc: SceneDoc): string => JSON.stringify(doc.objects.filter((o) => o.kind === 'light' && !o.hidden).map((o) => [o.at, o.turn, o.scale, o.light]));

export type Pictures = (ref: string) => TexImageSource | null;

/** Shapes prepared beside the window, one scene at a time. */
class Beside {
  private worker = new Worker(new URL('./scene-trace.worker.ts', import.meta.url), { type: 'module' });
  /** The shapes the worker has. */
  private sent = new Set<string>();
  constructor(private answer: (a: TraceAnswer) => void) {
    this.worker.onmessage = (e: MessageEvent<TraceAnswer>) => this.answer(e.data);
    this.worker.onerror = (e) => { e.preventDefault(); this.answer({ problem: e.message }); };
  }
  ask(doc: SceneDoc, geometry: (o: SceneObject) => Geometry | null) {
    const { parts, shapes } = partsOf(doc, geometry);
    this.worker.postMessage({ parts, shapes: [...shapes].filter(([k]) => !this.sent.has(k)) } satisfies TraceAsk);
    this.sent = new Set(shapes.keys());
  }
  stop() { this.worker.terminate(); }
}

export class SceneRender {
  readonly tracer: SceneTracer;
  private keys = { shapes: '', stuff: '', lights: '', sky: '', pictures: '', eye: '' };
  private traced: Traced | null = null;
  private helper: Beside | null = null;
  /** The scene the helper is preparing, and what came of it. */
  private asked: { doc: SceneDoc; shapes: string } | null = null;
  private came: Shapes | null = null;
  /** `beside`: shapes are prepared beside the window, and `put` says whether they are in yet. */
  constructor(canvas: HTMLCanvasElement, beside = false) {
    this.tracer = new SceneTracer(canvas);
    if (!beside) return;
    try {
      this.helper = new Beside((a) => {
        if ('traced' in a) { this.came = a.traced; return; }
        // Without a helper the window does it itself.
        this.helper?.stop(); this.helper = null; this.asked = null;
      });
    } catch { this.helper = null; }
  }
  get ready() { return this.tracer.ready; }
  /** Whether `put` has something to go on with: shapes that came in, or a helper that failed. */
  get news() { return this.came !== null || (this.waiting && !this.asked); }
  private waiting = false;
  /** Whether there are shapes to draw, be they the last scene's. */
  get has() { return this.traced !== null; }

  private take(shapes: Shapes, doc: SceneDoc, key: string) {
    this.traced = { ...shapes, ...traceFinish(doc, shapes) };
    this.tracer.setShapes(this.traced);
    this.keys = { ...this.keys, shapes: key, stuff: stuffKey(doc), eye: '' };
  }

  /**
   * The scene to show; only what differs from the last one is prepared again. False while its shapes are still being
   * prepared: the last scene's are drawn until then, in the new one's light.
   */
  put(doc: SceneDoc, geometry: (o: SceneObject) => Geometry | null, pictures: Pictures): boolean {
    const shapes = shapesKey(doc);
    if (this.came && this.asked) {
      const { came, asked } = this;
      this.came = null; this.asked = null;
      // Back as it was meanwhile: what came is not needed.
      if (shapes !== this.keys.shapes) this.take(came, asked.doc, asked.shapes);
    }
    const T = this.tracer, k = this.keys;
    const stuff = stuffKey(doc), lights = lightsKey(doc);
    const settled = shapes === k.shapes && this.traced !== null;
    this.waiting = false;
    if (!settled && this.helper) { this.waiting = true; if (!this.asked) { this.helper.ask(doc, geometry); this.asked = { doc, shapes }; } }
    else if (!settled) this.take(traceScene(doc, geometry), doc, shapes);
    else if (stuff !== k.stuff) { this.traced = { ...this.traced!, ...traceFinish(doc, this.traced!) }; T.setStuff(this.traced); this.keys.stuff = stuff; }
    if (lights !== k.lights) { const l = traceLights(doc); T.setLights(l.lights, l.count); this.keys.lights = lights; }
    const kind = doc.world.sky ?? 'plain', sun = sunOf(doc), w = doc.world, sky = JSON.stringify([w, kind === 'day' ? sun : 0]);
    if (sky !== k.sky) {
      T.setSky(skyPicture(kind, w.colour, w.strength, sun), ({ plain: 0, studio: 1, day: 2 } as const)[kind], linear(hex(w.colour)).map((v) => v * w.strength) as Vec3, mistOf(w));
      this.keys.sky = sky;
    }
    if (!this.traced) return false;
    const images = this.traced.pictures.map(pictures), have = this.traced.pictures.map((ref, i) => `${ref}${images[i] ? 1 : 0}`).join('\n');
    if (have !== k.pictures) { T.setPictures(images as (CanvasImageSource | null)[]); this.keys.pictures = have; }
    return !this.waiting;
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
  dispose() { this.helper?.stop(); this.helper = null; this.tracer.dispose(); }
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
    while (!r.ready) { if (signal.aborted) throw stopped(); await breath(); }
    r.put(doc, this.geometry, this.pictures);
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
