// The timeline, the tabs, and the box to ask for something.
import { type ReactNode, useState, useEffect } from 'react';
import { Button, useToolbarTabs, useContextualTab, Dialog } from '../../../ui';
import { SCENE_IDEAS } from '../scene-format';
import { type Animation, MAX_FRAME, FPS_CHOICES } from '../scene-anim';
import { Icon } from './parts';
import { NumberField } from './inspector';


/** Blender's timeline: play, step and jump between keys, the frame shown, the scene's first and last frames. */
export function Timeline({ anim, frame, playing, keys, canKey, clips, onFrame, onPlay, onJump, onAnim, onKey, onLeave }: {
  anim: Animation; frame: number; playing: boolean; keys: number[]; /** Null where the bar has Key. */ canKey: boolean | null; /** A character's moves, under the frames. */ clips?: ReactNode;
  onFrame: (f: number) => void; onPlay: () => void; onJump: (back: boolean) => void; onAnim: (a: Animation) => void; onKey: () => void; /** Puts the timeline away, where it has no switch in the bar. */ onLeave?: () => void;
}) {
  const span = Math.max(1, anim.end - anim.start);
  const where = (f: number) => `${((Math.min(anim.end, Math.max(anim.start, f)) - anim.start) / span) * 100}%`;
  const seconds = Math.max(0, (frame - anim.start) / anim.fps);
  return (
    <div className="scene-timeline" role="group" aria-label="Timeline">
      <div className="scene-tl-buttons">
        <button type="button" className="scene-eye" aria-label="Go to the start" title="Go to the start (Shift+Left)" onClick={() => onFrame(anim.start)}><Icon><path d="M5 5v10M15 5l-7 5 7 5z" /></Icon></button>
        <button type="button" className="scene-eye" aria-label="Previous key" title="Previous key (Down)" onClick={() => onJump(true)}><Icon><path d="M12.5 5l-5 5 5 5" /></Icon></button>
        <button type="button" className="scene-eye scene-play" aria-label={playing ? 'Pause' : 'Play'} aria-pressed={playing} title={`${playing ? 'Pause' : 'Play'} (Space)`} onClick={onPlay}>
          <Icon>{playing ? <path d="M7 5v10M13 5v10" /> : <path d="M7 5l8 5-8 5z" />}</Icon>
        </button>
        <button type="button" className="scene-eye" aria-label="Next key" title="Next key (Up)" onClick={() => onJump(false)}><Icon><path d="M7.5 5l5 5-5 5" /></Icon></button>
        <button type="button" className="scene-eye" aria-label="Go to the end" title="Go to the end (Shift+Right)" onClick={() => onFrame(anim.end)}><Icon><path d="M15 5v10M5 5l7 5-7 5z" /></Icon></button>
      </div>
      <NumberField label="Frame" value={frame} step={1} min={0} max={MAX_FRAME} onChange={(v) => onFrame(v)} />
      <div className="scene-tl-track" data-clips={clips ? true : undefined}>
        <input type="range" aria-label="Scrub through the frames" min={anim.start} max={anim.end} step={1} value={Math.min(anim.end, Math.max(anim.start, frame))} onChange={(e) => onFrame(Number(e.target.value))} />
        {keys.filter((f) => f >= anim.start && f <= anim.end).map((f) => <span key={f} className="scene-tl-key" data-now={f === frame || undefined} style={{ left: where(f) }} title={`Key at frame ${f}`} />)}
        {clips}{clips && <span className="scene-tl-now" aria-hidden="true" style={{ left: where(frame) }} />}
      </div>
      <span className="scene-tl-time muted" aria-label="Time">{seconds.toFixed(1)} s</span>
      <NumberField label="Start" value={anim.start} step={1} min={0} max={anim.end} onChange={(v) => onAnim({ ...anim, start: Math.round(v) })} />
      <NumberField label="End" value={anim.end} step={1} min={anim.start} max={MAX_FRAME} onChange={(v) => onAnim({ ...anim, end: Math.round(v) })} />
      <label className="scene-field"><span>Speed</span>
        <select aria-label="Frames a second" value={anim.fps} onChange={(e) => onAnim({ ...anim, fps: Number(e.target.value) })}>
          {[...new Set([...FPS_CHOICES, anim.fps])].sort((a, b) => a - b).map((f) => <option key={f} value={f}>{f} fps</option>)}
        </select>
      </label>
      {canKey !== null && <Button kind="quiet" keys="I" disabled={!canKey} title="Key the chosen objects at this frame" onClick={onKey}>Key</Button>}
      {onLeave && <button type="button" className="scene-eye scene-tl-leave" aria-label="Put the timeline away" title="Put the timeline away" onClick={onLeave}><Icon><path d="M5.500 5.500l9 9M14.500 5.500l-9 9" /></Icon></button>}
    </div>
  );
}

/** 3D's tabs: Home (add, edit, modify), Look (shading and views), Render (pictures, films, glTF); Mesh while editing, Sculpt while sculpting. */
export const SCENE_TABS = [{ id: 'home', label: 'Home', key: 'H' }, { id: 'look', label: 'Look', key: 'L' }, { id: 'render', label: 'Render', key: 'R' }] as const;
export const meshIcon = <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 6l7-3 7 3v8l-7 3-7-3zM3 6l7 3 7-3M10 9v8" /></svg>;
export const sculptIcon = <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 16c2-6 6-10 10-11M13 5a2 2 0 1 0 4 0a2 2 0 1 0-4 0" /></svg>;
export function SceneTabs({ editing, sculpting }: { editing: boolean; sculpting: boolean }) {
  useToolbarTabs(SCENE_TABS);
  useContextualTab({ id: 'mesh', label: 'Mesh', icon: meshIcon, key: 'M', when: editing });
  useContextualTab({ id: 'sculpt', label: 'Sculpt', icon: sculptIcon, key: 'S', when: sculpting });
  return null;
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
