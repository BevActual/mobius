import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { isNotesFailure, type CadDrawingData } from '@mobius/shared';
import type { DrawingSetup } from './cad-format';
import { FITS, GENERAL, SURFACES, generalLimit, readTolerance, toleranceWords } from './cad-tolerance';
import { copyPicture, svgPicture } from './copy-picture';
import { Button, Dialog, Segmented, Select, Switch } from '../../ui';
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

/**
 * Make a drawing: the part's front, top and right views and a view from a corner on a sheet of a standard size, at
 * a standard scale, with its overall sizes and a title block. Copied as a picture, saved as DXF or SVG beside the part, or printed (and so saved as
 * PDF). The views come from CAD's exact kernel, so curves are true and hidden edges are dashed.
 */
export function DrawingDialog({ open, onOpenChange, text, path, title, tolerances, onTolerances }: {
  open: boolean; onOpenChange: (o: boolean) => void; text: string; path: string | null; title: string;
  /** What the drawing asks for, kept in the part's file. */
  tolerances: DrawingSetup | undefined; onTolerances: (next: DrawingSetup) => void;
}) {
  const [data, setData] = useState<CadDrawingData | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [sheetSize, setSheetSize] = useState<SheetSize>(() => sheetsFor(navigator.language)[0]!);
  const [projection, setProjection] = useState<Projection>('third');
  const [hidden, setHidden] = useState(true);
  const [places, setPlaces] = useState(true);
  const [scale, setScale] = useState<number | 'auto'>('auto');
  const [printing, setPrinting] = useState(false);
  /** What came of saving or copying, said in the window itself. */
  const [said, setSaid] = useState('');
  useEffect(() => {
    if (!open) return undefined;
    let live = true;
    setData(null);
    setFailed(null);
    const api = window.mobius.cad;
    if (!api?.drawing) { setFailed('Drawings need the desktop app.'); return undefined; }
    void api.drawing(text, path ?? undefined).then((got) => { if (!live) return; if (isNotesFailure(got)) setFailed(got.message); else setData(got.drawing); });
    return () => { live = false; };
  }, [open, text, path]);
  const date = useMemo(() => new Date().toISOString().slice(0, 10), [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const sheet = useMemo(() => (data ? layOut(data, { sheet: sheetSize, projection, hidden, scale: scale === 'auto' ? undefined : scale, title, date, places, tolerances }) : null), [data, sheetSize, projection, hidden, scale, title, date, places, tolerances]);
  const sizes = useMemo(() => (data ? [{ key: 'width', name: 'Width', value: data.size[0] }, { key: 'depth', name: 'Depth', value: data.size[1] }, { key: 'height', name: 'Height', value: data.size[2] }, ...roundSizes(data).map((d) => ({ key: `d${d}`, name: 'Round', value: d }))].map((s) => ({ ...s, value: Math.round(s.value * 100) / 100 })) : []), [data]);
  const setSize = (key: string, value: string) => { const { [key]: _was, ...rest } = tolerances?.sizes ?? {}; onTolerances({ ...tolerances, sizes: value.trim() ? { ...rest, [key]: value.trim() } : rest }); };
  const fits = data ? pickScale(data.size, sheetSize) : 1;
  const save = async (kind: 'dxf' | 'svg') => {
    const api = window.mobius.cad;
    if (!sheet || !path || !api?.saveDrawing) return;
    const got = await api.saveDrawing(path, kind, kind === 'dxf' ? toDxf(sheet) : toSvg(sheet));
    setSaid(isNotesFailure(got) ? got.message : `Saved ${got.name} with this part’s files.`);
  };
  const copy = () => { if (sheet) void copyPicture(svgPicture(toSvg(sheet), sheet)).then((ok) => setSaid(ok ? 'Drawing copied, ready to paste on a slide or in a doc.' : 'The drawing could not be copied. Save it as SVG instead.')); };
  const print = () => {
    setPrinting(true);
    window.setTimeout(() => { window.print(); setPrinting(false); }, 150);
  };
  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange} wide className="cad-drawing-dialog" title="Drawing"
        description="The part from the front, top and right, and from a corner, with its sizes: to print, or to open in another CAD app."
        actions={<>
          <Button kind="quiet" disabled={!sheet} onClick={copy}>Copy as a picture</Button>
          <Button kind="quiet" disabled={!sheet} onClick={() => void save('svg')}>Save as SVG</Button>
          <Button disabled={!sheet} onClick={() => void save('dxf')}>Save as DXF</Button>
          <Button kind="primary" disabled={!sheet} onClick={print}>Print or save as PDF…</Button>
        </>}>
        <div className="cad-drawing">
          <div className="cad-drawing-options">
            <Segmented<SheetSize> label="Sheet" value={sheetSize} onChange={setSheetSize} choices={sheetsFor(navigator.language).map((s) => ({ value: s, label: s }))} />
            <Segmented<Projection> label="Projection" value={projection} onChange={setProjection} choices={[{ value: 'third', label: 'Third angle' }, { value: 'first', label: 'First angle' }]} />
            <label className="cad-field cad-drawing-scale">
              <span>Scale</span>
              <select aria-label="Scale" value={scale === 'auto' ? 'auto' : String(scale)} onChange={(e) => setScale(e.target.value === 'auto' ? 'auto' : Number(e.target.value))}>
                <option value="auto">Fit ({scaleWords(fits)})</option>
                {SCALES.map((k) => <option key={k} value={String(k)}>{scaleWords(k)}</option>)}
              </select>
            </label>
            <Switch label="Hidden lines" checked={hidden} onChange={setHidden} />
            <Switch label="Hole places" checked={places} onChange={setPlaces} />
          </div>
          <div className="cad-drawing-work">
          {sheet ? <div className="cad-drawing-page" style={{ aspectRatio: `${sheet.w} / ${sheet.h}` }}><SheetSvg sheet={sheet} className="cad-drawing-sheet" /></div>
            : <p className={failed ? 'cad-bad' : 'muted'} role={failed ? 'alert' : 'status'}>{failed ?? 'Drawing the views…'}</p>}
          {sheet && <div className="cad-tolerances" role="group" aria-label="Tolerances">
            <strong>Tolerances</strong>
            <Select label="Everything not marked" value={tolerances?.general ?? ''} choices={GENERAL} onChange={(v) => onTolerances({ ...tolerances, general: v })} />
            <Select label="Surface" value={tolerances?.surface ?? ''} choices={[...SURFACES, ...(tolerances?.surface && !SURFACES.some((s) => s.value === tolerances.surface) ? [{ value: tolerances.surface, label: `Ra ${tolerances.surface}` }] : [])]} onChange={(v: string) => onTolerances({ ...tolerances, surface: v })} />
            <datalist id="cad-fits">{FITS.map((f) => <option key={f.fit} value={f.fit}>{f.says}</option>)}<option value="±0.1" /><option value="+0.2/0" /></datalist>
            {sizes.map((s) => <ToleranceField key={s.key} name={`${s.name === 'Round' ? '⌀' : `${s.name} `}${s.value}`} size={s.value} value={tolerances?.sizes?.[s.key] ?? ''} general={tolerances?.general} onChange={(v) => setSize(s.key, v)} />)}
            <p className="muted">A fit such as H7 or g6, ±0.1, or +0.2/0.</p>
          </div>}
          </div>
          <p className="muted cad-drawing-said" role="status">{said}</p>
          {data?.problems.length ? <p className="cad-bad">{data.problems.length === 1 ? 'One shape is' : `${data.problems.length} shapes are`} left out: {data.problems[0]!.problem}</p> : null}
        </div>
      </Dialog>
      {printing && sheet && createPortal(
        <div className="cad-print" aria-hidden="true">
          <style>{`@page { size: ${sheet.w}mm ${sheet.h}mm; margin: 0; }`}</style>
          <SheetSvg sheet={sheet} />
        </div>,
        document.body,
      )}
    </>
  );
}
