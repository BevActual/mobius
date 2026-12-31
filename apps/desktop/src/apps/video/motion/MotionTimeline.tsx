import { useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { isAnimated, keyTimes, moveKey, toFrame, toggleAnimated, valueAt, type Composition, type Key, type Layer, type LayerKind, type PropName, type Prop, type Stage } from './motion-format';
import { lineOf, limitsOf, moveOf, moveWords, PHASES, presence, retime, type Phase } from './motion-moves';

/**
 * Motion's timeline: a colored strip a layer, from when it shows to when it ends, with how much of it is there drawn
 * as a line and its moves said in words. A layer opened shows a lane for each setting that moves, with points to drag.
 */

/** What a setting is called on the screen. */
export const SETTING_NAMES: Record<PropName, string> = { x: 'Left to right', y: 'Up and down', w: 'Width', h: 'Height', scale: 'Scale', rotation: 'Turn', opacity: 'Opacity', fill: 'Color' };
/** A setting's value as it is read: a share of one as a percentage, a turn in degrees. */
export const settingText = (p: PropName, v: number | string): string => (typeof v === 'string' ? v : p === 'opacity' || p === 'scale' ? `${Math.round(v * 100)}%` : p === 'rotation' ? `${Math.round(v)}°` : `${Math.round(v)} px`);
/** A time as short as it can be said: "0.9", "1.27", "4". */
export const shortTime = (t: number): string => String(Math.round(t * 100) / 100);

const HUES = 6;
/** The color a layer keeps: by its id, so that moving it up or down does not change it. */
export const hueOf = (l: Layer): number => { const n = /^l(\d+)/.exec(l.id); return (n ? Number(n[1]) - 1 : [...l.id].reduce((s, c) => (s * 31 + c.charCodeAt(0)) % 997, 7)) % HUES; };

/** What a layer is, as a small picture 20 across. */
export function KindMark({ kind }: { kind: LayerKind }): ReactNode {
  switch (kind) {
    case 'text': return <path d="M5.5 6h9M10 6v8.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />;
    case 'ellipse': return <circle cx="10" cy="10" r="4.5" fill="currentColor" />;
    case 'rect': return <rect x="4.5" y="7" width="11" height="6" rx="1.5" fill="currentColor" />;
    case 'picture': return <path d="M4.5 14 8.5 8.500l2.7 3.4 1.7-1.900L15.5 14z" fill="currentColor" />;
  }
}
export const LayerIcon = ({ layer }: { layer: Layer }) => <span className="mo-icon" data-hue={hueOf(layer)} aria-hidden="true"><svg viewBox="0 0 20 20"><KindMark kind={layer.kind} /></svg></span>;

/** A line over the whole time in a box 1000 by 100, and how far down it is at `t`, in percent. */
function lineIn(stage: Stage, at: (t: number) => number, top: number, foot: number): { d: string; y: (t: number) => number } {
  const y = (t: number) => foot - Math.max(-0.12, Math.min(1.2, at(t))) * (foot - top);
  const n = Math.min(240, Math.max(60, Math.round(stage.duration * 24)));
  return { d: Array.from({ length: n + 1 }, (_, i) => `${i ? 'L' : 'M'}${((i / n) * 1000).toFixed(1)} ${y((i / n) * stage.duration).toFixed(2)}`).join(''), y };
}

interface Chosen { layer: string; prop: PropName; t: number }

export function Timeline({ comp, time, setTime, selected, keySel, opened, all, onSelect, onOpen, onKey, change, moves }: {
  comp: Composition; time: number; setTime: (t: number) => void; selected: string | null; keySel: Chosen | null;
  /** Layers whose lanes are open; the chosen one's are too while all its settings are shown. */
  opened: ReadonlySet<string>; all: boolean; onSelect: (id: string) => void; onOpen: (id: string) => void; onKey: (k: Chosen | null) => void;
  change: (fn: (c: Composition) => void) => void;
  /** Under the stage's tools: each move is a bar of its own, to choose, drag and stretch, on a quiet track. */
  moves?: { phase: Phase; choose: (layer: string, phase: Phase) => void } | undefined;
}) {
  const track = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const { stage } = comp;
  const pct = (t: number) => `${(t / stage.duration) * 100}%`;
  const timeAt = (clientX: number) => {
    const r = track.current?.getBoundingClientRect();
    return r ? toFrame(stage, ((clientX - r.left) / r.width) * stage.duration) : 0;
  };
  /** Drags with the pointer; `done` gets how far it went, in seconds. */
  const drag = (e: ReactPointerEvent, moving: (dt: number) => void, done: (dt: number) => void) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    const x0 = e.clientX, k = stage.duration / (track.current?.getBoundingClientRect().width || 1);
    const move = (ev: PointerEvent) => moving((ev.clientX - x0) * k);
    const up = (ev: PointerEvent) => { window.removeEventListener('pointermove', move); done((ev.clientX - x0) * k); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up, { once: true });
  };
  const [shift, setShift] = useState<{ id: string; what: string; dt: number } | null>(null);
  const scrub = (e: ReactPointerEvent) => {
    if (e.button !== 0) return;
    setTime(timeAt(e.clientX));
    const move = (ev: PointerEvent) => setTime(timeAt(ev.clientX));
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', () => window.removeEventListener('pointermove', move), { once: true });
  };
  const ticks = useMemo(() => {
    const every = stage.duration <= 8 ? 0.5 : stage.duration <= 20 ? 1 : stage.duration <= 60 ? 5 : 10;
    return Array.from({ length: Math.floor(stage.duration / every + 1e-6) + 1 }, (_, i) => i * every);
  }, [stage.duration]);
  // The layer whose settings are shown comes to the top, its lanes under it.
  useEffect(() => {
    const el = all && selected ? list.current?.querySelector<HTMLElement>('[data-selected]') : null;
    if (el && list.current) list.current.scrollTo({ top: el.offsetTop });
  }, [all, selected]);
  const small = Math.abs(shift?.dt ?? 0) < 0.5 / stage.fps;
  const edgeDrag = (l: Layer, what: 'in' | 'out') => (e: ReactPointerEvent) => drag(e, (dt) => setShift({ id: l.id, what, dt }), (dt) => {
    setShift(null);
    change((c) => { const x = c.layers.find((y) => y.id === l.id); if (!x) return; if (what === 'in') x.in = toFrame(c.stage, Math.max(0, Math.min(x.out, x.in + dt))); else x.out = toFrame(c.stage, Math.min(c.stage.duration, Math.max(x.in, x.out + dt))); });
  });
  const barDrag = (l: Layer) => (e: ReactPointerEvent) => {
    onSelect(l.id);
    drag(e, (dt) => setShift({ id: l.id, what: 'bar', dt }), (dt) => {
      setShift(null);
      if (Math.abs(dt) < 0.5 / stage.fps) return;
      change((c) => { const x = c.layers.find((y) => y.id === l.id); if (!x) return; const len = x.out - x.in; x.in = toFrame(c.stage, Math.max(0, Math.min(c.stage.duration - len, x.in + dt))); x.out = toFrame(c.stage, x.in + len); });
    });
  };
  /** A move's bar: dragged it starts at another time, by its end it takes longer. The choice comes with the press. */
  const moveDrag = (l: Layer, p: Phase, end: boolean) => (e: ReactPointerEvent) => {
    moves?.choose(l.id, p);
    const m = moveOf(l, p)!, [least, most] = limitsOf(stage, l, p);
    const to = (dt: number): [number, number] => (end ? [m.start, Math.max(1 / stage.fps, Math.min(most - m.start, m.len + dt))] : [Math.max(least, Math.min(most - m.len, m.start + dt)), m.len]);
    drag(e, (dt) => setShift({ id: l.id, what: `${end ? 'end' : 'move'}-${p}`, dt }), (dt) => {
      setShift(null);
      if (Math.abs(dt) < 0.5 / stage.fps) return;
      change((c) => { const x = c.layers.find((y) => y.id === l.id); if (x) retime(c.stage, x, p, ...to(dt)); });
    });
  };
  const moveBar = (l: Layer, p: Phase) => {
    const m = moves && moveOf(l, p);
    if (!m) return null;
    const [least, most] = limitsOf(stage, l, p), at = shift?.id === l.id ? shift : null;
    const start = at?.what === `move-${p}` ? Math.max(least, Math.min(most - m.len, m.start + at.dt)) : m.start;
    const len = at?.what === `end-${p}` ? Math.max(1 / stage.fps, Math.min(most - m.start, m.len + at.dt)) : m.len;
    const words = moveWords(p, m);
    return (
      <button key={p} type="button" className="mo-move-bar" aria-pressed={selected === l.id && moves.phase === p} title={`${words}, ${shortTime(start)} to ${shortTime(start + len)} s. Drag it to another time, or its end to make it longer.`}
        aria-label={`${l.name} ${words.toLowerCase()}`} style={{ left: pct(start), width: pct(len) }} onClick={(e) => { if (e.detail === 0) moves.choose(l.id, p); }} onPointerDown={moveDrag(l, p, false)}>
        <span>{words}</span><span className="mo-move-end" onPointerDown={moveDrag(l, p, true)} />
      </button>
    );
  };
  const layerRow = (l: Layer) => {
    const bar = shift?.id === l.id ? shift : null;
    const start = Math.max(0, Math.min(stage.duration, l.in + (bar && (bar.what === 'bar' || bar.what === 'in') ? bar.dt : 0)));
    const end = Math.max(start, Math.min(stage.duration, l.out + (bar && (bar.what === 'bar' || bar.what === 'out') ? bar.dt : 0)));
    const props = (Object.keys(l.props) as PropName[]).filter((p) => isAnimated(l.props[p] as Prop<number | string>));
    const open = (opened.has(l.id) || (all && selected === l.id)) && props.length > 0;
    const line = lineIn(stage, presence(l), 22, 78);
    const mIn = moveOf(l, 'in'), mid = moveOf(l, 'mid'), mOut = moveOf(l, 'out');
    const from = Math.max(l.in, mIn ? mIn.start + mIn.len : 0), to = Math.min(l.out, mOut?.start ?? stage.duration);
    const cut = { clipPath: `inset(0 ${100 - (end / stage.duration) * 100}% 0 ${(start / stage.duration) * 100}% round 10px)` } as CSSProperties;
    return (
      <div key={l.id} className="mo-tl-layer" data-hue={hueOf(l)} data-selected={selected === l.id || undefined}>
        <div className="mo-tl-row">
          <span className="mo-tl-name">
            <button type="button" className="mo-layer-name" aria-pressed={selected === l.id} onClick={() => onSelect(l.id)}>{moves ? <span className="mo-hue" data-hue={hueOf(l)} aria-hidden="true" /> : <LayerIcon layer={l} />}<span>{l.name}</span></button>
            {props.length > 0 && <button type="button" className="mo-caret" aria-label={`${opened.has(l.id) ? 'Hide' : 'Show'} the points of ${l.name}`} aria-expanded={open} onClick={() => onOpen(l.id)}><svg viewBox="0 0 12 12" aria-hidden="true"><path d="M3.5 4.5 6 7.500l2.5-3" /></svg></button>}
          </span>
          <div className="mo-tl-track" onPointerDown={scrub}>
            <div className="mo-bar" style={{ left: pct(start), width: pct(end - start) }} aria-label={`${l.name} shows from ${shortTime(start)} to ${shortTime(end)} seconds`} onPointerDown={barDrag(l)}>
              <span className="mo-bar-end" data-end="in" onPointerDown={edgeDrag(l, 'in')} />
              <span className="mo-bar-end" data-end="out" onPointerDown={edgeDrag(l, 'out')} />
            </div>
            {moves && PHASES.some((p) => moveOf(l, p.id)) ? PHASES.map((p) => moveBar(l, p.id)) : <>
            <svg className="mo-line" viewBox="0 0 1000 100" preserveAspectRatio="none" style={cut} aria-hidden="true"><path className="mo-line-under" d={`${line.d}V100H0z`} /><path d={line.d} /></svg>
            {keyTimes(l).map((t) => <span key={t} className="mo-dot" style={{ left: pct(t), top: `${line.y(t)}%` }} aria-hidden="true" />)}
            <span className="mo-says" style={{ left: `calc(${pct(from)} + 18px)`, right: `calc(${100 - (to / stage.duration) * 100}% + 18px)` }}>
              {mIn && <span>{moveWords('in', mIn)}</span>}{mid && <span>{moveWords('mid', mid)}</span>}{mOut && <span>{moveWords('out', mOut)}</span>}
            </span>
            </>}
          </div>
        </div>
        {open && props.map((p) => {
          const prop = l.props[p] as Key<number | string>[];
          const lane = lineIn(stage, lineOf(prop, p), 20, 82);
          return (
            <div key={p} className="mo-tl-row mo-tl-lane">
              <span className="mo-tl-name"><span className="mo-lane-name">{SETTING_NAMES[p]}<small>{settingText(p, valueAt(prop, time))}</small></span>
                <button type="button" className="mo-x" aria-label={`Stop ${SETTING_NAMES[p]} moving`} title="Stop it moving: it keeps the value it has now" onClick={() => { change((c) => { const x = c.layers.find((y) => y.id === l.id); if (x) toggleAnimated(c.stage, x, p, time); }); onKey(null); }}>×</button>
              </span>
              <div className="mo-tl-track" onPointerDown={scrub}>
                <svg className="mo-line" viewBox="0 0 1000 100" preserveAspectRatio="none" aria-hidden="true"><path className="mo-line-under" d={`${lane.d}V100H0z`} /><path d={lane.d} /></svg>
                {prop.map((k) => {
                  const moving = shift?.id === l.id && shift.what === `${p}@${k.t}` && !small;
                  const chosen = keySel?.layer === l.id && keySel.prop === p && Math.abs(keySel.t - k.t) < 1e-6;
                  return (
                    <button key={k.t} type="button" className="mo-dot mo-key" aria-pressed={chosen} aria-label={`${SETTING_NAMES[p]} at ${shortTime(k.t)} seconds`} title="Drag it to another time"
                      style={{ left: pct(moving ? Math.max(0, Math.min(stage.duration, k.t + shift.dt)) : k.t), top: `${lane.y(k.t)}%`, ...(typeof k.v === 'string' && { background: k.v }) }}
                      onClick={(e) => { if (e.detail === 0) { onKey({ layer: l.id, prop: p, t: k.t }); setTime(k.t); } }}
                      onPointerDown={(e) => drag(e, (dt) => setShift({ id: l.id, what: `${p}@${k.t}`, dt }), (dt) => {
                        setShift(null);
                        if (Math.abs(dt) < 0.5 / stage.fps) { onKey({ layer: l.id, prop: p, t: k.t }); setTime(k.t); return; }
                        const at = toFrame(stage, Math.max(0, Math.min(stage.duration, k.t + dt)));
                        change((c) => { const x = c.layers.find((y) => y.id === l.id); if (x) moveKey(c.stage, x, p, k.t, at); });
                        onKey({ layer: l.id, prop: p, t: at });
                      })} />
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    );
  };
  const rows = [...comp.layers].reverse();
  return (
    <div className="mo-timeline" role="group" aria-label="Timeline">
      <div className="mo-tl-head">
        <span />
        <div className="mo-tl-track mo-ruler" ref={track} onPointerDown={scrub} role="slider" aria-label="Playhead" aria-valuemin={0} aria-valuemax={stage.duration} aria-valuenow={Math.round(time * 100) / 100} aria-valuetext={`${shortTime(time)} seconds`} tabIndex={0}
          onKeyDown={(e) => { if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); e.stopPropagation(); setTime(toFrame(stage, time + (e.key === 'ArrowRight' ? 1 : -1) / stage.fps)); } }}>
          {ticks.map((t) => <span key={t} className="mo-tick" data-half={!Number.isInteger(t) || undefined} style={{ left: pct(t) }}>{Number.isInteger(t) ? `${t}${moves ? ' s' : 's'}` : ''}</span>)}
        </div>
      </div>
      <div className="mo-tl-rows" ref={list}>
        {rows.map(layerRow)}
        {!rows.length && <p className="mo-tl-empty muted">Draw a shape or write some words on the stage to start.</p>}
      </div>
      <div className="mo-playhead" style={{ left: `calc(var(--mo-names) + (100% - var(--mo-names) - var(--mo-end)) * ${time / stage.duration})` }} aria-hidden="true"><span>{(Math.round(time * 10) / 10).toFixed(1).replace(/\.0$/, '')}</span></div>
    </div>
  );
}
