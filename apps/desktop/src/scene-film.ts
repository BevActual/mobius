/**
 * A film of the scene's animation (Blender's Render Animation, Ctrl+F12): every frame of its run drawn lit through
 * its camera at 1920 × 1080 on a canvas of its own, and recorded as it plays, in real time, into a WebM or MP4.
 */
import { newRecorder, recordFilm, recorderSupports, watchRecorder, type ExportFormat } from './video-export';
import { posedScene, type Animation } from './scene-anim';
import { PICTURE, SceneRenderer, cameraFrame, throughCamera } from './scene-view';
import type { Geometry, SceneDoc, SceneObject } from './scene-format';

/** How long the film runs, in seconds: its frames at its frames a second. */
export const filmSeconds = (anim: Animation): number => (anim.end - anim.start + 1) / anim.fps;

/** The frame shown `seconds` into the film (part frames too, so the motion stays smooth while recording). */
export const frameAt = (anim: Animation, seconds: number): number => Math.min(anim.end, anim.start + seconds * anim.fps);

export async function recordScene(
  doc: SceneDoc, anim: Animation, camera: SceneObject, geometry: (o: SceneObject) => Geometry | null,
  progress: (u: number) => void, signal: AbortSignal, pictures: (ref: string) => TexImageSource | null = () => null,
): Promise<{ blob: Blob; ext: string }> {
  const { film, format } = await recordFilm(recorderSupports, (f) => record(f));
  return { blob: film, ext: format.ext };
  async function record(format: ExportFormat): Promise<Blob> {
    const canvas = document.createElement('canvas');
    [canvas.width, canvas.height] = PICTURE;
    const r = new SceneRenderer(canvas);
    r.look = 'lit';
    r.clean = true;
    r.pictures = pictures;
    const fov = cameraFrame(camera.camera?.lens ?? 50, ...PICTURE).fov;
    const drawAt = (frame: number) => {
      const posed = posedScene(doc, frame);
      const cam = posed.objects.find((o) => o.id === camera.id) ?? camera;
      r.draw(posed, geometry, throughCamera(cam), fov, PICTURE);
    };
    drawAt(anim.start);
    const stream = canvas.captureStream(anim.fps);
    const recorder = newRecorder(stream, { mimeType: format.mime, videoBitsPerSecond: 12_000_000 });
    const parts: Blob[] = [];
    recorder.ondataavailable = (e) => { if (e.data.size > 0) parts.push(e.data); };
    const stopped = new Promise<void>((resolve) => { recorder.onstop = () => resolve(); });
    const length = filmSeconds(anim);
    const watch = watchRecorder(recorder);
    watch.run(() => recorder.start(500));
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
      r.dispose();
    }
    if (!watch.failed()) await stopped;
    if (signal.aborted) throw new DOMException('Stopped', 'AbortError');
    watch.check();
    return new Blob(parts, { type: format.mime.split(';')[0] });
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
