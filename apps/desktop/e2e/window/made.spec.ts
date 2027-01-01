import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch, toDesk, resizeWindow, startFixture, type Fixture, type Launched, removeTestData } from '../harness';
import { callsTool, says, startModel, type ModelFixture } from '../model-fixture';

/** Cards Mobius makes of the person's own things (docs/design/made-for-you.md): in the Desk's spot and under an answer. */
let fixture: Fixture;
let mobius: Launched | undefined;
let model: ModelFixture;
let userData: string;
const at = (p: string) => path.join(userData, 'workspace', p);
const put = (p: string, text: string) => { fs.mkdirSync(path.dirname(at(p)), { recursive: true }); fs.writeFileSync(at(p), text); };
test.beforeEach(async () => {
  fixture = await startFixture();
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-made-'));
  put('tasks/Launch.md', '# Launch\n\n- [x] Stand and signs\n- [ ] Film cut\n- [ ] Dock 2 deposit\n');
  put('docs/Work/Build brief.md', '# Build brief\n\nThe packs come at 8:40.\n');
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
const shot = async (name: string) => {
  if (!process.env.MOBIUS_SCREENS) return;
  for (const colorScheme of ['light', 'dark'] as const) {
    await shell().emulateMedia({ colorScheme });
    await shell().waitForTimeout(600);
    await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, `made-${name}-${colorScheme}.png`) });
  }
  await shell().emulateMedia({ colorScheme: null });
};
const ask = async (text: string) => { await desk().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill(text); await shell().keyboard.press('Enter'); };
const day = (days: number) => { const d = new Date(Date.now() + days * 86_400_000); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

async function start(replies: Parameters<typeof startModel>[0]): Promise<void> {
  model = await startModel(replies);
  mobius = await launch(fixture.origin + '/', { userData, desk: true, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
  await resizeWindow(mobius.app, 1440, 900);
  await toDesk(shell());
}

test('a card asked for on the Desk is used there, kept as a widget, and is there after a restart', async () => {
  await start([
    // The list does not exist: nothing is shown, and Mobius is told what to put right.
    callsTool('show-card', { title: 'Kestrel launch', on: 'desk', shows: { from: 'tasks/list', of: 'Lunch' } }),
    callsTool('show-card', { title: 'Kestrel launch', on: 'desk', until: day(9), shows: { from: 'tasks/list', of: 'launch' }, rows: [{ text: 'Build brief', note: 'Packs at 8:40', open: 'docs/Work/Build brief.md', done: false }], buttons: [] }),
    says(['It is on your Desk.']),
  ]);
  await ask('Keep an eye on the launch for me on my Desk');
  await expect(desk().getByText('It is on your Desk.')).toBeVisible({ timeout: 20_000 });
  expect(JSON.stringify(model.requests[1])).toContain('there is no list of that name');
  await shell().keyboard.press('Escape');
  const spot = desk().getByRole('region', { name: 'Made for you' });
  await expect(spot.getByRole('heading', { name: 'Kestrel launch' })).toBeVisible();
  await expect(spot.getByText('days left')).toHaveText('9 days left');
  await expect(spot.getByText('1 of 3 done')).toBeVisible();
  await shot('desk');
  // A task ticked here is ticked in its list, and the tick comes back off.
  const film = spot.getByRole('checkbox', { name: 'Film cut' });
  await film.click();
  await expect(film).toBeChecked();
  await expect(spot.getByText('2 of 3 done')).toBeVisible();
  await expect.poll(() => fs.readFileSync(at('tasks/Launch.md'), 'utf8')).toContain('- [x] Film cut');
  await film.click();
  await expect.poll(() => fs.readFileSync(at('tasks/Launch.md'), 'utf8')).toContain('- [ ] Film cut');
  // A row that is no task keeps its own tick.
  await spot.getByRole('checkbox', { name: 'Build brief' }).click();
  await expect(spot.getByRole('checkbox', { name: 'Build brief' })).toBeChecked();
  // Its words open the real thing.
  await spot.getByRole('button', { name: 'Build brief' }).click();
  await expect(shell().getByRole('textbox', { name: 'Document text' })).toContainText('The packs come at 8:40');
  await shell().keyboard.press('Control+t');
  // Kept, it leaves the spot and is a widget; Undo puts it back as it was, ticks and all.
  await spot.getByRole('button', { name: 'Keep Kestrel launch' }).click();
  await expect(spot).toHaveCount(0);
  await shell().getByRole('button', { name: 'Undo' }).click();
  await expect(spot.getByRole('checkbox', { name: 'Build brief' })).toBeChecked();
  await expect(desk().getByRole('region', { name: 'Widgets' }).getByRole('checkbox', { name: 'Dock 2 deposit' })).toHaveCount(0);
  await spot.getByRole('button', { name: 'Keep Kestrel launch' }).click();
  await expect(spot).toHaveCount(0);
  const widgets = desk().getByRole('region', { name: 'Widgets' });
  await expect(widgets.getByRole('checkbox', { name: 'Dock 2 deposit' })).toBeVisible();
  await expect(widgets.getByRole('checkbox', { name: 'Build brief' })).toBeChecked();
  await shot('widget');
  await shell().reload();
  await expect(widgets.getByRole('checkbox', { name: 'Dock 2 deposit' })).toBeVisible({ timeout: 15_000 });
  await widgets.getByRole('checkbox', { name: 'Dock 2 deposit' }).click();
  await expect.poll(() => fs.readFileSync(at('tasks/Launch.md'), 'utf8')).toContain('- [x] Dock 2 deposit');
  await widgets.getByRole('checkbox', { name: 'Build brief' }).click();
  await expect.poll(() => fs.readFileSync(at('views/Desk/Widgets.json'), 'utf8')).toContain('"done":false');
});

test('an answer carries rows that open the real thing and buttons that say the next step', async () => {
  await start([
    callsTool('show-card', { title: 'Before Thursday’s crash test', rows: [{ text: 'Build brief', note: 'Packs at 8:40', open: 'docs/Work/Build brief.md' }, { text: 'Dock 2 deposit', note: 'Not paid yet', open: 'tasks/Launch/dock 2' }, { text: 'Pack the van', done: false }], buttons: [{ label: 'Call Sam' }, { label: 'Open the brief', open: 'docs/Work/Build brief.md' }] }),
    says(['Two things are left before Thursday.']),
    says(['Sam is on 555 0100.']),
    callsTool('show-card', { title: 'Kestrel launch', on: 'desk', rows: [{ text: 'Dock 2 deposit', open: 'tasks/launch/dock 2' }], buttons: ['Call Priya'] }),
    says(['It is on your Desk.']),
    says(['Calling comes next.']),
  ]);
  await ask('What is left before Thursday?');
  const answer = desk().getByRole('region', { name: 'Before Thursday’s crash test' });
  await expect(answer.getByRole('button', { name: /^Build brief/ })).toBeVisible({ timeout: 20_000 });
  await shot('answer');
  // A row that is a task is ticked right there.
  await answer.getByRole('checkbox', { name: 'Dock 2 deposit' }).click();
  await expect.poll(() => fs.readFileSync(at('tasks/Launch.md'), 'utf8')).toContain('- [x] Dock 2 deposit');
  // A button says exactly its own words, as the person.
  await answer.getByRole('button', { name: 'Call Sam' }).click();
  await expect(desk().getByText('Sam is on 555 0100.')).toBeVisible({ timeout: 20_000 });
  expect((model.requests.at(-1)!.messages as { role: string; content: unknown }[]).findLast((m) => m.role === 'user')?.content).toContain('Call Sam');
  // Its answer is still there with its card, and the button that opens something does that.
  await answer.getByRole('button', { name: 'Open the brief' }).click();
  await expect(shell().getByRole('textbox', { name: 'Document text' })).toContainText('The packs come at 8:40');
  // A button on the Desk's card asks in a new thread, with the card along.
  await shell().keyboard.press('Control+t');
  await ask('Put Priya on my Desk');
  await expect(desk().getByText('It is on your Desk.')).toBeVisible({ timeout: 20_000 });
  await shell().keyboard.press('Escape');
  await desk().getByRole('region', { name: 'Made for you' }).getByRole('button', { name: 'Call Priya' }).click();
  await expect(desk().getByText('Calling comes next.')).toBeVisible({ timeout: 20_000 });
  expect(JSON.stringify(model.requests.at(-1))).toContain('Kestrel launch');
  await shell().keyboard.press('Escape');
  await desk().getByRole('button', { name: 'Not now: Kestrel launch' }).click();
  await expect(desk().getByRole('region', { name: 'Made for you' })).toHaveCount(0);
});

test('an answer to pick from says what was chosen, and its totals follow how many', async () => {
  put('docs/Work/Halden.md', '# Halden\n\nLong van, $84 a day.\n');
  put('docs/Work/Northfield.md', '# Northfield\n\n$70 a day, and $60 once for the drop.\n');
  put('docs/Work/CityVan.md', '# CityVan\n\n$95 a day, brought to you.\n');
  await start([
    callsTool('show-card', { title: 'Vans for the build', count: { unit: 'days', start: 2, to: 5 }, choices: [{ name: 'Halden', price: 84, note: 'Dock 2 at 7:00', open: 'docs/Work/Halden.md' }, { name: 'Northfield Hire', price: 70, once: 60, note: '2 miles away', open: 'docs/Work/Northfield.md' }, { name: 'CityVan', price: 95, note: 'Brings it to you', open: 'docs/Work/CityVan.md' }] }),
    says(['These three are free that week.']),
    says(['I will ask Northfield.']),
  ]);
  await ask('Which van should I hire for the build?');
  const answer = desk().getByRole('region', { name: 'Vans for the build' });
  const van = (name: string) => answer.getByRole('radio', { name: new RegExp(`^${name}`) });
  await expect(van('Halden')).toBeChecked({ timeout: 20_000 });
  await expect(van('Halden')).toContainText('$168');
  await expect(van('Halden')).toContainText('Cheapest');
  await shot('choices');
  // For five days another is the cheapest, and it is the one the button says.
  await answer.getByRole('slider').focus();
  await shell().keyboard.press('End');
  await expect(van('Northfield Hire')).toContainText('$410');
  await expect(van('Northfield Hire')).toBeChecked();
  // One picked by hand stays picked.
  await van('CityVan').click();
  await shell().keyboard.press('ArrowLeft');
  await expect(van('Northfield Hire')).toBeFocused();
  await shot('choices-five');
  await answer.getByRole('button', { name: 'Choose Northfield Hire for 5 days' }).click();
  await expect(desk().getByText('I will ask Northfield.')).toBeVisible({ timeout: 20_000 });
  expect((model.requests.at(-1)!.messages as { role: string; content: unknown }[]).findLast((m) => m.role === 'user')?.content).toContain('Choose Northfield Hire for 5 days');
  await answer.getByRole('button', { name: 'See Halden in Docs' }).click();
  await expect(shell().getByRole('textbox', { name: 'Document text' })).toContainText('$84 a day');
});

test('a what-if is dragged in the answer, and the workbook changes only when it is put in', async () => {
  const file = 'sheets/P2 budget/Costs.csv', was = 'Item,Count,Unit price,Cost\nBattery packs,8,6000,=B2*C2\nSled hire,,,6500\nMotor test rig,,,1800\nJigs,2,480,=B5*C5\nTotal,,,=SUM(D2:D5)\n,,,\nBudget,,,62000\n';
  put(file, was);
  await start([
    callsTool('show-card', { title: 'If the packs cost more', what_if: { sheet: 'sheets/P2 budget/Costs', values: 'Cost', change: 'Unit price', limit: 'Budget' } }),
    says(['You have $4,740 to spare. Drag the packs to try a price.']),
  ]);
  await ask('What if the packs cost more?');
  const answer = desk().getByRole('region', { name: 'If the packs cost more' });
  await expect(answer.getByText('57,260', { exact: true })).toBeVisible({ timeout: 20_000 });
  await expect(answer.getByText('4,740 left · Budget 62,000')).toBeVisible();
  await shot('what-if');
  const packs = answer.getByRole('slider', { name: 'Battery packs: Unit price' });
  const box = (await packs.boundingBox())!;
  const from = box.x + 8 + (box.width - 16) / 1.25;
  await shell().mouse.move(from, box.y + box.height / 2);
  await shell().mouse.down();
  await shell().mouse.move(from + (box.width - 16) * 0.1, box.y + box.height / 2, { steps: 8 });
  await expect(answer.getByText(/over · Budget 62,000/)).toBeVisible();
  await shell().mouse.up();
  // Let go of, the bar is still where the pointer is.
  await expect(answer.getByRole('button', { name: 'Put it in P2 budget' })).toBeVisible();
  expect(Math.abs((await packs.boundingBox())!.y - box.y)).toBeLessThan(1);
  await shot('what-if-over');
  await packs.focus();
  await shell().keyboard.press('Home');
  for (let i = 0; i < 3; i++) await shell().keyboard.press('ArrowRight');
  await expect(packs).toHaveAttribute('aria-valuetext', '600');
  await packs.fill('6400');
  await expect(answer.getByText('60,460', { exact: true })).toBeVisible();
  expect(fs.readFileSync(at(file), 'utf8')).toBe(was);
  await answer.getByRole('button', { name: 'Put it in P2 budget' }).click();
  await expect.poll(() => fs.readFileSync(at(file), 'utf8')).toContain('Battery packs,8,6400,=B2*C2');
  await answer.getByRole('button', { name: 'Undo' }).click();
  await expect.poll(() => fs.readFileSync(at(file), 'utf8')).toContain('Battery packs,8,6000,=B2*C2');
  await expect(answer.getByText('57,260', { exact: true })).toBeVisible();
});

test('the widgets on the Desk are moved, made wider and taken off there, and what to go on with is a line under them', async () => {
  put('views/Desk/Mine.json', JSON.stringify({ version: 1, tiles: [{ id: 't1', kind: 'tasks', show: 'all', size: 'small' }, { id: 't2', kind: 'notes', size: 'small' }, { id: 't3', kind: 'calendar', show: 'week', size: 'small' }, { id: 't4', kind: 'next', size: 'small' }, { id: 't5', kind: 'mail', size: 'small' }] }));
  await start([says(['Hello.'])]);
  await desk().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Build brief');
  await shell().getByRole('option', { name: /^Build brief/ }).first().click();
  await expect(shell().getByRole('textbox', { name: 'Document text' })).toBeVisible();
  await shell().keyboard.press('Control+t');
  const carry = desk().getByRole('region', { name: 'Carry on' });
  const tall = (await carry.getByRole('button', { name: /^Build brief/ }).boundingBox())!.height;
  await shell().evaluate(() => { localStorage.setItem('mobius.home.view', 'Desk/Mine.json'); });
  await shell().reload();
  const widgets = desk().getByRole('region', { name: 'Widgets' });
  const names = () => widgets.getByRole('heading', { level: 3 }).evaluateAll((all) => all.map((h) => h.firstElementChild!.textContent));
  await expect.poll(names).toEqual(['Tasks · Anytime', 'Notes', 'Calendar · Next 7 days', 'Next']);
  await expect(widgets.getByRole('button', { name: /^Film cut/ })).toBeVisible();
  expect((await carry.getByRole('button', { name: /^Build brief/ }).boundingBox())!.height).toBeLessThan(tall / 2);
  await shot('row');
  const more = async (name: string, entry: string) => { await widgets.getByRole('button', { name: `More for ${name}` }).click(); await shell().getByRole('menuitem', { name: entry }).click(); };
  const file = () => (JSON.parse(fs.readFileSync(at('views/Desk/Mine.json'), 'utf8')) as { tiles: { id: string; size: string }[] }).tiles.map((t) => `${t.id}${t.size === 'wide' ? ' wide' : ''}`).join(', ');
  await more('Notes', 'Move left');
  await expect.poll(file).toBe('t2, t1, t3, t4, t5');
  await more('Notes', 'Make it wider');
  await expect.poll(file).toBe('t2 wide, t1, t3, t4, t5');
  await expect.poll(names).toEqual(['Notes', 'Tasks · Anytime', 'Calendar · Next 7 days']);
  await more('Tasks · Anytime', 'Take it off');
  await expect.poll(file).toBe('t2 wide, t3, t4, t5');
  await shell().getByRole('button', { name: 'Undo' }).click();
  await expect.poll(file).toBe('t2 wide, t1, t3, t4, t5');
  await widgets.getByRole('button', { name: 'Show all 5' }).click();
  await expect(widgets.getByRole('heading', { level: 3 })).toHaveCount(5);
  // All of them off is one press, and so is having them back.
  await widgets.getByRole('button', { name: 'More for the widgets' }).click();
  await shell().getByRole('menuitem', { name: 'Take all of them off' }).click();
  await expect(widgets).toHaveCount(0);
  await shell().getByRole('button', { name: 'Undo' }).click();
  await expect(widgets).toBeVisible();
});

test('a widget follows a file that is renamed, says when it is gone, and shows a line another program adds', async () => {
  put('views/Desk/Widgets.json', JSON.stringify({ version: 1, tiles: [{ id: 't1', kind: 'card', size: 'wide', card: { title: 'Kestrel launch', shows: { from: 'tasks/list', of: 'Launch' }, rows: [{ text: 'Build brief', note: 'Packs at 8:40', open: 'docs/Work/Build brief.md' }] } }] }));
  await start([
    callsTool('show-card', { title: 'Brief', rows: [{ text: 'The brief', note: 'As sent', open: 'docs/Work/Build brief.md' }] }),
    says(['Here it is.']),
  ]);
  await shell().evaluate(() => { localStorage.setItem('mobius.home.view', 'Desk/Widgets.json'); });
  await shell().reload();
  const widgets = desk().getByRole('region', { name: 'Widgets' });
  const row = widgets.getByRole('button', { name: /^Build brief/ });
  await expect(row).toContainText('Packs at 8:40');
  // Another program saves the list while Mobius stays in front.
  put('tasks/Launch.md', '# Launch\n\n- [x] Stand and signs\n- [ ] Film cut\n- [ ] Dock 2 deposit\n- [ ] Call the printer\n');
  await expect(widgets.getByRole('checkbox', { name: 'Call the printer' })).toBeVisible();
  // Renamed, both the widget and the answer lead to it.
  await ask('Where is the brief?');
  const answer = desk().getByRole('region', { name: 'Brief', exact: true });
  await expect(answer.getByRole('button', { name: /^The brief/ })).toBeVisible({ timeout: 20_000 });
  await shell().evaluate(() => (window as unknown as { mobius: { files: { rename(p: string, n: string): Promise<unknown> } } }).mobius.files.rename('docs/Work/Build brief.md', 'Moved brief.md'));
  await expect.poll(() => fs.readFileSync(at('views/Desk/Widgets.json'), 'utf8')).toContain('docs/Work/Moved brief.md');
  await answer.getByRole('button', { name: /^The brief/ }).click();
  await expect(shell().getByRole('textbox', { name: 'Document text' })).toContainText('The packs come at 8:40');
  await shell().reload();
  await expect(shell().getByRole('textbox', { name: 'Document text' })).toBeVisible({ timeout: 15_000 });
  await shell().keyboard.press('Control+t');
  await expect(row).toBeVisible();
  await row.click();
  await expect(shell().getByRole('textbox', { name: 'Document text' })).toContainText('The packs come at 8:40');
  await shell().keyboard.press('Control+t');
  // Gone behind its back, a press says so and stays on the Desk.
  await expect(row).toBeVisible();
  fs.rmSync(at('docs/Work/Moved brief.md'));
  // It may have been looked at again already, and be no button any more.
  await row.click({ timeout: 2000 }).catch(() => undefined);
  await expect(widgets.getByText('No longer there')).toBeVisible();
  await expect(row).toHaveCount(0);
  await expect(desk()).toBeVisible();
  await shot('gone');
});

test('apps bring their own widgets: one added on the Desk, a checklist kept from Docs and ticked there, and cells kept from Sheets that stay the same cells', async () => {
  put('docs/Work/Moving house.md', '# Moving house\n\nIn two weeks.\n\n- [ ] Book the **van**\n- [x] Tell Priya\n- [ ] Pack the kitchen\n');
  put('sheets/Costs/Sheet 1.csv', 'Item,Cost\nVan,1200\nFuel,80\nTotal,=SUM(B2:B3)\n');
  await start([says(['Hello.'])]);
  const find = async (words: string, row: RegExp) => { await desk().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill(words); await shell().getByRole('option', { name: row }).first().click(); };
  await find('Moving house', /^Moving house/);
  await expect(shell().getByRole('textbox', { name: 'Document text' })).toContainText('In two weeks.');
  await shell().keyboard.press('Alt+Home');
  shell().setDefaultTimeout(8000);
  // From the space's name while there is no widget yet; from the plus beside Widgets after that.
  await desk().getByRole('button', { name: /^Space:/ }).click();
  await shell().getByRole('menuitem', { name: 'Add a widget…' }).click();
  await shot('add');
  await shell().getByRole('menuitem', { name: 'Tasks for today' }).click();
  const widgets = desk().getByRole('region', { name: 'Widgets' });
  const names = () => widgets.getByRole('heading', { level: 3 }).evaluateAll((all) => all.map((h) => h.firstElementChild!.textContent));
  await expect.poll(names).toEqual(['Tasks']);
  await widgets.getByRole('button', { name: 'Add a widget' }).click();
  await shell().getByRole('menuitem', { name: 'Mail to answer' }).click();
  await expect.poll(names).toEqual(['Tasks', 'Mail · To answer']);
  await shell().getByRole('button', { name: 'Undo' }).click();
  await expect.poll(names).toEqual(['Tasks']);

  await find('Moving house', /^Moving house/);
  const page = shell().getByRole('textbox', { name: 'Document text' });
  await expect(page).toContainText('In two weeks.');
  await shell().getByRole('button', { name: 'File: Moving house' }).click();
  await shell().getByRole('menuitem', { name: 'Keep its checklist on the Desk' }).click();
  await expect(shell().getByText('“Moving house” is on the Desk', { exact: true })).toBeVisible();
  await shell().getByRole('button', { name: 'Open', exact: true }).click();
  await expect.poll(names).toEqual(['Tasks', 'Moving house']);
  await expect(widgets.getByText('1 of 3 done')).toBeVisible();
  await widgets.getByRole('checkbox', { name: 'Book the van' }).click();
  await expect.poll(() => fs.readFileSync(at('docs/Work/Moving house.md'), 'utf8')).toContain('- [x] Book the **van**\n- [x] Tell Priya\n- [ ] Pack');
  await expect(widgets.getByText('2 of 3 done')).toBeVisible();
  // The document was open: it shows the tick too, and what is typed after it is kept with it.
  await widgets.getByRole('heading', { name: 'Moving house' }).getByRole('button', { name: 'Moving house', exact: true }).click();
  await expect(page.getByRole('checkbox').first()).toBeChecked();
  await page.getByText('In two weeks.').click();
  await shell().keyboard.press('End');
  await shell().keyboard.type(' Or three.');
  await expect.poll(() => fs.readFileSync(at('docs/Work/Moving house.md'), 'utf8')).toMatch(/Or three\.[\s\S]*- \[x\] Book the/);

  await shell().keyboard.press('Alt+Home');
  await find('Costs', /^Costs/);
  const grid = shell().getByRole('grid');
  await grid.getByRole('gridcell', { name: 'A1', exact: true }).first().click();
  for (const key of ['ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowRight']) await shell().keyboard.press(`Shift+${key}`);
  const keep = async (cell: string) => { await grid.getByRole('gridcell', { name: cell, exact: true }).first().click({ button: 'right' }); await shell().getByRole('menuitem', { name: 'Keep on the Desk' }).click(); };
  await keep('A2');
  await expect(shell().getByText('“Costs” is on the Desk', { exact: true })).toBeVisible();
  await keep('A2');
  await expect(shell().getByText('“Costs” is on the Desk already')).toBeVisible();
  // A row put in above: the widget still shows the same cells.
  const kept = () => (JSON.parse(fs.readFileSync(at('views/Desk/Widgets.json'), 'utf8')) as { tiles: { card?: { shows: { of: string } } }[] }).tiles.at(-1)!.card!.shows.of;
  expect(kept()).toBe('sheets/Costs/Sheet 1!A1:B4');
  await shell().evaluate(() => (window as unknown as { mobius: { sheets: { shift: (...a: unknown[]) => Promise<unknown> } } }).mobius.sheets.shift('Costs', 'Sheet 1', 'row', 0, true));
  await expect.poll(kept).toBe('sheets/Costs/Sheet 1!A2:B5');
  await shell().keyboard.press('Alt+Home');
  await expect(widgets.getByRole('table')).toContainText('Total1,280');
  await shot('kept');
  // Its name follows the workbook's, and opens the sheet at the cells that are kept, wherever it was left.
  await find('Costs', /^Costs/);
  await grid.getByRole('gridcell', { name: 'D9', exact: true }).first().click();
  await shell().evaluate(() => (window as unknown as { mobius: { sheets: { renameWorkbook: (...a: unknown[]) => Promise<unknown> } } }).mobius.sheets.renameWorkbook('Costs', 'Spending'));
  await expect.poll(kept).toBe('sheets/Spending/Sheet 1!A2:B5');
  await shell().keyboard.press('Alt+Home');
  await widgets.getByRole('button', { name: 'Spending', exact: true }).click();
  await expect(shell().getByRole('button', { name: 'Selected cell' })).toHaveText('A2:B5');
});

test('Style stays open at the side in Docs and in Sheets: choice after choice, the words and cells staying chosen, and put away from its own tool', async () => {
  put('sheets/Costs/Sheet 1.csv', 'Item,Cost\nVan,1200\nFuel,80\n');
  await start([says(['Hello.'])]);
  shell().setDefaultTimeout(8000);
  const find = async (words: string) => { await desk().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill(words); await shell().getByRole('option', { name: new RegExp(`^${words}`) }).first().click(); };
  const style = shell().getByRole('button', { name: 'Style', exact: true }), side = shell().getByRole('complementary', { name: 'Inspector' });
  await find('Build brief');
  const page = shell().getByRole('textbox', { name: 'Document text' });
  await page.getByText('The packs come').click({ clickCount: 3 });
  await style.click();
  await shell().getByRole('button', { name: 'Font, size and color' }).click();
  await shot('style-more');
  await shell().getByRole('button', { name: 'Style', exact: true }).last().click();
  await shell().getByRole('button', { name: 'Keep open at the side' }).click();
  await expect(style).toHaveAttribute('aria-pressed', 'true');
  await side.getByRole('button', { name: 'Bold', exact: true }).click();
  await side.getByRole('button', { name: 'Italic', exact: true }).click();
  await side.getByRole('combobox', { name: 'Size' }).click();
  await shell().getByRole('option', { name: '18', exact: true }).click();
  await expect(side.getByRole('button', { name: 'Bold', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(side.getByRole('combobox', { name: 'Size' })).toContainText('18');
  await expect.poll(() => fs.readFileSync(at('docs/Work/Build brief.md'), 'utf8')).toMatch(/\*{3}|\*\*.*\*/);
  // Other words are chosen while it is there, and it says how they look.
  await page.getByRole('heading', { name: 'Build brief' }).click({ clickCount: 3 });
  await expect(side.getByRole('button', { name: 'Italic', exact: true })).toHaveAttribute('aria-pressed', 'false');
  await side.getByRole('button', { name: 'Italic', exact: true }).click();
  await expect.poll(() => fs.readFileSync(at('docs/Work/Build brief.md'), 'utf8')).toContain('# *Build brief*');
  await side.getByRole('button', { name: 'Red', exact: true }).click();
  // Its name is its words, without the marks for how they look.
  await expect(shell().getByRole('button', { name: 'File: Build brief' })).toBeVisible();
  await expect(side.getByRole('radiogroup', { name: 'Paper' }).or(side.getByRole('group', { name: 'Paper' })).first()).toBeVisible();
  await shot('style-docs');
  await style.click();
  await expect(side).toBeHidden();

  await shell().keyboard.press('Alt+Home');
  await find('Costs');
  const cell = (name: string) => shell().getByRole('grid').getByRole('gridcell', { name, exact: true });
  await cell('B2').click();
  await style.click();
  await shell().getByRole('button', { name: 'Keep open at the side' }).click();
  await side.getByRole('button', { name: 'Bold', exact: true }).click();
  await side.getByRole('button', { name: 'Center' }).click();
  await side.getByRole('radio', { name: 'Money', exact: true }).click();
  await expect(cell('B2')).toContainText('$1,200.00');
  await shell().keyboard.press('ArrowDown');
  await expect(side.getByRole('button', { name: 'Bold', exact: true })).toHaveAttribute('aria-pressed', 'false');
  await shot('style-sheets');
  await style.click();
  await expect(side).toBeHidden();
});

test('a question about a card on the Desk grows it into the answer, which can change it, and it folds back', async () => {
  const trip = (rows: [string, string][]) => ({ title: 'Lisbon in March', rows: rows.map(([text, note]) => ({ text, note, done: false })) });
  await start([
    callsTool('show-card', { ...trip([['Thursday, March 11', 'Fly out at 9:35'], ['Friday at 10', 'The studio, in Alcântara'], ['Sunday the 14th', 'Fly home at 6:20 PM'], ['€660 of €900', 'Flights, hotel, getting around']]), on: 'desk' }),
    says(['It is on your Desk.']),
    callsTool('show-card', trip([['Thursday, March 11', 'Fly out at 9:35'], ['Friday at 10', 'The studio, in Alcântara'], ['Monday the 15th', 'Fly home at 6:20 PM'], ['€802 of €900', 'One more night is €142']])),
    says(['It fits: €98 is left.']),
    says(['The studio is a 14 minute walk.']),
    callsTool('show-card', trip([['Thursday, March 11', 'Fly out at 9:35'], ['Tuesday the 16th', 'Fly home at noon']])),
    says(['Two more nights.']),
  ]);
  await ask('Put my trip on my Desk');
  await expect(desk().getByText('It is on your Desk.')).toBeVisible({ timeout: 20_000 });
  await shell().keyboard.press('Escape');
  await desk().getByRole('button', { name: 'Keep Lisbon in March' }).click();
  const widget = desk().getByRole('region', { name: 'Widgets' }).locator('.dk-widget'), answer = desk().getByRole('region', { name: 'Your answer' }), grown = answer.getByRole('group', { name: 'Lisbon in March' });
  await expect(widget.getByText('Sunday the 14th')).toBeVisible();
  await shot('grow-before');
  // It is named, so it is what is asked about: it grows into the answer, and is not in its place meanwhile.
  await ask('Could I stay in Lisbon until Monday?');
  await expect(grown).toBeVisible();
  await expect(widget).toBeHidden();
  await expect(grown.getByText('Monday the 15th')).toBeVisible({ timeout: 20_000 });
  await expect(answer.getByText('It fits: €98 is left.')).toBeVisible();
  expect(JSON.stringify(model.requests[2])).toContain('Sunday the 14th');
  // The change is said once, in the card itself, and is only looked at until it is taken.
  await expect(answer.getByText('Monday the 15th')).toHaveCount(1);
  expect(fs.readFileSync(at('views/Desk/Widgets.json'), 'utf8')).not.toContain('Monday the 15th');
  await shot('grow-answer');
  await grown.getByRole('button', { name: 'Leave it as it was' }).click();
  await expect(grown.getByText('Sunday the 14th')).toBeVisible();
  await shell().keyboard.press('Escape');
  await expect(answer).toHaveCount(0);
  await expect(widget).toBeVisible();
  // Its own button opens it up with room to ask; taken this time, and taken back with Undo.
  await widget.hover();
  await widget.getByRole('button', { name: 'Ask about Lisbon in March' }).click();
  await expect(grown.getByText('Sunday the 14th')).toBeVisible();
  await shot('grow-ask');
  await shell().keyboard.type('How far is the studio?');
  await shell().keyboard.press('Enter');
  await expect(answer.getByText('The studio is a 14 minute walk.')).toBeVisible({ timeout: 20_000 });
  expect(JSON.stringify(model.requests.at(-1))).toContain('Sunday the 14th');
  await shell().keyboard.type('And until Tuesday?');
  await shell().keyboard.press('Enter');
  await grown.getByRole('button', { name: 'Change the card' }).click();
  // It folds back as it is now, and Undo puts back what was there.
  await expect(answer).toHaveCount(0);
  await expect(widget.getByText('Tuesday the 16th')).toBeVisible();
  const undo = (await desk().locator('.ui-undo').boundingBox())!, field = (await desk().getByRole('combobox', { name: 'Find apps, pages and commands' }).boundingBox())!;
  expect(undo.y + undo.height).toBeLessThanOrEqual(field.y);
  await desk().getByRole('button', { name: 'Undo' }).click();
  await expect(widget.getByText('Sunday the 14th')).toBeVisible();
});
