import type { DragEvent, MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent } from 'react';
import { cardInk, isCard, lookFilter, shotLength, timecode, type Shot } from '../../common/media/cut-format';
import { filmstrip } from './video-view';
import { audible, waveBars, type Wave } from './video-wave';

const FRAME_W = 80;

/** A sound's shape as thin bars: from its middle, or `up` from the foot. */
export function WaveBars({ bars, className, up }: { bars: readonly number[]; className: string; up?: boolean }) {
  return (
    <svg className={className} viewBox={`0 0 ${bars.length * 3} 100`} preserveAspectRatio="none" aria-hidden="true" data-bars={bars.length}>
      {bars.map((h, i) => (up ? <rect key={i} x={i * 3} y={100 - Math.max(4, h * 96)} width={2} height={Math.max(4, h * 96)} /> : <rect key={i} x={i * 3} y={50 - Math.max(1, h * 46)} width={2} height={Math.max(2, h * 92)} />))}
    </svg>
  );
}

/** One shot in the timeline: its filmstrip, its title above it, and handles at its ends to trim it. */
export function ShotBlock({ shot, index, width, wave, selected, playing, proposed, frame, onSelect, onPoint, onTrim, onDragStart, onMenu }: {
  shot: Shot; index: number; width: number; /** Its clip's sound, drawn along its foot. */ wave?: Wave | undefined; selected: boolean; playing: boolean; proposed: boolean;
  frame: (clip: string, t: number) => string | undefined;
  onSelect: () => void; /** Go to a point of its move (clip seconds). */ onPoint: (at: number) => void; onTrim: (edge: 'in' | 'out') => (e: ReactPointerEvent) => void; onDragStart: (e: DragEvent) => void;
  onMenu: (e: ReactMouseEvent) => void;
}) {
  const card = isCard(shot);
  const times = card ? [] : filmstrip(shot, width, FRAME_W);
  const heard = !card && audible(wave) ? waveBars(wave, shot.in, shot.out, Math.max(1, Math.floor(width / 3))) : [];
  return (
    <button
      type="button"
      role="option"
      aria-selected={selected}
      aria-label={`Shot ${index + 1}: ${shot.making ? 'to make' : card ? 'title card' : shot.clip}, ${timecode(shotLength(shot))}${shot.title ? `, titled ${shot.title}` : ''}`}
      className="video-shot"
      data-card={card || undefined}
      data-sound={heard.length > 0 || undefined}
      data-muted={shot.volume === 0 || undefined}
      data-proposed={proposed || undefined}
      data-draft={shot.draft || undefined}
      data-making={shot.making ? true : undefined}
      data-playing={playing || undefined}
      style={{ width }}
      draggable
      onDragStart={onDragStart}
      onClick={onSelect}
      onContextMenu={onMenu}
    >
      <span className="video-shot-film" aria-hidden="true" style={card ? { background: shot.card, color: cardInk(shot.card!) } : undefined}>
        {card && <span className="video-shot-card">{shot.title || (shot.making ? 'To make' : 'Title card')}</span>}
        {times.map((t, i) => { const src = frame(shot.clip, t); return <span key={i} className="video-shot-frame">{src ? <img src={src} alt="" draggable={false} style={{ filter: lookFilter(shot) }} /> : null}</span>; })}
      </span>
      {heard.length > 0 && <WaveBars className="video-shot-wave" bars={heard} up />}
      {selected && shot.points?.filter((p) => p.at >= shot.in && p.at <= shot.out).map((p) => <span key={p.at} className="video-shot-point" aria-hidden="true" title={`Move point at ${timecode(p.at)}`} style={{ left: `${((p.at - shot.in) / (shot.out - shot.in)) * 100}%` }} onClick={(e) => { e.stopPropagation(); onPoint(p.at); }} />)}
      {shot.title && !card && <span className="video-shot-title" aria-hidden="true">{shot.title}</span>}
      <span className="video-shot-label" aria-hidden="true"><span className="video-shot-num">{index + 1}</span>{width > 70 ? (card ? 'Title card' : shot.clip.replace(/\.[^.]+$/, '')) : ''}{shot.speed && shot.speed !== 1 ? <span className="video-shot-speed">{`${shot.speed}×`}</span> : null}{shot.volume === 0 ? <span className="video-shot-speed">Muted</span> : null}</span>
      {selected && <>
        <span className="video-trim" data-edge="in" title="Drag to trim the start" onPointerDown={onTrim('in')} />
        <span className="video-trim" data-edge="out" title="Drag to trim the end" onPointerDown={onTrim('out')} />
      </>}
    </button>
  );
}
