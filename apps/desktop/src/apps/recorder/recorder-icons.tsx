import type { ReactNode } from 'react';
import type { RecordingKind } from '@mobius/shared';
import { barIcon } from '../../ui';
import type { MarkKind } from './markup';

/** Recorder's icons on the bar's 20-unit grid. */
export const RECORD = barIcon('M3 6.500A1.500 1.500 0 0 1 4.500 5h11A1.500 1.500 0 0 1 17 6.500v7a1.500 1.500 0 0 1-1.500 1.500h-11A1.500 1.500 0 0 1 3 13.500z', <circle cx="10" cy="10" r="2.600" fill="currentColor" stroke="none" />);
export const WINDOW = barIcon('M3.500 5.500A1 1 0 0 1 4.500 4.500h11a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1zM3.500 8h13');
export const PART = barIcon('M4 7.500V5a1 1 0 0 1 1-1h2.500M12.500 4H15a1 1 0 0 1 1 1v2.500M16 12.500V15a1 1 0 0 1-1 1h-2.500M7.500 16H5a1 1 0 0 1-1-1v-2.500');
/** A page that goes on below the window. */
export const PAGE = barIcon('M5 3.500h10v13H5zM7.500 6.500h5M7.500 9h5M10 11.500v3.300M8.300 13.300 10 15l1.700-1.700');
export const PIN = barIcon('M7.500 3.500h5l-.6 5 2.600 2.700v1.300h-9v-1.300L8.100 8.500zM10 12.500v4.500');
export const SPEAKER = barIcon('M4 8v4h2.500L10 15V5L6.500 8zM12.500 7.500a3.500 3.500 0 0 1 0 5M14.500 5.500a6.300 6.300 0 0 1 0 9');
export const KIND_ICONS: Record<RecordingKind, ReactNode> = {
  screen: barIcon('M3.500 5.500A1 1 0 0 1 4.500 4.500h11a1 1 0 0 1 1 1V12a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1zM7.500 16h5M10 13v3'),
  camera: barIcon('M3 7a1.500 1.500 0 0 1 1.500-1.500h6A1.500 1.500 0 0 1 12 7v6a1.500 1.500 0 0 1-1.500 1.500h-6A1.500 1.500 0 0 1 3 13zM12 9.500 17 6.500v7l-5-3'),
  voice: barIcon('M7.500 6a2.500 2.500 0 0 1 5 0v3.500a2.500 2.500 0 0 1-5 0zM5 9.500a5 5 0 0 0 10 0M10 14.500V17'),
  screenshot: barIcon('M3.500 7.500A1 1 0 0 1 4.500 6.500H6.500L7.700 4.700h4.600l1.200 1.800h2a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1z', <circle cx="10" cy="10.700" r="2.600" />),
};
export const MARK_ICONS: Record<MarkKind | 'select' | 'crop', ReactNode> = {
  select: barIcon('m5 3.500 10.500 6-4.700 1.300-2.300 4.300z'),
  arrow: barIcon('M4.500 15.500 15 5M8.500 5H15v6.500'),
  box: barIcon('M4 5.500h12v9H4z'),
  oval: barIcon('M10 5c3.600 0 6.500 2.200 6.500 5s-2.900 5-6.500 5-6.500-2.200-6.500-5S6.400 5 10 5z'),
  pen: barIcon('M3.500 14c2-6 4-8 5.500-7s-2.500 6-.5 7 3-5 5-4.500-.500 4 3 4'),
  highlight: barIcon('m11.500 4 4.500 4.500-6 6H5.500v-4.500zM4 17h12'),
  text: barIcon('M5 6.500V5h10v1.500M10 5v10.500M8 15.500h4'),
  step: barIcon('M8.800 8.200 10.400 7v6', <circle cx="10" cy="10" r="6.500" />),
  spotlight: barIcon('M3.500 5h13v10h-13z', <circle cx="10" cy="10" r="2.700" fill="currentColor" stroke="none" />),
  blur: barIcon('M4 4h4v4H4zM12 4h4v4h-4zM8 8h4v4H8zM4 12h4v4H4zM12 12h4v4h-4z'),
  crop: barIcon('M6 3v11h11M3 6h11v11'),
};
export const UNDO = barIcon('M7.500 4.500 4 8l3.500 3.500M4 8h7.500a4 4 0 0 1 0 8H8');
export const REDO = barIcon('M12.500 4.500 16 8l-3.500 3.500M16 8H8.500a4 4 0 0 0 0 8H12');
export const PLAY = <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M7 4.800v10.400L15.500 10Z" fill="currentColor" stroke="none" /></svg>;
export const PAUSE = <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M6.500 5h2.300v10H6.500zM11.200 5h2.300v10h-2.300z" fill="currentColor" stroke="none" /></svg>;
export const TICK = barIcon('m4.500 10.500 3.700 3.700 7.300-8');
export const STOP = <svg viewBox="0 0 20 20" aria-hidden="true"><rect x="5.500" y="5.500" width="9" height="9" rx="1.800" fill="currentColor" stroke="none" /></svg>;
