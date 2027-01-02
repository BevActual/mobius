/** What is on the screen while one plays: each piece over the game where it will be, dragged to another edge, and its card. */
import { useRef, useState } from 'react';
import { BAR_ICONS, Button, Colors, FootTools, Select, Switch, TextField, ValueRow, barIcon } from '../../ui';
import { keyName, type Game } from './play-format';
import { CORNERS, PIECE_COLOURS, barId, barsFor, canOf, countsIn, featTitle, newPiece, pieceName, screenOf, type Corner, type Piece, type PieceName } from './play-fight';
import { Pick } from './PlayPanels';

const HEART = <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 16.500C4.500 12.500 2.500 10 2.500 7.300 2.500 5 4.200 3.500 6.200 3.500c1.600 0 3 .9 3.800 2.300.8-1.400 2.200-2.300 3.800-2.300 2 0 3.700 1.500 3.700 3.800 0 2.700-2 5.200-7.500 9.200z" /></svg>;
const ADD: readonly { id: PieceName; label: string; title: string; icon: React.ReactNode }[] = [
  { id: 'hearts', label: 'Hearts', title: 'Hearts: how many you have left', icon: barIcon('M10 16C5 12.300 3 10 3 7.400 3 5.300 4.500 4 6.300 4c1.500 0 2.900.800 3.700 2.200C10.800 4.800 12.200 4 13.700 4 15.500 4 17 5.300 17 7.400c0 2.600-2 4.900-7 8.600z') },
  { id: 'bar', label: 'Bar', title: 'Bar: somebody’s hearts, how long something rests, or how far a count is', icon: barIcon('M3 8.500h14v3H3zM3 10h7') },
  { id: 'number', label: 'Number', title: 'Number: something that is counted', icon: barIcon('M8 4 6 16M14 4l-2 12M4 8h12.500M3.500 12H16') },
  { id: 'words', label: 'Words', title: 'Words: what to do, or a count with words round it', icon: barIcon('M4.500 6V4.500h11V6M10 4.500v11M8 15.500h4') },
  { id: 'button', label: 'Button', title: 'Button: does what a key does, for a touch screen too', icon: barIcon('M10 4a6 6 0 1 0 0 12 6 6 0 0 0 0-12M10 7.500a2.500 2.500 0 1 0 0 5 2.500 2.500 0 0 0 0-5') },
  { id: 'map', label: 'Small map', title: 'Small map: who is round you', icon: barIcon('M3.500 5.500 8 4l4.500 1.500L17 4v10.500L12.500 16 8 14.500 3.500 16zM8 4v10.500M12.500 5.500V16') },
];
/** The eight places, as a grid of three by three without its middle. */
const PLACE: Record<Corner, [number, number]> = { 'top left': [0, 0], top: [1, 0], 'top right': [2, 0], left: [0, 1], right: [2, 1], 'bottom left': [0, 2], bottom: [1, 2], 'bottom right': [2, 2] };

export function PlayScreen({ game: g, chosen, top, onChoose, onPieces, onSaid }: { game: Game; chosen: number | null; /** How much of it lies under the bar. */ top: number; onChoose: (n: number | null) => void; onPieces: (pieces: readonly Piece[]) => void; /** Why something can't be added. */ onSaid: (words: string) => void }) {
  const all = screenOf(g), box = useRef<HTMLDivElement>(null), [drag, setDrag] = useState<{ n: number; to: Corner; by: [number, number] } | null>(null), from = useRef<{ n: number; x: number; y: number } | null>(null);
  const over = (x: number, y: number): Corner => {
    const b = box.current!.getBoundingClientRect(), i = Math.min(2, Math.max(0, Math.floor(((x - b.left) / b.width) * 3))), j = Math.min(2, Math.max(0, Math.floor(((y - b.top) / b.height) * 3)));
    return (Object.entries(PLACE) as [Corner, [number, number]][]).find(([, [a, c]]) => a === i && c === j)?.[0] ?? ((y - b.top) / b.height < 0.5 ? 'top' : 'bottom');
  };
  const add = (id: PieceName) => { const p = newPiece(g, id); if (typeof p === 'string') onSaid(p); else { onPieces([...all, p]); onChoose(all.length); } };
  const look = (p: Piece) => {
    const s = p.show;
    if (s === 'hearts') return <span className="play-hearts">{Array.from({ length: Math.min(g.file.hearts ?? 3, 12) }, (_, i) => <i key={i}>{HEART}</i>)}</span>;
    if (s === 'map') return <span className="play-small-map"><i /><i /><i /><b /></span>;
    if ('bar' in s) return <span className="play-bar" data-long={['top', 'bottom'].includes(p.at ?? '') || undefined}>{p.name && <span><b>{p.name}</b>{'rest' in s.bar && <em>Ready</em>}</span>}<i><u style={{ width: 'rest' in s.bar ? '100%' : '68%', background: p.colour ?? ('hearts' in s.bar ? '#e8638f' : 'rest' in s.bar ? '#7fb2ff' : '#f4c350') }} /></i></span>;
    if ('number' in s) return <span className="play-number"><i style={{ background: p.colour ?? '#f4c350' }} /><b>24</b>{p.name && <em>{p.name}</em>}</span>;
    if ('words' in s) return <span className="play-written">{s.words.replace(/\{[^}]*\}/g, '3')}</span>;
    return <span className="play-number"><kbd>{keyName(s.button.key)}</kbd>{p.name && <em>{p.name}</em>}</span>;
  };
  return (
    <>
      <div ref={box} className="play-screen" style={{ top }} data-dragging={drag ? true : undefined} role="group" aria-label="On the screen" onPointerDown={(e) => { if (e.target === e.currentTarget) onChoose(null); }}>
        {CORNERS.map((c) => (
          <div key={c.id} className="play-corner" data-at={c.id} data-over={drag?.to === c.id || undefined}>
            {all.map((p, n) => (p.at ?? 'top left') === c.id && (
              <button key={n} type="button" className="play-piece" data-of={pieceName(p)} aria-pressed={chosen === n} aria-label={ADD.find((x) => x.id === pieceName(p))!.label + (p.name ? `: ${p.name}` : '')}
                onPointerDown={(e) => { from.current = { n, x: e.clientX, y: e.clientY }; onChoose(n); e.currentTarget.setPointerCapture(e.pointerId); }}
                onPointerMove={(e) => { const f = from.current; if (f?.n === n && (drag || Math.hypot(e.clientX - f.x, e.clientY - f.y) > 5)) setDrag({ n, to: over(e.clientX, e.clientY), by: [e.clientX - f.x, e.clientY - f.y] }); }}
                style={drag?.n === n ? { transform: `translate(${drag.by[0]}px, ${drag.by[1]}px)`, zIndex: 1 } : undefined}
                onPointerUp={() => { from.current = null; if (drag && drag.to !== (p.at ?? 'top left')) onPieces(all.map((x, i) => (i === n ? { ...x, at: drag.to } : x))); setDrag(null); }}
                onPointerCancel={() => { from.current = null; setDrag(null); }} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onChoose(n); } }}>{look(p)}</button>
            ))}
          </div>
        ))}
      </div>
      <FootTools label="Put on the screen" words tools={ADD.map((a) => ({ label: a.label, name: `Add: ${a.label}`, title: a.title, icon: a.icon ?? BAR_ICONS.add, run: () => add(a.id) }))} />
    </>
  );
}

/** What the chosen piece shows, its color, and where it stays. */
export function PiecePanel({ game: g, piece: p, onPiece }: { game: Game; piece: Piece; onPiece: (to: Piece | null) => void }) {
  const s = p.show, name = pieceName(p), bars = barsFor(g), counts = countsIn(g);
  const [said, setSaid] = useState<string | null>(null), [called, setCalled] = useState<string | null>(null);
  const colour = name === 'bar' || name === 'number' || name === 'map', named = name === 'bar' || name === 'number' || name === 'button';
  const usual = typeof s === 'object' && 'bar' in s ? bars.find((b) => b.id === barId(s.bar)) : undefined;
  return (
    <div className="play-inspector" aria-label="On the screen">
      <div className="play-says">
        {s === 'hearts' && <p>It shows your hearts.</p>}
        {s === 'map' && <p>It shows who is round you, and where you go.</p>}
        {typeof s === 'object' && 'bar' in s && <>
          <p>It shows <Pick label="It shows" value={barId(s.bar)} words="something that is gone" choices={bars.map((b) => [b.id, b.words] as const)} onPick={(id) => { const b = bars.find((x) => x.id === id)!; onPiece({ ...p, show: { bar: b.of } }); }} />
            {'hearts' in s.bar && <>, and is there <Pick label="It is there" value={p.always ? 'always' : 'fights'} choices={{ fights: 'only while it fights', always: 'all the time' }} onPick={(v) => { const { always: _, ...rest } = p; onPiece(v === 'always' ? { ...rest, always: true } : rest); }} /></>}.</p>
          {'count' in s.bar && <ValueRow label="Full at" value={s.bar.count.full} min={1} max={99999} onChange={(v, live) => { if (!live && 'count' in s.bar) onPiece({ ...p, show: { bar: { count: { ...s.bar.count, full: Math.round(v) } } } }); }} />}
        </>}
        {typeof s === 'object' && 'number' in s && <p>It shows how many <Pick label="How many" value={s.number} words={s.number} choices={counts.map((c) => [c, c] as const)} onPick={(number) => onPiece({ ...p, show: { number } })} /> you have.</p>}
        {typeof s === 'object' && 'button' in s && <p>It does what <Pick label="It does what" value={s.button.key} words={keyName(s.button.key)} choices={canOf(g).map((c) => [c.key, `${keyName(c.key)} does (${featTitle(g, c.key).toLowerCase()})`] as const)} shown={keyName(s.button.key)} onPick={(key) => onPiece({ ...p, show: { button: { key } }, name: featTitle(g, key) })} /> does.</p>}
      </div>
      {typeof s === 'object' && 'words' in s && <>
        <TextField label="What it says" value={said ?? s.words} maxLength={120} onChange={setSaid} onBlur={() => { if (said?.trim() && said !== s.words) onPiece({ ...p, show: { words: said.trim() } }); setSaid(null); }} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
        {counts.length > 0 && <p className="muted">{`{${counts[0]}} stands for how many ${counts[0]} you have.`}</p>}
      </>}
      {colour && <div className="play-fact"><span>Color</span><Colors label="Color" choices={PIECE_COLOURS} value={p.colour ?? null} onPick={(c) => onPiece({ ...p, colour: c })} /></div>}
      {named && <Switch label={name === 'bar' ? 'Name above it' : 'Name beside it'} checked={p.name !== undefined} onChange={(on) => { const { name: _, ...rest } = p; onPiece(on ? { ...rest, name: usual && 'hearts' in usual.of ? g.kinds.get(usual.of.hearts)?.name ?? 'Name' : 'Name' } : rest); }} />}
      {named && p.name !== undefined && <TextField label="Name" value={called ?? p.name} maxLength={40} onChange={setCalled} onBlur={() => { if (called?.trim() && called !== p.name) onPiece({ ...p, name: called.trim() }); setCalled(null); }} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />}
      <Select label="Stays at" value={p.at ?? 'top left'} choices={CORNERS.map((c) => ({ value: c.id, label: c.words }))} onChange={(at) => onPiece({ ...p, at: at as Corner })} />
      <div className="play-buttons"><Button danger onClick={() => onPiece(null)}>Take it off</Button></div>
    </div>
  );
}
export function ScreenHelp() { return <div className="play-inspector" aria-label="On the screen"><p>What is on the screen while the game is played. Put one on it from below, drag it to another edge, and press it to change what it shows.</p></div>; }
