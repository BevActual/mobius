import { useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { ColourWheel } from '../../common/media/ColourWheel';
import { VideoRange } from './VideoRange';
import { LOOKS, lookFilter, type Adjust, type Look, type Shot } from '../../common/media/cut-format';
import { FILM_LOOKS, ZONES, colourfulness, matchGrade, matchTarget, tones, type Grade, type Zone } from '../../common/media/video-grade';

/** A picture drawn by a canvas as large as its box, drawn again whenever what it shows or its size changes. */
export function Painted({ className, paint, scale = 1 }: { className: string; paint: (g: CanvasRenderingContext2D, w: number, h: number) => void; scale?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const el = ref.current!;
    const look = () => setSize((was) => { const w = Math.round(el.clientWidth * devicePixelRatio * scale), h = Math.round(el.clientHeight * devicePixelRatio * scale); return was.w === w && was.h === h ? was : { w, h }; });
    look();
    const watch = new ResizeObserver(look);
    watch.observe(el);
    return () => watch.disconnect();
  }, [scale]);
  useLayoutEffect(() => {
    const el = ref.current!, g = el.getContext('2d');
    if (!g || !size.w || !size.h) return;
    if (el.width !== size.w || el.height !== size.h) { el.width = size.w; el.height = size.h; } else g.clearRect(0, 0, size.w, size.h);
    paint(g, size.w, size.h);
  });
  return <canvas ref={ref} className={className} aria-hidden="true" />;
}

/** The pixels of a small picture as `filter` shows it. */
async function pixels(src: string, filter: string): Promise<Uint8ClampedArray> {
  const img = new Image();
  img.src = src;
  await img.decode();
  const c = document.createElement('canvas');
  c.width = 160; c.height = Math.max(1, Math.round((160 * img.naturalHeight) / Math.max(1, img.naturalWidth)));
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.filter = filter;
  g.drawImage(img, 0, 0, c.width, c.height);
  return g.getImageData(0, 0, c.width, c.height).data;
}

/** The grade that makes `shot` (its picture `is`) look like `other` (its picture `want`), with how strong its colors are to be. */
export async function matched(shot: Shot, is: string, other: Shot, want: string): Promise<{ grade: Grade; saturation: number }> {
  const goal = await pixels(want, lookFilter(other)), to = tones(goal), strong = colourfulness(goal);
  let saturation = 100, grade: Grade = {};
  // Changing how strong the colors are moves the tones a little and the other way round, so both are settled together.
  for (let i = 0; i < 4; i++) {
    const sat = saturation === 100 ? 'none' : `saturate(${saturation / 100})`;
    const from = tones(await pixels(is, sat));
    grade = matchGrade(from, matchTarget(from, to));
    const now = colourfulness(await pixels(is, lookFilter({ ...shot, look: undefined, adjust: { brightness: 100, contrast: 100, saturation }, grade })));
    saturation = Math.round(Math.min(180, Math.max(30, saturation * Math.min(1.5, Math.max(0.6, strong / Math.max(0.01, now))) ** 0.8)));
  }
  if (Math.abs(saturation - 100) < 4) saturation = 100;
  // The corners and the grain are part of how the other one looks.
  if (other.grade?.vignette) grade.vignette = other.grade.vignette;
  if (other.grade?.grain) grade.grain = other.grade.grain;
  return { grade, saturation };
}

const set100 = (s: Shot, a: Adjust) => { if (a.brightness === 100 && a.contrast === 100 && a.saturation === 100) delete s.adjust; else s.adjust = a; };
const FULL: Adjust = { brightness: 100, contrast: 100, saturation: 100 };
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const wears = (s: Shot, l: (typeof FILM_LOOKS)[number]) => !s.look && Boolean(s.grade) && ZONES.every((z) => same(s.grade![z.id], l.grade[z.id])) && (s.grade!.temp ?? 0) === (l.grade.temp ?? 0) && (s.grade!.tint ?? 0) === (l.grade.tint ?? 0);
const wearing = (l: (typeof FILM_LOOKS)[number]): Pick<Shot, 'grade' | 'adjust' | 'look'> => ({ look: undefined, grade: l.grade, adjust: { brightness: 100, contrast: l.contrast ?? 100, saturation: l.saturation ?? 100 } });

/**
 * The Shot panel's color: a look to start from, shown on the shot's own picture; another shot to match; then the three
 * wheels and the sliders for whatever is left to do by hand.
 */
export function VideoColour({ shot, still, others, set, every }: {
  shot: Shot;
  /** The shot's own picture, as it was filmed. */
  still: string | undefined;
  /** The film's other shots of clips, with their pictures once they are read. */
  others: readonly { name: string; shot: Shot; still: string | undefined }[];
  set: (tag: string, change: (s: Shot) => void) => void;
  /** Every shot of the film given this one's color. */
  every: (() => void) | null;
}) {
  const [matching, setMatching] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const picture = (as: Shot) => (still ? { '--still': `url(${still})`, '--look': lookFilter(as) } as CSSProperties : undefined);
  const film = FILM_LOOKS.find((l) => wears(shot, l));
  const none = !shot.look && !shot.grade;
  const grade = (tag: string, change: (g: Grade) => void) => set(`grade-${tag}`, (s) => { const g = { ...s.grade }; change(g); if (Object.keys(g).length) s.grade = g; else delete s.grade; });
  const wheel = (zone: Zone, tag: string, part: { h?: number; s?: number; l?: number }) => grade(tag, (g) => { const w = { h: 0, s: 0, l: 0, ...g[zone], ...part }; if (w.s || w.l) g[zone] = w; else delete g[zone]; });
  const match = (o: (typeof others)[number]) => {
    if (!still || !o.still) return;
    setMatching(o.shot.id); setFailed(false);
    void matched(shot, still, o.shot, o.still)
      .then(({ grade: g, saturation }) => set('match', (s) => { delete s.look; s.grade = g; set100(s, { ...FULL, saturation }); if (!Object.keys(g).length) delete s.grade; }))
      .catch(() => setFailed(true))
      .finally(() => setMatching(null));
  };
  const slide = (label: string, value: number, lo: number, hi: number, step: number, unit: string, change: (v: number) => void, tint?: string) => (
    <label key={label} className="video-field video-slider"><span>{label}</span>
      <VideoRange aria-label={label} min={lo} max={hi} step={step} value={value} origin={unit === '%' ? 100 : undefined} tint={tint} onChange={(e) => change(Number(e.target.value))} />
      <output>{`${value > 0 && lo < 0 ? '+' : ''}${value}${unit}`}</output>
    </label>
  );
  const put = (key: 'temp' | 'tint' | 'vignette' | 'grain') => (v: number) => grade(key, (g) => { if (v) g[key] = v; else delete g[key]; });
  return (
    <>
      <section className="video-group" aria-label="Look">
        <h3>Look</h3>
        <div className="video-looks" role="radiogroup" aria-label="Look">
          <button type="button" role="radio" aria-checked={none} className="video-look" data-picture={still ? true : undefined} style={picture({ ...shot, look: undefined, adjust: undefined, grade: undefined })} onClick={() => set('look', (s) => { delete s.look; delete s.grade; delete s.adjust; })}>As shot</button>
          {FILM_LOOKS.map((l) => <button key={l.id} type="button" role="radio" aria-checked={film === l} className="video-look" data-picture={still ? true : undefined} style={picture({ ...shot, ...wearing(l) })} onClick={() => set('look', (s) => { const w = wearing(l); delete s.look; s.grade = w.grade; set100(s, w.adjust!); })}>{l.name}</button>)}
          {LOOKS.filter((l) => l.id).map((l) => <button key={l.id} type="button" role="radio" aria-checked={shot.look === l.id} className="video-look" data-picture={still ? true : undefined} style={picture({ ...shot, look: l.id as Look, adjust: undefined, grade: undefined })} onClick={() => set('look', (s) => { s.look = l.id as Look; delete s.grade; })}>{l.name}</button>)}
        </div>
        {(shot.look || shot.adjust || shot.grade) && (
          <div className="video-pair">
            <button type="button" className="btn" onClick={() => set('look-reset', (s) => { delete s.look; delete s.adjust; delete s.grade; })}>Reset look</button>
            <button type="button" className="btn" disabled={!every} title="Give every shot of the film this color" onClick={() => every?.()}>Use on all shots</button>
          </div>
        )}
      </section>
      {others.length > 0 && (
        <section className="video-group" aria-label="Match another shot">
          <h3>Match another shot</h3>
          <div className="video-match" role="group" aria-label="Shots to match">
            {others.map((o) => (
              <button key={o.shot.id} type="button" className="video-look" data-picture data-busy={matching === o.shot.id || undefined} disabled={!still || !o.still || matching !== null} aria-label={`Match ${o.name}`} title={`Give this shot the light and color of ${o.name}`}
                style={o.still ? { '--still': `url(${o.still})`, '--look': lookFilter(o.shot) } as CSSProperties : undefined} onClick={() => match(o)}>{o.name}</button>
            ))}
          </div>
          <p className="video-note" role="status">{failed ? 'That shot’s picture could not be read, so nothing was changed.' : 'Choose a shot and this one takes on its light and color.'}</p>
        </section>
      )}
      <section className="video-group" aria-label="Color">
        <h3>Color</h3>
        <div className="colour-wheels" role="group" aria-label="Color wheels">
          {ZONES.map((z) => {
            const w = shot.grade?.[z.id];
            return (
              <div key={z.id} className="video-wheel">
                <ColourWheel zone={z.id} name={z.name} tint={w?.s ? { h: w.h, s: w.s } : undefined} onChange={(next, tag) => wheel(z.id, tag, next ?? { h: 0, s: 0 })} />
                <VideoRange aria-label={`${z.name} brightness`} title={`${z.name}: darker or brighter`} min={-100} max={100} step={1} value={w?.l ?? 0} onChange={(e) => wheel(z.id, `${z.id}-light`, { l: Number(e.target.value) })} onDoubleClick={() => wheel(z.id, `${z.id}-light`, { l: 0 })} />
              </div>
            );
          })}
        </div>
        {slide('Warmth', shot.grade?.temp ?? 0, -100, 100, 1, '', put('temp'), 'linear-gradient(to right, #4b8fe0, #cfd2d4, #f0a43c)')}
        {slide('Tint', shot.grade?.tint ?? 0, -100, 100, 1, '', put('tint'), 'linear-gradient(to right, #4fb04f, #cfd2d4, #cf5bc0)')}
        {(['brightness', 'contrast', 'saturation'] as const).map((k) => slide(k[0]!.toUpperCase() + k.slice(1), shot.adjust?.[k] ?? 100, 0, 200, 5, '%', (v) => set(`adjust-${k}`, (s) => set100(s, { ...FULL, ...s.adjust, [k]: v }))))}
        {slide('Dark corners', shot.grade?.vignette ?? 0, 0, 100, 1, '', put('vignette'))}
        {slide('Film grain', shot.grade?.grain ?? 0, 0, 100, 1, '', put('grain'))}
      </section>
    </>
  );
}
