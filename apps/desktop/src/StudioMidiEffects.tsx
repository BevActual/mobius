import { Button, DeviceChain, DeviceFrame, IconButton, Knob, Menu, ParamGrid, Select } from './ui';
import { MAX_MIDI_EFFECTS, MIDI_EFFECT_DETAILS, MIDI_EFFECT_KINDS, MIDI_EFFECT_NAMES, SCALES, newMidiEffect, pitchClassName, scaleNameOf, type MidiEffect } from './midi-effects';
import { noteName, type Track } from './song-format';

/**
 * A track's MIDI effects in its Device View (Live 12 manual, 30), before its instrument as the notes go: each a device
 * with its switch, grip and Remove, and Add MIDI effect after them.
 */

const X = <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M6 6l8 8M14 6l-8 8" /></svg>;
const PLUS = <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 4.5v11M4.5 10h11" /></svg>;
const st = (v: number) => (v === 0 ? '0 st' : `${v > 0 ? '+' : '−'}${Math.abs(v)} st`);
const pct = (v: number) => `${Math.round(v * 100)}%`;
const signed = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.round(Math.abs(v) * 100)}%`;
const note = (v: number) => noteName(Math.round(v));
/** Note values for Note Length, in beats. */
const LENGTHS = [[0.125, '1/32'], [0.25, '1/16'], [0.5, '1/8'], [1, '1/4'], [2, '1/2'], [4, '1 bar'], [8, '2 bars'], [16, '4 bars']] as const;
const RANGE_MODES = [{ value: 'block', label: 'Block' }, { value: 'fold', label: 'Fold' }, { value: 'limit', label: 'Limit' }];
const SIGNS = [{ value: 'add', label: 'Add' }, { value: 'sub', label: 'Sub' }, { value: 'bi', label: 'Bi' }];
const RANDOM_MODES = [{ value: 'random', label: 'Random' }, { value: 'alt', label: 'Alt' }];
const VEL_MODES = [{ value: 'clip', label: 'Clip' }, { value: 'gate', label: 'Gate' }, { value: 'fixed', label: 'Fixed' }];
const BASES = Array.from({ length: 12 }, (_, i) => ({ value: String(i), label: pitchClassName(i) }));
const SCALE_CHOICES = Object.entries(SCALES).map(([value, s]) => ({ value, label: s.name }));

function Controls({ effect, set }: { effect: MidiEffect; set: (fn: (e: MidiEffect) => void, tag: string) => void }) {
  const name = MIDI_EFFECT_NAMES[effect.kind];
  switch (effect.kind) {
    case 'chord': {
      const shifts = Array.from({ length: 6 }, (_, i) => effect.shifts[i]?.shift ?? 0);
      const setShift = (i: number, v: number) => set((e) => {
        if (e.kind !== 'chord') return;
        const all = Array.from({ length: 6 }, (_, k) => e.shifts[k] ?? { shift: 0, velocity: 1 });
        all[i] = { ...all[i]!, shift: Math.round(v) };
        e.shifts = all.filter((s) => s.shift !== 0);
      }, `shift${i}`);
      return <>
        <ParamGrid label={`${name} shifts`} columns={3}>
          {shifts.map((v, i) => <Knob key={i} label={`Shift ${i + 1}`} value={v} min={-36} max={36} step={1} origin={0} reset={0} format={(x) => (Math.round(x) === 0 ? 'Off' : st(Math.round(x)))} onChange={(x) => setShift(i, x)} />)}
        </ParamGrid>
        <ParamGrid label={`${name} strum`} columns={2}>
          <Knob label="Strum" value={effect.strum} min={-400} max={400} step={1} origin={0} reset={0} format={(x) => `${Math.round(x)} ms`} onChange={(x) => set((e) => { if (e.kind === 'chord') e.strum = Math.round(x); }, 'strum')} />
          <Knob label="Crescendo" value={effect.crescendo} min={-1} max={1} step={0.01} origin={0} reset={0} format={signed} onChange={(x) => set((e) => { if (e.kind === 'chord') e.crescendo = x; }, 'crescendo')} />
        </ParamGrid>
      </>;
    }
    case 'length':
      return <>
        <Select label="Length" value={String(effect.length)} choices={LENGTHS.map(([v, label]) => ({ value: String(v), label }))} onChange={(v) => set((e) => { if (e.kind === 'length') e.length = Number(v); }, 'length')} />
        <ParamGrid label={name} columns={2}>
          <Knob label="Gate" value={effect.gate} min={0.01} max={2} step={0.01} reset={1} format={pct} onChange={(x) => set((e) => { if (e.kind === 'length') e.gate = x; }, 'gate')} />
          <Knob label="Key Scale" value={effect.keyScale} min={-1} max={1} step={0.01} origin={0} reset={0} format={signed} onChange={(x) => set((e) => { if (e.kind === 'length') e.keyScale = x; }, 'keyScale')} />
        </ParamGrid>
      </>;
    case 'pitch':
      return <>
        <Select label="Mode" value={effect.mode} choices={RANGE_MODES} onChange={(v) => set((e) => { if (e.kind === 'pitch') e.mode = v as typeof e.mode; }, 'mode')} />
        <ParamGrid label={name} columns={3}>
          <Knob label="Pitch" value={effect.pitch} min={-48} max={48} step={1} origin={0} reset={0} format={(x) => st(Math.round(x))} onChange={(x) => set((e) => { if (e.kind === 'pitch') e.pitch = Math.round(x); }, 'pitch')} />
          <Knob label="Lowest" value={effect.lowest} min={0} max={127} step={1} reset={0} format={note} onChange={(x) => set((e) => { if (e.kind === 'pitch') e.lowest = Math.round(x); }, 'lowest')} />
          <Knob label="Range" value={effect.range} min={0} max={127} step={1} reset={127} format={(x) => `${Math.round(x)} st`} onChange={(x) => set((e) => { if (e.kind === 'pitch') e.range = Math.round(x); }, 'range')} />
        </ParamGrid>
      </>;
    case 'random':
      return <>
        <div className="studio-dev-selects">
          <Select label="Sign" value={effect.sign} choices={SIGNS} onChange={(v) => set((e) => { if (e.kind === 'random') e.sign = v as typeof e.sign; }, 'sign')} />
          <Select label="Mode" value={effect.alt ? 'alt' : 'random'} choices={RANDOM_MODES} onChange={(v) => set((e) => { if (e.kind === 'random') e.alt = v === 'alt'; }, 'alt')} />
        </div>
        <ParamGrid label={name} columns={3}>
          <Knob label="Chance" value={effect.chance} min={0} max={1} step={0.01} reset={0.5} format={pct} onChange={(x) => set((e) => { if (e.kind === 'random') e.chance = x; }, 'chance')} />
          <Knob label="Choices" value={effect.choices} min={1} max={24} step={1} reset={1} format={(x) => String(Math.round(x))} onChange={(x) => set((e) => { if (e.kind === 'random') e.choices = Math.round(x); }, 'choices')} />
          <Knob label="Interval" value={effect.interval} min={1} max={24} step={1} reset={12} format={(x) => `${Math.round(x)} st`} onChange={(x) => set((e) => { if (e.kind === 'random') e.interval = Math.round(x); }, 'interval')} />
        </ParamGrid>
      </>;
    case 'scale': {
      const named = scaleNameOf(effect.notes);
      return <>
        <div className="studio-dev-selects">
          <Select label="Base" value={String(effect.base)} choices={BASES} onChange={(v) => set((e) => { if (e.kind === 'scale') e.base = Number(v); }, 'base')} />
          <Select label="Scale" value={named ?? 'own'} choices={named ? SCALE_CHOICES : [...SCALE_CHOICES, { value: 'own', label: 'Its own' }]} onChange={(v) => set((e) => { const s = SCALES[v]; if (e.kind === 'scale' && s) e.notes = [...s.notes]; }, 'notes')} />
        </div>
        <ParamGrid label={name} columns={3}>
          <Knob label="Transpose" value={effect.transpose} min={-36} max={36} step={1} origin={0} reset={0} format={(x) => st(Math.round(x))} onChange={(x) => set((e) => { if (e.kind === 'scale') e.transpose = Math.round(x); }, 'transpose')} />
          <Knob label="Lowest" value={effect.lowest} min={0} max={127} step={1} reset={0} format={note} onChange={(x) => set((e) => { if (e.kind === 'scale') e.lowest = Math.round(x); }, 'lowest')} />
          <Knob label="Range" value={effect.range} min={0} max={127} step={1} reset={127} format={(x) => `${Math.round(x)} st`} onChange={(x) => set((e) => { if (e.kind === 'scale') e.range = Math.round(x); }, 'range')} />
        </ParamGrid>
      </>;
    }
    case 'velocity': {
      const k = (label: string, key: 'drive' | 'compand' | 'outHi' | 'outLo' | 'lowest' | 'range' | 'random', lo: number, hi: number, reset: number, format: (x: number) => string, whole = true) => (
        <Knob label={label} value={effect[key]} min={lo} max={hi} step={whole ? 1 : 0.01} origin={lo < 0 ? 0 : undefined} reset={reset} format={format}
          onChange={(x) => set((e) => { if (e.kind === 'velocity') e[key] = whole ? Math.round(x) : x; }, key)} />
      );
      const n = (x: number) => String(Math.round(x));
      return <>
        <Select label="Mode" value={effect.mode} choices={VEL_MODES} onChange={(v) => set((e) => { if (e.kind === 'velocity') e.mode = v as typeof e.mode; }, 'mode')} />
        <ParamGrid label={name} columns={4}>
          {k('Drive', 'drive', -1, 1, 0, signed, false)}
          {k('Compand', 'compand', -1, 1, 0, signed, false)}
          {k('Random', 'random', 0, 64, 0, n)}
          {k('Out Hi', 'outHi', 1, 127, 127, n)}
          {k('Out Low', 'outLo', 1, 127, 1, n)}
          {k('Lowest', 'lowest', 1, 127, 1, n)}
          {k('Range', 'range', 0, 126, 126, n)}
        </ParamGrid>
      </>;
    }
  }
}

export function MidiEffectsChain({ track, songKey, onTrack, folded, onFold }: {
  track: Track;
  songKey: string;
  onTrack: (fn: (t: Track) => void, tag?: string) => void;
  folded: ReadonlySet<string>;
  onFold: (key: string) => (on: boolean) => void;
}) {
  const list = track.midiFx ?? [];
  const edit = (i: number) => (fn: (e: MidiEffect) => void, tag: string) => onTrack((t) => { const e = t.midiFx?.[i]; if (e) fn(e); }, `midifx:${i}:${tag}`);
  return (
    <section className="studio-fx-chain studio-midi-fx" aria-label="MIDI effects">
      {list.length > 0 && (
        <DeviceChain label={`${track.name} MIDI effects`} count={list.length}
          onMove={(from, to) => onTrack((t) => { const l = t.midiFx ?? []; const [moved] = l.splice(from, 1); if (moved) l.splice(to, 0, moved); })}>
          {list.map((e, i) => {
            const name = MIDI_EFFECT_NAMES[e.kind];
            const remove = () => onTrack((t) => { t.midiFx = (t.midiFx ?? []).filter((_, k) => k !== i); if (t.midiFx.length === 0) delete t.midiFx; });
            return (
              <DeviceFrame key={i} className={`studio-midi studio-midi-${e.kind}`} title={name} index={i} on={e.on} onToggle={(on) => edit(i)((x) => { x.on = on; }, 'on')}
                collapsed={folded.has(`${track.id}:midi${i}`)} onCollapse={onFold(`${track.id}:midi${i}`)} onRemove={remove}
                actions={<IconButton label={`Remove ${name}`} icon={X} onClick={remove} />}>
                <div className="studio-fx-body"><Controls effect={e} set={edit(i)} /></div>
              </DeviceFrame>
            );
          })}
        </DeviceChain>
      )}
      {list.length < MAX_MIDI_EFFECTS && (
        <Menu label="Add MIDI effect" entries={MIDI_EFFECT_KINDS.map((k) => ({ label: MIDI_EFFECT_NAMES[k], detail: MIDI_EFFECT_DETAILS[k], run: () => onTrack((t) => { t.midiFx = [...(t.midiFx ?? []), newMidiEffect(k, songKey)]; }) }))}
          // With none yet, a small + keeps the instrument near the start of the row.
          trigger={list.length === 0 ? <IconButton label="Add MIDI effect" icon={PLUS} /> : <Button kind="quiet" icon={PLUS}>Add MIDI effect</Button>} />
      )}
    </section>
  );
}
