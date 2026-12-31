import { expect, test, type Locator } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch, LOCAL_URL, removeTestData, startFixture, type Fixture, type Launched } from '../harness';
import { says, startModel, type ModelFixture } from '../model-fixture';

test.skip(process.platform === 'win32', 'the shell opens the window there: front.spec.ts presses it on the real screen');

let fixture: Fixture;
let model: ModelFixture;
let mobius: Launched | undefined;
let userData: string;
test.beforeEach(async () => {
  fixture = await startFixture();
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-floating-'));
});
test.afterEach(async () => {
  await mobius?.close();
  mobius = undefined;
  await model.close();
  await fixture.close();
  removeTestData(userData);
});

const shell = () => mobius!.shell;
const float = (): Locator => shell().locator('.float');
const field = (): Locator => shell().getByRole('combobox', { name: 'Find apps, pages and commands' });

test('a question asked in the floating field is answered in the same place, in a chat of its own', async () => {
  model = await startModel([says(['On Monday, at Dock 2.'])]);
  mobius = await launch(fixture.origin + '/', { userData, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
  await shell().goto(`${LOCAL_URL}?view=float`);
  await expect(field()).toBeFocused();
  // The field alone, no taller: the window is cut to what is drawn.
  const tall = () => float().evaluate((el) => Math.round(el.getBoundingClientRect().height));
  await expect.poll(tall).toBe(60);
  await expect(shell().getByRole('button', { name: 'Ask Mobius', exact: true })).toBeDisabled();
  await field().fill('When are the packs coming?');
  await expect.poll(tall).toBeGreaterThan(60);
  await shell().getByRole('button', { name: 'Ask Mobius', exact: true }).click();
  await expect(shell().getByRole('log', { name: 'Conversation' })).toContainText('On Monday, at Dock 2.', { timeout: 15_000 });
  await expect(field()).toHaveCount(0);
  for (const name of ['Stop keeping above other windows', 'Open in Mobius', 'Close']) await expect(float().getByRole('button', { name, exact: true })).toBeVisible();
  // Ready for the next question.
  await expect(shell().getByRole('textbox', { name: 'Message Mobius' })).toBeFocused();
});

test('a file and a picture dropped together both go with the question', async () => {
  model = await startModel([]);
  mobius = await launch(fixture.origin + '/', { userData });
  await shell().goto(`${LOCAL_URL}?view=float`);
  await expect(field()).toBeFocused();
  await float().evaluate(async (el) => {
    const canvas = Object.assign(document.createElement('canvas'), { width: 40, height: 30 });
    canvas.getContext('2d')!.fillRect(0, 0, 40, 30);
    const picture = await new Promise<Blob>((done) => canvas.toBlob((blob) => done(blob!), 'image/png'));
    const data = new DataTransfer();
    data.items.add(new File(['pack 40'], 'prices.txt', { type: 'text/plain' }));
    data.items.add(new File([picture], 'dock.png', { type: 'image/png' }));
    for (const type of ['dragover', 'drop']) el.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: data }));
  });
  const goes = shell().getByRole('list', { name: 'Goes with your question' });
  await expect(goes.getByRole('listitem')).toHaveCount(2);
  for (const name of ['prices.txt', 'dock.png']) await expect(goes.getByText(name, { exact: true })).toBeInViewport({ ratio: 1 });
});

test('a file dropped on the field goes with the question, and × takes it away', async () => {
  model = await startModel([says(['Forty each.'])]);
  mobius = await launch(fixture.origin + '/', { userData, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
  await shell().goto(`${LOCAL_URL}?view=float`);
  await expect(field()).toBeFocused();
  const drop = (name: string, text: string) => float().evaluate((el, [name, text]) => {
    const data = new DataTransfer();
    data.items.add(new File([text!], name!, { type: 'text/plain' }));
    for (const type of ['dragover', 'drop']) el.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: data }));
  }, [name, text]);
  const goes = shell().getByRole('list', { name: 'Goes with your question' });
  await drop('prices.txt', 'pack 40');
  await drop('old.txt', 'pack 12');
  await expect(goes.getByRole('listitem')).toHaveCount(2);
  await goes.getByRole('button', { name: 'Remove old.txt' }).click();
  await expect(field()).toBeFocused();
  await field().fill('What does a pack cost?');
  await shell().getByRole('button', { name: 'Ask Mobius', exact: true }).click();
  await expect(shell().getByRole('log', { name: 'Conversation' })).toContainText('Forty each.', { timeout: 15_000 });
  const sent = JSON.stringify(model.requests);
  expect(sent).toContain('pack 40');
  expect(sent).not.toContain('pack 12');
  // No program under it was seen here, so there is nowhere to put the answer.
  await expect(shell().getByRole('button', { name: 'Insert', exact: true })).toHaveCount(0);
});
