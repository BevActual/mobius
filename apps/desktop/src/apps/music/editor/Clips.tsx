// A track's clips in Arrange, and the takes under them.
import { type Track, type Take, type ArrangeClip, playedNotes, BEATS_PER_BAR, firstPass } from '../song-format';
import { useState } from 'react';
import { ClipWave } from '../music-wave';
import { fileName } from './parts';

/** How a clip opens is said on it until the person has opened clips a few times; after that the tip only gets in the way. */
export const CLIP_TIP_KEY = 'mobius.studio.clipEdits';
export const CLIP_TIP_UNTIL = 3;
export const clipTipWanted = (): boolean => { try { return Number(window.localStorage.getItem(CLIP_TIP_KEY) ?? 0) < CLIP_TIP_UNTIL; } catch { return true; } };
export const clipEdited = () => { try { window.localStorage.setItem(CLIP_TIP_KEY, String(Number(window.localStorage.getItem(CLIP_TIP_KEY) ?? 0) + 1)); } catch { /* not kept */ } };

/** A clip's notes drawn small, all as one line with a dash for each: a song has tens of thousands, and as elements of
 *  their own they held the window for seconds each time it was laid out. Their thickness is the style's. */
function ClipNotes({ notes, bw, width, lo, span }: { notes: readonly { pitch: number; start: number; length: number }[]; bw: number; width: number; lo: number; span: number }) {
  const at = (v: number) => Math.round(v * 100) / 100;
  const d = notes.map((n) => `M${at(n.start * bw)} ${at((1 - (n.pitch - lo) / span) * 85)}h${at(Math.max(1, n.length * bw - 1))}`).join('');
  return <span className="studio-clip-notes" aria-hidden="true"><svg viewBox={`0 0 ${at(width)} 100`} preserveAspectRatio="none" style={{ width }}><path d={d} vectorEffect="non-scaling-stroke" /></svg></span>;
}

/**
 * A take lane under its track in Arrange (Live 12's take lanes): the pass's clips, drawn as the main lane's are but
 * not moved, with the stretches the main lane plays from it marked. Dragging across it comps that stretch into the
 * main lane (to the beat; Alt to a sixteenth); a click comps the clip under the pointer; Enter on a clip comps it.
 */
export function TakeLane({ track, take, bw, beats, tempo, songPath, hearing, onHear, onRename, onRemove, onComp }: { track: Track; take: Take; bw: number; beats: number; tempo: number; songPath: string; hearing: boolean; onHear: () => void; onRename: (name: string) => void; onRemove: () => void; onComp: (from: number, to: number) => void }) {
  const [sel, setSel] = useState<{ x: number; a: number; b: number } | null>(null);
  const pitches = take.clips.flatMap((c) => c.notes.map((n) => n.pitch));
  const lo = Math.min(...pitches, 127), span = Math.max(1, Math.max(...pitches, 0) - lo);
  const used = track.clips.filter((c) => c.take === take.id);
  const at = (e: React.PointerEvent<HTMLElement>, round: (v: number) => number) => {
    const step = e.altKey ? 0.25 : 1;
    const v = (e.clientX - e.currentTarget.getBoundingClientRect().left) / bw;
    return Math.max(0, Math.min(beats, round(v / step) * step));
  };
  const name = (c: ArrangeClip) => c.name ?? (c.audio ? fileName(c.audio.file) : take.name);
  return (
    <div className="studio-take" role="group" aria-label={`${track.name}: ${take.name}`}>
      <div className="studio-take-head">
        <input key={take.name} className="studio-take-name" aria-label="Take name" defaultValue={take.name} maxLength={60}
          onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') e.currentTarget.blur(); else if (e.key === 'Escape') { e.currentTarget.value = take.name; e.currentTarget.blur(); } }}
          onBlur={(e) => { if (e.currentTarget.value.trim() && e.currentTarget.value.trim() !== take.name) onRename(e.currentTarget.value); else e.currentTarget.value = take.name; }} />
        <div className="studio-track-buttons" data-on={hearing || undefined}>
          <button type="button" className="studio-ms studio-take-hear" aria-label={`Hear ${take.name}`} title="Hear this take in place of the track's main lane" aria-pressed={hearing} onClick={(e) => { e.stopPropagation(); onHear(); }}>
            <svg viewBox="0 0 12 12" width="10" height="10" aria-hidden="true"><path d="M2 4.5h2l3-2.5v8L4 7.5H2z" fill="currentColor" /><path d="M8.5 4a3 3 0 0 1 0 4" fill="none" stroke="currentColor" strokeWidth="1.2" /></svg>
          </button>
          <button type="button" className="studio-ms" aria-label={`Delete ${take.name}`} title="Delete this take lane (what was comped from it stays)" onClick={(e) => { e.stopPropagation(); onRemove(); }}>×</button>
        </div>
      </div>
      <div className="studio-lane studio-take-lane" style={{ width: beats * bw }} data-hearing={hearing || undefined}
        title="Drag across a take to use that part of it in the track; click a clip to use all of it"
        onPointerDown={(e) => { if (e.button !== 0) return; e.currentTarget.setPointerCapture(e.pointerId); const b = at(e, Math.floor); setSel({ x: e.clientX, a: b, b }); }}
        onPointerMove={(e) => { if (sel) setSel({ ...sel, b: at(e, Math.round) }); }}
        onPointerCancel={() => setSel(null)}
        onPointerUp={(e) => {
          if (!sel) return;
          setSel(null);
          if (Math.abs(e.clientX - sel.x) < 4) {
            const beat = (e.clientX - e.currentTarget.getBoundingClientRect().left) / bw;
            const c = take.clips.find((k) => k.start <= beat && beat < k.start + k.length);
            if (c) onComp(c.start, c.start + c.length);
            return;
          }
          const from = Math.min(sel.a, sel.b), to = Math.max(sel.a, sel.b);
          if (to - from > 1e-6) onComp(from, to);
        }}>
        {take.clips.map((c) => {
          const heard = playedNotes({ ...c, start: 0 });
          return (
            <button key={c.id} type="button" className="studio-clip studio-take-clip" data-audio={c.audio ? true : undefined}
              style={{ left: c.start * bw + 1, width: c.length * bw - 3 }}
              aria-label={`${name(c)}, from beat ${Math.round(c.start * 100) / 100 + 1}: Enter to use it in the track`}
              onClick={(e) => { if (e.detail === 0) onComp(c.start, c.start + c.length); }}>
              {c.audio ? <ClipWave songPath={songPath} file={c.audio.file} offset={c.audio.offset ?? 0} seconds={(c.length * 60) / (c.audio.warp && c.audio.bpm ? c.audio.bpm : tempo)} width={c.length * bw - 8} warped={c.loop ? undefined : { audio: c.audio, from: c.offset ?? 0, beats: c.length, tempo }} /> : <ClipNotes notes={heard} bw={bw} width={c.length * bw} lo={lo} span={span} />}
              <span className="studio-clip-name">{name(c)}</span>
            </button>
          );
        })}
        {used.map((c) => <span key={c.id} className="studio-take-used" aria-hidden="true" style={{ left: c.start * bw + 1, width: c.length * bw - 3 }} />)}
        {sel && Math.abs(sel.b - sel.a) > 1e-6 && <span className="studio-take-sel" aria-hidden="true" style={{ left: Math.min(sel.a, sel.b) * bw, width: Math.abs(sel.b - sel.a) * bw }} />}
      </div>
    </div>
  );
}

/** A clip in Arrange or Session: a button that Space doesn't press, since Space plays the song. */
export const isClip = (t: HTMLElement) => t.closest('.studio-clip, .studio-clip-body') !== null;

/** What a clip in Arrange can be asked to do: moved or stretched by dragging, and the rest from its menu or keys. */
export interface ClipActions { onMove: (id: string, start: number) => void; onResize: (id: string, length: number) => void; onFades: (id: string, to: { fadeIn?: number; fadeOut?: number }) => void; onMenu: (id: string, x: number, y: number) => void; onKey: (id: string, key: 'delete' | 'duplicate' | 'mute' | 'double' | 'halve' | 'take-up' | 'take-down' | 'split' | 'crop') => void }

/**
 * A track's clips: solid blocks in the track's colour with the notes drawn small inside, dashed and unfilled while
 * Mobius proposes them, faded when muted. Drag one to move it and its right edge to stretch it, a bar at a time (a
 * beat with Alt held); it never passes the clips beside it.
 */
export function Clips({ track, proposed, lit = false, bw, onOpen, actions, songPath, tempo, perBar = BEATS_PER_BAR }: { track: Track; proposed: boolean; /** Its changed stretches are lit over it, so it keeps its own look. */ lit?: boolean; bw: number; songPath: string; tempo: number; perBar?: number; onOpen: (fromBeat: number, clip: string) => void; actions: ClipActions }) {
  const pitches = track.clips.flatMap((c) => c.notes.map((n) => n.pitch));
  const lo = Math.min(...pitches, 127), hi = Math.max(...pitches, 0);
  const span = Math.max(1, hi - lo);
  // A frozen track's clips stay where they are until it is unfrozen (Live 12, 38.1.4), as proposed ones do until kept.
  const still = proposed || !!track.frozen;
  // A drag under way: the clip, how, where it began, and where it is now (in beats), shown before it is let go.
  const [drag, setDrag] = useState<{ id: string; size: boolean; x: number; start: number; length: number; now: number } | null>(null);
  const grab = (e: React.PointerEvent, id: string, size: boolean) => {
    if (e.button !== 0 || still) return;
    const c = track.clips.find((x) => x.id === id);
    if (!c) return;
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    setDrag({ id, size, x: e.clientX, start: c.start, length: c.length, now: size ? c.length : c.start });
  };
  const follow = (e: React.PointerEvent) => {
    if (!drag) return;
    const step = e.altKey ? 1 : perBar;
    const from = drag.size ? drag.length : drag.start;
    setDrag({ ...drag, now: Math.max(drag.size ? step : 0, from + Math.round((e.clientX - drag.x) / bw / step) * step) });
  };
  // A fade handle being dragged (Live 12, 22 "Audio Clip Fades"): which clip, which fade, where it began, and its
  // length now in beats. Fades move freely, a sixty-fourth of a beat at a time.
  const [fading, setFading] = useState<{ id: string; out: boolean; x: number; was: number; now: number } | null>(null);
  const grabFade = (e: React.PointerEvent, c: ArrangeClip, out: boolean) => {
    if (e.button !== 0 || still) return;
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    const was = (out ? c.fadeOut : c.fadeIn) ?? 0;
    setFading({ id: c.id, out, x: e.clientX, was, now: was });
  };
  const followFade = (e: React.PointerEvent, c: ArrangeClip) => {
    if (!fading) return;
    e.stopPropagation();
    const moved = ((e.clientX - fading.x) / bw) * (fading.out ? -1 : 1);
    const room = c.length - ((fading.out ? c.fadeIn : c.fadeOut) ?? 0);
    setFading({ ...fading, now: Math.max(0, Math.min(room, Math.round((fading.was + moved) * 64) / 64)) });
  };
  const dropFade = (e: React.PointerEvent) => {
    e.stopPropagation();
    if (fading && fading.now !== fading.was) actions.onFades(fading.id, fading.out ? { fadeOut: fading.now } : { fadeIn: fading.now });
    setFading(null);
  };
  const drop = () => {
    if (!drag) return;
    const was = drag.size ? drag.length : drag.start;
    if (drag.now !== was) { if (drag.size) actions.onResize(drag.id, drag.now); else actions.onMove(drag.id, drag.now); }
    setDrag(null);
  };
  return (
    <>
      {track.clips.map((c) => {
        const start = drag?.id === c.id && !drag.size ? drag.now : c.start;
        const length = drag?.id === c.id && drag.size ? drag.now : c.length;
        const first = Math.floor(c.start / perBar + 1e-9) + 1, last = Math.ceil((c.start + c.length) / perBar - 1e-9);
        // What it plays, round its loop and from its start marker, drawn from its left edge; a notch where each pass begins.
        const heard = playedNotes({ ...c, start: 0, length });
        const pass = firstPass(c);
        const turns: number[] = [];
        if (c.loop) for (let at = pass.to - pass.from; at < length - 1e-9 && turns.length < 256; at += c.loop.end - c.loop.start) turns.push(at);
        const words = first >= last ? `bar ${first}` : `bars ${first} to ${last}`;
        return (
          <button
            key={c.id}
            type="button"
            className="studio-clip"
            data-proposed={(proposed && !lit) || undefined} data-lit={(proposed && lit) || undefined}
            data-muted={c.muted || undefined}
            data-looped={c.loop ? true : undefined}
            data-audio={c.audio ? true : undefined}
            data-frozen={track.frozen ? true : undefined}
            data-dragging={drag?.id === c.id || undefined}
            style={{ left: start * bw + 1, width: length * bw - 3 }}
            aria-label={`${c.name ?? (c.audio ? fileName(c.audio.file) : track.name)}, ${words}${c.take && (track.takes?.length ?? 0) > 1 ? `, from ${track.takes?.find((k) => k.id === c.take)?.name ?? 'a take'}` : ''}${c.audio ? ', audio' : ''}${c.loop ? ', looped' : ''}${c.muted ? ', muted' : ''}${proposed ? ', proposed by Mobius' : ''}`}
            {...(clipTipWanted() ? { title: `Double-click to ${c.audio ? 'open the clip' : 'edit the notes'}. Drag to move, or its right edge to stretch it`, 'data-tip-at': 'pointer' } : {})}
            onPointerDown={(e) => grab(e, c.id, false)}
            onPointerMove={follow}
            onPointerUp={drop}
            onPointerCancel={() => setDrag(null)}
            onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); actions.onMenu(c.id, e.clientX, e.clientY); }}
            onDoubleClick={(e) => { e.stopPropagation(); clipEdited(); onOpen(c.start, c.id); }}
            onKeyDown={(e) => {
              const mod = e.ctrlKey || e.metaKey;
              if (e.key === 'Enter') { e.preventDefault(); clipEdited(); onOpen(c.start, c.id); return; }
              if (still) return;
              if ((e.key === 'Delete' || e.key === 'Backspace') && !mod) { e.preventDefault(); e.stopPropagation(); actions.onKey(c.id, 'delete'); }
              else if (mod && e.key.toLowerCase() === 'd') { e.preventDefault(); e.stopPropagation(); actions.onKey(c.id, 'duplicate'); }
              // Live's Split (Ctrl+E) at the playhead, and Crop Clip (Ctrl+Shift+J).
              else if (mod && !e.shiftKey && e.key.toLowerCase() === 'e') { e.preventDefault(); e.stopPropagation(); actions.onKey(c.id, 'split'); }
              else if (mod && e.shiftKey && e.key.toLowerCase() === 'j') { e.preventDefault(); e.stopPropagation(); actions.onKey(c.id, 'crop'); }
              else if (e.key === '0' && !mod) { e.preventDefault(); e.stopPropagation(); actions.onKey(c.id, 'mute'); }
              // Live's Clip View: Ctrl+Up doubles the loop, Ctrl+Down halves it.
              else if (mod && c.loop && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) { e.preventDefault(); e.stopPropagation(); actions.onKey(c.id, e.key === 'ArrowUp' ? 'double' : 'halve'); }
              // A comped stretch: Alt+Up and Alt+Down play the take above or below it there instead.
              else if (e.altKey && !mod && c.take && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) { e.preventDefault(); e.stopPropagation(); actions.onKey(c.id, e.key === 'ArrowUp' ? 'take-up' : 'take-down'); }
            }}
          >
            {/* An audio clip: its sound as a band (the file's waveform comes with the engine's peaks); a MIDI clip: its notes. */}
            {c.audio ? <ClipWave songPath={songPath} file={c.audio.file} offset={c.audio.offset ?? 0} seconds={(length * 60) / (c.audio.warp && c.audio.bpm ? c.audio.bpm : tempo)} width={length * bw - 8} /> : <ClipNotes notes={heard} bw={bw} width={length * bw} lo={lo} span={span} />}
            {turns.map((at) => <span key={at} className="studio-clip-turn" aria-hidden="true" style={{ left: at * bw }} />)}
            <span className="studio-clip-name">{c.name ?? (c.audio ? fileName(c.audio.file) : track.name)}</span>
            {c.take && (track.takes?.length ?? 0) > 1 && <span className="studio-clip-take">{track.takes?.find((k) => k.id === c.take)?.name}</span>}
            {c.audio && (() => {
              // Its fades: what each takes away shaded above its curve, and a handle at the top to drag it (Live's
              // fade handles). Double-clicking a handle takes its fade away.
              const fadeIn = fading?.id === c.id && !fading.out ? fading.now : c.fadeIn ?? 0;
              const fadeOut = fading?.id === c.id && fading.out ? fading.now : c.fadeOut ?? 0;
              const w = Math.max(1, length * bw - 3);
              const curve = (from: number, to: number) => Array.from({ length: 9 }, (_, i) => `${from + ((to - from) * i) / 8},${100 - 100 * Math.sin((Math.PI / 2) * (i / 8)) ** 2}`).join(' ');
              const handle = (out: boolean, at: number) => !still && (
                <span className="studio-clip-fade" data-out={out || undefined} data-on={at > 0 || undefined} aria-hidden="true"
                  style={out ? { right: Math.min(w - 6, at * bw) } : { left: Math.min(w - 6, at * bw) }}
                  {...(clipTipWanted() ? { title: `Drag to fade ${out ? 'out' : 'in'}; double-click to take the fade away`, 'data-tip-at': 'pointer' } : {})}
                  onPointerDown={(e) => grabFade(e, c, out)} onPointerMove={(e) => followFade(e, c)} onPointerUp={dropFade}
                  onPointerCancel={() => setFading(null)}
                  onDoubleClick={(e) => { e.stopPropagation(); actions.onFades(c.id, out ? { fadeOut: 0 } : { fadeIn: 0 }); }} />
              );
              return (
                <>
                  {(fadeIn > 0 || fadeOut > 0) && (
                    <svg className="studio-clip-fades" aria-hidden="true" viewBox={`0 0 ${w} 100`} preserveAspectRatio="none" style={{ width: w }}>
                      {fadeIn > 0 && <polygon points={`0,0 ${curve(0, fadeIn * bw)}`} />}
                      {fadeOut > 0 && <polygon points={`${w},0 ${curve(w, w - fadeOut * bw)}`} />}
                    </svg>
                  )}
                  {handle(false, fadeIn)}
                  {handle(true, fadeOut)}
                </>
              );
            })()}
            {!still && <span className="studio-clip-edge" aria-hidden="true" onPointerDown={(e) => grab(e, c.id, true)} />}
          </button>
        );
      })}
    </>
  );
}
