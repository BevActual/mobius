// An audio clip in the Detail panel's Clip tab (Ableton Live 12 manual, 8.4 "Audio Clip Properties"): its Warp switch
// and warp mode (8.4.1, 9.3), its Gain and Pitch (8.4.7 "Clip Gain and Pitch"), its waveform, and its clip envelopes
// (27), Transposition among them (27.2.2).
import { useEffect, useRef, useState } from 'react';
import { AutomationLane, Knob, NumberField, Segmented, Select, Switch, warpBeatLabel } from '../../ui';
import { PitchView } from './StudioPitch';
import type { LayerKind } from './studio-pitch';
import { envelopeChoices, fromLane, laneEmpty, setEnvelope, toLane } from './studio-auto';
import { panText } from './studio-view';
import { ClipWave, loadPeaks } from './studio-wave';
import { addMarker, markersOf, moveMarker, removeMarker, type Marker } from './studio-warp';
import { ownLength, type ArrangeClip, type ClipAudio, type Instrument, type ReturnTrack, type SongNote, type Track, type Tune } from './song-format';

/** The warp modes, in the manual's order (9.3.1 to 9.3.5); a clip with none plays as Re-Pitch. */
export const WARP_MODES = [
  { value: 'beats', label: 'Beats' }, { value: 'tones', label: 'Tones' }, { value: 'texture', label: 'Texture' },
  { value: 'repitch', label: 'Re-Pitch' }, { value: 'complex', label: 'Complex' }, { value: 'complexpro', label: 'Complex Pro' },
] as const;
export const MAX_TRANSPOSE = 48;

/** Whether a clip's Pitch is heard: only warped, in a mode that keeps pitch (Re-Pitch deactivates it, 9.3.4). */
export const keepsPitch = (a: ClipAudio): boolean => !!a.warp && !!a.mode && a.mode !== 'repitch';
/** A transpose (semitones, hundredths as cents) as Live's Pitch shows it: whole semitones, and cents from -50 to 50. */
export function pitchParts(transpose = 0): { semitones: number; cents: number } {
  const semitones = Math.round(transpose);
  return { semitones, cents: Math.round((transpose - semitones) * 100) };
}
/** Semitones and cents back as a transpose, kept to -48..48 and to whole cents. */
export function withPitch(semitones: number, cents: number): number {
  return Math.max(-MAX_TRANSPOSE, Math.min(MAX_TRANSPOSE, Math.round((semitones + cents / 100) * 100) / 100));
}
/** The clip's sound with one change, leaving its defaults out as the song format does. */
export function changeAudio(a: ClipAudio, change: Partial<ClipAudio>): ClipAudio {
  const next: ClipAudio = { ...a, ...change };
  if (!next.gainDb) delete next.gainDb;
  if (!next.transpose) delete next.transpose;
  if (!next.warp) delete next.warp;
  return next;
}

const db = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(1)} dB`;
const st = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v)} st`;

/** How wide an element is, kept as it resizes. */
function useWidth(): [(el: HTMLElement | null) => void, number] {
  const [el, setEl] = useState<HTMLElement | null>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    if (!el) return undefined;
    setWidth(el.clientWidth);
    if (typeof ResizeObserver === 'undefined') return undefined;
    const seen = new ResizeObserver(() => setWidth(el.clientWidth));
    seen.observe(el);
    return () => seen.disconnect();
  }, [el]);
  return [setEl, width];
}

/**
 * A warped clip's warp markers (Live 12 manual, 9.2), in a strip over its waveform on the clip's beats: double-click
 * to add one where the sound is now, drag one (or its arrows: a sixteenth, Shift a beat) to move that moment of the
 * sound to another beat, stretching it on either side, and Delete to take it out.
 */
function WarpStrip({ songPath, audio, beats, width, tempo, onMarkers }: {
  songPath: string; audio: ClipAudio; beats: number; width: number; tempo: number;
  onMarkers: (markers: Marker[], tag: string) => void;
}) {
  // The file's rate, from the engine's reading of it: markers pin its frames.
  const [rate, setRate] = useState<number | null>(null);
  useEffect(() => {
    let live = true;
    if (songPath) void loadPeaks(songPath, audio.file).then((p) => { if (live) setRate(p?.rate ?? null); });
    return () => { live = false; };
  }, [songPath, audio.file]);
  const drag = useRef<{ index: number; x: number; beat: number } | null>(null);
  const markers = markersOf(audio);
  const px = width / Math.max(beats, 1e-6);
  const fine = (beat: number) => Math.round(beat * 64) / 64;
  // A drag follows the pointer on the window, so it keeps on past the strip's ends.
  const follow = useRef<(e: globalThis.PointerEvent) => void>(() => {});
  follow.current = (e) => { const d = drag.current; if (d) onMarkers(moveMarker(markers, d.index, fine(d.beat + (e.clientX - d.x) / px)), 'warp-move'); };
  useEffect(() => {
    const move = (e: globalThis.PointerEvent) => follow.current(e);
    const up = () => { drag.current = null; };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    return () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up); };
  }, []);
  if (rate === null) return <div className="studio-warp-strip" aria-hidden="true" />;
  return (
    <div className="studio-warp-strip" role="group" aria-label="Warp markers" title="Double-click to add a warp marker; drag one to move that moment of the sound to another beat"
      onDoubleClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); onMarkers(addMarker(audio, fine((e.clientX - r.left) / px), rate, tempo), 'warp-add'); }}
>
      {markers.map((m, i) => (
        <button key={`${i}:${m.sample}`} type="button" className="studio-warp-marker" style={{ left: m.beat * px }} aria-label={`Warp marker at ${warpBeatLabel(m.beat)}`}
          title="Drag to move this moment of the sound; Delete takes it out"
          onDoubleClick={(e) => e.stopPropagation()}
          onPointerDown={(e) => { if (e.button === 0) drag.current = { index: i, x: e.clientX, beat: m.beat }; }}
          // (No text selection, which the browser would drag instead and cancel this drag; focus is given by hand.)
          onMouseDown={(e) => { e.preventDefault(); e.currentTarget.focus(); }}
          onKeyDown={(e) => {
            const step = e.shiftKey ? 1 : 0.25;
            if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); onMarkers(moveMarker(markers, i, m.beat + (e.key === 'ArrowLeft' ? -step : step)), 'warp-move'); }
            else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); e.stopPropagation(); onMarkers(removeMarker(markers, i), 'warp-remove'); }
          }} />
      ))}
    </div>
  );
}

export function AudioClipDetail({ clip, track, returns, tempo, songKey = 'C major', songPath, onClip, onLayer, onMelody }: {
  clip: ArrangeClip & { audio: ClipAudio }; track: Track; returns: readonly ReturnTrack[]; tempo: number; songPath: string;
  /** The song's key, for the pitch editor's In key. */
  songKey?: string;
  /** Changes the clip; `tag` merges a run of changes to one setting into one undo step. */
  onClip: (fn: (c: ArrangeClip) => void, tag: string) => void;
  /** Puts a copy of the clip with these moved notes on a new track after this one (a voice layer). */
  onLayer?: (kind: LayerKind, tune: Tune[] | undefined) => void;
  /** Puts the clip's notes, as MIDI notes, on a new track of an instrument after this one. */
  onMelody?: (instrument: Instrument, notes: SongNote[]) => void;
}) {
  const a = clip.audio;
  const put = (change: Partial<ClipAudio>, what: string) => onClip((c) => { if (c.audio) c.audio = changeAudio(c.audio, change); }, `audio-${what}:${clip.id}`);
  const pitch = pitchParts(a.transpose);
  const heard = keepsPitch(a);
  const why = heard ? undefined : a.warp ? 'Re-Pitch changes pitch with speed: pick another warp mode to set the Pitch' : 'Warp the clip, in a mode that keeps pitch, to set its Pitch';
  const beats = ownLength(clip);
  const seconds = (beats * 60) / (a.warp && a.bpm ? a.bpm : tempo);
  // Its envelopes (27): the one chosen shows below the waveform, across the clip's own beats.
  const choices = envelopeChoices(returns, track, true);
  const [laneName, setLaneName] = useState('volume');
  const lane = choices.find((c) => c.name === laneName) ?? choices[0]!;
  const was = clip.envelopes?.[lane.name] ?? [];
  // Its sound as a waveform, or as the notes in it (the pitch editor).
  const [shown, setShown] = useState<'wave' | 'pitch'>('wave');
  const [measure, measured] = useWidth();
  const width = measured || 1200;
  return (
    <div className="studio-audio-clip" role="group" aria-label={`Audio clip ${clip.name ?? track.name}`}>
      <div className="studio-audio-props" role="group" aria-label="Sample">
        <Switch label="Warp" checked={!!a.warp} onChange={(on) => put({ warp: on }, 'warp')} />
        <Select label="Warp mode" value={a.mode ?? 'repitch'} choices={WARP_MODES} disabled={!a.warp} onChange={(mode) => put({ mode }, 'mode')} />
        <Knob label="Gain" value={a.gainDb ?? 0} min={-70} max={24} step={0.1} origin={0} reset={0} format={db} onChange={(v) => put({ gainDb: v }, 'gain')} />
        <span className="studio-audio-pitch" role="group" aria-label="Pitch" title={why}>
          <Knob label="Pitch" value={pitch.semitones} min={-MAX_TRANSPOSE} max={MAX_TRANSPOSE} step={1} origin={0} reset={0} format={st} disabled={!heard}
            onChange={(v) => put({ transpose: withPitch(v, pitch.cents) }, 'pitch')} />
          <NumberField label="Cents" value={pitch.cents} min={-50} max={50} step={1} reset={0} signed unit="ct" width={3} disabled={!heard}
            onChange={(v) => put({ transpose: withPitch(pitch.semitones, v) }, 'pitch')} />
        </span>
        {why && <p className="studio-dev-note studio-audio-why">{why}.</p>}
        <Segmented label="Show" className="studio-audio-show" value={shown} onChange={setShown} choices={[{ value: 'wave', label: 'Wave' }, { value: 'pitch', label: 'Notes' }]} />
      </div>
      <div className="studio-audio-wave" ref={measure} data-shown={shown}>
        {shown === 'pitch'
          ? <PitchView songPath={songPath} file={a.file} offset={a.offset ?? 0} seconds={seconds} beat={seconds / beats} songKey={songKey} width={width} tune={a.tune}
              onTune={(tune, tag) => onClip((c) => { if (!c.audio) return; const next = { ...c.audio }; if (tune) next.tune = tune; else delete next.tune; c.audio = next; }, `${tag}:${clip.id}`)} onLayer={onLayer} onMelody={onMelody} />
          : <>
              {a.warp && <WarpStrip songPath={songPath} audio={a} beats={beats} width={width} tempo={tempo}
                onMarkers={(markers, tag) => onClip((c) => { if (!c.audio) return; const next = { ...c.audio }; if (markers.length) next.markers = markers; else delete next.markers; c.audio = next; }, `${tag}:${clip.id}`)} />}
              <ClipWave songPath={songPath} file={a.file} offset={a.offset ?? 0} seconds={seconds} width={width} warped={{ audio: a, beats, tempo }} />
            </>}
      </div>
      <div className="studio-audio-env" role="group" aria-label={`Envelopes of ${clip.name ?? track.name}`}>
        <Select inline label="Envelope" value={lane.name} choices={choices.map((c) => ({ value: c.name, label: `${c.label}${clip.envelopes?.[c.name]?.length ? ' •' : ''}` }))} onChange={setLaneName} />
        <AutomationLane className="studio-audio-lane" label={`${lane.label} envelope`} head={false} color={track.color} points={toLane(was, lane)} beats={beats} pxPerBeat={width / beats} empty={laneEmpty(lane)}
          format={lane.name === 'pan' ? (v) => panText(v * 2 - 1) : lane.name === 'transpose' ? (v) => st(Math.round((lane.lo + v * (lane.hi - lane.lo)) * 100) / 100) : undefined}
          onChange={(next) => onClip((c) => setEnvelope(c, lane.name, fromLane(next, was, lane)), `env:${clip.id}:${lane.name}`)} />
      </div>
    </div>
  );
}
