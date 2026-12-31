/** How a recording looks in a list: its picture or its voice, how long it is, and when it was made. */
import { useEffect, useRef, useState } from 'react';
import type { Recording } from '@mobius/shared';
import { lengthWords } from './recorder-film';
import { KIND_ICONS } from './recorder-icons';
import { recordingPicture, shotFile } from './recorder-state';

const INKS = [['#8d6fd1', '#3f3a83'], ['#4f9b97', '#1f4c63'], ['#d38a6a', '#7c3f5f'], ['#6b93d6', '#2c3f78']] as const;
export const inkOf = (name: string) => { let n = 0; for (const c of name) n = (n * 31 + c.charCodeAt(0)) >>> 0; const [a, b] = INKS[n % INKS.length]!; return `linear-gradient(135deg, ${a}, ${b})`; };
/** When it was made, as short as says it. */
export function whenOf(rec: Recording, now = new Date()): string {
  const at = new Date(rec.about.at ?? NaN);
  if (Number.isNaN(at.getTime())) return '';
  const days = (new Date(now.toDateString()).getTime() - new Date(at.toDateString()).getTime()) / 86_400_000;
  return days < 2 ? at.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }) : days < 7 ? at.toLocaleDateString(undefined, { weekday: 'long' }) : at.toLocaleDateString(undefined, { month: 'long', day: 'numeric' });
}

/** Its picture, or its voice drawn, with how long it is. `plain`: in the strip, a voice on the same ground as the rest. */
export function Cover({ rec, plain }: { rec: Recording; plain?: boolean }) {
  const [src, setSrc] = useState<string | null>(null);
  const box = useRef<HTMLSpanElement>(null);
  const file = rec.kind === 'screenshot' ? shotFile(rec) : 'Cover.jpg' as const;
  const stamp = rec.kind === 'screenshot' ? JSON.stringify(rec.about.marks ?? '') : String(rec.about.seconds);
  useEffect(() => {
    if (rec.kind === 'voice') return undefined;
    let live = true;
    // Read once it comes into view.
    const watch = new IntersectionObserver((seen) => { if (seen.some((s) => s.isIntersecting)) { watch.disconnect(); void recordingPicture(rec.name, file, stamp).then((s) => { if (live) setSrc(s); }); } }, { rootMargin: '300px' });
    if (box.current) watch.observe(box.current);
    return () => { live = false; watch.disconnect(); };
  }, [rec.name, rec.kind, file, stamp]);
  return (
    <span ref={box} className="rec-cover" data-kind={rec.kind} style={rec.kind === 'voice' && !plain ? { background: inkOf(rec.name) } : undefined}>
      {src && <img src={src} alt="" />}
      {rec.kind === 'voice' && <Wave rec={rec} bars={44} />}
      {(!plain || rec.about.seconds) && <span className="rec-badge">{!plain && KIND_ICONS[rec.kind]}{rec.about.seconds ? lengthWords(rec.about.seconds) : null}</span>}
    </span>
  );
}

const waves = new Map<string, Promise<number[]>>();
/** How loud the voice is along the recording, 0 to 1. */
function wavesOf(rec: Recording, clip: string, bars: number): Promise<number[]> {
  const key = `${rec.name}\n${clip}\n${bars}\n${rec.about.seconds}`;
  let got = waves.get(key);
  if (!got) {
    got = (window.mobius.recordings?.peaks?.(rec.name, clip) ?? Promise.resolve(null)).then((p) => {
      if (!p || !('peaks' in p) || !p.peaks.length) return [];
      const out = Array.from({ length: bars }, (_, i) => { const a = Math.floor((i * p.peaks.length) / bars), b = Math.max(a + 1, Math.floor(((i + 1) * p.peaks.length) / bars)); return Math.max(...p.peaks.slice(a, b).map(([lo, hi]) => Math.max(Math.abs(lo), Math.abs(hi)))); });
      const top = Math.max(0.05, ...out);
      return out.map((v) => v / top);
    }).catch(() => []);
    waves.set(key, got);
  }
  return got;
}
export function Wave({ rec, bars, clip = 'Voice.webm', at }: { rec: Recording; bars: number; clip?: string; at?: number }) {
  const [heights, setHeights] = useState<number[]>([]);
  useEffect(() => { let live = true; void wavesOf(rec, clip, bars).then((h) => { if (live) setHeights(h); }); return () => { live = false; }; }, [rec, clip, bars]);
  return <span className="rec-wave" aria-hidden="true">{Array.from({ length: bars }, (_, i) => <i key={i} data-past={at !== undefined && i / bars <= at ? true : undefined} style={{ height: `${Math.max(5, (heights[i] ?? 0.05) * 100)}%` }} />)}</span>;
}
