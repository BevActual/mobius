/** The card for how someone made in 3D moves: which of their moves is for what, each shown in the game as it is chosen. */
import { useState } from 'react';
import { Switch, ValueRow } from '../../ui';
import { cap, type Game, type Patch, type Texts } from './play-format';
import { doingsOf, moveFor, movesOf, setMove, setPace, setStiff, type Doing } from './play-moves';
import { Pick } from './PlayPanels';

const WORDS: Record<Doing, string> = { stand: 'Standing', walk: 'Walking', run: 'Running', jump: 'Jumping up', fall: 'In the air', climb: 'Climbing', cheer: 'Having won', block: 'Blocking', throw: 'Throwing', swing: 'Swinging', hurt: 'Being hurt', dash: 'Dashing' };
/** What they do where they have no move for it. */
const WITHOUT: Partial<Record<Doing, string>> = { walk: 'a slow run', run: 'a quick walk', jump: 'as it stands', fall: 'as it stands', cheer: 'as it stands', block: 'as it stands', dash: 'as it runs', throw: 'an arm thrown over', swing: 'an arm swung across', hurt: 'a flinch' };
const SEE = <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M7 5.200v9.600L14.800 10z" /></svg>;
const called = (move: string) => cap(move.replace(/^.*\|/, '').replace(/_/g, ' '));

export function MovesPanel({ game: g, texts, data, kind, onChange, onSee }: { game: Game; texts: Texts; data: Readonly<Record<string, string>>; kind: string; onChange: (patch: Patch) => void; /** Shows one of its moves for a moment. */ onSee: (move: string) => void }) {
  const k = g.kinds.get(kind), moves = movesOf(k, data), names = Object.keys(moves), [live, setLive] = useState<{ move: string; v: number } | null>(null);
  if (!k?.look?.model || !names.length) return null;
  const all = doingsOf(g, kind), pace = (what: 'walk' | 'run') => {
    const move = moveFor(k, names, what);
    if (!move || !all.includes(what)) return null;
    return <ValueRow key={what} label={what === 'walk' ? 'A walk takes' : 'A run takes'} value={live?.move === move ? live.v : Math.round((moves[move] ?? 0) * 10) / 10 || (what === 'walk' ? 1.1 : 2.4)} min={0.1} max={30} step={0.1} unit="m/s" onChange={(v, moving) => { if (moving) setLive({ move, v }); else { setLive(null); onChange(setPace(texts, kind, move, v)); } }} />;
  };
  const you = kind === g.file.play;
  return (
    <details className="play-group play-moves" open={!you}>
      <summary>{you ? 'How you move' : 'How it moves'}</summary>
      <dl>{all.map((what) => {
        const move = moveFor(k, names, what), none = WITHOUT[what] ?? 'nothing of its own';
        return <div key={what}><dt>{WORDS[what]}</dt><dd>
          <Pick label={WORDS[what]} value={move ?? ''} choices={[...names.map((n) => [n, called(n)] as const), ...(what === 'stand' ? [] : [['', cap(none)] as const])]} shown={move ? called(move) : cap(none)} onPick={(to) => { onChange(setMove(texts, g, kind, names, what, to || null)); if (to) onSee(to); }} />
          {move && <button type="button" className="play-off" aria-label={`See ${called(move)}`} onClick={() => onSee(move)}>{SEE}</button>}
        </dd></div>;
      })}</dl>
      {pace('walk')}{pace('run')}
      <Switch label="Comes alive" checked={!k.look.stiff} onChange={(on) => onChange(setStiff(texts, kind, !on))} />
      <p className="muted">{k.look.stiff ? 'Only the moves that were made in 3D.' : 'Feet find the ground, the body leans into turns, and the head looks at who is near.'}</p>
    </details>
  );
}
