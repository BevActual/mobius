import { useEffect, useMemo, useRef, useState } from 'react';
import type { Recording } from '@mobius/shared';
import { besideEachOther, differences, placesWords, type Patch } from './compare-shots';
import { sideOf } from './markup';
import { recordingPicture, shotFile, type RecorderState } from './recorder-state';
import { Button, Dialog, Segmented, Switch } from '../../ui';

/** What two pictures are looked at in to find their differences: no longer than this, as more says nothing new. */
const LOOKED_AT = 1600;
type Way = 'over' | 'beside';

/** The screenshot to compare one with. */
export function ChooseOther({ r, rec, cover, onClose, onChoose }: { r: RecorderState; rec: Recording; cover: (rec: Recording) => React.ReactNode; onClose: () => void; onChoose: (other: string) => void }) {
  const others = r.all.filter((x) => x.kind === 'screenshot' && x.name !== rec.name);
  return (
    <Dialog open onOpenChange={(on) => { if (!on) onClose(); }} title="Compare with" wide className="rec-choose" actions={<Button onClick={onClose}>Cancel</Button>}>
      {others.length ? <ul className="rec-others">{others.map((x) => <li key={x.name}><button type="button" onClick={() => onChoose(x.name)}>{cover(x)}<b>{x.name}</b></button></li>)}</ul>
        : <p className="rec-none">There is no other screenshot yet. Take another one, then compare the two.</p>}
    </Dialog>
  );
}

function useShot(rec: Recording): HTMLImageElement | null {
  const [picture, setPicture] = useState<HTMLImageElement | null>(null);
  const file = shotFile(rec), stamp = JSON.stringify(rec.about.marks ?? '');
  useEffect(() => {
    let live = true;
    setPicture(null);
    void recordingPicture(rec.name, file, stamp).then((src) => {
      if (!src) return;
      const img = new Image();
      img.onload = () => { if (live) setPicture(img); };
      img.src = src;
    });
    return () => { live = false; };
  }, [rec.name, file, stamp]);
  return picture;
}

/** The pixels of a picture, made smaller first if it is big. */
function pixelsOf(img: HTMLImageElement): ImageData {
  const by = Math.min(1, LOOKED_AT / sideOf(img.naturalWidth, img.naturalHeight));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(img.naturalWidth * by));
  c.height = Math.max(1, Math.round(img.naturalHeight * by));
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(img, 0, 0, c.width, c.height);
  return g.getImageData(0, 0, c.width, c.height);
}

/** Two screenshots compared: one over the other with an edge to drag, or side by side, with what changed outlined. */
export function CompareShots({ r, first, second, onClose }: { r: RecorderState; first: Recording; second: Recording; onClose: () => void }) {
  const [swapped, setSwapped] = useState(false);
  const [way, setWay] = useState<Way>('over');
  const [outlined, setOutlined] = useState(true);
  const [edge, setEdge] = useState(0.5);
  const one = useShot(first), two = useShot(second);
  const a = swapped ? two : one, b = swapped ? one : two;
  const left = swapped ? second : first, right = swapped ? first : second;
  const alike = !!a && !!b && a.naturalWidth === b.naturalWidth && a.naturalHeight === b.naturalHeight;
  // The same whichever is at the left.
  const places = useMemo(() => (one && two && alike ? differences(pixelsOf(one), pixelsOf(two)) : null), [one, two, alike]);
  const shown = outlined ? places ?? [] : [];
  const stage = useRef<HTMLDivElement>(null);
  useEffect(() => { stage.current?.focus(); }, []);
  const over = useRef<HTMLDivElement>(null);
  const drag = (e: { clientX: number }) => { const at = over.current!.getBoundingClientRect(); setEdge(Math.min(1, Math.max(0, (e.clientX - at.left) / at.width))); };
  const outlines = (list: readonly Patch[]) => list.map((p, i) => <i key={i} className="rec-differs" aria-hidden="true" style={{ left: `${p.x * 100}%`, top: `${p.y * 100}%`, width: `${p.w * 100}%`, height: `${p.h * 100}%` }} />);
  const keep = async () => {
    if (!a || !b) return;
    const size = besideEachOther({ width: a.naturalWidth, height: a.naturalHeight }, { width: b.naturalWidth, height: b.naturalHeight });
    const canvas = document.createElement('canvas');
    canvas.width = size.width;
    canvas.height = size.height;
    const g = canvas.getContext('2d')!;
    g.fillStyle = '#fff';
    g.fillRect(0, 0, size.width, size.height);
    for (const [img, at] of [[a, size.a], [b, size.b]] as const) {
      g.drawImage(img, at.x, at.y, at.w, at.h);
      g.strokeStyle = '#e5484d';
      g.lineWidth = Math.max(2, sideOf(at.w, at.h) / 500);
      for (const p of shown) g.strokeRect(at.x + p.x * at.w, at.y + p.y * at.h, p.w * at.w, p.h * at.h);
    }
    onClose();
    await r.keepCanvas(canvas, `${left.name} and ${right.name}`.slice(0, 120));
  };
  const both = a && b;
  return (
    <>
      <div className="rec-main" onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); onClose(); } }}>
        <div className="rec-stage" ref={stage} data-long={both && sideOf(a.naturalWidth, a.naturalHeight) < a.naturalHeight ? true : undefined} data-beside={way === 'beside' || undefined} tabIndex={-1} role="group" aria-label="Two screenshots compared">
          {both && way === 'over' && (
            <div className="rec-shot rec-over" ref={over} style={{ '--ratio': a.naturalWidth / a.naturalHeight, '--own': `${a.naturalWidth}px`, '--edge': `${edge * 100}%` } as React.CSSProperties}
              onPointerDown={(e) => { if (e.button !== 0) return; e.currentTarget.setPointerCapture(e.pointerId); drag(e); }} onPointerMove={(e) => { if (e.currentTarget.hasPointerCapture(e.pointerId)) drag(e); }}>
              <img src={b.src} alt={right.name} draggable={false} />
              <img src={a.src} alt={left.name} draggable={false} data-over />
              {outlines(shown)}
              <div className="rec-edge" role="slider" tabIndex={0} aria-label="Where one picture gives way to the other" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(edge * 100)}
                onKeyDown={(e) => { const by = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0; if (by) { e.preventDefault(); setEdge((n) => Math.min(1, Math.max(0, n + by * (e.shiftKey ? 0.1 : 0.01)))); } }} />
            </div>
          )}
          {both && way === 'beside' && [[a, left], [b, right]].map((x) => { const [img, rec] = x as [HTMLImageElement, Recording]; return (
            <figure key={rec.name}><div className="rec-over" style={{ aspectRatio: `${img.naturalWidth} / ${img.naturalHeight}` }}><img src={img.src} alt={rec.name} draggable={false} />{outlines(shown)}</div></figure>
          ); })}
        </div>
      </div>
      <aside className="rec-side-panel" aria-label="Compare">
        <h2>Compare</h2>
        <Segmented<Way> label="How they are shown" wide value={way} onChange={setWay} choices={[{ value: 'over', label: 'Overlaid' }, { value: 'beside', label: 'Side by side' }]} />
        <dl className="rec-pair"><dt>Left</dt><dd>{left.name}</dd><dt>Right</dt><dd>{right.name}</dd></dl>
        <button type="button" className="rec-link" onClick={() => setSwapped((s) => !s)}>Swap them</button>
        <div className="rec-switches"><Switch label="Outline what changed" detail={!both ? 'Looking' : places ? placesWords(places.length) : 'Only for two of the same size'} disabled={!places?.length} checked={outlined && !!places?.length} onChange={setOutlined} /></div>
        <div className="rec-compare-end"><Button kind="primary" disabled={!both} onClick={() => void keep()}>Keep side by side</Button><Button kind="quiet" onClick={onClose}>Done</Button></div>
      </aside>
    </>
  );
}
