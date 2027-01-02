/**
 * Paint's tools with the Desk on (docs/design/paint.md, With the Desk on): two upright glass capsules over the picture at
 * the left, the tools and under them the brush's size, strength and color. In a small view the tools lie along the foot.
 * What a tool needs beyond that (which shape to select, a font, how far a fill reaches) stands at the foot while it is
 * in hand, with what can be done to a selection. With the Desk off the same tools are in the bar.
 */
import { useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { Menu, type BarTool } from '../../ui';
import { BRUSH_SIZES } from './paint-doc';
import { BrushPicker, ColorPicker } from './PaintPickers';
import type { BrushState, Tool } from './canvas/parts';

/** Tools that are kinds of one thing: one place in the capsule, which shows the kind used last, and a switch at the foot. */
const KINDS: readonly { name: string; of: readonly Tool[] }[] = [
  { name: 'Retouch', of: ['heal', 'clone', 'liquify'] },
  { name: 'Fill', of: ['bucket', 'gradient'] },
  { name: 'Select a part', of: ['select', 'wand'] },
];
/** The capsule's order; a kind stands where its first tool is. */
const ORDER: readonly Tool[] = ['brush', 'eraser', 'smudge', 'heal', 'bucket', 'text', 'shape', 'select', 'move'];
const SIZED: readonly Tool[] = ['brush', 'eraser', 'smudge', 'heal', 'clone', 'liquify', 'shape'];

/** A slider that stands up, with what it is at beside it while it is dragged. `scale` "log" gives small sizes their room. */
function Upright({ label, value, min, max, log = false, unit, disabled, icon, onChange }: { label: string; value: number; min: number; max: number; log?: boolean; unit: string; disabled: boolean; icon: ReactNode; onChange: (v: number) => void }) {
  const track = useRef<HTMLDivElement>(null);
  const [held, setHeld] = useState(false);
  const share = log ? Math.log(value / min) / Math.log(max / min) : (value - min) / (max - min);
  const to = (s: number) => { const t = Math.min(1, Math.max(0, s)); onChange(Math.round(log ? min * (max / min) ** t : min + t * (max - min))); };
  const drag = (e: PointerEvent) => { const r = track.current!.getBoundingClientRect(); to(1 - (e.clientY - r.top) / r.height); };
  const key = (e: KeyboardEvent) => {
    const by = e.key === 'ArrowUp' || e.key === 'ArrowRight' ? 1 : e.key === 'ArrowDown' || e.key === 'ArrowLeft' ? -1 : 0;
    if (!by && e.key !== 'Home' && e.key !== 'End') return;
    e.preventDefault(); e.stopPropagation();
    if (e.key === 'Home') onChange(min); else if (e.key === 'End') onChange(max);
    // A step is one, or a tenth of a large brush, so no size is out of reach and none takes long.
    else onChange(Math.min(max, Math.max(min, value + by * Math.max(1, Math.round((log ? value * 0.08 : 1) * (e.shiftKey ? 5 : 1))))));
  };
  const words = `${Math.round(value)}${unit}`;
  return (
    <div className="paint-upright" role="slider" tabIndex={disabled ? -1 : 0} aria-label={label} aria-orientation="vertical" aria-valuemin={min} aria-valuemax={max} aria-valuenow={Math.round(value)} aria-valuetext={words}
      aria-disabled={disabled || undefined} title={held ? undefined : `${label}: ${words}`} onKeyDown={disabled ? undefined : key}
      onPointerDown={disabled ? undefined : (e) => { e.currentTarget.setPointerCapture(e.pointerId); setHeld(true); drag(e); }}
      onPointerMove={(e) => { if (held) drag(e); }} onPointerUp={() => setHeld(false)} onPointerCancel={() => setHeld(false)}>
      <div ref={track} className="paint-upright-track"><span style={{ bottom: `${share * 100}%` }} /></div>
      {icon}
      {held && <output className="paint-upright-now glass-over">{words}</output>}
    </div>
  );
}
const SIZE = <svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="6" cy="12" r="2" /><circle cx="13" cy="9.500" r="4" /></svg>;
const STRENGTH = <svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="5.500" /><path d="M10 4.500a5.500 5.500 0 0 1 0 11z" className="paint-half" /></svg>;

export function PaintHand({ tool, tools, hold, brush, setBrush, onColor, size, settings, selection, has, busy }: {
  tool: Tool;
  /** A tool as the bar shows it: its icon, name and keys, and whether it is in hand. */
  tools: (id: string) => BarTool;
  hold: (id: Tool) => void;
  brush: BrushState;
  setBrush: (b: Partial<BrushState>) => void;
  onColor: (color: string) => void;
  size: number;
  /** What the tool in hand needs beyond the brush, or null. */
  settings: ReactNode;
  /** What can be done to a selection, shown while one is being made or is there. */
  selection: readonly BarTool[];
  has: boolean;
  /** Something else has the foot of the view: a transform, a filter, what Mobius made. */
  busy: boolean;
}) {
  const [brushes, setBrushes] = useState(false);
  const last = useRef<Record<string, Tool>>({});
  const kind = KINDS.find((k) => k.of.includes(tool));
  if (kind) last.current[kind.name] = tool;
  const selecting = tool === 'select' || tool === 'wand' || has;
  const button = (t: BarTool, name = t.label, run = t.run) => (
    <button key={name} type="button" aria-label={name} title={t.title ?? name} disabled={t.disabled} {...(t.pressed === undefined ? {} : { 'aria-pressed': t.pressed })} onClick={run}>{t.icon}</button>
  );
  return <>
    <div className="paint-hold glass-over" role="toolbar" aria-label="Paint tools" aria-orientation="vertical">
      {ORDER.map((id) => {
        // One press takes the brush up; with it in hand, a press shows the brushes.
        if (id === 'brush') return <BrushPicker key={id} brush={brush} color={brush.color} side="right" open={brushes} onOpenChange={(next) => { if (next && tool !== 'brush') hold('brush'); else setBrushes(next); }}
          onChange={(b) => { setBrush(b); if (tool !== 'brush') hold('brush'); }}
          trigger={(name) => <button type="button" aria-label={`Brush: ${name}`} title={`${name} (B). Press again for the brushes`} aria-pressed={tool === 'brush'}>{tools('brush').icon}</button>} />;
        const of = KINDS.find((k) => k.of[0] === id), now = of ? last.current[of.name] ?? id : id;
        const t = tools(now);
        return button(of ? { ...t, title: `${of.name}: ${t.title}` } : t);
      })}
    </div>
    <div className="paint-stroke glass-over" role="toolbar" aria-label="Brush" aria-orientation="vertical">
      <Upright label="Size" value={size} min={BRUSH_SIZES.min} max={BRUSH_SIZES.max} log unit=" px" disabled={!SIZED.includes(tool)} icon={SIZE} onChange={(v) => setBrush(tool === 'eraser' ? { eraserSize: v } : { size: v })} />
      <Upright label={tool === 'liquify' ? 'Strength' : 'Opacity'} value={brush.opacity} min={1} max={100} unit="%" disabled={!SIZED.includes(tool) && tool !== 'gradient'} icon={STRENGTH} onChange={(v) => setBrush({ opacity: v })} />
      {button(tools('picker'))}
      <ColorPicker color={brush.color} recent={brush.recent} side="right" onChange={onColor} />
    </div>
    {!busy && (kind || settings || selecting) && (
      <div className="paint-now glass-over" role="toolbar" aria-label="Tool settings">
        {kind && <span className="paint-now-part">{kind.of.map((id) => button(tools(id)))}</span>}
        {settings && <span className="paint-now-part" data-words>{settings}</span>}
        {selecting && <span className="paint-now-part">{selection.map((t) => (t.menu ? <Menu key={t.label} label={t.label} side="top" entries={t.menu} trigger={button({ ...t, run: () => undefined }, t.name ?? t.label, undefined)} /> : button(t)))}</span>}
      </div>
    )}
  </>;
}
