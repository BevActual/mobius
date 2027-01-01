/** Which hour is shown: now, or any other. */
import { useEffect, useRef } from 'react';
import { Button, DateField, Slider } from '../../ui';

const day = 86_400_000;
export const clock = (d: Date): string => d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();
/** "Tonight, 8:00 PM", as one would say it. */
export function hourWords(when: Date, now = new Date()): string {
  const h = when.getHours(), date = sameDay(when, now) ? (h >= 18 ? 'Tonight' : 'Today') : sameDay(when, new Date(+now + day)) ? (h >= 18 ? 'Tomorrow night' : 'Tomorrow') : when.toLocaleDateString([], { month: 'long', day: 'numeric', ...(when.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }) });
  return `${date}, ${clock(when)}`;
}
/** Eight this evening, or now when it is dark already. */
export function tonight(up: boolean, now = new Date()): Date | null { if (!up) return null; const d = new Date(now); d.setHours(20, 0, 0, 0); return d; }

export function MapsTime({ when, set, onSet, playing, onPlay, planets }: { when: Date; /** Whether an hour was chosen, rather than now. */ set: boolean; onSet: (d: Date | null) => void; playing: boolean; onPlay: (on: boolean) => void; planets: boolean }) {
  const minutes = when.getHours() * 60 + when.getMinutes();
  return (
    <div className="maps-time">
      <DateField label="Day" value={when} onChange={(d) => { if (d) { const n = new Date(d); n.setHours(when.getHours(), when.getMinutes(), 0, 0); onSet(n); } }} />
      <Slider label="Hour" min={0} max={1439} step={5} value={minutes} reset={20 * 60} format={() => clock(when)} onChange={(m) => { const d = new Date(when); d.setHours(0, m, 0, 0); onSet(d); }} />
      <div className="maps-row"><Button disabled={!set} onClick={() => { onPlay(false); onSet(null); }}>Now</Button><Button pressed={playing} onClick={() => onPlay(!playing)}>{playing ? 'Stop' : planets ? 'Let the days run' : 'Let the hours run'}</Button></div>
    </div>
  );
}
/** Time running on by itself: two days a step for planets, two minutes for the sky. */
export function useRunning(on: boolean, planets: boolean, step: (ms: number) => void): void {
  const run = useRef(step);
  run.current = step;
  useEffect(() => {
    if (!on) return undefined;
    let last = performance.now(), frame = 0;
    const next = (t: number) => { const s = Math.min(0.1, (t - last) / 1000); last = t; run.current(s * (planets ? 20 * day : day / 24)); frame = requestAnimationFrame(next); };
    frame = requestAnimationFrame(next);
    return () => cancelAnimationFrame(frame);
  }, [on, planets]);
}
