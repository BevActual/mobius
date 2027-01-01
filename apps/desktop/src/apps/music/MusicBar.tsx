import { barIcon } from '../../ui';

/**
 * Music's tools in the one-row bar (docs/design/guide.md, The top bar): Add makes a track, the transport stays put, and
 * the two places to work in, Session and Arrange, are words to switch between. What each has of its own follows. Where the
 * song is, its tempo, the metronome, meter and key stand over the tracks (`studio-over`); exporting is at the end.
 */
export type MusicView = 'session' | 'arrange';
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
