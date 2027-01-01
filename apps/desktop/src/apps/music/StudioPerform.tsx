import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react';
import { Button } from '../../ui';
import { AT_REST, PADS, type Move, type MoveAt, type PadKind } from './studio-perform';
import { barBeats, sceneName, type Song } from './song-format';
import type { Jam, JamPart } from './studio-moves';

/**
 * Under the Session's clips (docs/design/looks 96-music, 6-session): six pads that play the whole song for as long as
 * one is held, a pad that does two things at once under one finger, and what has been played so far, drawn as it lands
 * in Arrange.
 */

/** Held while a pointer, or Space or Enter, is down on it. */
function HoldPad({ kind, name, about, draw, onHold }: (typeof PADS)[number] & { onHold: (kind: PadKind, on: boolean) => void }) {
  const [held, setHeld] = useState(false);
  const now = useRef(false);
  const hold = (on: boolean) => { if (now.current === on) return; now.current = on; setHeld(on); onHold(kind, on); };
  const latest = useRef(hold);
  latest.current = hold;
  useEffect(() => () => latest.current(false), []);
  const key = (e: KeyboardEvent) => { if (e.key !== ' ' && e.key !== 'Enter') return; e.preventDefault(); e.stopPropagation(); if (!e.repeat) hold(e.type === 'keydown'); };
  return (
    <button type="button" className="studio-hold" aria-pressed={held} title={`${about}. Hold it; let go and the song is back`}
      onPointerDown={(e) => { if (e.button !== 0) return; e.currentTarget.setPointerCapture(e.pointerId); hold(true); }} onPointerUp={() => hold(false)} onPointerCancel={() => hold(false)} onLostPointerCapture={() => hold(false)}
      onKeyDown={key} onKeyUp={key} onBlur={() => hold(false)} onContextMenu={(e) => e.preventDefault()}>
      <svg viewBox="0 0 24 22" aria-hidden="true"><path d={draw} /></svg>
      <span>{name}</span>
    </button>
  );
}

const TRAIL = 60;
/** Darker to brighter across, more room up. It goes back to rest when let go. */
function MovePad({ onMove }: { onMove: (at: MoveAt | null) => void }) {
  const [at, setAt] = useState<MoveAt | null>(null);
  const [trail, setTrail] = useState<readonly MoveAt[]>([]);
  const latest = useRef(onMove);
  latest.current = onMove;
  const go = (to: MoveAt | null) => { setAt(to); setTrail((was) => (to ? [...was.slice(1 - TRAIL), to] : was)); latest.current(to); };
  useEffect(() => () => latest.current(null), []);
  const from = (e: PointerEvent<HTMLDivElement>): MoveAt => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: Math.max(-1, Math.min(1, ((e.clientX - r.left) / r.width) * 2 - 1)), y: Math.max(0, Math.min(1, (r.bottom - e.clientY) / r.height)) };
  };
  const shown = at ?? AT_REST, left = (shown.x + 1) * 50, top = (1 - shown.y) * 100;
  const words = `${Math.abs(shown.x) < 0.01 ? 'As it is' : `${Math.round(Math.abs(shown.x) * 100)}% ${shown.x < 0 ? 'darker' : 'brighter'}`}, ${Math.round(shown.y * 100)}% more room`;
  return (
    <div className="studio-move" role="slider" tabIndex={0} aria-label="Move" aria-valuemin={-100} aria-valuemax={100} aria-valuenow={Math.round(shown.x * 100)} aria-valuetext={words} data-held={at ? true : undefined}
      title="Left is darker, right is brighter, up is more room. Let go and the song is back. With the keys: arrows, then Escape"
      style={{ '--x': `${left}%`, '--y': `${top}%`, '--hue': (shown.x + 1) / 2 } as CSSProperties}
      onPointerDown={(e) => { if (e.button !== 0) return; e.currentTarget.setPointerCapture(e.pointerId); setTrail([]); go(from(e)); }} onPointerMove={(e) => { if (at && e.currentTarget.hasPointerCapture(e.pointerId)) go(from(e)); }}
      onPointerUp={() => go(null)} onPointerCancel={() => go(null)} onBlur={() => { if (at) go(null); }}
      onKeyDown={(e) => {
        const by = e.shiftKey ? 0.25 : 0.1, step = { ArrowLeft: [-by, 0], ArrowRight: [by, 0], ArrowUp: [0, by], ArrowDown: [0, -by] }[e.key];
        if (step) go({ x: Math.max(-1, Math.min(1, shown.x + step[0]!)), y: Math.max(0, Math.min(1, shown.y + step[1]!)) });
        else if (e.key === 'Escape' && at) go(null); else return;
        e.preventDefault(); e.stopPropagation();
      }}>
      {trail.length > 1 && <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><path d={`M${trail.map((p) => `${((p.x + 1) * 50).toFixed(1)} ${((1 - p.y) * 100).toFixed(1)}`).join('L')}`} /></svg>}
      <span className="studio-move-end" data-at="room">More room</span><span className="studio-move-end" data-at="dark">Darker</span><span className="studio-move-end" data-at="bright">Brighter</span>
      <span className="studio-move-dot" aria-hidden="true" />
    </div>
  );
}

/** One launch, as a block of its notes for as long as it played. */
function Played({ part, to, beats, perBar }: { part: JamPart; to: number; beats: number; perBar: number }) {
  const long = part.clip.bars * perBar, pitches = part.clip.notes.map((n) => n.pitch), lo = Math.min(...pitches), span = Math.max(5, Math.max(...pitches) - lo);
  const dots = part.clip.notes.slice(0, 200);
  return (
    <span className="studio-ribbon-part" style={{ left: `${(part.from / beats) * 100}%`, width: `calc(${((to - part.from) / beats) * 100}% - 2px)` }}>
      <svg viewBox={`0 0 ${Math.max(0.01, to - part.from)} 12`} preserveAspectRatio="none">
        {Array.from({ length: Math.min(64, Math.ceil((to - part.from) / long)) }, (_, k) => <path key={k} transform={`translate(${k * long} 0)`} d={dots.map((n) => `M${n.start} ${(10.5 - ((n.pitch - lo) / span) * 9).toFixed(1)}h${Math.max(0.12, n.length * 0.85)}`).join('')} />)}
      </svg>
    </span>
  );
}

/** What has been played in Session, from the first launch: each clip as it was started and stopped, the pads under them. */
function YourTake({ song, jam, beat }: { song: Song; jam: Jam; beat: number }) {
  const perBar = barBeats(song), now = beat - jam.from;
  // It fills from the left and, once past nine tenths, makes room for as much again.
  let beats = 16 * perBar;
  while (now > beats * 0.92) beats *= 1.5;
  const rows = song.tracks.filter((t) => jam.parts[t.id]?.length);
  // A scene's name where most of its clips began together.
  const starts = new Map<number, Map<number, number>>();
  for (const list of Object.values(jam.parts)) for (const p of list) { const at = starts.get(p.from) ?? new Map<number, number>(); at.set(p.slot, (at.get(p.slot) ?? 0) + 1); starts.set(p.from, at); }
  let before = -1;
  const names = [...starts].sort((a, b) => a[0] - b[0]).flatMap(([at, slots]) => {
    const [slot] = [...slots].sort((a, b) => b[1] - a[1])[0]!;
    if (slot === before) return [];
    before = slot;
    return [{ at: at - jam.from, name: song.scenes?.[slot] || `Scene ${sceneName(song, slot)}` }];
  });
  const moves: Move[] = jam.played.until(jam.from, beat);
  const height = Math.min(16, 104 / Math.max(1, rows.length) - 4);
  return (
    <div className="studio-ribbon" role="img" aria-label={`Played so far: ${names.map((n) => n.name).join(', ') || 'nothing yet'}`} style={{ '--part': `${height}px` } as CSSProperties}>
      <div className="studio-ribbon-names">{names.map((n, i) => (n.at / beats < 0.97 && (names[i + 1]?.at ?? beats) - n.at > beats * 0.05 ? <span key={n.at} style={{ left: `${(Math.max(0, n.at) / beats) * 100}%`, maxWidth: `${(((names[i + 1]?.at ?? beats) - n.at) / beats) * 100}%` }}>{n.name}</span> : null))}</div>
      {rows.map((t) => (
        <div key={t.id} className="studio-ribbon-row" style={{ '--tc': `var(--c-${t.color})` } as CSSProperties}>
          {jam.parts[t.id]!.flatMap((p, k) => { const from = Math.max(0, p.from - jam.from), to = Math.min(now, (p.to ?? beat) - jam.from); return to - from > 0.01 ? [<Played key={k} part={{ ...p, from }} to={to} beats={beats} perBar={perBar} />] : []; })}
        </div>
      ))}
      <div className="studio-ribbon-moves">{moves.map((m, i) => <span key={i} style={{ left: `${(m.start / beats) * 100}%`, width: `max(3px, ${(m.length / beats) * 100}%)` }} />)}</div>
      <span className="studio-ribbon-now" style={{ left: `${(Math.max(0, now) / beats) * 100}%` }} />
    </div>
  );
}

export function PerformStrip({ song, jam, beat, recording, playing, kept, onHold, onMove, onKeep, onArrange }: {
  song: Song;
  /** What has been played since Session's Play, while it plays and after; null before. */
  jam: Jam | null;
  beat: number;
  recording: boolean;
  playing: boolean;
  /** What was played is in Arrange already. */
  kept: boolean;
  onHold: (kind: PadKind, on: boolean) => void;
  onMove: (at: MoveAt | null) => void;
  onKeep: () => void;
  onArrange: () => void;
}) {
  const any = !!jam && (Object.keys(jam.parts).length > 0 || jam.played.moves.length > 0);
  return (
    <section className="studio-perform" aria-label="Play the whole song">
      <div className="studio-perform-pads">
        <h3>Play with the whole song</h3><p>Hold one. Let go and the song is back.</p>
        <div className="studio-holds">{PADS.map((p) => <HoldPad key={p.kind} {...p} onHold={onHold} />)}</div>
      </div>
      <div className="studio-perform-move">
        <h3>Move</h3><p>Two things at once, under one finger</p>
        <MovePad onMove={onMove} />
      </div>
      <div className="studio-perform-take">
        <h3 data-recording={recording || undefined}>Your song, as you play it</h3>
        <p>{recording ? 'Everything you do lands in Arrange' : kept ? 'It’s in Arrange' : playing || !any ? 'Press Record and it lands in Arrange' : 'Not in Arrange yet'}</p>
        {!playing && !recording && any && (kept ? <Button kind="quiet" onClick={onArrange}>Show it</Button> : <Button onClick={onKeep}>Put it in Arrange</Button>)}
        {jam && any ? <YourTake song={song} jam={jam} beat={beat} /> : <div className="studio-ribbon" data-empty><span>Start a scene and it’s drawn here</span></div>}
      </div>
    </section>
  );
}
