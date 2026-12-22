/**
 * A film of the scene's animation (Blender's Render Animation, Ctrl+F12): every frame of its run drawn lit through
 * its camera at 1920 × 1080 on a canvas of its own, and recorded as it plays, in real time, into a WebM or MP4.
 */
import { newRecorder, recordFilm, recorderSupports, SYSTEM_MP4, untilRecording, watchRecorder, windowMakesMp4, windowRecorderSupports, type ExportFormat } from './video-export';
import { encodeFrames, framesHere, systemMp4 } from './system-mp4';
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
  // The system's MP4 writer, frame by frame (each frame drawn exactly, as fast as it is encoded), where the window
  // encodes H.264 itself; or where the window's recorder cannot make an MP4 (the shell then encodes each picture,
  // which is slow).
  const tried = systemMp4() !== null && (!windowMakesMp4() || (await framesHere(PICTURE[0], PICTURE[1], anim.fps)));
  const made = tried ? await encode().catch((e: unknown) => { if (e instanceof DOMException && e.name === 'AbortError') throw e; return null; }) : null;
  if (made) return { blob: made, ext: 'mp4' };
  const { film, format } = await recordFilm(tried ? windowRecorderSupports : recorderSupports, record);
  return { blob: film, ext: format.ext };
  async function encode(): Promise<Blob | null> {
    if (!systemMp4()) return null;
    const canvas = document.createElement('canvas');
    [canvas.width, canvas.height] = PICTURE;
    const r = new SceneRenderer(canvas);
    r.look = 'lit';
    r.clean = true;
    r.pictures = pictures;
    const fov = cameraFrame(camera.camera?.lens ?? 50, ...PICTURE).fov;
    // The picture is copied to a 2D canvas right after each frame is drawn, while WebGL still has it.
    const copy = document.createElement('canvas');
    [copy.width, copy.height] = PICTURE;
    const g = copy.getContext('2d', { willReadFrequently: true });
    if (!g) return null;
    try {
      return await encodeFrames(copy, anim.fps, anim.end - anim.start + 1, (i) => {
        const posed = posedScene(doc, anim.start + i);
        const cam = posed.objects.find((o) => o.id === camera.id) ?? camera;
        r.draw(posed, geometry, throughCamera(cam), fov, PICTURE);
        g.drawImage(canvas, 0, 0, copy.width, copy.height);
      }, progress, signal);
    } finally {
      r.dispose();
    }
  }
  async function record(format: ExportFormat, again: boolean): Promise<Blob> {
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
