import { useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { gradientStops, gradientWith, MAX_MID, type Gradient } from './design-format';
import { addStop, asKind, between, moveStop, paintStop, removeStop, reversed } from './design-gradient';

const Icon = ({ d }: { d: string }) => <svg viewBox="0 0 20 20" aria-hidden="true"><path d={d} /></svg>;

/**
 * A gradient's colors on a strip: click it to add one, drag one along, Delete takes it away. Under it each color by
 * name, and how the gradient runs: straight at an angle, or round from a middle.
 */
export function GradientEditor({ gradient: g, css, onChange, color, field }: {
  gradient: Gradient;
  /** A color or color style as CSS. */
  css: (c: string) => string;
  onChange: (g: Gradient) => void;
  color: (label: string, value: string, set: (c: string) => void) => ReactNode;
  field: (label: string, value: number, set: (v: number) => void) => ReactNode;
}) {
  const strip = useRef<HTMLDivElement>(null);
  const [picked, setPicked] = useState<number | null>(null);
  const mid = g.mid ?? [];
  const at = (clientX: number) => { const r = strip.current!.getBoundingClientRect(); return (clientX - r.left) / Math.max(1, r.width); };
  const add = (where: number) => {
    const stops = gradientStops(g), next = stops.findIndex((s) => s.at >= where), b = stops[Math.max(1, next)]!, a = stops[Math.max(1, next) - 1]!;
    const added = addStop(g, where, between(css(a.color), css(b.color), (where - a.at) / Math.max(1e-6, b.at - a.at)));
    if (added) { onChange(added.gradient); setPicked(added.index); }
  };
  return (
    <>
      <div className="design-segment" data-pair role="radiogroup" aria-label="Gradient kind">
        <button type="button" role="radio" aria-checked={!g.radial} onClick={() => onChange(asKind(g, false))}>Straight</button>
        <button type="button" role="radio" aria-checked={!!g.radial} onClick={() => { if (!g.radial) onChange(asKind(g, true)); }}>Round</button>
      </div>
      <div className="design-gradient">
        <div ref={strip} className="design-gradient-strip" title={mid.length < MAX_MID ? 'Click to add a color' : undefined}
          style={{ '--run': gradientWith({ ...asKind(g, false), angle: 90 }, css) } as CSSProperties}
          onClick={(e) => { if (e.target === e.currentTarget) add(at(e.clientX)); }}>
          {mid.map((m, i) => (
            <button key={i} type="button" role="slider" className="design-gradient-stop" data-picked={picked === i || undefined}
              aria-label={`Color ${i + 2} place`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(m.at * 100)} title="Drag to move, Delete to take away"
              style={{ left: `${m.at * 100}%`, backgroundColor: css(m.color) }}
              onFocus={() => setPicked(i)}
              onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); setPicked(i); }}
              onPointerMove={(e) => { if (e.currentTarget.hasPointerCapture(e.pointerId)) onChange(moveStop(g, i, at(e.clientX))); }}
              onKeyDown={(e) => {
                const by = e.key === 'ArrowLeft' ? -0.01 : e.key === 'ArrowRight' ? 0.01 : 0;
                if (by) onChange(moveStop(g, i, m.at + by * (e.shiftKey ? 10 : 1)));
                else if (e.key === 'Delete' || e.key === 'Backspace') { onChange(removeStop(g, i)); setPicked(null); }
                else return;
                e.preventDefault();
                e.stopPropagation();
              }} />
          ))}
        </div>
        <button type="button" className="strip-btn" aria-label="Reverse gradient" title="Reverse the colors" onClick={() => onChange(reversed(g))}><Icon d="M4 7h11M12 4l3 3-3 3M16 13H5M8 10l-3 3 3 3" /></button>
      </div>
      {color('From', g.from, (c) => onChange({ ...g, from: c }))}
      {mid.map((m, i) => (
        <div key={i} className="design-row design-gradient-row" data-picked={picked === i || undefined}>
          {color(`Color ${i + 2}`, m.color, (c) => onChange(paintStop(g, i, c)))}
          <button type="button" className="strip-btn" aria-label={`Remove color ${i + 2}`} title="Remove this color" onClick={() => { onChange(removeStop(g, i)); setPicked(null); }}><Icon d="M5 10h10" /></button>
        </div>
      ))}
      {color('To', g.to, (c) => onChange({ ...g, to: c }))}
      <div className="design-grid">
        {g.radial ? (
          <>
            {field('Middle X %', Math.round((g.cx ?? 0.5) * 100), (v) => onChange({ ...g, cx: Math.max(-1, Math.min(2, v / 100)) }))}
            {field('Middle Y %', Math.round((g.cy ?? 0.5) * 100), (v) => onChange({ ...g, cy: Math.max(-1, Math.min(2, v / 100)) }))}
          </>
        ) : field('Angle', g.angle, (v) => onChange({ ...g, angle: Math.max(-360, Math.min(360, v)) }))}
      </div>
    </>
  );
}
