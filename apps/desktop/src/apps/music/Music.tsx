import { createPortal } from 'react-dom';
import { meterOf, METRONOME_VOLUME, MAIN_VOLUME, heard as isHeard, instrumentName as playedName, type ArrangeClip, type ClipAudio, INSTRUMENT_NAMES, parseSong } from './song-format';
import { useRef, useState, useEffect, type CSSProperties, type ReactNode, useMemo } from 'react';
import { type SidebarWords, newItemIn } from '../../common/library/NotesSidebar';
import { MusicStart } from './MusicStart';
import { lineTint, LineShapes } from './MusicLines';
import { Sections } from './MusicSections';
import { moveSection } from './music-sections';
import { stretchOf, type MadeStem, addStemTracks } from './music-stems';
import { MusicStems } from './MusicStems';
import { MusicVoice } from './MusicVoice';
import { MusicSing } from './MusicSing';
import { SungArrivals } from './MusicSinger';
import { singNotes, addSungTrack } from './music-sing';
import { renameTake, removeTake, compFrom } from './music-takes';
import { voiceSources, type VoiceSource, addVoiceTrack } from './music-voice';
import { sampleName, SAMPLE_DRAG } from './MusicSample';
import { stoppedMeter } from './music-engine';
import { SessionGrid } from './MusicSession';
import { PerformStrip } from './MusicPerform';
import { moveName, dropMove } from './music-perform';
import { recordsNotes, recordsAudio } from './music-session-record';
import { previousLocator, nextLocator, moveLocator } from './music-locators';
import { CLIP_DRAG, moveSlot, consolidateToScene, placeInArrange } from './music-moves';
import { setSceneSetting } from './music-scenes';
import { groupRows } from './music-groups';
import { TEMPLATES, applyTemplate, applyOwnTemplate, deleteOwnTemplate } from './music-templates';
import { position, cycleOf, notesDiffer, panText, effectText } from './music-view';
import { tempoChanges, setTempoLine, tempoLine, TEMPO_MIN, TEMPO_MAX } from './music-tempo';
import { toLane, fromLane, autoChoices, reEnable, laneEmpty, override } from './music-auto';
import { playedBy, Mark, markOf } from './MusicMarks';
import { PanelLayout, ToolbarUndoFrom, ToolbarControls, ViewSwitch, ToolbarItem, Transport, IconButton, TOOL_ICONS, Menu, AutomationLane, Button, UndoToast, type PanelSpec, type PanelsOfApp, useToolbarTabs, AppSidebar, SidebarSearch, SidebarSection, SidebarRow, Confirm, Slider, useOneBarShell } from '../../ui';
import { SideNew } from '../../common/library/SideNew';
import { MusicBar, SONG_ICONS } from './MusicBar';
import { capsuleFloats, MusicCapsule, MusicDeskBar } from './MusicDesk';
import { statusText } from '../../common/library/notes-state';
import { timeLabel, weekdayLabel, dayLabel } from '../../common/time/dates';
import type { NotesState } from '../../common/library/useNotes';
import { ContextMenu } from '../../common/basics/ContextMenu';
import { Icon, ICONS, HEAD_W, COUNT_IN_KEY, KNOBS_KEY, SOUNDS, askToAddTrack } from './editor/parts';
import { Clips, TakeLane } from './editor/Clips';
import './music.css';
import { useEditorState } from './editor/useEditorState';
import { useSongChanges } from './editor/useSongChanges';
import { usePlayback } from './editor/usePlayback';
import { useRecordingInputs } from './editor/useRecordingInputs';
import { useSongInEngine } from './editor/useSongInEngine';
import { notesInView } from './editor/notesInView';
import { trackActions } from './editor/trackActions';
import { timelineActions } from './editor/timelineActions';
import { trackMenus } from './editor/trackMenus';
import { rollGestures } from './editor/rollGestures';
import { waitingChanges } from './editor/waitingChanges';
import { recordingKeys } from './editor/recordingKeys';
import { savingSong } from './editor/savingSong';
import { laneActions } from './editor/laneActions';
import { soundDrops } from './editor/soundDrops';
import { editorPanels } from './editor/editorPanels';
import type { Later } from './editor/later';

export const MUSIC_WORDS: SidebarWords = { app: 'Music', group: 'folder', groups: 'Folders', item: 'song', items: 'songs', about: 'Songs are kept as JSON files in your workspace: tracks of notes, which Mobius can read and write like a score, with recordings beside them.', defaultGroup: 'Songs' };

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

export function MusicSidebar({ songs, pin, changed }: { songs: NotesState; pin: ReactNode; changed?: ReadonlySet<string>; starts?: readonly import('../../common/library/SideNew').Start[]; onStart?: (prompt: string) => void }) {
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
      <SideNew item="song" onNew={() => newItemIn(songs, folder, MUSIC_WORDS.defaultGroup)} />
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
export function MusicSub({ songs }: { songs: NotesState }) {
  const parsed = useMemo(() => (songs.page ? parseSong(songs.text) : null), [songs.page, songs.text]);
  if (!parsed || !('song' in parsed)) return null;
  const song = parsed.song;
  return (
    <>
      {song.key}{' · '}<span className="note-status" role="status" data-status={songs.status}>{songs.message || statusText(songs.status)}</span>
    </>
  );
}

const ZOOMS = [1, 1.5, 2, 3, 4, 6];

/** The song's two views: its clips to launch and try against each other, and the song laid out from start to end. */
const VIEWS = [{ id: 'session', name: 'Session', keys: 'Alt+1' }, { id: 'arrange', name: 'Arrange', keys: 'Alt+2' }] as const;

/** The Song tempo lane's range, as the window's tempo field. */
const TEMPO_LANE = { lo: TEMPO_MIN, hi: TEMPO_MAX };

export { MusicDevice } from './editor/MusicDevice';

/** Keeps the frame's own list of Music's panels within reach, to open one from a menu; and opens the library when a song to make is asked for. */
function PanelsNow({ to, makeAsked }: { to: { current: PanelsOfApp | null }; makeAsked: number }) {
  const { panels } = useOneBarShell();
  to.current = panels;
  useEffect(() => { if (makeAsked && to.current?.panels.some((p) => p.id === 'library' && !p.shown)) to.current.toggle('library'); }, [makeAsked, to]);
  return null;
}

/** One song: transport, tracks laid out by bar, and the chosen track's notes on a piano roll to draw, move and stretch. */
export function MusicEditor({ songs, review, working = false, listPanels = [], onServices }: { /** Settings, AI services. */ onServices?: () => void; songs: NotesState; /** The app's list, from the frame: its left panel. */ listPanels?: readonly PanelSpec[]; review?: { conversation: string } | null; /** Mobius's turn is still running: its changes are marked as they come, and Keep waits for the end. */ working?: boolean }) {
  const later = {} as Later;
  const before1 = { songs, review, working, listPanels, onServices };
  const w1 = { ...before1, ...useEditorState(before1) };
  const w2 = { ...w1, ...useSongChanges(w1) };
  const w3 = { ...w2, ...usePlayback(w2, later) };
  const w4 = { ...w3, ...useRecordingInputs(w3) };
  const w5 = { ...w4, ...useSongInEngine(w4) };
  const {
    ownTemplates, song, parsed,
  } = w5;
  // Read through a ref by `PanelsNow`: the panels are made here, so asking for them here would draw this again and again.
  const shellPanels = useRef<PanelsOfApp | null>(null);
  // A short while for the last song to open before the page says none is open.
  const [settled, setSettled] = useState(false);
  useEffect(() => { const id = window.setTimeout(() => setSettled(true), 1500); return () => window.clearTimeout(id); }, []);

  if (!songs.page && songs.notebooks.some((n) => n.pages.length) && !songs.arrived && !settled) {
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
        <section className="studio-page studio-first-page" aria-label="Music">
          <MusicStart songs={songs} folder={MUSIC_WORDS.defaultGroup ?? 'Songs'} own={ownTemplates} />
        </section>
      </PanelLayout>
    );
  }
  if (!song) return <PanelLayout app="studio" panels={listPanels}><section className="studio-page empty" aria-label="Music"><p className="note-empty">This song could not be read ({parsed && 'error' in parsed ? parsed.error : 'unknown'}).</p></section></PanelLayout>;
  const before6 = { ...w5, song };
  const w6 = { ...before6, ...notesInView(before6) };
  const w7 = { ...w6, ...trackActions(w6, later) };
  const w8 = { ...w7, ...timelineActions(w7, later) };
  const w9 = { ...w8, ...trackMenus(w8) };
  const w10 = { ...w9, ...rollGestures(w9) };
  const w11 = { ...w10, ...waitingChanges(w10) };
  const w12 = { ...w11, ...recordingKeys(w11, later) };
  const w13 = { ...w12, ...savingSong(w12) };
  const w14 = { ...w13, ...laneActions(w13) };
  const w15 = { ...w14, ...soundDrops(w14) };
  const before16 = { ...w15, shellPanels };
  const w = { ...before16, ...editorPanels(before16) };
  Object.assign(later, w);
  const {
    page, editing, keyboard, keyOctave, keyVelocity, undo, redo, steps, one, view, setView, trackAdds, playing,
    playOrStop, stopOrRewind, jamming, recording, recordJam, track, record, loop, setLoop, click, setClick, showAuto,
    setShowAuto, heardNotes, capture, sessionTake, sessionRecordTitle, sessionRecord, keyboardTitle, toggleKeyboard,
    setMixerReveal, finishEntries, finishing, exportEntries, exporting, stepLocator, setLocator, beat, readouts,
    tapTempo, keysAt, format, heardCount, libraryPanel, detailPanel, mixerPanel, groovePanel, midiMapPanel, wordsPanel,
    arrangeEl, perBar, bw, following, setZoom, clipAt, sessionNow, setSelected, setClipAt, chooseClip, createClip,
    launch, launchScene, sceneTempo, setSceneTempo, change, stopAll, sceneMenu, putIdea, trackMenu, openDevice,
    setTrack, session, openPath, setSceneName, addScene, clipMenu, armedAudio, toggleArm, recordSlot, deviceDrop,
    floatBar, proposal, songCard, total, pos, onRulerDown, onRulerMove, loopDrag, lastZonePress, setMenu, range,
    setRange, timeCommand, timePiece, counts, setCounts, knobs, setKnobs, zoom, seek, cycle, loopWords, ticks,
    songShape, wasShape, markedStretches, sectionAt, naming, setNaming, goToSection, nameSection, sections,
    sectionMenu, addSectionMenu, sectionKey, marks, groupRow, chosenRows, chooseRow, inputMenu, heardInput, lanesOf,
    lineOf, setAutoLine, setLanePick, showLanes, moreLines, placeSample, changed, wasSong, made, openNotes,
    clipActions, draw, laneGrid, lanePick, laneMenu, setLane, laneW, setDraw, laneDo, hearing, setHearing, soundsMenu,
    midiPicker, importMidi, keepTemplates, whole, wholeEnd, wholeKept, holdPad, moveOver, keepWhole, exported,
    exportStop, setExported, stemsFor, setStemsFor, voiceFor, setVoiceFor, singFor, setSingFor, arriveSung, undoText,
    setUndoText, menu,
    noSide, full, headW, devicePanel,
  } = w;
  return (
    <section className="studio-page" aria-label="Music" ref={page} tabIndex={-1} data-editing={editing || undefined} data-desk={noSide || undefined} data-full={(noSide && full) || undefined}>
      {keyboard && <span className="studio-sr" role="status">{`Computer keyboard from C${keyOctave}, velocity ${keyVelocity}`}</span>}
      <ToolbarUndoFrom undo={undo} redo={redo} canUndo={steps.undo.length > 0} canRedo={steps.redo.length > 0} />
      {noSide && <PanelsNow to={shellPanels} makeAsked={w.makeReveal} />}
      {noSide ? <MusicDeskBar w={w} overView={(e) => Array.from(e.dataTransfer?.types ?? []).includes(CLIP_DRAG)} /> : one ? <MusicBar view={view} onView={setView} overView={(e) => Array.from(e.dataTransfer?.types ?? []).includes(CLIP_DRAG)} add={trackAdds}
        transport={{ playing, onPlay: playOrStop, onStop: stopOrRewind, recording: view === 'session' ? jamming : recording, onRecord: view === 'session' ? recordJam : track ? record : null, loop, onLoop: () => setLoop((l) => !l), metronome: click, onMetronome: () => setClick((c) => !c) }}
        automation={{ on: showAuto, toggle: () => setShowAuto((a) => !a) }} capture={{ ready: !!track && heardNotes.current.has(track.id), run: capture }}
        sessionRecord={{ on: !!sessionTake, title: sessionRecordTitle, run: sessionRecord }} keyboard={{ on: keyboard, title: keyboardTitle, toggle: toggleKeyboard }}
        onMixer={() => setMixerReveal((n) => n + 1)} finish={finishEntries} finishing={finishing} share={exportEntries} exporting={exporting}
        more={[{ label: 'Previous section', run: () => stepLocator(true) }, { label: 'Start a section here', run: () => setLocator(Math.floor(beat)) }, { label: 'Next section', run: () => stepLocator(false) }]} /> : <>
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
      <PanelLayout app="studio" panels={[...(noSide ? listPanels : []), libraryPanel, detailPanel, mixerPanel, groovePanel, midiMapPanel, wordsPanel, devicePanel].filter((p) => p !== null)}>
      <div className="studio-main">
        {!noSide && (one || (view === 'arrange' && song.tracks.length > 0)) && (
          <header className="studio-arrange-head" data-over={one || undefined}>
            {one ? <span className="studio-over-song">{readouts}{tapTempo}<IconButton label="Metronome" title="Metronome (K)" pressed={click} icon={SONG_ICONS.metronome} onClick={() => setClick((c) => !c)} />{keysAt}</span> : <h2 className="studio-arrange-title">Arrangement</h2>}
            {view === 'arrange' && song.tracks.length > 0 && <span className="studio-arrange-tools">
              {/* Live's locator controls: back to the one before, set one at the playhead, on to the next. */}
              <span className="studio-locator-tools" role="group" aria-label="Between sections">
                <IconButton label="Previous section" title="Jump to where the section before starts" disabled={!previousLocator(song.locators, beat, playing)} icon={<Icon d={ICONS.locPrev} />} onClick={() => stepLocator(true)} />
                <IconButton label="Start a section here" title="Start a section at the playhead" icon={<Icon d={ICONS.locSet} />} onClick={() => setLocator(Math.floor(beat))} />
                <IconButton label="Next section" title="Jump to where the next section starts" disabled={!nextLocator(song.locators, beat)} icon={<Icon d={ICONS.locNext} />} onClick={() => stepLocator(false)} />
              </span>
              <span className="studio-arrange-sum">{song.tracks.length} track{song.tracks.length === 1 ? '' : 's'} · {song.bars} bar{song.bars === 1 ? '' : 's'}</span>
            </span>}
          </header>
        )}
        <div ref={arrangeEl} className="studio-arrange" data-empty={song.tracks.length === 0 || undefined} style={{ ['--head' as string]: `${headW}px`, ['--bar' as string]: `${perBar * bw}px` }}
          onWheel={(e) => { if (!(e.ctrlKey || e.metaKey)) { following.current = false; return; } e.preventDefault(); setZoom((z) => ZOOMS[Math.max(0, Math.min(ZOOMS.length - 1, ZOOMS.indexOf(z) + (e.deltaY < 0 ? 1 : -1)))] ?? z); }}>
          {view === 'session' ? (<>
            <SessionGrid song={song} selected={track?.id ?? null} chosen={clipAt} playing={sessionNow.playing} queued={sessionNow.queued} beat={beat}
              onSelect={(id) => { setSelected(id); setClipAt(null); }} onChoose={chooseClip} onCreate={createClip} onLaunch={launch} onLaunchScene={launchScene} sceneTempo={sceneTempo} onSceneTempo={setSceneTempo} onSceneSetting={(slot, c) => change((s) => { setSceneSetting(s, slot, c); }, `scene-set:${slot}`)}
              onStopAll={stopAll} onSceneMenu={sceneMenu} onIdea={putIdea} onTrackMenu={trackMenu} onOpenSound={openDevice} onTrack={(id, fn, tag) => setTrack(id, fn, tag ? `${tag}:${id}` : '')} level={(id) => (playing ? session.current?.meter?.(id) : stoppedMeter(id)) ?? null} songPath={openPath} busy={playing} onSceneName={setSceneName} onAddScene={addScene} onClipMenu={clipMenu}
              onDropClip={(from, to, copy) => change((s) => { moveSlot(s, from, to, copy); })}
              armed={track && (recordsNotes(track) || (recordsAudio(track) && armedAudio.includes(track.id))) ? track.id : null} armedInputs={armedAudio} onArm={(id, several) => { toggleArm(id, several); setClipAt(null); }} take={sessionTake} onRecord={recordSlot} dropDevice={deviceDrop} />
            {floatBar && !noSide && <div className="studio-float" data-card={!!proposal || !!songCard || undefined}>{floatBar}</div>}
          </>) : <>
          <div className="studio-ruler-row">
            <div className="studio-ruler-head" />
            <div
              className="studio-ruler"
             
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
              { label: `Start a section at ${position(at, song.tempo, meterOf(song)).bars.split('.').slice(0, 2).join('.')}`, run: () => setLocator(at) },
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
            </div>
            {song.tracks.length > 0 && (!noSide || full || !!song.locators?.length) && <>
              <div className="studio-ruler-head" />
              <Sections song={song} perBar={perBar} bw={bw} shape={songShape} was={wasShape} changed={markedStretches} at={sectionAt} naming={naming} onNaming={setNaming} onJump={goToSection} onRename={nameSection}
                onMove={(i, before) => change((s) => { moveSection(s, i, before); })} onEdge={(i, to) => change((s) => { moveLocator(s, sections[i]!.from, to); })} onMenu={sectionMenu} onAdd={addSectionMenu} onKey={sectionKey} />
              <span className="studio-playhead studio-playhead-top" style={{ left: headW + beat * bw }} aria-hidden="true" />
            </>}
          </div>
          <div className="studio-tracks" role="list" aria-label="Tracks" data-comparing={marks.length > 0 || undefined} data-lines={showAuto || undefined} style={{ ['--rows' as string]: Math.max(1, groupRows(song).filter((r) => !r.hidden).length), ['--grid' as string]: `${ticks * perBar * bw}px` }}>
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
            {groupRows(song).map((row) => row.hidden ? null : row.kind === 'group' ? groupRow(row.group, row.depth) : (() => { const t = row.track; const n = song.tracks.indexOf(t); const mark = marks.find((m) => m.id === t.id); return (
              <div key={t.id} role="listitem" aria-label={t.name} tabIndex={-1} className="studio-track" data-changed={!!mark || undefined} style={{ '--tc': `var(--c-${t.color})`, '--depth': row.depth } as CSSProperties} aria-current={track?.id === t.id || undefined} data-lines={(showAuto && track?.id === t.id) || undefined} data-picked={(chosenRows.size > 1 && chosenRows.has(t.id)) || undefined} data-instrument={t.instrument} data-muted={!isHeard(song, t) || undefined} onClick={(e) => { setSelected(t.id); chooseRow(t.id, e); }}>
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
                  {noSide && full && <Slider className="studio-track-level" label={`${t.name} volume`} hideLabel hideValue value={t.volume} min={0} max={1} step={0.01} reset={0.8} format={(v) => `${Math.round(v * 100)}%`} onChange={(v) => setTrack(t.id, (x) => { x.volume = v; override(x, 'volume'); }, `volume:${t.id}`)} />}
                  {showAuto && track?.id === t.id && (
                    <div className="studio-lines" role="group" aria-label={`Lines of ${t.name}`} onDoubleClick={(e) => e.stopPropagation()}>
                      {lanesOf(t).map((lane, k, all) => {
                        const off = t.autoOff?.includes(lane.name), on = lane.name === lineOf(t);
                        return (
                          <div key={lane.name} className="studio-line" data-off={off || undefined} aria-current={on || undefined} style={{ ['--line-tint' as string]: lineTint(k, on) }}>
                            <button type="button" className="studio-line-name" aria-haspopup={on ? 'menu' : undefined} title={on ? 'Choose the setting this line moves' : 'Draw this line'} aria-label={`${t.name} automation: ${lane.label}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                if (!on) { setAutoLine((m) => ({ ...m, [t.id]: lane.name })); setLanePick(null); return; }
                                const r = e.currentTarget.getBoundingClientRect();
                                setMenu({ x: r.left, y: r.bottom, label: `${t.name} automation`, items: autoChoices(t, song.returns).map((c) => ({ label: `${c.label}${t.auto?.[c.name]?.length ? ' •' : ''}`, checked: c.name === lane.name, run: () => showLanes(t.id, c.name === lane.name ? all.map((l) => l.name) : all.filter((l) => l.name !== c.name).map((l) => (l.name === lane.name ? c.name : l.name)), c.name) })) });
                              }}>{lane.label}</button>
                            {off && <button type="button" className="studio-auto-off" title="Moved by hand: it plays the hand's value. Re-enable the line" onClick={(e) => { e.stopPropagation(); setTrack(t.id, (x) => reEnable(x, lane.name)); }}>Re-enable</button>}
                            {all.length > 1 && <IconButton label={`Hide ${lane.label}`} title="Hide this line. It keeps playing" icon={<Icon d={ICONS.hideLine} />} onClick={(e) => { e.stopPropagation(); showLanes(t.id, all.filter((l) => l.name !== lane.name).map((l) => l.name)); }} />}
                          </div>
                        );
                      })}
                      <button type="button" className="studio-line studio-line-more" aria-label={`Another line for ${t.name}`} title="Another line: see several settings of this track at once"
                        onClick={(e) => { e.stopPropagation(); const r = e.currentTarget.getBoundingClientRect(); setMenu({ x: r.left, y: r.bottom, label: `Another line for ${t.name}`, items: moreLines(t, lanesOf(t)) }); }}>Another line</button>
                    </div>
                  )}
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
                  <Clips track={t} lit={!!mark} proposed={(changed.has(t.id) && notesDiffer(wasSong?.tracks.find((w) => w.id === t.id), t)) || !!made?.tracks.includes(t.id)} bw={bw} perBar={perBar} songPath={songs.page?.path ?? ''} tempo={song.tempo} onOpen={(from, id) => openNotes(t.id, from, id)} actions={clipActions(t.id)} />
                  {mark?.stretches.map((s, k) => <span key={s.from} className="studio-changed" data-side={k === 0 && s.from * bw > mark.words.length * 7.5 + 40 ? 'before' : 'in'} style={{ left: s.from * bw, width: (s.to - s.from) * bw }}>{k === 0 && <span className="studio-changed-words">{mark.words}</span>}</span>)}
                  {showAuto && (track?.id === t.id || Object.values(t.auto ?? {}).some((l) => l.length)) && (() => {
                    const mine = track?.id === t.id, active = lineOf(t);
                    // The one being drawn goes over the others, with the points to take hold of.
                    return lanesOf(t).map((lane, k) => ({ lane, k, on: mine && lane.name === active })).sort((a, b) => Number(a.on) - Number(b.on)).map(({ lane, k, on }) => {
                      const id = `${t.id} ${lane.name}`;
                      return (
                        <div key={lane.name} className="studio-line-over" data-on={on || undefined} data-off={t.autoOff?.includes(lane.name) || undefined} style={{ ['--line-tint' as string]: lineTint(k, on) }}>
                          <AutomationLane className="studio-auto" label={lane.label} head={false} disabled={!on} points={toLane(t.auto?.[lane.name] ?? [], lane)} beats={total} pxPerBeat={bw} empty={laneEmpty(lane)} draw={on && draw} grid={laneGrid}
                            picked={lanePick?.lane === id ? lanePick : null} onPick={(p) => setLanePick(p && { lane: id, ...p })} onMenu={(at) => laneMenu(t, lane, at)}
                            format={lane.name === 'pan' ? (v) => panText(v * 2 - 1) : lane.kind ? (v) => effectText(lane.kind!, lane.setting!, lane.lo + v * (lane.hi - lane.lo)) : undefined}
                            onChange={(next) => setLane(t.id, lane, next, `auto:${t.id}:${lane.name}`)} />
                          {on && lanePick?.lane === id && <LineShapes left={Math.max(0, Math.min(lanePick.from * bw, laneW - 420))} draw={draw} onDraw={() => setDraw((d) => !d)}
                            onShape={(shape) => laneDo(t, lane, lanePick.from, lanePick.to).shape(shape)} />}
                        </div>
                      );
                    });
                  })()}
                </div>
                {t.takesShown && t.takes?.map((k) => (
                  <TakeLane key={k.id} track={t} take={k} bw={bw} beats={total} tempo={song.tempo} songPath={songs.page?.path ?? ''}
                    hearing={hearing?.track === t.id && hearing.take === k.id}
                    onHear={() => setHearing((h) => (h?.track === t.id && h.take === k.id ? null : { track: t.id, take: k.id }))}
                    onRename={(name) => setTrack(t.id, (v) => renameTake(v, k.id, name))}
                    onRemove={() => { if (hearing?.take === k.id) setHearing(null); setTrack(t.id, (v) => removeTake(v, k.id)); }}
                    onComp={(from, to) => setTrack(t.id, (v) => { compFrom(v, k.id, from, to, song.tempo); })} />
                ))}
              </div>
            ); })())}
            {/* What was played with the whole song in Session, on Main: each a block that can be taken out. */}
            {!!song.main?.moves?.length && (
              <div role="listitem" aria-label="Played on the whole song" className="studio-played-row">
                <span className="studio-played-head">Played on the whole song</span>
                <div className="studio-played-lane" style={{ width: total * bw }}>
                  {song.main.moves.map((m, i) => (
                    <button key={i} type="button" className="studio-played" style={{ left: m.start * bw, width: m.length * bw }} title={`${moveName(m)}: played in Session. Delete takes it out`} aria-label={`${moveName(m)} at ${position(m.start, song.tempo, meterOf(song)).bars}`}
                      onClick={(e) => { e.currentTarget.focus(); seek(Math.floor(m.start)); }}
                      onKeyDown={(e) => { if (e.key !== 'Delete' && e.key !== 'Backspace') return; e.preventDefault(); e.stopPropagation(); change((s) => { dropMove(s, i); }); }}
                      onContextMenu={(e) => { e.preventDefault(); setMenu({ x: e.clientX, y: e.clientY, label: moveName(m), items: [{ label: 'Delete', keys: 'Delete', run: () => change((s) => { dropMove(s, i); }) }, { label: 'Delete all of them', run: () => change((s) => { if (s.main) delete s.main.moves; }) }] }); }}>{moveName(m)}</button>
                  ))}
                </div>
              </div>
            )}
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
            <span className="studio-playhead" style={{ left: headW + beat * bw }} aria-hidden="true" />
          </div>
          {/* Under the tracks, outside them so the playhead never crosses it, centred on what is in view. */}
          {floatBar && !noSide && <div className="studio-float" data-card={!!proposal || !!songCard || undefined} style={proposal || songCard ? undefined : { width: laneW + HEAD_W }}>{floatBar}</div>}
          </>}
        </div>
        {/* What Mobius changed, over the song's top corner, wherever it is scrolled to. */}
        {floatBar && noSide && <div className="studio-float" data-over data-card={!!proposal || !!songCard || undefined}>{floatBar}</div>}
        {noSide && capsuleFloats(w) && <div className="studio-capsule-float"><MusicCapsule w={w} /></div>}
        {view === 'session' && !detailPanel && song.tracks.length > 0 && <PerformStrip song={song} jam={whole.current} beat={wholeEnd ?? beat} recording={jamming} playing={playing} kept={wholeKept}
          onHold={holdPad} onMove={moveOver} onKeep={keepWhole} onArrange={() => { seek(whole.current?.at ?? 0); setView('arrange'); }} />}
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
        return <MusicStems open clipName={name} songPath={songs.page?.path ?? ''} ask={{ file: clip.audio.file, ...span, name }}
          onClose={() => setStemsFor(null)}
          onDone={(stems: MadeStem[]) => { const at = stemsFor; setStemsFor(null); change((s) => { const ids = addStemTracks(s, at.track, at.clip, stems); if (ids[0]) setSelected(ids[0]); }, 'stems'); }} />;
      })()}
      {voiceFor && (() => {
        const source = song.tracks.find((t) => t.id === voiceFor.track);
        const clip = source?.clips.find((c) => c.id === voiceFor.clip);
        if (!source || !clip?.audio) return null;
        const span = stretchOf(clip as ArrangeClip & { audio: ClipAudio }, song.tempo);
        return <MusicVoice open clipName={clip.name ?? source.name} songPath={songs.page?.path ?? ''} take={{ file: clip.audio.file, ...span }}
          sources={voiceSources(song, voiceFor.track, voiceFor.clip)} onClose={() => setVoiceFor(null)}
          onDone={(file: string, voice: VoiceSource) => { const at = voiceFor; setVoiceFor(null); change((s) => { const id = addVoiceTrack(s, at.track, at.clip, file, voice.short); if (id) setSelected(id); }, 'voice'); }} />;
      })()}
      {singFor && (() => {
        const source = song.tracks.find((t) => t.id === singFor.track);
        const clip = source?.clips.find((c) => c.id === singFor.clip);
        if (!source || !clip || clip.audio) return null;
        return <MusicSing open clipKey={`${songs.page?.path ?? ''}#${singFor.track}/${singFor.clip}`} clipName={clip.name ?? source.name} songPath={songs.page?.path ?? ''}
          notes={singNotes(clip, song.tempo)} sources={voiceSources(song, singFor.track, singFor.clip)} onClose={() => setSingFor(null)}
          onDone={(file, name, sung) => { const at = singFor; setSingFor(null); change((s) => { const id = addSungTrack(s, at.track, at.clip, file, name, sung); if (id) setSelected(id); }, 'sing'); }} />;
      })()}
      <SungArrivals songPath={songs.page?.path ?? ''} onSung={arriveSung} />
      {undoText && <UndoToast text={undoText} onUndo={() => { undo(); setUndoText(null); }} onDismiss={() => setUndoText(null)} />}
      {menu && createPortal(<ContextMenu x={menu.x} y={menu.y} label={menu.label} items={menu.items} onClose={() => setMenu(null)} />, document.body)}
    </section>
  );
}
