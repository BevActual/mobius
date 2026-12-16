/**
 * MP4 films made by the system's own encoders (docs/design/mp4-export.md): Windows' Media Foundation, through
 * `window.mobius.mp4`. The window draws each frame and mixes the sound; the shell encodes them. Where the system's
 * encoders are not there (another system, the preview), `open` says so and the apps make the film as before.
 */
import type { Mp4Shape } from '@mobius/shared';

type Mp4Api = NonNullable<Window['mobius']['mp4']>;
// Only Windows has them for now (Mac's come later): elsewhere the film goes straight to the window's own recorder,
// rather than starting, being told no, and starting again.
export const systemMp4 = (): Mp4Api | null =>
  typeof window !== 'undefined' && typeof navigator !== 'undefined' && /Windows/.test(navigator.userAgent) ? window.mobius?.mp4 ?? null : null;

/** Encoders want even sizes, 16 to 4096. */
export const encoderSize = (v: number): number => Math.max(16, Math.min(4096, Math.round(v / 2) * 2));

/** A canvas's picture as RGBA bytes, as the encoder takes them; a WebGL canvas is read through a 2D one. */
export function pictureOf(canvas: HTMLCanvasElement, via?: { g: CanvasRenderingContext2D | null }): Uint8Array {
  let g = via?.g ?? null;
  if (!g) {
    const own = canvas.getContext('2d', { willReadFrequently: true });
    if (own) g = own;
  }
  if (!g) throw new Error('The film’s picture cannot be read.');
  if (g.canvas !== canvas) g.drawImage(canvas, 0, 0, g.canvas.width, g.canvas.height);
  const { data } = g.getImageData(0, 0, g.canvas.width, g.canvas.height);
  return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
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
 * Makes a film frame by frame, not in real time: `draw(i)` draws frame `i` and gives its picture. For films with no
 * sound whose every frame can be drawn when asked (Motion, Scene). Null when the system has no encoders here.
 */
export async function encodeFrames(
  size: { width: number; height: number }, fps: number, frames: number, draw: (i: number) => Uint8Array,
  progress: (u: number) => void, signal: AbortSignal,
): Promise<Blob | null> {
  const api = systemMp4();
  if (!api) return null;
  const began = performance.now();
  const opened = await inTime(api.open({ width: size.width, height: size.height, fps, sampleRate: 48_000, channels: 0 }), PART_MS, 'open');
  if (!opened.ok) { say(`not made here: ${opened.message}`); return null; }
  const { id } = opened;
  say(`${frames} frames of ${size.width} \u00d7 ${size.height} at ${fps} a second, opened in ${Math.round(performance.now() - began)} ms`);
  let done = false;
  try {
    for (let i = 0; i < frames; i++) {
      if (signal.aborted) throw new DOMException('Stopped', 'AbortError');
      await inTime(api.frame(id, (i * 1_000_000) / fps, draw(i)), PART_MS, `frame ${i + 1} of ${frames}`);
      progress((i + 1) / frames);
      if ((i + 1) % 15 === 0) say(`${i + 1} frames in ${Math.round(performance.now() - began)} ms`);
      // A breath now and then, so the window still answers (Stop) while a long film is made.
      if (i % 8 === 7) await new Promise((r) => setTimeout(r, 0));
    }
    const bytes = await inTime(api.finish(id), FINISH_MS, 'finish');
    done = true;
    say(`${frames} frames of ${size.width} \u00d7 ${size.height} made in ${Math.round(performance.now() - began)} ms (${bytes.length} bytes)`);
    return new Blob([bytes as BlobPart], { type: 'video/mp4' });
  } catch (e) {
    if (!(e instanceof DOMException && e.name === 'AbortError')) say(`stopped: ${e instanceof Error ? e.message : String(e)}`);
    throw e;
  } finally {
    if (!done) await api.cancel(id).catch(() => undefined);
  }
}

/**
 * A recorder for a canvas's stream and its sound, in the shape of the window's MediaRecorder (start, pause, resume,
 * stop, `ondataavailable`, `onstop`, an `error` event), that makes the film with the system's encoders. The picture is
 * read from the canvas the stream is captured from, `fps` times a second while recording; the sound is read from the
 * stream's audio track. Time spent paused is left out of the film, as MediaRecorder leaves it out.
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

  /** Jobs go to the encoder one after another; a picture is left out while it is behind (the last one shows on). */
  private send(job: (id: number) => Promise<unknown>, skippable: boolean): void {
    if (this.failure || !this.id) return;
    if (skippable && this.waiting > 2) return;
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

  start(): void {
    if (this.state !== 'inactive') throw new DOMException('Already recording', 'InvalidStateError');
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
        this.send((id) => this.api.sound(id, at, pcm), false);
      };
      audio.createMediaStreamSource(new MediaStream([sound])).connect(tap).connect(audio.destination);
      void audio.resume().catch(() => undefined);
      this.audio = audio;
      this.tap = tap;
    }
    const shape: Mp4Shape = this.shape = { width: this.read.g?.canvas.width ?? encoderSize(this.canvas.width), height: this.read.g?.canvas.height ?? encoderSize(this.canvas.height), fps: this.fps, sampleRate: 48_000, channels: sound ? 2 : 0 };
    this.id = inTime(this.api.open(shape), PART_MS, 'open').then((o) => {
      if (!o.ok) throw new SystemMp4Failed(o.message);
      return o.id;
    });
    this.id.catch((e: unknown) => this.fail(e));
    this.state = 'recording';
    this.since = performance.now();
    const picture = () => {
      if (this.state !== 'recording') return;
      const at = this.now() * 1000;
      let rgba: Uint8Array;
      try { rgba = pictureOf(this.canvas, this.read); } catch (e) { this.fail(e); return; }
      this.send((id) => this.api.frame(id, at, rgba), true);
    };
    picture();
    this.timer = setInterval(picture, 1000 / this.fps);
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
    this.halt();
    const id = this.id;
    void this.chain.then(async () => {
      if (!id) return;
      const job = await id.catch(() => null);
      if (job === null) return;
      if (this.failure) { await this.api.cancel(job).catch(() => undefined); return; }
      const bytes = await inTime(this.api.finish(job), FINISH_MS, 'finish');
      say(`film of ${this.shape?.width} \u00d7 ${this.shape?.height} made (${bytes.length} bytes)`);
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
