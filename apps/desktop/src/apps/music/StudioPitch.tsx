import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react';
import { Button, Menu, Slider, Switch } from '../../ui';
import { INSTRUMENT_NAMES, INSTRUMENTS, keyPitches, noteName, type Instrument, type SongNote, type Tune } from './song-format';
import { blobBox, correctAll, correctShift, curvePath, driftOf, formantOf, heard, layerTune, LAYERS, melodyNotes, nearestIn, stepIn, loadPitch, movedCurve, notesIn, pitchRange, pitchWords, quantizeAll, roomFor, shiftOf, timeOf, withMove, withShift, type LayerKind, type PitchAnalysis, type PitchNote } from './studio-pitch';

/** Whether In key is on, kept on this computer. */
const IN_KEY = 'mobius.music.pitchInKey';
const isBlack = (p: number) => [1, 3, 6, 8, 10].includes(((p % 12) + 12) % 12);
const signed = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v)}`;

/**
 * An audio clip's notes, one voice or instrument at a time, on a pitch grid: each note a blob on its row with the line
 * its pitch drifts along, the note names down the side. A note drags up or down a semitone at a time (Alt: freely, in
 * cents), the arrow keys move a chosen one, a double-click or Enter puts it right on its nearest note (Correct pitch),
 * Delete puts it back where it was sung; Correct pitch at the top does every note. A note drags left or right in time too,
 * a sixteenth at a time (Alt: freely), as Left and Right move a chosen one (Alt: 10 ms); Quantize time puts every note's
 * start on its nearest sixteenth. Moved notes play moved: the engine retunes their stretch of the file and moves it,
 * stretching the sound out to the notes either side to meet it. A chosen note's Drift and Formant (its character, apart
 * from its note) show at the top; with In key on, Correct pitch, the arrows and drags land only on the song's key.
 * Voice layer makes another part from the take on a track of its own: a double, or a harmony in the song's key. Play on
 * puts its notes in a MIDI clip on a new instrument's track, so a hummed line plays on a piano, a bass or a synth.
 */
export function PitchView({ songPath, file, offset, seconds, beat, songKey, width, tune, onTune, onLayer, onMelody }: {
  /** The song's key ("A minor"), for In key. */
  songKey: string;
  songPath: string; file: string; offset: number; seconds: number; width: number;
  /** Seconds of the file a beat of the clip takes, for its grid of sixteenths (the clip's beat 0 at `offset`). */
  beat: number;
  tune: readonly Tune[] | undefined;
  /** Sets the clip's moved notes; `tag` merges a drag's or a run of keys' changes into one undo step. */
  onTune: (next: Tune[] | undefined, tag: string) => void;
  /** Puts a copy of the clip, its notes moved for a layer, on a new track after this one. */
  onLayer?: (kind: LayerKind, tune: Tune[] | undefined) => void;
  /** Puts the notes, as MIDI notes in the clip's beats, on a new track of an instrument after this one. */
  onMelody?: (instrument: Instrument, notes: SongNote[]) => void;
}) {
  const [found, setFound] = useState<PitchAnalysis | null | 'reading'>('reading');
  const [chosen, setChosen] = useState<number | null>(null);
  const [inKey, setInKey] = useState(() => { try { return window.localStorage.getItem(IN_KEY) === '1'; } catch { return false; } });
  const keepInKey = (on: boolean) => { setInKey(on); try { window.localStorage.setItem(IN_KEY, on ? '1' : '0'); } catch { /* not kept */ } };
  const grid = useRef<HTMLDivElement>(null);
  const drag = useRef<{ i: number; x: number; y: number; shift: number; time: number; sideways: boolean } | null>(null);
  useEffect(() => {
    let live = true;
    setFound('reading');
    if (songPath) void loadPitch(songPath, file).then((a) => { if (live) setFound(a); });
    else setFound(null);
    return () => { live = false; };
  }, [songPath, file]);
  if (found === 'reading') return <p className="studio-dev-note studio-pitch-note" role="status">Finding the notes…</p>;
  if (!found) return <p className="studio-dev-note studio-pitch-note" role="status">The notes can be found once Music’s engine reads this file.</p>;
  const notes = notesIn(found, offset, seconds);
  if (!notes.length) return <p className="studio-dev-note studio-pitch-note" role="status">No notes found. The pitch editor reads one voice or instrument at a time.</p>;
  // Each note as it now sounds, and the rows to show them all, where they were sung too.
  // (The notes whole, as the file has them: a moved note is kept by its whole stretch, even where the clip cuts it.)
  const whole = found.notes.filter((n) => n.end > offset && n.start < offset + seconds);
  const was = { tune: tune ? [...tune] : undefined };
  const scale = inKey ? keyPitches(songKey) : undefined;
  // The rows shaded: the black keys, or with In key on, the notes out of the key.
  const shaded = (p: number) => (scale ? !scale.has(((p % 12) + 12) % 12) : isBlack(p));
  const shifts = whole.map((n) => shiftOf(was, n));
  const times = whole.map((n) => timeOf(was, n));
  const bounds = { start: offset, end: offset + seconds };
  const sixteenth = beat / 4;
  const shiftTime = (i: number, time: number, tag: string) => {
    const t = roomFor(tune, whole, i, time, bounds);
    if (t !== (times[i] ?? 0)) onTune(withMove(tune, whole[i]!, { time: t }), tag);
  };
  /** The time that puts a note's start `steps` sixteenths on from the line it is on or just past. */
  const onGrid = (i: number, steps: number) => {
    const at = whole[i]!.start + (times[i] ?? 0) - offset;
    const line = steps > 0 ? Math.floor(at / sixteenth + 1e-6) + steps : Math.ceil(at / sixteenth - 1e-6) + steps;
    return offset + line * sixteenth - whole[i]!.start;
  };
  const range = pitchRange([...notes, ...notes.map((n, i) => ({ ...n, pitch: n.pitch + (shifts[i] ?? 0) }))]);
  const rows = Array.from({ length: range.hi - range.lo + 1 }, (_, i) => range.hi - i);
  const cols = Math.min(2000, Math.max(1, Math.round(width)));
  const move = (i: number, shift: number, tag = `tune:${whole[i]!.start}`) => onTune(withShift(tune, whole[i]!, shift), tag);
  const rowHeight = () => (grid.current?.clientHeight ?? rows.length * 16) / rows.length;
  const key = (i: number) => (e: KeyboardEvent<HTMLButtonElement>) => {
    const s = shifts[i] ?? 0;
    const step = e.altKey ? 0.1 : 1;
    const by = e.key === 'ArrowUp' ? 1 : -1;
    if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && scale && !e.altKey) { e.preventDefault(); move(i, Math.round((stepIn(whole[i]!.pitch + s, by, scale) - whole[i]!.pitch) * 100) / 100); }
    else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); move(i, Math.round((s + by * step) * 100) / 100); }
    else if (e.key === 'Enter') { e.preventDefault(); move(i, correctShift(whole[i]!, s, scale), `tune-fix:${whole[i]!.start}`); }
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      const by = e.key === 'ArrowRight' ? 1 : -1;
      shiftTime(i, e.altKey ? (times[i] ?? 0) + by * 0.01 : onGrid(i, by), `tune-time:${whole[i]!.start}`);
    }
    else if (e.key === 'Delete' || e.key === 'Backspace' || e.key === '0') { e.preventDefault(); onTune(withMove(tune, whole[i]!, { shift: 0, drift: 0, time: 0, formant: 0 }), `tune-reset:${whole[i]!.start}`); }
  };
  const down = (i: number) => (e: PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    drag.current = { i, x: e.clientX, y: e.clientY, shift: shifts[i] ?? 0, time: times[i] ?? 0, sideways: false };
    setChosen(i);
  };
  const moving = (e: PointerEvent<HTMLButtonElement>) => {
    const d = drag.current;
    if (!d) return;
    const rowsMoved = (d.y - e.clientY) / rowHeight();
    const n0 = whole[d.i]!;
    const next = e.altKey ? Math.round((d.shift + rowsMoved) * 100) / 100
      : scale ? Math.round((nearestIn(Math.round(n0.pitch + d.shift + rowsMoved), scale) - n0.pitch) * 100) / 100
      : d.shift + Math.round(rowsMoved);
    const tag = `tune-drag:${whole[d.i]!.start}:${d.y}`;
    if (next !== (shifts[d.i] ?? 0)) move(d.i, next, tag);
    // Sideways only once it has gone a few pixels, so a drag up or down doesn't move the note in time too.
    const dx = e.clientX - d.x;
    if (!d.sideways && Math.abs(dx) < 6) return;
    d.sideways = true;
    const span = grid.current?.clientWidth || width;
    const time = d.time + (dx / span) * seconds;
    if (e.altKey) shiftTime(d.i, time, tag);
    else {
      const start = whole[d.i]!.start + time - offset;
      shiftTime(d.i, offset + Math.round(start / sixteenth) * sixteenth - whole[d.i]!.start, tag);
    }
  };
  const moved = whole.filter((n, i) => shifts[i] || times[i] || driftOf(was, n) || formantOf(was, n)).length;
  return (
    <div className="studio-pitch" style={{ '--rows': rows.length } as CSSProperties}>
      <ol className="studio-pitch-keys" aria-hidden="true">
        {rows.map((p) => <li key={p} data-black={shaded(p) || undefined}>{p % 12 === 0 || notes.some((n, i) => Math.round(n.pitch + (shifts[i] ?? 0)) === p) ? noteName(p) : ''}</li>)}
      </ol>
      <div className="studio-pitch-tools" role="toolbar" aria-label="Pitch editor">
        {chosen !== null && whole[chosen] ? (() => {
          // The chosen note's drift and vibrato (as a pitch-modulation control): 100% as sung, 0% held steady.
          const n = whole[chosen]!;
          const name = noteName(Math.round(n.pitch + (shifts[chosen] ?? 0)));
          return <>
            <span className="studio-pitch-ctl" aria-hidden="true">Drift</span>
            <Slider className="studio-pitch-drift" hideLabel label={`Drift of ${name}`} value={Math.round((1 - driftOf(was, n)) * 100)} min={0} max={100} step={5} reset={100}
              format={(v) => (v === 100 ? 'As sung' : v === 0 ? 'Steady' : `${v}%`)} onChange={(v) => onTune(withMove(tune, n, { drift: 1 - v / 100 }), `tune-drift:${n.start}`)} />
            <span className="studio-pitch-ctl" aria-hidden="true">Formant</span>
            <Slider className="studio-pitch-drift" hideLabel label={`Formant of ${name}`} value={formantOf(was, n)} min={-12} max={12} step={0.5} reset={0} origin={0}
              format={(v) => (v === 0 ? 'As sung' : `${signed(v)} st`)} onChange={(v) => onTune(withMove(tune, n, { formant: v }), `tune-formant:${n.start}`)} />
          </>;
        })() : <span className="studio-dev-note">{moved ? `${moved} of ${notes.length} notes moved` : 'Drag a note up, down or along, or choose it and use the arrow keys'}</span>}
        <Switch label={`In ${songKey}`} checked={inKey} onChange={keepInKey} />
        <Button kind="quiet" onClick={() => onTune(correctAll(tune ? [...tune] : undefined, whole, scale), 'tune-fix-all')}>Correct pitch</Button>
        <Button kind="quiet" title="Moves every note's start to its nearest sixteenth of the clip" onClick={() => onTune(quantizeAll(tune, whole, { zero: offset, step: sixteenth }, bounds), 'tune-quantize')}>Quantize time</Button>
        {onLayer && (
          <Menu label="Voice layer" entries={LAYERS.map((l) => ({ label: l.name, detail: l.kind === 'double' || l.kind.startsWith('octave') ? l.detail : `${l.detail}, in ${songKey}`, run: () => onLayer(l.kind, layerTune(tune, whole, l.kind, keyPitches(songKey), bounds)) }))}
            trigger={<Button kind="quiet" title="Makes another part from this take, on a track of its own">Voice layer</Button>} />
        )}
        {onMelody && (
          <Menu label="Play on" entries={INSTRUMENTS.filter((i) => i !== 'drums').map((i) => ({ label: INSTRUMENT_NAMES[i], run: () => onMelody(i, melodyNotes(whole, tune, offset, beat, seconds / beat)) }))}
            trigger={<Button kind="quiet" title="Plays these notes on an instrument: a MIDI clip on a new track">Play on</Button>} />
        )}
      </div>
      <div className="studio-pitch-grid" ref={grid}>
        {rows.map((p) => <span key={p} className="studio-pitch-row" data-black={shaded(p) || undefined} data-off={(scale && shaded(p)) || undefined} aria-hidden="true" />)}
        <ul className="studio-pitch-notes" aria-label={`Notes found, ${notes.length}`}>
          {notes.map((n, i) => {
            const s = shifts[i] ?? 0;
            const t = times[i] ?? 0;
            // Where it plays now (cut to the clip, as `notes` is), and where it was sung.
            const at0 = heard(tune, whole[i]!);
            const now: PitchNote = { ...n, pitch: n.pitch + s, start: Math.max(at0.start, offset), end: Math.min(at0.end, offset + seconds) };
            const b = blobBox(now, offset, seconds, range);
            const sung = blobBox(n, offset, seconds, range);
            const ms = Math.round(Math.abs(t) * 1000);
            const words = `${pitchWords(now)}${s ? `, moved ${signed(s)} semitones` : ''}${t ? `, ${ms} ms ${t > 0 ? 'later' : 'earlier'}` : ''}`;
            const at = (x: typeof b): CSSProperties => ({ left: `${x.left * 100}%`, width: `${x.width * 100}%`, top: `${x.top * 100}%`, height: `${x.height * 100}%` });
            return (
              <li key={i} aria-label={words}>
                {(s !== 0 || t !== 0) && <span className="studio-pitch-was" style={at(sung)} aria-hidden="true" />}
                <button type="button" className="studio-pitch-blob" style={at(b)} aria-label={words} aria-pressed={chosen === i} data-moved={s || t || driftOf(was, whole[i]!) || formantOf(was, whole[i]!) ? true : undefined}
                  title={`${words}. Drag up, down or along (Alt: freely), arrows move it, Enter or double-click corrects it, Delete puts it back`}
                  onFocus={() => setChosen(i)} onKeyDown={key(i)} onPointerDown={down(i)} onPointerMove={moving}
                  onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }}
                  onDoubleClick={() => move(i, correctShift(n, s, scale), `tune-fix:${n.start}`)} />
              </li>
            );
          })}
        </ul>
        <svg className="studio-pitch-line" viewBox={`0 0 ${cols} ${rows.length}`} preserveAspectRatio="none" aria-hidden="true">
          <path d={curvePath(movedCurve(found, tune ? [...tune] : undefined), offset, seconds, range, cols)} vectorEffect="non-scaling-stroke" />
        </svg>
      </div>
    </div>
  );
}
