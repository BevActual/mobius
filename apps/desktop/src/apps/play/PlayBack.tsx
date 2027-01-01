/**
 * Going back in time while a game is played: a line of the last two minutes at the foot, with a mark for each thing that
 * happened, and the places one fell at over the game. Looking at a moment stands the game still as it was then, and it
 * plays on from there, with whatever has been changed since (crates/mobius-play/world/src/back.rs).
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '../../ui';
import { agoWords, fallsIn, moveCloser, nextWords, type Game, type Past, type Patch } from './play-format';

export function PlayBack({ game, past, at, spots, onLook, onPlay, onChange }: {
  game: Game;
  past: Past;
  /** The moment that is shown, in the seconds `past` counts in. */
  at: number;
  /** Where on the screen one fell or was caught, by the number of its mark. */
  spots: readonly (readonly [number, number, number])[];
  onLook: (at: number) => void;
  /** Plays on from there, or from now. */
  onPlay: (now: boolean) => void;
  onChange: (patch: Patch) => void;
}) {
  const line = useRef<HTMLInputElement>(null);
  const [to, setTo] = useState(at);
  // The engine shows the nearest moment it has; while the line is dragged it is the hand that says where.
  const dragged = useRef(false);
  useEffect(() => { if (!dragged.current) setTo(at); }, [at]);
  useEffect(() => { line.current?.focus({ preventScroll: true }); }, []);
  const look = (v: number) => { setTo(v); onLook(v); };
  const long = Math.max(0.01, past.now - past.from), part = (v: number) => `${Math.min(100, Math.max(0, ((v - past.from) / long) * 100))}%`;
  const falls = useMemo(() => fallsIn(past, spots), [past, spots]);
  /** The one that says something: the next that comes after the moment shown, or else the last. */
  const said = falls.find((f) => f.last >= at) ?? falls.at(-1);
  const ago = agoWords(past.now - to), next = nextWords(game, past, to);
  return (
    <>
      <div className="play-spots">
        {falls.flatMap((f) => f.at.map(([x, y], i) => <i key={`${f.marks[i]}`} style={{ left: x, top: y }} />))}
        {said && <div className="play-spot glass-over" style={{ left: Math.max(...said.at.map(([x]) => x)) + 18, top: said.at.reduce((n, [, y]) => n + y, 0) / said.at.length }}>
          <span>{said.how === 'fell' ? 'Fell' : 'Caught'} here{said.marks.length > 1 ? ` ${said.marks.length} times` : ''}</span>
          {said.toward && <Button onClick={() => onChange(moveCloser(game, said, past.on[said.toward!] ?? []))}>Move it closer</Button>}
        </div>}
      </div>
      <div className="play-back glass-over" role="group" aria-label="Go back">
        <div>
          <p><span>{ago}</span><span>{next}</span></p>
          <span className="play-back-line" style={{ '--to': part(to) } as React.CSSProperties}>
            <input ref={line} type="range" aria-label="When" aria-valuetext={`${ago}${next ? `. ${next}` : ''}`} min={past.from} max={past.now} step={0.25} value={to}
              onPointerDown={() => { dragged.current = true; }} onPointerUp={() => { dragged.current = false; }}
              onChange={(e) => look(Number(e.target.value))} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); onPlay(false); } else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onPlay(true); } }} />
            {past.marks.map((m, i) => <i key={i} data-bad={m.how === 'fell' || m.how === 'caught' || undefined} style={{ left: part(m.at) }} />)}
          </span>
        </div>
        <Button kind="primary" onClick={() => onPlay(false)}>Play from here</Button>
      </div>
    </>
  );
}
