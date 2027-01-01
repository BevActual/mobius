import { expect, test, type Locator } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch, openNamed, removeTestData, runTool, startFixture, type Fixture, type Launched } from '../harness';
import { says, startModel, type ModelFixture, type ModelReply } from '../model-fixture';

// Asking from an app while Mobius can't take it (here: it is still answering something else) keeps the question in the
// message box, to send when it can.
let fixture: Fixture;
let model: ModelFixture | undefined;
let mobius: Launched | undefined;
let userData: string;
test.beforeEach(async () => {
  fixture = await startFixture();
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-not-ready-'));
});
test.afterEach(async () => {
  await mobius?.close();
  mobius = undefined;
  await model?.close();
  model = undefined;
  await fixture.close();
  removeTestData(userData);
});

const shell = () => mobius!.shell;
const composer = (): Locator => shell().getByRole('textbox', { name: 'Message Mobius' });

async function openApp(name: string): Promise<void> {
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill(name);
  await shell().keyboard.press('Enter');
}

async function start(replies: ModelReply[]): Promise<void> {
  model = await startModel(replies);
  fs.writeFileSync(path.join(userData, 'preferences.json'), JSON.stringify({ agentPrivateUrls: true }));
  mobius = await launch(fixture.origin + '/', { userData, openMobius: true, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'chat-model' } });
  await expect(composer()).toBeEnabled({ timeout: 15_000 });
}

test('a question asked from an app while Mobius is busy waits in the message box', async () => {
  fs.mkdirSync(path.join(userData, 'workspace', 'circuits', 'Circuits'), { recursive: true });
  fs.writeFileSync(path.join(userData, 'workspace', 'circuits', 'Circuits', 'Lamp.json'), JSON.stringify({ version: 1, parts: [{ id: 'J1', kind: 'supply', at: [0, 0], value: 5 }], joints: [], wires: [] }));
  fs.mkdirSync(path.join(userData, 'workspace', 'notes', 'Work'), { recursive: true });
  fs.writeFileSync(path.join(userData, 'workspace', 'notes', 'Work', 'Plan.md'), 'It has been a while since we met.\n');
  // One answer that goes on for longer than the test.
  await start([says(Array.from({ length: 120 }, () => 'still working '), 1000)]);
  await composer().fill('Read the menu');
  await composer().press('Enter');
  await expect(shell().getByRole('button', { name: 'Stop' })).toBeVisible();

  // A dialog's question. The only circuit opens by itself.
  await openApp('Circuits');
  await expect(shell().getByRole('application', { name: 'Circuit' })).toBeVisible();
  await runTool(shell(), 'Circuits with Mobius…');
  const dialog = shell().getByRole('dialog', { name: 'Circuits with Mobius' });
  await dialog.getByRole('textbox').fill('Make the lamp fade in');
  await dialog.getByRole('button', { name: 'Ask Mobius' }).click();
  await expect(composer()).toHaveValue(/Make the lamp fade in/);

  // Words chosen in a note: what to do with them is kept, not only the words.
  await openNamed(shell(), 'Plan');
  const note = shell().getByRole('textbox', { name: 'Note text' });
  await expect(note).toContainText('It has been a while');
  await note.click();
  await shell().keyboard.press('Control+a');
  await shell().getByRole('button', { name: 'Rewrite' }).click();
  await expect(composer()).toHaveValue(/^Rewrite the attached passage from my note "Plan"/);
  await expect(shell().getByRole('button', { name: 'Stop' })).toBeVisible();
  expect(model!.requests.length).toBe(1);
});

test('slides from a document start in the message box, for the person to say which one', async () => {
  fs.mkdirSync(path.join(userData, 'workspace', 'slides', 'Work'), { recursive: true });
  fs.writeFileSync(path.join(userData, 'workspace', 'slides', 'Work', 'Pitch.md'), '## Why now\n\n- It is time\n');
  await start([]);
  await openNamed(shell(), 'Pitch');
  await expect(shell().getByRole('button', { name: 'File: Pitch' })).toBeVisible();
  await runTool(shell(), 'Make slides from a document…');
  await expect(composer()).toHaveValue(/^Add slides to the deck "Pitch" .* made from my document $/);
});
