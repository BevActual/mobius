// What StudioEditor is given, and what one part of it needs from a part that comes after.
import type { Track } from '../song-format';
import type { AutoChoice } from '../studio-auto';
import type { PanelSpec } from '../../../ui';
import type { NotesState } from '../../../common/library/useNotes';
import type { Dispatch, SetStateAction } from 'react';

export interface StudioEditorGiven {
  songs: NotesState;
  review: { conversation: string } | null | undefined;
  working: boolean;
  listPanels: readonly PanelSpec[];
  onServices: (() => void) | undefined;
}

/** Filled once every part has run, so it is only read by what happens after: a press, a key, an effect. */
export interface Later {
  track: Track | null;
  inputTrouble: (need?: Track) => boolean;
  setKeyboard: Dispatch<SetStateAction<boolean>>;
  flatten: (trackId: string) => void;
  unfreeze: (trackId: string) => void;
  lanesOf: (t: Track) => AutoChoice[];
  lineOf: (t: Track) => string;
  importMidi: (file: File) => Promise<void>;
}
