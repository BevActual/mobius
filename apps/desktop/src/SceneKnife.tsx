/** The knife over the view (scene-cut.ts cuts): press and draw a line across the shape, or click from point to point. */
import { useEffect, useRef, useState, type PointerEvent } from 'react';

type Spot = { x: number; y: number };
export function KnifeLayer({ snap, onCut, onLeave }: { /** Onto a corner close by, or the middle of an edge. */ snap: (at: Spot) => Spot & { on?: boolean }; onCut: (a: Spot, b: Spot, through: boolean) => void; onLeave: () => void }) {
  const [from, setFrom] = useState<Spot | null>(null), [to, setTo] = useState<Spot & { on?: boolean }>({ x: -99, y: -99 });
  const down = useRef<Spot | null>(null), leave = useRef(onLeave);
  leave.current = onLeave;
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape' || e.key === 'Enter' || e.key.toLowerCase() === 'k') { e.preventDefault(); e.stopPropagation(); leave.current(); } };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, []);
  const at = (e: PointerEvent) => { const r = e.currentTarget.getBoundingClientRect(); return snap({ x: e.clientX - r.left, y: e.clientY - r.top }); };
  const far = (a: Spot, b: Spot) => Math.hypot(a.x - b.x, a.y - b.y) > 4;
  return (
    <svg className="scene-lines scene-knife" role="application" aria-label="Knife"
      onPointerDown={(e) => {
        if (e.button) { onLeave(); return; }
        e.currentTarget.setPointerCapture(e.pointerId);
        const p = at(e);
        if (from && far(from, p)) { onCut(from, p, e.shiftKey); setFrom(p); down.current = null; return; }
        down.current = p; setFrom(p);
      }}
      onPointerMove={(e) => setTo(at(e))}
      onPointerUp={(e) => { const a = down.current, p = at(e); down.current = null; if (a && far(a, p)) { onCut(a, p, e.shiftKey); setFrom(null); } }}
      onContextMenu={(e) => e.preventDefault()}>
      <rect width="100%" height="100%" />
      {from && <line x1={from.x} y1={from.y} x2={to.x} y2={to.y} />}
      <circle cx={to.x} cy={to.y} r={to.on ? 5 : 3} data-on={to.on || undefined} />
    </svg>
  );
}
