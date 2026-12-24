import { createPortal } from 'react-dom';
import { EXPORT_FORMAT, EXPORT_FORMATS, type ExportFormat } from './studio-export';
import { cropClip, duplicateLoop, flattenTrack, splitClip } from './studio-clip-edit';
import { newClipId } from './song-format';
import { MAX_MIDI_BYTES, addMidiTracks, readMidiFile, songToMidi } from './studio-midi-file';
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type DragEvent as ReactDragEvent, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { newItemIn, type SidebarWords } from './NotesSidebar';
import { EmptyState } from './EmptyState';
import { EXAMPLE_LABEL, exampleStart } from './examples';
import { controlRange, controlValue, newControlDevice, newInstrumentDevice, type Device } from './device-format';
import { ANALOG_DEFAULTS, ANALOG_RANGE, analogOf, type AnalogKnob, type AnalogSound, type AnalogWave, FOLLOW_ACTIONS, FOLLOW_DEFAULT, FOLLOW_NAMES, type Follow, MAIN_VOLUME, heard as isHeard, type GroupTrack, barBeats, meterOf, SIGNATURE_UNITS, isSynth, stringOf, STRING_DEFAULTS, STRING_RANGE, type Exciter, type StringSound, malletOf, MALLET_DEFAULTS, MALLET_RANGE, type MalletSound, type Resonator, recordedOf, instrumentName as playedName, RECORDED, RECORDED_DEFAULTS, RECORDED_KEYS, RECORDED_NAMES, RECORDED_RANGE, RECORDED_RELEASE, type RecordedName, type RecordedSound, electricOf, ELECTRIC_DEFAULTS, ELECTRIC_RANGE, type ElectricSound, type Fork, wavetableOf, WAVETABLE_DEFAULTS, WAVETABLE_RANGE, type WavetableSound, type WavetableKnob, fmOf, FM_ALGORITHMS, FM_DEFAULTS, FM_OPERATOR_RANGE, FM_RANGE, type FmOperator, type FmSound, GRAIN_DEFAULTS, GRAIN_RANGE, type GrainSettings, TABLES, TABLE_NAMES, MAX_UNLINKED, builtinDevice, EFFECT_WORDS, VIBRATO_START, type ChorusMode, type EchoFlag, BEATS_PER_BAR, CLIP_BARS, MAX_SCENES, METRONOME_VOLUME, sceneCount, type Clip, COLOUR_NAMES, DRUMS, PADS, drumName, drumRows, INSTRUMENTS, INSTRUMENT_NAMES, KEYS, KIT_DEFAULTS, EFFECT_KINDS, EFFECT_NAMES, EFFECT_PARAMS, freshEffectId, newEffect, type Effect, type EffectKind, KIT_RANGE, kitOf, PAD_DEFAULTS, PAD_RANGE, padOf, DS_TYPES, DS_NAMES, DS_KNOBS, DS_SWITCHES, MAX_CHOKE, newDrumSynth, type DsType, type DsUnit, type DrumPad, type PadSetting, type SamplerSound, type StackEffect, type PluginEffect, type StackChain, type InstrumentStack, type InstrumentChain, MAX_STACK, MAX_VARIATIONS, newStack, type BuiltinModulator, type DeviceModulator, MOD_RANGE, type ReturnTrack, ownLength, type Sidechain, type SideEq, SIDE_EQ_RANGE, SIDECHAIN_GAIN, TRACK_COLOURS, nextColour, SOUND_DEFAULTS, SOUND_RANGE, changedTracks, freshTrackId, keyPitches, noteName, noteWord, parseSong, putNotes, playedNotes, firstPass, soundOf, trackNotes, writeSong, type ArrangeClip, type ClipAudio, type ExpressionName, MAX_EXPRESSION_POINTS, type Instrument, type Song, type SongNote, type KitSound, type Sound, type Take, type Track, type TrackColour } from './song-format';
import type { CSSProperties } from 'react';
import { ClipWave, loadPeaks } from './studio-wave';
import { AudioClipDetail } from './studio-audio-clip';
import { layerTrack, type LayerKind } from './studio-pitch';
import { CONVERSIONS, converted, type Conversion } from './studio-convert';
import { addStemTracks, stretchOf, type MadeStem } from './studio-stems';
import { StudioStems } from './StudioStems';
import { StudioVoice } from './StudioVoice';
import { StudioSing } from './StudioSing';
import { addSungTrack, singNotes } from './studio-sing';
import { copyTime, cutTime, deleteTime, duplicateTime, insertSilence, pasteTime, type TimePiece } from './studio-time';
import { addTake, compFrom, forEngine, keepNotesTake, keepTake, loopPasses, removeTake, renameTake, swapComp } from './studio-takes';
import { addVoiceTrack, voiceSources, type VoiceSource } from './studio-voice';
import type { Tune } from './song-format';
import { SAMPLE_DRAG, SampleSlot, sampleName, withFile } from './StudioSample';
import { pressKey, soundInputs, chooseInput, armKeys, armInputs, countIn, engineReady, loadSong, onTake, play, recordInput, takeClip, type ArmHeard, playSession, previewOn, watchDevice, meterChain, type Player, type SessionPlayer, type SessionPlaying, type SessionQueued } from './studio-engine';
import { SessionGrid } from './StudioSession';
import { DeviceKnobs, MidiEffectsChain } from './StudioMidiEffects';
import { MAX_SHOWN, focusOn, loopedNotes, toggleShown } from './studio-multiclip';
import { SliceControls } from './StudioSlices';
import { Heard, PHRASE_GAP_BARS, capturedClip, lastPhrase } from './studio-capture';
import { audioTakeClip, finishSessionTake, recordsAudio, recordsIntoSlots, recordsNotes, sessionRecordTarget, startSessionTake, takeNote, type SessionTake } from './studio-session-record';
import { hearMove, playedLines, withPlayed, type PlayedLines, type PlayedMove } from './studio-played-expression';
import { DEVICE_DRAG, LIBRARY_DRAG, deviceClipboard, dropLibraryItem, libraryItem, moveDevice, pasteEffect, putInstrument, readDeviceDrag } from './studio-device-drops';
import { FINISHES, FINISH_PEAK, FINISH_RELEASE, applyBalance, applyFinish, balanceParts, lufsText, readyToFinish } from './studio-mix';
import { buildSong, cannotBuild, songBars, type SongSize } from './studio-build';
import { addLocator, locatorName, loopToNext, moveLocator, nextLocator, previousLocator, removeLocator, renameLocator } from './studio-locators';
import { CLIP_DRAG, consolidateToScene, copyToSession, hearJam, moveSlot, placeInArrange, startJam, writeJam, type Jam } from './studio-moves';
import { StudioLibrary } from './StudioLibrary';
import { StudioMixer } from './StudioMixer';
import { StudioGrooves } from './StudioGrooves';
import { StudioMidiMap } from './StudioMidiMap';
import { addMapping, applyControl } from './studio-midimap';
import { StudioGenerate } from './StudioGenerate';
import { addGroove, commitGroove, extractGroove } from './studio-groove';
import { applyScene, sceneFollowAsk, sceneFollowTarget, sceneSettingsOf, setSceneSetting } from './studio-scenes';
import { deleteGroup, groupRows, groupTracks, leaveGroup, soloInside, tracksIn, ungroup } from './studio-groups';
import { DEVICES_CHANGED, type LibraryItem } from './studio-library';
import { TEMPLATES, applyTemplate, applyOwnTemplate, deleteOwnTemplate, readOwnTemplates, saveOwnTemplate, OWN_TEMPLATES_KEY, type OwnTemplate } from './studio-templates';
import { canRandomize, deleteVariation, duplicateVariation, groupIntoStack, invertMap, launchVariation, overwriteVariation, randomizeMacros, renameMacro, renameVariation, showMacros, shownMacros, storeVariation, ungroupStack } from './studio-macros';
import { runTransform, type ArpStyle, type TransformId, type TransformSettings } from './note-transform';
import { StudioTransform, loadTransformSettings } from './StudioTransform';
import { makeClipOf, putPart, putRework, type MakeArrange } from './studio-make';
import { StudioWorkbench } from './StudioBench';
import { effectName, recordOver, setClipFades, duplicateClip as duplicateArrange, followScroll, moveClip, resizeClip, toggleClipLoop, setClipLoop, scaleClipLoop, GRIDS, deviceSettingText, notesDiffer, soundChanges, recordedNote, joinNotes, splitNotes, keyboardDrum, keyboardPitch, nudgeKeyVelocity, spellIn, scaleRows, stepOctave, addNote, clipsOf, stepCells, effectText, eqBands, eqFromBand, type EqEffect, cycleOf, duplicateNotes, nudgeVelocity, isBlack, moveNotes, notesIn, pasteNotes, position, removeNotes, setVelocity, setChance, setWord, setRowStep, setRowStepExtra, setRowLength, ROW_LENGTH_MIN, stepsPerBar, stepMark, stepNotes, snap, soundText, kitText, panText, stretchNotes, type Cycle, type Picked } from './studio-view';
import { secondsAt, setTempoLine, tempoAt, tempoChanges, tempoLine, TEMPO_MAX, TEMPO_MIN } from './studio-tempo';
import { type AutoChoice, stackTargets, autoChoices, envelopeChoices, fromLane, KnobRecorder, laneEmpty, override, overrideEffect, reEnable, setAuto, setEnvelope, setUnlinked, toLane, movedSettings } from './studio-auto';
import { effectHelp, PAD_HELP, TRACK_HELP } from './studio-help';
import { Mark, markOf, playedBy } from './StudioMarks';
import { followKey, midiEffectName } from './midi-effects';
import { ROLL_FOLDS, foldedRows, type RollFold } from './studio-fold';
import { DeviceOverview, type OverviewDevice } from './StudioDeviceOverview';
import { useChainMeters } from './StudioChainMeters';
import { copyAb, settingsOf, switchAb } from './studio-ab';
import { applyEffectPreset, applyInstrumentPreset, effectDevice, FX_PRESETS, instrumentDevice, instrumentPresets, instrumentSettings } from './studio-presets';
import { PresetPicker } from './StudioPresets';
import { AppSidebar, Button, Confirm, PadGrid, StepGrid, DeviceChain, DeviceFrame, Knob, EqGraph, EnvelopeGraph, FilterGraph, IconButton, Menu, NumberField, Segmented, Swatches, Switch, PanelLayout, ParamCell, Readout, ParamGrid, Select, SidebarRow, SidebarSearch, SidebarSection, Slider, TapTempo, TOOL_ICONS, ToolbarControls, ToolbarItem, ToolbarUndoFrom, Transport, useOneBar, useToolbarTabs, UndoToast, useKeyboardClaim, AutomationLane, laneValueAt, LINE_SHAPES, LINE_SHAPE_NAMES, replaceStretch, shapePoints, simplify, takeStretch, type AutomationPoint, type LineShape, ViewSwitch, InfoCorner, MOVED_WORDS, type Moved, type MenuEntry, type PanelSpec, type DeviceEdit } from './ui';
import { ShaperPanel, shaperIdle } from './StudioShaper';
import { SideNew } from './SideNew';
import { SONG_ICONS, StudioBar } from './StudioBar';
import { draggedPlugin, isInstrument, PLUGIN_DRAG, dropPluginInstrument, freshPluginId, instrumentKey, newPluginEffect, newPluginInstrument, PluginBlock, PluginBody, pluginEffects, putPluginInstrument, type FoundPlugin, usePluginList, usePlugins } from './StudioPlugin';
import { statusText } from './notes-state';
import { dayLabel, timeLabel, weekdayLabel } from './dates';
import { useFileReview } from './useFileReview';
import { useTurnFileChanged } from './liveMarks';
import type { NotesState } from './useNotes';
import { ChangeBar, WhyThis } from './ReviewBar';
import { onCommand } from './commands';
import { ContextMenu, type ContextMenuItem } from './ContextMenu';
import './studio.css';
import { afterPaint } from './ui/frame';

export const STUDIO_WORDS: SidebarWords = { app: 'Music', group: 'folder', groups: 'Folders', item: 'song', items: 'songs', about: 'Songs are kept as JSON files in your workspace: tracks of notes, which Mobius can read and write like a score, with recordings beside them.', defaultGroup: 'Songs' };

/** The sidebar's Sounds put a track on the open song; the editor listens while it is on screen. */
const ADD_TRACK = 'mobius:studio-add-track';
/** An audio clip's file, by its own name: "Samples/Recorded/take 1.wav" is "take 1". */
const fileName = (file: string) => file.split(/[\\/]/).pop()?.replace(/\.[^.]+$/, '') || file;
/** Adds a track of a sound to the open song, an audio track (Live 12, chapter 9: it plays recordings and samples), or a
 *  Sampler track (36.8: its notes play a sample). */
const askToAddTrack = (instrument: Instrument | 'audio' | 'sampler') => window.dispatchEvent(new CustomEvent<Instrument | 'audio' | 'sampler'>(ADD_TRACK, { detail: instrument }));
/** The engine's Freeze, once it has one (music.freeze). */
type FreezeTrack = (path: string, trackId: string, song?: unknown) => Promise<{ ok: true; file: string; /** The file's length (newer apps). */ seconds?: number } | { ok: false; message: string }>;
/** The engine's stems export, once it has one (music.renderStems). */
function savedExportFormat(): ExportFormat {
  try { const v = window.localStorage.getItem(EXPORT_FORMAT); return EXPORT_FORMATS.some((f) => f.id === v) ? (v as ExportFormat) : 'wav32'; } catch { return 'wav32'; }
}
type RenderStems = (path: string, name: string, song?: unknown, format?: ExportFormat) => Promise<{ ok: true; saved: string; path: string; files: { file: string; peakDb: number; over: boolean }[] } | { ok: false; message: string }>;
/** The order the sidebar lists sounds in: drums first, as most songs start with a beat. */
const SOUNDS: Instrument[] = ['drums', 'bass', 'piano', 'recorded', 'pad', 'lead', 'string', 'mallet', 'electric', 'analog', 'wavetable', 'fm', 'device'];

/** When a song was last changed, short: the time today, the weekday this week, else the date ("3 Nov"). */
function whenShort(at: number, now: number): string {
  const days = (new Date(now).setHours(0, 0, 0, 0) - new Date(at).setHours(0, 0, 0, 0)) / 86_400_000;
  if (days <= 0) return timeLabel(at);
  if (days < 7) return weekdayLabel(at);
  return dayLabel(at);
}

/** Music's sidebar: New, Search, the songs, the sounds to add as tracks, and what Mobius made for review. */
/** Music's own tabs in the top bar (View is the shell's): Arrange, Mix and Record; the transport is on all three. */
const MUSIC_TABS = [{ id: 'arrange', label: 'Arrange', key: 'A' }, { id: 'mix', label: 'Mix', key: 'M' }, { id: 'record', label: 'Record', key: 'R' }] as const;
function MusicTabs() {
  useToolbarTabs(MUSIC_TABS);
  return null;
}

export function StudioSidebar({ songs, pin, changed }: { songs: NotesState; pin: ReactNode; changed?: ReadonlySet<string>; starts?: readonly import('./SideNew').Start[]; onStart?: (prompt: string) => void }) {
  const [query, setQuery] = useState('');
  const [menu, setMenu] = useState<{ x: number; y: number; path: string; title: string } | null>(null);
  const [confirming, setConfirming] = useState<{ path: string; title: string } | null>(null);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => setNow(Date.now()), [songs.notebooks]);
  const all = useMemo(() => songs.notebooks.flatMap((nb) => nb.pages).sort((a, b) => b.modified - a.modified), [songs.notebooks]);
  const shown = query.trim() ? all.filter((pg) => pg.title.toLowerCase().includes(query.trim().toLowerCase())) : all;
  const folder = songs.page?.path.split('/')[0] ?? songs.notebooks[0]?.name;
  const made = all.filter((pg) => changed?.has(pg.path));
  return (
    <AppSidebar label="Songs" className="studio-side">
      <SideNew item="song" onNew={() => newItemIn(songs, folder, STUDIO_WORDS.defaultGroup)} />
      <SidebarSearch label="Search music" value={query} onChange={setQuery} />
      <SidebarSection title="Songs" action={pin}>
        {shown.length === 0 && <li className="side-empty">{query.trim() ? 'No songs match.' : 'No songs yet.'}</li>}
        {shown.map((pg) => (
          <SidebarRow key={pg.path} label={pg.title} current={songs.page?.path === pg.path} proposed={changed?.has(pg.path) === true}
            onSelect={() => void songs.open(pg.path, pg.title)}
            onContextMenu={(e) => { e.preventDefault(); setMenu({ x: e.clientX, y: e.clientY, path: pg.path, title: pg.title }); }}
            trail={<span className="studio-side-when">{whenShort(pg.modified, Math.max(now, pg.modified))}</span>} />
        ))}
      </SidebarSection>
      <SidebarSection title="Sounds">
        {SOUNDS.map((i) => (
          <SidebarRow key={i} label={INSTRUMENT_NAMES[i]} title={songs.page ? `Add a ${INSTRUMENT_NAMES[i]} track to this song` : 'Open a song to add a track'} onSelect={() => askToAddTrack(i)} />
        ))}
      </SidebarSection>
      <SidebarSection title="From Mobius">
        {made.length === 0 && <li className="side-empty">Nothing to review.</li>}
        {made.map((pg) => (
          <SidebarRow key={pg.path} label={pg.title} current={false} onSelect={() => void songs.open(pg.path, pg.title)} trail={<span className="studio-to-review">To review</span>} />
        ))}
      </SidebarSection>
      <Confirm open={confirming !== null} title={`Delete “${confirming?.title ?? ''}”?`} description="The song and its notes go from your workspace." action="Delete song"
        onConfirm={() => { const c = confirming; setConfirming(null); if (c) void songs.remove(c.path); }} onCancel={() => setConfirming(null)} />
      {menu && createPortal(<ContextMenu x={menu.x} y={menu.y} label={menu.title} items={[{ action: 'delete', label: 'Delete song', danger: true, run: () => setConfirming({ path: menu.path, title: menu.title }) }]} onClose={() => setMenu(null)} />, document.body)}
    </AppSidebar>
  );
}

/** The toolbar's grey line for a song: its key (which can be changed there) and whether it is saved. */
export function StudioSub({ songs }: { songs: NotesState }) {
  const parsed = useMemo(() => (songs.page ? parseSong(songs.text) : null), [songs.page, songs.text]);
  if (!parsed || !('song' in parsed)) return null;
  const song = parsed.song;
  return (
    <>
      {song.key}{' · '}<span className="note-status" role="status" data-status={songs.status}>{songs.message || statusText(songs.status)}</span>
    </>
  );
}

/** The narrowest a beat is drawn in the arrangement; it otherwise fits the song to the window. */
const BEAT_MIN = 4;
const HEAD_W = 196;
const ROLL_BEAT_W = 40;
const KEYS_W = 64;
const ROW_H = 14;
const MELODY_TOP = 108;
const MELODY_BOTTOM = 21;
/** Where a piano roll with no notes opens, as if this were its highest: C6 is the top row then. */
const EMPTY_TOP = 82;
const ZOOMS = [1, 1.5, 2, 3, 4, 6];
/** Drums get taller rows and room for their names, since there are only a few of them. */
const DRUM_ROW_H = 26;
const DRUM_KEYS_W = 96;
/** The velocity lane under the roll. */
const VEL_H = 64;
/** A note's expression lines as the lane draws them: bend a semitone a step within an octave either way (a file may
 * bend further, to 48), slide and pressure 0 to 1. */
const EXPR_LANES: Record<ExpressionName, { lo: number; hi: number }> = { bend: { lo: -12, hi: 12 }, slide: { lo: 0, hi: 1 }, pressure: { lo: 0, hi: 1 } };
const EXPR_NAMES: Record<ExpressionName, string> = { bend: 'Pitch bend', slide: 'Slide', pressure: 'Pressure' };
const exprText = (k: ExpressionName, v: number) => (k === 'bend' ? `${v > 0 ? '+' : ''}${v.toFixed(1)} st` : `${Math.round(v * 100)}%`);
/** The clip envelope lane under the velocities (Live 12, 27). */
const ENV_H = 64;

const Icon = ({ d, fill }: { d: string; fill?: boolean }) => <svg viewBox="0 0 20 20" aria-hidden="true" data-fill={fill || undefined}><path d={d} /></svg>;
/** How a clip opens is said on it until the person has opened clips a few times; after that the tip only gets in the way. */
const CLIP_TIP_KEY = 'mobius.studio.clipEdits';
const CLIP_TIP_UNTIL = 3;
const clipTipWanted = (): boolean => { try { return Number(window.localStorage.getItem(CLIP_TIP_KEY) ?? 0) < CLIP_TIP_UNTIL; } catch { return true; } };
const clipEdited = () => { try { window.localStorage.setItem(CLIP_TIP_KEY, String(Number(window.localStorage.getItem(CLIP_TIP_KEY) ?? 0) + 1)); } catch { /* not kept */ } };

const ICONS = {
  play: 'M6.5 4.2v11.6L15.8 10z',
  stop: 'M5.5 5.5h9v9h-9z',
  loop: 'M4 9V8a3 3 0 0 1 3-3h8l-2.2-2.2M16 11v1a3 3 0 0 1-3 3H5l2.2 2.2',
  keys: 'M3.5 5.5h13v9h-13zM7.5 5.5v5M10 10.5v4M12.5 5.5v5',
  mixer: 'M5 4v12M10 4v12M15 4v12M3.5 12h3M8.5 7h3M13.5 10h3',
  transform: 'M4 16 12 8M12 3.5v2.5M15.5 5 14 6.5M16.5 9H14',
  generate: 'M4.5 4.5h11v11h-11zM8 8h.01M12 12h.01M12 8h.01M8 12h.01',
  draw: 'M12.5 4.5l3 3-8 8H4.5v-3zM10.5 6.5l3 3',
  addLine: 'M10 5.500v9M5.500 10h9',
  hideLine: 'M6.500 6.500l7 7M13.500 6.500l-7 7',
  auto: 'M3.5 14.5l4-6 4 3 5-7',
  fold: 'M4 4h12M4 16h12M10 6.5v2.5M8.5 7.8 10 9.2l1.5-1.4M10 13.5V11M8.5 12.2 10 10.8l1.5 1.4',
  together: 'M3.5 5h7v4h-7zM9.5 11h7v4h-7zM13.5 5h3M3.5 15h3',
  expression: 'M3.5 12.5c2.5 0 2.5-6 5-6s2.5 7 5 7c1.6 0 2-1.5 3-3',
  pool: 'M3.5 14.5v-4M7 14.5v-7M10.5 14.5v-5M14 14.5v-9M16.5 14.5v-4',
  export: 'M10 3.5v9M6.5 9l3.5 3.5L13.5 9M4 14.5v2h12v-2',
  locPrev: 'M12.5 5.5 8 10l4.5 4.5M5.5 5v10',
  locSet: 'M6.5 4v12M6.5 4.5h7l-2 2.5 2 2.5h-7',
  locNext: 'M7.5 5.5 12 10l-4.5 4.5M14.5 5v10',
  follow: 'M4 6.5h8.5M10 4l2.5 2.5L10 9M16 13.5H7.5M10 11l-2.5 2.5L10 16',
};

/**
 * The notes editor's Transform menu, Quantize first: each row changes the picked notes, or all of them when none are
 * picked, with the settings last set in the Transform panel (StudioTransform.tsx), which the last row opens.
 */
function transformEntries(drums: boolean, apply: (fn: (n: SongNote[], picked: ReadonlySet<number>) => { notes: SongNote[]; picked: Set<number> }) => void, grid: number, span: number, key: string, edges: readonly number[], openPanel: () => void): MenuEntry[] {
  const place = { grid, total: span, key, drums, edges };
  const go = (id: TransformId, also?: (s: TransformSettings) => TransformSettings) => () => {
    const { all } = loadTransformSettings();
    apply((n, p) => runTransform(id, also ? also(all) : all, n, p, place, Date.now() % 9973 + 1));
  };
  const arp = (style: ArpStyle) => go('arpeggiate', (s) => ({ ...s, arpeggiate: { ...s.arpeggiate, style } }));
  return [
    { label: 'Quantize', detail: 'Notes pulled to the grid', keys: 'Q', run: go('quantize') },
    ...(drums ? [] : [
      { label: 'Arpeggiate up', detail: 'Each chord a note at a time, low to high', separated: true, run: arp('up') },
      { label: 'Arpeggiate down', detail: 'High to low', run: arp('down') },
      { label: 'Arpeggiate up and down', detail: 'Low to high and back', run: arp('updown') },
      { label: 'Strum', detail: 'Each chord spread out like a guitar', separated: true, run: go('strum') },
      { label: 'Fit to key', detail: `Notes outside ${key} moved to the nearest in it`, run: go('fit-key') },
    ]),
    { label: 'Chop', detail: 'Long notes cut into shorter ones', separated: !drums, run: go('chop') },
    { label: 'Connect', detail: 'Each note held until the next', run: go('connect') },
    { label: 'Reverse', detail: 'Played backwards', run: go('reverse') },
    { label: 'Ornament', detail: drums ? 'A flam before each hit' : 'Flams or grace notes before each note', separated: true, run: go('ornament') },
    { label: 'Recombine', detail: 'Pitches, lengths or velocities handed round', run: go('recombine') },
    { label: 'Humanize', detail: 'Timing and velocity loosened a little', run: go('humanize') },
    { label: 'Transform settings…', detail: 'Each tool with its settings, heard as you change them', separated: true, run: openPanel },
  ];
}

/**
 * A take lane under its track in Arrange (Live 12's take lanes): the pass's clips, drawn as the main lane's are but
 * not moved, with the stretches the main lane plays from it marked. Dragging across it comps that stretch into the
 * main lane (to the beat; Alt to a sixteenth); a click comps the clip under the pointer; Enter on a clip comps it.
 */
function TakeLane({ track, take, bw, beats, tempo, songPath, hearing, onHear, onRename, onRemove, onComp }: { track: Track; take: Take; bw: number; beats: number; tempo: number; songPath: string; hearing: boolean; onHear: () => void; onRename: (name: string) => void; onRemove: () => void; onComp: (from: number, to: number) => void }) {
  const [sel, setSel] = useState<{ x: number; a: number; b: number } | null>(null);
  const pitches = take.clips.flatMap((c) => c.notes.map((n) => n.pitch));
  const lo = Math.min(...pitches, 127), span = Math.max(1, Math.max(...pitches, 0) - lo);
  const used = track.clips.filter((c) => c.take === take.id);
  const at = (e: React.PointerEvent<HTMLElement>, round: (v: number) => number) => {
    const step = e.altKey ? 0.25 : 1;
    const v = (e.clientX - e.currentTarget.getBoundingClientRect().left) / bw;
    return Math.max(0, Math.min(beats, round(v / step) * step));
  };
  const name = (c: ArrangeClip) => c.name ?? (c.audio ? fileName(c.audio.file) : take.name);
  return (
    <div className="studio-take" role="group" aria-label={`${track.name}: ${take.name}`}>
      <div className="studio-take-head">
        <input key={take.name} className="studio-take-name" aria-label="Take name" defaultValue={take.name} maxLength={60}
          onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') e.currentTarget.blur(); else if (e.key === 'Escape') { e.currentTarget.value = take.name; e.currentTarget.blur(); } }}
          onBlur={(e) => { if (e.currentTarget.value.trim() && e.currentTarget.value.trim() !== take.name) onRename(e.currentTarget.value); else e.currentTarget.value = take.name; }} />
        <div className="studio-track-buttons" data-on={hearing || undefined}>
          <button type="button" className="studio-ms studio-take-hear" aria-label={`Hear ${take.name}`} title="Hear this take in place of the track's main lane" aria-pressed={hearing} onClick={(e) => { e.stopPropagation(); onHear(); }}>
            <svg viewBox="0 0 12 12" width="10" height="10" aria-hidden="true"><path d="M2 4.5h2l3-2.5v8L4 7.5H2z" fill="currentColor" /><path d="M8.5 4a3 3 0 0 1 0 4" fill="none" stroke="currentColor" strokeWidth="1.2" /></svg>
          </button>
          <button type="button" className="studio-ms" aria-label={`Delete ${take.name}`} title="Delete this take lane (what was comped from it stays)" onClick={(e) => { e.stopPropagation(); onRemove(); }}>×</button>
        </div>
      </div>
      <div className="studio-lane studio-take-lane" style={{ width: beats * bw }} data-hearing={hearing || undefined}
        title="Drag across a take to use that part of it in the track; click a clip to use all of it"
        onPointerDown={(e) => { if (e.button !== 0) return; e.currentTarget.setPointerCapture(e.pointerId); const b = at(e, Math.floor); setSel({ x: e.clientX, a: b, b }); }}
        onPointerMove={(e) => { if (sel) setSel({ ...sel, b: at(e, Math.round) }); }}
        onPointerCancel={() => setSel(null)}
        onPointerUp={(e) => {
          if (!sel) return;
          setSel(null);
          if (Math.abs(e.clientX - sel.x) < 4) {
            const beat = (e.clientX - e.currentTarget.getBoundingClientRect().left) / bw;
            const c = take.clips.find((k) => k.start <= beat && beat < k.start + k.length);
            if (c) onComp(c.start, c.start + c.length);
            return;
          }
          const from = Math.min(sel.a, sel.b), to = Math.max(sel.a, sel.b);
          if (to - from > 1e-6) onComp(from, to);
        }}>
        {take.clips.map((c) => {
          const heard = playedNotes({ ...c, start: 0 });
          return (
            <button key={c.id} type="button" className="studio-clip studio-take-clip" data-audio={c.audio ? true : undefined}
              style={{ left: c.start * bw + 1, width: c.length * bw - 3 }}
              aria-label={`${name(c)}, from beat ${Math.round(c.start * 100) / 100 + 1}: Enter to use it in the track`}
              onClick={(e) => { if (e.detail === 0) onComp(c.start, c.start + c.length); }}>
              {c.audio ? <ClipWave songPath={songPath} file={c.audio.file} offset={c.audio.offset ?? 0} seconds={(c.length * 60) / (c.audio.warp && c.audio.bpm ? c.audio.bpm : tempo)} width={c.length * bw - 8} warped={c.loop ? undefined : { audio: c.audio, from: c.offset ?? 0, beats: c.length, tempo }} /> : <span className="studio-clip-notes" aria-hidden="true">
                {heard.map((n, i) => <span key={i} style={{ left: n.start * bw, width: Math.max(1, n.length * bw - 1), top: `${(1 - (n.pitch - lo) / span) * 85}%` }} />)}
              </span>}
              <span className="studio-clip-name">{name(c)}</span>
            </button>
          );
        })}
        {used.map((c) => <span key={c.id} className="studio-take-used" aria-hidden="true" style={{ left: c.start * bw + 1, width: c.length * bw - 3 }} />)}
        {sel && Math.abs(sel.b - sel.a) > 1e-6 && <span className="studio-take-sel" aria-hidden="true" style={{ left: Math.min(sel.a, sel.b) * bw, width: Math.abs(sel.b - sel.a) * bw }} />}
      </div>
    </div>
  );
}

/** A clip in Arrange or Session: a button that Space doesn't press, since Space plays the song. */
const isClip = (t: HTMLElement) => t.closest('.studio-clip, .studio-clip-body') !== null;

/** What a clip in Arrange can be asked to do: moved or stretched by dragging, and the rest from its menu or keys. */
interface ClipActions { onMove: (id: string, start: number) => void; onResize: (id: string, length: number) => void; onFades: (id: string, to: { fadeIn?: number; fadeOut?: number }) => void; onMenu: (id: string, x: number, y: number) => void; onKey: (id: string, key: 'delete' | 'duplicate' | 'mute' | 'double' | 'halve' | 'take-up' | 'take-down' | 'split' | 'crop') => void }

/**
 * A track's clips: solid blocks in the track's colour with the notes drawn small inside, dashed and unfilled while
 * Mobius proposes them, faded when muted. Drag one to move it and its right edge to stretch it, a bar at a time (a
 * beat with Alt held); it never passes the clips beside it.
 */
function Clips({ track, proposed, bw, onOpen, actions, songPath, tempo, perBar = BEATS_PER_BAR }: { track: Track; proposed: boolean; bw: number; songPath: string; tempo: number; perBar?: number; onOpen: (fromBeat: number, clip: string) => void; actions: ClipActions }) {
  const pitches = track.clips.flatMap((c) => c.notes.map((n) => n.pitch));
  const lo = Math.min(...pitches, 127), hi = Math.max(...pitches, 0);
  const span = Math.max(1, hi - lo);
  // A frozen track's clips stay where they are until it is unfrozen (Live 12, 38.1.4), as proposed ones do until kept.
  const still = proposed || !!track.frozen;
  // A drag under way: the clip, how, where it began, and where it is now (in beats), shown before it is let go.
  const [drag, setDrag] = useState<{ id: string; size: boolean; x: number; start: number; length: number; now: number } | null>(null);
  const grab = (e: React.PointerEvent, id: string, size: boolean) => {
    if (e.button !== 0 || still) return;
    const c = track.clips.find((x) => x.id === id);
    if (!c) return;
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    setDrag({ id, size, x: e.clientX, start: c.start, length: c.length, now: size ? c.length : c.start });
  };
  const follow = (e: React.PointerEvent) => {
    if (!drag) return;
    const step = e.altKey ? 1 : perBar;
    const from = drag.size ? drag.length : drag.start;
    setDrag({ ...drag, now: Math.max(drag.size ? step : 0, from + Math.round((e.clientX - drag.x) / bw / step) * step) });
  };
  // A fade handle being dragged (Live 12, 22 "Audio Clip Fades"): which clip, which fade, where it began, and its
  // length now in beats. Fades move freely, a sixty-fourth of a beat at a time.
  const [fading, setFading] = useState<{ id: string; out: boolean; x: number; was: number; now: number } | null>(null);
  const grabFade = (e: React.PointerEvent, c: ArrangeClip, out: boolean) => {
    if (e.button !== 0 || still) return;
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    const was = (out ? c.fadeOut : c.fadeIn) ?? 0;
    setFading({ id: c.id, out, x: e.clientX, was, now: was });
  };
  const followFade = (e: React.PointerEvent, c: ArrangeClip) => {
    if (!fading) return;
    e.stopPropagation();
    const moved = ((e.clientX - fading.x) / bw) * (fading.out ? -1 : 1);
    const room = c.length - ((fading.out ? c.fadeIn : c.fadeOut) ?? 0);
    setFading({ ...fading, now: Math.max(0, Math.min(room, Math.round((fading.was + moved) * 64) / 64)) });
  };
  const dropFade = (e: React.PointerEvent) => {
    e.stopPropagation();
    if (fading && fading.now !== fading.was) actions.onFades(fading.id, fading.out ? { fadeOut: fading.now } : { fadeIn: fading.now });
    setFading(null);
  };
  const drop = () => {
    if (!drag) return;
    const was = drag.size ? drag.length : drag.start;
    if (drag.now !== was) { if (drag.size) actions.onResize(drag.id, drag.now); else actions.onMove(drag.id, drag.now); }
    setDrag(null);
  };
  return (
    <>
      {track.clips.map((c) => {
        const start = drag?.id === c.id && !drag.size ? drag.now : c.start;
        const length = drag?.id === c.id && drag.size ? drag.now : c.length;
        const first = Math.floor(c.start / perBar + 1e-9) + 1, last = Math.ceil((c.start + c.length) / perBar - 1e-9);
        // What it plays, round its loop and from its start marker, drawn from its left edge; a notch where each pass begins.
        const heard = playedNotes({ ...c, start: 0, length });
        const pass = firstPass(c);
        const turns: number[] = [];
        if (c.loop) for (let at = pass.to - pass.from; at < length - 1e-9 && turns.length < 256; at += c.loop.end - c.loop.start) turns.push(at);
        const words = first >= last ? `bar ${first}` : `bars ${first} to ${last}`;
        return (
          <button
            key={c.id}
            type="button"
            className="studio-clip"
            data-proposed={proposed || undefined}
            data-muted={c.muted || undefined}
            data-looped={c.loop ? true : undefined}
            data-audio={c.audio ? true : undefined}
            data-frozen={track.frozen ? true : undefined}
            data-dragging={drag?.id === c.id || undefined}
            style={{ left: start * bw + 1, width: length * bw - 3 }}
            aria-label={`${c.name ?? (c.audio ? fileName(c.audio.file) : track.name)}, ${words}${c.take && (track.takes?.length ?? 0) > 1 ? `, from ${track.takes?.find((k) => k.id === c.take)?.name ?? 'a take'}` : ''}${c.audio ? ', audio' : ''}${c.loop ? ', looped' : ''}${c.muted ? ', muted' : ''}${proposed ? ', proposed by Mobius' : ''}`}
            {...(clipTipWanted() ? { title: `Double-click to ${c.audio ? 'open the clip' : 'edit the notes'}. Drag to move, or its right edge to stretch it`, 'data-tip-at': 'pointer' } : {})}
            onPointerDown={(e) => grab(e, c.id, false)}
            onPointerMove={follow}
            onPointerUp={drop}
            onPointerCancel={() => setDrag(null)}
            onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); actions.onMenu(c.id, e.clientX, e.clientY); }}
            onDoubleClick={(e) => { e.stopPropagation(); clipEdited(); onOpen(c.start, c.id); }}
            onKeyDown={(e) => {
              const mod = e.ctrlKey || e.metaKey;
              if (e.key === 'Enter') { e.preventDefault(); clipEdited(); onOpen(c.start, c.id); return; }
              if (still) return;
              if ((e.key === 'Delete' || e.key === 'Backspace') && !mod) { e.preventDefault(); e.stopPropagation(); actions.onKey(c.id, 'delete'); }
              else if (mod && e.key.toLowerCase() === 'd') { e.preventDefault(); e.stopPropagation(); actions.onKey(c.id, 'duplicate'); }
              // Live's Split (Ctrl+E) at the playhead, and Crop Clip (Ctrl+Shift+J).
              else if (mod && !e.shiftKey && e.key.toLowerCase() === 'e') { e.preventDefault(); e.stopPropagation(); actions.onKey(c.id, 'split'); }
              else if (mod && e.shiftKey && e.key.toLowerCase() === 'j') { e.preventDefault(); e.stopPropagation(); actions.onKey(c.id, 'crop'); }
              else if (e.key === '0' && !mod) { e.preventDefault(); e.stopPropagation(); actions.onKey(c.id, 'mute'); }
              // Live's Clip View: Ctrl+Up doubles the loop, Ctrl+Down halves it.
              else if (mod && c.loop && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) { e.preventDefault(); e.stopPropagation(); actions.onKey(c.id, e.key === 'ArrowUp' ? 'double' : 'halve'); }
              // A comped stretch: Alt+Up and Alt+Down play the take above or below it there instead.
              else if (e.altKey && !mod && c.take && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) { e.preventDefault(); e.stopPropagation(); actions.onKey(c.id, e.key === 'ArrowUp' ? 'take-up' : 'take-down'); }
            }}
          >
            {/* An audio clip: its sound as a band (the file's waveform comes with the engine's peaks); a MIDI clip: its notes. */}
            {c.audio ? <ClipWave songPath={songPath} file={c.audio.file} offset={c.audio.offset ?? 0} seconds={(length * 60) / (c.audio.warp && c.audio.bpm ? c.audio.bpm : tempo)} width={length * bw - 8} /> : <span className="studio-clip-notes" aria-hidden="true">
              {heard.map((n, i) => (
                <span key={i} style={{ left: n.start * bw, width: Math.max(1, n.length * bw - 1), top: `${(1 - (n.pitch - lo) / span) * 85}%` }} />
              ))}
            </span>}
            {turns.map((at) => <span key={at} className="studio-clip-turn" aria-hidden="true" style={{ left: at * bw }} />)}
            <span className="studio-clip-name">{c.name ?? (c.audio ? fileName(c.audio.file) : track.name)}</span>
            {c.take && (track.takes?.length ?? 0) > 1 && <span className="studio-clip-take">{track.takes?.find((k) => k.id === c.take)?.name}</span>}
            {c.audio && (() => {
              // Its fades: what each takes away shaded above its curve, and a handle at the top to drag it (Live's
              // fade handles). Double-clicking a handle takes its fade away.
              const fadeIn = fading?.id === c.id && !fading.out ? fading.now : c.fadeIn ?? 0;
              const fadeOut = fading?.id === c.id && fading.out ? fading.now : c.fadeOut ?? 0;
              const w = Math.max(1, length * bw - 3);
              const curve = (from: number, to: number) => Array.from({ length: 9 }, (_, i) => `${from + ((to - from) * i) / 8},${100 - 100 * Math.sin((Math.PI / 2) * (i / 8)) ** 2}`).join(' ');
              const handle = (out: boolean, at: number) => !still && (
                <span className="studio-clip-fade" data-out={out || undefined} data-on={at > 0 || undefined} aria-hidden="true"
                  style={out ? { right: Math.min(w - 6, at * bw) } : { left: Math.min(w - 6, at * bw) }}
                  {...(clipTipWanted() ? { title: `Drag to fade ${out ? 'out' : 'in'}; double-click to take the fade away`, 'data-tip-at': 'pointer' } : {})}
                  onPointerDown={(e) => grabFade(e, c, out)} onPointerMove={(e) => followFade(e, c)} onPointerUp={dropFade}
                  onPointerCancel={() => setFading(null)}
                  onDoubleClick={(e) => { e.stopPropagation(); actions.onFades(c.id, out ? { fadeOut: 0 } : { fadeIn: 0 }); }} />
              );
              return (
                <>
                  {(fadeIn > 0 || fadeOut > 0) && (
                    <svg className="studio-clip-fades" aria-hidden="true" viewBox={`0 0 ${w} 100`} preserveAspectRatio="none" style={{ width: w }}>
                      {fadeIn > 0 && <polygon points={`0,0 ${curve(0, fadeIn * bw)}`} />}
                      {fadeOut > 0 && <polygon points={`${w},0 ${curve(w, w - fadeOut * bw)}`} />}
                    </svg>
                  )}
                  {handle(false, fadeIn)}
                  {handle(true, fadeOut)}
                </>
              );
            })()}
            {!still && <span className="studio-clip-edge" aria-hidden="true" onPointerDown={(e) => grab(e, c.id, true)} />}
          </button>
        );
      })}
    </>
  );
}

/** How finely each setting moves with the arrow keys (Shift for ten times as far). */
const SOUND_STEP: Record<keyof Sound, number> = { shape: 0.01, detune: 1, sub: 0.01, drive: 0.01, cutoff: 10, resonance: 0.01, envAmount: 0.01, attack: 0.001, decay: 0.01, sustain: 0.01, release: 0.01, vibrato: 1, rate: 0.1 };
/** Cutoff, times and rate are heard in ratios, so their sliders move evenly in octaves rather than in Hz or seconds. */
const LOG_SOUND = new Set<keyof Sound>(['cutoff', 'attack', 'decay', 'release', 'rate']);
/** The Device panel's groups of settings, in the order a sound is made: source, filter, envelope, then movement. */
const SOUND_GROUPS: readonly { name: string; cells: readonly [keyof Sound, string][] }[] = [
  { name: 'Oscillator', cells: [['shape', 'Shape'], ['detune', 'Detune'], ['sub', 'Sub'], ['drive', 'Drive']] },
  // The filter graph holds cutoff, resonance and sweep; the envelope is drawn as one shape.
  { name: 'Filter', cells: [] },
  { name: 'Envelope', cells: [] },
  { name: 'Motion', cells: [['vibrato', 'Vibrato'], ['rate', 'Rate']] },
];
const KIT_CELLS: readonly { k: keyof KitSound; name: string; step: number; log?: boolean }[] = [
  { k: 'tune', name: 'Tune', step: 1 }, { k: 'decay', name: 'Decay', step: 0.01, log: true }, { k: 'tone', name: 'Tone', step: 0.01 },
];

/** One of the Device panel's settings, as a shared knob. Double-click puts it back to the instrument's own. */
function DeviceSlider({ name, k, value, base, proposed, onChange }: { name: string; k: keyof Sound; value: number; base: number; proposed?: boolean; onChange: (v: number) => void }) {
  const { lo, hi } = SOUND_RANGE[k];
  return <Knob label={name} value={value} min={lo} max={hi} step={SOUND_STEP[k]} scale={LOG_SOUND.has(k) ? 'log' : 'linear'} reset={base} format={(v) => soundText(k, v)} proposed={proposed} onChange={onChange} />;
}

/** How an effect's setting reads: "+3.0 dB", "1.2 kHz", "4:1", "12 ms", "35%", "2.0 s". */
const EFFECT_CELLS: { [K in EffectKind]: readonly { k: string; name: string; step: number; log?: boolean; origin?: number }[] } = {
  eq: [],
  compressor: [{ k: 'threshold', name: 'Threshold', step: 1, origin: 0 }, { k: 'ratio', name: 'Ratio', step: 0.1, log: true }, { k: 'attack', name: 'Attack', step: 0.001, log: true }, { k: 'release', name: 'Release', step: 0.01, log: true }, { k: 'makeup', name: 'Makeup', step: 0.5 }],
  delay: [{ k: 'feedback', name: 'Feedback', step: 0.01 }, { k: 'mix', name: 'Mix', step: 0.01 }],
  reverb: [{ k: 'size', name: 'Size', step: 0.1, log: true }, { k: 'damp', name: 'Damp', step: 0.01 }, { k: 'mix', name: 'Mix', step: 0.01 }],
  gate: [{ k: 'threshold', name: 'Threshold', step: 1, origin: 0 }, { k: 'return', name: 'Return', step: 0.5 }, { k: 'floor', name: 'Floor', step: 1, origin: 0 }, { k: 'attack', name: 'Attack', step: 0.0001, log: true }, { k: 'hold', name: 'Hold', step: 0.001, log: true }, { k: 'release', name: 'Release', step: 0.001, log: true }],
  limiter: [{ k: 'gain', name: 'Gain', step: 0.5, origin: 0 }, { k: 'ceiling', name: 'Ceiling', step: 0.1, origin: 0 }, { k: 'release', name: 'Release', step: 0.001, log: true }],
  saturator: [{ k: 'drive', name: 'Drive', step: 0.5, origin: 0 }, { k: 'shape', name: 'Shape', step: 0.01 }, { k: 'output', name: 'Output', step: 0.5, origin: 0 }, { k: 'mix', name: 'Dry/Wet', step: 0.01 }],
  autofilter: [{ k: 'cutoff', name: 'Frequency', step: 1, log: true }, { k: 'resonance', name: 'Resonance', step: 0.1, log: true }, { k: 'drive', name: 'Drive', step: 0.5 }, { k: 'rate', name: 'Rate', step: 0.01, log: true }, { k: 'depth', name: 'Amount', step: 1 }],
  // Live 12's Chorus-Ensemble (29.8): Rate, Amount, Feedback and Dry/Wet, with the delay the voice moves around. The
  // high-pass is a switch and its frequency, drawn beside the mode.
  chorus: [{ k: 'delay', name: 'Delay', step: 0.0005 }, { k: 'rate', name: 'Rate', step: 0.01, log: true }, { k: 'depth', name: 'Amount', step: 0.0001 }, { k: 'feedback', name: 'Feedback', step: 0.01 }, { k: 'mix', name: 'Dry/Wet', step: 0.01 }],
  phaser: [{ k: 'center', name: 'Frequency', step: 1, log: true }, { k: 'rate', name: 'Rate', step: 0.01, log: true }, { k: 'depth', name: 'Amount', step: 1 }, { k: 'mix', name: 'Dry/Wet', step: 0.01 }],
  // Live 12's Drum Buss (29.12): the distortion's type and the Comp and Force To Note switches sit above the knobs.
  drumbuss: [{ k: 'trim', name: 'Trim', step: 0.5, origin: 0 }, { k: 'drive', name: 'Drive', step: 0.01 }, { k: 'crunch', name: 'Crunch', step: 0.01 }, { k: 'damp', name: 'Damp', step: 10, log: true },
    { k: 'transients', name: 'Transients', step: 0.01, origin: 0 }, { k: 'boom', name: 'Boom', step: 0.01 }, { k: 'freq', name: 'Freq', step: 0.5 }, { k: 'decay', name: 'Decay', step: 0.01 },
    { k: 'output', name: 'Output', step: 0.5, origin: 0 }, { k: 'mix', name: 'Dry/Wet', step: 0.01 }],
  // Live 12's Echo (29.14): its times are chosen from note values (or set in ms with Sync off) above the knobs; the
  // switches (Link, Sync, Filter, Gate, Ducking and the rest) sit under them, and knobs a switch leaves idle are dimmed.
  echo: [{ k: 'leftMs', name: 'Left ms', step: 1, log: true }, { k: 'rightMs', name: 'Right ms', step: 1, log: true }, { k: 'leftOffset', name: 'L Offset', step: 0.01, origin: 0 }, { k: 'rightOffset', name: 'R Offset', step: 0.01, origin: 0 },
    { k: 'input', name: 'Input', step: 0.5, origin: 0 }, { k: 'feedback', name: 'Feedback', step: 0.01 }, { k: 'hp', name: 'HP', step: 1, log: true }, { k: 'hpRes', name: 'HP Res', step: 0.01 },
    { k: 'lp', name: 'LP', step: 1, log: true }, { k: 'lpRes', name: 'LP Res', step: 0.01 }, { k: 'freq', name: 'Freq', step: 0.01, log: true }, { k: 'rate', name: 'Rate', step: 0.25, log: true },
    { k: 'phase', name: 'Phase', step: 1 }, { k: 'modDelay', name: 'Mod Delay', step: 0.01 }, { k: 'modFilter', name: 'Mod Filter', step: 0.01 }, { k: 'envMix', name: 'Env Mix', step: 0.01 },
    { k: 'gateThreshold', name: 'Gate Thr', step: 1, origin: 0 }, { k: 'gateRelease', name: 'Gate Rel', step: 0.001, log: true }, { k: 'duckThreshold', name: 'Duck Thr', step: 1, origin: 0 }, { k: 'duckRelease', name: 'Duck Rel', step: 0.001, log: true },
    { k: 'noise', name: 'Noise', step: 0.01 }, { k: 'noiseMorph', name: 'Noise Morph', step: 0.01 }, { k: 'wobble', name: 'Wobble', step: 0.01 }, { k: 'wobbleMorph', name: 'Wobble Morph', step: 0.01 },
    { k: 'reverb', name: 'Reverb', step: 0.01 }, { k: 'decay', name: 'Decay', step: 0.01 }, { k: 'stereo', name: 'Stereo', step: 0.01, origin: 1 }, { k: 'output', name: 'Output', step: 0.5, origin: 0 },
    { k: 'mix', name: 'Dry/Wet', step: 0.01 }],
  // Interval and Grid are chosen from note values above the knobs, as Live 12's Beat Repeat (29.5) has them.
  // How often it ducks, and what it follows, are chosen above the knobs.
  pump: [{ k: 'amount', name: 'Amount', step: 0.01 }, { k: 'length', name: 'Length', step: 0.01 }],
  // What the curves move, how often they go round and which part of the sound are chosen in its own panel (StudioShaper.tsx).
  beatshaper: [{ k: 'amount', name: 'Amount', step: 0.01 }, { k: 'smooth', name: 'Smooth', step: 0.01 }, { k: 'resonance', name: 'Resonance', step: 0.01 }, { k: 'lowFreq', name: 'Lows to', step: 1, log: true }, { k: 'highFreq', name: 'Highs from', step: 1, log: true }],
  talkbox: [{ k: 'mouth', name: 'Mouth', step: 0.01 }, { k: 'tone', name: 'Tone', step: 0.1, origin: 0 }, { k: 'sharp', name: 'Sharp', step: 0.01 }, { k: 'drive', name: 'Drive', step: 0.01 }, { k: 'mix', name: 'Dry/Wet', step: 0.01 }],
  beatrepeat: [{ k: 'offset', name: 'Offset', step: 1 }, { k: 'chance', name: 'Chance', step: 0.01 }, { k: 'gate', name: 'Gate', step: 1 }, { k: 'volume', name: 'Volume', step: 0.5, origin: 0 }, { k: 'decay', name: 'Decay', step: 0.01 }],
};
/** The words an effect's choices read as. */
const WORD_NAMES: Record<string, string> = { filter: 'Filter', circuit: 'Circuit', clean: 'Clean', warm: 'Warm', shape: 'Shape', lowpass: 'Low-pass', highpass: 'High-pass', bandpass: 'Band-pass', notch: 'Notch', sine: 'Sine', triangle: 'Triangle', square: 'Square', sawtooth: 'Saw', type: 'Drive type', soft: 'Soft', medium: 'Medium', hard: 'Hard', mode: 'Channels', stereo: 'Stereo', pingpong: 'Ping Pong', midside: 'Mid/Side', wave: 'Waveform', sawup: 'Saw up', sawdown: 'Saw down', noise: 'Noise', reverbAt: 'Reverb', pre: 'Pre', post: 'Post', feedback: 'Feedback' };
/** Which EQ setting each band's handle moves, low to high: what Mobius changed shows on the band it belongs to. */
const EQ_FIELDS: readonly Partial<Record<'freq' | 'gain' | 'q', string>>[] = [
  { freq: 'lowFreq', gain: 'low' }, { freq: 'midFreq', gain: 'mid', q: 'midQ' }, { freq: 'highFreq', gain: 'high' },
];
/** A delay's echo time, in beats, as note values (a beat is a quarter note). */
const EFFECT_DETAILS: { [K in EffectKind]: string } = {
  eq: 'Lifts or cuts the lows, mids and highs',
  compressor: 'Evens out loud and quiet notes',
  delay: 'Echoes that fade, in time with the song',
  reverb: 'Puts the track in a room or hall',
  gate: 'Silences the track below a level',
  limiter: 'Keeps the loudest peaks under a ceiling',
  saturator: 'Warmth and grit from driving it hard',
  autofilter: 'A filter that sweeps up and down by itself',
  chorus: 'Thickens with a slightly detuned copy, spreads it wide, or wobbles in pitch',
  phaser: 'A sweeping, swirling notch',
  beatrepeat: 'Stutters: repeats a slice of the beat',
  pump: 'Ducks on the beat and swells back, as house music breathes',
  beatshaper: 'Draw how its volume, filter, place, width, drive or time move with the beat',
  talkbox: 'Makes a synth say vowels, or what another track sings',
  drumbuss: 'Glues drums together: drive, punch and a tuned low boom',
  echo: 'Two echoes, ping-pong or wide, with filters, wobble and a room',
};
/** Beat Repeat's Interval (how often it takes a slice) and Grid (how long the slice is), in sixteenths (Live 12, 29.5). */
const REPEAT_INTERVALS = [{ value: '0.5', label: '1/32' }, { value: '1', label: '1/16' }, { value: '2', label: '1/8' }, { value: '4', label: '1/4' }, { value: '8', label: '1/2' }, { value: '16', label: '1 Bar' }, { value: '32', label: '2 Bars' }, { value: '64', label: '4 Bars' }];
const REPEAT_GRIDS = [{ value: '16', label: '1 Bar' }, { value: '8', label: '1/2' }, { value: '4', label: '1/4' }, { value: String(8 / 3), label: '1/6' }, { value: '2', label: '1/8' }, { value: String(4 / 3), label: '1/12' }, { value: '1', label: '1/16' }, { value: String(2 / 3), label: '1/24' }, { value: '0.5', label: '1/32' }];
const REPEAT_MIXES = [{ value: 'mix', label: 'Mix' }, { value: 'insert', label: 'Insert' }, { value: 'gate', label: 'Gate' }] as const;
/** A note value among `choices` for a length in sixteenths, or the sixteenths themselves when a file gave another. */
const sixteenthChoices = (choices: readonly { value: string; label: string }[], v: number) => {
  const near = choices.find((c) => Math.abs(Number(c.value) - v) < 1e-3);
  return { value: near?.value ?? String(v), choices: near ? choices : [...choices, { value: String(v), label: `${Number(v.toFixed(2))}/16` }] };
};
const CHORUS_MODES_SHOWN = [{ value: 'chorus', label: 'Chorus' }, { value: 'ensemble', label: 'Ensemble' }, { value: 'vibrato', label: 'Vibrato' }] as const;
/** The high-pass a Chorus-Ensemble's switch turns on at, and its frequency knob's range (Live 12, 29.8: 20 Hz to 2 kHz). */
const CHORUS_HIGHPASS = { on: 200, lo: 20, hi: 2000 } as const;
/** Settings that do nothing in a mode, drawn dimmed as Live draws them: Vibrato has no Feedback or Dry/Wet. */
const idleIn = (e: Effect, k: string) => (e.kind === 'beatshaper' && shaperIdle(e, k)) || (e.kind === 'autofilter' && k === 'drive' && e.circuit === 'clean') || (e.kind === 'talkbox' && k === 'mouth' && (e.moves !== 'hand' || !!e.sidechain?.track)) || (e.kind === 'chorus' && ((e.mode === 'vibrato' && (k === 'feedback' || k === 'mix')) || (e.mode === 'ensemble' && k === 'feedback'))) || (e.kind === 'echo' && echoIdle(e, k));
/** Echo's knobs that a switch leaves idle: the ms times when synced, the right side's when linked, the filter's when it is off, and so on. */
function echoIdle(e: Extract<Effect, { kind: 'echo' }>, k: string): boolean {
  if (k === 'leftMs' || k === 'rightMs') return e.sync || (k === 'rightMs' && e.link);
  if (k === 'hp' || k === 'hpRes' || k === 'lp' || k === 'lpRes') return !e.filter;
  if (k === 'freq') return e.modSync;
  if (k === 'rate') return !e.modSync;
  if (k === 'gateThreshold' || k === 'gateRelease') return !e.gate;
  if (k === 'duckThreshold' || k === 'duckRelease') return !e.duck;
  if (k === 'decay') return e.reverb <= 0;
  return false;
}
/** Echo's synced times as note values, in sixteenths: straight, dotted and triplet (Live 12's Notes, Dotted, Triplet). */
const ECHO_TIMES = [
  { value: '0.5', label: '1/32' }, { value: String(2 / 3), label: '1/16 T' }, { value: '0.75', label: '1/32 D' }, { value: '1', label: '1/16' }, { value: String(4 / 3), label: '1/8 T' }, { value: '1.5', label: '1/16 D' },
  { value: '2', label: '1/8' }, { value: String(8 / 3), label: '1/4 T' }, { value: '3', label: '1/8 D' }, { value: '4', label: '1/4' }, { value: String(16 / 3), label: '1/2 T' }, { value: '6', label: '1/4 D' },
  { value: '8', label: '1/2' }, { value: '12', label: '1/2 D' }, { value: '16', label: '1 Bar' }, { value: '32', label: '2 Bars' },
];
const ECHO_SWITCHES: readonly { k: EchoFlag; name: string }[] = [
  { k: 'sync', name: 'Sync' }, { k: 'link', name: 'Link' }, { k: 'distort', name: 'Input drive' }, { k: 'invert', name: 'Invert feedback' }, { k: 'filter', name: 'Filter' },
  { k: 'modSync', name: 'Mod sync' }, { k: 'x4', name: 'Mod ×4' }, { k: 'gate', name: 'Gate' }, { k: 'duck', name: 'Ducking' }, { k: 'repitch', name: 'Repitch' },
];
type Chorus = Extract<Effect, { kind: 'chorus' }>;
/** A mode change; a Chorus still where it started moves to where a Vibrato starts, and back, as Live's modes do. */
function setChorusMode(e: Chorus, mode: ChorusMode) {
  const from = mode === 'vibrato' ? CHORUS_START : VIBRATO_START, to = mode === 'vibrato' ? VIBRATO_START : CHORUS_START;
  if ((['delay', 'rate', 'depth'] as const).every((k) => Math.abs(e[k] - from[k]) < 1e-9)) Object.assign(e, to);
  e.mode = mode;
}
const CHORUS_START = { delay: EFFECT_PARAMS.chorus.delay!.start, rate: EFFECT_PARAMS.chorus.rate!.start, depth: EFFECT_PARAMS.chorus.depth!.start } as const;
const DELAY_TIMES = [{ value: '0.25', label: '1/16' }, { value: '0.5', label: '1/8' }, { value: '0.75', label: '3/16' }, { value: '1', label: '1/4' }, { value: '1.5', label: '3/8' }, { value: '2', label: '1/2' }] as const;

/** One effect on the track, as a shared device: on or off, dragged along the chain by its grip, taken off, and its settings. */
const BENCH_ICON = 'M3.5 6.5h3M13.5 13.5h3M6.5 6.5c4 0 3 7 7 7M6.5 6.5a1.5 1.5 0 1 1 0-.01M13.5 13.5a1.5 1.5 0 1 1 0-.01';
/** The button on an effect's head that opens it up in the Workbench. */
const BenchButton = ({ name, onOpen }: { name: string; onOpen: () => void }) => <IconButton label={`Open ${name} in Workbench`} title="See its parts and cables" icon={<Icon d={BENCH_ICON} />} onClick={onOpen} />;

const MOD_NAMES = { lfo: 'LFO', shaper: 'Shaper', follow: 'Envelope Follower' } as const;
const MOD_DETAILS = { lfo: 'Moves a setting up and down in a repeating shape', shaper: 'Moves a setting along a line you draw, round and round', follow: 'Moves a setting with the track’s own level' } as const;
const SHAPE_CHOICES = [{ value: 'sine', label: 'Sine' }, { value: 'triangle', label: 'Triangle' }, { value: 'square', label: 'Square' }, { value: 'saw', label: 'Saw up' }, { value: 'ramp', label: 'Saw down' }] as const;
/** An LFO synced to the song: beats for once round, as note values and bars. */
const SYNC_CHOICES = [{ value: '0.25', label: '1/16' }, { value: '0.5', label: '1/8' }, { value: '1', label: '1/4' }, { value: '2', label: '1/2' }, { value: '4', label: '1 bar' }, { value: '8', label: '2 bars' }, { value: '16', label: '4 bars' }, { value: '32', label: '8 bars' }];
const RATE_MODES = [{ value: 'sync', label: 'Sync' }, { value: 'hz', label: 'Hz' }] as const;
const MISSING_TARGET = ' missing';
/** A shaper's line runs -1 to 1 through one round. */
const SHAPER_RANGE = { lo: -1, hi: 1 } as const;
const timeText = (v: number) => (v < 1 ? `${Math.round(v * 1000)} ms` : `${v.toFixed(2)} s`);

/**
 * A modulator on the track (Live 12's LFO, Shaper and Envelope Follower devices, mapped to one setting): what it moves, and by
 * how much as a share of that setting's range (saved in the setting's own units), then its own settings.
 */
function ModBlock({ mod, at, choices, onChange, onRemove }: { mod: BuiltinModulator; at: number; choices: readonly AutoChoice[]; onChange: (fn: (m: BuiltinModulator) => void, tag?: string) => void; onRemove: () => void }) {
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

/** A track that can key a compressor: any other track, by id and name. */
type SideSource = { id: string; name: string };
const NO_SIDECHAIN = ' none';
/**
 * The compressor's Sidechain section (Live 12 manual, 29.9.1): Audio From picks the track whose level triggers it, Gain
 * raises or lowers that level, and Dry/Wet blends the keyed compression with its own.
 */
/** The track Pump ducks to, Beat Shaper starts with, or Talk Box says the words of: heard before its volume and effects, so it can be turned all the way down. */
function FollowTrack({ effect, label, none, sources, onChange }: { effect: Extract<Effect, { kind: 'pump' | 'beatshaper' | 'talkbox' }>; label: string; none: string; sources: readonly SideSource[]; onChange: (fn: (e: Effect) => void, tag?: string) => void }) {
  const track = effect.sidechain?.track;
  const choices = [{ value: NO_SIDECHAIN, label: none }, ...sources.map((t) => ({ value: t.id, label: t.name || 'Untitled track' }))];
  if (track !== undefined && !sources.some((t) => t.id === track)) choices.push({ value: track, label: 'A track no longer in the song' });
  return <Select label={label} value={track ?? NO_SIDECHAIN} choices={choices}
    onChange={(id) => onChange((e) => { const x = e as { sidechain?: Sidechain }; if (id === NO_SIDECHAIN) delete x.sidechain; else x.sidechain = { track: id }; }, 'fx:side')} />;
}
/** How often Pump ducks, and how long Talk Box's mouth takes, in sixteenths. */
const PUMP_RATES = [{ value: '2', label: '1/8' }, { value: '4', label: '1/4' }, { value: '8', label: '1/2' }, { value: '16', label: '1 Bar' }];
const MOUTH_TIMES = [{ value: '0.5', label: '1/32' }, { value: '1', label: '1/16' }, { value: '2', label: '1/8' }, { value: '3', label: '3/16' }, { value: '4', label: '1/4' }, { value: '8', label: '1/2' }, { value: '16', label: '1 Bar' }];
const VOWEL_CHOICES = [{ value: 'ah', label: 'Ah' }, { value: 'eh', label: 'Eh' }, { value: 'ee', label: 'Ee' }, { value: 'oh', label: 'Oh' }, { value: 'oo', label: 'Oo' }] as const;
const MOUTH_CHOICES = [{ value: 'note', label: 'Each note' }, { value: 'beat', label: 'The beat' }, { value: 'hand', label: 'By hand' }] as const;
/** The track's level over one bar as Pump moves it (mobius-audio pump.rs `swell`). */
function PumpPicture({ amount, length, rate }: { amount: number; length: number; rate: number }) {
  const cycle = Math.min(rate, 16), at = (x: number) => { const p = (x * 16 % cycle) / cycle / Math.max(0.05, length); return 1 - amount * (p >= 1 ? 0 : (1 + Math.cos(Math.PI * p)) / 2); };
  const line = Array.from({ length: 193 }, (_, i) => `${i} ${(44 - 40 * at(Math.min(i / 192, 0.9999))).toFixed(1)}`).join('L');
  return <svg className="studio-pump" viewBox="0 0 192 48" preserveAspectRatio="none" aria-hidden="true"><path className="studio-pump-fill" d={`M0 48L${line}L192 48Z`} /><path className="studio-pump-line" d={`M${line}`} /></svg>;
}
function SidechainSection({ effect, name, sources, onChange }: { effect: Extract<Effect, { kind: 'compressor' | 'gate' | 'device' }>; name: string; sources: readonly SideSource[]; onChange: (fn: (e: Effect) => void, tag?: string) => void }) {
  const side = effect.sidechain;
  const put = (fn: (s: Sidechain) => void, tag: string) => onChange((e) => { const x = e as { sidechain?: Sidechain }; if (x.sidechain) fn(x.sidechain); }, tag);
  /** Changes the sidechain, which goes once it has neither a track nor an EQ. */
  const edit = (fn: (s: Sidechain) => void, tag: string) => onChange((e) => { const x = e as { sidechain?: Sidechain }; const s = { ...(x.sidechain ?? {}) }; fn(s); if (s.track !== undefined || s.eq) x.sidechain = s; else delete x.sidechain; }, tag);
  const choices = [{ value: NO_SIDECHAIN, label: 'None' }, ...sources.map((t) => ({ value: t.id, label: t.name || 'Untitled track' }))];
  if (side?.track !== undefined && !sources.some((t) => t.id === side.track)) choices.push({ value: side.track, label: 'A track no longer in the song' });
  const eq = side?.eq;
  const shapes = eq && (eq.type === 'peaking' || eq.type === 'lowshelf' || eq.type === 'highshelf');
  const putEq = (fn: (q: SideEq) => void, tag: string) => put((s) => { if (s.eq) fn(s.eq); }, tag);
  const hz = (v: number) => (v >= 1000 ? `${(v / 1000).toFixed(1)} kHz` : `${Math.round(v)} Hz`);
  return (
    <section className="studio-fx-side" aria-label={`${name} sidechain`}>
      <h4 className="studio-dev-head">Sidechain</h4>
      <Select label="Audio from" value={side?.track ?? NO_SIDECHAIN} choices={choices}
        onChange={(id) => edit((s) => { if (id === NO_SIDECHAIN) { delete s.track; delete s.pre; delete s.gain; delete s.mix; } else s.track = id; }, 'fx:side')} />
      {side?.track !== undefined && <ParamGrid label={`${name} sidechain settings`} columns={2}>
        <Knob label="Gain" value={side.gain ?? 0} min={SIDECHAIN_GAIN.lo} max={SIDECHAIN_GAIN.hi} step={0.5} origin={0} reset={0} format={(v) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(1)} dB`}
          onChange={(v) => put((s) => { const g = Math.round(v * 10) / 10; if (g === 0) delete s.gain; else s.gain = g; }, 'fx:side-gain')} />
        <Knob label="Dry/Wet" value={side.mix ?? 1} min={0} max={1} step={0.01} reset={1} format={(v) => `${Math.round(v * 100)}%`}
          onChange={(v) => put((s) => { const m = Math.round(v * 100) / 100; if (m === 1) delete s.mix; else s.mix = m; }, 'fx:side-mix')} />
      </ParamGrid>}
      {side?.track !== undefined && <Switch label="Before its volume" detail="Hears the other track before its volume and effects, so it can be turned down and still be followed" checked={!!side.pre} onChange={(on) => put((s) => { if (on) s.pre = true; else delete s.pre; }, 'fx:side-pre')} />}
      {side?.track !== undefined && <p className="studio-dev-note">Ducks under the other track's level. Automatic makeup is off while keyed.</p>}
      {/* The sidechain EQ (Live 12, 29.9.1): only its band of what triggers it counts, with or without another track. */}
      <Switch label="Sidechain EQ" checked={!!eq && eq.on !== false}
        onChange={(on) => edit((s) => { if (on) { s.eq = s.eq ? { ...s.eq } : { type: 'highpass', freq: SIDE_EQ_RANGE.freq.start }; delete s.eq.on; } else if (s.eq) s.eq = { ...s.eq, on: false }; }, 'fx:side-eq')} />
      {eq && eq.on !== false && <>
        <Select label="EQ type" value={eq.type} choices={SIDE_EQ_TYPES} onChange={(v) => putEq((q) => { q.type = v as SideEq['type']; if (!(v === 'peaking' || v === 'lowshelf' || v === 'highshelf')) delete q.gain; }, 'fx:side-eq-type')} />
        <ParamGrid label={`${name} sidechain EQ`} columns={shapes ? 3 : 2}>
          <Knob label="Frequency" value={eq.freq} min={SIDE_EQ_RANGE.freq.lo} max={SIDE_EQ_RANGE.freq.hi} step={1} scale="log" reset={SIDE_EQ_RANGE.freq.start} format={hz} onChange={(v) => putEq((q) => { q.freq = Math.round(v); }, 'fx:side-eq-freq')} />
          <Knob label="Q" value={eq.q ?? SIDE_EQ_RANGE.q.start} min={SIDE_EQ_RANGE.q.lo} max={SIDE_EQ_RANGE.q.hi} step={0.01} scale="log" reset={SIDE_EQ_RANGE.q.start} format={(v) => v.toFixed(2)}
            onChange={(v) => putEq((q) => { const r = Math.round(v * 100) / 100; if (r === SIDE_EQ_RANGE.q.start) delete q.q; else q.q = r; }, 'fx:side-eq-q')} />
          {shapes && <Knob label="EQ gain" value={eq.gain ?? 0} min={SIDE_EQ_RANGE.gain.lo} max={SIDE_EQ_RANGE.gain.hi} step={0.5} origin={0} reset={0} format={(v) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(1)} dB`}
            onChange={(v) => putEq((q) => { const g = Math.round(v * 10) / 10; if (g === 0) delete q.gain; else q.gain = g; }, 'fx:side-eq-gain')} />}
        </ParamGrid>
      </>}
    </section>
  );
}
/** The sidechain EQ's filter types, named as Live's. */
const SIDE_EQ_TYPES = [{ value: 'lowpass', label: 'Low-pass' }, { value: 'highpass', label: 'High-pass' }, { value: 'bandpass', label: 'Band-pass' }, { value: 'notch', label: 'Notch' }, { value: 'peaking', label: 'Bell' }, { value: 'lowshelf', label: 'Low shelf' }, { value: 'highshelf', label: 'High shelf' }];

/** A new effect's id in a stack: the stack's id and a number, unique across its chains (and never a top-level fxN). */
const freshInnerId = (s: StackEffect): string => { const used = new Set(s.chains.flatMap((c) => c.fx.map((e) => e.id))); let n = 1; while (used.has(`${s.id}-${n}`)) n++; return `${s.id}-${n}`; };
const dbText = (g: number) => (g <= 0.0001 ? '−∞ dB' : `${20 * Math.log10(g) > 0 ? '+' : ''}${(20 * Math.log10(g)).toFixed(1)} dB`);

/**
 * A stack of effects (Live 12's Audio Effect Rack, manual 25): its macros as knobs, each mapped to settings in its
 * chains between two ends, then its chains side by side, each with its own volume, pan, mute and effects.
 */
/**
 * A track's instrument stack (Live 12 manual, 25; Live's Instrument Rack): chains side by side, each an instrument of
 * its own that plays the notes in its key and velocity zones, through its own volume and pan, in place of the track's.
 */
function InstrumentStackBlock({ stack, at, on, onToggle, onChange, onRemove, folded, onFold }: {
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

function StackBlock({ effect, at, onChange, onRemove, onEdit, folded, onFold }: {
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
function AbSwitch({ name, b, onSwitch }: { name: string; b: boolean; onSwitch: () => void }) {
  const [shown, other] = b ? ['B', 'A'] : ['A', 'B'];
  return <button type="button" className="studio-ab-switch" aria-label={`${name}: showing ${shown}, switch to ${other}`} title={`Switch to ${other} (P)`} data-b={b || undefined} onClick={onSwitch}>{shown}</button>;
}

function EffectBlock({ effect, at, onChange, onRemove, onEdit, onOpen, folded, onFold, proposed, moved, sources = [] }: {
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
  const values = effect as unknown as Record<string, number>;
  return (
    <DeviceFrame className={`studio-fx studio-fx-${effect.kind}`} title={name} help={EFFECT_DETAILS[effect.kind]} index={at} onRemove={onRemove} onEdit={onEdit} on={effect.on} proposed={proposed?.has(`fx:${effect.id}`)} onToggle={(on) => onChange((e) => { e.on = on; })} collapsed={folded} onCollapse={onFold}
      onCompare={() => onChange(switchAb, 'ab')}
      actions={<><AbSwitch name={name} b={!!effect.b} onSwitch={() => onChange(switchAb, 'ab')} />
        <PresetPicker name={name} device={effectDevice(effect.kind)} factory={FX_PRESETS[effect.kind]} current={settingsOf(effect)} onApply={(p) => onChange((e) => applyEffectPreset(e, p.settings), 'preset')}>
          <button type="button" className="ui-popover-link" onClick={() => onChange(copyAb, 'ab-copy')}><span>Copy {effect.b ? 'B to A' : 'A to B'}</span></button>
        </PresetPicker>{onOpen && <BenchButton name={name} onOpen={onOpen} />}<span className="studio-dev-more"><IconButton label={`Remove ${name}`} icon={<Icon d="M6 6l8 8M14 6l-8 8" />} onClick={onRemove} /></span></>}>
      <div className="studio-fx-body">
      {effect.kind === 'delay' && (
        <Segmented label="Time" wide value={String(effect.time) as (typeof DELAY_TIMES)[number]['value']} choices={DELAY_TIMES} onChange={(v) => onChange((e) => { (e as Extract<Effect, { kind: 'delay' }>).time = Number(v); }, 'fx:time')} />
      )}
      {effect.kind === 'eq' && (
        <EqGraph label="EQ bands" bands={eqBands(effect)} reset={eqBands(newEffect('eq', effect.id) as EqEffect)}
          proposed={proposed && EQ_FIELDS.map((band) => {
            const on = Object.fromEntries(Object.entries(band).map(([field, k]) => [field, proposed.has(`fx:${effect.id}:${k}`)]));
            return Object.values(on).some(Boolean) ? on : undefined;
          })}
          onChange={(i, band) => onChange((e) => { Object.assign(e, eqFromBand(i, band)); }, `fx:band${i}`)} />
      )}
      {effect.kind === 'beatrepeat' && (() => {
        const interval = sixteenthChoices(REPEAT_INTERVALS, effect.interval), grid = sixteenthChoices(REPEAT_GRIDS, effect.grid);
        type Repeat = Extract<Effect, { kind: 'beatrepeat' }>;
        return <>
          <Select label="Interval" value={interval.value} choices={interval.choices} onChange={(v) => onChange((e) => { (e as Repeat).interval = Number(v); }, 'fx:interval')} />
          <Select label="Grid" value={grid.value} choices={grid.choices} onChange={(v) => onChange((e) => { (e as Repeat).grid = Number(v); }, 'fx:grid')} />
          <Segmented label="Mix mode" value={effect.mix} choices={REPEAT_MIXES} onChange={(v) => onChange((e) => { (e as Repeat).mix = v; }, 'fx:mix')} />
        </>;
      })()}
      {effect.kind === 'pump' && <PumpPicture amount={effect.amount} length={effect.length} rate={effect.rate} />}
      {effect.kind === 'beatshaper' && <ShaperPanel effect={effect} onChange={onChange} />}
      {effect.kind === 'talkbox' && (() => {
        type Talk = Extract<Effect, { kind: 'talkbox' }>;
        const time = sixteenthChoices(MOUTH_TIMES, effect.time);
        return <>
          <FollowTrack effect={effect} label="Says" none="Vowels" sources={sources} onChange={onChange} />
          {!effect.sidechain?.track && <>
            <Segmented label="From" value={effect.from} choices={VOWEL_CHOICES} onChange={(v) => onChange((e) => { (e as Talk).from = v; }, 'fx:from')} />
            <Segmented label="To" value={effect.to} choices={VOWEL_CHOICES} onChange={(v) => onChange((e) => { (e as Talk).to = v; }, 'fx:to')} />
            <Select label="Moves with" value={effect.moves} choices={MOUTH_CHOICES} onChange={(v) => onChange((e) => { (e as Talk).moves = v as Talk['moves']; }, 'fx:moves')} />
            {effect.moves !== 'hand' && <Select label="Takes" value={time.value} choices={time.choices} onChange={(v) => onChange((e) => { (e as Talk).time = Number(v); }, 'fx:time')} />}
          </>}
        </>;
      })()}
      {effect.kind === 'chorus' && (
        <Segmented label="Mode" value={effect.mode} choices={CHORUS_MODES_SHOWN} onChange={(v) => onChange((e) => { setChorusMode(e as Chorus, v); }, 'fx:mode')} />
      )}
      {effect.kind !== 'beatrepeat' && effect.kind !== 'chorus' && effect.kind !== 'talkbox' && effect.kind !== 'beatshaper' && Object.entries(EFFECT_WORDS[effect.kind] ?? {}).map(([k, w]) => (
        <Select key={k} label={WORD_NAMES[k] ?? k} value={(effect as unknown as Record<string, string>)[k] ?? w.start} choices={w.choices.map((c) => ({ value: c, label: WORD_NAMES[c] ?? c }))}
          onChange={(v) => onChange((e) => { (e as unknown as Record<string, string>)[k] = v; }, `fx:${k}`)} />
      ))}
      {EFFECT_CELLS[effect.kind].length > 0 && <ParamGrid label={`${name} settings`} columns={4}>
        {EFFECT_CELLS[effect.kind].map(({ k, name: cell, step, log, origin }) => {
          const r = EFFECT_PARAMS[effect.kind][k]!;
          return <Knob key={k} label={cell} value={values[k]!} min={r.lo} max={r.hi} step={step} scale={log ? 'log' : 'linear'} origin={origin} reset={r.start} disabled={idleIn(effect, k)} format={(v) => effectText(effect.kind, k, v)} help={effectHelp(effect.kind, k)} moved={moved?.get(`fx:${effect.id}:${k}`)} proposed={proposed?.has(`fx:${effect.id}:${k}`)} onChange={(v) => onChange((e) => { (e as unknown as Record<string, number>)[k] = v; }, `fx:${k}`)} />;
        })}
        {effect.kind === 'chorus' && (
          <Knob label="High-pass" value={Math.max(CHORUS_HIGHPASS.lo, effect.highpass)} min={CHORUS_HIGHPASS.lo} max={CHORUS_HIGHPASS.hi} step={1} scale="log" reset={CHORUS_HIGHPASS.on}
            disabled={effect.highpass < CHORUS_HIGHPASS.lo} format={(v) => effectText('chorus', 'highpass', v)} help={effectHelp('chorus', 'highpass')} moved={moved?.get(`fx:${effect.id}:highpass`)} proposed={proposed?.has(`fx:${effect.id}:highpass`)}
            onChange={(v) => onChange((e) => { (e as Chorus).highpass = Math.round(v); }, 'fx:highpass')} />
        )}
      </ParamGrid>}
      {effect.kind === 'pump' && (() => {
        const rate = sixteenthChoices(PUMP_RATES, effect.rate);
        return <>
          <FollowTrack effect={effect} label="Ducks to" none="The beat" sources={sources} onChange={onChange} />
          <Select label={effect.sidechain?.track ? 'Swells back within' : 'Every'} value={rate.value} choices={rate.choices} onChange={(v) => onChange((e) => { (e as Extract<Effect, { kind: 'pump' }>).rate = Number(v); }, 'fx:rate')} />
        </>;
      })()}
      {effect.kind === 'beatshaper' && <FollowTrack effect={effect} label="Starts with" none="The beat" sources={sources} onChange={onChange} />}
      {effect.kind === 'echo' && (() => {
        type Echo = Extract<Effect, { kind: 'echo' }>;
        const left = sixteenthChoices(ECHO_TIMES, effect.left), right = sixteenthChoices(ECHO_TIMES, effect.right);
        return <>
          <Select label="Left" value={left.value} choices={left.choices} disabled={!effect.sync} onChange={(v) => onChange((e) => { (e as Echo).left = Number(v); }, 'fx:left')} />
          <Select label="Right" value={right.value} choices={right.choices} disabled={!effect.sync || effect.link} onChange={(v) => onChange((e) => { (e as Echo).right = Number(v); }, 'fx:right')} />
        </>;
      })()}
      {effect.kind === 'limiter' && (
        <div className="studio-fx-switches">
          <Switch label="True peak" detail="Holds the wave between samples too, and eases into each peak" checked={effect.truePeak} onChange={(on) => onChange((e) => { (e as Extract<Effect, { kind: 'limiter' }>).truePeak = on; }, 'fx:truePeak')} />
          <Switch label="Soft clip" detail="Rounds the sharpest peaks off, so a beat gets louder before it gets flat" checked={effect.softClip} onChange={(on) => onChange((e) => { (e as Extract<Effect, { kind: 'limiter' }>).softClip = on; }, 'fx:softClip')} />
        </div>
      )}
      {effect.kind === 'drumbuss' && (
        <div className="studio-fx-switches">
          <Switch label="Comp" checked={effect.comp} onChange={(on) => onChange((e) => { (e as Extract<Effect, { kind: 'drumbuss' }>).comp = on; }, 'fx:comp')} />
          <Switch label="Force To Note" checked={effect.force} onChange={(on) => onChange((e) => { (e as Extract<Effect, { kind: 'drumbuss' }>).force = on; }, 'fx:force')} />
        </div>
      )}
      {effect.kind === 'echo' && (
        <div className="studio-fx-switches">
          {ECHO_SWITCHES.map(({ k, name: label }) => <Switch key={k} label={label} checked={effect[k]} onChange={(on) => onChange((e) => { (e as Extract<Effect, { kind: 'echo' }>)[k] = on; }, `fx:${k}`)} />)}
        </div>
      )}
      {effect.kind === 'chorus' && (
        <div className="studio-fx-switches">
          <Switch label="High-pass filter" checked={effect.highpass >= CHORUS_HIGHPASS.lo} onChange={(on) => onChange((e) => { (e as Chorus).highpass = on ? CHORUS_HIGHPASS.on : 0; }, 'fx:highpass')} />
          <Switch label="Invert feedback" checked={effect.invert} disabled={idleIn(effect, 'feedback')} onChange={(on) => onChange((e) => { (e as Chorus).invert = on; }, 'fx:invert')} />
        </div>
      )}
      {(effect.kind === 'compressor' || effect.kind === 'gate') && <SidechainSection effect={effect} name={name} sources={sources} onChange={onChange} />}
      </div>
    </DeviceFrame>
  );
}

/** A song's own device on the track: its name, what it is for, and the knobs its file names as controls. */
function DeviceBlock({ effect, at, onChange, onRemove, onEdit, onOpen, folded, onFold, proposed, moved, sources = [] }: {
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

const DETAIL_VIEWS = [{ value: 'notes', label: 'Notes' }, { value: 'device', label: 'Devices' }] as const;
/** The song's two views: its clips to launch and try against each other, and the song laid out from start to end. */
const VIEWS = [{ id: 'session', name: 'Session', keys: 'Alt+1' }, { id: 'arrange', name: 'Arrange', keys: 'Alt+2' }] as const;
const LENGTH_CHOICES = CLIP_BARS.map((b) => ({ value: String(b), label: `${b} ${b === 1 ? 'bar' : 'bars'}` }));
/** The octaves a melody's steps can start from, named by the two octaves they show. */
const OCTAVE_CHOICES = [1, 2, 3, 4, 5, 6].map((o) => ({ value: String(o), label: `C${o}–C${o + 2}` }));
const STEP_VIEWS = [{ value: 'notes', label: 'Piano roll' }, { value: 'steps', label: 'Steps' }] as const;
/** The drums bottom to top, as pads and step rows read them: kick first. */
const DRUMS_UP = [...DRUMS].reverse();
const COUNT_IN_KEY = 'mobius.music.countIn';
const KNOBS_KEY = 'mobius.music.recordKnobs';
/** The kit's sixteen pads as the grid lays them out, four by four with the kick at the bottom left (as Live's Drum Rack). */
const PAD_BANK = [12, 8, 4, 0].flatMap((row) => PADS.slice(row, row + 4));
/** The keys that play the pads while the grid has focus, laid out as the pads are. */
const PAD_KEYS = ['1', '2', '3', '4', 'Q', 'W', 'E', 'R', 'A', 'S', 'D', 'F', 'Z', 'X', 'C', 'V'];
const DS_NOTES: Record<DsType, string> = {
  kick: 'A sine swept down by Env, with Drive, OT overtones, a softer Attack and a Click.',
  snare: 'A pitched body (Color) and filtered noise (Tone).',
  clap: 'Bursts of noise, Sloppy apart and Spread left and right, then a Tail.',
  hat: 'Noise and a metallic tone through a high-pass at Tone.',
  tom: 'A body bent down by Bend, with membrane resonances (Tone) and a filter (Color).',
  cymbal: 'Square waves and noise through a high-pass at Tone.',
  fm: 'A sine modulated by another (Amnt) with feedback, Mod setting the modulator’s ratio, through a low-pass at Tone.',
  clang: 'Two cowbell tones, noise and a filter; with Clave on, a clave with Repeats.',
};
const DS_CHOICES = [{ value: 'kit', label: 'Kit drum' }, ...DS_TYPES.map((t) => ({ value: t, label: DS_NAMES[t] }))];
const CHOKE_CHOICES = [{ value: '0', label: 'None' }, ...Array.from({ length: MAX_CHOKE }, (_, i) => ({ value: String(i + 1), label: String(i + 1) }))];
const dsText = (unit: DsUnit, v: number) => (unit === 'hz' ? `${Math.round(v)} Hz` : unit === 'st' ? `${v > 0 ? '+' : ''}${Math.round(v)} st` : unit === 's' ? (v < 1 ? `${Math.round(v * 1000)} ms` : `${v.toFixed(2)} s`) : `${Math.round(v * 100)}%`);
const PAD_CELLS: readonly { k: PadSetting; name: string; step: number; log?: boolean; format: (v: number) => string }[] = [
  { k: 'tune', name: 'Tune', step: 1, format: (v) => kitText('tune', v) },
  { k: 'decay', name: 'Decay', step: 0.01, log: true, format: (v) => kitText('decay', v) },
  { k: 'level', name: 'Level', step: 0.01, format: (v) => `${Math.round(v * 100)}%` },
  { k: 'pan', name: 'Pan', step: 0.01, format: panText },
];
const INSTRUMENT_CHOICES = INSTRUMENTS.map((i) => ({ value: i, label: INSTRUMENT_NAMES[i] }));
const EXCITER_CHOICES = [{ value: 'pluck', label: 'Pluck' }, { value: 'hammer', label: 'Hammer' }, { value: 'bow', label: 'Bow' }] as const;
const EXCITER_NOTES: Record<Exciter, string> = { pluck: 'Plucked: it rings on by itself, like a guitar or harp.', hammer: 'Struck: a hammer hits it once, like a piano or dulcimer.', bow: 'Bowed: it sounds for as long as the note is held.' };
const pct = (v: number) => `${Math.round(v * 100)}%`;
const STRING_CELLS: { k: Exclude<keyof StringSound, 'exciter'>; name: string; log?: boolean; format: (v: number) => string }[] = [
  { k: 'decay', name: 'Decay', log: true, format: (v) => (v < 1 ? `${Math.round(v * 1000)} ms` : `${v.toFixed(1)} s`) },
  { k: 'damping', name: 'Damping', format: pct },
  { k: 'position', name: 'Position', format: pct },
  { k: 'tone', name: 'Tone', format: pct },
];
const RESONATOR_CHOICES = [{ value: 'marimba', label: 'Marimba' }, { value: 'beam', label: 'Beam' }, { value: 'membrane', label: 'Membrane' }, { value: 'plate', label: 'Plate' }, { value: 'pipe', label: 'Pipe' }, { value: 'bell', label: 'Bell' }] as const;
const RESONATOR_NOTES: Record<Resonator, string> = {
  marimba: 'A tuned bar: its partials two octaves and a third above, like a marimba or vibraphone.',
  beam: 'A free bar left untuned: bright, clangy partials, like a xylophone or glockenspiel.',
  membrane: 'A drum skin: its partials close together and out of tune, like a tom or tabla.',
  plate: 'A square metal plate: dense partials, like a gong or sheet of steel.',
  pipe: 'A pipe closed at one end: only the odd harmonics, hollow like a tubular chime.',
  bell: 'A bell: a hum an octave below, a minor third above, and a bright nominal.',
};
const MALLET_CELLS: { k: Exclude<keyof MalletSound, 'resonator'>; name: string; log?: boolean; format: (v: number) => string }[] = [
  { k: 'decay', name: 'Decay', log: true, format: (v) => (v < 1 ? `${Math.round(v * 1000)} ms` : `${v.toFixed(1)} s`) },
  { k: 'material', name: 'Material', format: (v) => (v < 0.05 ? 'Metal' : v > 0.95 ? 'Wood' : pct(v)) },
  { k: 'hardness', name: 'Hardness', format: pct },
  { k: 'position', name: 'Position', format: pct },
];
const RECORDED_CHOICES = RECORDED.map((n) => ({ value: n, label: RECORDED_NAMES[n] }));
const RECORDED_NOTES: Record<RecordedName, string> = {
  strings: 'Cellos below, violins above, on one keyboard.',
  violins: 'A section of violins, each note held with vibrato.',
  cellos: 'A section of cellos, each note held with vibrato.',
  'short-strings': 'Cellos with the bow bounced off the string: short and driving.',
  brass: 'Tuba, trombones and horns, each where it plays best.',
  horns: 'A French horn: round when soft, bold when loud.',
  trombones: 'A tenor trombone: dark when soft, brassy when loud.',
  tuba: 'A tuba, for the floor under everything.',
  piano: 'An old upright piano, close and woody.',
  'concert-drums': 'The bass drum on C1 and below, timpani above it.',
};
const RECORDED_CELLS: { k: Exclude<keyof RecordedSound, 'name'>; name: string; format: (v: number) => string }[] = [
  { k: 'attack', name: 'Swell in', format: (v) => secs(v) },
  { k: 'release', name: 'Die away', format: (v) => secs(v) },
  { k: 'tone', name: 'Tone', format: pct },
  { k: 'dynamics', name: 'Dynamics', format: pct },
];
const FORK_CHOICES = [{ value: 'tine', label: 'Tine' }, { value: 'reed', label: 'Reed' }] as const;
const FORK_NOTES: Record<Fork, string> = {
  tine: 'A tine and tone bar over a magnetic pickup: round and bell-like, barking when played hard.',
  reed: 'A steel reed by an electrostatic pickup: reedier and shorter, with a nasal growl when played hard.',
};
const ELECTRIC_CELLS: { k: Exclude<keyof ElectricSound, 'fork'>; name: string; log?: boolean; format: (v: number) => string }[] = [
  { k: 'decay', name: 'Decay', log: true, format: (v) => (v < 1 ? `${Math.round(v * 1000)} ms` : `${v.toFixed(1)} s`) },
  { k: 'hardness', name: 'Hardness', format: pct },
  { k: 'bell', name: 'Bell', format: pct },
  { k: 'drive', name: 'Drive', format: pct },
];
const TABLE_CHOICES = [...TABLES, 'user' as const].map((t) => ({ value: t, label: TABLE_NAMES[t] }));
const SUB_OCTAVE_CHOICES = [{ value: '-1', label: '-1 oct' }, { value: '-2', label: '-2 oct' }] as const;
const secs = (v: number) => (v < 1 ? `${Math.round(v * 1000)} ms` : `${v.toFixed(2)} s`);
const semis = (v: number) => `${v > 0 ? '+' : ''}${Math.round(v)} st`;
const cents = (v: number) => `${v > 0 ? '+' : ''}${Math.round(v)} ct`;
type WaveCell = { k: WavetableKnob; name: string; log?: boolean; format: (v: number) => string };
const oscCells = (n: 1 | 2): WaveCell[] => [
  { k: `position${n}`, name: 'Position', format: pct },
  { k: `level${n}`, name: 'Level', format: pct },
  { k: `transpose${n}`, name: 'Transpose', format: semis },
  { k: `detune${n}`, name: 'Detune', format: cents },
];
/** FM's operator knobs, each with what it does for the info line under the devices. */
const FM_CELLS: { k: keyof FmOperator; name: string; log?: boolean; format: (v: number) => string; help: string }[] = [
  { k: 'ratio', name: 'Ratio', log: true, format: (v) => `×${Number(v.toFixed(2))}`, help: 'Its pitch as a multiple of the note’s: whole numbers stay in tune, others ring like a bell.' },
  { k: 'level', name: 'Level', format: pct, help: 'A carrier’s loudness; a modulator’s, how far it bends what it modulates: more is brighter.' },
  { k: 'attack', name: 'Attack', log: true, format: secs, help: 'How long its level takes to rise.' },
  { k: 'decay', name: 'Decay', log: true, format: secs, help: 'How long it takes to fall to Sustain.' },
  { k: 'sustain', name: 'Sustain', format: pct, help: 'Where it stays while the key is held.' },
  { k: 'release', name: 'Release', log: true, format: secs, help: 'How long it takes to fade once the key is let go.' },
];
const FM_NAMES = ['Stack', 'Two into one', 'Branch', 'Y', 'Two pairs', 'One into three', 'Three and one', 'Organ'];
const FM_CHOICES = FM_NAMES.map((name, i) => ({ value: String(i + 1), label: `${i + 1} · ${name}` }));
/** What an operator does in algorithm `a` (1 to 8): heard, or modulating others. */
function fmRole(a: number, op: number): string {
  const alg = FM_ALGORITHMS[a - 1]!;
  const into = alg.mods.map((m, i) => (m.includes(op) ? i + 1 : 0)).filter(Boolean);
  const heard = alg.carriers.includes(op);
  if (heard && into.length === 0) return 'Heard';
  if (into.length === 0) return 'Silent here';
  return `${heard ? 'Heard, and into' : 'Into'} ${into.join(' and ')}`;
}
/**
 * The algorithm drawn: operators as numbered boxes, the heard ones along the bottom, each modulator over what it
 * modulates, and operator 4's feedback as a loop.
 */
function FmDiagram({ algorithm, feedback }: { algorithm: number; feedback: number }) {
  const alg = FM_ALGORITHMS[algorithm - 1]!;
  // How far up each operator sits: heard at 0, a modulator one above the highest it modulates.
  const row = [0, 0, 0, 0];
  for (let op = 1; op <= 4; op++) {
    const targets = alg.mods.map((m, i) => (m.includes(op) ? i : -1)).filter((i) => i >= 0);
    if (targets.length > 0) row[op - 1] = 1 + Math.max(...targets.map((i) => row[i]!));
  }
  const rows = Math.max(...row) + 1;
  const W = 132, gap = 36, H = 14 + rows * gap, box = 18;
  const pos = [1, 2, 3, 4].map((op) => {
    const same = [1, 2, 3, 4].filter((o) => row[o - 1] === row[op - 1]);
    const k = same.indexOf(op);
    return { x: ((k + 1) * W) / (same.length + 1), y: H - 20 - row[op - 1]! * gap };
  });
  return (
    <svg className="studio-fm-diagram" viewBox={`0 0 ${W} ${H}`} width={W} height={H} role="img" aria-label={`Algorithm ${algorithm}: ${FM_NAMES[algorithm - 1]}`}>
      {alg.mods.flatMap((m, i) => m.map((from) => <line key={`${from}-${i}`} x1={pos[from - 1]!.x} y1={pos[from - 1]!.y + box / 2} x2={pos[i]!.x} y2={pos[i]!.y - box / 2} />))}
      {alg.carriers.map((c) => <line key={`out${c}`} x1={pos[c - 1]!.x} y1={pos[c - 1]!.y + box / 2} x2={pos[c - 1]!.x} y2={H - 1} data-out="true" />)}
      {feedback > 0 && <path d={`M ${pos[3]!.x + box / 2} ${pos[3]!.y} h 7 v ${-box / 2 - 4} h ${-box / 2 - 7} v 4`} data-loop="true" />}
      {pos.map((p, i) => (
        <g key={i} data-heard={alg.carriers.includes(i + 1) || undefined}>
          <rect x={p.x - box / 2} y={p.y - box / 2} width={box} height={box} rx={4} />
          <text x={p.x} y={p.y + 4}>{i + 1}</text>
        </g>
      ))}
    </svg>
  );
}
/** Analog's panel: the four that make its character first, then what it is made of. */
type AnalogCell = { k: AnalogKnob; name: string; log?: boolean; format: (v: number) => string; help: string };
const hertz = (v: number) => (v < 1000 ? `${Math.round(v)} Hz` : `${(v / 1000).toFixed(1)} kHz`);
const ANALOG_GROUPS: { name: string; cells: AnalogCell[] }[] = [
  { name: 'Character', cells: [
    { k: 'cutoff', name: 'Brightness', log: true, format: hertz, help: 'Where the filter closes: lower is darker and rounder.' },
    { k: 'resonance', name: 'Resonance', format: pct, help: 'How much it rings where it closes; all the way up, it sings by itself.' },
    { k: 'drive', name: 'Drive', format: pct, help: 'How hard the sound is pushed into the filter: thicker, then rougher.' },
    { k: 'drift', name: 'Drift', format: pct, help: 'How unsteady it is: tuning, filter and timing that are never quite the same twice.' },
  ] },
  { name: 'Oscillators', cells: [
    { k: 'second', name: 'Second', format: pct, help: 'How loud the second oscillator is.' },
    { k: 'interval', name: 'Interval', format: semis, help: 'How far the second one is from the note.' },
    { k: 'detune', name: 'Detune', format: (v) => `${Math.round(v)} ct`, help: 'How far apart the two are tuned: a little beats slowly, more sounds like many.' },
    { k: 'width', name: 'Pulse width', format: pct, help: 'How long of each round a pulse is up: 50% is hollow, thinner is more nasal.' },
    { k: 'sub', name: 'Sub', format: pct, help: 'A square an octave below.' },
    { k: 'noise', name: 'Noise', format: pct, help: 'Hiss, for breath and hits.' },
  ] },
  { name: 'Filter envelope', cells: [
    { k: 'filterEnv', name: 'Opens', format: (v) => `${v > 0 ? '+' : ''}${(v * 5).toFixed(1)} oct`, help: 'How far each note opens the filter, or closes it.' },
    { k: 'filterAttack', name: 'Attack', log: true, format: secs, help: 'How long it takes to open.' },
    { k: 'filterDecay', name: 'Decay', log: true, format: secs, help: 'How long it takes to fall back.' },
    { k: 'filterSustain', name: 'Sustain', format: pct, help: 'How open it stays while the key is held.' },
    { k: 'track', name: 'Follows keys', format: pct, help: 'How much brighter higher notes are.' },
  ] },
  { name: 'Envelope', cells: [
    { k: 'attack', name: 'Attack', log: true, format: secs, help: 'How long a note takes to come in.' },
    { k: 'decay', name: 'Decay', log: true, format: secs, help: 'How long it takes to fall to Sustain.' },
    { k: 'sustain', name: 'Sustain', format: pct, help: 'How loud it stays while the key is held.' },
    { k: 'release', name: 'Release', log: true, format: secs, help: 'How long it takes to fade once the key is let go.' },
  ] },
  { name: 'Playing', cells: [
    { k: 'glide', name: 'Glide', format: (v) => (v < 0.005 ? 'Off' : secs(v)), help: 'How long a note slides from the one before it.' },
  ] },
];
const ANALOG_WAVE_CHOICES = [{ value: 'saw', label: 'Saw' }, { value: 'pulse', label: 'Pulse' }, { value: 'triangle', label: 'Triangle' }] as const;
/** Wavetable's panel (Live 12's Wavetable): its two oscillators, then the sub and unison, filter, envelope and modulation. */
const WAVETABLE_GROUPS: { name: string; cells: WaveCell[] }[] = [
  { name: 'Sub and Unison', cells: [
    { k: 'sub', name: 'Sub', format: pct },
    { k: 'unison', name: 'Unison', format: (v) => (Math.round(v) === 1 ? 'Off' : `${Math.round(v)} voices`) },
    { k: 'spread', name: 'Spread', format: pct },
    { k: 'fm', name: 'FM', format: pct },
  ] },
  { name: 'Filter', cells: [
    { k: 'cutoff', name: 'Cutoff', log: true, format: (v) => (v < 1000 ? `${Math.round(v)} Hz` : `${(v / 1000).toFixed(1)} kHz`) },
    { k: 'resonance', name: 'Resonance', format: pct },
    { k: 'filterEnv', name: 'Env', format: pct },
  ] },
  { name: 'Envelope', cells: [
    { k: 'attack', name: 'Attack', log: true, format: secs },
    { k: 'decay', name: 'Decay', log: true, format: secs },
    { k: 'sustain', name: 'Sustain', format: pct },
    { k: 'release', name: 'Release', log: true, format: secs },
  ] },
  { name: 'Modulation', cells: [
    { k: 'lfoRate', name: 'LFO Rate', log: true, format: (v) => `${v < 1 ? v.toFixed(2) : v.toFixed(1)} Hz` },
    { k: 'lfoPosition', name: 'LFO Position', format: pct },
    { k: 'envPosition', name: 'Env Position', format: (v) => `${v > 0 ? '+' : ''}${Math.round(v * 100)}%` },
    { k: 'modDecay', name: 'Env Decay', log: true, format: secs },
  ] },
];
/** The Song tempo lane's range, as the window's tempo field. */
const TEMPO_LANE = { lo: TEMPO_MIN, hi: TEMPO_MAX };
const UNIT_CHOICES = SIGNATURE_UNITS.map((u) => ({ value: String(u), label: String(u) }));
const KEY_CHOICES = KEYS.map((k) => ({ value: k, label: k }));
const FOLLOW_CHOICES = FOLLOW_ACTIONS.map((a) => ({ value: a, label: FOLLOW_NAMES[a] }));
const GRID_CHOICES = GRIDS.map((g) => ({ value: String(g.beats), label: g.label }));

const SAMPLER_MODES = [{ value: 'classic', label: 'Classic' }, { value: 'oneshot', label: 'One-Shot' }, { value: 'slice', label: 'Slicing' }, { value: 'grain', label: 'Grain' }] as const;
/** Grain's knobs, each with what it does for the info line under the devices. */
const GRAIN_CELLS: { k: keyof GrainSettings; name: string; log?: boolean; format: (v: number) => string; help: string }[] = [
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
function SamplerSection({ track, songPath, tempo, onTrack, onNotesInOrder }: { track: Track; songPath: string; tempo: number; onTrack: (fn: (t: Track) => void, tag?: string) => void; onNotesInOrder?: (notes: SongNote[]) => void }) {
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
export function StudioDevice({ track, tempo = 120, onNotesInOrder, onTrack, onOpen, proposed, songPath = '', songKey = 'C major', sources = [], returns = [], levelOf, playing = false, plugins = [], onAddPlugin, instruments = [], onPluginInstrument }: {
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
  const strung = own ? stringOf(own) : null;
  const setString = (patch: Partial<StringSound>, tag: string) => onTrack((t) => { if (t.instrument !== 'string') return; t.string = { ...STRING_DEFAULTS, ...t.string, ...patch }; }, `string:${tag}`);
  const struck = own ? malletOf(own) : null;
  const setMallet = (patch: Partial<MalletSound>, tag: string) => onTrack((t) => { if (t.instrument !== 'mallet') return; t.mallet = { ...MALLET_DEFAULTS, ...t.mallet, ...patch }; }, `mallet:${tag}`);
  const real = own ? recordedOf(own) : null;
  const setRecorded = (patch: Partial<RecordedSound>, tag: string) => onTrack((t) => {
    if (t.instrument !== 'recorded') return;
    // A track still called what it plays goes on being called that.
    if (patch.name && t.name === playedName(t)) t.name = RECORDED_NAMES[patch.name];
    t.recorded = { ...RECORDED_DEFAULTS, ...t.recorded, ...patch };
  }, `recorded:${tag}`);
  const keyed = own ? electricOf(own) : null;
  const setElectric = (patch: Partial<ElectricSound>, tag: string) => onTrack((t) => { if (t.instrument !== 'electric') return; t.electric = { ...ELECTRIC_DEFAULTS, ...t.electric, ...patch }; }, `electric:${tag}`);
  const waved = own ? wavetableOf(own) : null;
  const analog = own ? analogOf(own) : null;
  const setAnalog = (patch: Partial<AnalogSound>, tag: string) => onTrack((t) => { if (t.instrument !== 'analog') return; t.analog = { ...ANALOG_DEFAULTS, ...t.analog, ...patch }; overrideFilter(t, patch); }, `analog:${tag}`);
  const fmd = own ? fmOf(own) : null;
  const setFm = (patch: Partial<FmSound>, tag: string) => onTrack((t) => { if (t.instrument !== 'fm') return; t.fm = { ...(fmOf(t) ?? FM_DEFAULTS), ...patch }; overrideFilter(t, patch); }, `fm:${tag}`);
  const setOperator = (i: number, patch: Partial<FmOperator>, tag: string) => onTrack((t) => {
    if (t.instrument !== 'fm') return;
    const f = fmOf(t) ?? FM_DEFAULTS;
    t.fm = { ...f, operators: f.operators.map((o, k) => (k === i ? { ...o, ...patch } : { ...o })) as FmSound['operators'] };
  }, `fm:op${i + 1}.${tag}`);
  const built = own && own.instrument === 'device' ? own.device ?? null : null;
  const setWavetable = (patch: Partial<WavetableSound>, tag: string) => onTrack((t) => { if (t.instrument !== 'wavetable') return; t.wavetable = { ...WAVETABLE_DEFAULTS, ...t.wavetable, ...patch }; overrideFilter(t, patch); }, `wavetable:${tag}`);
  const waveKnob = ({ k, name, log, format }: WaveCell) => (
    <Knob key={k} label={name} value={waved![k]} min={WAVETABLE_RANGE[k].lo} max={WAVETABLE_RANGE[k].hi} step={WAVETABLE_RANGE[k].whole ? 1 : 0.01} scale={log ? 'log' : 'linear'} origin={k === 'envPosition' ? 0 : WAVETABLE_DEFAULTS[k]} reset={WAVETABLE_DEFAULTS[k]} format={format}
      moved={k === 'cutoff' || k === 'resonance' ? moved.get(`synth:${k}`) : undefined}
      proposed={proposed?.has(`wavetable:${k}`)} onChange={(v) => setWavetable({ [k]: WAVETABLE_RANGE[k].whole ? Math.round(v) : v }, k)} />
  );
  const kit = own ? kitOf(own) : null;
  // A hand on the filter overrides its automation until re-enabled (Live 12, 25.4), as on an effect.
  const overrideFilter = (t: Track, patch: { cutoff?: number; resonance?: number }) => { if (patch.cutoff !== undefined) override(t, 'synth:cutoff'); if (patch.resonance !== undefined) override(t, 'synth:resonance'); };
  const set = (k: keyof Sound, v: number) => onTrack((t) => { if (!isSynth(t.instrument)) return; t.sound = { ...(t.sound ?? SOUND_DEFAULTS[t.instrument]), [k]: v }; overrideFilter(t, { [k]: v }); }, `sound:${k}`);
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
  const filterMoved = moved.get('synth:cutoff') ?? moved.get('synth:resonance');
  return (
    <div className="studio-device-view" style={{ '--tc': `var(--c-${track.color})` } as CSSProperties}>
    <DeviceOverview devices={listed} row={row} folded={allFolded}
      onFoldAll={(on) => setFolded((f) => { const next = new Set(f); for (const d of foldable) { if (on) next.add(d.key); else next.delete(d.key); } return next; })} />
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
      {/* Then the instrument, as sound flows: its switch bypasses it alone, as each effect's does (M mutes the track). */}
      <DeviceFrame className="studio-instrument" title={instrumentName} index={0} meter={levelOf && fx.length > 0 && !track.stack ? meter('@in') : undefined} on={track.instrumentOn !== false} onToggle={(on) => onTrack((t) => { if (on) delete t.instrumentOn; else t.instrumentOn = false; })}
        collapsed={folded.has(`${track.id}:instrument`)} onCollapse={fold(`${track.id}:instrument`)}
        lead={track.kind === 'sampler' ? undefined : (
          // Hot-swap (Live 12, 23.2.4): another instrument in its place, right by its name.
          <Menu label="Swap instrument" entries={[...INSTRUMENT_CHOICES.map((c): MenuEntry => ({ label: c.label, checked: !plugged && c.value === track.instrument, run: () => { onTrack((t) => { if (t.kind !== 'plugin' && t.instrument === c.value) return; dropPluginInstrument(t); t.instrument = c.value; delete t.sound; delete t.kit; delete t.pads; delete t.string; delete t.mallet; delete t.electric; delete t.wavetable; delete t.fm; delete t.analog; delete t.recorded; delete t.device; if (c.value === 'device') t.device = newInstrumentDevice(); }); if (c.value === 'device' && track.instrument !== 'device') onOpen?.('instrument'); } })),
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
          {sound && base && SOUND_GROUPS.filter((g) => track.kind !== 'sampler' || g.name === 'Envelope').map((g) => (
            <section key={g.name} className="studio-dev-section studio-dev-col" data-graph={g.name === 'Filter' || g.name === 'Envelope' || undefined} aria-label={g.name}>
              <h4 className="studio-dev-head">{g.name}{g.name === 'Filter' && filterMoved && <span className="ui-moved-dot" data-moved={filterMoved} role="img" aria-label={MOVED_WORDS[filterMoved]} title={MOVED_WORDS[filterMoved]} />}</h4>
              {g.name === 'Filter' && (
                <FilterGraph label="Filter curve" value={{ cutoff: sound.cutoff, resonance: sound.resonance }}
                  proposed={proposed && { cutoff: proposed.has('sound:cutoff'), resonance: proposed.has('sound:resonance') }} reset={{ cutoff: base.cutoff, resonance: base.resonance }}
                  min={SOUND_RANGE.cutoff.lo} max={SOUND_RANGE.cutoff.hi} envAmount={sound.envAmount}
                  onEnvAmount={(v) => set('envAmount', v)} envAmountReset={base.envAmount}
                  onChange={(f) => setMany({ cutoff: f.cutoff, resonance: f.resonance }, 'filter')} />
              )}
              {g.name === 'Envelope' && (
                <EnvelopeGraph label="Envelope shape" value={sound} reset={base}
                  proposed={proposed && { attack: proposed.has('sound:attack'), decay: proposed.has('sound:decay'), sustain: proposed.has('sound:sustain'), release: proposed.has('sound:release') }}
                  onChange={(env) => setMany({ attack: env.attack, decay: env.decay, sustain: env.sustain, release: env.release }, 'envelope')} />
              )}
              {g.cells.length > 0 && <ParamGrid label={g.name} columns={2}>
                {g.cells.map(([k, name]) => <DeviceSlider key={k} name={name} k={k} value={sound[k]} base={base[k]} proposed={proposed?.has(`sound:${k}`)} onChange={(v) => set(k, v)} />)}
              </ParamGrid>}
            </section>
          ))}
          {/* A modelled string (Live 12's Tension): what sets it going, then the string itself. */}
          {strung && (
            <section className="studio-dev-section studio-dev-col" aria-label="String">
              <h4 className="studio-dev-head">String</h4>
              <Select label="Exciter" value={strung.exciter} choices={EXCITER_CHOICES} onChange={(e) => setString({ exciter: e }, 'exciter')} />
              <ParamGrid label="String" columns={2}>
                {STRING_CELLS.map(({ k, name, log, format }) => (
                  <Knob key={k} label={name} value={strung[k]} min={STRING_RANGE[k].lo} max={STRING_RANGE[k].hi} step={0.01} scale={log ? 'log' : 'linear'} origin={STRING_DEFAULTS[k]} reset={STRING_DEFAULTS[k]} format={format}
                    proposed={proposed?.has(`string:${k}`)} onChange={(v) => setString({ [k]: v }, k)} />
                ))}
              </ParamGrid>
              <p className="studio-dev-note">{EXCITER_NOTES[strung.exciter]}</p>
            </section>
          )}
          {/* A struck resonator (Live 12's Collision): what is struck, then how and with what. */}
          {struck && (
            <section className="studio-dev-section studio-dev-col" aria-label="Mallet">
              <h4 className="studio-dev-head">Mallet</h4>
              <Select label="Resonator" value={struck.resonator} choices={RESONATOR_CHOICES} onChange={(r) => setMallet({ resonator: r }, 'resonator')} />
              <ParamGrid label="Mallet" columns={2}>
                {MALLET_CELLS.map(({ k, name, log, format }) => (
                  <Knob key={k} label={name} value={struck[k]} min={MALLET_RANGE[k].lo} max={MALLET_RANGE[k].hi} step={0.01} scale={log ? 'log' : 'linear'} origin={MALLET_DEFAULTS[k]} reset={MALLET_DEFAULTS[k]} format={format}
                    proposed={proposed?.has(`mallet:${k}`)} onChange={(v) => setMallet({ [k]: v }, k)} />
                ))}
              </ParamGrid>
              <p className="studio-dev-note">{RESONATOR_NOTES[struck.resonator]}</p>
            </section>
          )}
          {/* A recorded instrument: which one, then how it is played. */}
          {real && (
            <section className="studio-dev-section studio-dev-col" aria-label="Recorded">
              <h4 className="studio-dev-head">Recorded</h4>
              <Select label="Instrument" value={real.name} choices={RECORDED_CHOICES} onChange={(n) => setRecorded({ name: n }, 'name')} />
              <ParamGrid label="Recorded" columns={2}>
                {RECORDED_CELLS.map(({ k, name, format }) => {
                  const rest = k === 'release' ? RECORDED_RELEASE[real.name] : RECORDED_DEFAULTS[k];
                  return (
                    <Knob key={k} label={name} value={real[k] ?? rest} min={RECORDED_RANGE[k].lo} max={RECORDED_RANGE[k].hi} step={0.01} origin={rest} reset={rest} format={format}
                      proposed={proposed?.has(`recorded:${k}`)} onChange={(v) => setRecorded({ [k]: v }, k)} />
                  );
                })}
              </ParamGrid>
              <p className="studio-dev-note">{RECORDED_NOTES[real.name]} Recorded from {noteName(RECORDED_KEYS[real.name].low)} to {noteName(RECORDED_KEYS[real.name].high)}.</p>
            </section>
          )}
          {/* An electric piano (Live 12's Electric): the fork, then the hammer and the pickup. */}
          {keyed && (
            <section className="studio-dev-section studio-dev-col" aria-label="Electric">
              <h4 className="studio-dev-head">Electric</h4>
              <Select label="Fork" value={keyed.fork} choices={FORK_CHOICES} onChange={(f) => setElectric({ fork: f }, 'fork')} />
              <ParamGrid label="Electric" columns={2}>
                {ELECTRIC_CELLS.map(({ k, name, log, format }) => (
                  <Knob key={k} label={name} value={keyed[k]} min={ELECTRIC_RANGE[k].lo} max={ELECTRIC_RANGE[k].hi} step={0.01} scale={log ? 'log' : 'linear'} origin={ELECTRIC_DEFAULTS[k]} reset={ELECTRIC_DEFAULTS[k]} format={format}
                    proposed={proposed?.has(`electric:${k}`)} onChange={(v) => setElectric({ [k]: v }, k)} />
                ))}
              </ParamGrid>
              <p className="studio-dev-note">{FORK_NOTES[keyed.fork]}</p>
            </section>
          )}
          {/* An instrument device (Live's Max Instrument): its knobs here, its parts and cables in the Workbench. */}
          {built && (
            <section className="studio-dev-section studio-dev-col" aria-label={built.name}>
              <DeviceKnobs device={built} columns={3} onSet={(part, param, v) => onTrack((t) => { const p = t.instrument === 'device' ? t.device?.parts.find((q) => q.id === part) : undefined; if (p) p[param] = v; }, `device:${part}.${param}`)} />
            </section>
          )}
          {/* A wavetable synth (Live 12's Wavetable): two oscillators sweeping their tables, then what shapes them. */}
          {/* Its own table (Live 12's Wavetable takes a dropped sample): one cycle from each of 16 places along it. */}
          {waved && own && (
            <section className="studio-dev-section studio-dev-col" aria-label="Your table">
              <h4 className="studio-dev-head">Your table</h4>
              <SampleSlot label="Table sample" songPath={songPath} sample={own.userTable} onSample={(next) => onTrack((t) => {
                if (t.instrument !== 'wavetable') return;
                const w = { ...WAVETABLE_DEFAULTS, ...t.wavetable };
                if (next) {
                  t.userTable = { file: next.file };
                  // A new table is heard at once: oscillator 1 reads it unless one already does.
                  if (w.table1 !== 'user' && w.table2 !== 'user') t.wavetable = { ...w, table1: 'user' };
                } else {
                  delete t.userTable;
                  t.wavetable = { ...w, table1: w.table1 === 'user' ? 'basic' : w.table1, table2: w.table2 === 'user' ? 'harmonics' : w.table2 };
                }
              }, 'wavetable:userTable')} />
              <p className="studio-dev-note">{own.userTable ? 'Pick Your sample as an oscillator\'s table; Position moves along the sample.' : 'Drop a sound to make a table of its own: one cycle from each of 16 places along it.'}</p>
            </section>
          )}
          {waved && ([1, 2] as const).map((n) => (
            <section key={n} className="studio-dev-section studio-dev-col" aria-label={`Oscillator ${n}`}>
              <h4 className="studio-dev-head">{`Oscillator ${n}`}</h4>
              <Select label="Table" value={waved[`table${n}`]} choices={TABLE_CHOICES} onChange={(t) => setWavetable(n === 1 ? { table1: t } : { table2: t }, `table${n}`)} />
              <ParamGrid label={`Oscillator ${n}`} columns={2}>{oscCells(n).map(waveKnob)}</ParamGrid>
            </section>
          ))}
          {waved && WAVETABLE_GROUPS.map((g) => (
            <section key={g.name} className="studio-dev-section studio-dev-col" aria-label={g.name}>
              <h4 className="studio-dev-head">{g.name}</h4>
              {g.name === 'Sub and Unison' && <Select label="Sub octave" value={String(waved.subOctave)} choices={SUB_OCTAVE_CHOICES} onChange={(o) => setWavetable({ subOctave: o === '-2' ? -2 : -1 }, 'subOctave')} />}
              <ParamGrid label={g.name} columns={2}>{g.cells.map(waveKnob)}</ParamGrid>
            </section>
          ))}
          {/* Analog (ours): what gives it its character, then its oscillators, envelopes and how it plays. */}
          {analog && ANALOG_GROUPS.map((g) => (
            <section key={g.name} className="studio-dev-section studio-dev-col" aria-label={g.name}>
              <h4 className="studio-dev-head">{g.name}</h4>
              {g.name === 'Oscillators' && (
                <div className="studio-dev-selects">
                  {(['wave1', 'wave2'] as const).map((k, i) => (
                    <Select key={k} label={i ? 'Second wave' : 'First wave'} value={analog[k]} choices={ANALOG_WAVE_CHOICES} disabled={i === 1 && !analog.second} onChange={(w) => setAnalog({ [k]: w as AnalogWave }, k)} />
                  ))}
                </div>
              )}
              <ParamGrid label={g.name} columns={g.name === 'Oscillators' || g.name === 'Filter envelope' ? 3 : 2}>
                {g.cells.map(({ k, name, log, format, help }) => (
                  <Knob key={k} label={name} value={analog[k]} min={ANALOG_RANGE[k].lo} max={ANALOG_RANGE[k].hi} step={ANALOG_RANGE[k].whole ? 1 : 0.01} scale={log ? 'log' : 'linear'} origin={k === 'filterEnv' || k === 'interval' ? 0 : ANALOG_DEFAULTS[k]} reset={ANALOG_DEFAULTS[k]} format={format} help={help}
                    disabled={(k === 'width' && analog.wave1 !== 'pulse' && (analog.wave2 !== 'pulse' || !analog.second)) || ((k === 'interval' || k === 'detune') && !analog.second)}
                    moved={k === 'cutoff' || k === 'resonance' ? moved.get(`synth:${k}`) : undefined} proposed={proposed?.has(`analog:${k}`)} onChange={(v) => setAnalog({ [k]: ANALOG_RANGE[k].whole ? Math.round(v) : v }, k)} />
                ))}
              </ParamGrid>
              {g.name === 'Playing' && <Switch label="One note at a time" checked={analog.mono} onChange={(on) => setAnalog({ mono: on }, 'mono')} />}
            </section>
          ))}
          {/* An FM synth (after Live 12's Operator): the algorithm drawn, then each operator, then the filter. */}
          {fmd && (
            <section className="studio-dev-section studio-dev-col" aria-label="Algorithm">
              <h4 className="studio-dev-head">Algorithm</h4>
              <Select label="Algorithm" hideLabel value={String(fmd.algorithm)} choices={FM_CHOICES} onChange={(a) => setFm({ algorithm: Number(a) }, 'algorithm')} />
              <FmDiagram algorithm={fmd.algorithm} feedback={fmd.feedback} />
              <ParamGrid label="Algorithm" columns={2}>
                <Knob label="Feedback" value={fmd.feedback} min={FM_RANGE.feedback.lo} max={FM_RANGE.feedback.hi} step={0.01} origin={0} reset={FM_DEFAULTS.feedback} format={pct}
                  help="Operator 4 into itself: from a sine towards a saw, then noise." proposed={proposed?.has('fm:feedback')} onChange={(v) => setFm({ feedback: v }, 'feedback')} />
              </ParamGrid>
            </section>
          )}
          {fmd && fmd.operators.map((o, i) => (
            <section key={i} className="studio-dev-section studio-dev-col" aria-label={`Operator ${i + 1}`} data-heard={FM_ALGORITHMS[fmd.algorithm - 1]!.carriers.includes(i + 1) || undefined}>
              <h4 className="studio-dev-head">{`Operator ${i + 1}`}<span className="studio-fm-role">{fmRole(fmd.algorithm, i + 1)}</span></h4>
              <ParamGrid label={`Operator ${i + 1}`} columns={2}>
                {FM_CELLS.map(({ k, name, log, format, help }) => (
                  <Knob key={k} label={name} value={o[k]} min={FM_OPERATOR_RANGE[k].lo} max={FM_OPERATOR_RANGE[k].hi} step={0.01} scale={log ? 'log' : 'linear'} origin={k === 'level' ? 0 : FM_DEFAULTS.operators[i]![k]} reset={FM_DEFAULTS.operators[i]![k]} format={format}
                    help={help} proposed={proposed?.has(`fm:op${i + 1}.${k}`)} onChange={(v) => setOperator(i, { [k]: v }, k)} />
                ))}
              </ParamGrid>
            </section>
          ))}
          {fmd && (
            <section className="studio-dev-section studio-dev-col" aria-label="Filter">
              <h4 className="studio-dev-head">Filter{filterMoved && <span className="ui-moved-dot" data-moved={filterMoved} role="img" aria-label={MOVED_WORDS[filterMoved]} title={MOVED_WORDS[filterMoved]} />}</h4>
              <ParamGrid label="Filter" columns={2}>
                <Knob label="Cutoff" value={fmd.cutoff} min={FM_RANGE.cutoff.lo} max={FM_RANGE.cutoff.hi} step={1} scale="log" origin={FM_DEFAULTS.cutoff} reset={FM_DEFAULTS.cutoff} format={(v) => (v < 1000 ? `${Math.round(v)} Hz` : `${(v / 1000).toFixed(1)} kHz`)}
                  moved={moved.get('synth:cutoff')} proposed={proposed?.has('fm:cutoff')} onChange={(v) => setFm({ cutoff: v }, 'cutoff')} />
                <Knob label="Resonance" value={fmd.resonance} min={0} max={1} step={0.01} origin={FM_DEFAULTS.resonance} reset={FM_DEFAULTS.resonance} format={pct}
                  moved={moved.get('synth:resonance')} proposed={proposed?.has('fm:resonance')} onChange={(v) => setFm({ resonance: v }, 'resonance')} />
              </ParamGrid>
            </section>
          )}
          {kit && (
            <section className="studio-dev-section studio-dev-col" aria-label="Kit">
              <h4 className="studio-dev-head">Kit</h4>
              <ParamGrid label="Kit" columns={2}>
                {KIT_CELLS.map(({ k, name, step, log }) => <Knob key={k} label={name} value={kit[k]} min={KIT_RANGE[k].lo} max={KIT_RANGE[k].hi} step={step} scale={log ? 'log' : 'linear'} origin={KIT_DEFAULTS[k]} reset={KIT_DEFAULTS[k]} format={(v) => kitText(k, v)} proposed={proposed?.has(`kit:${k}`)} onChange={(v) => setKit(k, v)} />)}
              </ParamGrid>
              <p className="studio-dev-note">Every drum together. Each drum also has its own pad.</p>
            </section>
          )}
          {kit && (
            <section className="studio-dev-section studio-dev-col studio-pads" aria-label="Pads">
              <h4 className="studio-dev-head">Pads</h4>
              <PadGrid fill label="Drum pads" columns={4} chosen={PAD_BANK.findIndex((d) => d.pitch === pad)} onChoose={(i) => setPad(PAD_BANK[i]!.pitch)}
                pads={PAD_BANK.map((d, i) => ({ id: String(d.pitch), name: d.name, color: track.color, key: PAD_KEYS[i] }))}
                onPlay={(i, v) => { const d = PAD_BANK[i]!; previewOn(track, d.pitch, v, undefined, padOf(track, d.pitch)); }} />
            </section>
          )}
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
  );
}

/** How the piano roll is being pressed on: a note moved or stretched, a box drawn, or a click that may add a note. */
type Gesture =
  | { kind: 'move'; x: number; y: number; db: number; dr: number; moved: boolean; hit: number; wasPicked: boolean; shift: boolean }
  | { kind: 'stretch'; x: number; dl: number; these: Picked }
  | { kind: 'empty'; x: number; y: number; beat: number; row: number; box: boolean; shift: boolean }
  // Draw mode: a stroke along one row that writes a note in each grid cell it crosses, or takes them out if it began on one.
  | { kind: 'paint'; row: number; erase: boolean; done: Set<number>; tag: string };

/** One song: transport, tracks laid out by bar, and the chosen track's notes on a piano roll to draw, move and stretch. */
export function StudioEditor({ songs, review, working = false, listPanels = [] }: { songs: NotesState; /** The app's list, from the frame: its left panel. */ listPanels?: readonly PanelSpec[]; review?: { conversation: string } | null; /** Mobius's turn is still running: its changes are marked as they come, and Keep waits for the end. */ working?: boolean }) {
  const one = useOneBar();
  const parsed = useMemo(() => (songs.page ? parseSong(songs.text) : null), [songs.page, songs.text]);
  const song = parsed && 'song' in parsed ? parsed.song : null;
  const [selected, setSelected] = useState<string | null>(null);
  // Multi-clip editing (Live 12, 10.8): other tracks whose notes the notes editor shows beside the chosen one's, and
  // Focus (N), which greys them as Live's Focus Mode does.
  const [shownWith, setShownWith] = useState<string[]>([]);
  const [focusOthers, setFocusOthers] = useState(true);
  // The track rows chosen in Arrange, tracks' and groups' ids: a click chooses one, Ctrl+click adds or takes one away
  // (what Ctrl+G groups, as Live's Group Tracks).
  const [chosenRows, setRows] = useState<ReadonlySet<string>>(new Set());
  const [picked, setPicked] = useState<Picked>(new Set());
  /** Typing words into notes: Tab went on to the next note, so its Word field takes the keys. */
  const [wordRun, setWordRun] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [loop, setLoop] = useState(false);
  // The bars the loop goes round, as picked on the ruler (counted from 0); null loops the whole song.
  const [range, setRange] = useState<{ a: number; b: number } | null>(null);
  /** The locator being named (by its beat), and one being dragged along the ruler: where it was and where it is now. */
  const [naming, setNaming] = useState<number | null>(null);
  const [locMove, setLocMove] = useState<{ beat: number; to: number } | null>(null);
  const locDrag = useRef<{ beat: number; x: number; moved: boolean } | null>(null);
  const loopDrag = useRef<{ a: number; moved: boolean } | null>(null);
  // When the top of the ruler was last let go after a press that did not drag, so a second press soon after can loop the whole song.
  const lastZonePress = useRef(0);
  const [menu, setMenu] = useState<{ x: number; y: number; label: string; items: ContextMenuItem[] } | null>(null);
  const [click, setClick] = useState(false);
  const [beat, setBeat] = useState(0);
  /** What Cut Time or Copy Time last took, for Paste Time (Live 12, 6.6). */
  const [timePiece, setTimePiece] = useState<TimePiece | null>(null);
  // Recording: keys played on the computer keyboard while it plays are written into the chosen track, as one take.
  const [recording, setRecording] = useState(false);
  // What arming the audio tracks found: the input they hear, or why they hear none (Live 12, 19.1).
  const [heardInput, setHeardInput] = useState<ArmHeard | null>(null);
  // The audio tracks armed with their Arm buttons, any number at once (Live 12, 19.1). A chosen MIDI track arms
  // itself; an audio track waits for its button, so choosing one doesn't open the computer's input (19.2).
  const [audioArms, setAudioArms] = useState<string[]>([]);
  // A bar of ticks before recording starts from a stop, as in other studios. On unless turned off; kept for every song.
  const [counts, setCounts] = useState(() => { try { return window.localStorage.getItem(COUNT_IN_KEY) !== '0'; } catch { return true; } });
  const counting = useRef<{ stop(): void } | null>(null);
  // While playing, Arrange scrolls a page at a time to keep the playhead in sight, until the person scrolls it.
  const following = useRef(true);
  const beatW = useRef(0);
  // Keys held while recording, by the computer key (or `midi:<pitch>` for a MIDI keyboard's), with a MIDI keyboard's
  // expression as it played them (`at` in seconds, for the beats it moved at).
  const takeKeys = useRef<Map<string, { pitch: number; start: number; velocity: number; at?: number; lines?: PlayedLines }>>(new Map());
  const midiKey = useRef<((pitch: number, velocity: number) => void) | null>(null);
  const midiMove = useRef<((moved: { pitch: number } & PlayedMove) => void) | null>(null);
  // Capture (Live 12, 19.10): every note played on the chosen track, recording or not, by the computer keys or a MIDI
  // keyboard, and the computer keys held (each lifts the note it pressed). `heardCount` redraws Capture's button.
  const heardNotes = useRef(new Heard());
  const heardKeys = useRef(new Map<string, { track: string; pitch: number }>());
  const [heardCount, setHeardCount] = useState(0);
  // Where the song is now, in beats, while it plays (Session's clock in Session); null while stopped.
  const playingBeat = useRef<() => number | null>(() => null);
  const chosenTrack = useRef<string | null>(null);
  const hear = useCallback((track: string, pitch: number, velocity: number) => {
    heardNotes.current.press({ track, pitch, velocity, at: performance.now() / 1000, beat: playingBeat.current() });
    setHeardCount((n) => n + 1);
  }, []);
  const unhear = useCallback((track: string, pitch: number) => { heardNotes.current.lift(track, pitch, performance.now() / 1000, playingBeat.current()); }, []);
  // A MIDI keyboard plays the chosen (armed) track: what it plays is heard there.
  useEffect(() => window.mobius?.music?.onNote?.((n) => {
    const t = chosenTrack.current;
    if (!t) return;
    if (n.velocity > 0) hear(t, n.pitch, n.velocity); else unhear(t, n.pitch);
    midiKey.current?.(n.pitch, n.velocity);
  }), [hear, unhear]);
  // Its wheel, slide and pressure on a key held while recording are kept with the note (an MPE keyboard's per note).
  useEffect(() => window.mobius?.music?.onExpression?.((m) => midiMove.current?.(m)), []);
  const take = useRef('');
  // A MIDI recording pass's notes (in song time) and its track, kept as a take lane when recording stops.
  const passNotes = useRef<SongNote[]>([]);
  // With the loop on, which time round each of those notes was played in (Live 12, 19.4): a take lane each.
  const passOf = useRef<number[]>([]);
  const passNo = useRef(0);
  const passBeat = useRef(0);
  /** Counts the times round: with the loop on, the playhead going back by more than half the loop, from its second
   *  half, is the loop starting again. Without the loop, or before the song plays (a count-in), nothing counts. */
  const tickPass = (at: number) => {
    const cycle = recordCycle.current;
    if (!cycle || !player.current) return;
    const half = (cycle.to - cycle.from) / 2;
    if (passBeat.current >= 0 && at < passBeat.current - half && passBeat.current >= cycle.from + half - 1e-6) passNo.current += 1;
    passBeat.current = at;
  };
  const passTrack = useRef<string | null>(null);
  const endPass = useRef<() => void>(() => {});
  // The take lane heard in place of its track's main lane, while its Hear button is on.
  const [hearing, setHearing] = useState<{ track: string; take: string } | null>(null);
  const finishKey = useRef<((key: string) => void) | null>(null);
  const finishAll = useRef<(() => void) | null>(null);
  const recordCycle = useRef<Cycle | null>(null);
  const [grid, setGrid] = useState(0.25);
  /** A drums track's notes as a piano roll, or as a bar of steps. */
  const [drumView, setDrumView] = useState<'notes' | 'steps'>('notes');
  /** The octave a melody's steps show, until it is picked; then it stays for that track. */
  const [stepOct, setStepOct] = useState<Record<string, number>>({});
  const [stepBar, setStepBar] = useState(0);
  const [drawLength, setDrawLength] = useState(1);
  // Draw mode (B): a press or a drag on the roll writes notes a grid step long; on a note, it takes notes out.
  const [exportFormat, setExportFormat] = useState<ExportFormat>(savedExportFormat);
  /** Your own templates (Live 12's Save Live Set As Template), kept on this computer. */
  const [ownTemplates, setOwnTemplates] = useState<OwnTemplate[]>(() => { try { return readOwnTemplates(JSON.parse(window.localStorage.getItem(OWN_TEMPLATES_KEY) ?? '[]')); } catch { return []; } });
  const [draw, setDraw] = useState(false);
  // The Generate panel (Live 12's generative tools, studio-generate.ts), open over the notes editor.
  const [generating, setGenerating] = useState(false);
  const [transforming, setTransforming] = useState(false);
  const [made, setMade] = useState<{ before: string; who: string; tracks: string[] } | null>(null);
  // Automation (A): a line under each track in the Arrange view, drawn with points.
  const [showAuto, setShowAuto] = useState(false);
  // The setting each track's automation lane shows, by track id (Volume when not chosen).
  const [autoLane, setAutoLane] = useState<Record<string, string[]>>({});
  // The stretch picked in one of them (Shift and a drag), and the stretch last copied, in the lane's own 0 to 1.
  const [lanePick, setLanePick] = useState<{ lane: string; from: number; to: number } | null>(null);
  const [laneCopy, setLaneCopy] = useState<{ points: AutomationPoint[]; beats: number } | null>(null);
  // Recording knob moves as automation while a song records in Arrange (Live 12, 25.1). On unless turned off.
  const [knobs, setKnobs] = useState(() => { try { return window.localStorage.getItem(KNOBS_KEY) !== '0'; } catch { return true; } });
  const knobTake = useRef(new KnobRecorder());
  const knobNow = useRef<() => number | null>(() => null);
  const letGo = useRef<() => void>(() => {});
  useEffect(() => { const up = () => window.setTimeout(() => letGo.current(), 0); window.addEventListener('pointerup', up); return () => window.removeEventListener('pointerup', up); }, []);
  const laneKey = useRef<((e: KeyboardEvent, k: string, mod: boolean) => boolean) | null>(null);
  // The setting each clip's envelope lane shows, by clip (Volume when not chosen).
  const [envLane, setEnvLane] = useState<Record<string, string>>({});
  // Which of the picked note's own expression lines (MPE) the lane under the roll shows.
  const [exprLane, setExprLane] = useState<ExpressionName>('bend');
  // Whether that lane shows (Live keeps Note Expression on a tab of its own): off, the roll keeps its height.
  const [showExpr, setShowExpr] = useState(false);
  // The track being frozen, while its render runs (a hook, so above the early returns).
  const [freezing, setFreezing] = useState<string | null>(null);
  /** The audio clip whose stems are being separated (Live 12, ch. 22). */
  const [stemsFor, setStemsFor] = useState<{ track: string; clip: string } | null>(null);
  const [voiceFor, setVoiceFor] = useState<{ track: string; clip: string } | null>(null);
  const [singFor, setSingFor] = useState<{ track: string; clip: string } | null>(null);
  const [zoom, setZoom] = useState(1);
  /** Which rows the piano roll shows (Live 12's Fold and Fold to Scale): every key, the notes' own, or the key's. */
  const [fold, setFold] = useState<RollFold>('off');
  const [gesture, setGestureState] = useState<Gesture | null>(null);
  // The gesture is read back from a ref as well, so a pointer-up that comes before React has drawn the last move still
  // sees where the drag got to.
  const gestureRef = useRef<Gesture | null>(null);
  const setGesture = useCallback((g: Gesture | null) => { gestureRef.current = g; setGestureState(g); }, []);
  // The last press on a note, so a second press on it soon after takes it out. A double-click event is not used, since
  // with the pointer captured by the roll it does not reach the note in every engine.
  const lastPress = useRef<{ i: number; t: number; x: number; y: number } | null>(null);
  const [box, setBox] = useState<{ b0: number; b1: number; r0: number; r1: number } | null>(null);
  // How tall the track list is, once its divider has been dragged; until then it fits its tracks.
  const arrangeEl = useRef<HTMLDivElement>(null);
  const [scrollX, setScrollX] = useState(0);
  // A drag on the velocity lane: which notes, and how much louder or softer so far.
  const [velDrag, setVelDrag] = useState<{ these: Picked; y: number; by: number } | null>(null);
  const page = useRef<HTMLElement>(null);
  // The height of the bottom panel's editor, so drum rows can grow to fill it.
  const [editorH, setEditorH] = useState(320);
  const [editorEl, setEditorEl] = useState<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!editorEl) return undefined;
    const look = () => setEditorH(editorEl.clientHeight);
    look();
    const ro = new ResizeObserver(look);
    ro.observe(editorEl);
    return () => ro.disconnect();
  }, [editorEl]);
  // The room for the lanes, so the whole song fits across the window until it is zoomed in.
  const [laneW, setLaneW] = useState(900);
  // Whether the notes editor is open under the tracks; a double-click on a clip opens it.
  const [editing, setEditing] = useState(false);
  /** What the bottom area shows for the chosen track: its notes or its devices. */
  const [detail, setDetail] = useState<'notes' | 'device'>('notes');
  // Opening a track's notes or devices brings the Detail tab in front of the Mixer beside it.
  const [detailReveal, setDetailReveal] = useState(0);
  useEffect(() => { if (editing) setDetailReveal((n) => n + 1); }, [editing, selected, detail]);
  /** The effect open in the Workbench, in place of the track's devices: on which track, and its id. */
  const [bench, setBench] = useState<{ track: string; fx: string } | null>(null);
  /** Which view of the song is shown: its clips (Session) or the song from start to end (Arrange). */
  const [view, setView] = useState<'session' | 'arrange'>('arrange');
  /** The chosen clip's slot on the chosen track, in the Session view; its notes are the ones in the bottom area. */
  const [clipAt, setClipAt] = useState<number | null>(null);
  /** The Arrange clip opened from its block (double-click or Enter): its loop and start marker show in the Clip toolbar. */
  const [openClip, setOpenClip] = useState<string | null>(null);
  /** The beat the piano roll is to open at, until it has. */
  const rollFrom = useRef<number | null>(null);
  const [rollAsked, setRollAsked] = useState(0);
  const session = useRef<SessionPlayer | null>(null);
  const [sessionNow, setSessionNow] = useState<{ playing: SessionPlaying; queued: SessionQueued }>({ playing: {}, queued: {} });
  const [undoText, setUndoText] = useState<string | null>(null);
  /** Export as WAV: busy while the song renders, then a line on where it went (or why not). */
  const [exporting, setExporting] = useState(false);
  /** While the engine listens to the song, to balance or finish it. */
  const [finishing, setFinishing] = useState(false);
  const [exported, setExported] = useState<{ text: string; kind: 'busy' | 'done' | 'note'; progress?: number } | null>(null);
  // The file picker for Add track > From a MIDI file….
  const midiPicker = useRef<HTMLInputElement>(null);
  const exportStop = useRef<AbortController | null>(null);
  // A finished or failed export says so for a few seconds, then the toast goes by itself.
  useEffect(() => {
    if (!exported || exported.kind === 'busy') return undefined;
    const id = window.setTimeout(() => setExported(null), 6000);
    return () => window.clearTimeout(id);
  }, [exported]);
  useEffect(() => {
    const el = page.current;
    if (!el) return;
    // The room for the lanes across the arrangement.
    const measure = () => {
      setLaneW(Math.max(200, (el.querySelector<HTMLElement>('.studio-arrange')?.clientWidth ?? el.clientWidth) - HEAD_W - 12));
    };
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    const arrange = el.querySelector('.studio-arrange');
    if (arrange) ro.observe(arrange);
    measure();
    return () => ro.disconnect();
  }, [song !== null]); // eslint-disable-line react-hooks/exhaustive-deps
  const [, setTick] = useState(0);
  const player = useRef<Player | null>(null);
  /** What is playing, for the Mixer's meters (a stable function, so its meter loop isn't restarted). */
  const mixSource = useCallback(() => session.current ?? player.current, []);
  /** Bumped to bring the Mixer tab up from the toolbar. */
  const [mixerReveal, setMixerReveal] = useState(0);
  const [grooveReveal, setGrooveReveal] = useState(0);
  const [sceneTempo, setSceneTempo] = useState(false);
  const roll = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const copied = useRef<SongNote[]>([]);
  const history = useRef(new Map<string, { undo: string[]; redo: string[]; tag: string; at: number }>());
  const file = songs.page ? `studio/${songs.page.path}` : null;
  // Each call of a running turn that changes this song reads what it was before the turn again, so Mobius's change is
  // dashed and named as it lands, not when the turn ends.
  const [asked, setAsked] = useState(0);
  useTurnFileChanged(review?.conversation ?? null, file, () => setAsked((n) => n + 1));
  const { before, keep, discard } = useFileReview(review, file, `${String(songs.page?.base ?? '')}:${asked}`);
  /** The song as it was before Mobius's change (null when Mobius made it), while there is one to review. */
  const wasSong = useMemo(() => {
    if (before === undefined || before === null) return null;
    const was = parseSong(before);
    return 'song' in was ? was.song : null;
  }, [before]);
  const changed = useMemo(() => (!song || before === undefined ? new Set<string>() : changedTracks(wasSong, song)), [song, before, wasSong]);
  // A change Mobius made only to how a track sounds opens that track's devices, so the moved knobs are in view.
  const soundOnly = useMemo(() => {
    if (!song || !wasSong) return null;
    return [...changed].find((id) => {
      const was = wasSong.tracks.find((t) => t.id === id), now = song.tracks.find((t) => t.id === id);
      return was && now && !notesDiffer(was, now) && soundChanges(was, now).length > 0;
    }) ?? null;
  }, [changed, song, wasSong]);
  /** The chosen track's settings Mobius changed and nobody has kept yet: its devices mark them until Keep or Discard. */
  const proposedKeys = useMemo(() => {
    const id = selected;
    if (!song || !wasSong || !id || !changed.has(id)) return undefined;
    const now = song.tracks.find((t) => t.id === id);
    return now ? new Set(soundChanges(wasSong.tracks.find((t) => t.id === id), now).map((c) => c.key)) : undefined;
  }, [changed, song, wasSong, selected]);
  useEffect(() => {
    if (!soundOnly) return;
    setSelected(soundOnly); setEditing(true); setDetail('device');
  }, [soundOnly]); // eslint-disable-line react-hooks/exhaustive-deps
  const path = songs.page?.path ?? '';
  const steps = history.current.get(path) ?? { undo: [], redo: [], tag: '', at: 0 };
  history.current.set(path, steps);

  /** A change to the song, kept for undo; quick changes of one kind (typing a name) undo together. */
  const change = useCallback((fn: (s: Song) => void, tag = '') => {
    if (!song) return;
    const next = structuredClone(song);
    fn(next);
    // While the song records, what a hand does to a knob or a fader is written into that setting's line.
    const now = knobNow.current();
    if (now !== null) for (const t of next.tracks) {
      const was = song.tracks.find((x) => x.id === t.id);
      const names = was ? knobTake.current.moved(was, t, now, next.returns) : [];
      if (names.length) { tag = take.current; setAutoLane((m) => ({ ...m, [t.id]: [...new Set([...(m[t.id] ?? []), ...names])] })); }
    }
    // Effects that follow the key move with it (a key change, or an effect switched to follow).
    for (const t of next.tracks) followKey(t.midiFx, next.key);
    const text = writeSong(next);
    if (text === songs.text) return;
    const at = Date.now();
    // A recording take is one step however long it runs; other runs of one change join while they come quickly.
    if (!(tag && tag === steps.tag && (at - steps.at < 1200 || tag.startsWith('record:')))) { steps.undo.push(songs.text); if (steps.undo.length > 200) steps.undo.shift(); }
    steps.redo = [];
    steps.tag = tag;
    steps.at = at;
    setTick((t) => t + 1);
    songs.edit(text);
  }, [song, songs, steps]);
  // MIDI mapping (studio-midimap.ts): each control change from the keyboard moves the settings mapped to it, or, while
  // a setting is learning, becomes its control. Read through refs so one listener serves every render.
  const [midiLearning, setMidiLearning] = useState<{ track: string; name: string } | null>(null);
  const [lastControl, setLastControl] = useState<{ channel: number; number: number; value: number } | null>(null);
  const controlRef = useRef<(c: { channel: number; number: number; value: number }) => void>(() => {});
  controlRef.current = (c) => {
    setLastControl(c);
    if (midiLearning) {
      change((s) => { addMapping(s, { channel: c.channel, number: c.number, ...midiLearning }); });
      setMidiLearning(null);
      return;
    }
    if (song?.midiMap?.some((m) => m.channel === c.channel && m.number === c.number)) change((s) => { applyControl(s, c.channel, c.number, c.value); }, `midi:${c.channel}:${c.number}`);
  };
  useEffect(() => window.mobius?.music?.onControl?.((c) => controlRef.current(c)), []);
  // Plug-in effects (docs/design/plugins.md): each one's program runs while the song has it; a plug-in that now names
  // its parameters differently has the song's names brought up to date.
  const pluginList = usePluginList();
  usePlugins(song, (fx, info) => change((s) => {
    for (const e of pluginEffects(s)) if (e.id === fx) e.info = info;
    for (const t of s.tracks) if (t.plugin && instrumentKey(t.id) === fx) t.plugin.info = info;
  }, 'plugin:info'), change);
  const undo = useCallback(() => {
    const was = steps.undo.pop();
    if (was === undefined) return;
    steps.redo.push(songs.text);
    steps.tag = '';
    setPicked(new Set());
    setTick((t) => t + 1);
    songs.edit(was);
  }, [songs, steps]);
  const redo = useCallback(() => {
    const next = steps.redo.pop();
    if (next === undefined) return;
    steps.undo.push(songs.text);
    steps.tag = '';
    setPicked(new Set());
    setTick((t) => t + 1);
    songs.edit(next);
  }, [songs, steps]);
  useEffect(() => onCommand('undo', undo), [undo]);
  useEffect(() => onCommand('redo', redo), [redo]);

  /** What the player goes round: the picked bars, the whole song, or nothing when Loop is off. */
  const cycleFor = useCallback((s: Song): Cycle | null => (loop ? (range ? cycleOf(range.a, range.b, s.bars, barBeats(s)) : { from: 0, to: s.bars * barBeats(s) }) : null), [loop, range]);
  /** A Session jam being recorded into Arrange (Live 12, 7.5); `endJam` lays it there. */
  const jam = useRef<Jam | null>(null);
  const [jamming, setJamming] = useState(false);
  const endJam = useRef<() => void>(() => {});
  // A take going into a Session slot (Live 12, 19.3.2 and 19.3.3): a new clip recording, or an overdub of a playing one.
  const [sessionTake, setSessionTake] = useState<(SessionTake & { tag: string }) | null>(null);
  const takeNow = useRef<(SessionTake & { tag: string; audio?: true }) | null>(null);
  // An audio take ended in a Session slot, waiting for the engine to save it.
  const slotTake = useRef<{ trackId: string; slot: number; launch: number; tag: string } | null>(null);
  const endTake = useRef<() => void>(() => {});
  /** The scene launched last whose follow action is waiting (Live 12, 16.7): its slot, and the beat to ask for it. */
  const sceneRun = useRef<{ slot: number; ask: number } | null>(null);
  useEffect(() => { if (recording) tickPass(beat); }, [beat, recording]); // eslint-disable-line react-hooks/exhaustive-deps
  const fireScene = useRef<(slot: number) => void>(() => {});
  // A scene's follow action, asked for the bar before it is due so it lands on time.
  useEffect(() => {
    const run = sceneRun.current;
    if (!run || !session.current || beat < run.ask) return;
    sceneRun.current = null;
    fireScene.current(run.slot);
  }, [beat]);
  const stop = useCallback(() => {
    endJam.current();
    endTake.current();
    counting.current?.stop(); counting.current = null;
    finishAll.current?.();
    endPass.current();
    setRecording(false);
    player.current?.stop(); player.current = null;
    session.current?.stop(); session.current = null;
    sceneRun.current = null;
    setSessionNow({ playing: {}, queued: {} });
    setPlaying(false);
  }, []);
  /** Starts the Session view's clock, with any clips to launch on its first beat. */
  const startSession = useCallback((launches: SessionQueued = {}, from: Song | null = song) => {
    if (!from) return;
    player.current?.stop(); player.current = null;
    session.current?.stop();
    session.current = playSession(from, click, launches);
    setBeat(0);
    setPlaying(true);
  }, [song, click]);
  /** What the playing song was started with that it cannot change while playing: a change to one of them restarts it. */
  const heard = useRef('');
  const playedAs = (s: Song, cycle: Cycle | null) => JSON.stringify([s.tempo, s.bars, cycle, click]);
  const startAt = useCallback((from: number) => {
    if (!song) return;
    player.current?.stop();
    heard.current = playedAs(song, cycleFor(song));
    player.current = play(song, from >= song.bars * barBeats(song) ? 0 : from, cycleFor(song), click);
    following.current = true;
    setPlaying(true);
  }, [song, cycleFor, click]);
  const start = useCallback(() => (view === 'session' ? startSession() : startAt(Math.floor(beat))), [view, startSession, startAt, beat]);
  // Where Arrange's playhead was last: a Session jam recorded into Arrange lands from its bar, as in Live.
  const arrangeBeat = useRef(0);
  useEffect(() => { if (view === 'arrange') arrangeBeat.current = beat; }, [view, beat]);
  // Each launch, start over and stop while a jam records.
  useEffect(() => { if (jam.current && song) hearJam(jam.current, song, sessionNow.playing, beat); }, [sessionNow]); // eslint-disable-line react-hooks/exhaustive-deps
  endJam.current = () => {
    const j = jam.current;
    if (!j || !song) return;
    jam.current = null;
    setJamming(false);
    const at = session.current?.beat() ?? beat;
    hearJam(j, song, session.current?.playing() ?? {}, at);
    change((s) => { writeJam(s, j, at); });
  };
  /** Starts a take into slot `slot` of the armed track: a new clip there, launched (with the Session's clock started if
   *  need be), or an overdub of the clip it plays. The computer keyboard comes on to play it. */
  const beginTake = (slot: number, overdub: boolean) => {
    if (!song || !track || !recordsIntoSlots(track)) return;
    // An audio track records its input (19.3.2), which it must be armed for and have; it never overdubs.
    const audio = recordsAudio(track);
    if (audio && inputTrouble(track)) return;
    if (audio && overdub) return;
    endTake.current();
    const tag = `record:session:${Date.now()}`;
    if (!overdub) {
      const next = structuredClone(song);
      if (!startSessionTake(next, track.id, slot)) return;
      change((s) => { startSessionTake(s, track.id, slot); }, tag);
      if (session.current) { session.current.update(next); session.current.launch(track.id, slot); }
      else startSession({ [track.id]: slot }, next);
    }
    const take: SessionTake & { tag: string; audio?: true } = { trackId: track.id, slot, overdub, tag, ...(audio ? { audio: true as const } : {}) };
    takeNow.current = take;
    setSessionTake(take);
    setClipAt(slot);
    // Only this track's input goes into its slot; the other armed tracks wait for Arrange's Record.
    if (audio) recordInput(true, [track.id]);
    else setKeyboard(true);
    page.current?.focus();
  };
  endTake.current = () => {
    const take = takeNow.current;
    if (!take) return;
    takeNow.current = null;
    setSessionTake(null);
    const on = session.current?.playing()[take.trackId];
    const now = session.current?.beat() ?? 0;
    if (take.audio) {
      // The engine saves the take and says where it is (below, where takes arrive): it fills the slot from the beat
      // the slot was launched, in the same undo step as the slot held for it.
      slotTake.current = { trackId: take.trackId, slot: take.slot, launch: on && on.slot === take.slot ? on.start : now, tag: take.tag };
      recordInput(false);
      return;
    }
    const played = on && on.slot === take.slot ? Math.max(0, now - on.start) : 0;
    // Keys still held go in as they are now, in the same change as the clip's length.
    const held = [...takeKeys.current.values()];
    takeKeys.current.clear();
    change((s) => {
      const c = s.tracks.find((t) => t.id === take.trackId)?.slots?.[take.slot];
      if (c && on && on.slot === take.slot) for (const h of held) { const n = takeNote(h, now, on.start, c.bars * barBeats(s), take.overdub); if (n) c.notes.push(withPlayed(n, h, take.overdub ? 0 : Math.max(0, on.start - h.start))); }
      c?.notes.sort((a, b) => a.start - b.start || a.pitch - b.pitch);
      finishSessionTake(s, take, played);
    }, take.tag);
  };
  /** Session record (19.3.2, 19.3.3): records into a slot of the armed track, or overdubs the clip it plays; pressed again, back to playback. */
  const sessionRecord = () => {
    if (takeNow.current) { endTake.current(); return; }
    if (!song) return;
    if (!track || !recordsIntoSlots(track)) { setExported({ text: track ? `${track.name} can’t record into its slots: choose a MIDI or audio track to record into.` : 'Choose a MIDI or audio track to record into.', kind: 'note' }); return; }
    const on = session.current?.playing()[track.id];
    const at = sessionRecordTarget(song, track.id, on ? on.slot : null, selected === track.id ? clipAt : null, sceneCount(song));
    if (!at) { setExported({ text: `Every scene on ${track.name} has a clip.`, kind: 'note' }); return; }
    beginTake(at.slot, at.overdub);
  };
  /**
   * A slicing sampler's slices played back in order (Live's Slice to New MIDI Track, kept on the same track): a new clip
   * after the track's last one in Arrange, whole bars long; in Session, in the track's first empty slot.
   */
  const slicesClip = (trackId: string, notes: SongNote[]) => {
    if (!song || notes.length === 0) return;
    const per = barBeats(song);
    const reach = notes.reduce((m, n) => Math.max(m, n.start + n.length), 0);
    const bars = Math.max(1, Math.ceil(reach / per - 1e-6));
    const name = 'Slices';
    if (view === 'session') {
      const at = sessionRecordTarget(song, trackId, null, null, sceneCount(song));
      const fit = CLIP_BARS.find((b) => b >= bars);
      if (!at || !fit) { setExported({ text: !at ? 'Every scene on this track has a clip.' : 'The slices are longer than a Session clip can be.', kind: 'note' }); return; }
      change((s) => { const t = s.tracks.find((x) => x.id === trackId); if (!t) return; const slots = t.slots ?? []; while (slots.length <= at.slot) slots.push(null); slots[at.slot] = { name, bars: fit, notes }; t.slots = slots; }, `slices:${Date.now()}`);
      setClipAt(at.slot);
    } else {
      change((s) => {
        const t = s.tracks.find((x) => x.id === trackId);
        if (!t) return;
        const after = t.clips.reduce((m, c) => Math.max(m, c.start + c.length), 0);
        const start = Math.ceil(after / per - 1e-9) * per;
        const taken = new Set(t.clips.map((c) => c.id));
        let n = t.clips.length + 1;
        while (taken.has(`c${n}`)) n++;
        t.clips = [...t.clips, { id: `c${n}`, start, length: bars * per, name, notes }];
        const end = Math.ceil((start + bars * per) / per - 1e-9);
        if (end > s.bars) s.bars = end;
      }, `slices:${Date.now()}`);
    }
    setExported({ text: `Added a clip playing the ${notes.length} slices in order.`, kind: 'note' });
  };
  /**
   * Capture (Live 12, 19.10 "Capturing MIDI"; Shift+F9): the last phrase played on the chosen track, recording or not,
   * becomes a clip. In Session it goes into the chosen slot when empty, else the track's first empty one; in Arrange it
   * lands where it was played (from the playhead's bar when the song was stopped), over what is there, as a take does.
   */
  const capture = () => {
    if (!song) return;
    if (!track || !recordsNotes(track)) { setExported({ text: 'Choose a MIDI track to capture what was played on it.', kind: 'note' }); return; }
    const per = barBeats(song);
    const now = performance.now() / 1000;
    const phrase = lastPhrase(heardNotes.current.on(track.id), (PHRASE_GAP_BARS * per * 60) / song.tempo, now);
    const got = capturedClip(phrase, song.tempo, per, now, playingBeat.current());
    if (!got || got.notes.length === 0) { setExported({ text: `Nothing played on ${track.name} to capture yet.`, kind: 'note' }); return; }
    const count = `${got.notes.length} ${got.notes.length === 1 ? 'note' : 'notes'}`;
    if (view === 'session') {
      const at = sessionRecordTarget(song, track.id, null, selected === track.id ? clipAt : null, sceneCount(song));
      if (!at) { setExported({ text: `Every scene on ${track.name} has a clip.`, kind: 'note' }); return; }
      change((s) => {
        const t = s.tracks.find((x) => x.id === track.id);
        if (!t) return;
        const slots = t.slots ?? [];
        while (slots.length <= at.slot) slots.push(null);
        slots[at.slot] = { name: t.name.slice(0, 60), bars: got.bars, notes: got.notes };
        t.slots = slots;
      }, `capture:${Date.now()}`);
      setClipAt(at.slot);
      setExported({ text: `Captured ${count} into ${track.name}, scene ${at.slot + 1}.`, kind: 'note' });
    } else {
      const from = got.start ?? Math.floor(arrangeBeat.current / per + 1e-9) * per;
      const length = got.bars * per;
      change((s) => {
        const t = s.tracks.find((x) => x.id === track.id);
        if (!t) return;
        const taken = new Set(t.clips.map((c) => c.id));
        let n = t.clips.length + 1;
        const nextId = () => { while (taken.has(`c${n}`)) n++; taken.add(`c${n}`); return `c${n}`; };
        const clip = { id: nextId(), start: from, length, name: t.name.slice(0, 60), notes: got.notes };
        t.clips = [...recordOver(t.clips, from, from + length, s.tempo, nextId), clip].sort((a, b) => a.start - b.start);
        const end = Math.ceil((from + length) / per - 1e-9);
        if (end > s.bars) s.bars = end;
      }, `capture:${Date.now()}`);
      setExported({ text: `Captured ${count} into ${track.name} at bar ${Math.round(from / per) + 1}.`, kind: 'note' });
    }
    heardNotes.current.forget(track.id);
    setHeardCount((c) => c + 1);
  };
  /** Arrangement Record in Session (F9): starts the Session's clock if need be, and lays what is launched into Arrange. */
  const recordJam = () => {
    if (jam.current) { endJam.current(); return; }
    if (!song) return;
    if (!session.current) startSession();
    jam.current = startJam(song, session.current?.playing() ?? {}, session.current?.beat() ?? 0, Math.floor(arrangeBeat.current / barBeats(song) + 1e-9) * barBeats(song));
    setJamming(true);
  };
  const seek = useCallback((to: number) => {
    setBeat(to);
    if (playing && song) { player.current?.stop(); heard.current = playedAs(song, cycleFor(song)); player.current = play(song, to, cycleFor(song), click); }
  }, [playing, song, cycleFor, click]);
  // While playing, the playhead follows; a change to the notes is heard from the next time round.
  useEffect(() => {
    if (!playing) return;
    let id = 0;
    const tick = () => {
      const live = session.current;
      if (live) {
        setBeat(live.beat());
        setSessionNow({ playing: live.playing(), queued: live.queued() });
        id = requestAnimationFrame(tick);
        return;
      }
      const p = player.current;
      if (!p || !song) return;
      const b = p.beat();
      if (!loop && b >= song.bars * barBeats(song)) { stop(); setBeat(0); return; }
      setBeat(Math.max(0, b));
      const el = arrangeEl.current;
      if (el && following.current && beatW.current > 0) {
        const to = followScroll(el.scrollLeft, el.clientWidth, HEAD_W, Math.max(0, b) * beatW.current);
        if (to !== null) el.scrollLeft = to;
      }
      id = requestAnimationFrame(tick);
    };
    id = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(id);
  }, [playing, song, loop, stop]);
  useEffect(() => () => player.current?.stop(), []);
  // The engine opens its sound output once, and has the song as it is, so a note sounds on its track at once.
  useEffect(() => { void engineReady(); }, []);
  // The engine reports the levels of the device open in the Workbench, for its cables.
  const watched = bench && editing && detail === 'device' ? bench : null;
  useEffect(() => { void engineReady().then(() => watchDevice(watched?.track ?? null, watched?.fx ?? null)); }, [watched?.track, watched?.fx]);
  // The track whose devices are shown: the engine measures the level between them (meters between devices).
  const metered = editing && detail === 'device' && !watched ? selected : null;
  useEffect(() => { void engineReady().then(() => meterChain(metered)); }, [metered]);
  const chosenAudio = song?.tracks.find((t) => t.id === selected)?.kind === 'audio';
  // The keyboard plays the chosen MIDI track; an audio track has no keys to play.
  const keysTarget = chosenAudio ? null : selected;
  useEffect(() => {
    // The engine has the song before a track is armed.
    const now = song, path = songs.page?.path ?? null;
    void engineReady().then(() => { if (now) loadSong(forEngine(now, hearing), path); armKeys(keysTarget); });
  }, [keysTarget]); // eslint-disable-line react-hooks/exhaustive-deps
  // The armed audio tracks still in the song, and the channels each records: a change to either arms them again.
  const armedAudio = audioArms.filter((id) => song?.tracks.some((t) => t.id === id && t.kind === 'audio'));
  // Tracks on Monitor In hear their input armed or not; one switched to In or back opens or closes it (Live 12, 19.2).
  const monitorKey = (song?.tracks ?? []).filter((t) => t.kind === 'audio' && t.monitor).map((t) => `${t.id}:${t.monitor}:${t.input ?? ''}`).join(',');
  // A track's source is part of it: switching one to Resampling or Audio from closes the input it no longer needs.
  const sourceOf = (t?: Track) => (t?.resample ? 'main' : t?.audioFrom ? `from:${t.audioFrom}` : `${t?.input ?? ''}`);
  const armedKey = `${armedAudio.map((id) => `${id}:${sourceOf(song?.tracks.find((t) => t.id === id))}`).join(',')}|${monitorKey}`;
  // The armed tracks that record the sound input (not Main, nor another track): only they need one.
  const armedFromInput = armedAudio.filter((id) => { const t = song?.tracks.find((x) => x.id === id); return !!t && !t.resample && !t.audioFrom; });
  useEffect(() => {
    if (armedAudio.length === 0 && !song?.tracks.some((t) => t.kind === 'audio' && t.monitor === 'in')) setHeardInput(null);
    // The engine has the song first, so it knows the tracks; arming right after the window opens finds no input otherwise.
    const now = song, path = songs.page?.path ?? null;
    void engineReady().then(() => { if (now) loadSong(forEngine(now, hearing), path); armInputs(armedAudio, setHeardInput); });
  }, [armedKey]); // eslint-disable-line react-hooks/exhaustive-deps
  /** Arms or disarms an audio track. Alone, arming one disarms the others (Live's Exclusive Arm); with Ctrl or Shift held
   *  it is armed beside them, so several record at once (19.1). */
  const toggleArm = (id: string, several: boolean) => {
    const on = !armedAudio.includes(id);
    setAudioArms(on ? (several ? [...armedAudio, id] : [id]) : armedAudio.filter((a) => a !== id));
    if (on) setSelected(id);
  };
  /** Why the armed audio tracks can't record now (none armed when `need` is armed, or no input), said in the status. */
  const inputTrouble = (need?: Track): boolean => {
    if (need && !armedAudio.includes(need.id)) { setExported({ text: `Arm ${need.name} to record its input.`, kind: 'note' }); return true; }
    if (armedFromInput.length > 0 && heardInput && (heardInput.input === null || heardInput.problem)) { setExported({ text: heardInput.problem ?? 'There is no sound input to record from.', kind: 'note' }); return true; }
    return false;
  };
  // A take the engine saved becomes an audio clip on its track where it was recorded, as one step for undo.
  const changeNow = useRef(change);
  changeNow.current = change;
  useEffect(() => onTake((take) => {
    // A take recorded into a Session slot fills that slot (19.3.2); one that recorded nothing leaves it empty.
    const into = slotTake.current;
    if (into && into.trackId === take.track) {
      slotTake.current = null;
      changeNow.current((s) => {
        const t = s.tracks.find((x) => x.id === take.track);
        if (!t?.slots || !t.slots[into.slot]) return;
        const clip = audioTakeClip(take, into.launch, s.tempo, barBeats(s), t.slots[into.slot]!.name);
        t.slots[into.slot] = clip;
      }, into.tag);
      if (take.lost) setExported({ text: 'The disk fell behind while recording, so the take has gaps.', kind: 'note' });
      return;
    }
    changeNow.current((s) => {
      const t = s.tracks.find((x) => x.id === take.track);
      if (!t) return;
      const taken = new Set(t.clips.map((c) => c.id));
      let n = t.clips.length + 1;
      const nextId = () => { while (taken.has(`c${n}`)) n++; taken.add(`c${n}`); return `c${n}`; };
      const whole = takeClip(take, s.tempo, '');
      // What Main or another track played was made at the song's tempo, so it is warped to it from the start (as a
      // Session take is): it keeps to the beats when the tempo changes.
      if ((t.resample || t.audioFrom) && whole.audio) whole.audio = { ...whole.audio, warp: true, mode: 'beats', bpm: s.tempo };
      // With the loop on, each time round is its own pass (Live 12, 19.4): a take lane each, the latest on top in the
      // main lane, so the last pass plays and an earlier one shows through where a short last pass stops.
      for (const pass of loopPasses(whole.start, whole.length, recordCycle.current)) {
        const seconds = (pass.skip * 60) / s.tempo;
        const clip = { ...whole, id: nextId(), start: pass.start, length: pass.length, audio: { ...whole.audio!, ...((whole.audio!.offset ?? 0) + seconds > 0 ? { offset: (whole.audio!.offset ?? 0) + seconds } : {}) } };
        // As Live's Arrangement records: the take replaces what it covers on its track, cutting or splitting clips under it.
        t.clips = [...recordOver(t.clips, clip.start, clip.start + clip.length, s.tempo, nextId), clip].sort((a, b) => a.start - b.start);
        // Each pass is kept as a take lane too, for comping.
        keepTake(t, clip);
        const end = Math.ceil((clip.start + clip.length) / barBeats(song) - 1e-9);
        if (end > s.bars) s.bars = end;
      }
    }, `take:${take.file}`);
    if (take.lost) setExported({ text: 'The disk fell behind while recording, so the take has gaps.', kind: 'note' });
  }), []);
  // Waits for the engine to open, so a song read before it is ready still reaches it.
  useEffect(() => { if (!song) return; const now = forEngine(song, hearing), path = songs.page?.path ?? null; void engineReady().then(() => loadSong(now, path)); }, [songs.text, hearing]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { stop(); setBeat(0); setSelected(null); setShownWith([]); setPicked(new Set()); setRows(new Set()); setRange(null); setClipAt(null); setMade(null); }, [songs.page?.path, stop]);
  // Each view plays its own way, so switching stops what is playing.
  useEffect(() => { stop(); setBeat(0); setClipAt(null); setPicked(new Set()); }, [view, stop]);
  useEffect(() => { setPicked(new Set()); }, [selected]);
  // What is heard follows what is shown. A change to the notes, sounds or effects goes into what is playing, so a part
  // Mobius adds (or Try another) comes in on time; a change of tempo, length, loop or click restarts from where it is.
  useEffect(() => {
    if (session.current && song) { session.current.update(song); return; }
    if (!playing || !song) return;
    const cycle = cycleFor(song);
    const how = playedAs(song, cycle);
    if (how === heard.current && player.current?.update) { player.current.update(song); return; }
    heard.current = how;
    const b = player.current?.beat() ?? 0;
    player.current?.stop();
    player.current = play(song, b, cycle, click);
  }, [songs.text, cycleFor, click]); // eslint-disable-line react-hooks/exhaustive-deps

  // A song just opened has the keyboard, so Space plays it, unless something is being written or Mobius is at work.
  // (A moment later: the launcher gives the keyboard back to where it was as it closes.)
  const atWork = useRef(working);
  atWork.current = working;
  useEffect(() => {
    if (!songs.page) return undefined;
    const timer = window.setTimeout(() => {
      const at = document.activeElement, idle = !at || at === document.body || at.classList.contains('stage') || (at.getAttribute('aria-label') === 'Message Mobius' && !(at instanceof HTMLTextAreaElement ? at.value : at.textContent));
      if (!atWork.current && idle && page.current?.checkVisibility()) page.current.focus({ preventScroll: true });
    }, 150);
    return () => window.clearTimeout(timer);
  }, [songs.page?.path]); // eslint-disable-line react-hooks/exhaustive-deps

  // Keys for the chosen track and the loop, set each time the page is drawn (they need what the song has now).
  const pageKeys = useRef<((e: KeyboardEvent, t: HTMLElement) => boolean) | null>(null);
  // Keys anywhere on the page: Space plays and stops, Return goes back to the start, Ctrl+Z and Ctrl+Y undo and redo.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      // Just opened, the keyboard is still on nothing, or on the song's own row or tab at the left: Space plays from there too.
      if (e.key === ' ' && t && (t === document.body || t.classList.contains('stage') || t.closest('[aria-current="page"], .work-tab-name[aria-selected="true"]')) && document.querySelector('.studio-page')?.checkVisibility()) { e.preventDefault(); if (playing) stop(); else start(); return; }
      if (!t?.closest('.studio-page') || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName)) return;
      const mod = e.ctrlKey || e.metaKey;
      if (!t.isContentEditable && playKeys.current?.(e)) { e.preventDefault(); return; }
      if (pageKeys.current?.(e, t)) { e.preventDefault(); return; }
      if (e.key === ' ' && (t.tagName !== 'BUTTON' || isClip(t))) { e.preventDefault(); if (playing) stop(); else start(); } else if (e.key === 'Enter' && t.tagName !== 'BUTTON' && !mod) { e.preventDefault(); seek(0); } else if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); } else if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); }
    };
    // A clip is a button, but Space on it plays the song as anywhere else in Music; its click on key-up is let go.
    const onUp = (e: KeyboardEvent) => { if (e.key === ' ' && e.target instanceof HTMLElement && (isClip(e.target) || e.target.closest('[aria-current="page"], .work-tab-name[aria-selected="true"]'))) e.preventDefault(); };
    window.addEventListener('keydown', onKey);
    window.addEventListener('keyup', onUp);
    return () => { window.removeEventListener('keydown', onKey); window.removeEventListener('keyup', onUp); };
  }, [playing, start, stop, seek, undo, redo]);
  // The computer keyboard's keys go to playKeys first (in the page's own listener); while it is on, Music holds the
  // keyboard so the shell's single-letter keys (C for comments) stand down.
  const playKeys = useRef<((e: KeyboardEvent) => boolean) | null>(null);

  // The piano roll opens on the chosen track's highest notes, also when its panel opens or comes back to Notes; on a
  // clip just opened, at that clip's start and its own notes.
  const shownTrack = song ? (song.tracks.find((t) => t.id === selected) ?? song.tracks[0] ?? null) : null;
  useEffect(() => {
    if (!shownTrack) return undefined;
    const melodic = shownTrack.instrument !== 'drums' && shownTrack.clips.some((c) => c.notes.length > 0);
    const own = shownTrack.clips.find((c) => c.id === openClip)?.notes ?? [];
    const pitches = trackNotes(shownTrack).map((n) => n.pitch);
    const rows = foldedRows(MELODY_TOP, MELODY_BOTTOM, fold, keyPitches(song?.key ?? 'C major'), pitches);
    // With no notes yet, the octaves most parts are written in.
    const highest = melodic ? Math.max(...(own.length > 0 ? own.map((n) => n.pitch) : pitches)) : EMPTY_TOP;
    const down = shownTrack.instrument === 'drums' ? 0 : Math.max(0, rows.findIndex((p) => p <= highest) * ROW_H - 2 * ROW_H);
    const across = rollFrom.current === null ? null : Math.max(0, rollFrom.current * ROLL_BEAT_W * zoom - 8);
    // A panel still opening has no room to scroll in yet: it is asked again, a frame at a time, until it does.
    let cancel = () => {};
    const place = (tries: number) => {
      const el = roll.current;
      if (el) {
        el.scrollTop = down;
        if (across !== null) el.scrollLeft = across;
      }
      // As far as it was asked, or as far as it goes; a panel still being laid out may not go at all.
      const at = (now: number, want: number, most: number) => now > 0 || want === 0 ? Math.abs(now - Math.min(want, most)) <= 2 : false;
      const there = !!el && at(el.scrollTop, down, el.scrollHeight - el.clientHeight) && (across === null || at(el.scrollLeft, across, el.scrollWidth - el.clientWidth));
      if (!there && tries > 0) cancel = afterPaint(() => place(tries - 1));
      else rollFrom.current = null;
    };
    place(20);
    return () => cancel();
  }, [shownTrack?.id, songs.page?.path, fold, editorEl, detail, openClip, rollAsked]); // eslint-disable-line react-hooks/exhaustive-deps

  // The sidebar's Sounds and the menus' Play or stop reach the open song while Music is on screen.
  useEffect(() => {
    const onAdd = (e: Event) => {
      const asked = (e as CustomEvent<Instrument | 'audio' | 'sampler'>).detail;
      change((s) => {
        const id = freshTrackId(s);
        // An audio track keeps an instrument for the file's sake (the engine ignores it); its clips play sounds.
        if (asked === 'audio') s.tracks.push({ id, name: 'Audio', kind: 'audio', instrument: 'piano', volume: 0.8, pan: 0, muted: false, solo: false, color: nextColour(s.tracks), clips: [] });
        // A Sampler track too: its sample comes once one is dropped on it; its envelope is the track's sound.
        else if (asked === 'sampler') s.tracks.push({ id, name: 'Sampler', kind: 'sampler', instrument: 'piano', volume: 0.8, pan: 0, muted: false, solo: false, color: nextColour(s.tracks), clips: [] });
        else s.tracks.push({ id, name: playedName({ instrument: asked }), instrument: asked, volume: 0.8, pan: 0, muted: false, solo: false, color: nextColour(s.tracks), clips: [], ...(asked === 'device' ? { device: newInstrumentDevice() } : {}) });
        setSelected(id);
      });
    };
    window.addEventListener(ADD_TRACK, onAdd);
    return () => window.removeEventListener(ADD_TRACK, onAdd);
  }, [change]);
  useEffect(() => { setUndoText(null); }, [songs.page?.path]);
  // The computer keyboard as an instrument: which keys are down, so the roll's keyboard shows them, until let go.
  const [keyboard, setKeyboard] = useState(false);
  useKeyboardClaim(keyboard);
  const [keyOctave, setKeyOctave] = useState(4);
  const [keyVelocity, setKeyVelocity] = useState(100);
  const [held, setHeld] = useState<ReadonlyMap<string, number>>(new Map());
  // The computer keys held down through the engine, by key, so each lifts the note it pressed.
  const pressed = useRef(new Map<string, number>());
  useEffect(() => {
    const lift = (k: string) => { const pitch = pressed.current.get(k); if (pitch === undefined) return; pressed.current.delete(k); pressKey(pitch, 0); };
    const up = (e: KeyboardEvent) => {
      const was = heardKeys.current.get(e.key.toLowerCase());
      if (was) { heardKeys.current.delete(e.key.toLowerCase()); unhear(was.track, was.pitch); }
      lift(e.key.toLowerCase()); finishKey.current?.(e.key.toLowerCase()); setHeld((h) => { if (!h.has(e.key.toLowerCase())) return h; const next = new Map(h); next.delete(e.key.toLowerCase()); return next; }); };
    const clear = () => { for (const [k, was] of heardKeys.current) { heardKeys.current.delete(k); unhear(was.track, was.pitch); } for (const k of [...pressed.current.keys()]) lift(k); finishAll.current?.(); setHeld(new Map()); };
    window.addEventListener('keyup', up);
    window.addEventListener('blur', clear);
    return () => { window.removeEventListener('keyup', up); window.removeEventListener('blur', clear); };
  }, [unhear]);
  // A short while for the last song to open before the page says none is open.
  const [settled, setSettled] = useState(false);
  useEffect(() => { const id = window.setTimeout(() => setSettled(true), 1500); return () => window.clearTimeout(id); }, []);

  if (!songs.page && songs.notebooks.some((n) => n.pages.length) && !settled) {
    // The last song is on its way: placeholder bars the shape of the tracks, not a spinner.
    return (
      <PanelLayout app="studio" panels={listPanels}>
        <section className="studio-page studio-loading" aria-label="Music" aria-busy="true">
          {[0, 1, 2, 3].map((i) => <span key={i} className="studio-placeholder" style={{ ['--w' as string]: `${70 - i * 12}%` }} />)}
        </section>
      </PanelLayout>
    );
  }
  if (!songs.page) {
    return (
      <PanelLayout app="studio" panels={listPanels}>
        <section className="studio-page empty" aria-label="Music">
          <EmptyState app="studio" label="No song open" title={songs.notebooks.some((n) => n.pages.length) ? 'No song open' : 'No songs yet'} line="Write one note by note, record yourself, or ask Mobius for a part." action={{ label: 'New song', run: () => newItemIn(songs, null, STUDIO_WORDS.defaultGroup) }} starts={[exampleStart('studio', songs, STUDIO_WORDS.defaultGroup ?? 'Songs')]} startsLabel={EXAMPLE_LABEL} />
        </section>
      </PanelLayout>
    );
  }
  if (!song) return <PanelLayout app="studio" panels={listPanels}><section className="studio-page empty" aria-label="Music"><p className="note-empty">This song could not be read ({parsed && 'error' in parsed ? parsed.error : 'unknown'}).</p></section></PanelLayout>;

  const track = song.tracks.find((t) => t.id === selected) ?? song.tracks[0] ?? null;
  const perBar = barBeats(song);
  const total = song.bars * perBar;
  /** A new time signature: lengths in beats stay as they are, so notes keep their places; 4/4 is written as none. */
  const setSignature = (beats: number, unit: number) => change((s) => { if (beats === 4 && unit === 4) delete s.signature; else s.signature = [beats, unit]; }, 'signature');
  // The Workbench shows its effect while that track stays chosen and the effect is still on it.
  const benchFx = bench && track && bench.track === track.id ? track.fx?.find((e): e is Exclude<Effect, StackEffect | PluginEffect> => e.id === bench.fx && e.kind !== 'stack' && e.kind !== 'plugin') ?? null : null;
  // A notes device in the track's MIDI effects, opened as `midi:<place in the chain>`, or a control device among its
  // modulators, as `mod:<place>`.
  const benchMidi = (() => {
    if (!bench || !track || bench.track !== track.id) return null;
    const [where, place] = bench.fx.split(':');
    const at = Number(place);
    const e = where === 'midi' ? track.midiFx?.[at] : where === 'mod' ? track.mods?.[at] : undefined;
    return e?.kind === 'device' ? { at, where: where as 'midi' | 'mod', effect: e } : null;
  })();
  // Save to library: a copy kept in Devices for the Browser to put on any track.
  const saveDevice = async (d: Device): Promise<string> => {
    const api = window.mobius.songs;
    if (!api?.saveDevice) return 'The library needs Music’s own engine.';
    const r = await api.saveDevice(JSON.stringify(d));
    if (!('ok' in r) || !r.ok) return `Couldn’t save it: ${'message' in r ? r.message : 'unknown'}`;
    window.dispatchEvent(new Event(DEVICES_CHANGED));
    return `Saved to the library as ${r.file.replace(/\.json$/, '')}`;
  };
  // The track's instrument device, opened as `instrument`.
  const benchInstrument = bench && track && bench.track === track.id && bench.fx === 'instrument' && track.instrument === 'device' && track.kind !== 'plugin' ? track.device ?? null : null;
  // The device the Workbench draws: the song's own, or the parts a built-in effect is made of (none for those it can't draw yet).
  const benchDevice = benchFx ? (benchFx.kind === 'device' ? benchFx.device : builtinDevice(benchFx)) : null;
  // In the Session view the bottom area edits the chosen clip, which goes round on its own length.
  const clip: Clip | null = view === 'session' && track && clipAt !== null ? (track.slots?.[clipAt] ?? null) : null;
  const span = clip ? clip.bars * perBar : total;
  const spanBars = Math.round(span / perBar);
  // Where the playhead is in what the bottom area shows: the clip's own time round, or nowhere when it is not playing.
  const clipPlaying = clip && track ? sessionNow.playing[track.id] : undefined;
  const rollBeat = view === 'arrange' ? beat : clip && clipPlaying && clipPlaying.slot === clipAt ? (((beat - clipPlaying.start) % span) + span) % span : -1;
  const arrClip = !clip && view === 'arrange' && track ? track.clips.find((c) => c.id === openClip) ?? null : null;
  const inKey = keyPitches(song.key);
  const drums = track?.instrument === 'drums';
  // The drums in use (the kit's six, and any other pad played or given a sound), top to bottom.
  const drumList = drums ? drumRows(track, clip ? clip.notes : track ? trackNotes(track) : []) : [];
  // Drum rows grow to fill the editor (there are only a few), up to a comfortable pad size.
  // The list fits its tracks and the row for adding one after them.
  const rowH = drums ? Math.max(DRUM_ROW_H, Math.min(40, Math.floor((editorH - 38 - VEL_H - ((clip ?? arrClip) ? ENV_H : 0) - 2) / drumList.length))) : ROW_H;
  const keysW = drums ? DRUM_KEYS_W : KEYS_W;
  const melodyRows = foldedRows(MELODY_TOP, MELODY_BOTTOM, fold, inKey, (clip ? clip.notes : track ? trackNotes(track) : []).map((n) => n.pitch));
  const rows = drums ? drumList.map((d) => ({ pitch: d.pitch, label: d.name, shade: false, black: false, c: true })) : melodyRows.map((p) => ({ pitch: p, label: noteName(p), shade: !inKey.has(p % 12), black: isBlack(p), c: p % 12 === 0 }));
  const rowOf = (pitch: number) => rows.findIndex((r) => r.pitch === pitch);
  // A clip's notes fill the editor's width, so a one-bar clip is not a strip at the left; the song's notes keep their scale.
  const rbw = clip ? Math.max(ROLL_BEAT_W * zoom, (laneW + HEAD_W - keysW) / span) : ROLL_BEAT_W * zoom;
  // The arrangement fits the whole song across the window, then zooms in from there.
  const bw = Math.max(BEAT_MIN, laneW / total) * zoom;
  beatW.current = view === 'arrange' ? bw : 0;
  // Worked out on each render: this is after the early returns above, where no hook may be.
  const notes = clip ? clip.notes : track ? trackNotes(track) : [];
  // The Arrange clip opened from its block, while it's still there and the notes editor shows Arrange.
  // A looped clip's later passes, drawn faintly after its first: they play what the first pass holds, and change with it.
  const echoes = !clip && track ? track.clips.flatMap((c) => {
    if (!c.loop) return [];
    const pass = firstPass(c);
    const edge = c.start + pass.to - pass.from;
    return playedNotes(c).filter((n) => n.start >= edge - 1e-9);
  }) : [];
  const heldPitches = new Set(held.values());
  const lastHeld = [...held.values()].at(-1);
  const heldName = lastHeld === undefined ? null : spellIn(lastHeld, song.key);
  // Steps: a row per drum, or for a melody a row per note of the key across two octaves, from the octave picked.
  const octave = track ? (stepOct[track.id] ?? stepOctave(notes, track.instrument === 'bass' ? 2 : 4)) : 4;
  const stepRows = drums ? drumList.map((d) => ({ id: String(d.pitch), name: d.name })) : scaleRows(inKey, octave).map((p) => ({ id: String(p), name: spellIn(p, song.key) }));
  const pickedNotes = notes.filter((_, i) => picked.has(i));
  // The other tracks shown with this one (10.8): in Arrange their notes where they play; in Session the clip in the same
  // scene, going round until it lines up with this one. Audio tracks have no notes to show.
  const others = track && (view === 'arrange' || clip) ? shownWith.filter((id) => id !== track.id).flatMap((id) => {
    const t = song.tracks.find((x) => x.id === id);
    if (!t || t.kind === 'audio') return [];
    if (view === 'arrange') return [{ track: t, notes: trackNotes(t) }];
    const c = clipAt !== null ? t.slots?.[clipAt] : null;
    return c ? [{ track: t, notes: loopedNotes(c.notes, c.bars * perBar, span) }] : [];
  }).slice(0, MAX_SHOWN - 1) : [];
  /** Edits `id`'s notes from now on, the track edited until now staying in view. */
  const editOther = (id: string) => { if (!track) return; setShownWith((s) => focusOn(s, track.id, id)); setSelected(id); setPicked(new Set()); };

  const setNotes = (fn: (n: SongNote[]) => { notes: SongNote[]; picked: Set<number> } | SongNote[], tag = '', also?: (t: Track) => void) => {
    if (!track) return;
    const after: { picked: Set<number> | null } = { picked: null };
    change((s) => {
      const t = s.tracks.find((x) => x.id === track.id);
      if (!t) return;
      const c = clip && clipAt !== null ? t.slots?.[clipAt] : null;
      const out = fn(c ? c.notes : trackNotes(t));
      // Arrange's notes go back into the track's clips: each into the clip it starts in, new clips for the rest.
      const put = (v: SongNote[]) => { if (c) c.notes = v; else t.clips = putNotes(t.clips, v, s.bars); };
      if (Array.isArray(out)) put(out); else { put(out.notes); after.picked = out.picked; }
      also?.(t);
    }, tag);
    if (after.picked) setPicked(after.picked);
  };
  /** Moves by rows rather than semitones, so drums step from one drum to the next. */
  const moveByRows = (db: number, dr: number) => setNotes((n) => {
    const moved = moveNotes(n, picked, db, 0, span);
    if (dr === 0) return moved;
    const can = moved.notes.every((x, i) => !moved.picked.has(i) || (rowOf(x.pitch) + dr >= 0 && rowOf(x.pitch) + dr < rows.length));
    if (!can) return moved;
    return { notes: moved.notes.map((x, i) => (moved.picked.has(i) ? { ...x, pitch: rows[rowOf(x.pitch) + dr]!.pitch } : x)), picked: moved.picked };
  });
  /** The sounds to add a track from, as a menu at a point: the sidebar's Sounds, for the row at the end of the tracks. */
  const trackAdds: MenuEntry[] = [...SOUNDS.map((i) => ({ label: INSTRUMENT_NAMES[i], run: () => askToAddTrack(i) })), { label: 'Audio track', run: () => askToAddTrack('audio') }, { label: 'Sampler', run: () => askToAddTrack('sampler') }, { label: 'From a MIDI file…', separated: true, run: () => midiPicker.current?.click() }];
  const soundsMenu = (x: number, y: number) => setMenu({ x, y, label: 'Add track', items: trackAdds });
  const setTrack = (id: string, fn: (t: Track) => void, tag = '') => change((s) => { const t = s.tracks.find((x) => x.id === id); if (t) fn(t); }, tag);
  const duplicateTrack = (id: string) => change((s) => {
    const i = s.tracks.findIndex((x) => x.id === id);
    if (i < 0) return;
    const copy = { ...structuredClone(s.tracks[i]!), id: freshTrackId(s), name: `${s.tracks[i]!.name} copy`.slice(0, 60), color: nextColour(s.tracks) };
    s.tracks.splice(i + 1, 0, copy);
    setSelected(copy.id);
  });
  /** A voice layer (studio-pitch.ts): a copy of the track with only this clip, its notes moved for the layer, after it. */
  const addVoiceLayer = (id: string, clipId: string, kind: LayerKind, tune: Tune[] | undefined) => change((s) => {
    const i = s.tracks.findIndex((x) => x.id === id);
    const take = s.tracks[i];
    const clip = take?.clips.find((c) => c.id === clipId);
    if (!take || !clip?.audio) return;
    const layer = { ...structuredClone(take), id: freshTrackId(s), ...layerTrack(take.name, kind, take), color: take.color, solo: false, muted: false, clips: [{ ...structuredClone(clip), audio: { ...structuredClone(clip.audio), ...(tune ? { tune } : {}) } }] };
    if (!tune) delete layer.clips[0]!.audio!.tune;
    delete layer.slots;
    delete layer.auto;
    delete layer.frozen;
    s.tracks.splice(i + 1, 0, layer);
    setSelected(layer.id);
  });
  /** Notes to an instrument (studio-pitch.ts `melodyNotes`): a new track of `instrument` after the take, with a MIDI clip
   *  where the take's clip is, holding its notes. */
  const addMelodyTrack = (id: string, clipId: string, instrument: Instrument, notes: SongNote[]) => change((s) => {
    const i = s.tracks.findIndex((x) => x.id === id);
    const take = s.tracks[i];
    const clip = take?.clips.find((c) => c.id === clipId);
    if (!take || !clip) return;
    const t: Track = { id: freshTrackId(s), name: `${take.name} ${INSTRUMENT_NAMES[instrument].toLowerCase()}`.slice(0, 60), instrument, volume: 0.8, pan: 0, muted: false, solo: false, color: nextColour(s.tracks),
      clips: [{ id: 'c1', start: clip.start, length: clip.length, name: `${clip.name ?? take.name} notes`.slice(0, 60), notes }] };
    s.tracks.splice(i + 1, 0, t);
    setSelected(t.id);
  });
  /** Convert Harmony / Melody to New MIDI Track (Live 12 manual, ch. 13): the notes heard in an audio clip, on a new
   *  piano or lead track after it, in a MIDI clip where the audio clip is. */
  const convertClip = async (trackId: string, clipId: string, kind: Conversion) => {
    const clip = song.tracks.find((t) => t.id === trackId)?.clips.find((c) => c.id === clipId);
    if (!songs.page || !clip?.audio || freezing) return;
    const how = CONVERSIONS.find((c) => c.kind === kind)!;
    const engine = (await engineReady()) ? window.mobius?.music : undefined;
    if (!engine?.heardNotes) { setExported({ text: engine ? 'Converting audio to MIDI needs a newer Mobius desktop app.' : 'Converting audio to MIDI needs the Mobius desktop app.', kind: 'note' }); return; }
    const name = clip.name ?? 'clip';
    setFreezing(trackId);
    setExported({ text: `Listening to “${name}” for its notes…`, kind: 'busy' });
    try {
      const got = await engine.heardNotes(songs.page.path, clip.audio.file);
      if (!got.ok) { setExported({ text: `Couldn’t convert “${name}”: ${got.message}`, kind: 'note' }); return; }
      const beat = 60 / (clip.audio.warp && clip.audio.bpm ? clip.audio.bpm : song.tempo);
      const notes = converted(kind, got.notes, clip.audio.offset ?? 0, beat, ownLength(clip));
      if (notes.length === 0) { setExported({ text: `No notes were heard in “${name}”.`, kind: 'note' }); return; }
      addMelodyTrack(trackId, clipId, how.instrument, notes);
      setExported(null);
    } catch (err) {
      setExported({ text: `Couldn’t convert “${name}”: ${err instanceof Error ? err.message : String(err)}`, kind: 'note' });
    } finally { setFreezing(null); }
  };
  const deleteTrack = (id: string) => {
    const name = song.tracks.find((x) => x.id === id)?.name ?? 'track';
    change((s) => { s.tracks = s.tracks.filter((x) => x.id !== id); if (selected === id) setSelected(null); });
    setUndoText(`Deleted “${name}”`);
  };
  // ---------- Group tracks (Live 12 manual, 18.3) ----------
  const setGroup = (id: string, fn: (g: GroupTrack) => void, tag = '') => change((s) => { const g = s.groups?.find((x) => x.id === id); if (g) fn(g); }, tag);
  /** Puts the chosen rows (or the chosen track) in a new group, and chooses it. */
  const groupChosen = () => {
    const ids = chosenRows.size > 0 ? [...chosenRows] : selected ? [selected] : [];
    if (ids.length === 0) return;
    let made: string | null = null;
    change((s) => { made = groupTracks(s, ids); }, 'group');
    if (made) setRows(new Set([made]));
  };
  const ungroupChosen = (id: string) => { change((s) => { ungroup(s, id); }, 'ungroup'); setRows(new Set()); };
  const deleteGroupNamed = (id: string) => {
    const name = song.groups?.find((g) => g.id === id)?.name ?? 'group';
    change((s) => { const gone = deleteGroup(s, id); if (selected && gone.includes(selected)) setSelected(null); });
    setRows(new Set());
    setUndoText(`Deleted “${name}” and what was in it`);
  };
  /** A click on a row: chooses it alone, or with Ctrl adds it to the rows chosen (or takes it away). */
  const chooseRow = (id: string, e: { ctrlKey: boolean; metaKey: boolean }) => setRows((was) => {
    if (!(e.ctrlKey || e.metaKey)) return new Set([id]);
    const next = new Set(was.size > 0 ? was : selected ? [selected] : []);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });
  const groupMenu = (g: GroupTrack, x: number, y: number) => setMenu({ x, y, label: g.name, items: [
    { label: g.folded ? 'Unfold group' : 'Fold group', run: () => setGroup(g.id, (v) => { if (v.folded) delete v.folded; else v.folded = true; }) },
    { label: g.muted ? 'Unmute' : 'Mute', keys: 'M', run: () => setGroup(g.id, (v) => { if (v.muted) delete v.muted; else v.muted = true; }) },
    { label: g.solo ? 'Unsolo' : 'Solo', keys: 'S', run: () => setGroup(g.id, (v) => { if (v.solo) delete v.solo; else v.solo = true; }) },
    { label: 'Assign group color to its tracks', separated: true, run: () => change((s) => { for (const t of tracksIn(s, g.id)) t.color = g.color; }) },
    { label: 'Ungroup tracks', keys: 'Ctrl+Shift+G', separated: true, run: () => ungroupChosen(g.id) },
    { action: 'delete', label: 'Delete group', keys: 'Delete', danger: true, separated: true, run: () => deleteGroupNamed(g.id) },
  ] });
  /** Opens the notes editor on a track, scrolled to `fromBeat`. */
  const openNotes = (id: string, fromBeat = 0, arrangeClipId: string | null = null) => {
    setSelected(id);
    if (song.tracks.find((t) => t.id === id)?.frozen) { setExported({ text: 'This track is frozen. Unfreeze it to edit its notes.', kind: 'note' }); return; }
    setClipAt(null);
    setOpenClip(arrangeClipId);
    setEditing(true);
    setDetail('notes');
    rollFrom.current = fromBeat;
    setRollAsked((n) => n + 1);
  };
  /** Opens the bottom area on a track's devices, as double-clicking a track's name does in a studio. */
  const openDevice = (id: string) => { setSelected(id); setEditing(true); setDetail('device'); };

  // The Session view: clips in slots, launched on the next bar.
  /** Opens a clip's notes in the bottom area, as clicking a clip does in a studio. */
  const chooseClip = (id: string, slot: number) => { setSelected(id); setClipAt(slot); setPicked(new Set()); setEditing(true); setDetail('notes'); };
  const setSlot = (id: string, slot: number, c: Clip | null) => setTrack(id, (t) => {
    const slots = [...(t.slots ?? [])];
    while (slots.length <= slot) slots.push(null);
    slots[slot] = c;
    while (slots.length > 0 && slots[slots.length - 1] === null) slots.pop();
    if (slots.length > 0) t.slots = slots; else delete t.slots;
  });
  const createClip = (id: string, slot: number) => {
    const t = song.tracks.find((x) => x.id === id);
    if (!t) return;
    setSlot(id, slot, { name: `${t.name} ${slot + 1}`.slice(0, 60), bars: 1, notes: [] });
    chooseClip(id, slot);
  };
  const setClip = (id: string, slot: number, fn: (c: Clip) => void, tag = '') => setTrack(id, (t) => { const c = t.slots?.[slot]; if (c) fn(c); }, tag);
  const launch = (id: string, slot: number | null) => {
    // The recording clip's Launch button goes from recording straight into loop playback (19.3.2).
    const take = takeNow.current;
    if (take && take.trackId === id) { endTake.current(); if (slot === take.slot) return; }
    if (session.current) session.current.launch(id, slot);
    else if (slot !== null) startSession({ [id]: slot });
  };
  /** Launches a row: each track plays its clip in that scene, and a track with none there stops. */
  const launchScene = (slot: number) => {
    // A scene's own tempo and time signature, taken by the song as it launches (Live 12, 7.2.1).
    const set = sceneSettingsOf(song, slot);
    if (set && (set.tempo !== undefined || set.signature)) change((s) => { applyScene(s, slot); }, 'scene-tempo');
    // Its follow action, timed from where its clips start: the next bar, or the first beat when Session starts now.
    const bar = barBeats(set?.signature ? { signature: set.signature } : song);
    const start = session.current ? Math.max(0, Math.ceil(beat / bar - 1e-9) * bar) : 0;
    sceneRun.current = set?.follow?.time ? { slot, ask: sceneFollowAsk(start, set.follow.time, bar) } : null;
    const row = Object.fromEntries(song.tracks.map((t) => [t.id, t.slots?.[slot] ? slot : null]));
    if (session.current) for (const [id, at] of Object.entries(row)) session.current.launch(id, at);
    else startSession(Object.fromEntries(Object.entries(row).filter(([, at]) => at !== null)));
  };
  const stopAll = () => { sceneRun.current = null; for (const t of song.tracks) session.current?.launch(t.id, null); };
  fireScene.current = (slot) => {
    const follow = sceneSettingsOf(song, slot)?.follow;
    if (!follow) return;
    const to = sceneFollowTarget(song, slot, follow, Math.random(), Math.random());
    if (to === 'stop') stopAll(); else if (to !== null) launchScene(to);
  };
  const deleteClip = (id: string, slot: number) => {
    if (sessionNow.playing[id]?.slot === slot) session.current?.launch(id, null);
    setSlot(id, slot, null);
    if (selected === id && clipAt === slot) setClipAt(null);
  };
  /** Copies a clip into the next empty slot below it on the same track. */
  const duplicateClip = (id: string, slot: number) => {
    const t = song.tracks.find((x) => x.id === id);
    const c = t?.slots?.[slot];
    if (!t || !c) return;
    let to = slot + 1;
    while (to < MAX_SCENES && t.slots?.[to]) to++;
    if (to >= MAX_SCENES) return;
    setSlot(id, to, structuredClone(c));
    chooseClip(id, to);
  };
  /** A track's clips in Arrange: moved, stretched, copied, muted and deleted, each one Undo. */
  const editClips = (trackId: string, fn: (clips: ArrangeClip[], beats: number) => ArrangeClip[], tag: string) => change((s) => {
    const t = s.tracks.find((x) => x.id === trackId);
    if (t) t.clips = fn(t.clips, s.bars * barBeats(s));
  }, tag);
  const arrangeClip = (trackId: string, id: string, act: 'delete' | 'duplicate' | 'mute' | 'double' | 'halve' | 'split' | 'crop' | 'duplicate-loop') => {
    if (act === 'split') {
      let done = false;
      change((s) => {
        const t = s.tracks.find((x) => x.id === trackId);
        if (!t) return;
        const cut = splitClip(t.clips, id, beat, s.tempo, newClipId([...t.clips, ...(t.takes ?? []).flatMap((k) => k.clips)]));
        if (cut) { t.clips = cut; done = true; }
      });
      if (!done) setExported({ text: 'Put the playhead inside the clip to split it there.', kind: 'note' });
    } else if (act === 'crop' || act === 'duplicate-loop') editClips(trackId, (cs) => cs.map((c) => (c.id === id ? (act === 'crop' ? cropClip(c) : duplicateLoop(c)) ?? c : c)), '');
    else if (act === 'double' || act === 'halve') editClips(trackId, (cs) => scaleClipLoop(cs, id, act === 'double' ? 2 : 0.5), '');
    else if (act === 'delete') editClips(trackId, (cs) => cs.filter((c) => c.id !== id), '');
    else if (act === 'mute') editClips(trackId, (cs) => cs.map((c) => (c.id !== id ? c : c.muted ? (({ muted: _, ...rest }) => rest)(c) : { ...c, muted: true })), '');
    else editClips(trackId, (cs, beats) => duplicateArrange(cs, id, beats)?.clips ?? cs, '');
  };
  /** Swaps a comped stretch for the same stretch of the take before or after it (Live's Up and Down in take lanes). */
  const swapTake = (trackId: string, clipId: string, by: 1 | -1) => {
    let used: Take | null = null;
    change((s) => { const t = s.tracks.find((x) => x.id === trackId); if (t) used = swapComp(t, clipId, by, s.tempo); });
    if (used) setExported({ text: `Using ${(used as Take).name} there`, kind: 'note' });
  };
  const clipActions = (trackId: string): ClipActions => ({
    onMove: (id, start) => editClips(trackId, (cs, beats) => moveClip(cs, id, start, beats), ''),
    onResize: (id, length) => editClips(trackId, (cs, beats) => resizeClip(cs, id, length, beats), ''),
    onFades: (id, to) => editClips(trackId, (cs) => setClipFades(cs, id, to), ''),
    onKey: (id, key) => { if (key === 'take-up' || key === 'take-down') swapTake(trackId, id, key === 'take-up' ? -1 : 1); else arrangeClip(trackId, id, key); },
    onMenu: (id, x, y) => {
      const c = song.tracks.find((t) => t.id === trackId)?.clips.find((k) => k.id === id);
      if (!c) return;
      setSelected(trackId);
      const frozenTrack = song.tracks.find((t) => t.id === trackId);
      if (frozenTrack?.frozen) { setMenu({ x, y, label: c.name ?? 'Clip', items: [{ label: 'Flatten track', disabled: !frozenTrack.frozen.seconds, run: () => flatten(trackId) }, { label: 'Unfreeze track', run: () => unfreeze(trackId) }] }); return; }
      setMenu({ x, y, label: c.name ?? 'Clip', items: [
        { label: 'Edit notes', keys: 'Enter', run: () => openNotes(trackId, c.start) },
        { label: 'Duplicate', keys: 'Ctrl+D', separated: true, disabled: !duplicateArrange(song.tracks.find((t) => t.id === trackId)!.clips, id, song.bars * perBar), run: () => arrangeClip(trackId, id, 'duplicate') },
        { label: c.muted ? 'Unmute' : 'Mute', keys: '0', run: () => arrangeClip(trackId, id, 'mute') },
        { label: c.loop ? 'Stop looping' : 'Loop', run: () => editClips(trackId, (cs) => toggleClipLoop(cs, id), '') },
        // Live 12, 6.4: Split at the playhead; Crop Clip keeps only what a MIDI clip plays; Duplicate Loop doubles its loop.
        { label: 'Split at playhead', keys: 'Ctrl+E', separated: true, disabled: !(beat > c.start + 1e-6 && beat < c.start + c.length - 1e-6), run: () => arrangeClip(trackId, id, 'split') },
        ...(!c.audio ? [
          { label: 'Crop clip', keys: 'Ctrl+Shift+J', disabled: !cropClip(c), run: () => arrangeClip(trackId, id, 'crop') },
          { label: 'Duplicate loop', disabled: !duplicateLoop(c), run: () => arrangeClip(trackId, id, 'duplicate-loop') },
        ] : []),
        // Extract Groove (Live 12, 14.2.1): its timing and accents as a groove in the Groove Pool.
        { label: 'Extract groove', disabled: !!c.audio || c.notes.length === 0, run: () => extract(c.name ?? frozenTrack?.name ?? 'Clip', c.notes, c.loop ? c.loop.end : ownLength(c)) },
        // Live 12 manual, ch. 22: its sound split into stems, each on a new audio track.
        // Sing (docs/design/voice-designer.md): its notes sung to words, on a new audio track.
        ...(!c.audio ? [{ label: 'Sing…', disabled: c.notes.length === 0, run: () => setSingFor({ track: trackId, clip: id }) }] : []),
        ...(c.audio ? [{ label: 'Separate stems to new audio tracks', separated: true, run: () => setStemsFor({ track: trackId, clip: id }) }, { label: 'Change voice…', run: () => setVoiceFor({ track: trackId, clip: id }) }] : []),
        // Live 12 manual, ch. 13: an audio clip's notes on a new MIDI track.
        ...(c.audio ? CONVERSIONS.map((k) => ({ label: k.label, disabled: !!freezing, run: () => { void convertClip(trackId, id, k.kind); } })) : []),
        // Comping: this stretch from the take lane above or below the one it came from.
        ...(c.take && (frozenTrack?.takes?.length ?? 0) > 1 ? [
          { label: 'Use previous take here', keys: 'Alt+Up', separated: true, run: () => swapTake(trackId, id, -1) },
          { label: 'Use next take here', keys: 'Alt+Down', run: () => swapTake(trackId, id, 1) },
        ] : []),
        { label: 'Copy to Session', separated: true, run: () => change((s) => { copyToSession(s, trackId, id); }) },
        { label: 'Delete', keys: 'Delete', run: () => arrangeClip(trackId, id, 'delete') },
      ] });
    },
  });
  const clipMenu = (id: string, slot: number, x: number, y: number) => {
    const c = song.tracks.find((t) => t.id === id)?.slots?.[slot];
    if (!c) return;
    chooseClip(id, slot);
    const t = song.tracks.find((k) => k.id === id);
    const at = Math.floor(beat / perBar + 1e-9) * perBar;
    setMenu({ x, y, label: c.name, items: [
      { label: 'Launch', run: () => launch(id, slot) },
      { label: `Copy to Arrange at bar ${Math.round(at / perBar) + 1}`, separated: true, disabled: !!t?.frozen || !!c.audio !== (t?.kind === 'audio'), run: () => change((s) => { placeInArrange(s, id, c, at); }) },
      { label: 'Extract groove', separated: true, disabled: !!c.audio || c.notes.length === 0, run: () => extract(c.name, c.notes, c.bars * perBar) },
      { label: 'Duplicate', keys: 'Ctrl+D', separated: true, run: () => duplicateClip(id, slot) },
      { label: 'Delete', keys: 'Delete', run: () => deleteClip(id, slot) },
    ] });
  };
  /** Extract groove (14.2.1): a clip's notes as a new groove in the pool, which comes up to show it. */
  const extract = (name: string, notes: SongNote[], own: number) => {
    change((s) => { addGroove(s, extractGroove(name, notes, own)); });
    setGrooveReveal((n) => n + 1);
  };
  const setSceneName = (slot: number, name: string) => change((s) => {
    const names = [...(s.scenes ?? [])];
    while (names.length <= slot) names.push('');
    names[slot] = name;
    s.scenes = names;
  }, `scene:${slot}`);
  const addScene = () => change((s) => { const names = [...(s.scenes ?? [])]; const n = sceneCount(s); while (names.length < n + 1) names.push(''); s.scenes = names; });
  const cycle = cycleFor(song);
  const loopWords = cycle && range ? (Math.abs(cycle.to - cycle.from - perBar) < 1e-9 ? `bar ${Math.round(cycle.from / perBar) + 1}` : `bars ${Math.round(cycle.from / perBar) + 1} to ${Math.round(cycle.to / perBar)}`) : 'the whole song';
  /**
   * Arrange's time commands (Live 12, 6.6: Insert Silence, Delete Time, Duplicate Time) on the bars looped: every track
   * at once, with automation and locators. Duplicate time moves the loop on to the copy, as Live moves the selection.
   */
  const timeCommand = (kind: 'insert' | 'delete' | 'duplicate' | 'cut' | 'copy' | 'paste') => {
    // Paste time goes in at the start of the playhead's bar, the loop or none.
    if (kind === 'paste') {
      const piece = timePiece;
      if (!piece) return;
      const at = Math.floor(beat / perBar) * perBar;
      change((s) => { pasteTime(s, piece, at); }, 'time:paste');
      setRange({ a: Math.round(at / perBar), b: Math.round((at + piece.beats) / perBar) - 1 });
      return;
    }
    if (!range) return;
    if (kind === 'copy') { const cy = cycleOf(range.a, range.b, song.bars, perBar); setTimePiece(copyTime(song, cy.from, cy.to)); return; }
    if (kind === 'cut') {
      const cy = cycleOf(range.a, range.b, song.bars, perBar);
      let piece: TimePiece | null = null;
      change((s) => { piece = cutTime(s, cy.from, cy.to); }, 'time:cut');
      setTimePiece(piece);
      setRange(null); setLoop(false);
      return;
    }
    const cy = cycleOf(range.a, range.b, song.bars, perBar);
    const len = cy.to - cy.from, bars = Math.round(len / perBar);
    change((s) => { if (kind === 'insert') insertSilence(s, cy.from, len); else if (kind === 'delete') deleteTime(s, cy.from, cy.to); else duplicateTime(s, cy.from, cy.to); }, `time:${kind}`);
    if (kind === 'duplicate') setRange({ a: Math.max(range.a, range.b) + 1, b: Math.max(range.a, range.b) + bars });
    if (kind === 'delete') { setRange(null); setLoop(false); }
  };
  /** A press on the ruler: along its top it picks the bars to loop (twice quickly loops the whole song); below, it moves the playhead. */
  const onRulerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const r = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - r.left;
    if (e.clientY - r.top < 11) {
      e.currentTarget.setPointerCapture(e.pointerId);
      if (lastZonePress.current && e.timeStamp - lastZonePress.current < 500) { lastZonePress.current = 0; loopDrag.current = null; setRange(null); setLoop(true); return; }
      lastZonePress.current = 0;
      const bar = Math.max(0, Math.min(song.bars - 1, Math.floor(x / (perBar * bw))));
      loopDrag.current = { a: bar, moved: false };
      setRange({ a: bar, b: bar });
      setLoop(true);
      return;
    }
    seek(Math.max(0, Math.min(total - 1, Math.floor(x / bw))));
  };
  const onRulerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = loopDrag.current;
    if (!d) return;
    const r = e.currentTarget.getBoundingClientRect();
    const bar = Math.max(0, Math.min(song.bars - 1, Math.floor((e.clientX - r.left) / (perBar * bw))));
    if (bar !== d.a) d.moved = true;
    setRange((was) => (was && was.a === d.a && was.b === bar ? was : { a: d.a, b: bar }));
  };
  // Locators (Live 12, Arrangement View, "Locators"): click one to jump there, drag it to move it, double-click to name it.
  const jumpTo = (beat: number) => seek(Math.max(0, Math.min(total - 1, beat)));
  const setLocator = (beat: number) => change((s) => { addLocator(s, beat); });
  const stepLocator = (back: boolean) => {
    const to = back ? previousLocator(song.locators, beat, playing) : nextLocator(song.locators, beat);
    if (to) jumpTo(to.beat);
  };
  const onLocatorDown = (e: ReactPointerEvent<HTMLButtonElement>, at: number) => {
    e.stopPropagation();
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    locDrag.current = { beat: at, x: e.clientX, moved: false };
  };
  const onLocatorMove = (e: ReactPointerEvent<HTMLButtonElement>) => {
    const d = locDrag.current;
    if (!d) return;
    const dx = e.clientX - d.x;
    if (!d.moved && Math.abs(dx) < 4) return;
    d.moved = true;
    setLocMove({ beat: d.beat, to: Math.max(0, Math.min(total - 0.25, Math.round((d.beat + dx / bw) * 4) / 4)) });
  };
  const onLocatorUp = (at: number) => {
    const d = locDrag.current;
    locDrag.current = null;
    if (!d) return;
    if (!d.moved) { jumpTo(at); return; }
    const to = locMove?.to;
    setLocMove(null);
    if (to !== undefined && Math.abs(to - at) > 1e-6) change((s) => { moveLocator(s, at, to); });
  };
  const locatorMenu = (at: number, x: number, y: number) => {
    const i = (song.locators ?? []).findIndex((l) => l.beat === at);
    setMenu({ x, y, label: `Locator ${locatorName(song.locators ?? [], i)}`, items: [
      { label: 'Jump to locator', run: () => jumpTo(at) },
      { label: 'Rename', run: () => setNaming(at) },
      { label: 'Loop to next locator', run: () => { setRange(loopToNext(song, at)); setLoop(true); } },
      { label: 'Delete', separated: true, run: () => change((s) => { removeLocator(s, at); }) },
    ] });
  };
  /** A track's menu, from a right-click on its header: the same things as its buttons. */
  /** An audio track's input, as Live's Audio From chooser (19.1): the computer's default or one of its inputs. A choice
   *  that isn't plugged in stays chosen, and is used once it is. */
  const inputMenu = async (t: Track, x: number, y: number) => {
    const found = await soundInputs();
    if (!found) { setExported({ text: 'Choosing an input needs the Mobius desktop app.', kind: 'note' }); return; }
    const pick = (name: string | null) => chooseInput(name, setHeardInput);
    const missing = found.using !== null && !found.inputs.some((i) => i.name === found.using);
    // Its channels (Live's Input Channel chooser): the first two as a pair, or any one alone on both sides.
    const channels = Math.min(8, heardInput?.channels || found.inputs.find((i) => i.name === found.using)?.channels || found.inputs[0]?.channels || 2);
    const channel = (c: number | null) => setTrack(t.id, (x) => { delete x.resample; delete x.audioFrom; if (c === null) delete x.input; else x.input = c; });
    // Another track of the song (Live's Audio From a track): what it sends to Main, recorded as it plays.
    const others = song.tracks.filter((o) => o.id !== t.id);
    setMenu({ x, y, label: 'Audio from', items: [
      { label: 'Computer default', checked: found.using === null, run: () => pick(null) },
      ...found.inputs.map((i, n) => ({ label: i.name, checked: found.using === i.name, separated: n === 0, run: () => pick(i.name) })),
      ...(missing ? [{ label: `${found.using} (not connected)`, checked: true, disabled: true, separated: true, run: () => {} }] : []),
      { label: channels > 1 ? 'Inputs 1/2' : 'Input 1', checked: !t.resample && !t.audioFrom && t.input === undefined, separated: true, run: () => channel(null) },
      ...Array.from({ length: channels > 1 ? channels : 0 }, (_, c) => ({ label: `Input ${c + 1}`, checked: !t.resample && !t.audioFrom && t.input === c, run: () => channel(c) })),
      // Live's Resampling: what Main plays, recorded as it plays; the track hears no input, so nothing feeds back.
      { label: 'Resampling (what Main plays)', checked: t.resample === true, separated: true, run: () => setTrack(t.id, (x) => { x.resample = true; delete x.audioFrom; }) },
      ...others.map((o, n) => ({ label: o.name, checked: !t.resample && t.audioFrom === o.id, separated: n === 0, run: () => setTrack(t.id, (x) => { delete x.resample; x.audioFrom = o.id; }) })),
      // A channel chosen on an input with more of them stays chosen, and is used once that input is back.
      ...(t.input !== undefined && t.input >= Math.max(channels, 2) ? [{ label: `Input ${t.input + 1} (not on this input)`, checked: true, disabled: true, run: () => {} }] : []),
      ...monitorItems(t),
    ] });
  };
  /** Renders a track through the engine into Samples/Processed/Freeze and plays that in its place in Arrange. */
  const freeze = async (trackId: string) => {
    if (!songs.page || freezing) return;
    const engine = (await engineReady()) ? (window.mobius?.music as (NonNullable<typeof window.mobius>['music'] & { freeze?: FreezeTrack }) | undefined) : undefined;
    if (!engine?.freeze) { setExported({ text: engine ? 'Freezing needs a newer Mobius desktop app.' : 'Freezing needs the Mobius desktop app.', kind: 'note' }); return; }
    const name = song.tracks.find((t) => t.id === trackId)?.name ?? 'track';
    setFreezing(trackId);
    setExported({ text: `Freezing “${name}”…`, kind: 'busy' });
    try {
      const done = await engine.freeze(songs.page.path, trackId, song);
      if (!done.ok) { setExported({ text: `Couldn’t freeze “${name}”: ${done.message}`, kind: 'note' }); return; }
      setTrack(trackId, (t) => { t.frozen = { file: done.file, ...(done.seconds ? { seconds: done.seconds } : {}) }; });
      setExported(null);
    } catch (err) {
      setExported({ text: `Couldn’t freeze “${name}”: ${err instanceof Error ? err.message : String(err)}`, kind: 'note' });
    } finally { setFreezing(null); }
  };
  const unfreeze = (trackId: string) => setTrack(trackId, (t) => { delete t.frozen; });
  /** Flatten (Live 12, 38.1.4): the frozen track becomes an audio track playing its freeze file; Undo brings it back. */
  const flatten = (trackId: string) => {
    let name = '';
    change((s) => { const flat = flattenTrack(s, trackId); if (flat) name = flat.name; });
    if (name) setExported({ text: `“${name}” is an audio track now. Undo (Ctrl+Z) brings back its instrument and clips.`, kind: 'note' });
  };
  /** An audio track's Monitor choices (Live 12, 19.2): Auto hears its input while armed, In always and in place of
   *  its clips, Off never (armed, it still records). A track recording the song itself has no input to hear. */
  const monitorItems = (t: Track) => t.kind !== 'audio' || t.resample || t.audioFrom ? [] : (['in', undefined, 'off'] as const).map((m, n) => ({
    label: m === 'in' ? 'Monitor In' : m === 'off' ? 'Monitor Off' : 'Monitor Auto', checked: t.monitor === m, separated: n === 0,
    run: () => setTrack(t.id, (v) => { if (m) v.monitor = m; else delete v.monitor; }),
  }));
  const trackMenu = (t: Track, x: number, y: number) => setMenu({ x, y, label: t.name, items: [
    { label: 'Edit notes', keys: 'Enter', disabled: !!t.frozen, run: () => openNotes(t.id) },
    // Freeze (Live 12, 38.1.4): renders the track and plays that, to spare the computer; its mix stays live.
    ...(t.frozen ? [{ label: 'Flatten track', disabled: !t.frozen.seconds, run: () => flatten(t.id) }] : []),
    t.frozen ? { label: 'Unfreeze track', run: () => unfreeze(t.id) } : { label: 'Freeze track', disabled: freezing !== null || (t.kind === 'audio' && t.clips.length === 0), run: () => void freeze(t.id) },
    { action: 'duplicate', keys: 'Ctrl+D', separated: true, run: () => duplicateTrack(t.id) },
    { label: chosenRows.size > 1 && chosenRows.has(t.id) ? 'Group tracks' : 'Group track', keys: 'Ctrl+G', run: groupChosen },
    ...(t.group ? [{ label: 'Take out of group', run: () => change((s) => { leaveGroup(s, t.id); }) }] : []),
    { label: t.muted ? 'Unmute' : 'Mute', keys: 'M', run: () => setTrack(t.id, (v) => { v.muted = !v.muted; }) },
    { label: t.solo ? 'Unsolo' : 'Solo', keys: 'S', run: () => setTrack(t.id, (v) => { v.solo = !v.solo; }) },
    ...(t.autoOff?.length ? [{ label: 'Re-enable automation', separated: true, run: () => setTrack(t.id, (v) => reEnable(v)) }] : []),
    // Take lanes (Live 12's comping): each recorded pass, to pick the best parts of.
    { label: t.takesShown ? 'Hide take lanes' : 'Show take lanes', keys: 'Ctrl+Alt+U', separated: true, disabled: !t.takes?.length, run: () => setTrack(t.id, (v) => { if (v.takesShown) delete v.takesShown; else v.takesShown = true; }) },
    { label: 'Add take lane', keys: 'Shift+Alt+T', disabled: !!t.frozen, run: () => setTrack(t.id, (v) => { addTake(v); v.takesShown = true; }) },
    ...monitorItems(t),
    { action: 'delete', label: 'Delete track', keys: 'Delete', danger: true, separated: true, run: () => deleteTrack(t.id) },
  ] });
  // What Mobius changed, by track and where: "Pad idea, bars 13 to 24", or how it sounds: "Pad: cutoff 4.2 kHz → 1.1 kHz".
  const names = [...changed].flatMap((id) => {
    const t = song.tracks.find((x) => x.id === id);
    if (!t) return [id];
    const was = wasSong?.tracks.find((x) => x.id === id);
    const parts: string[] = [];
    const clips = clipsOf(trackNotes(t), song.bars, perBar);
    if (notesDiffer(was, t) && clips.length > 0) {
      const from = clips[0]!.from + 1, to = clips[clips.length - 1]!.to;
      parts.push(`${t.name}, ${from === to ? `bar ${from}` : `bars ${from} to ${to}`}`);
    }
    const moved = soundChanges(was, t);
    if (moved.length) parts.push(`${t.name}: ${moved.slice(0, 3).map((c) => c.text).join(', ')}${moved.length > 3 ? ` and ${moved.length - 3} more` : ''}`);
    return parts.length ? parts : [t.name];
  });
  /**
   * A group track's row in Arrange (Live 12, 18.3): its fold, name, mute and solo, and in its lane an overview of the
   * clips of the tracks in it, so a folded group still shows where they play.
   */
  const groupRow = (g: GroupTrack, depth: number) => {
    const inside = tracksIn(song, g.id);
    const half = soloInside(song, g);
    return (
      <div key={g.id} role="listitem" aria-label={`${g.name} group`} tabIndex={-1} className="studio-track studio-group-track" style={{ '--tc': `var(--c-${g.color})`, '--depth': depth } as CSSProperties}
        data-picked={chosenRows.has(g.id) || undefined} data-folded={g.folded || undefined} data-muted={g.muted || (!g.solo && !half && !inside.some((t) => isHeard(song, t))) || undefined}
        onClick={(e) => chooseRow(g.id, e)}>
        <div className="studio-track-head" onContextMenu={(e) => { e.preventDefault(); setRows(new Set([g.id])); groupMenu(g, e.clientX, e.clientY); }}>
          <button type="button" className="studio-group-fold" aria-label={g.folded ? `Unfold ${g.name}` : `Fold ${g.name}`} title={g.folded ? 'Unfold group: show its tracks' : 'Fold group: hide its tracks'} aria-expanded={!g.folded}
            onClick={(e) => { e.stopPropagation(); setGroup(g.id, (v) => { if (v.folded) delete v.folded; else v.folded = true; }); }}>
            <svg viewBox="0 0 10 10" width="10" height="10" aria-hidden="true"><path d="M3 2l4 3-4 3" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" /></svg>
          </button>
          <input className="studio-track-name" aria-label="Group name" value={g.name} maxLength={60} onChange={(e) => setGroup(g.id, (x) => { x.name = e.target.value; }, `name:${g.id}`)} />
          <span className="studio-track-sub">{inside.length === 1 ? '1 track' : `${inside.length} tracks`}</span>
          <div className="studio-track-buttons" data-on={g.muted || g.solo || half || undefined}>
            <button type="button" className="studio-ms" aria-label={`Mute ${g.name}`} title="Mute everything in it (M)" aria-pressed={!!g.muted} onClick={(e) => { e.stopPropagation(); setGroup(g.id, (x) => { if (x.muted) delete x.muted; else x.muted = true; }); }}>M</button>
            <button type="button" className="studio-ms" aria-label={`Solo ${g.name}`} title={half ? 'Something in it is soloed. Solo the whole group (S)' : 'Solo everything in it (S)'} aria-pressed={!!g.solo} data-half={half || undefined} onClick={(e) => { e.stopPropagation(); setGroup(g.id, (x) => { if (x.solo) delete x.solo; else x.solo = true; }); }}>S</button>
          </div>
        </div>
        <div className="studio-lane studio-group-lane" style={{ width: total * bw }} aria-hidden="true">
          {inside.flatMap((t, k) => t.clips.filter((c) => c.start < total).map((c) => (
            <span key={`${t.id}:${c.id}`} className="studio-group-clip" style={{ left: c.start * bw, width: Math.max(2, Math.min(c.length, total - c.start) * bw - 1), top: `${8 + (k % 4) * 6}px`, '--tc': `var(--c-${t.color})` } as CSSProperties} data-muted={c.muted || undefined} />
          )))}
        </div>
      </div>
    );
  };
  const pos = position(beat, song.tempo, meterOf(song), view === 'arrange' && tempoChanges(song) ? secondsAt(song, beat) : undefined);

  // ---------- The piano roll's pointer ----------
  const at = (e: { clientX: number; clientY: number }) => {
    const r = inner.current!.getBoundingClientRect();
    return { beat: Math.max(0, Math.min(span - 1e-6, (e.clientX - r.left - keysW) / rbw)), row: Math.max(0, Math.min(rows.length - 1, Math.floor((e.clientY - r.top) / rowH))) };
  };
  const onRollDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || !track) return;
    const target = e.target as HTMLElement;
    if (target.closest('.studio-key')) return;
    roll.current?.focus({ preventScroll: true });
    const noteEl = target.closest<HTMLElement>('.studio-note');
    e.currentTarget.setPointerCapture(e.pointerId);
    if (draw) {
      const p = at(e);
      const g: Gesture = { kind: 'paint', row: p.row, erase: !!noteEl, done: new Set(), tag: `paint:${e.timeStamp}` };
      setPicked(new Set());
      setGesture(g);
      paintAt(g, p.beat);
      return;
    }
    if (noteEl) {
      const i = Number(noteEl.dataset.i);
      const n = notes[i]!;
      const last = lastPress.current;
      if (last && last.i === i && e.timeStamp - last.t < 450 && Math.abs(e.clientX - last.x) + Math.abs(e.clientY - last.y) < 6) {
        lastPress.current = null;
        setGesture(null);
        setNotes((ns) => removeNotes(ns, new Set([i])));
        setPicked(new Set());
        return;
      }
      lastPress.current = { i, t: e.timeStamp, x: e.clientX, y: e.clientY };
      const r = noteEl.getBoundingClientRect();
      const wasPicked = picked.has(i);
      if (!wasPicked) setPicked(e.shiftKey ? new Set([...picked, i]) : new Set([i]));
      if (target.closest('.studio-note-end') || (e.clientX > r.right - 6 && r.width > 10)) { const these = wasPicked ? picked : new Set([i]); setPicked(these); setGesture({ kind: 'stretch', x: e.clientX, dl: 0, these }); return; }
      previewOn(track, n.pitch, n.velocity);
      setGesture({ kind: 'move', x: e.clientX, y: e.clientY, db: 0, dr: 0, moved: false, hit: i, wasPicked, shift: e.shiftKey });
      return;
    }
    const p = at(e);
    setGesture({ kind: 'empty', x: e.clientX, y: e.clientY, beat: p.beat, row: p.row, box: false, shift: e.shiftKey });
  };
  /** One cell of a draw-mode stroke: a note there, or the notes there gone. */
  const paintAt = (g: Extract<Gesture, { kind: 'paint' }>, beatAt: number) => {
    if (!track) return;
    const cell = Math.floor(Math.max(0, Math.min(span - 1e-6, beatAt)) / grid) * grid;
    if (g.done.has(cell)) return;
    g.done.add(cell);
    const pitch = rows[g.row]!.pitch;
    if (g.erase) {
      setNotes((n) => n.filter((x) => !(x.pitch === pitch && x.start < cell + grid && x.start + x.length > cell)), g.tag);
      return;
    }
    const length = Math.min(drums ? Math.min(grid, 0.25) : grid, span - cell);
    setNotes((n) => (n.some((x) => x.pitch === pitch && x.start === cell) ? n : [...n, { pitch, start: cell, length, velocity: 0.8 }]), g.tag);
    if (g.done.size === 1) previewOn(track, pitch);
  };
  const onRollMove = (e: { clientX: number; clientY: number }) => {
    const g = gestureRef.current;
    if (!g) return;
    if (g.kind === 'paint') { paintAt(g, at(e).beat); return; }
    if (g.kind === 'move') {
      const db = Math.round((e.clientX - g.x) / rbw / grid) * grid;
      const dr = Math.round((e.clientY - g.y) / rowH);
      if (db !== g.db || dr !== g.dr || (!g.moved && Math.abs(e.clientX - g.x) + Math.abs(e.clientY - g.y) > 3)) setGesture({ ...g, db, dr, moved: g.moved || Math.abs(e.clientX - g.x) + Math.abs(e.clientY - g.y) > 3 });
    } else if (g.kind === 'stretch') {
      const dl = Math.round((e.clientX - g.x) / rbw / grid) * grid;
      if (dl !== g.dl) setGesture({ ...g, dl });
    } else {
      const far = Math.abs(e.clientX - g.x) + Math.abs(e.clientY - g.y) > 4;
      if (far || g.box) {
        const p = at(e);
        if (!g.box) setGesture({ ...g, box: true });
        setBox({ b0: g.beat, b1: p.beat, r0: g.row, r1: p.row });
      }
    }
  };
  const onRollUp = (e: { clientX: number; clientY: number }) => {
    // Where the pointer let go counts too, in case its last move was never drawn.
    onRollMove(e);
    const g = gestureRef.current;
    setGesture(null);
    if (!g || !track || g.kind === 'paint') return;
    if (g.kind === 'move') {
      if (g.moved) lastPress.current = null;
      if (g.moved && (g.db !== 0 || g.dr !== 0)) moveByRows(g.db, g.dr);
      else if (!g.moved && g.wasPicked && g.shift) setPicked(new Set([...picked].filter((i) => i !== g.hit)));
      else if (!g.moved && g.wasPicked && !g.shift) setPicked(new Set([g.hit]));
    } else if (g.kind === 'stretch') {
      if (g.dl !== 0) setNotes((n) => stretchNotes(n, g.these, g.dl, span, Math.min(grid, 0.25)));
    } else if (g.box) {
      const p = at(e);
      const box = { b0: g.beat, b1: p.beat, r0: g.row, r1: p.row };
      const pitches = [rows[box.r0]!.pitch, rows[box.r1]!.pitch];
      const inside = drums
        ? new Set(notes.flatMap((n, i) => { const r = rowOf(n.pitch); const [a, b] = box.r0 < box.r1 ? [box.r0, box.r1] : [box.r1, box.r0]; return r >= a && r <= b && n.start < Math.max(box.b0, box.b1) && n.start + n.length > Math.min(box.b0, box.b1) ? [i] : []; }))
        : notesIn(notes, box.b0, box.b1, pitches[0]!, pitches[1]!);
      setPicked(g.shift ? new Set([...picked, ...inside]) : inside);
      setBox(null);
    } else if (picked.size > 0 && !g.shift) {
      // A click on empty space with notes picked lets them go first, as in other editors.
      setPicked(new Set());
    } else {
      const pitch = rows[g.row]!.pitch;
      const length = drums ? Math.min(grid, 0.25) : drawLength;
      setNotes((n) => addNote(n, { pitch, start: snap(g.beat, grid), length: Math.min(length, span - snap(g.beat, grid)), velocity: 0.8 }));
      previewOn(track, pitch);
    }
  };
  const onRollKey = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (!track) return;
    const mod = e.ctrlKey || e.metaKey;
    const k = e.key;
    if ((k === 'Delete' || k === 'Backspace') && picked.size) { setNotes((n) => removeNotes(n, picked)); setPicked(new Set()); } else if (k === 'ArrowLeft' || k === 'ArrowRight') {
      if (!picked.size) return;
      const d = (k === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? perBar : grid);
      if (e.altKey) setNotes((n) => stretchNotes(n, picked, d, span, Math.min(grid, 0.25))); else moveByRows(d, 0);
    } else if (k === 'ArrowUp' || k === 'ArrowDown') {
      if (!picked.size) return;
      const dir = k === 'ArrowUp' ? -1 : 1;
      if (drums) moveByRows(0, dir);
      else setNotes((n) => moveNotes(n, picked, 0, -dir * (e.shiftKey ? 12 : 1), span));
    } else if (mod && k.toLowerCase() === 'a') { setPicked(new Set(notes.map((_, i) => i))); } else if (mod && k.toLowerCase() === 'd') { setNotes((n) => duplicateNotes(n, picked, span, perBar)); } else if (mod && k.toLowerCase() === 'c') { copied.current = pickedNotes; } else if (mod && k.toLowerCase() === 'x') { copied.current = pickedNotes; setNotes((n) => removeNotes(n, picked)); setPicked(new Set()); } else if (mod && k.toLowerCase() === 'v') { const from = snap(beat, grid); setNotes((n) => pasteNotes(n, copied.current, from, span)); } else if (!mod && k.toLowerCase() === 'q') { const { all } = loadTransformSettings(); setNotes((n) => runTransform('quantize', all, n, picked, { grid, total: span, key: song.key, drums })); } else if (mod && k.toLowerCase() === 'e' && picked.size) { setNotes((n) => splitNotes(n, picked, clip ? -1 : beat, grid)); } else if (mod && k.toLowerCase() === 'j' && picked.size > 1) { setNotes((n) => joinNotes(n, picked)); } else if (mod && k.toLowerCase() === 'l' && picked.size && !clip) {
      // Loop the bars the picked notes are in.
      const first = Math.min(...pickedNotes.map((x) => x.start));
      const last = Math.max(...pickedNotes.map((x) => x.start + x.length));
      setRange({ a: Math.floor(first / perBar + 1e-9), b: Math.max(Math.floor(first / perBar + 1e-9), Math.ceil(last / perBar - 1e-9) - 1) });
      setLoop(true);
    } else if (k === 'Escape') { setPicked(new Set()); } else return;
    e.preventDefault();
    e.stopPropagation();
  };

  // While a note is dragged, the picked notes are drawn where they would land.
  const dragShift = gesture?.kind === 'move' && gesture.moved ? { db: gesture.db, dr: gesture.dr } : null;
  const dragStretch = gesture?.kind === 'stretch' ? gesture.dl : 0;
  /** A press on a note's velocity bar: drag up for louder, down for softer; picked notes move together. */
  const onVelDown = (e: ReactPointerEvent<HTMLElement>, i: number) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const these = picked.has(i) ? picked : new Set([i]);
    if (!picked.has(i)) setPicked(e.shiftKey ? new Set([...picked, i]) : these);
    e.currentTarget.setPointerCapture(e.pointerId);
    setVelDrag({ these: e.shiftKey && !picked.has(i) ? new Set([...picked, i]) : these, y: e.clientY, by: 0 });
  };
  const onVelMove = (e: ReactPointerEvent<HTMLElement>) => { if (velDrag) setVelDrag({ ...velDrag, by: Math.round(((velDrag.y - e.clientY) / (VEL_H - 8)) * 100) / 100 }); };
  const onVelUp = () => {
    if (!velDrag) return;
    if (velDrag.by !== 0) setNotes((n) => nudgeVelocity(n, velDrag.these, velDrag.by), 'velocity');
    setVelDrag(null);
  };
  const shownVelocity = (j: number, v: number) => (velDrag && velDrag.these.has(j) ? Math.max(0, Math.min(1, v + velDrag.by)) : v);

  const velocity = pickedNotes.length ? pickedNotes.reduce((a, n) => a + n.velocity, 0) / pickedNotes.length : null;
  // The picked notes' chance (Live 12's note Chance), their average as the slider shows it.
  const chance = pickedNotes.length ? pickedNotes.reduce((a, n) => a + (n.chance ?? 1), 0) / pickedNotes.length : null;

  // What Mobius changed: one floating bar under the tracks (the panel look), the clips themselves dashed. Why opens
  // what was asked under it.
  const proposal = changed.size > 0 && !working ? (
    <ChangeBar floating who={`Mobius ${before === null ? 'made' : 'changed'} ${names.join('; ')}`}
      why={<>{review && <WhyThis conversation={review.conversation} file={file ?? undefined} />} <span>Notes, never audio: each is yours to edit.</span></>}
      onKeep={keep} onDiscard={discard} />
  ) : null;
  // What Make put in the arrangement (studio-make.ts): dashed with Keep and Discard, as Mobius's changes are, until one
  // is chosen. Discard puts the tracks back as they were before the first of them.
  const madeBar = made && !proposal ? (
    <ChangeBar floating who={`Mobius made ${made.who}`} why={<span>Made on this computer with ACE-Step from your words; the take is kept in the song’s Samples, under Made.</span>}
      onKeep={() => setMade(null)}
      onDiscard={() => {
        const was = parseSong(made.before);
        if ('song' in was) change((s) => { s.tracks = was.song.tracks; s.bars = was.song.bars; }, 'make:discard');
        setMade(null);
      }} />
  ) : null;
  const floatBar = proposal ?? madeBar;
  const stopOrRewind = () => { if (playing || counting.current) stop(); else seek(0); };
  // Capture hears notes on the chosen track, placed by the clock that is playing.
  chosenTrack.current = track?.id ?? null;
  playingBeat.current = () => (session.current ? session.current.beat() : playing && player.current ? player.current.beat() : null);
  // With the computer keyboard on, its keys play the chosen track, ahead of the page's letter keys.
  playKeys.current = (e) => {
    const k = e.key.toLowerCase();
    if (!keyboard || !track || e.ctrlKey || e.metaKey || e.altKey) return false;
    if (k === 'z' || k === 'x') { setKeyOctave((o) => Math.max(0, Math.min(8, o + (k === 'z' ? -1 : 1)))); return true; }
    if (k === 'c' || k === 'v') { setKeyVelocity((v) => nudgeKeyVelocity(v, k === 'c' ? -1 : 1)); return true; }
    const pitch = drums ? keyboardDrum(k, DRUMS_UP.map((d) => d.pitch)) : keyboardPitch(k, keyOctave);
    if (pitch === null) return false;
    if (!e.repeat) {
      // Held on the armed (chosen) track until the key lifts, as a MIDI key; a short preview without the engine.
      if (track.id === selected && pressKey(pitch, keyVelocity / 127)) pressed.current.set(k, pitch);
      else previewOn(track, pitch, keyVelocity / 127, 0.45, track.pads?.[pitch]);
      setHeld((h) => new Map(h).set(k, pitch));
      heardKeys.current.set(k, { track: track.id, pitch });
      hear(track.id, pitch, keyVelocity / 127);
      if (recording && player.current) takeKeys.current.set(k, { pitch, start: player.current.beat(), velocity: keyVelocity / 127 });
      else if (takeNow.current?.trackId === track.id && session.current) takeKeys.current.set(k, { pitch, start: session.current.beat(), velocity: keyVelocity / 127 });
    }
    return true;
  };
  finishKey.current = (k) => {
    const held = takeKeys.current.get(k);
    if (!held) return;
    takeKeys.current.delete(k);
    const into = takeNow.current;
    if (into && session.current && song) {
      // Into the Session clip: from where it started, round its loop when overdubbing.
      const on = session.current.playing()[into.trackId];
      const c = song.tracks.find((t) => t.id === into.trackId)?.slots?.[into.slot];
      if (!on || on.slot !== into.slot || !c) return;
      const note = takeNote(held, session.current.beat(), on.start, c.bars * barBeats(song), into.overdub);
      if (note) withPlayed(note, held, into.overdub ? 0 : Math.max(0, on.start - held.start));
      if (note) setClip(into.trackId, into.slot, (x) => { x.notes = [...x.notes, note].sort((a, b) => a.start - b.start || a.pitch - b.pitch); }, into.tag);
      return;
    }
    const p = player.current;
    if (!p || !song) return;
    tickPass(p.beat());
    const note = recordedNote(held, p.beat(), cycleFor(song), song.bars * perBar);
    if (note) withPlayed(note, held, Math.max(0, -held.start));
    if (note) {
      setNotes((n) => addNote(n, note), take.current);
      passNotes.current.push(note);
      // A note that starts after where the playhead is now was begun before the loop went round.
      passOf.current.push(note.start > p.beat() + 1e-6 ? Math.max(0, passNo.current - 1) : passNo.current);
    }
  };
  // A MIDI keyboard's keys record as the computer keys do, into Arrange or the Session take, with their expression.
  midiKey.current = (pitch, velocity) => {
    const k = `midi:${pitch}`;
    if (velocity <= 0) { finishKey.current?.(k); return; }
    if (!track || track.kind === 'audio') return;
    const at = performance.now() / 1000;
    if (recording && player.current) takeKeys.current.set(k, { pitch, start: player.current.beat(), velocity, at, lines: playedLines() });
    else if (takeNow.current?.trackId === track.id && session.current) takeKeys.current.set(k, { pitch, start: session.current.beat(), velocity, at, lines: playedLines() });
  };
  midiMove.current = (m) => {
    const held = takeKeys.current.get(`midi:${m.pitch}`);
    if (!held?.lines || held.at === undefined || !song) return;
    hearMove(held.lines, ((performance.now() / 1000 - held.at) * song.tempo) / 60, m);
  };
  finishAll.current = () => { for (const k of [...takeKeys.current.keys()]) finishKey.current?.(k); };
  // A MIDI pass is kept as a take lane when recording ends (by Record or by stopping), in the same Undo step as its notes.
  endPass.current = () => {
    const notes = passNotes.current, into = passTrack.current, passes = passOf.current;
    passNotes.current = [];
    passOf.current = [];
    passTrack.current = null;
    // One take lane for each time round the loop that had notes played in it, in order.
    const byPass = [...new Set(passes)].sort((a, b) => a - b).map((k) => notes.filter((_, i) => passes[i] === k));
    const at = knobNow.current() ?? beat;
    const held = knobTake.current.busy;
    knobNow.current = () => null;
    if ((into && notes.length > 0) || held) change((s) => {
      if (held) knobTake.current.done(s.tracks, at, s.returns);
      const t = s.tracks.find((x) => x.id === into);
      if (t && t.kind !== 'audio') for (const pass of byPass) keepNotesTake(t, pass, perBar);
    }, take.current);
  };
  knobNow.current = () => (recording && knobs && view === 'arrange' && player.current && !counting.current ? player.current.beat() : null);
  // Letting go of a knob ends what it wrote: from there the line is what it was.
  letGo.current = () => { const at = knobNow.current(); if (at !== null && knobTake.current.busy) change((s) => { knobTake.current.done(s.tracks, at, s.returns); }, take.current); };
  /** Record (F9): plays from the playhead with the computer keyboard on, writing what is played into the chosen track. */
  const record = () => {
    // Every armed audio track records its input through the engine (19.1); a chosen MIDI track records what is played.
    const audio = armedAudio.length > 0;
    const keys = track?.kind !== 'audio';
    if (recording) {
      recordInput(false);
      finishAll.current?.();
      endPass.current();
      setRecording(false);
      return;
    }
    if (view !== 'arrange' || !track) return;
    // It says first when an audio track isn't armed, or the armed ones have no input to hear.
    if (inputTrouble(!audio && !keys ? track : undefined)) return;
    take.current = `record:${Date.now()}`;
    // The loop as recording starts: an audio take made while it plays is cut into its passes when it lands.
    recordCycle.current = cycleFor(song);
    passNotes.current = [];
    passOf.current = [];
    passNo.current = 0;
    passBeat.current = -1;
    passTrack.current = keys ? track.id : null;
    if (keys) setKeyboard(true);
    setRecording(true);
    page.current?.focus();
    if (playing) { if (audio) recordInput(true); return; }
    const go = () => { start(); if (audio) recordInput(true); };
    if (!counts) { go(); return; }
    // The count-in: a bar of ticks, then the song plays from the playhead and what is played is written.
    const bar = countIn(song.tempo, perBar);
    counting.current = bar;
    void bar.done.then(() => { if (counting.current !== bar) return; counting.current = null; go(); });
  };
  /** Renders the whole song, every track through its devices and volume line plus a short tail, and saves it as a WAV in the song's Exports folder. */
  /** Renders every heard track, return and Main into its own WAV, all the same length, in the song's Exports folder
   *  (Live 12 manual 5.1.3.1, Rendered Track: All Individual Tracks); a silent track gets no file. */
  const exportStems = async () => {
    if (exporting || !songs.page) return;
    const engine = (await engineReady()) ? (window.mobius?.music as (NonNullable<typeof window.mobius>['music'] & { renderStems?: RenderStems }) | undefined) : undefined;
    if (!engine?.renderStems) { setExported({ text: engine ? 'Exporting stems needs a newer Mobius desktop app.' : 'Export needs the Mobius desktop app.', kind: 'note' }); return; }
    setExporting(true);
    const name = songs.page.title.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'Song';
    setExported({ text: `Exporting the tracks of “${name}”…`, kind: 'busy', progress: 0 });
    try {
      const done = await engine.renderStems(songs.page.path, name, song, exportFormat);
      if (!done.ok) { setExported({ text: `Couldn’t export: ${done.message}`, kind: 'note' }); return; }
      const over = done.files.filter((f) => f.over).length;
      const loud = !over ? '' : exportFormat === 'wav32' ? ` ${over === 1 ? 'One peaks' : `${over} peak`} over 0 dB, so ${over === 1 ? 'it' : 'they'} will clip if made 16 or 24-bit or MP3.` : ` ${over === 1 ? 'One went' : `${over} went`} over 0 dB and clipped: turn ${over === 1 ? 'it' : 'them'} down, or export as 32-bit float.`;
      setExported({ text: `Exported ${done.files.length} ${done.files.length === 1 ? 'track' : 'tracks'} to ${done.saved}.${loud}`, kind: 'done' });
    } catch (err) {
      setExported({ text: `Couldn’t export: ${err instanceof Error ? err.message : String(err)}`, kind: 'note' });
    } finally { setExporting(false); }
  };
  /** Brings in a MIDI file (.mid) from another app: its tracks join the song as MIDI tracks; an empty song takes its tempo and time signature. */
  const importMidi = async (file: File) => {
    if (file.size > MAX_MIDI_BYTES) { setExported({ text: 'That MIDI file is too big.', kind: 'note' }); return; }
    const midi = readMidiFile(new Uint8Array(await file.arrayBuffer()));
    if (typeof midi === 'string') { setExported({ text: midi, kind: 'note' }); return; }
    if (midi.tracks.length === 0) { setExported({ text: 'That MIDI file has no notes.', kind: 'note' }); return; }
    let added = 0;
    let took = false;
    change((s) => { const got = addMidiTracks(s, midi); added = got.ids.length; took = got.tookTempo; if (got.ids[0]) setSelected(got.ids[0]); });
    const tempo = took && midi.tempo ? ` at ${Math.round(midi.tempo)} bpm` : '';
    const changes = midi.tempoChanges > 0 ? ` Its ${midi.tempoChanges === 1 ? 'tempo change was' : `${midi.tempoChanges} tempo changes were`} left out.` : '';
    setExported({ text: `Brought in ${added === 1 ? '1 track' : `${added} tracks`} from “${file.name}”${tempo}.${changes}`, kind: 'note' });
  };
  /** Saves the song's MIDI tracks as a MIDI file in its Exports folder, to open in another app. */
  const exportMidi = async () => {
    if (!songs.page) return;
    const save = window.mobius?.songs?.saveExport;
    if (!save) { setExported({ text: 'Export needs the Mobius desktop app.', kind: 'note' }); return; }
    const name = songs.page.title.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'Song';
    const bytes = songToMidi(song, name);
    let text = '';
    for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    const done = await save(songs.page.path, `${name}.mid`, btoa(text));
    setExported('saved' in done ? { text: `Exported the notes to ${done.saved}.`, kind: 'done' } : { text: `Couldn’t export: ${done.message}`, kind: 'note' });
  };
  /** Your own templates (Live 12's Save Live Set As Template), kept on this computer. */
  const keepTemplates = (next: OwnTemplate[]) => { setOwnTemplates(next); try { window.localStorage.setItem(OWN_TEMPLATES_KEY, JSON.stringify(next)); } catch { /* not kept */ } };
  const saveTemplate = () => {
    const name = songs.page?.title.trim() || 'Template';
    const next = saveOwnTemplate(ownTemplates, name, song);
    if (next === 'too big') { setExported({ text: 'This song is too big to keep as a template.', kind: 'note' }); return; }
    keepTemplates(next);
    setExported({ text: `Saved “${name.slice(0, 60)}” as a template. New songs offer it.`, kind: 'note' });
  };
  /** A new song from a template, in this song's key, beside it in its folder; this one stays as it is. */
  const startFromTemplate = (id: string) => {
    const made = parseSong('');
    if (!('song' in made)) return;
    const fresh = made.song;
    fresh.key = song.key;
    const own = id.startsWith('own:') ? ownTemplates.find((t) => `own:${t.name}` === id) : undefined;
    const filled = own ? applyOwnTemplate(fresh, own) : applyTemplate(fresh, id);
    if (!filled) return;
    const folder = songs.page?.path.split('/')[0] ?? songs.notebooks[0]?.name;
    void songs.createPage(folder ?? 'Songs', own ? own.name : TEMPLATES.find((t) => t.id === id)?.name ?? 'Untitled', writeSong(fresh));
  };
  const browserTemplates = [...TEMPLATES.map((t) => ({ id: t.id, name: t.name, line: `${t.line}`, own: false })), ...ownTemplates.map((t) => ({ id: `own:${t.name}`, name: t.name, line: 'Your template: its tracks, devices, notes and mix', own: true }))];
  const format = EXPORT_FORMATS.find((f) => f.id === exportFormat)!;
  const exportEntries: MenuEntry[] = [
    { label: `Export Main as ${format.word}`, keys: 'Ctrl+Shift+E', disabled: exporting || song.tracks.length === 0, run: () => void exportWav() },
    { label: `Export all tracks as ${format.word}s (stems)`, disabled: exporting || song.tracks.length === 0, run: () => void exportStems() },
    { label: 'Export song as MIDI file', disabled: !song.tracks.some((t) => t.kind !== 'audio' && t.clips.some((c) => c.notes.length > 0)), run: () => void exportMidi() },
    ...EXPORT_FORMATS.map((f, i) => ({ label: f.label, checked: f.id === exportFormat, separated: i === 0, run: () => { setExportFormat(f.id); try { window.localStorage.setItem(EXPORT_FORMAT, f.id); } catch { /* not kept */ } } })),
    // Sounds from files stay with the song: a template keeps its tracks, devices, notes and mix.
    { label: 'Save song as template', separated: true, disabled: song.tracks.length === 0, run: saveTemplate },
  ];
  /** Lays the loop out as a whole song, in Arrange, from its start. */
  const build = (size: SongSize) => {
    const why = cannotBuild(song);
    if (why) { setExported({ text: why, kind: 'note' }); return; }
    if (playing) stop();
    change((s) => { buildSong(s, size); });
    setView('arrange');
    setZoom(1);
    setExported({ text: `Built a song of ${songBars(size)} bars from the loop. Undo puts the loop back.`, kind: 'done' });
  };
  /** Has the engine listen to the song (`doing`, said meanwhile), then does what it found. */
  const listenTo = async (doing: string, ask: (music: NonNullable<typeof window.mobius>['music'] & object, path: string) => Promise<string>) => {
    if (finishing || !songs.page) return;
    const music = (await engineReady()) ? window.mobius?.music : undefined;
    if (!music?.balance || !music.finish) { setExported({ text: music ? 'This needs a newer Mobius desktop app.' : 'This needs the Mobius desktop app.', kind: 'note' }); return; }
    setFinishing(true);
    setExported({ text: doing, kind: 'busy' });
    try {
      setExported({ text: await ask(music, songs.page.path), kind: 'done' });
    } catch (err) {
      setExported({ text: err instanceof Error ? err.message : String(err), kind: 'note' });
    } finally { setFinishing(false); }
  };
  const balanceMix = () => listenTo('Listening to each track…', async (music, path) => {
    const got = await music.balance!(path, song, balanceParts(song));
    if (!got.ok) throw new Error(got.message);
    let moved = 0;
    change((s) => { moved = applyBalance(s, got.tracks); });
    return moved ? `Balanced the tracks: ${moved} ${moved === 1 ? 'fader' : 'faders'} moved.` : 'The tracks were balanced already.';
  });
  const finishSong = (to: (typeof FINISHES)[number]) => listenTo('Listening to the whole song…', async (music, path) => {
    const got = await music.finish!(path, readyToFinish(song), to.lufs, FINISH_PEAK, FINISH_RELEASE, (song.locators ?? []).map((l) => l.beat));
    if (!got.ok) throw new Error(got.message);
    change((s) => { applyFinish(s, got.made); });
    const short = got.made.lufs < to.lufs - 0.5 ? ' That is as loud as it goes without being flattened.' : '';
    return `Finished: ${lufsText(got.made.lufs)}, its highest peak ${got.made.true_peak.toFixed(1).replace('-', '−')} dB.${short}`;
  });
  const nothingYet = song.tracks.length === 0;
  const finishEntries: MenuEntry[] = [
    { label: 'Build a short song from the loop', detail: `${songBars('short')} bars: an intro, a rise, a drop, a break and a bigger drop`, disabled: nothingYet, run: () => build('short') },
    { label: 'Build a full song from the loop', detail: `${songBars('full')} bars, with room for each part`, disabled: nothingYet, run: () => build('full') },
    { label: 'Balance the tracks', detail: 'Sets every fader by listening to each track', separated: true, disabled: nothingYet, run: () => void balanceMix() },
    ...FINISHES.map((f, i): MenuEntry => ({ label: f.name, detail: f.line, separated: i === 0, disabled: nothingYet, run: () => void finishSong(f) })),
  ];
  const exportWav = async () => {
    if (exporting || !songs.page) return;
    const engine = (await engineReady()) ? window.mobius?.music : undefined;
    if (!engine) { setExported({ text: 'Export needs the Mobius desktop app.', kind: 'note' }); return; }
    setExporting(true);
    const name = `${songs.page.title.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'Song'}.${format.ext}`;
    setExported({ text: `Exporting “${name}”…`, kind: 'busy', progress: 0 });
    const stop = new AbortController();
    exportStop.current = stop;
    try {
      // The engine renders and saves in one step, at 32-bit float (as Live renders).
      const done = await engine.render(songs.page.path, name, song, exportFormat);
      if (stop.signal.aborted) throw new Error('stopped');
      // A 32-bit float file keeps anything over 0 dB; say so, as it clips once made into 16 or 24-bit. A 16 or 24-bit
      // file has clipped already.
      const peak = done && 'saved' in done && (done.over ?? 0) > 0 ? (done.peakDb ?? 0).toFixed(1) : null;
      const loud = peak === null ? '' : exportFormat === 'wav32' ? ` It peaks at +${peak} dB, so it will clip if made 16 or 24-bit or MP3.` : ` It peaked at +${peak} dB and clipped: turn it down, or export as 32-bit float.`;
      if (done && 'saved' in done) setExported({ text: `Exported “${done.name}” to ${done.saved.split('/')[0]}.${loud}`, kind: 'done' });
      else setExported({ text: done && 'message' in done ? `Couldn’t export: ${done.message}` : 'Couldn’t export the song.', kind: 'note' });
    } catch (err) {
      if (stop.signal.aborted) setExported({ text: `Didn’t export “${name}”`, kind: 'note' });
      else setExported({ text: `Couldn’t export: ${err instanceof Error ? err.message : String(err)}`, kind: 'note' });
    } finally { setExporting(false); exportStop.current = null; }
  };
  pageKeys.current = (e, t) => {
    const mod = e.ctrlKey || e.metaKey;
    const k = e.key.toLowerCase();
    if (!mod && !e.altKey && e.shiftKey && e.key === 'F9') { capture(); return true; }
    if (mod && e.shiftKey && !e.altKey && k === 'e') { void exportWav(); return true; }
    if (!mod && !e.altKey && e.key === 'F9') { if (view === 'session') recordJam(); else record(); return true; }
    if (!mod && !e.altKey && k === 'a' && view === 'arrange') { setShowAuto((a) => !a); return true; }
    // Take lanes (Live's keys): Ctrl+Alt+U shows or hides the chosen track's, Shift+Alt+T adds one.
    if (mod && e.altKey && !e.shiftKey && k === 'u' && view === 'arrange' && track?.takes?.length) { setTrack(track.id, (v) => { if (v.takesShown) delete v.takesShown; else v.takesShown = true; }); return true; }
    if (!mod && e.altKey && e.shiftKey && k === 't' && view === 'arrange' && track && !track.frozen) { setTrack(track.id, (v) => { addTake(v); v.takesShown = true; }); return true; }
    if (!mod && !e.altKey && k === 'l') { setLoop((l) => !l); return true; }
    if (!mod && !e.altKey && k === 'b' && showAuto && view === 'arrange' && !(editing && detail === 'notes' && t.closest('.studio-roll'))) { setDraw((d) => !d); return true; }
    if (e.key === 'Escape' && lanePick) { setLanePick(null); return true; }
    if (lanePick && laneKey.current?.(e, k, mod)) return true;
    if (!mod && !e.altKey && k === 'b' && editing && detail === 'notes' && drumView !== 'steps') { setDraw((d) => !d); return true; }
    if (!mod && !e.altKey && k === 'n' && editing && detail === 'notes' && others.length > 0) { setFocusOthers((f) => !f); return true; }
    if (!mod && !e.altKey && k === 'k') { setClick((c) => !c); return true; }
    // Alt+1 and Alt+2 switch between Session and Arrange from anywhere; Tab does too while the focus is on the page or
    // the timeline itself, not on a clip or a control (where Tab moves on as usual).
    // Clip View and Device View (Live 12, 23.1: Ctrl+Alt+3 and Ctrl+Alt+4), for the selected track.
    if (mod && e.altKey && !e.shiftKey && (e.code === 'Digit3' || e.code === 'Digit4') && track) { setEditing(true); setDetail(e.code === 'Digit3' ? 'notes' : 'device'); return true; }
    if (e.altKey && !mod && !e.shiftKey && (e.key === '1' || e.key === '2')) { setView(e.key === '1' ? 'session' : 'arrange'); return true; }
    if (e.key === 'Tab' && !e.shiftKey && !mod && !e.altKey && (t === page.current || t.classList.contains('studio-arrange'))) { setView((v) => (v === 'session' ? 'arrange' : 'session')); return true; }
    // Shift+Tab switches the bottom area between the chosen track's notes and its devices, opening it if it's shut.
    if (e.key === 'Tab' && e.shiftKey && !mod && !e.altKey && track) { if (!editing) { setEditing(true); setDetail('device'); } else setDetail((d) => (d === 'notes' ? 'device' : 'notes')); return true; }
    // Time commands on the bars looped (Live 12, 6.6), in Arrange.
    if (view === 'arrange' && range && mod && !e.altKey) {
      if (!e.shiftKey && k === 'i') { timeCommand('insert'); return true; }
      if (e.shiftKey && k === 'd') { timeCommand('duplicate'); return true; }
      if (e.shiftKey && (e.key === 'Delete' || e.key === 'Backspace')) { timeCommand('delete'); return true; }
      if (e.shiftKey && k === 'x') { timeCommand('cut'); return true; }
      if (e.shiftKey && k === 'c') { timeCommand('copy'); return true; }
    }
    if (view === 'arrange' && timePiece && mod && e.shiftKey && !e.altKey && k === 'v') { timeCommand('paste'); return true; }
    if (track && clip && clipAt !== null && t.closest('.studio-session')) {
      if (mod && k === 'd') { duplicateClip(track.id, clipAt); return true; }
      if (!mod && (e.key === 'Delete' || e.key === 'Backspace')) { deleteClip(track.id, clipAt); return true; }
    }
    if (t.closest('.studio-tracks')) {
      if (mod && !e.shiftKey && !e.altKey && k === 'g') { groupChosen(); return true; }
      // A group chosen on its own: its keys, as a track's.
      const g = chosenRows.size === 1 ? song.groups?.find((x) => chosenRows.has(x.id)) : undefined;
      if (g && t.closest('.studio-group-track')) {
        if (mod && e.shiftKey && k === 'g') { ungroupChosen(g.id); return true; }
        if (!mod && (e.key === 'Delete' || e.key === 'Backspace')) { deleteGroupNamed(g.id); return true; }
        if (!mod && k === 'm') { setGroup(g.id, (v) => { if (v.muted) delete v.muted; else v.muted = true; }); return true; }
        if (!mod && k === 's') { setGroup(g.id, (v) => { if (v.solo) delete v.solo; else v.solo = true; }); return true; }
        return false;
      }
      if (mod && e.shiftKey && k === 'g' && track?.group) { ungroupChosen(track.group); return true; }
    }
    if (!track || !t.closest('.studio-tracks')) return false;
    if (mod && k === 'd') { duplicateTrack(track.id); return true; }
    if (!mod && (e.key === 'Delete' || e.key === 'Backspace')) { deleteTrack(track.id); return true; }
    if (!mod && k === 'm') { setTrack(track.id, (v) => { v.muted = !v.muted; }); return true; }
    if (!mod && k === 's') { setTrack(track.id, (v) => { v.solo = !v.solo; }); return true; }
    if (!mod && e.key === 'Enter' && t.tagName !== 'BUTTON') { openNotes(track.id); return true; }
    return false;
  };
  // A track's automation lines: the ones chosen, or the first of its settings that has one, or Volume.
  const lanesOf = (t: Track): AutoChoice[] => {
    const choices = autoChoices(t, song.returns);
    const shown = (autoLane[t.id] ?? []).flatMap((n) => choices.find((c) => c.name === n) ?? []);
    return shown.length ? shown : [choices.find((c) => t.auto?.[c.name]?.length) ?? choices[0]!];
  };
  const showLanes = (id: string, names: string[]) => setAutoLane((m) => ({ ...m, [id]: names }));
  const moreLines = (t: Track, shown: readonly AutoChoice[]): ContextMenuItem[] => {
    const now = shown.map((l) => l.name);
    const left = autoChoices(t, song.returns).filter((c) => !now.includes(c.name));
    const drawn = left.filter((c) => t.auto?.[c.name]?.length);
    return [
      ...(drawn.length > 1 ? [{ label: `Every line that moves (${drawn.length} more)`, run: () => showLanes(t.id, [...now, ...drawn.map((c) => c.name)]) }] : []),
      ...left.map((c, i) => ({ label: `${c.label}${t.auto?.[c.name]?.length ? ' •' : ''}`, separated: i === 0 && drawn.length > 1, run: () => showLanes(t.id, [...now, c.name]) })),
    ];
  };
  const setLane = (id: string, lane: AutoChoice, next: readonly AutomationPoint[], tag = '') => setTrack(id, (x) => setAuto(x, lane.name, fromLane(next, x.auto?.[lane.name] ?? [], lane)), tag);
  // Steps of a beat, or of a quarter of one zoomed in far enough to place them.
  const laneGrid = bw >= 48 ? 0.25 : 1;
  /** What a lane's menu and keys work on: the stretch picked in it, else the bars looped, else the bar pressed on. */
  const laneStretch = (id: string, beat: number) => {
    if (lanePick?.lane === id) return lanePick;
    if (range && cycle) return cycle;
    const from = Math.floor(beat / perBar) * perBar;
    return { from, to: Math.min(total, from + perBar) };
  };
  const laneDo = (t: Track, lane: AutoChoice, from: number, to: number) => {
    const line = toLane(t.auto?.[lane.name] ?? [], lane), empty = laneEmpty(lane);
    const put = (a: number, b: number, inner: AutomationPoint[]) => setLane(t.id, lane, replaceStretch(line, a, b, inner, empty));
    const paste = (piece: { points: AutomationPoint[]; beats: number }, at: number) => { const b = Math.min(total, at + piece.beats); if (b > at) put(at, b, takeStretch(piece.points, 0, b - at).map((p) => ({ ...p, beat: p.beat + at }))); };
    const cut = { points: takeStretch(line, from, to, empty), beats: to - from };
    return {
      line,
      shape: (s: LineShape) => put(from, to, shapePoints(s, from, to, laneValueAt(line, from, empty), laneValueAt(line, to, empty))),
      copy: () => setLaneCopy(cut),
      paste: () => { if (laneCopy) paste(laneCopy, from); },
      duplicate: () => { paste(cut, to); if (to < total) setLanePick({ lane: `${t.id} ${lane.name}`, from: to, to: Math.min(total, to + to - from) }); },
      simplify: () => { const part = takeStretch(line, from, to, empty); put(from, to, simplify(part, 0.02).map((p) => ({ ...p, beat: p.beat + from }))); },
      // Taken out, the line runs straight across from where it was before to where it is after.
      clear: () => { const kept = line.filter((p) => p.beat < from - 1e-6 || p.beat > to + 1e-6); setLane(t.id, lane, kept); },
    };
  };
  const laneMenu = (t: Track, lane: AutoChoice, at: { x: number; y: number; beat: number }) => {
    const { from, to } = laneStretch(`${t.id} ${lane.name}`, at.beat);
    const act = laneDo(t, lane, from, to);
    setSelected(t.id);
    setLanePick({ lane: `${t.id} ${lane.name}`, from, to });
    setMenu({ x: at.x, y: at.y, label: `${lane.label} line`, items: [
      ...LINE_SHAPES.map((s) => ({ label: LINE_SHAPE_NAMES[s], separated: s === 'sine', run: () => act.shape(s) })),
      { label: 'Copy', keys: 'Ctrl+C', separated: true, run: act.copy },
      { label: 'Paste', keys: 'Ctrl+V', disabled: !laneCopy, run: act.paste },
      { label: 'Duplicate', keys: 'Ctrl+D', disabled: to >= total, run: act.duplicate },
      { label: 'Simplify', disabled: act.line.length < 3, run: act.simplify },
      { label: draw ? 'Turn draw mode off' : 'Turn draw mode on', keys: 'B', separated: true, run: () => setDraw((d) => !d) },
      { label: 'Take out these points', keys: 'Delete', separated: true, disabled: !act.line.some((p) => p.beat >= from && p.beat <= to), run: act.clear },
      { label: 'Take out the whole line', disabled: act.line.length === 0, run: () => setLane(t.id, lane, []) },
    ] });
  };
  laneKey.current = (e, k, mod) => {
    if (!lanePick || e.altKey || e.shiftKey) return false;
    const [id, ...rest] = lanePick.lane.split(' ');
    const t = song.tracks.find((x) => x.id === id);
    const lane = t && autoChoices(t, song.returns).find((c) => c.name === rest.join(' '));
    if (!t || !lane) return false;
    const act = laneDo(t, lane, lanePick.from, lanePick.to);
    if (mod && k === 'c') act.copy(); else if (mod && k === 'x') { act.copy(); act.clear(); } else if (mod && k === 'v') act.paste(); else if (mod && k === 'd') act.duplicate();
    else if (!mod && (e.key === 'Delete' || e.key === 'Backspace')) act.clear(); else return false;
    return true;
  };
  const ticks = Math.max(1, [1, 2, 4, 8, 16].find((n) => n * perBar * bw >= 56) ?? 16);

  // The chosen track's clip notes or devices (Shift+Tab switches), as the bottom panel, as Ableton keeps them under
  // the arrangement. It is there while a track is open in it; hiding it closes it, so the next track opens it again.
  /**
   * The Library's Enter or double-click: a sound or kit replaces the chosen track's (hot-swap) when the kinds match
   * (melodic onto melodic, a kit onto drums), else it comes in as a new track; an effect is added to the chosen track.
   * One Undo step either way.
   */
  /** A sample from the song's folder as an audio clip on an audio track, from `at` (beats) for its own length, replacing what it covers. */
  const placeSample = async (trackId: string, file: string, at: number) => {
    const peaks = songs.page ? await loadPeaks(songs.page.path, file) : null;
    const seconds = peaks ? (peaks.peaks.length * peaks.per) / peaks.rate : 2;
    change((s) => {
      const t = s.tracks.find((x) => x.id === trackId);
      if (!t) return;
      const taken = new Set(t.clips.map((c) => c.id));
      let n = t.clips.length + 1;
      const nextId = () => { while (taken.has(`c${n}`)) n++; taken.add(`c${n}`); return `c${n}`; };
      const clip = takeClip({ track: trackId, file, start: at, offset: 0, seconds, lost: false }, s.tempo, nextId());
      t.clips = [...recordOver(t.clips, clip.start, clip.start + clip.length, s.tempo, nextId), clip].sort((a, b) => a.start - b.start);
      const end = Math.ceil((clip.start + clip.length) / barBeats(song) - 1e-9);
      if (end > s.bars) s.bars = end;
    }, `sample:${file}`);
  };
  /** Make in the arrangement: a part for the time selection, and the open audio clip made again or carried on. */
  const tryMade = (who: string, fn: (s: Song) => string | null) => {
    const before = made?.before ?? songs.text;
    let id: string | null = null;
    change((s) => { id = fn(s); }, `make:${Date.now()}`);
    if (id) setMade((m) => ({ before, who: m ? `${m.who}; ${who}` : who, tracks: [...(m?.tracks ?? []), id!] }));
  };
  const makeClip = track ? makeClipOf(track.id, arrClip ?? undefined, song.tempo) : null;
  const makeArrange: MakeArrange = {
    range: range && view === 'arrange' ? range : null,
    clip: typeof makeClip === 'object' ? makeClip : null,
    clipProblem: typeof makeClip === 'string' ? makeClip : undefined,
    perBar,
    at: beat,
    onPart: (file, start, bars) => tryMade(`a part, bars ${start / perBar + 1} to ${start / perBar + bars}`, (s) => {
      const id = freshTrackId(s);
      putPart(s, file, start, bars, sampleName(file), id, nextColour(s.tracks));
      setSelected(id);
      return id;
    }),
    onRework: (c, file, seconds) => tryMade(`${c.name} ${/ extended/.test(file) ? 'longer' : 'again'}`, (s) => (putRework(s, c, file, seconds) ? c.track : null)),
  };
  /** A sample from the Library's Samples place on the chosen track: a sampler plays it, an audio track gets it as a clip at
   *  the playhead; any other track (or none) gets a new Sampler track for it. */
  const applySample = (file: string) => {
    if (track?.kind === 'sampler') { setTrack(track.id, (t) => { t.sampler = withFile(t.sampler, file); }); return; }
    if (track?.kind === 'audio') { void placeSample(track.id, file, Math.floor(beat)); return; }
    change((s) => {
      const id = freshTrackId(s);
      s.tracks.push({ id, name: sampleName(file).slice(0, 60), kind: 'sampler', sampler: { file }, instrument: 'piano', volume: 0.8, pan: 0, muted: false, solo: false, color: nextColour(s.tracks), clips: [] });
      setSelected(id);
    });
  };
  const applyLibraryItem = (it: LibraryItem) => {
    if (it.midiEffect || it.clip || it.device) { change((s) => { const id = dropLibraryItem(s, it, track?.id ?? null); if (id) setSelected(id); }); return; }
    if (it.effect) {
      if (!track) return;
      change((s) => { const t = s.tracks.find((x) => x.id === track.id); if (t) t.fx = [...(t.fx ?? []), newEffect(it.effect!, freshEffectId(t))]; });
      return;
    }
    const instrument = it.instrument!;
    const swap = track && (track.instrument === 'drums') === (instrument === 'drums') ? track.id : null;
    change((s) => {
      let t = swap ? s.tracks.find((x) => x.id === swap) : undefined;
      if (!t) {
        t = { id: freshTrackId(s), name: it.name, instrument, volume: 0.8, pan: 0, muted: false, solo: false, color: nextColour(s.tracks), clips: [] };
        s.tracks.push(t);
      }
      putInstrument(t, it);
      setSelected(t.id);
    });
  };
  /** A plug-in from the Browser on track `trackId` (an instrument in place of its own, an effect at the end of its
   *  chain), or on a new track (an instrument with no track, or a drum track, chosen); why not, or null. */
  const applyPlugin = async (found: FoundPlugin, trackId: string | null): Promise<string | null> => {
    const on = trackId ? song.tracks.find((t) => t.id === trackId) : undefined;
    if (!isInstrument(found)) {
      if (!on) return 'Add a track first, then put the effect on it.';
      const made = await newPluginEffect(freshPluginId(song), found);
      if (typeof made === 'string') return made;
      setTrack(on.id, (t) => { t.fx = [...(t.fx ?? []), made]; }, 'plugin:add');
      setSelected(on.id);
      return null;
    }
    const swap = on && on.instrument !== 'drums' ? on.id : null;
    const id = swap ?? freshTrackId(song);
    const made = await newPluginInstrument(id, found);
    if (typeof made === 'string') return made;
    change((s) => {
      let t = s.tracks.find((x) => x.id === id);
      if (!t) {
        t = { id, name: found.name.slice(0, 60), instrument: 'piano', volume: 0.8, pan: 0, muted: false, solo: false, color: nextColour(s.tracks), clips: [] };
        s.tracks.push(t);
      }
      putPluginInstrument(t, made);
    });
    setSelected(id);
    return null;
  };
  /** Where a Browser item or a dragged device can land (Live 12, 23.2 and 18.2): on track `trackId`, or (null) after the
   *  tracks, for a new one. A device moves there, or with Ctrl is copied. */
  const deviceDrop = (trackId: string | null) => ({
    onDragOver: (e: ReactDragEvent<HTMLElement>) => {
      const types = Array.from(e.dataTransfer.types);
      const device = types.includes(DEVICE_DRAG);
      if (!device && !types.includes(LIBRARY_DRAG) && !types.includes(PLUGIN_DRAG)) return;
      e.preventDefault();
      e.stopPropagation();
      e.dataTransfer.dropEffect = device && !(e.ctrlKey || e.metaKey) ? 'move' : 'copy';
    },
    onDrop: (e: ReactDragEvent<HTMLElement>) => {
      const plugin = draggedPlugin(e.dataTransfer.getData(PLUGIN_DRAG));
      if (plugin) { e.preventDefault(); e.stopPropagation(); void applyPlugin(plugin, trackId); return; }
      const it = libraryItem(e.dataTransfer.getData(LIBRARY_DRAG));
      const from = readDeviceDrag(e.dataTransfer.getData(DEVICE_DRAG));
      if (!it && !from) return;
      e.preventDefault();
      e.stopPropagation();
      const copy = e.ctrlKey || e.metaKey;
      change((s) => { const id = it ? dropLibraryItem(s, it, trackId) : moveDevice(s, from!, trackId, copy); if (id) setSelected(id); });
    },
  });
  const mixerPanel: PanelSpec = { id: 'mixer', name: 'Mixer', dock: 'bottom', keys: 'mod+alt+m', size: 300, reveal: mixerReveal, render: () => (
    <StudioMixer song={song} selected={track?.id ?? null} onSelect={setSelected} setTrack={setTrack} setSong={change} source={mixSource} playing={playing} />
  ) };
  const groovePanel: PanelSpec = { id: 'grooves', name: 'Groove Pool', dock: 'left', keys: 'mod+alt+6', reveal: grooveReveal, render: () => (
    <StudioGrooves song={song} setSong={change} />
  ) };
  const midiMapPanel: PanelSpec = { id: 'midimap', name: 'MIDI map', dock: 'left', keys: 'mod+alt+7', render: () => (
    <StudioMidiMap song={song} setSong={change} track={track} learning={midiLearning} onLearn={setMidiLearning} last={lastControl} />
  ) };
  // The Browser (Live 12's): the Library, Collections and Places in one panel; the songs list is its Songs place.
  const songsList = listPanels[0];
  const libraryPanel: PanelSpec = { id: 'library', name: 'Browser', dock: 'left', shown: true, size: 420, keys: 'mod+alt+b', render: () => (
    <StudioLibrary songKey={song.key} songTime={{ tempo: song.tempo, signature: meterOf(song) }} target={track ? { name: track.name, drums: track.instrument === 'drums' } : null} onUse={applyLibraryItem} songs={songsList?.render()} songPath={songs.page?.path ?? ''} onUseSample={applySample} arrange={makeArrange}
      plugins={{ all: pluginList.all, message: pluginList.message, rescan: pluginList.rescan }} onUsePlugin={(found) => applyPlugin(found, track?.id ?? null)}
      templates={{ items: browserTemplates, onUse: startFromTemplate }} />
  ) };
  const detailPanel: PanelSpec | null = editing && track ? { id: 'detail', name: detail === 'notes' ? 'Clip' : 'Devices', dock: 'bottom', group: 'bottom', shown: true, size: 340, reveal: detailReveal, onHide: () => setEditing(false), render: () => (
    <div ref={setEditorEl} className="studio-editor" data-instrument={track.instrument} style={{ '--tc': `var(--c-${track.color})` } as CSSProperties} {...deviceDrop(track.id)}>
      <div className="studio-roll-bar" role="toolbar" aria-label={detail === 'notes' ? 'Notes' : 'Devices'}>
        <span className="studio-roll-title"><span className="studio-dev-dot" aria-hidden="true" />{track.name}</span>
        {clip && clipAt !== null && detail === 'notes' && <>
          <input className="studio-clip-title" aria-label="Clip name" value={clip.name} maxLength={60} onChange={(e) => setClip(track.id, clipAt, (c) => { c.name = e.target.value; }, `clip-name:${track.id}:${clipAt}`)} />
          <Select inline label="Clip length" value={String(clip.bars)} choices={LENGTH_CHOICES} onChange={(b) => setClip(track.id, clipAt, (c) => { c.bars = Number(b); c.notes = c.notes.filter((n) => n.start < c.bars * perBar); })} />
          {/* Follow Actions (Live 12, 16.7): what plays next on the track once this clip has played a while. */}
          <IconButton label="Follow actions" pressed={!!clip.follow} title={clip.follow ? 'Follow actions on: what plays after this clip' : 'Follow actions: play another clip, or stop, once this one has played'} icon={<Icon d={ICONS.follow} />}
            onClick={() => setClip(track.id, clipAt, (c) => { if (c.follow) delete c.follow; else c.follow = { ...FOLLOW_DEFAULT }; }, `clip-follow:${track.id}:${clipAt}`)} />
          {clip.follow && (() => {
            const f = clip.follow;
            const setFollow = (fn: (x: Follow) => void) => setClip(track.id, clipAt, (c) => { if (c.follow) fn(c.follow); }, `clip-follow:${track.id}:${clipAt}`);
            const after = f.time !== undefined ? `b${f.time}` : `x${f.times ?? 1}`;
            const afterChoices = [{ value: 'x1', label: 'End of clip' }, { value: 'x2', label: '2× clip' }, { value: 'x4', label: '4× clip' }, { value: 'b1', label: '1 beat' }, { value: 'b2', label: '2 beats' }, { value: `b${perBar}`, label: '1 bar' }, { value: `b${perBar * 2}`, label: '2 bars' }, { value: `b${perBar * 4}`, label: '4 bars' }]
              .filter((c, i, all) => all.findIndex((d) => d.value === c.value) === i);
            const scenes = sceneCount(song);
            return (
              <span className="studio-follow" role="group" aria-label="Follow actions">
                <Select inline label="After" value={afterChoices.some((c) => c.value === after) ? after : 'x1'} choices={afterChoices}
                  onChange={(v) => setFollow((x) => { const n = Number(v.slice(1)); delete x.time; delete x.times; if (v[0] === 'b') x.time = n; else if (n > 1) x.times = n; })} />
                <Select inline label="A" value={f.a} choices={FOLLOW_CHOICES} onChange={(v) => setFollow((x) => { x.a = v as Follow['a']; })} />
                <span className="ui-field-label" aria-hidden="true">Chance</span>
                <NumberField label="Chance A" hideLabel value={Math.round(f.chance * 100)} min={0} max={100} step={5} decimals={0} width={3} unit="%" onChange={(v) => setFollow((x) => { x.chance = Math.round(v) / 100; })} />
                <Select inline label="B" value={f.b} choices={FOLLOW_CHOICES} onChange={(v) => setFollow((x) => { x.b = v as Follow['b']; })} />
                {(f.a === 'jump' || f.b === 'jump') && <Select inline label="Jump to" value={String(f.jump ?? 0)} choices={Array.from({ length: scenes }, (_, k) => ({ value: String(k), label: `Slot ${k + 1}` }))} onChange={(v) => setFollow((x) => { x.jump = Number(v); })} />}
              </span>
            );
          })()}
        </>}
        {arrClip && detail === 'notes' && (
          // Live's Clip View loop settings for the Arrange clip opened: its start marker and loop, in beats of its own time.
          <span className="studio-clip-loop" role="group" aria-label={`Loop of ${arrClip.name ?? track.name}`}>
            <IconButton label="Loop clip" pressed={!!arrClip.loop} title={arrClip.loop ? 'Loop on: stretch the clip to repeat it (Ctrl+Up doubles the loop, Ctrl+Down halves it)' : 'Loop'} icon={<Icon d={ICONS.loop} />}
              onClick={() => editClips(track.id, (cs) => toggleClipLoop(cs, arrClip.id), '')} />
            <NumberField label="Start" value={arrClip.offset ?? 0} min={0} max={4096} step={0.25} bigStep={perBar} decimals={2} width={4}
              onChange={(v) => editClips(track.id, (cs) => setClipLoop(cs, arrClip.id, { offset: v }), `clip-offset:${arrClip.id}`)} />
            {arrClip.loop && <>
              <span className="ui-field-label" aria-hidden="true">Loop</span>
              <NumberField label="Loop start" hideLabel value={arrClip.loop.start} min={0} max={4096} step={0.25} bigStep={perBar} decimals={2} width={4}
                onChange={(v) => editClips(track.id, (cs) => setClipLoop(cs, arrClip.id, { loopStart: v }), `clip-loop:${arrClip.id}`)} />
              <span className="ui-field-label" aria-hidden="true">for</span>
              <NumberField label="Loop length" hideLabel value={arrClip.loop.end - arrClip.loop.start} min={0.25} max={4096} step={0.25} bigStep={perBar} decimals={2} width={4}
                onChange={(v) => editClips(track.id, (cs) => setClipLoop(cs, arrClip.id, { loopLength: v }), `clip-loop:${arrClip.id}`)} />
            </>}
          </span>
        )}
        {detail === 'notes' && (() => {
          // The Clip Groove chooser and Commit (Live 12, 14 and 14.1.2), for a MIDI clip: grooves move notes as they play.
          const target = clip && clipAt !== null && !clip.audio ? clip : arrClip && !arrClip.audio ? arrClip : null;
          if (!target) return null;
          const own = clip ? span : arrClip!.loop ? arrClip!.loop.end : ownLength(arrClip!);
          const edit = (fn: (c: Clip | ArrangeClip, s: Song) => void, tag = '') => {
            if (clip && clipAt !== null) change((s) => { const c = s.tracks.find((t) => t.id === track.id)?.slots?.[clipAt]; if (c) fn(c, s); }, tag);
            else if (arrClip) change((s) => { const c = s.tracks.find((t) => t.id === track.id)?.clips.find((k) => k.id === arrClip.id); if (c) fn(c, s); }, tag);
          };
          const pool = song.grooves ?? [];
          return (
            <span className="studio-clip-groove" role="group" aria-label="Clip groove">
              <Select inline label="Groove" value={target.groove ?? ''} choices={[{ value: '', label: 'None' }, ...pool.map((g) => ({ value: g.id, label: g.name }))]}
                onChange={(v) => { if (v) edit((c) => { c.groove = v; }); else edit((c) => { delete c.groove; }); }} />
              {pool.length === 0 && <Button kind="quiet" title="Open the Groove Pool to add a groove" icon={<Icon d={ICONS.pool} />} onClick={() => setGrooveReveal((n) => n + 1)}><span className="studio-word">Groove Pool</span></Button>}
              {target.groove && <Button kind="quiet" title="Write the groove into the notes, then play them as they are" onClick={() => edit((c, s) => { commitGroove(s, c, own); })}>Commit</Button>}
            </span>
          );
        })()}
        <Segmented label="Show" value={detail} choices={DETAIL_VIEWS} onChange={setDetail} />
        {detail === 'notes' && (view === 'arrange' || clip) && !arrClip?.audio && <>
        <Segmented label="View" value={drumView} choices={STEP_VIEWS} onChange={setDrumView} />
        {drumView === 'steps' ? (
          <Select inline hideLabel label="Bar" value={String(Math.min(stepBar, spanBars - 1))} choices={Array.from({ length: spanBars }, (_, b) => ({ value: String(b), label: `Bar ${b + 1}` }))} onChange={(b) => setStepBar(Number(b))} />
        ) : <Select inline label="Grid" value={String(grid)} choices={GRID_CHOICES} onChange={(g) => setGrid(Number(g))} />}
        {drumView === 'steps' && !drums && <span className="studio-step-key">{song.key}</span>}
        {drumView === 'steps' && !drums && <Select inline hideLabel label="Range" value={String(octave)} choices={OCTAVE_CHOICES} onChange={(o) => setStepOct((all) => ({ ...all, [track.id]: Number(o) }))} />}
        {!drums && <Select inline label="Note length" value={String(drawLength)} choices={GRID_CHOICES} onChange={(g) => setDrawLength(Number(g))} />}
        {!(drumView === 'steps') && <IconButton label="Draw" keys="B" pressed={draw} title={draw ? 'Draw mode: drag to write notes a grid step long, or drag over notes to take them out' : 'Draw mode'} icon={<Icon d={ICONS.draw} />} onClick={() => setDraw((d) => !d)} />}
        {!drums && <Menu label="Fold" trigger={<Button kind="quiet" title="Which keys the notes editor shows" aria-pressed={fold !== 'off'} icon={<Icon d={ICONS.fold} />}><span className="studio-word">{fold === 'off' ? 'Fold' : fold === 'scale' ? 'Folded to scale' : 'Folded to notes'}</span></Button>}
          entries={ROLL_FOLDS.map((f) => ({ label: f.label, detail: f.detail, checked: fold === f.value, run: () => setFold(f.value) }))} />}
        {!(drumView === 'steps') && <Menu label="Transform" trigger={<Button kind="quiet" title={picked.size ? 'Change the picked notes' : 'Change all the notes'} icon={<Icon d={ICONS.transform} />}><span className="studio-word">Transform</span></Button>} entries={transformEntries(drums, (fn) => setNotes((n) => fn(n, picked)), grid, span, song.key, clip ? [] : track.clips.map((c) => c.start), () => { setGenerating(false); setTransforming(true); })} />}
        {!(drumView === 'steps') && song.tracks.some((t) => t.id !== track.id && t.kind !== 'audio') && (
          <Menu label="Show tracks" trigger={<Button kind="quiet" pressed={others.length > 0} title="Show other tracks’ notes here too, to edit them side by side (up to eight)" icon={<Icon d={ICONS.together} />}><span className="studio-word">Tracks</span></Button>}
            entries={song.tracks.filter((t) => t.id !== track.id && t.kind !== 'audio').map((t) => ({ label: t.name, checked: others.some((o) => o.track.id === t.id), run: () => setShownWith((s) => toggleShown(s.filter((x) => x !== track.id), t.id, track.id)) }))} />
        )}
        {!drums && <Button kind="quiet" pressed={showExpr} title="Each note’s own pitch bend, slide and pressure (MPE), drawn under the roll for the picked note" icon={<Icon d={ICONS.expression} />} onClick={() => setShowExpr((x) => !x)}><span className="studio-word">Expression</span></Button>}
        {!(drumView === 'steps') && <Button kind="quiet" pressed={generating} title="Write notes with a generator: Rhythm, Seed, Shape, Stacks or Euclidean" icon={<Icon d={ICONS.generate} />} onClick={() => { setTransforming(false); setGenerating((g) => !g); }}><span className="studio-word">Generate</span></Button>}
        <span className="studio-gap" />
        {velocity !== null && !(drumView === 'steps') ? (
          <span className="studio-picked-group">
            <span className="studio-picked">{pickedNotes.length === 1 ? <>{drums ? drumName(pickedNotes[0]!.pitch) : noteName(pickedNotes[0]!.pitch)} at <span className="studio-mono">{position(pickedNotes[0]!.start, song.tempo).bars}</span></> : <><span className="studio-mono">{pickedNotes.length}</span> notes</>}</span>
            <span className="ui-field-label" aria-hidden="true">Velocity</span>
            <Slider className="studio-velocity" label="Velocity" hideLabel hideValue value={Math.round(velocity * 100) / 100} min={0} max={1} step={0.01} format={(v) => String(Math.round(v * 127))} onChange={(v) => setNotes((n) => setVelocity(n, picked, v), 'velocity')} />
            <span className="studio-mono studio-vel-value" aria-hidden="true">{Math.round(velocity * 127)}</span>
            <span className="ui-field-label" aria-hidden="true">Chance</span>
            <Slider className="studio-velocity" label="Chance" hideLabel hideValue value={Math.round((chance ?? 1) * 100) / 100} min={0} max={1} step={0.01} format={(v) => `${Math.round(v * 100)}%`} onChange={(v) => setNotes((n) => setChance(n, picked, v), 'chance')} />
            <span className="studio-mono studio-vel-value" aria-hidden="true">{Math.round((chance ?? 1) * 100)}%</span>
            {/* Sing: the word this note is sung to (studio-sing.ts). */}
            {!drums && pickedNotes.length === 1 && (
              <input key={`${track.id}:${[...picked][0]}`} className="studio-note-word-field" aria-label="Word" title="The word this note is sung to (Sing). A dash holds the word before."
                placeholder="Word" spellCheck maxLength={40} defaultValue={pickedNotes[0]!.word ?? ''}
                autoFocus={wordRun}
                onKeyDown={(e) => {
                  e.stopPropagation();
                  if (e.key === 'Enter' || e.key === 'Escape') { setWordRun(false); e.currentTarget.blur(); }
                  // Tab: on to the next (or, with Shift, the last) note in time, to type a line of words note by note.
                  if (e.key === 'Tab') {
                    const at = [...picked][0]!, to = at + (e.shiftKey ? -1 : 1);
                    if (to < 0 || to >= notes.length) return;
                    e.preventDefault();
                    const w = e.currentTarget.value;
                    if ((pickedNotes[0]?.word ?? '') !== noteWord(w)) setNotes((n) => setWord(n, picked, w), 'word');
                    setWordRun(true);
                    setPicked(new Set([to]));
                  }
                }}
                onBlur={(e) => { setWordRun(false); const w = e.currentTarget.value; if (e.currentTarget.isConnected && (pickedNotes[0]?.word ?? '') !== noteWord(w)) setNotes((n) => setWord(n, picked, w), 'word'); }} />
            )}
            <span className="studio-picked-sep" aria-hidden="true" />
            <Button kind="quiet" danger aria-label="Delete notes" title="Delete" keys="Delete" onClick={() => { setNotes((n) => removeNotes(n, picked)); setPicked(new Set()); }}>Delete</Button>
          </span>
        ) : null}
        </>}
      </div>
  {transforming && detail === 'notes' && drumView !== 'steps' && (view === 'arrange' || clip) && !arrClip?.audio && (
    <StudioTransform key={`${track.id}:${clipAt ?? ''}:${arrClip?.id ?? ''}`} notes={notes} picked={picked} place={{ grid, total: span, key: song.key, drums, edges: clip ? [] : track.clips.map((c) => c.start) }}
      onSet={(out) => setNotes(() => out, 'transform')} onClose={() => setTransforming(false)} />
  )}
  {generating && detail === 'notes' && drumView !== 'steps' && (view === 'arrange' || clip) && !arrClip?.audio && (
    <StudioGenerate key={`${track.id}:${clipAt ?? ''}:${arrClip?.id ?? ''}`} notes={notes} from={arrClip ? arrClip.start : 0}
      span={arrClip ? firstPass(arrClip).to - firstPass(arrClip).from : span} songKey={song.key} drums={drums}
      onSet={(n) => setNotes(() => n, 'generate')} onClose={() => setGenerating(false)} />
  )}
  {detail === 'device' && benchInstrument ? (
    <StudioWorkbench device={benchInstrument} builtIn={false} on={track.instrumentOn !== false} color={track.color} levelOf={() => null} onClose={() => setBench(null)} onSave={saveDevice}
      onChange={(next) => setTrack(track.id, (t) => { if (t.instrument === 'device') t.device = next; }, 'bench:instrument')} />
  ) : detail === 'device' && benchMidi ? (
    <StudioWorkbench device={benchMidi.effect.device} builtIn={false} on={benchMidi.effect.on !== false} color={track.color} levelOf={() => null} onClose={() => setBench(null)} onSave={saveDevice}
      targets={benchMidi.where === 'mod' ? autoChoices(track, song.returns ?? []) : undefined}
      onChange={(next) => setTrack(track.id, (t) => { const e = benchMidi.where === 'midi' ? t.midiFx?.[benchMidi.at] : t.mods?.[benchMidi.at]; if (e?.kind === 'device') e.device = next; }, `bench:${benchMidi.where}${benchMidi.at}`)} />
  ) : detail === 'device' && benchFx && benchDevice ? (
    <StudioWorkbench device={benchDevice} builtIn={benchFx.kind !== 'device'} on={benchFx.on} color={track.color} onSave={saveDevice}
      levelOf={(part) => (session.current ?? player.current)?.level?.(track.id, benchFx.id, part) ?? null} onClose={() => setBench(null)}
      onChange={benchFx.kind === 'device' ? (next) => setTrack(track.id, (t) => { const e = t.fx?.find((x) => x.id === benchFx.id); if (e?.kind === 'device') e.device = next; }, `bench:${benchFx.id}`) : undefined}
      onCopy={() => setTrack(track.id, (t) => {
        const at = t.fx?.findIndex((x) => x.id === benchFx.id) ?? -1;
        const made = benchFx.kind === 'device' ? null : builtinDevice(benchFx);
        if (at < 0 || !made || !t.fx) return;
        const side = 'sidechain' in benchFx ? benchFx.sidechain : undefined;
        t.fx[at] = { id: benchFx.id, kind: 'device', on: benchFx.on, device: made, ...(side ? { sidechain: side } : {}) };
      })} />
  ) : detail === 'device' ? (
    <StudioDevice track={track} tempo={song.tempo} onNotesInOrder={(notes) => slicesClip(track.id, notes)} levelOf={(k) => mixSource()?.level?.(track.id, '@chain', k) ?? null} playing={playing} returns={song.returns ?? []} sources={song.tracks.filter((x) => x.id !== track.id).map((x) => ({ id: x.id, name: x.name }))} songPath={songs.page?.path ?? ''} songKey={song.key} proposed={proposedKeys} onOpen={(fx) => setBench({ track: track.id, fx })}
      plugins={pluginList.found} onAddPlugin={async (found) => {
        const made = await newPluginEffect(freshPluginId(song), found);
        if (typeof made === 'string') return made;
        setTrack(track.id, (t) => { t.fx = [...(t.fx ?? []), made]; }, 'plugin:add');
        return null;
      }}
      instruments={pluginList.instruments} onPluginInstrument={async (found) => {
        const made = await newPluginInstrument(track.id, found);
        if (typeof made === 'string') return made;
        setTrack(track.id, (t) => { putPluginInstrument(t, made); }, 'plugin:instrument');
        return null;
      }} onTrack={(fn, tag) => setTrack(track.id, fn, tag ? `${tag}:${track.id}` : '')} />
  ) : arrClip?.audio ? (
    <AudioClipDetail clip={arrClip as ArrangeClip & { audio: ClipAudio }} track={track} returns={song.returns ?? []} tempo={song.tempo} songKey={song.key} songPath={songs.page?.path ?? ''}
      onClip={(fn, tag) => editClips(track.id, (cs) => cs.map((x) => { if (x.id !== arrClip.id) return x; const y = { ...x }; fn(y); return y; }), tag)}
      onLayer={(kind, tune) => addVoiceLayer(track.id, arrClip.id, kind, tune)}
      onMelody={(instrument, notes) => addMelodyTrack(track.id, arrClip.id, instrument, notes)} />
  ) : view === 'session' && !clip ? (
    <p className="studio-dev-note studio-pick-clip">Pick a clip to see its notes, or click an empty slot to make one.</p>
  ) : drumView === 'steps' ? (() => {
    const rowLengthOf = (pitch: number): number | undefined => { const l = track.stepRows?.[String(pitch)]; return l && l < spanBars * stepsPerBar(perBar) ? l : undefined; };
    return (
    <div className="studio-steps">
      <p className="studio-dev-note studio-steps-hint">{drums ? 'Click a step to switch it on or off, Shift+click for an accent.' : 'Rows are the notes of the key. Click a step to play that note there, Shift+click for an accent.'}</p>
      <StepGrid fill label={`Steps of ${track.name}, bar ${Math.min(stepBar, spanBars - 1) + 1}`} rows={stepRows} cells={stepCells(notes, Math.min(stepBar, spanBars - 1), stepRows.map((r) => Number(r.id)), perBar)}
        now={playing && rollBeat >= 0 && Math.floor(rollBeat / perBar + 1e-9) === Math.min(stepBar, spanBars - 1) ? Math.floor((rollBeat - Math.floor(rollBeat / perBar + 1e-9) * perBar) * 4) : undefined}
        marks={stepNotes(notes, Math.min(stepBar, spanBars - 1), stepRows.map((r) => Number(r.id)), perBar).map((row) => row.map(stepMark))}
        lengths={stepRows.map((r) => rowLengthOf(Number(r.id)))} first={Math.min(stepBar, spanBars - 1) * stepsPerBar(perBar)}
        onMenu={(row, step, x, y) => {
          // A step's Repeat and Chance (Live 13's step sequencer tabs), and its row's length, from its menu.
          const pitch = Number(stepRows[row]!.id);
          const bar = Math.min(stepBar, spanBars - 1);
          const at = bar * stepsPerBar(perBar) + step;
          const total = spanBars * stepsPerBar(perBar);
          const own = rowLengthOf(pitch);
          const n = stepNotes(notes, bar, [pitch], perBar)[0]![step];
          const set = (extra: { chance?: number; repeat?: number }) => setNotes((ns) => setRowStepExtra(ns, pitch, at, extra, own, total), 'steps');
          const setLength = (length: number | undefined) => setNotes((ns) => (length ? setRowLength(ns, pitch, length, total) : ns), '', (t) => {
            const rows = { ...t.stepRows };
            if (length) rows[String(pitch)] = length; else delete rows[String(pitch)];
            if (Object.keys(rows).length > 0) t.stepRows = rows; else delete t.stepRows;
          });
          // Live 13's row length: the row ends at this step and plays again from its start.
          const lengthItems = [
            ...(at + 1 >= ROW_LENGTH_MIN && at + 1 < total ? [{ label: `End row here (${at + 1} Steps)`, checked: own === at + 1, separated: !!n, run: () => setLength(at + 1) }] : []),
            ...(own ? [{ label: 'Play row through clip', separated: !n && !(at + 1 >= ROW_LENGTH_MIN && at + 1 < total), run: () => setLength(undefined) }] : []),
          ];
          if (!n && lengthItems.length === 0) return;
          setMenu({ x, y, label: `${stepRows[row]!.name}, step ${step + 1}`, items: [
            ...(n ? [
              ...[1, 2, 3, 4, 6, 8].map((r) => ({ label: r === 1 ? 'Play once' : `Repeat ${r} Times`, checked: (n.repeat ?? 1) === r, run: () => set({ repeat: r }) })),
              ...[1, 0.75, 0.5, 0.25, 0.1].map((c, i) => ({ label: c === 1 ? 'Always play' : `${Math.round(c * 100)}% Chance`, checked: (n.chance ?? 1) === c, separated: i === 0, run: () => set({ chance: c }) })),
            ] : []),
            ...lengthItems,
          ] });
        }}
        onChange={(row, step, v) => {
          const pitch = Number(stepRows[row]!.id);
          if (v > 0) { previewOn(track, pitch, v, drums ? undefined : 0.3, track.pads?.[pitch]); }
          const at = Math.min(stepBar, spanBars - 1) * stepsPerBar(perBar) + step;
          setNotes((n) => setRowStep(n, pitch, at, v, drums ? 0.25 : drawLength, rowLengthOf(pitch), spanBars * stepsPerBar(perBar)), 'steps');
        }} />
    </div>
    );
  })() : <>
  {/* How to draw, while there is nothing drawn yet; the bar keeps to controls so none of them is cut short. */}
  {notes.length === 0 && <p className="studio-dev-note studio-roll-hint">{draw ? 'Drag along a row to write a note in each grid step, or start on a note to take notes out. B leaves draw mode.' : 'Click to draw a note, drag to move it, drag its end to stretch it. B draws a run of notes.'}</p>}
  {others.length > 0 && (
    <div className="studio-multi" role="group" aria-label="Tracks shown">
      <span className="studio-multi-bar" data-editing style={{ ['--oc' as string]: `var(--c-${track.color})` }} title={`Editing ${track.name}`}>{track.name}</span>
      {others.map((o) => (
        <span key={o.track.id} className="studio-multi-item">
          <button type="button" className="studio-multi-bar" style={{ ['--oc' as string]: `var(--c-${o.track.color})` }} title={`Edit ${o.track.name}’s notes`} onClick={() => editOther(o.track.id)}>{o.track.name}</button>
          <button type="button" className="studio-multi-close" aria-label={`Stop showing ${o.track.name}`} onClick={() => setShownWith((s) => s.filter((x) => x !== o.track.id))}>×</button>
        </span>
      ))}
      <span className="studio-gap" />
      <IconButton label="Focus" keys="N" pressed={focusOthers} title={focusOthers ? 'Focus: the other tracks’ notes are gray' : 'Focus off: every track’s notes in its color'} icon={<svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="3" /><path d="M3 7V4h3M14 4h3v3M17 13v3h-3M6 16H3v-3" /></svg>} onClick={() => setFocusOthers((f) => !f)} />
    </div>
  )}
  <div className="studio-roll" data-focus={focusOthers || undefined} ref={roll} data-own-keys="mod+j" role="grid" aria-label={`Notes of ${track.name}`} aria-multiselectable="true" tabIndex={0} onKeyDown={onRollKey} onScroll={(e) => setScrollX(e.currentTarget.scrollLeft)}>
    <div
      className="studio-roll-inner" data-draw={draw || undefined}
      ref={inner}
      style={{ width: keysW + span * rbw, height: rows.length * rowH, ['--row' as string]: `${rowH}px`, ['--keys' as string]: `${keysW}px` }}
      onPointerDown={onRollDown}
      onPointerMove={onRollMove}
      onPointerUp={onRollUp}
      onPointerCancel={() => { setGesture(null); setBox(null); }}
    >
      {rows.map((r, i) => (
        <div key={r.pitch} className="studio-row" role="row" data-shade={r.shade || undefined} data-black={r.black || undefined} style={{ top: i * rowH, height: rowH }}>
          <span className="studio-key" role="rowheader" data-black={r.black || undefined} data-c={r.c || undefined} data-drum={drums || undefined} data-on={heldPitches.has(r.pitch) || undefined} onPointerDown={(e) => { e.stopPropagation(); previewOn(track, r.pitch, undefined, undefined, track.pads?.[r.pitch]); }}>{r.label}</span>
          <div
            className="studio-row-cells"
            role="gridcell"
            aria-label={`${r.label} row`}
            style={{ width: span * rbw, backgroundSize: `${rbw * grid}px 100%, ${rbw}px 100%, ${rbw * perBar}px 100%` }}
          >
            {notes.map((n, j) => {
              if (n.pitch !== r.pitch) return null;
              const isPicked = picked.has(j);
              const left = n.start * rbw + (isPicked && dragShift ? dragShift.db * rbw : 0);
              const width = Math.max(4, (n.length + (isPicked ? dragStretch : 0)) * rbw - 1);
              return (
                <span
                  key={j}
                  className="studio-note"
                  data-i={j}
                  data-picked={isPicked || undefined}
                  data-instrument={track.instrument}
                  role="button"
                  aria-pressed={isPicked}
                  aria-label={`${r.label} at beat ${n.start + 1}, ${n.length} beats${n.chance !== undefined && n.chance < 1 ? `, ${Math.round(n.chance * 100)}% chance` : ''}${n.word ? `, sung “${n.word}”` : ''}`}
                  data-chance={n.chance !== undefined && n.chance < 1 || undefined}
                  style={{ left, width, transform: isPicked && dragShift ? `translateY(${dragShift.dr * rowH}px)` : undefined, ['--vel' as string]: n.velocity }}
                >{n.word && width > 18 && <span className="studio-note-word" aria-hidden="true">{n.word}</span>}{width > 10 && <span className="studio-note-end" aria-hidden="true" />}</span>
              );
            })}
            {echoes.map((n, j) => (n.pitch !== r.pitch ? null : (
              <span key={`e${j}`} className="studio-note" data-echo aria-hidden="true" data-instrument={track.instrument}
                style={{ left: n.start * rbw, width: Math.max(4, n.length * rbw - 1), ['--vel' as string]: n.velocity }} />
            )))}
            {/* Another track's notes (10.8): its colour, or grey in Focus; a press makes it the track edited. */}
            {others.map((o) => o.notes.map((n, j) => (n.pitch !== r.pitch ? null : (
              <span key={`o${o.track.id}:${j}`} className="studio-note" data-other data-track={o.track.id} role="button" tabIndex={-1}
                aria-label={`${o.track.name}: ${r.label} at beat ${n.start + 1}`} title={`${o.track.name}: press to edit its notes`}
                onPointerDown={(e) => { e.stopPropagation(); e.preventDefault(); editOther(o.track.id); }}
                style={{ left: n.start * rbw, width: Math.max(4, n.length * rbw - 1), ['--oc' as string]: `var(--c-${o.track.color})` }} />
            ))))}
          </div>
        </div>
      ))}
      {box && (() => {
        const [b0, b1] = box.b0 < box.b1 ? [box.b0, box.b1] : [box.b1, box.b0];
        const [r0, r1] = box.r0 < box.r1 ? [box.r0, box.r1] : [box.r1, box.r0];
        return <span className="studio-box" style={{ left: keysW + b0 * rbw, width: (b1 - b0) * rbw, top: r0 * rowH, height: (r1 - r0 + 1) * rowH }} aria-hidden="true" />;
      })()}
      {rollBeat >= 0 && <span className="studio-playhead" style={{ left: keysW + rollBeat * rbw }} aria-hidden="true" />}
    </div>
  </div>
  <div className="studio-vel" role="group" aria-label={`Velocity of ${track.name}`} style={{ height: VEL_H, ['--keys' as string]: `${keysW}px` }}>
    <span className="studio-vel-label" aria-hidden="true">Velocity</span>
    <div className="studio-vel-inner" style={{ width: span * rbw, transform: `translateX(${-scrollX}px)`, backgroundSize: `${rbw}px 100%, ${rbw * perBar}px 100%` }} onPointerMove={onVelMove} onPointerUp={onVelUp} onPointerCancel={() => setVelDrag(null)}>
      {notes.map((n, j) => {
        const v = shownVelocity(j, n.velocity);
        const label = drums ? drumName(n.pitch) : noteName(n.pitch);
        return (
          <span
            key={j}
            className="studio-vel-bar"
            role="slider"
            tabIndex={-1}
            aria-label={`Velocity of ${label} at beat ${n.start + 1}`}
            aria-valuemin={0}
            aria-valuemax={127}
            aria-valuenow={Math.round(v * 127)}
            data-picked={picked.has(j) || undefined}
            style={{ left: n.start * rbw, height: `${Math.max(2, v * (VEL_H - 8))}px` }}
            onPointerDown={(e) => onVelDown(e, j)}
            onKeyDown={(e) => { if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return; e.preventDefault(); e.stopPropagation(); setNotes((ns) => nudgeVelocity(ns, picked.has(j) ? picked : new Set([j]), (e.key === 'ArrowUp' ? 1 : -1) * (e.shiftKey ? 0.1 : 1 / 127)), 'velocity'); }}
          />
        );
      })}
      {rollBeat >= 0 && <span className="studio-playhead" style={{ left: rollBeat * rbw }} aria-hidden="true" />}
    </div>
  </div>
  {/* The picked note's own expression (Live 12's Note Expression, MPE): its bend, slide or pressure drawn over its length. */}
  {!drums && showExpr && pickedNotes.length !== 1 && (
    <div className="studio-env studio-expr" role="group" aria-label="Note expression" style={{ height: ENV_H, ['--keys' as string]: `${keysW}px` }}>
      <p className="studio-expr-hint">Pick one note to draw its own pitch bend, slide or pressure.</p>
    </div>
  )}
  {!drums && showExpr && pickedNotes.length === 1 && (() => {
    const at = [...picked][0]!, n = notes[at]!;
    const range = EXPR_LANES[exprLane];
    const was = n[exprLane] ?? [];
    const label = `${EXPR_NAMES[exprLane]} of ${noteName(n.pitch)}`;
    return (
      <div className="studio-env studio-expr" role="group" aria-label={`Expression of ${noteName(n.pitch)}`} style={{ height: ENV_H, ['--keys' as string]: `${keysW}px` }}>
        <span className="studio-vel-label studio-env-label">
          <button type="button" className="studio-auto-name" aria-haspopup="menu" title="Choose the note's expression line: its own pitch bend, slide or pressure (MPE)" aria-label={`Note expression: ${EXPR_NAMES[exprLane]}`}
            onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); setMenu({ x: r.left, y: r.bottom, label: 'Note expression', items: (Object.keys(EXPR_NAMES) as ExpressionName[]).map((k) => ({ label: `${EXPR_NAMES[k]}${n[k]?.length ? ' •' : ''}`, checked: k === exprLane, run: () => setExprLane(k) })) }); }}>{EXPR_NAMES[exprLane]}</button>
        </span>
        <div className="studio-env-inner" style={{ width: span * rbw, transform: `translateX(${-scrollX}px)` }}>
          <div className="studio-env-clip" style={{ left: n.start * rbw, width: n.length * rbw }}>
            <AutomationLane className="studio-env-lane" label={label} head={false} color={track.color} points={toLane(was, range)} beats={n.length} pxPerBeat={rbw} grid={grid / 4} empty={exprLane === 'bend' ? 0.5 : exprLane === 'slide' ? 0.5 : 1}
              format={(v) => exprText(exprLane, range.lo + v * (range.hi - range.lo))}
              onChange={(next) => setNotes((ns) => ns.map((x, j) => {
                if (j !== at) return x;
                const y = { ...x };
                const points = fromLane(next, was, range).slice(0, MAX_EXPRESSION_POINTS);
                if (points.length > 0) y[exprLane] = points; else delete y[exprLane];
                return y;
              }), `expr:${exprLane}`)} />
          </div>
        </div>
      </div>
    );
  })()}
  {(clip || arrClip) && (() => {
    // The open clip's envelope (Live 12, 27), in its own beats: a Session clip fills the editor; an Arrange clip's own
    // beat 0 sits where its start would be, its offset back, and the lane shows its first time round its loop.
    const c = (clip ?? arrClip)!;
    // A looped clip's envelope goes round its loop as its notes do, so its lane ends at the loop's end.
    const own = clip ? span : arrClip!.loop ? arrClip!.loop.end : ownLength(arrClip!);
    const at = clip ? 0 : arrClip!.start - (arrClip!.offset ?? 0);
    const choices = envelopeChoices(song.returns, track);
    const envKey = clip ? `${track.id}:${clipAt}` : arrClip!.id;
    const lane = choices.find((x) => x.name === envLane[envKey]) ?? choices[0]!;
    const was = c.envelopes?.[lane.name] ?? [];
    const name = (clip ? clip.name : arrClip!.name) ?? track.name;
    // Unlinked (Live 12, 27.3): the envelope goes round its own loop from when the clip starts, so its lane runs to
    // that loop's end, which may pass the clip's.
    const loop = c.unlinked?.[lane.name];
    const laneBeats = loop ? Math.max(own, loop.end) : own;
    const unlink = (next: { start: number; end: number } | null) => {
      if (clip && clipAt !== null) setClip(track.id, clipAt, (x) => setUnlinked(x, lane.name, next), `unlink:${lane.name}`);
      else if (arrClip) editClips(track.id, (cs) => cs.map((x) => { if (x.id !== arrClip.id) return x; const y = { ...x }; setUnlinked(y, lane.name, next); return y; }), `unlink:${arrClip.id}:${lane.name}`);
    };
    const put = (next: { beat: number; value: number }[]) => {
      const points = fromLane(next, was, lane);
      if (clip && clipAt !== null) setClip(track.id, clipAt, (x) => setEnvelope(x, lane.name, points), `env:${lane.name}`);
      else if (arrClip) editClips(track.id, (cs) => cs.map((x) => { if (x.id !== arrClip.id) return x; const y = { ...x }; setEnvelope(y, lane.name, points); return y; }), `env:${arrClip.id}:${lane.name}`);
    };
    return (
      <div className="studio-env" role="group" aria-label={`Envelopes of ${name}`} style={{ height: ENV_H, ['--keys' as string]: `${keysW}px` }}>
        <span className="studio-vel-label studio-env-label">
          <button type="button" className="studio-auto-name" aria-haspopup="menu" title={`${lane.label}: choose the setting this envelope moves`} aria-label={`${name} envelope: ${lane.label}`}
            onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); setMenu({ x: r.left, y: r.bottom, label: `${name} envelopes`, items: [...choices.map((x) => ({ label: `${x.label}${c.envelopes?.[x.name]?.length ? ' •' : ''}`, checked: x.name === lane.name, run: () => setEnvLane((m) => ({ ...m, [envKey]: x.name })) })),
              { label: `Unlink ${lane.label} from the clip`, checked: !!loop, separated: true, run: () => unlink(loop ? null : { start: 0, end: own }) }] }); }}>{lane.label}</button>
        </span>
        <div className="studio-env-inner" style={{ width: span * rbw, transform: `translateX(${-scrollX}px)` }}>
          <div className="studio-env-clip" style={{ left: at * rbw, width: laneBeats * rbw }}>
            {loop && <span className="studio-env-loop" aria-hidden="true" style={{ left: loop.start * rbw, width: (loop.end - loop.start) * rbw }} />}
            <AutomationLane className="studio-env-lane" label={`${lane.label} envelope`} head={false} color={track.color} points={toLane(was, lane)} beats={laneBeats} pxPerBeat={rbw} empty={laneEmpty(lane)}
              format={lane.name === 'pan' ? (v) => panText(v * 2 - 1) : undefined} onChange={put} />
          </div>
        </div>
        {loop && (
          <div className="studio-env-unlinked" role="group" aria-label={`${lane.label} envelope loop`}>
            <NumberField label="Loop start" value={loop.start} min={0} max={loop.end - 0.25} step={0.25} decimals={2} width={5} onChange={(v) => unlink({ start: v, end: loop.end })} />
            <NumberField label="Loop end" value={loop.end} min={loop.start + 0.25} max={MAX_UNLINKED} step={0.25} decimals={2} width={5} onChange={(v) => unlink({ start: loop.start, end: v })} />
          </div>
        )}
      </div>
    );
  })()}
  </>}
    </div>
  ) } : null;
  const readouts = (
          <span className="studio-readouts" role="group" aria-label="Song">
            <span className="studio-readout studio-pos" aria-label="Position" role="status" title={pos.time}>{pos.bars.split('.').join(' . ')}</span>
            <span className="studio-readout-dot" aria-hidden="true">·</span>
            {/* With a tempo line, Arrange reads the tempo where the playhead is; the line is changed in its lane. */}
            <label className="studio-readout studio-tempo" title={view === 'arrange' && tempoChanges(song) ? 'Tempo here, from the Song tempo line: change it in its lane (Automation)' : 'Tempo, in beats per minute'}>
              {view === 'arrange' && tempoChanges(song)
                ? <input aria-label="Tempo" type="number" readOnly value={Math.round(tempoAt(song, beat))} />
                : <input aria-label="Tempo" type="number" min={30} max={300} value={song.tempo} onChange={(e) => { const v = Number(e.target.value); if (v >= 30 && v <= 300) change((s) => { s.tempo = Math.round(v); }, 'tempo'); }} />}
              <span aria-hidden="true">bpm</span>
            </label>
            <span className="studio-readout-dot" aria-hidden="true">·</span>
            {/* The time signature, as Live's control bar has it: beats in a bar, over the note they count in. */}
            <span className="studio-readout studio-meter" role="group" aria-label="Time signature" title="Time signature: beats in a bar, over the note each beat is">
              <input aria-label="Beats in a bar" type="number" min={1} max={32} value={meterOf(song)[0]} onChange={(e) => { const v = Math.round(Number(e.target.value)); if (v >= 1 && v <= 32) setSignature(v, meterOf(song)[1]); }} />
              <span aria-hidden="true">/</span>
              <Select label="Beat unit" hideLabel quiet value={String(meterOf(song)[1])} choices={UNIT_CHOICES} onChange={(u) => setSignature(meterOf(song)[0], Number(u))} />
            </span>
            <span className="studio-readout-dot" aria-hidden="true">·</span>
            <Select label="Key" hideLabel quiet value={song.key} choices={KEY_CHOICES} onChange={(key) => change((s) => { s.key = key; }, 'key')} />
          </span>
  );
  const tapTempo = <TapTempo icon={TOOL_ICONS.tap} onTempo={(bpm) => change((s) => { s.tempo = Math.round(bpm); }, 'tempo')} min={30} max={300} />;
  const keyboardTitle = keyboard ? `Playing from the computer keyboard: A S D F… from C${keyOctave}, velocity ${keyVelocity} (Z X octave, C V velocity)` : 'Play notes from the computer keyboard';
  const keysAt = keyboard && <span className="studio-keys-at" title="Note and velocity: the note held, else the one A plays. Z and X change octave, C and V velocity"><Readout label="Note and velocity" width={7} formats={[{ name: 'Note', text: `${heldName ?? `C${keyOctave}`} ${keyVelocity}` }]} /></span>;
  const toggleKeyboard = () => { setKeyboard((on) => !on); page.current?.focus(); };
  const sessionRecordTitle = sessionTake ? (sessionTake.overdub ? 'Overdubbing: press to go back to playback' : 'Recording a new clip: press to loop what you played') : 'Session record: record a new clip on the chosen track, or play over the clip it plays';
  const playOrStop = () => { if (playing) stop(); else start(); };
  return (
    <section className="studio-page" aria-label="Music" ref={page} tabIndex={-1} data-editing={editing || undefined}>
      {keyboard && <span className="studio-sr" role="status">{`Computer keyboard from C${keyOctave}, velocity ${keyVelocity}`}</span>}
      <ToolbarUndoFrom undo={undo} redo={redo} canUndo={steps.undo.length > 0} canRedo={steps.redo.length > 0} />
      {one ? <StudioBar view={view} onView={setView} overView={(e) => Array.from(e.dataTransfer?.types ?? []).includes(CLIP_DRAG)} add={trackAdds}
        transport={{ playing, onPlay: playOrStop, onStop: stopOrRewind, recording: view === 'session' ? jamming : recording, onRecord: view === 'session' ? recordJam : track ? record : null, loop, onLoop: () => setLoop((l) => !l), metronome: click, onMetronome: () => setClick((c) => !c) }}
        automation={{ on: showAuto, toggle: () => setShowAuto((a) => !a) }} capture={{ ready: !!track && heardNotes.current.has(track.id), run: capture }}
        sessionRecord={{ on: !!sessionTake, title: sessionRecordTitle, run: sessionRecord }} keyboard={{ on: keyboard, title: keyboardTitle, toggle: toggleKeyboard }}
        onMixer={() => setMixerReveal((n) => n + 1)} finish={finishEntries} finishing={finishing} share={exportEntries} exporting={exporting}
        more={[{ label: 'Previous locator', run: () => stepLocator(true) }, { label: 'Set locator', run: () => setLocator(Math.floor(beat)) }, { label: 'Next locator', run: () => stepLocator(false) }]} /> : <>
      <MusicTabs />
      {/* The transport, the readout and Tap lead the tool row on every tab (tab plan: Music keeps its transport). */}
      <ToolbarControls label="Transport" every>
        {/* A Session clip dragged over a view's name opens that view, to drop it there (Live 12, 7.5). */}
        <span className="studio-views" onDragOver={(e) => {
          if (!Array.from(e.dataTransfer.types).includes(CLIP_DRAG)) return;
          const name = (e.target as HTMLElement).closest('button')?.textContent ?? '';
          const to = VIEWS.find((v) => name.includes(v.name))?.id;
          if (to && to !== view) setView(to);
        }}><ViewSwitch label="View" views={VIEWS} value={view} onChange={setView} /></span>
        <ToolbarItem priority="keep">
          <Transport playing={playing} onPlay={playOrStop} onStop={stopOrRewind}
            recording={view === 'session' ? jamming : recording} onRecord={view === 'session' ? recordJam : track ? record : undefined}
            loop={loop} onLoop={() => setLoop((l) => !l)} metronome={click} onMetronome={() => setClick((c) => !c)}
            keys={{ play: 'Space', stop: 'Enter', record: 'F9', loop: 'L', metronome: 'K' }} />
        </ToolbarItem>
        {/* One mono readout, as Live's control bar reads: position · tempo · metre · key. */}
        <ToolbarItem priority="keep">
          {readouts}
        </ToolbarItem>
        <ToolbarItem priority="keep">
          {tapTempo}
        </ToolbarItem>
      </ToolbarControls>
      {/* Arrange: which view, and what shows in it. */}
      <ToolbarControls label="Arrange" tab="arrange">
        {view === 'arrange' && <IconButton label="Automation" text="Automation" keys="A" pressed={showAuto} title={showAuto ? 'Hide automation' : 'Automation: a line under each track for its volume, pan or sends'} icon={TOOL_ICONS.automation} onClick={() => setShowAuto((a) => !a)} />}
        <IconButton label="Computer keyboard" pressed={keyboard}
          title={keyboardTitle}
          icon={<Icon d={ICONS.keys} />} onClick={toggleKeyboard} />
        {keysAt}
      </ToolbarControls>
      {/* Mix: the mixer, and the song out as audio. */}
      <ToolbarControls label="Mix" tab="mix">
        <IconButton label="Mixer" text="Mixer" keys="Ctrl+Alt+M" title="Mixer: a strip per track, with meters" icon={TOOL_ICONS.mixer} onClick={() => setMixerReveal((n) => n + 1)} />
        {/* Export is the first to drop into the ⋯ menu, where it keeps its shortcut. */}
        <ToolbarItem priority="low" menu={exportEntries}>
          {/* Export, as Live's Rendered Track: Main (every track mixed down) or each track on its own. */}
          <Menu label="Export" entries={exportEntries} trigger={<IconButton label="Export" text="Export" disabled={exporting || song.tracks.length === 0} title={exporting ? 'Exporting…' : `Export as ${format.label}: Main, or every track on its own`} icon={TOOL_ICONS.export} />} />
        </ToolbarItem>
      </ToolbarControls>
      {/* Record: what the record button does besides, and playing in from the computer keyboard. */}
      <ToolbarControls label="Record" tab="record">
        {/* Capture (Live 12, 19.10): what was just played on the chosen track, as a clip. */}
        <ToolbarItem priority="keep">
          <IconButton className="studio-capture" label="Capture" text="Capture" disabled={!track || !heardNotes.current.has(track.id)} data-heard={heardCount}
            title="Capture (Shift+F9): turn what you just played on the chosen track into a clip, even if you weren’t recording"
            icon={<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 7V5a1 1 0 0 1 1-1h2M13 4h2a1 1 0 0 1 1 1v2M16 13v2a1 1 0 0 1-1 1h-2M7 16H5a1 1 0 0 1-1-1v-2" /><path d="M7.5 12.5v-3M10 12.5v-5M12.5 12.5v-2" /></svg>} onClick={capture} />
        </ToolbarItem>
        {/* Session Record (Live 12, 19.3.2 and 19.3.3): into a slot of the armed track, or overdubbing the clip it plays. */}
        {view === 'session' && (
          <ToolbarItem priority="keep">
            <IconButton className="studio-session-record" label="Session record" text="Session record" pressed={!!sessionTake}
              title={sessionRecordTitle}
              icon={<svg viewBox="0 0 20 20" aria-hidden="true"><rect x="3.5" y="3.5" width="13" height="13" rx="2.5" /><circle cx="10" cy="10" r="3" /></svg>} onClick={sessionRecord} />
          </ToolbarItem>
        )}
        <IconButton label="Computer keyboard" text="Computer keyboard" pressed={keyboard}
          title={keyboardTitle}
          icon={<Icon d={ICONS.keys} />} onClick={toggleKeyboard} />
        {keysAt}
      </ToolbarControls>
      </>}
      <PanelLayout app="studio" panels={[libraryPanel, ...(detailPanel ? [detailPanel] : []), mixerPanel, groovePanel, midiMapPanel]}>
      <div className="studio-main">
        {(one || (view === 'arrange' && song.tracks.length > 0)) && (
          <header className="studio-arrange-head" data-over={one || undefined}>
            {one ? <span className="studio-over-song">{readouts}{tapTempo}<IconButton label="Metronome" title="Metronome (K)" pressed={click} icon={SONG_ICONS.metronome} onClick={() => setClick((c) => !c)} />{keysAt}</span> : <h2 className="studio-arrange-title">Arrangement</h2>}
            {view === 'arrange' && song.tracks.length > 0 && <span className="studio-arrange-tools">
              {/* Live's locator controls: back to the one before, set one at the playhead, on to the next. */}
              <span className="studio-locator-tools" role="group" aria-label="Locators">
                <IconButton label="Previous locator" title="Jump to the locator before the playhead" disabled={!previousLocator(song.locators, beat, playing)} icon={<Icon d={ICONS.locPrev} />} onClick={() => stepLocator(true)} />
                <IconButton label="Set locator" title="Add a locator at the playhead" icon={<Icon d={ICONS.locSet} />} onClick={() => setLocator(Math.floor(beat))} />
                <IconButton label="Next locator" title="Jump to the locator after the playhead" disabled={!nextLocator(song.locators, beat)} icon={<Icon d={ICONS.locNext} />} onClick={() => stepLocator(false)} />
              </span>
              <span className="studio-arrange-sum">{song.tracks.length} track{song.tracks.length === 1 ? '' : 's'} · {song.bars} bar{song.bars === 1 ? '' : 's'}</span>
            </span>}
          </header>
        )}
        <div ref={arrangeEl} className="studio-arrange" data-empty={song.tracks.length === 0 || undefined} style={{ ['--head' as string]: `${HEAD_W}px`, ['--bar' as string]: `${perBar * bw}px` }}
          onWheel={(e) => { if (!(e.ctrlKey || e.metaKey)) { following.current = false; return; } e.preventDefault(); setZoom((z) => ZOOMS[Math.max(0, Math.min(ZOOMS.length - 1, ZOOMS.indexOf(z) + (e.deltaY < 0 ? 1 : -1)))] ?? z); }}>
          {view === 'session' ? (<>
            <SessionGrid song={song} selected={track?.id ?? null} chosen={clipAt} playing={sessionNow.playing} queued={sessionNow.queued} beat={beat}
              onSelect={(id) => { setSelected(id); setClipAt(null); }} onChoose={chooseClip} onCreate={createClip} onLaunch={launch} onLaunchScene={launchScene} sceneTempo={sceneTempo} onSceneTempo={setSceneTempo} onSceneSetting={(slot, c) => change((s) => { setSceneSetting(s, slot, c); }, `scene-set:${slot}`)}
              onStopAll={stopAll} onSceneName={setSceneName} onAddScene={addScene} onClipMenu={clipMenu}
              onDropClip={(from, to, copy) => change((s) => { moveSlot(s, from, to, copy); })}
              armed={track && (recordsNotes(track) || (recordsAudio(track) && armedAudio.includes(track.id))) ? track.id : null} armedInputs={armedAudio} onArm={(id, several) => { toggleArm(id, several); setClipAt(null); }} take={sessionTake} onRecord={(_, slot) => beginTake(slot, false)} dropDevice={deviceDrop} />
            {floatBar && <div className="studio-float">{floatBar}</div>}
          </>) : <>
          <div className="studio-ruler-row" data-locators={song.locators?.length ? true : undefined}>
            <div className="studio-ruler-head" />
            <div
              className="studio-ruler"
              data-locators={song.locators?.length ? true : undefined}
              role="slider"
              aria-label="Playhead"
              aria-valuemin={0}
              aria-valuemax={total}
              aria-valuenow={Math.floor(beat)}
              aria-valuetext={`Bar ${pos.bars}`}
              tabIndex={0}
              style={{ width: total * bw }}
              title="Click to move the playhead. Drag along the top to loop some bars. Right-click for the song's length and zoom."
              onPointerDown={onRulerDown}
              onPointerMove={onRulerMove}
              onPointerUp={(e) => { if (loopDrag.current && !loopDrag.current.moved) lastZonePress.current = e.timeStamp; loopDrag.current = null; }}
              onContextMenu={(e) => { e.preventDefault(); const at = Math.max(0, Math.min(total - 1, Math.floor((e.clientX - e.currentTarget.getBoundingClientRect().left) / bw))); setMenu({ x: e.clientX, y: e.clientY, label: 'Loop', items: [
              { label: `Add locator at ${position(at, song.tempo, meterOf(song)).bars.split('.').slice(0, 2).join('.')}`, run: () => setLocator(at) },
              { label: 'Loop whole song', separated: true, disabled: loop && !range, run: () => { setRange(null); setLoop(true); } },
              // Live's Consolidate Time to New Scene (7.5), for the bars looped: a new scene, a clip per track.
              // Live 12, 6.6: time commands, here on the bars looped.
              { label: 'Insert silence', keys: 'Ctrl+I', separated: true, disabled: !range || song.bars + (range ? Math.abs(range.b - range.a) + 1 : 0) > 512, run: () => timeCommand('insert') },
              { label: 'Delete time', keys: 'Ctrl+Shift+Delete', disabled: !range || Math.abs(range.b - range.a) + 1 >= song.bars, run: () => timeCommand('delete') },
              { label: 'Duplicate time', keys: 'Ctrl+Shift+D', disabled: !range || song.bars + (range ? Math.abs(range.b - range.a) + 1 : 0) > 512, run: () => timeCommand('duplicate') },
              { label: 'Cut time', keys: 'Ctrl+Shift+X', disabled: !range || Math.abs(range.b - range.a) + 1 >= song.bars, run: () => timeCommand('cut') },
              { label: 'Copy time', keys: 'Ctrl+Shift+C', disabled: !range, run: () => timeCommand('copy') },
              { label: timePiece ? `Paste time (${Math.round(timePiece.beats / perBar)} bar${Math.round(timePiece.beats / perBar) === 1 ? '' : 's'}) at Bar ${Math.floor(beat / perBar) + 1}` : 'Paste time', keys: 'Ctrl+Shift+V', disabled: !timePiece || song.bars + timePiece.beats / perBar > 512, run: () => timeCommand('paste') },
              { label: 'Consolidate loop to new scene', disabled: !range, run: () => { if (!range) return; const cy = cycleOf(range.a, range.b, song.bars, perBar); change((s) => { consolidateToScene(s, cy.from, cy.to, null); }); } },
              { label: loop ? 'Turn loop off' : 'Turn loop on', keys: 'L', run: () => setLoop((l) => !l) },
              { label: click ? 'Turn metronome off' : 'Turn metronome on', keys: 'K', run: () => setClick((c) => !c) },
              { label: counts ? 'Turn count-in off' : 'Turn count-in on', run: () => setCounts((c) => { try { window.localStorage.setItem(COUNT_IN_KEY, c ? '0' : '1'); } catch { /* not kept */ } return !c; }) },
              { label: knobs ? 'Stop recording knob moves' : 'Record knob moves', run: () => setKnobs((c) => { try { window.localStorage.setItem(KNOBS_KEY, c ? '0' : '1'); } catch { /* not kept */ } return !c; }) },
              // The metronome's and count-in's level, apart from Main (also on the Mixer's Main strip); the one in use is greyed.
              ...[1, METRONOME_VOLUME, 0.5, 0.25].map((v, i) => ({ label: `Metronome volume ${Math.round(v * 100)}%`, separated: i === 0, disabled: Math.abs((song.metronome?.volume ?? METRONOME_VOLUME) - v) < 0.005, run: () => change((s) => { s.metronome = { volume: v }; }, 'metronome') })),
              { label: 'Add 4 bars', separated: true, disabled: song.bars >= 512, run: () => change((s) => { s.bars = Math.min(512, s.bars + 4); }) },
              { label: 'Remove last 4 bars', disabled: song.bars <= 4, run: () => change((s) => { s.bars = Math.max(4, s.bars - 4); }) },
              { label: 'Zoom in', separated: true, disabled: zoom >= ZOOMS[ZOOMS.length - 1]!, run: () => setZoom((z) => ZOOMS[Math.min(ZOOMS.length - 1, ZOOMS.indexOf(z) + 1)] ?? z) },
              { label: 'Zoom out', disabled: zoom <= ZOOMS[0]!, run: () => setZoom((z) => ZOOMS[Math.max(0, ZOOMS.indexOf(z) - 1)] ?? z) },
            ] }); }}
              onPointerCancel={() => { loopDrag.current = null; }}
              onKeyDown={(e) => { if (e.key === 'ArrowRight') seek(Math.min(total - 1, Math.floor(beat) + (e.shiftKey ? 1 : perBar))); else if (e.key === 'ArrowLeft') seek(Math.max(0, Math.floor(beat) - (e.shiftKey ? 1 : perBar))); else return; e.preventDefault(); }}
            >
              <span className="studio-cycle-zone" aria-hidden="true" />
              {cycle && <span className="studio-cycle" role="img" aria-label={`Loop: ${loopWords}`} data-part={range ? true : undefined} style={{ left: cycle.from * bw, width: (cycle.to - cycle.from) * bw }} />}
              {Array.from({ length: Math.ceil(song.bars / ticks) }, (_, k) => k * ticks).map((b) => <span key={b} className="studio-ruler-bar" style={{ left: b * perBar * bw }}>{b + 1}</span>)}
              {(song.locators ?? []).map((l, i) => {
                const at = locMove?.beat === l.beat ? locMove.to : l.beat;
                const name = locatorName(song.locators!, i);
                const where = position(at, song.tempo, meterOf(song)).bars.split('.').slice(0, 2).join('.');
                // A name gives way to the next locator.
                const room = Math.min(160, ...song.locators!.filter((o) => o.beat > at).map((o) => (o.beat - at) * bw));
                return naming === l.beat ? (
                  <input key={l.beat} className="studio-locator-name" aria-label="Locator name" defaultValue={l.name} maxLength={40} autoFocus style={{ left: at * bw }}
                    onPointerDown={(e) => e.stopPropagation()}
                    onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') e.currentTarget.blur(); else if (e.key === 'Escape') { e.currentTarget.value = l.name; e.currentTarget.blur(); } }}
                    onBlur={(e) => { const v = e.currentTarget.value; setNaming(null); if (v.trim() !== l.name) change((s) => { renameLocator(s, l.beat, v); }); }} />
                ) : (
                  <button key={l.beat} type="button" className="studio-locator" aria-label={`Locator ${name}, at ${where}`} title={`${name}: click to jump here, drag to move, double-click to rename`}
                    data-moving={locMove?.beat === l.beat || undefined} style={{ left: at * bw, maxWidth: room }}
                    onPointerDown={(e) => onLocatorDown(e, l.beat)} onPointerMove={onLocatorMove} onPointerUp={() => onLocatorUp(l.beat)}
                    onPointerCancel={() => { locDrag.current = null; setLocMove(null); }}
                    onDoubleClick={(e) => { e.stopPropagation(); setNaming(l.beat); }}
                    onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); locatorMenu(l.beat, e.clientX, e.clientY); }}
                    onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); jumpTo(l.beat); } else if (e.key === 'F2') setNaming(l.beat); else if (e.key === 'Delete' || e.key === 'Backspace') change((s) => { removeLocator(s, l.beat); }); }}>
                    <span className="studio-locator-mark" aria-hidden="true" />
                    <span className="studio-locator-text">{name}</span>
                  </button>
                );
              })}
            </div>
          </div>
          <div className="studio-tracks" role="list" aria-label="Tracks" style={{ ['--rows' as string]: Math.max(1, groupRows(song).filter((r) => !r.hidden).length), ['--grid' as string]: `${ticks * perBar * bw}px` }}>
            {/* The song's tempo along it (Live 12's tempo automation, on the Main track): shown with the other lines. */}
            {showAuto && (
              <div role="listitem" aria-label="Main" className="studio-track studio-tempo-track">
                <div className="studio-auto-head">
                  <span className="studio-auto-name studio-tempo-name">Main · Song tempo</span>
                  {tempoChanges(song) && <button type="button" className="studio-auto-off" title="Take the line away: the song plays at one tempo again" onClick={() => change((s) => { setTempoLine(s, [], MAIN_VOLUME); }, 'tempo-line')}>Clear</button>}
                </div>
                <AutomationLane className="studio-auto" label="Song tempo" straight head={false} points={toLane(tempoLine(song), TEMPO_LANE)} beats={total} pxPerBeat={bw} empty={(song.tempo - TEMPO_LANE.lo) / (TEMPO_LANE.hi - TEMPO_LANE.lo)}
                  format={(v) => `${Math.round(TEMPO_LANE.lo + v * (TEMPO_LANE.hi - TEMPO_LANE.lo))} bpm`}
                  onChange={(next) => change((s) => { setTempoLine(s, fromLane(next, tempoLine(s), TEMPO_LANE).map((p) => ({ ...p, value: Math.round(p.value * 10) / 10 })), MAIN_VOLUME); }, 'tempo-line')} />
              </div>
            )}
            {groupRows(song).map((row) => row.hidden ? null : row.kind === 'group' ? groupRow(row.group, row.depth) : (() => { const t = row.track; const n = song.tracks.indexOf(t); return (
              <div key={t.id} role="listitem" aria-label={t.name} tabIndex={-1} className="studio-track" style={{ '--tc': `var(--c-${t.color})`, '--depth': row.depth } as CSSProperties} aria-current={track?.id === t.id || undefined} data-picked={(chosenRows.size > 1 && chosenRows.has(t.id)) || undefined} data-instrument={t.instrument} data-muted={!isHeard(song, t) || undefined} onClick={(e) => { setSelected(t.id); chooseRow(t.id, e); }}>
                <div className="studio-track-head" {...deviceDrop(t.id)} onContextMenu={(e) => { e.preventDefault(); setSelected(t.id); trackMenu(t, e.clientX, e.clientY); }} onDoubleClick={(e) => { if ((e.target as HTMLElement).tagName !== 'INPUT') openDevice(t.id); }}>
                  <span className="studio-track-no" aria-hidden="true" title={`Track ${n + 1}: ${playedBy(t)}`}><Mark kind={markOf(t)} /></span>
                  <div className="studio-track-words">
                  <input className="studio-track-name" aria-label="Track name" value={t.name} maxLength={60} onChange={(e) => setTrack(t.id, (x) => { x.name = e.target.value; }, `name:${t.id}`)} />
                  {!t.kind && t.name !== playedName(t) && <span className="studio-track-sub">{playedName(t)}</span>}
                  {t.frozen && <span className="studio-track-frozen" title="Frozen: it plays its render. Unfreeze it from its menu to edit">Frozen</span>}
                  {t.kind === 'sampler' && <span className="studio-track-sub" title={t.sampler?.file}>{t.sampler ? sampleName(t.sampler.file) : 'No sample'}</span>}
                  {t.kind === 'plugin' && t.plugin && <span className="studio-track-sub" title={t.plugin.plugin.vendor}>{t.plugin.plugin.name || t.plugin.plugin.id}</span>}
                  {t.kind === 'audio' && armedAudio.includes(t.id) && (t.resample || t.audioFrom) && (
                    // Recording the song itself: no input is used, so none is named.
                    <button type="button" className="studio-track-sub studio-track-input" title={`Records ${t.resample ? 'what Main plays' : song.tracks.find((o) => o.id === t.audioFrom)?.name ?? 'a track'}: choose another`} onClick={(e) => { e.stopPropagation(); const r = e.currentTarget.getBoundingClientRect(); void inputMenu(t, r.left, r.bottom); }}>{t.resample ? 'Resampling' : `From ${song.tracks.find((o) => o.id === t.audioFrom)?.name ?? 'a track'}`}</button>
                  )}
                  {t.kind === 'audio' && armedAudio.includes(t.id) && !t.resample && !t.audioFrom && heardInput && (heardInput.input !== null && !heardInput.problem
                    ? <button type="button" className="studio-track-sub studio-track-input" title="The sound input and channels this track records: choose others" onClick={(e) => { e.stopPropagation(); const r = e.currentTarget.getBoundingClientRect(); void inputMenu(t, r.left, r.bottom); }}>{heardInput.input} · {t.input === undefined ? ((heardInput.channels ?? 2) > 1 ? '1/2' : '1') : t.input + 1}</button>
                    : <button type="button" className="studio-track-sub studio-track-input" data-problem title={`${heardInput.problem ?? 'No sound input'}. Choose an input`} onClick={(e) => { e.stopPropagation(); const r = e.currentTarget.getBoundingClientRect(); void inputMenu(t, r.left, r.bottom); }}>{heardInput.input === null ? 'No input' : `No input ${(t.input ?? 0) + 1}`}</button>)}
                  {t.kind === 'audio' && t.monitor && !t.resample && !t.audioFrom && <span className="studio-track-sub studio-track-monitor" data-monitor={t.monitor} title={t.monitor === 'in' ? 'Monitor In: it plays its input, armed or not, in place of its clips. Change it from its menu' : 'Monitor Off: its input is not heard, though armed it still records. Change it from its menu'}>{t.monitor === 'in' ? 'In' : 'Off'}</span>}
                  </div>
                  <div className="studio-track-buttons" data-on={t.muted || t.solo || undefined}>
                    {t.kind === 'audio' && <button type="button" className="studio-ms studio-arm" aria-label={`Arm ${t.name}`} title="Arm to record its input (Ctrl+click to arm several)" aria-pressed={armedAudio.includes(t.id)} onClick={(e) => { e.stopPropagation(); toggleArm(t.id, e.ctrlKey || e.metaKey || e.shiftKey); }}><svg viewBox="0 0 10 10" width="8" height="8" aria-hidden="true"><circle cx="5" cy="5" r="4" fill="currentColor" /></svg></button>}
                    <button type="button" className="studio-ms" aria-label={`Mute ${t.name}`} title="Mute (M)" aria-pressed={t.muted} onClick={(e) => { e.stopPropagation(); setTrack(t.id, (x) => { x.muted = !x.muted; }); }}>M</button>
                    <button type="button" className="studio-ms" aria-label={`Solo ${t.name}`} title="Solo (S)" aria-pressed={t.solo} onClick={(e) => { e.stopPropagation(); setTrack(t.id, (x) => { x.solo = !x.solo; }); }}>S</button>
                  </div>
                </div>
                <div className="studio-lane" style={{ width: total * bw }}
                  onDragOver={(e) => { const types = Array.from(e.dataTransfer.types); if ((t.kind === 'audio' && types.includes(SAMPLE_DRAG)) || (types.includes(CLIP_DRAG) && !t.frozen)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } }}
                  onDrop={(e) => {
                    const dragged = e.dataTransfer.getData(CLIP_DRAG);
                    if (dragged) {
                      // A Session clip: on this track from the beat it was dropped on, as Live pastes it.
                      e.preventDefault();
                      const from = (() => { try { return JSON.parse(dragged) as { trackId: string; slot: number }; } catch { return null; } })();
                      const c = from && song.tracks.find((k) => k.id === from.trackId)?.slots?.[from.slot];
                      const at = Math.max(0, Math.floor((e.clientX - e.currentTarget.getBoundingClientRect().left) / bw));
                      if (c) change((s) => { placeInArrange(s, t.id, c, at); });
                      return;
                    }
                    const file = t.kind === 'audio' ? e.dataTransfer.getData(SAMPLE_DRAG) : '';
                    if (!file) return;
                    e.preventDefault();
                    // Where it was dropped, on the beat.
                    const at = Math.max(0, Math.floor((e.clientX - e.currentTarget.getBoundingClientRect().left) / bw));
                    void placeSample(t.id, file, at);
                  }}>
                  <Clips track={t} proposed={(changed.has(t.id) && notesDiffer(wasSong?.tracks.find((w) => w.id === t.id), t)) || !!made?.tracks.includes(t.id)} bw={bw} perBar={perBar} songPath={songs.page?.path ?? ''} tempo={song.tempo} onOpen={(from, id) => openNotes(t.id, from, id)} actions={clipActions(t.id)} />
                </div>
                {t.takesShown && t.takes?.map((k) => (
                  <TakeLane key={k.id} track={t} take={k} bw={bw} beats={total} tempo={song.tempo} songPath={songs.page?.path ?? ''}
                    hearing={hearing?.track === t.id && hearing.take === k.id}
                    onHear={() => setHearing((h) => (h?.track === t.id && h.take === k.id ? null : { track: t.id, take: k.id }))}
                    onRename={(name) => setTrack(t.id, (v) => renameTake(v, k.id, name))}
                    onRemove={() => { if (hearing?.take === k.id) setHearing(null); setTrack(t.id, (v) => removeTake(v, k.id)); }}
                    onComp={(from, to) => setTrack(t.id, (v) => { compFrom(v, k.id, from, to, song.tempo); })} />
                ))}
                {showAuto && lanesOf(t).map((lane, k, all) => {
                  const off = t.autoOff?.includes(lane.name);
                  const was = t.auto?.[lane.name] ?? [];
                  const id = `${t.id} ${lane.name}`;
                  return <Fragment key={lane.name}>
                    <div className="studio-auto-head" data-off={off || undefined}>
                      <button type="button" className="studio-auto-name" aria-haspopup="menu" title="Choose the setting this line moves" aria-label={`${t.name} automation: ${lane.label}`}
                        onClick={(e) => { e.stopPropagation(); const r = e.currentTarget.getBoundingClientRect(); setMenu({ x: r.left, y: r.bottom, label: `${t.name} automation`, items: autoChoices(t, song.returns).map((c) => ({ label: `${c.label}${t.auto?.[c.name]?.length ? ' •' : ''}`, checked: c.name === lane.name, run: () => showLanes(t.id, c.name === lane.name ? all.map((l) => l.name) : all.filter((l) => l.name !== c.name).map((l) => (l.name === lane.name ? c.name : l.name))) })) }); }}>{lane.label}</button>
                      {off && <button type="button" className="studio-auto-off" title="Moved by hand: it plays the hand's value. Re-enable the line" onClick={(e) => { e.stopPropagation(); setTrack(t.id, (x) => reEnable(x, lane.name)); }}>Re-enable</button>}
                      <span className="studio-auto-lines">
                        {k === all.length - 1 && <IconButton label={`Another line for ${t.name}`} title="Another line: see several settings of this track at once" icon={<Icon d={ICONS.addLine} />}
                          onClick={(e) => { e.stopPropagation(); const r = e.currentTarget.getBoundingClientRect(); setMenu({ x: r.left, y: r.bottom, label: `Another line for ${t.name}`, items: moreLines(t, all) }); }} />}
                        {all.length > 1 && <IconButton label={`Hide ${lane.label}`} title="Hide this line. It keeps playing" icon={<Icon d={ICONS.hideLine} />} onClick={(e) => { e.stopPropagation(); showLanes(t.id, all.filter((l) => l.name !== lane.name).map((l) => l.name)); }} />}
                      </span>
                    </div>
                    <AutomationLane className="studio-auto" label={lane.label} head={false} color={t.color} points={toLane(was, lane)} beats={total} pxPerBeat={bw} empty={laneEmpty(lane)} draw={draw} grid={laneGrid}
                      picked={lanePick?.lane === id ? lanePick : null} onPick={(p) => setLanePick(p && { lane: id, ...p })} onMenu={(at) => laneMenu(t, lane, at)}
                      format={lane.name === 'pan' ? (v) => panText(v * 2 - 1) : lane.kind ? (v) => effectText(lane.kind!, lane.setting!, lane.lo + v * (lane.hi - lane.lo)) : undefined}
                      onChange={(next) => setLane(t.id, lane, next, `auto:${t.id}:${lane.name}`)} />
                  </Fragment>;
                })}
              </div>
            ); })())}
            <div className="studio-add-row" {...deviceDrop(null)} title="Drop an instrument, sound or effect here for a new track">
              <Button kind="quiet" className="studio-add" icon={<Icon d="M10 4.5v11M4.5 10h11" />} onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); soundsMenu(r.left, r.bottom); }}>Add track</Button>
              <input ref={midiPicker} type="file" accept=".mid,.midi,audio/midi" hidden aria-hidden="true" data-midi-file onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void importMidi(f); }} />
              {song.tracks.length === 0 && <span className="studio-none">No tracks yet.</span>}
            </div>
            {song.tracks.length === 0 && (
              <div className="studio-start" role="group" aria-label="Start from a template">
                <p className="studio-none">Or start from a template, in {song.key}:</p>
                <div className="studio-templates">
                  {TEMPLATES.map((t) => <Button key={t.id} title={`${t.line}, in ${song.key}`} onClick={() => change((s) => { applyTemplate(s, t.id); })}>{t.name}</Button>)}
                </div>
                {ownTemplates.length > 0 && <>
                  <p className="studio-none">Or one of yours:</p>
                  <div className="studio-templates" role="group" aria-label="Your templates">
                    {ownTemplates.map((t) => <Button key={t.name} title="Your template: its tracks, devices, notes and mix. Right-click to delete it." onClick={() => change((s) => { applyOwnTemplate(s, t); }, 'template')}
                      onContextMenu={(e) => { e.preventDefault(); setMenu({ x: e.clientX, y: e.clientY, label: t.name, items: [{ label: 'Delete template', run: () => keepTemplates(deleteOwnTemplate(ownTemplates, t.name)) }] }); }}>{t.name}</Button>)}
                  </div>
                </>}
              </div>
            )}
            {/* Under the tracks, centred on what is in view however far the arrangement scrolls. */}
            <span className="studio-playhead" style={{ left: HEAD_W + beat * bw }} aria-hidden="true" />
          </div>
          {/* Under the tracks, outside them so the playhead never crosses it, centred on what is in view. */}
          {floatBar && <div className="studio-float" style={{ width: laneW + HEAD_W }}>{floatBar}</div>}
          </>}
        </div>
      </div>
      </PanelLayout>
      {exported && <UndoToast text={exported.text} progress={exported.progress}
        undoLabel={exported.kind === 'done' ? 'Show in folder' : 'Cancel'}
        onUndo={exported.kind === 'note' ? undefined : () => { if (exported.kind === 'done') void window.mobius?.songs?.showExports?.(); else exportStop.current?.abort(); setExported(null); }}
        onDismiss={() => setExported(null)} />}
      {stemsFor && (() => {
        const source = song.tracks.find((t) => t.id === stemsFor.track);
        const clip = source?.clips.find((c) => c.id === stemsFor.clip);
        if (!source || !clip?.audio) return null;
        const name = clip.name ?? source.name;
        const span = stretchOf(clip as ArrangeClip & { audio: ClipAudio }, song.tempo);
        return <StudioStems open clipName={name} songPath={songs.page?.path ?? ''} ask={{ file: clip.audio.file, ...span, name }}
          onClose={() => setStemsFor(null)}
          onDone={(stems: MadeStem[]) => { const at = stemsFor; setStemsFor(null); change((s) => { const ids = addStemTracks(s, at.track, at.clip, stems); if (ids[0]) setSelected(ids[0]); }, 'stems'); }} />;
      })()}
      {voiceFor && (() => {
        const source = song.tracks.find((t) => t.id === voiceFor.track);
        const clip = source?.clips.find((c) => c.id === voiceFor.clip);
        if (!source || !clip?.audio) return null;
        const span = stretchOf(clip as ArrangeClip & { audio: ClipAudio }, song.tempo);
        return <StudioVoice open clipName={clip.name ?? source.name} songPath={songs.page?.path ?? ''} take={{ file: clip.audio.file, ...span }}
          sources={voiceSources(song, voiceFor.track, voiceFor.clip)} onClose={() => setVoiceFor(null)}
          onDone={(file: string, voice: VoiceSource) => { const at = voiceFor; setVoiceFor(null); change((s) => { const id = addVoiceTrack(s, at.track, at.clip, file, voice.short); if (id) setSelected(id); }, 'voice'); }} />;
      })()}
      {singFor && (() => {
        const source = song.tracks.find((t) => t.id === singFor.track);
        const clip = source?.clips.find((c) => c.id === singFor.clip);
        if (!source || !clip || clip.audio) return null;
        return <StudioSing open clipKey={`${songs.page?.path ?? ''}#${singFor.track}/${singFor.clip}`} clipName={clip.name ?? source.name} songPath={songs.page?.path ?? ''}
          notes={singNotes(clip, song.tempo)} sources={voiceSources(song, singFor.track, singFor.clip)} onClose={() => setSingFor(null)}
          onDone={(file: string, name: string) => { const at = singFor; setSingFor(null); change((s) => { const id = addSungTrack(s, at.track, at.clip, file, name); if (id) setSelected(id); }, 'sing'); }} />;
      })()}
      {undoText && <UndoToast text={undoText} onUndo={() => { undo(); setUndoText(null); }} onDismiss={() => setUndoText(null)} />}
      {menu && createPortal(<ContextMenu x={menu.x} y={menu.y} label={menu.label} items={menu.items} onClose={() => setMenu(null)} />, document.body)}
    </section>
  );
}

