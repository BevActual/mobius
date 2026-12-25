import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { isNotesFailure, type CadDrawingData } from '@mobius/shared';
import type { DrawingSetup } from './cad-format';
import { FITS, GENERAL, SURFACES, generalLimit, readTolerance, toleranceWords } from './cad-tolerance';
import { Button, Segmented, Select, Switch } from '../../ui';
import { SCALES, arrowPoints, layOut, pickScale, roundSizes, scaleWords, sheetsFor, toDxf, toSvg, type Projection, type Sheet, type SheetSize } from './cad-drawing';

/** The sheet drawn on the page (preview and print alike): SVG in millimetres. */
function SheetSvg({ sheet, className }: { sheet: Sheet; className?: string }) {
  const d = (p: [number, number][]) => p.map((q, i) => `${i ? 'L' : 'M'}${q[0]} ${q[1]}`).join('');
  return (
    <svg className={className} viewBox={`0 0 ${sheet.w} ${sheet.h}`} role="img" aria-label="The drawing">
      <rect width={sheet.w} height={sheet.h} fill="#fff" stroke="none" />
      {sheet.lines.map((l, i) => <path key={i} d={d(l.points)} fill="none" stroke="#000" data-layer={l.layer}
        strokeWidth={l.layer === 'part' ? 0.5 : l.layer === 'hidden' ? 0.25 : l.layer === 'frame' ? 0.35 : 0.18} strokeDasharray={l.hidden ? '2 1' : undefined} />)}
      {sheet.arrows.map((a, i) => <path key={`a${i}`} d={`${d(arrowPoints(a))}Z`} fill="#000" stroke="none" />)}
      {sheet.texts.map((t, i) => <text key={`t${i}`} x={t.at[0]} y={t.at[1]} fontSize={t.size} textAnchor={t.anchor} fill="#000" stroke="none" fontFamily="Inter, Arial, sans-serif"
        transform={t.turned ? `rotate(-90 ${t.at[0]} ${t.at[1]})` : undefined} data-layer={t.layer}>{t.text}</text>)}
    </svg>
  );
}

/** One size's tolerance, typed; under it what it comes to, or what holds when there is none. */
function ToleranceField({ name, size, value, general, onChange }: { name: string; size: number; value: string; general: string | undefined; onChange: (v: string) => void }) {
  const [text, setText] = useState<string | null>(null);
  const shown = text ?? value, wrong = !!shown.trim() && !readTolerance(shown, size), off = generalLimit(general, size);
  return (
    <label className="cad-field">
      <span>{name}</span>
      <input type="text" list="cad-fits" aria-label={`Tolerance of ${name}`} aria-invalid={wrong || undefined} placeholder={off ? `±${off}` : 'None'} value={shown} maxLength={24}
        onChange={(e) => { setText(e.target.value); if (!e.target.value.trim() || readTolerance(e.target.value, size)) onChange(e.target.value); }} onBlur={() => setText(null)} />
      {wrong ? <span className="cad-bad">Not a fit or a tolerance</span> : /^[A-Za-z]/.test(shown) && <span>{toleranceWords(shown, size).trim()}</span>}
    </label>
  );
}

/** The sheet's settings and what it holds; `null` where there is nothing to draw. */
export type Drawing = ReturnType<typeof useDrawing>;

/**
 * The part's drawing: its front, top and right views and a view from a corner on a sheet of a standard size, at a
 * standard scale, with its overall sizes and a title block. While `on` it follows the part (`text`) as it changes. The
 * views come from CAD's exact kernel, so curves are true and hidden edges are dashed.
 */
export function useDrawing({ on, text, path, title, tolerances }: { on: boolean; text: string | null; path: string | null; title: string; /** What the drawing asks for, kept in the part's file. */ tolerances: DrawingSetup | undefined }) {
  const [data, setData] = useState<CadDrawingData | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [sheetSize, setSheetSize] = useState<SheetSize>(() => sheetsFor(navigator.language)[0]!);
  const [projection, setProjection] = useState<Projection>('third');
  const [hidden, setHidden] = useState(true);
  const [places, setPlaces] = useState(true);
  const [scale, setScale] = useState<number | 'auto'>('auto');
  const drawn = useRef(false);
  // Another part starts with an empty sheet.
  useEffect(() => { drawn.current = false; setData(null); setFailed(null); }, [path]);
  useEffect(() => {
    if (!on) return undefined;
    if (!text) { drawn.current = false; setData(null); setFailed(null); return undefined; }
    const api = window.mobius.cad;
    if (!api?.drawing) { setFailed('Drawings need the desktop app.'); return undefined; }
    let live = true;
    // The first at once; then after a short rest, with the last one left up meanwhile.
    const wait = window.setTimeout(() => {
      void api.drawing!(text, path ?? undefined).then((got) => {
        if (!live) return;
        if (isNotesFailure(got)) { setData(null); setFailed(got.message); } else { drawn.current = true; setData(got.drawing); setFailed(null); }
      });
    }, drawn.current ? 300 : 0);
    return () => { live = false; window.clearTimeout(wait); };
  }, [on, text, path]);
  const date = useMemo(() => new Date().toISOString().slice(0, 10), [on]); // eslint-disable-line react-hooks/exhaustive-deps
  const sheet = useMemo(() => (data ? layOut(data, { sheet: sheetSize, projection, hidden, scale: scale === 'auto' ? undefined : scale, title, date, places, tolerances }) : null), [data, sheetSize, projection, hidden, scale, title, date, places, tolerances]);
  return { data, sheet, failed, busy: on && !!text && !data && !failed, sheetSize, setSheetSize, projection, setProjection, hidden, setHidden, places, setPlaces, scale, setScale };
}

/** How large the sheet is shown, 1 as large as fits. */
const ZOOMS = [1, 1.5, 2, 3, 4] as const;

/** The sheet where the 3D view stands, on the table it lies on. */
export function DrawingStage({ drawing: { sheet }, onRest }: { drawing: Drawing; /** A press beside the sheet or on it: nothing chosen. */ onRest: () => void }) {
  const [zoom, setZoom] = useState<number>(1);
  const step = (by: 1 | -1) => setZoom((z) => ZOOMS[Math.max(0, Math.min(ZOOMS.length - 1, ZOOMS.indexOf(z as (typeof ZOOMS)[number]) + by))]!);
  const table = useRef<HTMLDivElement>(null);
  // Ctrl and the wheel, as in a document; the listener is not passive, so the page itself does not zoom.
  useEffect(() => {
    const el = table.current;
    if (!el) return undefined;
    const wheel = (e: WheelEvent) => { if (!e.ctrlKey && !e.metaKey) return; e.preventDefault(); if (e.deltaY) step(e.deltaY < 0 ? 1 : -1); };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  }, []);
  return (
    <div className="cad-paper">
      <div className="cad-paper-table" ref={table} onPointerDown={onRest}>
        {sheet ? <div className="cad-paper-sheet" style={{ '--wide': sheet.w / sheet.h, '--zoom': zoom } as CSSProperties}><SheetSvg sheet={sheet} /></div> : <p className="muted" role="status">Drawing the views…</p>}
      </div>
      {sheet && <div className="cad-foot"><div className="cad-views glass-over" role="group" aria-label="Zoom">
        <button type="button" aria-label="Zoom out" title="Zoom out (Ctrl and the wheel)" disabled={zoom === 1} onClick={() => step(-1)}>−</button>
        <button type="button" title="See the whole sheet" aria-pressed={zoom === 1} onClick={() => setZoom(1)}>Fit</button>
        <button type="button" aria-label="Zoom in" title="Zoom in (Ctrl and the wheel)" disabled={zoom === ZOOMS[ZOOMS.length - 1]} onClick={() => step(1)}>+</button>
      </div></div>}
    </div>
  );
}

/** The drawing's settings, in the Inspector: the sheet, what is shown on it, its tolerances, and out of CAD with it. */
export function DrawingPanel({ drawing: d, path, tolerances, onTolerances, onCopy, say }: { drawing: Drawing; path: string | null; tolerances: DrawingSetup | undefined; onTolerances: (next: DrawingSetup) => void; onCopy: () => void; say: (words: string) => void }) {
  const { data, sheet } = d;
  const [printing, setPrinting] = useState(false);
  const sizes = useMemo(() => (data ? [{ key: 'width', name: 'Width', value: data.size[0] }, { key: 'depth', name: 'Depth', value: data.size[1] }, { key: 'height', name: 'Height', value: data.size[2] }, ...roundSizes(data).map((r) => ({ key: `d${r}`, name: 'Round', value: r }))].map((s) => ({ ...s, value: Math.round(s.value * 100) / 100 })) : []), [data]);
  const setSize = (key: string, value: string) => { const { [key]: _was, ...rest } = tolerances?.sizes ?? {}; onTolerances({ ...tolerances, sizes: value.trim() ? { ...rest, [key]: value.trim() } : rest }); };
  const save = async (kind: 'dxf' | 'svg') => {
    const api = window.mobius.cad;
    if (!sheet || !path || !api?.saveDrawing) return;
    const got = await api.saveDrawing(path, kind, kind === 'dxf' ? toDxf(sheet) : toSvg(sheet));
    say(isNotesFailure(got) ? got.message : `Saved ${got.name} with this part’s files.`);
  };
  const print = () => {
    setPrinting(true);
    window.setTimeout(() => { window.print(); setPrinting(false); }, 150);
  };
  if (!sheet) return (
    <div className="cad-inspector" aria-label="Drawing">
      <strong>Drawing</strong>
      {d.failed ? <p className="cad-bad" role="alert">{d.failed}</p> : <p className="muted">{d.busy ? 'Drawing the views…' : 'Add a shape, and its drawing shows here.'}</p>}
    </div>
  );
  return (
    <div className="cad-inspector" aria-label="Drawing">
      <strong>Drawing</strong>
      <Select<SheetSize> label="Sheet" value={d.sheetSize} onChange={d.setSheetSize} choices={sheetsFor(navigator.language).map((s) => ({ value: s, label: s }))} />
      <Select label="Scale" value={String(d.scale)} onChange={(v: string) => d.setScale(v === 'auto' ? 'auto' : Number(v))} choices={[{ value: 'auto', label: `Fit (${scaleWords(pickScale(data!.size, d.sheetSize))})` }, ...SCALES.map((k) => ({ value: String(k), label: scaleWords(k) }))]} />
      <Segmented<Projection> label="Projection" value={d.projection} onChange={d.setProjection} choices={[{ value: 'third', label: 'Third angle' }, { value: 'first', label: 'First angle' }]} />
      <Switch label="Hidden lines" checked={d.hidden} onChange={d.setHidden} />
      <Switch label="Hole places" checked={d.places} onChange={d.setPlaces} />
      {data?.problems.length ? <p className="cad-bad">{data.problems.length === 1 ? 'One shape is' : `${data.problems.length} shapes are`} left out: {data.problems[0]!.problem}</p> : null}
      <div className="cad-group" role="group" aria-label="Save the drawing">
        <strong>Save the drawing</strong>
        <div className="cad-row">
          <Button kind="primary" onClick={print}>Print or save as PDF…</Button>
          <Button onClick={onCopy}>Copy</Button>
          <Button onClick={() => void save('dxf')}>DXF</Button>
          <Button onClick={() => void save('svg')}>SVG</Button>
        </div>
      </div>
      <div className="cad-tolerances" role="group" aria-label="Tolerances">
        <strong>Tolerances</strong>
        <Select label="Everything not marked" value={tolerances?.general ?? ''} choices={GENERAL} onChange={(v) => onTolerances({ ...tolerances, general: v })} />
        <Select label="Surface" value={tolerances?.surface ?? ''} choices={[...SURFACES, ...(tolerances?.surface && !SURFACES.some((s) => s.value === tolerances.surface) ? [{ value: tolerances.surface, label: `Ra ${tolerances.surface}` }] : [])]} onChange={(v: string) => onTolerances({ ...tolerances, surface: v })} />
        <datalist id="cad-fits">{FITS.map((f) => <option key={f.fit} value={f.fit}>{f.says}</option>)}<option value="±0.1" /><option value="+0.2/0" /></datalist>
        {sizes.map((s) => <ToleranceField key={s.key} name={`${s.name === 'Round' ? '⌀' : `${s.name} `}${s.value}`} size={s.value} value={tolerances?.sizes?.[s.key] ?? ''} general={tolerances?.general} onChange={(v) => setSize(s.key, v)} />)}
        <p className="muted">A fit such as H7 or g6, ±0.1, or +0.2/0.</p>
      </div>
      {printing && createPortal(
        <div className="cad-print" aria-hidden="true">
          <style>{`@page { size: ${sheet.w}mm ${sheet.h}mm; margin: 0; }`}</style>
          <SheetSvg sheet={sheet} />
        </div>,
        document.body,
      )}
    </div>
  );
}
