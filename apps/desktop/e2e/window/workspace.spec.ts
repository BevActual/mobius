import { expect, test, type Locator } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expectOnApp, goTo, goToPlace, launch, openAllApps, openNamed, resizeWindow, showMobius, startFixture, type Fixture, type Launched, removeTestData, turnEnded } from '../harness';
import { callsTool, says, startModel, type ModelFixture, type ModelReply } from '../model-fixture';

let fixture: Fixture;
let model: ModelFixture | undefined;
let mobius: Launched | undefined;
let userData: string;
test.beforeEach(async () => {
  fixture = await startFixture();
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-workspace-'));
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
// No rail (docs/design/panel-layouts.md): the Go button names the app you are in and opens the launcher.
const onApp = (name: string) => expectOnApp(shell(), name);
const open = (name: string) => (name === 'Home' ? goToPlace(shell(), 'Desk') : goTo(shell(), name));
const mobiusButton = (): Locator => shell().locator('[data-mobius-face]').first();
const leftSide = (): Locator => shell().locator(':is(.dock.left, .ui-dock[data-dock="left"])');
const composer = (): Locator => shell().getByRole('textbox', { name: 'Message Mobius' });

async function start(replies: ModelReply[] = []): Promise<void> {
  model = await startModel(replies);
  mobius = await launch(fixture.origin + '/', { userData, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
  await expect(composer()).toBeEnabled({ timeout: 15_000 });
}
const seed = () => {
  fs.mkdirSync(path.join(userData, 'workspace', 'notes', 'Home'), { recursive: true });
  fs.writeFileSync(path.join(userData, 'workspace', 'notes', 'Home', 'Garden.md'), '# Garden\nPlant the tulips before the frost.\n');
  fs.mkdirSync(path.join(userData, 'workspace', 'tasks'), { recursive: true });
  fs.writeFileSync(path.join(userData, 'workspace', 'tasks', 'Inbox.md'), '# Inbox\n\n- [ ] Buy tulip bulbs\n- [ ] Call the bank\n');
};

test('Ctrl+K opens every app, the bar says where you are, and Settings is reached too', async () => {
  await start();
  await expect(shell().getByRole('navigation', { name: 'Apps' })).toHaveCount(0);
  await onApp('Browser');
  for (const [name, view] of [['Tasks', '.tasks-page'], ['Notes', 'aside[aria-label="Notebooks"]'], ['Home', '.dk']] as const) {
    await open(name);
    await expect(shell().locator(view)).toBeVisible();
    if (name !== 'Home') await onApp(name);
  }
  // Ctrl+1 opens the first pinned app.
  await shell().keyboard.press('Control+1');
  await onApp('Browser');
  await goToPlace(shell(), 'Settings');
  await expect(shell().getByRole('region', { name: 'Settings' }).first()).toBeVisible();
  // Going anywhere else closes it.
  await open('Tasks');
  await expect(shell().getByRole('region', { name: 'Settings' })).toHaveCount(0);
});

test('Ctrl+K finds notes, words inside them and tasks, and opens each in its own app (Search folded in)', async () => {
  seed();
  await start();
  const find = async (words: string) => {
    await shell().keyboard.press('Control+k');
    await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill(words);
  };
  // The Search app is gone: Ctrl+K is where things are found. (Settings rows such as Search engine still match.)
  await find('Search');
  await expect(shell().getByRole('dialog', { name: 'Launcher' }).getByRole('group', { name: 'Apps' }).getByRole('option', { name: /^Search/ })).toHaveCount(0);
  await shell().keyboard.press('Escape');
  await find('tulip');
  await shell().getByRole('option', { name: /Buy tulip bulbs/ }).click();
  await onApp('Tasks');
  await expect(shell().locator('.toolbar-sub')).toHaveText('Inbox');
  await expect(shell().locator('.tasks-page .task-line', { hasText: 'Buy tulip bulbs' })).toBeFocused();
  // Words inside a note, not in its title.
  await find('frost');
  await shell().getByRole('option', { name: /^Garden/ }).click();
  await expect(shell().getByRole('textbox', { name: 'Note text' })).toContainText('tulips before the frost');
});

test('Ctrl+K finds any app’s file by its name before that app has been opened, and opens it there', async () => {
  const put = (file: string, data: string | Buffer) => { const at = path.join(userData, 'workspace', ...file.split('/')); fs.mkdirSync(path.dirname(at), { recursive: true }); fs.writeFileSync(at, data); };
  put('sheets/Bed sizes/Sheet 1.csv', 'Bed,Width\nNorth,120\n');
  put('studio/Songs/Harbour lights.json', JSON.stringify({ version: 1, title: 'Harbour lights', tempo: 96, tracks: [] }));
  put('photos/Lisbon/Yellow tram.png', Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'));
  put('Kiln manual.txt', 'Warm it slowly.\n');
  await start();
  const launcher = shell().getByRole('dialog', { name: 'Launcher' });
  // By its key, also pressed while it is still leaving from the last choice.
  const choose = async (words: string, row: RegExp) => {
    await shell().keyboard.press('Control+k');
    await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill(words);
    await expect(launcher.getByRole('option', { name: row })).toHaveCount(1);
    await expect(launcher.getByRole('option', { name: /Start a task/ })).toHaveCount(0);
    await launcher.getByRole('option', { name: row }).click();
  };
  await choose('Bed sizes', /^Bed sizes/);
  await onApp('Sheets');
  await expect(shell().getByText('North', { exact: true }).first()).toBeVisible();
  await choose('Harbour lights', /^Harbour lights/);
  await onApp('Music');
  await choose('Yellow tram.png', /^Yellow tram/);
  await onApp('Photo');
  // A file no app opens is shown where it is.
  await choose('Kiln manual', /^Kiln manual/);
  await onApp('Files');
  await expect(shell().getByText('Kiln manual.txt').first()).toBeVisible();
  // Found once its app has its list too, it is still one row.
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Bed sizes');
  await expect(launcher.getByRole('option', { name: /^Bed sizes/ })).toHaveCount(1);
});

test('while the agent works the composer says what it is doing, and the app it changed opens on that change', async () => {
  await start([callsTool('tasks-add', { list: 'Inbox', text: 'Water the plants' }), says(['Added.'])]);
  await turnEnded(composer());
  await composer().fill('Remind me to water the plants');
  await composer().press('Enter');
  const activity = shell().getByRole('status', { name: 'Agent activity' });
  await expect(activity).toHaveText('Waiting for you to allow it');
  await shell().getByRole('button', { name: 'Allow once' }).click();
  await expect(shell().getByRole('log', { name: 'Conversation' }).locator('.msg.assistant')).toHaveText('Added.');
  // What Mobius used shows under the reply; what it sees is the chip in the message box, not a line of its own.
  await expect(shell().getByRole('button', { name: /^Sees / })).toHaveCount(0);
  await expect(shell().locator('.msg-sources').last()).toHaveText('Based on Tasks');
  await expect(activity).toHaveCount(0);
  await goTo(shell(), 'Tasks');
  // The turn's change is still waiting for Keep, so Tasks opens on the list it is in rather than Today.
  await expect(shell().locator('.toolbar-sub')).toHaveText('Inbox');
});

test('in the Browser, Back and Forward stand where Undo and Redo are in other apps: one pair of arrows', async () => {
  await start();
  await expect(shell().getByRole('button', { name: 'Back', exact: true })).toBeVisible();
  await expect(shell().getByRole('group', { name: 'History' })).toHaveCount(0);
  await expect(shell().getByRole('button', { name: 'Undo', exact: true })).toHaveCount(0);
  await open('Tasks');
  await expect(shell().getByRole('group', { name: 'History' }).getByRole('button', { name: 'Undo', exact: true })).toBeVisible();
});

test('the Mobius button shows and hides Mobius in the right panel, and the sidebar stays the app’s', async () => {
  await start();
  const face = mobiusButton();
  const beside = shell().locator('.dock.right > .chat');
  await expect(beside).toBeVisible();
  await expect(face).toHaveAttribute('aria-pressed', 'true');
  // Mobius starts under the top bar, which runs the window's width.
  const bar = (await shell().locator('.one-bar').boundingBox())!;
  expect((await beside.boundingBox())!.y).toBeGreaterThanOrEqual(bar.y + bar.height - 1);
  expect(bar.x + bar.width).toBeGreaterThanOrEqual((await beside.boundingBox())!.x + (await beside.boundingBox())!.width - 1);
  await face.click();
  await expect(shell().locator('.dock.right')).toHaveCount(0);
  await expect(face).not.toHaveAttribute('aria-pressed', 'true');
  // Closed, it opens the small Ask box first, whose last row opens the panel.
  await showMobius(shell());
  await expect(beside).toBeVisible();
  await expect(composer()).toBeFocused();
  await expect(leftSide().getByRole('textbox', { name: 'Message Mobius' })).toHaveCount(0);
});

test('with the agent panel put away, the Mobius button brings it back on the right and its message box says what it would ask about', { tag: '@shell', annotation: { type: 'needs the shell', description: "the browser's own pages and tabs" } }, async () => {
  await start([says(['That page is the fixture home.'])]);
  // No second ask box in the toolbar: Mobius opens from the trefoil at the toolbar's end, and the corner glyphs say
  // what they are.
  await expect(shell().getByRole('button', { name: 'Show agent' })).toHaveCount(0);
  for (const glyph of await shell().locator('.one-bar').getByRole('button').all()) expect(await glyph.getAttribute('title')).toBeTruthy();
  // The panel has no close button: the Mobius button shows and hides it.
  await mobiusButton().click();
  await expect(shell().getByRole('complementary', { name: 'Agent', exact: true })).toHaveCount(0);
  await showMobius(shell());
  const ask = composer();
  await expect(ask).toHaveAttribute('placeholder', 'Ask about this page');
  await ask.fill('What is this page?');
  await ask.press('Enter');
  await expect(shell().locator('.dock.right').getByRole('log', { name: 'Conversation' }).locator('.msg.assistant')).toHaveText('That page is the fixture home.');
});

test('every app and Mobius page is found in All apps by its name and opens with Enter', async () => {
  await start();
  const find = shell().getByRole('textbox', { name: 'Find an app' });
  const byKeys = async (name: string) => {
    await goToPlace(shell(), 'Desk');
    const all = await openAllApps(shell());
    await find.fill(name);
    await expect(all.getByRole('button', { name: new RegExp(`^${name}`) }).first()).toBeVisible();
    await shell().keyboard.press('Enter');
    await expect(all).toHaveCount(0);
  };
  for (const [name, id] of [['Files', 'files'], ['Browser', 'browser'], ['Database', 'database'], ['Mail', 'mail'], ['Store', 'skills']] as const) {
    await byKeys(name);
    await expect(shell().locator('.app'), `${name} opens`).toHaveAttribute('data-app', id);
  }
  await byKeys('Settings');
  await expect(shell().getByRole('region', { name: 'Settings' }).first()).toBeVisible();
  await byKeys('Activity');
  await expect(shell().getByRole('region', { name: 'Activity', exact: true })).toBeVisible();
  // Reader is a mode of the Browser, and dashboards are Database's pages: no apps of their own.
  await goToPlace(shell(), 'Desk');
  const all = await openAllApps(shell());
  for (const gone of ['Reader', 'Dashboards', 'Review']) {
    await find.fill(gone);
    await expect(all.getByRole('button', { name: new RegExp(`^${gone}`) })).toHaveCount(0);
  }
});

test('a narrow window still opens Mobius on the right, at no less than its narrowest width', async () => {
  await start();
  await resizeWindow(mobius!.app, 900, 700);
  const face = mobiusButton();
  if ((await face.getAttribute('aria-pressed')) === 'true') await face.click();
  await expect(shell().locator('.dock.right')).toHaveCount(0);
  await showMobius(shell());
  await expect(shell().locator('.dock.right > .chat')).toBeVisible();
  // A narrow window draws Mobius narrower than saved (dock-fit.ts), never under 280px.
  await expect.poll(async () => Math.round((await shell().locator('.dock.right').boundingBox())!.width)).toBeGreaterThanOrEqual(280);
  await expect(composer()).toBeVisible();
});

test('Mobius beside the page is a panel of its own on the frame, a gap and its own edge and no second line, in every app, light and dark', async () => {
  for (const [at, words] of [['docs/Documents/Plan.md', '# Plan\n\nWarm it slowly.\n'], ['sheets/Bed sizes/Sheet 1.csv', 'Bed,Width\nNorth,120\n']] as const) {
    const file = path.join(userData, 'workspace', ...at.split('/'));
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, words);
  }
  await start();
  for (const theme of ['light', 'dark'] as const) {
    await shell().emulateMedia({ colorScheme: theme });
    for (const [name, id] of [['Plan', 'docs'], ['Notes', 'notes'], ['Mail', 'mail'], ['Browser', 'browser'], ['Bed sizes', 'sheets'], ['Calendar', 'calendar'], ['Code', 'code'], ['Database', 'database']]) {
      if (id === 'docs' || id === 'sheets') await openNamed(shell(), name!); else await open(name!);
      await expect(shell().locator('.app')).toHaveAttribute('data-app', id!);
      // The Browser closes Mobius on arriving, so the page has the room; open it there to look at it.
      if (id === 'browser') await showMobius(shell());
      await expect(shell().locator('.dock.right:not([data-floating]) > .chat')).toBeVisible();
      // Every element whose left or right edge is where the panel starts: none draws a second line beside its own edge.
      const lines = await shell().evaluate(() => {
        const card = document.querySelector('.dock.right:not([data-floating]) > .chat');
        if (!card) return ['no pinned card'];
        const edge = card.getBoundingClientRect().left;
        const visible = (width: string, color: string) => parseFloat(width) > 0 && !/rgba\(\d+, \d+, \d+, 0\)|transparent/.test(color);
        const found: string[] = [];
        // Panels on the frame (docs/design/guide.md): the panel's own edge is its one line, a gap from the page.
        const dock = card.closest('.dock.right')!;
        // A hairline is 1px, but Chromium draws a border in whole device pixels and reports what it drew: 0.8px at 125%
        // display scaling, 0.67px at 150%. Any width is an edge; none is the fault.
        // In the new look the edge is drawn with the card's shadow.
        const drawn = card.closest('.app[data-one]') ? getComputedStyle(card).boxShadow !== 'none' : parseFloat(getComputedStyle(card).borderLeftWidth) > 0;
        if (!drawn) found.push('no edge on the Mobius panel');
        if (getComputedStyle(dock).borderLeftWidth !== '0px') found.push('a line on the dock as well as the panel');
        // There the panel stands against the page with only that hairline between them.
        if (!card.closest('.app[data-one]') && edge - document.querySelector('.stage')!.getBoundingClientRect().right < 6) found.push('no gap between the page and the panel');
        for (const el of Array.from(document.querySelectorAll('*'))) {
          // A table's own grid running up to the edge is content, not a line between zones.
          if (el === card || el === dock || el.closest('td, th')) continue;
          const r = el.getBoundingClientRect();
          if (r.height < 20) continue;
          const st = getComputedStyle(el);
          const label = el.tagName.toLowerCase() + '.' + String(el.className);
          if (Math.abs(r.left - edge) <= 2 && visible(st.borderLeftWidth, st.borderLeftColor)) found.push('left border on ' + label);
          if (Math.abs(r.right - edge) <= 2 && visible(st.borderRightWidth, st.borderRightColor)) found.push('right border on ' + label);
          if (Math.abs(r.left - edge) <= 2 && r.width <= 3 && !/rgba\(\d+, \d+, \d+, 0\)|transparent/.test(st.backgroundColor)) found.push('hairline ' + label);
        }
        return found;
      });
      expect(lines, `${name}, ${theme}`).toEqual([]);
    }
  }
});


test('From Mobius in Tasks is a filter in its list, not a second list of the same rows', async () => {
  seed();
  fs.writeFileSync(path.join(userData, 'workspace', 'tasks', 'Home.md'), '# Home\n\n- [ ] Fix the gate\n');
  await start([callsTool('tasks-add', { list: 'Inbox', text: 'Water the plants' }), says(['Added.'])]);
  await composer().fill('Remind me to water the plants');
  await composer().press('Enter');
  await shell().getByRole('button', { name: 'Allow once' }).click();
  await expect(shell().getByRole('log', { name: 'Conversation' }).locator('.msg.assistant')).toHaveText('Added.');
  await open('Tasks');
  const filter = shell().getByRole('button', { name: /From Mobius/ });
  await expect(filter).toContainText('1');
  const lists = shell().locator(':is(.dock.left, .ui-dock[data-dock="left"])');
  await expect(lists.getByRole('button', { name: /^Home/ }).first()).toBeVisible();
  await filter.click();
  await expect(filter).toHaveAttribute('aria-pressed', 'true');
  await expect(lists.getByRole('button', { name: /^Home/ })).toHaveCount(0);
  await expect(lists.getByRole('button', { name: /^Inbox/ }).first()).toBeVisible();
  await filter.click();
  await expect(lists.getByRole('button', { name: /^Home/ }).first()).toBeVisible();
});
