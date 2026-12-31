// What OpenScene is given, and what one part of it needs from a part that comes after.
import type { NotesState } from '../../../common/library/useNotes';
import type { PanelSpec } from '../../../ui';
import type { SceneObject, Vec3, SceneDoc } from '../scene-format';
import type { ViewName } from '../../cad/cad-view';
import type { RefObject } from 'react';

export interface OpenSceneGiven {
  scene: NotesState;
  listPanels: readonly PanelSpec[];
  onAsk: ((prompt: string) => void) | undefined;
  onAll: () => void;
  onServices: (() => void) | undefined;
}

/** Filled once every part has run, so it is only read by what happens after: a press, a key, an effect. */
export interface Later {
  following: RefObject<boolean>;
  frameNow: RefObject<(name?: ViewName | null, all?: boolean) => void>;
  shaped: (o: SceneObject) => boolean;
  elementAt: (clientX: number, clientY: number) => number | null;
  thingOf: (o: SceneObject, p: Vec3) => string | null;
  changeNow: RefObject<(fn: (d: SceneDoc) => void, drag?: string, joined?: boolean) => void>;
  showLight: () => void;
  makeFilm: (project?: string | null) => Promise<void>;
  savePicture: () => Promise<void>;
}
