import './music-desk.css';
import { useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode, type RefObject } from 'react';
import { IconButton, Knob, Menu, PadGrid, Segmented, type MenuEntry } from '../../ui';
import type { RingProps } from './MusicCard';
import { mainKnobs, pct } from './MusicInstrument';
import { controlRange, controlValue } from './device-format';
import { override, movedSettings } from './music-auto';
import { previewOn } from './music-engine';
import { keyboardOf, keysFrom, setSpace, spaceOf } from './music-foot';
import { applyInstrumentPreset, defaultsOf, instrumentDevice, instrumentPresets, instrumentSettings, matches } from './music-presets';
import { deviceSettingText, kitText, panText } from './music-view';
import { drumBars } from './music-faces';
import { KIT_DEFAULTS, KIT_RANGE, instrumentName as playedName, kitOf, noteName, padOf, type Track } from './song-format';
import { KIT_CELLS } from './editor/blocks';
import { PAD_BANK, PAD_KEYS } from './editor/MusicDevice';
import { footTabs, type Detail } from './editor/deskParts';

/**
 * The foot of the song with the Desk on (docs/design/looks 123, Music): the chosen track's sound as the few knobs that
 * matter with a keyboard to try it on, and one press away its notes, its effects and the mixer.
 */

const SIDE = <svg viewBox="0 0 20 20" aria-hidden="true"><rect x="3.5" y="4.5" width="13" height="11" rx="2" /><path d="M12 4.5v11" /></svg>;
const AWAY = <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5.5 8l4.5 4.5L14.500 8" /></svg>;
const DOWN = <svg viewBox="0 0 12 12" aria-hidden="true"><path d="M3 4.5l3 3 3-3" /></svg>;
export const COMPUTER_KEYS = <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M7.500 5.500v5M10 10.500v4M12.500 5.500v5" /><rect x="3.500" y="5.500" width="13" height="9" rx="1" /></svg>;

/** The foot's width that three octaves need beside the knobs, as in music-desk.css. */
const KEYS_FIT = 820;

/** What a track sounds like now, in a word or two: the preset it matches, else what plays it. */
export function soundName(track: Track): string {
  const now = instrumentSettings(track);
  if (!now || track.kind) return playedName(track);
  const all = instrumentPresets(track.instrument);
  return all.find((p) => matches(now, p, defaultsOf(instrumentDevice(track.instrument))))?.name ?? playedName(track);
}

/** The foot's own row: the chosen track's sound with the others to swap it for, its places, and putting it away. */
export function FootBar({ track, detail, tabs, onDetail, onTrack, onSounds, chips, side, onHide, children }: {
  track: Track; detail: Detail; tabs: readonly Detail[]; onDetail: (to: Detail) => void;
  onTrack: (fn: (t: Track) => void, tag?: string) => void;
  /** Opens the library, to choose from everything there is. */
  onSounds: () => void;
  /** Where the track's devices are listed, while they show. */
  chips?: (el: HTMLElement | null) => void;
  /** Keeps what shows open at the side instead. */
  side?: (() => void) | undefined;
  onHide: () => void;
  children?: ReactNode;
}) {
  const now = instrumentSettings(track), presets = track.kind || track.stack ? [] : instrumentPresets(track.instrument);
  const entries: MenuEntry[] = [
    ...presets.map((p) => ({ label: p.name, checked: !!now && matches(now, p, defaultsOf(instrumentDevice(track.instrument))), run: () => onTrack((t) => applyInstrumentPreset(t, p.settings), 'preset') })),
    { label: 'More sounds…', separated: presets.length > 0, run: onSounds },
    { label: 'Every setting', run: () => onDetail('device') },
  ];
  const sound = soundName(track);
  return (
    <div className="studio-foot-bar">
      <Menu label="Sound" entries={entries} trigger={(
        <button type="button" className="studio-foot-name" title={`${track.name} plays ${sound}: choose another sound`}>
          <span className="studio-foot-mark" aria-hidden="true" />{track.name}{sound !== track.name && <span className="studio-foot-sound">{sound}</span>}{DOWN}
        </button>
      )} />
      {children}
      {chips && <span ref={chips} className="studio-roll-chips" />}
      <span className="studio-gap" />
      <Segmented label="Show" value={detail} choices={footTabs.filter((t) => tabs.includes(t.value))} onChange={onDetail} />
      {side && <IconButton label="Keep open at the side" title="Keep this open at the side, whatever shows here" icon={SIDE} onClick={side} />}
      <IconButton label="Hide" title="Put this away (Ctrl+J brings it back)" icon={AWAY} onClick={onHide} />
    </div>
  );
}

/** The chosen track's sound: its main knobs, then how much room is round it and how loud it is, and keys to try it on. */
export function FootSound({ track, songPath, proposed, onTrack, lit, held, keyboard, onHeard }: {
  track: Track; songPath: string; proposed?: ReadonlySet<string>;
  onTrack: (fn: (t: Track) => void, tag?: string) => void;
  /** The pitches it is playing now, and those held on a keyboard. */
  lit: ReadonlySet<number>; held: ReadonlySet<number>;
  /** Playing it from the computer's own keys. */
  keyboard: { on: boolean; title: string; toggle: () => void; now: ReactNode };
  /** A key was pressed or let go here, for Capture to keep. */
  onHeard: (pitch: number, velocity: number) => void;
}) {
  const moved = useMemo(() => movedSettings(track), [track]);
  const kit = track.kind ? null : kitOf(track);
  const own: RingProps[] = track.kind === 'audio' || track.kind === 'plugin' ? []
    : track.kind === 'sampler' ? (track.sampler ? [
      { label: 'Root', value: track.sampler.root ?? 60, min: 0, max: 127, step: 1, origin: 60, reset: 60, format: (v) => noteName(Math.round(v)), help: 'The note its sample plays at its own pitch on.', onChange: (v) => onTrack((t) => { if (!t.sampler) return; if (Math.round(v) === 60) delete t.sampler.root; else t.sampler.root = Math.round(v); }, 'sampler:root') },
      { label: 'Gain', value: track.sampler.gainDb ?? 0, min: -70, max: 24, step: 0.1, origin: 0, reset: 0, format: (v) => `${v > 0 ? '+' : ''}${v.toFixed(1)} dB`, help: 'How loud its sample is, before anything else.', onChange: (v) => onTrack((t) => { if (!t.sampler) return; if (v === 0) delete t.sampler.gainDb; else t.sampler.gainDb = v; }, 'sampler:gain') },
    ] : [])
    : kit ? KIT_CELLS.map(({ k, name, step, log, help }): RingProps => ({ label: name, help, value: kit[k], min: KIT_RANGE[k].lo, max: KIT_RANGE[k].hi, step, scale: log ? 'log' : 'linear', origin: k === 'tone' ? undefined : KIT_DEFAULTS[k], reset: KIT_DEFAULTS[k], format: (v) => kitText(k, v), proposed: proposed?.has(`kit:${k}`),
      onChange: (v) => onTrack((t) => { if (t.instrument === 'drums') t.kit = { ...(t.kit ?? KIT_DEFAULTS), [k]: v }; }, `kit:${k}`) }))
    : track.instrument === 'device' && track.device ? track.device.controls.slice(0, 4).flatMap((c): RingProps[] => {
      const r = controlRange(track.device!, c);
      return r ? [{ label: c.label, value: controlValue(track.device!, c), min: r.lo, max: r.hi, step: r.step ?? (r.hi - r.lo) / 200, reset: r.start, format: (v) => deviceSettingText(r, v),
        onChange: (v) => onTrack((t) => { const p = t.instrument === 'device' ? t.device?.parts.find((q) => q.id === c.part) : undefined; if (p) p[c.param] = v; }, `device:${c.part}.${c.param}`) }] : [];
    })
    : mainKnobs(track, { songPath, moved, proposed, onTrack });
  const reverb = [...(track.fx ?? [])].reverse().find((e) => e.kind === 'reverb');
  const space: RingProps = { label: 'Space', value: spaceOf(track), min: 0, max: 1, step: 0.01, reset: 0, format: pct, help: 'How much of a room is round it. Turned up, it adds a reverb to the track’s effects.', moved: reverb && moved.get(`fx:${reverb.id}:mix`), proposed: !!reverb && proposed?.has(`fx:${reverb.id}:mix`), onChange: (v) => onTrack((t) => setSpace(t, v), 'space') };
  const knobs: RingProps[] = [...own, space,
    ...(track.kind === 'audio' || track.kind === 'plugin' ? [{ label: 'Pan', value: track.pan, min: -1, max: 1, step: 0.01, reset: 0, format: panText, help: 'Where it stands, left to right.', moved: moved.get('pan'), proposed: proposed?.has('pan'), onChange: (v: number) => onTrack((t) => { t.pan = v; override(t, 'pan'); }, 'pan') }] : []),
    { label: 'Volume', value: track.volume, min: 0, max: 1, step: 0.01, reset: 0.8, format: pct, help: 'How loud the track is.', moved: moved.get('volume'), proposed: proposed?.has('volume'), onChange: (v) => onTrack((t) => { t.volume = v; override(t, 'volume'); }, 'volume') },
  ];
  return (
    <div className="studio-foot-body">
      {track.frozen && <p className="studio-dev-note" role="status">Frozen: this track plays its render. Unfreeze it from its menu to change its sound.</p>}
      <div className="studio-foot-knobs" role="group" aria-label="Main settings" inert={!!track.frozen} data-frozen={track.frozen || undefined}>
        {knobs.map((k) => <Knob key={k.label} {...k} />)}
      </div>
      {track.kind !== 'audio' && (
        <div className="studio-foot-play">
          {kit ? <FootPads track={track} decay={kit.decay} lit={lit} held={held} onHeard={onHeard} /> : <Keys track={track} lit={lit} held={held} onHeard={onHeard} />}
          <span className="studio-foot-keys">
            <IconButton label="Computer keyboard" title={keyboard.title} pressed={keyboard.on} icon={COMPUTER_KEYS} onClick={keyboard.toggle} />
            {keyboard.now}
          </span>
        </div>
      )}
    </div>
  );
}

/** Whether the foot has too little room for all of the keys or pads beside the knobs. */
function useShortFoot(at: RefObject<HTMLDivElement | null>): boolean {
  const [short, setShort] = useState(false);
  useLayoutEffect(() => {
    const body = at.current?.closest('.studio-foot-body');
    if (!body) return;
    const read = () => { if (body.clientWidth > 0) setShort(body.clientWidth <= KEYS_FIT); };
    read();
    const watch = new ResizeObserver(read);
    watch.observe(body);
    return () => watch.disconnect();
  }, [at]);
  return short;
}

/** A kit's sixteen pads, or with less room the eight with its kick, snare, clap and hat. */
function FootPads({ track, decay, lit, held, onHeard }: { track: Track; decay: number; lit: ReadonlySet<number>; held: ReadonlySet<number>; onHeard: (pitch: number, velocity: number) => void }) {
  const [pad, setPad] = useState(-1);
  const at = useRef<HTMLDivElement>(null);
  const first = useShortFoot(at) ? 8 : 0;
  const bank = PAD_BANK.slice(first);
  const pads = useMemo(() => PAD_BANK.slice(first).map((d, i) => ({ id: String(d.pitch), name: d.name, color: track.color, key: PAD_KEYS[first + i], shape: drumBars(d.pitch, decay) })), [track.color, decay, first]);
  return (
    <div ref={at} className="studio-foot-pads">
      <PadGrid fill label="Drum pads" columns={first ? 4 : 8} chosen={pad - first} onChoose={(i) => setPad(first + i)} pads={pads}
        lit={bank.flatMap((d, i) => (lit.has(d.pitch) || held.has(d.pitch) ? [i] : []))}
        onPlay={(i, v) => { const d = bank[i]!; previewOn(track, d.pitch, v, undefined, padOf(track, d.pitch)); onHeard(d.pitch, v); onHeard(d.pitch, 0); }} />
    </div>
  );
}

/** Three octaves of keys, or in a foot with the sounds and Mobius either side of it the one the track plays in, lit by what the track plays. Press one to hear it, lower on the key for louder; the arrow keys go along them. */
function Keys({ track, lit, held, onHeard }: { track: Track; lit: ReadonlySet<number>; held: ReadonlySet<number>; onHeard: (pitch: number, velocity: number) => void }) {
  const row = useRef<HTMLDivElement>(null);
  const octaves = useShortFoot(row) ? 1 : 3;
  const from = useMemo(() => keysFrom(track.clips.flatMap((c) => c.notes).concat((track.slots ?? []).flatMap((c) => c?.notes ?? [])), octaves), [track.clips, track.slots, octaves]);
  const keys = useMemo(() => keyboardOf(from, octaves), [from, octaves]);
  const down = useRef<number | null>(null);
  const [pressed, setPressed] = useState<number | null>(null);
  const lift = () => { if (down.current === null) return; onHeard(down.current, 0); down.current = null; setPressed(null); };
  const press = (pitch: number, velocity: number) => { lift(); down.current = pitch; setPressed(pitch); previewOn(track, pitch, velocity); onHeard(pitch, velocity); };
  const key = (k: { pitch: number; name: string }, black: boolean) => (
    <button key={k.pitch} type="button" className="studio-foot-key" data-pitch={k.pitch} data-black={black || undefined} data-on={(lit.has(k.pitch) || held.has(k.pitch) || pressed === k.pitch) || undefined} aria-label={k.name} title={k.name} tabIndex={k.pitch === from ? 0 : -1}
      onPointerDown={(e: PointerEvent<HTMLButtonElement>) => { if (e.button !== 0) return; const r = e.currentTarget.getBoundingClientRect(); press(k.pitch, 0.4 + 0.6 * Math.min(1, Math.max(0, (e.clientY - r.top) / r.height))); }} onPointerUp={lift} onPointerLeave={lift} onPointerCancel={lift} />
  );
  const go = (e: KeyboardEvent<HTMLDivElement>) => {
    const at = Number((e.target as HTMLElement).dataset.pitch);
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); e.stopPropagation(); row.current?.querySelector<HTMLElement>(`[data-pitch="${at + (e.key === 'ArrowRight' ? 1 : -1)}"]`)?.focus(); return; }
    if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) { e.preventDefault(); e.stopPropagation(); press(at, 0.8); }
  };
  return (
    <div ref={row} className="studio-foot-keyboard" role="group" aria-label={`Keys of ${track.name}`} onKeyDown={go} onKeyUp={(e) => { if (e.key === 'Enter' || e.key === ' ') lift(); }}>
      {keys.map((k) => <span key={k.pitch} className="studio-foot-white">{key(k, false)}{k.black && key(k.black, true)}</span>)}
    </div>
  );
}
