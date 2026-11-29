import { useEffect, useState, type CSSProperties } from 'react';
import { noteName } from './song-format';
import { blobBox, curvePath, loadPitch, notesIn, pitchRange, pitchWords, type PitchAnalysis } from './studio-pitch';

/**
 * An audio clip's notes, one voice or instrument at a time, on a pitch grid: each note a blob on its row, the line its
 * pitch drifts along over them, and the note names down the side. The first step of Music's pitch editor; moving and
 * correcting notes comes next.
 */
export function PitchView({ songPath, file, offset, seconds, width }: { songPath: string; file: string; offset: number; seconds: number; width: number }) {
  const [found, setFound] = useState<PitchAnalysis | null | 'reading'>('reading');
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
  const range = pitchRange(notes);
  const rows = Array.from({ length: range.hi - range.lo + 1 }, (_, i) => range.hi - i);
  const cols = Math.min(2000, Math.max(1, Math.round(width)));
  return (
    <div className="studio-pitch" style={{ '--rows': rows.length } as CSSProperties}>
      <ol className="studio-pitch-keys" aria-hidden="true">
        {rows.map((p) => <li key={p} data-black={[1, 3, 6, 8, 10].includes(((p % 12) + 12) % 12) || undefined}>{p % 12 === 0 || notes.some((n) => Math.round(n.pitch) === p) ? noteName(p) : ''}</li>)}
      </ol>
      <div className="studio-pitch-grid">
        {rows.map((p) => <span key={p} className="studio-pitch-row" data-black={[1, 3, 6, 8, 10].includes(((p % 12) + 12) % 12) || undefined} aria-hidden="true" />)}
        <ul className="studio-pitch-notes" aria-label={`Notes found, ${notes.length}`}>
          {notes.map((n, i) => {
            const b = blobBox(n, offset, seconds, range);
            return <li key={i} className="studio-pitch-blob" aria-label={pitchWords(n)} title={pitchWords(n)}
              style={{ left: `${b.left * 100}%`, width: `${b.width * 100}%`, top: `${b.top * 100}%`, height: `${b.height * 100}%` }} />;
          })}
        </ul>
        <svg className="studio-pitch-line" viewBox={`0 0 ${cols} ${rows.length}`} preserveAspectRatio="none" aria-hidden="true">
          <path d={curvePath(found, offset, seconds, range, cols)} vectorEffect="non-scaling-stroke" />
        </svg>
      </div>
    </div>
  );
}
