import { useRef, useState } from 'react';
import { Button, Slider } from '../../ui';
import type { Home } from './rooms-format';
import { FURNITURE, toneColour, turned, type Piece } from './rooms-furniture';
import { FOOT, roomsUnits, sizeWords } from './rooms-plan';
import { WALKS, roomToPass } from './rooms-space';
import { Num } from './RoomsFields';

export const PIECE_COLOURS = [
  ['#a0784f', 'Oak'], ['#6f4e37', 'Walnut'], ['#d8cfc2', 'Linen'], ['#f2f2f2', 'White'], ['#7d8794', 'Slate blue'], ['#3f4a5a', 'Navy'], ['#8c5a4a', 'Brick'], ['#5b6b4f', 'Olive'],
] as const;
const TICK = <svg viewBox="0 0 20 20" aria-hidden="true"><path d="m4.500 10.500 3.500 3.500 7.500-8" /></svg>;
const NARROW = <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 4v12M16 4v12M6.500 10h7M8.500 8l-2 2 2 2M11.500 8l2 2-2 2" /></svg>;
const FOLD = <svg viewBox="0 0 12 12" aria-hidden="true"><path d="M4.500 3l3 3-3 3" /></svg>;
/** Whether the exact sizes are open: it stays as it was left for the next piece. */
let sizesOpen = false;

/** What stands beside a chosen piece with the Desk on: its size in words, its color, how wide it is and the room left round it. The exact numbers are one press down. */
export function PieceCard({ f, home, onEdit, onDelete }: { f: Piece; home: Home; onEdit: (fn: (f: Piece) => void, live?: boolean) => void; onDelete: () => void }) {
  const t = FURNITURE[f.kind], colour = toneColour(f), listed = PIECE_COLOURS.some(([c]) => c === colour);
  const [open, setOpen] = useState(sizesOpen);
  const way = roomToPass(home, f);
  // The slider goes by the inch or the centimetre, from well under the usual size to well over it.
  const unit = roomsUnits() === 'imperial' ? FOOT / 12 : 0.01, inUnits = (m: number) => Math.round(m / unit);
  const least = Math.max(1, Math.min(inUnits(t.w * 0.4), inUnits(f.w))), most = Math.max(inUnits(t.w * 1.8), inUnits(f.w));
  const pending = useRef<number | null>(null);
  const width = (v: number, live?: boolean) => onEdit((x) => { x.w = Math.round(v * unit * 1e4) / 1e4; }, live);
  const settle = () => { if (pending.current === null) return; const v = pending.current; pending.current = null; width(v); };
  // The slider's ends stay where they were while it is dragged.
  const ends = useRef({ id: '', least, most });
  if (ends.current.id !== f.id || pending.current === null) ends.current = { id: f.id, least, most };
  return (
    <div className="rooms-inspector rooms-card" aria-label={`This ${t.name.toLowerCase()}`}>
      <strong data-own-name>{t.name}</strong>
      <p className="rooms-size">{sizeWords(f.w)} wide, {sizeWords(f.d)} deep</p>
      <div className="rooms-swatches" role="group" aria-label="Color">
        {PIECE_COLOURS.map(([c, name]) => <button key={c} type="button" className="rooms-swatch" style={{ background: c }} aria-label={name} title={name} aria-pressed={colour === c} onClick={() => onEdit((x) => { x.colour = c; })} />)}
        <span className="rooms-own-colour" data-in-use={!listed || undefined} title="Another color"><input type="color" aria-label="Another color" value={colour} onChange={(e) => onEdit((x) => { x.colour = e.target.value; })} /></span>
      </div>
      <div onPointerUp={settle} onKeyUp={settle} onBlur={settle} onDoubleClick={settle}>
        <Slider key={f.id} label="Width" value={inUnits(f.w)} min={ends.current.least} max={ends.current.most} step={1} reset={inUnits(t.w)} format={(v) => sizeWords(v * unit)} onChange={(v) => { pending.current = v; width(v, true); }} />
      </div>
      {way !== null && <p className="rooms-way" role="status" data-tight={way < WALKS || undefined} title="Measured on the plan, to the nearest wall or furniture">
        {way < WALKS ? NARROW : TICK}<span>{way < 0.05 ? 'No room to walk past' : `${way < WALKS ? 'Only ' : ''}${sizeWords(way)} left to walk past`}</span>
      </p>}
      <div className="rooms-more">
        <button type="button" aria-expanded={open} onClick={() => { sizesOpen = !open; setOpen(!open); }}>{FOLD}Exact sizes</button>
        <button type="button" title="Turn a quarter (R)" onClick={() => onEdit((x) => { x.turn = turned(x.turn, 90); })}>Turn</button>
        <button type="button" data-danger title="Delete (Del)" onClick={onDelete}>Delete</button>
      </div>
      {open && <div className="rooms-group">
        <Num label="Exact width" value={f.w} min={0.05} max={20} onChange={(v, live) => onEdit((x) => { x.w = v; }, live)} />
        <Num label="Depth" value={f.d} min={0.05} max={20} onChange={(v, live) => onEdit((x) => { x.d = v; }, live)} />
        <Num label="Height" value={f.h} min={0.005} max={10} onChange={(v, live) => onEdit((x) => { x.h = v; }, live)} />
        <Num label="Turned" value={f.turn} step={15} min={-360} max={720} unit="°" onChange={(v, live) => onEdit((x) => { x.turn = turned(v, 0); }, live)} />
        <div className="rooms-row"><Button onClick={() => onEdit((x) => { x.w = t.w; x.d = t.d; x.h = t.h; delete x.colour; })}>Usual size and color</Button></div>
      </div>}
    </div>
  );
}
