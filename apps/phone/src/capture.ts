/** Photos and voice notes, made small enough to send before they leave the phone. */

const MOST_SIDE = 2048;
/** Listening on the computer takes one channel at 16 kHz (apps/desktop/src/bridge/wav.ts writes the same). */
const RATE = 16_000;
/** Five minutes, which stays under what the computer takes. */
export const MOST_SECONDS = 300;

/** The photo as a JPEG, the right way up and no larger than it helps to be. Where it was taken is not sent along. */
export async function smallPhoto(file: Blob): Promise<Blob> {
  const picture = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const by = Math.min(1, MOST_SIDE / Math.max(picture.width, picture.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(picture.width * by);
  canvas.height = Math.round(picture.height * by);
  canvas.getContext('2d')!.drawImage(picture, 0, 0, canvas.width, canvas.height);
  picture.close();
  return new Promise((done, no) => canvas.toBlob((b) => (b ? done(b) : no(new Error('no picture'))), 'image/jpeg', 0.86));
}

export function wavOf(samples: Float32Array, rate = RATE): Blob {
  const v = new DataView(new ArrayBuffer(44 + samples.length * 2));
  const word = (at: number, s: string) => { for (let i = 0; i < s.length; i++) v.setUint8(at + i, s.charCodeAt(i)); };
  word(0, 'RIFF'); v.setUint32(4, 36 + samples.length * 2, true); word(8, 'WAVEfmt '); v.setUint32(16, 16, true);
  v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true);
  v.setUint16(32, 2, true); v.setUint16(34, 16, true); word(36, 'data'); v.setUint32(40, samples.length * 2, true);
  samples.forEach((s, i) => v.setInt16(44 + i * 2, Math.round(Math.max(-1, Math.min(1, s)) * 32767), true));
  return new Blob([v.buffer], { type: 'audio/wav' });
}

export interface Recording { level(): number; seconds(): number; stop(): Promise<Blob>; cancel(): void }

export async function record(): Promise<Recording> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  const audio = new AudioContext(), heard = audio.createAnalyser();
  heard.fftSize = 512;
  // Safari starts it asleep.
  void audio.resume().catch(() => undefined);
  audio.createMediaStreamSource(stream).connect(heard);
  const recorder = new MediaRecorder(stream), parts: Blob[] = [], began = performance.now();
  recorder.ondataavailable = (e) => { if (e.data.size) parts.push(e.data); };
  recorder.start(1000);
  const end = () => { for (const t of stream.getTracks()) t.stop(); };
  const buffer = new Float32Array(heard.fftSize);
  return {
    level() { heard.getFloatTimeDomainData(buffer); return Math.min(1, Math.sqrt(buffer.reduce((s, x) => s + x * x, 0) / buffer.length) * 5); },
    seconds: () => (performance.now() - began) / 1000,
    async stop() {
      if (recorder.state !== 'inactive') { const stopped = new Promise((done) => { recorder.onstop = done; }); recorder.stop(); await stopped; }
      end();
      const sound = await audio.decodeAudioData(await new Blob(parts, { type: recorder.mimeType }).arrayBuffer());
      const offline = new OfflineAudioContext(1, Math.max(1, Math.ceil(sound.duration * RATE)), RATE), from = offline.createBufferSource();
      from.buffer = sound;
      from.connect(offline.destination);
      from.start();
      const out = await offline.startRendering();
      void audio.close();
      return wavOf(out.getChannelData(0));
    },
    cancel() { if (recorder.state !== 'inactive') recorder.stop(); end(); void audio.close(); },
  };
}
