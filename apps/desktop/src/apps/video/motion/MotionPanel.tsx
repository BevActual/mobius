import { useState, type ReactNode } from 'react';
import { EASES, NUM_PROPS, isAnimated, kindName, setEase, setValue, toFrame, toggleKey, valueAt, type Composition, type Ease, type Layer, type LayerKind, type NumProp, type PropName, type Prop } from './motion-format';
import { bounceOf, curveOf, easePath, GOINGS, LEAST_BOUNCE, limitsOf, MOVES, moveOf, PHASES, retime, setBounce, setMove, type Going, type MoveKind, type Phase } from './motion-moves';
import { KindMark, LayerIcon, SETTING_NAMES, shortTime } from './MotionTimeline';
import { Button, Segmented, Slider, Switch, TextRow, ValueRow } from '../../../ui';

/**
 * Motion's panel for the chosen layer: how it comes in, moves and goes out, as pictures to choose from. Its look and
 * every setting with its points are a page further in.
 */

export type Page = 'moves' | 'look' | 'all';
type Edit = (fn: (l: Layer, c: Composition) => void, live?: boolean) => void;

/** A move drawn: the layer's own mark, with where it was fainter behind it. */
function MovePicture({ kind, phase, layer, going }: { kind: MoveKind; phase: Phase; layer: LayerKind; going: Going }) {
  const mark = (t: string, faint?: number) => <g key={`${t}${faint}`} transform={t} opacity={faint}><g transform="translate(-10 -10)"><KindMark kind={layer} /></g></g>;
  const s = phase === 'out' ? -1 : 1;
  const d = { up: [0, 1], down: [0, -1], left: [1, 0], right: [-1, 0] }[going] as [number, number];
  const behind: ReactNode = (() => {
    switch (kind) {
      case 'fade': return [mark(`translate(${-14 * s} 0)`, 0.18), mark(`translate(${-7 * s} 0)`, 0.4)];
      case 'slide': return [mark(`translate(${d[0] * 11 * s} ${d[1] * 11 * s})`, 0.18), mark(`translate(${d[0] * 5.5 * s} ${d[1] * 5.5 * s})`, 0.4)];
      case 'pop': return [mark('scale(1.9)', 0.16), mark('scale(1.4)', 0.3)];
      case 'spin': return [mark('rotate(-70)', 0.18), mark('rotate(-35)', 0.38)];
      case 'grow': return phase === 'mid' ? mark('scale(1.6)', 0.25) : <path className="mo-arrows" d={phase === 'out' ? 'M-20 -3-17 0-20 3M20 -3 17 0 20 3' : 'M-17 -3-20 0-17 3M17 -3 20 0 17 3'} />;
      case 'drift': return <path className="mo-arrows" d={{ up: 'M14 6V-6M11 -3 14 -6 17 -3', down: 'M14 -6V6M11 3 14 6 17 3', left: 'M6 12H-6M-3 9-6 12-3 15', right: 'M-6 12H6M3 9 6 12 3 15' }[going]} />;
      case 'beat': return [mark('scale(1.45)', 0.22), mark('scale(0.75)', 0.4)];
      case 'sway': return [mark('rotate(-18)', 0.25), mark('rotate(18)', 0.25)];
      case 'turn': return <path className="mo-arrows" d="M-10 -9A13.5 13.5 0 0 1 12 -6M12 -11V-6H7" />;
      default: return null;
    }
  })();
  return <svg viewBox="-26 -20 52 40" aria-hidden="true" data-kind={kind} data-phase={phase} data-going={going}>{behind}<g className="mo-pic-now">{mark('')}</g></svg>;
}

const ARROW: Record<Going, string> = { up: 'M10 15V5M6 9l4-4 4 4', down: 'M10 5v10M6 11l4 4 4-4', left: 'M15 10H5M9 6l-4 4 4 4', right: 'M5 10h10M11 6l4 4-4 4' };
const seconds = (v: number) => `${shortTime(v)} s`;

/** The move as a line: how far along it is, over the time it takes. */
function MoveCurve({ layer, phase }: { layer: Layer; phase: Phase }) {
  const at = curveOf(layer, phase);
  if (!at) return null;
  const x = (u: number) => Math.round((14 + u * 208) * 10) / 10, y = (u: number) => Math.round((96 - Math.max(-0.2, Math.min(1.4, at(u))) * 62) * 10) / 10;
  return (
    <svg className="mo-curve" viewBox="0 0 236 114" role="img" aria-label="How the move goes over its time">
      <path d={Array.from({ length: 61 }, (_, i) => `${i ? 'L' : 'M'}${x(i / 60)} ${y(i / 60)}`).join('')} />
      <circle cx={x(0)} cy={y(0)} r="5.5" /><circle cx={x(1)} cy={y(1)} r="5.5" />
    </svg>
  );
}
const bounceWords = (v: number) => (v < 0.08 ? 'Gentle' : v < 0.22 ? 'Lively' : v < 0.4 ? 'Big' : 'Wild');

function Moves({ comp, sel, phase, onPhase, edit, onPlay, card }: { /** In the card beside the stage: the move's line, and its kinds as words. */ card: boolean; comp: Composition; sel: Layer; phase: Phase; onPhase: (p: Phase) => void; edit: Edit; onPlay: (from: number, to: number) => void }) {
  const { stage } = comp, frame = 1 / stage.fps;
  const m = moveOf(sel, phase), now = m?.kind ?? 'none';
  const [least, most] = limitsOf(stage, sel, phase);
  const choose = (kind: MoveKind, going?: Going) => {
    edit((l, c) => setMove(c.stage, l, phase, kind, going ?? m?.going ?? 'up'));
    if (kind === 'none') return;
    const next = structuredClone(sel);
    setMove(stage, next, phase, kind, going ?? 'up');
    const made = moveOf(next, phase);
    if (made) onPlay(made.start, made.start + made.len);
  };
  const bounce = bounceOf(sel, phase);
  const starts = m && <Slider key="starts" label="Starts at" value={m.start} min={least} max={Math.max(least + frame, toFrame(stage, most - m.len))} step={frame} origin={least} format={seconds}
            onChange={(v) => edit((l, c) => retime(c.stage, l, phase, v, m.len), true)} onCommit={(v) => edit((l, c) => retime(c.stage, l, phase, v, m.len))} />;
  const takes = m && <Slider key="takes" label="Takes" value={m.len} min={frame} max={Math.max(2 * frame, Math.min(phase === 'mid' ? stage.duration : 3, most - m.start))} step={frame} origin={frame} format={seconds}
            onChange={(v) => edit((l, c) => retime(c.stage, l, phase, m.start, v), true)} onCommit={(v) => edit((l, c) => retime(c.stage, l, phase, m.start, v))} />;
  const kinds = (
      <div className={card ? 'mo-kinds' : 'mo-moves'} role="group" aria-label={PHASES.find((p) => p.id === phase)!.name}>
        {MOVES[phase].map((x) => (
          <button key={x.kind} type="button" className="mo-move" aria-pressed={now === x.kind} onClick={() => choose(x.kind)}>
            {!card && <span className="mo-move-pic"><MovePicture kind={x.kind} phase={phase} layer={sel.kind} going={(now === x.kind && m?.going) || 'up'} /></span>}{x.name}
          </button>
        ))}
      </div>
  );
  const goes = (now === 'slide' || now === 'drift') && (
        <div className="mo-going" role="group" aria-label="Going"><span>Going</span>
          {GOINGS.map((g) => <button key={g} type="button" aria-label={`Going ${g}`} title={g[0]!.toUpperCase() + g.slice(1)} aria-pressed={m?.going === g} onClick={() => choose(now, g)}><svg viewBox="0 0 20 20" aria-hidden="true"><path d={ARROW[g]} /></svg></button>)}
        </div>
      );
  const when = m ? (
        <div className="mo-when">
          {card && bounce !== null && <Slider label="Bounce" value={bounce} min={LEAST_BOUNCE} max={0.6} step={0.01} origin={LEAST_BOUNCE} format={bounceWords}
            onChange={(v) => edit((l) => setBounce(l, phase, v), true)} onCommit={(v) => { edit((l) => setBounce(l, phase, v)); onPlay(m.start, m.start + m.len); }} />}
          {card ? [takes, starts] : [starts, takes]}
        </div>
      ) : phase !== 'mid' && (
        <div className="mo-when">
          <Slider label={phase === 'in' ? 'Appears at' : 'Leaves at'} value={phase === 'in' ? sel.in : sel.out} min={phase === 'in' ? 0 : sel.in} max={phase === 'in' ? sel.out : stage.duration} step={frame} origin={phase === 'in' ? 0 : stage.duration} format={seconds}
            onChange={(v) => edit((l) => { if (phase === 'in') l.in = v; else l.out = v; }, true)} onCommit={(v) => edit((l, c) => { if (phase === 'in') l.in = toFrame(c.stage, v); else l.out = toFrame(c.stage, v); })} />
        </div>
      );
  return (
    <>
      <Segmented<Phase> label="When" wide value={phase} onChange={onPhase} choices={PHASES.map((p) => ({ value: p.id, label: p.name }))} />
      {card && <MoveCurve layer={sel} phase={phase} />}
      {card ? <>{when}{kinds}{goes}</> : <>{kinds}{goes}{when}</>}
    </>
  );
}

const ColorRow = ({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) => (
  <label className="mo-color"><span>{label}</span><span className="mo-swatch" style={{ background: value }}><input type="color" aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} /></span></label>
);

/** Its words, letters and color, its name and when it shows. */
function Look({ comp, sel, time, edit }: { comp: Composition; sel: Layer; time: number; edit: Edit }) {
  const { stage } = comp;
  return (
    <>
      {sel.kind === 'text' && <>
        <label className="mo-words"><span>Words</span><textarea rows={3} value={sel.text ?? ''} maxLength={2000} onChange={(e) => { const v = e.target.value; edit((l) => { l.text = v; }); }} /></label>
        <Segmented label="Font" wide value={sel.font ?? 'sans'} onChange={(f) => edit((l) => { if (f === 'sans') delete l.font; else l.font = f; })} choices={[{ value: 'sans', label: 'Sans' }, { value: 'serif', label: 'Serif' }, { value: 'mono', label: 'Mono' }]} />
      </>}
      <div className="mo-rows">
        {sel.kind === 'text' && <>
          <ValueRow label="Size" value={sel.size ?? 96} min={4} max={1000} onChange={(v, live) => edit((l) => { l.size = Math.round(v); }, live)} />
          <Switch label="Bold" checked={!!sel.bold} onChange={(b) => edit((l) => { if (b) l.bold = true; else delete l.bold; })} />
        </>}
        {sel.kind === 'rect' && <ValueRow label="Round corners" value={sel.radius ?? 0} min={0} max={10000} onChange={(v, live) => edit((l) => { if (v > 0) l.radius = Math.round(v); else delete l.radius; }, live)} />}
        {sel.kind !== 'picture' && <ColorRow label="Color" value={String(valueAt(sel.props.fill, time))} onChange={(v) => edit((l, c) => setValue(c.stage, l, 'fill', time, v))} />}
      </div>
      <div className="mo-rows">
        <TextRow label="Name" value={sel.name} maxLength={80} onChange={(name) => edit((l) => { l.name = name.slice(0, 80) || kindName(l.kind); })} />
        <ValueRow label="Shows from" value={sel.in} step={0.1} min={0} max={sel.out} unit="s" onChange={(v, live) => edit((l, c) => { l.in = toFrame(c.stage, v); }, live)} />
        <ValueRow label="Until" value={sel.out} step={0.1} min={sel.in} max={stage.duration} unit="s" onChange={(v, live) => edit((l, c) => { l.out = toFrame(c.stage, v); }, live)} />
      </div>
    </>
  );
}

const EASE_NAMES: Record<Ease, string> = { linear: 'Even', in: 'Speeds', out: 'Settles', inout: 'Both', hold: 'Holds' };
const EASE_SAYS: Record<Ease, string> = { linear: 'The same speed all the way', in: 'Starts slowly and speeds up', out: 'Starts fast and settles', inout: 'Starts and ends slowly', hold: 'Stays, then jumps' };
const RANGE: Record<NumProp, [min: number, max: number, step: number]> = { x: [-20000, 20000, 1], y: [-20000, 20000, 1], w: [1, 20000, 1], h: [1, 20000, 1], scale: [0, 5000, 5], rotation: [-36000, 36000, 1], opacity: [0, 100, 5] };
const UNIT: Partial<Record<NumProp, string>> = { scale: '%', opacity: '%', rotation: '°' };

/** Every setting with its diamond, and the point chosen in the timeline. */
function All({ comp, sel, time, keySel, edit, onKey }: { comp: Composition; sel: Layer; time: number; keySel: { layer: string; prop: PropName; t: number } | null; edit: Edit; onKey: (k: { layer: string; prop: PropName; t: number } | null) => void }) {
  const { stage } = comp;
  const props: PropName[] = [...NUM_PROPS.filter((p) => !(sel.kind === 'text' && (p === 'w' || p === 'h'))), ...(sel.kind === 'picture' ? [] : ['fill' as const])];
  const key = keySel?.layer === sel.id ? keySel : null;
  const keys = key && isAnimated(sel.props[key.prop] as Prop<number | string>) ? (sel.props[key.prop] as { t: number; ease?: Ease }[]) : [];
  const at = key ? keys.findIndex((k) => Math.abs(k.t - key.t) < 1e-6) : -1;
  // An ease belongs to the way to the next point; the way to this one is the point before's. The first has only the way on.
  const way = keys[Math.max(0, at - 1)];
  return (
    <>
      <div className="mo-rows" role="group" aria-label="Settings">
        {props.map((p) => {
          const prop = sel.props[p] as Prop<number | string>, moves = isAnimated(prop), name = SETTING_NAMES[p];
          const here = moves ? prop.find((k) => Math.abs(k.t - time) < 0.5 / stage.fps) : undefined;
          const share = p === 'scale' || p === 'opacity' ? 100 : 1;
          return (
            <div key={p} className="mo-setting">
              <button type="button" className="mo-diamond" data-moves={moves || undefined} data-here={!!here || undefined} aria-pressed={!!here} aria-label={here ? `Remove the ${name} point here` : moves ? `Add a ${name} point here` : `Move ${name}`}
                title={here ? 'Remove the point here' : moves ? 'Add a point here' : 'Make it move: each change then sets a point at the time shown'} onClick={() => { edit((l, c) => toggleKey(c.stage, l, p, time)); if (here) onKey(null); }}><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 2.5 13.5 8 8 13.5 2.5 8z" /></svg></button>
              {p === 'fill' ? <ColorRow label={name} value={String(valueAt(prop, time))} onChange={(v) => edit((l, c) => setValue(c.stage, l, 'fill', time, v))} />
                : <ValueRow label={name} value={share === 100 ? Math.round(Number(valueAt(prop, time)) * 100) : Math.round(Number(valueAt(prop, time)) * 10) / 10} min={RANGE[p][0]} max={RANGE[p][1]} step={RANGE[p][2]} unit={UNIT[p]} onChange={(v, live) => edit((l, c) => setValue(c.stage, l, p, time, v / share), live)} />}
            </div>
          );
        })}
      </div>
      {key && at >= 0 && way && (
        <section className="mo-point" role="group" aria-label="This point">
          <h3>This point</h3>
          <p className="mo-faint">{SETTING_NAMES[key.prop]}, at {shortTime(key.t)} {key.t === 1 ? 'second' : 'seconds'}</p>
          {keys.length > 1 && (
            <div className="mo-eases" role="radiogroup" aria-label={at > 0 ? 'How it gets here' : 'How it leaves'}>
              {EASES.map((e) => <button key={e} type="button" role="radio" aria-checked={(way.ease ?? 'linear') === e} title={EASE_SAYS[e]} onClick={() => edit((l, c) => setEase(c.stage, l, key.prop, way.t, e))}><span><svg viewBox="-3 -3 26 26" aria-hidden="true"><path d={easePath(e === 'linear' ? undefined : e, 20)} /></svg></span>{EASE_NAMES[e]}</button>)}
            </div>
          )}
          <Button kind="quiet" onClick={() => { edit((l, c) => toggleKey(c.stage, l, key.prop, key.t)); onKey(null); }}>Remove this point</Button>
        </section>
      )}
    </>
  );
}

export function MotionPanel({ card = false, comp, sel, time, keySel, page, phase, onPage, onPhase, change, onKey, onPlay, onSettings, onSlide, onMobius }: {
  /** Beside the stage, named in the card's head (docs/design/apps-and-the-desk.md). */
  card?: boolean;
  comp: Composition; sel: Layer | null; time: number; keySel: { layer: string; prop: PropName; t: number } | null; page: Page; phase: Phase; onPage: (p: Page) => void; onPhase: (p: Phase) => void;
  change: (fn: (c: Composition) => void, live?: boolean) => void; onKey: (k: { layer: string; prop: PropName; t: number } | null) => void; onPlay: (from: number, to: number) => void; onSettings: () => void; onSlide: () => void; onMobius?: () => void;
}) {
  const { stage } = comp;
  if (!sel) {
    return (
      <div className="mo-panel" aria-label="This animation">
        <h2>This animation</h2>
        <dl className="mo-facts">
          <div><dt>Size</dt><dd>{stage.w} × {stage.h}</dd></div>
          <div><dt>Length</dt><dd>{shortTime(stage.duration)} s</dd></div>
          <div><dt>Frames a second</dt><dd>{stage.fps}</dd></div>
          <div><dt>Layers</dt><dd>{comp.layers.length}</dd></div>
        </dl>
        <div className="mo-do"><Button onClick={onSettings}>Settings…</Button><Button onClick={onSlide}>Start from a slide…</Button>{onMobius && <Button onClick={onMobius}>Animate with Mobius…</Button>}</div>
      </div>
    );
  }
  const edit: Edit = (fn, live) => change((c) => { const l = c.layers.find((x) => x.id === sel.id); if (l) fn(l, c); }, live);
  const words = sel.kind === 'text' ? (sel.text ?? '').split('\n')[0]! : kindName(sel.kind);
  return (
    <div className="mo-panel" data-card={card || undefined} aria-label={`About the ${kindName(sel.kind).toLowerCase()}`}>
      {page === 'moves'
        ? <header className="mo-panel-head" data-own-name><LayerIcon layer={sel} /><div><h2>{sel.name}</h2><p className="mo-faint">{words}</p></div></header>
        : <header className="mo-panel-head"><button type="button" className="mo-back" aria-label="Back" title="Back" onClick={() => { onPage('moves'); onKey(null); }}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M12.5 4.5 7 10l5.5 5.5" /></svg></button><h2>{page === 'look' ? 'Look' : 'All settings'}</h2></header>}
      {page === 'moves' ? <>
        <Moves key={sel.id} card={card} comp={comp} sel={sel} phase={phase} onPhase={onPhase} edit={edit} onPlay={onPlay} />
        <div className="mo-do mo-do-two"><Button onClick={() => onPage('look')}>Look</Button><Button onClick={() => onPage('all')}>All settings</Button></div>
      </> : page === 'look' ? <Look comp={comp} sel={sel} time={time} edit={edit} />
        : <All comp={comp} sel={sel} time={time} keySel={keySel} edit={edit} onKey={onKey} />}
    </div>
  );
}

/** The panel's page and which part of the move it is on, kept while other layers are chosen. */
export function usePanelPage(): { page: Page; setPage: (p: Page) => void; phase: Phase; setPhase: (p: Phase) => void } {
  const [page, setPage] = useState<Page>('moves');
  const [phase, setPhase] = useState<Phase>('in');
  return { page, setPage, phase, setPhase };
}
