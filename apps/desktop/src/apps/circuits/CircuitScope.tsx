/** What the wires did over the last moments, a lane for each, drawn as it happens. */
import { useEffect, useRef, type PointerEvent } from 'react';
import { inWords } from './circuit-format';
import { WINDOW, measure, speedWords, type Runner } from './circuit-run';

export interface Trace { net: number; name: string; /** As it is shown. */ words: string; color: string }
/** A round time that fits the window about five times, and how it is said. */
export function gridStep(seconds: number): { step: number; words: string } {
  const ten = 10 ** Math.floor(Math.log10(seconds / 4) + 1e-9), k = seconds / 4 / ten, step = Number(((k >= 5 ? 5 : k >= 2 ? 2 : 1) * ten).toPrecision(1));
  return { step, words: step === 1 ? 'A line each second' : `A line each ${inWords(step, 's')}` };
}

/** Draws the traces on a canvas as they happen; `plain` is the line alone, for a small one. */
function useGraph(runner: Runner, traces: readonly Trace[], plain = false) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const now = useRef(traces);
  now.current = traces;
  const pointer = useRef<number | null>(null);
  useEffect(() => {
    const el = canvas.current, g = el?.getContext('2d');
    if (!el || !g) return undefined;
    let raf = 0;
    const draw = () => {
      raf = requestAnimationFrame(draw);
      const [w, h] = [el.clientWidth, el.clientHeight], d = devicePixelRatio || 1;
      if (w < 10 || h < 10) return;
      if (el.width !== Math.round(w * d) || el.height !== Math.round(h * d)) { el.width = Math.round(w * d); el.height = Math.round(h * d); }
      const css = getComputedStyle(el), muted = css.color, line = css.borderTopColor, font = css.fontFamily;
      g.setTransform(d, 0, 0, d, 0, 0);
      g.clearRect(0, 0, w, h);
      g.font = `11px ${font}`;
      g.textBaseline = 'middle';
      const seconds = WINDOW * runner.speed, left = plain ? 0 : 56, right = plain ? w : w - 12, across = right - left;
      const x = (t: number) => right - ((runner.at - t) / seconds) * across;
      g.strokeStyle = line;
      g.lineWidth = 1;
      const { step } = gridStep(seconds);
      g.beginPath();
      if (!plain) for (let t = Math.ceil(Math.max(0, runner.at - seconds) / step) * step; t <= runner.at; t += step) { const at = Math.round(x(t)) + 0.5; g.moveTo(at, 2); g.lineTo(at, h - 2); }
      g.stroke();
      const lanes = now.current, tall = h / Math.max(1, lanes.length);
      lanes.forEach((trace, i) => {
        const { t, v } = runner.past({ net: trace.net }, seconds);
        if (!v.length) return;
        const m = measure(t, v), steady = m.most - m.least < Math.max(0.005, Math.abs(m.mean) * 0.01);
        const [lo, hi] = steady ? [Math.min(0, m.mean * 1.3), Math.max(0, m.mean * 1.3) || 1] : [m.least, m.most];
        const top = i * tall + 13, foot = (i + 1) * tall - 13, y = (n: number) => foot - ((n - lo) / (hi - lo)) * (foot - top);
        g.setLineDash([3, 3]);
        g.strokeStyle = line;
        g.fillStyle = muted;
        g.textAlign = 'right';
        if (!plain) for (const n of steady ? [m.mean] : [m.least, m.most]) { const at = Math.round(y(n)) + 0.5; g.beginPath(); g.moveTo(left, at); g.lineTo(right, at); g.stroke(); g.fillText(inWords(Math.abs(n) < Math.max(5e-4, 0.02 * Math.max(Math.abs(m.least), Math.abs(m.most))) ? 0 : n, 'V', 2), left - 8, at); }
        g.setLineDash([]);
        g.strokeStyle = trace.color;
        g.lineWidth = plain ? 2 : 1.8;
        g.lineJoin = 'round';
        g.beginPath();
        v.forEach((n, k) => { if (k) g.lineTo(x(t[k]!), y(n)); else g.moveTo(x(t[k]!), y(n)); });
        g.stroke();
        g.lineWidth = 1;
        if (pointer.current !== null && pointer.current > left) {
          const at = runner.at - ((right - pointer.current) / across) * seconds, k = t.findIndex((n) => n >= at);
          if (k >= 0) {
            const py = y(v[k]!);
            g.fillStyle = trace.color;
            g.beginPath(); g.arc(pointer.current, py, 3.5, 0, 7); g.fill();
            const near = pointer.current > w - 80;
            g.textAlign = near ? 'right' : 'left';
            g.fillText(inWords(Math.abs(v[k]!) < 5e-4 ? 0 : v[k]!, 'V', 3), pointer.current + (near ? -8 : 8), py < top + 14 ? py + 12 : py - 11);
          }
        }
      });
      if (pointer.current !== null && pointer.current > left) { g.strokeStyle = muted; g.beginPath(); g.moveTo(Math.round(pointer.current) + 0.5, 2); g.lineTo(Math.round(pointer.current) + 0.5, h - 2); g.stroke(); }
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [runner, plain]);
  return { ref: canvas, onPointerMove: (e: PointerEvent<HTMLCanvasElement>) => { pointer.current = e.clientX - e.currentTarget.getBoundingClientRect().left; }, onPointerLeave: () => { pointer.current = null; } };
}

/** One wire's voltage over the last moments, small, for the card beside the circuit. */
export function CircuitWave({ runner, trace }: { runner: Runner; trace: Trace }) {
  const graph = useGraph(runner, [trace], true);
  return <canvas className="circ-wave" {...graph} role="img" aria-label={`${trace.words} over time`} />;
}

export function CircuitScope({ runner, traces, onRemove }: { runner: Runner; traces: readonly Trace[]; onRemove: (name: string) => void }) {
  const graph = useGraph(runner, traces);
  return (
    <section className="circ-scope" aria-label="Graph">
      <header>
        {traces.map((t) => <span key={t.name} className="circ-trace" style={{ ['--net' as string]: t.color }}>{t.words}<button type="button" aria-label={`Take ${t.words} off the graph`} title="Take off the graph" onClick={() => onRemove(t.name)}>×</button></span>)}
        {!traces.length && <span className="muted">Press a wire to see its voltage here</span>}
        <span className="circ-scale">{gridStep(WINDOW * runner.speed).words}{runner.speed !== 1 && ` · ${speedWords(runner.speed)}`}</span>
      </header>
      <canvas {...graph} role="img" aria-label={traces.length ? `The voltage of ${traces.map((t) => t.words).join('; ')} over time` : 'Nothing on the graph'} />
    </section>
  );
}
