import { createPortal } from 'react-dom';
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { shadowsOf, type DesignDoc, type DesignFrame, type DesignNode, type Transition } from './design-format';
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
  // The screen shown before this one, which a smart transition moves layers from.
  const seen = useRef<{ n: number; id: string; before: string | null }>({ n: base.n, id: base.id, before: null });
  if (seen.current.n !== base.n) seen.current = { n: base.n, id: base.id, before: seen.current.id };
  const before = seen.current.before;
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
    <PresentFrame key={key} doc={doc} frame={f} from={!overlay && s.transition !== 'instant' && before ? frameOf(before) : null} scale={overlay ? Math.min(scaleOf(frame), scaleOf(f)) : scaleOf(f)} shown={shown(f)} pictures={pictures} measure={measure} hint={hint > 0} enter={s.transition ?? 'dissolve'} back={s.back === true} overlay={overlay} onLink={go} />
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
function PresentFrame({ doc, frame, from, scale, shown, pictures, measure, hint, enter, back, overlay, onLink }: {
  doc: DesignDoc; frame: DesignFrame; /** The screen it takes over from, which stays under it on the way. */ from: DesignFrame | null; scale: number; shown: number; pictures: Readonly<Record<string, string>>; measure: (text: string, font: string) => number;
  hint: boolean; enter: Transition | 'dissolve'; back: boolean; overlay: boolean; onLink: (link: string, how: { transition?: Transition; overlay?: boolean }) => void;
}) {
  const ids = `p${useId().replace(/\W/g, '')}`;
  const svg = useMemo(() => frameSvg(doc, frame, pictures, measure, { tag: enter === 'smart', ids }), [doc, frame, pictures, measure, enter, ids]);
  // The screen before stays under this one while it takes its place; `under` is null once it has.
  const leaving = from && from.id !== frame.id ? from : null;
  const [settled, setSettled] = useState(false);
  const under = useMemo(() => (leaving && !settled ? frameSvg(doc, leaving, pictures, measure, { tag: enter === 'smart', ids: `${ids}-was` }) : null), [doc, leaving, settled, pictures, measure, ids, enter]);
  const was = useRef<HTMLDivElement>(null);
  const art = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const root = art.current;
    if (!root || !leaving || settled) return undefined;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) { setSettled(true); return undefined; }
    if (enter !== 'smart') return undefined; // The style sheet moves it, and says when it is there.
    const moves = smartMoves(leaving, frame);
    const tagged = [...root.querySelectorAll<SVGGElement>('g[data-layer]')];
    const timing = { duration: 400, easing: 'cubic-bezier(0.2, 0, 0, 1)' };
    // How many layers moved from the frame before, for anyone checking (and the tests).
    root.dataset.moved = String(tagged.filter((g) => moves.get(g.dataset.layer ?? '')?.from).length);
    // What moves is only drawn once, where it is going; the rest of the screen before is covered as this one comes in.
    const taken = new Set([...moves.values()].map((m) => m.was));
    for (const g of was.current?.querySelectorAll<SVGGElement>('g[data-layer]') ?? []) if (taken.has(g.dataset.layer)) g.style.visibility = 'hidden';
    const running = tagged.map((g) => {
      const m = moves.get(g.dataset.layer ?? '');
      if (!m) return null;
      g.style.transformOrigin = '0 0';
      g.style.transformBox = 'view-box';
      return g.animate(m.from ? [{ transform: m.from, opacity: m.opacity, ...(m.clip ? { clipPath: m.clip[0] } : {}) }, { transform: 'none', opacity: 1, ...(m.clip ? { clipPath: m.clip[1] } : {}) }] : [{ opacity: 0 }, { opacity: 1 }], timing);
    });
    const back = root.querySelector('g[data-back]')?.animate([{ opacity: 0 }, { opacity: 1 }], timing);
    const end = back ?? running.find(Boolean);
    if (end) end.onfinish = () => setSettled(true); else setSettled(true);
    return () => { running.forEach((a) => a?.cancel()); back?.cancel(); };
  }, [svg, settled]); // eslint-disable-line react-hooks/exhaustive-deps
  const spots = frame.children.filter((n) => n.link && !n.hidden && (n.link === 'back' || doc.frames.some((f) => f.id === n.link)));
  return (
    <div className="design-present-frame" aria-label={`Frame ${frame.name}`} data-enter={enter} data-back={back || undefined} data-overlay={overlay || undefined} data-scrolls={shown < frame.h || undefined} data-over={leaving ? '' : undefined}
      onAnimationEnd={(e) => { if (leaving && e.target !== e.currentTarget) setSettled(true); }}
      style={{ width: frame.w * scale, height: shown * scale, borderRadius: frame.radius * scale }}>
      <div className="design-present-scroll" style={{ width: frame.w * scale, height: frame.h * scale }}>
        {under && leaving && <div ref={was} className="design-present-art" data-was="" aria-hidden="true" style={{ width: leaving.w, height: leaving.h, transform: `scale(${(frame.w * scale) / leaving.w})` }} dangerouslySetInnerHTML={{ __html: under }} />}
        <div ref={art} className="design-present-art" style={{ width: frame.w, height: frame.h, transform: `scale(${scale})` }} dangerouslySetInnerHTML={{ __html: svg }} />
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

/**
 * A top-level layer's move in a smart transition: where it starts (as a transform onto its new place), or null to fade
 * in; the part of it shown on the way, when its box changes shape; and the layer it takes over from (`was`).
 */
export interface SmartMove { from: string | null; opacity: number; clip?: [string, string]; was?: string }

const r3 = (v: number) => Math.round(v * 1000) / 1000;
/** A layer's corners, no rounder than its box allows. */
const cornersOf = (n: DesignNode): number[] => { const most = Math.min(n.w, n.h) / 2; return n.type === 'ellipse' ? [most, most, most, most] : (n.corners ?? [n.radius, n.radius, n.radius, n.radius]).map((v) => Math.min(v, most)); };

/**
 * For each top-level layer of `to` that is drawn, by its id: the move from the layer of the same name in `from` (the
 * first of that name matched with the first, and so on), or a fade in when `from` has none. Pictures and plain shapes
 * keep their proportions and are uncovered as their box changes; text grows by its size, and other words fade in.
 */
export function smartMoves(from: DesignFrame, to: DesignFrame): Map<string, SmartMove> {
  const drawn = (f: DesignFrame) => f.children.filter((n) => !n.hidden);
  const pool = new Map<string, DesignNode[]>();
  for (const n of drawn(from)) pool.set(n.name, [...(pool.get(n.name) ?? []), n]);
  return new Map(drawn(to).map((n): [string, SmartMove] => {
    const was = pool.get(n.name)?.shift();
    if (!was || (n.type === 'text' && was.type === 'text' && n.text !== was.text)) return [n.id, { from: null, opacity: 0 }];
    const opacity = Math.min(1, (was.opacity ?? 1) / (n.opacity || 1));
    let sx = n.w ? was.w / n.w : 1, sy = n.h ? was.h / n.h : 1;
    let tx = was.x - n.x * sx, ty = was.y - n.y * sy;
    let clip: [string, string] | undefined;
    if (n.type === 'text' && was.type === 'text') {
      sx = sy = was.size / n.size;
      const along = n.align === 'center' ? 0.5 : n.align === 'right' ? 1 : 0;
      tx = was.x + was.w * along - (n.x + n.w * along) * sx;
      ty = was.y - n.y * sy;
    } else if ((n.type === 'image' || n.type === 'rect') && n.w && n.h && was.w && was.h && !shadowsOf(n).length && !n.strokeWidth && !n.rotate && !was.rotate) {
      const k = Math.max(sx, sy), w = was.w / k, h = was.h / k, x = n.x + (n.w - w) / 2, y = n.y + (n.h - h) / 2;
      const inset = (bx: number, by: number, bw: number, bh: number, round: number[]) => `inset(${r3(by)}px ${r3(to.w - bx - bw)}px ${r3(to.h - by - bh)}px ${r3(bx)}px round ${round.map((v) => `${r3(v)}px`).join(' ')}) view-box`;
      const a = inset(x, y, w, h, cornersOf(was).map((v) => v / k)), b = inset(n.x, n.y, n.w, n.h, cornersOf(n));
      sx = sy = k;
      tx = was.x - x * k;
      ty = was.y - y * k;
      if (a !== b) clip = [a, b];
    }
    const still = Math.abs(tx) < 0.001 && Math.abs(ty) < 0.001 && sx === 1 && sy === 1;
    // In the same place in other colors: it fades in over the one it was.
    if (still && !clip && JSON.stringify([was.fill, was.gradient, was.fills, was.src]) !== JSON.stringify([n.fill, n.gradient, n.fills, n.src])) return [n.id, { from: 'none', opacity: 0 }];
    return [n.id, { from: still ? 'none' : `translate(${r3(tx)}px, ${r3(ty)}px) scale(${r3(sx)}, ${r3(sy)})`, opacity, was: was.id, ...(clip ? { clip } : {}) }];
  }));
}
