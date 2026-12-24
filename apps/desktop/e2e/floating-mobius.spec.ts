import { expect, test, type Locator } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch, LOCAL_URL, removeTestData, startFixture, type Fixture, type Launched } from './harness';
import { says, startModel, type ModelFixture } from './model-fixture';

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
  test.skip(process.platform === 'win32', 'the shell opens the window there: front.spec.ts presses it on the real screen');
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
