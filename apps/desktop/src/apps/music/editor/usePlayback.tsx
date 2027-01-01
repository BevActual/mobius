/** Playing: the arrangement, the Session, Perform, and the takes made from them. */
import { type Song, barBeats, sceneCount, type SongNote, CLIP_BARS } from '../song-format';
import { useCallback, useRef, useState, useEffect } from 'react';
import { type SessionQueued, playSession, play, recordInput, engineReady, watchDevice, meterChain } from '../studio-engine';
import { type PadKind, type MoveAt, AT_REST } from '../studio-perform';
import { lastPhrase, PHRASE_GAP_BARS, capturedClip } from '../studio-capture';
import { type SessionTake, recordsIntoSlots, recordsAudio, startSessionTake, takeNote, finishSessionTake, sessionRecordTarget, recordsNotes } from '../studio-session-record';
import { withPlayed } from '../studio-played-expression';
import { type Jam, startJam, hearJam, writeJam } from '../studio-moves';
import { type Cycle, cycleOf, recordOver, followScroll } from '../studio-view';
import { apartId } from '../../../common/basics/apart-id';
import { HEAD_W } from './parts';
import type { WithSongChanges } from './useSongChanges';
import type { Later } from './later';

export function usePlayback(w: WithSongChanges, later: Later) {
  const {
    loop, range, session, recording, tickPass, beat, counting, finishAll, endPass, setRecording, player, setSessionNow,
    setPlaying, sounding, click, setBeat, following, playing, view, song, sessionNow, change, setExported, setClipAt,
    page, setSelected, selected, takeKeys, clipAt, heardNotes, playingBeat, setHeardCount, arrangeEl, beatW, bench,
    editing, detail,
  } = w;
  /** What the player goes round: the picked bars, the whole song, or nothing when Loop is off. */
  const cycleFor = useCallback((s: Song): Cycle | null => (loop ? (range ? cycleOf(range.a, range.b, s.bars, barBeats(s)) : { from: 0, to: s.bars * barBeats(s) }) : null), [loop, range]);
  /** A Session jam being recorded into Arrange (Live 12, 7.5); `endJam` lays it there. */
  const jam = useRef<Jam | null>(null);
  const [jamming, setJamming] = useState(false);
  const endJam = useRef<() => void>(() => {});
  /** Everything played in Session since its Play, recording or not, so it can still be put in Arrange afterwards; and
   *  whether it is there already. */
  const whole = useRef<Jam | null>(null);
  const [wholeEnd, setWholeEnd] = useState<number | null>(null);
  const [wholeKept, setWholeKept] = useState(false);
  const endWhole = useRef<() => void>(() => {});
  /** The pads held and where a finger is on Move, told to the engine as they change. */
  const hand = useRef<{ held: Set<PadKind>; at: MoveAt }>({ held: new Set(), at: AT_REST });
  const tellHand = () => { void window.mobius.music?.hand?.([...hand.current.held], hand.current.at.x, hand.current.at.y)?.catch(() => { /* Nothing plays yet. */ }); };
  const holdPad = (kind: PadKind, on: boolean) => {
    if (on) hand.current.held.add(kind); else if (!hand.current.held.delete(kind)) return;
    tellHand();
    if (session.current) whole.current?.played.pad(kind, on, session.current.beat());
  };
  const moveOver = (at: MoveAt | null) => {
    if (!at && hand.current.at === AT_REST) return;
    hand.current.at = at ?? AT_REST;
    tellHand();
    if (session.current) whole.current?.played.move(at, session.current.beat());
  };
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
    endWhole.current();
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
  const startSession = useCallback((launches: SessionQueued = {}, from: Song | null = sounding) => {
    if (!from) return;
    player.current?.stop(); player.current = null;
    session.current?.stop();
    session.current = playSession(from, click, launches);
    whole.current = startJam(from, {}, 0, Math.floor(arrangeBeat.current / barBeats(from) + 1e-9) * barBeats(from));
    setWholeEnd(null);
    setWholeKept(false);
    setBeat(0);
    setPlaying(true);
  }, [sounding, click]);
  /** What the playing song was started with that it cannot change while playing: a change to one of them restarts it. */
  const heard = useRef('');
  const playedAs = (s: Song, cycle: Cycle | null) => JSON.stringify([s.tempo, s.bars, cycle, click]);
  const startAt = useCallback((from: number) => {
    if (!sounding) return;
    player.current?.stop();
    heard.current = playedAs(sounding, cycleFor(sounding));
    player.current = play(sounding, from >= sounding.bars * barBeats(sounding) ? 0 : from, cycleFor(sounding), click);
    following.current = true;
    setPlaying(true);
  }, [sounding, cycleFor, click]);
  // A few words being heard on their own: where the song stops after them, unless it was stopped or moved first.
  const hearEnd = useRef<number | null>(null);
  useEffect(() => {
    if (hearEnd.current === null) return;
    if (!playing) hearEnd.current = null;
    else if (beat >= hearEnd.current) { hearEnd.current = null; stop(); }
  }, [playing, beat, stop]);
  const start = useCallback(() => (view === 'session' ? startSession() : startAt(Math.floor(beat))), [view, startSession, startAt, beat]);
  // Where Arrange's playhead was last: a Session jam recorded into Arrange lands from its bar, as in Live.
  const arrangeBeat = useRef(0);
  useEffect(() => { if (view === 'arrange') arrangeBeat.current = beat; }, [view, beat]);
  // Each launch, start over and stop while a jam records.
  useEffect(() => { if (song && session.current) for (const j of [jam.current, whole.current]) if (j) hearJam(j, song, sessionNow.playing, beat); }, [sessionNow]); // eslint-disable-line react-hooks/exhaustive-deps
  endJam.current = () => {
    const j = jam.current;
    if (!j || !song) return;
    jam.current = null;
    setJamming(false);
    const at = session.current?.beat() ?? beat;
    hearJam(j, song, session.current?.playing() ?? {}, at);
    change((s) => { writeJam(s, j, at); });
    if (whole.current && whole.current.from >= j.from - 1e-6) setWholeKept(true);
  };
  endWhole.current = () => {
    const j = whole.current;
    if (!j || !song || !session.current) return;
    const at = session.current.beat();
    hearJam(j, song, session.current.playing(), at);
    for (const list of Object.values(j.parts)) for (const p of list) p.to ??= at;
    setWholeEnd(at);
  };
  const keepWhole = () => {
    const j = whole.current;
    if (!j || wholeEnd === null) return;
    change((s) => { writeJam(s, j, wholeEnd); });
    setWholeKept(true);
    setExported({ text: `What you played is in Arrange from bar ${Math.round(j.at / barBeats(song!)) + 1}.`, kind: 'note' });
  };
  /** Starts a take into slot `slot` of the armed track: a new clip there, launched (with the Session's clock started if
   *  need be), or an overdub of the clip it plays. The computer keyboard comes on to play it. */
  const beginTake = (slot: number, overdub: boolean) => {
    const { track, inputTrouble, setKeyboard } = later;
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
  // Record in an empty place of another track: that track is chosen first, and the take begins once it is.
  const recordNext = useRef<{ id: string; slot: number } | null>(null);
  const recordSlot = (id: string, slot: number) => { const { track } = later; if (track?.id === id) beginTake(slot, false); else { recordNext.current = { id, slot }; setSelected(id); } };
  useEffect(() => { const next = recordNext.current; recordNext.current = null; if (next && next.id === selected) beginTake(next.slot, false); }, [selected]); // eslint-disable-line react-hooks/exhaustive-deps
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
    const { track } = later;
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
        const id = apartId('c', t.clips.length + 1, taken);
        t.clips = [...t.clips, { id, start, length: bars * per, name, notes }];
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
    const { track } = later;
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
        const count = t.clips.length + 1;
        const nextId = () => { const id = apartId('c', count, taken); taken.add(id); return id; };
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
    jam.current = startJam(song, session.current?.playing() ?? {}, session.current?.beat() ?? 0, Math.floor(arrangeBeat.current / barBeats(song) + 1e-9) * barBeats(song), whole.current?.played);
    setJamming(true);
  };
  const seek = useCallback((to: number) => {
    setBeat(to);
    if (playing && sounding) { player.current?.stop(); heard.current = playedAs(sounding, cycleFor(sounding)); player.current = play(sounding, to, cycleFor(sounding), click); }
  }, [playing, sounding, cycleFor, click]);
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
  return {
    cycleFor, jamming, whole, wholeEnd, wholeKept, holdPad, moveOver, sessionTake, takeNow, slotTake, endTake,
    sceneRun, fireScene, stop, startSession, heard, playedAs, startAt, hearEnd, start, keepWhole, recordSlot,
    sessionRecord, slicesClip, capture, recordJam, seek,
  };
}

export type WithPlayback = WithSongChanges & ReturnType<typeof usePlayback>;
