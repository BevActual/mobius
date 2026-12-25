import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { isNotesFailure } from '@mobius/shared';
import { MAX_SCALE, MIN_SCALE, drawnRect, pullCorner, type Overlay } from '../../common/media/cut-format';
import { type ClipPicture } from '../../common/media/clip-picture';
import { onPaint, paintOf } from '../../common/media/paint-link';
import { Segmented, Switch } from '../../ui';
import { VideoRange } from './VideoRange';

/** Paint's animations over the shots: reading them, placing one in the viewer, and its part of the Shot panel. */

const keyOf = (v: Overlay) => `${v.whole ? 1 : 0}${v.clip}`;

/**
 * The drawn clips among `overlays`, read when they come in and again whenever the picture is kept in Paint or changed
 * by Mobius; until the new one is ready the one before goes on showing. Null: it can't be read.
 */
export function useDrawn(overlays: readonly Overlay[] | undefined): (v: Overlay) => ClipPicture | null | undefined {
  const [got, setGot] = useState<Record<string, ClipPicture | null>>({});
  const wanted = [...new Set((overlays ?? []).filter((v) => paintOf(v.clip)).map(keyOf))].sort().join('\n');
  useEffect(() => {
    const keys = wanted.split('\n').filter(Boolean);
    let live = true;
    const turn = new Map<string, number>();
    const read = async (key: string) => {
      const n = (turn.get(key) ?? 0) + 1;
      turn.set(key, n);
      const pic = await import('../paint/paint-clip').then((m) => m.paintPicture(paintOf(key.slice(1))!, key[0] === '1')).catch(() => null);
      if (live && turn.get(key) === n) setGot((was) => ({ ...was, [key]: pic }));
    };
    // What is no longer in the film is let go of: its pictures are large.
    setGot((was) => Object.fromEntries(Object.entries(was).filter(([k]) => keys.includes(k))));
    for (const k of keys) void read(k);
    const again = (name: string | null) => { for (const k of keys) if (name === null || paintOf(k.slice(1)) === name) void read(k); };
    const own = onPaint((news) => again(news.to ?? news.name));
    const mobius = window.mobius.paint?.onChanged?.((c) => again(c.name));
    return () => { live = false; own(); mobius?.(); };
  }, [wanted]);
  return (v) => got[keyOf(v)];
}

/** Paint's own small picture of `name`. */
export function usePaintThumb(name: string | null, fresh?: unknown): string | null {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    if (!name) { setSrc(null); return undefined; }
    void window.mobius.paint?.thumbnail(name).then((got) => { if (live) setSrc(isNotesFailure(got) ? null : `data:image/png;base64,${got.data}`); }).catch(() => { if (live) setSrc(null); });
    return () => { live = false; };
  }, [name, fresh]);
  return src;
}

const CORNERS = ['tl', 'tr', 'bl', 'br'] as const;
/** The box round a chosen drawing in the viewer: dragged to place it, by a corner to size it, with the arrows to nudge it. */
export function DrawnBox({ overlay, pic, at, aspect, onChange }: { overlay: Overlay; pic: ClipPicture; at: number; aspect: number; onChange: (patch: Pick<Overlay, 'scale' | 'x' | 'y'>, tag: string) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; from: Overlay; corner: (typeof CORNERS)[number] | null; part: { x: number; y: number; w: number; h: number }; tag: string } | null>(null);
  const part = pic.at(at, overlay)?.box ?? { x: 0, y: 0, w: 1, h: 1 };
  const ratio = pic.width / pic.height;
  const r = drawnRect(overlay, ratio, aspect, 1);
  const down = (corner: (typeof CORNERS)[number] | null) => (e: ReactPointerEvent) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, y: e.clientY, from: overlay, corner, part, tag: `drawn-${Date.now()}` };
  };
  const move = (e: ReactPointerEvent) => {
    const d = drag.current, frame = box.current?.parentElement;
    if (!d || !frame) return;
    const { width: w, height: h } = frame.getBoundingClientRect();
    const dx = e.clientX - d.x, dy = e.clientY - d.y;
    if (Math.abs(dx) + Math.abs(dy) < 2) return;
    onChange(d.corner ? { scale: 1, x: 0, y: 0, ...pullCorner(d.from, ratio, d.part, d.corner, dx, dy, w, h) } : { x: (d.from.x ?? 0) + dx / w, y: (d.from.y ?? 0) + dy / h }, d.tag);
  };
  const up = () => { drag.current = null; };
  const nudge = (e: KeyboardEvent) => {
    const way = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, [number, number]>)[e.key];
    if (!way) return;
    e.preventDefault();
    e.stopPropagation();
    const by = e.shiftKey ? 0.05 : 0.005;
    onChange({ x: (overlay.x ?? 0) + way[0] * by, y: (overlay.y ?? 0) + way[1] * by * aspect }, 'drawn-nudge');
  };
  return (
    <div ref={box} className="video-place" role="group" tabIndex={0} aria-label={`Place of ${paintOf(overlay.clip)}`} title="Drag to move it, or a corner to size it"
      style={{ left: `${((r.x + part.x * r.w) / aspect) * 100}%`, top: `${(r.y + part.y * r.h) * 100}%`, width: `${((part.w * r.w) / aspect) * 100}%`, height: `${part.h * r.h * 100}%` }}
      onPointerDown={down(null)} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onKeyDown={nudge}>
      {CORNERS.map((c) => <span key={c} data-corner={c} onPointerDown={down(c)} />)}
    </div>
  );
}

const names = (parts: readonly string[]) => (parts.length < 2 ? parts[0] ?? 'Drawings' : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`);

/** The Shot panel's part for a drawing over the shots, above its timing. */
export function DrawnDetails({ overlay, pic, onChange, onOpen }: { overlay: Overlay; pic: ClipPicture | null | undefined; onChange: (patch: Partial<Pick<Overlay, 'scale' | 'x' | 'y' | 'loop' | 'shadow' | 'whole'>>, tag?: string) => void; onOpen?: () => void }) {
  const name = paintOf(overlay.clip)!;
  const thumb = usePaintThumb(name, pic);
  if (pic === null) return <section className="video-group" aria-label="Drawing"><p className="video-note" role="alert">{`${name} can't be read from Paint, so nothing shows here and the film is without it. Bring it back there, or remove it below.`}</p></section>;
  const scale = overlay.scale ?? 1;
  return (
    <section className="video-group video-drawn" aria-label="Drawing">
      {thumb && <img className="video-drawn-thumb" src={thumb} alt="" draggable={false} />}
      {onOpen && <button type="button" className="btn" onClick={onOpen}>Open in Paint</button>}
      <p className="video-note">Change a drawing in Paint and it changes here too.</p>
      {pic?.still && <>
        <div className="video-drawn-row"><span>Show</span>
          <Segmented<'drawings' | 'whole'> label="Show" value={overlay.whole ? 'whole' : 'drawings'} onChange={(v) => onChange({ whole: v === 'whole' })} choices={[{ value: 'drawings', label: 'Drawings' }, { value: 'whole', label: 'Everything' }]} />
        </div>
        <p className="video-note">{overlay.whole ? 'With the painted background, so it covers the shot.' : `${names(pic.parts)}. The painted background is left out.`}</p>
      </>}
      <div className="video-drawn-row"><span>Plays</span>
        <Segmented<'once' | 'loop'> label="Plays" value={overlay.loop ? 'loop' : 'once'} onChange={(v) => onChange({ loop: v === 'loop' })} choices={[{ value: 'once', label: 'Once' }, { value: 'loop', label: 'Loop' }]} />
      </div>
      <Switch label="Shadow on the shot" checked={!!overlay.shadow} onChange={(shadow) => onChange({ shadow })} />
      <label className="video-field video-slider"><span>Size</span>
        <VideoRange aria-label="Size of the drawing" min={MIN_SCALE * 100} max={Math.max(200, scale * 100)} step={1} value={Math.round(scale * 100)} onChange={(e) => onChange({ scale: Math.min(MAX_SCALE, Number(e.target.value) / 100) }, 'drawn-size')} />
        <output>{`${Math.round(scale * 100)}%`}</output>
      </label>
      {(overlay.scale !== undefined || overlay.x !== undefined || overlay.y !== undefined) && <button type="button" className="video-link" onClick={() => onChange({ scale: 1, x: 0, y: 0 })}>Back to the middle, full size</button>}
    </section>
  );
}
