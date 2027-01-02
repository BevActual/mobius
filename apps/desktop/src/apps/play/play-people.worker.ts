/** Makes people beside the window, which stays quick meanwhile (play-people.ts). */
import { make } from './play-person';

// What it uses of 3D asks the window for a person's files only where there are none of ours, and there always are.
Object.assign(self, { window: self, mobius: {} });
self.onmessage = (e: MessageEvent<{ given: unknown; name: string }>) => void make(e.data.given, e.data.name).then(
  (made) => postMessage({ made }, { transfer: [made.bytes.buffer as ArrayBuffer] }),
  (wrong: unknown) => postMessage({ wrong: wrong instanceof Error ? wrong.message : 'They could not be made.' }),
);
