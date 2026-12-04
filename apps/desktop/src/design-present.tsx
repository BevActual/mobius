import { createPortal } from 'react-dom';
import { useEffect, useMemo, useState } from 'react';
import type { DesignDoc } from './design-format';
import { frameSvg } from './design-svg';
import { measurer } from './design-export';

/**
 * Present: the design played as the app it shows, one frame at a time filling the window. A layer with a link goes to
 * its frame when clicked (or back, for "back"); a click anywhere else shows where the links are. The arrow keys step
 * through the frames in order, Backspace goes back, R starts again, Esc closes.
 */
export function Present({ doc, start, order, pictures, onClose }: { doc: DesignDoc; start: string; /** The frames the arrow keys step through. */ order: readonly string[]; pictures: Readonly<Record<string, string>>; onClose: () => void }) {
  const [trail, setTrail] = useState<string[]>([start]);
  const [hint, setHint] = useState(0);
  const [size, setSize] = useState({ w: window.innerWidth, h: window.innerHeight });
  const id = trail[trail.length - 1]!;
  const frame = doc.frames.find((f) => f.id === id) ?? null;
  const measure = useMemo(() => measurer(), []);
  const svg = useMemo(() => (frame ? frameSvg(doc, frame, pictures, measure) : ''), [doc, frame, pictures, measure]);
  const go = (link: string) => {
    if (link === 'back') { setTrail((t) => (t.length > 1 ? t.slice(0, -1) : t)); return; }
    if (doc.frames.some((f) => f.id === link)) setTrail((t) => [...t, link]);
  };
  const step = (by: number) => {
    const at = order.indexOf(id);
    const to = order[at + by];
    if (to) setTrail((t) => [...t, to]);
  };
  useEffect(() => {
    const onResize = () => setSize({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose(); }
      else if (e.key === 'Backspace') { e.preventDefault(); e.stopPropagation(); go('back'); }
      else if (e.key === 'ArrowRight' || e.key === 'ArrowDown') { e.preventDefault(); e.stopPropagation(); step(1); }
      else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') { e.preventDefault(); e.stopPropagation(); step(-1); }
      else if (e.key.toLowerCase() === 'r' && !e.ctrlKey && !e.metaKey) { e.preventDefault(); e.stopPropagation(); setTrail([start]); }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  });
  useEffect(() => {
    if (!hint) return undefined;
    const t = window.setTimeout(() => setHint(0), 700);
    return () => window.clearTimeout(t);
  }, [hint]);
  if (!frame) return null;
  const bar = 44;
  const scale = Math.min((size.w - 64) / frame.w, (size.h - bar - 48) / frame.h, 2);
  const spots = frame.children.filter((n) => n.link && !n.hidden && (n.link === 'back' || doc.frames.some((f) => f.id === n.link)));
  return createPortal(
    <div className="design-present" role="dialog" aria-modal="true" aria-label="Present">
      <div className="design-present-bar">
        <span className="design-present-name">{frame.name}</span>
        <button type="button" className="design-present-btn" disabled={trail.length < 2} title="Back (Backspace)" onClick={() => go('back')}>Back</button>
        <button type="button" className="design-present-btn" title="Start again (R)" onClick={() => setTrail([start])}>Restart</button>
        <button type="button" className="design-present-btn" title="Close (Esc)" onClick={onClose}>Close</button>
      </div>
      <div className="design-present-stage" onClick={() => setHint((h) => h + 1)}>
        <div key={`${id}-${trail.length}`} className="design-present-frame" aria-label={`Frame ${frame.name}`} style={{ width: frame.w * scale, height: frame.h * scale, borderRadius: frame.radius * scale }}>
          <div className="design-present-art" style={{ width: frame.w, height: frame.h, transform: `scale(${scale})` }} dangerouslySetInnerHTML={{ __html: svg }} />
          {spots.map((n) => (
            <button key={n.id} type="button" className="design-present-spot" data-hint={hint > 0 || undefined}
              aria-label={n.link === 'back' ? `${n.name}: back` : `${n.name}: go to ${doc.frames.find((f) => f.id === n.link)?.name ?? ''}`}
              style={{ left: n.x * scale, top: n.y * scale, width: n.w * scale, height: n.h * scale, borderRadius: n.type === 'ellipse' ? '50%' : n.radius * scale }}
              onClick={(e) => { e.stopPropagation(); go(n.link!); }} />
          ))}
        </div>
      </div>
    </div>,
    document.body,
  );
}
