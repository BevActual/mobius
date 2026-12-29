import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch, resizeWindow, startFixture, type Fixture, type Launched, removeTestData } from '../harness';
import { says, startModel, type ModelFixture } from '../model-fixture';

/** The Desk in Home's place (docs/design/desk.md): off until chosen, then Overview, Open, spaces, the field and the person's apps. */
let fixture: Fixture;
let mobius: Launched | undefined;
let model: ModelFixture;
let userData: string;
const put = (at: string, text: string) => { const to = path.join(userData, 'workspace', at); fs.mkdirSync(path.dirname(to), { recursive: true }); fs.writeFileSync(to, text); };
test.beforeEach(async () => {
  fixture = await startFixture();
  model = await startModel([says(['The deposit, by Friday.'])]);
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-desk-'));
});
test.afterEach(async () => {
  await mobius?.close();
  mobius = undefined;
  await model.close();
  await fixture.close();
  removeTestData(userData);
});
const shell = () => mobius!.shell;
const desk = () => shell().getByRole('region', { name: 'The Desk' });
const field = () => desk().getByRole('combobox', { name: 'Find apps, pages and commands' });
const row = () => desk().getByRole('toolbar', { name: 'Your apps' });
const shot = async (name: string) => { if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(500); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, `desk-${name}.png`) }); } };

/** Mobius as it is today, then the Desk chosen from the launcher. */
async function start(): Promise<void> {
  mobius = await launch(fixture.origin + '/', { userData, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
  await resizeWindow(mobius.app, 1440, 900);
  await expect(shell().getByRole('textbox', { name: 'Message Mobius' }).first()).toBeVisible({ timeout: 15_000 });
  await expect(desk()).toHaveCount(0);
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Try the Desk');
  await shell().getByRole('option', { name: /^Try the Desk/ }).click();
  await expect(desk()).toBeVisible();
}

test('the first morning is a greeting, the field and the apps; what is asked begins a chat, and the old Home comes back', async () => {
  await start();
  // The page every test starts with is closed, so nothing is left to show.
  await desk().getByRole('radio', { name: 'Open' }).click();
  await desk().locator('.dk-grid .dk-card').first().focus();
  await shell().keyboard.press('Delete');
  await expect(desk().getByRole('heading', { level: 1 })).toHaveText(/^Good /);
  await shell().keyboard.press('Control+k');
  await expect(field()).toBeFocused();
  await expect(row().getByRole('button', { name: 'Docs' })).toBeVisible();
  await shot('first');
  await field().fill('What is due first?');
  await shell().keyboard.press('Enter');
  await expect(desk()).toHaveCount(0);
  await expect(shell().getByText('The deposit, by Friday.').first()).toBeVisible();
  await shell().keyboard.press('Control+t');
  await expect(desk()).toBeVisible();
  await field().fill('Go back to the old Home');
  await shell().getByRole('option', { name: /^Go back to the old Home/ }).click();
  await expect(desk()).toHaveCount(0);
  await expect(shell().getByRole('textbox', { name: 'Message Mobius' }).first()).toBeVisible();
});

test('a document opened from All apps is on Open and under Carry on, and closes from its card', async () => {
  put('docs/Documents/Build brief.md', '# Build brief\n\nDeposit due by the 14th.\n');
  await start();
  await desk().getByRole('button', { name: 'All apps' }).click();
  await shell().getByRole('textbox', { name: 'Find an app' }).fill('docs');
  await shell().keyboard.press('Enter');
  await expect(desk()).toHaveCount(0);
  await shell().getByRole('button', { name: /Build brief/ }).first().click();
  await expect(shell().getByRole('textbox', { name: 'Document text' })).toContainText('Deposit due');
  await shell().keyboard.press('Control+t');
  const carry = desk().getByRole('region', { name: 'Carry on' });
  await expect(carry.getByRole('button', { name: 'Build brief, in Docs' })).toContainText('Deposit due by the 14th');
  await shot('overview');
  await desk().getByRole('radio', { name: 'Open' }).click();
  const open = desk().getByRole('list', { name: 'Open in Desk' });
  await expect(open.getByRole('button', { name: 'Build brief, in Docs', exact: true })).toBeVisible();
  await shot('open');
  await open.getByRole('button', { name: 'More for Build brief, in Docs' }).click();
  await shell().getByRole('menuitem', { name: 'Close' }).click();
  await expect(open.getByRole('button', { name: 'Build brief, in Docs', exact: true })).toHaveCount(0);
});

test('an app is dragged down into the row and taken out again, and the row is kept', async () => {
  await start();
  await desk().getByRole('button', { name: 'All apps' }).click();
  const from = (await desk().getByRole('dialog', { name: 'All apps' }).getByRole('button', { name: 'Circuits' }).boundingBox())!;
  const to = (await row().getByRole('button', { name: 'Docs' }).boundingBox())!;
  await shell().mouse.move(from.x + from.width / 2, from.y + 30);
  await shell().mouse.down();
  await shell().mouse.move(from.x + from.width / 2 + 20, from.y + 80, { steps: 4 });
  await shell().mouse.move(to.x + 4, to.y + 20, { steps: 8 });
  await shell().mouse.up();
  const circuits = row().getByRole('button', { name: 'Circuits' });
  await expect(circuits).toBeVisible();
  await shell().keyboard.press('Escape');
  await expect(desk().getByRole('dialog', { name: 'All apps' })).toHaveCount(0);
  await circuits.click({ button: 'right' });
  await shell().getByRole('menuitem', { name: 'Take out of the row' }).click();
  await expect(circuits).toHaveCount(0);
});

test('a space made from the name’s list has its own Desk, and what opens there is kept in it', async () => {
  put('docs/Documents/Build brief.md', '# Build brief\n\nDeposit due by the 14th.\n');
  await start();
  await shell().evaluate(() => window.mobius.projects!.create('Kestrel'));
  await field().fill('docs');
  await shell().keyboard.press('Enter');
  await shell().keyboard.press('Control+t');
  await desk().getByRole('button', { name: 'Space: Desk' }).click();
  await shell().getByRole('menu', { name: 'Spaces' }).getByText('Kestrel').click();
  await expect(desk().getByRole('heading', { level: 1 })).toHaveText('Kestrel');
  // A space starts on what is open in it.
  await expect(desk().getByRole('radio', { name: 'Open' })).toBeChecked();
  await expect(desk().getByText('Nothing is open in Kestrel.')).toBeVisible();
  await row().getByRole('button', { name: 'Notes' }).click();
  await expect(desk()).toHaveCount(0);
  await shell().keyboard.press('Control+t');
  await expect(desk().getByRole('heading', { level: 1 })).toHaveText('Kestrel');
  await expect(desk().getByRole('list', { name: 'Open in Kestrel' }).getByRole('button', { name: /^Notes|in Notes$/ }).first()).toBeVisible();
});
