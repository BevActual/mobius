/** People made in the game: a kind keeps who they are (3D's person, scene-people.ts), and their model is made from that. */
import type { MoveName } from '../3d/scene-character';
import type { Person } from '../3d/scene-people';
import { changeKind, type Game, type Kind, type Patch, type Texts } from './play-format';
import { modelKind } from './play-model';

/** What someone made in 3D can do in a game: more than they do in their scene, for what the game may ask of them. */
export const BRINGS: readonly MoveName[] = ['stand', 'walk', 'run', 'jump', 'punch', 'sword', 'roll', 'push', 'talk', 'sit', 'wave', 'dance', 'fall'];

/** The file of someone's model is named after all they are: whoever is changed has another one, and going back finds the old one. */
export function fileOf(person: unknown): string {
  let a = 0x811c9dc5, b = 0x1505;
  for (const c of JSON.stringify(person)) { a = Math.imul(a ^ c.charCodeAt(0), 0x01000193) >>> 0; b = (Math.imul(b, 33) + c.charCodeAt(0)) >>> 0; }
  return `models/person-${a.toString(36)}${b.toString(36)}.glb`;
}
/** The kinds whose people were written, by Mobius or by hand, and whose model is not theirs yet. */
export const unmade = (texts: Texts): string[] => Object.keys(texts).flatMap((file) => {
  const kind = /^kinds\/(.+)\.json$/.exec(file)?.[1];
  if (!kind || !texts[file]!.includes('"person"')) return [];
  try { const look = (JSON.parse(texts[file]!) as Kind).look; return look?.person && look.model !== fileOf(look.person) ? [kind] : []; } catch { return []; }
});

/** Someone as the game has them: what is written of their kind, and their model. */
export interface MadePerson { file: string; bytes: Uint8Array; look: NonNullable<Kind['look']>; body: NonNullable<Kind['body']>; reach: number }
/** One after the other: three at once would hold three whole people in memory. */
let before: Promise<unknown> = Promise.resolve();
export const makePerson = (given: unknown, name: string): Promise<MadePerson> => {
  const made = before.then(() => make(given, name));
  before = made.catch(() => null);
  return made;
};
async function make(given: unknown, name: string): Promise<MadePerson> {
  const [{ sceneGlb }, { parseScene }, { peopleIn, readPerson }] = await Promise.all([import('../3d/scene-give'), import('../3d/scene-format'), import('../3d/scene-people')]), person = readPerson(given);
  if (!person) throw new Error(`${name} is not written as a person.`);
  const scene = JSON.stringify({ version: 1, objects: [], characters: [{ name, person }] });
  // Their hair grows on the head itself, so that is fetched before the scene is read.
  await peopleIn(scene);
  const doc = parseScene(scene);
  const made = modelKind({ kinds: new Map() } as unknown as Game, name, await sceneGlb('', doc, name, undefined, { moves: BRINGS }), []), kind = JSON.parse(made.patch[`kinds/${made.kind}.json`]!) as Kind, file = fileOf(given);
  return { file, bytes: made.bytes, look: { way: 'relaxed', ...kind.look, person: given as Person, model: file }, body: kind.body!, reach: made.reach };
}
/** A kind is someone now; what else it is stays. */
export const isNow = (texts: Texts, kind: string, made: MadePerson): Patch => changeKind(texts, kind, (k) => {
  const { does: _, ...was } = k.look ?? {};
  k.look = { ...was, ...made.look, ...(was.way ? { way: was.way } : null) };
  k.body = { as: 'stays', ...k.body, solid: made.body.solid };
});
