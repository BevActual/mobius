/** What records: armed tracks, the input they hear, and a take that has arrived. */
import { type Track, barBeats } from '../song-format';
import { useEffect, useRef } from 'react';
import { forEngine, loopPasses, keepTake } from '../studio-takes';
import { engineReady, loadSong, armKeys, armInputs, onTake, takeClip } from '../studio-engine';
import { audioTakeClip } from '../studio-session-record';
import { recordOver } from '../studio-view';
import { apartId } from '../../../common/basics/apart-id';
import type { WithPlayback } from './usePlayback';

export function useRecordingInputs(w: WithPlayback) {
  const {
    song, selected, songs, session, hearing, audioArms, setHeardInput, setAudioArms, setSelected, setExported,
    heardInput, change, slotTake, recordCycle,
  } = w;
  const chosenAudio = song?.tracks.find((t) => t.id === selected)?.kind === 'audio';
  // The keyboard plays the chosen MIDI track; an audio track has no keys to play.
  const keysTarget = chosenAudio ? null : selected;
  useEffect(() => {
    // The engine has the song before a track is armed.
    const now = song, path = songs.page?.path ?? null;
    void engineReady().then(() => { if (now && !session.current) loadSong(forEngine(now, hearing), path); armKeys(keysTarget); });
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
    void engineReady().then(() => { if (now && !session.current) loadSong(forEngine(now, hearing), path); armInputs(armedAudio, setHeardInput); });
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
      const count = t.clips.length + 1;
      const nextId = () => { const id = apartId('c', count, taken); taken.add(id); return id; };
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
  return {
    armedAudio, toggleArm, inputTrouble,
  };
}

export type WithRecordingInputs = WithPlayback & ReturnType<typeof useRecordingInputs>;
