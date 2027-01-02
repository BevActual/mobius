import { useCallback, useEffect, useState } from 'react';
import { isPictureFile } from '../../common/media/cut-format';
import { loadPicture } from '../../common/media/picture-clip';
import type { VideoState } from './useVideo';

/**
 * Frames from the clips, for the filmstrips and the footage list: read once with a hidden player, a clip at a time,
 * and kept while the window is open.
 */
const FRAMES = new Map<string, string>();
const WANTED = new Map<string, number[]>();
const BUSY = new Set<string>();
let listeners: (() => void)[] = [];
export function useFrames(video: VideoState): (clip: string, t: number) => string | undefined {
  const [, setTick] = useState(0);
  useEffect(() => {
    const bump = () => setTick((n) => n + 1);
    listeners.push(bump);
    return () => { listeners = listeners.filter((l) => l !== bump); };
  }, []);
  const project = video.project;
  const read = useCallback(async (key: string, clip: string) => {
    if (BUSY.has(key)) return;
    BUSY.add(key);
    if (isPictureFile(clip)) {
      // One picture, whatever the moment.
      try {
        const img = await loadPicture(await video.playable(clip)), c = document.createElement('canvas'), k = Math.min(1, 320 / img.naturalWidth);
        c.width = Math.max(1, Math.round(img.naturalWidth * k)); c.height = Math.max(1, Math.round(img.naturalHeight * k));
        c.getContext('2d')?.drawImage(img, 0, 0, c.width, c.height);
        FRAMES.set(`${key}@0`, c.toDataURL('image/webp', 0.8));
      } catch { FRAMES.set(`${key}@0`, ''); }
      BUSY.delete(key);
      listeners.forEach((l) => l());
      return;
    }
    const el = document.createElement('video');
    // The clip is served from another address than the window (on Windows), and its picture is read back.
    el.crossOrigin = 'anonymous';
    el.muted = true;
    el.preload = 'auto';
    const canvas = document.createElement('canvas');
    try {
      el.setAttribute('src', await video.playable(clip));
      await new Promise<void>((ok, fail) => { el.onloadeddata = () => ok(); el.onerror = () => fail(new Error('unreadable')); });
      while ((WANTED.get(key) ?? []).length > 0) {
        const t = WANTED.get(key)!.shift()!;
        const name = `${key}@${t}`;
        if (FRAMES.has(name)) continue;
        el.currentTime = t;
        await new Promise<void>((ok) => { el.onseeked = () => ok(); window.setTimeout(ok, 1500); });
        const w = 320, h = Math.round(320 * (el.videoHeight || 9) / (el.videoWidth || 16));
        canvas.width = w; canvas.height = h;
        canvas.getContext('2d')?.drawImage(el, 0, 0, w, h);
        try { FRAMES.set(name, canvas.toDataURL('image/jpeg', 0.7)); } catch { FRAMES.set(name, ''); }
        listeners.forEach((l) => l());
      }
    } catch {
      for (const t of WANTED.get(key) ?? []) FRAMES.set(`${key}@${t}`, '');
      WANTED.set(key, []);
    } finally {
      el.removeAttribute('src');
      BUSY.delete(key);
    }
  }, [video]);
  return (clip, at) => {
    if (!project) return undefined;
    const t = isPictureFile(clip) ? 0 : at;
    const key = `${project}/${clip}`;
    const name = `${key}@${t}`;
    const got = FRAMES.get(name);
    if (got !== undefined) return got || undefined;
    const want = WANTED.get(key) ?? [];
    if (!want.includes(t)) { want.push(t); WANTED.set(key, want); }
    void read(key, clip);
    return undefined;
  };
}
