/** The card for what holds a thing, as sentences whose words are pressed: a hinge, a rope, or what it is fixed to. */
import { ValueRow } from '../../ui';
import { MEETS, cap, meets, type Game, type Patch, type Thing } from './play-format';
import { MOTIONS, SIDES_OF, WAYS, canHold, edgeOf, edges, holdBy, holders, least, longOf, motionOf, openOf, opens, setHeld, setMotion, setWay, sidesOf, wayOf, type Box, type Held, type Sides } from './play-hold';
import { Amount, Pick, rounded } from './PlayPanels';

const BY: Record<Held['by'] | 'nothing', string> = { nothing: 'nothing', hinge: 'a hinge', rope: 'a rope', fixed: 'something it is fixed to' };
const HARD = (v: number) => (v < 0.05 ? 'Easy' : v < 0.35 ? 'A little' : v < 0.7 ? 'Hard' : 'Very hard');
const DEGREES = [15, 30, 45, 60, 75, 90, 120, 150, 180];
const degrees = (n: number, all: readonly number[] = DEGREES) => [...new Set([...all, n])].sort((a, b) => a - b).map((d) => [String(d), `${d}°`] as const);

export function HoldPanel({ game: g, thing: t, box, onChange, onWeight, onMeets }: { game: Game; thing: Thing; /** How large it is, once the engine has said so. */ box: Box | null; onChange: (patch: Patch) => void; onWeight: (kg: number) => void; /** What happens when it touches the one who plays. */ onMeets: (id: string) => void }) {
  if (!canHold(g, t)) return null;
  const h = t.held, size = box?.id === t.id ? box : null, set = (to: Partial<Held>) => onChange(setHeld(g, t.id, to));
  const by = <Pick label="Held by" value={h?.by ?? 'nothing'} choices={BY} onPick={(v) => { if (v !== (h?.by ?? 'nothing')) onChange(holdBy(g, t, v, size)); }} />;
  if (!h) return <div className="play-says" role="group" aria-label="What holds it"><p>It is held by {by}.</p></div>;
  const others = holders(g, t), to = <Pick label="It is held by" value={h.to ?? ''} choices={[...(h.by === 'fixed' ? [] : [['', h.by === 'rope' ? 'the air' : 'the place it stands in'] as const]), ...others.map((o) => [o.id, o.words] as const)]} onPick={(v) => set({ to: v || undefined })} />;
  const motion = motionOf(h), sides = sidesOf(h), much = openOf(h), moves = h.by === 'rope' || motion === 'swings' || motion === 'spins';
  const met = moves && <p>When it hits you, <Pick label="When it hits you" value={meets(g, t.kind)} words="something else happens" choices={MEETS.map((m) => [m.id, m.id === 'nothing' ? 'you are pushed away' : m.words] as const)} onPick={onMeets} />.</p>;
  const edge = size && edgeOf(h, size);
  return (
    <div className="play-group" role="group" aria-label="What holds it">
      <div className="play-says">
        {h.by === 'fixed' && <p>It is fixed to {to}, and goes where that goes. It is held by {by}.</p>}
        {h.by === 'rope' && <>
          <p>It hangs on {by} from {to}.</p>
          <p>It <Pick label="On its rope it" value={h.swings ? 'swings' : 'hangs'} choices={{ hangs: 'hangs still until it is pushed', swings: 'keeps swinging by itself' }} onPick={(v) => set({ swings: v === 'swings' ? 40 : undefined })} />{h.swings !== undefined && <>, <Pick label="How far it swings" value={String(h.swings)} choices={degrees(h.swings, [10, 20, 30, 40, 50, 60, 75, 90])} onPick={(v) => set({ swings: Number(v) })} /> to each side</>}.</p>
        </>}
        {h.by === 'hinge' && <>
          <p>It turns on {by} {size ? <Pick label="Where its hinge is" value={edge ?? ''} words="where you put it" choices={edges(size, wayOf(h)).map((e) => [e.id, e.words] as const)} onPick={(v) => set({ at: edges(size, wayOf(h)).find((e) => e.id === v)!.at })} /> : null}, <Pick label="It turns" value={wayOf(h)} choices={WAYS.map((w) => [w.id, w.words] as const)} onPick={(v) => { if (size) onChange(setWay(g, t, v, size)); }} />.</p>
          {(motion === 'shuts' || motion === 'stays') && <p>It opens {sides !== 'round' && <><Pick label="How far it opens" value={String(much)} choices={degrees(much)} onPick={(v) => set({ opens: opens(sides, Number(v)) })} /> </>}<Pick label="Which way it opens" value={sides} choices={SIDES_OF} onPick={(v: Sides) => set({ opens: opens(v, much) })} />.</p>}
          <p>{motion === 'swings' || motion === 'spins' ? 'It ' : 'When nobody pushes it, it '}<Pick label="By itself it" value={motion} choices={MOTIONS} onPick={(v) => onChange(setMotion(g, t, v))} />
            {motion === 'swings' && <>, <Pick label="How far it swings" value={String(h.swings)} choices={degrees(h.swings!, [10, 20, 30, 40, 50, 60, 75, 90])} onPick={(v) => set({ swings: Number(v) })} /> to each side</>}
            {motion === 'spins' && <>, <Pick label="How often" value={String(Math.abs(h.spins!))} choices={[...new Set([3, 6, 12, 20, 30, 45, 60, 90, Math.abs(h.spins!)])].sort((a, b) => a - b).map((n) => [String(n), `${n} times a minute`] as const)} onPick={(v) => set({ spins: Number(v) * (h.spins! < 0 ? -1 : 1) })} />, to the <Pick label="To the" value={h.spins! < 0 ? 'right' : 'left'} choices={{ left: 'left', right: 'right' }} onPick={(v) => set({ spins: Math.abs(h.spins!) * (v === 'right' ? -1 : 1) })} /></>}.</p>
          <p>Its hinge is on {to}.</p>
        </>}
        {met}
      </div>
      {h.by === 'rope' && <ValueRow label="Its rope" value={rounded(longOf(t, h))} min={rounded(least(t, h))} max={200} step={0.1} unit="m" onChange={(v, live) => { if (!live) set({ long: v <= least(t, h) + 0.01 ? undefined : v }); }} />}
      {h.by === 'hinge' && (motion === 'shuts' || motion === 'stays') && <Amount label="Hard to push" value={h.hard ?? 0} min={0} max={1} step={0.05} format={HARD} onSet={(hard) => set({ hard })} />}
      <Amount label="Weight" value={g.kinds.get(t.kind)?.body?.kg ?? 10} min={1} max={2000} step={1} scale="log" format={(v) => `${Math.round(v)} kg`} onSet={(v) => onWeight(Math.round(v))} />
      <p className="muted">{cap(h.by === 'rope' ? 'drag the end of its rope to what it hangs from' : h.by === 'hinge' ? 'drag its hinge to another edge, and the ends of its swing to how far it opens' : 'move what it is fixed to, and it goes along')}.</p>
    </div>
  );
}
