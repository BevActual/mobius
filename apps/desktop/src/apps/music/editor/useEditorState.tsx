/** What Music's editor keeps while a song is open: what is chosen, shown, playing and being recorded. */
import type { ExportFormat } from '../music-export';
import { parseSong, type SongNote, type ExpressionName, changedTracks } from '../song-format';
import { useMemo, useState, useRef, useCallback, useEffect } from 'react';
import { asHeardNow } from '../music-compare';
import type { MadeSong } from '@mobius/shared';
import type { SongAsk } from '../MusicSung';
import type { TimePiece } from '../music-time';
import type { ArmHeard, SessionPlayer, SessionPlaying, SessionQueued, Player } from '../music-engine';
import { Heard } from '../music-capture';
import type { PlayedLines, PlayedMove } from '../music-played-expression';
import { type OwnTemplate, readOwnTemplates, OWN_TEMPLATES_KEY } from '../music-templates';
import { type Picked, type Cycle, notesDiffer, soundChanges } from '../music-view';
import { KnobRecorder } from '../music-auto';
import type { RollFold } from '../music-fold';
import { useNoSide, useOneBar, type AutomationPoint } from '../../../ui';
import { useFileReview } from '../../../review/useFileReview';
import { useTurnFileChanged } from '../../../common/work/liveMarks';
import type { ContextMenuItem } from '../../../common/basics/ContextMenu';
import { COUNT_IN_KEY, savedExportFormat, KNOBS_KEY, type Gesture, HEAD_W } from './parts';
import { DESK_HEAD_W, DESK_HEAD_FULL_W, FULL_KEY, FOOT_KEY, ASIDE_KEY, kept, keptOn, footTabs, type Detail } from './deskParts';
import type { MusicEditorGiven } from './later';

export function useEditorState(w: MusicEditorGiven) {
  const {
    songs, review, working,
  } = w;
  const one = useOneBar();
  /** With the Desk on: the song takes the window, and the chosen track's sound stands at its foot (docs/reference/music-desk.md). */
  const noSide = useNoSide();
  /** The full set of tools in the bar and on the tracks, until it is put away again; kept on this computer. */
  const [full, setFullNow] = useState(() => kept(FULL_KEY) === '1');
  const setFull = useCallback((on: boolean) => { keptOn(FULL_KEY, on ? '1' : '0'); setFullNow(on); }, []);
  /** What stands open at the side instead of at the foot: the mixer, a track's devices. */
  const [aside, setAsideNow] = useState<{ mixer: boolean; device: boolean }>(() => { const v = kept(ASIDE_KEY) ?? ''; return { mixer: v.includes('mixer'), device: v.includes('device') }; });
  const setAside = useCallback((what: 'mixer' | 'device', on: boolean) => setAsideNow((was) => { const next = { ...was, [what]: on }; keptOn(ASIDE_KEY, [next.mixer && 'mixer', next.device && 'device'].filter(Boolean).join(' ')); return next; }), []);
  /** Speed and key is open, from the capsule or the song's name. */
  const [speedAsked, setSpeedAsked] = useState(false);
  const headW = noSide ? (full ? DESK_HEAD_FULL_W : DESK_HEAD_W) : HEAD_W;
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
  /** The section being named, by its place in the song. */
  const [naming, setNaming] = useState<number | null>(null);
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
  // The Generate panel (Live 12's generative tools, music-generate.ts), open over the notes editor.
  const [generating, setGenerating] = useState(false);
  const [transforming, setTransforming] = useState(false);
  const [made, setMade] = useState<{ before: string; who: string; tracks: string[]; /** A whole song, with every take made of it. */ song?: { takes: MadeSong[]; at: number; ask: SongAsk; bar: number } } | null>(null);
  const [wordsReveal, setWordsReveal] = useState(0);
  const [makeReveal, setMakeReveal] = useState(0);
  // Automation (A): a line under each track in the Arrange view, drawn with points.
  const [showAuto, setShowAuto] = useState(false);
  // The setting each track's automation lane shows, by track id (Volume when not chosen).
  const [autoLane, setAutoLane] = useState<Record<string, string[]>>({});
  /** Of a track's lines, the one being drawn, by track id; the others show thin behind it. */
  const [autoLine, setAutoLine] = useState<Record<string, string>>({});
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
  const [chips, setChips] = useState<HTMLElement | null>(null);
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
  /** The app's own width, for whether its play capsule fits in the bar. */
  const [pageW, setPageW] = useState(1200);
  // Whether the notes editor is open under the tracks; a double-click on a clip opens it.
  const [opened, setOpened] = useState(false);
  /** What the bottom area shows for the chosen track: its notes or its devices, and with the Desk on its main knobs or the mixer. */
  const [detail, setDetailNow] = useState<Detail>(() => { const was = kept(FOOT_KEY); return noSide ? (footTabs.find((t) => t.value === was)?.value ?? 'sound') : 'notes'; });
  const setDetail = useCallback((to: Detail | ((was: Detail) => Detail)) => setDetailNow((was) => { const next = typeof to === 'function' ? to(was) : to; if (noSide) keptOn(FOOT_KEY, next); return next; }), [noSide]);
  // Opening a track's notes or devices brings the Detail tab in front of the Mixer beside it.
  const [detailReveal, setDetailReveal] = useState(0);
  useEffect(() => { if (opened && !noSide) setDetailReveal((n) => n + 1); }, [opened, selected, detail, noSide]);
  // With the Desk on it is always there in Arrange, put away and brought back by the person; asked for, it comes back.
  const setEditing = useCallback((on: boolean) => { if (on && noSide) setDetailReveal((n) => n + 1); setOpened(on); }, [noSide]);
  /** The effect open in the Workbench, in place of the track's devices: on which track, and its id. */
  const [bench, setBench] = useState<{ track: string; fx: string } | null>(null);
  /** Which view of the song is shown: its clips (Session) or the song from start to end (Arrange). */
  const [view, setView] = useState<'session' | 'arrange'>('arrange');
  const editing = opened || (noSide && view === 'arrange');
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
      setPageW(el.clientWidth);
      setLaneW(Math.max(200, (el.querySelector<HTMLElement>('.studio-arrange')?.clientWidth ?? el.clientWidth) - headW - 34));
    };
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    const arrange = el.querySelector('.studio-arrange');
    if (arrange) ro.observe(arrange);
    measure();
    return () => ro.disconnect();
  }, [song !== null, headW]); // eslint-disable-line react-hooks/exhaustive-deps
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
  /** Listening to the song as it was before Mobius's change, or as it is. */
  const [comparing, setComparing] = useState<'before' | 'after'>('after');
  const earlier = useMemo(() => (song && wasSong ? asHeardNow(wasSong, song) : null), [song, wasSong]);
  /** The song that plays: the one on the page, or the one before Mobius's change while Before is chosen. */
  const sounding = comparing === 'before' && earlier && !working ? earlier : song;
  const past = sounding !== song;
  useEffect(() => { if (!wasSong || working) setComparing('after'); }, [wasSong, working]);
  const changed = useMemo(() => (!song || before === undefined ? new Set<string>() : changedTracks(wasSong, song)), [song, before, wasSong]);
  // A change Mobius made only to how a track sounds opens that track's devices, so the moved knobs are in view.
  const soundOnly = useMemo(() => {
    // With other tracks changed too, the song itself shows what moved where; Edit opens the devices.
    if (!song || !wasSong || changed.size !== 1) return null;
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
  }, [soundOnly]);
  return {
    one, noSide, pageW, speedAsked, setSpeedAsked, full, setFull, aside, setAside, headW, parsed, song, selected, setSelected, shownWith, setShownWith, focusOthers, setFocusOthers, chosenRows,
    setRows, picked, setPicked, wordRun, setWordRun, playing, setPlaying, loop, setLoop, range, setRange, naming,
    setNaming, loopDrag, lastZonePress, menu, setMenu, click, setClick, beat, setBeat, timePiece, setTimePiece,
    recording, setRecording, heardInput, setHeardInput, audioArms, setAudioArms, counts, setCounts, counting,
    following, beatW, takeKeys, midiKey, midiMove, heardNotes, heardKeys, heardCount, setHeardCount, playingBeat,
    chosenTrack, hear, unhear, take, passNotes, passOf, passNo, passBeat, tickPass, passTrack, endPass, hearing,
    setHearing, finishKey, finishAll, recordCycle, grid, setGrid, drumView, setDrumView, stepOct, setStepOct, stepBar,
    setStepBar, drawLength, setDrawLength, exportFormat, setExportFormat, ownTemplates, setOwnTemplates, draw, setDraw,
    generating, setGenerating, transforming, setTransforming, made, setMade, wordsReveal, setWordsReveal, makeReveal,
    setMakeReveal, showAuto, setShowAuto, autoLane, setAutoLane, autoLine, setAutoLine, lanePick, setLanePick,
    laneCopy, setLaneCopy, knobs, setKnobs, knobTake, knobNow, letGo, laneKey, envLane, setEnvLane, exprLane,
    setExprLane, showExpr, setShowExpr, freezing, setFreezing, stemsFor, setStemsFor, voiceFor, setVoiceFor, singFor,
    setSingFor, zoom, setZoom, fold, setFold, gesture, gestureRef, setGesture, lastPress, box, setBox, arrangeEl,
    scrollX, setScrollX, velDrag, setVelDrag, page, editorH, editorEl, setEditorEl, chips, setChips, laneW, editing,
    setEditing, detail, setDetail, detailReveal, bench, setBench, view, setView, clipAt, setClipAt, openClip,
    setOpenClip, rollFrom, rollAsked, setRollAsked, session, sessionNow, setSessionNow, undoText, setUndoText,
    exporting, setExporting, finishing, setFinishing, exported, setExported, midiPicker, exportStop, setTick, player,
    mixSource, mixerReveal, setMixerReveal, grooveReveal, setGrooveReveal, sceneTempo, setSceneTempo, roll, inner,
    copied, history, file, before, keep, discard, wasSong, comparing, setComparing, earlier, sounding, past, changed,
    proposedKeys,
  };
}

export type WithEditorState = MusicEditorGiven & ReturnType<typeof useEditorState>;
