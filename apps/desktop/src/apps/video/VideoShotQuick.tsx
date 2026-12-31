import type { ReactNode } from 'react';
import { SPEEDS, isCard, speedOf, type Cut, type Shot } from '../../common/media/cut-format';
import { BETWEENS, type Between } from '../../common/media/video-between';
import { PARTS, type VideoPart } from './VideoBar';
import { VideoRange } from './VideoRange';

/**
 * The chosen shot's card without a side bar (docs/design/apps-and-the-desk.md): what a shot is changed by most, and the
 * way to everything else it has, a page for each part.
 */
export function VideoShotQuick({ cut, index, set, setNext, onPart, card }: {
  cut: Cut;
  index: number;
  set: (tag: string, change: (s: Shot) => void) => void;
  setNext: (tag: string, change: (s: Shot) => void) => void;
  onPart: (part: VideoPart) => void;
  /** A title card's own settings, in place of a clip's. */
  card: ReactNode;
}) {
  const shot = cut.shots[index]!, next = cut.shots[index + 1], speed = speedOf(shot), volume = Math.round((shot.volume ?? 1) * 100), warm = shot.grade?.temp ?? 0;
  const at = SPEEDS.reduce((best, v, i) => (Math.abs(v - speed) < Math.abs(SPEEDS[best]! - speed) ? i : best), 0);
  const slide = (label: string, name: string, value: number, words: string, range: { min: number; max: number; step: number; origin?: number; tint?: string }, change: (v: number) => void) => (
    <label className="video-quick-row"><span>{label}</span><output>{words}</output>
      <VideoRange aria-label={name} aria-valuetext={words} value={value} {...range} onChange={(e) => change(Number(e.target.value))} />
    </label>
  );
  return (
    <>
      {isCard(shot) ? card : <section className="video-quick" aria-label="This shot">
        {slide('Speed', 'Speed', at, `${speed}×`, { min: 0, max: SPEEDS.length - 1, step: 1 }, (i) => set('speed', (s) => { const v = SPEEDS[i]!; if (v === 1) delete s.speed; else s.speed = v; }))}
        {slide('Volume', 'Volume', volume, volume ? `${volume}%` : 'Muted', { min: 0, max: 100, step: 5 }, (v) => set('volume', (s) => { if (v === 100) delete s.volume; else s.volume = v / 100; }))}
        {slide('Warmth', 'Warmth', warm, `${warm > 0 ? '+' : ''}${warm}`, { min: -100, max: 100, step: 1, tint: 'linear-gradient(to right, #4b8fe0, #cfd2d4, #f0a43c)' }, (v) => set('grade-temp', (s) => { const g = { ...s.grade }; if (v) g.temp = v; else delete g.temp; if (Object.keys(g).length) s.grade = g; else delete s.grade; }))}
      </section>}
      {next && <label className="video-quick-pick"><span>Into the next</span>
        <select aria-label="Into the next shot" value={next.dissolve ? next.between || 'dissolve' : ''} onChange={(e) => setNext('between', (s) => {
          const to = e.target.value;
          if (!to) { delete s.dissolve; delete s.between; return; }
          s.dissolve ??= 1;
          if (to === 'dissolve') delete s.between; else s.between = to as Between;
        })}>
          <option value="">Cut</option>
          {BETWEENS.map((b) => <option key={b.id} value={b.id || 'dissolve'}>{b.name}</option>)}
        </select>
      </label>}
      <div className="video-quick-parts" role="group" aria-label="More for this shot">
        {PARTS.map((p) => <button key={p.id} type="button" title={p.title} onClick={() => onPart(p.id)}>{p.label}</button>)}
      </div>
    </>
  );
}
