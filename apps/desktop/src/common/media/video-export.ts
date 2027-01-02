import { framesHere, Mp4Recorder, mustLast, shortBy, SystemMp4Failed, systemMp4, tooShort } from './system-mp4';
import { dissolveAt, moveAt, isCard, isPicture, isStill, overlayRect, overlayTimeAt, soundTimeAt, type Overlay, cutLength, fadeAt, lookFilter, musicGain, soundGain, shapeRatio, shotLength, shotStart, shotTimeAt, speedOf, backgroundOf, BACKGROUND_CORNER, BACKGROUND_EDGE, roundRect, type BackgroundId, type Cut, type Shot } from './cut-format';
import { drawPicture, soundsUnder, type ClipPicture, type Drawn } from './clip-picture';
import { paintOf } from './paint-link';
import { captionAt } from './cut-captions';
import { barHeight, drawOver } from './video-grade';
import { drawTitle, lightUnder, PLAIN_GROUND, type Ground } from './video-title';
import { loadPicture, sizeOf, type Shown } from './picture-clip';
import { drawBetween } from './video-between';
import { webmSeconds } from './webm-length';

/**
 * Exporting the cut as a film: the shots are played through once, in order, onto a canvas with their titles drawn
 * over them, and the canvas and the clips' sound are recorded. So an export takes as long as the film, and needs
 * nothing but the window. The clips are never changed.
 */

/** The format made by the system's encoders rather than the window's recorder. */
export const SYSTEM_MP4 = 'video/mp4;system';
let systemFailedHere = false;

/**
 * The recorder formats, best first: H.264 MP4 plays everywhere (Windows' window can make it, on the graphics card);
 * then the system's own MP4 encoders where the shell has them, for a window whose recorder cannot make MP4 or failed
 * at it (each frame goes to them whole, which is slower: about 0.4 s a 1080p frame on Andrew's PC); then WebM; plain
 * MP4 last, since without H.264 it can hold VP9, which some players cannot open (macOS' and Linux's windows only make MP4).
 */
const FORMATS = [
  { mime: 'video/mp4;codecs=avc1.640028,mp4a.40.2', ext: 'mp4' },
  { mime: 'video/mp4;codecs=avc1,mp4a', ext: 'mp4' },
  // The system's own encoders (system-mp4.ts): Windows' Media Foundation, through the shell.
  { mime: SYSTEM_MP4, ext: 'mp4' },
  { mime: 'video/webm;codecs=vp9,opus', ext: 'webm' },
  { mime: 'video/webm;codecs=vp8,opus', ext: 'webm' },
  { mime: 'video/webm', ext: 'webm' },
  { mime: 'video/mp4', ext: 'mp4' },
] as const;
export type ExportFormat = (typeof FORMATS)[number];

const can = (supported: (mime: string) => boolean, mime: string) => { try { return supported(mime); } catch { return false; } };

/**
 * The first format this window's recorder can make; null when it cannot record at all. A window whose MP4 recorder
 * once failed (some graphics drivers say they can make H.264, then fail on the first frames) is given WebM instead.
 */
export function exportFormat(supported: (mime: string) => boolean, skipMp4 = mp4Failed()): ExportFormat | null {
  const all = FORMATS.filter((f) => (f.mime === SYSTEM_MP4 ? !systemFailedHere : true) && can(supported, f.mime));
  // The system's encoders are not the recorder that failed before.
  return (skipMp4 ? all.find((f) => f.ext !== 'mp4' || f.mime === SYSTEM_MP4) : undefined) ?? all[0] ?? null;
}

/** Whether the window's own recorder makes this film as an MP4 (so the system's slower encoders are not needed). */
export const windowMakesMp4 = (supported: (mime: string) => boolean = recorderSupports): boolean => {
  const f = exportFormat(supported);
  return f !== null && f.ext === 'mp4' && f.mime !== SYSTEM_MP4;
};

/** The recorder itself failed (the encoder gave up), as opposed to a clip that cannot be read or a stop. */
export class RecorderFailed extends Error {
  constructor(message = 'The recorder stopped while making the film.') {
    super(message);
    this.name = 'RecorderFailed';
  }
}

/** The film came out shorter than what was played into it: the recorder began late, or stopped early. */
class FilmShort extends RecorderFailed {}

/** Fails for a film shorter than what was played into it, so it is made another way, or again, instead of saved. */
export async function wholeFilm(film: Blob, seconds: number): Promise<Blob> {
  if (film.size === 0) return film;
  const bytes = new Uint8Array(await film.arrayBuffer());
  if (film.type.startsWith('video/webm')) {
    const got = webmSeconds(bytes);
    if (got !== null && tooShort(got, seconds)) throw new FilmShort(shortBy(got, seconds));
  } else if (film.type.startsWith('video/mp4')) {
    try { mustLast(bytes, seconds); } catch (e) { throw new FilmShort(e instanceof Error ? e.message : undefined); }
  }
  return film;
}

const MP4_FAILED = 'mobius.video.mp4Failed';
let mp4FailedHere = false;
function mp4Failed(): boolean {
  if (mp4FailedHere) return true;
  try { return typeof localStorage !== 'undefined' && localStorage.getItem(MP4_FAILED) === '1'; } catch { return false; }
}
function rememberMp4Failed(): void {
  mp4FailedHere = true;
  try { if (typeof localStorage !== 'undefined') localStorage.setItem(MP4_FAILED, '1'); } catch { /* kept for this run only */ }
}

/** Nothing at all was recorded: a film shorter than the time a very busy computer takes to record its first picture. */
const nothingIn = (film: unknown): boolean => film instanceof Blob && film.size === 0;

/**
 * Makes the film, and once more when nothing was recorded, or when a WebM came out short (a short MP4 is made another
 * way instead, see `recordFilm`; there is none after WebM). The second time (`again`) the maker keeps its first picture
 * up until the recorder has begun (`untilRecording`). A film with nothing in it is never given back.
 */
async function madeWhole<T>(make: (format: ExportFormat, again: boolean) => Promise<T>, format: ExportFormat): Promise<T> {
  try {
    const film = await make(format, false);
    if (!nothingIn(film)) return film;
  } catch (e) {
    if (!(e instanceof FilmShort) || format.ext !== 'webm') throw e;
  }
  const second = await make(format, true);
  if (nothingIn(second)) throw new Error('Nothing was recorded, so no film was saved. This computer may be very busy: try again in a moment.');
  return second;
}

/** Draws the first picture over and over until `begun` says the recorder has something, for at most `limit` ms. */
export function untilRecording(draw: () => void, begun: () => boolean, signal: AbortSignal, limit = 15_000): Promise<void> {
  const from = performance.now();
  return new Promise((resolve) => {
    const tick = () => {
      if (begun() || signal.aborted || performance.now() - from > limit) { resolve(); return; }
      draw();
      window.setTimeout(tick, 30);
    };
    tick();
  });
}

/**
 * Records a film with the best format, and when the MP4 recorder fails, records it again as WebM (and remembers, so
 * later films go straight to WebM). Gives back what `make` made and the format it was made in, for the file's name.
 */
export async function recordFilm<T>(supported: (mime: string) => boolean, make: (format: ExportFormat, again: boolean) => Promise<T>): Promise<{ film: T; format: ExportFormat }> {
  // The graphics card's encoder first, where the window can use it: it begins before the film does and is known to have
  // every picture. The window's own MP4 recorder can take seconds to begin, and what is shown meanwhile is lost.
  const card = !systemFailedHere && can(supported, SYSTEM_MP4) && (await framesHere(1920, 1080, 30));
  const format = card ? FORMATS.find((f) => f.mime === SYSTEM_MP4)! : exportFormat(supported);
  if (!format) throw new Error('This window cannot record films.');
  try {
    return { film: await madeWhole(make, format), format };
  } catch (e) {
    if (e instanceof RecorderFailed && format.mime === SYSTEM_MP4) {
      // The system's encoders said no (or stopped): made by the window's recorder instead, and not tried again this run.
      systemFailedHere = true;
      return recordFilm(supported, make);
    }
    if (!(e instanceof RecorderFailed) || format.ext !== 'mp4') throw e;
    rememberMp4Failed();
    // The window's MP4 recorder said no: the system's encoders next when there are any (still an MP4), else WebM.
    const next = exportFormat(supported, true);
    if (!next || next.ext === 'mp4' && next.mime !== SYSTEM_MP4) throw e;
    return recordFilm(supported, make);
  }
}

/** A recorder for `stream`; one the window will not make after all (it said it could) counts as RecorderFailed. */
export function newRecorder(stream: MediaStream, options: MediaRecorderOptions): MediaRecorder {
  if (options.mimeType === SYSTEM_MP4) {
    try { return new Mp4Recorder(stream, stream.getVideoTracks()[0]?.getSettings().frameRate || 30) as unknown as MediaRecorder; } catch (e) { throw new RecorderFailed(e instanceof SystemMp4Failed ? e.message : `The system\u2019s MP4 encoders cannot be used (${e instanceof Error ? e.message : String(e)}).`); }
  }
  try { return new MediaRecorder(stream, options); } catch (e) { throw new RecorderFailed(`This window cannot record ${options.mimeType ?? 'films'} (${e instanceof Error ? e.message : String(e)}).`); }
}

/** Until the recorder takes pictures: before this is over, nothing that belongs in the film may be played. */
export async function recorderReady(recorder: MediaRecorder): Promise<void> {
  if ((recorder as unknown) instanceof Mp4Recorder) await (recorder as unknown as Mp4Recorder).ready();
}

/** What to say of a finished film with far fewer pictures than its length asks for; '' for one that has them. */
export function picturesMissed(made: { pictures: number; meant: number } | null): string {
  return made && made.pictures < made.meant * 0.8 ? `It may look jerky: this computer kept ${made.pictures} of its ${made.meant} pictures. Close other programs and export it again.` : '';
}

/** The usual check: what this window's MediaRecorder says it can make (nothing where there is none). */
export const recorderSupports = (mime: string): boolean => (mime === SYSTEM_MP4 ? systemMp4() !== null : typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(mime));

/** The window's own recorder only: for a film already tried frame by frame through the system's encoders. */
export const windowRecorderSupports = (mime: string): boolean => mime !== SYSTEM_MP4 && recorderSupports(mime);

/**
 * Watches a recorder for failure: its error event, or a pause/resume/start that throws because the recorder stopped
 * by itself. `check()` throws RecorderFailed once it has failed; `run(f)` turns a throw from `f` into one.
 */
export function watchRecorder(recorder: MediaRecorder): { check: () => void; run: (f: () => void) => void; failed: () => boolean } {
  let failure: RecorderFailed | null = null;
  const fail = (why: unknown) => {
    const name = why instanceof Error || why instanceof DOMException ? `${why.name}: ${why.message}` : '';
    failure ??= new RecorderFailed(name ? `The recorder stopped while making the film (${name}).` : undefined);
  };
  recorder.addEventListener('error', (e) => fail((e as Event & { error?: unknown }).error));
  const check = () => { if (failure) throw failure; };
  return {
    check,
    failed: () => failure !== null,
    run: (f) => { check(); try { f(); } catch (e) { fail(e); check(); } },
  };
}

/**
 * The film's size: the first clip's shape, no bigger than `lines` high (1080 unless the cut says 720 or 2160) nor
 * than the footage itself, in even numbers (encoders want them). With a shape chosen (width over height), the shape
 * at that size: 1920 × 1080, 1080 × 1920 or 1080 × 1080 at 1080 lines.
 */
export function exportSize(width: number, height: number, ratio: number | null = null, lines = 1080): { width: number; height: number } {
  if (ratio !== null && ratio > 0) return ratio >= 1 ? { width: Math.round((lines * ratio) / 2) * 2, height: lines } : { width: lines, height: Math.round(lines / ratio / 2) * 2 };
  if (!(width > 0 && height > 0)) { const h = Math.min(lines, 720); return { width: Math.round((h * 16) / 9 / 2) * 2, height: h }; }
  const long = Math.round((lines * 16) / 9);
  const scale = Math.min(1, long / Math.max(width, height), lines / Math.min(width, height));
  const even = (v: number) => Math.max(2, Math.round((v * scale) / 2) * 2);
  return { width: even(width), height: even(height) };
}

/** Where a picture of `w` × `h` sits in the film's frame: as large as fits, centred, the rest black. */
export function fitRect(w: number, h: number, frameW: number, frameH: number): { x: number; y: number; w: number; h: number } {
  if (!(w > 0 && h > 0)) return { x: 0, y: 0, w: frameW, h: frameH };
  const scale = Math.min(frameW / w, frameH / h);
  const dw = w * scale, dh = h * scale;
  return { x: (frameW - dw) / 2, y: (frameH - dh) / 2, w: dw, h: dh };
}

/** The film's file name: the project's, with the format's ending. */
export function exportName(project: string, format: ExportFormat): string {
  const base = project.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'Film';
  return `${base}.${format.ext}`;
}

/** A clip over the shots at a moment: a playing one, or one that is drawn. */
export type Over = { el: HTMLVideoElement; overlay: Overlay } | Drawn;
/**
 * One frame of a shot as the film shows it: black, the picture fitted with its look, darkened by its fades, and its
 * title over it. `dt` is how far into the shot (film seconds), `ground` what is under the title
 * (`titleGround`). Used by the export and by Save still frame.
 */
export function drawFrame(g: CanvasRenderingContext2D, el: Shown | null, shot: Shot, dt: number, w: number, h: number, over?: readonly Over[], caption?: string | null, background?: BackgroundId, ground?: Ground): void {
  // A title card is its colour, its words dark or light to suit it.
  g.fillStyle = shot.card ?? '#000';
  g.fillRect(0, 0, w, h);
  const stands = !isCard(shot) && background !== undefined;
  if (stands) drawBackground(g, background, w, h);
  const size = el && !isCard(shot) ? sizeOf(el) : null;
  if (el && size && size.w > 0) {
    // On a background the picture is a little smaller, with round corners and a shadow, and moves inside them.
    const edge = stands ? h * BACKGROUND_EDGE : 0;
    const inner = fitRect(size.w, size.h, w - edge * 2, h - edge * 2);
    const box = { x: inner.x + edge, y: inner.y + edge, w: inner.w, h: inner.h };
    const frame = stands ? box : { x: 0, y: 0, w, h };
    if (stands) {
      g.save();
      g.shadowColor = 'rgba(0, 0, 0, 0.4)';
      g.shadowBlur = h * 0.04;
      g.shadowOffsetY = h * 0.012;
      g.beginPath();
      g.roundRect(box.x, box.y, box.w, box.h, h * BACKGROUND_CORNER);
      g.fill();
      g.restore();
    }
    g.filter = lookFilter(shot);
    // A slow move: the picture enlarged about the frame's centre, and moved across.
    const m = moveAt(shot, dt);
    g.save();
    if (stands || m.scale !== 1 || m.x || m.y) {
      g.beginPath();
      if (stands) g.roundRect(frame.x, frame.y, frame.w, frame.h, h * BACKGROUND_CORNER);
      else g.rect(0, 0, w, h);
      g.clip();
      const middle = { x: frame.x + frame.w / 2, y: frame.y + frame.h / 2 };
      g.translate(middle.x + m.x * frame.w, middle.y + m.y * frame.h);
      g.scale(m.scale, m.scale);
      g.translate(-middle.x, -middle.y);
    }
    g.drawImage(el, box.x, box.y, box.w, box.h);
    g.restore();
    g.filter = 'none';
    // The vignette and the grain belong to the picture, not to what it stands on.
    g.save();
    if (stands) {
      g.beginPath();
      g.roundRect(box.x, box.y, box.w, box.h, h * BACKGROUND_CORNER);
      g.clip();
      g.translate(box.x, box.y);
    }
    drawOver(g, shot.grade, dt, stands ? box.w : w, stands ? box.h : h);
    g.restore();
  }
  // The second picture track, over the shot and under its title: a cutaway over the whole picture, or a corner.
  for (const o of over ?? []) { if ('pic' in o) drawPicture(g, o, w, h); else drawOverlay(g, o.el, o.overlay, w, h); }
  const dark = fadeAt(shot, dt);
  if (dark > 0) { g.fillStyle = `rgba(0, 0, 0, ${dark})`; g.fillRect(0, 0, w, h); }
  drawTitle(g, shot, dt, w, h, 1 - dark, ground);
  if (caption) drawCaption(g, caption, w, h);
}

/**
 * What a shot has where its title goes, from its picture as the film shows it at the shot's start: asked
 * once a shot, so the words keep one colour while they show, in the viewer and in the film alike. `ratio` is the
 * film's width over its height.
 */
export function titleGround(el: Shown, shot: Shot, ratio: number, background?: BackgroundId): Ground {
  if (isCard(shot) || !(shot.title || shot.titleUnder)) return PLAIN_GROUND;
  const c = document.createElement('canvas');
  // Large enough that a screenshot's own small words are still there to be seen.
  c.width = 480;
  c.height = Math.max(2, Math.round(480 / ratio));
  const g = c.getContext('2d', { willReadFrequently: true });
  if (!g) return PLAIN_GROUND;
  // Its picture alone: no words, no fade.
  const { titleUnder: _under, fadeIn: _in, fadeOut: _out, ...bare } = shot;
  drawFrame(g, el, { ...bare, title: '' }, 0, c.width, c.height, undefined, null, background);
  return lightUnder(g, shot, c.width, c.height);
}

/** What the picture stands on, over the whole frame. */
export function drawBackground(g: CanvasRenderingContext2D, id: BackgroundId, w: number, h: number): void {
  const stops = backgroundOf(id)?.stops ?? [];
  // Corner to corner as CSS draws 135 degrees, whatever the frame's shape.
  const reach = (w + h) / 4;
  const fill = g.createLinearGradient(w / 2 - reach, h / 2 - reach, w / 2 + reach, h / 2 + reach);
  stops.forEach((c, i) => fill.addColorStop(i / (stops.length - 1), c));
  g.fillStyle = fill;
  g.fillRect(0, 0, w, h);
}

/** A caption's lines, each no wider than `max` as `measure` says: its own lines, wrapped at spaces. */
export function captionLines(text: string, max: number, measure: (s: string) => number): string[] {
  const out: string[] = [];
  for (const line of text.split('\n')) {
    let cur = '';
    for (const word of line.split(/\s+/).filter(Boolean)) {
      const next = cur ? `${cur} ${word}` : word;
      if (cur && measure(next) > max) { out.push(cur); cur = word; } else cur = next;
    }
    if (cur) out.push(cur);
  }
  return out.slice(0, 4);
}

/** A caption as the viewer shows it: white words on a soft dark box, low in the picture, above the edge. */
export function drawCaption(g: CanvasRenderingContext2D, text: string, w: number, h: number): void {
  const size = Math.round(Math.max(14, Math.min(h, w) * 0.05));
  g.save();
  g.font = `600 ${size}px -apple-system, "SF Pro Text", "Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const lines = captionLines(text, w * 0.84, (s) => g.measureText(s).width);
  const lineH = size * 1.3;
  const padX = size * 0.5;
  const bottom = h * 0.93;
  lines.forEach((line, i) => {
    const y = bottom - (lines.length - i - 0.5) * lineH;
    const tw = g.measureText(line).width;
    g.fillStyle = 'rgba(0, 0, 0, 0.62)';
    g.beginPath();
    g.roundRect(w / 2 - tw / 2 - padX, y - lineH / 2, tw + padX * 2, lineH, size * 0.2);
    g.fill();
    g.fillStyle = '#fff';
    g.fillText(line, w / 2, y);
  });
  g.restore();
}

/** An overlay's picture where its place says, on black when it covers the whole picture. */
export function drawOverlay(g: CanvasRenderingContext2D, el: HTMLVideoElement, overlay: Overlay, w: number, h: number): void {
  if (!(el.videoWidth > 0) || el.readyState < 2) return;
  if (overlay.round && overlay.place !== 'full') {
    // The middle of the picture, filling a circle with a light edge.
    const c = roundRect(overlay.place, w, h);
    const side = Math.min(el.videoWidth, el.videoHeight);
    const circle = (inset: number) => { g.beginPath(); g.arc(c.x + c.w / 2, c.y + c.h / 2, c.w / 2 - inset, 0, Math.PI * 2); };
    g.save();
    g.shadowColor = 'rgba(0, 0, 0, 0.45)';
    g.shadowBlur = h * 0.03;
    g.fillStyle = '#fff';
    circle(0);
    g.fill();
    g.restore();
    g.save();
    circle(c.w * 0.02);
    g.clip();
    g.drawImage(el, (el.videoWidth - side) / 2, (el.videoHeight - side) / 2, side, side, c.x, c.y, c.w, c.h);
    g.restore();
    return;
  }
  const r = overlayRect(overlay.place, el.videoWidth / el.videoHeight, w, h);
  if (overlay.place === 'full') { g.fillStyle = '#000'; g.fillRect(0, 0, w, h); }
  else {
    g.save();
    g.shadowColor = 'rgba(0, 0, 0, 0.45)';
    g.shadowBlur = h * 0.02;
    g.fillStyle = '#000';
    g.fillRect(r.x, r.y, r.w, r.h);
    g.restore();
  }
  g.drawImage(el, r.x, r.y, r.w, r.h);
}

/** A film's size when no clip gives one (every shot a title card): 1920 wide, in the cut's shape. */
export const cardSize = (ratio: number | null, lines = 1080): { width: number; height: number } => exportSize(1920, 1080, ratio, lines);

/** The cinema's black bars, over the picture and under the captions. */
export function drawBars(g: CanvasRenderingContext2D, w: number, h: number): void {
  const bar = barHeight(w, h);
  if (bar <= 0) return;
  g.fillStyle = '#000';
  g.fillRect(0, 0, w, bar);
  g.fillRect(0, h - bar, w, bar);
}

/** How long the sound takes to fade out and in at a cut (seconds): too short to hear as a fade, long enough not to click. */
export const CUT_FADE = 0.008;

const once = (el: HTMLMediaElement, ok: string, signal: AbortSignal) => new Promise<void>((resolve, reject) => {
  const done = () => { el.removeEventListener(ok, done); el.removeEventListener('error', fail); signal.removeEventListener('abort', stop); resolve(); };
  const fail = () => { el.removeEventListener(ok, done); el.removeEventListener('error', fail); signal.removeEventListener('abort', stop); reject(new Error('A clip in the cut cannot be read.')); };
  const stop = () => { el.removeEventListener(ok, done); el.removeEventListener('error', fail); reject(new DOMException('Stopped', 'AbortError')); };
  el.addEventListener(ok, done);
  el.addEventListener('error', fail);
  signal.addEventListener('abort', stop, { once: true });
});

/**
 * Plays the cut through onto a canvas and records it. `source` gives each clip's playable address; `progress` hears
 * how far along the film is, from 0 to 1; `missed` what is wrong with a film that was made all the same. Stops with an AbortError when `signal` is aborted.
 */
export async function renderCut(cut: Cut, source: (clip: string) => Promise<string>, format: ExportFormat, progress: (done: number) => void, signal: AbortSignal, /** Told each clip that can't be read, so the film is made without it. */ left?: (clip: string) => void, missed: (what: string) => void = () => undefined, /** The second try (`madeWhole`). */ again = false): Promise<Blob> {
  const total = cutLength(cut);
  if (cut.shots.length === 0 || total <= 0) throw new Error('The cut has no shots yet.');
  const canvas = document.createElement('canvas');
  const g = canvas.getContext('2d'), b = document.createElement('canvas').getContext('2d');
  if (!g || !b) throw new Error('This window cannot draw the film.');
  // 48 kHz whatever the sound card runs at: the window's MP4 recorder turns down other rates (96 kHz said "encoder
  // configuration is not supported" at every size), and 48 kHz is what films use.
  const audio = new AudioContext({ sampleRate: 48_000 });
  const sound = audio.createMediaStreamDestination();
  // Silence under it all: the window's recorder writes nothing until sound arrives, and a film of title cards alone
  // has no other.
  const silent = audio.createConstantSource();
  silent.offset.value = 0;
  silent.connect(sound);
  silent.start();
  const players: HTMLMediaElement[] = [];
  // Each shot's loudness, so a hard cut can fade the sound out and in over a few milliseconds instead of stepping.
  const gains = new Map<HTMLMediaElement, { node: GainNode; volume: number }>();
  const silence = (el: HTMLMediaElement) => { const g = gains.get(el); if (g) { g.node.gain.cancelScheduledValues(audio.currentTime); g.node.gain.setValueAtTime(0, audio.currentTime); } };
  const fadeIn = (el: HTMLMediaElement) => {
    const g = gains.get(el);
    if (!g) return;
    const now = audio.currentTime;
    g.node.gain.cancelScheduledValues(now);
    g.node.gain.setValueAtTime(0, now);
    g.node.gain.linearRampToValueAtTime(g.volume, now + CUT_FADE);
  };
  const fadeOut = (el: HTMLMediaElement, over: number) => {
    const g = gains.get(el);
    if (!g) return;
    const now = audio.currentTime;
    g.node.gain.cancelScheduledValues(now);
    g.node.gain.setValueAtTime(g.node.gain.value, now);
    g.node.gain.linearRampToValueAtTime(0, now + Math.max(CUT_FADE, over));
  };
  const load = async (clip: string, volume = 1): Promise<HTMLVideoElement> => {
    const el = document.createElement('video');
    el.crossOrigin = 'anonymous';
    el.preload = 'auto';
    el.playsInline = true;
    const ready = once(el, 'loadeddata', signal);
    el.setAttribute('src', await source(clip));
    await ready;
    // Each shot has its own player, so its loudness is its own.
    const gain = audio.createGain();
    gain.gain.value = volume;
    audio.createMediaElementSource(el).connect(gain).connect(sound);
    gains.set(el, { node: gain, volume });
    players.push(el);
    return el;
  };
  let music: { el: HTMLAudioElement; gain: GainNode } | null = null;
  let recorder: MediaRecorder | null = null;
  // Sounds placed in the film: each its own player, started and stopped by the film's clock.
  const sounds: { el: HTMLAudioElement; gain: GainNode; sound: NonNullable<Cut['sounds']>[number] }[] = [];
  /** Each sound playing where the film is at `t` (seconds), or paused when it is outside it or `on` is false. */
  const syncSounds = (t: number, on: boolean) => {
    for (const { el, gain, sound } of sounds) {
      const want = on ? soundTimeAt(sound, t) : null;
      if (want === null) { if (!el.paused) el.pause(); continue; }
      gain.gain.value = soundGain(sound, t, total);
      if (el.paused || Math.abs(el.currentTime - want) > 0.3) el.currentTime = want;
      if (el.paused) void el.play().catch(() => undefined);
    }
  };
  // The second picture track: each overlay its own player, kept to the film's clock like the sounds; drawn when showing.
  const overlays: ({ el: HTMLVideoElement; overlay: Overlay } | { pic: ClipPicture; overlay: Overlay })[] = [];
  const syncOverlays = (t: number, on: boolean): Over[] => {
    const showing: Over[] = [];
    for (const o of overlays) {
      const want = on ? overlayTimeAt(o.overlay, t) : null;
      if ('pic' in o) { if (want !== null) showing.push({ ...o, at: want }); continue; }
      if (want === null) { if (!o.el.paused) o.el.pause(); continue; }
      if (o.el.paused || Math.abs(o.el.currentTime - want) > 0.3) o.el.currentTime = want;
      if (o.el.paused) void o.el.play().catch(() => undefined);
      showing.push(o);
    }
    return showing;
  };
  try {
    // The music under the whole film: its own player, looped, louder or softer, fading out at the end.
    if (cut.music) {
      const el = document.createElement('audio');
      el.crossOrigin = 'anonymous';
      el.preload = 'auto';
      el.loop = true;
      const ready = once(el, 'loadeddata', signal);
      el.setAttribute('src', await source(cut.music.clip));
      await ready;
      const gain = audio.createGain();
      gain.gain.value = cut.music.volume;
      audio.createMediaElementSource(el).connect(gain).connect(sound);
      players.push(el);
      music = { el, gain };
    }
    // Drawings from Paint are read as they are now and drawn, see-through and at full quality; they may bring sounds.
    const drawings = new Map<string, ClipPicture>();
    for (const v of cut.overlays ?? []) {
      const name = v.at < total ? paintOf(v.clip) : null;
      const pic = name && await import('../../apps/paint/paint-clip').then((m) => m.paintPicture(name, v.whole)).catch(() => null);
      if (signal.aborted) throw new DOMException('Stopped', 'AbortError');
      if (pic) drawings.set(v.id, pic);
      else if (name) left?.(v.clip);
    }
    for (const placed of [...(cut.sounds ?? []), ...(cut.overlays ?? []).flatMap((v) => { const pic = drawings.get(v.id); return pic ? soundsUnder(v, pic) : []; })]) {
      if (placed.at >= total) continue;
      const el = document.createElement('audio');
      el.crossOrigin = 'anonymous';
      el.preload = 'auto';
      const ready = once(el, 'loadeddata', signal);
      el.setAttribute('src', placed.clip.startsWith('blob:') ? placed.clip : await source(placed.clip));
      // A sound that cannot be read is left out; the film is still made.
      try { await ready; } catch (e) { if (signal.aborted) throw e; left?.(placed.clip); continue; }
      const gain = audio.createGain();
      gain.gain.value = placed.volume;
      audio.createMediaElementSource(el).connect(gain).connect(sound);
      players.push(el);
      sounds.push({ el, gain, sound: placed });
    }
    for (const placed of cut.overlays ?? []) {
      if (placed.at >= total) continue;
      if (paintOf(placed.clip)) { const pic = drawings.get(placed.id); if (pic) overlays.push({ pic, overlay: placed }); continue; }
      const el = document.createElement('video');
      el.crossOrigin = 'anonymous';
      el.preload = 'auto';
      el.playsInline = true;
      const ready = once(el, 'loadeddata', signal);
      el.setAttribute('src', await source(placed.clip));
      // An overlay that cannot be read is left out, as a sound is.
      try { await ready; } catch (e) { if (signal.aborted) throw e; left?.(placed.clip); continue; }
      const gain = audio.createGain();
      gain.gain.value = placed.volume;
      audio.createMediaElementSource(el).connect(gain).connect(sound);
      players.push(el);
      overlays.push({ el, overlay: placed });
    }
    const pictures = new Map<string, HTMLImageElement>();
    for (const s of cut.shots) if (isPicture(s) && !pictures.has(s.clip)) pictures.set(s.clip, await loadPicture(await source(s.clip)));
    if (signal.aborted) throw new DOMException('Stopped', 'AbortError');
    // The film takes the first clip's shape (title cards and pictures have none of their own).
    const firstClip = cut.shots.find((s) => !isStill(s));
    const first = firstClip ? await load(firstClip.clip, firstClip.volume ?? 1) : null;
    const size = first ? exportSize(first.videoWidth, first.videoHeight, shapeRatio(cut.shape), cut.size ?? 1080) : cardSize(shapeRatio(cut.shape), cut.size ?? 1080);
    canvas.width = size.width;
    canvas.height = size.height;
    // The shot before is drawn whole on a canvas of its own, then laid over the new one as the transition has it.
    b.canvas.width = size.width;
    b.canvas.height = size.height;
    g.fillStyle = '#000';
    g.fillRect(0, 0, size.width, size.height);
    const stream = canvas.captureStream(30);
    for (const track of sound.stream.getAudioTracks()) stream.addTrack(track);
    recorder = newRecorder(stream, { mimeType: format.mime, videoBitsPerSecond: 8_000_000, audioBitsPerSecond: 160_000 });
    const parts: Blob[] = [];
    recorder.ondataavailable = (e) => { if (e.data.size > 0) parts.push(e.data); };
    const stopped = new Promise<void>((resolve) => { recorder!.onstop = () => resolve(); });
    const rec = recorder;
    const watch = watchRecorder(rec);
    /** Records (again) from here: started the first time, once the recorder is ready, and resumed after the pause between shots. */
    const roll = async () => {
      if (rec.state !== 'inactive') { watch.run(() => { if (rec.state === 'paused') rec.resume(); }); return; }
      await recorderReady(rec);
      watch.run(() => rec.start(again ? 100 : 1000));
      // The picture drawn over itself, so it is recorded again. The system's writer hands everything over at the end.
      if (again && format.mime !== SYSTEM_MP4) await untilRecording(() => g.drawImage(canvas, 0, 0), () => parts.length > 0 || watch.failed(), signal);
    };
    // Made while the click that asked for the export still counts, so the window lets it play; never waited on for long.
    await Promise.race([audio.resume(), new Promise((r) => window.setTimeout(r, 1000))]);

    let next: Promise<HTMLVideoElement> | null = null;
    let firstUsed = false;
    // The shot before, while the one after dissolves in from it: it plays on (silent) past its end, or holds its last frame.
    let prev: { shot: Shot; el: HTMLVideoElement | null } | null = null;
    // What each shot has under its title, looked at once.
    const grounds = new Map<string, Ground>();
    const groundOf = (shot: Shot, pic: Shown | null) => {
      if (!grounds.has(shot.id)) grounds.set(shot.id, pic ? titleGround(pic, shot, size.width / size.height, cut.background) : PLAIN_GROUND);
      return grounds.get(shot.id);
    };
    const over = (i: number, dt: number) => {
      const a = prev ? dissolveAt(cut, i, dt) : 0;
      if (!prev) return;
      if (a <= 0) { prev.el?.pause(); prev = null; return; }
      const pic = prev.el ?? pictures.get(prev.shot.clip) ?? null;
      drawFrame(b, pic, prev.shot, prev.el ? shotTimeAt(prev.shot, prev.el.currentTime) : shotLength(prev.shot), canvas.width, canvas.height, undefined, null, cut.background, groundOf(prev.shot, pic));
      drawBetween(g, cut.shots[i]!.between, a, b.canvas, canvas.width, canvas.height);
    };
    /** The bars and the caption showing at film time `t`, over everything else. */
    const words = (t: number) => { if (cut.bars) drawBars(g, canvas.width, canvas.height); const c = captionAt(cut, t); if (c) drawCaption(g, c.text, canvas.width, canvas.height); };
    /** At a shot's end: kept as the shot before when the next dissolves from it, else stopped. */
    const handOn = (i: number, shot: Shot, el: HTMLVideoElement | null) => {
      prev?.el?.pause();
      if ((cut.shots[i + 1]?.dissolve ?? 0) > 0) { if (el) el.muted = true; prev = { shot, el }; }
      else { el?.pause(); prev = null; }
    };
    const clipAfter = (i: number) => { const s = cut.shots[i + 1]; return s && !isStill(s) ? load(s.clip, s.volume ?? 1) : null; };
    for (let i = 0; i < cut.shots.length; i++) {
      const shot = cut.shots[i]!;
      const start = shotStart(cut, i);
      if (isStill(shot)) {
        const pic = pictures.get(shot.clip) ?? null, ground = groundOf(shot, pic);
        // A title card or a picture is drawn for its length by the clock; the next clip is read meanwhile.
        if (!next && first && !firstUsed && cut.shots[i + 1] === firstClip) { next = Promise.resolve(first); firstUsed = true; }
        else if (!next) { next = clipAfter(i); next?.catch(() => undefined); }
        // On the canvas before the recorder takes its first picture.
        drawFrame(g, pic, shot, 0, canvas.width, canvas.height, undefined, null, cut.background, ground);
        await roll();
        if (music) void music.el.play().catch(() => undefined);
        const len = shotLength(shot);
        const began = performance.now();
        await new Promise<void>((resolve, reject) => {
          const tick = () => {
            if (signal.aborted) { reject(new DOMException('Stopped', 'AbortError')); return; }
            if (watch.failed()) { try { watch.check(); } catch (e) { reject(e); } return; }
            const dt = Math.min(len, (performance.now() - began) / 1000);
            drawFrame(g, pic, shot, dt, canvas.width, canvas.height, syncOverlays(start + dt, true), null, cut.background, ground);
            over(i, dt);
            words(start + dt);
            if (music && cut.music) music.gain.gain.value = musicGain(cut.music, start + dt, total);
            syncSounds(start + dt, true);
            progress(Math.min(1, (start + dt) / total));
            if (dt >= len) { resolve(); return; }
            requestAnimationFrame(tick);
          };
          tick();
        });
        handOn(i, shot, null);
        music?.el.pause();
        syncSounds(0, false);
        syncOverlays(0, false);
        if (i + 1 < cut.shots.length) watch.run(() => rec.pause());
        progress(Math.min(1, (start + len) / total));
        continue;
      }
      let el: HTMLVideoElement;
      if (first && !firstUsed && shot === firstClip) { el = first; firstUsed = true; }
      else el = await (next ?? load(shot.clip, shot.volume ?? 1));
      // The next shot's clip is read while this one plays, so the film does not wait between shots.
      next = clipAfter(i);
      next?.catch(() => undefined);
      const seeked = once(el, 'seeked', signal);
      el.currentTime = shot.in;
      el.playbackRate = speedOf(shot);
      await seeked;
      // Silent until it plays, then faded in: the sound starts without a click.
      silence(el);
      let fading = false;
      const ground = groundOf(shot, el);
      const draw = () => { const dt = shotTimeAt(shot, el.currentTime); drawFrame(g, el, shot, dt, canvas.width, canvas.height, syncOverlays(start + dt, true), null, cut.background, ground); over(i, dt); words(start + dt); };
      draw();
      await roll();
      if (music) void music.el.play().catch(() => undefined);
      // A window that will not play sound without a click plays the shot muted: the film is still made, silent.
      await el.play().catch(async (e: unknown) => {
        if (!(e instanceof DOMException && e.name === 'NotAllowedError')) throw e;
        el.muted = true;
        await el.play();
      });
      fadeIn(el);
      await new Promise<void>((resolve, reject) => {
        const tick = () => {
          if (signal.aborted) { reject(new DOMException('Stopped', 'AbortError')); return; }
          if (watch.failed()) { try { watch.check(); } catch (e) { reject(e); } return; }
          draw();
          const at = start + shotTimeAt(shot, el.currentTime);
          if (music && cut.music) music.gain.gain.value = musicGain(cut.music, at, total);
          syncSounds(at, true);
          progress(Math.min(1, at / total));
          if (el.currentTime >= shot.out - 0.02 || el.ended) { resolve(); return; }
          // Near the end the sound fades out, so the cut to the next shot does not click.
          const left = (shot.out - 0.02 - el.currentTime) / speedOf(shot);
          if (!fading && left <= CUT_FADE * 3) { fading = true; fadeOut(el, left); }
          requestAnimationFrame(tick);
        };
        tick();
      });
      handOn(i, shot, el);
      music?.el.pause();
      syncSounds(0, false);
      syncOverlays(0, false);
      // Nothing is recorded while the next clip finds its first frame.
      if (i + 1 < cut.shots.length) watch.run(() => rec.pause());
      progress(Math.min(1, (start + shotLength(shot)) / total));
    }
    watch.run(() => rec.stop());
    await stopped;
    watch.check();
    if ((rec as unknown) instanceof Mp4Recorder) missed(picturesMissed((rec as unknown as Mp4Recorder).made));
    return await wholeFilm(new Blob(parts, { type: format.mime.split(';')[0] }), total);
  } finally {
    if (recorder && recorder.state !== 'inactive') { recorder.ondataavailable = null; try { recorder.stop(); } catch { /* already stopping */ } }
    for (const el of players) { el.pause(); el.removeAttribute('src'); el.load(); }
    void audio.close().catch(() => undefined);
  }
}

/** A blob as base64, for the bridge. */
export function toBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).replace(/^data:[^,]*,/, ''));
    reader.onerror = () => reject(reader.error ?? new Error('The film could not be read.'));
    reader.readAsDataURL(blob);
  });
}
