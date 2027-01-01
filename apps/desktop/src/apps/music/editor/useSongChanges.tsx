/** Changing the song: undo and redo, and a control learned from a MIDI device. */
import { type Song, writeSong } from '../song-format';
import { useCallback, useState, useRef, useEffect } from 'react';
import { addMapping, applyControl } from '../studio-midimap';
import { followKey } from '../midi-effects';
import { usePluginList, usePlugins, pluginEffects, instrumentKey } from '../StudioPlugin';
import { onCommand } from '../../../common/basics/commands';
import type { WithEditorState } from './useEditorState';

export function useSongChanges(w: WithEditorState) {
  const {
    songs, history, song, setComparing, knobNow, knobTake, take, setAutoLane, setTick, setPicked,
  } = w;
 // eslint-disable-line react-hooks/exhaustive-deps
  const path = songs.page?.path ?? '';
  const steps = history.current.get(path) ?? { undo: [], redo: [], tag: '', at: 0 };
  history.current.set(path, steps);

  /** A change to the song, kept for undo; quick changes of one kind (typing a name) undo together. */
  const change = useCallback((fn: (s: Song) => void, tag = '') => {
    if (!song) return;
    const next = structuredClone(song);
    fn(next);
    // A change is made to the song as it is, so that is what is heard again.
    setComparing('after');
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
  return {
    steps, change, midiLearning, setMidiLearning, lastControl, pluginList, undo, redo,
  };
}

export type WithSongChanges = WithEditorState & ReturnType<typeof useSongChanges>;
