// A track's sound: its instrument, and the chain after it.
import { createPortal } from 'react-dom';
import { PADS, type DsType, DS_TYPES, DS_NAMES, MAX_CHOKE, type DsUnit, type PadSetting, INSTRUMENTS, INSTRUMENT_NAMES, type GrainSettings, type Track, type SongNote, type SamplerSound, GRAIN_DEFAULTS, noteName, GRAIN_RANGE, type ReturnTrack, soundOf, isSynth, SOUND_DEFAULTS, kitOf, type Sound, type KitSound, KIT_DEFAULTS, instrumentName as playedName, padOf, drumName, TRACK_COLOURS, COLOUR_NAMES, type TrackColour, KIT_RANGE, type DrumPad, PAD_RANGE, PAD_DEFAULTS, newDrumSynth, DS_SWITCHES, DS_KNOBS, type Effect, EFFECT_KINDS, EFFECT_NAMES, newEffect, freshEffectId, builtinDevice, newStack, type DeviceModulator } from '../song-format';
import { type ReactNode, useState, useRef, useSyncExternalStore, useMemo, type CSSProperties } from 'react';
import { newInstrumentDevice, newControlDevice } from '../device-format';
import { SampleSlot } from '../StudioSample';
import { previewOn } from '../studio-engine';
import { MidiEffectsChain, DeviceKnobs } from '../StudioMidiEffects';
import { SliceControls } from '../StudioSlices';
import { deviceClipboard, DEVICE_DRAG, pasteEffect } from '../studio-device-drops';
import { groupIntoStack, ungroupStack } from '../studio-macros';
import { kitText, panText, effectName } from '../studio-view';
import { override, movedSettings, overrideEffect, autoChoices } from '../studio-auto';
import { TRACK_HELP, PAD_HELP } from '../studio-help';
import { midiEffectName } from '../midi-effects';
import { type OverviewDevice, DeviceOverview } from '../StudioDeviceOverview';
import { useChainMeters } from '../StudioChainMeters';
import { instrumentSettings, instrumentPresets, instrumentDevice, applyInstrumentPreset } from '../studio-presets';
import { PresetPicker } from '../StudioPresets';
import { pct, InstrumentCard } from '../StudioInstrument';
import { drumBars } from '../studio-faces';
import { CardPlace, SoundCard } from '../StudioCard';
import { type SideSource, EFFECT_DETAILS } from '../StudioEffect';
import { Segmented, ParamGrid, Knob, Switch, Swatches, ParamCell, DeviceFrame, Menu, type MenuEntry, IconButton, EnvelopeGraph, PadGrid, Select, DeviceChain, Button, InfoCorner } from '../../../ui';
import { type FoundPlugin, dropPluginInstrument, PluginBody, instrumentKey } from '../StudioPlugin';
import { MOD_NAMES, BenchButton, KIT_CELLS, EffectBlock, InstrumentStackBlock, ModBlock, MOD_DETAILS } from './blocks';
import { Icon } from './parts';

/** The kit's sixteen pads as the grid lays them out, four by four with the kick at the bottom left (as Live's Drum Rack). */
export const PAD_BANK = [12, 8, 4, 0].flatMap((row) => PADS.slice(row, row + 4));
/** The keys that play the pads while the grid has focus, laid out as the pads are. */
export const PAD_KEYS = ['1', '2', '3', '4', 'Q', 'W', 'E', 'R', 'A', 'S', 'D', 'F', 'Z', 'X', 'C', 'V'];
export const DS_NOTES: Record<DsType, string> = {
  kick: 'A sine swept down by Env, with Drive, OT overtones, a softer Attack and a Click.',
  snare: 'A pitched body (Color) and filtered noise (Tone).',
  clap: 'Bursts of noise, Sloppy apart and Spread left and right, then a Tail.',
  hat: 'Noise and a metallic tone through a high-pass at Tone.',
  tom: 'A body bent down by Bend, with membrane resonances (Tone) and a filter (Color).',
  cymbal: 'Square waves and noise through a high-pass at Tone.',
  fm: 'A sine modulated by another (Amnt) with feedback, Mod setting the modulator’s ratio, through a low-pass at Tone.',
  clang: 'Two cowbell tones, noise and a filter; with Clave on, a clave with Repeats.',
};
export const DS_CHOICES = [{ value: 'kit', label: 'Kit drum' }, ...DS_TYPES.map((t) => ({ value: t, label: DS_NAMES[t] }))];
export const CHOKE_CHOICES = [{ value: '0', label: 'None' }, ...Array.from({ length: MAX_CHOKE }, (_, i) => ({ value: String(i + 1), label: String(i + 1) }))];
export const dsText = (unit: DsUnit, v: number) => (unit === 'hz' ? `${Math.round(v)} Hz` : unit === 'st' ? `${v > 0 ? '+' : ''}${Math.round(v)} st` : unit === 's' ? (v < 1 ? `${Math.round(v * 1000)} ms` : `${v.toFixed(2)} s`) : `${Math.round(v * 100)}%`);
export const PAD_CELLS: readonly { k: PadSetting; name: string; step: number; log?: boolean; format: (v: number) => string }[] = [
  { k: 'tune', name: 'Tune', step: 1, format: (v) => kitText('tune', v) },
  { k: 'decay', name: 'Decay', step: 0.01, log: true, format: (v) => kitText('decay', v) },
  { k: 'level', name: 'Level', step: 0.01, format: (v) => `${Math.round(v * 100)}%` },
  { k: 'pan', name: 'Pan', step: 0.01, format: panText },
];
export const INSTRUMENT_CHOICES = INSTRUMENTS.map((i) => ({ value: i, label: INSTRUMENT_NAMES[i] }));

export const SAMPLER_MODES = [{ value: 'classic', label: 'Classic' }, { value: 'oneshot', label: 'One-Shot' }, { value: 'slice', label: 'Slicing' }, { value: 'grain', label: 'Grain' }] as const;
/** Grain's knobs, each with what it does for the info line under the devices. */
export const GRAIN_CELLS: { k: keyof GrainSettings; name: string; log?: boolean; format: (v: number) => string; help: string }[] = [
  { k: 'position', name: 'Position', format: pct, help: 'Where in the sample the grains are read from.' },
  { k: 'spray', name: 'Spray', format: pct, help: 'How far from there each grain may start, at random: more is blurrier.' },
  { k: 'size', name: 'Size', log: true, format: (v) => `${Math.round(v * 1000)} ms`, help: 'Each grain’s length: short is buzzy and grainy, long is smooth.' },
  { k: 'density', name: 'Density', log: true, format: (v) => `${Math.round(v)}/s`, help: 'How many grains start a second.' },
  { k: 'scan', name: 'Scan', format: (v) => (Math.abs(v) < 0.005 ? 'Still' : `${v > 0 ? '+' : ''}${Math.round(v * 100)}%`), help: 'Moves the position through the sample while a key is held, forwards or back.' },
  { k: 'spread', name: 'Spread', format: pct, help: 'Pans each grain left or right at random.' },
];

/**
 * A Sampler track's sample and how it plays (Live 12 manual, 36.8 "Working with Samples"): the file, Classic (held
 * keys, the track's envelope, an optional loop) or One-Shot (played through, or gated, with fades), the note it plays at
 * its own pitch on, and its gain.
 */
export function SamplerSection({ track, songPath, tempo, onTrack, onNotesInOrder }: { track: Track; songPath: string; tempo: number; onTrack: (fn: (t: Track) => void, tag?: string) => void; onNotesInOrder?: (notes: SongNote[]) => void }) {
  const s = track.sampler;
  const put = (patch: Partial<SamplerSound>, tag: string) => onTrack((t) => { if (!t.sampler) return; t.sampler = { ...t.sampler, ...patch }; for (const [k, v] of Object.entries(patch)) if (v === undefined) delete (t.sampler as unknown as Record<string, unknown>)[k]; }, `sampler:${tag}`);
  const oneShot = s?.mode === 'oneshot';
  const slicing = s?.mode === 'slice';
  const grained = s?.mode === 'grain' ? { ...GRAIN_DEFAULTS, ...s.grain } : null;
  return (
    <section className="studio-dev-section studio-dev-col" data-wide aria-label="Sample">
      <h4 className="studio-dev-head">Sample</h4>
      <SampleSlot label="Sample" songPath={songPath} sample={s} onSample={(next) => onTrack((t) => { if (next) t.sampler = next; else delete t.sampler; })} />
      {s && <>
        <Segmented label="Playback" value={s.mode ?? 'classic'} choices={SAMPLER_MODES} onChange={(m) => put({ mode: m === 'classic' ? undefined : m }, 'mode')} />
        {slicing ? <SliceControls sampler={s} songPath={songPath} tempo={tempo} put={put} onNotesInOrder={onNotesInOrder} /> : <>
        <ParamGrid label="Sample settings" columns={oneShot ? 4 : 3}>
          <Knob label="Root" value={s.root ?? 60} min={0} max={127} step={1} origin={60} reset={60} format={(v) => noteName(Math.round(v))} onChange={(v) => put({ root: Math.round(v) === 60 ? undefined : Math.round(v) }, 'root')} />
          <Knob label="Gain" value={s.gainDb ?? 0} min={-70} max={24} step={0.1} origin={0} reset={0} format={(v) => `${v > 0 ? '+' : ''}${v.toFixed(1)} dB`} onChange={(v) => put({ gainDb: v === 0 ? undefined : v }, 'gain')} />
          {oneShot ? <>
            <Knob label="Fade in" value={s.fadeIn ?? 0} min={0} max={2} step={0.001} reset={0} format={(v) => `${Math.round(v * 1000)} ms`} onChange={(v) => put({ fadeIn: v > 0 ? v : undefined }, 'fadeIn')} />
            <Knob label="Fade out" value={s.fadeOut ?? 0} min={0} max={2} step={0.001} reset={0} format={(v) => `${Math.round(v * 1000)} ms`} onChange={(v) => put({ fadeOut: v > 0 ? v : undefined }, 'fadeOut')} />
          </> : null}
        </ParamGrid>
        {grained && (
          <ParamGrid label="Grain" columns={3}>
            {GRAIN_CELLS.map(({ k, name, log, format, help }) => (
              <Knob key={k} label={name} value={grained[k]} min={GRAIN_RANGE[k].lo} max={GRAIN_RANGE[k].hi} step={k === 'density' ? 1 : 0.001} scale={log ? 'log' : 'linear'} origin={k === 'scan' ? 0 : GRAIN_DEFAULTS[k]} reset={GRAIN_DEFAULTS[k]} format={format} help={help}
                onChange={(v) => put({ grain: { ...grained, [k]: k === 'density' ? Math.round(v) : v } }, `grain.${k}`)} />
            ))}
          </ParamGrid>
        )}
        {grained ? null : oneShot
          ? <Switch label="Gate: stop when the key lifts" checked={s.gate === true} onChange={(on) => put({ gate: on || undefined }, 'gate')} />
          : <Switch label="Loop while held" checked={s.loop === true} onChange={(on) => put({ loop: on || undefined }, 'loop')} />}
        </>}
      </>}
    </section>
  );
}

/**
 * The chosen track's devices, in the bottom area beside its notes (Shift+Tab switches): the track's own colour and
 * level first, then its instrument, then its effects, left to right in the order the sound goes.
 */
export function StudioDevice({ singer, track, tempo = 120, onNotesInOrder, onTrack, onOpen, proposed, songPath = '', songKey = 'C major', sources = [], returns = [], levelOf, playing = false, plugins = [], onAddPlugin, instruments = [], onPluginInstrument, chips }: {
  /** Who sings the track's sung clip, in the place of an instrument. */
  singer?: ReactNode;
  track: Track | null;
  /** The song's tempo, which a sampler slices at by Beat and plays its slices back at in order. */
  tempo?: number;
  /** A clip on the track playing a slicing sampler's slices back in order. */
  onNotesInOrder?: (notes: SongNote[]) => void;
  /** The plug-in effects found on this computer, and adding one to the track: why not, or null once added. */
  plugins?: readonly FoundPlugin[];
  onAddPlugin?: (found: FoundPlugin) => Promise<string | null>;
  /** The plug-in instruments found on this computer, and playing the track on one: why not, or null once it does. */
  instruments?: readonly FoundPlugin[];
  onPluginInstrument?: (found: FoundPlugin) => Promise<string | null>;
  /** The peak between this track's devices while playing, in dB: `'@in'` out of the instrument, else after an effect by its id. */
  levelOf?: (key: string) => number | null;
  playing?: boolean;
  /** The song's key, for a new Scale MIDI effect. */
  songKey?: string;
  /** The song's return tracks, whose sends a modulator can move. */
  returns?: readonly ReturnTrack[];
  /** The song's other tracks, which can key a compressor on this one (sidechain). */
  sources?: readonly SideSource[];
  /** The open song's page, for a sample dropped on a sampler or a pad. */
  songPath?: string;
  /** Opens one of the track's effects in the Workbench, by its id. */
  onOpen?: (fx: string) => void;
  /** Where the track's devices are listed: in the editor's bar, over the cards. */
  chips?: HTMLElement | null;
  /** The settings Mobius changed on this track and nobody has kept yet (soundChanges keys): marked, and turned to. */
  proposed?: ReadonlySet<string>;
  onTrack: (fn: (t: Track) => void, tag?: string) => void;
}) {
  // Why the plug-in just picked couldn't be added (it failed to start), shown under Add effect.
  const [pluginNote, setPluginNote] = useState<string | null>(null);
  // The same for a plug-in instrument picked in Swap instrument, shown in the instrument's device.
  const [swapNote, setSwapNote] = useState<string | null>(null);
  // A plug-in track plays its plug-in: its own instrument's settings don't show.
  const own = track && track.kind !== 'plugin' ? track : null;
  const sound = own ? soundOf(own) : null;
  const base = own && isSynth(own.instrument) ? SOUND_DEFAULTS[own.instrument] : null;
  const built = own && own.instrument === 'device' ? own.device ?? null : null;
  const kit = own ? kitOf(own) : null;
  // A hand on the filter overrides its automation until re-enabled (Live 12, 25.4), as on an effect.
  const overrideFilter = (t: Track, patch: { cutoff?: number; resonance?: number }) => { if (patch.cutoff !== undefined) override(t, 'synth:cutoff'); if (patch.resonance !== undefined) override(t, 'synth:resonance'); };
  const setMany = (patch: Partial<Sound>, tag: string) => onTrack((t) => { if (!isSynth(t.instrument)) return; t.sound = { ...(t.sound ?? SOUND_DEFAULTS[t.instrument]), ...patch }; overrideFilter(t, patch); }, `sound:${tag}`);
  // The chosen drum pad, by its pitch, and which of its parts shows.
  const [pad, setPad] = useState(36);
  const [padTab, setPadTab] = useState<'pad' | 'voice' | 'sample'>('pad');
  // Folded devices, by track and device, so a long chain fits: the head stays, with its switch and name.
  const [folded, setFolded] = useState<ReadonlySet<string>>(new Set());
  const fold = (key: string) => (on: boolean) => setFolded((f) => { const next = new Set(f); if (on) next.add(key); else next.delete(key); return next; });
  const setKit = (k: keyof KitSound, v: number) => onTrack((t) => { if (t.instrument !== 'drums') return; t.kit = { ...(t.kit ?? KIT_DEFAULTS), [k]: v }; }, `kit:${k}`);
  const row = useRef<HTMLDivElement>(null);
  const meter = useChainMeters(levelOf ?? (() => null), playing && !!levelOf);
  const clipped = useSyncExternalStore(deviceClipboard.subscribe, deviceClipboard.get, deviceClipboard.get);
  // What moves each setting as the song plays: a ring on its control (Live 12's automation LED and modulation ring).
  // Before the return below, as every hook must be: the last track can go while this is open.
  const moved = useMemo((): ReturnType<typeof movedSettings> => (track ? movedSettings(track) : new Map()), [track]);
  if (!track) return <div className="studio-device" aria-label="Device chain" role="region"><p className="studio-dev-note">Add a track from Sounds, on the left, to set how it sounds.</p></div>;
  const fx = track.fx ?? [];
  const plugged = track.kind === 'plugin' ? track.plugin : undefined;
  const instrumentName = track.kind === 'sampler' ? 'Sampler' : plugged ? plugged.plugin.name || plugged.plugin.id : playedName(track);
  // Every device in the order shown, with the key it folds by, for the overview above the chain.
  const listed: (OverviewDevice & { key: string })[] = [
    ...(track.kind !== 'audio' ? (track.midiFx ?? []).map((e, i) => ({ name: midiEffectName(e), on: e.on, group: 'midi' as const, key: `${track.id}:midi${i}` })) : []),
    ...(track.kind === 'audio' ? [] : [{ name: instrumentName, on: track.instrumentOn !== false, group: 'instrument' as const, key: `${track.id}:instrument` }]),
    // A drum kit's chosen pad's own effects come next: they are what that pad plays into (Live 12, 25.6).
    ...(track.instrument === 'drums' && track.kind === undefined ? (padOf(track, pad).fx ?? []).map((e) => ({ name: `${drumName(pad)} · ${effectName(e)}`, on: e.on, group: 'pad' as const, key: `${track.id}:pad${pad}:${e.id}` })) : []),
    ...(track.stack ? [{ name: 'Instrument Stack', on: track.instrumentOn !== false, group: 'instrument' as const, key: `${track.id}:stack` }] : []),
    ...fx.map((e) => ({ name: effectName(e), on: e.on, group: 'audio' as const, key: `${track.id}:${e.id}` })),
    ...(track.mods ?? []).map((m, i) => ({ name: m.kind === 'device' ? m.device.name : MOD_NAMES[m.kind], on: m.on !== false, group: 'mod' as const, key: `${track.id}:mod${i}` })),
  ];
  const foldable = listed.filter((d) => d.group !== 'mod');
  const allFolded = foldable.length > 0 && foldable.every((d) => folded.has(d.key));
  return (
    <CardPlace.Provider value={track.id}>
    <div className="studio-device-view" style={{ '--tc': `var(--c-${track.color})` } as CSSProperties}>
    {chips && createPortal(
      <DeviceOverview devices={listed} row={row} folded={allFolded}
      onFoldAll={(on) => setFolded((f) => { const next = new Set(f); for (const d of foldable) { if (on) next.add(d.key); else next.delete(d.key); } return next; })} />,
      chips)}
    <div ref={row} className="studio-device" aria-label="Device chain" role="region" style={{ '--tc': `var(--c-${track.color})` } as CSSProperties}>
      {/* The track's own settings lead the row: they belong to the track, whatever plays it. */}
      <section className="studio-dev-section studio-track-strip" aria-label="Track">
        <h4 className="studio-dev-head">Track</h4>
        <Swatches label="Color" value={track.color} colors={TRACK_COLOURS} names={COLOUR_NAMES} onChange={(c) => onTrack((t) => { t.color = c as TrackColour; })} />
        <ParamGrid label="Level" columns={2}>
          <ParamCell size="compact" label="Volume" value={track.volume} min={0} max={1} step={0.01} reset={0.8} format={(v) => `${Math.round(v * 100)}%`} help={TRACK_HELP.volume} moved={moved.get('volume')} proposed={proposed?.has('volume')} onChange={(v) => onTrack((t) => { t.volume = v; }, 'volume')} />
          <Knob label="Pan" value={track.pan} min={-1} max={1} step={0.01} reset={0} format={panText} help={TRACK_HELP.pan} moved={moved.get('pan')} proposed={proposed?.has('pan')} onChange={(v) => onTrack((t) => { t.pan = v; }, 'pan')} />
        </ParamGrid>
      </section>
      {/* Frozen (Live 12, 38.1.4): the instrument and effects are a render now, so they wait, unchangeable, until it is unfrozen. */}
      {track.frozen && <p className="studio-dev-note studio-dev-frozen" role="status">Frozen: this track plays its render. Unfreeze it from its menu to change its sound.</p>}
      <div className="studio-dev-lock" inert={!!track.frozen} data-frozen={track.frozen ? true : undefined}>
      {/* Its MIDI effects first, as the notes go through them before the instrument (Live 12, 30). */}
      {track.kind !== 'audio' && <MidiEffectsChain track={track} songKey={songKey} onTrack={onTrack} folded={folded} onFold={fold} onOpen={onOpen ? (i) => onOpen(`midi:${i}`) : undefined} openButton={(name, open) => <BenchButton name={name} onOpen={open} />} />}
      {singer}
      {/* Then the instrument, as sound flows: its switch bypasses it alone, as each effect's does (M mutes the track). */}
      <DeviceFrame className="studio-instrument" title={instrumentName} index={0} meter={levelOf && fx.length > 0 && !track.stack ? meter('@in') : undefined} on={track.instrumentOn !== false} onToggle={(on) => onTrack((t) => { if (on) delete t.instrumentOn; else t.instrumentOn = false; })}
        collapsed={folded.has(`${track.id}:instrument`)} onCollapse={fold(`${track.id}:instrument`)}
        lead={track.kind === 'sampler' ? undefined : (
          // Hot-swap (Live 12, 23.2.4): another instrument in its place, right by its name.
          <Menu label="Swap instrument" entries={[...INSTRUMENT_CHOICES.map((c): MenuEntry => ({ label: c.label, checked: !plugged && c.value === track.instrument, run: () => { onTrack((t) => { if (t.kind !== 'plugin' && t.instrument === c.value) return; dropPluginInstrument(t); t.instrument = c.value; delete t.sound; delete t.kit; delete t.pads; delete t.string; delete t.mallet; delete t.breath; delete t.electric; delete t.wavetable; delete t.fm; delete t.analog; delete t.recorded; delete t.device; if (c.value === 'device') t.device = newInstrumentDevice(); }); if (c.value === 'device' && track.instrument !== 'device') onOpen?.('instrument'); } })),
            // Plug-in instruments found on this computer (docs/design/plugins.md), by maker.
            ...(onPluginInstrument ? instruments.map((p, i): MenuEntry => ({ label: p.name, detail: p.vendor ? `Plug-in by ${p.vendor}` : 'Plug-in', separated: i === 0, checked: plugged?.plugin.file === p.file && plugged.plugin.id === p.id,
              run: () => { setSwapNote(null); void onPluginInstrument(p).then(setSwapNote); } })) : [])]}
            trigger={<IconButton label="Swap instrument" icon={<Icon d="M5 7h10l-3-3M15 13H5l3 3" />} />} />
        )}
        actions={track.kind === 'sampler' ? undefined : <>
          {built && onOpen && <BenchButton name={built.name} onOpen={() => onOpen('instrument')} />}
          {!track.stack && instrumentSettings(track) && instrumentPresets(track.instrument).length > 0 && (
            <PresetPicker name={instrumentName} device={instrumentDevice(track.instrument)} factory={instrumentPresets(track.instrument)} current={instrumentSettings(track)!}
              onApply={(p) => onTrack((t) => applyInstrumentPreset(t, p.settings), 'preset')} />
          )}
          {!track.kind && !track.stack && isSynth(track.instrument) && <IconButton label="Stack instruments" icon={<Icon d="M4 6h12M4 10h12M4 14h12" />}
            onClick={() => onTrack((t) => { if (!isSynth(t.instrument)) return; t.stack = { chains: [{ instrument: t.instrument, ...(t.sound ? { sound: { ...t.sound } } : {}) }] }; })} />}
        </>}>
        <div className="studio-dev-cols">
          {swapNote && <p className="studio-plugin-note" role="status">{swapNote}</p>}
          {plugged && (
            <section className="studio-dev-section studio-dev-col studio-plugin-instrument" aria-label={instrumentName}>
              <PluginBody id={instrumentKey(track.id)} plugin={plugged.plugin} params={plugged.params} info={plugged.info} proposed={proposed} aim={(p) => `plugin:p${p}`}
                onSet={(id, v) => onTrack((t) => { if (t.plugin) { t.plugin.params[String(id)] = v; override(t, `plugin:p${id}`); } }, `plugin:p${id}`)} />
            </section>
          )}
          {track.kind === 'sampler' && <SamplerSection track={track} songPath={songPath} tempo={tempo} onTrack={onTrack} onNotesInOrder={onNotesInOrder} />}
          {/* Every instrument Mobius makes, as a card: its picture, its main settings, and the rest one press deeper. */}
          {own && own.kind === undefined && own.instrument !== 'drums' && own.instrument !== 'device' && (
            <InstrumentCard track={own} songPath={songPath} moved={moved} proposed={proposed} onTrack={onTrack} />
          )}
          {own && own.kind === 'sampler' && sound && base && (
            <section className="studio-dev-section studio-dev-col" data-graph="true" aria-label="Envelope">
              <h4 className="studio-dev-head">How each note swells</h4>
              <EnvelopeGraph label="Envelope shape" value={sound} reset={base}
                proposed={proposed && { attack: proposed.has('sound:attack'), decay: proposed.has('sound:decay'), sustain: proposed.has('sound:sustain'), release: proposed.has('sound:release') }}
                onChange={(env) => setMany({ attack: env.attack, decay: env.decay, sustain: env.sustain, release: env.release }, 'envelope')} />
            </section>
          )}
          {/* An instrument device (Live's Max Instrument): its knobs here, its parts and cables in the Workbench. */}
          {built && (
            <section className="studio-dev-section studio-dev-col" aria-label={built.name}>
              <DeviceKnobs device={built} columns={3} onSet={(part, param, v) => onTrack((t) => { const p = t.instrument === 'device' ? t.device?.parts.find((q) => q.id === part) : undefined; if (p) p[param] = v; }, `device:${part}.${param}`)} />
            </section>
          )}
          {/* A drum kit: its pads to play and choose, the whole kit's settings, and the chosen pad's own one press deeper. */}
          {kit && (
            <SoundCard name={instrumentName} id="instrument"
              picture={(
                <section className="studio-pads" aria-label="Pads">
                  <PadGrid fill label="Drum pads" columns={4} chosen={PAD_BANK.findIndex((d) => d.pitch === pad)} onChoose={(i) => setPad(PAD_BANK[i]!.pitch)}
                    pads={PAD_BANK.map((d, i) => ({ id: String(d.pitch), name: d.name, color: track.color, key: PAD_KEYS[i], shape: drumBars(d.pitch, kit.decay) }))}
                    onPlay={(i, v) => { const d = PAD_BANK[i]!; previewOn(track, d.pitch, v, undefined, padOf(track, d.pitch)); }} />
                </section>
              )}
              rings={KIT_CELLS.map(({ k, name, step, log, help }) => ({ label: name, help, value: kit[k], min: KIT_RANGE[k].lo, max: KIT_RANGE[k].hi, step, scale: log ? 'log' as const : 'linear' as const, origin: k === 'tone' ? undefined : KIT_DEFAULTS[k], reset: KIT_DEFAULTS[k], format: (v: number) => kitText(k, v), proposed: proposed?.has(`kit:${k}`), onChange: (v: number) => setKit(k, v) }))}>
          {/* The chosen pad (Live 12, 25.6), its parts behind tabs so the kit stays one panel high: its own knobs and choke
              group, its voice (the kit's drum or a Drum Synth, 33.1), and a sample in place of either. */}
          {kit && (() => {
            const drum = PADS.find((d) => d.pitch === pad) ?? PADS[0]!;
            const own = padOf(track, drum.pitch);
            const synth = own.synth;
            const setOwn = (fn: (p: DrumPad) => void, tag: string) => onTrack((t) => { const p = { ...padOf(t, drum.pitch) }; fn(p); t.pads = { ...(t.pads ?? {}), [drum.pitch]: p }; }, `pad:${drum.pitch}:${tag}`);
            return (
              <section className="studio-dev-section studio-dev-col studio-pad-detail" data-wide aria-label={`${drum.name} pad`}>
                <div className="studio-pad-detail-head">
                  <h4 className="studio-dev-head">{drum.name}</h4>
                  <Segmented label={`${drum.name} pad`} value={padTab} onChange={setPadTab} choices={[
                    { value: 'pad', label: 'Pad' },
                    { value: 'voice', label: synth ? DS_NAMES[synth.type] : 'Voice' },
                    { value: 'sample', label: own.sample ? 'Sample •' : 'Sample' },
                  ]} />
                </div>
                {padTab === 'pad' && (
                  <div className="studio-pad-tab">
                    <ParamGrid label={`${drum.name} settings`} columns={4}>
                      {PAD_CELLS.map(({ k, name, step, log, format }) => (
                        <Knob key={k} label={name} value={own[k]} min={PAD_RANGE[k].lo} max={PAD_RANGE[k].hi} step={step} scale={log ? 'log' : 'linear'} origin={PAD_DEFAULTS[k]} reset={PAD_DEFAULTS[k]} format={format} help={PAD_HELP[k]}
                          onChange={(v) => onTrack((t) => { t.pads = { ...(t.pads ?? {}), [drum.pitch]: { ...padOf(t, drum.pitch), [k]: v } }; }, `pad:${drum.pitch}:${k}`)} />
                      ))}
                    </ParamGrid>
                    <Select label="Choke" value={String(own.choke ?? 0)} choices={CHOKE_CHOICES}
                      onChange={(v) => setOwn((p) => { const n = Number(v); if (n >= 1) p.choke = n; else delete p.choke; }, 'choke')} />
                  </div>
                )}
                {padTab === 'voice' && (
                  <section className="studio-pad-tab" aria-label="Drum Synth">
                    <div className="studio-dev-selects">
                      <Select label="Voice" value={synth?.type ?? 'kit'} choices={DS_CHOICES}
                        onChange={(v) => setOwn((p) => { if (v === 'kit') delete p.synth; else if (p.synth?.type !== v) p.synth = newDrumSynth(v as DsType); }, 'synth')} />
                      {synth && DS_SWITCHES[synth.type].map((w) => (
                        <Select key={w.k} label={w.name} value={String(synth[w.k] ?? w.def)} choices={w.values.map((x) => ({ value: String(x.value), label: x.label }))}
                          onChange={(v) => setOwn((p) => { const x = w.values.find((c) => String(c.value) === v); if (p.synth && x) p.synth = { ...p.synth, [w.k]: x.value }; }, `synth:${w.k}`)} />
                      ))}
                    </div>
                    {synth && (
                      <ParamGrid label={DS_NAMES[synth.type]} columns={4}>
                        {DS_KNOBS[synth.type].map((n) => {
                          const v = typeof synth[n.k] === 'number' ? (synth[n.k] as number) : n.def;
                          return (
                            <Knob key={n.k} label={n.name} value={v} min={n.lo} max={n.hi} step={n.unit === 'hz' || n.unit === 'st' ? 1 : 0.01} scale={n.unit === 's' || (n.unit === 'hz' && n.hi / n.lo > 4) ? 'log' : 'linear'} origin={n.def} reset={n.def} format={(x) => dsText(n.unit, x)}
                              proposed={proposed?.has(`pad:${drum.pitch}:synth:${n.k}`)} onChange={(x) => setOwn((p) => { if (p.synth) p.synth = { ...p.synth, [n.k]: x }; }, `synth:${n.k}`)} />
                          );
                        })}
                      </ParamGrid>
                    )}
                    <p className="studio-dev-note">{synth ? DS_NOTES[synth.type] : 'The kit’s own drum. Choose a Drum Synth to build this pad’s sound from oscillators and noise.'}</p>
                  </section>
                )}
                {padTab === 'sample' && (
                  <div className="studio-pad-tab">
                    <SampleSlot label={`${drum.name} sample`} songPath={songPath} sample={own.sample}
                      onSample={(next) => onTrack((t) => { const p = { ...padOf(t, drum.pitch) }; if (next) p.sample = next; else delete p.sample; t.pads = { ...(t.pads ?? {}), [drum.pitch]: p }; })} />
                    <p className="studio-dev-note">A sample plays in place of the pad’s voice, tuned by the kit and the pad.</p>
                  </div>
                )}
              </section>
            );
          })()}
            </SoundCard>
          )}
        </div>
      </DeviceFrame>
      {/* The chosen pad's own effects (Live 12, 25.6: each Drum Rack pad holds a chain): what it plays goes through them
          before the track's. */}
      {kit && (() => {
        const drum = PADS.find((d) => d.pitch === pad) ?? PADS[0]!;
        const padFx = padOf(track, drum.pitch).fx ?? [];
        const setPadFx = (fn: (list: Effect[]) => Effect[]) => onTrack((t) => { const p = { ...padOf(t, drum.pitch) }; const next = fn([...(p.fx ?? [])]); if (next.length) p.fx = next; else delete p.fx; t.pads = { ...(t.pads ?? {}), [drum.pitch]: p }; });
        return (
          <section className="studio-fx-chain studio-pad-fx" aria-label={`${drum.name} pad effects`}>
            <h4 className="studio-dev-head studio-pad-fx-head">{`${drum.name} pad`}</h4>
            {padFx.length > 0 && (
              <DeviceChain label={`${drum.name} pad effects`} count={padFx.length}
                onMove={(from, to) => setPadFx((list) => { const [moved] = list.splice(from, 1); if (moved) list.splice(to, 0, moved); return list; })}>
                {padFx.map((e, i) => (
                  <EffectBlock key={e.id} effect={e} at={i} folded={folded.has(`${track.id}:pad${drum.pitch}:${e.id}`)} onFold={fold(`${track.id}:pad${drum.pitch}:${e.id}`)}
                    onChange={(fn, tag) => onTrack((t) => { const x = t.pads?.[drum.pitch]?.fx?.find((f) => f.id === e.id); if (x) fn(x); }, tag ? `pad:${drum.pitch}:${tag}:${e.id}` : undefined)}
                    onRemove={() => setPadFx((list) => list.filter((f) => f.id !== e.id))} />
                ))}
              </DeviceChain>
            )}
            {padFx.length < 8 && <Menu label={`Add effect to ${drum.name}`} entries={EFFECT_KINDS.map((k): MenuEntry => ({ label: EFFECT_NAMES[k], detail: EFFECT_DETAILS[k], run: () => setPadFx((list) => [...list, newEffect(k, freshEffectId({ fx: list }))]) }))}
              trigger={<Button kind="quiet" icon={<Icon d="M10 4.5v11M4.5 10h11" />}>{`Add effect to ${drum.name}`}</Button>} />}
          </section>
        );
      })()}
      {track.stack && <InstrumentStackBlock stack={track.stack} at={0} on={track.instrumentOn !== false} onToggle={(on) => onTrack((t) => { if (on) delete t.instrumentOn; else t.instrumentOn = false; })}
        folded={folded.has(`${track.id}:stack`)} onFold={fold(`${track.id}:stack`)}
        onChange={(fn, tag) => onTrack((t) => { if (t.stack) fn(t.stack); }, tag)}
        onRemove={() => onTrack((t) => { delete t.stack; })} />}
      {/* Then the effects, left to right in the order the sound goes through them. */}
      <section className="studio-fx-chain" aria-label="Effects">
        {fx.length > 0 && (
          <DeviceChain label={`${track.name} effects`} count={fx.length} meter={levelOf ? (i) => (fx[i] ? meter(fx[i]!.id) : null) : undefined}
            onDragOut={(i, e) => { const at = fx[i]; if (!at) return; e.dataTransfer.setData(DEVICE_DRAG, JSON.stringify({ trackId: track.id, effectId: at.id })); e.dataTransfer.effectAllowed = 'copyMove'; }}
            onMove={(from, to) => onTrack((t) => { const list = t.fx ?? []; const [moved] = list.splice(from, 1); if (moved) list.splice(to, 0, moved); })}>
            {fx.map((e, i) => (
              <EffectBlock key={e.id} effect={e} at={i} sources={sources} proposed={proposed} moved={moved} onOpen={e.kind === 'device' || (e.kind !== 'stack' && e.kind !== 'plugin' && builtinDevice(e)) ? () => onOpen?.(e.id) : undefined} folded={folded.has(`${track.id}:${e.id}`)} onFold={fold(`${track.id}:${e.id}`)}
                onChange={(fn, tag) => onTrack((t) => { const x = t.fx?.find((f) => f.id === e.id); if (x) { const before = { ...x }; fn(x); overrideEffect(t, before, x); } }, tag ? `${tag}:${e.id}` : undefined)}
                onRemove={() => onTrack((t) => { t.fx = (t.fx ?? []).filter((f) => f.id !== e.id); if (t.fx.length === 0) delete t.fx; })}
                onEdit={(action) => {
                  // Cut, copy, paste and duplicate (Live 12, 23.2): a paste goes in after the chosen device.
                  if (action === 'copy' || action === 'cut') deviceClipboard.set(e);
                  if (action === 'cut') onTrack((t) => { t.fx = (t.fx ?? []).filter((f) => f.id !== e.id); if (t.fx.length === 0) delete t.fx; });
                  else if (action === 'paste') { const c = deviceClipboard.get(); if (c) onTrack((t) => { pasteEffect(t, c, (t.fx ?? []).findIndex((f) => f.id === e.id)); }); }
                  else if (action === 'duplicate') onTrack((t) => { const at = (t.fx ?? []).findIndex((f) => f.id === e.id); if (at >= 0) pasteEffect(t, t.fx![at]!, at); });
                  // Group into a stack of its own, and Ungroup a stack of one chain (Live 12, 25.2).
                  else if (action === 'group') onTrack((t) => { groupIntoStack(t, e.id); });
                  else if (action === 'ungroup') onTrack((t) => { ungroupStack(t, e.id); });
                }} />
            ))}
          </DeviceChain>
        )}
        <Menu label="Add effect" entries={[...(clipped ? [{ label: `Paste ${effectName(clipped)}`, run: () => onTrack((t) => { pasteEffect(t, clipped); }) } satisfies MenuEntry] : []), ...EFFECT_KINDS.map((k, i): MenuEntry => ({ label: EFFECT_NAMES[k], detail: EFFECT_DETAILS[k], separated: !!clipped && i === 0, run: () => onTrack((t) => { t.fx = [...(t.fx ?? []), newEffect(k, freshEffectId(t))]; }) })),
          { label: 'Stack', detail: 'Chains of effects side by side, with macros', separated: true, run: () => onTrack((t) => { t.fx = [...(t.fx ?? []), newStack(freshEffectId(t))]; }) },
          // Plug-ins found on this computer (docs/design/plugins.md), by maker.
          ...(onAddPlugin ? [...plugins].sort((a, b) => a.vendor.localeCompare(b.vendor) || a.name.localeCompare(b.name)).map((p, i): MenuEntry => ({ label: p.name, detail: p.vendor ? `Plug-in by ${p.vendor}` : 'Plug-in', separated: i === 0,
            run: () => { setPluginNote(null); void onAddPlugin(p).then(setPluginNote); } })) : [])]}
          trigger={<Button kind="quiet" icon={<Icon d="M10 4.5v11M4.5 10h11" />}>Add effect</Button>} />
        {pluginNote && <p className="studio-plugin-note" role="status">{pluginNote}</p>}
      </section>
      {/* Then what moves its settings: LFOs and envelope followers, each mapped to one setting. */}
      <section className="studio-fx-chain studio-mods" aria-label="Modulators">
        {(track.mods ?? []).map((m, i) => {
          const remove = () => onTrack((t) => { t.mods = (t.mods ?? []).filter((_, j) => j !== i); if (t.mods.length === 0) delete t.mods; });
          if (m.kind === 'device') {
            // A control device built in the Workbench: its knobs here, its parts and maps there.
            const set = (fn: (d: DeviceModulator) => void, tag: string) => onTrack((t) => { const x = t.mods?.[i]; if (x?.kind === 'device') fn(x); }, `mod:${tag}:${i}`);
            return (
              <DeviceFrame key={i} className="studio-mod studio-mod-device" title={m.device.name} index={i} onRemove={remove} on={m.on !== false} onToggle={(on) => set((x) => { if (on) delete x.on; else x.on = false; }, 'on')}
                actions={<>{onOpen && <BenchButton name={m.device.name} onOpen={() => onOpen(`mod:${i}`)} />}<IconButton label={`Remove ${m.device.name}`} icon={<Icon d="M6 6l8 8M14 6l-8 8" />} onClick={remove} /></>}>
                <div className="studio-fx-body"><DeviceKnobs device={m.device} onSet={(part, param, v) => set((x) => { const p = x.device.parts.find((q) => q.id === part); if (p) p[param] = v; }, `${part}.${param}`)} /></div>
              </DeviceFrame>
            );
          }
          return (
            <ModBlock key={i} mod={m} at={i} choices={autoChoices(track, returns)}
              onChange={(fn, tag) => onTrack((t) => { const x = t.mods?.[i]; if (x && x.kind !== 'device') fn(x); }, tag ? `${tag}:${i}` : undefined)}
              onRemove={remove} />
          );
        })}
        {(track.mods?.length ?? 0) < 8 && <Menu label="Add modulator" entries={[...(['lfo', 'shaper', 'follow'] as const).map((k): MenuEntry => ({ label: MOD_NAMES[k], detail: MOD_DETAILS[k], run: () => onTrack((t) => { t.mods = [...(t.mods ?? []), k === 'lfo' ? { kind: 'lfo', target: 'volume', amount: 0.25, sync: 4 } : k === 'shaper' ? { kind: 'shaper', target: 'volume', amount: 0.25, sync: 4, points: [{ beat: 0, value: 1 }, { beat: 0.5, value: -1 }] } : { kind: 'follow', target: 'volume', amount: -0.5 }]; }) })),
          { label: 'Control Device', detail: 'Build your own in the Workbench: cycles, steps and drifts that move several settings at once', separated: true,
            run: () => { onTrack((t) => { t.mods = [...(t.mods ?? []), { kind: 'device', device: newControlDevice() }]; }); onOpen?.(`mod:${track.mods?.length ?? 0}`); } }]}
          trigger={<Button kind="quiet" icon={<Icon d="M10 4.5v11M4.5 10h11" />}>Add modulator</Button>} />}
      </section>
      </div>
    </div>
    {/* Live 12's Info View: what the setting under the pointer is and does, and what moves it. */}
    <InfoCorner scope={row} className="studio-dev-info" idle="Point at a setting to see what it does. A ring means something moves it as the song plays." />
    </div>
    </CardPlace.Provider>
  );
}
