import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react';
import { Button, Slider } from './ui';
import { noteName, type Tune } from './song-format';
import { blobBox, correctAll, correctShift, curvePath, driftOf, loadPitch, movedCurve, notesIn, pitchRange, pitchWords, shiftOf, withMove, withShift, type PitchAnalysis, type PitchNote } from './studio-pitch';

const isBlack = (p: number) => [1, 3, 6, 8, 10].includes(((p % 12) + 12) % 12);
const signed = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v)}`;

/**
 * An audio clip's notes, one voice or instrument at a time, on a pitch grid: each note a blob on its row with the line
 * its pitch drifts along, the note names down the side. A note drags up or down a semitone at a time (Alt: freely, in
 * cents), the arrow keys move a chosen one, a double-click or Enter puts it right on its nearest note (Correct Pitch),
 * Delete puts it back where it was sung; Correct Pitch at the top does every note. Moved notes play moved: the engine
 * retunes their stretch of the file, keeping its timing.
 */
export function PitchView({ songPath, file, offset, seconds, width, tune, onTune }: {
  songPath: string; file: string; offset: number; seconds: number; width: number;
  tune: readonly Tune[] | undefined;
  /** Sets the clip's moved notes; `tag` merges a drag's or a run of keys' changes into one undo step. */
  onTune: (next: Tune[] | undefined, tag: string) => void;
}) {
  const [found, setFound] = useState<PitchAnalysis | null | 'reading'>('reading');
  const [chosen, setChosen] = useState<number | null>(null);
  const grid = useRef<HTMLDivElement>(null);
  const drag = useRef<{ i: number; y: number; shift: number } | null>(null);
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
  const shifts = whole.map((n) => shiftOf({ tune: tune ? [...tune] : undefined }, n));
  const range = pitchRange([...notes, ...notes.map((n, i) => ({ ...n, pitch: n.pitch + (shifts[i] ?? 0) }))]);
  const rows = Array.from({ length: range.hi - range.lo + 1 }, (_, i) => range.hi - i);
  const cols = Math.min(2000, Math.max(1, Math.round(width)));
  const move = (i: number, shift: number, tag = `tune:${whole[i]!.start}`) => onTune(withShift(tune, whole[i]!, shift), tag);
  const rowHeight = () => (grid.current?.clientHeight ?? rows.length * 16) / rows.length;
  const key = (i: number) => (e: KeyboardEvent<HTMLButtonElement>) => {
    const s = shifts[i] ?? 0;
    const step = e.altKey ? 0.1 : 1;
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); move(i, Math.round((s + (e.key === 'ArrowUp' ? step : -step)) * 100) / 100); }
    else if (e.key === 'Enter') { e.preventDefault(); move(i, correctShift(whole[i]!, s), `tune-fix:${whole[i]!.start}`); }
    else if (e.key === 'Delete' || e.key === 'Backspace' || e.key === '0') { e.preventDefault(); onTune(withMove(tune, whole[i]!, { shift: 0, drift: 0 }), `tune-reset:${whole[i]!.start}`); }
  };
  const down = (i: number) => (e: PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    drag.current = { i, y: e.clientY, shift: shifts[i] ?? 0 };
    setChosen(i);
  };
  const moving = (e: PointerEvent<HTMLButtonElement>) => {
    const d = drag.current;
    if (!d) return;
    const rowsMoved = (d.y - e.clientY) / rowHeight();
    const next = e.altKey ? Math.round((d.shift + rowsMoved) * 100) / 100 : d.shift + Math.round(rowsMoved);
    if (next !== (shifts[d.i] ?? 0)) move(d.i, next, `tune-drag:${whole[d.i]!.start}:${d.y}`);
  };
  const moved = whole.filter((n, i) => shifts[i] || driftOf({ tune: tune ? [...tune] : undefined }, n)).length;
  return (
    <div className="studio-pitch" style={{ '--rows': rows.length } as CSSProperties}>
      <ol className="studio-pitch-keys" aria-hidden="true">
        {rows.map((p) => <li key={p} data-black={isBlack(p) || undefined}>{p % 12 === 0 || notes.some((n, i) => Math.round(n.pitch + (shifts[i] ?? 0)) === p) ? noteName(p) : ''}</li>)}
      </ol>
      <div className="studio-pitch-tools" role="toolbar" aria-label="Pitch editor">
        {chosen !== null && whole[chosen] ? (() => {
          // The chosen note's drift and vibrato (as a pitch-modulation control): 100% as sung, 0% held steady.
          const n = whole[chosen]!;
          const name = noteName(Math.round(n.pitch + (shifts[chosen] ?? 0)));
          return <Slider className="studio-pitch-drift" label={`Drift of ${name}`} value={Math.round((1 - driftOf({ tune: tune ? [...tune] : undefined }, n)) * 100)} min={0} max={100} step={5} reset={100}
            format={(v) => (v === 100 ? 'As sung' : v === 0 ? 'Steady' : `${v}%`)} onChange={(v) => onTune(withMove(tune, n, { drift: 1 - v / 100 }), `tune-drift:${n.start}`)} />;
        })() : <span className="studio-dev-note">{moved ? `${moved} of ${notes.length} notes moved` : 'Drag a note up or down, or choose it and use the arrow keys'}</span>}
        <Button kind="quiet" onClick={() => onTune(correctAll(tune ? [...tune] : undefined, whole), 'tune-fix-all')}>Correct Pitch</Button>
      </div>
      <div className="studio-pitch-grid" ref={grid}>
        {rows.map((p) => <span key={p} className="studio-pitch-row" data-black={isBlack(p) || undefined} aria-hidden="true" />)}
        <ul className="studio-pitch-notes" aria-label={`Notes found, ${notes.length}`}>
          {notes.map((n, i) => {
            const s = shifts[i] ?? 0;
            const now: PitchNote = { ...n, pitch: n.pitch + s };
            const b = blobBox(now, offset, seconds, range);
            const was = blobBox(n, offset, seconds, range);
            const words = `${pitchWords(now)}${s ? `, moved ${signed(s)} semitones` : ''}`;
            const at = (x: typeof b): CSSProperties => ({ left: `${x.left * 100}%`, width: `${x.width * 100}%`, top: `${x.top * 100}%`, height: `${x.height * 100}%` });
            return (
              <li key={i} aria-label={words}>
                {s !== 0 && <span className="studio-pitch-was" style={at(was)} aria-hidden="true" />}
                <button type="button" className="studio-pitch-blob" style={at(b)} aria-label={words} aria-pressed={chosen === i} data-moved={s || driftOf({ tune: tune ? [...tune] : undefined }, whole[i]!) ? true : undefined}
                  title={`${words}. Drag up or down (Alt: in cents), arrows move it, Enter or double-click corrects it, Delete puts it back`}
                  onFocus={() => setChosen(i)} onKeyDown={key(i)} onPointerDown={down(i)} onPointerMove={moving}
                  onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }}
                  onDoubleClick={() => move(i, correctShift(n, s), `tune-fix:${n.start}`)} />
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
