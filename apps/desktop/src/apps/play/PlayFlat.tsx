/** The cards of a flat game: the ground it is painted with, what is drawn of a thing, and what lies near and far. */
import { useState, type CSSProperties, type ReactNode } from 'react';
import { Button, Menu, Pictures, Popover, Select, Switch, ValueRow, type MenuEntry } from '../../ui';
import { AWAY, JUMPS, PACE, awayOf, eyeOf, grounds, isSolid, moveName, movesLeft, movesOf, paceOf, passes, stripWords, type Layer, type Strip, type Tiles } from './play-flat';
import { canBePlayed, cap, nameOf, several, howMany, type Game } from './play-format';
import { addressOf } from './play-paint';
import { Amount, Pick, rounded } from './PlayPanels';
import { Still } from './PlayMake';

export type Data = Readonly<Record<string, string>>;
export type From = 'paint' | 'mobius' | 'computer';
const GROWS = <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 5v10M5 10h10" /></svg>;

/** One of the drawings of a strip, as large as where it is put. */
export const oneOf = (data: Data, { picture, drawings = 1 }: Strip, i = 0): CSSProperties | undefined => data[picture] === undefined ? undefined
  : { backgroundImage: `url(${addressOf(picture, data[picture]!)})`, backgroundSize: `${drawings * 100}% 100%`, backgroundPosition: `${drawings > 1 ? (i / (drawings - 1)) * 100 : 50}% 50%`, backgroundRepeat: 'no-repeat' };
/** A drawing in a box of another shape: all of it, in its own. */
export function Drawn({ data, strip, i = 0, ratio, className = 'play-drawn' }: { data: Data; strip: Strip; i?: number; /** How wide one is for its height. */ ratio: number; className?: string }) {
  return <span className={className} aria-hidden="true"><i style={{ ...oneOf(data, strip, i), aspectRatio: String(ratio), ...(ratio > 1.3 ? { width: '100%' } : { height: '100%' }) }} /></span>;
}
/** A patch of ground with its upper edge. */
export const patchOf = (data: Data, { picture, squares: [along, down] = [3, 3] }: Tiles): CSSProperties | undefined => data[picture] === undefined ? undefined
  : { backgroundImage: `url(${addressOf(picture, data[picture]!)})`, backgroundSize: `${(along / Math.min(along, 2)) * 100}% auto`, backgroundPosition: down > 1 ? '50% 0' : '50% 50%', backgroundRepeat: 'no-repeat' };
/** What a kind is known by at the foot and in the list. */
export function kindLook(game: Game, data: Data, kind: string): ReactNode {
  const look = game.kinds.get(kind)?.look, move = movesOf(game.kinds.get(kind))[0];
  if (look?.ground) return <span className="play-patch" aria-hidden="true" style={patchOf(data, look.ground)} />;
  if (look?.made) return <Still what={look.made.what} />;
  return look?.drawn && move && <Drawn data={data} strip={move[1]} ratio={look.drawn.wide / look.drawn.high} />;
}

const pictures = (onFrom: (from: From) => void): MenuEntry[] => [{ label: 'From Mobius…', run: () => onFrom('mobius') }, { label: 'From this computer…', run: () => onFrom('computer') }];

/** What the pointer paints with. */
export function GroundPanel({ game: g, data, kind, onKind, onFrom }: { game: Game; data: Data; kind: string; onKind: (kind: string) => void; onFrom: (from: From) => void }) {
  const body = g.kinds.get(kind)?.body, tiles = g.kinds.get(kind)?.look?.ground;
  return (
    <div className="play-inspector" aria-label="The ground">
      <Pictures label="Painted with" value={kind} onPick={onKind} choices={grounds(g).map((k) => ({ id: k, name: nameOf(g, k), style: patchOf(data, g.kinds.get(k)!.look!.ground!) }))} />
      <p>{body?.climb ? 'One climbs it with up and down.' : body?.from_below ? 'One comes up through it, stands on it, and goes down with the down key.' : 'Edges and corners fit by themselves.'} Drag to build, and drag over it again to take it away.</p>
      {tiles && <div className="play-buttons"><Button onClick={() => onFrom('paint')}>Draw it in Paint</Button><Menu label="From a picture" entries={pictures(onFrom)} trigger={<Button>From a picture…</Button>} /></div>}
    </div>
  );
}

/** What a thing does, each with its drawings one after the other. */
export function Drawings({ game: g, data, kind, onStrip, onFrom }: { game: Game; data: Data; kind: string; onStrip: (move: string, to: Partial<Strip>) => void; onFrom: (move: string, from: From) => void }) {
  const k = g.kinds.get(kind), drawn = k?.look?.drawn, all = movesOf(k), left = movesLeft(g, kind);
  const [picked, setPicked] = useState<string | null>(null);
  if (!drawn || !all.length) return null;
  const move = all.find(([m]) => m === picked)?.[0] ?? all[0]![0], ratio = drawn.wide / drawn.high, more = all.length + left.length > 1;
  return (
    <div className="play-group play-drawings" role="group" aria-label="How it is drawn">
      {all.map(([m, strip]) => (
        <div key={m}>
          <p className="play-fact"><span>{more ? moveName(m) : 'How it looks'}</span>
            <Popover label={`${moveName(m)}: its drawings`} align="end" trigger={<button type="button" className="play-more">{stripWords(strip)}</button>}><div className="play-step-form">
              <ValueRow label="Drawings in the picture" value={strip.drawings ?? 1} min={1} max={64} step={1} onChange={(v, live) => { if (!live) onStrip(m, { drawings: Math.round(v) }); }} />
              {(strip.drawings ?? 1) > 1 && <ValueRow label="Shown in a second" value={strip.a_second ?? 8} min={0.5} max={60} step={0.5} onChange={(v, live) => { if (!live) onStrip(m, { a_second: rounded(v, 10) }); }} />}
            </div></Popover></p>
          <button type="button" className="play-strip" aria-pressed={more ? move === m : undefined} aria-label={`${moveName(m)}: ${stripWords(strip)}`} onClick={() => setPicked(m)}>
            {Array.from({ length: Math.min(strip.drawings ?? 1, 6) }, (_, i) => <Drawn key={i} data={data} strip={strip} ratio={ratio} i={i} className="play-drawn play-cell" />)}
          </button>
        </div>
      ))}
      <div className="play-buttons">
        <Button kind="primary" onClick={() => onFrom(move, 'paint')}>Draw in Paint</Button>
        <Menu label="From a picture" entries={pictures((from) => onFrom(move, from))} trigger={<Button>From a picture…</Button>} />
        {left.length > 0 && <Menu label="Add a move" entries={left.map((m) => ({ label: moveName(m), run: () => { setPicked(m); onFrom(m, 'paint'); } }))} trigger={<Button kind="quiet">{GROWS}Add a move</Button>} />}
      </div>
      {howMany(g, kind) > 1 && <p className="muted">All {several(nameOf(g, kind)).toLowerCase()} look like this.</p>}
    </div>
  );
}

/** The one you play and how the game is seen, while nothing is chosen. */
export function FlatPanel({ game: g, drawings, onPlayAs, onMoves, onCamera, onMusic }: { game: Game; drawings: ReactNode; onPlayAs: (kind: string) => void; onMoves: (to: NonNullable<Game['file']['moves']>) => void; onCamera: (back: number) => void; onMusic: (music: string) => void }) {
  const f = g.file, speed = f.moves?.speed ?? 4.2, bodies = [...g.kinds.keys()].filter((k) => canBePlayed(g, k)), climbs = grounds(g).some((k) => g.kinds.get(k)?.body?.climb);
  return (
    <div className="play-inspector" aria-label="This game">
      {bodies.length > 1 && <Select label="Who you play" value={f.play} choices={bodies.map((k) => ({ value: k, label: nameOf(g, k) }))} onChange={onPlayAs} />}
      <div className="play-says" role="group" aria-label="How you move"><p>
        You play the {nameOf(g, f.play).toLowerCase()}. It <Pick label="It" value={paceOf(speed).id} choices={PACE.map((p) => [p.id, p.words] as const)} onPick={(id) => onMoves({ speed: PACE.find((p) => p.id === id)!.speed })} />{climbs ? ', ' : ' and '}
        <Pick label="In the air it" value={String(Math.min(3, f.moves?.jumps ?? 1))} choices={JUMPS} onPick={(n) => onMoves({ jumps: Number(n) })} />{climbs ? ', and climbs ladders' : ''}.
      </p></div>
      {drawings}
      <Amount label="Speed" value={speed} min={1} max={12} step={0.1} format={(v) => `${rounded(v, 10)} m/s`} onSet={(v) => onMoves({ speed: rounded(v, 10) })} />
      <Amount label="Jump" value={f.moves?.jump ?? 1.2} min={0.2} max={6} step={0.1} format={(v) => `${rounded(v, 10)} m high`} onSet={(v) => onMoves({ jump: rounded(v, 10) })} />
      <Amount label="Camera" value={eyeOf(g)} min={8} max={40} step={0.5} format={(v) => `${rounded(v)} m away`} onSet={onCamera} />
      {g.sounds.length > 0 && <Select label="Music" value={f.music ?? ''} choices={[{ value: '', label: 'None' }, ...g.sounds.map((s) => ({ value: s, label: cap(s) }))]} onChange={onMusic} />}
      <p className="muted">Press a thing in the game to choose it, and drag it to where it should stand. Drag beside it to go along the level.</p>
    </div>
  );
}

/** One layer: how far it is, and so how fast it goes by. */
export function LayerPanel({ game: g, layer: l, onSet, onFrom, onDelete }: { game: Game; layer: Layer; onSet: (to: Partial<Layer>) => void; onFrom: (from: From) => void; onDelete: () => void }) {
  return (
    <div className="play-inspector" aria-label={`The layer ${l.name}`}>
      <div className="play-says" role="group" aria-label="Where it lies"><p>
        It is <Pick label="It is" value={awayOf(l.away).id} choices={AWAY.map((a) => [a.id, a.words] as const)} onPick={(id) => onSet({ away: AWAY.find((a) => a.id === id)!.away })} />, and goes by {passes(g, l.away)}.
      </p></div>
      {l.away >= 0 && <Amount label="How far away" value={Math.max(1, l.away)} min={1} max={2000} step={1} scale="log" format={(v) => `${Math.round(v)} m`} onSet={(v) => onSet({ away: Math.round(v) })} />}
      <Amount label="Height" value={l.high} min={0.5} max={60} step={0.1} scale="log" format={(v) => `${rounded(v, 10)} m`} onSet={(v) => onSet({ high: rounded(v, 10) })} />
      <ValueRow label="Its foot" value={l.low ?? 0} min={-50} max={50} step={0.1} unit="m" onChange={(v, live) => { if (!live) onSet({ low: rounded(v, 10) }); }} />
      {l.once && <ValueRow label="Across" value={l.along ?? 0} min={-500} max={500} step={0.5} unit="m" onChange={(v, live) => { if (!live) onSet({ along: rounded(v, 10) }); }} />}
      <Switch label="Goes on and on" checked={!l.once} onChange={(on) => onSet({ once: on ? undefined : true } as Partial<Layer>)} />
      <div className="play-buttons"><Button onClick={() => onFrom('paint')}>Draw in Paint</Button><Menu label="From a picture" entries={pictures(onFrom)} trigger={<Button>From a picture…</Button>} /><Button danger onClick={onDelete}>Delete</Button></div>
    </div>
  );
}
/** What the game's own sheet is, when it is the one that is chosen. */
export const gameSheet = (g: Game) => <div className="play-inspector" aria-label="The game itself"><p>Everything that counts is on this one: the {nameOf(g, g.file.play).toLowerCase()}, the ground and what there is to find. What lies behind it goes by slower, and what lies before it faster.</p><p className="muted">Press another to change how far away it is.</p></div>;
export { isSolid };
