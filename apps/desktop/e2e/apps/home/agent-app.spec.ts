import { expect, test, type Locator } from '@playwright/test';
import { goTo, goToPlace, goToSection, launch, startFixture, views, type Fixture, type Launched } from '../../harness';
import { callsTool, says, startModel, type ModelFixture, type ModelReply } from '../../model-fixture';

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

async function start(replies: ModelReply[]): Promise<Launched> {
  model = await startModel(replies);
  mobius = await launch(fixture.origin + '/', { env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
  await expect(composer()).toBeEnabled({ timeout: 15_000 });
  return mobius;
}
const shell = () => mobius!.shell;
const composer = (): Locator => shell().getByRole('textbox', { name: 'Message Mobius' });
const log = (): Locator => shell().getByRole('log', { name: 'Conversation' });
const desk = (): Locator => shell().getByRole('region', { name: 'The Desk' });
/** The thread beside an app. */
const beside = (): Locator => shell().getByRole('complementary', { name: 'Agent', exact: true });
/** The thread on the Desk, over it or as a page. */
const inHand = (): Locator => shell().getByRole('region', { name: 'Your answer' });
const askDesk = async (text: string) => {
  await desk().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill(text);
  await shell().keyboard.press('Enter');
};
/** Every thread, from the name of the one that is open. */
const openThreads = async (): Promise<Locator> => {
  await shell().getByRole('button', { name: /: all threads$/ }).click();
  return shell().getByRole('menu', { name: 'Threads' });
};
const visibleViews = async () => (await views(mobius!.app)).filter((v) => v.visible);

test('the Desk is a page of its own: the web page is hidden and the thread beside it gives way', async () => {
  await start([]);
  await expect(beside()).toBeVisible();
  // The page shows once it has loaded, a moment after the window.
  await expect.poll(async () => (await visibleViews()).length).toBe(1);
  await goToPlace(shell(), 'Desk');
  await expect(desk()).toBeVisible();
  await expect(beside()).toHaveCount(0);
  await expect(shell().getByRole('textbox', { name: 'Address or question' })).toHaveCount(0);
  await expect.poll(async () => (await visibleViews()).length).toBe(0);
});

test('going back to the Browser restores the page, the tabs and the thread asked on the Desk beside them', async () => {
  await start([says(['Shared reply.'])]);
  await goToPlace(shell(), 'Desk');
  await askDesk('Hello from the Desk');
  await expect(log().locator('.msg.assistant')).toHaveText('Shared reply.');
  await goTo(shell(), 'Browser');
  await expect(shell().getByRole('textbox', { name: 'Address or question' })).toBeVisible();
  await expect.poll(async () => (await visibleViews()).length).toBe(1);
  await expect(beside()).toBeVisible();
  await expect(log().locator('.msg.user')).toHaveText('Hello from the Desk');
  await expect(log().locator('.msg.assistant')).toHaveText('Shared reply.');
});

test('the list of threads shows the saved ones, switches, starts new ones and deletes with a confirmation', async () => {
  await start([says(['Alpha reply.']), says(['Beta reply.']), says(['Gamma reply.'])]);
  await goToPlace(shell(), 'Desk');
  await askDesk('Alpha topic');
  await expect(log().locator('.msg.assistant')).toHaveText('Alpha reply.');
  await inHand().getByRole('button', { name: 'Open as a page' }).click();
  await shell().getByRole('button', { name: 'New thread', exact: true }).click();
  await expect(log().locator('.msg')).toHaveCount(0);
  await askDesk('Beta topic');
  await expect(log().locator('.msg.assistant')).toHaveText('Beta reply.');
  await inHand().getByRole('button', { name: 'Open as a page' }).click();
  let threads = await openThreads();
  await expect(threads.getByRole('menuitem', { name: /topic/ })).toHaveText([/Beta topic/, /Alpha topic/]);
  await expect(threads.getByRole('menuitem', { name: /Beta topic/ })).toHaveAttribute('aria-current', 'true');
  await threads.getByRole('menuitem', { name: /Alpha topic/ }).click();
  await expect(log().locator('.msg.user')).toHaveText('Alpha topic');
  // Delete is in the thread's own menu, and asks first.
  const remove = async () => { await shell().getByRole('button', { name: 'More for this thread' }).click(); await shell().getByRole('menuitem', { name: 'Delete…' }).click(); };
  await remove();
  const sure = shell().getByRole('alertdialog').or(shell().getByRole('dialog', { name: 'Delete “Alpha topic”?' })).first();
  await sure.getByRole('button', { name: 'Cancel' }).click();
  await expect(log().locator('.msg.user')).toHaveText('Alpha topic');
  await remove();
  await sure.getByRole('button', { name: 'Delete thread' }).click();
  // The Desk is left clear, and the other thread is still there.
  await expect(log().locator('.msg')).toHaveCount(0);
  await askDesk('Gamma topic');
  await expect(log().locator('.msg.user')).toHaveText('Gamma topic');
  await inHand().getByRole('button', { name: 'Open as a page' }).click();
  threads = await openThreads();
  await expect(threads.getByRole('menuitem', { name: /topic/ })).toHaveText([/Gamma topic/, /Beta topic/]);
});

test('an approval can be answered on the Desk, and the thread that waits says so', async () => {
  await start([callsTool('clock-now', {}), says(['It is now.'])]);
  await goToPlace(shell(), 'Desk');
  await askDesk('what time');
  const card = shell().getByRole('group', { name: 'Approval needed: clock.now' });
  await expect(card).toBeVisible();
  await inHand().getByRole('button', { name: 'Open as a page' }).click();
  await expect((await openThreads()).getByRole('menuitem', { name: /what time/ })).toContainText('Needs you');
  await shell().keyboard.press('Escape');
  await card.getByRole('button', { name: 'Allow once' }).click();
  await expect(log().locator('.msg.assistant')).toHaveText('It is now.');
  await expect((await openThreads()).getByRole('menuitem', { name: /what time/ })).not.toContainText('Needs you');
});

test('settings opens over the Desk and closes back to it', async () => {
  await start([]);
  await goToPlace(shell(), 'Desk');
  await shell().keyboard.press('Control+,');
  const page = shell().getByRole('region', { name: 'Settings' });
  await expect(page).toBeVisible();
  // Visible is not enough: the page has to be the thing on top, so a click lands on it and not on the Desk behind.
  await goToSection(shell(), 'Browser');
  await expect(page.getByRole('heading', { name: 'Browser', level: 2 })).toBeVisible();
  await shell().keyboard.press('Escape');
  await expect(page).toHaveCount(0);
  await expect(desk()).toBeVisible();
  expect(await visibleViews()).toHaveLength(0);
});

test('a thread waiting for you is on the way back to the Desk from the Browser, and under Needs you there', async () => {
  await start([callsTool('clock-now', {}), says(['Done.'])]);
  await composer().fill('what time');
  await composer().press('Enter');
  await expect(shell().getByRole('group', { name: 'Approval needed: clock.now' })).toBeVisible();
  await expect(shell().getByRole('button', { name: /^Back to Desk/ })).toHaveAccessibleName(/1 needs you/);
  await goToPlace(shell(), 'Desk');
  await shell().getByRole('button', { name: 'what time: Wants to check the time' }).click();
  // What it wants is read in the row, and allowed there or in its thread.
  await expect(shell().getByRole('button', { name: 'Allow: what time', exact: true })).toBeVisible();
  await shell().getByRole('button', { name: 'Open: what time' }).click();
  await shell().getByRole('group', { name: 'Approval needed: clock.now' }).getByRole('button', { name: 'Allow once' }).click();
  await expect(log().locator('.msg.assistant')).toHaveText('Done.');
  await goTo(shell(), 'Browser');
  await expect(shell().getByRole('button', { name: /^Back to Desk/ })).not.toHaveAccessibleName(/needs you/);
});
