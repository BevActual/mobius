import { expect, test, type Locator } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch, startFixture, type Fixture, type Launched, removeTestData, openSettings } from './harness';
import { startModel, type ModelFixture } from './model-fixture';

test.skip(process.env.MOBIUS_SHELL !== 'tauri', 'Antigravity is built in the Tauri shell');

// A stand-in for Google's Antigravity CLI (`agy acp`), built from crates/mobius-claude.
const FAKE_AGY = path.resolve(import.meta.dirname, '../../../target/debug', process.platform === 'win32' ? 'fake-agy.exe' : 'fake-agy');

let fixture: Fixture;
let first: ModelFixture | undefined;
let mobius: Launched | undefined;
let userData: string;
test.beforeEach(async () => {
  fixture = await startFixture();
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-antigravity-'));
});
test.afterEach(async () => {
  await mobius?.close();
  mobius = undefined;
  await first?.close();
  first = undefined;
  await fixture.close();
  removeTestData(userData);
});

const shell = () => mobius!.shell;
const page = (): Locator => shell().getByRole('region', { name: 'Settings' });
const row = (): Locator => page().getByRole('listitem', { name: 'Google Antigravity' });
const composer = (): Locator => shell().getByRole('textbox', { name: 'Message Mobius' });
const log = (): Locator => shell().getByRole('log', { name: 'Conversation' });
const card = (): Locator => shell().getByRole('group', { name: /Approval needed/ });

test('Antigravity works as its own agent in the panel, and asks on Mobius\'s card before a step', async () => {
  test.setTimeout(90_000);
  first = await startModel([]);
  mobius = await launch(fixture.origin + '/', { openMobius: true, userData, env: { MOBIUS_AGENT_URL: first.url, MOBIUS_AGENT_MODEL: 'first-model', MOBIUS_TEST_ANTIGRAVITY: FAKE_AGY } });
  await expect(composer()).toBeEnabled({ timeout: 15_000 });
  await openSettings(shell());
  await shell().getByRole('navigation', { name: 'Settings sections' }).getByRole('button', { name: 'Gateways', exact: true }).click();
  await expect(row().getByRole('status')).toHaveText('Signed in', { timeout: 15_000 });
  await row().getByRole('button', { name: 'Use Google Antigravity' }).click();
  await row().getByRole('button', { name: 'Use this model' }).click();
  await expect(row()).toContainText('In use');
  await shell().keyboard.press('Escape');

  await composer().fill('Hello there');
  await composer().press('Enter');
  await expect(log()).toContainText('Antigravity heard you (1).', { timeout: 20_000 });
  expect(first.requests.length, 'the model Mobius had before is not asked').toBe(0);

  await expect(shell().getByRole('button', { name: 'Stop' })).toHaveCount(0);
  await composer().fill('Please write a file');
  await composer().press('Enter');
  await expect(card()).toContainText('Antigravity wants to take this step: Write hello.txt.', { timeout: 20_000 });
  await expect(card()).not.toContainText('not by you');
  await card().getByRole('button', { name: 'Allow once' }).click();
  await expect(log()).toContainText('I wrote hello.txt.', { timeout: 20_000 });
  expect(fs.readFileSync(path.join(userData, 'workspace', 'hello.txt'), 'utf8')).toContain('hello from Antigravity');
});

test('Antigravity uses Mobius\'s own tools, and Mobius asks first by its own rules', async () => {
  test.setTimeout(90_000);
  first = await startModel([]);
  mobius = await launch(fixture.origin + '/', { openMobius: true, userData, env: { MOBIUS_AGENT_URL: first.url, MOBIUS_AGENT_MODEL: 'first-model', MOBIUS_TEST_ANTIGRAVITY: FAKE_AGY } });
  await expect(composer()).toBeEnabled({ timeout: 15_000 });
  await openSettings(shell());
  await shell().getByRole('navigation', { name: 'Settings sections' }).getByRole('button', { name: 'Gateways', exact: true }).click();
  await expect(row().getByRole('status')).toHaveText('Signed in', { timeout: 15_000 });
  await row().getByRole('button', { name: 'Use Google Antigravity' }).click();
  await row().getByRole('button', { name: 'Use this model' }).click();
  await expect(row()).toContainText('In use');
  await shell().keyboard.press('Escape');

  // Writing a note is one of Mobius's tools: Antigravity's own question about it is answered by Mobius, which asks
  // the person once, on its own card, as it would for its own agent.
  await composer().fill('use mobius tool files-write {"path":"notes/From Antigravity.md","content":"# From Antigravity\\n"}');
  await composer().press('Enter');
  await expect(card()).toContainText('Mobius wants to', { timeout: 20_000 });
  await expect(card()).not.toContainText('Antigravity wants to take this step');
  await card().getByRole('button', { name: 'Allow once' }).click();
  await expect(log()).toContainText('Mobius said:', { timeout: 20_000 });
  expect(fs.readFileSync(path.join(userData, 'workspace', 'notes', 'From Antigravity.md'), 'utf8')).toContain('From Antigravity');
  await expect(card()).toHaveCount(0);
});
