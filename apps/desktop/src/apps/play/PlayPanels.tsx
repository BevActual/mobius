/** The panels beside a game: what is in it, what a chosen thing is set to, what happens when, and sharing it. */
import { useEffect, useState, type ReactNode } from 'react';
import { Button, IconButton, Menu, Segmented, Select, Slider, Switch, TextField, ValueRow, type MenuEntry } from '../../ui';
import { LIGHTS, cap, doWords, howMany, lightOf, listed, nameOf, ofKind, ruleIsAbout, several, whenWords, type Do, type Game, type GameFile, type Rule, type Thing, type V3, type When } from './play-format';

const GONE = <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M6 6l8 8M14 6l-8 8" /></svg>;
const YOU = <svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="5" r="2.200" /><path d="M10 7.500v5M6.500 9.500h7M10 12.500 7.500 17M10 12.500l2.500 4.500" /></svg>;

/** A kind's own colour, to know it by in a list: that of its largest part. */
function colourOf(g: Game, kind: string): string | null {
  const parts = (g.kinds.get(kind)?.look?.objects ?? []) as { material?: { colour?: string }; scale?: V3 }[];
  const size = (o: (typeof parts)[number]) => (o.scale ?? [1, 1, 1]).reduce((a, b) => a * Math.max(b, 0.01), 1);
  return [...parts].sort((a, b) => size(b) - size(a)).find((o) => o.material?.colour)?.material?.colour ?? null;
}

/** What is in the game: who you play, what the rules are about, and the rest of the world. */
export function InThisGame({ game: g, chosen, onChoose, onGame }: { game: Game; chosen: string | null; onChoose: (kind: string) => void; onGame: () => void }) {
  const { you, find, world } = listed(g);
  const row = (kind: string, icon?: ReactNode) => {
    const n = howMany(g, kind), name = nameOf(g, kind), colour = colourOf(g, kind);
    return (
      <li key={kind}><button type="button" className="play-row" aria-pressed={chosen === kind} onClick={() => (kind === you ? onGame() : onChoose(kind))}>
        {icon ?? <span className="play-dot" style={colour ? { background: colour } : undefined} />}<span className="play-row-name">{n > 1 ? several(name) : name}</span>{n > 1 && <span className="play-row-count">{n}</span>}
      </button></li>
    );
  };
  const part = (title: string, kinds: readonly string[]) => kinds.length > 0 && <section aria-label={title}><h3>{title}</h3><ul>{kinds.map((k) => row(k))}</ul></section>;
  return (
    <div className="play-list">
      <section aria-label="You play"><h3>You play</h3><ul>{row(you, YOU)}</ul></section>
      {part('To find', find)}
      {part('The world', world)}
    </div>
  );
}

/** Sends what a slider is let go at: a drag is one change. */
function Amount({ label, value, min, max, step, format, onSet, scale }: { label: string; value: number; min: number; max: number; step: number; format: (v: number) => string; onSet: (v: number) => void; scale?: 'log' }) {
  const [moving, setMoving] = useState<number | null>(null);
  return <Slider label={label} value={moving ?? value} min={min} max={max} step={step} format={format} {...(scale ? { scale } : {})} onChange={setMoving} onCommit={(v) => { setMoving(null); if (v !== value) onSet(v); }} />;
}
const rounded = (v: number, to = 100) => Math.round(v * to) / to;
const meters = (v: number) => `${rounded(v)} m`;

/** How the game is played and lit, while nothing is chosen. */
export function GamePanel({ game: g, onChange }: { game: Game; onChange: (change: (f: GameFile) => void) => void }) {
  const f = g.file, light = lightOf(f.sky);
  return (
    <div className="play-inspector" aria-label="This game">
      <header><strong>{nameOf(g, f.play)}</strong><span className="muted">Who you play</span></header>
      <Amount label="Speed" value={f.moves?.speed ?? 4.2} min={1} max={12} step={0.1} format={(v) => `${rounded(v, 10)} m/s`} onSet={(v) => onChange((n) => { n.moves = { ...n.moves, speed: rounded(v, 10) }; })} />
      <Amount label="Jump" value={f.moves?.jump ?? 1.2} min={0.2} max={5} step={0.1} format={meters} onSet={(v) => onChange((n) => { n.moves = { ...n.moves, jump: rounded(v, 10) }; })} />
      <Amount label="Camera" value={f.camera?.back ?? 7.5} min={2} max={25} step={0.5} format={(v) => `${rounded(v)} m back`} onSet={(v) => onChange((n) => { n.camera = { ...n.camera, back: v }; })} />
      <div className="play-group">
        <h3>Light</h3>
        <Segmented label="Light" value={light ?? ''} choices={LIGHTS.map((l) => ({ value: l.id, label: l.name }))} onChange={(id) => onChange((n) => { n.sky = structuredClone(LIGHTS.find((l) => l.id === id)!.sky); })} />
        <Amount label="View" value={f.sky?.clear ?? 600} min={30} max={2000} step={10} scale="log" format={(v) => `${Math.round(v)} m`} onSet={(v) => onChange((n) => { n.sky = { ...n.sky, clear: Math.round(v / 10) * 10 }; })} />
      </div>
      {g.sounds.length > 0 && <Select label="Music" value={f.music ?? ''} choices={[{ value: '', label: 'None' }, ...g.sounds.map((s) => ({ value: s, label: cap(s) }))]} onChange={(v) => onChange((n) => { if (v) n.music = v; else delete n.music; })} />}
      <p className="muted">Press a thing in the game to choose it, and drag it to where it should stand. Drag beside it to look round.</p>
    </div>
  );
}

const STEP = { back: <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M12 5.500 7.500 10l4.500 4.500" /></svg>, on: <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M8 5.500 12.500 10 8 14.500" /></svg> };

/** One thing of the game: where it stands, how large it is, and whether it goes there and back. */
export function ThingPanel({ game: g, thing: t, onSet, onMore, onDelete, onGo }: { game: Game; thing: Thing; onSet: (to: Partial<Omit<Thing, 'id' | 'kind'>>) => void; onMore: () => void; onDelete: () => void; onGo: (id: string) => void }) {
  const all = ofKind(g, t.kind), i = all.findIndex((x) => x.id === t.id);
  const turn = t.turn ?? [0, 0, 0];
  const go = (by: number) => onGo(all[(i + by + all.length) % all.length]!.id);
  const [draft, setDraft] = useState<Partial<Thing> | null>(null);
  useEffect(() => setDraft(null), [t]);
  const now = { ...t, ...draft }, travels = now.travels;
  /** A row's value while it is dragged is shown, and kept when it is let go. */
  const to = (part: Partial<Thing>, live?: boolean) => { if (live) setDraft(part); else { setDraft(null); onSet(part); } };
  const spot = (axis: 0 | 1 | 2, label: string) => <ValueRow label={label} value={rounded(now.at[axis])} min={-5000} max={5000} step={0.1} unit="m" onChange={(v, live) => { const at: V3 = [...t.at]; at[axis] = v; to({ at }, live); }} />;
  const way = (axis: 0 | 1 | 2, label: string) => travels && <ValueRow label={label} value={rounded(travels.by[axis])} min={-500} max={500} step={0.5} unit="m" onChange={(v, live) => { const by: V3 = [...travels.by]; by[axis] = v; to({ travels: { ...travels, by } }, live); }} />;
  return (
    <div className="play-inspector" aria-label={`This ${nameOf(g, t.kind).toLowerCase()}`}>
      <header className="play-of">
        <strong>{nameOf(g, t.kind)}</strong>
        {all.length > 1 && <span className="play-which"><IconButton label="The one before" icon={STEP.back} onClick={() => go(-1)} /><span className="muted">{`${i + 1} of ${all.length}`}</span><IconButton label="The next one" icon={STEP.on} onClick={() => go(1)} /></span>}
      </header>
      <Amount label="Size" value={t.size ?? 1} min={0.2} max={5} step={0.05} scale="log" format={(v) => `${Math.round(v * 100)}%`} onSet={(v) => onSet({ size: rounded(v) === 1 ? undefined : rounded(v) } as Partial<Thing>)} />
      <Amount label="Turned" value={((turn[2] % 360) + 540) % 360 - 180} min={-180} max={180} step={1} format={(v) => `${Math.round(v)}°`} onSet={(v) => onSet({ turn: [turn[0], turn[1], Math.round(v)] })} />
      <div className="play-group"><h3>Where it stands</h3>{spot(0, 'Across')}{spot(1, 'Along')}{spot(2, 'Height')}</div>
      <div className="play-group">
        <Switch label="Goes there and back" checked={!!t.travels} onChange={(on) => onSet({ travels: on ? { by: [0, 4, 0], seconds: 8 } : undefined } as Partial<Thing>)} />
        {travels && <>{way(0, 'Across')}{way(1, 'Along')}{way(2, 'Up')}<ValueRow label="There and back takes" value={travels.seconds} min={0.5} max={600} step={0.5} unit="s" onChange={(v, live) => to({ travels: { ...travels, seconds: v } }, live)} /></>}
      </div>
      <div className="play-buttons"><Button onClick={onMore}>One more</Button><Button danger onClick={onDelete}>Delete</Button></div>
    </div>
  );
}

/** What happens when, as sentences: all of it, or what has to do with the kind chosen. */
export function RulesPanel({ game: g, kind, onRules, onAsk, onAll }: { game: Game; kind: string | null; onRules: (rules: Rule[]) => void; onAsk: ((words: string) => void) | undefined; onAll: () => void }) {
  const [words, setWords] = useState('');
  const shown = g.rules.map((rule, i) => ({ rule, i })).filter(({ rule }) => !kind || ruleIsAbout(rule, kind));
  const edit = (i: number, change: (r: Rule) => void) => { const next = structuredClone(g.rules) as Rule[]; change(next[i]!); onRules(next); };
  const n = kind ? howMany(g, kind) : 0;
  const others = [...new Set(g.things.map((t) => t.kind))];
  const named = (k: string) => several(nameOf(g, k)).toLowerCase();
  const more = (rule: Rule, i: number): MenuEntry[] => {
    const add = (does: Do) => () => edit(i, (r) => { const end = r.do.findIndex((d) => d === 'win' || d === 'go_back'); r.do.splice(end < 0 ? r.do.length : end, 0, does); });
    const what = 'touches' in rule.when ? rule.when.touches.what : null;
    return [
      ...(what ? [{ label: 'It lights up', run: add({ light: 'it' }) }, { label: 'It disappears', run: add({ vanish: 'it' }) }, { label: `Adds one to ${named(what)}`, run: add({ count: named(what) }) }] : []),
      ...others.filter((k) => g.kinds.get(k)?.look?.light && k !== what).map((k) => ({ label: doWords(g, { light: k }), run: add({ light: k }) })),
      ...g.sounds.filter((s) => s !== g.file.music).map((s, at) => ({ label: `${cap(s)} plays`, run: add({ play: s }), separated: at === 0 })),
      { label: 'Say something', run: add({ say: 'Well done' }), separated: true },
      { label: 'Back to the last firm ground', run: add('go_back') },
      { label: 'You win', run: add('win') },
    ].filter((e) => !rule.do.some((d) => doWords(g, d) === e.label));
  };
  const counts = [...new Set(g.rules.flatMap((r) => r.do.flatMap((d) => (typeof d === 'object' && 'count' in d ? [d.count] : []))))];
  const whens: When[] = [
    ...(kind ? [kind] : others.filter((k) => k !== g.file.play)).map((what): When => ({ touches: { what, first_time: true } })),
    ...(kind ? [kind] : others).filter((k) => g.kinds.get(k)?.look?.light).map((k): When => ({ all_lit: k })),
    ...counts.map((what): When => ({ counted: { what, reaches: 10 } })),
    ...(kind || g.rules.some((r) => 'falls_below' in r.when) ? [] : [{ falls_below: -10 }]),
  ].filter((w) => !g.rules.some((r) => JSON.stringify(r.when) === JSON.stringify(w)));
  const begin = (when: When) => () => onRules([...g.rules, { when, do: 'falls_below' in when ? ['go_back'] : 'touches' in when ? [g.kinds.get(when.touches.what)?.look?.light ? { light: 'it' } : { vanish: 'it' }] : ['win'] }]);
  const send = () => { if (words.trim() && onAsk) { onAsk(words); setWords(''); } };
  return (
    <div className="play-inspector" aria-label="What it does">
      {kind
        ? <header className="play-of"><span><strong>{n > 1 ? several(nameOf(g, kind)) : nameOf(g, kind)}</strong>{n > 1 && <span className="muted">{`All ${n} do the same`}</span>}</span><Button kind="quiet" onClick={onAll}>All rules</Button></header>
        : <header><strong>What it does</strong></header>}
      {shown.length === 0 && <p className="muted">{kind ? 'Nothing happens with it yet.' : 'Nothing happens in this game yet.'}</p>}
      {shown.map(({ rule, i }) => (
        <section key={i} className="play-rule" aria-label={whenWords(g, rule.when)}>
          <h3><span>{whenWords(g, rule.when)}</span><IconButton label="Take this rule away" icon={GONE} onClick={() => onRules(g.rules.filter((_, x) => x !== i) as Rule[])} /></h3>
          {'counted' in rule.when && <ValueRow label="How many" value={rule.when.counted.reaches} min={1} max={9999} onChange={(v, live) => { if (!live) edit(i, (r) => { if ('counted' in r.when) r.when.counted.reaches = Math.round(v); }); }} />}
          <ul>{rule.do.map((d, at) => (
            <li key={at}>{typeof d === 'object' && 'say' in d ? <Says words={d.say} onWords={(say) => edit(i, (r) => { r.do[at] = { say }; })} /> : <span>{doWords(g, d)}</span>}
              <IconButton label={`Take away “${doWords(g, d)}”`} icon={GONE} onClick={() => edit(i, (r) => { r.do.splice(at, 1); })} /></li>
          ))}</ul>
          <Menu label="What else happens" entries={more(rule, i)} trigger={<button type="button" className="play-more">Add what happens</button>} />
        </section>
      ))}
      {whens.length > 0 && <div><Menu label="A new rule" entries={whens.map((w) => ({ label: whenWords(g, w), run: begin(w) }))} trigger={<Button>New rule</Button>} /></div>}
      {onAsk && <textarea className="play-words" rows={2} aria-label="Or say what should happen" placeholder="Or say what should happen" value={words} maxLength={1000} onChange={(e) => setWords(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } }} />}
    </div>
  );
}
function Says({ words, onWords }: { words: string; onWords: (words: string) => void }) {
  const [text, setText] = useState(words);
  useEffect(() => setText(words), [words]);
  const done = () => { const now = text.trim(); if (now && now !== words) onWords(now); else setText(words); };
  return <TextField label="Says" value={text} maxLength={120} onChange={setText} onBlur={done} onKeyDown={(e) => { if (e.key === 'Enter') done(); }} />;
}

/** The game as a page of its own, and whether it can be won. */
export function SharePanel({ onSave, onTry, winnable }: { onSave: () => Promise<string>; onTry: () => Promise<string>; /** Some rule says that it is won. */ winnable: boolean }) {
  const [saved, setSaved] = useState<string | null>(null);
  const [tried, setTried] = useState<string | null>(null);
  const [busy, setBusy] = useState<'save' | 'try' | null>(null);
  const run = (what: 'save' | 'try', job: () => Promise<string>, said: (words: string) => void) => { setBusy(what); void job().then(said, () => said('That did not work. Try once more.')).finally(() => setBusy(null)); };
  return (
    <div className="play-inspector" aria-label="Share this game">
      <header><strong>Share this game</strong><span className="muted">One file that plays in a web browser</span></header>
      <div className="play-buttons"><Button kind="primary" disabled={busy !== null} onClick={() => run('save', onSave, setSaved)}>{busy === 'save' ? 'Saving…' : 'Save the page'}</Button></div>
      {saved && <p role="status">{saved}</p>}
      {winnable && <div className="play-group">
        <h3>Can it be won?</h3>
        <p className="muted">Mobius plays it through by itself, with the keys you have.</p>
        <div className="play-buttons"><Button disabled={busy !== null} onClick={() => run('try', onTry, setTried)}>{busy === 'try' ? 'Playing it…' : 'Play it through'}</Button></div>
        {tried && <p role="status">{tried}</p>}
      </div>}
      <p className="muted">It plays in the newest Chrome or Edge, on a computer with a graphics card made in the last few years.</p>
    </div>
  );
}
