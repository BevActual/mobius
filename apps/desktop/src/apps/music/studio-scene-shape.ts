import { barBeats, sceneCount, type Song } from './song-format';
import { placeInArrange } from './studio-moves';

/** The Session's scenes as a song of their own, one after another, to hear how loud each is; null when none has a clip.
 *  `scenes` says where each is in it (null for one with nothing in it). */
export function songOfScenes(song: Song): { song: Song; scenes: ({ from: number; to: number } | null)[] } | null {
  const perBar = barBeats(song), scenes: ({ from: number; to: number } | null)[] = [];
  const out = structuredClone(song);
  for (const t of out.tracks) { t.clips = []; delete t.takes; delete t.auto; }
  if (out.main) { delete out.main.auto; delete out.main.moves; }
  delete out.locators;
  let at = 0;
  for (let i = 0; i < sceneCount(song); i++) {
    const bars = Math.max(0, ...song.tracks.map((t) => t.slots?.[i]?.bars ?? 0));
    if (!bars) { scenes.push(null); continue; }
    for (const t of song.tracks) { const clip = t.slots?.[i]; if (clip) placeInArrange(out, t.id, clip, at, bars * perBar); }
    scenes.push({ from: at, to: at + bars * perBar });
    at += bars * perBar;
  }
  if (!at) return null;
  for (const t of out.tracks) delete t.slots;
  delete out.scenes;
  out.bars = Math.max(1, Math.ceil(at / perBar));
  return { song: out, scenes };
}
