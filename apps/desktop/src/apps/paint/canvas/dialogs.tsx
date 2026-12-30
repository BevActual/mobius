// Opening, sizing and exporting a picture.
import { useIn } from '../../../common/between/handing';
import { useState } from 'react';
import { Dialog, Button, TextField, Checkbox, type MenuEntry, Segmented, Select } from '../../../ui';
import { MAX_SIDE } from '../paint-doc';
import { readPsdFile, canvasLayers } from '../paint-psd';
import { type PaintState, type PaintLayer, blankCanvas, type PaintExportFormat } from '../usePaint';


export const ANCHORS: readonly [number, number, string][] = [[0, 0, 'Top left'], [0.5, 0, 'Top'], [1, 0, 'Top right'], [0, 0.5, 'Left'], [0.5, 0.5, 'Middle'], [1, 0.5, 'Right'], [0, 1, 'Bottom left'], [0.5, 1, 'Bottom'], [1, 1, 'Bottom right']];

/**
 * Canvas size (more or less room round the picture, kept where the anchor says) or Image size (the picture scaled,
 * its proportions kept unless unlinked).
 */
export function SizeDialog({ paint, kind, onClose }: { paint: PaintState; kind: 'canvas' | 'image'; onClose: () => void }) {
  const open = paint.open!;
  const [w, setW] = useState(String(open.width));
  const [h, setH] = useState(String(open.height));
  const [linked, setLinked] = useState(kind === 'image');
  const [anchor, setAnchor] = useState(4);
  // Pixel art scaled up stays blocky: each pixel a square, no blending.
  const [sharp, setSharp] = useState(false);
  const width = Math.round(Number(w)), height = Math.round(Number(h));
  const ok = width >= 1 && height >= 1 && width <= MAX_SIDE && height <= MAX_SIDE && (width !== open.width || height !== open.height);
  const setWidth = (v: string) => { const d = v.replace(/\D/g, ''); setW(d); if (linked && Number(d)) setH(String(Math.max(1, Math.round((Number(d) * open.height) / open.width)))); };
  const setHeight = (v: string) => { const d = v.replace(/\D/g, ''); setH(d); if (linked && Number(d)) setW(String(Math.max(1, Math.round((Number(d) * open.width) / open.height)))); };
  const apply = () => {
    if (!ok) return;
    onClose();
    if (kind === 'image') {
      const k = width / open.width, kh = height / open.height;
      paint.resizePicture('Image size', width, height, (g, from) => { g.imageSmoothingEnabled = !sharp; g.drawImage(from, 0, 0, width, height); }, (t) => ({ ...t, x: t.x * k, y: t.y * kh, size: Math.max(4, t.size * Math.min(k, kh)) }));
      return;
    }
    const [ax, ay] = ANCHORS[anchor]!;
    const ox = Math.round((width - open.width) * ax), oy = Math.round((height - open.height) * ay);
    paint.resizePicture('Canvas size', width, height, (g, from, isMask) => {
      // New room on a mask shows the layer, as the rest of the mask's white does.
      if (isMask) { g.fillRect(0, 0, width, height); g.clearRect(ox, oy, open.width, open.height); }
      g.drawImage(from, ox, oy);
    }, (t) => ({ ...t, x: t.x + ox, y: t.y + oy }));
  };
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }} title={kind === 'canvas' ? 'Canvas size' : 'Image size'} className="paint-new"
      actions={<><Button onClick={onClose}>Cancel</Button><Button kind="primary" disabled={!ok} onClick={apply}>{kind === 'canvas' ? 'Change size' : 'Resize'}</Button></>}>
      <p className="paint-size-now">Now {open.width} × {open.height} px</p>
      <div className="paint-new-size">
        <TextField label="Width" unit="px" inputMode="numeric" value={w} autoFocus onFocus={(e) => e.currentTarget.select()} onChange={setWidth} error={width > MAX_SIDE ? 'At most 8192.' : undefined} />
        <TextField label="Height" unit="px" inputMode="numeric" value={h} onChange={setHeight} error={height > MAX_SIDE ? 'At most 8192.' : undefined} />
      </div>
      <Checkbox label="Keep proportions" checked={linked} onChange={setLinked} />
      {kind === 'image' && <Checkbox label="Keep pixels sharp" checked={sharp} onChange={setSharp} />}
      {kind === 'canvas' && (
        <div className="paint-anchor" role="radiogroup" aria-label="Anchor">
          {ANCHORS.map(([, , name], i) => <button key={name} type="button" role="radio" aria-checked={anchor === i} aria-label={name} title={name} className="paint-anchor-cell" onClick={() => setAnchor(i)} />)}
        </div>
      )}
    </Dialog>
  );
}

/** What drawing on a mouth changes besides the one seen. */
export function usedOn(layers: readonly PaintLayer[], canvas: HTMLCanvasElement): string {
  const n = layers.filter((l) => l.cel && l.canvas === canvas).length;
  return n === 0 ? 'A mouth, not on any frame yet' : n === 1 ? 'Used once' : `Used ${n} times: a change shows on all of them`;
}

/** Opens a .psd (with its layers) or a PNG, JPEG or WebP (as one layer) as a new picture. */
export async function openFile(paint: PaintState, file: File): Promise<void> {
  const name = file.name.replace(/\.[^.]+$/, '') || 'Opened picture';
  try {
    if (/\.psd$/i.test(file.name)) {
      const pic = await readPsdFile(await file.arrayBuffer());
      await paint.createFromLayers(name, pic.width, pic.height, canvasLayers(pic));
      return;
    }
    const bmp = await createImageBitmap(file).catch(() => { throw new Error('That file is not a picture Paint can open.'); });
    if (bmp.width > MAX_SIDE || bmp.height > MAX_SIDE) throw new Error(`That picture is ${bmp.width} × ${bmp.height}; Paint opens pictures up to ${MAX_SIDE} on a side.`);
    const c = blankCanvas(bmp.width, bmp.height);
    c.getContext('2d')!.drawImage(bmp, 0, 0);
    bmp.close();
    await paint.createFrom(name, c, undefined, 'Background');
  } catch (e) {
    paint.setMessage((e as Error).message);
  }
}

/** The Canvas menu's picture rows: new, open, and export. */
export const fileEntries = (paint: PaintState, onNew: () => void, onOpen: () => void, onExport?: () => void): MenuEntry[] => [
  { label: 'New picture…', keys: 'Ctrl+N', run: onNew },
  { label: 'Open PSD or image…', keys: 'Ctrl+O', run: onOpen },
  // Opened from Photo (Edit in Paint): kept beside that photo, over what was saved there before.
  ...(paint.open?.source ? [{ label: 'Save back to Photo', keys: 'Ctrl+S', separated: true, run: () => void paint.saveBack() }] : []),
  ...(onExport ? [{ label: 'Export…', disabled: !paint.open, separated: true, run: onExport }] : []),
  { label: 'Use in…', disabled: !paint.open, separated: true, run: () => { const p = paint.parcel(); if (p) useIn([p]); } },
  { label: 'Export as PNG to Photo', disabled: !paint.open, run: () => void paint.exportPicture('png') },
  { label: 'Export as JPEG to Photo', disabled: !paint.open, run: () => void paint.exportPicture('jpg') },
  { label: 'Save as Photoshop (.psd)', disabled: !paint.open, run: () => void paint.exportPsd() },
];

export const EXPORT_KEY = 'mobius.paint.export';
export const EXPORT_FORMATS: readonly { value: PaintExportFormat; label: string }[] = [{ value: 'png', label: 'PNG' }, { value: 'jpg', label: 'JPEG' }, { value: 'webp', label: 'WebP' }];
export const EXPORT_SCALES = ['0.25', '0.5', '1', '2'] as const;
/** Export As, as Photoshop's: the kind of picture, its size, and whether it goes to Photo or to a file in Exports. */
export function ExportDialog({ paint, onClose }: { paint: PaintState; onClose: () => void }) {
  const open = paint.open!;
  const was = (() => { try { return JSON.parse(localStorage.getItem(EXPORT_KEY) ?? '{}') as { format?: string; scale?: string; to?: string }; } catch { return {}; } })();
  const [format, setFormat] = useState<PaintExportFormat>(EXPORT_FORMATS.some((f) => f.value === was.format) ? was.format as PaintExportFormat : 'png');
  const [scale, setScale] = useState<(typeof EXPORT_SCALES)[number]>(EXPORT_SCALES.includes(was.scale as never) ? was.scale as (typeof EXPORT_SCALES)[number] : '1');
  const [to, setTo] = useState<'photo' | 'file'>(was.to === 'file' ? 'file' : 'photo');
  const [busy, setBusy] = useState(false);
  const size = (x: string) => `${Math.max(1, Math.round(open.width * +x))} × ${Math.max(1, Math.round(open.height * +x))}`;
  const go = async () => {
    localStorage.setItem(EXPORT_KEY, JSON.stringify({ format, scale, to }));
    setBusy(true);
    const done = await paint.exportPicture(format, { scale: +scale, to });
    setBusy(false);
    if (done) onClose();
  };
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }} title="Export" description="The picture flattened, its layers merged."
      actions={<><Button onClick={onClose}>Cancel</Button><Button kind="primary" disabled={busy} onClick={() => void go()}>{busy ? 'Exporting…' : 'Export'}</Button></>}>
      <div className="paint-export">
        <div className="paint-export-row"><span>Format</span><Segmented<PaintExportFormat> label="Format" wide value={format} onChange={setFormat} choices={EXPORT_FORMATS} /></div>
        <Select label="Size" value={scale} onChange={setScale} choices={EXPORT_SCALES.map((x) => ({ value: x, label: `${+x * 100}% (${size(x)} px)` }))} />
        <div className="paint-export-row"><span>Save to</span><Segmented<'photo' | 'file'> label="Save to" wide value={to} onChange={setTo} choices={[{ value: 'photo', label: 'Photo' }, { value: 'file', label: 'A file in Exports' }]} /></div>
        {format === 'jpg' && <p className="paint-size-now">JPEG has no see-through parts: they come out white.</p>}
      </div>
    </Dialog>
  );
}
