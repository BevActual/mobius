import type { NotesState } from './useNotes';
import { startPage } from './NotesSidebar';
import { createElement } from 'react';
import { PicturePreview, type Start } from './StartChoices';
import camera from '../../examples/rangefinder-camera.webp';
import gearbox from '../../examples/planetary-gearbox.webp';
import song from '../../examples/first-light.webp';
import house from '../../examples/house-above-the-bay.webp';
import clouds from '../../examples/above-the-clouds.webp';

/**
 * A finished piece of work in each app that makes something, to open where there is none yet: to look at, turn, play
 * and take apart. Opening one makes an ordinary file of the person's own. The work itself is read only then.
 */
export interface Example { id: string; name: string; /** A picture of it, 4 by 3. */ picture: string; content: () => Promise<string> }

const text = (file: Promise<{ default: string }>) => file.then((m) => m.default);

export const EXAMPLES = {
  scene: { id: 'camera', name: 'Rangefinder camera', picture: camera, content: () => text(import('../../examples/rangefinder-camera.json?raw')) },
  cad: { id: 'gearbox', name: 'Planetary gearbox', picture: gearbox, content: () => text(import('../../examples/planetary-gearbox.json?raw')) },
  studio: { id: 'first-light', name: 'First Light', picture: song, content: () => text(import('../../examples/first-light.json?raw')) },
  rooms: { id: 'house', name: 'House above the bay', picture: house, content: () => text(import('../../examples/house-above-the-bay.json?raw')) },
} as const satisfies Record<string, Example>;

/** What stands over an example where it is the only thing to start from. */
export const EXAMPLE_LABEL = 'Or open an example';

let opening: string | null = null;
/** Whether what opens now is the example `id`, asked once: it is shown at its best, not as something to work on. */
export function opensAsExample(id: string): boolean {
  const yes = opening === id;
  if (yes) opening = null;
  return yes;
}

/** The app's example as a thing to start from: a click makes it a file in the app's own list and opens it. */
export function exampleStart(app: keyof typeof EXAMPLES, notes: NotesState, folder: string): Start {
  const { id, name, picture, content } = EXAMPLES[app];
  return { id, name, preview: createElement(PicturePreview, { src: picture }), run: () => void content().then((text) => { opening = id; return startPage(notes, { id, name, title: name, content: text }, folder); }) };
}

/** Photo's: a photograph and what was done to it, so its adjustments can be looked through and changed. */
export const PHOTO_EXAMPLE = {
  name: 'Above the clouds',
  picture: clouds,
  async open(): Promise<{ file: File; edits: string }> {
    const [{ default: url }, edits] = await Promise.all([import('../../examples/above-the-clouds.jpg'), text(import('../../examples/above-the-clouds.edits.json?raw'))]);
    return { file: new File([await (await fetch(url)).blob()], 'Above the clouds.jpg', { type: 'image/jpeg' }), edits };
  },
};
