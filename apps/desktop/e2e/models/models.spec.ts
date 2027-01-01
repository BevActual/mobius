import { expect, test, type Locator } from '@playwright/test';
import fs from 'node:fs';
import { createServer } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { choose, findSetting, launch, startFixture, type Fixture, type Launched, removeTestData, openSettings, goToSection } from '../harness';
import { fakeLlama, patterned, startHub, type FakeHub, type FakeRepo } from '../hub-fixture';
import { says, startModel, type ModelFixture } from '../model-fixture';

let fixture: Fixture;
let hub: FakeHub | undefined;
let mobius: Launched | undefined;
let model: ModelFixture | undefined;

test.beforeEach(async () => {
  fixture = await startFixture();
});
test.afterEach(async () => {
  await mobius?.close();
  mobius = undefined;
  await hub?.close();
  hub = undefined;
  await model?.close();
  model = undefined;
  await fixture.close();
});

const repos = (): FakeRepo[] => [
  { id: 'acme/Tiny-1B-GGUF', downloads: 5000, files: [{ path: 'Tiny-1B-Q4_K_M.gguf', bytes: patterned(300_000) }, { path: 'Tiny-1B-Q8_0.gguf', bytes: patterned(500_000) }, { path: 'Tiny-1B-draft-Q8_0.gguf', bytes: patterned(900) }] },
  { id: 'acme/Voice-GGUF', pipeline_tag: 'text-to-speech', files: [{ path: 'Voice-Q8_0.gguf', bytes: patterned(1000) }] },
  { id: 'other/Coder-3B-GGUF', downloads: 300, files: [{ path: 'Coder-3B-Q4_K_M.gguf', bytes: patterned(400_000) }] },
];

/** The same computer on every machine: a graphics card with 8 GB, and 32 GB memory. What fits depends on it. */
const GB = 1e9;
const PRETEND_COMPUTER = JSON.stringify({ gpu_name: 'Test GPU', vram_total: 8 * GB, vram_free: 7 * GB, ram_total: 32 * GB, ram_free: 24 * GB });

async function start(options: { slowMs?: number; down?: number; llama?: string | null; userData?: string; repoList?: FakeRepo[]; agent?: Record<string, string> } = {}): Promise<Launched> {
  hub = await startHub(options.repoList ?? repos(), { ...(options.slowMs ? { slowMs: options.slowMs } : {}), ...(options.down ? { down: options.down } : {}) });
  const llama = options.llama === undefined ? fakeLlama() : options.llama;
  mobius = await launch(fixture.origin + '/', {
    env: { ...options.agent, MOBIUS_TEST_HUB: hub.url, MOBIUS_TEST_HARDWARE: PRETEND_COMPUTER, ...(llama ? { MOBIUS_TEST_LLAMA: llama } : { MOBIUS_TEST_LLAMA: 'C:/no/such/llama-server.exe' }) },
    ...(options.userData ? { userData: options.userData } : {}),
  });
  return mobius;
}
const shell = () => mobius!.shell;
const page = (): Locator => shell().getByRole('region', { name: 'Settings' });
const openLocal = async () => {
  await openSettings(shell());
  await goToSection(shell(), 'Models on this computer');
  await page().locator('.settings-group[aria-label="Models on this computer"]').scrollIntoViewIfNeeded();
};
const closeSettings = () => shell().keyboard.press('Escape');
const results = () => page().getByRole('list', { name: 'Model results' });
const mine = () => page().getByRole('list', { name: 'Models on this computer' });
const suggest = () => page().getByRole('button', { name: 'Suggest for this computer' }).click();

test('the page describes the computer and starts out empty', async () => {
  await start();
  await openLocal();
  await expect(page().getByText('Test GPU, 8.0 GB graphics memory (7.0 GB free). 32.0 GB memory (24.0 GB free).')).toBeVisible();
  await expect(page().getByText('Nothing is running.')).toBeVisible();
  await expect(page().getByText('No models yet.')).toBeVisible();
  await expect(page().getByText(/No engine yet/)).toHaveCount(0);
});

test('without llama.cpp the page says so and nothing can be run', async () => {
  await start({ llama: null });
  await openLocal();
  await expect(page().getByText(/No engine yet/)).toBeVisible();
});

test('suggestions come from Hugging Face, skip what is not a chat model or a helper file, and say how each would run', async () => {
  await start();
  await openLocal();
  await suggest();
  await expect(results().getByRole('listitem')).toHaveCount(2);
  await expect(results()).toContainText('acme/Tiny-1B-GGUF');
  await expect(results()).toContainText('other/Coder-3B-GGUF');
  await expect(results()).not.toContainText('Voice');
  await expect(results().getByRole('listitem').first()).toContainText(/Fits on your GPU|Slower|CPU only/);
  await expect(results().getByRole('listitem').filter({ hasText: 'acme/Tiny-1B-GGUF' })).toContainText('Q8_0');
  expect(hub!.requests.some((r) => r.includes('sort=trendingScore'))).toBe(true);
});

test('searching sends the words typed and shows only matching models', async () => {
  await start();
  await openLocal();
  await page().getByLabel('Search Hugging Face').fill('coder');
  await page().getByRole('button', { name: 'Search', exact: true }).click();
  await expect(results().getByRole('listitem')).toHaveCount(1);
  await expect(results()).toContainText('other/Coder-3B-GGUF');
  expect(hub!.requests.some((r) => r.includes('search=coder'))).toBe(true);
});

test('when Hugging Face is down the page says so', async () => {
  await start({ down: 503 });
  await openLocal();
  await suggest();
  await expect(page().getByRole('alert')).toContainText('503');
});

test('a model is downloaded with progress, checked, and then listed with a Run button', async () => {
  await start({ slowMs: 60 });
  await openLocal();
  await suggest();
  await results().getByRole('button', { name: 'Download Coder-3B-Q4_K_M' }).click();
  const progress = page().getByRole('progressbar', { name: 'Download progress' });
  await expect(progress).toBeVisible();
  await expect(page().getByRole('group', { name: 'Download' })).toContainText('Downloading Coder-3B-Q4_K_M.gguf');
  await expect(mine().getByRole('listitem')).toHaveCount(1, { timeout: 20_000 });
  await expect(mine()).toContainText('Coder-3B-Q4_K_M');
  await expect(mine()).toContainText('other/Coder-3B-GGUF');
  await expect(results().getByRole('listitem').filter({ hasText: 'other/Coder-3B-GGUF' })).toContainText('Downloaded');
  await expect(mine().getByRole('button', { name: 'Run Coder-3B-Q4_K_M' })).toBeEnabled();
  const stored = path.join(mobius!.userData, 'models', 'models--other--Coder-3B-GGUF', 'snapshots', 'main', 'Coder-3B-Q4_K_M.gguf');
  expect(fs.statSync(stored).size).toBe(400_000);
});

test('a download can be canceled and leaves no model behind', async () => {
  await start({ slowMs: 150, repoList: [{ id: 'other/Coder-3B-GGUF', files: [{ path: 'Coder-3B-Q4_K_M.gguf', bytes: patterned(6_000_000) }] }] });
  await openLocal();
  await suggest();
  await results().getByRole('button', { name: 'Download Coder-3B-Q4_K_M' }).click();
  await expect(page().getByRole('progressbar')).toBeVisible();
  await page().getByRole('group', { name: 'Download' }).getByRole('button', { name: 'Cancel' }).click();
  await expect(page().getByText(/Canceled/)).toBeVisible();
  await expect(page().getByText('No models yet.')).toBeVisible();
  await expect(results().getByRole('button', { name: 'Download Coder-3B-Q4_K_M' })).toBeEnabled();
});

test('a downloaded model is run, loaded, used by the agent, and stopped', async () => {
  await start();
  await openLocal();
  await suggest();
  await results().getByRole('button', { name: 'Download Tiny-1B-Q8_0' }).click();
  await expect(mine().getByRole('listitem')).toHaveCount(1, { timeout: 20_000 });
  await mine().getByRole('button', { name: 'Run Tiny-1B-Q8_0' }).click();
  const running = page().getByRole('status').filter({ hasText: 'Tiny-1B-Q8_0' });
  await expect(running).toContainText('Ready', { timeout: 20_000 });
  await expect(running).toContainText('The agent is using this model.');
  await expect(mine().getByRole('button', { name: 'Stop Tiny-1B-Q8_0' })).toBeVisible();

  await closeSettings();
  const composer = shell().getByRole('textbox', { name: 'Message Mobius' });
  await expect(composer).toBeEnabled({ timeout: 15_000 });
  await composer.fill('hello there');
  await composer.press('Enter');
  await expect(shell().getByRole('log', { name: 'Conversation' }).locator('.msg.assistant')).toHaveText('hello', { timeout: 15_000 });

  await openSettings(shell());
  await goToSection(shell(), 'Models on this computer');
  await page().locator('.settings-group[aria-label="Models on this computer"]').scrollIntoViewIfNeeded();
  await page().getByRole('button', { name: 'Stop Tiny-1B-Q8_0' }).click();
  await expect(page().getByText('Nothing is running.')).toBeVisible();
});

test('a model that runs on the processor, though there is a graphics card, says so', async () => {
  await start({ agent: { FAKE_LLAMA_DEVICES: '' } });
  await openLocal();
  await suggest();
  await results().getByRole('button', { name: 'Download Tiny-1B-Q8_0' }).click();
  await expect(mine().getByRole('listitem')).toContainText('Fits on your GPU', { timeout: 20_000 });
  await mine().getByRole('button', { name: 'Run Tiny-1B-Q8_0' }).click();
  const running = page().getByRole('status').filter({ hasText: 'Tiny-1B-Q8_0' });
  await expect(running).toContainText('It runs on the processor, so answers are slow. The engine is not using your graphics card.', { timeout: 20_000 });
  await expect(mine().getByRole('listitem')).toContainText('CPU only: slow');
});

test('switching to a model on this computer mid-chat keeps the conversation going, and Usage shows it as free', async () => {
  // The demo's Settings moment: the same conversation moves from a hosted model to one on this computer.
  model = await startModel([says(['From the first model.'])]);
  await start({ agent: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
  const composer = shell().getByRole('textbox', { name: 'Message Mobius' });
  const replies = shell().getByRole('log', { name: 'Conversation' }).locator('.msg.assistant');
  await expect(composer).toBeEnabled({ timeout: 15_000 });
  await composer.fill('first question');
  await composer.press('Enter');
  await expect(replies).toHaveText(['From the first model.']);

  await openLocal();
  await suggest();
  await results().getByRole('button', { name: 'Download Tiny-1B-Q8_0' }).click();
  await expect(mine().getByRole('listitem')).toHaveCount(1, { timeout: 20_000 });
  await mine().getByRole('button', { name: 'Run Tiny-1B-Q8_0' }).click();
  await expect(page().getByRole('status').filter({ hasText: 'Tiny-1B-Q8_0' })).toContainText('The agent is using this model.', { timeout: 20_000 });
  await closeSettings();

  // The same conversation, now answered on this computer.
  await expect(composer).toBeEnabled({ timeout: 15_000 });
  await composer.fill('second question');
  await composer.press('Enter');
  await expect(replies).toHaveText(['From the first model.', 'hello'], { timeout: 15_000 });

  await openSettings(shell());
  await goToSection(shell(), 'Usage');
  await expect(page().getByRole('region', { name: 'Totals' })).toContainText(/Requests\s*2(?!\d)/, { timeout: 10_000 });
  const byModel = page().getByRole('table', { name: 'Usage by model' });
  await expect(byModel).toContainText('fake-model');
  const local = byModel.getByRole('row').filter({ hasText: 'Tiny-1B' });
  await expect(local).toHaveCount(1);
  await expect(local.getByRole('cell').last()).toHaveText('Free');
});

test('the context size chosen in settings is the one the model is started with', async () => {
  await start();
  await openLocal();
  await suggest();
  await results().getByRole('button', { name: 'Download Tiny-1B-Q8_0' }).click();
  await expect(mine().getByRole('listitem')).toHaveCount(1, { timeout: 20_000 });
  await findSetting(shell(), 'Context size');
  await choose(page(), 'Context size', '32,768 tokens');
  await expect.poll(() => shell().evaluate(() => window.mobius.preferences.get().then((p) => p?.localContext))).toBe(32768);
  await mine().getByRole('button', { name: 'Run Tiny-1B-Q8_0' }).click();
  const running = page().getByRole('status').filter({ hasText: 'Tiny-1B-Q8_0' });
  await expect(running).toContainText('Ready', { timeout: 20_000 });
  await running.getByText('Details').click();
  await expect(running.locator('pre')).toContainText('context=32768');
});

test('how soon an unused model rests can be chosen', async () => {
  await start();
  await openLocal();
  await findSetting(shell(), 'Rest when unused');
  await choose(page(), 'Rest when unused', 'Never');
  await expect.poll(() => shell().evaluate(() => window.mobius.preferences.get().then((p) => p?.localRest))).toBe(0);
});

test('a model downloaded earlier is still there after a restart', async () => {
  await start();
  await openLocal();
  await suggest();
  await results().getByRole('button', { name: 'Download Coder-3B-Q4_K_M' }).click();
  await expect(mine().getByRole('listitem')).toHaveCount(1, { timeout: 20_000 });
  const userData = mobius!.userData;
  await mobius!.close({ keepUserData: true });
  await hub?.close();
  hub = undefined;
  await start({ userData });
  await openLocal();
  await expect(mine().getByRole('listitem')).toHaveCount(1);
  await expect(mine()).toContainText('Coder-3B-Q4_K_M');
});

test('one button installs nothing it does not need, picks a model that fits, downloads it and starts it for the agent', async () => {
  await start();
  await openLocal();
  await page().getByRole('button', { name: 'Set it up for me' }).click();
  await expect(page().getByLabel('Setup progress')).toHaveText('Ready. The agent is using it.', { timeout: 30_000 });
  const running = page().locator('.running');
  await expect(running).toContainText('Ready', { timeout: 30_000 });
  await expect(running).toContainText('The agent is using this model.');
  // Exactly one model was fetched, and it is the one running.
  await expect(mine().getByRole('listitem')).toHaveCount(1);
  expect(new Set(hub!.requests.filter((r) => r.includes('/resolve/')).map((r) => r.split('?')[0])).size).toBe(1);
  await closeSettings();
  const composer = shell().getByRole('textbox', { name: 'Message Mobius' });
  await composer.fill('hello there');
  await composer.press('Enter');
  await expect(shell().getByRole('log', { name: 'Conversation' }).locator('.msg.assistant')).toHaveText('hello', { timeout: 15_000 });
});

test('a model can start again by itself when Mobius opens', async () => {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-autostart-'));
  try {
    await start({ userData });
    await openLocal();
    await suggest();
    await results().getByRole('button', { name: 'Download Tiny-1B-Q8_0' }).click();
    await expect(mine().getByRole('listitem')).toHaveCount(1, { timeout: 20_000 });
    await mine().getByRole('button', { name: 'Run Tiny-1B-Q8_0' }).click();
    const running = () => page().getByRole('status').filter({ hasText: 'Tiny-1B-Q8_0' });
    await expect(running()).toContainText('Ready', { timeout: 20_000 });
    await page().getByRole('switch', { name: 'Start it when Mobius opens' }).click();
    await expect(page().getByRole('switch', { name: 'Start it when Mobius opens' })).toBeChecked();
    await mobius!.close({ keepUserData: true });
    await hub!.close();
    await start({ userData });
    await openLocal();
    await expect(running()).toContainText('Ready', { timeout: 30_000 });
    await expect(page().getByRole('switch', { name: 'Start it when Mobius opens' })).toBeChecked();
  } finally {
    await mobius?.close();
    mobius = undefined;
    removeTestData(userData);
  }
});

test('Models says which model answers, what steps in, and what does quick jobs', async () => {
  await start();
  await openSettings(shell());
  await goToSection(shell(), 'Models');
  for (const title of ['Talk and work', 'Quick jobs', 'If it is unavailable', 'Effort']) await expect(page().getByRole('heading', { name: title, exact: true })).toBeVisible();
});

test('Live can have a model of its own, and Foresight’s stands beside it', async () => {
  model = await startModel([says(['From the chat.'])]);
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-live-'));
  const snapshot = path.join(userData, 'models', 'models--acme--Little-9B-GGUF', 'snapshots', 'a1');
  fs.mkdirSync(snapshot, { recursive: true });
  fs.writeFileSync(path.join(snapshot, 'Little-9B-Q4_K_M.gguf'), patterned(500_000));
  try {
    await start({ userData, agent: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
    await openSettings(shell());
    await goToSection(shell(), 'Models');
    const live = page().locator('[data-setting="model.jobs.live-model"]');
    await live.scrollIntoViewIfNeeded();
    await expect(live.getByRole('combobox', { name: 'Model for Live' })).toContainText('Same as chat');
    await live.getByRole('combobox').click();
    await shell().getByRole('option', { name: /Little-9B/ }).click();
    await expect.poll(() => shell().evaluate(async () => (await window.mobius.preferences.get()).liveModel)).toMatch(/^local\|/);
    await expect.poll(() => shell().evaluate(async () => (await window.mobius.models.status()).runtime?.state), { timeout: 20_000 }).toBe('ready');
    if (process.env.MOBIUS_SCREENS) await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'live-model.png') });
    // What is said to Live goes to it, and what is typed stays the chat's.
    const send = (text: string, options?: { live: boolean }) => shell().evaluate(([text, options]) => window.mobius.agent.send('live-try', text, undefined, options), [text, options] as const);
    expect(await send('said to Live', { live: true })).toMatchObject({ ok: true });
    await expect.poll(() => shell().evaluate(async () => JSON.stringify(await window.mobius.agent.history('live-try'))), { timeout: 15_000 }).toMatch(/assistant/);
    expect(model.requests).toHaveLength(0);
    expect(await send('typed')).toMatchObject({ ok: true });
    await expect.poll(() => model!.requests.length, { timeout: 15_000 }).toBe(1);
    const foresight = page().locator('[data-setting="model.jobs.foresight-uses"]');
    await expect(foresight).toContainText('Off.');
    await foresight.getByRole('button', { name: 'Open Foresight’s settings' }).click();
    await expect(page().getByRole('switch', { name: 'Get things ready' })).toBeVisible();
  } finally {
    await mobius?.close();
    mobius = undefined;
    removeTestData(userData);
  }
});

test('with Only this computer on, an online model is asked nothing until it is turned off', async () => {
  // An Ollama cloud model: its server is on this computer and passes what it is asked on, so it counts as online.
  model = await startModel([says(['From far away.'])]);
  await start({ agent: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'big:cloud' } });
  const composer = shell().getByRole('textbox', { name: 'Message Mobius' });
  await expect(composer).toBeEnabled({ timeout: 15_000 });
  const turn = async (on: boolean) => {
    await openSettings(shell());
    await goToSection(shell(), 'Models');
    const only = page().getByRole('switch', { name: 'Only this computer' });
    await expect(only).toBeChecked({ checked: !on });
    await only.click();
    await expect(only).toBeChecked({ checked: on });
    await expect(page().getByText('big:cloud is online, so it isn’t asked.')).toHaveCount(on ? 1 : 0);
    await closeSettings();
  };
  await turn(true);
  await composer.fill('is anyone there');
  await composer.press('Enter');
  const log = shell().getByRole('log', { name: 'Conversation' });
  await expect(log).toContainText('Only this computer is on, so big:cloud was not asked and nothing was sent.', { timeout: 15_000 });
  expect(model.requests).toHaveLength(0);
  await turn(false);
  await composer.fill('and now');
  await composer.press('Enter');
  await expect(log).toContainText('From far away.', { timeout: 15_000 });
});

test('an online main model stays chosen when a model here is run in its place, and when that one starts with Mobius', async () => {
  model = await startModel([says(['From far away.'])]);
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-main-stays-'));
  const main = () => shell().evaluate(() => window.mobius.agent.getSettings().then((s) => s.model));
  const running = () => page().getByRole('status').filter({ hasText: 'Tiny-1B-Q8_0' });
  try {
    await start({ userData });
    expect(await shell().evaluate((baseUrl) => window.mobius.agent.configure({ baseUrl, model: 'big:cloud' }), model.url)).toEqual({ ok: true });
    expect(await shell().evaluate(() => window.mobius.agent.setOnlyHere!(true))).toEqual({ ok: true });
    await openLocal();
    await suggest();
    await results().getByRole('button', { name: 'Download Tiny-1B-Q8_0' }).click();
    await expect(mine().getByRole('listitem')).toHaveCount(1, { timeout: 20_000 });
    await mine().getByRole('button', { name: 'Run Tiny-1B-Q8_0' }).click();
    await expect(running()).toContainText('Ready', { timeout: 20_000 });
    await page().getByRole('switch', { name: 'Start it when Mobius opens' }).click();
    await closeSettings();
    const composer = () => shell().getByRole('textbox', { name: 'Message Mobius' });
    await composer().fill('is anyone there');
    await composer().press('Enter');
    const log = () => shell().getByRole('log', { name: 'Conversation' });
    await expect(log().locator('.msg.assistant')).toHaveText('hello', { timeout: 15_000 });
    await expect(log()).toContainText('only models on this computer may answer');
    expect(await main()).toBe('big:cloud');
    expect(model.requests).toHaveLength(0);

    // With the rule off again it is asked, also after a start that runs the one here by itself.
    expect(await shell().evaluate(() => window.mobius.agent.setOnlyHere!(false))).toEqual({ ok: true });
    await mobius!.close({ keepUserData: true });
    await hub!.close();
    await start({ userData });
    await openLocal();
    await expect(running()).toContainText('Ready', { timeout: 30_000 });
    await closeSettings();
    expect(await main()).toBe('big:cloud');
    // The chat still says who answered then.
    await expect(log()).toContainText('only models on this computer may answer');
    await composer().fill('and now');
    await composer().press('Enter');
    await expect(log()).toContainText('From far away.', { timeout: 15_000 });
  } finally {
    await mobius?.close();
    mobius = undefined;
    removeTestData(userData);
  }
});

test('running a model here keeps your own server and its key, and one press brings it back', async () => {
  model = await startModel([says(['From far away.'])]);
  await start();
  expect(await shell().evaluate((baseUrl) => window.mobius.agent.configure({ baseUrl, model: 'big', apiKey: 'sk-mine' }), model.url)).toEqual({ ok: true });
  await openLocal();
  await suggest();
  await results().getByRole('button', { name: 'Download Tiny-1B-Q8_0' }).click();
  await expect(mine().getByRole('listitem')).toHaveCount(1, { timeout: 20_000 });
  await mine().getByRole('button', { name: 'Run Tiny-1B-Q8_0' }).click();
  const running = page().getByRole('status').filter({ hasText: 'Tiny-1B-Q8_0' });
  await expect(running).toContainText('The agent is using this model.', { timeout: 20_000 });
  await expect(running).toContainText('It took over from big, which is kept under Saved servers.');
  await running.getByRole('button', { name: 'Use big again' }).click();
  await expect(running).not.toContainText('The agent is using this model.');
  await expect(running.getByRole('button', { name: 'Use big again' })).toHaveCount(0);
  const now = await shell().evaluate(() => window.mobius.agent.getSettings());
  expect([now.model, now.hasKey]).toEqual(['big', true]);
  await closeSettings();
  await shell().getByRole('textbox', { name: 'Message Mobius' }).fill('hello');
  await shell().getByRole('textbox', { name: 'Message Mobius' }).press('Enter');
  await expect(shell().getByRole('log', { name: 'Conversation' })).toContainText('From far away.', { timeout: 15_000 });
});

test('after a start without it, a main model from this computer says how to go on: start it, or the server before it', async () => {
  model = await startModel([says(['From far away.'])]);
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-main-stopped-'));
  const note = () => page().getByRole('note', { name: 'Your main model' });
  const running = () => page().getByRole('status').filter({ hasText: 'Tiny-1B-Q8_0' });
  const again = async () => {
    await mobius!.close({ keepUserData: true });
    await hub!.close();
    await start({ userData });
    await openLocal();
    await expect(note()).toContainText('Tiny-1B-Q8_0 is your main model and isn’t running, so Mobius can’t answer.');
    await expect(note()).toContainText('It took over from big, which is kept under Saved servers.');
  };
  try {
    await start({ userData });
    expect(await shell().evaluate((baseUrl) => window.mobius.agent.configure({ baseUrl, model: 'big', apiKey: 'sk-mine' }), model.url)).toEqual({ ok: true });
    await openLocal();
    await suggest();
    await results().getByRole('button', { name: 'Download Tiny-1B-Q8_0' }).click();
    await expect(mine().getByRole('listitem')).toHaveCount(1, { timeout: 20_000 });
    await expect(note()).toHaveCount(0);
    await mine().getByRole('button', { name: 'Run Tiny-1B-Q8_0' }).click();
    await expect(running()).toContainText('The agent is using this model.', { timeout: 20_000 });
    await expect(note()).toHaveCount(0);

    await again();
    await note().getByRole('button', { name: 'Start it' }).click();
    await expect(running()).toContainText('The agent is using this model.', { timeout: 20_000 });
    await expect(note()).toHaveCount(0);
    await expect(running().getByRole('button', { name: 'Use big again' })).toBeVisible();

    await again();
    await note().getByRole('button', { name: 'Use big again' }).click();
    await expect(note()).toHaveCount(0);
    const now = await shell().evaluate(() => window.mobius.agent.getSettings());
    expect([now.model, now.baseUrl]).toEqual(['big', model.url]);
  } finally {
    await mobius?.close();
    mobius = undefined;
    removeTestData(userData);
  }
});

test('Pictures offers nothing until a gateway that makes pictures has a key', async () => {
  await start();
  await openSettings(shell());
  await goToSection(shell(), 'Models');
  await expect(page().getByRole('combobox', { name: 'Image model' })).toHaveText('None');
  await expect(page().getByText(/Add a key for OpenAI, OpenRouter/)).toBeVisible();
});

test('while no picture can be made, the model is told so before it tries', async () => {
  model = await startModel([says(['I can\'t make pictures yet.'])]);
  await start();
  expect(await shell().evaluate((baseUrl) => window.mobius.agent.configure({ baseUrl, model: 'big' }), model.url)).toEqual({ ok: true });
  await shell().getByRole('textbox', { name: 'Message Mobius' }).fill('make me a picture of a harbor');
  await shell().getByRole('textbox', { name: 'Message Mobius' }).press('Enter');
  await expect(shell().getByRole('log', { name: 'Conversation' })).toContainText('make pictures yet.', { timeout: 15_000 });
  const sent = JSON.stringify(model.requests[0]);
  expect(sent).toContain('Pictures cannot be made now. No image model is chosen. The person can choose one in Settings, Models, Pictures.');
  expect(sent).toContain('"images-generate"');
});

test('Hearing can use the model on this computer', async () => {
  // Only offered where its program is published, so a stand-in is set up in its place.
  await start({ agent: { MOBIUS_LISTEN_PROGRAM: process.execPath, MOBIUS_LISTEN_MODEL: 'listen.mjs' } });
  await openSettings(shell());
  await goToSection(shell(), 'Models');
  const hearing = page().getByRole('combobox', { name: 'Hearing model' });
  await expect(hearing).toHaveText('None');
  await expect(page().getByTestId('hearing-device')).toHaveCount(0);
  await hearing.click();
  await shell().getByRole('option', { name: 'MOSS-Music' }).click();
  await expect(hearing).toHaveText('MOSS-Music');
  await expect(page().getByText(/free, and nothing is sent/)).toBeVisible();
  await expect(page().getByTestId('hearing-device')).toHaveText('Ready');
});

test('Hearing can use a server of your own, and tries it with a few beeps', async () => {
  const asked: { model: string; kind: string }[] = [];
  const server = createServer((req, res) => {
    let body = '';
    req.on('data', (d: Buffer) => { body += d.toString(); });
    req.on('end', () => {
      const sent = JSON.parse(body) as { model: string; messages: { content: { type: string }[] }[] };
      asked.push({ model: sent.model, kind: sent.messages[0]!.content[1]!.type });
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ choices: [{ message: { content: 'Three rising beeps.' } }] }));
    });
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  try {
    await start();
    await openSettings(shell());
    await goToSection(shell(), 'Models');
    const hearing = page().getByRole('combobox', { name: 'Hearing model' });
    await hearing.click();
    await shell().getByRole('option', { name: 'Another model…' }).click();
    const address = page().getByRole('textbox', { name: 'Address' });
    await page().getByRole('textbox', { name: 'Model name' }).fill('music-flamingo');
    await address.fill('my server');
    await page().getByRole('button', { name: 'Use this model' }).click();
    await expect(page().getByText('The address must start with http:// or https://.')).toBeVisible();
    await address.fill(`http://127.0.0.1:${(server.address() as { port: number }).port}/v1`);
    await page().getByRole('button', { name: 'Use this model' }).click();
    await expect(hearing).toHaveText('music-flamingo');
    await expect(page().getByText(/sent to your own server/)).toBeVisible();
    await page().getByRole('button', { name: 'Try it' }).click();
    await expect(page().getByText(/It said: “Three rising beeps\.”/)).toBeVisible();
    expect(asked).toEqual([{ model: 'music-flamingo', kind: 'input_audio' }]);
  } finally {
    server.close();
  }
});
