import { Button, DeviceChain, DeviceFrame, IconButton, Knob, Menu, ParamGrid, Select, Switch } from '../../ui';
import type { ReactNode } from 'react';
import { controlRange, controlValue, newNotesDevice, type Device } from './device-format';
import { deviceSettingText } from './studio-view';
import { ARP_STYLE_NAMES, ARP_STYLES, MAX_MIDI_EFFECTS, MIDI_EFFECT_DETAILS, MIDI_EFFECT_KINDS, MIDI_EFFECT_NAMES, SCALES, midiEffectName, newMidiEffect, pitchClassName, scaleNameOf, type BuiltinMidiEffect, type MidiEffect } from './midi-effects';
import { noteName, type Track } from './song-format';
import { PresetPicker } from './StudioPresets';
import { applyMidiPreset, midiDevice, midiSettings, MIDI_PRESETS } from './studio-presets';

/**
 * A track's MIDI effects in its Device View (Live 12 manual, 30), before its instrument as the notes go: each a device
 * with its switch, grip, presets and Remove, and Add MIDI effect after them.
 */

const X = <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M6 6l8 8M14 6l-8 8" /></svg>;
const PLUS = <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 4.5v11M4.5 10h11" /></svg>;
const st = (v: number) => (v === 0 ? '0 st' : `${v > 0 ? '+' : '−'}${Math.abs(v)} st`);
const pct = (v: number) => `${Math.round(v * 100)}%`;
const signed = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.round(Math.abs(v) * 100)}%`;
const note = (v: number) => noteName(Math.round(v));
/** Note values for Note Length, in beats. */
const LENGTHS = [[0.125, '1/32'], [0.25, '1/16'], [0.5, '1/8'], [1, '1/4'], [2, '1/2'], [4, '1 bar'], [8, '2 bars'], [16, '4 bars']] as const;
/** Arpeggiator rates and retrigger intervals, in beats. */
const RATES = [[1 / 32, '1/128'], [1 / 16, '1/64'], [1 / 8, '1/32'], [1 / 6, '1/16T'], [0.25, '1/16'], [1 / 3, '1/8T'], [0.5, '1/8'], [2 / 3, '1/4T'], [1, '1/4'], [2, '1/2'], [4, '1 bar']] as const;
const INTERVALS = [[1, '1/4'], [2, '1/2'], [4, '1 bar'], [8, '2 bars'], [16, '4 bars']] as const;
const ARP_STYLE_CHOICES = ARP_STYLES.map((value) => ({ value, label: ARP_STYLE_NAMES[value] }));
const RETRIGGERS = [{ value: 'off', label: 'Off' }, { value: 'note', label: 'Note' }, { value: 'beat', label: 'Beat' }];
const choicesOf = (list: readonly (readonly [number, string])[], v: number) => {
  const all = list.map(([x, label]) => ({ value: String(x), label }));
  return all.some((c) => c.value === String(v)) ? all : [...all, { value: String(v), label: `${Math.round(v * 1000) / 1000} beats` }];
};
const ECHO_INPUTS = [{ value: 'thru', label: 'Thru' }, { value: 'mute', label: 'Mute' }];
const RANGE_MODES = [{ value: 'block', label: 'Block' }, { value: 'fold', label: 'Fold' }, { value: 'limit', label: 'Limit' }];
const SIGNS = [{ value: 'add', label: 'Add' }, { value: 'sub', label: 'Sub' }, { value: 'bi', label: 'Bi' }];
const RANDOM_MODES = [{ value: 'random', label: 'Random' }, { value: 'alt', label: 'Alt' }];
const VEL_MODES = [{ value: 'clip', label: 'Clip' }, { value: 'gate', label: 'Gate' }, { value: 'fixed', label: 'Fixed' }];
const BASES = Array.from({ length: 12 }, (_, i) => ({ value: String(i), label: pitchClassName(i) }));
const SCALE_CHOICES = Object.entries(SCALES).map(([value, s]) => ({ value, label: s.name }));

/** Live 12's "Use Current Scale": the effect takes the song's key, and moves notes in steps of its scale. */
function FollowKey({ effect, songKey, set }: { effect: MidiEffect; songKey: string; set: (fn: (e: MidiEffect) => void, tag: string) => void }) {
  if (effect.kind !== 'pitch' && effect.kind !== 'random' && effect.kind !== 'scale') return null;
  return <Switch label="Follow key" detail={effect.follow ? songKey : undefined} checked={!!effect.follow}
    onChange={(on) => set((e) => { if (e.kind === 'pitch' || e.kind === 'random' || e.kind === 'scale') { if (on) e.follow = true; else delete e.follow; } }, 'follow')} />;
}

/** A Workbench device's knobs: the settings it shows on the track, as chosen in the Workbench. */
export function DeviceKnobs({ device, onSet, columns = 4 }: { device: Device; onSet: (part: string, param: string, value: number) => void; /** Knobs to a row: fewer where the device sits in a narrow column. */ columns?: 1 | 2 | 3 | 4 }) {
  return <>
    {device.about && <p className="studio-fx-about">{device.about}</p>}
    {device.controls.length > 0 ? (
      <ParamGrid label={`${device.name} controls`} columns={columns}>
        {device.controls.map((c) => {
          const r = controlRange(device, c);
          if (!r) return null;
          return <Knob key={`${c.part}.${c.param}`} label={c.label} value={controlValue(device, c)} min={r.lo} max={r.hi} step={r.step ?? (r.hi - r.lo) / 200} reset={r.start} format={(v) => deviceSettingText(r, v)}
            onChange={(v) => onSet(c.part, c.param, v)} />;
        })}
      </ParamGrid>
    ) : <p className="studio-fx-about">{device.parts.length} parts. Open it in the Workbench to add parts and choose the knobs it shows here.</p>}
  </>;
}

/** A notes device's knobs. */
function NoteDeviceControls({ effect, set }: { effect: Extract<MidiEffect, { kind: 'device' }>; set: (fn: (e: MidiEffect) => void, tag: string) => void }) {
  return <DeviceKnobs device={effect.device} onSet={(part, param, v) => set((e) => { if (e.kind !== 'device') return; const p = e.device.parts.find((x) => x.id === part); if (p) p[param] = v; }, `${part}.${param}`)} />;
}

function Controls({ effect, songKey, set }: { effect: BuiltinMidiEffect; songKey: string; set: (fn: (e: MidiEffect) => void, tag: string) => void }) {
  const name = MIDI_EFFECT_NAMES[effect.kind];
  const follow = <FollowKey effect={effect} songKey={songKey} set={set} />;
  // Following the key, Pitch and Random count steps of its scale rather than semitones.
  const steps = (x: number, signed: boolean) => { const n = Math.round(x); return `${signed && n > 0 ? '+' : ''}${n} ${Math.abs(n) === 1 ? 'step' : 'steps'}`; };
  switch (effect.kind) {
    case 'arp': {
      const a = (fn: (e: Extract<MidiEffect, { kind: 'arp' }>) => void, tag: string) => set((e) => { if (e.kind === 'arp') fn(e); }, tag);
      return <>
        <div className="studio-dev-selects">
          <Select label="Style" value={effect.style} choices={ARP_STYLE_CHOICES} onChange={(v) => a((e) => { e.style = v as typeof e.style; }, 'style')} />
          <Select label="Rate" value={String(effect.rate)} choices={choicesOf(RATES, effect.rate)} onChange={(v) => a((e) => { e.rate = Number(v); }, 'rate')} />
          <Select label="Retrigger" value={effect.retrigger} choices={RETRIGGERS} onChange={(v) => a((e) => { e.retrigger = v as typeof e.retrigger; }, 'retrigger')} />
          {effect.retrigger === 'beat' && <Select label="Interval" value={String(effect.interval)} choices={choicesOf(INTERVALS, effect.interval)} onChange={(v) => a((e) => { e.interval = Number(v); }, 'interval')} />}
        </div>
        <div className="studio-dev-selects">
          <Switch label="Hold" checked={effect.hold} onChange={(on) => a((e) => { e.hold = on; }, 'hold')} />
          <Switch label="Velocity" checked={effect.velocity} onChange={(on) => a((e) => { e.velocity = on; }, 'velocity')} />
          {effect.velocity && <Switch label="Velocity Retrigger" checked={effect.velRetrigger} onChange={(on) => a((e) => { e.velRetrigger = on; }, 'velRetrigger')} />}
        </div>
        <ParamGrid label={name} columns={4}>
          <Knob label="Gate" value={effect.gate} min={0.01} max={2} step={0.01} reset={1} format={pct} onChange={(x) => a((e) => { e.gate = x; }, 'gate')} />
          <Knob label="Offset" value={effect.offset} min={0} max={16} step={1} reset={0} format={(x) => String(Math.round(x))} onChange={(x) => a((e) => { e.offset = Math.round(x); }, 'offset')} />
          <Knob label="Repeats" value={effect.repeats} min={0} max={16} step={1} reset={0} format={(x) => (Math.round(x) === 0 ? '∞' : String(Math.round(x)))} onChange={(x) => a((e) => { e.repeats = Math.round(x); }, 'repeats')} />
          <Knob label="Steps" value={effect.steps} min={0} max={8} step={1} reset={0} format={(x) => String(Math.round(x))} onChange={(x) => a((e) => { e.steps = Math.round(x); }, 'steps')} />
          <Knob label="Distance" value={effect.distance} min={-48} max={48} step={1} origin={0} reset={12} format={(x) => st(Math.round(x))} onChange={(x) => a((e) => { e.distance = Math.round(x); }, 'distance')} />
          {effect.velocity && <Knob label="Decay" value={effect.decay} min={0} max={10000} step={10} reset={1000} format={(x) => `${Math.round(x)} ms`} onChange={(x) => a((e) => { e.decay = Math.round(x); }, 'decay')} />}
          {effect.velocity && <Knob label="Target" value={effect.target} min={0} max={127} step={1} reset={0} format={(x) => String(Math.round(x))} onChange={(x) => a((e) => { e.target = Math.round(x); }, 'target')} />}
        </ParamGrid>
      </>;
    }
    case 'noteEcho': {
      const a = (fn: (e: Extract<MidiEffect, { kind: 'noteEcho' }>) => void, tag: string) => set((e) => { if (e.kind === 'noteEcho') fn(e); }, tag);
      return <>
        <div className="studio-dev-selects">
          <Switch label="Sync" checked={effect.sync} onChange={(on) => a((e) => { e.sync = on; }, 'sync')} />
          <Select label="Input" value={effect.mute ? 'mute' : 'thru'} choices={ECHO_INPUTS} onChange={(v) => a((e) => { e.mute = v === 'mute'; }, 'mute')} />
        </div>
        <ParamGrid label={name} columns={3}>
          {effect.sync
            ? <Knob label="Time" value={effect.steps} min={1} max={16} step={1} reset={3} format={(x) => `${Math.round(x)}/16`} onChange={(x) => a((e) => { e.steps = Math.round(x); }, 'steps')} />
            : <Knob label="Time" value={effect.ms} min={1} max={2000} step={1} reset={250} format={(x) => `${Math.round(x)} ms`} onChange={(x) => a((e) => { e.ms = Math.round(x); }, 'ms')} />}
          <Knob label="Swing" value={effect.swing} min={0.5} max={1.5} step={0.01} origin={1} reset={1} format={pct} onChange={(x) => a((e) => { e.swing = x; }, 'swing')} />
          <Knob label="Pitch" value={effect.pitch} min={-24} max={24} step={1} origin={0} reset={0} format={(x) => st(Math.round(x))} onChange={(x) => a((e) => { e.pitch = Math.round(x); }, 'pitch')} />
          <Knob label="Velocity" value={effect.velocity} min={0} max={1} step={0.01} reset={1} format={pct} onChange={(x) => a((e) => { e.velocity = x; }, 'velocity')} />
          <Knob label="Feedback" value={effect.feedback} min={0} max={0.95} step={0.01} reset={0.5} format={pct} onChange={(x) => a((e) => { e.feedback = x; }, 'feedback')} />
        </ParamGrid>
      </>;
    }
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
        {follow}
        <Select label="Mode" value={effect.mode} choices={RANGE_MODES} onChange={(v) => set((e) => { if (e.kind === 'pitch') e.mode = v as typeof e.mode; }, 'mode')} />
        <ParamGrid label={name} columns={3}>
          <Knob label="Pitch" value={effect.pitch} min={-48} max={48} step={1} origin={0} reset={0} format={(x) => (effect.follow ? steps(x, true) : st(Math.round(x)))} onChange={(x) => set((e) => { if (e.kind === 'pitch') e.pitch = Math.round(x); }, 'pitch')} />
          <Knob label="Lowest" value={effect.lowest} min={0} max={127} step={1} reset={0} format={note} onChange={(x) => set((e) => { if (e.kind === 'pitch') e.lowest = Math.round(x); }, 'lowest')} />
          <Knob label="Range" value={effect.range} min={0} max={127} step={1} reset={127} format={(x) => `${Math.round(x)} st`} onChange={(x) => set((e) => { if (e.kind === 'pitch') e.range = Math.round(x); }, 'range')} />
        </ParamGrid>
      </>;
    case 'random':
      return <>
        {follow}
        <div className="studio-dev-selects">
          <Select label="Sign" value={effect.sign} choices={SIGNS} onChange={(v) => set((e) => { if (e.kind === 'random') e.sign = v as typeof e.sign; }, 'sign')} />
          <Select label="Mode" value={effect.alt ? 'alt' : 'random'} choices={RANDOM_MODES} onChange={(v) => set((e) => { if (e.kind === 'random') e.alt = v === 'alt'; }, 'alt')} />
        </div>
        <ParamGrid label={name} columns={3}>
          <Knob label="Chance" value={effect.chance} min={0} max={1} step={0.01} reset={0.5} format={pct} onChange={(x) => set((e) => { if (e.kind === 'random') e.chance = x; }, 'chance')} />
          <Knob label="Choices" value={effect.choices} min={1} max={24} step={1} reset={1} format={(x) => String(Math.round(x))} onChange={(x) => set((e) => { if (e.kind === 'random') e.choices = Math.round(x); }, 'choices')} />
          <Knob label="Interval" value={effect.interval} min={1} max={24} step={1} reset={12} format={(x) => (effect.follow ? steps(x, false) : `${Math.round(x)} st`)} onChange={(x) => set((e) => { if (e.kind === 'random') e.interval = Math.round(x); }, 'interval')} />
        </ParamGrid>
      </>;
    case 'scale': {
      const named = scaleNameOf(effect.notes);
      return <>
        {follow}
        <div className="studio-dev-selects">
          <Select label="Base" value={String(effect.base)} choices={BASES} disabled={!!effect.follow} onChange={(v) => set((e) => { if (e.kind === 'scale') e.base = Number(v); }, 'base')} />
          <Select label="Scale" value={named ?? 'own'} disabled={!!effect.follow} choices={named ? SCALE_CHOICES : [...SCALE_CHOICES, { value: 'own', label: 'Its own' }]} onChange={(v) => set((e) => { const s = SCALES[v]; if (e.kind === 'scale' && s) e.notes = [...s.notes]; }, 'notes')} />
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

export function MidiEffectsChain({ track, songKey, onTrack, folded, onFold, onOpen, openButton }: {
  track: Track;
  /** Opens the notes device at this place in the chain in the Workbench. */
  onOpen?: (index: number) => void;
  /** The button that opens a device in the Workbench, as the track's other devices show it. */
  openButton?: (name: string, open: () => void) => ReactNode;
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
            const name = midiEffectName(e);
            const remove = () => onTrack((t) => { t.midiFx = (t.midiFx ?? []).filter((_, k) => k !== i); if (t.midiFx.length === 0) delete t.midiFx; });
            const open = onOpen ? () => onOpen(i) : undefined;
            return (
              <DeviceFrame key={i} className={`studio-midi studio-midi-${e.kind}`} title={name} index={i} on={e.on} onToggle={(on) => edit(i)((x) => { x.on = on; }, 'on')}
                collapsed={folded.has(`${track.id}:midi${i}`)} onCollapse={onFold(`${track.id}:midi${i}`)} onRemove={remove}
                actions={<>
                  {e.kind === 'device'
                    ? open && openButton?.(name, open)
                    : <PresetPicker name={name} device={midiDevice(e.kind)} factory={MIDI_PRESETS[e.kind]} current={midiSettings(e)} onApply={(p) => edit(i)((x) => { if (x.kind !== 'device') applyMidiPreset(x, p.settings); }, 'preset')} />}
                  <IconButton label={`Remove ${name}`} icon={X} onClick={remove} />
                </>}>
                <div className="studio-fx-body">{e.kind === 'device' ? <NoteDeviceControls effect={e} set={edit(i)} /> : <Controls effect={e} songKey={songKey} set={edit(i)} />}</div>
              </DeviceFrame>
            );
          })}
        </DeviceChain>
      )}
      {list.length < MAX_MIDI_EFFECTS && (
        <Menu label="Add MIDI effect" entries={[
          ...MIDI_EFFECT_KINDS.map((k) => ({ label: MIDI_EFFECT_NAMES[k], detail: MIDI_EFFECT_DETAILS[k], run: () => onTrack((t) => { t.midiFx = [...(t.midiFx ?? []), newMidiEffect(k, songKey)]; }) })),
          {
            label: 'Notes Device', detail: 'Build your own in the Workbench: parts that move, repeat, filter and layer notes',
            run: () => { onTrack((t) => { t.midiFx = [...(t.midiFx ?? []), { kind: 'device', on: true, device: newNotesDevice() }]; }); onOpen?.(list.length); },
          },
        ]}
          // With none yet, a small + keeps the instrument near the start of the row.
          trigger={list.length === 0 ? <IconButton label="Add MIDI effect" icon={PLUS} /> : <Button kind="quiet" icon={PLUS}>Add MIDI effect</Button>} />
      )}
    </section>
  );
}
