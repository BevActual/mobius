/**
 * What the Rendered look is asked for: a scene and an eye go in, and a picture that grows cleaner comes out
 * (scene-trace-gl.ts draws it). The view, a finished picture and a film all go through here, so they look the same.
 */
import { FOV, eyeOf, rayAt, type Camera } from '../cad/cad-view';
import { fineGeometryOf, type Geometry, type SceneDoc, type SceneObject, type Vec3 } from './scene-format';
import { activeModifiers, shapeOf } from './scene-modifiers';
import { mistOf } from './scene-places';
import { fallsNumbers, lightAround, lightOnFalls } from './scene-weather';
import { clearOf, focusOf, partsOf, skyPicture, sunOf, traceFinish, traceLights, traceMaterials, traceScene, type Shapes, type Traced } from './scene-trace';
import type { TraceAnswer, TraceAsk } from './scene-trace.worker';
import { laid } from './scene-lay';
import { SceneTracer } from './scene-trace-gl';
import { cameraFrame, geometryKey, throughCamera } from './scene-view';

/** An object's shape for the Rendered look: round things rounder than the plain looks need them. */
export const renderShape = (o: SceneObject): Geometry | null => { if (activeModifiers(o).length) return shapeOf(o); const g = fineGeometryOf(o); return g && o.material?.made ? laid(g, o, o.material.made.metres) : g; };
/** A picture's own number: one that came later for the same address is another. */
const numbers = new WeakMap<object, number>();
let counted = 0;
const numberOf = (image: object | null): number => { if (!image) return 0; let n = numbers.get(image); if (!n) numbers.set(image, (n = counted += 1)); return n; };

const solid = (o: SceneObject) => !o.hidden && o.kind !== 'light' && o.kind !== 'camera';
/** What the shapes depend on: while this is the same, only colors, finishes and what glows can differ. */
export const shapesKey = (doc: SceneDoc): string => JSON.stringify(doc.objects.filter(solid).map((o) => {
  return [o.id, geometryKey(o), o.at, o.turn, o.scale, clearOf(o), o.copies?.key];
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
    const { parts, shapes, crowds } = partsOf(doc, geometry);
    this.worker.postMessage({ parts, crowds, shapes: [...shapes].filter(([k]) => !this.sent.has(k)) } satisfies TraceAsk);
    this.sent = new Set(shapes.keys());
  }
  stop() { this.worker.terminate(); }
}

export class SceneRender {
  readonly tracer: SceneTracer;
  private keys = { shapes: '', stuff: '', lights: '', sky: '', pictures: '', eye: '' };
  private traced: Traced | null = null;
  /** The objects a picture `alone` is of; null for all of them. */
  only: ReadonlySet<string> | null = null;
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
    this.traced = { ...shapes, ...traceFinish(doc, shapes, this.only) };
    this.tracer.setShapes(this.traced);
    this.keys = { ...this.keys, shapes: key, stuff: stuffKey(doc) + (this.only ? [...this.only].join() : ''), eye: '' };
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
    const stuff = stuffKey(doc) + (this.only ? [...this.only].join() : ''), lights = lightsKey(doc);
    const settled = shapes === k.shapes && this.traced !== null;
    this.waiting = false;
    if (!settled && this.helper) { this.waiting = true; if (!this.asked) { this.helper.ask(doc, geometry); this.asked = { doc, shapes }; if (!this.traced) this.tracer.expect(traceMaterials(doc).materials, doc.objects.some((o) => solid(o) && o.copies)); } }
    else if (!settled) this.take(traceScene(doc, geometry), doc, shapes);
    else if (stuff !== k.stuff) { this.traced = { ...this.traced!, ...traceFinish(doc, this.traced!, this.only) }; T.setStuff(this.traced); this.keys.stuff = stuff; }
    if (lights !== k.lights) { const l = traceLights(doc); T.setLights(l.lights, l.count); this.keys.lights = lights; }
    const kind = doc.world.sky ?? 'plain', sun = sunOf(doc), w = doc.world, sky = JSON.stringify([{ ...w, falls: undefined, second: undefined }, kind === 'day' ? sun : 0]);
    if (sky !== k.sky) {
      T.setSky(skyPicture(w, sun), ({ plain: 0, studio: 1, day: 2 } as const)[kind], lightAround(w), mistOf(w));
      this.keys.sky = sky;
    }
    T.falls = w.falls ? { numbers: fallsNumbers(w, 0), light: lightOnFalls(w) } : null;
    if (!this.traced) return false;
    const images = this.traced.pictures.map(pictures), holes = this.traced.pictures.map((ref) => doc.objects.some((o) => o.material?.cut && o.material.texture === ref)), have = this.traced.pictures.map((ref, i) => `${ref} ${numberOf(images[i] ?? null)} ${holes[i] ? 1 : 0}`).join('\n');
    if (have !== k.pictures) { T.setPictures(images as (CanvasImageSource | null)[], holes); this.keys.pictures = have; }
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

/** Into how many moments the time the shutter is open is cut, for what moves. */
const MOMENTS = 12;
/** What is in front while the shutter is open: `u` from -0.5 to 0.5 of the time from one frame to the next. */
export type Moment = (u: number) => { doc: SceneDoc; camera: SceneObject | null };

/** Pictures through a camera, one after another (a film's frames), each `samples` deep. */
export class PictureMaker {
  readonly canvas = document.createElement('canvas');
  private render = new SceneRender(this.canvas);
  constructor(private size: [number, number], private samples: number, private geometry: (o: SceneObject) => Geometry | null, private pictures: Pictures) {}
  /** `moment`, with a camera that blurs what moves, says how the scene stands a little before and after. */
  async take(doc: SceneDoc, camera: SceneObject | null, view: { cam: Camera; fov: number }, signal: AbortSignal, progress: (u: number) => void = () => undefined, lens: SceneObject['camera'] | null = null, moment: Moment | null = null): Promise<HTMLCanvasElement> {
    const [w, h] = this.size, r = this.render, n = this.samples;
    r.put(doc, this.geometry, this.pictures);
    while (!r.ready) { if (signal.aborted) throw stopped(); await breath(); }
    const from = (c: SceneObject | null) => r.from(c ? throughCamera(c) : view.cam, c ? cameraFrame(c.camera?.lens ?? 50, w, h).fov : view.fov, w, h, c?.camera ?? lens);
    from(camera);
    r.tracer.restart();
    const open = camera?.camera?.shutter ?? 0, times = moment && open > 0 ? Math.min(MOMENTS, n) : 1;
    try {
      for (let k = 0; k < times; k++) {
        // Each moment adds its share of the light to the same picture.
        if (times > 1) { const now = moment!(((k + 0.5) / times - 0.5) * open); r.put(now.doc, this.geometry, this.pictures); from(now.camera ?? camera); r.tracer.held = true; }
        const enough = Math.ceil((n * (k + 1)) / times);
        for (;;) {
          if (signal.aborted) throw stopped();
          if (r.tracer.lost) throw new Error('The graphics card stopped the picture. Try again.');
          if (r.tracer.step('picture', w, h, enough) >= enough) break;
          progress(r.tracer.progress('picture') / n);
          await breath();
        }
      }
    } finally { r.tracer.held = false; }
    r.tracer.show('picture');
    return this.canvas;
  }
  /**
   * What is there (or `only` those objects, lit and shaded by the rest) with nothing behind it, on a see-through
   * ground, and how far off it is: white is nearest, black is where nothing is. Both are as large as the picture, so
   * they lie over it exactly.
   */
  async layers(only: ReadonlySet<string> | null, ...asked: Parameters<PictureMaker['take']>): Promise<{ alone: HTMLCanvasElement; depth: HTMLCanvasElement }> {
    const T = this.render.tracer, [w, h] = this.size;
    T.alone = true; this.render.only = only;
    try {
      const made = await this.take(...asked), at = T.standing('picture');
      if (!at) throw new Error('The picture could not be made.');
      const sheet = () => { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d', { willReadFrequently: true })!] as const; };
      const [alone, a] = sheet(), [depth, d] = sheet();
      a.drawImage(made, 0, 0);
      const image = a.getImageData(0, 0, w, h), grey = d.createImageData(w, h), near = nearness(at.far, at.cover);
      for (let i = 0; i < w * h; i++) {
        image.data[i * 4 + 3] = Math.round(255 * at.cover[i]!);
        grey.data[i * 4] = grey.data[i * 4 + 1] = grey.data[i * 4 + 2] = near[i]!; grey.data[i * 4 + 3] = 255;
      }
      a.putImageData(image, 0, 0); d.putImageData(grey, 0, 0);
      return { alone, depth };
    } finally { T.alone = false; this.render.only = null; }
  }
  dispose() { this.render.dispose(); }
}
/** How near each pixel is as a grey, 255 the nearest: evenly by one over the distance, as the eye and a lens have it, and never quite 0 where something is. */
export function nearness(far: Float32Array, cover: Float32Array): Uint8ClampedArray {
  let lo = Infinity, hi = 0;
  for (let i = 0; i < far.length; i++) if (cover[i]! > 0.5 && far[i]! > 0) { lo = Math.min(lo, far[i]!); hi = Math.max(hi, far[i]!); }
  const out = new Uint8ClampedArray(far.length), a = 1 / lo, b = 1 / hi;
  for (let i = 0; i < far.length; i++) if (cover[i]! > 0 && far[i]! > 0) out[i] = 20 + 235 * (a - b > 1e-9 ? Math.min(1, Math.max(0, (1 / far[i]! - b) / (a - b))) : 1);
  return out;
}
