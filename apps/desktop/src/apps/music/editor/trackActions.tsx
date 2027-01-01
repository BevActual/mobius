/** What can be done with tracks, groups, clips and scenes. */
import { splitClip, cropClip, duplicateLoop } from '../studio-clip-edit';
import { INSTRUMENT_NAMES, type Track, freshTrackId, nextColour, type Sung, type ArrangeClip, type Tune, type Instrument, type SongNote, ownLength, type GroupTrack, type Clip, barBeats, sceneName, MAX_SCENES, newClipId, type Take, sceneCount } from '../song-format';
import { type LayerKind, layerTrack } from '../studio-pitch';
import { type Conversion, CONVERSIONS, converted } from '../studio-convert';
import { type SungNote, singNotes } from '../studio-sing';
import { putSung } from '../studio-singer';
import { swapComp } from '../studio-takes';
import { engineReady } from '../studio-engine';
import { ideaFor } from '../studio-ideas';
import { copyToSession, placeInArrange } from '../studio-moves';
import { addGroove, extractGroove } from '../studio-groove';
import { sceneSettingsOf, applyScene, sceneFollowAsk, sceneFollowTarget } from '../studio-scenes';
import { groupTracks, ungroup, deleteGroup, tracksIn } from '../studio-groups';
import { scaleClipLoop, duplicateClip as duplicateArrange, moveClip, resizeClip, setClipFades, toggleClipLoop } from '../studio-view';
import type { MenuEntry } from '../../../ui';
import { SOUNDS, askToAddTrack } from './parts';
import type { ClipActions } from './Clips';
import type { WithNotesInView } from './notesInView';
import type { Later } from './later';

export function trackActions(w: WithNotesInView, later: Later) {
  const {
    midiPicker, setMenu, change, setSelected, song, view, hearEnd, startAt, songs, freezing, setExported, setFreezing,
    selected, setUndoText, chosenRows, setRows, setClipAt, setOpenClip, setEditing, setDetail, rollFrom, setRollAsked,
    setPicked, takeNow, endTake, session, startSession, beat, sceneRun, sceneTempo, setSceneTempo, fireScene,
    sessionNow, clipAt, perBar, setSingFor, setStemsFor, setVoiceFor, setGrooveReveal,
  } = w;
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
  /** A sung clip's new take, in the song as it is by then. */
  const arriveSung = (trackId: string, clipId: string, sung: Sung, tag: string) => change((s) => putSung(s, trackId, clipId, sung), tag);
  /** The notes a sung clip was sung from, as they are now; null when that clip is gone. */
  const sungFrom = (clip: { sung: Sung }): SungNote[] | null => {
    const from = clip.sung.from && song?.tracks.find((t) => t.id === clip.sung.from!.track)?.clips.find((c) => c.id === clip.sung.from!.clip);
    return from && !from.audio && song ? singNotes(from, song.tempo) : null;
  };
  /** Plays the song over a stretch of a sung clip, then stops. */
  const hearSung = (clip: ArrangeClip, from: number, to: number) => {
    if (!song || view !== 'arrange') return;
    const beats = (s: number) => (s * song.tempo) / 60;
    hearEnd.current = clip.start + beats(to);
    startAt(clip.start + beats(from));
  };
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
  const addMelodyTrack = (id: string, clipId: string, instrument: Instrument, notes: SongNote[], alone = false) => change((s) => {
    const i = s.tracks.findIndex((x) => x.id === id);
    const take = s.tracks[i];
    const clip = take?.clips.find((c) => c.id === clipId);
    if (!take || !clip) return;
    const t: Track = { id: freshTrackId(s), name: `${take.name} ${INSTRUMENT_NAMES[instrument].toLowerCase()}`.slice(0, 60), instrument, volume: 0.8, pan: 0, muted: false, solo: false, color: nextColour(s.tracks),
      clips: [{ id: 'c1', start: clip.start, length: clip.length, name: `${clip.name ?? take.name} notes`.slice(0, 60), notes }] };
    s.tracks.splice(i + 1, 0, t);
    if (alone) take.muted = true;
    setSelected(t.id);
  });
  /** Convert Harmony / Melody to New MIDI Track (Live 12 manual, ch. 13): the notes heard in an audio clip, on a new
   *  piano or lead track after it, in a MIDI clip where the audio clip is. */
  const convertClip = async (trackId: string, clipId: string, kind: Conversion, hummed = false) => {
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
      addMelodyTrack(trackId, clipId, hummed ? 'piano' : how.instrument, notes, hummed);
      setExported(hummed ? { text: 'Your tune, as notes. The humming is kept, muted.', kind: 'note' } : null);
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
  /** An idea in an empty place, heard from the next bar (or at once, when nothing plays); pressed again from its menu,
   *  another one. */
  const putIdea = (id: string, slot: number) => {
    const t = song.tracks.find((x) => x.id === id);
    if (!t) return;
    const next = structuredClone(song), n = next.tracks.find((x) => x.id === id)!;
    const slots = [...(n.slots ?? [])];
    while (slots.length <= slot) slots.push(null);
    const made = ideaFor(song, t, slot, Math.floor(Math.random() * 1e6));
    slots[slot] = { ...made, name: slots[slot]?.name || made.name };
    n.slots = slots;
    change((s) => { const x = s.tracks.find((k) => k.id === id); if (x) x.slots = structuredClone(slots); }, `idea:${id}:${slot}:${Date.now()}`);
    setSelected(id);
    if (session.current) { session.current.update(next); session.current.launch(id, slot); } else startSession({ [id]: slot }, next);
  };
  const sceneMenu = (slot: number, x: number, y: number, rename: () => void) => setMenu({ x, y, label: `Scene ${sceneName(song, slot)}`, items: [
    { label: 'Launch', run: () => launchScene(slot) },
    { label: 'Rename', separated: true, run: () => window.setTimeout(rename, 0) },
    { label: sceneTempo ? 'Hide scene settings' : 'Tempo, time signature and what follows', run: () => setSceneTempo((v) => !v) },
  ] });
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
      if (frozenTrack?.frozen) { setMenu({ x, y, label: c.name ?? 'Clip', items: [{ label: 'Flatten track', disabled: !frozenTrack.frozen.seconds, run: () => later.flatten(trackId) }, { label: 'Unfreeze track', run: () => later.unfreeze(trackId) }] }); return; }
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
      ...(!c.audio && !t?.frozen ? [{ label: 'Try another idea here', run: () => putIdea(id, slot) }] : []),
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
  return {
    trackAdds, soundsMenu, setTrack, duplicateTrack, arriveSung, sungFrom, hearSung, addVoiceLayer, addMelodyTrack,
    convertClip, deleteTrack, setGroup, groupChosen, ungroupChosen, deleteGroupNamed, chooseRow, groupMenu, openNotes,
    openDevice, chooseClip, createClip, setClip, launch, launchScene, putIdea, sceneMenu, stopAll, deleteClip,
    duplicateClip, editClips, clipActions, clipMenu, setSceneName, addScene,
  };
}

export type WithTrackActions = WithNotesInView & ReturnType<typeof trackActions>;
