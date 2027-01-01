import { useEffect, useRef } from 'react';
import { BAR_ICONS as I, barIcon, OneBarEnd, OneBarTools, OneTool, type BarTool, type MenuEntry } from '../../ui';

/**
 * Music's tools in the one-row bar (docs/design/guide.md, The top bar): Add makes a track, the transport stays put, and
 * the two places to work in, Session and Arrange, are words to switch between. What each has of its own follows. Where the
 * song is, its tempo, the metronome, meter and key stand over the tracks (`studio-over`); exporting is at the end.
 */
export type StudioView = 'session' | 'arrange';
export const SONG_ICONS = {
  play: <svg viewBox="0 0 20 20" aria-hidden="true"><path fill="currentColor" d="M6.500 4.200v11.600L15.800 10z" /></svg>,
  pause: <svg viewBox="0 0 20 20" aria-hidden="true"><path fill="currentColor" d="M6 4.500h2.800v11H6zM11.200 4.500H14v11h-2.800z" /></svg>,
  stop: <svg viewBox="0 0 20 20" aria-hidden="true"><rect x="5.500" y="5.500" width="9" height="9" rx="1" fill="currentColor" /></svg>,
  record: <svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="4.800" fill="currentColor" /></svg>,
  loop: barIcon('M4 9V8a3 3 0 0 1 3-3h8l-2.200-2.200M16 11v1a3 3 0 0 1-3 3H5l2.200 2.200'),
  metronome: barIcon('M8 3.500h4l3 13H5zM10 12l4.500-7M6 12.500h8'),
  automation: barIcon('M3.500 14.500l4-6 4 3 5-7', <><circle cx="7.500" cy="8.500" r="1.300" /><circle cx="11.500" cy="11.500" r="1.300" /></>),
  capture: barIcon('M4 7V5a1 1 0 0 1 1-1h2M13 4h2a1 1 0 0 1 1 1v2M16 13v2a1 1 0 0 1-1 1h-2M7 16H5a1 1 0 0 1-1-1v-2M7.500 12.500v-3M10 12.500v-5M12.500 12.500v-2'),
  sessionRecord: barIcon('', <><rect x="3.500" y="3.500" width="13" height="13" rx="2.500" /><circle cx="10" cy="10" r="3" /></>),
  keys: barIcon('M7.500 5.500v5M10 10.500v4M12.500 5.500v5', <rect x="3.500" y="5.500" width="13" height="9" rx="1" />),
  finish: barIcon('M3.500 14.500c2-6 3-6 4.500-3s2.500 1 3.500-3M14.500 3v5M12 5.500h5M14.500 12v3M13 13.500h3'),
  mixer: barIcon('M5 4v12M10 4v12M15 4v12M3.500 12h3M8.500 7h3M13.500 10h3'),
};
const row = (t: BarTool): MenuEntry => ({ label: t.name ?? t.label, icon: t.icon, run: t.run!, ...(t.disabled ? { disabled: true } : {}), ...(t.pressed === undefined ? {} : { checked: t.pressed }) });

export function StudioBar({ view, onView, overView, add, transport, automation, capture, sessionRecord, keyboard, onMixer, finish, finishing, share, exporting, more }: {
  view: StudioView;
  onView: (view: StudioView) => void;
  /** A clip is dragged over a view's name: whether that is one this app drags. That view opens, to drop it there. */
  overView: (e: DragEvent) => boolean;
  add: readonly MenuEntry[];
  transport: { playing: boolean; onPlay: () => void; onStop: () => void; recording: boolean; onRecord: (() => void) | null; loop: boolean; onLoop: () => void; metronome: boolean; onMetronome: () => void };
  automation: { on: boolean; toggle: () => void };
  capture: { ready: boolean; run: () => void };
  sessionRecord: { on: boolean; title: string; run: () => void };
  keyboard: { on: boolean; title: string; toggle: () => void };
  onMixer: () => void;
  /** Building a song from the loop, balancing it and finishing it. */
  finish: readonly MenuEntry[]; finishing: boolean;
  share: readonly MenuEntry[];
  exporting: boolean;
  /** What is found with Ctrl+K besides. */
  more: readonly MenuEntry[];
}) {
  const t = transport;
  const fixed: BarTool[] = [
    { label: 'Play', name: t.playing ? 'Pause' : 'Play', title: `${t.playing ? 'Pause' : 'Play'} (Space)`, icon: t.playing ? SONG_ICONS.pause : SONG_ICONS.play, run: t.onPlay },
    { label: 'Stop', title: 'Stop (Enter)', icon: SONG_ICONS.stop, run: t.onStop },
    { label: 'Record', title: 'Record (F9)', icon: SONG_ICONS.record, pressed: t.recording, disabled: !t.onRecord, run: t.onRecord ?? (() => undefined) },
  ];
  const loop: BarTool[] = [{ label: 'Loop', title: 'Loop (L)', icon: SONG_ICONS.loop, pressed: t.loop, run: t.onLoop }];
  // The metronome stands beside the tempo, over the tracks; Ctrl+K finds it here too.
  const metronome: BarTool = { label: 'Metronome', icon: SONG_ICONS.metronome, pressed: t.metronome, run: t.onMetronome };
  const own: BarTool[] = view === 'arrange'
    ? [{ label: 'Automation', title: automation.on ? 'Hide automation (A)' : 'Automation: a line under each track for its volume, pan or sends (A)', icon: SONG_ICONS.automation, pressed: automation.on, run: automation.toggle }]
    : [{ label: 'Session record', title: sessionRecord.title, icon: SONG_ICONS.sessionRecord, pressed: sessionRecord.on, run: sessionRecord.run }];
  const playing: BarTool[] = [
    { label: 'Capture', title: 'Capture (Shift+F9): turn what you just played on the chosen track into a clip, even if you weren’t recording', icon: SONG_ICONS.capture, disabled: !capture.ready, run: capture.run },
    { label: 'Computer keyboard', title: keyboard.title, icon: SONG_ICONS.keys, pressed: keyboard.on, run: keyboard.toggle },
  ];
  const mixer: BarTool[] = [{ label: 'Mixer', title: 'Mixer: a strip per track, with meters (Ctrl+Alt+M)', icon: SONG_ICONS.mixer, run: onMixer },
    { label: 'Finish the song', title: finishing ? 'Listening to the song…' : 'Finish the song: build it from a loop, balance the tracks, make it loud enough', icon: SONG_ICONS.finish, disabled: finishing, menu: finish }];
  const now = useRef({ view, onView, overView });
  now.current = { view, onView, overView };
  useEffect(() => {
    const over = (e: DragEvent) => {
      const word = e.target instanceof Element ? e.target.closest('.one-modes [role="radio"]')?.textContent : null;
      if (!word || !now.current.overView(e)) return;
      const to: StudioView | null = word === 'Session' ? 'session' : word === 'Arrange' ? 'arrange' : null;
      if (to && to !== now.current.view) now.current.onView(to);
    };
    document.addEventListener('dragover', over);
    return () => document.removeEventListener('dragover', over);
  }, []);
  return <>
    <OneBarTools app="studio" add={add} fixed={fixed}
      modes={{ label: 'View', now: view, items: [{ id: 'session', label: 'Session', title: 'Session: clips to launch and try against each other (Alt+1)' }, { id: 'arrange', label: 'Arrange', title: 'Arrange: the song from start to end (Alt+2)' }], choose: (id) => onView(id as StudioView) }}
      groups={[own, loop, playing, mixer]}
      tools={[{ label: 'Music', entries: [...fixed, ...loop, metronome, ...own, ...playing, mixer[0]!].map(row) }, { label: 'Finish the song', entries: finish }, { label: 'View', entries: [{ label: 'Session', checked: view === 'session', run: () => onView('session') }, { label: 'Arrange', checked: view === 'arrange', run: () => onView('arrange') }] }, { label: 'Song', entries: more }, { label: 'Export', entries: share }]} />
    <OneBarEnd last><OneTool align="end" tool={{ label: 'Export', title: exporting ? 'Exporting…' : 'Export: the song, every track on its own, or MIDI', icon: I.share, disabled: exporting, menu: share }} /></OneBarEnd>
  </>;
}
