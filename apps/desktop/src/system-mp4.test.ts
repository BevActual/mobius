import { afterEach, describe, expect, it, vi } from 'vitest';
import { avcCodec, encodeFrames, encoderSize, h264Config, Mp4Recorder, mp4Pictures, pcm16, systemMp4 } from './system-mp4';
import { exportFormat, picturesMissed, recordFilm, wholeFilm, RecorderFailed, SYSTEM_MP4 } from './apps/video/video-export';

afterEach(() => vi.unstubAllGlobals());

/** A canvas as encodeFrames reads it (its picture, as a JPEG). */
function fakeCanvas(width: number, height: number): HTMLCanvasElement {
  return { width, height, toBlob: (done: (b: Blob) => void) => done(new Blob(['a picture'], { type: 'image/jpeg' })) } as unknown as HTMLCanvasElement;
}

/** The shell's encoder as the window sees it, keeping what it was given. */
function fakeMp4(open: { ok: true; id: number } | { ok: false; message: string } = { ok: true, id: 7 }, coded = false) {
  const got = { shape: null as unknown, frames: [] as number[], coded: [] as [number, boolean, number][], finished: 0, cancelled: 0 };
  const api = {
    open: async (shape: unknown) => { got.shape = shape; return open; },
    frame: async (_id: number, at: number) => { got.frames.push(at); },
    ...(coded ? { coded: async (_id: number, at: number, key: boolean, h264: Uint8Array) => { got.coded.push([at, key, h264.length]); } } : {}),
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
    const film = await encodeFrames(fakeCanvas(64, 36), 25, 3, () => undefined, () => undefined, new AbortController().signal);
    expect(film?.type).toBe('video/mp4');
    expect(got.shape).toEqual({ width: 64, height: 36, fps: 25, sampleRate: 48_000, channels: 0 });
    expect(got.frames).toEqual([0, 40_000, 80_000]);
    expect(got.finished).toBe(1);
    const stop = new AbortController();
    stop.abort();
    await expect(encodeFrames(fakeCanvas(64, 36), 25, 3, () => undefined, () => undefined, stop.signal)).rejects.toThrow('Stopped');
    expect(got.cancelled).toBe(1);
  });

  it('stop when a picture is not taken, and send no more', async () => {
    const got = fakeMp4();
    const api = systemMp4()!, take = api.frame;
    api.frame = async (id, at, jpeg) => { if (at >= 80_000) throw new Error('The encoder stopped.'); await take(id, at, jpeg); };
    let drawn = 0;
    await expect(encodeFrames(fakeCanvas(64, 36), 25, 50, () => { drawn++; }, () => undefined, new AbortController().signal)).rejects.toThrow('The encoder stopped.');
    expect(got.frames).toEqual([0, 40_000]);
    expect(drawn).toBeLessThan(8);
    expect([got.finished, got.cancelled]).toEqual([0, 1]);
  });

  it('say so when they cannot make one, and the film is made the old way', async () => {
    fakeMp4({ ok: false, message: 'MP4 films need the Windows app for now.' });
    expect(await encodeFrames(fakeCanvas(64, 36), 25, 3, () => undefined, () => undefined, new AbortController().signal)).toBeNull();
  });

  it('come before WebM, and when they fail the film is made by the window’s recorder', async () => {
    const supported = (mime: string) => mime === SYSTEM_MP4 || mime === 'video/webm';
    expect(exportFormat(supported)?.mime).toBe(SYSTEM_MP4);
    const tried: string[] = [];
    const { format } = await recordFilm(supported, async (f) => { tried.push(f.mime); if (f.mime === SYSTEM_MP4) throw new RecorderFailed(); return 'film'; });
    expect(tried).toEqual([SYSTEM_MP4, 'video/webm']);
    expect(format.ext).toBe('webm');
  });
});

describe('frames encoded in the window', () => {
  it('come before the window\u2019s own MP4 recorder, whose beginning can be missing', async () => {
    fakeMp4({ ok: true, id: 7 }, true);
    fakeWebCodecs();
    // A new run: once the system's writer has failed, it is not tried again.
    vi.resetModules();
    const { recordFilm } = await import('./apps/video/video-export');
    const { format } = await recordFilm((mime) => mime !== 'video/mp4', async () => 'film');
    expect(format.mime).toBe(SYSTEM_MP4);
    fakeWebCodecs(false);
    expect((await recordFilm((mime) => mime !== 'video/mp4', async () => 'film')).format.mime).toBe('video/mp4;codecs=avc1.640028,mp4a.40.2');
  });

  /** WebCodecs as the window has it: each picture comes out as a chunk at once; `card` says whether the graphics card takes the film. */
  function fakeWebCodecs(card = true) {
    const asked: string[] = [];
    class FakeFrame { constructor(_source: unknown, readonly init: { timestamp: number }) {} get timestamp() { return this.init.timestamp; } close() {} }
    class FakeEncoder {
      state = 'unconfigured';
      encodeQueueSize = 0;
      constructor(private readonly init: { output: (chunk: unknown) => void }) {}
      static async isConfigSupported(config: VideoEncoderConfig) { asked.push(config.hardwareAcceleration!); return { supported: card || config.hardwareAcceleration !== 'prefer-hardware' }; }
      configure() { this.state = 'configured'; }
      encode(frame: FakeFrame, options: { keyFrame: boolean }) {
        this.init.output({ type: options.keyFrame ? 'key' : 'delta', timestamp: frame.timestamp, byteLength: options.keyFrame ? 5 : 2, copyTo: (b: Uint8Array) => b.fill(1) });
      }
      async flush() {}
      close() { this.state = 'closed'; }
    }
    vi.stubGlobal('VideoEncoder', FakeEncoder);
    vi.stubGlobal('VideoFrame', FakeFrame);
    return asked;
  }

  it('go to the shell as H.264, a key frame first and every two seconds, and no picture is sent whole', async () => {
    const got = fakeMp4({ ok: true, id: 7 }, true);
    fakeWebCodecs();
    const film = await encodeFrames(fakeCanvas(64, 36), 2, 6, () => undefined, () => undefined, new AbortController().signal);
    expect(film?.type).toBe('video/mp4');
    expect(got.shape).toEqual({ width: 64, height: 36, fps: 2, sampleRate: 48_000, channels: 0, video: 'h264' });
    expect(got.frames).toEqual([]);
    expect(got.coded.map(([at, key]) => [at, key])).toEqual([[0, true], [500_000, false], [1_000_000, false], [1_500_000, false], [2_000_000, true], [2_500_000, false]]);
    expect(got.finished).toBe(1);
  });

  it('use only the graphics card (the system\u2019s encoder), never a software H.264 encoder in the window', async () => {
    const got = fakeMp4({ ok: true, id: 7 }, true);
    const asked = fakeWebCodecs(false);
    await encodeFrames(fakeCanvas(64, 36), 25, 1, () => undefined, () => undefined, new AbortController().signal);
    expect(asked).toEqual(['prefer-hardware']);
    expect(got.shape).not.toHaveProperty('video');
    expect(got.frames).toEqual([0]);
  });

  it('are sent as pictures by a shell that does not take encoded frames', async () => {
    const got = fakeMp4({ ok: true, id: 7 }, false);
    fakeWebCodecs();
    await encodeFrames(fakeCanvas(64, 36), 25, 2, () => undefined, () => undefined, new AbortController().signal);
    expect(got.shape).not.toHaveProperty('video');
    expect(got.frames).toEqual([0, 40_000]);
  });

  it('are High profile at the lowest level that holds the film', () => {
    expect(avcCodec(1280, 720, 30)).toBe('avc1.64001f');
    expect(avcCodec(1920, 1080, 30)).toBe('avc1.640028');
    expect(avcCodec(1920, 1080, 60)).toBe('avc1.64002a');
    expect(avcCodec(3840, 2160, 30)).toBe('avc1.640033');
    expect(h264Config(1920, 1080, 30)).toMatchObject({ avc: { format: 'annexb' }, hardwareAcceleration: 'prefer-hardware', framerate: 30 });
  });
});

const word = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const box = (kind: string, ...inside: number[][]) => { const all = inside.flat(); return [...word(all.length + 8), ...[...kind].map((c) => c.charCodeAt(0)), ...all]; };
const track = (kind: string, id: number, count: number) => box('trak', box('tkhd', word(0), word(0), word(0), word(id)), box('mdia',
  box('mdhd', word(0), word(0), word(0), word(30_000), word(0)),
  box('hdlr', word(0), word(0), [...kind].map((c) => c.charCodeAt(0))),
  box('minf', box('stbl', box('stts', word(0), ...(count ? [word(1), word(count), word(1000)] : [word(0)]))))));
/** An MP4 with only what `mp4Pictures` reads: a sound track, then a track of `pictures`, 30 a second. */
const fakeFilm = (pictures: number) => new Uint8Array([...box('ftyp', word(0)), ...box('mdat', word(1), word(2)), ...box('moov', track('soun', 1, 9), track('vide', 2, pictures))]);
/** The same written in parts: the first says each picture's length (and size), the others one length for all. */
const fakeParts = (parts: number[]) => new Uint8Array([...box('moov', track('soun', 1, 0), track('vide', 2, 0)), ...parts.flatMap((n, k) => [
  ...box('moof', box('traf', box('tfhd', word(0x8), word(1), word(5)), box('trun', word(0), word(7))), k === 0
    ? box('traf', box('tfhd', word(0), word(2)), box('trun', word(0x301), word(n), word(0), ...Array.from({ length: n }, () => [...word(1000), ...word(3)])))
    : box('traf', box('tfhd', word(0x8), word(2), word(1000)), box('trun', word(0x1), word(n), word(0)))),
  ...box('mdat', word(0))])]);

describe('a finished film', () => {
  it('says how many pictures it holds and how long they play', () => {
    expect(mp4Pictures(fakeFilm(79))).toEqual({ pictures: 79, seconds: 79 / 30 });
    // As the window's recorder writes it: nothing in the index, the pictures in parts.
    expect(mp4Pictures(fakeParts([30, 49]))).toEqual({ pictures: 79, seconds: 79 / 30 });
    expect(mp4Pictures(new Uint8Array([0, 0, 0, 24]))).toBeNull();
    expect(mp4Pictures(fakeFilm(79).subarray(0, 150))).toBeNull();
  });

  it('is not given back when it is shorter than it was meant to be', async () => {
    const make = (pictures: number) => {
      fakeMp4();
      systemMp4()!.finish = async () => fakeFilm(pictures);
      return encodeFrames(fakeCanvas(64, 36), 30, 180, () => undefined, () => undefined, new AbortController().signal);
    };
    expect((await make(180))?.type).toBe('video/mp4');
    await expect(make(79)).rejects.toThrow('The film came out 2.6 seconds long instead of 6.0.');
  });

  it('from the window\u2019s own recorder is checked too, and one whose length cannot be read is left as it is', async () => {
    const film = (type: string) => new Blob([fakeParts([79]) as BlobPart], { type });
    await expect(wholeFilm(film('video/mp4'), 6)).rejects.toBeInstanceOf(RecorderFailed);
    expect((await wholeFilm(film('video/mp4'), 2.7)).size).toBeGreaterThan(0);
    expect((await wholeFilm(film('video/webm'), 6)).size).toBeGreaterThan(0);
  });

  it('with far fewer pictures than its length asks for says so', () => {
    expect(picturesMissed({ pictures: 170, meant: 180 })).toBe('');
    expect(picturesMissed(null)).toBe('');
    expect(picturesMissed({ pictures: 79, meant: 180 })).toContain('kept 79 of its 180 pictures');
  });
});

describe('a film recorded as it plays', () => {
  /** A recorder for a canvas, with an encoder that takes three seconds to begin, and a film of `pictures` at the end. */
  function recorder(pictures: number) {
    vi.useFakeTimers();
    const got = fakeMp4(), api = systemMp4()!, open = api.open;
    api.open = async (shape) => { await new Promise((r) => setTimeout(r, 3000)); return open(shape); };
    api.finish = async () => fakeFilm(pictures);
    const canvas = Object.assign(fakeCanvas(64, 36), { getContext: () => ({ canvas }) }) as HTMLCanvasElement;
    const rec = new Mp4Recorder({ getVideoTracks: () => [{ canvas }], getAudioTracks: () => [] } as unknown as MediaStream, 30);
    const said = { film: null as Blob | null, error: '', stopped: false };
    rec.ondataavailable = (e) => { said.film = e.data; };
    rec.onstop = () => { said.stopped = true; };
    rec.addEventListener('error', (e) => { said.error = (e as Event & { error: Error }).error.message; });
    return { got, rec, said };
  }
  afterEach(() => vi.useRealTimers());

  it('starts once the encoder is ready, so its beginning is there', async () => {
    const { got, rec, said } = recorder(180);
    expect(() => rec.start()).toThrow('not open yet');
    const ready = rec.ready();
    await vi.advanceTimersByTimeAsync(3000);
    await ready;
    rec.start();
    await vi.advanceTimersByTimeAsync(6000);
    rec.stop();
    await vi.advanceTimersByTimeAsync(100);
    expect(got.frames[0]).toBe(0);
    expect(got.frames.length).toBeGreaterThan(170);
    expect(got.frames.at(-1)!).toBeGreaterThan(5_900_000);
    expect(said).toMatchObject({ error: '', stopped: true });
    expect(said.film?.type).toBe('video/mp4');
    expect(rec.made).toEqual({ pictures: 180, meant: 180 });
  });

  it('fails when the file is shorter than what was played', async () => {
    const { rec, said } = recorder(79);
    const ready = rec.ready();
    await vi.advanceTimersByTimeAsync(3000);
    await ready;
    rec.start();
    await vi.advanceTimersByTimeAsync(6000);
    rec.stop();
    await vi.advanceTimersByTimeAsync(100);
    expect(said).toMatchObject({ film: null, stopped: true, error: 'The film came out 2.6 seconds long instead of 6.0.' });
  });
});
