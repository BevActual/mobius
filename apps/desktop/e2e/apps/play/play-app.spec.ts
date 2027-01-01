import { expect, test, type FrameLocator, type Locator } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { LOCAL, barShare, barTools, launch, removeTestData, startFixture, type Fixture, type Launched } from '../../harness';
import { callsTool, says, startModel, type ModelFixture, type ModelReply } from '../../model-fixture';

/**
 * The Play app over a stand-in for the engine's page: it takes the same messages (crates/mobius-play/src/live.rs) and
 * writes down what it is asked, since a test's computer may have no graphics card. The engine itself is tested in
 * crates/mobius-play, and with MOBIUS_PLAY_PAGE (a folder web/make.mjs made) the last test here plays a real game.
 */
const STAND_IN = `<!doctype html><meta charset="utf-8"><title>Play</title><!--game-->
<style>body { margin: 0; height: 100vh; background: #46559a } </style>
<canvas tabindex="0"></canvas><ol></ol><button id="move">Move</button><button id="pick">Pick</button>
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
  if (ask.do === 'change') { const bad = Object.entries(files).find(([p, t]) => p.endsWith('.json') && t.includes('wrongword')); tell(bad ? { refused: bad[0] + ' has a word it should not.' } : { opened: 'x', changed: true }); }
});
document.querySelector('#move').onclick = () => tell({ moved: { id: 'lantern-2', at: [1.23456, 2, 0.5] } });
document.querySelector('#pick').onclick = () => tell({ chosen: 'lantern-1' });
addEventListener('pointerdown', () => tell({ pressed: true }), true);
addEventListener('keydown', (e) => { document.body.dataset.keys = (document.body.dataset.keys ?? '') + e.key; if (e.key === 'Escape') tell({ key: { key: 'Escape', code: 'Escape', ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, repeat: false } }); });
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
const thing = (id: string): Thing | undefined => fs.readdirSync(path.join(folder(), 'Lantern Island files', 'squares')).filter((f) => f.endsWith('.json')).flatMap((f) => read(`Lantern Island files/squares/${f}`).things).find((t) => t.id === id);
const inspector = (): Locator => shell().locator('.play-inspector');
const list = (): Locator => shell().locator('.play-list');
/** What is in the game, which opens over it. */
const openList = async () => { await shell().getByRole('button', { name: 'File: Lantern Island' }).click(); await shell().getByRole('menuitem', { name: /^In this game/ }).click(); };
const game = (): FrameLocator => shell().frameLocator('.play-frame');
const asked = (): Locator => game().locator('li');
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
  await inspector().getByRole('radio', { name: 'Night' }).click();
  await expect.poll(() => fs.readFileSync(path.join(folder(), 'Lantern Island.json'), 'utf8')).toContain('#0b1230');
  await expect(asked().last()).toHaveText('{"do":"change"} game.json');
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
  await lit.getByText('Chime plays').hover();
  await lit.getByRole('button', { name: 'Take away “Chime plays”' }).click();
  await expect.poll(() => read('Lantern Island files/rules.json').rules[0]!.do).not.toContainEqual({ play: 'chime' });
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
