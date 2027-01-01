import { expect, test, type Locator } from '@playwright/test';
import { goToPlace, launch, startFixture, type Fixture, type Launched } from '../harness';
import { says, startModel, type ModelFixture } from '../model-fixture';


let fixture: Fixture;
let model: ModelFixture | undefined;
let mobius: Launched | undefined;
test.beforeEach(async () => {
  fixture = await startFixture();
  model = await startModel([says(['First answer.']), says(['Second answer.'])]);
  mobius = await launch(fixture.origin + '/', { env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'chat-model' } });
  await goToPlace(shell(), 'Desk');
});
test.afterEach(async () => {
  await mobius?.close();
  mobius = undefined;
  await model?.close();
  await fixture.close();
});

const shell = () => mobius!.shell;
const inHand = (): Locator => shell().getByRole('region', { name: 'Your answer' });
/** Asked on the Desk, and opened as a page. */
const say = async (text: string) => {
  await shell().getByRole('region', { name: 'The Desk' }).getByRole('combobox', { name: 'Find apps, pages and commands' }).fill(text);
  await shell().keyboard.press('Enter');
  await expect(shell().getByRole('log', { name: 'Conversation' }).locator('.msg.assistant')).toContainText('answer');
  await inHand().getByRole('button', { name: 'Open as a page' }).click();
};
const more = async (item: string) => {
  await shell().getByRole('button', { name: 'More for this thread' }).click();
  await shell().getByRole('menuitem', { name: item }).click();
};
/** The Archived group in the list of every thread. */
const archived = async (): Promise<Locator> => {
  if (!(await shell().getByRole('menu', { name: 'Threads' }).isVisible())) await shell().getByRole('button', { name: /: all threads$/ }).click();
  await expect(shell().getByRole('menu', { name: 'Threads' })).toBeVisible();
  return shell().getByRole('menu', { name: 'Threads' }).getByRole('group', { name: 'Archived' });
};

test('a thread can be put away, found under Archived, and brought back', async () => {
  await say('Plan the harbour walk');
  await expect(await archived()).toHaveCount(0);
  await shell().keyboard.press('Escape');
  await more('Archive');
  await (await archived()).getByRole('menuitem', { name: /Plan the harbour walk/ }).click();
  await more('Bring back');
  await expect(await archived()).toHaveCount(0);
  await expect(shell().getByRole('menu', { name: 'Threads' })).toContainText('Plan the harbour walk');
});

test('what was put away is still put away after a restart', async () => {
  await say('Order new nets');
  await more('Archive');
  await expect(await archived()).toContainText('Order new nets');
  const userData = mobius!.userData;
  await mobius!.close({ keepUserData: true });
  mobius = await launch(fixture.origin + '/', { userData, env: { MOBIUS_AGENT_URL: model!.url, MOBIUS_AGENT_MODEL: 'chat-model' } });
  await goToPlace(shell(), 'Desk');
  await expect(await archived()).toContainText('Order new nets');
});
