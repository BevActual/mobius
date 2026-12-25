import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { BACKGROUNDS, backgroundCss, type BackgroundId } from '../../common/media/cut-format';
import { MARK_ICONS, REDO, UNDO } from './recorder-icons';
import {
  boxOf, cropIn, drawMarkedUp, isLong, drawMarks, freshMarkId, lineOf, MARK_COLORS, MARK_TOOLS, markAt, measureWords, movedMark, stepOf, unitOf, wordsOf,
  type Mark, type MarkKind, type Markup, type MarkSize,
} from './markup';
import { Loupe } from './Loupe';
import type { BarTool } from '../../ui';

type Tool = MarkKind | 'select' | 'crop';
const SIZES: readonly { value: MarkSize; name: string }[] = [{ value: 1, name: 'Fine' }, { value: 2, name: 'Medium' }, { value: 3, name: 'Bold' }];
const LOOK = 'mobius.recorder.mark';
const lastLook = (): { color: string; size: MarkSize } => {
  try { const got = JSON.parse(localStorage.getItem(LOOK) ?? '{}') as { color?: unknown; size?: unknown }; return { color: MARK_COLORS.find((c) => c.value === got.color)?.value ?? '#e5484d', size: got.size === 1 || got.size === 3 ? got.size : 2 }; } catch { return { color: '#e5484d', size: 2 }; }
};
/** Kinds with no color of their own. */
const COLORLESS = new Set<Tool>(['select', 'crop', 'spotlight', 'blur']);

export interface MarkUpHandle { tools: BarTool[]; history: BarTool[] }

/**
 * A screenshot with marks put on it. The picture is drawn at its own size and shown to fit; what is chosen can be
 * moved, recolored, or taken away, and every step can be undone.
 */
export function useMarkUp(picture: HTMLImageElement | null, markup: Markup, onChange: (next: Markup) => void) {
  const [tool, setTool] = useState<Tool>('select');
  const [chosen, setChosen] = useState<string | null>(null);
  const [look, setLookRaw] = useState(lastLook);
  const past = useRef<Markup[]>([]);
  const ahead = useRef<Markup[]>([]);
  const [, drawn] = useState(0);
  // Another picture: its own past.
  useEffect(() => { past.current = []; ahead.current = []; setChosen(null); setTool('select'); drawn((n) => n + 1); }, [picture]);
  const change = useCallback((next: Markup, from: Markup) => {
    past.current = [...past.current.slice(-99), from];
    ahead.current = [];
    onChange(next);
  }, [onChange]);
  const undo = useCallback(() => { const was = past.current.pop(); if (!was) return; ahead.current.push(markup); setChosen(null); onChange(was); }, [markup, onChange]);
  const redo = useCallback(() => { const next = ahead.current.pop(); if (!next) return; past.current.push(markup); setChosen(null); onChange(next); }, [markup, onChange]);
  const setLook = useCallback((next: Partial<{ color: string; size: MarkSize }>) => {
    setLookRaw((was) => { const now = { ...was, ...next }; try { localStorage.setItem(LOOK, JSON.stringify(now)); } catch { /* For now only. */ } return now; });
    const m = markup.marks.find((x) => x.id === chosen);
    if (m) change({ ...markup, marks: markup.marks.map((x) => (x.id === m.id ? { ...x, ...next } : x)) }, markup);
  }, [change, chosen, markup]);
  const pick = (t: Tool) => { setTool(t); setChosen(null); };
  const tools: BarTool[] = [
    { label: 'Select', title: 'Select (V)', icon: MARK_ICONS.select, pressed: tool === 'select', run: () => pick('select') },
    ...MARK_TOOLS.map((t): BarTool => ({ label: t.name, title: `${t.name} (${t.key})`, icon: MARK_ICONS[t.kind], pressed: tool === t.kind, run: () => pick(t.kind) })),
    { label: 'Crop', title: 'Crop (C)', icon: MARK_ICONS.crop, pressed: tool === 'crop', run: () => pick('crop') },
  ];
  const history: BarTool[] = [
    { label: 'Undo', title: 'Undo (Ctrl+Z)', icon: UNDO, disabled: past.current.length === 0, run: undo },
    { label: 'Redo', title: 'Redo (Ctrl+Y)', icon: REDO, disabled: ahead.current.length === 0, run: redo },
  ];
  return { picture, markup, change, undo, redo, tool, setTool: pick, chosen, setChosen, look, setLook, tools, history };
}
export type MarkUpState = ReturnType<typeof useMarkUp>;

type Drag = { mark: Mark; from: { x: number; y: number }; how: 'new' | 'move' | 'start' | 'end' | 'crop'; moved: boolean };

export function MarkUpCanvas({ m, name }: { m: MarkUpState; name: string }) {
  const { picture, markup, tool, chosen } = m;
  const canvas = useRef<HTMLCanvasElement>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [typing, setTyping] = useState<Mark | null>(null);
  const [shown, setShown] = useState(1);
  /** Where the pointer is while a crop is chosen, for the magnifier. */
  const [spot, setSpot] = useState<{ x: number; y: number } | null>(null);
  const w = picture?.naturalWidth ?? 0, h = picture?.naturalHeight ?? 0;
  const unit = unitOf(w, h);
  const crop = cropIn(markup.crop, w, h);
  const cropping = tool === 'crop';

  const marks = useMemo(() => {
    const all = drag && drag.how !== 'crop' ? (drag.how === 'new' ? [...markup.marks, drag.mark] : markup.marks.map((x) => (x.id === drag.mark.id ? drag.mark : x))) : markup.marks;
    return all;
  }, [drag, markup.marks]);

  // What is seen is what is kept: the crop and the background are shown as they will be, but for while cropping.
  const whole = cropping || !markup.crop;
  const view = whole ? { x: 0, y: 0, w, h } : crop;
  useLayoutEffect(() => {
    const el = canvas.current, g = el?.getContext('2d');
    if (!el || !g || !picture || !w) return;
    if (el.width !== view.w || el.height !== view.h) { el.width = view.w; el.height = view.h; }
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, view.w, view.h);
    g.translate(-view.x, -view.y);
    g.drawImage(picture, 0, 0);
    drawMarks(g, picture, w, h, marks, typing?.id);
    const c = drag?.how === 'crop' ? boxOf(drag.mark) : cropping && markup.crop ? crop : null;
    if (c) {
      g.save();
      g.beginPath();
      g.rect(0, 0, w, h);
      g.rect(c.x, c.y, c.w, c.h);
      g.fillStyle = 'rgba(0, 0, 0, 0.5)';
      g.fill('evenodd');
      g.lineWidth = 1.5 / shown;
      g.strokeStyle = '#fff';
      g.strokeRect(c.x, c.y, c.w, c.h);
      g.restore();
    }
  });
  useEffect(() => {
    const el = canvas.current;
    if (!el) return undefined;
    const look = () => setShown(el.width ? el.getBoundingClientRect().width / el.width || 1 : 1);
    look();
    const watch = new ResizeObserver(look);
    watch.observe(el);
    return () => watch.disconnect();
  }, [view.w, view.h]);

  const place = (e: { clientX: number; clientY: number }) => {
    const r = canvas.current!.getBoundingClientRect();
    return { x: Math.round(((e.clientX - r.left) / r.width) * view.w + view.x), y: Math.round(((e.clientY - r.top) / r.height) * view.h + view.y) };
  };
  const measure = (x: Mark) => { const g = canvas.current?.getContext('2d'); return g ? measureWords(g, x, unit) : 0; };
  const reach = 7 / Math.max(0.05, shown);
  const sel = markup.marks.find((x) => x.id === chosen) ?? null;
  const now = drag && drag.mark.id === sel?.id ? drag.mark : sel;
  /** Those with two ends that can be taken hold of. */
  const ends = now && now.kind !== 'pen' && now.kind !== 'text' && now.kind !== 'step' ? now : null;

  const down = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0 || typing) return;
    const at = place(e);
    e.currentTarget.setPointerCapture(e.pointerId);
    const fresh = (kind: MarkKind): Mark => ({ id: freshMarkId(markup.marks), kind, x: at.x, y: at.y, x2: at.x, y2: at.y, ...m.look, ...(kind === 'pen' ? { points: [at.x, at.y] } : {}) });
    if (cropping) { setDrag({ mark: { ...fresh('box'), id: '' }, from: at, how: 'crop', moved: false }); return; }
    if (tool === 'select') {
      if (ends && Math.hypot(at.x - ends.x2, at.y - ends.y2) <= reach * 1.6) { setDrag({ mark: ends, from: at, how: 'end', moved: false }); return; }
      if (ends && Math.hypot(at.x - ends.x, at.y - ends.y) <= reach * 1.6) { setDrag({ mark: ends, from: at, how: 'start', moved: false }); return; }
      const hit = markAt(markup.marks, at.x, at.y, unit, measure, reach);
      m.setChosen(hit?.id ?? null);
      if (hit) setDrag({ mark: hit, from: at, how: 'move', moved: false });
      return;
    }
    if (tool === 'text') { e.preventDefault(); setTyping({ ...fresh('text'), text: '' }); return; }
    if (tool === 'step') { m.change({ ...markup, marks: [...markup.marks, fresh('step')] }, markup); return; }
    setDrag({ mark: fresh(tool), from: at, how: 'new', moved: false });
  };
  const move = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const at = place(e);
    if (cropping) setSpot(at);
    if (!drag) return;
    const dx = at.x - drag.from.x, dy = at.y - drag.from.y;
    const start = drag.how === 'move' ? markup.marks.find((x) => x.id === drag.mark.id)! : drag.mark;
    let mark: Mark;
    if (drag.how === 'move') mark = movedMark(start, dx, dy);
    else if (drag.mark.kind === 'pen') mark = { ...drag.mark, points: [...(drag.mark.points ?? []), at.x, at.y] };
    else {
      const from = drag.how === 'start' ? { x: drag.mark.x2, y: drag.mark.y2 } : { x: drag.mark.x, y: drag.mark.y };
      let to = at;
      if (e.shiftKey) {
        // Shift: a square, a circle, or an arrow straight along, down or at an angle between.
        if (drag.mark.kind === 'arrow') { const a = Math.round(Math.atan2(at.y - from.y, at.x - from.x) / (Math.PI / 4)) * (Math.PI / 4), l = Math.hypot(at.x - from.x, at.y - from.y); to = { x: Math.round(from.x + Math.cos(a) * l), y: Math.round(from.y + Math.sin(a) * l) }; }
        else { const s = Math.max(Math.abs(at.x - from.x), Math.abs(at.y - from.y)); to = { x: from.x + s * (at.x < from.x ? -1 : 1), y: from.y + s * (at.y < from.y ? -1 : 1) }; }
      }
      mark = drag.how === 'start' ? { ...drag.mark, x: to.x, y: to.y } : { ...drag.mark, x2: to.x, y2: to.y };
    }
    setDrag({ ...drag, mark, moved: drag.moved || Math.hypot(dx, dy) > 3 / Math.max(0.05, shown) });
  };
  const up = () => {
    if (!drag) return;
    setDrag(null);
    if (!drag.moved) return;
    if (drag.how === 'crop') {
      const b = boxOf(drag.mark);
      if (b.w >= 8 && b.h >= 8) m.change({ ...markup, crop: cropIn(b, w, h) }, markup);
      m.setTool('select');
      return;
    }
    const next = drag.how === 'new' ? [...markup.marks, drag.mark] : markup.marks.map((x) => (x.id === drag.mark.id ? drag.mark : x));
    m.change({ ...markup, marks: next }, markup);
    m.setChosen(drag.how === 'new' ? null : drag.mark.id);
  };
  const typed = (text: string | null) => {
    const t = typing;
    setTyping(null);
    if (!t || text === null) return;
    const old = markup.marks.find((x) => x.id === t.id);
    if (!text.trim()) { if (old) m.change({ ...markup, marks: markup.marks.filter((x) => x.id !== t.id) }, markup); return; }
    if (old?.text === text) return;
    m.change({ ...markup, marks: old ? markup.marks.map((x) => (x.id === t.id ? { ...x, text } : x)) : [...markup.marks, { ...t, text }] }, markup);
    if (!old) m.setTool('select');
  };
  const keys = (e: ReactKeyboardEvent) => {
    if ((e.target as HTMLElement).closest('textarea, input')) return;
    const command = e.ctrlKey || e.metaKey, key = e.key.toLowerCase();
    if (command && key === 'z') { e.preventDefault(); if (e.shiftKey) m.redo(); else m.undo(); return; }
    if (command && key === 'y') { e.preventDefault(); m.redo(); return; }
    if (command || e.altKey) return;
    if ((e.key === 'Delete' || e.key === 'Backspace') && sel) { e.preventDefault(); m.change({ ...markup, marks: markup.marks.filter((x) => x.id !== sel.id) }, markup); m.setChosen(null); return; }
    if (e.key === 'Escape') { if (drag) setDrag(null); else m.setTool('select'); return; }
    if (sel && e.key.startsWith('Arrow')) {
      e.preventDefault();
      const by = (e.shiftKey ? 10 : 1) * Math.max(1, Math.round(unit));
      const d = { ArrowLeft: [-by, 0], ArrowRight: [by, 0], ArrowUp: [0, -by], ArrowDown: [0, by] }[e.key];
      if (d) m.change({ ...markup, marks: markup.marks.map((x) => (x.id === sel.id ? movedMark(x, d[0]!, d[1]!) : x)) }, markup);
      return;
    }
    const t = MARK_TOOLS.find((x) => x.key.toLowerCase() === key)?.kind ?? (key === 'v' ? 'select' : key === 'c' ? 'crop' : null);
    if (t) { e.preventDefault(); m.setTool(t); }
  };
  if (!picture) return <div className="rec-stage" />;
  const back = markup.background && !cropping ? markup.background : null;
  const at = (n: number, from: number, size: number) => `${((n - from) / size) * 100}%`;
  const t = typing;
  return (
    <div className="rec-stage" data-long={isLong(view.w, view.h) || undefined} tabIndex={0} role="group" aria-label={`${name}, to mark up`} onKeyDown={keys}>
      <div className="rec-shot" data-back={back ?? undefined} style={{ '--ratio': view.w / Math.max(1, view.h), '--own': `${view.w}px`, ...(back ? { background: backgroundCss(back) } : {}) } as React.CSSProperties}>
        <div className="rec-shot-in">
          <canvas ref={canvas} aria-label="The screenshot" role="img" data-tool={tool} data-marks={markup.marks.length} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => setDrag(null)} onPointerLeave={() => setSpot(null)}
            onDoubleClick={(e) => { const p = place(e); const hit = markAt(markup.marks, p.x, p.y, unit, measure, reach); if (hit?.kind === 'text') setTyping(hit); }} />
          {cropping && spot && <Loupe picture={picture} width={w} height={h} at={spot} x={(spot.x - view.x) / view.w} y={(spot.y - view.y) / view.h} />}
          {ends && tool === 'select' && ([[ends.x, ends.y], [ends.x2, ends.y2]] as const).map(([x, y], i) => <i key={i} className="rec-end" aria-hidden="true" style={{ left: at(x, view.x, view.w), top: at(y, view.y, view.h) }} />)}
          {now && !ends && tool === 'select' && (() => {
            const p = now.points;
            const b = p ? { x: Math.min(...p.filter((_, i) => i % 2 === 0)), y: Math.min(...p.filter((_, i) => i % 2)), x2: Math.max(...p.filter((_, i) => i % 2 === 0)), y2: Math.max(...p.filter((_, i) => i % 2)) }
              : now.kind === 'step' ? { x: now.x - stepOf(now, unit), y: now.y - stepOf(now, unit), x2: now.x + stepOf(now, unit), y2: now.y + stepOf(now, unit) }
                : { x: now.x, y: now.y, x2: now.x + measure(now), y2: now.y + wordsOf(now, unit) * 1.25 * (now.text ?? '').split('\n').length };
            const pad = p ? lineOf(now, unit) : 4 * unit;
            return <i className="rec-around" aria-hidden="true" style={{ left: at(b.x - pad, view.x, view.w), top: at(b.y - pad, view.y, view.h), width: `${((b.x2 - b.x + pad * 2) / view.w) * 100}%`, height: `${((b.y2 - b.y + pad * 2) / view.h) * 100}%` }} />;
          })()}
          {t && <textarea className="rec-typing" aria-label="Words on the picture" autoFocus defaultValue={t.text ?? ''} rows={Math.max(1, (t.text ?? '').split('\n').length)}
            style={{ left: at(t.x, view.x, view.w), top: at(t.y, view.y, view.h), fontSize: wordsOf(t, unit) * shown, color: t.color }}
            onInput={(e) => { e.currentTarget.rows = e.currentTarget.value.split('\n').length; }}
            onBlur={(e) => typed(e.currentTarget.value)} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Escape') { e.preventDefault(); typed(null); } else if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); typed(e.currentTarget.value); } }} />}
        </div>
      </div>
    </div>
  );
}

/** Color, boldness and what the picture stands on. */
export function MarkUpLook({ m }: { m: MarkUpState }) {
  const kind = m.markup.marks.find((x) => x.id === m.chosen)?.kind ?? m.tool;
  const now = m.markup.marks.find((x) => x.id === m.chosen) ?? m.look;
  const setBack = (background: BackgroundId | null) => { const { background: _was, ...rest } = m.markup; m.change(background ? { ...rest, background } : rest, m.markup); };
  return (
    <>
      <div className="rec-look" data-off={(COLORLESS.has(kind) && kind !== 'select') || undefined}>
        <h3>Color</h3>
        <div role="radiogroup" aria-label="Color" className="rec-dots">
          {MARK_COLORS.map((c) => <button key={c.value} type="button" role="radio" aria-checked={now.color === c.value} aria-label={c.name} title={c.name} style={{ background: c.value }} onClick={() => m.setLook({ color: c.value })} />)}
        </div>
        <h3>Boldness</h3>
        <div role="radiogroup" aria-label="Boldness" className="rec-sizes">
          {SIZES.map((s) => <button key={s.value} type="button" role="radio" aria-checked={now.size === s.value} aria-label={s.name} title={s.name} onClick={() => m.setLook({ size: s.value })}><i style={{ height: s.value * 2 + 1 }} /></button>)}
        </div>
      </div>
      <h3>Background</h3>
      <BackgroundChoice value={m.markup.background ?? null} onChange={setBack} />
      {m.markup.crop && <button type="button" className="rec-link" onClick={() => { const { crop: _was, ...rest } = m.markup; m.change(rest, m.markup); }}>Show the whole picture again</button>}
    </>
  );
}

export function BackgroundChoice({ value, onChange }: { value: string | null; onChange: (id: BackgroundId | null) => void }) {
  return (
    <div role="radiogroup" aria-label="Background" className="rec-backs">
      <button type="button" role="radio" aria-checked={!BACKGROUNDS.some((b) => b.id === value)} aria-label="None" title="None" data-none onClick={() => onChange(null)} />
      {BACKGROUNDS.map((b) => <button key={b.id} type="button" role="radio" aria-checked={value === b.id} aria-label={b.name} title={b.name} style={{ background: backgroundCss(b.id) }} onClick={() => onChange(b.id)} />)}
    </div>
  );
}

/** The picture as it goes elsewhere. */
export const finishedPicture = (picture: HTMLImageElement, markup: Markup): HTMLCanvasElement => drawMarkedUp(picture, picture.naturalWidth, picture.naturalHeight, markup);
