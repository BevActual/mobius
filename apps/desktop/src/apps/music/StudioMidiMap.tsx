import { useState } from 'react';
import { Button, IconButton, NumberField, Select } from '../../ui';
import type { Song, Track } from './song-format';
import { autoChoices } from './studio-auto';
import { controlName, mappedChoice, removeMapping } from './studio-midimap';

/**
 * The MIDI Map panel (Live 12's MIDI Map Mode and its Mappings browser): pick one of the chosen track's settings,
 * press Learn and move a knob, fader or button on the MIDI keyboard, and that control moves the setting from then on.
 * Each mapping's Min and Max set where the control's ends put it (swapped, it turns the other way). Mappings are kept
 * in the song. Controls come from the MIDI keyboard Music listens to (the first one the computer has).
 */
export function StudioMidiMap({ song, setSong, track, learning, onLearn, last }: {
  song: Song;
  setSong: (fn: (s: Song) => void, tag?: string) => void;
  /** The chosen track, whose settings can be mapped. */
  track: Track | null;
  /** The setting waiting for a control, if any. */
  learning: { track: string; name: string } | null;
  onLearn: (target: { track: string; name: string } | null) => void;
  /** The last control moved, to show that the keyboard is heard. */
  last: { channel: number; number: number; value: number } | null;
}) {
  const choices = track ? autoChoices(track, song.returns ?? []) : [];
  const [picked, setPicked] = useState<string>('volume');
  const name = choices.some((c) => c.name === picked) ? picked : choices[0]?.name ?? '';
  const map = song.midiMap ?? [];
  const setRange = (i: number, key: 'min' | 'max', v: number) => setSong((s) => { const m = s.midiMap?.[i]; if (m) m[key] = Math.min(1, Math.max(0, v / 100)); }, `midimap:${i}:${key}`);
  return (
    <div className="studio-midimap" role="region" aria-label="MIDI map">
      <div className="studio-midimap-learn" role="group" aria-label="Map a control">
        {track ? <>
          <Select label={`Setting of ${track.name}`} value={name} choices={choices.map((c) => ({ value: c.name, label: c.label }))} onChange={setPicked} />
          <Button pressed={!!learning} disabled={!name} title={learning ? 'Waiting for a control: move a knob, fader or button on the MIDI keyboard; press again to stop' : 'Map the next control moved on the MIDI keyboard to this setting'}
            onClick={() => onLearn(learning ? null : { track: track.id, name })}>{learning ? 'Move a control…' : 'Learn'}</Button>
        </> : <p className="studio-midimap-note">Choose a track to map its settings.</p>}
      </div>
      <p className="studio-midimap-note" role="status">{last ? `Heard ${controlName(last)} at ${last.value}.` : 'Nothing heard from a MIDI keyboard yet.'}</p>
      <div className="studio-midimap-rows" role="table" aria-label="Mappings">
        {map.length === 0 && <p className="studio-midimap-note">No mappings yet.</p>}
        {map.length > 0 && (
          <div className="studio-midimap-row studio-midimap-head" role="row">
            <span role="columnheader">Control</span><span role="columnheader">Setting</span><span role="columnheader">Min</span><span role="columnheader">Max</span><span role="columnheader"><span className="sr-only">Remove</span></span>
          </div>
        )}
        {map.map((m, i) => {
          const found = mappedChoice(song, m);
          const label = found ? `${found.track.name}: ${found.choice.label}` : 'Gone (its track or effect was deleted)';
          return (
            <div key={`${m.channel}:${m.number}:${m.track}:${m.name}`} className="studio-midimap-row" role="row" data-gone={found ? undefined : true}>
              <span role="cell" className="studio-mono">{controlName(m)}</span>
              <span role="cell" className="studio-midimap-setting" title={label}>{label}</span>
              <span role="cell"><NumberField label={`Min of ${controlName(m)}`} hideLabel value={Math.round(m.min * 100)} min={0} max={100} step={1} decimals={0} unit="%" width={3} onChange={(v) => setRange(i, 'min', v)} /></span>
              <span role="cell"><NumberField label={`Max of ${controlName(m)}`} hideLabel value={Math.round(m.max * 100)} min={0} max={100} step={1} decimals={0} unit="%" width={3} onChange={(v) => setRange(i, 'max', v)} /></span>
              <span role="cell"><IconButton label={`Remove ${controlName(m)} to ${label}`} icon={<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" /></svg>} onClick={() => setSong((s) => removeMapping(s, i))} /></span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
