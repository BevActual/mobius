// The editor's sliders, curves, sections, film strip and snapshots.
import { useRef, useState, type PointerEvent as ReactPointerEvent, type KeyboardEvent as ReactKeyboardEvent, type ReactNode, useMemo, useEffect } from 'react';
import { AMOUNT_NAMES, type Band, type CurvePoints, type Channel, MAX_CURVE_POINTS, curveAt, CHANNEL_NAMES, type AreaKind, sameLook, takeSnapshot, MAX_SNAPSHOTS, changeSnapshot, withSnapshot } from '../photo-edit';
import { type PhotosState, spansLibrary, albumTitle } from '../usePhotos';
import { Slider as UiSlider, useToolbarTabs, type MenuEntry, ToolbarControls, ToolbarItem } from '../../../ui';
import { FLAG, LIBRARY_TAB, EDIT_TAB, OUTPUT_TAB, Icon } from './parts';
import { useThumbs, RenameField } from './grid';


/** Albums down the side, as Photos lists them; the album's photos show as a grid. */
/** What a slider's two ends do to the photo, along its track. */
export const AMOUNT_TINTS: Partial<Record<keyof typeof AMOUNT_NAMES, string>> = {
  exposure: 'linear-gradient(to right, #2b2b2e, #a9a9ad, #f1f1ee)',
  warmth: 'linear-gradient(to right, #4b8fe0, #cfd2d4, #f0a43c)',
  tint: 'linear-gradient(to right, #4fb04f, #cfd2d4, #cf5bc0)',
  saturation: 'linear-gradient(to right, #a5a5a5, #c9958b, #e8503f)',
};
/** A color of the mixer along its sliders: its hue from neighbor to neighbor, from grey to full, and from dark to light. */
export const BAND_HUES: Record<Band, number> = { red: 0, orange: 30, yellow: 55, green: 120, aqua: 180, blue: 225, purple: 270, magenta: 310 };
export const bandTint = (b: Band, k: 'h' | 's' | 'l'): string => {
  const h = BAND_HUES[b];
  return k === 'h' ? `linear-gradient(to right, hsl(${h - 35} 70% 52%), hsl(${h} 70% 52%), hsl(${h + 35} 70% 52%))`
    : k === 's' ? `linear-gradient(to right, hsl(${h} 0% 60%), hsl(${h} 80% 52%))` : `linear-gradient(to right, hsl(${h} 55% 18%), hsl(${h} 65% 50%), hsl(${h} 75% 86%))`;
};

/** Photo's sliders are the shared one; a range that does not cross zero is unchanged at its middle (Line, Across, Down). */
export function Slider({ label, value, min = -100, max = 100, step = 1, origin, tint, onChange }: { label: string; value: number; tint?: string | undefined; min?: number; max?: number; step?: number; origin?: number; onChange: (v: number) => void }) {
  const zero = origin ?? (min < 0 ? 0 : Math.round((min + max) / 2));
  return <UiSlider className="photo-slider" label={label} value={value} min={min} max={max} step={step} origin={zero} tint={tint} onChange={onChange} />;
}

/**
 * The tone curve (Lightroom's Point Curve): drag a point to bend it, click the curve to add one, double-click a point
 * (or drag it out of the box) to take it away. A focused point moves with the arrow keys, and Delete takes it away.
 */
export function CurveEditor({ points, channel, onChange }: { points: CurvePoints; channel: Channel; onChange: (next: CurvePoints, tag: string) => void }) {
  const box = useRef<SVGSVGElement>(null);
  // The points as this drag has made them, so each move builds on the last even before the edits come back.
  const drag = useRef<{ at: number; tag: string; points: CurvePoints } | null>(null);
  const [focus, setFocus] = useState<number | null>(null);
  const r2 = (n: number) => Math.round(n * 1000) / 1000;
  const where = (e: { clientX: number; clientY: number }) => {
    const b = box.current!.getBoundingClientRect();
    return [(e.clientX - b.left) / b.width, 1 - (e.clientY - b.top) / b.height] as const;
  };
  /** Point `i` moved to (x, y), kept between its neighbours. */
  const moved = (i: number, x: number, y: number, from: CurvePoints = points): CurvePoints => {
    const lo = i === 0 ? 0 : from[i - 1]![0] + 0.01, hi = i === from.length - 1 ? 1 : from[i + 1]![0] - 0.01;
    return from.map((p, j) => (j === i ? [r2(Math.min(hi, Math.max(lo, x))), r2(Math.min(1, Math.max(0, y)))] : p));
  };
  const removable = (i: number) => i > 0 && i < points.length - 1;
  const remove = (i: number) => { if (removable(i)) { onChange(points.filter((_, j) => j !== i), `curve:${channel}:remove`); setFocus(null); } };
  const down = (e: ReactPointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const [x, y] = where(e);
    const b = box.current!.getBoundingClientRect();
    const near = points.findIndex(([px, py]) => Math.hypot((px - x) * b.width, (py - y) * b.height) < 9);
    let at = near;
    let now = points;
    if (at < 0) {
      if (points.length >= MAX_CURVE_POINTS) return;
      at = points.findIndex(([px]) => px > x);
      if (at <= 0) return;
      now = [...points.slice(0, at), [r2(x), r2(curveAt(points, x))], ...points.slice(at)];
      onChange(now, `curve:${channel}:add:${e.timeStamp}`);
    }
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    drag.current = { at, tag: `curve:${channel}:${e.timeStamp}`, points: now };
    setFocus(at);
  };
  const move = (e: ReactPointerEvent) => {
    const d = drag.current;
    if (!d || !d.points[d.at]) return;
    const [x, y] = where(e);
    // Dragged well out of the box, a middle point goes, as in Lightroom.
    if (d.at > 0 && d.at < d.points.length - 1 && (y < -0.12 || y > 1.12 || x < -0.12 || x > 1.12)) {
      drag.current = null;
      onChange(d.points.filter((_, j) => j !== d.at), `curve:${channel}:remove`);
      setFocus(null);
      return;
    }
    d.points = moved(d.at, x, y, d.points);
    onChange(d.points, d.tag);
  };
  const up = () => { drag.current = null; };
  const key = (i: number) => (e: ReactKeyboardEvent) => {
    const step = e.shiftKey ? 0.05 : 0.01;
    const [x, y] = points[i]!;
    const to = e.key === 'ArrowUp' ? [x, y + step] : e.key === 'ArrowDown' ? [x, y - step] : e.key === 'ArrowLeft' ? [x - step, y] : e.key === 'ArrowRight' ? [x + step, y] : null;
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); e.stopPropagation(); remove(i); return; }
    if (!to) return;
    e.preventDefault();
    e.stopPropagation();
    onChange(moved(i, to[0]!, to[1]!), `curve:${channel}:keys:${i}`);
  };
  const path = Array.from({ length: 65 }, (_, i) => { const x = i / 64; return `${i ? 'L' : 'M'}${(x * 100).toFixed(2)} ${((1 - curveAt(points, x)) * 100).toFixed(2)}`; }).join(' ');
  return (
    <svg ref={box} className="photo-curve" data-channel={channel} viewBox="0 0 100 100" role="group" aria-label={`${CHANNEL_NAMES[channel]} curve`}
      onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
      onDoubleClick={(e) => { const [x, y] = where(e); const b = box.current!.getBoundingClientRect(); remove(points.findIndex(([px, py]) => Math.hypot((px - x) * b.width, (py - y) * b.height) < 9)); }}>
      <path className="photo-curve-grid" d="M25 0V100M50 0V100M75 0V100M0 25H100M0 50H100M0 75H100" />
      <path className="photo-curve-base" d="M0 100L100 0" />
      <path className="photo-curve-line" d={path} />
      {points.map(([x, y], i) => (
        <circle key={i} className="photo-curve-point" cx={x * 100} cy={(1 - y) * 100} r={focus === i ? 3.4 : 2.6} tabIndex={0}
          role="img" aria-label={`Point ${i + 1}: in ${Math.round(x * 100)}%, out ${Math.round(y * 100)}%`}
          onFocus={() => setFocus(i)} onBlur={() => setFocus((f) => (f === i ? null : f))} onKeyDown={key(i)} />
      ))}
    </svg>
  );
}

/** One part of the Adjust panel, as Photos shows them: a heading that folds it away, and a reset once it is changed. */
export function Section({ name, open, changed, onToggle, onReset, children }: { name: string; open: boolean; changed: boolean; onToggle: () => void; onReset: () => void; children: ReactNode }) {
  const id = `photo-section-${name.toLowerCase().replace(/\s+/g, '-')}`;
  return (
    <div className="photo-group" data-open={open || undefined}>
      <div className="photo-group-head">
        <button type="button" className="photo-group-toggle" aria-expanded={open} aria-controls={id} onClick={onToggle}>
          <svg className="photo-group-chevron" viewBox="0 0 20 20" aria-hidden="true"><path d="M7.5 5l5 5-5 5" /></svg>
          <span>{name}</span>
          {!open && changed && <span className="photo-group-dot" aria-label="changed" />}
        </button>
        {changed && <button type="button" className="photo-group-reset" aria-label={`Reset ${name}`} title={`Reset ${name}`} onClick={onReset}>Reset</button>}
      </div>
      {open && <div id={id} className="photo-group-body" role="group" aria-label={name}>{children}</div>}
    </div>
  );
}

export const AREA_NAMES: Record<AreaKind, string> = { all: 'All of the photo', subject: 'The subject', sky: 'The sky', below: 'Below a line', above: 'Above a line', ellipse: 'Inside an ellipse', brush: 'Where you paint' };
export function PhotoTabs({ first }: { first: typeof LIBRARY_TAB | typeof EDIT_TAB }) {
  useToolbarTabs(useMemo(() => [first, OUTPUT_TAB], [first]));
  return null;
}
/** The Export tab's tools: the same commands as the Photo menu, as buttons. */
export function OutputTools({ entries, exporting }: { entries: readonly MenuEntry[]; exporting?: { label: string; title: string; disabled: boolean; run: () => void } | undefined }) {
  return (
    <>
    {exporting && (
      <ToolbarControls label="Save a copy" tab={OUTPUT_TAB.id}>
        <button type="button" className="strip-btn bar-text-btn" disabled={exporting.disabled} title={exporting.title} onClick={exporting.run}>{exporting.label}</button>
      </ToolbarControls>
    )}
    <ToolbarControls label="Make" tab={OUTPUT_TAB.id}>
      {entries.map((e) => (
        <ToolbarItem key={e.label}>
          <button type="button" className="strip-btn bar-text-btn" disabled={e.disabled} title={e.keys ? `${e.label} (${e.keys})` : e.label} onClick={() => e.run?.()}>{e.label}</button>
        </ToolbarItem>
      ))}
    </ToolbarControls>
    </>
  );
}

/** The open photo's album as a row of small pictures; the open one is marked, and a click opens another. */
export function Filmstrip({ photos, changed }: { photos: PhotosState; changed?: ReadonlySet<string> | undefined }) {
  const everything = spansLibrary(photos.album);
  const album = everything ? { name: albumTitle(photos.album) } : photos.albums.find((a) => a.photos.some((p) => p.path === photos.open?.path)) ?? photos.albums.find((a) => a.name === photos.album) ?? null;
  const list = photos.photosIn(everything ? photos.album : album?.name ?? null);
  const thumb = useThumbs(photos.read, list);
  const strip = useRef<HTMLUListElement>(null);
  // The open photo scrolls into view when it changes.
  useEffect(() => { strip.current?.querySelector('[aria-current="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }, [photos.open?.path]);
  if (!album) return null;
  return (
    <ul ref={strip} className="photo-filmstrip" role="list" aria-label={`${album.name}, one after another`}>
      {list.map((p) => {
        const src = thumb(p);
        return (
          <li key={p.path}>
            <button type="button" className="photo-film" aria-label={p.name} title={p.name} aria-current={photos.open?.path === p.path ? 'true' : undefined} data-proposed={changed?.has(p.path) || undefined} onClick={() => void photos.openPhoto(p.path)}>
              {src ? <img src={src} alt="" draggable={false} /> : null}
              {p.flag === 'pick' && <span className="photo-film-pick" aria-hidden="true"><Icon d={FLAG} fill /></span>}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/** When a snapshot was taken, in the person's own way of writing dates: "Dec 3, 6:53 PM". */
export const snapshotWhen = (at: number) => (at > 0 ? new Date(at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '');

/**
 * Snapshots, a tab of the inspector beside Adjust (Lightroom Classic's Snapshots panel): the photo's look kept under a
 * name, kept in its edits. A click puts that look back as one change Undo takes back; the one the photo shows now is
 * marked. `naming` is the snapshot whose name is being typed (a new one, at once).
 */
export function Snapshots({ photos, naming, setNaming }: { photos: PhotosState; naming: number | null; setNaming: (i: number | null) => void }) {
  const { edits } = photos;
  const list = edits.snapshots ?? [];
  const current = useMemo(() => list.findIndex((s) => sameLook(edits, s.look)), [edits]); // eslint-disable-line react-hooks/exhaustive-deps
  const take = () => { photos.change(takeSnapshot(edits, '', Date.now())); setNaming(list.length); };
  return (
    <aside className="photo-panel photo-snapshots" aria-label="Snapshots">
      <div className="photo-row">
        <button type="button" className="photo-chip" disabled={list.length >= MAX_SNAPSHOTS} title={list.length >= MAX_SNAPSHOTS ? `A photo keeps ${MAX_SNAPSHOTS} snapshots` : 'Keep this look under a name, to come back to'} onClick={take}>Take a snapshot</button>
      </div>
      {list.length === 0 ? (
        <p className="photo-hint">A snapshot keeps the photo's look as it is now. Try something else, then click the snapshot to come back to it.</p>
      ) : (
        <ul className="photo-snapshot-list" role="list" aria-label="Snapshots of this photo">
          {list.map((s, i) => (
            <li key={`${i}:${s.at}`} data-current={i === current || undefined}>
              {naming === i ? (
                <RenameField label="Snapshot name" value={s.name} onDone={(n) => { setNaming(null); if (n) photos.change(changeSnapshot(photos.edits, i, n)); }} />
              ) : (
                <button type="button" className="photo-snapshot" aria-current={i === current ? 'true' : undefined} title={i === current ? 'The photo looks like this now. Double-click to rename.' : 'Click to put this look back (Undo takes it away). Double-click to rename.'}
                  onClick={() => { if (i !== current) photos.change(withSnapshot(edits, s), `snapshot:${Date.now()}`); }}
                  onDoubleClick={() => setNaming(i)}
                  onKeyDown={(e) => { if (e.key === 'F2') { e.preventDefault(); setNaming(i); } else if (e.key === 'Delete') { e.preventDefault(); photos.change(changeSnapshot(edits, i, null)); } }}
                >
                  <span className="photo-snapshot-name">{s.name}</span>
                  <span className="photo-snapshot-when">{i === current ? 'Showing' : snapshotWhen(s.at)}</span>
                </button>
              )}
              {naming !== i && <button type="button" className="photo-eye" aria-label={`Remove ${s.name}`} title={`Remove ${s.name} (the photo keeps its look)`} onClick={() => photos.change(changeSnapshot(edits, i, null))}><Icon d="M6 6l8 8M14 6l-8 8" /></button>}
            </li>
          ))}
        </ul>
      )}
    </aside>
  );
}
