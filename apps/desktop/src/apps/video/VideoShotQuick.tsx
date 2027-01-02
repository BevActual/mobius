import type { ReactNode } from 'react';
import { SPEEDS, isCard, isPicture, speedOf, type Cut, type Shot } from '../../common/media/cut-format';
import { Pictures } from '../../ui/BesideCard';
import { BETWEENS, type Between } from '../../common/media/video-between';
import { PARTS, type VideoPart } from './VideoBar';
import { VideoRange } from './VideoRange';
import { looksOf } from './video-looks';

/** Each way into the next shot, drawn with the shot before in one color and the next in another. */
const A = 'color-mix(in srgb, var(--accent) 42%, var(--raised))', B = 'color-mix(in srgb, var(--c-amber) 72%, var(--raised))';
const DRAWN: Record<string, string> = {
  cut: `linear-gradient(90deg, ${A} 50%, ${B} 50%)`, dissolve: `linear-gradient(90deg, ${A} 15%, ${B} 85%)`, wipe: `linear-gradient(90deg, ${B} 34%, ${A} 50%)`,
  push: `linear-gradient(90deg, ${A} 34%, var(--raised) 34% 38%, ${B} 38%)`, zoom: `radial-gradient(closest-side, ${B} 45%, ${A} 95%)`, iris: `radial-gradient(circle, ${B} 34%, ${A} 36%)`,
  blur: `linear-gradient(90deg, ${A}, color-mix(in srgb, ${A}, ${B}) 45% 55%, ${B})`, light: `linear-gradient(100deg, ${A} 20%, #ffe9b8 48%, ${B} 80%)`,
  white: `linear-gradient(90deg, ${A} 15%, #fff 45% 55%, ${B} 85%)`, black: `linear-gradient(90deg, ${A} 10%, #111 42% 58%, ${B} 90%)`,
};
const NEXTS = [{ id: 'cut', name: 'Cut' }, ...BETWEENS.map((b) => ({ id: b.id || 'dissolve', name: b.name }))].map((n) => ({ ...n, style: { background: DRAWN[n.id] } }));

/**
 * The chosen shot's card without a side bar (docs/design/apps-and-the-desk.md): what a shot is changed by most, and the
 * way to everything else it has, a page for each part.
 */
export function VideoShotQuick({ cut, index, still, set, setNext, onPart, card }: {
  cut: Cut;
  index: number;
  /** The shot's own picture, for its looks to be seen on. */
  still: string | undefined;
  set: (tag: string, change: (s: Shot) => void) => void;
  setNext: (tag: string, change: (s: Shot) => void) => void;
  onPart: (part: VideoPart) => void;
  /** A title card's own settings, in place of a clip's; a picture's length, over its looks. */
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
      {(isCard(shot) || isPicture(shot)) && card}
      {!isCard(shot) && <section className="video-quick" aria-label="This shot">
        <Pictures label="Look" {...looksOf(shot, still, set)} />
        {!isPicture(shot) && slide('Speed', 'Speed', at, `${speed}×`, { min: 0, max: SPEEDS.length - 1, step: 1 }, (i) => set('speed', (s) => { const v = SPEEDS[i]!; if (v === 1) delete s.speed; else s.speed = v; }))}
        {!isPicture(shot) && slide('Volume', 'Volume', volume, volume ? `${volume}%` : 'Muted', { min: 0, max: 100, step: 5 }, (v) => set('volume', (s) => { if (v === 100) delete s.volume; else s.volume = v / 100; }))}
        {slide('Warmth', 'Warmth', warm, `${warm > 0 ? '+' : ''}${warm}`, { min: -100, max: 100, step: 1, tint: 'linear-gradient(to right, #4b8fe0, #cfd2d4, #f0a43c)' }, (v) => set('grade-temp', (s) => { const g = { ...s.grade }; if (v) g.temp = v; else delete g.temp; if (Object.keys(g).length) s.grade = g; else delete s.grade; }))}
      </section>}
      {next && <div className="video-quick-pick"><h3>Into the next shot</h3>
        <Pictures label="Into the next shot" value={next.dissolve ? next.between || 'dissolve' : 'cut'} choices={NEXTS} onPick={(to) => setNext('between', (s) => {
          if (to === 'cut') { delete s.dissolve; delete s.between; return; }
          s.dissolve ??= 1;
          if (to === 'dissolve') delete s.between; else s.between = to as Between;
        })} />
      </div>}
      <div className="video-quick-parts" role="group" aria-label="More for this shot">
        {PARTS.map((p) => <button key={p.id} type="button" title={p.title} onClick={() => onPart(p.id)}>{p.label}</button>)}
      </div>
    </>
  );
}
