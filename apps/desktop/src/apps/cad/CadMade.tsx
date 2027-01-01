/**
 * How it's made: with no side bar, the one panel beside a part (docs/design/apps-and-the-desk.md). Each step in plain
 * words with its size, the chosen one's settings under it, then whether it is ready to print. In a small window the same
 * stands in a strip under the view.
 */
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { printChecks, type Part, type PartMesh, type Shape } from './cad-format';
import { printerNow } from './CadPrint';
import { mainSizes, readySays, sliderEnd, sliderStep } from './cad-steps';
import { Button, Menu, Slider } from '../../ui';

/** PLA, the plastic most printers use, in grams a cubic centimeter. */
const PLA = 1.24;
type Ready = ReturnType<typeof readySays>;
/** Past this many triangles the checks take long enough to be felt, so they wait for Print it. */
const QUICK = 60_000;
export const checksItself = (part: Part, mesh: PartMesh | null): boolean => !part.components?.length && (mesh?.triangles.length ?? 0) / 3 <= QUICK;

/** Whether the part is ready to print, worked out once it has been left alone for a moment. An assembly's components are checked by Print it, as each is built by itself for it. */
export function useReady(mesh: PartMesh | null, on: boolean, again: unknown): Ready | null {
  const [ready, setReady] = useState<{ of: PartMesh; says: Ready } | null>(null);
  useEffect(() => {
    if (!on || !mesh?.triangles.length) return undefined;
    const wait = window.setTimeout(() => setReady({ of: mesh, says: readySays(printChecks(mesh, printerNow().bed), (mesh.volume / 1000) * PLA, mesh.problems?.length) }), 350);
    return () => window.clearTimeout(wait);
  }, [mesh, on, again]);
  // What was said of the part before stays while the new one is looked at, so nothing blinks as a size is pulled.
  return on && mesh?.triangles.length ? ready?.says ?? null : null;
}

const TICK = <svg viewBox="0 0 20 20" aria-hidden="true"><path d="m4.500 10.500 3.700 3.700 7.300-8.400" /></svg>;
const Mark = ({ ok }: { ok: boolean }) => (ok ? <span className="cad-ready-tick" aria-hidden="true">{TICK}</span> : <span className="cad-check-mark" aria-hidden="true">!</span>);

export function CadMade({ part, itself, ready, onPrint, onAsk, children }: {
  part: Part;
  /** Whether it is checked as it changes; an assembly or a very fine part is when Print it is pressed. */
  itself: boolean;
  ready: Ready | null;
  onPrint: () => void;
  onAsk?: (() => void) | undefined;
  /** The steps, with the chosen one's settings among them, and the named sizes. */
  children: ReactNode;
}) {
  const empty = !part.shapes.length && !part.components?.length;
  return (
    <div className="cad-made">
      {empty && <div className="cad-made-empty"><p className="muted">Nothing yet. Add a shape at the foot of the view{onAsk ? ', or say what to make' : ''}.</p>{onAsk && <Button onClick={onAsk}>With Mobius…</Button>}</div>}
      {children}
      {part.shapes.length > 0 && <section className="cad-ready" aria-label="Printing">
        {part.components?.length
          ? <p className="muted">Each component prints by itself. Print it looks at every one first.</p>
          : ready
            ? <><strong data-ok={ready.ok || undefined}><Mark ok={ready.ok} />{ready.title}</strong><p className="muted">{ready.detail}</p></>
            : <p className="muted">{itself ? 'Looking at how it prints…' : 'Print it looks for what would go wrong first.'}</p>}
        <Button kind="primary" onClick={onPrint}>Print it</Button>
      </section>}
    </div>
  );
}

/** A size's slider. Its end stays where it is while the size is pulled, and goes further once the size is past it. */
export function SizeSlider({ label, value, min, max = 1000, hideLabel = true, onChange, onMoving }: { label: string; value: number; min: number; max?: number; hideLabel?: boolean; onChange: (v: number) => void; /** From the first move until it is let go: one step to undo. */ onMoving: (on: boolean) => void }) {
  const [end, setEnd] = useState(() => sliderEnd(value, max));
  useEffect(() => { if (Math.abs(value) > end) setEnd(sliderEnd(value, max)); }, [value, end, max]);
  const step = sliderStep(end), from = min < 0 ? -end : min > 1 ? min : 0;
  return (
    <span className="cad-slide" onPointerUp={() => onMoving(false)} onPointerCancel={() => onMoving(false)} onKeyUp={() => onMoving(false)} onBlur={() => onMoving(false)}>
      <Slider label={hideLabel ? `${label}, slide` : label} hideLabel={hideLabel} hideValue={hideLabel} value={value} min={from} max={Math.max(end, Math.abs(value))} step={step} reset={value} format={(v) => `${Math.round(v * 100) / 100} mm`}
        onChange={(v) => { onChange(Math.max(min, v)); onMoving(true); }} />
    </span>
  );
}

/** The panel as a strip under the view of a small window: the chosen step, its sizes, and whether it is ready to print. */
export function CadStrip({ part, chosen, ready, onChoose, onEdit, onMoving, onAll, onPrint }: {
  part: Part;
  chosen: Shape | null;
  ready: Ready | null;
  onChoose: (id: string | null) => void;
  onEdit: (fn: (s: Shape) => void) => void;
  onMoving: (on: boolean) => void;
  /** The whole panel, over the view. */
  onAll: () => void;
  onPrint: () => void;
}) {
  const n = part.shapes.length, at = chosen ? part.shapes.findIndex((s) => s.id === chosen.id) + 1 : 0;
  const sizes = useMemo(() => (chosen ? mainSizes(chosen) : []), [chosen]);
  const says = ready?.title ?? 'Print it';
  return (
    <div className="cad-strip">
      <div className="cad-strip-head">
        <Menu label="Steps" side="top" entries={part.shapes.map((s) => ({ label: s.name, checked: s.id === chosen?.id, run: () => onChoose(s.id === chosen?.id ? null : s.id) }))}
          trigger={<button type="button" className="cad-strip-step" disabled={!n} title="Choose a step">{chosen?.name ?? 'How it’s made'}<svg viewBox="0 0 12 12" aria-hidden="true"><path d="m3 7.500 3-3 3 3" /></svg></button>} />
        <span className="muted">{chosen ? `${at} of ${n} steps` : n ? `${n} ${n === 1 ? 'step' : 'steps'}` : 'Nothing yet'}</span>
        {says && <button type="button" className="cad-strip-ready" title={ready?.detail || 'Look at how it prints'} onClick={onPrint}>{ready && <Mark ok={ready.ok} />}{says}</button>}
        <Button kind="quiet" onClick={onAll}>All settings</Button>
      </div>
      {chosen && sizes.length > 0 && <div className="cad-strip-sizes" key={chosen.id}>
        {sizes.map((d) => <SizeSlider key={d.label} hideLabel={false} label={d.label} value={d.value} min={0.01} onChange={(v) => onEdit((x) => d.set(x, v))} onMoving={onMoving} />)}
      </div>}
    </div>
  );
}
