import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { ARROW, HandleDot, clamp, useGraphDrag, type Handle } from '../../ui/Instrument';
import { fromPosition, logNudge, snap, toPosition } from '../../ui/Slider';
import {
  airShape, barShape, bowedShape, bussHit, driven, echoes, filterGain, heightOfDb, heightOfGain, hertzAt, hits, overtones, placeOfHertz, pumpLevel, squeezed, stringShape, swellAt, vowelCurve,
  HEARD, type FilterKind, type Wave, type XY,
} from './studio-faces';
import './studio-cards.css';

/**
 * What each instrument and effect looks like (docs/design/looks 96-music, 3-faces): a picture of what it does, drawn from
 * its settings in the track's color, with white handles that are its settings. The curves are studio-faces.ts's.
 */

/** A setting a handle moves across or up the picture; `from` and `to` are where its lowest and highest stand, 0 to 1. */
export interface Axis { k: string; value: number; min: number; max: number; step: number; reset: number; scale?: 'log' | 'linear'; from?: number; to?: number }
export interface FaceHandle { key: string; label: string; text: string; /** Where it stands, or what it moves. */ x: number | Axis; y: number | Axis; proposed?: boolean }
export interface Face { label: string; handles?: readonly FaceHandle[]; draw: (w: number, h: number) => ReactNode }

const placeOf = (a: number | Axis) => { if (typeof a === 'number') return a; const from = a.from ?? 0, to = a.to ?? 1; return from + (to - from) * toPosition(a.value, a.min, a.max, a.scale ?? 'linear'); };
const valueAt = (a: Axis, at: number) => { const from = a.from ?? 0, to = a.to ?? 1; return clamp(snap(fromPosition(clamp((at - from) / (to - from), 0, 1), a.min, a.max, a.scale ?? 'linear'), a.step, a.min), a.min, a.max); };
const nudged = (a: Axis, by: number, big: boolean) => clamp(snap(a.scale === 'log' ? logNudge(a.value, by, big ? 1 / 2 : 1 / 12, a.step) : a.value + by * Math.max(a.step, (a.max - a.min) / (big ? 10 : 100)), a.step, a.min), a.min, a.max);

/** A device's picture. Drag a handle, or use its arrow keys (Shift for bigger steps); a double-click puts it back. */
export function Picture({ face, onSet, onDone }: { face: Face; onSet: (patch: Record<string, number>, tag: string) => void; onDone?: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return undefined;
    const read = () => setSize((was) => (was.w === el.clientWidth && was.h === el.clientHeight ? was : { w: el.clientWidth, h: el.clientHeight }));
    read();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const seen = new ResizeObserver(read);
    seen.observe(el);
    return () => seen.disconnect();
  }, []);
  const handles = face.handles ?? [];
  const find = (key: string) => handles.find((h) => h.key === key);
  const move = (key: string, x: number, y: number) => {
    const h = find(key);
    if (!h) return;
    const patch: Record<string, number> = {};
    if (typeof h.x !== 'number') patch[h.x.k] = valueAt(h.x, x);
    if (typeof h.y !== 'number') patch[h.y.k] = valueAt(h.y, y);
    onSet(patch, `face-${key}`);
  };
  const reset = (key: string) => { const h = find(key); if (h) onSet(Object.fromEntries([h.x, h.y].filter((a): a is Axis => typeof a !== 'number').map((a) => [a.k, a.reset])), `face-${key}`); };
  const { held, grab, surfaceProps } = useGraphDrag<string>(move, () => onDone?.(), reset);
  const key = (k: string, e: KeyboardEvent) => {
    const h = find(k);
    if (!h) return;
    const across = typeof h.x === 'number' ? null : h.x, up = typeof h.y === 'number' ? null : h.y;
    const by = ARROW[e.key];
    const axis = e.key === 'ArrowLeft' || e.key === 'ArrowRight' ? across ?? up : up ?? across;
    if (!axis || (!by && e.key !== 'Home' && e.key !== 'End')) return;
    e.preventDefault();
    onSet({ [axis.k]: by ? nudged(axis, by, e.shiftKey) : e.key === 'Home' ? axis.min : axis.max }, `face-${k}`);
    onDone?.();
  };
  const dots = handles.map((h): Handle<string> => {
    const main = typeof h.x !== 'number' ? h.x : typeof h.y !== 'number' ? h.y : null;
    return { key: h.key, x: placeOf(h.x), y: placeOf(h.y), label: h.label, text: h.text, now: main?.value ?? 0, min: main?.min ?? 0, max: main?.max ?? 1, proposed: h.proposed };
  });
  return (
    <div className="studio-face" role="group" aria-label={face.label}>
      <div className="studio-face-plot" {...surfaceProps}>
        <div ref={box} className="studio-face-draw" aria-hidden="true">
          {size.w > 0 && size.h > 0 && <svg style={{ width: size.w, height: size.h }} viewBox={`0 0 ${size.w} ${size.h}`}>{face.draw(size.w, size.h)}</svg>}
        </div>
        {dots.map((h) => <HandleDot key={h.key} h={h} held={held} grab={grab} onKey={key} />)}
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------------------------------------------------- Drawing */

const at = (n: number) => n.toFixed(1);
const lineOf = (points: readonly XY[], w: number, h: number) => points.map(([x, y], i) => `${i ? 'L' : 'M'}${at(x * w)} ${at((1 - y) * h)}`).join('');
/** A curve in white over a wash of the track's color. */
function Curve({ points, w, h, foot = 0 }: { points: readonly XY[]; w: number; h: number; foot?: number }) {
  const id = useId();
  const line = lineOf(points, w, h), base = at((1 - foot) * h);
  return <>
    <defs><linearGradient id={id} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="var(--tc)" stopOpacity="0.42" /><stop offset="1" stopColor="var(--tc)" stopOpacity="0.03" /></linearGradient></defs>
    <path d={`${line}L${at(points[points.length - 1]![0] * w)} ${base}L${at(points[0]![0] * w)} ${base}Z`} fill={`url(#${id})`} />
    <path className="studio-face-line" d={line} />
  </>;
}
/** Bars in the track's color, their heights 0 to 1. `across` gives each its place; left out, they fill the picture. */
function Bars({ heights, w, h, foot = 0, fade }: { heights: readonly number[]; w: number; h: number; foot?: number; fade?: (i: number) => number }) {
  const step = w / heights.length, wide = Math.min(5.2, step * 0.6), floor = (1 - foot) * h;
  return <>{heights.map((v, i) => { const tall = Math.max(wide, v * h * (1 - foot)); return <rect key={i} className="studio-face-bar" x={at((i + 0.5) * step - wide / 2)} y={at(floor - tall)} width={at(wide)} height={at(tall)} rx={at(wide / 2)} opacity={fade ? fade(i) : 0.7} />; })}</>;
}
const many = (n: number, fn: (x: number) => number): XY[] => Array.from({ length: n + 1 }, (_, i) => [i / n, clamp(fn(i / n), 0, 1)] as const);
const percent = (v: number) => `${Math.round(v * 100)}%`;
export const hertz = (v: number) => (v < 1000 ? `${Math.round(v)} Hz` : `${(v / 1000).toFixed(1)} kHz`);

/** A filter over the sound's own overtones: across is where it closes, up is how much it rings there. */
export function filterFace({ label, name, waves, kind = 'lowpass', steep = 2, cutoff, ring, sweep = 0, proposed }: {
  label: string; name: string; waves: readonly { wave: Wave; level: number }[]; kind?: FilterKind; steep?: number;
  cutoff: Omit<Axis, 'from' | 'to' | 'value'> & { value: number }; ring: Axis; /** How far it moves either side of its cutoff, in octaves. */ sweep?: number; proposed?: boolean;
}): Face {
  const share = toPosition(ring.value, ring.min, ring.max, ring.scale ?? 'linear');
  const gain = (hz: number, at: number) => filterGain(kind, hz, at, share, steep);
  const place = { ...cutoff, from: placeOfHertz(cutoff.min), to: placeOfHertz(cutoff.max) };
  return {
    label,
    handles: [{ key: 'filter', label: name, text: `${hertz(cutoff.value)}, ${percent(share)}`, x: place, y: { ...ring, from: 0.6, to: 0.93 }, proposed }],
    draw: (w, h) => {
      const count = Math.max(8, Math.floor(w / 9));
      const all = waves.map((s) => ({ level: s.level, tones: overtones(s.wave, count) }));
      const top = Math.max(0.6, all.reduce((sum, s) => sum + s.level, 0));
      const heights = Array.from({ length: count }, (_, i) => (all.reduce((sum, s) => sum + s.tones[i]! * s.level, 0) / top) * 0.62);
      const curve = (at: number) => many(120, (x) => heightOfGain(gain(hertzAt(x), at)));
      return <>
        <Bars heights={heights} w={w} h={h} fade={() => 0.1} />
        <Bars heights={heights.map((v, i) => v * Math.min(1.35, heightOfGain(gain(hertzAt((i + 0.5) / count), cutoff.value)) / 0.65))} w={w} h={h} fade={(i) => (gain(hertzAt((i + 0.5) / count), cutoff.value) > 0.7 ? 0.8 : 0.5)} />
        {sweep > 0 && [2 ** -sweep, 2 ** sweep].map((by) => <path key={by} className="studio-face-ghost" d={lineOf(curve(clamp(cutoff.value * by, HEARD.lo, HEARD.hi)), w, h)} />)}
        <Curve points={curve(cutoff.value)} w={w} h={h} />
      </>;
    },
  };
}

const wavesOf = (shape: readonly number[], x0: number, x1: number, mid: number, tall: number): XY[] => shape.map((y, i) => [x0 + ((x1 - x0) * i) / (shape.length - 1), mid + y * tall] as const);

/** A string between its two ends: across is where it is struck. A bow's string has one corner, running round it. */
export function stringFace({ how, position, tone, damping, pair, body, proposed }: { how: 'pluck' | 'hammer' | 'bow'; position: Axis; tone: number; damping: number; pair: number; body: { name: string; amount: number; size: number }; proposed?: boolean }): Face {
  const x0 = 0.07, x1 = 0.93, dark = damping * 1.2 + (1 - tone) * 0.9;
  const shape = (turn: number) => (how === 'bow' ? bowedShape(turn) : stringShape(position.value, turn, dark));
  const turns = how === 'bow' ? [-0.86, -0.68, -0.5, -0.32, 0.32, 0.5, 0.68] : [-1, -0.8, -0.6, -0.4, -0.2, 0, 0.2, 0.4, 0.6, 0.8];
  const main = shape(how === 'bow' ? 0.86 : 1), tall = how === 'bow' ? 0.3 : 0.36;
  const px = x0 + (x1 - x0) * position.value, stands = 0.5 + main[Math.round(position.value * 60)]! * tall;
  return {
    label: 'The string',
    handles: [{ key: 'position', label: how === 'bow' ? 'Where it is bowed' : 'Where it is struck', text: percent(position.value), x: { ...position, from: x0 + (x1 - x0) * position.min, to: x0 + (x1 - x0) * position.max }, y: stands, proposed }],
    draw: (w, h) => <>
      {body.name !== 'none' && <BodyShape name={body.name} amount={body.amount} size={body.size} w={w} h={h} />}
      {turns.map((t) => <path key={t} className="studio-face-trail" opacity={0.2 + Math.abs(t) * 0.35} d={lineOf(wavesOf(shape(t), x0, x1, 0.5, tall), w, h)} />)}
      {pair > 0.05 && <path className="studio-face-ghost" d={lineOf(wavesOf(main.map((y) => y * 0.82), x0, x1, 0.5 - 0.02 - pair / 400, tall), w, h)} />}
      <path className="studio-face-line" d={lineOf(wavesOf(main, x0, x1, 0.5, tall), w, h)} />
      {[x0, x1].map((x, i) => <rect key={x} className="studio-face-post" x={at(x * w - (i ? 0 : 6))} y={at(h / 2 - 22)} width="6" height="44" rx="3" />)}
      {how === 'bow' && <path className="studio-face-bow" d={`M${at(px * w - h * 0.1)} ${at(h * 0.06)}L${at(px * w + h * 0.1)} ${at(h * 0.94)}`} />}
    </>,
  };
}
/** The wood behind a string, faint: how much of it is heard is how plainly it shows. */
function BodyShape({ name, amount, size, w, h }: { name: string; amount: number; size: number; w: number; h: number }) {
  const s = 0.66 + 0.13 * Math.log2(size), W = Math.min(w * 0.96, h * 2.3) * s, H = Math.min(h * 0.98, W * 0.44), cx = w / 2, cy = h / 2;
  const X = (v: number) => at(cx + (v * W) / 2), Y = (v: number) => at(cy + (v * H) / 2);
  // A waisted body on its side, or a piano's board.
  const outline = name === 'piano'
    ? `M${X(-1)} ${Y(-0.9)}L${X(0.3)} ${Y(-0.9)}C${X(0.8)} ${Y(-0.9)} ${X(0.75)} ${Y(0)} ${X(1)} ${Y(0.35)}C${X(1.1)} ${Y(0.8)} ${X(0.9)} ${Y(0.95)} ${X(0.7)} ${Y(0.95)}L${X(-1)} ${Y(0.95)}Z`
    : `M${X(-1)} ${Y(0)}C${X(-1)} ${Y(-1.25)} ${X(-0.3)} ${Y(-1.15)} ${X(-0.05)} ${Y(-0.62)}C${X(0.2)} ${Y(-1.1)} ${X(1)} ${Y(-1.1)} ${X(1)} ${Y(0)}C${X(1)} ${Y(1.1)} ${X(0.2)} ${Y(1.1)} ${X(-0.05)} ${Y(0.62)}C${X(-0.3)} ${Y(1.15)} ${X(-1)} ${Y(1.25)} ${X(-1)} ${Y(0)}Z`;
  return <g opacity={0.25 + 0.75 * amount}>
    <path className="studio-face-wood" d={outline} />
    {name === 'guitar' && <circle className="studio-face-wood" cx={X(0.12)} cy={at(cy)} r={at(H * 0.17)} />}
    {(name === 'violin' || name === 'cello') && [-1, 1].map((k) => <path key={k} className="studio-face-trail" d={`M${X(-0.22)} ${Y(k * 0.36)}C${X(-0.1)} ${Y(k * 0.52)} ${X(0.02)} ${Y(k * 0.2)} ${X(0.14)} ${Y(k * 0.36)}`} opacity="0.7" />)}
  </g>;
}

/** What a mallet strikes, bending, and the body joined under it: across is where it is struck, up is how hard the mallet is. */
export function malletFace({ body, held, position, hardness, second, join, balance, both, proposed }: {
  body: string; held: boolean; position: Axis; hardness: Axis; second: { name: string; held: boolean } | null; join: number; balance: number; both: boolean; proposed?: boolean;
}): Face {
  const x0 = 0.08, x1 = 0.92, mid = second ? 0.5 : 0.36, tall = second ? 0.17 : 0.24;
  const px = x0 + (x1 - x0) * position.value;
  const strands = (of: { held: boolean; mid: number; tall: number; at: number; strong: number }) => [-0.7, -0.35, 0.35, 0.7].map((t) => ({ t, d: wavesOf(barShape(of.at, hardness.value, of.held, t), x0, x1, of.mid, of.tall) }));
  return {
    label: second ? `${body} joined to a ${second.name.toLowerCase()}` : body,
    handles: [{ key: 'strike', label: 'Where it is struck, and how hard the mallet is', text: `${percent(position.value)}, ${percent(hardness.value)}`, x: { ...position, from: x0 + (x1 - x0) * position.min, to: x0 + (x1 - x0) * position.max }, y: { ...hardness, from: mid + tall + 0.1, to: 0.94 }, proposed }],
    draw: (w, h) => {
      const heard = second ? 1 - balance * 0.75 : 1;
      const stick = placeOf({ ...hardness, from: mid + tall + 0.1, to: 0.94 });
      return <>
        <path className="studio-face-stick" d={`M${at(px * w)} ${at((1 - stick) * h)}L${at((px + 0.2) * w)} ${at(-h * 0.02)}`} />
        <g opacity={heard}>
          {strands({ held, mid, tall, at: position.value, strong: 1 }).map((s) => <path key={s.t} className="studio-face-trail" opacity={0.3 + Math.abs(s.t) * 0.4} d={lineOf(s.d, w, h)} />)}
          <path className="studio-face-line" data-thick="true" d={lineOf(wavesOf(barShape(position.value, hardness.value, held, 1), x0, x1, mid, tall), w, h)} />
        </g>
        {second && <>
          {Array.from({ length: 9 }, (_, i) => { const x = x0 + ((x1 - x0) * (i + 0.5)) / 9; return <path key={i} className="studio-face-join" opacity={0.08 + join * 0.6} d={`M${at(x * w)} ${at((1 - mid + 0.05) * h)}L${at(x * w)} ${at((1 - 0.24) * h)}`} />; })}
          <g opacity={0.25 + balance * 0.75}>
            {strands({ held: second.held, mid: 0.17, tall: 0.1, at: both ? position.value : 0.42, strong: join }).map((s) => <path key={s.t} className="studio-face-trail" opacity={0.3 + Math.abs(s.t) * 0.4} d={lineOf(s.d, w, h)} />)}
            <path className="studio-face-line" data-thick="true" d={lineOf(wavesOf(barShape(both ? position.value : 0.42, hardness.value * 0.6, second.held, 0.5 + join * 0.5), x0, x1, 0.17, 0.1), w, h)} />
          </g>
        </>}
      </>;
    },
  };
}

/** How wide each pipe is along its length, 0 at the mouth to 1 at the open end. */
const BORES: Record<string, (x: number) => number> = {
  clarinet: (x) => 0.15 + (x > 0.86 ? (x - 0.86) ** 1.3 * 1.6 : 0),
  saxophone: (x) => 0.06 + x * 0.24 + (x > 0.88 ? (x - 0.88) * 0.8 : 0),
  flute: () => 0.13,
  horn: (x) => 0.07 + x * 0.05 + (x > 0.55 ? (x - 0.55) ** 2.4 * 2 : 0),
};
/** The pipe with the air swinging in it: across is how bright it is, up is how hard it is blown. */
export function breathFace({ pipe, blow, bright, air, growl, proposed }: { pipe: string; blow: Axis; bright: Axis; air: number; growl: number; proposed?: boolean }): Face {
  const bore = BORES[pipe] ?? BORES.flute!, x0 = 0.03, x1 = 0.97;
  const wall = (k: 1 | -1) => many(60, (x) => 0.5 + k * bore(x)).map(([x, y]) => [x0 + (x1 - x0) * x, y] as const);
  const inside = (turn: number) => airShape(pipe === 'clarinet', blow.value, bright.value, turn).map((y, i, all) => { const x = i / (all.length - 1); return [x0 + (x1 - x0) * x, 0.5 + clamp(y * 0.62, -1, 1) * bore(x) * 0.95 + growl * 0.02 * Math.sin(i * 2.4)] as const; });
  return {
    label: 'The pipe and the air in it',
    handles: [{ key: 'breath', label: 'How bright it is, and how hard it is blown', text: `${percent(bright.value)}, ${percent(blow.value)}`, x: { ...bright, from: 0.12, to: 0.88 }, y: { ...blow, from: 0.08, to: 0.92 }, proposed }],
    draw: (w, h) => <>
      <path className="studio-face-wood" d={`${lineOf(wall(1), w, h)}${lineOf([...wall(-1)].reverse(), w, h).replace('M', 'L')}Z`} />
      {Array.from({ length: Math.round(air * 46) }, (_, i) => { const x = (i * 0.618) % 1, y = ((i * 0.377 + 0.2) % 1) * 2 - 1; return <circle key={i} className="studio-face-breath" cx={at((x0 + (x1 - x0) * x) * w)} cy={at((0.5 - y * bore(x) * 0.8) * h)} r={1 + (i % 3) * 0.5} />; })}
      {[0.55, 1.1, 1.65, 2.2, 2.75].map((t) => <path key={t} className="studio-face-trail" opacity="0.38" d={lineOf(inside(t), w, h)} />)}
      <path className="studio-face-line" d={lineOf(inside(0), w, h)} />
    </>,
  };
}

/** A tine or a reed held at one end, swinging past its pickup: up is how hard it is struck, across is where the pickup listens. */
export function tineFace({ hardness, bell, drive, reed, proposed }: { hardness: Axis; bell: Axis; drive: number; reed: boolean; proposed?: boolean }): Face {
  const x0 = 0.1, x1 = 0.76, mid = 0.45;
  const swing = (t: number) => many(50, (x) => mid + t * (0.1 + 0.26 * hardness.value) * (x ** 1.9 + bell.value * 0.3 * Math.sin(x * Math.PI * 2.4) * x)).map(([x, y]) => [x0 + (x1 - x0) * x, y] as const);
  return {
    label: reed ? 'The reed and its pickup' : 'The tine and its pickup',
    handles: [{ key: 'hammer', label: 'How bell-like it is, and how hard the hammer is', text: `${percent(bell.value)}, ${percent(hardness.value)}`, x: { ...bell, from: 0.2, to: 0.72 }, y: { ...hardness, from: 0.62, to: 0.94 }, proposed }],
    draw: (w, h) => <>
      <rect className="studio-face-post" x={at(x0 * w - 12)} y={at((1 - mid) * h - 20)} width="14" height="40" rx="4" />
      {[-1, -0.66, -0.33, 0, 0.33, 0.66].map((t) => <path key={t} className="studio-face-trail" opacity={0.25 + Math.abs(t) * 0.3} strokeWidth={reed ? 3 : 1.5} d={lineOf(swing(t), w, h)} />)}
      <path className="studio-face-line" data-thick={reed || undefined} d={lineOf(swing(1), w, h)} />
      <rect className="studio-face-wood" x={at(0.82 * w)} y={at((1 - mid) * h - h * 0.14)} width={at(w * 0.1)} height={at(h * 0.28)} rx="6" />
      {[0.4, 0.7, 1].map((k) => <path key={k} className="studio-face-trail" opacity={0.15 + drive * 0.6} d={`M${at(0.81 * w - k * 14)} ${at((1 - mid) * h - k * h * 0.17)}Q${at(0.81 * w - k * 26)} ${at((1 - mid) * h)} ${at(0.81 * w - k * 14)} ${at((1 - mid) * h + k * h * 0.17)}`} />)}
    </>,
  };
}

/** A recorded note from its first moment to its last: the first handle is how slowly it swells in, the second how long it dies away. */
export function swellFace({ attack, release, tone, dynamics, proposed }: { attack: Axis; release: Axis; tone: number; dynamics: number; proposed?: boolean }): Face {
  const off = 0.58, a = { ...attack, from: 0.02, to: 0.44 }, r = { ...release, from: off + 0.03, to: 0.97 };
  const rise = placeOf(a), end = placeOf(r), up = 0.86;
  const level = (x: number) => up * swellAt(x, rise, (end - off) * 1.5, off);
  return {
    label: 'How each note comes in and dies away',
    handles: [
      { key: 'attack', label: attack.k === 'attack' ? 'Swell in' : attack.k, text: `${attack.value.toFixed(2)} s`, x: a, y: up, proposed },
      { key: 'release', label: 'Die away', text: `${release.value.toFixed(2)} s`, x: r, y: level(end) },
    ],
    draw: (w, h) => {
      const count = Math.max(8, Math.floor(w / 7));
      return <>
        <Bars w={w} h={h} heights={Array.from({ length: count }, (_, i) => level((i + 0.5) / count) * (0.5 + 0.42 * Math.abs(Math.sin(i * 0.9) * Math.cos(i * 0.23))) * (0.75 + 0.25 * dynamics))} fade={(i) => (0.3 + 0.5 * tone) * (0.7 + 0.3 * Math.abs(Math.sin(i)))} />
        <Curve points={many(140, level)} w={w} h={h} />
      </>;
    },
  };
}

/* ---------------------------------------------------------------------------------------------------------- Effects */

/** The dots under a picture that repeats with the beat. */
const Beats = ({ places, w, h }: { places: readonly number[]; w: number; h: number }) => <>{places.map((x) => <circle key={x} className="studio-face-beat" cx={at(x * w + 5)} cy={at(h - 5)} r="4" />)}</>;

export function pumpFace({ amount, length, rate, proposed }: { amount: Axis; length: Axis; rate: number; proposed?: boolean }): Face {
  // Four rounds, however long each is: what matters is the shape of one.
  const rounds = 4, foot = 0.12, top = 0.94, y = (v: number) => foot + (top - foot) * v;
  return {
    label: `How it ducks and swells back, ${rate === 4 ? 'every beat' : 'each round'}`,
    handles: [
      { key: 'depth', label: 'Depth', text: percent(amount.value), x: 1 / rounds + 0.004, y: { ...amount, from: y(1), to: y(0) }, proposed },
      { key: 'length', label: 'Length', text: percent(length.value), x: { ...length, from: 1 / rounds + length.min / rounds, to: 2 / rounds - 0.004 }, y: y(pumpLevel(length.value, amount.value, length.value)), proposed },
    ],
    draw: (w, h) => {
      const level = (x: number) => pumpLevel((x * rounds) % 1, amount.value, length.value), count = Math.max(8, Math.floor(w / 6));
      const points: XY[] = [];
      for (let r = 0; r < rounds; r++) for (let i = 0; i <= 40; i++) points.push([(r + i / 40) / rounds, y(pumpLevel(Math.min(i / 40, 0.9999), amount.value, length.value))]);
      return <>
        <Bars w={w} h={h * (1 - foot)} heights={Array.from({ length: count }, (_, i) => level((i + 0.5) / count) * (0.5 + 0.42 * Math.abs(Math.sin(i * 0.9) * Math.cos(i * 0.23))) * 0.9)} fade={() => 0.4} />
        <Curve points={points} w={w} h={h} foot={foot} />
        <Beats places={Array.from({ length: rounds }, (_, i) => i / rounds)} w={w} h={h} />
      </>;
    },
  };
}

/** The room, seen down its length: pull its wall out to make it bigger. The damper it is, the sooner its far walls fade. */
export function roomFace({ size, damp, mix, proposed }: { size: Axis; damp: number; mix: number; proposed?: boolean }): Face {
  const across = { ...size, from: 0.62, to: 0.965 };
  const half = placeOf(across) - 0.5;
  return {
    label: 'The room',
    handles: [{ key: 'size', label: 'Size', text: `${size.value.toFixed(1)} s`, x: across, y: 0.5, proposed }],
    draw: (w, h) => {
      const N = 7, W = half * w, H = Math.min(h * 0.47, (half / 0.465) * h * 0.47);
      return <>
        {Array.from({ length: N + 1 }, (_, n) => {
          const i = N - n, k = (i / N) ** 1.25, rw = 12 + (W - 12) * k, rh = 9 + (H - 9) * k;
          return <rect key={i} x={at(w / 2 - rw)} y={at(h / 2 - rh)} width={at(rw * 2)} height={at(rh * 2)} rx={at(6 + k * 14)} fill="var(--tc)" fillOpacity={0.05 + mix * 0.05} stroke={i === N ? 'var(--ink)' : 'var(--tc)'} strokeOpacity={i === N ? 0.95 : Math.max(0.1, 0.75 - i * (0.03 + damp * 0.075))} strokeWidth={i === N ? 2.2 : 1.3} />;
        })}
        {([[-1, -1], [1, -1], [-1, 1], [1, 1]] as const).map(([a, b]) => <path key={`${a}${b}`} className="studio-face-trail" opacity="0.25" d={`M${at(w / 2 + a * 14)} ${at(h / 2 + b * 10)}L${at(w / 2 + a * (W - 5))} ${at(h / 2 + b * (H - 5))}`} />)}
        <circle cx={at(w / 2)} cy={at(h / 2)} r="6" fill="var(--tc)" /><circle className="studio-face-trail" cx={at(w / 2)} cy={at(h / 2)} r="11" opacity="0.5" />
      </>;
    },
  };
}

/** Each echo along the beat, on the side it comes from: up on the first one is how much of each comes back. */
export function echoFace({ left, right, feedback, pingpong, mix, beats, proposed }: { left: number; right: number; feedback: Axis; pingpong: boolean; mix: number; /** How long the picture is. */ beats?: number; proposed?: boolean }): Face {
  const span = beats ?? Math.max(1, Math.min(16, Math.max(left, right) * 6)), x = (b: number) => 0.05 + (b / span) * 0.92;
  const all = echoes({ left, right, feedback: feedback.value, pingpong, span });
  const second = all.find((e) => e.at > (all[0]?.at ?? 0) + 1e-6) ?? all[0];
  const y: Axis = { ...feedback, from: 0.52, to: 0.94 };
  return {
    label: 'The echoes',
    handles: [{ key: 'repeats', label: 'Repeats', text: percent(feedback.value), x: x(second?.at ?? span / 6), y, proposed }],
    draw: (w, h) => {
      const mid = h / 2, half = mid - 8, wide = clamp((Math.min(left, right) / span) * w * 0.4, 5, 14);
      return <>
        <path className="studio-face-axis" d={`M0 ${at(mid)}H${w}`} />
        {Array.from({ length: Math.floor(span * 2) + 1 }, (_, i) => { const tall = i % 2 ? 3 : 7; return <path key={i} className="studio-face-axis" d={`M${at(x(i / 2) * w)} ${at(mid - tall)}v${tall * 2}`} />; })}
        <rect x={at(x(0) * w - wide / 2)} y={at(mid - half)} width={at(wide)} height={at(half * 2)} rx={at(wide / 2)} fill="var(--ink)" opacity={1 - mix * 0.35} />
        {all.map((e, i) => { const tall = Math.max(wide / 2, half * e.level), up = e.side !== 'right', down = e.side !== 'left'; return <rect key={i} className="studio-face-bar" x={at(x(e.at) * w - wide / 2)} y={at(up ? mid - tall : mid)} width={at(wide)} height={at(tall * (up && down ? 2 : 1))} rx={at(wide / 2)} opacity={(0.3 + 0.65 * e.level) * (0.45 + 0.55 * Math.min(1, mix * 2))} />; })}
        <text className="studio-face-word" x={w} y="10" textAnchor="end">Left</text><text className="studio-face-word" x={w} y={h - 3} textAnchor="end">Right</text>
      </>;
    },
  };
}

/** Two bars of a loop by how loud they are, what is let through in color and what is held back faint, with the line it happens at. */
export function levelFace({ label, name, threshold, gain = 0, out, below, proposed }: { label: string; name: string; threshold: Axis; gain?: number; out: (db: number) => number; /** Whether it acts under the line (a gate) and not over it. */ below?: boolean; proposed?: boolean }): Face {
  const y = { ...threshold, from: heightOfDb(threshold.min), to: heightOfDb(threshold.max) };
  y.from = clamp(y.from, 0.03, 0.97); y.to = clamp(y.to, 0.03, 0.96);
  const line = placeOf(y);
  return {
    label,
    handles: [{ key: 'threshold', label: name, text: `${threshold.value.toFixed(1)} dB`, x: 0.96, y, proposed }],
    draw: (w, h) => {
      const count = Math.max(8, Math.floor(w / 7)), into = hits(count).map((v) => 20 * Math.log10(v) * 1.15 + gain);
      return <>
        <Bars w={w} h={h} heights={into.map((db) => heightOfDb(Math.min(0, db)))} fade={() => 0.16} />
        <Bars w={w} h={h} heights={into.map((db) => heightOfDb(Math.min(0, out(db))))} fade={(i) => ((into[i]! > threshold.value) !== !!below ? 0.95 : 0.55)} />
        <path className="studio-face-line" d={`M0 ${at((1 - line) * h)}H${at(w)}`} />
      </>;
    },
  };
}
export const compressorOut = (threshold: number, ratio: number, makeup: number) => (db: number) => squeezed(db, threshold, ratio) + makeup;

/** One round of the wave going in, and what comes out of it: up is how hard it is driven. */
export function driveFace({ drive, shape, mix, proposed }: { drive: Axis; shape: number; mix: number; proposed?: boolean }): Face {
  const wet = (x: number) => { const s = Math.sin(x * Math.PI * 4) * 0.62; return s * (1 - mix) + driven(s, drive.value, shape) * mix; };
  const peak = 0.5 + 0.44 * wet(0.125);
  return {
    label: 'The wave going in, and coming out',
    handles: [{ key: 'drive', label: 'Drive', text: `${drive.value > 0 ? '+' : ''}${drive.value.toFixed(1)} dB`, x: 0.125, y: { ...drive, from: 0.5, to: 0.96 }, proposed }],
    draw: (w, h) => <>
      <path className="studio-face-axis" d={`M0 ${at(h / 2)}H${w}`} />
      <path className="studio-face-ghost" d={lineOf(many(120, (x) => 0.5 + 0.44 * 0.62 * Math.sin(x * Math.PI * 4)), w, h)} />
      <Curve points={many(160, (x) => 0.5 + 0.44 * wet(x))} w={w} h={h} foot={0.5} />
      <path className="studio-face-ghost" d={`M${at(0.125 * w)} ${at((1 - peak) * h)}V${at((1 - placeOf({ ...drive, from: 0.5, to: 0.96 })) * h)}`} />
    </>,
  };
}

/** Copies of the sound wandering round it: up is how far they wander. */
export function copiesFace({ depth, voices, wide, mix, proposed }: { depth: Axis; voices: number; wide: boolean; mix: number; proposed?: boolean }): Face {
  const far = toPosition(depth.value, depth.min, depth.max), line = (k: number, x: number) => 0.5 + (0.04 + far * 0.38) * Math.sin(x * Math.PI * 4 + (k * Math.PI * 2) / Math.max(1, voices)) * (wide ? 1 : 0.8);
  return {
    label: 'The copies, moving round the sound',
    handles: [{ key: 'depth', label: 'Amount', text: percent(far), x: 0.125, y: { ...depth, from: 0.54, to: 0.92 }, proposed }],
    draw: (w, h) => <>
      <path className="studio-face-ghost" d={`M0 ${at(h / 2)}H${w}`} />
      {Array.from({ length: voices }, (_, k) => k).filter((k) => k > 0).map((k) => <path key={k} className="studio-face-trail" strokeWidth="3" opacity={0.25 + mix * 0.5} d={lineOf(many(90, (x) => line(k, x)), w, h)} />)}
      <Curve points={many(120, (x) => line(0, x))} w={w} h={h} foot={0.5} />
    </>,
  };
}

/** Notches sweeping through the sound: across is where they sit, up is how far they travel. */
export function notchFace({ center, depth, mix, proposed }: { center: Axis; depth: Axis; mix: number; proposed?: boolean }): Face {
  const c = placeOfHertz(center.value), move = 0.03 + 0.09 * toPosition(depth.value, depth.min, depth.max);
  const curve = (k: number) => many(150, (x) => { let v = 0.84; for (const m of [-0.2, 0, 0.2]) v -= (0.2 + 0.5 * mix) * Math.exp(-(((x - c - m - k * move) * 17) ** 2)); return v; });
  return {
    label: 'The notches, sweeping through the sound',
    handles: [{ key: 'center', label: 'Frequency, and how far it sweeps', text: hertz(center.value), x: { ...center, from: placeOfHertz(center.min), to: placeOfHertz(center.max) }, y: { ...depth, from: 0.14, to: 0.62 }, proposed }],
    draw: (w, h) => <>
      {[-1, 1].map((k) => <path key={k} className="studio-face-trail" opacity="0.4" d={lineOf(curve(k), w, h)} />)}
      <Curve points={curve(0)} w={w} h={h} />
    </>,
  };
}

/** One bar in sixteenths, the slice it takes, and each repeat of it. */
export function repeatFace({ offset, gate, grid, interval, decay, chance, proposed }: { offset: Axis; gate: number; grid: number; interval: number; decay: number; chance: number; proposed?: boolean }): Face {
  const x = (step: number) => step / 16;
  return {
    label: 'The slice it repeats, over a bar',
    handles: [{ key: 'offset', label: 'Offset', text: `${offset.value} sixteenths`, x: { ...offset, from: x(offset.min) + 0.015, to: x(offset.max) + 0.015 }, y: 0.9, proposed }],
    draw: (w, h) => {
      const blocks: { from: number; level: number; first: boolean }[] = [];
      for (let start = offset.value; start < 16; start += Math.max(0.5, interval)) for (let i = 0; i * grid < Math.min(gate, interval) && start + i * grid < 16; i++) blocks.push({ from: start + i * grid, level: Math.max(0.12, (1 - decay) ** i), first: i === 0 });
      return <>
        {Array.from({ length: 17 }, (_, i) => <path key={i} className="studio-face-axis" d={`M${at(x(i) * w)} ${at(h - 2)}v${i % 4 ? -5 : -10}`} />)}
        <Bars w={w} h={h * 0.86} heights={hits(Math.max(8, Math.floor(w / 6))).map((v) => v * 0.8)} fade={() => 0.16} />
        {blocks.map((b, i) => { const wide = Math.max(2, x(grid) * w - 3), tall = h * 0.72 * b.level; return <rect key={i} x={at(x(b.from) * w + 1.5)} y={at(h * 0.86 - tall)} width={at(Math.min(wide, w - x(b.from) * w - 2))} height={at(tall)} rx={at(Math.min(6, wide / 2))} fill={b.first ? 'var(--ink)' : 'var(--tc)'} opacity={(b.first ? 0.92 : 0.75) * (0.35 + 0.65 * chance)} />; })}
      </>;
    },
  };
}

/** The vowel its mouth makes: where the peaks stand is what an ear hears as a word. */
export function vowelFace({ from, to, mouth, tone, sharp, moves, proposed }: { from: string; to: string; mouth: number; tone: Axis; sharp: Axis; moves: boolean; proposed?: boolean }): Face {
  const curve = (m: number): XY[] => { const all = vowelCurve(from, to, m, tone.value, sharp.value); return all.map((y, i) => [i / (all.length - 1), y] as const); };
  return {
    label: 'The vowel it says',
    handles: [{ key: 'mouth', label: 'Tone, and how sharp the vowel is', text: `${tone.value > 0 ? '+' : ''}${tone.value.toFixed(1)}, ${percent(sharp.value)}`, x: { ...tone, from: 0.15, to: 0.85 }, y: { ...sharp, from: 0.66, to: 0.95 }, proposed }],
    draw: (w, h) => <>
      {moves && [1, 0.66, 0.33].map((m) => <path key={m} className="studio-face-trail" opacity={0.6 - m * 0.3} d={lineOf(curve(m), w, h)} />)}
      <Curve points={curve(moves ? 0 : mouth)} w={w} h={h} />
    </>,
  };
}

/** One drum hit: across nothing, up is its snap; the low boom rings on under it. */
export function bussFace({ transients, drive, boom, decay, proposed }: { transients: Axis; drive: number; boom: number; decay: number; proposed?: boolean }): Face {
  return {
    label: 'One hit: its snap, its body and the boom under it',
    handles: [{ key: 'snap', label: 'Transients', text: `${transients.value > 0 ? '+' : ''}${Math.round(transients.value * 100)}%`, x: 0.03, y: { ...transients, from: 0.6, to: 0.96 }, proposed }],
    draw: (w, h) => {
      const all = bussHit(Math.max(10, Math.floor(w / 7)), { transients: transients.value, boom, decay, drive }), step = w / all.length;
      return <>
        <path className="studio-face-axis" d={`M0 ${at(h / 2)}H${w}`} />
        {boom > 0.01 && <path className="studio-face-low" d={`${all.map((b, i) => `${i ? 'L' : 'M'}${at((i + 0.5) * step)} ${at(h / 2 - b.low * h * 0.48)}`).join('')}${[...all].reverse().map((b, i) => `L${at((all.length - i - 0.5) * step)} ${at(h / 2 + b.low * h * 0.48)}`).join('')}Z`} />}
        {all.map((b, i) => { const tall = Math.max(1.5, b.hit * h * 0.47); return <rect key={i} x={at(i * step + step * 0.2)} y={at(h / 2 - tall)} width={at(step * 0.55)} height={at(tall * 2)} rx={at(step * 0.27)} fill={i === 0 ? 'var(--ink)' : 'var(--tc)'} opacity={0.55 + 0.4 * b.hit} />; })}
      </>;
    },
  };
}
