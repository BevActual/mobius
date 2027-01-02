/** The camera a game is seen with: a film look seen on the game itself, what is in focus, how bright it comes out, and what the lens adds. */
import { useEffect, useRef } from 'react';
import { Select, Switch } from '../../ui';
import { nameOf, viewOf, type Game, type Lens } from './play-format';
import { blurWords, brightWords, lensWith, LOOKS, USUAL_LENS } from './play-lens';
import { little } from './play-skies';
import { Amount, rounded } from './PlayPanels';

/** How long one rests on a look before it is seen in the game, in milliseconds, and how many things are offered to focus on. */
const RESTS = 140, MOST_THINGS = 60;

export function LensPanel({ game: g, looks, now, onHandle, onLens, onTry }: { game: Game; /** Small pictures of the game with each look over it. */ looks: Readonly<Record<string, string>>; /** One of it as it is. */ now: string | undefined; /** While one builds, too, it is seen as it will be for as long as this is open. */ onHandle: (on: boolean) => void; onLens: (lens: Lens | undefined) => void; onTry: (lens: Lens | undefined | null) => void }) {
  const lens = g.file.lens, l = { ...USUAL_LENS, ...lens }, focus = lens?.focus;
  const wait = useRef<number | undefined>(undefined), leave = useRef(onTry);
  leave.current = onTry;
  const rest = (to: Lens | undefined | null) => { window.clearTimeout(wait.current); wait.current = window.setTimeout(() => leave.current(to), RESTS); };
  useEffect(() => () => { window.clearTimeout(wait.current); leave.current(null); }, []);
  useEffect(() => { onHandle(true); return () => onHandle(false); }, [onHandle]);
  const set = (to: Parameters<typeof lensWith>[1]) => onLens(lensWith(lens, to)), wearing = (look: string | undefined) => lensWith(lens, { look });
  // Things by their names, and by number where there are several of one.
  const named = new Map<string, number>(), things = g.things.slice(0, MOST_THINGS).map((t) => { const name = nameOf(g, t.kind), n = (named.get(name) ?? 0) + 1; named.set(name, n); return { value: `on ${t.id}`, label: n > 1 ? `${name} ${n}` : name }; });
  const on = focus === undefined ? 'all' : typeof focus === 'number' ? 'far' : focus === 'you' ? 'you' : `on ${focus}`;
  return (
    <>
      <div className="play-skies" onPointerLeave={() => rest(null)}>
        <section aria-label="Film look"><h3>Film look</h3>
          <div>{[{ id: undefined, name: 'As it is' }, ...LOOKS].map((s) => { const at = s.id ? looks[s.id] : now; return <button key={s.name} type="button" aria-pressed={lens?.look === s.id} onPointerEnter={() => rest(wearing(s.id))} onFocus={(e) => { if (e.currentTarget.matches(':focus-visible')) rest(wearing(s.id)); }} onBlur={() => rest(null)}
            onClick={() => { window.clearTimeout(wait.current); onLens(wearing(s.id)); }}><i style={at ? { background: `url("${at}") center / cover` } : undefined} /><span>{s.name}</span></button>; })}</div>
        </section>
      </div>
      {lens?.look && <Amount label="How much of it" value={l.much} min={0.05} max={1} step={0.05} format={(v) => `${Math.round(v * 100)}%`} onSet={(much) => set({ much: rounded(much) })} />}
      <div className="play-group">
        <h3>Focus</h3>
        <Select label="In focus" value={on} choices={[{ value: 'all', label: 'Everything' }, { value: 'you', label: viewOf(g.file).id === 'eyes' ? 'What you look at' : 'Who you play' }, { value: 'far', label: 'So far away' }, ...things, ...(on.startsWith('on ') && !things.some((t) => t.value === on) ? [{ value: on, label: 'Something that is gone' }] : [])]}
          onChange={(v) => set({ focus: v === 'all' ? undefined : v === 'far' ? 5 : v === 'you' ? 'you' : v.slice(3) })} />
        {typeof focus === 'number' && <Amount label="How far away" value={focus} min={0.5} max={200} step={0.1} scale="log" format={(v) => `${rounded(v, 10)} m`} onSet={(v) => set({ focus: rounded(v, 10) })} />}
        {focus !== undefined && <Amount label="Blur of the rest" value={l.blur} min={0.1} max={1} step={0.05} format={blurWords} onSet={(blur) => set({ blur: rounded(blur) })} />}
      </div>
      <div className="play-group">
        <h3>Exposure</h3>
        <Amount label="Brightness" value={l.bright} min={-3} max={3} step={0.1} format={brightWords} onSet={(bright) => set({ bright: rounded(bright, 10) })} />
        <Switch label="Gets used to the dark" detail="As an eye does in a dim room." checked={l.adapts} onChange={(adapts) => set({ adapts })} />
      </div>
      <div className="play-group">
        <h3>Lens</h3>
        <Amount label="Glow of what is bright" value={l.glow} min={0} max={1} step={0.05} format={little} onSet={(glow) => set({ glow: rounded(glow) })} />
        <Amount label="Dark corners" value={l.corners} min={0} max={1} step={0.05} format={little} onSet={(corners) => set({ corners: rounded(corners) })} />
        <Amount label="Grain" value={l.grain} min={0} max={1} step={0.05} format={little} onSet={(grain) => set({ grain: rounded(grain) })} />
        <Amount label="Blur of what moves" value={l.smear} min={0} max={1} step={0.05} format={little} onSet={(smear) => set({ smear: rounded(smear) })} />
      </div>
    </>
  );
}
