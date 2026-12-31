import { expect, test } from '@playwright/test';
import { goButton, launch, startFixture, type Fixture, type Launched } from '../harness';

let fixture: Fixture;
let mobius: Launched;

test.beforeEach(async () => {
  fixture = await startFixture();
  mobius = await launch(fixture.origin + '/');
});
test.afterEach(async () => {
  await mobius.close();
  await fixture.close();
});

const shell = () => mobius.shell;
const learn = () => shell().getByRole('complementary', { name: 'Guide' });
/** Mobius pinned beside the page (its message box is named after where you are, so find the panel itself). */
const mobiusBeside = () => shell().locator('.dock.right:not([data-learn])');

/** Help › Mobius Guide, as the launcher finds it (the launcher lists the menus' commands). */
const openLearn = async () => {
  await shell().keyboard.press('Control+K');
  const find = shell().getByRole('combobox', { name: 'Find apps, pages and commands' });
  await expect(find).toBeFocused();
  await find.fill('Mobius Guide');
  await shell().getByRole('option', { name: /^Mobius Guide/ }).click();
};

test('Help › Mobius Guide opens lessons beside the page in place of Mobius, and Escape closes it', async () => {
  // These tests start with Mobius pinned beside the page: the Guide takes that place.
  await expect(mobiusBeside()).toBeVisible({ timeout: 15_000 });
  await openLearn();
  await expect(learn()).toBeVisible();
  await expect(mobiusBeside()).toBeHidden();
  await expect(learn().getByRole('searchbox', { name: 'Search the Guide' })).toBeFocused();

  // In the Browser, its own lesson comes first; lessons are the docs pages.
  const cards = learn().getByRole('list', { name: 'Lessons' }).getByRole('button');
  await expect(cards.first()).toContainText('This app');
  await expect(cards.first()).toContainText('Browser');
  await learn().getByRole('radio', { name: 'Your apps' }).click();
  await learn().getByRole('button', { name: /^Notes/ }).click();
  await expect(learn().getByRole('heading', { name: 'Notes', level: 2 })).toBeVisible();
  await expect(learn().getByRole('region', { name: 'What you can do' })).toContainText('History');
  await expect(learn()).toContainText('docs/apps/write-and-plan.md');

  // Escape steps back to the lessons, then closes.
  await shell().keyboard.press('Escape');
  await expect(learn().getByRole('searchbox', { name: 'Search the Guide' })).toBeVisible();
  await shell().keyboard.press('Escape');
  await expect(learn()).toBeHidden();
});

test('a task opens the real setting with the Guide still beside it', async () => {
  await openLearn();
  await learn().getByRole('button', { name: /^Change how it looks/ }).click();
  await expect(learn().getByRole('heading', { name: 'Change how it looks' })).toBeVisible();
  await learn().getByRole('button', { name: 'Show me Theme' }).click();
  await expect(shell().locator('.toolbar-sub')).toHaveText('Appearance');
  await expect(learn()).toBeVisible();
});

test('searching lessons finds what an app can do', async () => {
  await openLearn();
  await learn().getByRole('searchbox', { name: 'Search the Guide' }).fill('anytime and someday');
  await expect(learn().getByRole('list', { name: 'Lessons' }).getByRole('button')).toHaveCount(1);
  await expect(learn().getByRole('list', { name: 'Lessons' })).toContainText('Tasks');
});

test('"?" outside a text field shows the open app\'s shortcuts at a glance, read from its menus; Escape closes it', async () => {
  await expect(mobiusBeside()).toBeVisible({ timeout: 15_000 });
  // In a text field "?" is only a question mark.
  await shell().evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await shell().keyboard.press('?');
  const sheet = shell().getByRole('dialog', { name: /^Shortcuts in / });
  await expect(sheet).toBeVisible();
  await expect(sheet.getByRole('region', { name: 'Everywhere' })).toContainText('Show these shortcuts');
  // The launcher's key, from the Go menu, with its keys as caps.
  await expect(sheet.getByRole('region', { name: 'Go' })).toContainText('Find apps, pages and commands');
  await shell().keyboard.press('Escape');
  await expect(sheet).toBeHidden();

  // Help › Shortcuts at a glance opens the same sheet, and Change shortcuts goes on to Settings › Keyboard.
  await shell().keyboard.press('Control+K');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Shortcuts at a glance');
  await shell().getByRole('option', { name: /^Shortcuts at a glance/ }).click();
  await expect(sheet).toBeVisible();
  await sheet.getByRole('button', { name: 'Change shortcuts…' }).click();
  await expect(sheet).toBeHidden();
  await expect(shell().getByRole('list', { name: 'Keyboard shortcuts' })).toBeVisible();
});

test('Ctrl+K opens the field alone: Enter waits, the down arrow brings the rest, and the app\'s icon opens it whole', async () => {
  await shell().keyboard.press('Control+k');
  const launcher = shell().getByRole('dialog', { name: 'Launcher' });
  const field = launcher.getByRole('combobox', { name: 'Find apps, pages and commands' });
  await expect(field).toBeFocused();
  await expect(launcher.getByRole('option')).toHaveCount(0);
  await field.press('Enter');
  await expect(field).toBeFocused();
  await field.press('ArrowDown');
  await expect(launcher.getByRole('group', { name: 'Pinned' })).toBeVisible();
  await field.press('Escape');
  await expect(launcher).toBeHidden();
  // The next opening is the field alone again, and its buttons go where they say.
  await shell().keyboard.press('Control+k');
  await expect(launcher.getByRole('option')).toHaveCount(0);
  await launcher.getByRole('button', { name: 'All apps' }).click();
  await expect(launcher.getByRole('group', { name: 'All apps' })).toBeVisible();
  await expect(shell().getByRole('combobox', { name: 'Find an app' })).toBeFocused();
  await shell().keyboard.press('Escape');
  await shell().keyboard.press('Escape');
  await expect(launcher).toBeHidden();
  await goButton(shell()).click();
  await expect(launcher.getByRole('group', { name: 'Pinned' })).toBeVisible();
});
