/**
 * A film of the scene's animation (Blender's Render Animation, Ctrl+F12): every frame of its run drawn lit through
 * its camera at 1920 × 1080 on a canvas of its own,
 * and recorded as it plays, in real time, into a WebM or MP4; or, in the Rendered look, drawn frame by frame first.
 */
import { newRecorder, recordFilm, recorderReady, recorderSupports, SYSTEM_MP4, untilRecording, watchRecorder, wholeFilm, windowMakesMp4, windowRecorderSupports, type ExportFormat } from '../../common/media/video-export';
import { encodeFrames, framesHere, systemMp4 } from '../../common/media/system-mp4';
import { posedScene, type Animation } from './scene-anim';
import { PictureMaker, renderShape, type Moment } from './scene-render';
import { PICTURE, SceneRenderer, cameraFrame, geometryCache, throughCamera } from './scene-view';
import type { Geometry, SceneDoc, SceneObject } from './scene-format';

/** How long the film runs, in seconds: its frames at its frames a second. */
export const filmSeconds = (anim: Animation): number => (anim.end - anim.start + 1) / anim.fps;

/** The frame shown `seconds` into the film (part frames too, so the motion stays smooth while recording). */
export const frameAt = (anim: Animation, seconds: number): number => Math.min(anim.end, anim.start + seconds * anim.fps);

/** The scene a part of a frame before and after `frame`, for a camera that blurs what moves. */
export const momentOf = (doc: SceneDoc, frame: number, camera: string | undefined): Moment => (u) => { const at = posedScene(doc, frame + u); return { doc: at, camera: at.objects.find((o) => o.id === camera) ?? null }; };

/** How deep each frame of a rendered film goes: fewer than a still picture, which is looked at for longer. */
const FILM_SAMPLES = 64;
/** Where a film's frames are drawn while it is recorded. */
interface Stage { canvas: HTMLCanvasElement; drawAt: (frame: number) => void; dispose: () => void }

export async function recordScene(
  doc: SceneDoc, anim: Animation, camera: SceneObject, geometry: (o: SceneObject) => Geometry | null,
  progress: (u: number) => void, signal: AbortSignal, pictures: (ref: string) => TexImageSource | null = () => null, look: 'lit' | 'rendered' = 'lit',
  size: [number, number] = PICTURE,
): Promise<{ blob: Blob; ext: string }> {
  if (look === 'rendered') return rendered();
  // The system's MP4 writer, frame by frame (each frame drawn exactly, as fast as it is encoded), where the window
  // encodes H.264 itself; or where the window's recorder cannot make an MP4 (the shell then encodes each picture,
  // which is slow).
  const tried = systemMp4() !== null && (!windowMakesMp4() || (await framesHere(size[0], size[1], anim.fps)));
  const made = tried ? await encode().catch((e: unknown) => { if (e instanceof DOMException && e.name === 'AbortError') throw e; return null; }) : null;
  if (made) return { blob: made, ext: 'mp4' };
  const { film, format } = await recordFilm(tried ? windowRecorderSupports : recorderSupports, record);
  return { blob: film, ext: format.ext };
  /** Every frame drawn in the Rendered look, however long each takes, and only then played into the recorder where there is no writer that takes them one by one. */
  async function rendered(): Promise<{ blob: Blob; ext: string }> {
    const maker = new PictureMaker(size, FILM_SAMPLES, geometryCache(renderShape), pictures), count = anim.end - anim.start + 1;
    const copy = document.createElement('canvas');
    [copy.width, copy.height] = size;
    const g = copy.getContext('2d', { willReadFrequently: true })!;
    const paint = async (i: number) => {
      const posed = posedScene(doc, anim.start + i), cam = posed.objects.find((o) => o.id === camera.id) ?? camera;
      g.drawImage(await maker.take(posed, cam, { cam: throughCamera(cam), fov: 1 }, signal, (u) => progress((i + u) / count), null, momentOf(doc, anim.start + i, camera.id)), 0, 0);
    };
    try {
      if (systemMp4() !== null) { const blob = await encodeFrames(copy, anim.fps, count, paint, progress, signal); if (blob) return { blob, ext: 'mp4' }; }
      const frames: Blob[] = [];
      for (let i = 0; i < count; i++) { await paint(i); frames.push(await new Promise<Blob>((res, rej) => copy.toBlob((b) => (b ? res(b) : rej(new Error('A frame could not be kept.'))), 'image/jpeg', 0.95))); }
      let shown = -1, ahead: { i: number; image: Promise<ImageBitmap> } | null = null;
      const { film, format } = await recordFilm(recorderSupports, (f, again) => record(f, again, { canvas: copy, dispose: () => undefined, drawAt: (frame) => {
        const i = Math.min(count - 1, Math.floor(frame - anim.start));
        if (i === shown) return;
        shown = i;
        const image = ahead?.i === i ? ahead.image : createImageBitmap(frames[i]!);
        void image.then((b) => { g.drawImage(b, 0, 0); b.close(); });
        ahead = i + 1 < count ? { i: i + 1, image: createImageBitmap(frames[i + 1]!) } : null;
      } }));
      return { blob: film, ext: format.ext };
    } finally {
      maker.dispose();
    }
  }
  async function encode(): Promise<Blob | null> {
    if (!systemMp4()) return null;
    const canvas = document.createElement('canvas');
    [canvas.width, canvas.height] = size;
    const r = new SceneRenderer(canvas);
    r.look = 'lit';
    r.clean = true;
    r.pictures = pictures;
    const fov = cameraFrame(camera.camera?.lens ?? 50, ...size).fov;
    // The picture is copied to a 2D canvas right after each frame is drawn, while WebGL still has it.
    const copy = document.createElement('canvas');
    [copy.width, copy.height] = size;
    const g = copy.getContext('2d', { willReadFrequently: true });
    if (!g) return null;
    try {
      return await encodeFrames(copy, anim.fps, anim.end - anim.start + 1, (i) => {
        const posed = posedScene(doc, anim.start + i);
        const cam = posed.objects.find((o) => o.id === camera.id) ?? camera;
        r.draw(posed, geometry, throughCamera(cam), fov, size);
        g.drawImage(canvas, 0, 0, copy.width, copy.height);
      }, progress, signal);
    } finally {
      r.dispose();
    }
  }
  function lit(): Stage {
    const canvas = document.createElement('canvas');
    [canvas.width, canvas.height] = size;
    const r = new SceneRenderer(canvas);
    r.look = 'lit';
    r.clean = true;
    r.pictures = pictures;
    const fov = cameraFrame(camera.camera?.lens ?? 50, ...size).fov;
    const drawAt = (frame: number) => {
      const posed = posedScene(doc, frame);
      const cam = posed.objects.find((o) => o.id === camera.id) ?? camera;
      r.draw(posed, geometry, throughCamera(cam), fov, size);
    };
    return { canvas, drawAt, dispose: () => r.dispose() };
  }
  async function record(format: ExportFormat, again: boolean, { canvas, drawAt, dispose }: Stage = lit()): Promise<Blob> {
    drawAt(anim.start);
    const stream = canvas.captureStream(anim.fps);
    const recorder = newRecorder(stream, { mimeType: format.mime, videoBitsPerSecond: 12_000_000 });
    const parts: Blob[] = [];
    recorder.ondataavailable = (e) => { if (e.data.size > 0) parts.push(e.data); };
    const stopped = new Promise<void>((resolve) => { recorder.onstop = () => resolve(); });
    const length = filmSeconds(anim);
    const watch = watchRecorder(recorder);
    await recorderReady(recorder);
    watch.run(() => recorder.start(again ? 100 : 500));
    // The system's writer hands everything over at the end, so there is nothing to wait for.
    if (again && format.mime !== SYSTEM_MP4) await untilRecording(() => drawAt(anim.start), () => parts.length > 0 || watch.failed(), signal);
    const began = performance.now();
    try {
      await new Promise<void>((resolve, reject) => {
        const tick = () => {
          if (signal.aborted) { reject(new DOMException('Stopped', 'AbortError')); return; }
          if (watch.failed()) { try { watch.check(); } catch (e) { reject(e); } return; }
          const t = (performance.now() - began) / 1000;
          drawAt(frameAt(anim, t));
          progress(Math.min(1, t / length));
          if (t >= length) { resolve(); return; }
          requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      });
      await new Promise((res) => window.setTimeout(res, 1000 / anim.fps + 50));
    } finally {
      if (recorder.state !== 'inactive') { try { recorder.stop(); } catch { /* stopping by itself */ } }
      for (const track of stream.getTracks()) track.stop();
      dispose();
    }
    if (!watch.failed()) await stopped;
    if (signal.aborted) throw new DOMException('Stopped', 'AbortError');
    watch.check();
    return wholeFilm(new Blob(parts, { type: format.mime.split(';')[0] }), length);
  }
}

/** A recorded film as base64, for the bridge. */
export function base64Of(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => { const s = String(reader.result); resolve(s.slice(s.indexOf(',') + 1)); };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}
