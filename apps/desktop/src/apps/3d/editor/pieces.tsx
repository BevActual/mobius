// The timeline, the tabs, and the box to ask for something.
import { type ReactNode, useState, useEffect } from 'react';
import { Button, Dialog, Popover, Select } from '../../../ui';
import { SCENE_IDEAS } from '../scene-format';
import { type Animation, MAX_FRAME, FPS_CHOICES } from '../scene-anim';
import { Icon } from './parts';
import { SCENE_ICONS } from '../ThreeDBar';
import { NumberField } from './inspector';


const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${(seconds % 60).toFixed(1).padStart(4, '0')}`;
/** Whole seconds to write over the timeline, as many as have room. */
const marksOf = (seconds: number): number[] => { const step = [0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600].find((s) => seconds / s <= 9) ?? 1200; return Array.from({ length: Math.floor(seconds / step + 1e-6) + 1 }, (_, i) => i * step); };

/** The timeline, a card over the view's foot: play, the time and the frame, a key, and every move, word and look in its own row. */
export function Timeline({ anim, frame, playing, keys, canKey, clips, camera, filming, onFilm, onFrame, onPlay, onJump, onAnim, onKey, onLeave }: {
  anim: Animation; frame: number; playing: boolean; keys: number[]; canKey: boolean; /** A character's moves, under the frames. */ clips?: ReactNode;
  /** Looking through the scene's camera. */ camera: { on: boolean; run: () => void }; /** A film is being made. */ filming: boolean; onFilm: () => void;
  onFrame: (f: number) => void; onPlay: () => void; onJump: (back: boolean) => void; onAnim: (a: Animation) => void; onKey: () => void; onLeave: () => void;
}) {
  const span = Math.max(1, anim.end - anim.start), long = span / anim.fps;
  const where = (f: number) => `${((Math.min(anim.end, Math.max(anim.start, f)) - anim.start) / span) * 100}%`;
  return (
    <div className="scene-timeline" role="group" aria-label="Timeline">
      <div className="scene-tl-head">
        <button type="button" className="scene-play" aria-label={playing ? 'Pause' : 'Play'} aria-pressed={playing} title={`${playing ? 'Pause' : 'Play'} (Space)`} onClick={onPlay}>
          <svg viewBox="0 0 20 20" aria-hidden="true">{playing ? <path d="M6.500 5h2.500v10H6.500zM11 5h2.500v10H11z" /> : <path d="M7 4.500l9 5.500-9 5.500z" />}</svg>
        </button>
        <span className="scene-tl-time" aria-label="Time"><strong>{clock(Math.max(0, (frame - anim.start) / anim.fps))}</strong> <span className="muted">of {clock(long)}</span></span>
        <span className="scene-tl-steps">
          <button type="button" className="scene-eye" aria-label="Go to the start" title="Go to the start (Shift+Left)" onClick={() => onFrame(anim.start)}><Icon><path d="M5 5v10M15 5l-7 5 7 5z" /></Icon></button>
          <button type="button" className="scene-eye" aria-label="Previous key" title="Previous key (Down)" onClick={() => onJump(true)}><Icon><path d="M12.500 5l-5 5 5 5" /></Icon></button>
          <button type="button" className="scene-eye" aria-label="Next key" title="Next key (Up)" onClick={() => onJump(false)}><Icon><path d="M7.500 5l5 5-5 5" /></Icon></button>
          <button type="button" className="scene-eye" aria-label="Go to the end" title="Go to the end (Shift+Right)" onClick={() => onFrame(anim.end)}><Icon><path d="M15 5v10M5 5l7 5-7 5z" /></Icon></button>
        </span>
        <NumberField label="Frame" value={frame} step={1} min={0} max={MAX_FRAME} onChange={(v) => onFrame(v)} />
        <i />
        <Button keys="I" icon={SCENE_ICONS.key} disabled={!canKey} title="Key the chosen objects at this frame" onClick={onKey}>Key</Button>
        <Popover label="Length and speed" side="top" align="end" trigger={<Button title="Its first and last frame, and how many there are in a second">{anim.fps} fps</Button>}>
          <div className="scene-tl-length">
            <NumberField label="Start" value={anim.start} step={1} min={0} max={anim.end} onChange={(v) => onAnim({ ...anim, start: Math.round(v) })} />
            <NumberField label="End" value={anim.end} step={1} min={anim.start} max={MAX_FRAME} onChange={(v) => onAnim({ ...anim, end: Math.round(v) })} />
            <Select label="Frames a second" value={String(anim.fps)} choices={[...new Set([...FPS_CHOICES, anim.fps])].sort((a, b) => a - b).map((f) => ({ value: String(f), label: `${f} fps` }))} onChange={(v) => onAnim({ ...anim, fps: Number(v) })} />
          </div>
        </Popover>
        <button type="button" className="scene-eye" aria-label="Through the camera" aria-pressed={camera.on} title="Look through the scene’s camera (0)" onClick={camera.run}>{SCENE_ICONS.camera}</button>
        <Button kind="primary" disabled={filming} title="A film of it, through the camera (Ctrl+F12)" onClick={onFilm}>Film</Button>
        <button type="button" className="scene-eye scene-tl-leave" aria-label="Put the timeline away" title="Put the timeline away" onClick={onLeave}><Icon><path d="M5.500 5.500l9 9M14.500 5.500l-9 9" /></Icon></button>
      </div>
      <div className="scene-tl-track" data-clips={clips ? true : undefined}>
        <div className="scene-tl-ruler">
          {marksOf(long).map((s) => <span key={s} style={{ left: `${(s / long) * 100}%` }} aria-hidden="true">{s}</span>)}
          <input type="range" aria-label="Scrub through the frames" min={anim.start} max={anim.end} step={1} value={Math.min(anim.end, Math.max(anim.start, frame))} onChange={(e) => onFrame(Number(e.target.value))} />
        </div>
        <div className="scene-tl-keys">{keys.filter((f) => f >= anim.start && f <= anim.end).map((f) => <span key={f} className="scene-tl-key" data-now={f === frame || undefined} style={{ left: where(f) }} title={`Key at frame ${f}`} />)}</div>
        {clips}<span className="scene-tl-now" aria-hidden="true" style={{ left: where(frame) }} />
      </div>
    </div>
  );
}

/** Scene with Mobius: say what to make or change, and the scene comes back to keep or discard. */
export function AskDialog({ open, onOpenChange, chosen, onAsk }: { open: boolean; onOpenChange: (o: boolean) => void; chosen: string | null; onAsk: (words: string) => void }) {
  const [words, setWords] = useState('');
  useEffect(() => { if (open) setWords(''); }, [open]);
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="Scene with Mobius" description={chosen ? `Say what to make or change. Mobius starts from ${chosen}.` : 'Say what to make or change. Mobius changes the scene, and you keep or discard it.'}
      actions={<><Button onClick={() => onOpenChange(false)}>Cancel</Button><Button kind="primary" disabled={!words.trim()} onClick={() => onAsk(words)}>Ask Mobius</Button></>}>
      <label className="scene-words">
        <span>What should it be?</span>
        <textarea rows={3} value={words} maxLength={1000} placeholder="A desk lamp over a stack of books, warm light" onChange={(e) => setWords(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && words.trim()) { e.preventDefault(); onAsk(words); } }} />
      </label>
      <div className="scene-ideas" role="group" aria-label="Ideas">
        {SCENE_IDEAS.map((idea) => <Button key={idea} kind="quiet" onClick={() => setWords(idea)}>{idea}</Button>)}
      </div>
    </Dialog>
  );
}
