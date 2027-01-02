/** Keeps the engine at the song as it is, listens for keys, and measures how loud it is. */
import { trackNotes, keyPitches, type Instrument, freshTrackId, nextColour, instrumentName as playedName, meterOf, barBeats } from '../song-format';
import { useEffect, useRef, useState, useMemo } from 'react';
import { useLoudness } from '../MusicSections';
import { trackChange, mainStretches } from '../music-compare';
import { loudest, heights } from '../music-sections';
import { useHanded } from '../../../common/between/useHanded';
import { type Way, takeWay } from '../music-start';
import { newInstrumentDevice } from '../device-format';
import type { MadeSong } from '@mobius/shared';
import { type SongAsk, useSongMaker } from '../MusicSung';
import { isEmpty } from '../song-made';
import { forEngine } from '../music-takes';
import { engineReady, loadSong, play, pressKey } from '../music-engine';
import { foldedRows } from '../music-fold';
import { useKeyboardClaim } from '../../../ui';
import { afterPaint } from '../../../ui/frame';
import { MELODY_TOP, MELODY_BOTTOM, EMPTY_TOP, ROW_H, ROLL_BEAT_W, ADD_TRACK } from './parts';
import type { WithRecordingInputs } from './useRecordingInputs';

/** Whether Space on `t` plays the song: anywhere on its page and in the bar over it, but not where words are typed, a box is ticked or a menu is open. */
const spacePlays = (t: HTMLElement | null): boolean => {
  if (!t || t.isContentEditable || t.matches('input:not([type="range"]), textarea, select') || t.closest('[role="menu"], [role="dialog"], [role="listbox"]')) return false;
  return t.closest('.studio-page') !== null || t.closest('.one-bar')?.closest('.app')?.querySelector('.studio-page[data-desk]') != null;
};

export function useSongInEngine(w: WithRecordingInputs) {
  const {
    sounding, hearing, songs, past, stop, setBeat, setSelected, setShownWith, setPicked, setRows, setRange, setClipAt,
    setMade, view, selected, session, playing, cycleFor, playedAs, heard, player, click, working, page, start, seek,
    redo, undo, song, openClip, fold, rollFrom, zoom, roll, editorEl, detail, rollAsked, change, setUndoText,
    heardKeys, unhear, finishKey, finishAll, made, earlier, wasSong, changed,
  } = w;
  // Waits for the engine to open, so a song read before it is ready still reaches it.
  useEffect(() => { if (!sounding) return; const now = forEngine(sounding, hearing), path = songs.page?.path ?? null; void engineReady().then(() => loadSong(now, path)); }, [songs.text, hearing, past]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { stop(); setBeat(0); setSelected(null); setShownWith([]); setPicked(new Set()); setRows(new Set()); setRange(null); setClipAt(null); setMade(null); }, [songs.page?.path, stop]);
  // Each view plays its own way, so switching stops what is playing.
  useEffect(() => { stop(); setBeat(0); setClipAt(null); setPicked(new Set()); }, [view, stop]);
  useEffect(() => { setPicked(new Set()); }, [selected]);
  // What is heard follows what is shown. A change to the notes, sounds or effects goes into what is playing, so a part
  // Mobius adds (or Try another) comes in on time; a change of tempo, length, loop or click restarts from where it is.
  useEffect(() => {
    if (session.current && sounding) { session.current.update(sounding); return; }
    if (!playing || !sounding) return;
    const cycle = cycleFor(sounding);
    const how = playedAs(sounding, cycle);
    if (how === heard.current && player.current?.update) { player.current.update(sounding); return; }
    heard.current = how;
    const b = player.current?.beat() ?? 0;
    player.current?.stop();
    player.current = play(sounding, b, cycle, click);
  }, [songs.text, cycleFor, click, past]); // eslint-disable-line react-hooks/exhaustive-deps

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
  const tookSpace = useRef(false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      // Just opened, the keyboard is still on nothing, or on the song's own row or tab at the left: Space plays from there too.
      if (e.key === ' ' && t && (t === document.body || t.classList.contains('stage') || t.closest('[aria-current="page"], .work-tab-name[aria-selected="true"]')) && document.querySelector('.studio-page')?.checkVisibility()) { e.preventDefault(); if (playing) stop(); else start(); return; }
      // On a button Space plays too, in the bar over the song as well: Enter is what presses it.
      if (e.key === ' ' && !e.ctrlKey && !e.metaKey && !e.altKey && spacePlays(t)) { e.preventDefault(); tookSpace.current = true; if (e.repeat) return; if (playing) stop(); else start(); return; }
      if (!t?.closest('.studio-page') || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName)) return;
      const mod = e.ctrlKey || e.metaKey;
      if (!t.isContentEditable && playKeys.current?.(e)) { e.preventDefault(); return; }
      if (pageKeys.current?.(e, t)) { e.preventDefault(); return; }
      if (e.key === 'Enter' && t.tagName !== 'BUTTON' && !mod) { e.preventDefault(); seek(0); } else if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); } else if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); }
    };
    // The click a button makes of Space on key-up is let go when Space played the song.
    const onUp = (e: KeyboardEvent) => { if (e.key !== ' ') return; const took = tookSpace.current; tookSpace.current = false; if (e.target instanceof HTMLElement && (took || e.target.closest('[aria-current="page"], .work-tab-name[aria-selected="true"]'))) e.preventDefault(); };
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
  // A song made on the first page to be hummed, played or put a sound in starts so, once it is open.
  const onWay = useRef<(way: Way) => void>(() => {});
  /** A tune being hummed: its track, until what was sung lands and its notes are heard. */
  const [humming, setHumming] = useState<{ track: string; at: 'arming' | 'singing' } | null>(null);
  const hum = useRef<() => void>(() => {});
  const openPath = song ? songs.page?.path : undefined;
  // A whole song from words: made while anything else is done here, then opened as tracks (song-made.ts).
  const songIn = useRef<(made: MadeSong, ask: SongAsk) => void>(() => undefined);
  // An empty song takes the made one's tempo and key; one with music in it asks for its own.
  const making = useSongMaker(openPath ?? null, () => (song && (made?.song ? made.song.bar > 0 : !isEmpty(song)) ? { tempo: song.tempo, key: song.key, signature: meterOf(song) } : {}), (got, ask) => songIn.current(got, ask));
  useEffect(() => { setHumming(null); const way = openPath ? takeWay() : null; if (way) onWay.current(way); }, [openPath]);
  // Sounds from another app ("Use in…"), each on a track of its own.
  useHanded('studio', openPath, !!song, ({ files }) => { for (const file of files) onWay.current({ kind: 'sound', file }); });
  useEffect(() => { hum.current(); });
  // Sections are drawn with how loud the song is through them, and with a change to look over, how loud it was.
  const [loudNow, loudFresh] = useLoudness(openPath, song, playing || view === 'session');
  const [loudWas] = useLoudness(openPath && earlier ? `${openPath}#before` : undefined, earlier, playing || view === 'session' || !loudFresh, openPath);
  const loudTop = Math.max(loudNow ? loudest(loudNow) : -60, earlier && loudWas ? loudest(loudWas) : -60);
  const songShape = useMemo(() => loudNow && heights(loudNow, loudTop), [loudNow, loudTop]);
  const wasShape = useMemo(() => loudWas && heights(loudWas, loudTop), [loudWas, loudTop]);
  /** What Mobius changed track by track, in place: marked in Arrange until it is kept or discarded. */
  const marks = useMemo(() => {
    if (!song || !wasSong || !changed.size || working) return [];
    const bar = barBeats(song);
    return song.tracks.filter((t) => changed.has(t.id)).map((t) => trackChange(wasSong.tracks.find((w) => w.id === t.id), t, bar, song.bars * bar));
  }, [song, wasSong, changed, working]);
  const markedStretches = useMemo(() => mainStretches(marks, song ? song.bars * barBeats(song) : 0), [marks, song]);
  return {
    pageKeys, playKeys, keyboard, setKeyboard, keyOctave, setKeyOctave, keyVelocity, setKeyVelocity, held, setHeld,
    pressed, onWay, humming, setHumming, hum, openPath, songIn, making, songShape, wasShape, marks, markedStretches,
  };
}

export type WithSongInEngine = WithRecordingInputs & ReturnType<typeof useSongInEngine>;
