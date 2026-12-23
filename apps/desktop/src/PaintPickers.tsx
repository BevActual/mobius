import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { BRUSHES, brushById, dabsAlong, hexOf, hexToRgb, hsvToHex, rgbToHsv, SWATCHES, type BrushSettings, type Dab } from './paint-doc';
import { loadBrush, stampDabs } from './paint-brush';
import { Button, Popover, PopoverTitle, Slider, Switch, TextField } from './ui';

/**
 * Paint's two pickers in the toolbar: the brush (a preset, then its few settings) and the colour (a square for
 * saturation and brightness, a hue strip, a hex field, recent colours and swatches). Both are popovers, so the canvas
 * keeps the room.
 */

type BrushPick = BrushSettings & { preset: string };

/** A short wavy stroke drawn with the brush, so each preset shows how it paints. */
function StrokePreview({ settings, color }: { settings: BrushSettings; color: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    const g = c?.getContext('2d');
    if (!c || !g) return;
    const w = c.width, h = c.height;
    g.clearRect(0, 0, w, h);
    const width = Math.min(h * 0.55, Math.max(2, settings.size));
    const s = { ...settings, size: width };
    const brush = loadBrush(s, color, false);
    let seed = 7;
    const random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    let last: Dab = { x: 8, y: h / 2, width: width * 0.4, pressure: 0.2 };
    let carry = 0;
    const steps = 24;
    g.save();
    g.globalAlpha = s.opacity / 100;
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const p = Math.sin(t * Math.PI);
      const next: Dab = { x: 8 + t * (w - 16), y: h / 2 + Math.sin(t * Math.PI * 2) * h * 0.18, width: s.pressureSize ? width * (0.3 + 0.7 * p) : width, pressure: p };
      const along = dabsAlong(last, next, carry, s.spacing);
      carry = along.carry;
      stampDabs(g, brush, along.dabs, random);
      last = next;
    }
    g.restore();
  }, [settings, color]);
  return <canvas ref={ref} className="paint-brush-preview" width={160} height={36} aria-hidden="true" />;
}

export function BrushPicker({ brush, color = '#1f2430', onChange }: { brush: BrushPick; color?: string; onChange: (b: Partial<BrushPick>) => void }) {
  const preset = brushById(brush.preset);
  const pct = (v: number) => `${Math.round(v * 100)}%`;
  return (
    <Popover
      label="Brush"
      className="paint-brush-pop"
      trigger={<button type="button" className="paint-brush-trigger" aria-label={`Brush: ${preset.name}`} title={`Brush: ${preset.name}`}><StrokePreview settings={brush} color={color} />{preset.name}<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4.5 6.5 8 10l3.5-3.5" /></svg></button>}
    >
      <PopoverTitle>Brushes</PopoverTitle>
      <div className="paint-brush-list" role="radiogroup" aria-label="Brushes">
        {BRUSHES.map((b) => (
          <button key={b.id} type="button" role="radio" aria-checked={b.id === brush.preset} className="paint-brush-row" onClick={() => onChange({ ...b, pixel: !!b.pixel, preset: b.id })}>
            <span className="paint-brush-name">{b.name}</span>
            <StrokePreview settings={b} color={color} />
          </button>
        ))}
      </div>
      <PopoverTitle>{preset.name} settings</PopoverTitle>
      <div className="paint-brush-settings">
        <Slider label="Flow" min={1} max={100} value={brush.flow} format={(v) => `${Math.round(v)}%`} onChange={(v) => onChange({ flow: Math.round(v) })} reset={preset.flow} />
        <Slider label="Hardness" min={0} max={100} value={brush.hardness} format={(v) => `${Math.round(v)}%`} onChange={(v) => onChange({ hardness: Math.round(v) })} reset={preset.hardness} />
        <Slider label="Spacing" min={0.02} max={1} step={0.01} value={brush.spacing} format={pct} onChange={(v) => onChange({ spacing: v })} reset={preset.spacing} />
        <Slider label="Size jitter" min={0} max={1} step={0.01} value={brush.jitter} format={pct} onChange={(v) => onChange({ jitter: v })} reset={preset.jitter} />
        <Slider label="Scatter" min={0} max={2} step={0.01} value={brush.scatter} format={pct} onChange={(v) => onChange({ scatter: v })} reset={preset.scatter} />
        <Slider label="Grain" min={0} max={1} step={0.01} value={brush.grain} format={pct} onChange={(v) => onChange({ grain: v })} reset={preset.grain} />
        <Slider label="Smoothing" min={0} max={0.95} step={0.01} value={brush.stabiliser} format={pct} onChange={(v) => onChange({ stabiliser: v })} reset={preset.stabiliser} />
        <Switch label="Pressure sets size" checked={brush.pressureSize} onChange={(v) => onChange({ pressureSize: v })} />
        <Switch label="Pressure sets opacity" checked={brush.pressureOpacity} onChange={(v) => onChange({ pressureOpacity: v })} />
      </div>
      <div className="paint-brush-foot">
        <Button kind="quiet" onClick={() => onChange({ ...preset, preset: preset.id })}>Reset brush</Button>
      </div>
    </Popover>
  );
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

export function ColorPicker({ color, recent, onChange }: { color: string; recent: readonly string[]; onChange: (color: string) => void }) {
  const rgb = hexToRgb(color) ?? [0, 0, 0];
  const fromColor = rgbToHsv(rgb[0], rgb[1], rgb[2]);
  // Hue is kept apart from the colour, so dragging to grey or black doesn't lose it.
  const [hue, setHue] = useState(fromColor.h);
  const [text, setText] = useState(color);
  useEffect(() => {
    setText(color);
    if (fromColor.s > 0 && fromColor.v > 0) setHue(fromColor.h);
  }, [color]);
  const { s, v } = fromColor;
  const set = (h: number, sat: number, val: number) => onChange(hsvToHex(h, clamp01(sat), clamp01(val)));

  const square = useRef<HTMLDivElement>(null);
  const strip = useRef<HTMLDivElement>(null);
  const dragSquare = (e: PointerEvent<HTMLDivElement>) => {
    const r = square.current!.getBoundingClientRect();
    set(hue, (e.clientX - r.left) / r.width, 1 - (e.clientY - r.top) / r.height);
  };
  const dragHue = (e: PointerEvent<HTMLDivElement>) => {
    const r = strip.current!.getBoundingClientRect();
    const h = Math.min(359.9, Math.max(0, ((e.clientX - r.left) / r.width) * 360));
    setHue(h);
    set(h, s, v);
  };
  const pointer = (move: (e: PointerEvent<HTMLDivElement>) => void) => ({
    onPointerDown: (e: PointerEvent<HTMLDivElement>) => { e.currentTarget.setPointerCapture(e.pointerId); move(e); },
    onPointerMove: (e: PointerEvent<HTMLDivElement>) => { if (e.currentTarget.hasPointerCapture(e.pointerId)) move(e); },
  });
  const squareKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const by = e.shiftKey ? 0.1 : 0.01;
    const dx = e.key === 'ArrowRight' ? by : e.key === 'ArrowLeft' ? -by : 0;
    const dy = e.key === 'ArrowUp' ? by : e.key === 'ArrowDown' ? -by : 0;
    if (!dx && !dy) return;
    e.preventDefault();
    set(hue, s + dx, v + dy);
  };
  const hueKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const by = (e.key === 'ArrowRight' || e.key === 'ArrowUp' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? -1 : 0) * (e.shiftKey ? 15 : 1);
    if (!by) return;
    e.preventDefault();
    const h = (hue + by + 360) % 360;
    setHue(h);
    set(h, s, v);
  };
  const commitText = () => {
    const parsed = hexToRgb(text);
    if (parsed) onChange(hexOf(...parsed));
    else setText(color);
  };

  return (
    <Popover
      label="Color picker"
      className="paint-color-pop"
      trigger={<button type="button" className="paint-color-trigger" aria-label="Color" title="Color" style={{ background: color }} />}
    >
      <div
        ref={square}
        className="paint-color-square"
        style={{ background: `linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, ${hsvToHex(hue, 1, 1)})` }}
        role="slider"
        tabIndex={0}
        aria-label="Saturation and brightness"
        aria-valuetext={`Saturation ${Math.round(s * 100)}%, brightness ${Math.round(v * 100)}%`}
        aria-valuenow={Math.round(s * 100)}
        onKeyDown={squareKey}
        {...pointer(dragSquare)}
      >
        <span className="paint-color-thumb" style={{ left: `${s * 100}%`, top: `${(1 - v) * 100}%`, background: color }} />
      </div>
      <div
        ref={strip}
        className="paint-color-hue"
        role="slider"
        tabIndex={0}
        aria-label="Hue"
        aria-valuemin={0}
        aria-valuemax={360}
        aria-valuenow={Math.round(hue)}
        onKeyDown={hueKey}
        {...pointer(dragHue)}
      >
        <span className="paint-color-thumb" style={{ left: `${(hue / 360) * 100}%`, top: '50%', background: hsvToHex(hue, 1, 1) }} />
      </div>
      <TextField
        label="Hex"
        className="paint-color-hex"
        value={text}
        spellCheck={false}
        onChange={setText}
        onBlur={commitText}
        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); commitText(); } }}
      />
      {recent.length > 0 && (
        <>
          <PopoverTitle>Recent</PopoverTitle>
          <div className="paint-color-swatches" role="group" aria-label="Recent colors">
            {recent.map((c) => <button key={c} type="button" className="paint-color-swatch" style={{ background: c }} aria-label={c} aria-pressed={c.toLowerCase() === color.toLowerCase()} onClick={() => onChange(c)} />)}
          </div>
        </>
      )}
      <PopoverTitle>Swatches</PopoverTitle>
      <div className="paint-color-swatches" role="group" aria-label="Swatches">
        {SWATCHES.map((c) => <button key={c} type="button" className="paint-color-swatch" style={{ background: c }} aria-label={c} aria-pressed={c === color.toLowerCase()} onClick={() => onChange(c)} />)}
      </div>
    </Popover>
  );
}
