// The blocks in a track's chain: effects, stacks, devices and modulators.
import { type KitSound, type BuiltinModulator, MOD_RANGE, type StackEffect, type InstrumentStack, type InstrumentChain, noteName, MAX_STACK, type StackChain, MAX_VARIATIONS, EFFECT_KINDS, EFFECT_NAMES, newEffect, type Effect } from '../song-format';
import { useState } from 'react';
import { controlRange, controlValue } from '../device-format';
import { shownMacros, canRandomize, randomizeMacros, showMacros, storeVariation, overwriteVariation, renameVariation, launchVariation, duplicateVariation, deleteVariation, renameMacro, invertMap } from '../studio-macros';
import { panText, deviceSettingText } from '../studio-view';
import { type AutoChoice, toLane, fromLane, stackTargets } from '../studio-auto';
import { switchAb, settingsOf, copyAb } from '../studio-ab';
import { effectDevice, FX_PRESETS, applyEffectPreset } from '../studio-presets';
import { PresetPicker } from '../StudioPresets';
import { EFFECT_DETAILS, type SideSource, EffectCard, SidechainSection } from '../StudioEffect';
import { IconButton, DeviceFrame, Select, AutomationLane, Segmented, ParamGrid, Knob, Button, type DeviceEdit, type Moved, Menu, NumberField } from '../../../ui';
import { PluginBlock } from '../StudioPlugin';
import { apartId } from '../../../common/basics/apart-id';
import { Icon } from './parts';
import { INSTRUMENT_CHOICES } from './StudioDevice';


export const KIT_CELLS: readonly { k: keyof KitSound; name: string; step: number; log?: boolean; help: string }[] = [
  { k: 'tune', name: 'Pitch', step: 1, help: 'Every drum up or down together.' }, { k: 'decay', name: 'Length', step: 0.01, log: true, help: 'How long every drum rings.' }, { k: 'tone', name: 'Tone', step: 0.01, help: 'Dark to bright, every drum together.' },
];


/** One effect on the track, as a shared device: on or off, dragged along the chain by its grip, taken off, and its settings. */
export const BENCH_ICON = 'M3.5 6.5h3M13.5 13.5h3M6.5 6.5c4 0 3 7 7 7M6.5 6.5a1.5 1.5 0 1 1 0-.01M13.5 13.5a1.5 1.5 0 1 1 0-.01';
/** The button on an effect's head that opens it up in the Workbench. */
export const BenchButton = ({ name, onOpen }: { name: string; onOpen: () => void }) => <IconButton label={`Open ${name} in Workbench`} title="See its parts and cables" icon={<Icon d={BENCH_ICON} />} onClick={onOpen} />;

export const MOD_NAMES = { lfo: 'LFO', shaper: 'Shaper', follow: 'Envelope Follower' } as const;
export const MOD_DETAILS = { lfo: 'Moves a setting up and down in a repeating shape', shaper: 'Moves a setting along a line you draw, round and round', follow: 'Moves a setting with the track’s own level' } as const;
export const SHAPE_CHOICES = [{ value: 'sine', label: 'Sine' }, { value: 'triangle', label: 'Triangle' }, { value: 'square', label: 'Square' }, { value: 'saw', label: 'Saw up' }, { value: 'ramp', label: 'Saw down' }] as const;
/** An LFO synced to the song: beats for once round, as note values and bars. */
export const SYNC_CHOICES = [{ value: '0.25', label: '1/16' }, { value: '0.5', label: '1/8' }, { value: '1', label: '1/4' }, { value: '2', label: '1/2' }, { value: '4', label: '1 bar' }, { value: '8', label: '2 bars' }, { value: '16', label: '4 bars' }, { value: '32', label: '8 bars' }];
export const RATE_MODES = [{ value: 'sync', label: 'Sync' }, { value: 'hz', label: 'Hz' }] as const;
export const MISSING_TARGET = ' missing';
/** A shaper's line runs -1 to 1 through one round. */
export const SHAPER_RANGE = { lo: -1, hi: 1 } as const;
export const timeText = (v: number) => (v < 1 ? `${Math.round(v * 1000)} ms` : `${v.toFixed(2)} s`);

/**
 * A modulator on the track (Live 12's LFO, Shaper and Envelope Follower devices, mapped to one setting): what it moves, and by
 * how much as a share of that setting's range (saved in the setting's own units), then its own settings.
 */
export function ModBlock({ mod, at, choices, onChange, onRemove }: { mod: BuiltinModulator; at: number; choices: readonly AutoChoice[]; onChange: (fn: (m: BuiltinModulator) => void, tag?: string) => void; onRemove: () => void }) {
  const name = MOD_NAMES[mod.kind];
  const target = choices.find((c) => c.name === mod.target);
  const span = target ? target.hi - target.lo : 1;
  const targets = [...choices.map((c) => ({ value: c.name, label: c.label })), ...(target ? [] : [{ value: MISSING_TARGET, label: 'A setting no longer on the track' }])];
  const pct = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(Math.round(v * 100))}%`;
  const syncs = mod.sync === undefined || SYNC_CHOICES.some((c) => c.value === String(mod.sync)) ? SYNC_CHOICES : [...SYNC_CHOICES, { value: String(mod.sync), label: `${mod.sync} beats` }];
  return (
    <DeviceFrame className="studio-mod" title={name} index={at} onRemove={onRemove} on={mod.on !== false} onToggle={(on) => onChange((m) => { if (on) delete m.on; else m.on = false; })}
      actions={<IconButton label={`Remove ${name}`} icon={<Icon d="M6 6l8 8M14 6l-8 8" />} onClick={onRemove} />}>
      <div className="studio-fx-body">
        <Select label="Moves" value={target ? mod.target : MISSING_TARGET} choices={targets}
          onChange={(v) => { const next = choices.find((c) => c.name === v); if (next) onChange((m) => { const share = m.amount / span; m.target = next.name; m.amount = Math.round(share * (next.hi - next.lo) * 1e4) / 1e4; }, 'mod:target'); }} />
        {mod.kind === 'shaper' && (
          <AutomationLane className="studio-shaper" label={`${name} line`} head={false} points={toLane(mod.points ?? [], SHAPER_RANGE)} beats={1} pxPerBeat={240} grid={1 / 16} beatsPerBar={1} empty={0.5}
            format={(v) => pct(v * 2 - 1)} onChange={(next) => onChange((m) => { m.points = fromLane(next, m.points ?? [], SHAPER_RANGE).map((p) => ({ ...p, beat: Math.min(1, p.beat) })); }, 'mod:points')} />
        )}
        {mod.kind !== 'follow' && <>
          {mod.kind === 'lfo' && <Select label="Shape" value={mod.shape ?? 'sine'} choices={SHAPE_CHOICES} onChange={(v) => onChange((m) => { if (v === 'sine') delete m.shape; else m.shape = v; }, 'mod:shape')} />}
          <Segmented label="Rate in" wide value={mod.sync !== undefined ? 'sync' : 'hz'} choices={RATE_MODES} onChange={(v) => onChange((m) => { if (v === 'sync') m.sync = 4; else delete m.sync; }, 'mod:mode')} />
          {mod.sync !== undefined && <Select label="Rate" value={String(mod.sync)} choices={syncs} onChange={(v) => onChange((m) => { m.sync = Number(v); }, 'mod:sync')} />}
        </>}
        <ParamGrid label={`${name} settings`} columns={3}>
          <Knob label="Amount" value={Math.max(-1, Math.min(1, mod.amount / span))} min={-1} max={1} step={0.01} origin={0} reset={0} format={pct}
            onChange={(v) => onChange((m) => { m.amount = Math.round(v * span * 1e4) / 1e4; }, 'mod:amount')} />
          {mod.kind !== 'follow' && mod.sync === undefined && <Knob label="Rate" value={mod.rate ?? 1} min={MOD_RANGE.rate.lo} max={MOD_RANGE.rate.hi} step={0.01} scale="log" reset={1} format={(v) => `${v < 10 ? v.toFixed(2) : v.toFixed(1)} Hz`}
            onChange={(v) => onChange((m) => { const r = Math.round(v * 100) / 100; if (r === 1) delete m.rate; else m.rate = r; }, 'mod:rate')} />}
          {mod.kind !== 'follow' && <Knob label="Phase" value={mod.phase ?? 0} min={0} max={1} step={1 / 360} reset={0} format={(v) => `${Math.round(v * 360)}°`}
            onChange={(v) => onChange((m) => { const p = Math.round(v * 1e4) / 1e4; if (p === 0) delete m.phase; else m.phase = p; }, 'mod:phase')} />}
          {mod.kind === 'follow' && <>
            <Knob label="Attack" value={mod.attack ?? 0.01} min={MOD_RANGE.attack.lo} max={MOD_RANGE.attack.hi} step={0.001} scale="log" reset={0.01} format={timeText} onChange={(v) => onChange((m) => { m.attack = Math.round(v * 1000) / 1000; }, 'mod:attack')} />
            <Knob label="Release" value={mod.release ?? 0.2} min={MOD_RANGE.release.lo} max={MOD_RANGE.release.hi} step={0.01} scale="log" reset={0.2} format={timeText} onChange={(v) => onChange((m) => { m.release = Math.round(v * 1000) / 1000; }, 'mod:release')} />
          </>}
        </ParamGrid>
      </div>
    </DeviceFrame>
  );
}

/** A new effect's id in a stack: the stack's id and a number, unique across its chains (and never a top-level fxN). */
export const freshInnerId = (s: StackEffect): string => { const used = new Set(s.chains.flatMap((c) => c.fx.map((e) => e.id))); return apartId(`${s.id}-`, 1, used); };
export const dbText = (g: number) => (g <= 0.0001 ? '−∞ dB' : `${20 * Math.log10(g) > 0 ? '+' : ''}${(20 * Math.log10(g)).toFixed(1)} dB`);

/**
 * A stack of effects (Live 12's Audio Effect Rack, manual 25): its macros as knobs, each mapped to settings in its
 * chains between two ends, then its chains side by side, each with its own volume, pan, mute and effects.
 */
/**
 * A track's instrument stack (Live 12 manual, 25; Live's Instrument Rack): chains side by side, each an instrument of
 * its own that plays the notes in its key and velocity zones, through its own volume and pan, in place of the track's.
 */
export function InstrumentStackBlock({ stack, at, on, onToggle, onChange, onRemove, folded, onFold }: {
  stack: InstrumentStack; at: number; on: boolean; onToggle: (on: boolean) => void;
  folded: boolean; onFold: (folded: boolean) => void;
  onChange: (fn: (s: InstrumentStack) => void, tag?: string) => void;
  onRemove: () => void;
}) {
  const setChain = (ci: number, fn: (c: InstrumentChain) => void, tag = '') => onChange((s) => { const c = s.chains[ci]; if (c) fn(c); }, tag);
  /** A zone's end moved: the zone kept in order, and left out once it covers everything again. */
  const zone = (ci: number, which: 'keys' | 'velocities', end: 'low' | 'high', v: number) => setChain(ci, (c) => {
    const [lo, hi] = which === 'keys' ? [0, 127] : [1, 127];
    const z = { low: c[which]?.low ?? lo, high: c[which]?.high ?? hi, [end]: Math.round(v) };
    if (end === 'low') z.high = Math.max(z.high, z.low); else z.low = Math.min(z.low, z.high);
    if (z.low === lo && z.high === hi) delete c[which]; else c[which] = z;
  }, `istack-${which}-${end}:${ci}`);
  return (
    <DeviceFrame className="studio-instrument-stack" title="Instrument Stack" index={at} onRemove={onRemove} on={on} onToggle={onToggle} collapsed={folded} onCollapse={onFold}
      actions={<IconButton label="Remove Instrument Stack" icon={<Icon d="M6 6l8 8M14 6l-8 8" />} onClick={onRemove} />}>
      <div className="studio-fx-body">
        <p className="studio-fx-about">Each note plays on every chain whose keys and velocities hold it, in place of the track&rsquo;s instrument.</p>
        <div className="studio-stack-chains" role="list" aria-label="Instrument chains">
          {stack.chains.map((c, ci) => {
            const name = `Chain ${ci + 1}`;
            return (
              <section key={ci} className="studio-stack-chain" role="listitem" aria-label={name} data-muted={c.muted || undefined}>
                <div className="studio-stack-chain-head">
                  <span className="studio-dev-head">{name}</span>
                  <IconButton label={`Mute ${name}`} pressed={!!c.muted} icon={<span aria-hidden="true">M</span>} onClick={() => setChain(ci, (x) => { if (x.muted) delete x.muted; else x.muted = true; })} />
                  {stack.chains.length > 1 && <IconButton label={`Remove ${name}`} icon={<Icon d="M6 6l8 8M14 6l-8 8" />} onClick={() => onChange((s) => { s.chains.splice(ci, 1); })} />}
                </div>
                <Select label={`${name} instrument`} value={c.instrument} choices={INSTRUMENT_CHOICES.filter((i) => (i.value !== 'drums' && i.value !== 'recorded') || c.instrument === i.value)}
                  onChange={(i) => setChain(ci, (x) => { x.instrument = i; delete x.sound; }, `istack-inst:${ci}`)} />
                <ParamGrid label={`${name} zones`} columns={2}>
                  <Knob label="Key low" value={c.keys?.low ?? 0} min={0} max={127} step={1} reset={0} format={(v) => noteName(Math.round(v))} onChange={(v) => zone(ci, 'keys', 'low', v)} />
                  <Knob label="Key high" value={c.keys?.high ?? 127} min={0} max={127} step={1} reset={127} format={(v) => noteName(Math.round(v))} onChange={(v) => zone(ci, 'keys', 'high', v)} />
                  <Knob label="Velocity low" value={c.velocities?.low ?? 1} min={1} max={127} step={1} reset={1} format={(v) => String(Math.round(v))} onChange={(v) => zone(ci, 'velocities', 'low', v)} />
                  <Knob label="Velocity high" value={c.velocities?.high ?? 127} min={1} max={127} step={1} reset={127} format={(v) => String(Math.round(v))} onChange={(v) => zone(ci, 'velocities', 'high', v)} />
                </ParamGrid>
                <ParamGrid label={`${name} mix`} columns={2}>
                  <Knob label="Volume" value={c.volume ?? 1} min={0} max={2} step={0.01} reset={1} format={dbText} onChange={(v) => setChain(ci, (x) => { const g = Math.round(v * 1000) / 1000; if (g === 1) delete x.volume; else x.volume = g; }, `istack-vol:${ci}`)} />
                  <Knob label="Pan" value={c.pan ?? 0} min={-1} max={1} step={0.01} origin={0} reset={0} format={panText} onChange={(v) => setChain(ci, (x) => { const p = Math.round(v * 100) / 100; if (p === 0) delete x.pan; else x.pan = p; }, `istack-pan:${ci}`)} />
                </ParamGrid>
              </section>
            );
          })}
          {stack.chains.length < MAX_STACK && <Button kind="quiet" icon={<Icon d="M10 4.5v11M4.5 10h11" />} onClick={() => onChange((s) => { s.chains = [...s.chains, { instrument: 'piano' }]; })}>Add chain</Button>}
        </div>
      </div>
    </DeviceFrame>
  );
}

export function StackBlock({ effect, at, onChange, onRemove, onEdit, folded, onFold }: {
  onEdit?: (action: DeviceEdit) => void;
  effect: StackEffect; at: number;
  folded: boolean; onFold: (folded: boolean) => void;
  onChange: (fn: (e: StackEffect) => void, tag?: string) => void;
  onRemove: () => void;
}) {
  const targets = stackTargets(effect);
  // The settings its macros move: green rings on them inside the stack (Live 12, 25.7).
  const macroMoved = new Map<string, Moved>(effect.macros.flatMap((m) => m.maps.map((x): [string, Moved] => [x.target, 'macro'])));
  const labelOf = (t: string) => targets.find((x) => x.target === t)?.label ?? 'A setting no longer in the stack';
  const toggleMap = (k: number, t: { target: string; lo: number; hi: number }) => onChange((s) => {
    const m = s.macros[k];
    if (!m) return;
    m.maps = m.maps.some((x) => x.target === t.target) ? m.maps.filter((x) => x.target !== t.target) : [...m.maps, { target: t.target, min: t.lo, max: t.hi }];
  }, `stack-map:${k}`);
  const setChain = (ci: number, fn: (c: StackChain) => void, tag = '') => onChange((s) => { const c = s.chains[ci]; if (c) fn(c); }, tag);
  // A macro or variation being renamed in place, and whether the variations show (25.7.3).
  const [naming, setNaming] = useState<{ what: 'macro' | 'variation'; i: number } | null>(null);
  const [variationsShown, setVariationsShown] = useState(() => !!effect.variations?.length);
  const shown = shownMacros(effect);
  const macroName = (k: number) => effect.macros[k]?.name ?? `Macro ${k + 1}`;
  const nameField = (label: string, was: string, done: (v: string) => void) => (
    <input className="studio-macro-name" aria-label={label} defaultValue={was} maxLength={40} autoFocus
      onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') e.currentTarget.blur(); else if (e.key === 'Escape') { e.currentTarget.value = was; e.currentTarget.blur(); } }}
      onBlur={(e) => { const v = e.currentTarget.value; setNaming(null); if (v.trim() && v.trim() !== was) done(v); }} />
  );
  return (
    <DeviceFrame className="studio-fx studio-fx-stack" title="Stack" index={at} onRemove={onRemove} onEdit={onEdit} on={effect.on} onToggle={(on) => onChange((e) => { e.on = on; })} collapsed={folded} onCollapse={onFold}
      actions={<>
        <Button kind="quiet" className="studio-macro-rand" disabled={!canRandomize(effect)} title={canRandomize(effect) ? 'Rand: every mapped macro to a random value, except those left out of it' : 'Rand moves mapped macros: map one first'} onClick={() => onChange((s) => { randomizeMacros(s); })}>Rand</Button>
        <IconButton label="Macro variations" pressed={variationsShown} icon={<Icon d="M4 5h12M4 10h12M4 15h7" />} onClick={() => setVariationsShown((v) => !v)} />
        <IconButton label="Show fewer macros" disabled={shown <= 1} icon={<Icon d="M5 10h10" />} onClick={() => onChange((s) => { showMacros(s, shownMacros(s) - 1); }, 'stack-shown')} />
        <IconButton label="Show more macros" disabled={shown >= MAX_STACK} icon={<Icon d="M10 5v10M5 10h10" />} onClick={() => onChange((s) => { showMacros(s, shownMacros(s) + 1); }, 'stack-shown')} />
        <IconButton label="Remove stack" icon={<Icon d="M6 6l8 8M14 6l-8 8" />} onClick={onRemove} />
      </>}>
      <div className="studio-fx-body">
        {variationsShown && (
          <div className="studio-variations" role="list" aria-label="Macro variations">
            <Button kind="quiet" icon={<Icon d="M10 4.5v11M4.5 10h11" />} disabled={(effect.variations?.length ?? 0) >= MAX_VARIATIONS} title="Keep the macros as they are now as a new variation" onClick={() => onChange((s) => { storeVariation(s); })}>New</Button>
            {(effect.variations ?? []).map((v, i) => (
              <div key={i} className="studio-variation" role="listitem" aria-label={v.name}>
                <IconButton label={`Overwrite ${v.name}`} title={`Overwrite ${v.name} with the macros as they are now`} icon={<Icon d="M10 4v8M6.5 8.5L10 12l3.5-3.5M5 15.5h10" />} onClick={() => onChange((s) => { overwriteVariation(s, i); })} />
                {naming?.what === 'variation' && naming.i === i
                  ? nameField('Variation name', v.name, (name) => onChange((s) => { renameVariation(s, i, name); }))
                  : <Button kind="quiet" className="studio-variation-launch" title={`Launch ${v.name}: its macros, except those left out of variations`} onClick={() => onChange((s) => { launchVariation(s, i); })}>{v.name}</Button>}
                <Menu label={`${v.name} options`} entries={[
                  { label: 'Rename', keys: 'F2', run: () => setNaming({ what: 'variation', i }) },
                  { label: 'Duplicate', disabled: (effect.variations?.length ?? 0) >= MAX_VARIATIONS, run: () => onChange((s) => { duplicateVariation(s, i); }) },
                  { label: 'Delete', separated: true, run: () => onChange((s) => { deleteVariation(s, i); }) },
                ]} trigger={<button type="button" className="ui-icon-button" aria-label={`${v.name} options`}><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 8h.01M8 8h.01M12.5 8h.01" /></svg></button>} />
              </div>
            ))}
            {!effect.variations?.length && <span className="studio-none">New keeps the macros as they are, to come back to.</span>}
          </div>
        )}
        <ParamGrid label="Stack macros" columns={4}>
          {effect.macros.slice(0, shown).map((m, k) => (
            <div key={k} className="studio-macro" data-left-out={m.noRand || m.noVary || undefined}>
              {naming?.what === 'macro' && naming.i === k
                ? nameField('Macro name', macroName(k), (name) => onChange((s) => { renameMacro(s, k, name); }))
                : <Knob label={macroName(k)} value={m.value} min={0} max={1} step={0.01} reset={0} format={(v) => `${Math.round(v * 100)}%`}
                  onChange={(v) => onChange((s) => { const x = s.macros[k]; if (x) x.value = Math.round(v * 1000) / 1000; }, `stack-macro:${k}`)} />}
              <Menu label={`Map ${macroName(k)}`} entries={[
                ...(targets.length ? targets.map((t) => ({ label: t.label, checked: m.maps.some((x) => x.target === t.target), run: () => toggleMap(k, t) })) : [{ label: 'Add an effect to a chain first', disabled: true, run: () => {} }]),
                { label: 'Rename', separated: true, run: () => setNaming({ what: 'macro', i: k }) },
                { label: 'Exclude from Rand', checked: !!m.noRand, run: () => onChange((s) => { const x = s.macros[k]; if (!x) return; if (x.noRand) delete x.noRand; else x.noRand = true; }) },
                { label: 'Exclude from Variations', checked: !!m.noVary, run: () => onChange((s) => { const x = s.macros[k]; if (!x) return; if (x.noVary) delete x.noVary; else x.noVary = true; }) },
              ]}
                trigger={<Button kind="quiet" className="studio-macro-map">{m.maps.length ? `${m.maps.length} mapped` : 'Map'}</Button>} />
            </div>
          ))}
        </ParamGrid>
        {effect.macros.some((m) => m.maps.length) && (
          <ul className="studio-macro-maps" aria-label="Macro mappings">
            {effect.macros.flatMap((m, k) => m.maps.map((x, j) => (
              <li key={`${k}:${x.target}`}>
                <span>{m.name ?? `Macro ${k + 1}`} → {labelOf(x.target)}</span>
                <NumberField label="From" value={x.min} min={-1e6} max={1e6} step={0.01} decimals={2} width={5} onChange={(v) => onChange((s) => { const y = s.macros[k]?.maps[j]; if (y) y.min = v; }, `stack-min:${k}:${j}`)} />
                <NumberField label="To" value={x.max} min={-1e6} max={1e6} step={0.01} decimals={2} width={5} onChange={(v) => onChange((s) => { const y = s.macros[k]?.maps[j]; if (y) y.max = v; }, `stack-max:${k}:${j}`)} />
                <IconButton label={`Invert range of ${labelOf(x.target)}`} pressed={x.min > x.max} icon={<Icon d="M6 4v12M6 16l-2.5-2.5M6 16l2.5-2.5M14 16V4M14 4l-2.5 2.5M14 4l2.5 2.5" />} onClick={() => onChange((s) => { invertMap(s, k, j); })} />
                <IconButton label={`Unmap ${labelOf(x.target)}`} icon={<Icon d="M6 6l8 8M14 6l-8 8" />} onClick={() => onChange((s) => { const y = s.macros[k]; if (y) y.maps = y.maps.filter((_, n) => n !== j); })} />
              </li>
            )))}
          </ul>
        )}
        <div className="studio-stack-chains" role="list" aria-label="Stack chains">
          {effect.chains.map((c, ci) => {
            const name = c.name ?? `Chain ${ci + 1}`;
            return (
              <section key={ci} className="studio-stack-chain" role="listitem" aria-label={name} data-muted={c.muted || undefined}>
                <div className="studio-stack-chain-head">
                  <span className="studio-dev-head">{name}</span>
                  <IconButton label={`Mute ${name}`} pressed={!!c.muted} icon={<span aria-hidden="true">M</span>} onClick={() => setChain(ci, (x) => { if (x.muted) delete x.muted; else x.muted = true; })} />
                  {effect.chains.length > 1 && <IconButton label={`Remove ${name}`} icon={<Icon d="M6 6l8 8M14 6l-8 8" />} onClick={() => onChange((s) => { s.chains.splice(ci, 1); })} />}
                </div>
                <ParamGrid label={`${name} mix`} columns={2}>
                  <Knob label="Volume" value={c.volume ?? 1} min={0} max={2} step={0.01} reset={1} format={dbText} onChange={(v) => setChain(ci, (x) => { const g = Math.round(v * 1000) / 1000; if (g === 1) delete x.volume; else x.volume = g; }, `stack-vol:${ci}`)} />
                  <Knob label="Pan" value={c.pan ?? 0} min={-1} max={1} step={0.01} origin={0} reset={0} format={panText} onChange={(v) => setChain(ci, (x) => { const p = Math.round(v * 100) / 100; if (p === 0) delete x.pan; else x.pan = p; }, `stack-pan:${ci}`)} />
                </ParamGrid>
                {c.fx.map((e, i) => (
                  <EffectBlock key={e.id} effect={e} at={i} folded={false} onFold={() => {}} moved={macroMoved}
                    onChange={(fn, tag) => setChain(ci, (x) => { const y = x.fx.find((f) => f.id === e.id); if (y) fn(y); }, tag ? `${tag}:${e.id}` : '')}
                    onRemove={() => onChange((s) => {
                      const x = s.chains[ci];
                      if (!x) return;
                      x.fx = x.fx.filter((f) => f.id !== e.id);
                      // A macro mapped to a setting of the effect taken out lets it go.
                      for (const m of s.macros) m.maps = m.maps.filter((y) => !y.target.startsWith(`fx:${e.id}:`));
                    })} />
                ))}
                {c.fx.length < 8 && <Menu label={`Add effect to ${name}`} entries={EFFECT_KINDS.map((k) => ({ label: EFFECT_NAMES[k], detail: EFFECT_DETAILS[k], run: () => onChange((s) => { const x = s.chains[ci]; if (x) x.fx = [...x.fx, newEffect(k, freshInnerId(s))]; }) }))}
                  trigger={<Button kind="quiet" icon={<Icon d="M10 4.5v11M4.5 10h11" />}>Add effect</Button>} />}
              </section>
            );
          })}
          {effect.chains.length < MAX_STACK && <Button kind="quiet" icon={<Icon d="M10 4.5v11M4.5 10h11" />} onClick={() => onChange((s) => { s.chains = [...s.chains, { fx: [] }]; })}>Add chain</Button>}
        </div>
      </div>
    </DeviceFrame>
  );
}

/**
 * A device's A/B states (Live 12, 23.2.2): the letter shown switches to the other (P on a chosen title does too). Copying
 * the shown state into the other is in the device's presets.
 */
export function AbSwitch({ name, b, onSwitch }: { name: string; b: boolean; onSwitch: () => void }) {
  const [shown, other] = b ? ['B', 'A'] : ['A', 'B'];
  return <button type="button" className="studio-ab-switch" aria-label={`${name}: showing ${shown}, switch to ${other}`} title={`Switch to ${other} (P)`} data-b={b || undefined} onClick={onSwitch}>{shown}</button>;
}

export function EffectBlock({ effect, at, onChange, onRemove, onEdit, onOpen, folded, onFold, proposed, moved, sources = [] }: {
  effect: Effect; at: number;
  /** What moves its settings as the song plays, by `fx:<id>:<setting>`: rings on those knobs. */
  moved?: ReadonlyMap<string, Moved>;
  /** The tracks that can key its compressors (sidechain). */
  sources?: readonly SideSource[];
  /** Opens the effect in the Workbench (none inside a stack). */
  onOpen?: () => void;
  /** What Mobius changed on this effect and nobody has kept yet: `fx:<id>` for the whole effect, `fx:<id>:<setting>`. */
  proposed?: ReadonlySet<string>;
  folded: boolean; onFold: (folded: boolean) => void;
  onChange: (fn: (e: Effect) => void, tag?: string) => void;
  onRemove: () => void;
  onEdit?: (action: DeviceEdit) => void;
}) {
  if (effect.kind === 'stack') return <StackBlock effect={effect} at={at} folded={folded} onFold={onFold} onRemove={onRemove} onEdit={onEdit} onChange={(fn, tag) => onChange((e) => { if (e.kind === 'stack') fn(e); }, tag)} />;
  if (effect.kind === 'plugin') return <PluginBlock effect={effect} at={at} folded={folded} onFold={onFold} onChange={onChange} onRemove={onRemove} onEdit={onEdit} proposed={proposed} />;
  if (effect.kind === 'device') return <DeviceBlock effect={effect} at={at} sources={sources} moved={moved} onChange={onChange} onRemove={onRemove} onEdit={onEdit} onOpen={onOpen} folded={folded} onFold={onFold} proposed={proposed} />;
  const name = EFFECT_NAMES[effect.kind];
  return (
    <DeviceFrame className={`studio-fx studio-fx-${effect.kind}`} title={name} help={EFFECT_DETAILS[effect.kind]} index={at} onRemove={onRemove} onEdit={onEdit} on={effect.on} proposed={proposed?.has(`fx:${effect.id}`)} onToggle={(on) => onChange((e) => { e.on = on; })} collapsed={folded} onCollapse={onFold}
      onCompare={() => onChange(switchAb, 'ab')}
      actions={<><AbSwitch name={name} b={!!effect.b} onSwitch={() => onChange(switchAb, 'ab')} />
        <PresetPicker name={name} device={effectDevice(effect.kind)} factory={FX_PRESETS[effect.kind]} current={settingsOf(effect)} onApply={(p) => onChange((e) => applyEffectPreset(e, p.settings), 'preset')}>
          <button type="button" className="ui-popover-link" onClick={() => onChange(copyAb, 'ab-copy')}><span>Copy {effect.b ? 'B to A' : 'A to B'}</span></button>
        </PresetPicker>{onOpen && <BenchButton name={name} onOpen={onOpen} />}<span className="studio-dev-more"><IconButton label={`Remove ${name}`} icon={<Icon d="M6 6l8 8M14 6l-8 8" />} onClick={onRemove} /></span></>}>
      <EffectCard effect={effect} sources={sources} moved={moved} proposed={proposed} onChange={onChange} />
    </DeviceFrame>
  );
}

/** A song's own device on the track: its name, what it is for, and the knobs its file names as controls. */
export function DeviceBlock({ effect, at, onChange, onRemove, onEdit, onOpen, folded, onFold, proposed, moved, sources = [] }: {
  effect: Extract<Effect, { kind: 'device' }>; at: number; proposed?: ReadonlySet<string>; moved?: ReadonlyMap<string, Moved>; sources?: readonly SideSource[];
  onOpen?: () => void;
  folded: boolean; onFold: (folded: boolean) => void;
  onChange: (fn: (e: Effect) => void, tag?: string) => void;
  onRemove: () => void;
  onEdit?: (action: DeviceEdit) => void;
}) {
  const { device } = effect;
  return (
    <DeviceFrame className="studio-fx studio-fx-device" title={device.name} help={device.about} index={at} onRemove={onRemove} onEdit={onEdit} on={effect.on} proposed={proposed?.has(`fx:${effect.id}`)} onToggle={(on) => onChange((e) => { e.on = on; })} collapsed={folded} onCollapse={onFold}
      actions={<>{onOpen && <BenchButton name={device.name} onOpen={onOpen} />}<IconButton label={`Remove ${device.name}`} icon={<Icon d="M6 6l8 8M14 6l-8 8" />} onClick={onRemove} /></>}>
      <div className="studio-fx-body">
        {device.about && <p className="studio-fx-about">{device.about}</p>}
        {device.controls.length > 0 && <ParamGrid label={`${device.name} controls`} columns={4}>
          {device.controls.map((c) => {
            const r = controlRange(device, c);
            if (!r) return null;
            const key = `${c.part}.${c.param}`;
            return <Knob key={key} label={c.label} value={controlValue(device, c)} min={r.lo} max={r.hi} step={(r.hi - r.lo) / 200} scale={r.unit === 'Hz' ? 'log' : 'linear'} reset={r.start} format={(v) => deviceSettingText(r, v)} moved={moved?.get(`fx:${effect.id}:${key}`)} proposed={proposed?.has(`fx:${effect.id}:${key}`)}
              onChange={(v) => onChange((e) => { if (e.kind !== 'device') return; const part = e.device.parts.find((p) => p.id === c.part); if (part) part[c.param] = v; }, `fx:${key}`)} />;
          })}
        </ParamGrid>}
        {device.parts.some((p) => p.kind === 'compressor') && <SidechainSection effect={effect} name={device.name} sources={sources} onChange={onChange} />}
      </div>
    </DeviceFrame>
  );
}
