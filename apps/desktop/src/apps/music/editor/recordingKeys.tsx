/** Playing into the song: the computer keyboard, a MIDI keyboard, and humming. */
import { barBeats, freshTrackId, type Track, nextColour } from '../song-format';
import { loadPeaks } from '../music-wave';
import { openAtSong } from '../MusicMake';
import { keepNotesTake } from '../music-takes';
import { pressKey, previewOn, recordInput, countIn, importSample, takeClip } from '../music-engine';
import { takeNote } from '../music-session-record';
import { withPlayed, playedLines, hearMove } from '../music-played-expression';
import { nudgeKeyVelocity, keyboardDrum, keyboardPitch, recordedNote, addNote } from '../music-view';
import { DRUMS_UP, askToAddTrack } from './parts';
import type { WithWaitingChanges } from './waitingChanges';
import type { Later } from './later';

export function recordingKeys(w: WithWaitingChanges, later: Later) {
  const {
    chosenTrack, track, playingBeat, session, playing, player, playKeys, keyboard, setKeyOctave, setKeyVelocity, drums,
    keyOctave, selected, keyVelocity, pressed, setHeld, heardKeys, hear, recording, takeKeys, takeNow, finishKey, song,
    setClip, tickPass, cycleFor, perBar, setNotes, take, passNotes, passOf, passNo, midiKey, midiMove, finishAll,
    endPass, passTrack, knobNow, beat, knobTake, change, knobs, view, counting, letGo, armedAudio, setRecording,
    inputTrouble, recordCycle, passBeat, setKeyboard, page, start, counts, onWay, setMakeReveal, setSelected,
    setAudioArms, setHumming, songs, setExported, hum, humming, heardInput, freezing, convertClip,
  } = w;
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
  onWay.current = (way) => {
    const { importMidi } = later;
    if (way.kind === 'song') { openAtSong(); setMakeReveal((n) => n + 1); return; }
    if (way.kind === 'keys') { askToAddTrack('piano'); setKeyboard(true); page.current?.focus({ preventScroll: true }); return; }
    if (way.kind === 'sound' && /\.midi?$/i.test(way.file.name)) { void importMidi(way.file); return; }
    const id = freshTrackId(song);
    const audioTrack = (name: string, its = id): Track => ({ id: its, name: name.slice(0, 60), kind: 'audio', instrument: 'piano', volume: 0.8, pan: 0, muted: false, solo: false, color: nextColour(song.tracks), clips: [] });
    if (way.kind === 'hum') {
      change((s) => { s.tracks.push(audioTrack('Humming')); });
      setSelected(id);
      setAudioArms([id]);
      setHumming({ track: id, at: 'arming' });
      return;
    }
    const path = songs.page?.path;
    if (!path) return;
    setExported({ text: `Opening “${way.file.name}”…`, kind: 'busy' });
    void importSample(path, way.file).then(async (got) => {
      if (!('file' in got)) { setExported({ text: got.problem, kind: 'note' }); return; }
      const peaks = await loadPeaks(path, got.file), seconds = peaks ? (peaks.peaks.length * peaks.per) / peaks.rate : 2;
      change((s) => {
        // Several can come at once: each asks for its track's id when it is put in.
        const its = freshTrackId(s), t = audioTrack(way.file.name.replace(/\.[^.]+$/, '') || 'Sound', its);
        t.clips = [takeClip({ track: its, file: got.file, start: 0, offset: 0, seconds, lost: false }, s.tempo, 'c1')];
        s.bars = Math.max(s.bars, Math.ceil(t.clips[0]!.length / barBeats(s) - 1e-9));
        s.tracks.push(t);
        setSelected(its);
      });
      setExported(null);
    });
  };
  // Humming records as soon as its track hears the microphone, and its notes are found when what was sung lands.
  hum.current = () => {
    if (!humming) return;
    const t = song.tracks.find((x) => x.id === humming.track);
    if (humming.at === 'arming' && t && armedAudio.includes(t.id) && heardInput) {
      if (inputTrouble()) { setHumming(null); return; }
      setHumming({ track: t.id, at: 'singing' });
      setExported({ text: 'Hum your tune. Press Space when it is done.', kind: 'note' });
      record();
    } else if (humming.at === 'singing' && t?.clips[0]?.audio && !recording && !freezing) {
      setHumming(null);
      setAudioArms([]);
      void convertClip(t.id, t.clips[0].id, 'melody', true);
    }
  };
  return {
    record,
  };
}

export type WithRecordingKeys = WithWaitingChanges & ReturnType<typeof recordingKeys>;
