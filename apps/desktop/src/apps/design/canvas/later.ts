// What OpenDesign is given, and what one part of it needs from a part that comes after.
import type { NotesState } from '../../../common/library/useNotes';
import type { PanelSpec } from '../../../ui';
import type { DesignFrame } from '../design-format';
import type { Drag } from './parts';

export interface OpenDesignGiven {
  designs: NotesState;
  review: { conversation: string } | null | undefined;
  listPanels: readonly PanelSpec[];
  onOpenFile: ((path: string) => void) | undefined;
  onOpenInCode: ((file: string, text: string, design: string) => Promise<string | null>) | undefined;
  onAskMobius: ((label: string, prompt: string, images: string[]) => void) | undefined;
  onAll: () => void;
}

/** Filled once every part has run, so it is only read by what happens after: a press, a key, an effect. */
export interface Later {
  pictures: Record<string, string>;
  shownFrames: DesignFrame[];
  movePoint: (d: Extract<Drag, { kind: 'point'; }>) => void;
  createComponent: () => void;
  present: () => void;
  dropColour: () => void;
}
