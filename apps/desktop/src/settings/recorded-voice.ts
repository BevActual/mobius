import { encodeWav } from '../bridge/wav';

/** What Nano hears a voice at. */
export const VOICE_RATE = 24_000;
/** Nano copies about this many seconds, so the best stretch of the recording is found for it. */
const KEPT_SECONDS = 5;
/** Less talking than this is too little to copy a voice from. */
const LEAST_SECONDS = 3;
const FRAME = VOICE_RATE / 50;
/** How loud the talking in the kept stretch is made, so a quiet microphone copies as well as a loud one. */
const LEVEL = 0.07;

/** The stretch of a recording (24 kHz) with the most talking in it, starting in a pause, at an even level, and where it starts. Null when there is too little talking. */
export function bestPart(samples: Float32Array): { from: number; kept: Float32Array } | null {
  const loud: number[] = [];
  for (let at = 0; at + FRAME <= samples.length; at += FRAME) {
    let sum = 0;
    for (let i = at; i < at + FRAME; i++) sum += samples[i]! * samples[i]!;
    loud.push(Math.sqrt(sum / FRAME));
  }
  const sorted = [...loud].sort((a, b) => a - b);
  const quiet = sorted[Math.floor(sorted.length * 0.1)] ?? 0;
  const top = sorted[Math.floor(sorted.length * 0.95)] ?? 0;
  // Talking stands out from the room by a good part of the way up to its own loud moments.
  const talks = loud.map((l) => l > 0.003 && l > Math.min(quiet * 3, top * 0.5) && l > top * 0.08);
  const upTo = [0];
  for (const t of talks) upTo.push(upTo[upTo.length - 1]! + (t ? 1 : 0));
  const length = Math.min(loud.length, KEPT_SECONDS * 50);
  let best = -1;
  let score = -1;
  for (let start = 0; start + length <= loud.length; start++) {
    // Starting mid-word would copy a cut-off sound: a start just after a pause wins between near equals.
    const fresh = start === 0 || !talks[start] || !talks[start - 1] ? 15 : 0;
    const s = upTo[start + length]! - upTo[start]! + fresh;
    if (s > score) { score = s; best = start; }
  }
  if (best < 0 || upTo[best + length]! - upTo[best]! < LEAST_SECONDS * 50 * 0.7 || upTo[upTo.length - 1]! < LEAST_SECONDS * 50 * 0.7) return null;
  const kept = samples.slice(best * FRAME, (best + length) * FRAME);
  let sum = 0;
  let count = 0;
  let peak = 0;
  for (let n = 0; n < length; n++) {
    for (let i = n * FRAME; i < (n + 1) * FRAME; i++) {
      const v = kept[i]!;
      peak = Math.max(peak, Math.abs(v));
      if (talks[best + n]) { sum += v * v; count++; }
    }
  }
  const gain = Math.min(LEVEL / Math.sqrt(sum / count), 0.95 / peak);
  return { from: best * FRAME, kept: kept.map((v) => v * gain) };
}
export const bestStretch = (samples: Float32Array): Float32Array | null => bestPart(samples)?.kept ?? null;

/** A recording in any format the window can play, as one channel at 24 kHz. */
export async function readRecording(audio: ArrayBuffer): Promise<Float32Array> {
  const context = new OfflineAudioContext(1, 1, VOICE_RATE);
  // Decoding in a 24 kHz context resamples to 24 kHz.
  const decoded = await context.decodeAudioData(audio);
  const mixed = new Float32Array(decoded.length);
  for (let c = 0; c < decoded.numberOfChannels; c++) {
    const channel = decoded.getChannelData(c);
    for (let i = 0; i < mixed.length; i++) mixed[i]! += channel[i]! / decoded.numberOfChannels;
  }
  return mixed;
}

/** 24 kHz sound as base64 of a WAV. */
export function wavText(samples: Float32Array): string {
  const bytes = new Uint8Array(encodeWav(samples, VOICE_RATE));
  let text = '';
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
}

/** A recording as the stretch a voice is made from: base64 of a 24 kHz WAV. Null when there is too little talking. */
export async function voiceWav(audio: ArrayBuffer): Promise<string | null> {
  const kept = bestStretch(await readRecording(audio));
  return kept && wavText(kept);
}
