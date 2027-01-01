import { expect, type Locator, type Page } from '@playwright/test';
import { barTools, deskFrom, expectOnApp } from '../../harness';

/**
 * Mail's tests run with the Desk on, as Mobius comes. `MOBIUS_DESK=off` runs the same ones on the look before it, for as
 * long as that one can be gone back to: here is what stands in another place there.
 */
export const DESK = process.env['MOBIUS_DESK'] !== 'off';
export const deskOn = (userData: string): void => { if (DESK) deskFrom(userData, true); };

/** Opens a folder or a label: under the name, or in the panel at the left. */
export async function goPlace(shell: Page, name: string | RegExp): Promise<void> {
  // What Primary holds is the Inbox's own list there.
  if (DESK && String(name).includes('Primary')) name = /^Inbox/;
  // Beside an open email the keys fold the list of messages away; the magnifying glass opens the places anywhere.
  if (DESK) await barTools(shell).getByRole('button', { name: 'Search mail' }).click();
  const places = DESK ? shell.getByRole('dialog', { name: 'Mailboxes' }) : shell.locator('body');
  const boxes = places.getByRole('region', { name: 'Folders' }), labels = places.getByRole('region', { name: 'Labels' });
  await expect(boxes).toBeVisible();
  const row = boxes.or(labels).getByRole('button', { name, ...(typeof name === 'string' ? { exact: true } : {}) }).first();
  // The labels are folded until they are opened.
  if (!(await row.isVisible())) await labels.getByRole('button', { name: 'Labels', exact: true }).click();
  await row.click();
  if (DESK) await expect(places).toHaveCount(0);
}

/** The inbox itself, from wherever Mail is. */
export const toInbox = (shell: Page): Promise<void> => goPlace(shell, /^Inbox/);

/** What is not among the first: a row of The rest by its label's name, or the Other tab. */
export async function openRest(page: Locator, label: 'Transactions' | 'Updates'): Promise<void> {
  if (DESK) await page.getByRole('navigation', { name: 'The rest' }).getByRole('button', { name: new RegExp(`^${label}`) }).click();
  else await page.getByRole('tab', { name: /^Other/ }).click();
}

/** Reply, as a press: the box at the email's foot, or the bar. */
export async function pressReply(shell: Page): Promise<void> {
  if (DESK) await shell.locator('.mail-page').getByRole('button', { name: /^Reply to/ }).click();
  else await barTools(shell).getByRole('button', { name: 'Reply', exact: true }).click();
}

/** The app on screen is `name`. */
export async function onApp(shell: Page, name: string): Promise<void> {
  if (DESK) await expect(shell.locator(`.ui-panels[data-app="${name.toLowerCase()}"]`).first()).toBeVisible();
  else await expectOnApp(shell, name);
}

/** Another app's list of what there is, opened where it is not at the left already. */
export async function sideList(shell: Page, name: string, onDesk = name): Promise<Locator> {
  if (!DESK) return shell.getByRole('complementary', { name });
  // Some stand at the left (Files), the rest open from the name.
  const list = shell.getByRole('dialog', { name: onDesk, exact: true }).or(shell.getByRole('complementary', { name, exact: true })).first();
  await expect(shell.locator('.mail-page')).toHaveCount(0);
  // Files' places stand at the left there too.
  const standing = shell.locator('.ui-dock[data-stands]');
  await expect(shell.locator('.ui-panels').first()).toBeVisible();
  if (await standing.isVisible()) return standing;
  if (!(await list.isVisible())) await shell.keyboard.press('Control+\\');
  await expect(list).toBeVisible();
  return list;
}

/** Mail's search field, opened where it is not in sight. */
export async function searchField(shell: Page): Promise<Locator> {
  const field = shell.getByRole('searchbox', { name: 'Search mail' });
  if (!(await field.isVisible())) await barTools(shell).getByRole('button', { name: 'Search mail' }).click();
  await expect(field).toBeVisible();
  return field;
}
