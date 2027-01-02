/**
 * MP4 films made with the system's own MP4 writer (docs/design/mp4-export.md): Windows' Media Foundation, through
 * `window.mobius.mp4`. The window draws each frame and mixes the sound. Where the window can encode H.264 on the
 * graphics card (WebCodecs, through the system's own encoder), it sends only the encoded frames and the shell puts them in
 * the file; otherwise each picture goes over as a JPEG and the shell encodes it. Where
 * the system's writer is not there (another system, the preview), `open` says so and the apps make the film as before.
 */
import { afterPaint } from '../../ui/frame';
import type { Mp4Shape } from '@mobius/shared';

type Mp4Api = NonNullable<Window['mobius']['mp4']>;
// Only Windows has them for now (Mac's come later): elsewhere the film goes straight to the window's own recorder,
// rather than starting, being told no, and starting again.
export const systemMp4 = (): Mp4Api | null =>
  typeof window !== 'undefined' && typeof navigator !== 'undefined' && /Windows/.test(navigator.userAgent) ? window.mobius?.mp4 ?? null : null;

/** Encoders want even sizes, 16 to 4096. */
export const encoderSize = (v: number): number => Math.max(16, Math.min(4096, Math.round(v / 2) * 2));

const JPEG_QUALITY = 0.95;

/** The worker that makes the JPEGs, once one is wanted; null where there can be none. */
let maker: Worker | null | undefined;
let made = 0;
const wanted = new Map<number, { done: (jpeg: Uint8Array) => void; failed: (e: Error) => void }>();

function jpegMaker(): Worker | null {
  if (maker !== undefined) return maker;
  maker = null;
  if (typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined' || typeof createImageBitmap === 'undefined') return null;
  try {
    const worker = maker = new Worker(new URL('./film-jpeg.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e: MessageEvent<{ id: number; jpeg?: Uint8Array; error?: string }>) => {
      const want = wanted.get(e.data.id);
      wanted.delete(e.data.id);
      if (e.data.jpeg) want?.done(e.data.jpeg);
      else want?.failed(new Error(e.data.error));
    };
    worker.onerror = () => {
      maker = null;
      worker.terminate();
      for (const want of wanted.values()) want.failed(new Error('The film\u2019s picture cannot be read.'));
      wanted.clear();
    };
  } catch { maker = null; }
  return maker;
}

/**
 * A canvas's picture now, as a JPEG for the shell to encode. Whole pixels took a third of a second a 1080p frame to
 * cross to the shell; this is some thirty times smaller, and finer than the film it goes into. It is made in a worker:
 * the window's own `toBlob` waits until the window is idle, so a film made on a busy computer stood still for up to a
 * second at a time.
 */
export async function jpegOf(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  const worker = jpegMaker();
  if (!worker) {
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', JPEG_QUALITY));
    if (!blob) throw new Error('The film\u2019s picture cannot be read.');
    return new Uint8Array(await blob.arrayBuffer());
  }
  // The picture is taken here, before anything more is drawn on the canvas.
  const picture = await createImageBitmap(canvas);
  return new Promise((done, failed) => {
    const id = ++made;
    wanted.set(id, { done, failed });
    worker.postMessage({ id, picture, quality: JPEG_QUALITY }, [picture]);
  });
}

/** Sound as the encoder takes it: the channels interleaved as 16-bit little-endian samples. */
export function pcm16(channels: readonly Float32Array[]): Uint8Array {
  const n = channels[0]?.length ?? 0;
  const out = new DataView(new ArrayBuffer(n * channels.length * 2));
  for (let i = 0; i < n; i++) {
    channels.forEach((c, k) => {
      const v = Math.max(-1, Math.min(1, c[i] ?? 0));
      out.setInt16((i * channels.length + k) * 2, v < 0 ? v * 0x8000 : v * 0x7fff, true);
    });
  }
  return new Uint8Array(out.buffer);
}

/**
 * The H.264 profile and level for a film's size and rate: High profile, at the lowest level that holds it (a player
 * may refuse a film whose level is too low for it).
 */
export function avcCodec(width: number, height: number, fps: number): string {
  const blocks = Math.ceil(width / 16) * Math.ceil(height / 16);
  // [most blocks a frame, most blocks a second, level]
  const levels: [number, number, string][] = [[3600, 108_000, '1f'], [5120, 216_000, '20'], [8192, 245_760, '28'], [8704, 522_240, '2a'], [22_080, 589_824, '32'], [36_864, 983_040, '33'], [36_864, 2_073_600, '34'], [139_264, 4_177_920, '3c']];
  const level = levels.find(([most, rate]) => blocks <= most && blocks * fps <= rate) ?? levels[levels.length - 1]!;
  return `avc1.6400${level[2]}`;
}

/** What the window's H.264 encoder is set up with: Annex B (the frames as the shell takes them), on the graphics card. */
export function h264Config(width: number, height: number, fps: number): VideoEncoderConfig {
  const bitrate = Math.round(Math.max(2_000_000, Math.min(40_000_000, width * height * fps * 0.15)));
  return { codec: avcCodec(width, height, fps), width, height, framerate: fps, bitrate, avc: { format: 'annexb' }, hardwareAcceleration: 'prefer-hardware', latencyMode: 'quality' };
}

/** Whether this window may encode H.264 itself for the shell: the shell takes encoded frames and WebCodecs is here. */
const mayCode = (api: Mp4Api): boolean => typeof api.coded === 'function' && typeof VideoEncoder === 'function' && typeof VideoFrame === 'function';

/**
 * The encoder set-up this window can use for the film; null where it cannot encode it. The graphics card's encoder
 * only (`prefer-hardware`, which Chromium does not let fall back to software): on Windows that is a Media Foundation
 * encoder, the system's own, licensed with it. A software H.264 encoder in the window would be one Mobius ships
 * (a Chromium built with OpenH264), which Andrew's decision rules out; without a card the film goes the other ways.
 */
export async function h264Here(api: Mp4Api, width: number, height: number, fps: number): Promise<VideoEncoderConfig | null> {
  if (!mayCode(api)) return null;
  try {
    const config = h264Config(width, height, fps);
    if ((await VideoEncoder.isConfigSupported(config)).supported) return config;
  } catch { /* not here */ }
  return null;
}

/** Whether a film of this size can be encoded in the window and written by the system here (frame by frame, quick). */
export async function framesHere(width: number, height: number, fps: number): Promise<boolean> {
  const api = systemMp4();
  return api !== null && (await h264Here(api, encoderSize(width), encoderSize(height), fps)) !== null;
}

/**
 * The window's H.264 encoder for one film: pictures go in, and each encoded frame goes to the shell in order, a key
 * frame first and every two seconds. `behind` says how much is still in hand, so the caller can wait or skip.
 */
class H264 {
  private readonly encoder: VideoEncoder;
  private sending: Promise<unknown> = Promise.resolve();
  private pending = 0;
  private count = 0;
  private failure: Error | null = null;
  private readonly keyEvery: number;
  sent = 0;
  private trying = false;

  constructor(api: Mp4Api, id: number, config: VideoEncoderConfig, private readonly fps: number, private readonly onFail: (e: Error) => void = () => undefined) {
    this.keyEvery = Math.max(1, Math.round(fps * 2));
    this.encoder = new VideoEncoder({
      output: (chunk) => {
        if (this.trying) return;
        const bytes = new Uint8Array(chunk.byteLength);
        chunk.copyTo(bytes);
        const key = chunk.type === 'key';
        const at = chunk.timestamp;
        this.pending++;
        this.sending = this.sending.then(() => inTime(api.coded!(id, at, key, bytes), PART_MS, 'an encoded frame')).then(() => { this.sent++; }).catch((e: unknown) => this.fail(e)).finally(() => { this.pending--; });
      },
      error: (e) => this.fail(e),
    });
    this.encoder.configure(config);
  }

  private fail(e: unknown): void {
    if (this.failure) return;
    this.failure = e instanceof Error ? e : new Error(String(e));
    this.onFail(this.failure);
  }

  get behind(): number {
    return this.encoder.state === 'configured' ? this.encoder.encodeQueueSize + this.pending : 0;
  }

  get failed(): Error | null {
    return this.failure;
  }

  /** The picture on `source` now, `atUs` into the film. */
  encode(source: CanvasImageSource, atUs: number): void {
    if (this.failure) throw this.failure;
    const frame = new VideoFrame(source, { timestamp: Math.round(atUs), duration: Math.round(1_000_000 / this.fps) });
    try { this.encoder.encode(frame, { keyFrame: this.count % this.keyEvery === 0 }); } finally { frame.close(); }
    this.count++;
  }

  /**
   * Until the card has encoded a picture (not in the film): it can take seconds to begin, and a film that plays
   * meanwhile would lose what is shown.
   */
  async begun(source: CanvasImageSource): Promise<void> {
    const frame = new VideoFrame(source, { timestamp: 0 });
    this.trying = true;
    try {
      this.encoder.encode(frame, { keyFrame: true });
      frame.close();
      await inTime(this.encoder.flush(), PART_MS, 'its first picture');
    } finally { this.trying = false; }
    if (this.failure) throw this.failure;
  }

  /** Until it has taken fewer than `most` (or failed). */
  async wait(most: number): Promise<void> {
    while (this.behind >= most && !this.failure) await new Promise((r) => setTimeout(r, 2));
  }

  /** Every frame encoded and sent. */
  async finish(): Promise<void> {
    if (!this.failure) await inTime(this.encoder.flush(), FINISH_MS, 'the last frames').catch((e: unknown) => this.fail(e));
    await this.sending;
    this.close();
    if (this.failure) throw this.failure;
  }

  close(): void {
    if (this.encoder.state !== 'closed') this.encoder.close();
  }
}

/** An encoder call that has not answered in `ms` counts as the encoder having stopped. */
export function inTime<T>(p: Promise<T>, ms: number, what: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([p, new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new SystemMp4Failed(`The system\u2019s MP4 encoder did not answer (${what}).`)), ms); })])
    .finally(() => clearTimeout(timer));
}
/** How long one picture or piece of sound may take, and the film's end. */
const PART_MS = 10_000;
const FINISH_MS = 60_000;
/** Said in the window's log (and so in the tests' logs), to see what the encoder did. */
const say = (what: string) => console.log(`[mobius] mp4: ${what}`);

/** The encoder said no, or stopped part way: the film is made the old way instead. */
export class SystemMp4Failed extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SystemMp4Failed';
  }
}

/**
 * How many pictures a finished MP4 holds and how long they play, read from its own index (moov: the picture track's
 * mdhd and stts) or, as the window's recorder writes it, from its parts (moof); null when it cannot be read so.
 */
export function mp4Pictures(bytes: Uint8Array): { pictures: number; seconds: number } | null {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  type Box = { from: number; to: number };
  const boxes = (within: Box, kind: string): Box[] => {
    const found: Box[] = [];
    for (let at = within.from; at + 8 <= within.to;) {
      let size = v.getUint32(at), head = 8;
      if (size === 1 && at + 16 <= within.to) { size = Number(v.getBigUint64(at + 8)); head = 16; }
      if (size === 0) size = within.to - at;
      if (size < head || at + size > within.to) break;
      if (String.fromCharCode(...bytes.subarray(at + 4, at + 8)) === kind) found.push({ from: at + head, to: at + size });
      at += size;
    }
    return found;
  };
  const inside = (box: Box, ...path: string[]): Box | null => path.reduce<Box | null>((b, kind) => (b ? boxes(b, kind)[0] ?? null : null), box);
  try {
    const moov = boxes({ from: 0, to: bytes.length }, 'moov')[0];
    for (const trak of moov ? boxes(moov, 'trak') : []) {
      const kind = inside(trak, 'mdia', 'hdlr'), clock = inside(trak, 'mdia', 'mdhd'), times = inside(trak, 'mdia', 'minf', 'stbl', 'stts');
      if (!kind || !clock || !times || String.fromCharCode(...bytes.subarray(kind.from + 8, kind.from + 12)) !== 'vide') continue;
      const rate = v.getUint32(clock.from + (v.getUint8(clock.from) === 1 ? 20 : 12));
      let pictures = 0, length = 0;
      for (let i = 0, n = v.getUint32(times.from + 4); i < n; i++) {
        const count = v.getUint32(times.from + 8 + i * 8);
        pictures += count;
        length += count * v.getUint32(times.from + 12 + i * 8);
      }
      const head = boxes(trak, 'tkhd')[0];
      const id = head ? v.getUint32(head.from + (v.getUint8(head.from) === 1 ? 20 : 12)) : 0;
      // Written in parts: each has its own pictures, as long as they say, or as the part or the film says for all.
      const extend = moov ? boxes(moov, 'mvex').flatMap((m) => boxes(m, 'trex')).find((t) => v.getUint32(t.from + 4) === id) : undefined;
      const usual = extend ? v.getUint32(extend.from + 12) : 0;
      for (const part of boxes({ from: 0, to: bytes.length }, 'moof').flatMap((m) => boxes(m, 'traf'))) {
        const about = boxes(part, 'tfhd')[0];
        if (!about || v.getUint32(about.from + 4) !== id) continue;
        const has = v.getUint32(about.from) & 0xffffff;
        const each = has & 0x8 ? v.getUint32(about.from + 8 + (has & 0x1 ? 8 : 0) + (has & 0x2 ? 4 : 0)) : usual;
        for (const run of boxes(part, 'trun')) {
          const flags = v.getUint32(run.from) & 0xffffff, count = v.getUint32(run.from + 4);
          const step = [0x100, 0x200, 0x400, 0x800].filter((f) => flags & f).length * 4;
          const first = run.from + 8 + (flags & 0x1 ? 4 : 0) + (flags & 0x4 ? 4 : 0);
          pictures += count;
          for (let i = 0; i < count; i++) length += flags & 0x100 ? v.getUint32(first + i * step) : each;
        }
      }
      return rate > 0 ? { pictures, seconds: length / rate } : null;
    }
  } catch { /* cut short: not one that can be read */ }
  return null;
}

/** Whether a film of `got` seconds is shorter than the `seconds` played into it, past what stopping and starting loses. */
export const tooShort = (got: number, seconds: number): boolean => got < seconds - Math.max(0.5, seconds * 0.02);
export const shortBy = (got: number, seconds: number): string => `The film came out ${got.toFixed(1)} seconds long instead of ${seconds.toFixed(1)}.`;

/** Fails for a finished film that is shorter than it was meant to be: it is made another way, never called done. */
export function mustLast(bytes: Uint8Array, seconds: number): { pictures: number; seconds: number } | null {
  const got = mp4Pictures(bytes);
  if (got && tooShort(got.seconds, seconds)) throw new SystemMp4Failed(shortBy(got.seconds, seconds));
  return got;
}

/**
 * Makes a film frame by frame, not in real time: `draw(i)` draws frame `i` on `canvas` (a 2D one, of an even size).
 * For films with no sound whose every frame can be drawn when asked (Motion, Scene). The window encodes the frames
 * itself where it can, else the shell does. Null when the system has no MP4 writer here.
 */
export async function encodeFrames(
  canvas: HTMLCanvasElement, fps: number, frames: number, draw: (i: number) => void | Promise<void>,
  progress: (u: number) => void, signal: AbortSignal,
): Promise<Blob | null> {
  const api = systemMp4();
  if (!api) return null;
  const { width, height } = canvas;
  const began = performance.now();
  const config = await h264Here(api, width, height, fps);
  const opened = await inTime(api.open({ width, height, fps, sampleRate: 48_000, channels: 0, ...(config ? { video: 'h264' as const } : {}) }), PART_MS, 'open');
  if (!opened.ok) { say(`not made here: ${opened.message}`); return null; }
  const { id } = opened;
  const coder = config ? new H264(api, id, config, fps) : null;
  say(`${frames} frames of ${width} \u00d7 ${height} at ${fps} a second, ${coder ? 'encoded on the graphics card' : 'encoded by the shell'}, opened in ${Math.round(performance.now() - began)} ms`);
  let done = false;
  // Pictures on their way to the shell, which takes them in order while the next is drawn.
  const going: Promise<void>[] = [];
  let last = Promise.resolve(), drawn = performance.now();
  try {
    for (let i = 0; i < frames; i++) {
      if (signal.aborted) throw new DOMException('Stopped', 'AbortError');
      await draw(i);
      const at = (i * 1_000_000) / fps;
      if (coder) {
        coder.encode(canvas, at);
        await coder.wait(6);
        if (coder.failed) throw coder.failed;
      } else {
        const jpeg = jpegOf(canvas), before = last;
        last = Promise.all([jpeg, before]).then(([bytes]) => inTime(api.frame(id, at, bytes), PART_MS, `frame ${i + 1} of ${frames}`));
        last.catch(() => undefined);
        going.push(last);
        if (going.length > 3) await going.shift();
      }
      progress((i + 1) / frames);
      if ((i + 1) % 15 === 0) say(`${i + 1} frames in ${Math.round(performance.now() - began)} ms`);
      // A breath now and then, so the window still answers (Cancel) while a long film is made; four times a second a
      // whole frame of its own, which a slow computer otherwise never comes to.
      if (performance.now() - drawn > 250) { await new Promise<void>((r) => { afterPaint(r, 30); }); drawn = performance.now(); } else if (i % 8 === 7) await new Promise((r) => setTimeout(r, 0));
    }
    await last;
    if (coder) await coder.finish();
    const bytes = await inTime(api.finish(id), FINISH_MS, 'finish');
    done = true;
    const got = mustLast(bytes, frames / fps);
    if (got && got.pictures < frames * 0.98 - 1) throw new SystemMp4Failed(`The film holds ${got.pictures} pictures of ${frames}.`);
    say(`${frames} frames of ${width} \u00d7 ${height} made in ${Math.round(performance.now() - began)} ms (${bytes.length} bytes)`);
    return new Blob([bytes as BlobPart], { type: 'video/mp4' });
  } catch (e) {
    if (!(e instanceof DOMException && e.name === 'AbortError')) say(`stopped: ${e instanceof Error ? e.message : String(e)}`);
    throw e;
  } finally {
    coder?.close();
    if (!done) await api.cancel(id).catch(() => undefined);
  }
}

/**
 * A recorder for a canvas's stream and its sound, in the shape of the window's MediaRecorder (start, pause, resume,
 * stop, `ondataavailable`, `onstop`, an `error` event), that makes the film with the system's MP4 writer. The picture
 * is read from the canvas the stream is captured from, `fps` times a second while recording, and encoded in the
 * window where it can be (else sent as a JPEG); the sound is read from the stream's audio track. Time spent paused is
 * left out of the film, as MediaRecorder leaves it out.
 *
 * The film is opened by `ready`, which must be over before `start`: the system's encoder can take seconds to begin, and
 * what is drawn meanwhile would be missing from the film's beginning.
 */
export class Mp4Recorder extends EventTarget {
  state: RecordingState = 'inactive';
  ondataavailable: ((e: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;
  private readonly api: Mp4Api;
  private readonly canvas: HTMLCanvasElement;
  private readonly read: { g: CanvasRenderingContext2D | null };
  private audio: AudioContext | null = null;
  private tap: ScriptProcessorNode | null = null;
  private id: Promise<number> | null = null;
  private chain: Promise<unknown> = Promise.resolve();
  private waiting = 0;
  private timer: ReturnType<typeof setInterval> | null = null;
  /** Recording time (ms) before the last start or resume, and when that was. */
  private before = 0;
  private since = 0;
  private samples = 0;
  private failure: Error | null = null;
  private shape: Mp4Shape | null = null;
  /** Encodes the pictures here; null when they are sent whole. */
  private coder: H264 | null = null;
  private opened = false;
  /** When the last picture taken is shown (ms into the film). */
  private lastAt = -1;
  /** Once the film is made: how many pictures it holds and how many its length asks for. */
  made: { pictures: number; meant: number } | null = null;

  constructor(private readonly stream: MediaStream, private readonly fps = 30) {
    super();
    const api = systemMp4();
    const track = stream.getVideoTracks()[0] as (MediaStreamTrack & { canvas?: HTMLCanvasElement }) | undefined;
    if (!api || !track?.canvas) throw new SystemMp4Failed('MP4 films need the Windows app for now.');
    this.api = api;
    this.canvas = track.canvas;
    const [w, h] = [encoderSize(this.canvas.width), encoderSize(this.canvas.height)];
    const own = w === this.canvas.width && h === this.canvas.height ? this.canvas.getContext('2d') : null;
    if (own) this.read = { g: own };
    else {
      // A WebGL canvas, or one the encoder cannot take at its size: read through a 2D copy of the encoder's size.
      const copy = document.createElement('canvas');
      copy.width = w;
      copy.height = h;
      this.read = { g: copy.getContext('2d', { willReadFrequently: true }) };
    }
  }

  private now(): number {
    return this.before + (this.state === 'recording' ? performance.now() - this.since : 0);
  }

  /** Jobs go to the encoder one after another. */
  private send(job: (id: number) => Promise<unknown>): void {
    if (this.failure || !this.id) return;
    const id = this.id;
    this.waiting++;
    this.chain = this.chain.then(async () => inTime(job(await id), PART_MS, 'a part of the film')).catch((e: unknown) => this.fail(e)).finally(() => { this.waiting--; });
  }

  private fail(e: unknown): void {
    if (this.failure) return;
    this.failure = e instanceof Error ? e : new Error(String(e));
    say(`stopped: ${this.failure.message}`);
    this.dispatchEvent(Object.assign(new Event('error'), { error: this.failure }));
  }

  /** Opens the film. Over when it takes pictures, or when it cannot be made (the `error` event says why). */
  async ready(): Promise<void> {
    if (this.id) { await this.id.catch(() => undefined); return; }
    const shape: Mp4Shape = this.shape = { width: this.read.g?.canvas.width ?? encoderSize(this.canvas.width), height: this.read.g?.canvas.height ?? encoderSize(this.canvas.height), fps: this.fps, sampleRate: 48_000, channels: this.stream.getAudioTracks()[0] ? 2 : 0 };
    const began = performance.now();
    this.id = (async () => {
      const config = await h264Here(this.api, shape.width, shape.height, this.fps);
      if (config) this.shape = { ...shape, video: 'h264' };
      const o = await inTime(this.api.open(this.shape!), PART_MS, 'open');
      if (!o.ok) throw new SystemMp4Failed(o.message);
      try {
        if (config) {
          this.coder = new H264(this.api, o.id, config, this.fps, (e) => this.fail(e));
          await this.coder.begun(this.shown());
        }
      } catch (e) {
        this.coder?.close();
        await this.api.cancel(o.id).catch(() => undefined);
        throw e;
      }
      say(`${this.coder ? 'encoding on the graphics card' : 'encoded by the shell'}, opened in ${Math.round(performance.now() - began)} ms`);
      this.opened = true;
      return o.id;
    })();
    await this.id.catch((e: unknown) => this.fail(e));
  }

  start(): void {
    if (this.state !== 'inactive') throw new DOMException('Already recording', 'InvalidStateError');
    if (!this.opened) throw new DOMException('The film is not open yet', 'InvalidStateError');
    const sound = this.stream.getAudioTracks()[0];
    if (sound) {
      // 48 kHz always, whatever the window mixes at: the encoder takes 44.1 or 48 kHz.
      const audio = new AudioContext({ sampleRate: 48_000 });
      const tap = audio.createScriptProcessor(4096, 2, 2);
      tap.onaudioprocess = (e) => {
        if (this.state !== 'recording') return;
        const left = new Float32Array(e.inputBuffer.getChannelData(0));
        const right = new Float32Array(e.inputBuffer.numberOfChannels > 1 ? e.inputBuffer.getChannelData(1) : left);
        const at = (this.samples * 1_000_000) / audio.sampleRate;
        this.samples += left.length;
        const pcm = pcm16([left, right]);
        this.send((id) => this.api.sound(id, at, pcm));
      };
      audio.createMediaStreamSource(new MediaStream([sound])).connect(tap).connect(audio.destination);
      void audio.resume().catch(() => undefined);
      this.audio = audio;
      this.tap = tap;
    }
    this.state = 'recording';
    this.since = performance.now();
    const picture = () => { if (this.state === 'recording') this.picture(this.now(), false); };
    picture();
    this.timer = setInterval(picture, 1000 / this.fps);
  }

  /** The picture as the encoder takes it (a copy of its size where the canvas is not). */
  private shown(): HTMLCanvasElement {
    const g = this.read.g;
    if (g && g.canvas !== this.canvas) g.drawImage(this.canvas, 0, 0, g.canvas.width, g.canvas.height);
    return g?.canvas ?? this.canvas;
  }

  /** Takes the picture on the canvas for `ms` into the film; unless it `must` be in, it is left out while the encoder is behind (the last one shows on). */
  private picture(ms: number, must: boolean): void {
    if (this.failure || (!must && (this.coder ? this.coder.behind > 3 : this.waiting > 2))) return;
    const source = this.shown();
    this.lastAt = ms;
    const at = ms * 1000;
    if (this.coder) {
      try { this.coder.encode(source, at); } catch (e) { this.fail(e); }
      return;
    }
    const jpeg = jpegOf(source);
    jpeg.catch(() => undefined);
    this.send(async (id) => this.api.frame(id, at, await jpeg));
  }

  pause(): void {
    if (this.state !== 'recording') throw new DOMException('Not recording', 'InvalidStateError');
    this.before = this.now();
    this.state = 'paused';
    // The sound read while paused is left out: the next part starts where the picture does.
    this.samples = Math.round((this.before / 1000) * (this.audio?.sampleRate ?? 48_000));
  }

  resume(): void {
    if (this.state !== 'paused') throw new DOMException('Not paused', 'InvalidStateError');
    this.since = performance.now();
    this.state = 'recording';
  }

  stop(): void {
    if (this.state === 'inactive') return;
    if (this.state === 'recording') this.before = this.now();
    this.state = 'inactive';
    // An encoder that was behind at the end still gets the last picture, so the film is as long as it was meant to be.
    if (this.before - this.lastAt > 2000 / this.fps) this.picture(this.before, true);
    this.halt();
    const id = this.id;
    void this.chain.then(async () => {
      if (!id) return;
      const job = await id.catch(() => null);
      if (job === null) return;
      if (this.coder && !this.failure) await this.coder.finish().catch((e: unknown) => this.fail(e));
      this.coder?.close();
      if (this.failure) { await this.api.cancel(job).catch(() => undefined); return; }
      const bytes = await inTime(this.api.finish(job), FINISH_MS, 'finish');
      const seconds = this.before / 1000, got = mustLast(bytes, seconds);
      if (got) this.made = { pictures: got.pictures, meant: Math.round(seconds * this.fps) };
      say(`film of ${this.shape?.width} \u00d7 ${this.shape?.height} made (${bytes.length} bytes, ${got ? `${got.pictures} pictures in ${got.seconds.toFixed(2)} s` : 'not counted'}, meant ${seconds.toFixed(2)} s)`);
      this.ondataavailable?.({ data: new Blob([bytes as BlobPart], { type: 'video/mp4' }) });
    }).catch((e: unknown) => this.fail(e)).finally(() => this.onstop?.());
  }

  private halt(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    if (this.tap) { this.tap.onaudioprocess = null; this.tap.disconnect(); }
    this.tap = null;
    if (this.audio) void this.audio.close().catch(() => undefined);
    this.audio = null;
  }
}
