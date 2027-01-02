/** Someone made from what is written of them: who they are becomes a model, with what it stands on and can do. */
import type { Person } from '../3d/scene-people';
import type { Game, Kind } from './play-format';
import { modelKind } from './play-model';
import { BRINGS, fileOf, type MadePerson } from './play-people';

export async function make(given: unknown, name: string): Promise<MadePerson> {
  const [{ sceneGlb }, { parseScene }, { peopleIn, readPerson }] = await Promise.all([import('../3d/scene-give'), import('../3d/scene-format'), import('../3d/scene-people')]), person = readPerson(given);
  if (!person) throw new Error(`${name} is not written as a person.`);
  const scene = JSON.stringify({ version: 1, objects: [], characters: [{ name, person }] });
  // Their hair grows on the head itself, so that is fetched before the scene is read.
  await peopleIn(scene);
  const doc = parseScene(scene);
  const made = modelKind({ kinds: new Map() } as unknown as Game, name, await sceneGlb('', doc, name, undefined, { moves: BRINGS }), []), kind = JSON.parse(made.patch[`kinds/${made.kind}.json`]!) as Kind, file = fileOf(given);
  return { file, bytes: made.bytes, look: { way: 'relaxed', ...kind.look, person: given as Person, model: file }, body: kind.body!, reach: made.reach };
}
