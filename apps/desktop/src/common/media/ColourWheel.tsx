import { useRef } from 'react';
import './colour-wheel.css';

/** Towards the color `h` (0 to 359, red at the top) by `s` (1 to 100). */
export interface WheelTint { h: number; s: number }

/**
 * One range's color wheel, as Lightroom's and DaVinci Resolve's are: the puck's angle is the hue and its distance from
 * the middle the strength. Drag it, or use the arrow keys (left and right turn the hue, up and down change the
 * strength); a double-click takes the color away. `tag` names one drag, so that it undoes as one.
 */
export function ColourWheel({ zone, name, tint, onChange }: { zone: string; name: string; tint: WheelTint | undefined; onChange: (next: WheelTint | undefined, tag: string) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const h = tint?.h ?? 0, s = tint?.s ?? 0;
  const put = (next: WheelTint, tag: string) => onChange(next.s > 0 ? { h: Math.round(((next.h % 360) + 360) % 360), s: Math.round(Math.min(100, Math.max(0, next.s))) } : undefined, tag);
  const at = (e: { clientX: number; clientY: number }): WheelTint => {
    const b = box.current!.getBoundingClientRect();
    const dx = e.clientX - (b.left + b.width / 2), dy = e.clientY - (b.top + b.height / 2);
    // Hue 0 (red) at the top, going clockwise, as a color wheel is usually read.
    return { h: (Math.atan2(dx, -dy) * 180) / Math.PI, s: (Math.hypot(dx, dy) / (b.width / 2)) * 100 };
  };
  const drag = useRef<string | null>(null);
  const angle = (h * Math.PI) / 180;
  return (
    <div className="colour-wheel" data-zone={zone}>
      <div ref={box} className="colour-wheel-disc"
        onPointerDown={(e) => { if (e.button !== 0) return; e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); drag.current = `grade:${zone}:${e.timeStamp}`; put(at(e), drag.current); }}
        onPointerMove={(e) => { if (drag.current) put(at(e), drag.current); }}
        onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }}
        onDoubleClick={() => onChange(undefined, `grade:${zone}:clear`)}>
        <span role="slider" tabIndex={0} className="colour-wheel-puck" aria-label={`${name} color`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={s}
          aria-valuetext={s > 0 ? `hue ${h}°, strength ${s}` : 'none'}
          style={{ left: `${50 + Math.sin(angle) * s / 2}%`, top: `${50 - Math.cos(angle) * s / 2}%`, background: s > 0 ? `hsl(${h} 80% 55%)` : undefined }}
          onKeyDown={(e) => {
            const by = e.shiftKey ? 15 : 3;
            const d = e.key === 'ArrowLeft' ? [-by, 0] : e.key === 'ArrowRight' ? [by, 0] : e.key === 'ArrowUp' ? [0, by] : e.key === 'ArrowDown' ? [0, -by] : null;
            if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); e.stopPropagation(); onChange(undefined, `grade:${zone}:clear`); return; }
            if (!d) return;
            e.preventDefault(); e.stopPropagation();
            put({ h: h + d[0]!, s: s + d[1]! }, `grade:${zone}:keys`);
          }} />
      </div>
      <span className="colour-wheel-name">{name}</span>
    </div>
  );
}
