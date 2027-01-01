/** Samples, presets and plugins put on a track, by a press or a drop. */
import { barBeats, type Song, freshTrackId, nextColour, newEffect, freshEffectId } from '../song-format';
import type { DragEvent as ReactDragEvent } from 'react';
import { loadPeaks } from '../studio-wave';
import { sampleName, withFile } from '../StudioSample';
import { takeClip } from '../studio-engine';
import { dropLibraryItem, putInstrument, DEVICE_DRAG, LIBRARY_DRAG, libraryItem, readDeviceDrag, moveDevice } from '../studio-device-drops';
import type { LibraryItem } from '../studio-library';
import { makeClipOf, type MakeArrange, putPart, putRework } from '../studio-make';
import { recordOver } from '../studio-view';
import { type FoundPlugin, isInstrument, newPluginEffect, freshPluginId, newPluginInstrument, putPluginInstrument, PLUGIN_DRAG, draggedPlugin } from '../StudioPlugin';
import { apartId } from '../../../common/basics/apart-id';
import type { WithLaneActions } from './laneActions';

export function soundDrops(w: WithLaneActions) {
  const {
    songs, change, song, made, setMade, track, arrClip, range, view, perBar, beat, setSelected, setTrack,
  } = w;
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
      const count = t.clips.length + 1;
      const nextId = () => { const id = apartId('c', count, taken); taken.add(id); return id; };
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
  return {
    placeSample, tryMade, makeArrange, applySample, applyLibraryItem, applyPlugin, deviceDrop,
  };
}

export type WithSoundDrops = WithLaneActions & ReturnType<typeof soundDrops>;
