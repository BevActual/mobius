import { expect, test, type Page } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch, removeTestData, resizeWindow, type Launched } from './harness';

// Decks, boards and the other apps keeping one text per file, on the live copy (docs/design/live-documents.md,
// live-text.ts). The other window is played by a second client of the host's live copy (window.mobius.live): it keeps
// the text as the host has it, pushes text steps, and owns the file or not.

let mobius: Launched | undefined;
let userData: string;
const DECK = '<!-- style: warm -->\n### Offsite 2027\n# Lisbon, together\nNotes: Welcome everyone.\n\n---\n\n### Why\n## Plan next year in one place\n- Three days, eight people\n- No laptops on day two\n';
const IDEAS = {
  version: 1,
  items: [
    { id: 's1', type: 'sticky', x: 0, y: 0, w: 180, h: 180, color: 'yellow', text: 'Walkable' },
    { id: 's2', type: 'sticky', x: 220, y: 0, w: 180, h: 180, color: 'pink', text: 'Under $6k' },
  ],
};
const deckFile = () => path.join(userData, 'workspace', 'slides', 'Presentations', 'Offsite kickoff.md');
const boardFile = () => path.join(userData, 'workspace', 'boards', 'Offsite', 'Ideas.json');
const read = (f: string) => fs.readFileSync(f, 'utf8');

test.beforeEach(() => {
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-live-text-'));
  fs.mkdirSync(path.dirname(deckFile()), { recursive: true });
  fs.writeFileSync(deckFile(), DECK);
  fs.mkdirSync(path.dirname(boardFile()), { recursive: true });
  fs.writeFileSync(boardFile(), JSON.stringify(IDEAS));
});
test.afterEach(async () => {
  await mobius?.close();
  mobius = undefined;
  removeTestData(userData);
});

const shell = (): Page => mobius!.shell;
async function go(app: string): Promise<void> {
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill(app);
  await shell().keyboard.press('Enter');
}

/** The other window: joins `key`'s copy (giving it `seed` first, when given), keeps the text as the host has it, and
 *  keeps itself known to the host. */
async function otherWindow(key: string, seed?: string): Promise<void> {
  await shell().evaluate(async ({ key, seed }) => {
    type Step = { from: number; to: number; insert: string };
    const live = (window as unknown as { mobius: { live: any } }).mobius.live;
    const apply = (t: string, s: Step) => t.slice(0, s.from) + s.insert + t.slice(s.to);
    await new Promise((r) => setTimeout(r, 300));
    const joined = await live.join(key);
    const o = { client: joined.client as string, version: 0, text: '', heard: 0, off: () => {}, beat: 0 };
    if (seed !== null) {
      await live.seed(key, joined.client, 0, seed);
      o.text = seed;
    } else {
      o.text = (joined.steps as Step[]).reduce(apply, joined.base as string);
      o.version = joined.version + joined.steps.length;
    }
    o.off = live.onSteps((s: { path: string; version: number; steps: Step[]; clients: string[] }) => {
      if (s.path !== key || s.version !== o.version) return;
      for (const step of s.steps) o.text = apply(o.text, step);
      o.version += s.steps.length;
      o.heard += s.clients.filter((c) => c !== o.client).length;
    });
    o.beat = window.setInterval(() => void live.alive([o.client]), 3000);
    (window as unknown as { other: typeof o }).other = o;
  }, { key, seed: seed ?? null });
}
/** The other window replaces the first `find` in its text with `put`. */
async function otherTypes(key: string, find: string, put: string): Promise<boolean> {
  return shell().evaluate(async ({ key, find, put }) => {
    const live = (window as unknown as { mobius: { live: any } }).mobius.live;
    const o = (window as unknown as { other: { client: string; version: number; text: string } }).other;
    const from = o.text.indexOf(find);
    const done = await live.push(key, o.client, o.version, [{ from, to: from + find.length, insert: put }]);
    return done.ok as boolean;
  }, { key, find, put });
}

test('a board open in another window: its change shows here and is saved here, and Undo here takes back only what was done here', async () => {
  mobius = await launch('about:blank', { userData });
  await expect(shell().locator('.core-status')).toHaveText('Core ready');
  await go('Board');
  // DIAGNOSTIC (to be removed): what the window shows when the board's list has no Ideas.
  if (!(await shell().getByRole('button', { name: 'Ideas', exact: true }).isVisible().catch(() => false))) {
    await shell().waitForTimeout(3000);
    const sizes = () => shell().evaluate(() => ({ w: window.innerWidth, h: window.innerHeight, ow: window.outerWidth, oh: window.outerHeight, sw: screen.width, sh: screen.height, aw: screen.availWidth, dpr: window.devicePixelRatio, vv: window.visualViewport?.scale }));
    console.log('[diag sizes] ' + JSON.stringify(await sizes()));
    await resizeWindow(mobius!.app, 1440, 900);
    await shell().waitForTimeout(1500);
    console.log('[diag sizes after resize] ' + JSON.stringify(await sizes()));
    console.log('[diag] ' + JSON.stringify(await shell().evaluate(() => ({ w: window.innerWidth, h: window.innerHeight, app: document.querySelector('[data-app]')?.getAttribute('data-app'), docks: [...document.querySelectorAll('.dock')].map((d) => d.className + ':' + Math.round(d.getBoundingClientRect().width)), buttons: [...document.querySelectorAll('button')].filter((b) => b.offsetParent).map((b) => b.getAttribute('aria-label') ?? b.textContent?.trim()).slice(0, 80) }))));
  }
  await shell().getByRole('button', { name: 'Ideas', exact: true }).click();
  const board = shell().getByRole('application', { name: 'Board' });
  await expect(board.getByLabel('Sticky: Walkable')).toBeVisible();
  await otherWindow('boards/Offsite/Ideas.json');
  // Here: the pink sticky is deleted.
  await board.getByLabel('Sticky: Under $6k').click();
  await shell().keyboard.press('Delete');
  await expect(board.getByLabel('Sticky: Under $6k')).toHaveCount(0);
  // There: the yellow one is renamed, on the text as it is now.
  await expect.poll(() => shell().evaluate(() => (window as unknown as { other: { text: string } }).other.text)).not.toContain('Under $6k');
  expect(await otherTypes('boards/Offsite/Ideas.json', '"Walkable"', '"Walkable town"')).toBe(true);
  await expect(board.getByLabel('Sticky: Walkable town')).toBeVisible();
  // This window opened it first and owns it: it saves what came from the other one.
  await expect.poll(() => read(boardFile()), { timeout: 10_000 }).toContain('Walkable town');
  // Undo brings the pink sticky back and leaves the other window's change in place.
  await shell().getByRole('group', { name: 'History' }).getByRole('button', { name: 'Undo' }).click();
  await expect(board.getByLabel('Sticky: Under $6k')).toBeVisible();
  await expect(board.getByLabel('Sticky: Walkable town')).toBeVisible();
  await expect.poll(() => JSON.parse(read(boardFile())).items.map((x: { text: string }) => x.text), { timeout: 10_000 }).toEqual(['Walkable town', 'Under $6k']);
});

test('a deck another window opened first: changed here, it reaches that window, which saves it; when it closes, this one does', async () => {
  mobius = await launch('about:blank', { userData });
  await expect(shell().locator('.core-status')).toHaveText('Core ready');
  await otherWindow('slides/Presentations/Offsite kickoff.md', DECK);
  await go('Slides');
  const nav = shell().locator('.slides-page').getByRole('navigation', { name: 'Slides' });
  await expect(nav.getByRole('button')).toHaveCount(2);
  // The other window changes the first slide's title: it shows here.
  expect(await otherTypes('slides/Presentations/Offsite kickoff.md', 'Lisbon, together', 'Lisbon, all together')).toBe(true);
  await expect(nav.getByRole('button', { name: /^Slide 1: Lisbon, all together/ })).toBeVisible();
  // Changed here: the change reaches the other window, and this one does not save the file meanwhile.
  await nav.getByRole('button', { name: /^Slide 2: Plan next year/ }).click();
  await shell().locator('.slides-page').getByRole('textbox', { name: 'Title' }).fill('Plan 2027 together');
  await expect.poll(() => shell().evaluate(() => (window as unknown as { other: { heard: number } }).other.heard), { timeout: 10_000 }).toBeGreaterThan(0);
  await expect.poll(() => shell().evaluate(() => (window as unknown as { other: { text: string } }).other.text)).toContain('## Plan 2027 together');
  await shell().waitForTimeout(2500);
  expect(read(deckFile())).toBe(DECK);
  // The other window closes: this one owns the deck now and saves what the file does not have yet.
  await shell().evaluate(async () => {
    const live = (window as unknown as { mobius: { live: any } }).mobius.live;
    const o = (window as unknown as { other: { client: string; off: () => void; beat: number } }).other;
    window.clearInterval(o.beat);
    o.off();
    await live.leave('slides/Presentations/Offsite kickoff.md', o.client);
  });
  await expect.poll(() => read(deckFile()), { timeout: 10_000 }).toContain('## Plan 2027 together');
  expect(read(deckFile())).toContain('# Lisbon, all together');
});

test('a cell typed while the sheet changed somewhere else goes on top of that change instead of asking again', async () => {
  const book = path.join(userData, 'workspace', 'sheets', 'Camping');
  fs.mkdirSync(book, { recursive: true });
  fs.writeFileSync(path.join(book, 'Gear.csv'), 'Item,Cost\nTent,120\nStove,\n');
  mobius = await launch('about:blank', { userData, tabsAt: 'top', lists: 'shown' });
  await expect(shell().locator('.core-status')).toHaveText('Core ready');
  await go('Sheets');
  await shell().getByRole('navigation', { name: 'Workbooks' }).getByRole('button', { name: /^Camping/ }).click();
  const grid = shell().getByRole('grid');
  await expect(grid.getByRole('gridcell', { name: 'B2', exact: true })).toHaveText('120');
  // Another window changes the tent's cost just as this one writes its cell: its write lands first, so this one's is
  // turned down as made on an older version.
  await shell().evaluate(() => {
    const sheets = (window as unknown as { mobius: { sheets: { set: (...a: unknown[]) => Promise<unknown> } } }).mobius.sheets;
    const set = sheets.set.bind(sheets);
    let first = true;
    sheets.set = async (workbook: unknown, sheet: unknown, cells: unknown, version: unknown) => {
      if (first) { first = false; await set(workbook, sheet, [{ row: 1, col: 1, text: '150' }], version); }
      return set(workbook, sheet, cells, version);
    };
    // Whether the person was ever asked to make the change again.
    new MutationObserver(() => { if (document.body.textContent?.includes('Make the change once more')) (window as unknown as { asked: boolean }).asked = true; })
      .observe(document.body, { subtree: true, childList: true, characterData: true });
  });
  await grid.getByRole('gridcell', { name: 'B3', exact: true }).click();
  await shell().keyboard.type('40');
  await shell().keyboard.press('Enter');
  await expect.poll(() => read(path.join(book, 'Gear.csv')), { timeout: 10_000 }).toBe('Item,Cost\nTent,150\nStove,40\n');
  await expect(grid.getByRole('gridcell', { name: 'B2', exact: true })).toHaveText('150');
  expect(await shell().evaluate(() => (window as unknown as { asked?: boolean }).asked ?? false)).toBe(false);
});
