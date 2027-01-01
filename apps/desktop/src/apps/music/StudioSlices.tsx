import { useEffect, useState } from 'react';
import { Knob, NumberField, ParamGrid, Segmented, Select, Switch } from '../../ui';
import { MAX_SLICES, SLICE_DIVISIONS, noteName, type SamplerSound, type SliceBy, type SlicePlayback, type SongNote } from './song-format';
import { loadPeaks, wavePath, type Peaks } from './studio-wave';
import { peaksSeconds, sliceNote, slicesFor, slicesInOrder } from './studio-slices';

const SLICE_BY = [{ value: 'transient', label: 'Hits' }, { value: 'beat', label: 'Beat' }, { value: 'region', label: 'Parts' }] as const;
const PLAYBACKS = [{ value: 'mono', label: 'Mono' }, { value: 'poly', label: 'Poly' }, { value: 'thru', label: 'Thru' }] as const;
const DIVISION_NAMES: Record<number, string> = { 0.125: '1/32', 0.25: '1/16', 0.5: '1/8', 1: '1/4', 2: '1/2', 4: '1 bar', 8: '2 bars', 16: '4 bars' };
const DIVISIONS = SLICE_DIVISIONS.map((d) => ({ value: String(d), label: DIVISION_NAMES[d] ?? String(d) }));
const STRIP_COLUMNS = 600;

/**
 * A slicing sampler's controls (Live 12, 36.8.3 Slicing Mode): Slice By with its Sensitivity, Division or number of
 * Parts, the slices drawn over the sample with the note each plays from, Playback (Mono, Poly, Thru), Gate and fades,
 * and Notes in order, a clip that plays the slices back as the sample went.
 */
export function SliceControls({ sampler: s, songPath, tempo, put, onNotesInOrder }: {
  sampler: SamplerSound;
  songPath: string;
  tempo: number;
  put: (patch: Partial<SamplerSound>, tag: string) => void;
  onNotesInOrder?: (notes: SongNote[]) => void;
}) {
  const [peaks, setPeaks] = useState<Peaks | null>(null);
  useEffect(() => {
    let live = true;
    setPeaks(null);
    if (songPath) void loadPeaks(songPath, s.file).then((p) => { if (live) setPeaks(p); });
    return () => { live = false; };
  }, [songPath, s.file]);
  const seconds = peaks ? peaksSeconds(peaks) : 0;
  const by: SliceBy = s.sliceBy ?? 'transient';
  // A change to how it slices places the slices again, in the same step, so the engine plays what is shown.
  const reslice = (patch: Partial<SamplerSound>, tag: string) => {
    const next = { ...s, ...patch };
    put({ ...patch, slices: slicesFor(next, peaks, seconds, tempo) }, tag);
  };
  // Slices for a sampler just switched to Slicing, once its sample is read.
  useEffect(() => {
    if (peaks && !s.slices?.length) put({ slices: slicesFor(s, peaks, peaksSeconds(peaks), tempo) }, 'slices');
  }, [peaks]); // eslint-disable-line react-hooks/exhaustive-deps
  const slices = s.slices ?? [];
  const from = s.start ?? 0;
  const to = Math.max(from + 0.001, Math.min(s.end ?? (seconds || from + 1), seconds || Infinity));
  const d = peaks ? wavePath(peaks, from, to, STRIP_COLUMNS) : '';
  const x = (t: number) => ((t - from) / (to - from)) * 100;
  return (
    <div className="studio-slices" role="group" aria-label="Slices">
      <div className="studio-slices-row">
        <Segmented label="Slice by" value={by === 'manual' ? 'transient' : by} choices={SLICE_BY} onChange={(v) => reslice({ sliceBy: v === 'transient' ? undefined : v }, 'sliceBy')} />
        {by === 'beat' && <Select label="Division" value={String(s.division ?? 1)} choices={DIVISIONS} onChange={(v) => reslice({ division: Number(v) === 1 ? undefined : Number(v) }, 'division')} />}
        {by === 'region' && <NumberField label="Parts" value={s.regions ?? 8} min={1} max={MAX_SLICES} step={1} decimals={0} width={3} onChange={(v) => reslice({ regions: Math.round(v) === 8 ? undefined : Math.round(v) }, 'regions')} />}
      </div>
      <div className="studio-slices-strip" data-testid="slice-strip" aria-label={`${slices.length} ${slices.length === 1 ? 'slice' : 'slices'}${slices.length ? `, ${noteName(sliceNote(0))} to ${noteName(sliceNote(slices.length - 1))}` : ''}`} role="img">
        {d && <svg viewBox={`0 -1 ${STRIP_COLUMNS} 2`} preserveAspectRatio="none" aria-hidden="true"><path d={d} /></svg>}
        {slices.map((t, k) => (
          <span key={`${k}:${t}`} className="studio-slice-mark" style={{ left: `${Math.max(0, Math.min(100, x(t)))}%` }} title={`${noteName(sliceNote(k))}: from ${t.toFixed(3)} s`}>
            {k < 32 && <span className="studio-slice-note">{noteName(sliceNote(k))}</span>}
          </span>
        ))}
      </div>
      <p className="studio-slices-note" role="status">{slices.length} {slices.length === 1 ? 'slice' : 'slices'}, played from {noteName(sliceNote(0))}{slices.length > 1 ? ` to ${noteName(sliceNote(slices.length - 1))}` : ''}.</p>
      <ParamGrid label="Slice settings" columns={by === 'transient' ? 3 : 2}>
        {by === 'transient' && <Knob label="Sensitivity" value={s.sensitivity ?? 0.5} min={0} max={1} step={0.01} reset={0.5} format={(v) => `${Math.round(v * 100)}%`} onChange={(v) => reslice({ sensitivity: v === 0.5 ? undefined : v }, 'sensitivity')} />}
        <Knob label="Fade in" value={s.fadeIn ?? 0} min={0} max={2} step={0.001} reset={0} format={(v) => `${Math.round(v * 1000)} ms`} onChange={(v) => put({ fadeIn: v > 0 ? v : undefined }, 'fadeIn')} />
        <Knob label="Fade out" value={s.fadeOut ?? 0} min={0} max={2} step={0.001} reset={0} format={(v) => `${Math.round(v * 1000)} ms`} onChange={(v) => put({ fadeOut: v > 0 ? v : undefined }, 'fadeOut')} />
      </ParamGrid>
      <div className="studio-slices-row">
        <Segmented label="Slice playback" value={s.playback ?? 'mono'} choices={PLAYBACKS} onChange={(v: SlicePlayback) => put({ playback: v === 'mono' ? undefined : v }, 'playback')} />
        <Switch label="Gate" checked={s.gate === true} onChange={(on) => put({ gate: on || undefined }, 'gate')} />
      </div>
      {onNotesInOrder && slices.length > 0 && (
        <button type="button" className="studio-sample-btn" title="Add a clip that plays the slices back in order, as the sample went, at the song's tempo"
          onClick={() => onNotesInOrder(slicesInOrder(slices, to, tempo))}>Notes in order</button>
      )}
    </div>
  );
}
