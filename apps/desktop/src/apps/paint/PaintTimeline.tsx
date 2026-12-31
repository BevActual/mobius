/**
 * Paint's timeline (docs/design/paint.md, "Animation"): the panel under the picture when it is an animation. Each row
 * is a run of drawings, or a still layer that shows on every frame. A drawing is a card as wide as it is held: drag
 * its right edge to hold it longer, drag the card to move it. The playhead is where the picture above is.
 */
import { memo, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { createPortal } from 'react-dom';
import { ContextMenu, type ContextMenuItem } from '../../common/basics/ContextMenu';
import { Menu, Select } from '../../ui';
import { MAX_HOLD, MAX_ONION, SPEEDS } from './paint-animation';
import { MAX_LAYERS, roomIn } from './paint-doc';
import { alphaBounds } from './paint-select';
import { useFrame, usePlaying } from './paint-playhead';
import { MAX_FRAMES, animateLayer, covers, drawingAt, drawingsOf, endOf, evenHolds, lengthOf, moveDrawing, roomFor, rowOf, rowsOf, setHold, stillLayer } from './paint-timeline';
import { MAX_SOUNDS, beatFrames, framesOf, heightsOf, lastOf, moveSound, saidOf, type Heard, type PaintSound } from './paint-sound';
import { timeWords } from './paint-mouths';
import { blankCanvas, type PaintLayer, type PaintState } from './usePaint';

/** A frame's width, in pixels. */
const FRAME = 20;
/** Empty frames shown after the last, to draw on next. */
const MORE = 24;
/** How near a card's right edge, in pixels, a press must be to change how long it is held. */
const EDGE = 7;
/** How far the pointer goes before a press on a card is a drag. */
const SLOP = 3;
/** The rows' names, at the left. */
const NAMES = 168;

const Icon = ({ d }: { d: string }) => <svg viewBox="0 0 20 20" aria-hidden="true"><path d={d} /></svg>;
const EYE = 'M2.5 10s2.8-5 7.5-5 7.5 5 7.5 5-2.8 5-7.5 5-7.5-5-7.5-5zM10 12.2a2.2 2.2 0 1 0 0-4.4 2.2 2.2 0 0 0 0 4.4z';
const EYE_SHUT = 'M3.5 3.5l13 13M8 5.3c.6-.2 1.3-.3 2-.3 4.7 0 7.5 5 7.5 5s-.8 1.4-2.3 2.8M12.3 14.5c-.7.3-1.5.5-2.3.5-4.7 0-7.5-5-7.5-5s1-1.8 2.9-3.2';

const frames = (n: number) => (n === 1 ? '1 frame' : `${n} frames`);
const counts = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => ({ value: String(from + i), label: String(from + i) }));

/** A drag on a card: what the layers would be if it were let go now. */
interface Drag { id: string; kind: 'move' | 'hold'; x: number; from: number; next: PaintLayer[] | null }

export function PaintTimeline({ paint }: { paint: PaintState }) {
  const open = paint.open, anim = open?.animation;
  const [drag, setDrag] = useState<Drag | null>(null);
  const dragging = useRef<Drag | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; label: string; items: ContextMenuItem[] } | null>(null);
  const scroll = useRef<HTMLDivElement>(null);
  const layers = drag?.next ?? paint.layers;
  const rows = useMemo(() => rowsOf(layers), [layers]);
  const playing = usePlaying(paint.playhead);
  const frame = useFrame(paint.playhead);
  // The playhead is kept in sight when it moves.
  useEffect(() => {
    const el = scroll.current;
    if (!el || dragging.current) return;
    const x = (frame - 1) * FRAME, room = el.clientWidth - NAMES;
    if (x < el.scrollLeft) el.scrollLeft = Math.max(0, x - FRAME);
    else if (x + FRAME * 2 > el.scrollLeft + room) el.scrollLeft = playing ? x - FRAME : x + FRAME * 3 - room;
  }, [frame, playing]);
  if (!open || !anim) return null;

  const length = lengthOf(layers, anim.length);
  const shown = Math.max(length, frame) + MORE;
  const layer = paint.layers.find((l) => l.id === paint.current) ?? null;
  const activeRow = layer ? rowOf(layer) : null;
  const sounds = open.sounds ?? [];
  const full = !roomIn(paint.layers);
  const change = (label: string, next: PaintLayer[], id: string | null = paint.current) => paint.changeLayers(label, next, id);
  /** Goes to `at`, with the drawing there marked, or the row's nearest one before it when the frame is empty. */
  const goIn = (row: string, at: number) => {
    paint.play(false);
    const all = drawingsOf(paint.layers, row);
    const to = drawingAt(paint.layers, row, at) ?? all.filter((d) => d.cel.at < at).pop() ?? all[0];
    if (to) paint.setCurrent(to.id, at);
    else { const l = paint.layers.find((x) => rowOf(x) === row); if (l) paint.setCurrent(l.id, at); }
    paint.setEditMask(false);
  };
  const hold = (l: PaintLayer, by: number) => { if (l.cel) change('Hold drawing', setHold(paint.layers, l.id, l.cel.hold + by), l.id); };

  /** The frame under the pointer. */
  const frameUnder = (e: { clientX: number }) => {
    const el = scroll.current!;
    return Math.max(1, Math.floor((e.clientX - el.getBoundingClientRect().left - NAMES + el.scrollLeft) / FRAME) + 1);
  };
  const scrub = (e: ReactPointerEvent<HTMLElement>) => {
    if (e.type === 'pointerdown') { if (e.button !== 0) return; paint.play(false); e.currentTarget.setPointerCapture(e.pointerId); }
    else if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
    paint.goTo(frameUnder(e));
  };

  const cardDown = (e: ReactPointerEvent<HTMLButtonElement>, l: PaintLayer) => {
    if (e.button !== 0) return;
    const box = e.currentTarget.getBoundingClientRect();
    e.currentTarget.setPointerCapture(e.pointerId);
    const kind = box.right - e.clientX <= EDGE ? 'hold' : 'move';
    dragging.current = { id: l.id, kind, x: e.clientX, from: kind === 'hold' ? l.cel!.hold : l.cel!.at, next: null };
  };
  const cardMove = (e: ReactPointerEvent<HTMLButtonElement>) => {
    const d = dragging.current;
    if (!d || (!d.next && Math.abs(e.clientX - d.x) < SLOP)) return;
    const to = Math.max(1, d.from + Math.round((e.clientX - d.x) / FRAME));
    dragging.current = { ...d, next: d.kind === 'hold' ? setHold(paint.layers, d.id, to) : moveDrawing(paint.layers, d.id, to) };
    setDrag(dragging.current);
  };
  const cardUp = (e: ReactPointerEvent<HTMLButtonElement>, l: PaintLayer) => {
    const d = dragging.current;
    dragging.current = null;
    setDrag(null);
    if (!d) return;
    if (!d.next) { paint.play(false); paint.setCurrent(l.id, Math.min(endOf(l.cel!) - 1, Math.max(l.cel!.at, frameUnder(e)))); paint.setEditMask(false); return; }
    if (d.next.some((x, i) => x !== paint.layers[i])) change(d.kind === 'hold' ? 'Hold drawing' : 'Move drawing', d.next, l.id);
  };
  const cardKeys = (e: ReactKeyboardEvent<HTMLButtonElement>, l: PaintLayer) => {
    const by = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    const all = drawingsOf(paint.layers, rowOf(l)), i = all.findIndex((d) => d.id === l.id);
    if (by && e.shiftKey) hold(l, by);
    else if (by && e.altKey) change('Move drawing', moveDrawing(paint.layers, l.id, l.cel!.at + by), l.id);
    else if (by) {
      const to = all[i + by];
      if (to) { paint.setCurrent(to.id); scroll.current?.querySelector<HTMLElement>(`[data-drawing="${to.id}"]`)?.focus(); }
    } else if (e.key === 'Delete' || e.key === 'Backspace') paint.deleteLayer(l.id);
    else if (e.key === 'Enter') paint.play(!playing);
    else return;
    e.preventDefault();
    e.stopPropagation();
  };
  const cardMenu = (l: PaintLayer): ContextMenuItem[] => {
    const row = rowOf(l);
    return [
      { label: 'Hold one frame longer', keys: 'Shift+Right', run: () => hold(l, 1) },
      { label: 'Hold one frame less', keys: 'Shift+Left', disabled: l.cel!.hold <= 1, run: () => hold(l, -1) },
      { label: `Hold every drawing here for ${anim.hold}`, run: () => change('Hold drawings', evenHolds(paint.layers, row, anim.hold), l.id) },
      { label: 'Draw the ones between it and the next', keys: 'Shift+N', separated: true, disabled: full || drawingsOf(paint.layers, row).pop()?.id === l.id, run: () => paint.startBetween(l.id) },
      ...(l.pose ? [{ label: 'Make it its own drawing', separated: true, disabled: full, run: () => paint.makeOwn(l.id) }] : []),
      { action: 'duplicate', label: 'Duplicate drawing', separated: true, disabled: full, run: () => paint.duplicateLayer(l.id) },
      { label: 'Show on every frame', run: () => change('Show on every frame', stillLayer(paint.layers, l.id), l.id) },
      { action: 'delete', label: 'Delete drawing', danger: true, separated: true, disabled: paint.layers.length <= 1, run: () => paint.deleteLayer(l.id) },
    ];
  };
  const stillMenu = (l: PaintLayer): ContextMenuItem[] => [
    { label: 'Make it a drawing here', disabled: !!l.adjust, run: () => change('Make it a drawing', animateLayer(paint.layers, l.id, { at: frame, hold: anim.hold }), l.id) },
  ];

  // Where a new drawing would go when the marked row has none on this frame.
  const gap = !playing && !drag && layer?.cel && !drawingAt(layers, rowOf(layer), frame) ? roomFor(layers, rowOf(layer), frame, Math.max(anim.hold, 4)).cel : null;
  const past = frame > length;
  const every = anim.fps % 12 === 0 ? 6 : 5;
  const changeSound = (label: string, s: PaintSound, patch: Partial<PaintSound> | null) => paint.changeSounds(label, sounds.flatMap((x) => (x.id !== s.id ? [x] : patch ? [{ ...x, ...patch }] : [])));
  const soundMenu = (s: PaintSound): ContextMenuItem[] => {
    const heard = paint.heardSounds.get(s.id)?.heard;
    return [
      { label: 'Start on this frame', disabled: s.at === frame && s.from === 0, run: () => changeSound('Move sound', s, { at: frame, from: 0 }) },
      { label: 'End the animation with it', disabled: !heard, run: () => paint.setAnimation({ length: Math.min(MAX_FRAMES, lastOf(s, heard!.seconds, anim.fps)) }) },
      { label: 'Mouths that follow it…', disabled: !heard, run: () => paint.showMouths(s.id) },
      ...(heard?.beats.length ? [{ label: s.beats === false ? 'Show its beats' : 'Hide its beats', run: () => changeSound('Show beats', s, { beats: s.beats === false }) }] : []),
      ...[1, 0.75, 0.5, 0.25].map((v, i): ContextMenuItem => ({ label: `${s.volume === v ? 'Volume is' : 'Volume to'} ${v * 100}%`, separated: i === 0, disabled: s.volume === v, run: () => changeSound('Sound volume', s, { volume: v }) })),
      { action: 'delete', label: 'Remove sound', danger: true, separated: true, run: () => changeSound('Remove sound', s, null) },
    ];
  };
  const beats = sounds.flatMap((s) => { const k = paint.heardSounds.get(s.id); return k && s.beats !== false ? beatFrames(s, k.heard, anim.fps, shown) : []; });
  return (
    <div className="paint-timeline" role="group" aria-label="Timeline" data-playing={playing || undefined}
      onDragOver={(e) => { if ([...e.dataTransfer.items].some((i) => i.type.startsWith('audio/'))) { e.preventDefault(); e.stopPropagation(); e.dataTransfer.dropEffect = 'copy'; } }}
      onDrop={(e) => { const f = [...e.dataTransfer.files].find((x) => x.type.startsWith('audio/')); if (f) { e.preventDefault(); e.stopPropagation(); void paint.addSound(f); } }}>
      <div className="paint-tl-head" role="toolbar" aria-label="Playing">
        <button type="button" className="paint-tl-play" aria-label={playing ? 'Pause' : 'Play'} title={playing ? 'Pause (Enter)' : 'Play (Enter)'} onClick={() => paint.play(!playing)}>
          <svg viewBox="0 0 20 20" aria-hidden="true"><path d={playing ? 'M6 5h3v10H6zM11 5h3v10h-3z' : 'M7 4.8v10.4l8.2-5.2z'} /></svg>
        </button>
        <button type="button" className="strip-btn" aria-label="Back a frame" title="Back a frame (,). Shift goes to the drawing before." disabled={frame <= 1} onClick={() => { paint.play(false); paint.goTo(frame - 1); }}><Icon d="M6 5v10M14.5 5.5v9L8.5 10z" /></button>
        <button type="button" className="strip-btn" aria-label="On a frame" title="On a frame (.). Shift goes to the next drawing." onClick={() => { paint.play(false); paint.goTo(frame + 1); }}><Icon d="M14 5v10M5.5 5.5v9l6-4.5z" /></button>
        <button type="button" className="strip-btn" aria-label="Loop" title="Play it over and over" aria-pressed={anim.loop} onClick={() => paint.setAnimation({ loop: !anim.loop })}><Icon d="M4.5 9V8A2.5 2.5 0 0 1 7 5.5h7.5M12.5 3.5l2 2-2 2M15.5 11v1a2.5 2.5 0 0 1-2.5 2.5H5.5M7.5 16.5l-2-2 2-2" /></button>
        <Menu label="Length" entries={[
          { label: `End on frame ${frame}`, disabled: frame === length || lengthOf(paint.layers) > frame, run: () => paint.setAnimation({ length: frame }) },
          { label: 'End with the last drawing', checked: anim.length === undefined, run: () => paint.setAnimation({ length: undefined }) },
        ]} trigger={<button type="button" className="paint-tl-at" title="How long the animation is"><span><b>Frame {frame}</b> {past ? `after the end, ${length}` : `of ${length}`}</span></button>} />
        <button type="button" className="strip-btn paint-tl-new" title={full ? `A picture has at most ${MAX_LAYERS} layers, drawings included` : 'A new drawing after this one (N)'} disabled={full} onClick={() => paint.addDrawing()}><Icon d="M10 5v10M5 10h10" />New drawing</button>
        <button type="button" className="strip-btn" aria-label="In-between drawings" title={full ? `A picture has at most ${MAX_LAYERS} layers, drawings included` : 'Mobius draws the ones between this drawing and the next (Shift+N)'} aria-pressed={paint.between?.kind === 'between'} disabled={full && !paint.between} onClick={() => { if (paint.between?.kind === 'between') paint.discardBetween(); else paint.startBetween(); }}><Icon d="M3.5 6.5h4v7h-4zM12.5 6.5h4v7h-4zM10 5v1.4M10 9.3v1.4M10 13.6V15" /></button>
        <span className="paint-tl-end">
          <span className="paint-tl-set" data-side="before"><span>Before</span><Select label="Drawings shown faint before this one" hideLabel value={String(anim.before)} choices={counts(0, MAX_ONION)} onChange={(v) => paint.setAnimation({ before: Number(v) })} /></span>
          <span className="paint-tl-set" data-side="after"><span>After</span><Select label="Drawings shown faint after this one" hideLabel value={String(anim.after)} choices={counts(0, MAX_ONION)} onChange={(v) => paint.setAnimation({ after: Number(v) })} /></span>
          <span className="paint-tl-set" title="How many frames a new drawing is held for"><span>Hold</span><Select label="Frames a new drawing is held for" hideLabel value={String(anim.hold)} choices={counts(1, MAX_HOLD).map((c) => ({ ...c, label: frames(Number(c.value)) }))} onChange={(v) => paint.setAnimation({ hold: Number(v) })} /></span>
          <Select label="Speed" hideLabel value={String(anim.fps)} choices={[...new Set([...SPEEDS, anim.fps])].sort((a, b) => a - b).map((n) => ({ value: String(n), label: `${n} fps` }))} onChange={(v) => paint.setAnimation({ fps: Number(v) })} />
        </span>
      </div>
      <div className="paint-tl-scroll" ref={scroll}>
        <div className="paint-tl-body" style={{ width: NAMES + shown * FRAME }}>
          <div className="paint-tl-ruler">
            <span className="paint-tl-corner" />
            <div className="paint-tl-marks" onPointerDown={scrub} onPointerMove={scrub}
              role="slider" tabIndex={0} aria-label="Frame" aria-valuemin={1} aria-valuemax={shown} aria-valuenow={frame}
              onKeyDown={(e) => {
                const to = { ArrowLeft: frame - 1, ArrowRight: frame + 1, Home: 1, End: length }[e.key];
                if (to === undefined) return;
                e.preventDefault(); e.stopPropagation(); paint.play(false); paint.goTo(to);
              }}>
              <Marks shown={shown} every={every} />
              <span className="paint-tl-chip" style={{ left: (frame - 0.5) * FRAME }}>{frame}</span>
            </div>
          </div>
          {rows.map((r) => {
            const active = r.id === activeRow;
            return (
              <div key={r.id} className="paint-tl-row" data-kind={r.kind} data-active={active || undefined} data-hidden={!r.visible || undefined}>
                <div className="paint-tl-name" onClick={() => goIn(r.id, frame)}
                  onContextMenu={(e) => { if (r.kind !== 'still') return; e.preventDefault(); setMenu({ x: e.clientX, y: e.clientY, label: r.name, items: stillMenu(r.layers[0]!) }); }}>
                  <button type="button" className="paint-eye" aria-label={r.visible ? `Hide ${r.name}` : `Show ${r.name}`} aria-pressed={!r.visible} title={r.visible ? 'Hide' : 'Show'}
                    onClick={(e) => { e.stopPropagation(); if (r.group) paint.setGroup(r.id, { visible: !r.visible }); else paint.setLayer(r.id, { visible: !r.visible }); }}>
                    <Icon d={r.visible ? EYE : EYE_SHUT} />
                  </button>
                  <span title={r.name}>{r.name}</span>
                </div>
                {r.kind === 'drawings' ? (
                  <div className="paint-tl-track" role="listbox" aria-label={r.name} aria-orientation="horizontal" onPointerDown={(e) => { if (e.target === e.currentTarget && e.button === 0) goIn(r.id, frameUnder(e)); }}>
                    {r.drawings.map((l, i) => {
                      const here = l.id === paint.current && covers(l.cel, frame);
                      return (
                        <button key={l.id} type="button" role="option" className="paint-tl-card" data-drawing={l.id} aria-selected={here} tabIndex={l.id === paint.current || (!active && i === 0) ? 0 : -1}
                          aria-label={`${l.name}, frame ${l.cel.at}, held for ${frames(l.cel.hold)}`} data-hidden={!l.visible || undefined} data-drag={drag?.id === l.id || undefined} data-between={paint.between?.ids.includes(l.id) || undefined}
                          style={{ left: (l.cel.at - 1) * FRAME, width: l.cel.hold * FRAME - 2 }}
                          onPointerDown={(e) => cardDown(e, l)} onPointerMove={cardMove} onPointerUp={(e) => cardUp(e, l)} onPointerCancel={() => { dragging.current = null; setDrag(null); }} onKeyDown={(e) => cardKeys(e, l)}
                          onContextMenu={(e) => { e.preventDefault(); paint.setCurrent(l.id); setMenu({ x: e.clientX, y: e.clientY, label: l.name, items: cardMenu(l) }); }}>
                          <DrawingThumb canvas={l.canvas} stamp={paint.stampOf(l.canvas)} width={Math.min(56, l.cel.hold * FRAME - 8)} />
                          {l.cel.hold > 3 && <span className="paint-tl-held" aria-hidden="true" />}
                        </button>
                      );
                    })}
                    {active && gap && (
                      <button type="button" className="paint-tl-draw" style={{ left: (gap.at - 1) * FRAME, width: gap.hold * FRAME - 2 }} aria-label={`Draw on frame ${gap.at}`} title="Start a drawing here (N), or paint on the picture" disabled={full} onClick={() => paint.addDrawing()}>
                        <Icon d="M10 5v10M5 10h10" />{gap.hold >= 4 && 'Draw'}
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="paint-tl-track" onPointerDown={(e) => { if (e.button === 0) goIn(r.id, frameUnder(e)); }}>
                    <StillStrip layer={r.layers[0]!} stamp={paint.stampOf(r.layers[0]!.canvas)} name={r.name} width={length * FRAME - 2} />
                  </div>
                )}
              </div>
            );
          })}
          {sounds.map((s) => <SoundRow key={s.id} sound={s} heard={paint.heardSounds.get(s.id)?.heard} fps={anim.fps} shown={shown}
            onChange={(label, patch) => changeSound(label, s, patch)} onGo={(at) => { paint.play(false); paint.goTo(at); }} onPlay={() => paint.play(!playing)}
            onMenu={(x, y) => setMenu({ x, y, label: s.name, items: soundMenu(s) })} frameUnder={frameUnder} />)}
          {beats.map((b, i) => <span key={i} className="paint-tl-beat" data-strong={b.strong || undefined} aria-hidden="true" style={{ left: NAMES + (b.frame - 1) * FRAME }} />)}
          <span className="paint-tl-adds"><button type="button" className="paint-tl-add" title="A new row, with a drawing on this frame" disabled={full} onClick={() => paint.addDrawing(true)}><Icon d="M10 5v10M5 10h10" />New row</button>
            <button type="button" className="paint-tl-add" title={sounds.length >= MAX_SOUNDS ? `An animation has at most ${MAX_SOUNDS} sounds` : 'Music or a voice to draw to: pick a file, or drop one here'} disabled={sounds.length >= MAX_SOUNDS || paint.hearing} onClick={paint.pickSound}><Icon d="M10 5v10M5 10h10" />{paint.hearing ? 'Listening…' : 'Sound'}</button></span>
          <span className="paint-tl-after" aria-hidden="true" style={{ left: NAMES + length * FRAME }} />
          <span className="paint-tl-line" aria-hidden="true" style={{ transform: `translateX(${NAMES + (frame - 0.5) * FRAME}px)` }} />
        </div>
      </div>
      {menu && createPortal(<ContextMenu x={menu.x} y={menu.y} label={menu.label} items={menu.items} onClose={() => setMenu(null)} />, document.body)}
    </div>
  );
}

const LOUD = 'M4 8v4h2.5L10 15V5L6.500 8zM12.500 7.500a3.500 3.500 0 0 1 0 5M14.500 5.500a6.300 6.300 0 0 1 0 9';
const MUTE = 'M4 8v4h2.5L10 15V5L6.500 8zM13 8l4 4M17 8l-4 4';
/** How many bars a frame of a sound is drawn with. */
const BARS = 5;

/** A sound under the drawings: its shape, from the frame it starts on. Drag it to put it elsewhere. */
function SoundRow({ sound: s, heard, fps, shown, onChange, onGo, onPlay, onMenu, frameUnder }: {
  sound: PaintSound; heard: Heard | undefined; fps: number; shown: number; onChange: (label: string, patch: Partial<PaintSound> | null) => void;
  onGo: (frame: number) => void; onPlay: () => void; onMenu: (x: number, y: number) => void; frameUnder: (e: { clientX: number }) => number;
}) {
  const [moved, setMoved] = useState<PaintSound | null>(null);
  const drag = useRef<{ x: number; now: PaintSound | null } | null>(null);
  const at = moved ?? s;
  const wide = heard ? Math.min(framesOf(at, heard.seconds, fps), shown - at.at + 1) : 0;
  const path = useMemo(() => (heard ? heightsOf(at, heard, fps, Math.max(0, wide * BARS), BARS).map((h, i) => { const half = Math.max(0.6, h * 0.46); return `M${i + 0.5} ${50 - half}V${50 + half}`; }).join('') : ''), [heard, at, fps, wide]);
  // What is said, over where it is said.
  const words = useMemo(() => (heard ? saidOf(s).flatMap((x) => timeWords(x, heard).words) : []), [heard, s]);
  const placeOf = (t: number) => (t - at.from) * fps * FRAME;
  const by = (n: number) => { if (heard) { const { at: a, from } = moveSound(s, n, heard.seconds, fps); onChange('Move sound', { at: a, from }); } };
  return (
    <div className="paint-tl-row" data-kind="sound" data-voice={heard?.voice || words.length > 0 || undefined} data-words={words.length > 0 || undefined} data-hidden={s.muted || undefined}>
      <div className="paint-tl-name">
        <button type="button" className="paint-eye" aria-label={s.muted ? `Hear ${s.name}` : `Mute ${s.name}`} aria-pressed={!!s.muted} title={s.muted ? 'Hear it' : 'Mute it'} onClick={() => onChange(s.muted ? 'Hear sound' : 'Mute sound', { muted: !s.muted })}><Icon d={s.muted ? MUTE : LOUD} /></button>
        <span title={s.file}>{s.name}</span>
      </div>
      <div className="paint-tl-track" onPointerDown={(e) => { if (e.target === e.currentTarget && e.button === 0) onGo(frameUnder(e)); }}>
        {heard && wide > 0 && (
          <button type="button" className="paint-tl-sound" aria-label={`${s.name}, from frame ${at.at}${at.from ? `, ${at.from.toFixed(1)} seconds in` : ''}`} title={`${s.name}. Drag it to start elsewhere.`}
            style={{ left: (at.at - 1) * FRAME, width: wide * FRAME - 2 }}
            onPointerDown={(e) => { if (e.button !== 0) return; e.currentTarget.setPointerCapture(e.pointerId); drag.current = { x: e.clientX, now: null }; }}
            onPointerMove={(e) => {
              const d = drag.current;
              if (!d || (!d.now && Math.abs(e.clientX - d.x) < SLOP)) return;
              d.now = moveSound(s, Math.round((e.clientX - d.x) / FRAME), heard.seconds, fps);
              setMoved(d.now);
            }}
            onPointerUp={(e) => { const d = drag.current; drag.current = null; setMoved(null); if (!d) return; if (!d.now) onGo(frameUnder(e)); else if (d.now.at !== s.at || d.now.from !== s.from) onChange('Move sound', { at: d.now.at, from: d.now.from }); }}
            onPointerCancel={() => { drag.current = null; setMoved(null); }}
            onContextMenu={(e) => { e.preventDefault(); onMenu(e.clientX, e.clientY); }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowRight') by(1); else if (e.key === 'ArrowLeft') by(-1);
              else if (e.key === 'Delete' || e.key === 'Backspace') onChange('Remove sound', null);
              else if (e.key === 'Enter') onPlay(); else return;
              e.preventDefault(); e.stopPropagation();
            }}>
            <svg viewBox={`0 0 ${wide * BARS} 100`} preserveAspectRatio="none" aria-hidden="true"><path d={path} /></svg>
            {words.map((w, i) => { const x = placeOf(w.from), next = words[i + 1]; return x < 0 ? null : <span key={i} className="paint-tl-word" style={{ left: x, ...(next ? { maxWidth: Math.max(0, placeOf(next.from) - x - 2) } : {}) }}>{w.text}</span>; })}
          </button>
        )}
      </div>
    </div>
  );
}

/** The ruler's numbers: the first frame, then every `every`. */
const Marks = memo(function Marks({ shown, every }: { shown: number; every: number }) {
  return <>{Array.from({ length: Math.floor(shown / every) + 1 }, (_, i) => Math.max(1, i * every)).map((n) => <span key={n} className="paint-tl-mark" aria-hidden="true" style={{ left: (n - 0.5) * FRAME }}>{n}</span>)}</>;
});

/** A still layer, small, over and over along the frames it shows on: all of them. */
const StillStrip = memo(function StillStrip({ layer, name, width }: { layer: PaintLayer; stamp: number; name: string; width: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  const { canvas } = layer;
  useEffect(() => {
    const h = 48, small = blankCanvas(Math.max(1, Math.round((canvas.width / canvas.height) * h)), h);
    const g = small.getContext('2d')!;
    g.imageSmoothingQuality = 'high';
    g.drawImage(canvas, 0, 0, small.width, h);
    ref.current!.style.backgroundImage = layer.adjust ? '' : `url(${small.toDataURL()})`;
  });
  return <span ref={ref} className="paint-tl-still" title={`${name} shows on every frame`} style={{ width }} />;
});

/** What is on a drawing, small, cropped to it. Drawn again only when its own pixels change (`stamp`). */
export const DrawingThumb = memo(function DrawingThumb({ canvas, width, center }: { center?: boolean; canvas: HTMLCanvasElement; stamp: number; /** The room its card has for it. */ width: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const g = c.getContext('2d')!;
    g.clearRect(0, 0, c.width, c.height);
    // Its bounds are found on a small copy, so a large picture is not read back from the graphics card.
    const s = Math.min(1, 160 / Math.max(canvas.width, canvas.height));
    const small = blankCanvas(Math.max(1, Math.round(canvas.width * s)), Math.max(1, Math.round(canvas.height * s)));
    const sg = small.getContext('2d', { willReadFrequently: true })!;
    sg.imageSmoothingQuality = 'high';
    sg.drawImage(canvas, 0, 0, small.width, small.height);
    const b = alphaBounds(sg.getImageData(0, 0, small.width, small.height).data, small.width, small.height);
    if (!b) return;
    const pad = 2;
    const x = Math.max(0, b.x - pad) / s, y = Math.max(0, b.y - pad) / s, w = (b.w + pad * 2) / s, h = (b.h + pad * 2) / s;
    const k = Math.min(c.width / w, c.height / h);
    g.imageSmoothingQuality = 'high';
    g.drawImage(canvas, x, y, w, h, center ? (c.width - w * k) / 2 : 0, (c.height - h * k) / 2, w * k, h * k);
  });
  return <canvas ref={ref} width={width * 2} height={80} style={{ width }} className="paint-tl-thumb" aria-hidden="true" />;
});
