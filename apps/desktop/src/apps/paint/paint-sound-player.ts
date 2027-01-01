import type { Playhead } from './paint-playhead';
import { heardFrom, type PaintSound } from './paint-sound';

/**
 * Plays Paint's sounds with its playhead: from the frame it starts on, again each time the animation starts over, and
 * a moment of the frame gone to while it is not playing, so a drawing can be put on the sound by ear.
 */
export interface Playable { sound: PaintSound; buffer: AudioBuffer }

export function createSoundPlayer(playhead: Playhead, get: () => { fps: number; length: number; sounds: Playable[] } | null, make: () => AudioContext = () => new AudioContext()) {
  let ctx: AudioContext | null = null;
  let on: AudioBufferSourceNode[] = [];
  let playing = false, frame = playhead.frame;
  const hush = () => { for (const s of on) { try { s.stop(); } catch { /* It had ended. */ } } on = []; };
  /** Sounds what is heard from `at`, all of it to the animation's end, or `only` a number of seconds. */
  const sound = (at: number, only?: number) => {
    hush();
    const now = get();
    const heard = now?.sounds.filter((s) => !s.sound.muted && s.sound.volume > 0) ?? [];
    if (!now || !heard.length) return;
    ctx ??= make();
    if (ctx.state === 'suspended') void ctx.resume();
    const t = (at - 1) / now.fps, left = only ?? now.length / now.fps - t;
    for (const { sound: s, buffer } of heard) {
      const from = heardFrom(s, buffer.duration, now.fps, t);
      if (!from || from.wait >= left) continue;
      const node = ctx.createBufferSource(), gain = ctx.createGain();
      node.buffer = buffer;
      const start = ctx.currentTime + from.wait, end = ctx.currentTime + left;
      gain.gain.setValueAtTime(s.volume, start);
      // It ends without a click.
      gain.gain.setValueAtTime(s.volume, Math.max(start, end - 0.01));
      gain.gain.linearRampToValueAtTime(0, end);
      node.connect(gain).connect(ctx.destination);
      node.start(start, from.into, left - from.wait);
      on.push(node);
    }
  };
  const stop = playhead.subscribe(() => {
    const was = frame, ran = playing;
    frame = playhead.frame; playing = playhead.playing;
    if (playing && (!ran || frame < was)) sound(frame);
    else if (!playing && ran) hush();
  });
  return {
    /** A moment of the frame gone to, while nothing plays. */
    touch: () => { if (!playhead.playing) sound(playhead.frame, Math.max(1 / (get()?.fps ?? 12), 0.08)); },
    /** What sounds now is put right after a sound, the speed or the length changes. */
    again: () => { if (playhead.playing) sound(playhead.frame); },
    end: () => { stop(); hush(); void ctx?.close().catch(() => undefined); ctx = null; },
  };
}
