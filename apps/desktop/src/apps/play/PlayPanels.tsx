/** The panels beside a game: what is in it, what a chosen thing is set to, what one that moves by itself does, and what happens when. */
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Button, ChoiceMenu, IconButton, Menu, Segmented, Select, Slider, TextField, ValueRow, type MenuEntry } from '../../ui';
import { canDrive } from './play-drive';
import { KEYS, canOf } from './play-fight';
import { keyName, AFTER, ALONE, EYES_WIDE, VIEWS, viewOf, type View, GROUND, LIGHTS, MEETS, MIND, THEN, canBePlayed, cap, comesAfter, partsOf, doWords, howMany, lightOf, listed, meets, nameOf, ofKind, ruleIsAbout, ruleWords, several, speedWords, throwable, whenWords, SOUNDS, soundName, type Do, type Game, type GameFile, type Mind, type Rule, type Thing, type V3, type When } from './play-format';

const GONE = <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M6 6l8 8M14 6l-8 8" /></svg>;
const YOU = <svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="5" r="2.200" /><path d="M10 7.500v5M6.500 9.500h7M10 12.500 7.500 17M10 12.500l2.500 4.500" /></svg>;

/** A kind's own colour, to know it by in a list: that of its largest part. */
export function colourOf(g: Game, kind: string): string | null {
  const parts = (g.kinds.get(kind)?.look?.objects ?? []) as { material?: { colour?: string }; scale?: V3 }[];
  const size = (o: (typeof parts)[number]) => (o.scale ?? [1, 1, 1]).reduce((a, b) => a * Math.max(b, 0.01), 1);
  return [...parts].sort((a, b) => size(b) - size(a)).find((o) => o.material?.colour)?.material?.colour ?? null;
}

/** What is in the game: who you play, what the rules are about, and the rest of the world. */
export function InThisGame({ game: g, look, chosen, onChoose, onGame }: { game: Game; /** A small picture to know a kind by, where it is drawn. */ look: (kind: string) => ReactNode; chosen: string | null; onChoose: (kind: string) => void; onGame: () => void }) {
  const { you, who, find, world } = listed(g);
  const row = (kind: string, icon?: ReactNode) => {
    const n = howMany(g, kind), name = nameOf(g, kind), colour = colourOf(g, kind);
    return (
      <li key={kind}><button type="button" className="play-row" aria-pressed={chosen === kind} onClick={() => (kind === you ? onGame() : onChoose(kind))}>
        {icon ?? (look(kind) || <span className="play-dot" style={colour ? { background: colour } : undefined} />)}<span className="play-row-name">{n > 1 ? several(name) : name}</span>{n > 1 && <span className="play-row-count">{n}</span>}
      </button></li>
    );
  };
  const part = (title: string, kinds: readonly string[]) => kinds.length > 0 && <section aria-label={title}><h3>{title}</h3><ul>{kinds.map((k) => row(k))}</ul></section>;
  return (
    <div className="play-list">
      <section aria-label="You play"><h3>You play</h3><ul>{row(you, YOU)}</ul></section>
      {part('Who lives here', who)}
      {part('To find', find)}
      {part('The world', world)}
      {part('Not standing here', [...g.kinds.keys()].filter((k) => k !== you && howMany(g, k) === 0 && !/cloud/i.test(k) && !GROUND.test(k)))}
    </div>
  );
}

/** Sends what a slider is let go at: a drag is one change. */
export function Amount({ label, value, min, max, step, format, onSet, scale }: { label: string; value: number; min: number; max: number; step: number; format: (v: number) => string; onSet: (v: number) => void; scale?: 'log' }) {
  const [moving, setMoving] = useState<number | null>(null);
  return <Slider label={label} value={moving ?? value} min={min} max={max} step={step} format={format} {...(scale ? { scale } : {})} onChange={setMoving} onCommit={(v) => { setMoving(null); if (v !== value) onSet(v); }} />;
}
export const rounded = (v: number, to = 100) => Math.round(v * to) / to;
const meters = (v: number) => `${rounded(v)} m`;

/** Where the game is seen from, chosen from small pictures of the game itself. */
function Views({ value, pictures, onPick }: { value: View; pictures: Readonly<Partial<Record<View, string>>>; onPick: (v: View) => void }) {
  const name = useId();
  return (
    <fieldset className="play-views"><legend>View</legend>
      {VIEWS.map((v) => <label key={v.id}><input type="radio" name={name} checked={value === v.id} onChange={() => onPick(v.id)} /><span className="play-seen">{pictures[v.id] && <img src={pictures[v.id]} alt="" draggable={false} />}</span>{v.name}</label>)}
    </fieldset>
  );
}

/** How the game is played and lit, while nothing is chosen. */
export type GamePart = 'you' | 'seen' | 'feels';
const GAME_PARTS: readonly { value: GamePart; label: string }[] = [{ value: 'you', label: 'You' }, { value: 'seen', label: 'Picture' }, { value: 'feels', label: 'Feels' }];
export function GamePanel({ game: g, part, onPart, can, feels, car, onPlayAs, views, onViews, onChange }: { game: Game; part: GamePart; onPart: (part: GamePart) => void; /** What the one you play can do, and what is seen and heard with it. */ can: ReactNode; feels: ReactNode; /** How the one you play goes, when it is on wheels. */ car: ReactNode; /** Another is who you play; without one, a car that comes with Play. */ onPlayAs: (kind: string | null) => void; /** Small pictures of it, from each view. */ views: Readonly<Partial<Record<View, string>>>; /** Asks for them, if they are not of what it looks like now. */ onViews: () => void; onChange: (change: (f: GameFile) => void) => void }) {
  // Once nothing has changed for a moment.
  useEffect(() => { if (part !== 'seen') return undefined; const t = window.setTimeout(onViews, 300); return () => window.clearTimeout(t); }, [onViews, part]);
  const f = g.file, light = lightOf(f.sky), view = viewOf(f), bodies = [...g.kinds.keys()].filter((k) => canBePlayed(g, k) || canDrive(g, k)), drives = !!g.kinds.get(f.play)?.drive, cars = bodies.some((k) => canDrive(g, k));
  return (
    <div className="play-inspector" aria-label="This game">
      <Segmented wide label="About the game" value={part} choices={GAME_PARTS} onChange={onPart} />
      {part === 'you' && <>
        <Select label="Who you play" value={f.play} choices={[...bodies.map((k) => ({ value: k, label: nameOf(g, k) })), ...(cars ? [] : [{ value: '+', label: 'A car' }])]} onChange={(v) => onPlayAs(v === '+' ? null : v)} />
        {drives ? car : <><Amount label="Speed" value={f.moves?.speed ?? 4.2} min={1} max={12} step={0.1} format={(v) => `${rounded(v, 10)} m/s`} onSet={(v) => onChange((n) => { n.moves = { ...n.moves, speed: rounded(v, 10) }; })} />
          <Amount label="Jump" value={f.moves?.jump ?? 1.2} min={0.2} max={5} step={0.1} format={meters} onSet={(v) => onChange((n) => { n.moves = { ...n.moves, jump: rounded(v, 10) }; })} /></>}
        {can}
      </>}
      {part === 'seen' && <>
        <Views value={view.id} pictures={views} onPick={(id) => onChange((n) => { if (id === 'behind') delete n.camera; else n.camera = { view: id }; })} />
        {view.id === 'eyes' ? <Amount label="How wide you see" value={f.camera?.wide ?? EYES_WIDE} min={40} max={100} step={1} format={(v) => `${Math.round(v)}°`} onSet={(v) => onChange((n) => { n.camera = { ...n.camera, wide: Math.round(v) }; })} />
          : <Amount label="Camera" value={f.camera?.back ?? view.back} min={view.from} max={view.to} step={0.5} format={(v) => `${rounded(v)} m ${view.words}`} onSet={(v) => onChange((n) => { n.camera = { ...n.camera, back: v }; })} />}
        <div className="play-group">
          <h3>Light</h3>
          <Segmented label="Light" value={light ?? ''} choices={LIGHTS.map((l) => ({ value: l.id, label: l.name }))} onChange={(id) => onChange((n) => { n.sky = structuredClone(LIGHTS.find((l) => l.id === id)!.sky); })} />
          <Amount label="How far you see" value={f.sky?.clear ?? 600} min={30} max={2000} step={10} scale="log" format={(v) => `${Math.round(v)} m`} onSet={(v) => onChange((n) => { n.sky = { ...n.sky, clear: Math.round(v / 10) * 10 }; })} />
        </div>
      </>}
      {part === 'feels' && <>
        {g.sounds.length > 0 && <Select label="Music" value={f.music ?? ''} choices={[{ value: '', label: 'None' }, ...g.sounds.map((s) => ({ value: s, label: cap(s) }))]} onChange={(v) => onChange((n) => { if (v) n.music = v; else delete n.music; })} />}
        {feels}
      </>}
    </div>
  );
}

const STEP = { back: <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M12 5.500 7.500 10l4.500 4.500" /></svg>, on: <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M8 5.500 12.500 10 8 14.500" /></svg> };

/** A word of a sentence that is pressed to make it another. */
export function Pick<T extends string>({ label, value, words, shown, choices, onPick }: { label: string; value: T; /** The word as it stands in the sentence, when its choice says more. */ shown?: string; /** What stands there when it is none of the choices. */ words?: string; choices: Readonly<Record<T, string>> | readonly (readonly [T, string])[]; onPick: (v: T) => void }) {
  const all = (Array.isArray(choices) ? choices : Object.entries(choices)) as readonly (readonly [T, string])[];
  return <ChoiceMenu label={label} side="bottom" value={value} onChange={onPick} choices={all.map(([v, l]) => ({ value: v, label: cap(l) }))}
    trigger={<button type="button" className="play-pick" aria-label={`${label}: ${all.find(([v]) => v === value)?.[1] ?? words ?? ''}`}>{shown ?? all.find(([v]) => v === value)?.[1] ?? words}</button>} />;
}
const WHAT_THEN = MEETS.map((m) => [m.id, m.words] as const);

/** One that moves by itself, as sentences whose words are pressed to change them. They are for all of its kind. */
export function MindSays({ game: g, thing: t, onMind, onMeets }: { game: Game; thing: Thing; onMind: (to: Partial<Mind>) => void; onMeets: (kind: string, id: string) => void }) {
  const mind: Mind = { ...MIND, ...g.kinds.get(t.kind)?.mind }, then = mind.then!;
  const thrown = throwable(g, t.kind), says = mind.says ?? [];
  const met = (kind: string, when: string) => <p>{when}, <Pick label={when} value={meets(g, kind)} words="something else happens" choices={WHAT_THEN} onPick={(id) => onMeets(kind, id)} />.</p>;
  return (
    <>
      <div className="play-says" role="group" aria-label="What it does">
        <p>It <Pick label="By itself it" value={mind.alone!} choices={ALONE} onPick={(alone) => onMind({ alone })} />.</p>
        <p>When it sees you, it <Pick label="When it sees you, it" value={then} choices={THEN} onPick={(v) => onMind({ then: v })} />.</p>
        {then === 'talks' && <div className="play-talk">{says.map((line, i) => <Says key={i} label={i ? `Then it says (${i + 1})` : 'It says'} words={line} onWords={(words) => onMind({ says: words ? says.map((s, x) => (x === i ? words : s)) : says.filter((_, x) => x !== i) })} empty={says.length > 1} />)}
          <button type="button" className="play-more" onClick={() => onMind({ says: [...says, 'And one more thing'] })}>Something more to say</button></div>}
        {then === 'throws' && thrown.length > 0 && <p>It throws <Pick label="It throws" value={mind.throws ?? ''} words="nothing" choices={thrown.map((k) => [k, `a ${nameOf(g, k).toLowerCase()}`] as const)} onPick={(v) => onMind({ throws: v })} />.</p>}
        {then === 'throws' && mind.throws ? met(mind.throws, 'When that hits you') : then !== 'talks' && met(t.kind, comesAfter(g, t.kind) ? 'When it catches you' : 'When you touch it')}
        {(comesAfter(g, t.kind) || then === 'follows') && <p>When it loses you, it <Pick label="When it loses you, it" value={mind.after!} choices={AFTER} onPick={(after) => onMind({ after })} />.</p>}
      </div>
      {then !== 'nothing' && <Amount label="Sees" value={mind.sees!} min={1} max={30} step={0.5} scale="log" format={meters} onSet={(v) => onMind({ sees: rounded(v, 10) })} />}
      {(mind.alone !== 'stands' || !['talks', 'throws', 'nothing'].includes(then)) && <Amount label="Speed" value={mind.speed!} min={0.5} max={10} step={0.1} format={(v) => speedWords(g, v)} onSet={(v) => onMind({ speed: rounded(v, 10) })} />}
    </>
  );
}

/** Which of its kind it is, and the way to the others. */
export function Which({ game: g, thing: t, onGo }: { game: Game; thing: Thing; onGo: (id: string) => void }) {
  const all = ofKind(g, t.kind), i = all.findIndex((x) => x.id === t.id);
  const go = (by: number) => onGo(all[(i + by + all.length) % all.length]!.id);
  return (
    <header className="play-of">
      <strong data-own-name>{nameOf(g, t.kind)}</strong>
      {all.length > 1 && <span className="play-which"><IconButton label="The one before" icon={STEP.back} onClick={() => go(-1)} /><span className="muted">{`${i + 1} of ${all.length}`}</span><IconButton label="The next one" icon={STEP.on} onClick={() => go(1)} /></span>}
    </header>
  );
}

/** Where a thing stands, how large it is and which way it is turned. */
export function PlaceRows({ game: g, thing: t, onSet }: { game: Game; thing: Thing; onSet: (to: Partial<Omit<Thing, 'id' | 'kind'>>) => void }) {
  const turn = t.turn ?? [0, 0, 0], flat = g.file.flat !== undefined;
  const [draft, setDraft] = useState<V3 | null>(null);
  useEffect(() => setDraft(null), [t]);
  /** A row's value while it is dragged is shown, and kept when it is let go. */
  const spot = (axis: 0 | 1 | 2, label: string) => <ValueRow label={label} value={rounded((draft ?? t.at)[axis])} min={-5000} max={5000} step={0.1} unit="m" onChange={(v, live) => { const at: V3 = [...t.at]; at[axis] = v; if (live) setDraft(at); else { setDraft(null); onSet({ at }); } }} />;
  const turned = (axis: 0 | 1 | 2, label: string) => <Amount label={label} value={(((turn[axis] % 360) + 540) % 360) - 180} min={-180} max={180} step={1} format={(v) => `${Math.round(v)}°`} onSet={(v) => { const to: V3 = [...turn]; to[axis] = Math.round(v); onSet({ turn: to }); }} />;
  return (
    <>
      <Amount label="Size" value={t.size ?? 1} min={0.1} max={10} step={0.05} scale="log" format={(v) => `${Math.round(v * 100)}%`} onSet={(v) => onSet({ size: rounded(v) === 1 ? undefined : rounded(v) } as Partial<Thing>)} />
      {!flat && <>{turned(2, 'Turned')}{turned(1, 'Tilted ahead')}{turned(0, 'Tilted aside')}</>}
      <div className="play-group"><h3>Where it stands</h3>{spot(0, 'Across')}{!flat && spot(1, 'Along')}{spot(2, 'Height')}</div>
    </>
  );
}

/** A picture that repeats over each part of a kind: bricks on a wall, sand on the ground. */
export function Surfaces({ game: g, kind, files, onPaper, onColour, onPicture }: { game: Game; kind: string; /** A part has another color. */ onColour: (part: string, colour: string) => void; /** The pictures the game has. */ files: readonly string[]; onPaper: (part: string, to: { picture?: string | null; across?: number }) => void; /** One from Mobius or this computer is chosen for it. */ onPicture: (part: string, from: 'mobius' | 'computer') => void }) {
  const parts = partsOf(g, kind).slice(0, 8);
  if (!parts.length) return null;
  const named = (path: string) => soundName(path.slice(path.lastIndexOf('/') + 1).replace(/\.[a-z]+$/i, ''));
  return (
    <div className="play-group play-surfaces">
      <h3>What it is made of</h3>
      {parts.map((p) => {
        const name = p.name || nameOf(g, kind);
        return (
          <div key={p.name} className="play-surface">
            <span>{name}</span>
            {/* In a place of its own: an open menu puts more beside its button, which would push it to the next row. */}
            <div>{!p.picture && <ColourOf label={`Color of ${name.toLowerCase()}`} value={p.colour} onSet={(c) => onColour(p.name, c)} />}<Menu label={`Picture on ${name.toLowerCase()}`} entries={[
              ...files.filter((f) => f !== p.picture).map((f) => ({ label: named(f), run: () => onPaper(p.name, { picture: f }) })),
              { label: 'A picture from Mobius…', run: () => onPicture(p.name, 'mobius'), separated: files.length > 0 }, { label: 'From this computer…', run: () => onPicture(p.name, 'computer') },
              ...(p.picture ? [{ label: 'Plain color', run: () => onPaper(p.name, { picture: null }), separated: true }] : []),
            ]} trigger={<button type="button" className="play-pick" aria-label={`Picture on ${name.toLowerCase()}: ${p.picture ? named(p.picture) : 'plain color'}`}>{p.picture ? named(p.picture) : 'Plain color'}</button>} /></div>
            {p.picture && <Amount label="One is" value={p.across} min={0.1} max={20} step={0.1} scale="log" format={(v) => `${rounded(v)} m`} onSet={(v) => onPaper(p.name, { across: rounded(v) })} />}
          </div>
        );
      })}
    </div>
  );
}

/** A color, which is one change once it is chosen, however long one looked for it. */
export function ColourOf({ label, value, onSet }: { label: string; value: string; onSet: (colour: string) => void }) {
  const [now, setNow] = useState(value), wait = useRef<number | undefined>(undefined), set = useRef(onSet);
  set.current = onSet;
  useEffect(() => setNow(value), [value]);
  useEffect(() => () => window.clearTimeout(wait.current), []);
  return <input type="color" aria-label={label} title={label} value={now} onChange={(e) => { const to = e.target.value; setNow(to); window.clearTimeout(wait.current); wait.current = window.setTimeout(() => set.current(to), 250); }} />;
}

/** What happens when, as sentences: all of it, or what has to do with the kind chosen. */
export function RulesPanel({ game: g, kind, onRules, onAll, onHear, onOpen }: { game: Game; kind: string | null; onRules: (rules: Rule[]) => void; onAll: () => void; /** Plays a sound, to hear what it is. */ onHear: (sound: string) => void; /** Shows one as steps. */ onOpen: (rule: number) => void }) {
  const shown = g.rules.map((rule, i) => ({ rule, i })).filter(({ rule }) => (!rule.in || rule.in === g.level) && (!kind || ruleIsAbout(rule, kind)));
  const edit = (i: number, change: (r: Rule) => void) => { const next = structuredClone(g.rules) as Rule[]; change(next[i]!); onRules(next); };
  const n = kind ? howMany(g, kind) : 0;
  const others = [...new Set(g.things.map((t) => t.kind))];
  const named = (k: string) => several(nameOf(g, k)).toLowerCase();
  const own = g.sounds.filter((s) => s !== g.file.music && !s.startsWith('step')), first = 'coin';
  const sounds = [...own.map((s) => ({ value: s, label: soundName(s), group: 'This game’s' })), ...SOUNDS.filter((s) => !own.includes(s)).map((s) => ({ value: s, label: soundName(s), group: 'Every game’s' }))];
  const more = (rule: Rule, i: number): MenuEntry[] => {
    const add = (does: Do) => () => edit(i, (r) => { const end = r.do.findIndex((d) => d === 'win' || d === 'go_back' || (typeof d === 'object' && 'go_to' in d)); r.do.splice(end < 0 ? r.do.length : end, 0, does); });
    const what = 'touches' in rule.when ? rule.when.touches.what : 'hits' in rule.when ? rule.when.hits : 'runs_out' in rule.when ? rule.when.runs_out : null;
    const comes = [...g.kinds.keys()].filter((k) => k !== g.file.play && !GROUND.test(k) && (g.kinds.get(k)!.mind || g.kinds.get(k)!.body?.near !== undefined || g.kinds.get(k)!.body?.as === 'falls'));
    return [
      ...(what ? [{ label: 'It lights up', run: add({ light: 'it' }) }, { label: 'It disappears', run: add({ vanish: 'it' }) }, { label: `Adds one to ${named(what)}`, run: add({ count: named(what) }) }] : []),
      ...others.filter((k) => g.kinds.get(k)?.look?.light && k !== what).map((k) => ({ label: doWords(g, { light: k }), run: add({ light: k }) })),
      // Which one is chosen on its row, where each is heard.
      ...(rule.do.some((d) => typeof d === 'object' && 'play' in d) ? [] : [{ label: 'Play a sound', run: () => { add({ play: first })(); onHear(first); }, separated: true }]),
      { label: 'Say something', run: add({ say: 'Well done' }) },
      ...comes.map((k, n) => ({ label: doWords(g, { make: { what: k, at: what ? 'it' : 'you' } }), run: add({ make: { what: k, at: what ? 'it' : 'you' } }), separated: n === 0 })),
      ...others.filter((k) => g.kinds.get(k)?.hearts).map((k) => ({ label: doWords(g, { hurt: k === what ? 'it' : k }), run: add({ hurt: k === what ? 'it' : k }) })),
      { label: 'You lose a heart', run: add('lose_heart'), separated: true }, { label: 'You get a heart back', run: add('gain_heart') },
      { label: 'Going back starts from here', run: add('keep') },
      { label: 'Back to the last firm ground', run: add('go_back') }, { label: 'Back to the start', run: add('back_to_start') },
      ...g.levels.filter((l) => l.id !== g.level).map((l, at) => ({ label: `On to ${l.name}`, run: add({ go_to: l.id }), separated: at === 0 })),
      { label: 'You win', run: add('win') },
    ].filter((e) => !rule.do.some((d) => doWords(g, d) === e.label));
  };
  const counts = [...new Set(g.rules.flatMap((r) => r.do.flatMap((d) => (typeof d === 'object' && 'count' in d ? [d.count] : []))))];
  const whens: When[] = [
    ...(kind ? [kind] : others.filter((k) => k !== g.file.play)).map((what): When => ({ touches: { what, first_time: true } })),
    ...(kind ? [kind] : others).filter((k) => g.kinds.get(k)?.mind).flatMap((k): When[] => [{ lands_on: k }, { sees: k }]),
    ...(kind ? [kind] : others).filter((k) => g.kinds.get(k)?.look?.light).map((k): When => ({ all_lit: k })),
    ...counts.map((what): When => ({ counted: { what, reaches: 10 } })),
    ...(!kind && g.things.some((t) => t.ground?.some((s) => s.race)) ? [{ finishes: 1 }, { finishes: 3 }] : []),
    ...(kind ? [kind] : others).filter((k) => g.kinds.get(k)?.hearts).flatMap((k): When[] => [{ hits: k }, { runs_out: k }]),
    ...(kind ? [] : [{ every: 1 }, ...KEYS.filter((k) => !canOf(g).some((c) => c.key === k) && !g.rules.some((r) => 'pressed' in r.when && r.when.pressed === k)).slice(0, 1).map((pressed): When => ({ pressed }))]),
    ...(kind || g.rules.some((r) => 'falls_below' in r.when) ? [] : [{ falls_below: -10 }]),
  ].filter((w) => !g.rules.some((r) => JSON.stringify(r.when) === JSON.stringify(w) || ('touches' in w && 'touches' in r.when && r.when.touches.what === w.touches.what)));
  const begin = (when: When) => () => onRules([...g.rules, { ...(g.levels.length > 1 && ('all_lit' in when || 'counted' in when) && { in: g.level }), when, do: 'falls_below' in when ? ['go_back'] : 'lands_on' in when ? [{ vanish: 'it' }] : 'sees' in when ? [{ say: 'Somebody saw you' }] : 'every' in when || 'pressed' in when || 'hits' in when ? [] : 'runs_out' in when ? [{ count: named(when.runs_out) }] : 'touches' in when ? [g.kinds.get(when.touches.what)?.look?.light ? { light: 'it' } : { vanish: 'it' }] : ['win'] }]);
  return (
    <div className="play-inspector" aria-label="What it does">
      {kind && <header className="play-of"><span className="muted">{n > 1 ? `All ${n} do the same` : 'Its rules'}</span><Button kind="quiet" onClick={onAll}>All rules</Button></header>}
      {shown.length === 0 && <p className="muted">{kind ? 'Nothing happens with it yet.' : 'Nothing happens in this game yet.'}</p>}
      {shown.map(({ rule, i }) => (
        <section key={i} className="play-rule" aria-label={ruleWords(g, rule)}>
          <h3><button type="button" className="play-rule-open" title="Show its steps" onClick={() => onOpen(i)}>{ruleWords(g, rule)}</button><IconButton label="Take this rule away" icon={GONE} onClick={() => onRules(g.rules.filter((_, x) => x !== i) as Rule[])} /></h3>
          {'pressed' in rule.when && <Select label="The key" value={rule.when.pressed} choices={KEYS.map((k) => ({ value: k, label: cap(keyName(k)) }))} onChange={(pressed) => edit(i, (r) => { r.when = { pressed }; })} />}
          {'every' in rule.when && <ValueRow label="Every" value={rule.when.every} min={0.1} max={3600} step={0.5} unit="s" onChange={(v, live) => { if (!live) edit(i, (r) => { r.when = { every: rounded(v, 10) }; }); }} />}
          {'counted' in rule.when && <ValueRow label="How many" value={rule.when.counted.reaches} min={1} max={9999} onChange={(v, live) => { if (!live) edit(i, (r) => { if ('counted' in r.when) r.when.counted.reaches = Math.round(v); }); }} />}
          <ul>{rule.do.map((d, at) => (
            <li key={at}>{typeof d === 'object' && 'say' in d ? <Says label="Says" words={d.say} onWords={(say) => edit(i, (r) => { r.do[at] = { say }; })} />
              : typeof d === 'object' && 'play' in d ? <Select label="Plays" quiet value={d.play} choices={sounds} onChange={(play) => { edit(i, (r) => { r.do[at] = { play }; }); onHear(play); }} /> : typeof d === 'object' && 'choose' in d ? <button type="button" className="play-rule-open" title="Show its steps" onClick={() => onOpen(i)}>{doWords(g, d)}</button> : <span>{doWords(g, d)}</span>}
              <IconButton label={`Take away “${doWords(g, d)}”`} icon={GONE} onClick={() => edit(i, (r) => { r.do.splice(at, 1); })} /></li>
          ))}</ul>
          <Menu label="What else happens" entries={more(rule, i)} trigger={<button type="button" className="play-more">Add what happens</button>} />
        </section>
      ))}
      {whens.length > 0 && <div><Menu label="A new rule" entries={whens.map((w) => ({ label: whenWords(g, w), run: begin(w) }))} trigger={<Button>New rule</Button>} /></div>}
    </div>
  );
}
function Says({ label, words, onWords, empty }: { label: string; words: string; onWords: (words: string) => void; /** Left empty, it goes. */ empty?: boolean }) {
  const [text, setText] = useState(words);
  useEffect(() => setText(words), [words]);
  const done = () => { const now = text.trim(); if ((now || empty) && now !== words) onWords(now); else setText(words); };
  return <TextField label={label} value={text} maxLength={120} onChange={setText} onBlur={done} onKeyDown={(e) => { if (e.key === 'Enter') done(); }} />;
}
