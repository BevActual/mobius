/** The cards for what you can do, hearts for anyone, more that come, and how it feels: sentences whose words are pressed. */
import { useId, useState } from 'react';
import { Button, Menu, Select, Switch } from '../../ui';
import { SOUNDS, cap, keyName, nameOf, several, soundName, type Game, type Patch, type Texts } from './play-format';
import { EFFECTS, FEATS, KEYS, RESTS, SHAKES, STOPS, addCan, canOf, changeCan, changeHealth, feelOf, featName, hitters, leavable, momentsOf, moveKey, nearestOf, removeCan, restOf, setFeel, setHearts, setWaves, sources, throwables, wavesOf, type Can, type Effect, type Feat, type Moment } from './play-fight';
import { Amount, ColourOf, Pick } from './PlayPanels';

type Props = { game: Game; texts: Texts; onChange: (patch: Patch) => void };
const a = (name: string) => `${/^[aeiou]/i.test(name) ? 'an' : 'a'} ${name.toLowerCase()}`;
const AWAY = <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M6 6l8 8M14 6l-8 8" /></svg>;
const STEPS = (low: number, high: number) => Array.from({ length: high - low + 1 }, (_, i) => low + i);
const hearts = (n: number) => `${n} ${n === 1 ? 'heart' : 'hearts'}`;

/** What the one you play can do besides running and jumping, and their hearts. */
export function CanPanel({ game: g, texts, onChange, onKind }: Props & { /** Shows what a kind looks like, to change it. */ onKind: (kind: string) => void }) {
  const all = canOf(g), taken = new Set(all.map((c) => c.key)), own = g.file.hearts ?? 0;
  const set = (n: number, to: Partial<Can>) => onChange(changeCan(texts, g, n, to));
  const key = (c: Can, n: number) => <Pick label="Press" value={c.key} choices={KEYS.filter((k) => k === c.key || !taken.has(k)).map((k) => [k, keyName(k)] as const)} onPick={(k) => onChange(moveKey(texts, g, n, k))} />;
  const often = (c: Can, n: number, words: string) => <>{words}<Pick label="How often" value={restOf(c.rest).id} choices={RESTS.map((r) => [r.id, r.often] as const)} onPick={(id) => set(n, { rest: RESTS.find((r) => r.id === id)!.rest })} /></>;
  const sentence = (c: Can, n: number) => {
    const f = c.to, to = (next: Feat) => set(n, { to: next });
    if (typeof f === 'string') return f === 'block' ? <>Hold {key(c, n)} to block what comes from ahead.</> : <>Press {key(c, n)} to pick up what can be pushed, and again to put it down, or to throw it while you run.</>;
    if ('throw' in f) { const t = f.throw; return <>Press {key(c, n)} to throw <Pick label="What is thrown" value={t.what} choices={throwables(g).map((k) => [k, a(nameOf(g, k))] as const)} onPick={(what) => to({ throw: { ...t, what } })} /> <Pick label="Where to" value={t.at ?? 'point'} choices={{ point: 'where you point', ahead: 'straight ahead' }} onPick={(at) => to({ throw: { ...t, at } })} />, {often(c, n, 'at most ')}. It <Pick label="It flies" value={t.drops ? 'drops' : 'flies'} choices={{ flies: 'flies straight', drops: 'falls as it flies' }} onPick={(v) => { const { drops: _, ...rest } = t; to({ throw: v === 'drops' ? { ...rest, drops: true } : rest }); }} />. <button type="button" className="play-more play-in-line" onClick={() => onKind(t.what)}>{`Change the ${nameOf(g, t.what).toLowerCase()}`}</button></>; }
    if ('swing' in f) return <>Press {key(c, n)} to swing at who is near, {often(c, n, 'at most ')}. It takes <Pick label="It takes" value={String(f.swing.takes ?? 1)} choices={STEPS(1, 5).map((x) => [String(x), hearts(x)] as const)} onPick={(v) => to({ swing: { ...f.swing, takes: Number(v) } })} />.</>;
    if ('dash' in f) return <>Press {key(c, n)} to dash <Pick label="How far" value={String(f.dash.far ?? 4)} choices={[2, 3, 4, 6, 8, 12].map((x) => [String(x), `${x} m`] as const)} words={`${f.dash.far} m`} onPick={(v) => to({ dash: { far: Number(v) } })} />, {often(c, n, 'at most ')}.</>;
    return <>Press {key(c, n)} to make <Pick label="What appears" value={f.make.what} choices={[...new Set([f.make.what, ...throwables(g), ...[...g.kinds].filter(([, k]) => k.mind).map(([k]) => k)])].map((k) => [k, a(nameOf(g, k))] as const)} onPick={(what) => to({ make: { what } })} /> appear before you, {often(c, n, 'at most ')}.</>;
  };
  return (
    <div className="play-group play-can" role="group" aria-label="What you can do">
      <div className="play-says"><p>You have <Pick label="You have" value={String(own)} choices={[['0', 'no hearts'] as const, ...[1, 2, 3, 4, 5, 6, 8, 10].map((n) => [String(n), hearts(n)] as const)]} words={hearts(own)} onPick={(v) => onChange(setHearts(texts, Number(v)))} />.</p></div>
      {all.length > 0 && <h3>What you can do</h3>}
      <div className="play-says">{all.map((c, n) => <p key={c.key} className="play-line"><span>{sentence(c, n)}</span><button type="button" className="play-off" aria-label={`Take away: ${FEATS.find((f) => f.id === featName(c.to))?.name}`} onClick={() => onChange(removeCan(texts, g, n))}>{AWAY}</button></p>)}</div>
      <div className="play-buttons"><Menu label="Something you can do" entries={FEATS.map((f) => ({ label: f.name, detail: f.about, run: () => onChange(addCan(texts, g, f.id)) }))} trigger={<Button>{all.length ? 'Something else you can do' : 'Something you can do'}</Button>} /></div>
    </div>
  );
}

/** How much one of a kind can take, and whether more of them come. */
export function HeartsPanel({ game: g, texts, kind, onChange, onYou }: Props & { kind: string; /** Shows what the one you play can do. */ onYou: () => void }) {
  const h = g.kinds.get(kind)?.hearts, by = hitters(g), waves = wavesOf(g, kind), mind = !!g.kinds.get(kind)?.mind, from = sources(g, kind);
  const set = (to: Parameters<typeof changeHealth>[2]) => onChange(changeHealth(texts, kind, to));
  const wave = (to: Parameters<typeof setWaves>[2]) => onChange(setWaves(g, kind, to));
  const where = (k: string) => (k === 'you' ? 'beside you' : `from any ${nameOf(g, k).toLowerCase()}`);
  return (
    <>
      <div className="play-group" role="group" aria-label="Hearts">
        {h ? <div className="play-says"><p>It has <Pick label="It has" value={String(h.has)} words={hearts(h.has)} choices={[['0', 'no hearts, and can’t be hurt'] as const, ...[1, 2, 3, 4, 5, 8, 10, 15, 20, 30, 50, 100].map((n) => [String(n), hearts(n)] as const)]} onPick={(v) => set(v === '0' ? null : { has: Number(v) })} />.
          {by.map((k) => <span key={k}> {cap(a(nameOf(g, k)))} takes <Pick label={`${cap(a(nameOf(g, k)))} takes`} value={String(h.takes ? h.takes[k] ?? 0 : 1)} choices={STEPS(0, 10).map((n) => [String(n), n ? String(n) : 'none'] as const)} onPick={(v) => set({ takes: { ...Object.fromEntries(by.map((x) => [x, h.takes ? h.takes[x] ?? 0 : 1])), ...h.takes, [k]: Number(v) } })} />.</span>)}
          {' '}When it has none it <Pick label="When it has none it" value={h.then ?? 'bursts'} choices={{ bursts: 'bursts', vanishes: 'vanishes', goes_limp: 'goes limp and lies there', stays: 'stays, and only the rules say more' }} onPick={(then) => set({ then, lies: undefined })} />{h.then === 'goes_limp' && <> for <Pick label="It lies there for" value={String(h.lies ?? 6)} choices={[3, 6, 10, 20, 60, 600].map((n) => [String(n), n === 600 ? 'ten minutes' : n === 60 ? 'a minute' : `${n} seconds`] as const)} words={`${h.lies} seconds`} onPick={(v) => set({ lies: Number(v) })} /></>} and leaves <Pick label="It leaves" value={h.leaves ?? ''} choices={[['', 'nothing'] as const, ...leavable(g).filter((k) => k !== kind).map((k) => [k, a(nameOf(g, k))] as const)]} onPick={(leaves) => set({ leaves })} />.</p></div>
          : <Switch label="Can be hurt" checked={false} onChange={() => set({ has: mind ? 2 : 3 })} />}
        {h && !by.length && !canOf(g).some((c) => featName(c.to) === 'swing') && <p className="muted">Nothing you do hurts it yet. <button type="button" className="play-pick" onClick={onYou}>Give yourself something to do</button></p>}
      </div>
      {mind && <div className="play-group" role="group" aria-label="More of them">
        <Switch label={`More ${several(nameOf(g, kind)).toLowerCase()} come`} checked={!!waves} onChange={(on) => wave(on ? {} : null)} />
        {waves && <div className="play-says"><p>A new one comes <Pick label="From" value={waves.at} words={where(waves.at)} choices={[...from, 'you'].map((k) => [k, where(k)] as const)} onPick={(at) => wave({ at })} /> every <Pick label="Every" value={String(waves.every)} words={`${waves.every} seconds`} choices={[1, 2, 3, 4, 5, 8, 10, 15, 30, 60].map((n) => [String(n), n === 1 ? 'second' : `${n} seconds`] as const)} onPick={(v) => wave({ every: Number(v) })} />, and never more than <Pick label="Never more than" value={String(waves.most ?? 0)} words={String(waves.most ?? 400)} choices={[1, 2, 3, 4, 6, 8, 10, 15, 20, 30, 50].map((n) => [String(n), String(n)] as const)} onPick={(v) => wave({ most: Number(v) })} /> at once.</p></div>}
      </div>}
    </>
  );
}

const DOTS: Record<Exclude<Effect, 'nothing'>, { colour: string; at: readonly (readonly [number, number, number])[] }> = {
  sparks: { colour: '#ffb13d', at: [[24, 20, 3.5], [14, 12, 2], [35, 10, 2], [38, 24, 2.4], [12, 27, 2], [28, 32, 1.8], [20, 7, 1.6], [42, 16, 1.5]] },
  burst: { colour: '#5fc46b', at: [[24, 20, 6], [13, 14, 4], [35, 12, 4.4], [36, 27, 3.6], [14, 28, 3.4], [25, 33, 2.6]] },
  smoke: { colour: '#a7a3b0', at: [[24, 28, 8], [17, 20, 7], [30, 17, 7.5], [24, 10, 6]] },
  dust: { colour: '#cdb592', at: [[10, 30, 5], [19, 31, 6], [30, 31, 6], [39, 30, 4.6], [24, 26, 5]] },
  splash: { colour: '#6bb4e8', at: [[24, 30, 5], [16, 20, 3.2], [32, 19, 3.4], [11, 27, 2.6], [37, 27, 2.8], [24, 10, 2.8]] },
  fire: { colour: '#ff8a2a', at: [[24, 29, 7], [20, 21, 5.4], [28, 20, 5.6], [24, 12, 3.8], [23, 6, 2]] },
};
/** What is seen and heard when something happens with a kind. */
export function FeelsPanel({ game: g, texts, kind, onChange, onHear, onTry }: Props & { kind: string; onHear: (sound: string) => void; onTry: () => void }) {
  const name = useId(), moments = momentsOf(g, kind), [picked, setPicked] = useState<Moment | null>(null);
  const m = moments.find((x) => x.id === picked) ?? moments[0];
  if (!m) return null;
  const now = feelOf(g, kind, m.id), own = g.kinds.get(kind)?.feels?.[m.id] !== undefined, set = (to: Parameters<typeof setFeel>[4]) => onChange(setFeel(texts, g, kind, m.id, to));
  const sounds = [...new Set([...g.sounds.filter((s) => s !== g.file.music && !s.startsWith('step')), ...SOUNDS])];
  return (
    <div className="play-group play-feels" role="group" aria-label="How it feels">
      <h3>How it feels</h3>
      {moments.length > 1 ? <Select label="When" value={m.id} choices={moments.map((x) => ({ value: x.id, label: x.words }))} onChange={(v) => setPicked(v as Moment)} /> : <p>{m.words}</p>}
      <fieldset className="play-effects"><legend className="sr-only">What is seen</legend>
        {EFFECTS.map((e) => <label key={e.id}><input type="radio" name={name} checked={(now.show ?? 'nothing') === e.id} onChange={() => set({ show: e.id })} />
          <span>{e.id !== 'nothing' && <svg viewBox="0 0 48 38" aria-hidden="true" style={{ fill: now.colour ?? DOTS[e.id].colour }}>{DOTS[e.id].at.map(([x, y, r], i) => <circle key={i} cx={x} cy={y} r={r} />)}</svg>}</span>{e.name}</label>)}
      </fieldset>
      {now.show !== 'nothing' && <>
        <Amount label="How much" value={now.much ?? 0.5} min={0.05} max={1} step={0.05} format={(v) => (v < 0.3 ? 'A little' : v < 0.7 ? 'Some' : 'A lot')} onSet={(much) => set({ much })} />
        <label className="play-fact"><span>Color</span><ColourOf label="Its color" value={now.colour ?? (now.show ? DOTS[now.show].colour : '#ffb13d')} onSet={(colour) => set({ colour })} /></label>
      </>}
      {m.id !== 'always' && <div className="play-says"><p>The picture <Pick label="The picture" value={nearestOf(SHAKES, now.shakes ?? 0).id} choices={SHAKES.map((s) => [s.id, s.words] as const)} onPick={(id) => set({ shakes: SHAKES.find((s) => s.id === id)!.is })} />, <Pick label="Time" value={nearestOf(STOPS, now.stops ?? 0).id} choices={STOPS.map((s) => [s.id, s.words] as const)} onPick={(id) => set({ stops: STOPS.find((s) => s.id === id)!.is })} />, and you hear <Pick label="You hear" value={now.play ?? ''} choices={[['', 'nothing'] as const, ...sounds.map((s) => [s, soundName(s).toLowerCase()] as const)]} onPick={(play) => { set({ play }); if (play) onHear(play); }} /> from there.</p></div>}
      <div className="play-buttons"><Button onClick={onTry}>Try it</Button>{own && <Button kind="quiet" onClick={() => set(null)}>As usual again</Button>}</div>
    </div>
  );
}
