/** The card for how someone made in 3D moves: which of their moves is for what, each shown in the game as it is chosen. */
import { useId, useState } from 'react';
import { Button, Switch, ValueRow } from '../../ui';
import { cap, type Game, type Patch, type Texts } from './play-format';
import { doingsOf, hangs, hasFace, hasLegs, moveFor, movesOf, setMove, setPace, setStiff, setSways, type Doing } from './play-moves';
import { Amount, Pick } from './PlayPanels';
import { CALM, MOODS, setMood } from './play-moods';
import { WAYS, setWay } from './play-ways';

const byName = (found: Record<string, string>) => Object.fromEntries(Object.entries(found).map(([path, url]) => [path.slice(path.lastIndexOf('/') + 1, -5), url]));
const PICTURES = byName(import.meta.glob<string>('../../assets/ways/*.webp', { eager: true, query: '?url', import: 'default' })), FACES = byName(import.meta.glob<string>('../../assets/moods/*.webp', { eager: true, query: '?url', import: 'default' }));

const WORDS: Record<Doing, string> = { stand: 'Standing', walk: 'Walking', run: 'Running', jump: 'Jumping up', fall: 'In the air', climb: 'Climbing', cheer: 'Having won', block: 'Blocking', throw: 'Throwing', swing: 'Swinging', hurt: 'Being hurt', dash: 'Dashing' };
/** What they do where they have no move for it. */
const WITHOUT: Partial<Record<Doing, string>> = { walk: 'a slow run', run: 'a quick walk', jump: 'as it stands', fall: 'as it stands', cheer: 'as it stands', block: 'as it stands', dash: 'as it runs', throw: 'an arm thrown over', swing: 'an arm swung across', hurt: 'a flinch' };
const SEE = <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M7 5.200v9.600L14.800 10z" /></svg>;
const OWN = <svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="4.500" r="1.800" /><path d="M10 7.500v5M6.500 9.500 10 8l3.500 1.500M7.500 17l2.500-4.500 2.500 4.500" /></svg>;
const called = (move: string) => cap(move.replace(/^.*\|/, '').replace(/_/g, ' '));

/** Every way to move there is, each with somebody who moves like that; the one they have is chosen. */
function Ways({ value, onPick }: { value: string | null; onPick: (way: string | null) => void }) {
  const name = useId(), one = (id: string | null, label: string) => <label key={id ?? ''} title={label}><input type="radio" name={name} checked={value === id} onChange={() => onPick(id)} /><span className="play-seen">{id ? <img src={PICTURES[id]} alt="" draggable={false} loading="lazy" /> : OWN}</span>{label}</label>;
  return <fieldset className="play-views play-ways"><legend>Way of moving</legend><div>{one(null, 'Their own')}{WAYS.map((w) => one(w.id, w.name))}</div></fieldset>;
}

/** Every mood there is, each as a face that has it. */
function Moods({ value, onPick }: { value: string; onPick: (mood: string) => void }) {
  const name = useId();
  return <fieldset className="play-views play-ways play-moods"><legend>Mood</legend><div>{MOODS.map((m) => <label key={m.id} title={m.name}><input type="radio" name={name} checked={value === m.id} onChange={() => onPick(m.id)} /><span className="play-seen"><img src={FACES[m.id]} alt="" draggable={false} loading="lazy" /></span>{m.name}</label>)}</div></fieldset>;
}

export function MovesPanel({ game: g, texts, data, kind, onChange, onSee }: { game: Game; texts: Texts; data: Readonly<Record<string, string>>; kind: string; onChange: (patch: Patch) => void; /** Shows one of its moves for a moment. */ onSee: (move: string) => void }) {
  const k = g.kinds.get(kind), moves = movesOf(k, data), names = Object.keys(moves), [live, setLive] = useState<{ move: string; v: number } | null>(null);
  if (!k?.look?.model || !names.length) return null;
  const all = doingsOf(g, kind), pace = (what: 'walk' | 'run') => {
    const move = moveFor(k, names, what);
    if (!move || !all.includes(what)) return null;
    return <ValueRow key={what} label={what === 'walk' ? 'A walk takes' : 'A run takes'} value={live?.move === move ? live.v : Math.round((moves[move] ?? 0) * 10) / 10 || (what === 'walk' ? 1.1 : 2.4)} min={0.1} max={30} step={0.1} unit="m/s" onChange={(v, moving) => { if (moving) setLive({ move, v }); else { setLive(null); onChange(setPace(texts, kind, move, v)); } }} />;
  };
  const you = kind === g.file.play, legs = hasLegs(k, data), face = hasFace(k, data), loose = hangs(k, data), way = (legs && k.look.way) || null;
  // Standing, walking and running are the way's own.
  const own = way ? all.filter((what) => !['stand', 'walk', 'run'].includes(what)) : all;
  return (
    <details className="play-group play-moves" open={!you}>
      <summary>{you ? 'How you move' : legs || face ? 'How they move' : 'How it moves'}{face && ' and feel'}</summary>
      {face && <Moods value={k.look.mood ?? CALM} onPick={(to) => onChange(setMood(texts, kind, to))} />}
      {legs && <Ways value={way} onPick={(to) => { onChange(setWay(texts, kind, to)); if (to) onSee('way:walk'); }} />}
      {way && <div className="play-ways-see"><Button onClick={() => onSee('way:walk')}>See them walk</Button><Button onClick={() => onSee('way:run')}>See them run</Button></div>}
      <dl>{own.map((what) => {
        const move = moveFor(k, names, what), none = WITHOUT[what] ?? 'nothing of its own';
        return <div key={what}><dt>{WORDS[what]}</dt><dd>
          <Pick label={WORDS[what]} value={move ?? ''} choices={[...names.map((n) => [n, called(n)] as const), ...(what === 'stand' ? [] : [['', cap(none)] as const])]} shown={move ? called(move) : cap(none)} onPick={(to) => { onChange(setMove(texts, g, kind, names, what, to || null)); if (to) onSee(to); }} />
          {move && <button type="button" className="play-off" aria-label={`See ${called(move)}`} onClick={() => onSee(move)}>{SEE}</button>}
        </dd></div>;
      })}</dl>
      {!way && pace('walk')}{!way && pace('run')}
      {!k.look.stiff && legs && (loose.hair || loose.skirt) && <Amount label={loose.hair && loose.skirt ? 'How loose hair and skirt are' : loose.hair ? 'How loose the hair is' : 'How loose the skirt is'} value={k.look.sways ?? 0.5} min={0} max={1} step={0.05} format={(v) => `${Math.round(v * 100)}%`} onSet={(v) => { onChange(setSways(texts, kind, v)); if (way) onSee('way:run'); }} />}
      <Switch label="Comes alive" checked={!k.look.stiff} onChange={(on) => onChange(setStiff(texts, kind, !on))} />
      <p className="muted">{k.look.stiff ? 'Only the moves that were made in 3D.' : 'Feet find the ground, the body leans into turns, and the head looks at who is near.'}</p>
    </details>
  );
}
