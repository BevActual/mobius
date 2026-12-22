import { describe, expect, it, vi } from 'vitest';
import { RecorderFailed, exportFormat, exportName, exportSize, fitRect, recordFilm, watchRecorder, windowMakesMp4, SYSTEM_MP4 } from './video-export';

/** Every format the window's own recorder makes (the system's encoders are tested in system-mp4.test.ts). */
const windowOnly = (mime: string) => mime !== SYSTEM_MP4;

describe('exportFormat', () => {
  it('prefers MP4, falls back to WebM, and is null when nothing records', () => {
    expect(exportFormat(() => true)?.ext).toBe('mp4');
    expect(exportFormat((m) => m.startsWith('video/webm'))?.mime).toBe('video/webm;codecs=vp9,opus');
    expect(exportFormat((m) => m === 'video/webm')?.ext).toBe('webm');
    expect(exportFormat((m) => m === 'video/mp4' || m === 'video/webm')?.ext).toBe('webm');
    expect(exportFormat((m) => m === 'video/mp4')?.ext).toBe('mp4');
    expect(exportFormat(() => false)).toBeNull();
    expect(exportFormat(() => { throw new Error('no'); })).toBeNull();
  });

  it('skips MP4 once it has failed, when WebM is there', () => {
    expect(exportFormat(windowOnly, true)?.mime).toBe('video/webm;codecs=vp9,opus');
    expect(exportFormat((m) => m.startsWith('video/mp4'), true)?.ext).toBe('mp4');
  });

  it('prefers the window’s own H.264 recorder to the system’s encoders, which are for a window that cannot make MP4', () => {
    expect(exportFormat(() => true)?.mime).toBe('video/mp4;codecs=avc1.640028,mp4a.40.2');
    expect(exportFormat((m) => m === SYSTEM_MP4 || m.startsWith('video/webm'))?.mime).toBe(SYSTEM_MP4);
    // The window's MP4 recorder failed before: the system's encoders, not WebM.
    expect(exportFormat(() => true, true)?.mime).toBe(SYSTEM_MP4);
    expect(windowMakesMp4(() => true)).toBe(true);
    expect(windowMakesMp4((m) => m === SYSTEM_MP4 || m.startsWith('video/webm'))).toBe(false);
    expect(windowMakesMp4((m) => m.startsWith('video/webm'))).toBe(false);
  });
});

/** A stand-in recorder: an event target whose pause throws once it has "stopped by itself", as Chromium's does. */
function fakeRecorder() {
  const target = new EventTarget() as EventTarget & { state: string; pause: () => void };
  target.state = 'recording';
  target.pause = () => { if (target.state === 'inactive') throw new DOMException("Failed to execute 'pause' on 'MediaRecorder'", 'InvalidStateError'); target.state = 'paused'; };
  return target;
}

describe('watchRecorder', () => {
  it('turns an encoder error, and the pause that throws after it, into RecorderFailed', () => {
    const rec = fakeRecorder();
    const watch = watchRecorder(rec as unknown as MediaRecorder);
    watch.run(() => rec.pause());
    expect(watch.failed()).toBe(false);
    rec.state = 'inactive';
    expect(() => watch.run(() => rec.pause())).toThrow(RecorderFailed);
    expect(watch.failed()).toBe(true);
    const other = watchRecorder(fakeRecorder() as unknown as MediaRecorder);
    const failing = fakeRecorder();
    const seen = watchRecorder(failing as unknown as MediaRecorder);
    failing.dispatchEvent(Object.assign(new Event('error'), { error: new DOMException('encoder', 'EncodingError') }));
    expect(() => seen.check()).toThrow(/EncodingError/);
    expect(() => other.check()).not.toThrow();
  });
});

describe('recordFilm', () => {
  it('makes the film again as WebM when the MP4 recorder fails, and goes straight to WebM after', async () => {
    const tried: string[] = [];
    const make = async (f: { ext: string }) => { tried.push(f.ext); if (f.ext === 'mp4') throw new RecorderFailed(); return `film.${f.ext}`; };
    const got = await recordFilm(windowOnly, make);
    expect(got.film).toBe('film.webm');
    expect(got.format.ext).toBe('webm');
    expect(tried).toEqual(['mp4', 'webm']);
    tried.length = 0;
    expect((await recordFilm(windowOnly, make)).film).toBe('film.webm');
    expect(tried).toEqual(['webm']);
  });

  it('tries the system’s MP4 encoders before WebM when the window’s MP4 recorder fails', async () => {
    // A fresh copy of the module: the test above left this run remembering that the window's MP4 recorder failed.
    vi.resetModules();
    const fresh = await import('./video-export');
    const tried: string[] = [];
    const make = async (f: { mime: string }) => { tried.push(f.mime); if (f.mime !== SYSTEM_MP4) throw new fresh.RecorderFailed(); return 'film.mp4'; };
    const got = await fresh.recordFilm(() => true, make);
    expect(got.format.mime).toBe(SYSTEM_MP4);
    expect(tried).toEqual(['video/mp4;codecs=avc1.640028,mp4a.40.2', SYSTEM_MP4]);
  });

  it('makes a film with nothing in it once more, and never gives an empty one back', async () => {
    const tried: boolean[] = [];
    const late = async (_f: unknown, again: boolean) => { tried.push(again); return new Blob(again ? ['film'] : []); };
    expect((await recordFilm(windowOnly, late)).film.size).toBe(4);
    expect(tried).toEqual([false, true]);
    await expect(recordFilm(windowOnly, async () => new Blob([]))).rejects.toThrow('no film was saved');
  });

  it('passes other failures on, and keeps MP4 when no WebM is there', async () => {
    await expect(recordFilm(() => true, async () => { throw new Error('A clip in the cut cannot be read.'); })).rejects.toThrow('cannot be read');
    await expect(recordFilm(() => true, async () => { throw new DOMException('Stopped', 'AbortError'); })).rejects.toThrow('Stopped');
    await expect(recordFilm((m) => m.startsWith('video/mp4'), async () => { throw new RecorderFailed(); })).rejects.toThrow(RecorderFailed);
    await expect(recordFilm(() => false, async () => 'x')).rejects.toThrow('cannot record');
  });
});

describe('exportSize', () => {
  it('keeps the first clip’s shape, no bigger than 1080p, in even numbers', () => {
    expect(exportSize(1280, 720)).toEqual({ width: 1280, height: 720 });
    expect(exportSize(3840, 2160)).toEqual({ width: 1920, height: 1080 });
    // A tall phone clip keeps its 1080 lines across (as 9:16 does), rather than shrinking to fit a wide frame.
    expect(exportSize(1080, 1920)).toEqual({ width: 1080, height: 1920 });
    // Asked for 4K or 720p: never bigger than the footage, and the chosen height when a shape is set.
    expect(exportSize(3840, 2160, null, 2160)).toEqual({ width: 3840, height: 2160 });
    expect(exportSize(1920, 1080, null, 2160)).toEqual({ width: 1920, height: 1080 });
    expect(exportSize(1920, 1080, null, 720)).toEqual({ width: 1280, height: 720 });
    expect(exportSize(0, 0, 9 / 16, 2160)).toEqual({ width: 2160, height: 3840 });
    expect(exportSize(161, 91)).toEqual({ width: 162, height: 92 });
    expect(exportSize(0, 0)).toEqual({ width: 1280, height: 720 });
  });
});

describe('fitRect', () => {
  it('centres the picture as large as fits', () => {
    expect(fitRect(640, 480, 1280, 720)).toEqual({ x: 160, y: 0, w: 960, h: 720 });
    expect(fitRect(1920, 1080, 1280, 720)).toEqual({ x: 0, y: 0, w: 1280, h: 720 });
    expect(fitRect(0, 0, 100, 50)).toEqual({ x: 0, y: 0, w: 100, h: 50 });
  });
});

describe('exportName', () => {
  it('is the project’s name with the format’s ending, without characters a file name cannot hold', () => {
    expect(exportName('Kestrel P2 launch', { mime: 'video/mp4', ext: 'mp4' })).toBe('Kestrel P2 launch.mp4');
    expect(exportName('a/b:c', { mime: 'video/webm', ext: 'webm' })).toBe('a b c.webm');
    expect(exportName('  ', { mime: 'video/webm', ext: 'webm' })).toBe('Film.webm');
  });
});
