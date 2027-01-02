import './music-desk.css';
import { useEffect, useRef } from 'react';
import { BAR_ICONS as I, barIcon, IconButton, OneBarEnd, OneBarTools, OneTool, Popover, Switch, ToolbarControls, type BarTool, type MenuEntry } from '../../ui';
import { COMPUTER_KEYS } from './MusicFoot';
import { SONG_ICONS } from './MusicBar';
import { COUNT_IN_KEY } from './editor/parts';
import { keptOn } from './editor/deskParts';
import type { WithEditorPanels } from './editor/editorPanels';
import { meterOf } from './song-format';
import { tempoAt } from './music-tempo';

/**
 * Music's bar with the Desk on (docs/design/looks 123): Add, playing it live and the full set of tools at the left, and in
 * the middle one capsule that plays, records, and says where the song is, how fast it goes and in what key. The rest is
 * under the song's name, at the foot beside the sound it is about, and with Ctrl+K.
 */
const ICON = {
  start: <svg viewBox="0 0 20 20" aria-hidden="true"><path fill="currentColor" d="M5 5h1.800v10H5zM15.500 5v10L7.500 10z" /></svg>,
  live: barIcon('', <><rect x="3.5" y="3.500" width="5.500" height="5.500" rx="1.500" /><rect x="11" y="3.500" width="5.500" height="5.500" rx="1.500" /><rect x="3.500" y="11" width="5.500" height="5.500" rx="1.500" /><path d="M12.200 11.500v4.500l4-2.250z" /></>),
  tools: barIcon('M3.500 6.500h7M14.500 6.500h2M3.500 13.500h2M9.500 13.500h7', <><circle cx="12.500" cy="6.500" r="1.900" /><circle cx="7.500" cy="13.500" r="1.900" /></>),
  split: barIcon('M7.500 7.600l8 5.400M7.500 12.400l8-5.400', <><circle cx="5.800" cy="6.500" r="2" /><circle cx="5.800" cy="13.500" r="2" /></>),
  note: barIcon('M8 14V4.500l7-1.500v9.500', <><circle cx="6" cy="14" r="2" /><circle cx="13" cy="12.500" r="2" /></>),
};
const row = (t: BarTool): MenuEntry => ({ label: t.name ?? t.label, icon: t.icon, run: t.run!, ...(t.disabled ? { disabled: true } : {}), ...(t.pressed === undefined ? {} : { checked: t.pressed }) });

/** The room the capsule wants in the bar beside the tools: with less, it floats over the song's foot instead. */
const ROOM = { plain: 860, full: 1160 };

export const capsuleFloats = (w: WithEditorPanels) => w.pageW < (w.full ? ROOM.full : ROOM.plain);

const recording = (w: WithEditorPanels): BarTool => ({ label: 'Record', icon: SONG_ICONS.record, pressed: w.view === 'session' ? w.jamming : w.recording, disabled: w.view !== 'session' && !w.track, run: w.view === 'session' ? w.recordJam : w.record });
const capturing = (w: WithEditorPanels): BarTool => ({ label: 'Capture', title: 'Capture (Shift+F9): turn what you just played on the chosen track into a clip, even if you weren’t recording', icon: SONG_ICONS.capture, disabled: !w.track || !w.heardNotes.current.has(w.track.id), run: w.capture });

export function MusicDeskBar({ w, overView }: { w: WithEditorPanels; /** A clip is dragged over Play it live: whether that is one this app drags. */ overView: (e: DragEvent) => boolean }) {
  const { view, setView, full, setFull, trackAdds, setMenu, browserTemplates, startFromTemplate, shellPanels, playOrStop, stopOrRewind, track, loop, setLoop, click, setClick, showAuto, setShowAuto, sessionTake, sessionRecord, sessionRecordTitle,
    keyboard, keyboardTitle, toggleKeyboard, aside, setEditing, setDetail, setMixerReveal, finishEntries, exportEntries, exporting, exportWav, stepLocator, setLocator, beat, clipActions, setSpeedAsked } = w;
  const live = view === 'session';
  const mixer = () => { if (aside.mixer) setMixerReveal((n) => n + 1); else { setEditing(true); setDetail('mixer'); } };
  const clipHere = track?.clips.find((c) => beat > c.start + 1e-6 && beat < c.start + c.length - 1e-6);
  const recordTool = recording(w), captureTool = capturing(w);
  const playIt: BarTool = { label: 'Play it live', title: live ? 'Back to the song from start to end (Alt+2)' : 'Play it live: clips to launch and try against each other (Alt+1)', icon: ICON.live, pressed: live, run: () => setView(live ? 'arrange' : 'session') };
  const allTools: BarTool = { label: 'All tools', title: full ? 'Only the tools used most' : 'All tools: automation, splitting, the mixer, and each track’s volume, mute and solo', icon: ICON.tools, pressed: full, run: () => setFull(!full) };
  const automation: BarTool = { label: 'Automation', title: showAuto ? 'Hide automation (A)' : 'Automation: a line under each track for its volume, pan or sends (A)', icon: SONG_ICONS.automation, pressed: showAuto, run: () => setShowAuto((a) => !a) };
  const split: BarTool = { label: 'Split at playhead', title: 'Split the chosen track’s clip at the playhead', icon: ICON.split, disabled: !clipHere || !!track?.frozen, run: () => { if (track && clipHere) clipActions(track.id).onKey(clipHere.id, 'split'); } };
  const looped: BarTool = { label: 'Loop', title: 'Loop (L)', icon: SONG_ICONS.loop, pressed: loop, run: () => setLoop((l) => !l) };
  const session: BarTool = { label: 'Session record', title: sessionRecordTitle, icon: SONG_ICONS.sessionRecord, pressed: !!sessionTake, run: sessionRecord };
  const keys: BarTool = { label: 'Computer keyboard', title: keyboardTitle, icon: COMPUTER_KEYS, pressed: keyboard, run: toggleKeyboard };
  const metronome: BarTool = { label: 'Metronome', icon: SONG_ICONS.metronome, pressed: click, run: () => setClick((c) => !c) };
  const mixerTool: BarTool = { label: 'Mixer', title: 'Mixer: a strip per track, with meters (Ctrl+Alt+M)', icon: SONG_ICONS.mixer, run: mixer };
  const now = useRef({ view, setView, overView });
  now.current = { view, setView, overView };
  useEffect(() => {
    // A clip held over Play it live opens the other view, to drop it there (Live 12, 7.5).
    let at = 0;
    const over = (e: DragEvent) => {
      if (!(e.target instanceof Element) || !e.target.closest('.one-tool[aria-label="Play it live"]') || !now.current.overView(e)) return;
      if (e.timeStamp - at > 900) now.current.setView(now.current.view === 'session' ? 'arrange' : 'session');
      at = e.timeStamp;
    };
    document.addEventListener('dragover', over);
    return () => document.removeEventListener('dragover', over);
  }, []);
  const sections: MenuEntry[] = [{ label: 'Previous section', run: () => stepLocator(true) }, { label: 'Start a section here', run: () => setLocator(Math.floor(beat)) }, { label: 'Next section', run: () => stepLocator(false) }];
  const floats = capsuleFloats(w);
  /** The templates, listed where Add's own menu was; the song open now stays as it is. */
  const fromTemplate = () => {
    const at = document.querySelector('.one-bar button[aria-label="Add"], .one-tools button[aria-label="Add"]')?.getBoundingClientRect();
    setMenu({ x: at?.left ?? 120, y: (at?.bottom ?? 48) + 8, label: 'New song from a template', items: browserTemplates.map((t) => ({ label: t.name, run: () => startFromTemplate(t.id) })) });
  };
  return <>
    <OneBarTools app="studio"
      add={[{ label: 'Sounds and loops…', icon: ICON.note, run: () => shellPanels.current?.seek?.('library') }, ...trackAdds.map((e, i) => (i === 0 ? { ...e, separated: true } : e)), { label: 'New song from a template…', separated: true, run: fromTemplate }]}
      groups={[[playIt, allTools], full ? [...(live ? [session] : [automation, split]), looped, keys] : []]}
      name={[
        { label: 'Play it live', checked: live, run: () => setView('session') }, { label: 'Arrange it', checked: !live, run: () => setView('arrange') }, { label: 'Mix', run: mixer },
        { label: 'Speed and key…', separated: true, run: () => setSpeedAsked(true) }, { label: 'Show automation', checked: showAuto, run: () => setShowAuto((a) => !a) },
        { label: 'Save as audio', disabled: exporting || w.song.tracks.length === 0, run: () => void exportWav() },
      ]}
      tools={[{ label: 'Music', entries: [{ label: 'Play', icon: SONG_ICONS.play, run: playOrStop }, { label: 'Stop', icon: SONG_ICONS.stop, run: stopOrRewind }, ...[recordTool, looped, metronome, automation, split, session, captureTool, keys, mixerTool, allTools].map(row)] }, { label: 'Finish the song', entries: finishEntries },
        { label: 'View', entries: [{ label: 'Session', checked: live, run: () => setView('session') }, { label: 'Arrange', checked: !live, run: () => setView('arrange') }] }, { label: 'Song', entries: sections }, { label: 'Export', entries: exportEntries }]} />
    {!floats && <ToolbarControls label="Playing"><div className="one-bar-field studio-capsule-place" data-least={full ? 460 : 360}><MusicCapsule w={w} /></div></ToolbarControls>}
    <OneBarEnd last>
      {full && <OneTool align="end" tool={mixerTool} />}
      <OneTool align="end" tool={{ label: 'Export', title: exporting ? 'Exporting…' : 'Export: the song, every track on its own, or MIDI', icon: I.share, disabled: exporting, menu: exportEntries }} />
    </OneBarEnd>
  </>;
}

export function MusicCapsule({ w }: { w: WithEditorPanels }) {
  const { song, beat, view, playing, playOrStop, stopOrRewind, seek, pos, full, click, setClick, loop, setLoop, counts, setCounts, tempoField, meterField, keyField, tapTempo, speedAsked, setSpeedAsked, page } = w;
  const record = recording(w), capture = capturing(w), floating = capsuleFloats(w);
  const tempo = Math.round(view === 'arrange' ? tempoAt(song, beat) : song.tempo);
  const meter = meterOf(song).join('/');
  return (
    <div className="studio-capsule" role="group" aria-label="Playing" data-floating={floating || undefined}>
      <IconButton label="To the start" title="To the start" icon={ICON.start} onClick={() => { if (view === 'session') stopOrRewind(); else seek(0); }} />
      <button type="button" className="studio-capsule-play" aria-label={playing ? 'Pause' : 'Play'} title={`${playing ? 'Pause' : 'Play'} (Space)`} onPointerDown={(e) => e.preventDefault()} onClick={(e) => { if (e.detail) page.current?.focus({ preventScroll: true }); playOrStop(); }}>{playing ? SONG_ICONS.pause : SONG_ICONS.play}</button>
      <IconButton className="studio-capsule-record" label="Record" title="Record (F9)" pressed={record.pressed} disabled={record.disabled} icon={SONG_ICONS.record} onClick={record.run!} />
      {!capture.disabled && !record.pressed && <IconButton label="Capture" title={capture.title} icon={SONG_ICONS.capture} onClick={capture.run!} />}
      <span className="studio-capsule-at" role="status" aria-label="Position" title={pos.time}>{pos.bars.split('.').slice(0, 2).join('.')}</span>
      {full && <IconButton label="Metronome" title="Metronome (K)" pressed={click} icon={SONG_ICONS.metronome} onClick={() => setClick((c) => !c)} />}
      <Popover label="Speed and key" align="center" side={floating ? 'top' : 'bottom'} className="studio-speed" open={speedAsked} onOpenChange={setSpeedAsked}
        trigger={<button type="button" className="studio-capsule-set" title="Speed and key">{tempo} bpm, {full ? `${meter}, ` : ''}{song.key}</button>}>
        <div className="studio-speed-rows">
          <div className="studio-speed-row"><span>Speed</span><span>{tempoField}{tapTempo}</span></div>
          <div className="studio-speed-row"><span>Beats in a bar</span><span>{meterField}</span></div>
          <div className="studio-speed-row"><span>Key</span><span>{keyField}</span></div>
          <hr />
          <Switch label="Metronome" checked={click} onChange={() => setClick((c) => !c)} />
          <Switch label="Count in before recording" checked={counts} onChange={(on) => { keptOn(COUNT_IN_KEY, on ? '1' : '0'); setCounts(on); }} />
          <Switch label="Loop" checked={loop} onChange={setLoop} />
        </div>
      </Popover>
    </div>
  );
}
