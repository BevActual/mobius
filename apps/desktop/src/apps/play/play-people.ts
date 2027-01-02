/** People made in the game: a kind keeps who they are (3D's person, scene-people.ts), and their model is made from that. */
import type { MoveName } from '../3d/scene-character';
import { changeKind, type Kind, type Patch, type Texts } from './play-format';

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
let before: Promise<unknown> = Promise.resolve(), waiting = 0, maker: Worker | null = null;
export const makePerson = (given: unknown, name: string): Promise<MadePerson> => {
  waiting += 1;
  const made = before.then(() => aside(given, name));
  before = made.catch(() => null).then(() => {
    waiting -= 1;
    // What it holds of people is a lot to keep for nobody.
    if (!waiting) { maker?.terminate(); maker = null; }
  });
  return made;
};
/** They take seconds to make, in which the window would stand still: so it is done beside it, and in it only where that cannot be. */
async function aside(given: unknown, name: string): Promise<MadePerson> {
  try { maker ??= typeof Worker === 'undefined' ? null : new Worker(new URL('./play-people.worker.ts', import.meta.url), { type: 'module' }); } catch { maker = null; }
  const worker = maker;
  if (!worker) return (await import('./play-person')).make(given, name);
  return new Promise((done, no) => {
    worker.onmessage = (e: MessageEvent<{ made: MadePerson } | { wrong: string }>) => { if ('made' in e.data) done(e.data.made); else no(new Error(e.data.wrong)); };
    // One that could not begin at all.
    worker.onerror = () => { worker.terminate(); maker = null; import('./play-person').then((p) => p.make(given, name)).then(done, no); };
    worker.postMessage({ given, name });
  });
}
/** A kind is someone now; what else it is stays. */
export const isNow = (texts: Texts, kind: string, made: MadePerson): Patch => changeKind(texts, kind, (k) => {
  const { does: _, ...was } = k.look ?? {};
  k.look = { ...was, ...made.look, ...(was.way ? { way: was.way } : null) };
  k.body = { as: 'stays', ...k.body, solid: made.body.solid };
});
