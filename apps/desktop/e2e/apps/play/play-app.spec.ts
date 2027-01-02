import { expect, test, type FrameLocator, type Locator } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { LOCAL, barShare, barTools, launch, removeTestData, startFixture, type Fixture, type Launched } from '../../harness';
import { callsTool, says, startModel, type ModelFixture, type ModelReply } from '../../model-fixture';
import { lineFile, type Voice } from '../../../src/apps/play/play-voices';

/**
 * The Play app over a stand-in for the engine's page: it takes the same messages (crates/mobius-play/src/live.rs) and
 * writes down what it is asked, since a test's computer may have no graphics card. The engine itself is tested in
 * crates/mobius-play, and with MOBIUS_PLAY_PAGE (a folder web/make.mjs made) the last test here plays a real game.
 */
const STAND_IN = `<!doctype html><meta charset="utf-8"><title>Play</title><!--game-->
<style>body { margin: 0; height: 100vh; background: #46559a } </style>
<canvas tabindex="0"></canvas><ol></ol><button id="move">Move</button><button id="pick">Pick</button><button id="sees">Sees</button><button id="round">Round</button><button id="road">Draw road</button><button id="paint">Paint squares</button><button id="layer">Layer</button><button id="you">You</button>
<script type="module" src="play.js"></script>`;
const STAND_IN_JS = `
const tell = (what) => parent.postMessage(what, '*');
let files = {};
addEventListener('message', (e) => {
  if (e.data.picture) { const c = document.querySelector('canvas'); tell({ picture: c.toDataURL('image/jpeg'), id: e.data.picture.id }); return; }
  const ask = JSON.parse(e.data.ask), came = e.data.files ?? {};
  for (const [p, b] of Object.entries(came)) if (b) files[p] = new TextDecoder().decode(b); else delete files[p];
  const li = document.createElement('li');
  li.textContent = JSON.stringify(ask) + (ask.do === 'change' ? ' ' + Object.keys(came).sort().join(' ') : '');
  document.querySelector('ol').append(li);
  if (ask.do === 'open') { tell({ ready: true }); tell({ opened: JSON.parse(files['game.json']).name, changed: false }); }
  const toward = Object.keys(files).filter((p) => p.startsWith('squares/')).flatMap((p) => JSON.parse(files[p]).things).find((t) => t.kind === 'middle-island');
  if (ask.do === 'back') {
    const fell = (at) => ({ at, level: 'first', how: 'fell', from: [toward.at[0] - 4, toward.at[1], toward.at[2]], fell: [0, 0, 0], toward: toward.id });
    if (ask.to === undefined) tell({ past: { from: 0, now: 40, marks: [fell(10), fell(18), { at: 30, level: 'first', how: 'counted', what: 'lanterns', to: 1 }], on: { [toward.id]: [] } } });
    tell({ looks: { at: ask.to ?? 15.5, level: 'first' } });
    tell({ spots: [[0, 700, 400], [1, 712, 420]] });
  }
  if (ask.do === 'again') tell({ ran: { rule: 0, not: false, chose: [[0, false]], waits: false } });
  if (ask.do === 'views') for (const view of ['behind', 'above', 'side', 'eyes']) { tell({ view, wide: 2, high: 1, dots: btoa('abcdefgh') }); tell({ view: null, look: { behind: 'golden', above: 'cold', side: 'cinema', eyes: 'faded' }[view], wide: 2, high: 1, dots: btoa('abcdefgh') }); }
  if (ask.do === 'place') tell({ place: { at: [2, 1, 0], way: 90 } });
  if (ask.do === 'play_on') tell({ looks: null });
  if (ask.do === 'level') tell({ level: ask.id });
  if (ask.do === 'change') { const bad = Object.entries(files).find(([p, t]) => p.endsWith('.json') && t.includes('wrongword')); tell(bad ? { refused: bad[0] + ' has a word it should not.' } : { opened: 'x', changed: true }); }
});
document.querySelector('#move').onclick = () => tell({ moved: { id: 'lantern-2', at: [1.23456, 2, 0.5] } });
document.querySelector('#pick').onclick = () => tell({ chosen: 'lantern-1' });
document.querySelector('#sees').onclick = () => tell({ sees: { kind: 'shade', to: 9.5 } });
document.querySelector('#round').onclick = () => tell({ round: { id: 'shade-1', to: [[1, 2, 0], [3.00049, 0, 0]] } });
document.querySelector('#paint').onclick = () => tell({ painted: { kind: 'stone', squares: [[9, 0], [10, 0]] } });
document.querySelector('#layer').onclick = () => tell({ layer: 2 });
document.querySelector('#you').onclick = () => { tell({ chosen: null }); tell({ you: true }); };
const LINE = { do: 'road', along: [[0, 0], [20, 0], [20, 20]], wide: 8, by: 0.5, round: true };
document.querySelector('#road').onclick = () => { tell({ paved: { id: 'start-island-1', n: null, stroke: LINE, moved: [{ id: 'lantern-1', at: [1, 2, 3] }], start: null, cleared: ['tree-1'] } }); tell({ road: { id: 'start-island-1', n: 0 } }); };
addEventListener('pointerdown', () => tell({ pressed: true }), true);
addEventListener('keydown', (e) => { document.body.dataset.keys = (document.body.dataset.keys ?? '') + e.key; if (e.key === 'Escape' || e.key === 'Backspace') tell({ key: { key: e.key, code: e.key, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, repeat: false } }); });
tell({ here: true });`;

type Thing = { id: string; kind: string; at: number[]; size?: number };
let fixture: Fixture;
let mobius: Launched | undefined;
let model: ModelFixture | undefined;
let userData: string;
let engine: string;
const folder = () => path.join(userData, 'workspace', 'play', 'Games');
test.beforeEach(async () => {
  fixture = await startFixture();
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-play-'));
  engine = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-play-engine-'));
  for (const [name, text] of Object.entries({ 'play.html': STAND_IN, 'play.js': STAND_IN_JS, 'mobius-play.js': 'export default 1', 'mobius-play.wasm.gz': 'zz' })) fs.writeFileSync(path.join(engine, name), text);
});
test.afterEach(async () => {
  await mobius?.close();
  mobius = undefined;
  await model?.close();
  model = undefined;
  await fixture.close();
  removeTestData(userData);
  removeTestData(engine);
});

const shell = () => mobius!.shell;
const read = (name: string) => JSON.parse(fs.readFileSync(path.join(folder(), name), 'utf8')) as { moves: { jump: number }; rules: { do: unknown[] }[]; things: Thing[] };
/** The files in a folder, without the one a save is being written to: it is gone a moment later. */
const filesIn = (at: string): string[] => fs.readdirSync(at).filter((f) => !f.endsWith('.mobius-tmp'));
const thing = (id: string): Thing | undefined => filesIn(path.join(folder(), 'Lantern Island files', 'squares')).flatMap((f) => read(`Lantern Island files/squares/${f}`).things).find((t) => t.id === id);
const inspector = (): Locator => shell().locator('.play-inspector');
const list = (): Locator => shell().locator('.play-list');
/** What is in the game, which opens over it. */
const openList = async () => { await shell().getByRole('button', { name: 'File: Lantern Island' }).click(); await shell().getByRole('menuitem', { name: /^In this game/ }).click(); };
const game = (): FrameLocator => shell().frameLocator('.play-frame');
const asked = (): Locator => game().locator('li');
/** One part of a card: what it does, how it looks, where it stands. */
const part = (name: string) => inspector().getByRole('radio', { name, exact: true }).click();
const mode = (name: string) => barTools(shell()).getByRole('radio', { name });
const shot = async (name: string) => {
  if (!process.env.MOBIUS_SCREENS) return;
  await shell().waitForTimeout(400);
  await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, name) });
};

async function start(replies: ModelReply[] = [], from = engine): Promise<void> {
  model = await startModel(replies);
  mobius = await launch(`${fixture.origin}/`, { userData, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model', MOBIUS_PLAY: from } });
  // Without the shell nothing answers the engine's address: its files are given from the same folder.
  if (LOCAL) await shell().route('http://play.localhost/**', (route) => {
    const name = new URL(route.request().url()).pathname.slice(1) || 'play.html';
    return route.fulfill({ path: path.join(from, name), contentType: name.endsWith('.html') ? 'text/html' : name.endsWith('.js') ? 'text/javascript' : 'application/gzip' });
  });
  await expect(shell().getByRole('textbox', { name: 'Message Mobius' })).toBeEnabled({ timeout: 15_000 });
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Play');
  await shell().getByRole('option', { name: /^Play/ }).first().click();
  await expect(shell().getByRole('heading', { name: 'What do you want to play?' })).toBeVisible();
}
async function island(replies: ModelReply[] = []): Promise<void> {
  await start(replies);
  await shot('play-01-empty.png');
  await shell().getByRole('button', { name: /^Lantern Island/ }).click();
  await expect(asked().first()).toHaveText('{"do":"open"}');
}

test('a game starts from one that plays, and its things are picked, moved, sized, added and taken away while it is open', async () => {
  await island();
  expect(thing('lantern-1')).toBeTruthy();
  await expect(asked().filter({ hasText: '"build","on":false' }).first()).toBeAttached();
  await expect(inspector()).toHaveCount(0);

  // Its keys are the game's once it plays, also after Mobius's panel is closed over it and the game is pressed.
  const keys = () => game().locator('body').getAttribute('data-keys');
  await shell().keyboard.press('w');
  await expect.poll(keys).toBe('w');
  await shell().locator('button[aria-label*="Mobius"]').last().click();
  await game().locator('body').click({ position: { x: 300, y: 500 } });
  await shell().waitForTimeout(600);
  await shell().keyboard.press('d');
  await expect.poll(keys).toBe('wd');

  // Escape in the game goes to building, and the list says what there is.
  await shell().keyboard.press('Escape');
  await expect(mode('Build')).toBeChecked();
  await expect(asked().last()).toHaveText('{"do":"build","on":true}');
  await expect(inspector()).toBeHidden();
  await shot('play-02-build.png');
  await openList();
  await expect(list().getByRole('region', { name: 'To find' })).toContainText('Lanterns8');
  await list().getByRole('button', { name: 'Explorer' }).click();
  await expect(inspector()).toContainText('Who you play');
  await shot('play-02b-how.png');

  // The list goes as the game is pressed, which then says what was pressed. Moved in it, only the file of its square changes.
  await game().locator('body').click({ position: { x: 420, y: 300 } });
  await expect(list()).toHaveCount(0);
  await game().getByRole('button', { name: 'Pick' }).click();
  await expect(inspector()).toContainText('1 of 8');
  await game().getByRole('button', { name: 'Move' }).click();
  await expect.poll(() => thing('lantern-2')?.at).toEqual([1.235, 2, 0.5]);
  await expect(asked().filter({ hasText: /^\{"do":"change"\} squares\/\S+( squares\/\S+)?$/ }).first()).toBeAttached();
  await shell().getByRole('button', { name: 'The next one' }).click();
  await expect(inspector()).toContainText('2 of 8');
  await shot('play-03-thing.png');
  await part('Place');
  await inspector().getByRole('slider', { name: 'Size' }).focus();
  await shell().keyboard.press('ArrowRight');
  await expect.poll(() => thing('lantern-2')?.size ?? 1).toBeGreaterThan(1);
  await inspector().getByRole('button', { name: 'One more' }).click();
  await expect.poll(() => thing('lantern-9')?.kind).toBe('lantern');
  await expect(inspector()).toContainText('of 9');
  await inspector().getByRole('button', { name: 'Delete' }).click();
  await expect.poll(() => thing('lantern-9')).toBeUndefined();

  // Every change is a step back, the first one too. The card goes back to what was open before.
  await expect(inspector()).toContainText('Who you play');
  for (let i = 0; i < 4; i++) await shell().keyboard.press('Control+z');
  await expect.poll(() => thing('lantern-2')?.size).toBeUndefined();
  await expect.poll(() => thing('lantern-2')?.at).not.toEqual([1.235, 2, 0.5]);

  // What the game has is at the foot, to add more of.
  await shell().getByRole('toolbar', { name: 'Add to the game' }).getByRole('button', { name: 'Add: Lantern', exact: true }).click();
  await expect.poll(() => thing('lantern-9')?.kind).toBe('lantern');
  await shell().keyboard.press('Control+z');

  // How it is played and lit is in the game's own file.
  await shell().getByRole('button', { name: 'File: Lantern Island' }).click();
  await shell().getByRole('menuitem', { name: 'How it plays and is lit' }).click();
  await part('Light');
  await inspector().getByRole('button', { name: 'Night' }).click();
  await expect.poll(() => fs.readFileSync(path.join(folder(), 'Lantern Island.json'), 'utf8')).toContain('#0b1230');
  await expect(asked().filter({ hasText: 'change' }).last()).toHaveText('{"do":"change"} game.json');
});

test('a game is made by hand: pieces, who throws and who is hurt, what is on the screen, and several things at once', async () => {
  await start();
  await shell().getByRole('button', { name: /^Open ground/ }).click();
  await mode('Build').click();
  const files = path.join(folder(), 'Open ground files'), json = (name: string) => JSON.parse(fs.readFileSync(path.join(files, name), 'utf8')) as Record<string, unknown>;
  const all = () => filesIn(path.join(files, 'squares')).flatMap((f) => json(`squares/${f}`).things as Thing[]), now = () => JSON.parse(fs.readFileSync(path.join(folder(), 'Open ground.json'), 'utf8')) as { hearts?: number; screen?: unknown[]; start: number[] };
  const piece = async (name: string) => { await shell().getByRole('button', { name: 'Something new' }).click(); await shell().getByRole('group', { name: 'Ready to put in' }).getByRole('button', { name, exact: true }).click(); };
  const say = (what: unknown) => game().locator('body').evaluate((_, w) => parent.postMessage(w, '*'), what);

  // A shape: its name, its measure and its color are its own.
  await piece('Block');
  await expect(inspector()).toHaveAttribute('aria-label', 'This block');
  await inspector().getByRole('textbox', { name: 'Name' }).fill('Step');
  await inspector().getByRole('textbox', { name: 'Name' }).press('Enter');
  await expect.poll(() => json('kinds/block.json').name).toBe('Step');
  const high = inspector().getByRole('spinbutton', { name: 'High' });
  await high.fill('3');
  await high.press('Enter');
  await expect.poll(() => (json('kinds/block.json') as { look: { objects: { scale: number[] }[] } }).look.objects[0]!.scale).toEqual([0.5, 0.5, 1.5]);
  await inspector().getByLabel('Color of block').fill('#ff8800');
  await expect.poll(() => JSON.stringify(json('kinds/block.json'))).toContain('#ff8800');

  // Somebody to fight, who comes again and again, and something to do about it.
  await piece('Slime');
  await expect.poll(() => now().hearts).toBe(3);
  await inspector().getByRole('switch', { name: 'More slimes come' }).click();
  await expect.poll(() => JSON.stringify(json('rules.json'))).toContain('"make"');
  await inspector().getByRole('button', { name: 'Give yourself something to do' }).click();
  await shell().getByRole('button', { name: 'Something you can do' }).click();
  await shell().getByRole('menuitem', { name: /^Throw/ }).click();
  await expect.poll(() => JSON.stringify(json('kinds/explorer.json').can)).toContain('"throw":{"what":"spark"}');
  await shot('play-20-what-you-can-do.png');

  // Which of the model's moves is for what, seen in the game as it is chosen.
  await shell().getByText('How you move', { exact: true }).click();
  await shell().getByRole('button', { name: 'Throwing: An arm thrown over' }).click();
  await shell().getByRole('menuitemradio', { name: 'Cheer' }).click();
  await expect.poll(() => json('kinds/explorer.json').look).toMatchObject({ does: { throw: 'cheer' } });
  await expect(asked().filter({ hasText: '{"do":"show","id":"you","move":"cheer"}' })).toBeAttached();
  await shell().getByRole('switch', { name: 'Comes alive' }).click();
  await expect.poll(() => json('kinds/explorer.json').look).toMatchObject({ stiff: true });
  await shot('play-23-how-you-move.png');

  // What is on the screen is put where it will be.
  await barTools(shell()).getByRole('button', { name: 'On the screen' }).click();
  await shell().getByRole('button', { name: 'Add: Small map' }).click();
  await expect.poll(() => JSON.stringify(now().screen)).toBe('[{"show":"hearts","at":"top left"},{"show":"map","at":"bottom right"}]');
  const map = (await shell().getByRole('button', { name: 'Small map', exact: true }).boundingBox())!, box = (await shell().locator('.play-screen').boundingBox())!;
  await shell().mouse.move(map.x + 20, map.y + 20);
  await shell().mouse.down();
  await shell().mouse.move(box.x + 60, box.y + box.height - 60, { steps: 6 });
  await shell().mouse.up();
  await expect.poll(() => JSON.stringify(now().screen)).toContain('"map","at":"bottom left"');
  await shot('play-21-on-the-screen.png');
  await shell().locator('.play-view').press('Delete');
  await expect.poll(() => now().screen).toHaveLength(1);
  await barTools(shell()).getByRole('button', { name: 'On the screen' }).click();

  // Two at once: in order, one more of each, turned by their handles, and gone.
  const [a, b] = [all().find((t) => t.kind === 'block')!.id, all().find((t) => t.kind === 'slime')!.id];
  await say({ chosen: a, also: [b] });
  await expect(inspector()).toHaveAttribute('aria-label', '2 things');
  await inspector().getByRole('button', { name: 'One more of each' }).click();
  await expect.poll(() => all().filter((t) => ['block', 'slime'].includes(t.kind))).toHaveLength(4);
  await say({ placed: [{ id: a, at: [7, 1, 0], turn: [0, 0, 45] }, { id: b, size: 2 }] });
  await expect.poll(() => [all().find((t) => t.id === a)?.at, all().find((t) => t.id === b)?.size]).toEqual([[7, 1, 0], 2]);
  await shell().locator('.play-view').press('Delete');
  await expect.poll(() => all().filter((t) => ['block', 'slime'].includes(t.kind))).toHaveLength(2);

  // The right button: about a thing, and about a place.
  await say({ menu: { at: [400, 300], id: a, place: [4, 1, 0], way: 90 } });
  await shell().getByRole('menuitem', { name: /^Copy/ }).click();
  await say({ menu: { at: [420, 320], id: 'start-island-1', place: [-3, 2, 0], way: 90 } });
  await expect(shell().getByRole('menuitem', { name: 'Delete' })).toHaveCount(0);
  await shell().getByRole('menuitem', { name: /^Paste here/ }).click();
  await expect.poll(() => all().filter((t) => t.kind === 'block').map((t) => t.at)).toContainEqual([-3, 2, 0]);
  await say({ menu: { at: [420, 320], id: null, place: [-2, 1, 0], way: 90 } });
  await shell().getByRole('menuitem', { name: 'The game starts here' }).click();
  await expect.poll(() => now().start).toEqual([-2, 1, 0.05]);
  await say({ menu: { at: [420, 320], id: null, place: [-2, 1, 0], way: 90 } });
  await shell().getByRole('menuitem', { name: 'Play from here' }).click();
  await expect(asked().last()).toHaveText('{"do":"here","at":[-2,1,0],"way":90}');
  await expect(mode('Play')).toBeChecked();
});

test('a door comes with its frame, and how it opens is pressed in words or dragged, and one more brings a frame of its own', async () => {
  await start();
  await shell().getByRole('button', { name: /^Open ground/ }).click();
  await mode('Build').click();
  const files = path.join(folder(), 'Open ground files');
  type Hung = Thing & { kind: string; held?: { by: string; to?: string; at?: number[]; opens?: number[]; shuts?: boolean; spins?: number } };
  const all = () => fs.readdirSync(path.join(files, 'squares')).filter((f) => f.endsWith('.json')).flatMap((f) => (JSON.parse(fs.readFileSync(path.join(files, 'squares', f), 'utf8')) as { things: Hung[] }).things), doors = () => all().filter((t) => t.kind === 'swing-door');
  const say = (what: unknown) => game().locator('body').evaluate((_, w) => parent.postMessage(w, '*'), what);
  await shell().getByRole('button', { name: 'Something new' }).click();
  await shell().getByRole('group', { name: 'Ready to put in' }).getByRole('button', { name: 'Swinging door', exact: true }).click();
  await expect.poll(() => doors().map((d) => all().find((t) => t.id === d.held?.to)?.kind)).toEqual(['door-frame']);
  await inspector().getByRole('radio', { name: 'Does', exact: true }).click();
  const card = inspector().getByRole('group', { name: 'What holds it' }), pick = async (name: string, to: string | RegExp) => { await card.getByRole('button', { name }).click(); await shell().getByRole('menuitemradio', { name: to }).click(); };
  await pick('How far it opens', '45°');
  await expect.poll(() => doors()[0]!.held!.opens).toEqual([-45, 45]);
  await shot('play-24-what-holds-it.png');
  // The handle on the picture says where the door goes to.
  await say({ held: { id: doors()[0]!.id, opens: [-45, 80] } });
  await expect.poll(() => doors()[0]!.held!.opens).toEqual([-45, 80]);
  await inspector().getByRole('button', { name: 'One more' }).click();
  await expect.poll(() => new Set(doors().map((d) => d.held?.to)).size).toBe(2);
  // The door is what is chosen, not its frame as well.
  await expect(shell().getByRole('heading', { name: 'Swinging door', exact: true })).toBeVisible();
  await shell().getByRole('button', { name: 'Undo' }).first().click();
  await expect.poll(() => all().filter((t) => t.kind === 'door-frame').length).toBe(1);
});

test('a scene made in 3D comes into the game with what it is solid as, and goes again with one step back', async () => {
  const scenes = path.join(userData, 'workspace', 'scene', 'Places');
  fs.mkdirSync(scenes, { recursive: true });
  fs.writeFileSync(path.join(scenes, 'Old Tower.json'), JSON.stringify({ version: 1, objects: [{ id: 'a', name: 'Tower', kind: 'cube', at: [0, 0, 2], turn: [0, 0, 0], scale: [1, 1, 2] }] }));
  await island();
  await mode('Build').click();
  await shell().getByRole('button', { name: 'Something new' }).click();
  await shell().getByRole('button', { name: 'From 3D…' }).click();
  const bring = shell().getByRole('dialog', { name: 'Bring in from 3D' });
  await expect(bring.getByRole('button', { name: /^Old Tower/ })).toBeVisible();
  await shot('play-09-from-3d.png');
  await bring.getByRole('button', { name: /^Old Tower/ }).click();
  await expect(bring).toBeHidden();
  await expect(inspector()).toHaveAttribute('aria-label', 'This old tower');
  await expect.poll(() => thing('old-tower-1')?.kind).toBe('old-tower');
  const beside = path.join(folder(), 'Lantern Island files');
  const kind = JSON.parse(fs.readFileSync(path.join(beside, 'kinds/old-tower.json'), 'utf8')) as { look: { model: string }; body: { solid: { mesh: { positions: number[] } }[] } };
  expect(kind.look.model).toBe('models/old-tower.glb');
  expect(Math.max(...kind.body.solid[0]!.mesh.positions)).toBe(4);
  expect(fs.readFileSync(path.join(beside, kind.look.model)).subarray(0, 4).toString()).toBe('glTF');
  // The model is there before what names it, or the game would refuse the change.
  await expect(asked().filter({ hasText: 'kinds/old-tower.json' })).toHaveText(/models\/old-tower\.glb/);
  await shot('play-10-in-the-game.png');
  await shell().keyboard.press('Control+z');
  await expect.poll(() => thing('old-tower-1')).toBeUndefined();
});

test('a picture is laid over one part of a thing, made larger, and taken off again', async () => {
  await island();
  await mode('Build').click();
  await openList();
  await list().getByRole('button', { name: /^First island/ }).first().click();
  const grass = inspector().getByRole('button', { name: /^Grass is made of/ });
  await expect(grass).toHaveText('Plain color');
  const gallery = () => shell().getByRole('dialog', { name: 'What grass is made of' });
  await grass.click();
  await gallery().getByRole('button', { name: 'Old pine' }).click({ trial: true });
  const stood = await gallery().boundingBox();
  await gallery().getByRole('button', { name: 'A picture of mine…' }).click({ timeout: 15_000 });
  const fromHere = shell().getByRole('menuitem', { name: 'From this computer…' });
  await expect(fromHere).toBeVisible();
  // The gallery stays where it stands while a menu is open in it: it went down a little, and a press in the menu missed.
  expect(await gallery().boundingBox()).toEqual(stood);
  const [chooser] = await Promise.all([shell().waitForEvent('filechooser', { timeout: 20_000 }), fromHere.click({ timeout: 15_000 })]);
  await chooser.setFiles({ name: 'Warm Sand.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==', 'base64') });
  await expect(grass).toHaveText('Warm sand');
  const beside = path.join(folder(), 'Lantern Island files');
  const made = () => (JSON.parse(fs.readFileSync(path.join(beside, 'kinds/start-island.json'), 'utf8')) as { look: { objects: { name: string; material: { picture?: string; across?: number } }[] } }).look.objects;
  await expect.poll(() => made().filter((o) => o.material.picture).map((o) => [o.name, o.material.picture])).toEqual([['Grass', 'pictures/warm-sand.png']]);
  expect(fs.readFileSync(path.join(beside, 'pictures/warm-sand.png')).subarray(1, 4).toString()).toBe('PNG');
  // The picture is there before what names it, or the game would refuse the change.
  await expect(asked().filter({ hasText: 'kinds/start-island.json' })).toHaveText(/pictures\/warm-sand\.png/);
  await inspector().getByRole('slider', { name: 'One picture covers' }).focus();
  await shell().keyboard.press('ArrowRight');
  await expect.poll(() => made().find((o) => o.name === 'Grass')?.material.across ?? 1).toBeGreaterThan(1);
  await shot('play-11-picture.png');
  await grass.click();
  await shell().getByRole('button', { name: 'A plain color' }).click();
  await expect.poll(() => made().some((o) => o.material.picture)).toBe(false);
});

test('a part is made of a real surface, seen on it before it is taken', async () => {
  await island();
  await mode('Build').click();
  await openList();
  await list().getByRole('button', { name: /^First island/ }).first().click();
  const grass = inspector().getByRole('button', { name: /^Grass is made of/ }), file = path.join(folder(), 'Lantern Island files/kinds/start-island.json');
  const made = () => (JSON.parse(fs.readFileSync(file, 'utf8')) as { look: { objects: { name: string; material: { made_of?: string; shine?: number } }[] } }).look.objects.find((o) => o.name === 'Grass')!.material;
  await grass.click();
  const gallery = shell().getByRole('dialog', { name: 'What grass is made of' });
  await gallery.getByRole('textbox', { name: 'Find a surface' }).fill('ground');
  await gallery.getByRole('button', { name: 'Mossy ground' }).hover();
  // The game shows it, and its file does not have it yet.
  await expect(asked().filter({ hasText: 'kinds/start-island.json' })).not.toHaveCount(0);
  expect(made().made_of).toBeUndefined();
  await shot('play-12-surface.png');
  await gallery.getByRole('button', { name: 'Mossy ground' }).click();
  await expect.poll(() => made().made_of).toBe('mossy-ground');
  await expect(grass).toHaveText('Mossy ground');
  await inspector().getByRole('slider', { name: 'Shine' }).focus();
  await shell().keyboard.press('ArrowRight');
  await expect.poll(() => made().shine).toBe(1.1);
  await shell().keyboard.press('Control+z');
  await shell().keyboard.press('Control+z');
  await expect.poll(() => made().made_of).toBeUndefined();
});

test('an object is made by rule, set by its sliders and pulled at on the picture', async () => {
  await start();
  await shell().getByRole('button', { name: /^Open ground/ }).click();
  await mode('Build').click();
  const files = path.join(folder(), 'Open ground files'), kind = () => JSON.parse(fs.readFileSync(path.join(files, 'kinds/barrel.json'), 'utf8')) as { look: { made: { what: string; another: number; set?: Record<string, number>; of?: Record<string, { made_of?: string }> } } };
  const say = (what: unknown) => game().locator('body').evaluate((_, w) => parent.postMessage(w, '*'), what);
  await shell().getByRole('button', { name: 'Something new' }).click();
  const ready = shell().getByRole('group', { name: 'Ready to put in' });
  await ready.getByRole('radio', { name: 'Objects' }).click();
  await shot('play-19-objects.png');
  await ready.getByRole('button', { name: 'Barrel', exact: true }).click();
  await expect(inspector()).toHaveAttribute('aria-label', 'This barrel');
  const how = inspector().getByRole('group', { name: 'How it is made' });
  await expect(how.getByRole('slider', { name: 'Height' })).toHaveAttribute('aria-valuetext', '85 cm');
  await how.getByRole('slider', { name: 'Hoops' }).focus();
  await shell().keyboard.press('ArrowRight');
  await expect.poll(() => kind().look.made.set).toEqual({ hoops: 5 });
  // What is pulled is only looked at until it is let go of.
  const id = filesIn(path.join(files, 'squares')).flatMap((f) => (JSON.parse(fs.readFileSync(path.join(files, 'squares', f), 'utf8')) as { things: Thing[] }).things).find((t) => t.kind === 'barrel')!.id;
  const changes = await asked().filter({ hasText: 'kinds/barrel.json' }).count();
  await say({ pulled: { id, set: 'high', to: 1, done: false } });
  await expect.poll(() => asked().filter({ hasText: 'kinds/barrel.json' }).count()).toBeGreaterThan(changes);
  expect(kind().look.made.set).toEqual({ hoops: 5 });
  await say({ pulled: { id, set: 'high', to: 1.2, done: true } });
  await expect.poll(() => kind().look.made.set).toEqual({ hoops: 5, high: 1.2 });
  const was = kind().look.made.another;
  await how.getByRole('button', { name: 'Another like it' }).click();
  await expect.poll(() => kind().look.made.another).not.toBe(was);
  await inspector().getByRole('button', { name: /^Wood is made of/ }).click();
  await shell().getByRole('dialog', { name: 'What wood is made of' }).getByRole('button', { name: 'Oak' }).click();
  await expect.poll(() => kind().look.made.of?.wood?.made_of).toBe('oak');
  await shot('play-20-made-object.png');
  await how.getByRole('button', { name: 'As it usually is' }).click();
  await expect.poll(() => kind().look.made.set).toBeUndefined();
});

test('a person is made in the game, and made someone else later', async () => {
  test.slow();
  await start([callsTool('files-write', { path: 'play/Games/Open ground files/kinds/ada.json', content: JSON.stringify({ version: 1, name: 'Ada', look: { person: { sex: 0, age: 34, wear: ['tee', 'trousers'] } } }) }), says(['Ada is in the game.'])]);
  await shell().getByRole('button', { name: /^Open ground/ }).click();
  await mode('Build').click();
  const files = path.join(folder(), 'Open ground files'), look = () => { try { return (JSON.parse(fs.readFileSync(path.join(files, 'kinds/person.json'), 'utf8')) as { look: { model: string; person: { age: number }; way?: string; moves: Record<string, number> } }).look; } catch { return null; } };
  await shell().getByRole('button', { name: 'Something new' }).click();
  const ready = shell().getByRole('group', { name: 'Ready to put in' });
  await ready.getByRole('radio', { name: 'People' }).click();
  await expect(ready.getByRole('button', { name: /^Short gray hair/ })).toBeVisible();
  await shot('play-21-people.png');
  await ready.getByRole('button', { name: /^Short gray hair/ }).click();
  const maker = shell().getByRole('dialog', { name: 'Person maker' });
  await expect(maker.getByRole('button', { name: 'Build' })).toBeVisible();
  await shot('play-22-person-maker.png');
  // They are made beside the window, which goes on meanwhile.
  const beside: string[] = [];
  shell().on('worker', (w) => beside.push(w.url()));
  await maker.getByRole('button', { name: 'Done' }).click();
  await expect.poll(() => look()?.person.age, { timeout: 90_000 }).toBe(65);
  expect(beside.some((url) => url.includes('play-people'))).toBe(true);
  const first = look()!.model;
  expect(look()!.moves.walk).toBeGreaterThan(0.5);
  expect(fs.readFileSync(path.join(files, first)).subarray(0, 4).toString()).toBe('glTF');
  await expect(inspector()).toHaveAttribute('aria-label', 'This person');
  await shot('play-23-person.png');
  await inspector().getByRole('button', { name: 'Change how they look…' }).click();
  await maker.getByRole('button', { name: /^Long red hair/ }).click();
  await maker.getByRole('button', { name: 'Done' }).click();
  await expect.poll(() => look()?.person.age, { timeout: 90_000 }).toBe(29);
  expect(look()!.model).not.toBe(first);
  // Who they were is still there to go back to.
  await shell().keyboard.press('Control+z');
  await expect.poll(() => look()?.model).toBe(first);
  // They walk as people do from the start, and as one says from then on.
  expect(look()).toMatchObject({ way: 'relaxed' });
  await inspector().getByRole('radio', { name: 'Looks' }).click();
  const ways = inspector().getByRole('group', { name: 'Way of moving' });
  await expect(ways.getByRole('radio', { name: 'Relaxed' })).toBeChecked();
  await ways.getByRole('radio', { name: 'Proud' }).check({ force: true });
  await expect.poll(() => look()).toMatchObject({ way: 'proud' });
  await shot('play-24-way.png');
  // Mobius writes only who someone is, and their model is made.
  const box = shell().getByRole('textbox', { name: 'Message Mobius' });
  await box.fill('Put Ada in the game');
  await box.press('Enter');
  await shell().getByRole('group', { name: 'Approval needed: files.write' }).getByRole('button', { name: 'Allow once' }).click();
  const ada = () => { try { return (JSON.parse(fs.readFileSync(path.join(files, 'kinds/ada.json'), 'utf8')) as { look: { model?: string; moves?: object } }); } catch { return null; } };
  await expect.poll(() => ada()?.look.model, { timeout: 90_000 }).toMatch(/^models\/person-/);
  expect(ada()).toMatchObject({ look: { moves: { idle: 0 } } });
});

test('a game that looks real has its people made when it is first opened', async () => {
  test.slow();
  await start();
  await shell().getByRole('button', { name: /^Kiln Yard/ }).click();
  const kind = (name: string) => { try { return JSON.parse(fs.readFileSync(path.join(folder(), 'Kiln Yard files/kinds', `${name}.json`), 'utf8')) as { look: { model?: string; way?: string }; mind?: object }; } catch { return null; } };
  for (const who of ['you', 'potter', 'helper']) await expect.poll(() => kind(who)?.look.model, { timeout: 120_000 }).toMatch(/^models\/person-/);
  expect(kind('helper')).toMatchObject({ look: { way: 'relaxed' }, mind: { then: 'talks' } });
  // Each has their hair, whoever was made first.
  for (const who of ['you', 'potter', 'helper']) expect(fs.readFileSync(path.join(folder(), 'Kiln Yard files', kind(who)!.look.model!)).includes('"name":"Hair"')).toBe(true);
  await shot('play-25-kiln-yard.png');
  // Hair that hangs can be set, by hand.
  await mode('Build').click();
  await barTools(shell()).getByRole('button', { name: 'You', exact: true }).click();
  await shell().getByText('How you move and feel', { exact: true }).click();
  const loose = shell().getByRole('slider', { name: 'How loose the hair is' });
  await loose.focus();
  await loose.press('End');
  await expect.poll(() => (kind('you')?.look as { sways?: number }).sways).toBe(1);
  await loose.scrollIntoViewIfNeeded();
  await shot('play-26-how-loose.png');
  // So can how they feel, and calm is as it was.
  const moods = shell().getByRole('group', { name: 'Mood' });
  await expect(moods.getByRole('radio', { name: 'Calm' })).toBeChecked();
  await moods.getByRole('radio', { name: 'Laughing' }).check({ force: true });
  await expect.poll(() => (kind('you')?.look as { mood?: string }).mood).toBe('laughing');
  await moods.scrollIntoViewIfNeeded();
  await shot('play-27-mood.png');
  await moods.getByRole('radio', { name: 'Calm' }).check({ force: true });
  await expect.poll(() => (kind('you')?.look as { mood?: string }).mood).toBeUndefined();
});

test('a surface is made for a part, changed wherever it is, and made from a recipe Mobius wrote', async () => {
  test.slow();
  await island([callsTool('files-write', { path: 'play/Games/Lantern Island files/surfaces/old-wall/recipe.json', content: JSON.stringify({ name: 'Old wall', metres: 2, made: { from: 'Brick' } }) }), says(['There is an old wall now.'])]);
  await mode('Build').click();
  await openList();
  await list().getByRole('button', { name: /^First island/ }).first().click();
  const files = path.join(folder(), 'Lantern Island files'), file = path.join(files, 'kinds/start-island.json'), grass = inspector().getByRole('button', { name: /^Grass is made of/ });
  const made = () => (JSON.parse(fs.readFileSync(file, 'utf8')) as { look: { objects: { name: string; material: { made_of?: string; across?: number } }[] } }).look.objects.find((o) => o.name === 'Grass')!.material;
  await grass.click();
  await shell().getByRole('dialog', { name: 'What grass is made of' }).getByRole('button', { name: 'Make a new one…' }).click();
  const maker = shell().getByRole('dialog', { name: 'Material maker' });
  await maker.getByRole('button', { name: 'Mossy rock' }).click();
  await shot('play-17-material-maker.png');
  await maker.getByRole('button', { name: 'Use it' }).click();
  await expect(maker).toHaveCount(0);
  await expect.poll(made, { timeout: 60_000 }).toMatchObject({ made_of: 'mossy-rock', across: 2 });
  await expect(grass).toHaveText('Mossy rock');
  expect(fs.readdirSync(path.join(files, 'surfaces/mossy-rock')).sort()).toEqual(['bumps.jpg', 'colour.jpg', 'recipe.json', 'shine.jpg']);
  await expect(asked().filter({ hasText: 'surfaces/mossy-rock/colour.jpg' })).not.toHaveCount(0);
  await shot('play-18-made-surface.png');
  // Changed, it is another, and one step puts the one before back.
  await inspector().getByRole('button', { name: 'Change mossy rock…' }).click();
  await maker.getByRole('button', { name: 'Another one' }).click();
  await maker.getByRole('button', { name: 'Use it' }).click();
  await expect.poll(made, { timeout: 60_000 }).toMatchObject({ made_of: 'mossy-rock-2', across: 2 });
  await grass.click();
  await expect(shell().getByRole('region', { name: 'In this game' }).getByRole('button')).toHaveCount(1);
  await shell().keyboard.press('Escape');
  await inspector().getByRole('slider', { name: 'Shine' }).focus();
  await shell().keyboard.press('Control+z');
  await expect.poll(() => made().made_of).toBe('mossy-rock');
  // Said in words, Mobius writes what it is made of, and its pictures are made here.
  await grass.click();
  await shell().getByRole('button', { name: 'Make a new one…' }).click();
  await maker.getByRole('textbox', { name: 'Describe a material' }).fill('an old brick wall');
  await shell().keyboard.press('Enter');
  await expect(maker).toHaveCount(0);
  await shell().getByRole('group', { name: 'Approval needed: files.write' }).getByRole('button', { name: 'Allow once' }).click();
  await expect.poll(() => fs.existsSync(path.join(files, 'surfaces/old-wall/shine.jpg')), { timeout: 60_000 }).toBe(true);
  expect(JSON.stringify(model!.requests[0])).toContain('Its grass should be made of a surface made by rule: an old brick wall');
});

test('a real sky is seen in the game before it is taken, and its sun is dragged', async () => {
  await island();
  await mode('Build').click();
  await shell().getByRole('button', { name: 'File: Lantern Island' }).click();
  await shell().getByRole('menuitem', { name: 'How it plays and is lit' }).click();
  await part('Light');
  // The sun has its handle for as long as the card shows it.
  await expect(asked().filter({ hasText: '"sun","on":true' })).toHaveCount(1);
  const sky = () => (JSON.parse(fs.readFileSync(path.join(folder(), 'Lantern Island.json'), 'utf8')) as { sky: { real?: string; sun?: object } }).sky, was = sky();
  const changes = asked().filter({ hasText: '"do":"change"} game.json' }), before = await changes.count();
  await inspector().getByRole('button', { name: 'Small clouds' }).hover();
  await expect.poll(() => changes.count()).toBeGreaterThan(before);
  expect(sky()).toEqual(was);
  await shot('play-13-sky.png');
  await inspector().getByRole('button', { name: 'Small clouds' }).click();
  await expect.poll(sky).toEqual({ real: 'small-clouds' });
  await shell().frameLocator('.play-frame').locator('body').evaluate(() => parent.postMessage({ sun: { from: 300, height: 12 } }, '*'));
  await expect.poll(sky).toEqual({ real: 'small-clouds', sun: { from: 300, height: 12 } });
  await expect(inspector().getByText('12° high')).toBeVisible();
  // Light bounces unless one says not, which the next sky keeps.
  await inspector().getByRole('switch', { name: 'Light bounces off things' }).click();
  await expect.poll(sky).toEqual({ real: 'small-clouds', sun: { from: 300, height: 12 }, bounces: false });
  await shot('play-15-light-bounces.png');
  await inspector().getByRole('button', { name: 'Misty morning' }).click();
  await expect.poll(sky).toEqual({ real: 'misty-morning', bounces: false });
  await part('You');
  await expect(asked().filter({ hasText: '"sun","on":false' })).toHaveCount(1);
  for (let i = 0; i < 4; i++) await shell().keyboard.press('Control+z');
  await expect.poll(sky).toEqual(was);
});

test('a sky is made by hand: begun from one, at a time of day, with its clouds', async () => {
  await island();
  await mode('Build').click();
  await shell().getByRole('button', { name: 'File: Lantern Island' }).click();
  await shell().getByRole('menuitem', { name: 'How it plays and is lit' }).click();
  await part('Light');
  interface Said { made?: { time?: number; clouds?: number; seed?: number }; sun?: { from?: number } }
  const sky = () => (JSON.parse(fs.readFileSync(path.join(folder(), 'Lantern Island.json'), 'utf8')) as { sky: Said }).sky, was = sky();
  await inspector().getByRole('button', { name: 'Make your own sky' }).click();
  await expect(inspector().getByText('Time of day')).toHaveCount(0);
  expect(sky()).toEqual(was);
  await inspector().getByRole('button', { name: 'Towers' }).click();
  await expect.poll(() => sky().made).toEqual({ time: 16.7, clouds: 0.5, tall: 3.5, thin: 0.3, seed: 9 });
  await expect(inspector().getByRole('button', { name: 'Towers' })).toHaveAttribute('aria-pressed', 'true');
  await shot('play-16-your-sky.png');
  const day = inspector().getByRole('slider', { name: 'Time of day' });
  await expect(day).toHaveValue('16.7');
  await day.focus();
  await day.press('End');
  await expect.poll(() => sky().made?.time).toBe(24);
  await inspector().getByRole('button', { name: 'Other clouds' }).click();
  await expect.poll(() => sky().made?.seed).toBe(66);
  // Dragged on the picture, the moon says what time it is.
  await shell().frameLocator('.play-frame').locator('body').evaluate(() => parent.postMessage({ sun: { from: 300, height: 25 } }, '*'));
  await expect.poll(() => [sky().made?.time, sky().sun?.from]).toEqual([20, 300]);
  await inspector().getByRole('button', { name: 'All skies' }).click();
  await inspector().getByRole('button', { name: 'Small clouds' }).click();
  await expect.poll(sky).toEqual({ real: 'small-clouds' });
  await shell().keyboard.press('Control+z');
  await expect.poll(() => sky().made?.time).toBe(20);
});

test('the camera has a film look, a focus and a lens, and says only what is other', async () => {
  await island();
  await mode('Build').click();
  await shell().getByRole('button', { name: 'File: Lantern Island' }).click();
  await shell().getByRole('menuitem', { name: 'How it plays and is lit' }).click();
  await part('Picture');
  const lens = () => (JSON.parse(fs.readFileSync(path.join(folder(), 'Lantern Island.json'), 'utf8')) as { lens?: object }).lens;
  await expect(asked().filter({ hasText: '"lens","on":true' })).toHaveCount(1);
  const changes = asked().filter({ hasText: '"do":"change"} game.json' }), before = await changes.count();
  await inspector().getByRole('button', { name: 'Cinema' }).hover();
  await expect.poll(() => changes.count()).toBeGreaterThan(before);
  expect(lens()).toBeUndefined();
  await inspector().getByRole('button', { name: 'Cinema' }).click();
  await expect.poll(lens).toEqual({ look: 'cinema' });
  await inspector().getByRole('combobox', { name: 'In focus' }).click();
  await shell().getByRole('option', { name: 'Who you play' }).click();
  await expect.poll(lens).toEqual({ look: 'cinema', focus: 'you' });
  const corners = inspector().getByRole('slider', { name: 'Dark corners' });
  await corners.focus();
  await corners.press('ArrowRight');
  await expect.poll(lens).toEqual({ look: 'cinema', focus: 'you', corners: 0.05 });
  await inspector().getByRole('button', { name: 'Cinema' }).scrollIntoViewIfNeeded();
  await shot('play-19-camera.png');
  await inspector().getByRole('switch', { name: 'Gets used to the dark' }).click();
  await expect.poll(lens).toEqual({ look: 'cinema', focus: 'you', corners: 0.05, adapts: false });
  await inspector().getByRole('button', { name: 'As it is' }).click();
  await expect.poll(lens).toEqual({ focus: 'you', corners: 0.05, adapts: false });
  await part('You');
  await expect(asked().filter({ hasText: '"lens","on":false' })).toHaveCount(1);
});

test('a rule is read as steps, asks something, and shows which way it went', async () => {
  await island();
  const rules = () => (JSON.parse(fs.readFileSync(path.join(folder(), 'Lantern Island files', 'rules.json'), 'utf8')) as { rules: { do: unknown[] }[] }).rules;
  const before = rules()[0]!.do.length;
  await mode('Rules').click();
  await inspector().getByRole('button', { name: /^When the explorer first touches a lantern/ }).click();
  const steps = shell().locator('.play-steps');
  await expect(steps.getByRole('heading')).toContainText('first touches a lantern');
  await expect(inspector()).toHaveCount(0);
  // Something asked at the end, and what happens if it is not so.
  await steps.getByRole('button', { name: /^Add after: / }).click();
  await shell().getByRole('menuitem', { name: /^Ask something first/ }).click();
  await expect.poll(() => rules()[0]!.do.length).toBe(before + 1);
  await steps.getByRole('button', { name: 'No: Nothing' }).click();
  await shell().getByRole('menuitem', { name: 'The screen shakes' }).click();
  await expect.poll(() => rules()[0]!.do.at(-1)).toMatchObject({ choose: { yes: [], no: ['shake'] } });
  await shot('play-12-steps.png');
  // A card is changed where it stands.
  await steps.getByRole('button', { name: /^If: / }).click();
  await shell().getByRole('dialog').getByRole('combobox', { name: 'What is asked' }).click();
  await shell().getByRole('option', { name: /chance comes up/ }).click();
  await expect.poll(() => rules()[0]!.do.at(-1)).toMatchObject({ choose: { if: { chance: 0.5 }, no: ['shake'] } });
  await shell().keyboard.press('Escape');
  // While it is played it stays, and the way it took is lit.
  await mode('Play').click();
  await shell().getByRole('button', { name: 'Start again' }).click();
  await expect(steps.getByRole('status')).toContainText('Happened just now');
  await expect(steps.locator('.play-step[data-went][data-side="no"]')).toHaveCount(1);
  await expect(steps.locator('.play-step[data-went][data-side="yes"]')).toHaveCount(0);
  await shot('play-13-went.png');
  await steps.getByRole('radio', { name: 'Words' }).click();
  await expect(steps.getByRole('listitem').filter({ hasText: 'Otherwise' })).toHaveCount(1);
  await shot('play-14-words.png');
  // As code, which is steps again until it says more than they can; then it is a script of its own.
  await steps.getByRole('radio', { name: 'Code' }).click();
  const code = steps.getByRole('textbox', { name: 'Code' });
  await expect(code).toHaveValue(/light\(it\);[\s\S]*if \(random\(\) < 0.5\) \{\n\} else \{\n {2}shake\(\);\n\}\n$/);
  await code.fill('light(it)\nwait(2)\n');
  await expect.poll(() => rules()[0]!.do).toEqual([{ light: 'it' }, { wait: 2 }]);
  await code.press('Control+End');
  await code.pressSequentially("for (let i = 0; i < 3; i++) {\nsay('Light ' + i);", { delay: 5 });
  await expect(code).toHaveValue("light(it)\nwait(2)\nfor (let i = 0; i < 3; i++) {\n  say('Light ' + i);\n}");
  await expect.poll(() => rules()[0]!.do).toEqual([{ run: expect.stringMatching(/^when-the-explorer-first-touches/) }]);
  const scripts = path.join(folder(), 'Lantern Island files', 'scripts');
  await expect.poll(() => filesIn(scripts).map((f) => fs.readFileSync(path.join(scripts, f), 'utf8'))).toEqual([await code.inputValue()]);
  await expect(asked().filter({ hasText: 'scripts/when-the-explorer' }).first()).toBeAttached();
  await shot('play-15-code.png');
  await steps.getByRole('radio', { name: 'Steps' }).click();
  await steps.getByRole('button', { name: 'Then: Runs its code' }).click();
  await shell().getByRole('button', { name: 'Show the code' }).click();
  await code.fill('shake()');
  await expect.poll(() => rules()[0]!.do).toEqual(['shake']);
  await expect.poll(() => filesIn(scripts)).toEqual([]);
  await steps.getByRole('button', { name: 'Close' }).click();
  await expect(steps).toHaveCount(0);
});

test('a game whose graphics are taken away says so, and is started again', async () => {
  await island();
  await game().locator('body').evaluate(() => { parent.postMessage({ stopped: 'graphics' }, '*'); });
  await expect(shell().getByRole('alert')).toContainText('graphics started again');
  await shell().getByRole('button', { name: 'Start it again' }).click();
  await expect(shell().getByRole('alert')).toHaveCount(0);
  await expect(asked().first()).toHaveText('{"do":"open"}');
});

test('what happens when is read and changed as sentences, and a page to share is saved', async () => {
  await island();
  await mode('Rules').click();
  const lit = inspector().getByRole('region', { name: 'When the explorer first touches a lantern' });
  await expect(lit).toContainText('It lights up');
  await expect(inspector().getByRole('region', { name: 'When all 8 lanterns are lit' })).toContainText('You win');
  await shot('play-04-rules.png');
  await lit.getByRole('button', { name: 'Add what happens' }).click();
  await shell().getByRole('menuitem', { name: 'It disappears' }).click();
  await expect.poll(() => read('Lantern Island files/rules.json').rules[0]!.do).toContainEqual({ vanish: 'it' });
  await expect(asked().last()).toHaveText('{"do":"change"} rules.json');
  // Another sound is chosen where it is, and then taken away.
  await lit.getByRole('combobox', { name: 'Plays' }).click();
  await shell().getByRole('option', { name: 'Gem' }).click();
  await expect.poll(() => read('Lantern Island files/rules.json').rules[0]!.do).toContainEqual({ play: 'gem' });
  await lit.getByRole('combobox', { name: 'Plays' }).hover();
  await lit.getByRole('button', { name: 'Take away “Gem plays”' }).click();
  await expect.poll(() => read('Lantern Island files/rules.json').rules[0]!.do).not.toContainEqual({ play: 'gem' });
  // Those of one kind of thing.
  await openList();
  await list().getByRole('button', { name: /^Lighthouse/ }).first().click();
  await mode('Rules').click();
  await expect(inspector().getByRole('region')).toHaveCount(1);

  const said = shell().locator('.play-word');
  await barShare(shell()).click();
  await shell().getByRole('menuitem', { name: 'Save as a web page' }).click();
  await expect(said).toContainText('Saved as Lantern Island.html');
  expect(fs.readFileSync(path.join(userData, 'workspace', 'Exports', 'Lantern Island.html'), 'utf8')).toContain('models/explorer.glb');
  await barShare(shell()).click();
  await shell().getByRole('menuitem', { name: /^Can it be won/ }).click();
  await expect(said).toContainText(/Yes\. Mobius won it in \d+ (seconds|minutes)/, { timeout: 60_000 });
  await shot('play-05-share.png');
  await shot('play-05-share.png');
});

test('Mobius changes the game while it plays, and what is different is kept or put back', async () => {
  const higher = fs.readFileSync(path.resolve(import.meta.dirname, '../../../../../crates/mobius-play/world/games/lantern-island/game.json'), 'utf8').replace(/"jump": [\d.]+/, '"jump": 1.8');
  await island([callsTool('files-write', { path: 'play/Games/Lantern Island.json', content: higher }), says(['Jumps go higher now.'])]);

  // Said over the game, which goes on.
  await barTools(shell()).getByRole('button', { name: 'Change it' }).click();
  await shot('play-06-say.png');
  await shell().getByRole('textbox', { name: 'What should be different?' }).fill('Make the jump higher');
  await shell().keyboard.press('Enter');
  await shell().getByRole('group', { name: 'Approval needed: files.write' }).getByRole('button', { name: 'Allow once' }).click();
  const said = shell().locator('.play-kept');
  await expect(said).toContainText('Jump is now 1.8 m, was 1.2 m', { timeout: 15_000 });
  expect(JSON.stringify(model!.requests[0])).toContain('Make the jump higher');
  expect(read('Lantern Island.json').moves.jump).toBe(1.8);
  await expect(asked().filter({ hasText: '{"do":"change"} game.json' })).toHaveCount(1);
  await shot('play-06-kept.png');
  await said.getByRole('button', { name: 'Discard' }).click();
  await expect.poll(() => read('Lantern Island.json').moves.jump).toBe(1.2);
  await expect(said).toHaveCount(0);
  await expect(asked().filter({ hasText: '{"do":"change"} game.json' })).toHaveCount(2);
});

type Mind = { then: string; sees: number; throws?: string };
const trail = <T,>(name: string) => JSON.parse(fs.readFileSync(path.join(folder(), 'Lantern Trail files', name), 'utf8')) as T;
const rules = () => trail<{ rules: { in?: string; when: Record<string, unknown>; do: unknown[] }[] }>('rules.json').rules;
async function openTrail(): Promise<void> {
  await start();
  await shell().getByRole('button', { name: /^Lantern Trail/ }).click();
  await expect(asked().first()).toHaveText('{"do":"open"}');
}

test('one goes back to before a fall, makes the gap smaller, and plays on from there', async () => {
  await island();
  const kinds = () => filesIn(path.join(folder(), 'Lantern Island files', 'squares')).flatMap((f) => read(`Lantern Island files/squares/${f}`).things).filter((t) => t.kind === 'middle-island');
  const was = kinds()[0]!.at;
  await expect(asked().filter({ hasText: '{"do":"remember","on":true}' })).toBeAttached();
  await barTools(shell()).getByRole('button', { name: 'Go back' }).click();
  const back = shell().getByRole('group', { name: 'Go back' }), when = back.getByRole('slider', { name: 'When' });
  await expect(when).toBeFocused();
  await expect(when).toHaveAttribute('aria-valuetext', '25 seconds ago. Just before you fell');
  await shot('play-09-back.png');
  await shell().keyboard.press('ArrowRight');
  await expect(asked().last()).toHaveText('{"do":"back","to":15.75}');
  await expect(shell().locator('.play-spot')).toContainText('Fell here 2 times');
  await shell().getByRole('button', { name: 'Move it closer' }).click();
  await expect.poll(() => kinds().find((t) => t.at[0] !== was[0] && Math.abs(t.at[0]! - (was[0]! - 0.5)) < 0.01)?.kind).toBe('middle-island');
  await back.getByRole('button', { name: 'Play from here' }).click();
  await expect(back).toBeHidden();
  await expect(asked().last()).toHaveText('{"do":"play_on","now":false}');
  // Backspace, in the game, goes back; Escape goes on from now.
  await game().locator('canvas').press('Backspace');
  await expect(back).toBeVisible();
  await shell().keyboard.press('Escape');
  await expect(back).toBeHidden();
  await expect(asked().last()).toHaveText('{"do":"play_on","now":true}');
  await expect(mode('Play')).toBeChecked();
});

test('one that moves by itself is a sentence whose words are pressed, and is tried from just out of its sight', async () => {
  await openTrail();
  await mode('Build').click();
  await shell().getByRole('button', { name: 'File: Lantern Trail' }).click();
  await shell().getByRole('menuitem', { name: /^In this game/ }).click();
  await list().getByRole('region', { name: 'Who lives here' }).getByRole('button', { name: /^Shades/ }).click();
  await expect(inspector()).toContainText('When it sees you, it chases you.');
  await expect(inspector()).toContainText('When it catches you, you lose a heart.');
  await shot('play-07-shade.png');
  const mind = () => trail<{ mind: Mind }>('kinds/shade.json').mind;
  const pick = async (words: RegExp, to: string) => { await inspector().getByRole('button', { name: words }).click(); await shell().getByRole('menuitemradio', { name: to }).click(); };
  await pick(/^When it catches you/, 'You go back');
  await expect.poll(() => rules().find((r) => JSON.stringify(r.when).includes('"touches":{"what":"shade"'))!.do).toEqual(['back_to_start', { play: 'back' }]);
  await pick(/^When it sees you/, 'Throws something');
  await expect.poll(mind).toMatchObject({ then: 'throws', throws: 'snowball' });
  await expect(inspector()).toContainText('It throws a snowball.');
  await shell().keyboard.press('Control+z');
  await expect.poll(mind).toMatchObject({ then: 'chases' });

  // What it sees and where it walks are dragged on the ground, in the game.
  await game().getByRole('button', { name: 'Sees' }).click();
  await expect.poll(() => mind().sees).toBe(9.5);
  await expect(inspector().getByRole('slider', { name: 'Sees' })).toHaveAttribute('aria-valuetext', '9.5 m');
  await game().getByRole('button', { name: 'Round' }).click();
  await expect.poll(() => fs.readFileSync(path.join(folder(), 'Lantern Trail files', 'squares', '0_0.json'), 'utf8') + filesIn(path.join(folder(), 'Lantern Trail files', 'squares')).map((f) => fs.readFileSync(path.join(folder(), 'Lantern Trail files', 'squares', f), 'utf8')).join('')).toContain('"round":[[1,2,0],[3,0,0]]');
  await part('Place');
  await expect(inspector().getByRole('slider', { name: 'Size' })).toBeVisible();

  await inspector().getByRole('button', { name: 'Try this one' }).click();
  await expect(mode('Play')).toBeChecked();
  await expect(asked().last()).toHaveText('{"do":"near","id":"shade-1"}');
  await expect(asked().filter({ hasText: '{"do":"build","on":false}' }).last()).toBeAttached();
});

test('somebody is given a voice, and each of their lines is said once and kept in the game', async () => {
  await openTrail();
  // Mobius's voice is several hundred megabytes that a test's computer has not: a short sound takes its place.
  const sound = fs.readFileSync(path.join(import.meta.dirname, '../../../../../crates/mobius-audio/game-sounds/button.ogg')).toString('base64');
  const names = (words: string, voices: Voice[]) => voices.map((v) => [JSON.stringify([words, v]), lineFile(v, words)]);
  const likeA: Voice = { of: 'hank', like: 'ghost' }, files = names('Who goes there?', [{ of: 'hank' }, likeA]);
  await shell().locator('body').evaluate((_, { sound, files }) => {
    const play = window.mobius.play!, known = new Map(files as [string, string][]);
    play.voiceReady = () => Promise.resolve({ ok: true, ready: true });
    play.voice = (words, voice) => { const file = known.get(JSON.stringify([words, voice])); return Promise.resolve(file ? { ok: true, file, base64: sound } : { ok: false, message: `${words} ${JSON.stringify(voice)}` } as never); };
  }, { sound, files });
  await mode('Build').click();
  await shell().getByRole('button', { name: 'File: Lantern Trail' }).click();
  await shell().getByRole('menuitem', { name: /^In this game/ }).click();
  await list().getByRole('region', { name: 'Who lives here' }).getByRole('button', { name: /^Shades/ }).click();
  const pick = async (words: RegExp | string, to: string | RegExp) => { await inspector().getByRole('button', { name: words }).click(); await shell().getByRole('menuitemradio', { name: to }).click(); };
  await pick(/^When it sees you/, /^Talks/);
  const line = inspector().getByRole('textbox', { name: 'It says' });
  await line.fill('Who goes there?');
  await line.press('Enter');
  const voice = inspector().getByRole('group', { name: 'Voice' }), kind = () => trail<{ voice?: Voice }>('kinds/shade.json').voice, kept = () => { try { return filesIn(path.join(folder(), 'Lantern Trail files', 'voices')); } catch { return []; } };
  await expect(voice).toContainText('It speaks with no voice');
  await voice.getByRole('button', { name: /^Voice/ }).click();
  await shell().getByRole('menuitemradio', { name: /^Hank/ }).click();
  await expect.poll(kind).toEqual({ of: 'hank' });
  await voice.getByRole('button', { name: /^Like/ }).click();
  await shell().getByRole('menuitemradio', { name: /ghost/ }).click();
  await expect.poll(kind).toEqual(likeA);
  await expect.poll(kept).toContain(lineFile(likeA, 'Who goes there?').slice(7));
  await expect(asked().filter({ hasText: lineFile(likeA, 'Who goes there?') })).not.toHaveCount(0);
  await voice.scrollIntoViewIfNeeded();
  await shot('play-28-voice.png');
  await expect(voice.getByRole('button', { name: 'Hear it' })).toBeEnabled();
});

test('where a game is seen from is chosen from small pictures of it', async () => {
  await openTrail();
  await mode('Build').click();
  await shell().getByRole('button', { name: 'File: Lantern Trail' }).click();
  await shell().getByRole('menuitem', { name: 'How it plays and is lit' }).click();
  const camera = () => (JSON.parse(fs.readFileSync(path.join(folder(), 'Lantern Trail.json'), 'utf8')) as { camera?: object }).camera;
  await part('Picture');
  const views = inspector().getByRole('group', { name: 'View' });
  await expect(views.locator('img')).toHaveCount(4);
  await expect(views.getByRole('radio', { name: 'From behind' })).toBeChecked();
  await views.getByRole('radio', { name: 'From the side' }).click();
  await expect(inspector().getByText('13 m away')).toBeVisible();
  await expect.poll(camera).toEqual({ view: 'side' });
  await shot('play-20-views.png');
  // The pictures show what it looks like from each, so another choice needs no new ones.
  await views.getByRole('radio', { name: 'From the side' }).press('ArrowRight');
  await expect(views.getByRole('radio', { name: 'Through their eyes' })).toBeChecked();
  await expect(inspector().getByText('How wide you see')).toBeVisible();
  await expect.poll(camera).toEqual({ view: 'eyes' });
  await expect(asked().filter({ hasText: '"do":"views"' })).toHaveCount(1);
  await views.getByRole('radio', { name: 'From behind' }).click();
  await expect.poll(camera).toBeUndefined();
});

test('the ground is shaped with a brush, and trees are scattered over it', async () => {
  await openTrail();
  await mode('Build').click();
  const ground = barTools(shell()).getByRole('button', { name: 'Ground' });
  await ground.click();
  const brushes = shell().getByRole('toolbar', { name: 'Shape the ground' });
  await expect(brushes.getByRole('button')).toHaveText(['Raise', 'Lower', 'Smooth', 'Path', 'Road', 'Grass', 'Trees', 'Rocks', 'Water']);
  await expect(brushes.getByRole('button', { name: 'Path' })).toHaveAttribute('aria-pressed', 'true');
  await expect(asked().last()).toHaveText('{"do":"brush","with":"path"}');
  const stroke = { do: 'path', along: [[0, 0], [1, 0.5]], wide: 1.4, by: 0.5 }, id = 'start-island-1';
  const says = (what: object) => game().locator('body').evaluate((_, w) => { parent.postMessage(w, '*'); }, what);
  await says({ shaped: { id, stroke, moved: [], start: null } });
  const changes = asked().filter({ hasText: '"do":"change"' });
  await expect(changes.last()).toContainText('squares/');
  await brushes.getByRole('button', { name: 'Trees' }).click();
  await expect(asked().last()).toHaveText('{"do":"brush","with":"trees"}');
  const had = await changes.count();
  await says({ scattered: { what: 'trees', at: [[1, 1, 0], [2, 2, 0]] } });
  await expect.poll(() => changes.count()).toBeGreaterThan(had);
  await shell().keyboard.press('Control+z');
  await shell().keyboard.press('Escape');
  await expect(brushes).toHaveCount(0);
  await expect(asked().last()).toHaveText('{"do":"brush","with":null}');
  await expect(ground).toHaveAttribute('aria-pressed', 'false');
});

test('a road is drawn and made a race, and a car is driven along it', async () => {
  await island();
  expect(thing('tree-1')).toBeTruthy();
  await mode('Build').click();
  await barTools(shell()).getByRole('button', { name: 'Ground' }).click();
  await shell().getByRole('toolbar', { name: 'Shape the ground' }).getByRole('button', { name: 'Road' }).click();
  await expect(asked().last()).toHaveText('{"do":"brush","with":"road"}');
  await game().getByRole('button', { name: 'Draw road' }).click();
  const road = () => (thing('start-island-1') as Thing & { ground?: { do: string; of?: string; race?: { laps: number; others: string[] } }[] })?.ground?.[0];
  await expect.poll(() => road()?.do).toBe('road');
  await expect.poll(() => thing('lantern-1')?.at).toEqual([1, 2, 3]);
  expect(thing('tree-1')).toBeUndefined();

  // Its card: what it is made of, and the race along it, which needs a car.
  await inspector().getByRole('radio', { name: 'Gravel' }).click();
  await expect.poll(() => road()?.of).toBe('gravel');
  await inspector().getByRole('button', { name: /^The race along it/ }).click();
  await shell().getByRole('menuitemradio', { name: 'A race' }).click();
  await expect.poll(() => road()?.race?.laps).toBe(3);
  await expect(inspector()).toContainText('It begins once you drive a car.');
  await inspector().getByRole('button', { name: 'Drive a car' }).click();
  await expect.poll(() => (read('Lantern Island.json') as unknown as { play: string }).play).toBe('car');
  await inspector().getByRole('button', { name: /^Laps/ }).click();
  await shell().getByRole('menuitemradio', { name: '5 laps' }).click();
  await expect.poll(() => road()?.race?.laps).toBe(5);
  await inspector().getByRole('button', { name: /^Against/ }).click();
  await shell().getByRole('menuitemradio', { name: '2 others' }).click();
  await expect.poll(() => road()?.race?.others).toEqual(['car', 'car']);
  await shot('play-30-road.png');
  await shell().keyboard.press('Delete');
  await expect(asked().last()).toHaveText('{"do":"less_road"}');

  // The car's own card, once the brush is put away: how it goes, and getting out of it.
  await barTools(shell()).getByRole('button', { name: 'Ground' }).click();
  await shell().getByRole('button', { name: 'File: Lantern Island' }).click();
  await shell().getByRole('menuitem', { name: 'How it plays and is lit' }).click();
  await expect(inspector()).toContainText('You drive it. It is quick, it grips well and it slides a little in a sharp bend.');
  await shot('play-31-car.png');
  await inspector().getByRole('button', { name: /^It grips/ }).click();
  await shell().getByRole('menuitemradio', { name: 'Badly' }).click();
  await expect.poll(() => fs.readFileSync(path.join(folder(), 'Lantern Island files', 'kinds', 'car.json'), 'utf8')).toContain('"grip": 0.7');
  await inspector().getByRole('button', { name: /^Who drives it/ }).click();
  await shell().getByRole('menuitemradio', { name: 'You can get in and out' }).click();
  await expect.poll(() => thing('car-1')?.kind).toBe('car');
  await expect.poll(() => (read('Lantern Island.json') as unknown as { play: string }).play).toBe('explorer');
});

test('levels are a map with how each went, and one is added, named, joined another way and taken out', async () => {
  await openTrail();
  await mode('Build').click();
  await barTools(shell()).getByRole('button', { name: 'Levels' }).click();
  const map = shell().getByRole('region', { name: 'Levels of Lantern Trail' }), level = (name: string) => map.getByRole('region', { name, exact: true });
  await expect(level('Night Watch')).toContainText(/\d+ s/, { timeout: 60_000 });
  await expect(level('First Light').getByRole('meter')).not.toHaveAttribute('aria-valuenow', '0');
  await expect(map.getByRole('button', { name: 'Through the gate' })).toBeVisible();
  // Each is shown in the game behind, for its picture.
  for (const id of ['snow-harbor', 'night-watch']) await expect(asked().filter({ hasText: `{"do":"level","id":"${id}"}` }).first()).toBeAttached({ timeout: 20_000 });
  await expect(level('Night Watch').locator('img')).toBeVisible({ timeout: 20_000 });
  await shot('play-08-levels.png');

  await map.getByRole('button', { name: 'Through the gate' }).click();
  await shell().getByRole('menuitem', { name: 'All lanterns lit' }).click();
  await expect(map.getByRole('button', { name: 'All lanterns lit' })).toHaveCount(2);

  await map.getByRole('toolbar', { name: 'Levels' }).getByRole('button', { name: 'New level' }).click();
  await shell().getByRole('menuitem', { name: 'Only the ground one starts on' }).click();
  await map.getByRole('textbox', { name: 'What it is called' }).fill('Deep Cave');
  await shell().keyboard.press('Enter');
  await expect(level('Deep Cave')).toBeVisible();
  await expect.poll(() => trail<{ name: string }>('levels/level-4/level.json').name).toBe('Deep Cave');
  await expect.poll(() => rules().filter((r) => r.do.includes('win')).map((r) => r.in)).toEqual(['level-4']);

  // Pressed once more, it is built in: what is added then is its own.
  await level('Night Watch').getByRole('button', { name: 'Night Watch', exact: true }).first().click();
  await level('Night Watch').getByRole('button', { name: 'Night Watch: build in it' }).click();
  await expect(map).toHaveCount(0);
  await expect(asked().filter({ hasText: '{"do":"level","id":"night-watch"}' }).last()).toBeAttached();
  await shell().getByRole('toolbar', { name: 'Add to the game' }).getByRole('button', { name: 'Add: Lantern', exact: true }).click();
  await expect(asked().last()).toHaveText(/^\{"do":"choose"|levels\/night-watch\/squares/);
  await expect(asked().filter({ hasText: '{"do":"change"} levels/night-watch/squares/' }).first()).toBeAttached();

  await barTools(shell()).getByRole('button', { name: 'Levels' }).click();
  await level('Deep Cave').locator('.play-level-name').click();
  await shell().getByRole('menuitem', { name: 'Delete' }).click();
  await expect(level('Deep Cave')).toHaveCount(0);
  await expect.poll(() => rules().filter((r) => r.do.includes('win')).map((r) => r.in)).toEqual(['night-watch']);
});

test('a game is made from words, and opens as Mobius starts it', async () => {
  await start([callsTool('play-start', { path: 'play/Games/Acorns.json', from: 'open-ground' }), says(['Collect every acorn before the snow.'])]);
  await shell().getByRole('textbox', { name: 'What do you want to play?' }).fill('A fox who collects acorns');
  await shell().getByRole('button', { name: 'Make it' }).click();
  await shell().getByRole('button', { name: /^Allow/ }).first().click({ timeout: 10_000 }).catch(() => undefined);
  await expect(asked().first()).toHaveText('{"do":"open"}', { timeout: 15_000 });
  expect(JSON.stringify(model!.requests[0])).toContain('A fox who collects acorns');
  expect(fs.existsSync(path.join(folder(), 'Acorns files', 'kinds', 'lantern.json'))).toBe(true);
  await expect(shell().locator('.play-kept')).toContainText('A new game', { timeout: 15_000 });
  await shell().locator('.play-kept').getByRole('button', { name: 'Keep' }).click();
  await expect(shell().locator('.play-kept')).toHaveCount(0);
});

test('a flat game is painted square by square, its layers are moved nearer, and a run is drawn in Paint', async () => {
  await start();
  await shell().getByRole('button', { name: /^Acorn Wood/ }).click();
  await expect(asked().first()).toHaveText('{"do":"open"}');
  const beside = path.join(folder(), 'Acorn Wood files'), read = <T,>(file: string) => JSON.parse(fs.readFileSync(path.join(beside, file), 'utf8')) as T;
  type Sheet = { rows: string[]; layers: { name: string; away: number }[] };
  await mode('Build').click();
  const foot = (name: string) => shell().getByRole('toolbar', { name });

  // Ground: what it is painted with is in the card, and what was painted is a row of the level.
  await foot('Add to the game').getByRole('button', { name: 'Ground' }).click();
  await expect(asked().last()).toHaveText('{"do":"paint","with":"meadow"}');
  await inspector().getByRole('radio', { name: 'Stone' }).click();
  await expect(asked().last()).toHaveText('{"do":"paint","with":"stone"}');
  await shot('play-flat-01-ground.png');
  const was = read<Sheet>('flat.json').rows;
  await game().getByRole('button', { name: 'Paint squares' }).click();
  await expect.poll(() => read<Sheet>('flat.json').rows.at(-5)?.slice(8, 12)).toBe('#%%#');
  await expect(asked().last()).toHaveText('{"do":"change"} flat.json');
  await shell().getByRole('button', { name: 'Undo' }).click();
  await expect.poll(() => read<Sheet>('flat.json').rows).toEqual(was);
  await shell().keyboard.press('Escape');
  await expect(asked().filter({ hasText: '{"do":"paint","with":null}' })).toHaveCount(1);

  // Near and far: one is pressed and comes nearer.
  await barTools(shell()).getByRole('button', { name: 'Near and far' }).click();
  await expect(asked().last()).toHaveText('{"do":"depths","on":true,"layer":null}');
  await expect(foot('Near and far').getByRole('button')).toHaveText(['New…', 'Sky', 'Sun', 'Mountains', 'Hills', 'The game', 'Leaves']);
  await game().getByRole('button', { name: 'Layer' }).click();
  await expect(foot('Near and far').getByRole('button', { name: 'Mountains' })).toHaveAttribute('aria-pressed', 'true');
  await inspector().getByRole('button', { name: /^It is/ }).click();
  await shell().getByRole('menuitemradio', { name: 'Close behind the game' }).click();
  await expect.poll(() => read<Sheet>('flat.json').layers[2]).toMatchObject({ name: 'Mountains', away: 8 });
  await shot('play-flat-02-far.png');
  await barTools(shell()).getByRole('button', { name: 'Near and far' }).click();

  // The one you play says how it moves, and has its drawings.
  await game().getByRole('button', { name: 'You' }).click();
  await inspector().getByRole('button', { name: /^In the air it/ }).click();
  await shell().getByRole('menuitemradio', { name: /three times/i }).click();
  await expect.poll(() => (JSON.parse(fs.readFileSync(path.join(folder(), 'Acorn Wood.json'), 'utf8')) as { moves: unknown }).moves).toEqual({ speed: 6.4, jump: 2.3, jumps: 3 });
  const strip = inspector().getByRole('button', { name: 'Runs: 8 drawings, 14 a second' });
  await strip.click();
  await expect(strip.locator('.play-cell')).toHaveCount(6);
  await shot('play-flat-03-fox.png');
  await inspector().getByRole('button', { name: 'Draw in Paint' }).click();

  // There it is an animation with a frame for each drawing. One more there is one more in the game.
  const timeline = shell().getByRole('group', { name: 'Timeline' });
  await expect(timeline.getByRole('button', { name: /^Frame/ })).toHaveText('Frame 1 of 8');
  await expect.poll(() => read<{ look: { drawn: { moves: { run: { paint?: string } } } } }>('kinds/fox.json').look.drawn.moves.run.paint).toBe('Acorn Wood, Fox run');
  await shot('play-flat-04-paint.png');
  await timeline.getByRole('button', { name: 'New drawing' }).click();
  await expect(timeline.getByRole('button', { name: /^Frame/ })).toContainText('of 9');
  await shell().waitForTimeout(1500);
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Play');
  await shell().getByRole('option', { name: /^Play/ }).first().click({ timeout: 5000 });
  await shot('play-flat-05-back.png');
  await expect.poll(() => read<{ look: { drawn: { moves: { run: { drawings: number } } } } }>('kinds/fox.json').look.drawn.moves.run.drawings, { timeout: 15_000 }).toBe(9);
});
