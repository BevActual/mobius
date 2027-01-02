import { expect, test, type Page } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch, openSettings, removeTestData, resizeWindow, showMobius, startFixture } from '../harness';
import { startModel } from '../model-fixture';
import { writeSamples } from '../samples';

// Pictures of every app, light and dark, for looking over in CI (the screens-N artifacts). No pixel checks: this only
// fails when an app does not open. Saved to apps/desktop/screens/NAME-light.png and NAME-dark.png.
const OUT = path.resolve(process.cwd(), 'screens');

/** Every app the launcher opens, as [its name, its id]. */
const APPS: Array<[string, string]> = [
  ['Browser', 'browser'], ['Agent', 'agent'], ['Mail', 'mail'], ['Notes', 'notes'], ['Docs', 'docs'],
  ['Knowledge', 'wiki'], ['Sheets', 'sheets'], ['Slides', 'slides'], ['Tasks', 'tasks'], ['Database', 'database'], ['Calendar', 'calendar'],
  ['Reader', 'reader'], ['Design', 'design'], ['Photo', 'photo'], ['Music', 'studio'],
  ['Video', 'video'], ['Code', 'code'], ['Terminal', 'terminal'], ['Whiteboard', 'board'], ['Files', 'files'], ['Dashboards', 'views'],
  // The newer apps, opened on the dev preview's sample content (e2e/samples.ts).
  ['Contacts', 'contacts'], ['Finance', 'money'], ['Health', 'health'], ['Lab', 'lab'], ['Maps', 'maps'], ['Forms', 'forms'], ['Cards', 'cards'], ['Type', 'type'], ['PDF', 'pdf'],
  ['Notebook', 'notebook'], ['Page layout', 'publish'], ['Rooms', 'rooms'], ['Motion', 'motion'], ['3D', 'scene'], ['CAD', 'cad'], ['Circuits', 'circuits'], ['Play', 'play'],
];

/** Kept in a bigger app's list, under its icon. */
const IN: Record<string, string> = { wiki: 'notes', cards: 'notes', pdf: 'docs', publish: 'docs', forms: 'database', views: 'database', terminal: 'code', notebook: 'code', type: 'design', motion: 'video' };

/** Opened by name: the app shows its files on the Desk first. */
const FILE: Record<string, string> = { sheets: 'Budget', slides: 'Kickoff' };

const SONG = { version: 1, tempo: 112, key: 'A minor', bars: 4, tracks: [{ id: 't1', name: 'Keys', instrument: 'piano', volume: 0.8, notes: [57, 60, 64, 67].map((pitch, i) => ({ pitch, start: i * 2, length: 2, velocity: 0.7 })) }] };

/** A little of everything, so the pictures show apps in use rather than only their empty states. */
function seed(userData: string): void {
  const write = (rel: string, content: string) => { const f = path.join(userData, 'workspace', rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, content); };
  write('notes/Home/Garden.md', '# Garden\n\nPlant the tulips before the frost.\n\n- Order bulbs\n- Clear the beds\n');
  write('notes/Work/Launch plan.md', '# Launch plan\n\nShip the beta on Friday, then gather feedback for a week.\n');
  write('docs/Work/Quarterly review.md', '# Quarterly review\n\n## Highlights\n\nRevenue grew 12% and churn fell.\n\n## Next\n\nHire two engineers.\n');
  write('slides/Talks/Kickoff.md', '## Kickoff\n\nWhy we are here\n\n---\n\n## Plan\n\n- Research\n- Build\n- Ship\n');
  write('sheets/Budget.csv', 'Item,Cost\nVenue,1200\nFood,840\n');
  write('tasks/Inbox.md', '# Inbox\n\n- [ ] Buy tulip bulbs\n- [ ] Call the bank\n- [x] Book the terrace\n');
  write('studio/Songs/Night Drive.json', JSON.stringify(SONG));
  write('views/Views/Today.json', JSON.stringify({ version: 1, tiles: [{ id: 't1', kind: 'mobius', size: 'wide' }, { id: 't2', kind: 'tasks', size: 'small', show: 'all' }, { id: 't3', kind: 'calendar', size: 'small', show: 'week' }, { id: 't4', kind: 'notes', size: 'small' }, { id: 't5', kind: 'next', size: 'small' }] }));
}

/** Fonts loaded, nothing still loading, and a moment for layout and motion to finish. */
async function settle(shell: Page): Promise<void> {
  await shell.evaluate(() => document.fonts.ready.then(() => undefined));
  await expect(shell.locator('[aria-busy="true"], .spinner, [data-loading="true"]')).toHaveCount(0, { timeout: 5000 }).catch(() => undefined);
  await shell.waitForTimeout(350);
}

async function both(shell: Page, name: string): Promise<void> {
  for (const scheme of ['light', 'dark'] as const) {
    await shell.emulateMedia({ colorScheme: scheme });
    await settle(shell);
    await shell.screenshot({ path: path.join(OUT, `${name}-${scheme}.png`) });
  }
  await shell.emulateMedia({ colorScheme: 'light' });
}

test('screens: every app, Home, Settings and the Mobius panel, light and dark', { tag: '@shell', annotation: { type: 'needs the shell', description: "the browser's own pages and tabs" } }, async () => {
  test.setTimeout(240_000);
  fs.mkdirSync(OUT, { recursive: true });
  const fixture = await startFixture();
  const model = await startModel([]);
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-screens-'));
  seed(userData);
  await writeSamples(userData);
  const mobius = await launch(fixture.origin + '/', { userData, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'chat-model' } });
  const shell = mobius.shell;
  try {
    await resizeWindow(mobius.app, 1440, 900);
    await expect(shell.getByRole('textbox', { name: 'Message Mobius' }).first()).toBeEnabled({ timeout: 15_000 });
    const open = async (name: string, id: string) => {
      await shell.keyboard.press('Control+k');
      await shell.getByRole('combobox', { name: 'Find apps, pages and commands' }).fill(name);
      await shell.keyboard.press('Enter');
      // Sheets and Slides show their files on the Desk until one is open.
      if (FILE[id]) {
        await expect(shell.locator('.app'), `${name} shows its files`).toHaveAttribute('data-app', 'agent');
        await shell.keyboard.press('Control+k');
        await shell.getByRole('combobox', { name: 'Find apps, pages and commands' }).fill(FILE[id]!);
        await shell.keyboard.press('Enter');
      }
      await expect(shell.locator('.app'), `${name} opens`).toHaveAttribute('data-app', IN[id] ?? id);
    };
    // Every app, with Mobius pinned beside it.
    for (const [name, id] of APPS) {
      await open(name, id);
      await both(shell, id === 'agent' ? 'agent' : name.toLowerCase());
    }
    // Home: the Agent app's desk, with something scheduled next.
    await shell.evaluate(() => window.mobius.schedules?.add({ title: 'Morning brief', prompt: 'What is on today?', time: '08:00', days: [1, 2, 3, 4, 5, 6, 7], enabled: true }));
    await open('Agent', 'agent');
    await expect(shell.getByRole('region', { name: 'Desk' })).toBeVisible();
    await both(shell, 'home');
    // The start page of a new tab.
    await open('Browser', 'browser');
    await shell.getByTitle('New tab (Ctrl+T)').first().click();
    await expect(shell.getByRole('region', { name: 'New tab' })).toBeVisible();
    await both(shell, 'new-tab');
    // Settings.
    await openSettings(shell);
    await both(shell, 'settings');
    await openSettings(shell);
    // The Mobius panel beside a page, on the right.
    await open('Docs', 'docs');
    if (!(await shell.locator('.dock.right > .chat').isVisible())) await showMobius(shell);
    // Mobius alone at the right edge; Docs' Outline starts hidden in the inspector.
    await expect(shell.locator('.dock.right > .chat')).toBeVisible();
    await both(shell, 'mobius-beside');
    // What floats: the menu under the open note's name, and the "?" sheet, over Notes.
    await open('Notes', 'notes');
    await shell.getByRole('button', { name: /^File: / }).click();
    await expect(shell.getByRole('menu', { name: 'File' })).toBeVisible();
    await both(shell, 'menu-open');
    await shell.keyboard.press('Escape');
    await shell.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await shell.keyboard.press('?');
    await expect(shell.getByRole('dialog', { name: /^Shortcuts in / })).toBeVisible();
    await both(shell, 'shortcuts');
    await shell.keyboard.press('Escape');
    // A smaller laptop's window: Notes and Mail at 1280 wide.
    await resizeWindow(mobius.app, 1280, 800);
    await open('Mail', 'mail');
    await both(shell, 'mail-1280');
    await open('Notes', 'notes');
    await both(shell, 'notes-1280');
  } finally {
    await mobius.close();
    await model.close();
    await fixture.close();
    removeTestData(userData);
  }
});
