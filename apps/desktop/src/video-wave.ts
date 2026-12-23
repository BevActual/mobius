import { useEffect, useState } from 'react';

/** A sound file's shape: the loudest sample in each of `peaks.length` equal slices of its `duration` seconds. */
export interface Wave { peaks: Float32Array; duration: number }

/**
 * The bars a sound block draws for the part of the file it plays (`from` to `to` seconds), `count` bars, each 0 to 1
 * tall, scaled so the file's loudest moment fills the block.
 */
export function waveBars(wave: Wave, from: number, to: number, count: number): number[] {
  const { peaks, duration } = wave;
  if (duration <= 0 || count <= 0 || to <= from) return [];
  let loudest = 0;
  for (const p of peaks) if (p > loudest) loudest = p;
  const scale = loudest > 0 ? 1 / loudest : 0;
  const bars: number[] = [];
  for (let i = 0; i < count; i++) {
    const a = Math.floor(((from + ((to - from) * i) / count) / duration) * peaks.length);
    const b = Math.max(a + 1, Math.floor(((from + ((to - from) * (i + 1)) / count) / duration) * peaks.length));
    let most = 0;
    for (let j = Math.max(0, a); j < Math.min(peaks.length, b); j++) if (peaks[j]! > most) most = peaks[j]!;
    bars.push(Math.round(most * scale * 1000) / 1000);
  }
  return bars;
}

const waves = new Map<string, Promise<Wave | null>>();
/** One clip's sound is read at a time: each is a whole file, and a project may hold many large ones. */
let reading: Promise<unknown> = Promise.resolve();

/** A clip's sound read once (by Mobius, from any file it hears) and its shape kept, by project and clip. */
function waveOf(project: string, clip: string): Promise<Wave | null> {
  const key = `${project}\n${clip}`;
  let got = waves.get(key);
  if (!got) {
    got = reading.catch(() => undefined).then(async () => {
      const r = await window.mobius.video?.peaks?.(project, clip).catch(() => null);
      if (!r || !('peaks' in r) || r.rate <= 0) { waves.delete(key); return null; }
      return { peaks: Float32Array.from(r.peaks, ([lo, hi]) => Math.max(Math.abs(lo), Math.abs(hi))), duration: r.frames / r.rate };
    });
    reading = got;
    waves.set(key, got);
  }
  return got;
}

/** Whether a clip has a sound to draw at all: a silent one keeps its whole block for the picture. */
export const audible = (wave: Wave | undefined): wave is Wave => !!wave && wave.peaks.some((p) => p > 0.002);

/** The shapes of a project's sound clips, by clip name, as each is read. */
export function useWaves(project: string | null, clips: readonly string[]): Record<string, Wave> {
  const [got, setGot] = useState<Record<string, Wave>>({});
  const key = `${project ?? ''}|${clips.join('\n')}`;
  useEffect(() => {
    if (!project) return undefined;
    let live = true;
    for (const clip of clips) void waveOf(project, clip).then((w) => { if (live && w) setGot((g) => (g[clip] === w ? g : { ...g, [clip]: w })); });
    return () => { live = false; };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return got;
}
