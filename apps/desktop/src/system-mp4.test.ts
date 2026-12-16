import { afterEach, describe, expect, it, vi } from 'vitest';
import { encodeFrames, encoderSize, pcm16, systemMp4 } from './system-mp4';
import { exportFormat, recordFilm, RecorderFailed, SYSTEM_MP4 } from './video-export';

afterEach(() => vi.unstubAllGlobals());

/** The shell's encoder as the window sees it, keeping what it was given. */
function fakeMp4(open: { ok: true; id: number } | { ok: false; message: string } = { ok: true, id: 7 }) {
  const got = { shape: null as unknown, frames: [] as number[], finished: 0, cancelled: 0 };
  const api = {
    open: async (shape: unknown) => { got.shape = shape; return open; },
    frame: async (_id: number, at: number) => { got.frames.push(at); },
    sound: async () => undefined,
    finish: async () => { got.finished++; return new Uint8Array([0, 0, 0, 24]); },
    cancel: async () => { got.cancelled++; },
  };
  vi.stubGlobal('window', { mobius: { mp4: api } });
  vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' });
  return got;
}

describe('the system’s MP4 encoders', () => {
  it('are used only on Windows, where the shell has them', () => {
    fakeMp4();
    expect(systemMp4()).not.toBeNull();
    vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 (X11; Linux x86_64)' });
    expect(systemMp4()).toBeNull();
  });

  it('take even sizes from 16 to 4096, and sound as interleaved 16-bit samples', () => {
    expect([encoderSize(1919), encoderSize(3), encoderSize(9000)]).toEqual([1920, 16, 4096]);
    const bytes = pcm16([new Float32Array([0, 1]), new Float32Array([-1, 0.5])]);
    const v = new DataView(bytes.buffer);
    expect([v.getInt16(0, true), v.getInt16(2, true), v.getInt16(4, true), v.getInt16(6, true)]).toEqual([0, -32768, 32767, 16383]);
  });

  it('make a film frame by frame, each at its time, and stop cleanly when asked', async () => {
    const got = fakeMp4();
    const film = await encodeFrames({ width: 64, height: 36 }, 25, 3, () => new Uint8Array(64 * 36 * 4), () => undefined, new AbortController().signal);
    expect(film?.type).toBe('video/mp4');
    expect(got.shape).toEqual({ width: 64, height: 36, fps: 25, sampleRate: 48_000, channels: 0 });
    expect(got.frames).toEqual([0, 40_000, 80_000]);
    expect(got.finished).toBe(1);
    const stop = new AbortController();
    stop.abort();
    await expect(encodeFrames({ width: 64, height: 36 }, 25, 3, () => new Uint8Array(1), () => undefined, stop.signal)).rejects.toThrow('Stopped');
    expect(got.cancelled).toBe(1);
  });

  it('say so when they cannot make one, and the film is made the old way', async () => {
    fakeMp4({ ok: false, message: 'MP4 films need the Windows app for now.' });
    expect(await encodeFrames({ width: 64, height: 36 }, 25, 3, () => new Uint8Array(1), () => undefined, new AbortController().signal)).toBeNull();
  });

  it('come first among the formats, and when they fail the film is made by the window’s recorder', async () => {
    const supported = (mime: string) => mime === SYSTEM_MP4 || mime === 'video/webm';
    expect(exportFormat(supported)?.mime).toBe(SYSTEM_MP4);
    const tried: string[] = [];
    const { format } = await recordFilm(supported, async (f) => { tried.push(f.mime); if (f.mime === SYSTEM_MP4) throw new RecorderFailed(); return 'film'; });
    expect(tried).toEqual([SYSTEM_MP4, 'video/webm']);
    expect(format.ext).toBe('webm');
  });
});
