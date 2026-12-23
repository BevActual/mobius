import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { isNotesFailure, type CadDrawingData } from '@mobius/shared';
import { Button, Dialog, Segmented, Switch } from './ui';
import { SCALES, arrowPoints, layOut, pickScale, scaleWords, toDxf, toSvg, type Projection, type Sheet, type SheetSize } from './cad-drawing';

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

/**
 * Make a drawing: the part's front, top and right views and a view from a corner on an A4 or A3 sheet, at a standard
 * scale, with its overall sizes and a title block. Saved as DXF or SVG beside the part, or printed (and so saved as
 * PDF). The views come from CAD's exact kernel, so curves are true and hidden edges are dashed.
 */
export function DrawingDialog({ open, onOpenChange, text, path, title, onSaved }: {
  open: boolean; onOpenChange: (o: boolean) => void; text: string; path: string | null; title: string; onSaved: (words: string) => void;
}) {
  const [data, setData] = useState<CadDrawingData | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [sheetSize, setSheetSize] = useState<SheetSize>('A4');
  const [projection, setProjection] = useState<Projection>('third');
  const [hidden, setHidden] = useState(true);
  const [scale, setScale] = useState<number | 'auto'>('auto');
  const [printing, setPrinting] = useState(false);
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
  const sheet = useMemo(() => (data ? layOut(data, { sheet: sheetSize, projection, hidden, scale: scale === 'auto' ? undefined : scale, title, date }) : null), [data, sheetSize, projection, hidden, scale, title, date]);
  const fits = data ? pickScale(data.size, sheetSize) : 1;
  const save = async (kind: 'dxf' | 'svg') => {
    const api = window.mobius.cad;
    if (!sheet || !path || !api?.saveDrawing) return;
    const got = await api.saveDrawing(path, kind, kind === 'dxf' ? toDxf(sheet) : toSvg(sheet));
    onSaved(isNotesFailure(got) ? got.message : `Saved ${got.name} with this part’s files.`);
  };
  const print = () => {
    setPrinting(true);
    window.setTimeout(() => { window.print(); setPrinting(false); }, 150);
  };
  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange} wide className="cad-drawing-dialog" title="Drawing"
        description="The part from the front, top and right, and from a corner, with its sizes: to print, or to open in another CAD app."
        actions={<>
          <Button kind="quiet" disabled={!sheet} onClick={() => void save('svg')}>Save as SVG</Button>
          <Button disabled={!sheet} onClick={() => void save('dxf')}>Save as DXF</Button>
          <Button kind="primary" disabled={!sheet} onClick={print}>Print or save as PDF…</Button>
        </>}>
        <div className="cad-drawing">
          <div className="cad-drawing-options">
            <Segmented<SheetSize> label="Sheet" value={sheetSize} onChange={setSheetSize} choices={[{ value: 'A4', label: 'A4' }, { value: 'A3', label: 'A3' }]} />
            <Segmented<Projection> label="Projection" value={projection} onChange={setProjection} choices={[{ value: 'third', label: 'Third angle' }, { value: 'first', label: 'First angle' }]} />
            <label className="cad-field cad-drawing-scale">
              <span>Scale</span>
              <select aria-label="Scale" value={scale === 'auto' ? 'auto' : String(scale)} onChange={(e) => setScale(e.target.value === 'auto' ? 'auto' : Number(e.target.value))}>
                <option value="auto">Fit ({scaleWords(fits)})</option>
                {SCALES.map((k) => <option key={k} value={String(k)}>{scaleWords(k)}</option>)}
              </select>
            </label>
            <Switch label="Hidden lines" checked={hidden} onChange={setHidden} />
          </div>
          {sheet ? <div className="cad-drawing-page" style={{ aspectRatio: `${sheet.w} / ${sheet.h}` }}><SheetSvg sheet={sheet} className="cad-drawing-sheet" /></div>
            : <p className={failed ? 'cad-bad' : 'muted'} role={failed ? 'alert' : 'status'}>{failed ?? 'Drawing the views…'}</p>}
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
