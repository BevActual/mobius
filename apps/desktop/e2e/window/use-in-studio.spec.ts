import { expect, test, type Locator } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { barShare, launch, resizeWindow, startFixture, type Fixture, type Launched, removeTestData } from '../harness';
import { startModel, type ModelFixture } from '../model-fixture';

/** "Use in…" for films, sounds and 3D shapes (docs/design/handing-over.md): between the studio apps, and out of them. */
let fixture: Fixture;
let mobius: Launched | undefined;
let model: ModelFixture;
let userData: string;
const at = (...p: string[]) => path.join(userData, 'workspace', ...p);
const put = (to: string, what: unknown) => { fs.mkdirSync(path.dirname(at(to)), { recursive: true }); fs.writeFileSync(at(to), typeof what === 'string' ? what : JSON.stringify(what)); };
const read = (file: string) => { try { return fs.readFileSync(at(file), 'utf8'); } catch { return ''; } };
const json = <T>(file: string) => JSON.parse(read(file) || '{}') as Partial<T>;
interface Cut { shots: { clip: string; in: number; out: number }[]; sounds: { clip: string; at: number; out: number }[] }
interface Scene { objects: { name: string; kind: string; mesh?: { positions: number[] } }[] }
interface Song { tracks: { name: string; kind?: string; clips: { audio?: { file: string } }[] }[] }
const CARD = { id: 's1', clip: '', in: 0, out: 2, title: 'Trip', card: '#101418' };

test.beforeEach(async () => {
  fixture = await startFixture();
  model = await startModel([]);
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-use-studio-'));
  put('motion/Club/Intro.json', { version: 1, stage: { w: 640, h: 360, fps: 30, duration: 1, background: '#101418' }, layers: [{ id: 'l1', kind: 'rect', name: 'Band', in: 0, out: 1, props: { x: 320, y: 180, w: 200, h: 80, scale: 1, rotation: 0, opacity: 1, fill: '#7c5cff' } }] });
  put('studio/Songs/Tune.json', { version: 1, tempo: 120, key: 'A minor', bars: 1, tracks: [{ id: 't1', name: 'Keys', instrument: 'piano', volume: 0.8, notes: [{ pitch: 57, start: 0, length: 4, velocity: 0.7 }] }] });
  put('cad/Bench/Lid.json', { version: 1, shapes: [{ id: 's1', name: 'Plate', kind: 'box', size: [60, 40, 4], at: [0, 0, 0] }] });
  put('video/Recap/cut.json', { version: 1, shots: [CARD] });
  put('slides/Work/Review.md', '# Review\n');
});
test.afterEach(async () => {
  await mobius?.close();
  mobius = undefined;
  await model.close();
  await fixture.close();
  removeTestData(userData);
});
const shell = () => mobius!.shell;
const where = (): Locator => shell().getByRole('dialog', { name: /^Use / });
async function start(): Promise<void> {
  mobius = await launch(fixture.origin + '/', { userData, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
  await resizeWindow(mobius.app, 1440, 900);
  await expect(shell().getByRole('textbox', { name: 'Message Mobius' }).first()).toBeVisible({ timeout: 15_000 });
}
async function use(name: string, app: string): Promise<void> {
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill(name);
  await shell().getByRole('option', { name: new RegExp(`^${name}.*${app}`) }).first().click();
  await barShare(shell()).click();
  await shell().getByRole('menuitem', { name: /^Use in…/ }).click();
  await expect(where()).toBeVisible();
}
const shot = async (name: string) => { if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(500); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, `use-in-studio-${name}.png`) }); } };

test('an animation goes at the end of a film that is there, which opens, and Ctrl+Z takes it out; and on a slide', async () => {
  await start();
  await use('Intro', 'Motion');
  await shot('film-where');
  await where().getByRole('button', { name: /^Recap/ }).click();
  await expect.poll(() => json<Cut>('video/Recap/cut.json').shots?.length, { timeout: 30_000 }).toBe(2);
  const [card, film] = json<Cut>('video/Recap/cut.json').shots!;
  expect(card!.out).toBe(2);
  expect(film!.clip).toMatch(/^Intro\.(webm|mp4)$/);
  expect(film!.out).toBeGreaterThan(0.8);
  await shot('film');
  await shell().getByRole('region', { name: 'Video', exact: true }).first().press('Control+z');
  await expect.poll(() => json<Cut>('video/Recap/cut.json').shots?.length).toBe(1);
  await use('Intro', 'Motion');
  await where().getByRole('button', { name: /^Review/ }).click();
  await expect.poll(() => read('slides/Work/Review.md'), { timeout: 30_000 }).toMatch(/---[\s\S]*Intro\.(webm|mp4)/);
  await shot('slide');
});

test('a song goes under a film, and into another song on a track of its own', async () => {
  put('studio/Songs/Later.json', { version: 1, tempo: 120, key: 'A minor', bars: 1, tracks: [] });
  await start();
  await use('Tune', 'Music');
  await where().getByRole('button', { name: /^Recap/ }).click();
  await expect.poll(() => json<Cut>('video/Recap/cut.json').sounds?.map((s) => [s.clip, s.at]), { timeout: 30_000 }).toEqual([['Tune.mp3', 0]]);
  expect(json<Cut>('video/Recap/cut.json').sounds![0]!.out).toBeGreaterThan(1.5);
  await shot('sound');
  await use('Tune', 'Music');
  await where().getByRole('button', { name: /^Later/ }).click();
  await expect.poll(() => json<Song>('studio/Songs/Later.json').tracks?.map((t) => [t.kind, t.clips.length]), { timeout: 30_000 }).toEqual([['audio', 1]]);
  await shot('song');
});

test('a part goes into a new scene at its true size, and again into the same one', async () => {
  await start();
  await use('Lid', 'CAD');
  await shot('shape-where');
  await where().getByRole('button', { name: 'A new scene' }).click();
  const meshes = () => json<Scene>('scene/3D/Lid.json').objects?.filter((o) => o.kind === 'mesh');
  await expect.poll(() => meshes()?.length, { timeout: 30_000 }).toBe(1);
  expect(json<Scene>('scene/3D/Lid.json').objects!.map((o) => o.kind).sort()).toEqual(['camera', 'light', 'mesh']);
  const x = meshes()![0]!.mesh!.positions.filter((_, i) => i % 3 === 0);
  expect(Math.max(...x) - Math.min(...x)).toBeCloseTo(0.06, 5);
  await shot('shape');
  await use('Lid', 'CAD');
  await where().getByRole('button', { name: /^Lid/ }).click();
  await expect.poll(() => meshes()?.length, { timeout: 30_000 }).toBe(2);
});

test('making it can be stopped, and then nothing has changed', async () => {
  // Ten minutes: a computer that is quick at films has one of a minute made before Cancel is pressed.
  put('motion/Club/Intro.json', { ...json('motion/Club/Intro.json'), stage: { w: 640, h: 360, fps: 30, duration: 600, background: '#101418' } });
  await start();
  await use('Intro', 'Motion');
  await where().getByRole('button', { name: 'A new film' }).click();
  await expect(where().getByRole('progressbar', { name: 'Making it' })).toBeVisible({ timeout: 15_000 });
  await shot('making');
  await where().getByRole('button', { name: 'Cancel' }).click();
  await expect(where()).toHaveCount(0);
  await shell().waitForTimeout(500);
  expect(fs.readdirSync(at('video'))).toEqual(['Recap']);
});
