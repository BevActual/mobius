import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, test, type Locator } from '@playwright/test';
import { clipboardText, goToPlace, launch, startFixture, type Fixture, type Launched, turnEnded } from '../harness';
import { callsTool, refuses, says, startModel, type ModelFixture, type ModelReply } from '../model-fixture';

let fixture: Fixture;
let model: ModelFixture | undefined;
let mobius: Launched | undefined;
test.beforeEach(async () => {
  fixture = await startFixture();
});
test.afterEach(async () => {
  await mobius?.close();
  mobius = undefined;
  await model?.close();
  model = undefined;
  await fixture.close();
});

async function start(replies: ModelReply[], env: Record<string, string> = {}): Promise<Launched> {
  model = await startModel(replies);
  mobius = await launch(fixture.origin + '/', { openMobius: true, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model', ...env } });
  await expect(composer()).toBeEnabled({ timeout: 15_000 });
  return mobius;
}
const shell = () => mobius!.shell;
const composer = (): Locator => shell().getByRole('textbox', { name: 'Message Mobius' });
const log = (): Locator => shell().getByRole('log', { name: 'Conversation' });
const say = async (text: string) => {
  await expect(shell().getByRole('button', { name: 'Stop' })).toHaveCount(0);
  await composer().fill(text);
  await composer().press('Enter');
};

test('Copy puts a reply on the clipboard and says so', async () => {
  await start([says(['Copy this answer.'])]);
  await say('hi');
  await expect(log().locator('.msg.assistant')).toHaveText('Copy this answer.');
  await log().locator('.msg.assistant').hover();
  await shell().getByRole('button', { name: 'Copy reply' }).click();
  await expect(shell().getByRole('button', { name: 'Copy reply' })).toHaveText('Copied');
  expect(await clipboardText(mobius!.app)).toBe('Copy this answer.');
});

test('Try again asks the same question again and replaces the answer', async () => {
  await start([says(['First attempt.']), says(['Second attempt.'])]);
  await say('Tell me something');
  await expect(log().locator('.msg.assistant')).toHaveText('First attempt.');
  await shell().getByRole('button', { name: 'Try again' }).click();
  await expect(log().locator('.msg.assistant')).toHaveText('Second attempt.');
  await expect(log().locator('.msg.user')).toHaveCount(1);
  const last = model!.requests.at(-1)!.messages as Array<{ role: string; content: string }>;
  expect(last.filter((m) => m.role === 'user').map((m) => m.content)).toEqual(['Tell me something']);
});

test('a question the model cannot hold says so in plain words and leads to Context size', async () => {
  const over = refuses(400, 'request (16803 tokens) exceeds the available context size (16384 tokens), try increasing it');
  // With an earlier exchange, the second one is summed up first and the question asked once more.
  await start([over, says(['Now it fits.']), over, says(['A summary.']), over]);
  await say('What is in my Expenses sheet?');
  const error = log().getByRole('alert');
  await expect(error).toContainText('more than the model can take in at once');
  await expect(error).not.toContainText('16803');
  await shell().getByRole('button', { name: 'Try again' }).click();
  await expect(log().locator('.msg.assistant')).toHaveText('Now it fits.');
  await expect(error).toHaveCount(0);
  await say('And in all of them?');
  await expect(error).toContainText('more than the model can take in at once');
  await shell().getByRole('button', { name: 'Context size', exact: true }).click();
  await expect(shell().getByRole('combobox', { name: 'Context size' })).toBeVisible();
});

test('Edit puts the last message back in the box to be changed, and sending it replaces the exchange', async () => {
  await start([says(['Answer to the first wording.']), says(['Answer to the new wording.'])]);
  await say('First wordnig');
  await expect(log().locator('.msg.assistant')).toHaveText('Answer to the first wording.');
  await shell().getByRole('button', { name: 'Edit message' }).click();
  await expect(composer()).toHaveValue('First wordnig');
  await expect(log().locator('.msg')).toHaveCount(0);
  await turnEnded(composer());
  await composer().fill('First wording');
  await composer().press('Enter');
  await expect(log().locator('.msg.assistant')).toHaveText('Answer to the new wording.');
  await expect(log().locator('.msg.user')).toHaveText('First wording');
  const last = model!.requests.at(-1)!.messages as Array<{ role: string; content: string }>;
  expect(last.filter((m) => m.role === 'user').map((m) => m.content)).toEqual(['First wording']);
});

test('only the last exchange can be taken back, and nothing while a reply is being written', async () => {
  await start([says(['One.']), says(['Two ', 'is ', 'slow.'], 400)]);
  await say('first');
  await expect(log().locator('.msg.assistant')).toHaveText('One.');
  await say('second');
  await expect(shell().getByRole('button', { name: 'Edit message' })).toHaveCount(0);
  await expect(log().locator('.msg.assistant').last()).toHaveText('Two is slow.');
  await expect(shell().getByRole('button', { name: 'Edit message' })).toHaveCount(1);
  await expect(shell().getByRole('button', { name: 'Try again' })).toHaveCount(1);
  await expect(shell().getByRole('button', { name: 'Copy reply' })).toHaveCount(2);
});

test('a question that failed after an answered one has the only Try again', async () => {
  await start([says(['One.'])]);
  await say('first');
  await expect(log().locator('.msg.assistant')).toHaveText('One.');
  await say('second');
  await expect(log().getByRole('alert')).toBeVisible({ timeout: 20_000 });
  await expect(shell().getByRole('button', { name: 'Try again' })).toHaveCount(1);
});

test('the actions work in an answer on the Desk too', async () => {
  await start([says(['In the app.']), says(['Again in the app.'])]);
  await goToPlace(shell(), 'Desk');
  await shell().getByRole('region', { name: 'The Desk' }).getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('hello');
  await shell().keyboard.press('Enter');
  await expect(log().locator('.msg.assistant')).toHaveText('In the app.');
  await shell().getByRole('button', { name: 'Try again' }).click();
  await expect(log().locator('.msg.assistant')).toHaveText('Again in the app.');
});

test('a finished tool step shows what it was asked and what it returned', { tag: '@shell', annotation: { type: 'needs the shell', description: "the browser's own pages and tabs" } }, async () => {
  await start([callsTool('browser-tabs', {}), says(['You have one tab.'])]);
  await say('what tabs are open?');
  const approval = shell().getByRole('group', { name: /Approval needed/ });
  await approval.getByRole('button', { name: 'Allow once' }).click();
  await expect(log().locator('.msg.assistant')).toHaveText('You have one tab.');
  const toggle = shell().getByRole('button', { name: /Show details:/ });
  await expect(toggle).toBeVisible();
  await toggle.click();
  const details = shell().getByRole('group', { name: /Details:/ });
  await expect(details).toContainText('Asked');
  await expect(details).toContainText('Returned');
  await expect(details).toContainText(fixture.origin);
  await shell().getByRole('button', { name: /Hide details:/ }).click();
  await expect(details).toHaveCount(0);
});

test('a tool step that failed says so in its details', async () => {
  await start([callsTool('no-such-tool', {}), says(['That did not work.'])]);
  await say('do something odd');
  await expect(log().locator('.msg.assistant')).toHaveText('That did not work.');
  await shell().getByRole('button', { name: /Show details:/ }).click();
  await expect(shell().getByRole('group', { name: /Details:/ })).toContainText('It failed with');
});

test('a question Mobius was closed on is there at the next start with what was attached, and goes on only when asked to', async () => {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-closed-'));
  const file = path.join(work, 'notes.txt');
  fs.writeFileSync(file, 'the boat leaves at nine');
  await start([says(['one ', 'two ', 'three ', 'four ', 'five ', 'six'], 700), says(['All of it.'])], { MOBIUS_TEST_PICK_FILE: file });
  await shell().getByRole('button', { name: 'Add context' }).click();
  await shell().getByRole('menuitem', { name: /A file/ }).click();
  await expect(shell().getByRole('list', { name: 'Attached to this message' })).toContainText('notes.txt');
  await say('When does it leave?');
  await expect(log().locator('.msg.assistant')).toContainText('one');
  const userData = mobius!.userData;
  await mobius!.close({ keepUserData: true });

  const env = { MOBIUS_AGENT_URL: model!.url, MOBIUS_AGENT_MODEL: 'fake-model' };
  mobius = await launch(fixture.origin + '/', { openMobius: true, userData, env });
  await expect(composer()).toBeEnabled({ timeout: 15_000 });
  await expect(log().locator('.msg.user')).toContainText('When does it leave?');
  await expect(log().getByRole('alert')).toContainText('Mobius was closed before this was finished.');
  expect(model!.requests).toHaveLength(1);
  await shell().getByRole('button', { name: 'Try again' }).click();
  await expect(log().locator('.msg.assistant')).toHaveText('All of it.');
  await expect(log().locator('.msg.user')).toHaveCount(1);
  expect(JSON.stringify(model!.requests.at(-1))).toContain('the boat leaves at nine');
  fs.rmSync(work, { recursive: true, force: true });
});
