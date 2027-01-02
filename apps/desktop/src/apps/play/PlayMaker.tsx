/** The material maker of 3D, opened from a game: what it makes becomes a surface of the game's own. */
import { MaterialMaker } from '../3d/MaterialMaker';
import { madeName, readRecipe, type Recipe } from '../3d/scene-made';
import { ACROSS, madeFiles } from '../3d/scene-make';
import { freeName } from './play-format';
import { madeSurface, ownSurfaces } from './play-surfaces';

export interface Made { id: string; name: string; metres: number; /** Its pictures, by their files, as base64. */ pictures: Readonly<Record<string, string>>; recipe: string; was: string | null }
const base64 = (bytes: Uint8Array<ArrayBuffer>) => new Promise<string>((done, fail) => {
  const reader = new FileReader();
  reader.onload = () => done(String(reader.result).replace(/^[^,]*,/, ''));
  reader.onerror = () => fail(new Error('Its pictures could not be read.'));
  reader.readAsDataURL(new Blob([bytes]));
});
/** As many dots as those that come with Play: a game carries them wherever it goes. */
async function pictures(r: Recipe, id: string): Promise<Record<string, string>> {
  const all: Record<string, string> = {};
  for (const f of await madeFiles(r, ACROSS)) if (f.name.endsWith('.jpg')) all[`surfaces/${id}/${f.name}`] = await base64(f.bytes);
  return all;
}
/** The pictures of a recipe that lies in a game without them. */
export async function draw(texts: Readonly<Record<string, string>>, id: string): Promise<Record<string, string>> {
  const r = readRecipe(madeSurface(texts, id)?.made);
  if (!r) throw new Error(`What ${id} is made of could not be read.`);
  return pictures(r, id);
}
async function make(r: Recipe, was: string | null, taken: readonly string[]): Promise<Made> {
  const name = madeName(r), id = freeName(name, (n) => taken.some((f) => f.startsWith(`surfaces/${n}/`)));
  return { id, name, metres: r.metres, pictures: await pictures(r, id), was, recipe: `${JSON.stringify({ name, metres: r.metres, made: r, ...(was && { was }) }, null, 1)}\n` };
}

export default function PlayMaker({ texts, files, change, onUse, onSay, onClose }: { texts: Readonly<Record<string, string>>; /** All the game has. */ files: readonly string[]; /** The surface to change; null for a new one. */ change: string | null; onUse: (making: Promise<Made>, name: string) => void; /** Words on what it should be, for Mobius. */ onSay: ((words: string) => void) | undefined; onClose: () => void }) {
  const of = (id: string) => readRecipe(madeSurface(texts, id)?.made), start = change ? of(change) : null;
  return <MaterialMaker start={start} own={null} here={ownSurfaces(files, texts).flatMap((s) => of(s.id) ?? [])} home="Game" onUse={(r) => onUse(make(r, start && change, files), madeName(r))} onSay={onSay && ((words, now) => onSay(now ? `${words} (a surface for it like ${madeName(now).toLowerCase()})` : words))} onClose={onClose} />;
}
