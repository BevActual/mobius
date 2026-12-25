import { LongPage, type Frame } from './long-page';
import { openScreen, whyNot } from './recorder-capture';

/**
 * Takes a long page: the window is looked at while the person scrolls it, and long-page.ts joins what comes into view.
 * Mobius only looks. It never scrolls or presses anything there, and nothing is written to disk but the finished picture.
 */

/** How it goes, for the bar and Recorder's page. */
export interface LongNow { /** The picture so far, in windows' heights. */ screens: number; /** It went by too fast: nothing is added until it is scrolled back. */ lost: boolean }
/** Why it ended: the person said so, it is as tall as a picture gets, nothing new came for a while, or the window changed size or closed. */
export type LongEnd = 'done' | 'full' | 'quiet' | 'resized' | 'closed';
export interface LongPicture { canvas: HTMLCanvasElement; end: LongEnd; scrolled: boolean; lost: boolean }
export interface LongRun { finish(): void; cancel(): void; /** Null when it was cancelled. */ done: Promise<LongPicture | null> }

/** Without anything new for this long it ends by itself, so a window is never watched and forgotten. */
const QUIET_MS = 60_000;
/** Lost for this long before it is said: a page may take a moment to be drawn. */
const SAY_LOST_MS = 400;
/** Time for Mobius to be out of the way. */
const ASIDE_MS = 450;

interface Reader { read(): Promise<{ value?: VideoFrame }>; cancel(): Promise<void> }
type ProcessorOf = new (init: { track: MediaStreamTrack }) => { readable: ReadableStream<VideoFrame> };

/** What the person needs to know while they scroll. */
export const longWords = (now: LongNow): string => (now.lost ? 'Too fast. Scroll back a little' : now.screens <= 1 ? 'Scroll down slowly' : `${now.screens.toFixed(1)} screens long`);

/** What a finished long page has to say for itself, or nothing. */
export function wordsFor(p: Pick<LongPicture, 'end' | 'scrolled' | 'lost'>): string {
  if (p.end === 'resized') return 'The window changed its size, so the picture ends there.';
  if (p.end === 'closed') return 'The window was closed, so the picture ends there.';
  if (p.lost) return 'The last part went by too fast, so it is not in the picture.';
  if (p.end === 'full') return 'That is as long as a picture can be. Take the rest as another one.';
  if (!p.scrolled) return 'The page was not scrolled, so this is only what was in view.';
  return '';
}

export async function takeLongPage(source: string, say: (now: LongNow) => void): Promise<LongRun> {
  const screen = window.mobius.recording;
  const From = (window as unknown as { MediaStreamTrackProcessor?: ProcessorOf }).MediaStreamTrackProcessor;
  if (!screen || !From) throw new Error('This window cannot take a long page.');
  await screen.allow();
  const stream = await openScreen(source, false).catch((e: unknown) => { throw new Error(whyNot(e, 'screen')); });
  const track = stream.getVideoTracks()[0]!;
  let reader: Reader | null = null;
  let end: LongEnd | 'cancelled' | null = null;
  let stopped = () => {};
  const ended = new Promise<void>((resolve) => { stopped = resolve; });
  const over = (why: LongEnd | 'cancelled') => { if (end) return; end = why; stopped(); };
  const letGo = () => { void reader?.cancel().catch(() => undefined); track.stop(); void screen.end().catch(() => undefined); };
  try {
    // The bar with Done on it shows for as long as the window is looked at. Presses are not listened for.
    await screen.begin(source, true, false);
    track.addEventListener('ended', () => over('closed'));
    await new Promise((r) => { window.setTimeout(r, ASIDE_MS); });
    reader = new From({ track }).readable.getReader() as Reader;
  } catch (e) { letGo(); throw e; }

  const small = new OffscreenCanvas(2, 2), g = small.getContext('2d', { alpha: false, willReadFrequently: true })!;
  const pixels = (frame: VideoFrame): Frame => {
    const { displayWidth: width, displayHeight: height } = frame;
    if (small.width !== width || small.height !== height) { small.width = width; small.height = height; }
    g.drawImage(frame, 0, 0);
    frame.close();
    return g.getImageData(0, 0, width, height);
  };
  const watch = async (from: Reader): Promise<LongPicture | null> => {
    let long: LongPage | null = null, added = performance.now(), lostAt = 0, said = '';
    const quiet = window.setInterval(() => { if (performance.now() - added > QUIET_MS) over('quiet'); }, 1000);
    try {
      while (!end) {
        const got = await Promise.race([from.read(), ended]);
        if (!got) break;
        if (!got.value) { over('closed'); break; }
        const now = pixels(got.value);
        if (!long) { long = new LongPage(now); say({ screens: 1, lost: false }); continue; }
        const how = long.add(now), t = performance.now();
        if (how === 'full' || how === 'resized') over(how);
        if (how === 'added') added = t;
        lostAt = how === 'lost' ? lostAt || t : 0;
        const next: LongNow = { screens: Math.round((long.height / long.screen) * 10) / 10, lost: lostAt > 0 && t - lostAt > SAY_LOST_MS };
        if (JSON.stringify(next) !== said) { said = JSON.stringify(next); say(next); }
      }
    } finally { window.clearInterval(quiet); letGo(); }
    const why = end as LongEnd | 'cancelled' | null;
    if (why === 'cancelled') return null;
    if (!long) throw new Error('No picture came.');
    const { width, height, blocks } = long.finish();
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const out = canvas.getContext('2d')!;
    for (const b of blocks) out.putImageData(new ImageData(b.data as Uint8ClampedArray<ArrayBuffer>, width, b.rows), 0, b.y);
    return { canvas, end: why ?? 'done', scrolled: height > long.screen, lost: lostAt > 0 };
  };
  return { finish: () => over('done'), cancel: () => over('cancelled'), done: watch(reader) };
}
