import { createPortal } from 'react-dom';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { DesignDoc, DesignFrame, Transition } from './design-format';
import { frameSvg } from './design-svg';
import { measurer } from './design-export';

/** One step of a play-through: the frame shown, how it came in, and whether it shows over the one before. */
interface Step { id: string; transition?: Transition; overlay?: boolean; back?: boolean; /** New each time a step is shown, so it comes in again. */ n: number }

/**
 * Present: the design played as the app it shows, one frame at a time filling the window. A layer with a link goes to
 * its frame when clicked (or back, for "back"), coming in as the link says: fading, at once, or sliding; a link that
 * opens an overlay shows its frame over this one, which dims behind it, and a click outside closes it. A frame taller
 * than its screen scrolls. A click anywhere else shows where the links are. The arrow keys step through the frames in
 * order, Backspace goes back, R starts again, Esc closes an overlay, then Present.
 */
export function Present({ doc, start, order, pictures, onClose }: { doc: DesignDoc; start: string; /** The frames the arrow keys step through. */ order: readonly string[]; pictures: Readonly<Record<string, string>>; onClose: () => void }) {
  const count = useRef(0);
  const fresh = () => ++count.current;
  const [trail, setTrail] = useState<Step[]>(() => [{ id: start, n: 0 }]);
  const [hint, setHint] = useState(0);
  const [size, setSize] = useState({ w: window.innerWidth, h: window.innerHeight });
  const measure = useMemo(() => measurer(), []);
  // The screen underneath, and the overlays open over it, last on top.
  const baseAt = trail.reduce((at, s, i) => (s.overlay ? at : i), 0);
  const base = trail[baseAt]!;
  const overlays = trail.slice(baseAt + 1);
  const top = trail[trail.length - 1]!;
  const frameOf = (id: string) => doc.frames.find((f) => f.id === id) ?? null;
  const frame = frameOf(base.id);
  const go = (link: string, how: { transition?: Transition; overlay?: boolean } = {}) => {
    if (link === 'back') {
      // Closing an overlay leaves the screen under it as it was; going back from a screen brings the last one in again, the other way.
      setTrail((t) => (t.length < 2 ? t : t[t.length - 1]!.overlay ? t.slice(0, -1) : [...t.slice(0, -2), { ...t[t.length - 2]!, back: true, transition: t[t.length - 1]!.transition, n: fresh() }]));
      return;
    }
    if (doc.frames.some((f) => f.id === link)) setTrail((t) => [...t, { id: link, ...how, n: fresh() }]);
  };
  const step = (by: number) => {
    const at = order.indexOf(base.id);
    const to = order[at + by];
    if (to) setTrail((t) => [...t.slice(0, baseAt + 1), { id: to, n: fresh() }]);
  };
  // A frame that goes on by itself does, after its delay, while it is the screen on top.
  const after = frameOf(top.id)?.after;
  useEffect(() => {
    if (!after || !doc.frames.some((f) => f.id === after.to)) return undefined;
    const t = window.setTimeout(() => go(after.to), after.ms);
    return () => window.clearTimeout(t);
  }, [top.n]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const onResize = () => setSize({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); if (top.overlay) go('back'); else onClose(); }
      else if (e.key === 'Backspace') { e.preventDefault(); e.stopPropagation(); go('back'); }
      else if (e.key === 'ArrowRight' || e.key === 'ArrowDown') { e.preventDefault(); e.stopPropagation(); step(1); }
      else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') { e.preventDefault(); e.stopPropagation(); step(-1); }
      else if (e.key.toLowerCase() === 'r' && !e.ctrlKey && !e.metaKey) { e.preventDefault(); e.stopPropagation(); setTrail([{ id: start, n: fresh() }]); }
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
  const room = { w: size.w - 64, h: size.h - bar - 48 };
  const shown = (f: DesignFrame) => Math.min(f.h, f.screen ?? f.h);
  const scaleOf = (f: DesignFrame) => Math.min(room.w / f.w, room.h / shown(f), 2);
  // An overlay is drawn at the scale of the screen under it, so it sits on it at its own size.
  const card = (f: DesignFrame, s: Step, key: string, overlay: boolean) => (
    <PresentFrame key={key} doc={doc} frame={f} scale={overlay ? Math.min(scaleOf(frame), scaleOf(f)) : scaleOf(f)} shown={shown(f)} pictures={pictures} measure={measure} hint={hint > 0} enter={s.transition ?? 'dissolve'} back={s.back === true} overlay={overlay} onLink={go} />
  );
  return createPortal(
    <div className="design-present" role="dialog" aria-modal="true" aria-label="Present">
      <div className="design-present-bar">
        <span className="design-present-name">{frameOf(top.id)?.name ?? frame.name}</span>
        <button type="button" className="design-present-btn" disabled={trail.length < 2} title="Back (Backspace)" onClick={() => go('back')}>Back</button>
        <button type="button" className="design-present-btn" title="Start again (R)" onClick={() => setTrail([{ id: start, n: fresh() }])}>Restart</button>
        <button type="button" className="design-present-btn" title="Close (Esc)" onClick={onClose}>Close</button>
      </div>
      <div className="design-present-stage" onClick={() => setHint((h) => h + 1)}>
        {card(frame, base, `base-${base.n}`, false)}
        {overlays.map((s, i) => {
          const f = frameOf(s.id);
          return f && (
            <div key={`overlay-${s.n}`} className="design-present-overlay" onClick={(e) => { e.stopPropagation(); if (i === overlays.length - 1) go('back'); }}>
              <div onClick={(e) => e.stopPropagation()}>{card(f, s, 'card', true)}</div>
            </div>
          );
        })}
      </div>
    </div>,
    document.body,
  );
}

/** One frame in Present: drawn at its scale, scrolling in its screen when taller, with its links as buttons over it. */
function PresentFrame({ doc, frame, scale, shown, pictures, measure, hint, enter, back, overlay, onLink }: {
  doc: DesignDoc; frame: DesignFrame; scale: number; shown: number; pictures: Readonly<Record<string, string>>; measure: (text: string, font: string) => number;
  hint: boolean; enter: Transition | 'dissolve'; back: boolean; overlay: boolean; onLink: (link: string, how: { transition?: Transition; overlay?: boolean }) => void;
}) {
  const svg = useMemo(() => frameSvg(doc, frame, pictures, measure), [doc, frame, pictures, measure]);
  const spots = frame.children.filter((n) => n.link && !n.hidden && (n.link === 'back' || doc.frames.some((f) => f.id === n.link)));
  return (
    <div className="design-present-frame" aria-label={`Frame ${frame.name}`} data-enter={enter} data-back={back || undefined} data-overlay={overlay || undefined} data-scrolls={shown < frame.h || undefined}
      style={{ width: frame.w * scale, height: shown * scale, borderRadius: frame.radius * scale }}>
      <div className="design-present-scroll" style={{ width: frame.w * scale, height: frame.h * scale }}>
        <div className="design-present-art" style={{ width: frame.w, height: frame.h, transform: `scale(${scale})` }} dangerouslySetInnerHTML={{ __html: svg }} />
        {spots.map((n) => (
          <button key={n.id} type="button" className="design-present-spot" data-hint={hint || undefined}
            aria-label={n.link === 'back' ? `${n.name}: back` : `${n.name}: ${n.overlay ? 'open' : 'go to'} ${doc.frames.find((f) => f.id === n.link)?.name ?? ''}`}
            style={{ left: n.x * scale, top: n.y * scale, width: n.w * scale, height: n.h * scale, borderRadius: n.type === 'ellipse' ? '50%' : n.radius * scale }}
            data-trigger={n.trigger}
            onPointerEnter={n.trigger === 'hover' ? () => onLink(n.link!, { ...(n.transition ? { transition: n.transition } : {}), ...(n.overlay ? { overlay: true } : {}) }) : undefined}
            onClick={(e) => { e.stopPropagation(); onLink(n.link!, { ...(n.transition ? { transition: n.transition } : {}), ...(n.overlay ? { overlay: true } : {}) }); }} />
        ))}
      </div>
    </div>
  );
}
