/**
 * The card of a chosen thing, in parts: what it does and how it looks, which are for all of its kind, where this one
 * stands, and how it feels. One part is shown at a time, and the same one for the next thing that is chosen.
 */
import { useState, type ReactNode } from 'react';
import { Button, Segmented, Switch, ValueRow } from '../../ui';
import { GROUND, howMany, nameOf, several, type Game, type Thing } from './play-format';
import { momentsOf } from './play-fight';
import { MindSays, PlaceRows, Which, rounded } from './PlayPanels';

export type Part = 'does' | 'looks' | 'place' | 'feels';
const PARTS: readonly { value: Part; label: string }[] = [{ value: 'does', label: 'Does' }, { value: 'looks', label: 'Looks' }, { value: 'place', label: 'Place' }, { value: 'feels', label: 'Feels' }];

export function ThingCard({ game: g, thing: t, part, onPart, mind, voice, car, hold, health, looks, feels, onTry, onMoves, onSet, onMore, onDelete, onGo }: {
  game: Game; thing: Thing;
  /** The part that was last asked for; without one, the one that says most about it. */
  part: Part | null; onPart: (part: Part) => void;
  /** What one that moves by itself does, and what its sentences change. */
  mind: Omit<Parameters<typeof MindSays>[0], 'game' | 'thing'> | null;
  /** Whose voice it has. */ voice: ReactNode;
  /** How it goes on its wheels; what holds it; what it can take; what it looks like; what is seen and heard with it. */
  car: ReactNode; hold: ReactNode; health: ReactNode; looks: ReactNode; feels: ReactNode;
  /** Plays from beside it. */ onTry: () => void; onMoves: (on: boolean) => void; onSet: (to: Partial<Omit<Thing, 'id' | 'kind'>>) => void; onMore: () => void; onDelete: () => void; onGo: (id: string) => void;
}) {
  const ground = GROUND.test(t.kind), name = nameOf(g, t.kind), n = howMany(g, t.kind), flat = g.file.flat !== undefined;
  const choices = PARTS.filter((p) => (p.value !== 'feels' || (feels && momentsOf(g, t.kind).length > 0)) && (p.value !== 'does' || !ground));
  const usual: Part = mind || car || t.held ? 'does' : 'looks', now = choices.some((c) => c.value === (part ?? usual)) ? part ?? usual : 'looks';
  const [draft, setDraft] = useState<Thing['travels'] | null>(null), travels = draft ?? t.travels;
  const way = (axis: 0 | 1 | 2, label: string) => travels && <ValueRow label={label} value={rounded(travels.by[axis])} min={-500} max={500} step={0.5} unit="m" onChange={(v, live) => { const by = [...travels.by] as [number, number, number]; by[axis] = v; if (live) setDraft({ ...travels, by }); else { setDraft(null); onSet({ travels: { ...travels, by } }); } }} />;
  const travel = !mind && !g.kinds.get(t.kind)?.drive && <div className="play-group">
    <Switch label="Goes there and back" checked={!!travels} onChange={(on) => onSet({ travels: on ? { by: flat ? [4, 0, 0] : [0, 4, 0], seconds: 8 } : undefined } as Partial<Thing>)} />
    {travels && <>{way(0, 'Across')}{!flat && way(1, 'Along')}{way(2, 'Up')}<ValueRow label="There and back takes" value={travels.seconds} min={0.5} max={600} step={0.5} unit="s" onChange={(v, live) => { if (live) setDraft({ ...travels, seconds: v }); else { setDraft(null); onSet({ travels: { ...travels, seconds: v } }); } }} /></>}
  </div>;
  return (
    <div className="play-inspector play-thing" aria-label={`This ${name.toLowerCase()}`}>
      <Which game={g} thing={t} onGo={onGo} />
      <Segmented wide label="About it" value={now} choices={choices} onChange={onPart} />
      {now === 'does' && <>
        {mind && <MindSays game={g} thing={t} {...mind} />}
        {voice}
        {car}
        {!car && !travels && !t.held && <Switch label="Moves by itself" checked={!!mind} onChange={onMoves} />}
        {!t.held && travel}
        {!travels && hold}
        {health}
      </>}
      {now === 'looks' && looks}
      {now === 'place' && <PlaceRows game={g} thing={t} onSet={onSet} />}
      {now === 'feels' && feels}
      {n > 1 && now !== 'place' && !(now === 'does' && t.held) && <p className="muted">{n === 2 ? `Both ${several(name).toLowerCase()} are the same in this.` : `All ${n} ${several(name).toLowerCase()} are the same in this.`}</p>}
      <div className="play-buttons">{(mind || t.held) && now !== 'feels' && <Button onClick={onTry}>Try this one</Button>}<Button onClick={onMore}>One more</Button><Button danger onClick={onDelete}>Delete</Button></div>
    </div>
  );
}

/** A kind of which none stands here: what is thrown, or comes while one plays. */
export function KindCard({ name, looks, feels, onPut, onAway }: { name: string; looks: ReactNode; feels: ReactNode; onPut: () => void; onAway: () => void }) {
  const [now, setNow] = useState<'looks' | 'feels'>('looks');
  return (
    <div className="play-inspector play-thing" aria-label={name}>
      <header className="play-of"><strong data-own-name>{name}</strong></header>
      {feels && <Segmented wide label="About it" value={now} choices={[{ value: 'looks', label: 'Looks' }, { value: 'feels', label: 'Feels' }]} onChange={setNow} />}
      {feels && now === 'feels' ? feels : looks}
      <div className="play-buttons"><Button onClick={onPut}>Put one in</Button><Button danger onClick={onAway}>Delete</Button></div>
    </div>
  );
}
