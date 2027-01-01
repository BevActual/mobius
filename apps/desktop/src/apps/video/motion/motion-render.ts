/**
 * Motion into Video (docs/design/motion.md, part 4): the animation drawn frame by frame on a canvas and recorded as a
 * film, then added to a Video project as a clip at the end of its cut. Recording runs as long as the animation.
 */
import { freshShotId, parseCut, writeCut } from '../../../common/media/cut-format';
import { newRecorder, recordFilm, recorderReady, recorderSupports, SYSTEM_MP4, untilRecording, watchRecorder, wholeFilm, windowMakesMp4, windowRecorderSupports, type ExportFormat } from '../../../common/media/video-export';
import { encodeFrames, encoderSize, framesHere, systemMp4 } from '../../../common/media/system-mp4';
import { frameAt, type Composition, type Drawn } from './motion-format';

const FONTS = { sans: 'Inter, system-ui, sans-serif', serif: "'Iowan Old Style', Charter, Georgia, serif", mono: "'JetBrains Mono', ui-monospace, monospace" } as const;

/** One layer drawn as Motion's stage draws it: centred on (x, y), turned and scaled about its middle. */
function drawLayer(g: CanvasRenderingContext2D, d: Drawn, pictures: ReadonlyMap<string, CanvasImageSource & { width: number; height: number }>): void {
  const { layer } = d;
  if (d.opacity <= 0) return;
  g.save();
  g.globalAlpha = Math.min(1, d.opacity);
  g.translate(d.x, d.y);
  g.rotate((d.rotation * Math.PI) / 180);
  g.scale(d.scale, d.scale);
  g.fillStyle = d.fill;
  if (layer.kind === 'rect') {
    const rad = Math.min(layer.radius ?? 0, d.w / 2, d.h / 2);
    g.beginPath();
    if (rad > 0 && 'roundRect' in g) g.roundRect(-d.w / 2, -d.h / 2, d.w, d.h, rad);
    else g.rect(-d.w / 2, -d.h / 2, d.w, d.h);
    g.fill();
  } else if (layer.kind === 'ellipse') {
    g.beginPath();
    g.ellipse(0, 0, d.w / 2, d.h / 2, 0, 0, Math.PI * 2);
    g.fill();
  } else if (layer.kind === 'text') {
    const size = layer.size ?? 96;
    const lines = (layer.text ?? '').split('\n');
    g.font = `${layer.bold ? 700 : 500} ${size}px ${FONTS[layer.font ?? 'sans']}`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    lines.forEach((line, i) => g.fillText(line, 0, (i - (lines.length - 1) / 2) * size * 1.2));
  } else {
    const img = layer.src ? pictures.get(layer.src) : undefined;
    if (img && img.width && img.height) {
      // Fills its box, cropped to it, as the stage shows it.
      const k = Math.max(d.w / img.width, d.h / img.height);
      const sw = d.w / k;
      const sh = d.h / k;
      g.drawImage(img, (img.width - sw) / 2, (img.height - sh) / 2, sw, sh, -d.w / 2, -d.h / 2, d.w, d.h);
    }
  }
  g.restore();
}

/** The animation at `t` seconds, drawn to fill `g`'s canvas. */
export function drawMotion(g: CanvasRenderingContext2D, comp: Composition, t: number, pictures: ReadonlyMap<string, CanvasImageSource & { width: number; height: number }> = new Map()): void {
  const { canvas } = g;
  g.setTransform(canvas.width / comp.stage.w, 0, 0, canvas.height / comp.stage.h, 0, 0);
  g.fillStyle = comp.stage.background;
  g.fillRect(0, 0, comp.stage.w, comp.stage.h);
  for (const d of frameAt(comp, t)) drawLayer(g, d, pictures);
}

/** The film's size: the stage, made smaller to at most 1920 on its long side and to even numbers, as encoders like. */
export function filmSize(w: number, h: number): { width: number; height: number } {
  const k = Math.min(1, 1920 / Math.max(w, h));
  const even = (v: number) => Math.max(2, Math.round((v * k) / 2) * 2);
  return { width: even(w), height: even(h) };
}

/** Pictures read as images, by their link, for drawing. */
export async function loadPictures(urls: Readonly<Record<string, string>>): Promise<Map<string, HTMLImageElement>> {
  const out = new Map<string, HTMLImageElement>();
  await Promise.all(Object.entries(urls).map(([src, url]) => new Promise<void>((done) => {
    const img = new Image();
    img.onload = () => { out.set(src, img); done(); };
    img.onerror = () => done();
    img.src = url;
  })));
  return out;
}

/** What is recorded: its size, its length and the picture at any moment of it. */
export interface Drawing { width: number; height: number; fps: number; seconds: number; /** How many frames, when it doesn't end on one more (its last moment). */ frames?: number; draw: (g: CanvasRenderingContext2D, t: number) => void }

/**
 * Records the animation as a film (MP4 where the window can make one, else WebM), drawn frame by frame in real time.
 * `progress` gets how far it is (0–1). Stopped by `signal`.
 */
export const recordMotion = (comp: Composition, pictures: Map<string, HTMLImageElement>, progress: (u: number) => void, signal: AbortSignal): Promise<{ blob: Blob; ext: string }> =>
  recordDrawn({ ...filmSize(comp.stage.w, comp.stage.h), fps: comp.stage.fps, seconds: comp.stage.duration, draw: (g, t) => drawMotion(g, comp, t, pictures) }, progress, signal);

/** The same for anything drawn on a canvas (Motion, The making of). */
export async function recordDrawn(what: Drawing, progress: (u: number) => void, signal: AbortSignal): Promise<{ blob: Blob; ext: string }> {
  // The system's MP4 writer, frame by frame (each frame drawn exactly, as fast as it is encoded), where the window
  // encodes H.264 itself; or where the window's recorder cannot make an MP4 (the shell then encodes each picture,
  // which is slow).
  const tried = systemMp4() !== null && (!windowMakesMp4() || (await framesHere(what.width, what.height, what.fps)));
  const made = tried ? await encodeDrawn(what, progress, signal).catch((e: unknown) => { if (e instanceof DOMException && e.name === 'AbortError') throw e; return null; }) : null;
  if (made) return { blob: made, ext: 'mp4' };
  const { film, format } = await recordFilm(tried ? windowRecorderSupports : recorderSupports, record);
  return { blob: film, ext: format.ext };
  async function record(format: ExportFormat, again: boolean): Promise<Blob> {
    const canvas = document.createElement('canvas');
    canvas.width = what.width;
    canvas.height = what.height;
    const g = canvas.getContext('2d');
    if (!g) throw new Error('This window cannot draw the animation.');
    what.draw(g, 0);
    const stream = canvas.captureStream(what.fps);
    const recorder = newRecorder(stream, { mimeType: format.mime, videoBitsPerSecond: 8_000_000 });
    const parts: Blob[] = [];
    recorder.ondataavailable = (e) => { if (e.data.size > 0) parts.push(e.data); };
    const stopped = new Promise<void>((resolve) => { recorder.onstop = () => resolve(); });
    const watch = watchRecorder(recorder);
    await recorderReady(recorder);
    watch.run(() => recorder.start(again ? 100 : 500));
    // The system's writer hands everything over at the end, so there is nothing to wait for.
    if (again && format.mime !== SYSTEM_MP4) await untilRecording(() => what.draw(g, 0), () => parts.length > 0 || watch.failed(), signal);
    const began = performance.now();
    try {
      await new Promise<void>((resolve, reject) => {
        const tick = () => {
          if (signal.aborted) { reject(new DOMException('Stopped', 'AbortError')); return; }
          if (watch.failed()) { try { watch.check(); } catch (e) { reject(e); } return; }
          const t = (performance.now() - began) / 1000;
          what.draw(g, Math.min(t, what.seconds));
          progress(Math.min(1, t / what.seconds));
          if (t >= what.seconds) { resolve(); return; }
          requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      });
      // The last frame held a moment, so the film ends on it.
      await new Promise((r) => window.setTimeout(r, 1000 / what.fps + 50));
    } finally {
      if (recorder.state !== 'inactive') { try { recorder.stop(); } catch { /* stopping by itself */ } }
      for (const track of stream.getTracks()) track.stop();
    }
    if (!watch.failed()) await stopped;
    if (signal.aborted) throw new DOMException('Stopped', 'AbortError');
    watch.check();
    return wholeFilm(new Blob(parts, { type: format.mime.split(';')[0] }), what.seconds);
  }
}

/** The animation frame by frame through the system's MP4 encoders; null where there are none. */
async function encodeDrawn({ width, height, fps, seconds, frames = Math.max(1, Math.round(seconds * fps) + 1), draw }: Drawing, progress: (u: number) => void, signal: AbortSignal): Promise<Blob | null> {
  if (!systemMp4()) return null;
  const canvas = document.createElement('canvas');
  canvas.width = encoderSize(width);
  canvas.height = encoderSize(height);
  const g = canvas.getContext('2d', { willReadFrequently: true });
  if (!g) return null;
  return encodeFrames(canvas, fps, frames, (i) => draw(g, Math.min(i / fps, seconds)), progress, signal);
}

/** The cut with the clip added at its end, for the animation's whole length. */
export function cutWithClip(text: string | null, clip: string, length: number): string {
  const cut = parseCut(text);
  cut.shots.push({ id: freshShotId(cut), clip, in: 0, out: Math.round(length * 100) / 100, title: '' });
  return writeCut(cut);
}
