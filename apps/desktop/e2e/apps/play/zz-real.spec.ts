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

test('real', async () => {
  test.setTimeout(560_000);
  await start([], '/tmp/page');
  await shell().setViewportSize({ width: 1280, height: 800 });
  await shot('r0.png');
  await shell().getByRole('button', { name: /^Lantern Island/ }).click();
  await expect(shell().locator('.play-stage')).toHaveAttribute('data-state', 'going', { timeout: 200_000 });
  await shell().waitForTimeout(25_000);
  await shot('r1-play.png');
  await mode('Build').click(); await shell().waitForTimeout(8_000);
  await shot('r2-build.png');
  await openList(); await shot('r3-list.png');
  await list().getByRole('button', { name: /^Lanterns/ }).first().click(); await shell().waitForTimeout(12_000);
  await shot('r4-thing.png');
  await mode('Rules').click(); await shell().waitForTimeout(4_000); await shot('r5-rules.png');
  await mode('Play').click(); await barTools(shell()).getByRole('button', { name: 'Change it' }).click(); await shell().waitForTimeout(6_000); await shot('r6-say.png');
});
