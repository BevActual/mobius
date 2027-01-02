import { expect, test } from 'vitest';
import type { Texts } from './play-format';
import { madeOf } from './play-own';
import { madeSurface, ownSurfaces, undrawn } from './play-surfaces';

const recipe = (name: string, metres: number, was?: string) => JSON.stringify({ name, metres, made: { rule: 'rock' }, ...(was && { was }) });
const kind = (...parts: [string, string][]) => JSON.stringify({ name: 'It', look: { objects: parts.map(([name, made_of]) => ({ name, kind: 'cube', material: { made_of, bumps: 1.5 } })) } });

test('a game knows its own surfaces by their recipes, and leaves out those that were changed since', () => {
  const files = ['surfaces/rock/colour.jpg', 'surfaces/rock/bumps.jpg', 'surfaces/rock-2/colour.jpg', 'surfaces/my-tiles/colour.png', 'pictures/cat.png'];
  const first = { 'surfaces/rock/recipe.json': recipe('Mossy rock', 2) }, then = { ...first, 'surfaces/rock-2/recipe.json': recipe('Wet rock', 1.5, 'rock') };
  expect(ownSurfaces(files.filter((f) => !f.includes('rock-2')), first)).toEqual([{ id: 'rock', file: 'surfaces/rock/colour.jpg', name: 'Mossy rock', metres: 2 }, { id: 'my-tiles', file: 'surfaces/my-tiles/colour.png', name: 'My tiles' }]);
  expect(ownSurfaces(files, then).map((s) => s.name)).toEqual(['Wet rock', 'My tiles']);
  expect([madeSurface({ 'surfaces/a/recipe.json': '{' }, 'a'), madeSurface({ 'surfaces/a/recipe.json': '{"name":"A","metres":0,"made":{}}' }, 'a'), madeSurface({}, 'a')]).toEqual([null, null, null]);
});
test('a surface made out of another takes its place wherever that was', () => {
  const texts: Texts = { 'game.json': '{}', 'kinds/wall.json': kind(['Wall', 'rock'], ['Top', 'oak']), 'kinds/hill.json': kind(['Hill', 'rock']), 'kinds/door.json': kind(['Door', 'oak']) };
  const on = (patch: Record<string, string | null>, file: string) => (JSON.parse(patch[file]!) as { look: { objects: { material: object }[] } }).look.objects.map((o) => o.material);
  const changed = madeOf(texts, 'wall', 'Wall', { id: 'rock-2', metres: 3, recipe: 'R', was: 'rock' });
  expect(Object.keys(changed).sort()).toEqual(['kinds/hill.json', 'kinds/wall.json', 'surfaces/rock-2/recipe.json']);
  expect(on(changed, 'kinds/wall.json')).toEqual([{ made_of: 'rock-2', bumps: 1.5 }, { made_of: 'oak', bumps: 1.5 }]);
  // A new one is for the one part, and lies there as large as it is.
  const made = madeOf(texts, 'wall', 'Top', { id: 'slate', metres: 3, recipe: 'R', was: null });
  expect(on(made, 'kinds/wall.json')).toEqual([{ made_of: 'rock', bumps: 1.5 }, { made_of: 'slate', across: 3 }]);
});
test('a recipe without its pictures is to be drawn', () => {
  const texts = { 'surfaces/a/recipe.json': recipe('A', 1), 'surfaces/b/recipe.json': recipe('B', 1), 'surfaces/c/recipe.json': '{}' };
  expect(undrawn(['surfaces/a/colour.jpg'], texts)).toEqual(['b']);
});
