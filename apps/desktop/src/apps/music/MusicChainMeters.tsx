import { useCallback, useEffect, useRef, type ReactElement } from 'react';

/**
 * Meters between devices (Live 12 manual, 23.2: "level meters between devices" show where the sound goes quiet or too
 * loud along a chain): a thin bar after the instrument and after each effect, showing the peak coming out of it while
 * the song plays. The bars are drawn from one animation loop, rising at once and falling back slowly.
 */

/** The quietest level a bar shows, in dB; silence and anything quieter leave it empty. */
const FLOOR_DB = -60;
/** How far a bar falls a frame, as a share of its height. */
const FALL = 0.025;

export const meterHeight = (db: number | null) => (db === null || !Number.isFinite(db) ? 0 : Math.min(1, Math.max(0, (db - FLOOR_DB) / -FLOOR_DB)));

/**
 * `read(key)` gives a meter's level in dB (or null); `meter(key)` puts the bar for that key, which moves while `playing`.
 */
export function useChainMeters(read: (key: string) => number | null, playing: boolean): (key: string) => ReactElement {
  const bars = useRef(new Map<string, HTMLElement>());
  const reader = useRef(read);
  reader.current = read;
  useEffect(() => {
    const show = (el: HTMLElement, v: number) => { el.style.setProperty('--level', v.toFixed(3)); el.dataset.level = v >= 0.999 ? 'hot' : v > 0.001 ? 'on' : ''; };
    if (!playing) {
      for (const el of bars.current.values()) show(el, 0);
      return undefined;
    }
    let id = 0;
    const now = new Map<string, number>();
    const tick = () => {
      for (const [key, el] of bars.current) {
        const target = meterHeight(reader.current(key));
        const v = Math.max(target, (now.get(key) ?? 0) - FALL);
        now.set(key, v);
        show(el, v);
      }
      id = requestAnimationFrame(tick);
    };
    id = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(id);
  }, [playing]);
  return useCallback((key: string) => (
    <span className="studio-chain-meter" aria-hidden="true" data-meter={key}
      ref={(el) => { if (el) bars.current.set(key, el); else bars.current.delete(key); }}>
      <span className="studio-chain-meter-fill" />
    </span>
  ), []);
}
