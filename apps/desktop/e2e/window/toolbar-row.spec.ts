import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { barShare, barTools, launch, startFixture, type Fixture, type Launched, removeTestData } from '../harness';
import { startModel, type ModelFixture } from '../model-fixture';

// The tool row (docs/design/guide.md, Toolbars and tabs): tools from the left edge after Undo, the app's commands as ⋯,
// then at the right end With Mobius… and the view switches; Mobius's suggestion sits there while its panel is closed.
let fixture: Fixture;
let mobius: Launched | undefined;
let model: ModelFixture | undefined;
let userData: string;
const HOME = '{"version":1,"levels":[{"id":"l1","name":"Ground floor","z":0,"height":2.7}],"walls":[{"id":"w1","level":"l1","a":[0,0],"b":[6,0],"thickness":0.15},{"id":"w2","level":"l1","a":[6,0],"b":[6,4],"thickness":0.15},{"id":"w3","level":"l1","a":[6,4],"b":[0,4],"thickness":0.15},{"id":"w4","level":"l1","a":[0,4],"b":[0,0],"thickness":0.15}],"openings":[],"rooms":[]}';

test.beforeEach(async () => {
  fixture = await startFixture();
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-bar-'));
  const w = path.join(userData, 'workspace');
  fs.mkdirSync(path.join(w, 'rooms', 'Homes'), { recursive: true });
  fs.writeFileSync(path.join(w, 'rooms', 'Homes', 'Flat.json'), HOME);
  fs.mkdirSync(path.join(w, 'docs', 'Documents'), { recursive: true });
  fs.writeFileSync(path.join(w, 'docs', 'Documents', 'Plan.md'), '# Plan\n\nA short page of text.\n');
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
async function open(app: string, item: string): Promise<void> {
  if (!mobius) {
    model = await startModel([]);
    mobius = await launch(fixture.origin + '/', { userData, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
    await expect(shell().getByRole('textbox', { name: 'Message Mobius' })).toBeEnabled({ timeout: 15_000 });
  }
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill(app);
  await shell().keyboard.press('Enter');
  await shell().getByRole('button', { name: item, exact: true }).first().click();
}

test('Docs’ one row has Ask, then Share, at the right end, and what Mobius offers is in Ask', async () => {
  await open('Docs', 'Plan');
  const ask = shell().locator('.one-ask');
  // The panel is open beside the page: Ask closes it, and pressed again opens its own box.
  await ask.click();
  await expect(ask).toHaveAccessibleName('Ask Mobius');
  expect((await barShare(shell()).boundingBox())!.x).toBeGreaterThan((await ask.boundingBox())!.x);
  expect((await ask.boundingBox())!.x).toBeGreaterThan((await barTools(shell()).boundingBox())!.x);
  await ask.click();
  await expect(shell().getByRole('dialog', { name: 'Ask Mobius' }).getByRole('group', { name: 'With Plan' }).getByRole('button').first()).toBeVisible();
});

