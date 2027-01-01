import type { RecordedClick, RecordingAbout, RecordingKind } from '@mobius/shared';
import { isNotesFailure, type NotesFailure } from '@mobius/shared';
import { heardFrom } from '../../common/media/sound-devices';

/**
 * Recording, with the window's own recorder: what is chosen is opened, written to disk piece by piece as it comes, and
 * finished when it is stopped. The screen, the camera and the voice are separate tracks, so each can be used alone later.
 */

/** What is recorded. `source`: the screen or window, as the shell names it (`screen:0:0`). */
export interface RecordingWish {
  kind: Exclude<RecordingKind, 'screenshot'>;
  source?: string | undefined;
  /** Only this part of the screen, as shares of it. */
  part?: Part | undefined;
  /** A camera beside the screen, by its device id; null for none. A camera recording has one always. */
  camera: string | null;
  /** The microphone, by its device id; null for none. */
  mic: string | null;
  /** The computer's own sound, with the screen. */
  sound: boolean;
}
export interface Part { x: number; y: number; w: number; h: number }

/** How often a piece is written, so what is lost if the power goes is at most this (milliseconds). */
const PIECE_MS = 2000;
/** A picture that stands whole at least this often, so the film can be jumped about in. */
const KEY_MS = 2000;
/**
 * When recording stops, pictures still wait to be encoded, and `stop` would throw them away: a second or more of a big
 * screen on a busy computer. So it is paused first, until nothing more has come out for a moment.
 */
const QUIET_MS = 500;
/** No longer than this, however slow the computer is. */
const LATE_MS = 10_000;
/** How long the first picture of a screen is waited for. */
const FIRST_MS = 2000;
const RATES: Readonly<Record<string, number>> = { screen: 8_000_000, camera: 4_000_000 };
const PICTURE = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'];
const VOICE = ['audio/webm;codecs=opus', 'audio/webm'];

/** Why something could not be recorded, in words. */
export function whyNot(e: unknown, what: 'screen' | 'camera' | 'microphone' | 'sound'): string {
  const name = e instanceof Error || e instanceof DOMException ? e.name : '';
  if (what === 'screen') return name === 'NotReadableError' ? 'That window can’t be recorded. Try the whole screen instead.' : 'The screen could not be recorded.';
  if (what === 'sound') return 'The computer’s sound could not be recorded.';
  const it = what === 'camera' ? 'camera' : 'microphone';
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return `No ${it} was found.`;
  if (name === 'NotAllowedError') return `Mobius may not use the ${it}. Allow it in Windows’ privacy settings.`;
  if (name === 'NotReadableError') return `Another app is using the ${it}.`;
  return `The ${it} could not be used.`;
}

/** Chromium's own way to a screen by its name; the shell lets it through once after `recording.allow`. */
export function openScreen(source: string, sound: boolean): Promise<MediaStream> {
  const named = { chromeMediaSource: 'desktop', chromeMediaSourceId: source };
  return navigator.mediaDevices.getUserMedia({
    video: { mandatory: { ...named, maxFrameRate: 30, maxWidth: 3840, maxHeight: 2160 } },
    audio: sound ? { mandatory: { chromeMediaSource: 'desktop' } } : false,
  } as unknown as MediaStreamConstraints);
}

interface Processor { readable: ReadableStream<VideoFrame> }
type ProcessorOf = new (init: { track: MediaStreamTrack }) => Processor;
type GeneratorOf = new (init: { kind: 'video' }) => MediaStreamTrack & { writable: WritableStream<VideoFrame> };
const insertable = () => window as unknown as { MediaStreamTrackProcessor?: ProcessorOf; MediaStreamTrackGenerator?: GeneratorOf };

/** The part in the picture's own points: on even ones, as films need, and never outside it. */
export function partRect(part: Part, width: number, height: number): { x: number; y: number; width: number; height: number } {
  const even = (n: number) => Math.floor(n / 2) * 2;
  const x = even(Math.min(Math.max(0, part.x), 1) * width), y = even(Math.min(Math.max(0, part.y), 1) * height);
  return { x, y, width: Math.max(2, even(Math.min(part.w * width, width - x))), height: Math.max(2, even(Math.min(part.h * height, height - y))) };
}

/** A track of only a part of the picture. */
function cropped(track: MediaStreamTrack, part: Part): MediaStreamTrack {
  const { MediaStreamTrackProcessor: From, MediaStreamTrackGenerator: To } = insertable();
  if (!From || !To) throw new Error('This window cannot record a part of the screen.');
  const out = new To({ kind: 'video' });
  // Drawn, frame by frame: a frame made from a part of another (its `visibleRect`) reaches the recorder black.
  const small = new OffscreenCanvas(2, 2);
  const g = small.getContext('2d', { alpha: false });
  if (!g) throw new Error('This window cannot record a part of the screen.');
  const cut = new TransformStream<VideoFrame, VideoFrame>({
    transform(frame, to) {
      const { x, y, width, height } = partRect(part, frame.displayWidth, frame.displayHeight);
      if (small.width !== width || small.height !== height) { small.width = width; small.height = height; }
      g.drawImage(frame, -x, -y);
      const { timestamp } = frame;
      frame.close();
      to.enqueue(new VideoFrame(small, { timestamp }));
    },
  });
  void new From({ track }).readable.pipeThrough(cut).pipeTo(out.writable).catch(() => undefined);
  const stop = out.stop.bind(out);
  out.stop = () => { stop(); track.stop(); };
  return out;
}

/** One picture of a screen or window as it is now. Works while Mobius is out of the way, when nothing is drawn here. */
export async function pictureOfSource(source: string): Promise<ImageBitmap> {
  await window.mobius.recording?.allow();
  const stream = await openScreen(source, false);
  const track = stream.getVideoTracks()[0]!;
  try {
    const From = insertable().MediaStreamTrackProcessor;
    if (From) {
      const reader = new From({ track }).readable.getReader();
      const got = await Promise.race([reader.read(), new Promise<never>((_, no) => { window.setTimeout(() => no(new Error('No picture came.')), 5000); })]);
      if (!got.value) throw new Error('No picture came.');
      const picture = await createImageBitmap(got.value);
      got.value.close();
      void reader.cancel().catch(() => undefined);
      return picture;
    }
    const el = document.createElement('video');
    el.muted = true;
    el.srcObject = stream;
    await el.play();
    return await createImageBitmap(el);
  } finally {
    track.stop();
  }
}

/** Over when a picture has come from it, so the clock does not run before the film does. */
async function firstPicture(track: MediaStreamTrack): Promise<void> {
  const From = insertable().MediaStreamTrackProcessor;
  if (!From) return;
  const own = track.clone();
  const reader = new From({ track: own }).readable.getReader();
  await Promise.race([reader.read().then((got) => got.value?.close()), waited(FIRST_MS)]).catch(() => undefined);
  own.stop();
}
const waited = (ms: number) => new Promise<void>((done) => { window.setTimeout(done, ms); });

export async function toBase64(data: Blob): Promise<string> {
  const bytes = new Uint8Array(await data.arrayBuffer());
  let out = '';
  // In parts: a call takes only so many arguments.
  for (let i = 0; i < bytes.length; i += 0x8000) out += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(out);
}

/**
 * Time that was recorded, out of time that passed: pauses are left out, for the clock and for where the mouse was
 * pressed. Times are in milliseconds from one clock.
 */
export class RecordedTime {
  private gone = 0;
  private from: number | null;
  private readonly spans: { from: number; to: number; before: number }[] = [];
  constructor(start: number) { this.from = start; }
  get paused(): boolean { return this.from === null; }
  pause(now: number): void {
    if (this.from === null) return;
    this.spans.push({ from: this.from, to: now, before: this.gone });
    this.gone += now - this.from;
    this.from = null;
  }
  resume(now: number): void { if (this.from === null) this.from = now; }
  /** How much was recorded by `now`. */
  total(now: number): number { return this.gone + (this.from === null ? 0 : now - this.from); }
  /** Where a moment is in the recording; null when it was paused then. */
  at(moment: number): number | null {
    const span = this.spans.find((s) => moment >= s.from && moment <= s.to);
    if (span) return span.before + moment - span.from;
    return this.from !== null && moment >= this.from ? this.gone + moment - this.from : null;
  }
}

/** Presses as the recording has them: only while it ran, and only in the part recorded. */
export function clicksIn(clicks: readonly RecordedClick[], time: RecordedTime, begun: number, part?: Part): RecordedClick[] {
  const r = (n: number) => Math.round(n * 10000) / 10000;
  return clicks.flatMap((c) => {
    const at = time.at(begun + c.at);
    const x = part ? (c.x - part.x) / part.w : c.x, y = part ? (c.y - part.y) / part.h : c.y;
    return at === null || x < 0 || x > 1 || y < 0 || y > 1 ? [] : [{ at: Math.round(at / 10) / 100, x: r(x), y: r(y) }];
  });
}

/** Pieces of one track, written in the order they came. */
export class Track {
  private sent = 0;
  private came = 0;
  private last: Promise<void> = Promise.resolve();
  problem = '';
  constructor(private readonly name: string, readonly file: string, readonly recorder: MediaRecorder, onProblem: (why: string) => void) {
    recorder.ondataavailable = (e) => {
      if (!e.data.size) return;
      this.came = performance.now();
      this.last = this.last.then(async () => {
        // After one is lost the rest would not fit: what is on disk stays whole up to there.
        if (this.problem) return;
        const done = await window.mobius.recordings!.append(this.name, this.file, this.sent, await toBase64(e.data)).catch((x: unknown): NotesFailure => ({ ok: false, message: String(x) }));
        if (isNotesFailure(done)) { this.problem = done.message; onProblem(`The recording could not be saved: ${done.message}`); return; }
        this.sent = done.bytes;
      });
    };
    recorder.addEventListener('error', () => { this.problem ||= 'the recorder stopped'; onProblem('The recorder stopped by itself. What was recorded until then is kept.'); });
  }
  /** Nothing more is taken in; what was taken in still comes out. */
  hold(): void {
    if (this.recorder.state === 'recording') this.recorder.pause();
  }
  async end(): Promise<void> {
    this.hold();
    const held = this.came = performance.now();
    while (this.recorder.state === 'paused' && performance.now() - this.came < QUIET_MS && performance.now() - held < LATE_MS) {
      await waited(100);
      if (this.recorder.state === 'paused') this.recorder.requestData();
    }
    if (this.recorder.state !== 'inactive') {
      const stopped = new Promise<void>((resolve) => { this.recorder.addEventListener('stop', () => resolve(), { once: true }); });
      this.recorder.stop();
      await stopped;
    }
    await this.last;
  }
}

export interface RunningRecording {
  readonly name: string;
  readonly wish: RecordingWish;
  readonly time: RecordedTime;
  /** The camera, to show it while it records. */
  readonly camera: MediaStream | null;
  /** The screen or window as it is recorded, and all the sound: to show them while it records. */
  readonly picture: MediaStreamTrack | null;
  readonly heard: MediaStreamTrack | null;
  /** What had to be left out, said once. */
  readonly left: string[];
  pause(): void;
  resume(): void;
  /** Stops, finishes the files and answers the recording's name. */
  stop(): Promise<string>;
}

const best = (kinds: readonly string[]) => kinds.find((k) => MediaRecorder.isTypeSupported(k)) ?? '';

/** Sounds mixed into one track. With one sound alone it goes in as it is. */
function mixed(streams: readonly MediaStream[]): { track: MediaStreamTrack | null; close: () => void } {
  const tracks = streams.flatMap((s) => s.getAudioTracks());
  if (tracks.length < 2) return { track: tracks[0] ?? null, close: () => undefined };
  const audio = new AudioContext({ sampleRate: 48_000 });
  const out = audio.createMediaStreamDestination();
  for (const t of tracks) audio.createMediaStreamSource(new MediaStream([t])).connect(out);
  void audio.resume();
  return { track: out.stream.getAudioTracks()[0] ?? null, close: () => void audio.close().catch(() => undefined) };
}

/**
 * Opens everything asked for and starts. A camera or sound that cannot be had beside a screen is left out and said; the
 * thing itself failing stops it all. `over` hears that the recording ended by itself (the window recorded was closed).
 */
export async function startRecording(wish: RecordingWish, name: string, over: () => void, problem: (why: string) => void): Promise<RunningRecording> {
  const recordings = window.mobius.recordings;
  if (!recordings) throw new Error('Recorder is not available.');
  const media = navigator.mediaDevices as MediaDevices | undefined;
  if (!media?.getUserMedia || typeof MediaRecorder === 'undefined') throw new Error('This window cannot record.');
  const open: MediaStream[] = [];
  const left: string[] = [];
  const closeAll = () => { for (const s of open) for (const t of s.getTracks()) t.stop(); };
  const get = async (what: 'camera' | 'microphone', ask: MediaStreamConstraints, must: boolean): Promise<MediaStream | null> => {
    try {
      const s = await media.getUserMedia(ask);
      open.push(s);
      return s;
    } catch (e) {
      if (must) throw new Error(whyNot(e, what));
      left.push(whyNot(e, what));
      return null;
    }
  };
  const byId = (id: string) => (id ? { deviceId: { exact: id } } : {});
  try {
    // The mic and the camera first: they may ask the person, and the screen's leave lasts only a moment.
    const mic = wish.mic !== null || wish.kind === 'voice'
      ? await get('microphone', { audio: heardFrom({ ...byId(wish.mic ?? ''), echoCancellation: wish.sound, noiseSuppression: true, autoGainControl: true }) }, wish.kind === 'voice') : null;
    const camera = wish.camera !== null || wish.kind === 'camera'
      ? await get('camera', { video: { ...byId(wish.camera ?? ''), width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } } }, wish.kind === 'camera') : null;
    let screen: MediaStream | null = null;
    if (wish.kind === 'screen') {
      const source = wish.source ?? 'screen:0:0';
      const ask = async (sound: boolean) => { await window.mobius.recording?.allow(); return openScreen(source, sound); };
      try {
        screen = await ask(wish.sound);
      } catch (e) {
        if (!wish.sound) throw new Error(whyNot(e, 'screen'));
        // A computer with nothing to play through has no sound to record: the screen alone then.
        try { screen = await ask(false); } catch (again) { throw new Error(whyNot(again, 'screen')); }
        left.push(whyNot(e, 'sound'));
      }
      open.push(screen);
    }
    const sound = mixed([...(screen ? [screen] : []), ...(mic ? [mic] : [])]);
    const made = await recordings.begin(name, wish.kind);
    if (isNotesFailure(made)) throw new Error(made.message);
    const tracks: Track[] = [];
    const record = (file: string, all: (MediaStreamTrack | null | undefined)[], kind: 'screen' | 'camera' | 'voice') => {
      const stream = new MediaStream(all.filter((t): t is MediaStreamTrack => !!t));
      const mimeType = best(kind === 'voice' ? VOICE : PICTURE);
      tracks.push(new Track(made.name, file, new MediaRecorder(stream, {
        ...(mimeType ? { mimeType } : {}), audioBitsPerSecond: 160_000,
        ...(kind === 'voice' ? {} : { videoBitsPerSecond: RATES[kind]!, videoKeyFrameIntervalDuration: KEY_MS }),
      } as MediaRecorderOptions), problem));
    };
    const picture = screen?.getVideoTracks()[0];
    const film = picture ? (wish.part ? cropped(picture, wish.part) : picture) : null;
    if (film) record('Screen.webm', [film, sound.track], 'screen');
    if (camera) record('Camera.webm', [camera.getVideoTracks()[0], wish.kind === 'camera' ? sound.track : null], 'camera');
    if (wish.kind === 'voice') record('Voice.webm', [sound.track], 'voice');

    let begun = performance.now();
    if (screen) {
      begun = performance.now();
      await window.mobius.recording?.begin(wish.source ?? 'screen:0:0', true).catch(() => undefined);
    }
    if (picture) await firstPicture(picture);
    for (const t of tracks) t.recorder.start(PIECE_MS);
    const time = new RecordedTime(performance.now());
    (picture ?? camera?.getVideoTracks()[0] ?? mic?.getAudioTracks()[0])?.addEventListener('ended', over);

    let ending: Promise<string> | null = null;
    const stop = async () => {
      time.pause(performance.now());
      for (const t of tracks) t.hold();
      try { await Promise.all(tracks.map((t) => t.end())); } finally { closeAll(); sound.close(); }
      const clicks = screen ? clicksIn((await window.mobius.recording?.end().catch(() => [])) ?? [], time, begun, wish.part) : [];
      const about: RecordingAbout = { sound: !!sound.track, ...(wish.kind === 'screen' && camera ? { camera: true } : {}), ...(clicks.length ? { clicks } : {}) };
      const done = await recordings.end(made.name);
      if (isNotesFailure(done)) throw new Error(done.message);
      await recordings.changeAbout(made.name, about);
      return made.name;
    };
    return {
      name: made.name, wish, time, camera, picture: film, heard: sound.track, left,
      pause: () => { if (time.paused) return; time.pause(performance.now()); for (const t of tracks) if (t.recorder.state === 'recording') t.recorder.pause(); },
      resume: () => { if (!time.paused) return; time.resume(performance.now()); for (const t of tracks) if (t.recorder.state === 'paused') t.recorder.resume(); },
      stop: () => (ending ??= stop()),
    };
  } catch (e) {
    closeAll();
    void window.mobius.recording?.end().catch(() => undefined);
    throw e;
  }
}

/** A voice with only the stretches kept, one after the other. It is played to make it, so it takes as long as it lasts. */
export async function cutVoice(src: string, kept: readonly { in: number; out: number }[], far: (done: number) => void, signal: AbortSignal): Promise<Blob> {
  const audio = new AudioContext({ sampleRate: 48_000 });
  try {
    const voice = await audio.decodeAudioData(await (await fetch(src)).arrayBuffer());
    const out = audio.createMediaStreamDestination();
    const mimeType = best(VOICE);
    const recorder = new MediaRecorder(out.stream, { ...(mimeType ? { mimeType } : {}), audioBitsPerSecond: 160_000 });
    const pieces: Blob[] = [];
    recorder.ondataavailable = (e) => { pieces.push(e.data); };
    const ended = new Promise<void>((done) => { recorder.onstop = () => done(); });
    await audio.resume();
    const from = audio.currentTime + 0.1;
    let at = from;
    for (const k of kept) {
      const piece = audio.createBufferSource();
      piece.buffer = voice;
      piece.connect(out);
      piece.start(at, k.in, k.out - k.in);
      at += k.out - k.in;
    }
    recorder.start(1000);
    while (audio.currentTime < at + 0.1 && !signal.aborted) {
      far(Math.min(1, Math.max(0, (audio.currentTime - from) / (at - from))));
      await new Promise((r) => { window.setTimeout(r, 100); });
    }
    recorder.stop();
    await ended;
    if (signal.aborted) throw new Error('Stopped.');
    return new Blob(pieces, { type: 'video/webm' });
  } finally { void audio.close().catch(() => undefined); }
}
