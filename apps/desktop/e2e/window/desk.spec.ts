import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startMailServers } from '../mail-fixture';
import { launch, toDesk, resizeWindow, startFixture, type Fixture, type Launched, removeTestData } from '../harness';
import { callsTool, says, startModel, type ModelFixture } from '../model-fixture';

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
/** Opens an app from All apps, the one button beside the field. */
const launchApp = async (name: string) => { await desk().getByRole('button', { name: 'All apps' }).click(); await desk().getByRole('dialog', { name: 'All apps' }).getByRole('button', { name, exact: true }).click(); };
/** What the Desk shows of an app that has nothing to open here: what there is, and what a new one starts from. */
const shelf = (name: string) => desk().getByRole('dialog', { name, exact: true });
const shot = async (name: string) => { if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(500); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, `desk-${name}.png`) }); } };

/** Mobius on the Desk itself, whatever it opened to. */
async function start(url = fixture.origin + '/'): Promise<void> {
  mobius = await launch(url, { userData, desk: true, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
  await resizeWindow(mobius.app, 1440, 900);
  await toDesk(shell());
}

test('the first morning is a greeting, the field and the apps; what is asked is answered there', async () => {
  // As for someone new, no page is open: on Windows the other tests begin with one, and that is something to show.
  await start('about:blank');
  await expect(desk().getByRole('heading', { level: 1 })).toHaveText(/^Good /);
  await shell().reload();
  await expect(desk()).toBeVisible({ timeout: 15_000 });
  await shell().keyboard.press('Control+k');
  await expect(field()).toBeFocused();
  await expect(desk().getByRole('button', { name: 'All apps' })).toBeVisible();
  await shot('first');
  await field().fill('What is due first?');
  await shell().keyboard.press('Enter');
  // Answered over the Desk, and Esc puts the answer away.
  await expect(desk().getByRole('region', { name: 'Your answer' }).getByText('The deposit, by Friday.')).toBeVisible({ timeout: 20_000 });
  await shell().keyboard.press('Escape');
  await expect(field()).toBeFocused();
});

test('All apps from a menu is the Desk’s own there, and over an app the launcher, open on its apps', async () => {
  put('notes/Work/Plan.md', '# Plan\n');
  await start();
  const allApps = async () => {
    await shell().keyboard.press('Control+k');
    const find = shell().getByRole('combobox', { name: 'Find apps, pages and commands' });
    await find.fill('All apps');
    await shell().getByRole('option', { name: /^All apps/ }).first().click();
  };
  await allApps();
  await expect(desk().getByRole('dialog', { name: 'All apps' })).toBeVisible();
  await desk().getByRole('dialog', { name: 'All apps' }).getByRole('button', { name: 'Notes', exact: true }).click();
  await expect(shell().locator('.app')).toHaveAttribute('data-app', 'notes');
  await allApps();
  await expect(shell().getByRole('dialog').getByRole('option', { name: /^Whiteboard/ })).toBeVisible();
});

test('with a second profile, whose Mobius this is stands on the Desk, and its menu goes to managing them', async () => {
  await start();
  await expect(desk().getByRole('button', { name: /^Profile: / })).toHaveCount(0);
  // Two, as the shell would list them: making one here would leave it on this computer.
  await shell().evaluate(() => {
    window.mobius.profiles!.list = () => Promise.resolve({ current: 'default', list: [{ id: 'default', name: 'Personal' }, { id: 'studio', name: 'Studio' }] });
    window.dispatchEvent(new Event('mobius:profiles-changed'));
  });
  await desk().getByRole('button', { name: /^Profile: / }).click();
  await shot('profiles');
  // In the corner, clear of the greeting.
  const at = (await desk().getByRole('button', { name: /^Profile: / }).boundingBox())!, hello = (await desk().getByRole('heading', { level: 1 }).boundingBox())!;
  expect(at.x).toBeGreaterThan(hello.x + hello.width + 100);
  await expect(shell().getByRole('menuitem', { name: 'Switch to Studio' }).or(shell().getByRole('menuitemcheckbox', { name: 'Switch to Studio' }))).toBeVisible();
  await shell().getByRole('menuitem', { name: 'Add or manage profiles…' }).click();
  await expect(shell().getByRole('heading', { name: 'Profiles' }).first()).toBeVisible();
});

test('All apps finds Settings by name too, and Ctrl+K goes on from it to the field that finds everything', async () => {
  await start();
  await desk().getByRole('button', { name: 'All apps' }).click();
  const all = desk().getByRole('dialog', { name: 'All apps' }), find = desk().getByRole('textbox', { name: 'Find an app' });
  await find.fill('sett');
  await expect(all.locator('.dk-all-grid').getByRole('button', { name: 'Settings' })).toBeVisible();
  await shell().keyboard.press('Control+k');
  await expect(all).toHaveCount(0);
  await expect(field()).toBeFocused();
  await expect(field()).toHaveValue('');
  await desk().getByRole('button', { name: 'All apps' }).click();
  await find.fill('sett');
  await shell().keyboard.press('Enter');
  await expect(shell().getByRole('region', { name: 'Settings' }).first()).toBeVisible();
});

test('what is asked before an AI is chosen stays in the field through setup, and is asked once there is one', async () => {
  mobius = await launch(fixture.origin + '/', { userData, desk: true });
  await toDesk(shell());
  const setup = shell().locator('.setup'), close = setup.getByRole('button', { name: 'Close setup' });
  await field().fill('What is due first?');
  await shell().keyboard.press('Enter');
  await close.click();
  await expect(setup).toHaveCount(0);
  await expect(field()).toHaveValue('What is due first?');
  // The words alone, with no list of what was not found over them.
  await expect(shell().getByText(/^No results for/)).toHaveCount(0);
  // The button beside it is the same, and going to an app and back leaves the words where they were.
  await desk().getByRole('button', { name: 'Ask Mobius' }).click();
  await close.click();
  await expect(field()).toHaveValue('What is due first?');
  await field().press('Escape');
  await expect(field()).toHaveValue('');
  await field().fill('What is due first?');
  await shell().keyboard.press('Enter');
  await close.click();
  await launchApp('Calendar');
  await toDesk(shell());
  await expect(field()).toHaveValue('What is due first?');
  // Also after Mobius is opened again.
  await shell().reload();
  await expect(field()).toHaveValue('What is due first?', { timeout: 15_000 });
  // An AI is chosen: one press asks it. What Mobius says of itself while it starts can still arrive after the choice, and
  // say there is none: then setup comes once more, the question stays, and the choice is made again.
  await expect(async () => {
    if (await setup.count()) await close.click();
    await shell().evaluate(async (baseUrl) => { await window.mobius.agent.configure({ baseUrl, model: 'fake-model' }); }, model.url);
    await expect(field()).toHaveValue('What is due first?', { timeout: 1_000 });
    await field().focus();
    await shell().keyboard.press('Enter');
    await expect(desk().getByRole('region', { name: 'Your answer' })).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 15_000 });
  await expect(desk().getByRole('region', { name: 'Your answer' }).getByText('The deposit, by Friday.')).toBeVisible();
  await shell().keyboard.press('Escape');
  await expect(field()).toHaveValue('');
});

test('Carry on says where you stopped in a document and a deck, and opens there, after a restart too', async () => {
  put('docs/Work/Offer.md', `# Offer\n\nA short start.\n\n${Array.from({ length: 40 }, (_, i) => `Line ${i + 1} of what we do.\n\n`).join('')}## Pricing\n\nWe charge a flat fee for the first ten people.\n`);
  put('slides/Work/Harbour.md', '# One\n\n---\n\n# Two\n\n---\n\n# Three\n');
  await start();
  const openOne = async (name: string) => { await shell().keyboard.press('Control+k'); await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill(name); await shell().getByRole('option', { name: new RegExp(`^${name}`) }).first().click(); };
  await openOne('Offer');
  const page = shell().locator('.doc-scroll'), words = page.locator('.ProseMirror p').filter({ hasText: 'We charge' });
  await words.click();
  await shell().keyboard.press('End');
  await shell().keyboard.type(' The next ten pay');
  await toDesk(shell());
  const card = (name: string) => desk().getByRole('region', { name: 'Carry on' }).locator('.dk-thing').filter({ hasText: name });
  await expect(card('Offer').locator('.dk-stop')).toHaveText('Pricing: … first ten people. The next ten pay');
  await openOne('Harbour');
  await shell().getByRole('option', { name: /Three/ }).or(shell().getByRole('button', { name: /^Slide 3/ })).first().click();
  await toDesk(shell());
  await expect(card('Harbour').locator('.dk-stop')).toHaveText('Slide 3 of 3');
  // The picture is of that place too.
  await expect(card('Harbour').locator('.dk-card')).toContainText('Three');
  await expect(card('Offer').locator('.dk-card')).toContainText('We charge a flat fee');
  await shot('carry-on-stops');
  await shell().reload();
  await toDesk(shell());
  await expect(card('Offer').locator('.dk-stop')).toHaveText(/^Pricing: .*The next ten pay$/);
  await card('Offer').locator('.dk-card').click();
  await expect(words).toBeInViewport();
  // The cursor is where it was: what is typed goes on from there.
  await expect(page.locator('.ProseMirror')).toBeFocused();
  await shell().keyboard.type(' less.');
  await expect(words).toHaveText('We charge a flat fee for the first ten people. The next ten pay less.');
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
  // The corner's menu goes with the page it is of.
  await shell().keyboard.press('Control+t');
  await expect(shell().getByRole('menu')).toHaveCount(0);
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
  // An app only looked in has no card; what is made in it has.
  await launchApp('Notes');
  await expect(desk()).toHaveCount(0);
  await shell().keyboard.press('Control+t');
  await expect(desk().getByText('Nothing is open in Kestrel.')).toBeVisible();
  await launchApp('Notes');
  await expect(desk()).toHaveCount(0);
  await shell().keyboard.press('Control+n');
  await expect(shell().getByRole('textbox', { name: 'Note text' })).toBeVisible();
  await shell().keyboard.press('Control+t');
  await expect(desk().getByRole('heading', { level: 1 })).toHaveText('Kestrel');
  await expect(desk().getByRole('list', { name: 'Open in Kestrel' }).getByRole('button', { name: /in Notes$/ }).first()).toBeVisible();
  // The Desk shows every space's things, so there the card says whose it is.
  await desk().getByRole('button', { name: 'Space: Kestrel' }).click();
  await shell().getByRole('menu', { name: 'Spaces' }).getByText('Desk', { exact: true }).click();
  await expect(desk().getByRole('button', { name: /in Notes, from Kestrel$/ }).first()).toBeVisible();
  await shot('card-says-its-space');
});

test('stepping back to the Desk and forward again, by key, by Esc and by the button, and Open as a compact list', async () => {
  put('docs/Documents/Build brief.md', '# Build brief\n\nDeposit due by the 14th.\n');
  await start();
  await launchApp('Docs');
  const brief = shell().getByRole('textbox', { name: 'Document text' });
  // Docs opens on the one document there is; the cursor goes in it.
  await expect(brief).toContainText('Deposit due');
  await brief.click();
  await expect(desk()).toHaveCount(0);
  await shot('back-button');
  // The key goes to the Desk, and back to the same document.
  await shell().keyboard.press('Alt+Home');
  await expect(desk()).toBeVisible();
  await shell().keyboard.press('Alt+Home');
  await expect(desk()).toHaveCount(0);
  await expect(brief).toBeVisible();
  // So does the button, and Esc with nothing typed.
  const back = shell().getByRole('button', { name: /^Back to Desk/ });
  await back.click();
  await expect(field()).toBeFocused();
  await field().fill('zz');
  await shell().keyboard.press('Escape');
  await expect(desk()).toBeVisible();
  await field().fill('');
  await shell().keyboard.press('Escape');
  await expect(desk()).toHaveCount(0);
  await expect(brief).toBeVisible();
  // What is open is one press away, without the Desk between.
  await shell().getByRole('button', { name: 'File: Build brief' }).click();
  await expect(shell().getByRole('menu', { name: 'File' }).locator('b')).toHaveText('Build brief');
  await expect(shell().getByRole('menuitem', { name: 'Go to the Desk' })).toBeVisible();
  await shot('corner-menu');
  await shell().keyboard.press('Escape');
  // While it is there a menu has the keyboard, and Home is its first row.
  await expect(shell().getByRole('menu')).toHaveCount(0);
  // How long the Desk takes, from the press to its first picture (the last of a few, so all of it has been read once).
  const took: number[] = [];
  for (let i = 0; i < 5; i++) {
    took.push(await shell().evaluate(() => new Promise<number>((done) => {
      const from = performance.now();
      const look = () => (document.querySelector('[aria-label="The Desk"]') ? requestAnimationFrame(() => done(Math.round(performance.now() - from))) : requestAnimationFrame(look));
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', code: 'Home', altKey: true, bubbles: true, cancelable: true }));
      requestAnimationFrame(look);
    })));
    await shell().keyboard.press('Alt+Home');
    await expect(desk()).toHaveCount(0);
  }
  console.log(`The Desk appears in ${took.join(', ')} ms`);
  // The compact list is kept for the space.
  await back.click();
  await desk().getByRole('radio', { name: 'Open' }).click();
  await desk().getByRole('button', { name: 'Compact list' }).click();
  const lines = desk().getByRole('list', { name: 'Open in Desk' });
  await expect(lines.getByRole('button', { name: 'Build brief, in Docs', exact: true })).toHaveCSS('height', '48px');
  await shot('list');
  await lines.getByRole('button', { name: 'Build brief, in Docs', exact: true }).click();
  await expect(brief).toBeVisible();
  await shell().keyboard.press('Alt+Home');
  await expect(desk().getByRole('button', { name: 'Compact list' })).toHaveAttribute('aria-pressed', 'true');
});

test('a thread asked on the Desk opens as a page, comes along beside the work until it is put away, and is found under its name', async () => {
  put('docs/Documents/Build brief.md', '# Build brief\n\nDeposit due by the 14th.\n');
  put('sheets/Costs/Sheet 1.csv', 'Item,Cost\nVan,1200\n');
  await start();
  await field().fill('What is due first?');
  await shell().keyboard.press('Enter');
  const answer = desk().getByRole('region', { name: 'Your answer' });
  await expect(answer.getByText('The deposit, by Friday.')).toBeVisible();
  await expect(answer.getByRole('textbox', { name: 'Message Mobius' })).toBeFocused();
  await shot('answer');
  await answer.getByRole('button', { name: 'Open as a page' }).click();
  await expect(desk().getByRole('region', { name: 'Thread', exact: true }).getByText('The deposit, by Friday.')).toBeVisible();
  // What is typed next goes into the thread, also after a press beside it has taken the keys away.
  const box = desk().getByRole('region', { name: 'Thread', exact: true }).getByRole('textbox', { name: 'Message Mobius' });
  await expect(box).toBeFocused();
  await shell().evaluate(() => (document.activeElement as HTMLElement).blur());
  await shell().keyboard.type('hello');
  await expect(box).toHaveText('hello').catch(() => expect(box).toHaveValue('hello'));
  await box.fill('');
  await shot('thread');
  // Something opened from it: the thread is beside it, in the next app too.
  const open = async (what: string) => { await shell().keyboard.press('Control+k'); await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill(what); await shell().getByRole('option', { name: new RegExp(`^${what}`) }).first().click(); };
  const beside = shell().getByRole('complementary', { name: 'Agent' });
  await open('Docs');
  await expect(desk()).toHaveCount(0);
  await expect(shell().getByRole('textbox', { name: 'Document text' })).toContainText('Deposit due');
  await expect(beside.getByText('The deposit, by Friday.')).toBeVisible();
  await open('Costs');
  await expect(shell().locator('.sheet-table')).toContainText('Van');
  await expect(beside.getByText('The deposit, by Friday.')).toBeVisible();
  await shot('beside');
  // To the Desk and back: it is still there.
  await shell().keyboard.press('Alt+Home');
  await expect(field()).toBeFocused();
  await shell().keyboard.press('Alt+Home');
  await expect(beside.getByText('The deposit, by Friday.')).toBeVisible();
  // A page again, then a new one; the first is under the name.
  await beside.getByRole('button', { name: 'Open as a page' }).click();
  await expect(desk().getByRole('region', { name: 'Thread', exact: true })).toBeVisible();
  await desk().getByRole('button', { name: 'New thread' }).click();
  await field().fill('And after that?');
  await shell().keyboard.press('Enter');
  await answer.getByRole('button', { name: 'Open as a page' }).click();
  await desk().getByRole('button', { name: /: all threads$/ }).click();
  await shell().getByRole('menu', { name: 'Threads' }).getByRole('menuitem', { name: /^What is due first/ }).click();
  await expect(desk().getByRole('region', { name: 'Thread', exact: true }).getByRole('log').getByText('What is due first?')).toBeVisible();
  // Put away beside an app, it stays away in the next one.
  await open('Docs');
  await beside.getByRole('button', { name: 'Hide' }).click();
  await expect(beside).toHaveCount(0);
  await open('Sheets');
  await expect(beside).toHaveCount(0);
});

test('a job Mobius is working on opens on the Desk: its steps, a line to tell it something, pause and resume, and stop', async () => {
  await model.close();
  const steps = (...status: string[]) => callsTool('todo-write', { items: ['Read the quotes', 'Compare them', 'Write it up'].map((text, i) => ({ text, status: status[i] })) });
  // The second answer takes a while, so there is time to look and to say something.
  model = await startModel([steps('in_progress', 'pending', 'pending'), { chunks: [{ data: { choices: [{ index: 0, delta: { content: 'Reading. ' } }] }, pauseMs: 6000 }, ...steps('done', 'in_progress', 'pending').chunks] }, says(['Halden is the cheapest.'], 20_000)]);
  await start();
  await field().fill('Compare the cell quotes');
  await shell().keyboard.press('Enter');
  const answer = desk().getByRole('region', { name: 'Your answer' });
  await expect(answer).toBeVisible();
  await answer.getByRole('button', { name: 'Close', exact: true }).click();
  const jobs = desk().getByRole('region', { name: 'Mobius is working on' });
  await jobs.getByRole('button', { name: /^Compare the cell quotes/ }).click();
  const step = jobs.getByRole('list', { name: 'Steps' }).getByRole('listitem');
  await expect(step).toHaveText([/^Now: Read the quotes$/, /^Next: Compare them$/, /^Next: Write it up$/]);
  await jobs.getByRole('textbox', { name: /^Tell it something/ }).fill('Leave out Axion');
  await shell().keyboard.press('Enter');
  await expect(jobs.getByText('It hears this before its next step.')).toBeVisible();
  await shot('job');
  // Paused, it takes no next step until it goes on; what it was told is heard then.
  await jobs.getByRole('button', { name: 'Pause', exact: true }).click();
  await expect(jobs.getByRole('button', { name: 'Resume', exact: true })).toBeVisible();
  await expect(step.first()).toHaveText(/^Done: /, { timeout: 15_000 });
  await shell().waitForTimeout(800);
  expect(model.requests).toHaveLength(2);
  await shot('job-paused');
  await jobs.getByRole('button', { name: 'Resume', exact: true }).click();
  await expect.poll(() => model.requests.length).toBe(3);
  expect(JSON.stringify(model.requests[2]!.messages)).toContain('Leave out Axion');
  // Esc folds it and leaves the Desk; Stop ends it, and it no longer shows as work in hand.
  await shell().keyboard.press('Escape');
  await expect(step).toHaveCount(0);
  await expect(desk()).toBeVisible();
  await jobs.getByRole('button', { name: /^Compare the cell quotes/ }).click();
  await jobs.getByRole('button', { name: 'Stop', exact: true }).click();
  await expect(jobs).toHaveCount(0);
});

test('Docs, Sheets and Slides have no side bar: their list opens from the name and can be kept open, and the rest stands at the edges', async () => {
  put('docs/Documents/Build brief.md', '# Build brief\n\n## Goal\n\nTwo chassis by Friday.\n\n## Packs\n\nEight packs.\n');
  put('docs/Documents/Supplier notes.md', '# Supplier notes\n\nCall Veltro.\n');
  await start();
  const go = async (app: string) => {
    await shell().keyboard.press('Control+k');
    await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill(app);
    await shell().getByRole('option', { name: new RegExp(`^${app}`) }).first().click();
  };
  const side = shell().locator('.ui-dock[data-dock="left"]:not(.ui-over-list)');
  const none = async () => { await expect(shell().getByRole('button', { name: /open work$/ })).toHaveCount(0); await expect(side).toHaveCount(0); };

  await go('Docs');
  await none();
  // The list from the keys: choosing puts it away.
  await shell().keyboard.press('Alt+l');
  const list = shell().getByRole('dialog', { name: 'All documents' });
  await expect(list.getByRole('searchbox')).toBeFocused();
  await list.getByRole('button', { name: /^Build brief/ }).click();
  await expect(list).toHaveCount(0);
  await expect(shell().getByRole('region', { name: 'Document: Build brief' })).toBeVisible();
  const headings = shell().getByRole('navigation', { name: 'On this page' });
  await expect(headings.getByRole('button')).toHaveText(['Build brief', 'Goal', 'Packs'], { useInnerText: false });
  await shot('docs');
  // From the name; Esc puts it away and changes nothing.
  await shell().getByRole('button', { name: /^File: Build brief/ }).click();
  await shell().getByRole('menuitem', { name: /^All documents/ }).click();
  await expect(list).toBeVisible();
  await shell().keyboard.press('Escape');
  await expect(list).toHaveCount(0);
  // Kept open it is a panel that stays when something is chosen, until it is hidden.
  await shell().keyboard.press('Control+\\');
  await list.getByRole('button', { name: 'Keep it open at the side' }).click();
  await expect(list).toHaveCount(0);
  await side.getByRole('button', { name: /^Supplier notes/ }).click();
  await expect(shell().getByRole('region', { name: 'Document: Supplier notes' })).toBeVisible();
  await expect(side).toBeVisible();
  await side.getByRole('button', { name: 'Hide All documents' }).click();
  await none();

  await go('Sheets');
  // With nothing to open, the Desk shows what can be started; the app opens once there is something in it.
  await desk().getByRole('dialog', { name: 'Sheets' }).getByRole('button', { name: 'New workbook' }).click();
  await expect(shell().locator('.sheet-table')).toBeVisible();
  await none();
  const cell = shell().locator('.one-bar').getByRole('textbox', { name: 'Cell contents' });
  await cell.click();
  await shell().keyboard.type('=2+3');
  await shell().keyboard.press('Enter');
  await expect(shell().locator('.sheet-table td').filter({ hasText: /^5$/ })).toBeVisible();
  await shell().getByRole('button', { name: 'New sheet' }).click();
  await expect(shell().getByRole('tab', { name: 'Sheet 2' })).toHaveAttribute('aria-selected', 'true');
  await shot('sheets');
  // A smaller window gives the cell its own line over the grid.
  await resizeWindow(mobius!.app, 1000, 700);
  await expect(shell().locator('.sheet-page').getByRole('textbox', { name: 'Cell contents' })).toBeVisible();
  await shot('sheets-small');
  await resizeWindow(mobius!.app, 1440, 900);

  await go('Slides');
  await desk().getByRole('dialog', { name: 'Slides' }).getByRole('button', { name: 'New deck' }).click();
  const strip = shell().getByRole('navigation', { name: 'Slides' });
  await expect(strip).toBeVisible();
  await none();
  const slides = strip.getByRole('button', { name: /^Slide \d/ });
  const before = await slides.count();
  await strip.getByRole('button', { name: 'New slide' }).click();
  await shell().getByRole('menuitem', { name: 'New slide', exact: true }).click();
  await expect(slides).toHaveCount(before + 1);
  await slides.first().click();
  await shell().keyboard.press('ArrowRight');
  await expect(slides.nth(1)).toHaveAttribute('aria-current', 'true');
  await shell().getByRole('textbox', { name: 'Presenter notes' }).fill('Say hello first.');
  await shot('slides');
  await shell().locator('.one-bar').getByRole('button', { name: 'Play', exact: true }).click();
  await expect(shell().locator('.slide-play')).toBeVisible();
});

test('your own templates are among the starts, and what was closed does not open again by itself', async () => {
  put('docs/Documents/Build brief.md', '# Build brief\n\nTwo chassis by Friday.\n');
  put('docs/Templates/House letter.md', '# House letter\n\nDear friend of the workshop,\n');
  await start();
  await launchApp('New document');
  await expect(shelf('Docs').getByRole('group', { name: 'Carry on' }).getByRole('button')).toHaveCount(1);
  await shelf('Docs').getByRole('group', { name: 'New document' }).getByRole('button', { name: 'House letter' }).click();
  await expect(shell().getByRole('textbox', { name: 'Document text' })).toContainText('Dear friend of the workshop');
  await shell().keyboard.press('Alt+Home');
  await desk().getByRole('radio', { name: 'Open' }).click();
  await desk().getByRole('button', { name: /^More for House letter/ }).click();
  await shell().getByRole('menuitem', { name: 'Close' }).click();
  await launchApp('Docs');
  await expect(shelf('Docs').getByRole('group', { name: 'Carry on' }).getByRole('button').first()).toHaveAccessibleName(/^House letter/);
});

test('documents, workbooks and decks are started and found on the Desk: from All apps, from the field, and where an app has nothing to open', async () => {
  put('docs/Documents/Build brief.md', '# Build brief\n\n## Goal\n\nTwo chassis by Friday.\n');
  put('docs/Documents/Supplier notes.md', '# Supplier notes\n\nCall Veltro.\n');
  await start();
  await desk().getByRole('button', { name: 'All apps' }).click();
  await shot('all-apps');
  await shelf('All apps').getByRole('group', { name: 'New' }).getByRole('button', { name: 'New document' }).click();
  // What there is, and what a new one can start from; a name typed finds one, and Enter opens it.
  await expect(shelf('Docs').getByRole('group', { name: 'Carry on' }).getByRole('button')).toHaveCount(2);
  await expect(shelf('Docs').getByRole('group', { name: 'New document' }).getByRole('button')).toHaveText([/New document/, /Proposal/, /Report/, /Letter/], { useInnerText: false });
  await shot('shelf-docs');
  // Esc goes back to every app, and then puts them away.
  await shell().keyboard.press('Escape');
  await expect(shelf('All apps')).toBeVisible();
  await shell().keyboard.press('Escape');
  await expect(shelf('All apps')).toHaveCount(0);
  await expect(desk()).toBeVisible();
  await launchApp('New document');
  await shell().getByRole('textbox', { name: 'Find a document' }).fill('supp');
  await expect(shelf('Docs').getByRole('group', { name: 'Found' }).getByRole('button')).toHaveCount(1);
  await shell().keyboard.press('Enter');
  await expect(shell().getByRole('region', { name: 'Document: Supplier notes' })).toBeVisible();
  // Now there is something to open, so the app goes straight to it.
  await shell().keyboard.press('Alt+Home');
  await launchApp('Docs');
  await expect(shell().getByRole('region', { name: 'Document: Supplier notes' })).toBeVisible();
  // The keys alone: down to the starts, along, and Enter.
  await shell().keyboard.press('Alt+Home');
  await launchApp('Slides');
  await expect(shelf('Slides')).toBeVisible();
  await shot('shelf-slides');
  await shell().keyboard.press('ArrowDown');
  await shell().keyboard.press('ArrowRight');
  await shell().keyboard.press('Enter');
  await expect(shell().getByRole('navigation', { name: 'Slides' }).getByRole('button', { name: /^Slide \d/ }).nth(2)).toBeVisible();
  // By name in the field: the Desk is where work begins.
  await shell().keyboard.press('Alt+Home');
  await field().fill('invoice');
  await desk().getByRole('option', { name: /^Invoice/ }).first().click();
  await expect(shell().locator('.sheet-table')).toContainText('Invoice');
  // In a space the shelf holds the space's own, and what is started there is kept there.
  await shell().keyboard.press('Alt+Home');
  await shell().evaluate(() => window.mobius.projects!.create('Kestrel'));
  await desk().getByRole('button', { name: 'Space: Desk' }).click();
  await shell().getByRole('menu', { name: 'Spaces' }).getByText('Kestrel').click();
  await launchApp('Docs');
  await expect(shelf('Docs')).toContainText('No documents in Kestrel yet.');
  await shelf('Docs').getByRole('button', { name: 'Proposal' }).click();
  await expect(shell().getByRole('region', { name: 'Document: Proposal' })).toBeVisible();
  await expect.poll(() => fs.existsSync(path.join(userData, 'workspace/docs/Kestrel'))).toBe(true);
  // An app with something of its own to show opens as before.
  await shell().keyboard.press('Alt+Home');
  await desk().getByRole('button', { name: 'All apps' }).click();
  await shelf('All apps').getByRole('button', { name: 'New event' }).click();
  await expect(desk()).toHaveCount(0);
});

test('the same question asks again, Ctrl+K in an app is answered in the thread beside it, and the Desk is found by its name', async () => {
  await model.close();
  model = await startModel([says(['Two calls.']), says(['## Now\n\n', '- One call.\n- One visit.']), says(['Eight packs.'])]);
  put('docs/Documents/Build brief.md', '# Build brief\n\nEight packs.\n');
  await start();
  const answer = desk().getByRole('region', { name: 'Your answer' });
  const ask = async (words: string) => { await field().fill(words); await shell().waitForTimeout(400); await shell().keyboard.press('Enter'); };
  await ask('Plan for today');
  await expect(answer).toContainText('Two calls.');
  await answer.getByRole('button', { name: 'Close', exact: true }).click();
  await ask('Plan for today');
  await expect(answer).toContainText('One call.');
  // A list in an answer has its bullets.
  expect(await answer.locator('li', { hasText: 'One call.' }).evaluate((li) => getComputedStyle(li).listStyleType)).toBe('disc');
  await answer.getByRole('button', { name: 'Close', exact: true }).click();
  await launchApp('Docs');
  await expect(shell().getByRole('region', { name: 'Document: Build brief' })).toBeVisible();
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('How many packs are in the brief?');
  await shell().waitForTimeout(400);
  await shell().keyboard.press('Enter');
  await expect(shell().getByRole('combobox', { name: 'Find apps, pages and commands' })).toHaveCount(0);
  await expect(shell().locator('.chat')).toContainText('Eight packs.');
  await shot('asked-in-app');
  // Asked again, Enter asks: the thread of those words is in the list, and is not what Enter opens.
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('How many packs are in the brief?');
  await expect(shell().getByRole('option', { name: /^How many packs/ }).first()).toBeVisible();
  await expect(shell().getByRole('option', { name: /^Ask Mobius/ })).toHaveAttribute('aria-selected', 'true');
  await shell().keyboard.press('Escape');
  await shell().evaluate(() => window.mobius.projects!.create('Kestrel'));
  await shell().keyboard.press('Alt+Home');
  await desk().getByRole('button', { name: 'Space: Desk' }).click();
  await shell().getByRole('menu', { name: 'Spaces' }).getByText('Kestrel').click();
  await expect(desk().getByRole('heading', { level: 1 })).toHaveText('Kestrel');
  await ask('desk');
  await expect(desk().getByRole('heading', { level: 1 })).toHaveText('Desk');
});

test('Mail, Calendar and Photo have no side bar either: folders, calendars and albums open from the name', async () => {
  const dot = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
  for (const f of ['photos/Alps/One.png', 'photos/Lisbon/Two.png']) { const at = path.join(userData, 'workspace', ...f.split('/')); fs.mkdirSync(path.dirname(at), { recursive: true }); fs.writeFileSync(at, dot); }
  await start();
  const go = async (app: string) => {
    await shell().keyboard.press('Control+k');
    await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill(app);
    await shell().getByRole('option', { name: new RegExp(`^${app}`) }).first().click();
  };
  const side = shell().locator('.ui-dock[data-dock="left"]:not(.ui-over-list)');

  await go('Mail');
  await expect(side).toHaveCount(0);
  await shell().keyboard.press('Control+\\');
  await expect(shell().getByRole('dialog', { name: 'Mailboxes' })).toBeVisible();
  await shell().keyboard.press('Escape');
  await expect(shell().getByRole('dialog', { name: 'Mailboxes' })).toHaveCount(0);
  await shot('mail');

  await go('Calendar');
  await expect(side).toHaveCount(0);
  // Where you are in time and the views are in the bar; a small window names its view there, and a press lists them all.
  const views = shell().getByRole('radiogroup', { name: 'View' });
  await expect(shell().locator('.one-bar').getByRole('radiogroup', { name: 'View' })).toBeVisible();
  await views.getByRole('radio', { name: 'Month' }).click();
  await expect(views.getByRole('radio', { name: 'Month' })).toHaveAttribute('aria-checked', 'true');
  await views.getByRole('radio', { name: 'Week' }).click();
  await shell().keyboard.press('Control+\\');
  const calendars = shell().getByRole('dialog', { name: 'Calendars' });
  await calendars.getByRole('button', { name: 'Next month' }).click();
  await expect(calendars).toBeVisible();
  await shot('calendar-list');
  await shell().keyboard.press('Escape');
  await resizeWindow(mobius!.app, 940, 700);
  await expect(shell().locator('.one-bar').getByRole('button', { name: 'View: Week' })).toBeVisible();
  await resizeWindow(mobius!.app, 1440, 900);

  await go('Photo');
  // Photo opens on a photo by itself; the key is Photo's once it stands there.
  await expect(shell().getByRole('button', { name: /^File: One/ })).toBeVisible();
  await expect(side).toHaveCount(0);
  await shell().keyboard.press('Control+\\');
  const albums = shell().getByRole('dialog', { name: 'All albums' });
  await albums.getByRole('button', { name: /^Lisbon/ }).click();
  await expect(albums).toHaveCount(0);
  await expect(shell().getByRole('button', { name: /^File: Lisbon/ })).toBeVisible();
  await shot('photo');
});

// Notes, Tasks, Files, Code and the Browser keep their list beside the page, and the keys fold it: notes-wall, tasks-desk, files-desk, code-desk and browser-row.
test('No other app has a side bar, and each one’s list opens from the keys and goes on Esc', async () => {
  test.setTimeout(180_000);
  await start();
  const lists: [string, string, string][] = [
    ['Contacts', 'contacts', 'Address books'], ['Finance', 'money', 'All books'], ['Health', 'health', 'All records'], ['Lab', 'lab', 'All pages'], ['Maps', 'maps', 'All maps'], ['Database', 'database', 'All tables'], ['Whiteboard', 'board', 'All boards'], ['Recorder', 'recorder', 'All recordings'],
    ['Passwords', 'passwords', 'Vaults'], ['Media', 'media', 'Shelves'], ['CAD', 'cad', 'All parts'], ['Circuits', 'circuits', 'All circuits'], ['Rooms', 'rooms', 'All homes'], ['3D', 'scene', 'All scenes'], ['Video', 'video', 'All videos'], ['Paint', 'canvas', 'All pictures'], ['Design', 'design', 'All designs'],
  ];
  const side = shell().getByRole('button', { name: /open work$/ });
  for (const [app, id, name] of lists) {
    await test.step(app, async () => {
      await shell().keyboard.press('Control+k');
      await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill(app);
      await shell().getByRole('option', { name: new RegExp(`^${app}`) }).first().click();
      await expect(shell().locator(`.ui-panels[data-app="${id}"]`).first()).toBeVisible();
      // An app that is still being read in takes the keys once its page is there.
      await shell().waitForTimeout(300);
      await expect(side).toHaveCount(0);
      const list = shell().getByRole('dialog', { name, exact: true });
      await expect(list).toHaveCount(0);
      await shell().keyboard.press('Control+\\');
      await expect(list).toBeVisible();
      if (app === 'Passwords') await expect(list).toContainText('No vaults yet.');
      await shot(`list-${app.toLowerCase()}`);
      await shell().keyboard.press('Escape');
      await expect(list).toHaveCount(0);
    });
  }
});

test('a deck comes back from the Desk on the slide in hand', async () => {
  put('slides/Work/Pitch.md', '# Pitch\n\n---\n\n## Plan\n- One\n\n---\n\n## Price\n');
  await start();
  await launchApp('Slides');
  await shelf('Slides').getByRole('group', { name: 'Carry on' }).getByRole('button', { name: /Pitch/ }).click();
  const slide = (n: number) => shell().getByRole('navigation', { name: 'Slides' }).getByRole('button', { name: new RegExp(`^Slide ${n}: `) });
  await slide(2).click();
  await expect(slide(2)).toHaveAttribute('aria-current', 'true');
  await shell().keyboard.press('Alt+Home');
  await expect(desk()).toBeVisible();
  await shell().keyboard.press('Alt+Home');
  await expect(desk()).toHaveCount(0);
  await expect(slide(2)).toHaveAttribute('aria-current', 'true');
  await shot('slide-in-hand');
});

test('Activity, Changes and Settings have nothing but their own list at the left, and Alt+Home goes to the Desk and back', async () => {
  await start();
  for (const place of ['Activity', 'Changes']) {
    await shell().keyboard.press('Control+k');
    await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill(place);
    await shell().getByRole('option', { name: new RegExp(`^${place}`) }).first().click();
    const name = shell().locator('.one-bar h1').filter({ hasText: new RegExp(`^${place}`) });
    await expect(name).toBeVisible();
    await expect(shell().getByRole('button', { name: /open work$/ })).toHaveCount(0);
    await shell().keyboard.press('Alt+Home');
    await expect(shell().locator('.dk')).toBeVisible();
    await shell().keyboard.press('Alt+Home');
    await expect(name).toBeVisible();
    await shell().getByRole('button', { name: /^Back to Desk/ }).click();
    await expect(shell().locator('.dk')).toBeVisible();
  }
  await shell().keyboard.press('Control+,');
  await expect(shell().getByRole('navigation', { name: 'Settings sections' })).toBeVisible();
  await expect(shell().getByRole('button', { name: /open work$/ })).toHaveCount(0);
});

test('what is being typed is kept on the way to the Desk and back, also from an open menu', async () => {
  put('docs/Documents/Build brief.md', '# Build brief\n\nDeposit due by the 14th.\n');
  const me = { name: 'Ada', email: 'ada@example.com' }, rui = { name: 'Rui', email: 'rui@example.com' };
  const at = Date.now() - 60_000;
  const file = path.join(userData, 'mail/mail.json');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({
    accounts: [{ id: 'a', name: 'Ada', email: me.email, lastSyncMs: at, problem: null, imapHost: '127.0.0.1', imapPort: 1, smtpHost: '127.0.0.1', smtpPort: 1, user: me.email, passwordSealed: '' }],
    messages: [{ id: 'a/inbox/1', account: 'a', box: 'inbox', uid: 1, from: rui, to: [me], cc: [], subject: 'Dinner on Friday', dateMs: at, seen: false, flagged: false, preview: 'Shall I hold it?', category: 'primary', attachments: [] }],
    drafts: [{ id: 'd1', account: 'a', to: rui.email, cc: '', subject: 'Re: Dinner on Friday', body: 'Please hold it.', replyTo: null, by: 'you', why: '', updatedMs: at }],
  }));
  await start();
  const go = async (app: string) => {
    await shell().keyboard.press('Control+k');
    await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill(app);
    await shell().getByRole('option', { name: new RegExp(`^${app}`) }).first().click();
  };
  const away = async () => { await shell().keyboard.press('Alt+Home'); await expect(desk()).toBeVisible(); };
  const back = async () => { await shell().keyboard.press('Alt+Home'); await expect(desk()).toHaveCount(0); };

  await go('Mail');
  await shell().keyboard.press('Control+\\');
  await shell().getByRole('dialog', { name: 'Mailboxes' }).getByRole('button', { name: /^Drafts/ }).click();
  await shell().getByRole('option', { name: /Dinner on Friday/ }).click();
  const words = shell().getByRole('textbox', { name: 'Message' });
  await expect(words).toContainText('Please hold it.');
  await words.click();
  await shell().keyboard.press('Control+End');
  await shell().keyboard.type(' We are eight.');
  await away();
  await back();
  await expect(words).toContainText('We are eight.');
  await away();
  // The card of a message being written is that message, and does not count the mail that came in.
  await expect(desk().locator('.dk-thing', { hasText: 'Dinner on Friday' })).toContainText('We are eight.');
  await expect(desk().locator('.dk-thing', { hasText: 'Dinner on Friday' })).not.toContainText('unread');
  await shot('mail-card');

  await go('Sheets');
  await shelf('Sheets').getByRole('group', { name: 'New workbook' }).getByRole('button', { name: 'New workbook' }).click();
  await shell().locator('.sheet-table td').first().click();
  await shell().keyboard.type('Oak');
  await away();
  await back();
  await expect(shell().locator('.sheet-table td').filter({ hasText: /^Oak$/ })).toBeVisible();

  // The key works from a menu that is open, and the document is first to carry on with.
  await go('Build brief');
  await shell().getByRole('button', { name: /^File: Build brief/ }).click();
  await expect(shell().getByRole('menu')).toBeVisible();
  await away();
  await expect(shell().getByRole('menu')).toHaveCount(0);
  await expect(desk().getByRole('region', { name: 'Carry on' }).locator('.dk-card').first()).toHaveAccessibleName(/^Build brief/);
  // Pressing a button on the Desk does not take the keys away from the field.
  await desk().getByRole('radio', { name: 'Open' }).click();
  await shell().keyboard.type('brief');
  await expect(field()).toHaveValue('brief');
});

test('a space is found by its name, and a thing it holds opens in it', async () => {
  put('docs/Documents/Oak shelves.md', '# Oak shelves\n\nNine boards.\n');
  await start();
  const made = await shell().evaluate(async () => {
    const api = window.mobius.projects!;
    await api.create('Alder Cafe'); await api.create('Juniper Law');
    const list = await api.list();
    return (Array.isArray(list) ? list : (list as { projects: { id: string; name: string }[] }).projects).map((p) => p.name);
  });
  expect(made).toEqual(expect.arrayContaining(['Alder Cafe', 'Juniper Law']));
  await shell().reload();
  await expect(desk()).toBeVisible({ timeout: 15_000 });
  await shell().keyboard.press('Control+k');
  await field().fill('juniper law');
  await shell().getByRole('option', { name: /^Juniper Law/ }).click();
  await expect(desk().getByRole('button', { name: 'Space: Juniper Law' })).toBeVisible();
});

test('Enter asks unless a name is typed, a thread that fails waits on the Desk, and one still working does not stand in the way', async () => {
  await model.close();
  model = await startModel([says(['Three things.']), { chunks: [{ data: { choices: [{ index: 0, delta: {} }] }, pauseMs: 8000 }, ...says(['Done.']).chunks] }, says(['The blue one.'])]);
  await start();
  const answer = desk().getByRole('region', { name: 'Your answer' });
  // Words an app or a setting goes by, not their names: asked, not opened.
  await field().fill('budget for the spring fair');
  await shell().keyboard.press('Enter');
  await expect(answer.getByText('Three things.')).toBeVisible();
  await answer.getByRole('button', { name: 'Close', exact: true }).click();
  await field().fill('budget');
  await expect(shell().getByRole('option', { name: /^Finance/ }).first()).toHaveAttribute('aria-selected', 'false');
  await field().fill('fina');
  await expect(shell().getByRole('option', { name: /^Finance/ }).first()).toHaveAttribute('aria-selected', 'true');
  await field().fill('');
  // A thread works beside an app, and the person steps to the Desk: what is asked there is a thread of its own.
  await field().fill('Read all the quotes');
  await shell().keyboard.press('Enter');
  await expect.poll(() => model.requests.length).toBe(2);
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Notes');
  await shell().getByRole('option', { name: /^Notes/ }).first().click();
  await expect(desk()).toHaveCount(0);
  await shell().keyboard.press('Alt+Home');
  await expect(field()).toBeFocused();
  await field().fill('Which one is blue');
  await shell().keyboard.press('Enter');
  await expect(answer.getByText('The blue one.')).toBeVisible();
  await expect(answer.getByText('already working')).toHaveCount(0);
  await answer.getByRole('button', { name: 'Close', exact: true }).click();
  // Nothing answers any more.
  await field().fill('Sort the invoices');
  await shell().keyboard.press('Enter');
  await expect(answer.getByRole('button', { name: /Try again|Retry/ })).toBeVisible({ timeout: 20_000 });
  await answer.getByRole('button', { name: 'Close', exact: true }).click();
  const needs = desk().getByRole('region', { name: 'Needs you' });
  await expect(needs.getByText('Sort the invoices')).toBeVisible();
  await expect(needs.getByRole('button', { name: /^Try again/ })).toBeVisible();
  // The rest of what the row can do, Put away among it, shows without pointing at it.
  await field().hover();
  await expect(needs.locator('.dk-need .dk-dots').first()).toHaveCSS('opacity', '1');
  await shot('failed');
});

test('an app opened in a space shows that space’s own things, and what is made there is filed there', async () => {
  put('docs/Juniper Law/Juniper contract.md', '# Juniper contract\n\nFor Juniper only.\n');
  put('docs/Alder papers/Alder survey.md', '# Alder survey\n\nNine brackets.\n');
  put('notes/Juniper Law/Juniper call.md', '# Juniper call\n\nRang twice.\n');
  await start();
  await shell().evaluate(async () => {
    const api = window.mobius.projects!;
    for (const name of ['Juniper Law', 'Alder Cafe', 'Kestrel Bikes']) await api.create(name);
    const listed = await api.list(), all = Array.isArray(listed) ? listed : (listed as { projects: { id: string; name: string }[] }).projects;
    const id = (name: string) => all.find((p) => p.name === name)!.id;
    const add = (space: string, app: string, path: string, title: string) => api.addItem!(id(space), app, JSON.stringify({ app, path, title }), title);
    await add('Juniper Law', 'docs', 'Juniper Law/Juniper contract.md', 'Juniper contract');
    await add('Alder Cafe', 'docs', 'Alder papers/Alder survey.md', 'Alder survey');
  });
  await shell().reload();
  await expect(desk()).toBeVisible({ timeout: 15_000 });
  const page = shell().getByRole('textbox', { name: 'Document text' });
  const go = async (space: string) => { await desk().getByRole('button', { name: /^Space: / }).click(); await shell().getByRole('menu', { name: 'Spaces' }).getByText(space).click(); await expect(desk().getByRole('button', { name: `Space: ${space}` })).toBeVisible(); };
  const back = async () => { await shell().keyboard.press('Alt+Home'); await expect(desk()).toBeVisible(); };
  const held = (space: string) => shell().evaluate(async (name) => {
    const listed = await window.mobius.projects!.list(), all = (Array.isArray(listed) ? listed : (listed as { projects: unknown[] }).projects) as { name: string; items?: { ref: string }[] }[];
    return (all.find((p) => p.name === name)?.items ?? []).map((i) => (JSON.parse(i.ref) as { path: string }).path);
  }, space);
  // Juniper's contract is the last document used.
  await go('Juniper Law');
  await launchApp('Docs');
  await expect(page).toContainText('For Juniper only.');
  await back();
  // In Alder Cafe the same button opens Alder's own.
  await go('Alder Cafe');
  await launchApp('Docs');
  await expect(page).toContainText('Nine brackets.');
  await back();
  await expect(desk().getByRole('button', { name: 'Space: Alder Cafe' })).toBeVisible();
  // Kestrel Bikes has none: nothing of the others shows, and a new one is Kestrel's.
  await go('Kestrel Bikes');
  await launchApp('Docs');
  await expect(shelf('Docs')).toContainText('No documents in Kestrel Bikes yet.');
  await expect(shelf('Docs')).not.toContainText(/Juniper|Alder/);
  await expect(page).toHaveCount(0);
  await shelf('Docs').getByRole('group', { name: 'New document' }).getByRole('button', { name: 'New document' }).click();
  await expect(page).toBeVisible();
  await page.click();
  await shell().keyboard.type('A quote for Kestrel');
  await expect.poll(() => held('Kestrel Bikes')).toEqual([expect.stringMatching(/^Kestrel Bikes\//)]);
  await back();
  await expect(desk().getByRole('button', { name: 'Space: Kestrel Bikes' })).toBeVisible();
  // A note likewise, though the only one there is lies in another folder.
  await launchApp('Notes');
  await expect(shell().getByRole('button', { name: /^Back to Kestrel Bikes/ })).toBeVisible();
  await shell().keyboard.press('Control+n');
  await expect(shell().getByRole('textbox', { name: 'Note text' })).toBeVisible();
  await shell().getByRole('textbox', { name: 'Note text' }).click();
  await shell().keyboard.type('Third visit');
  await expect.poll(() => held('Kestrel Bikes')).toHaveLength(2);
  expect((await held('Kestrel Bikes'))[1]).toMatch(/^Kestrel Bikes\//);
  expect(fs.readdirSync(path.join(userData, 'workspace/docs/Juniper Law')).filter((f) => f.endsWith('.md'))).toEqual(['Juniper contract.md']);
  expect(await held('Juniper Law')).toHaveLength(1);
});

test('in a space, an event made from an email is coming up, a reply being written has a card, and words from a title find it', async () => {
  put('docs/Documents/Alder Cafe second quote.md', '# Alder Cafe second quote\n\nTwelve brackets.\n');
  const now = new Date(), day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 3).toLocaleDateString('en-US', { weekday: 'long' });
  const raw = `From: Sam Okafor <sam@example.com>\r\nTo: Ada <ada@example.com>\r\nSubject: Motor call\r\nMessage-ID: <m1@example.com>\r\nDate: ${now.toUTCString()}\r\nContent-Type: text/plain; charset=utf-8\r\n\r\nAxion can do ${day} at 10:00-10:30.\r\n\r\nSam\r\n`;
  const servers = await startMailServers('app-pass', [{ uid: 7, flags: '', raw }]);
  try {
    await start();
    await shell().evaluate(async ({ imap, smtp }) => {
      const done = await window.mobius.mail!.connect({ preset: 'other', email: 'ada@example.com', password: 'app-pass', imapHost: '127.0.0.1', imapPort: imap, smtpHost: '127.0.0.1', smtpPort: smtp });
      if ('ok' in done && done.ok === false) throw new Error(JSON.stringify(done));
      await window.mobius.projects!.create('Alder Cafe');
    }, { imap: servers.imapPort, smtp: servers.smtpPort });
    await shell().reload();
    await expect(desk()).toBeVisible({ timeout: 15_000 });
    await desk().getByRole('button', { name: /^Space: / }).click();
    await shell().getByRole('menu', { name: 'Spaces' }).getByText('Alder Cafe').click();
    await expect(desk().getByRole('button', { name: 'Space: Alder Cafe' })).toBeVisible();
    await launchApp('Mail');
    await shell().getByRole('option', { name: /Motor call/ }).click();
    await shell().getByRole('article').getByRole('button', { name: `${day} at 10:00-10:30` }).click();
    const glance = shell().getByRole('dialog');
    await glance.getByRole('button', { name: 'Add to Calendar' }).click();
    await expect(glance.getByRole('status')).toHaveText('Added');
    await shell().keyboard.press('Escape');
    await expect(glance).toHaveCount(0);
    await shell().getByRole('button', { name: /^Reply/ }).first().click();
    await shell().getByRole('textbox', { name: 'Message' }).click();
    await shell().keyboard.type('That suits us.');
    await shell().keyboard.press('Alt+Home');
    await expect(desk().getByRole('button', { name: 'Space: Alder Cafe' })).toBeVisible();
    // The reply is something to go back to here.
    await expect(desk().locator('.dk-thing', { hasText: 'Re: Motor call' })).toContainText('That suits us.');
    await shot('reply-card');
    await desk().getByRole('radio', { name: 'Overview' }).click();
    await expect(desk().getByRole('region', { name: 'Coming up' })).toContainText('Motor call with Sam');
    await expect(desk().getByRole('region', { name: 'Carry on' })).not.toContainText('Motor call with Sam');
    await shot('event-in-space');
    // Words from the middle of a title name it, so Enter opens it.
    await field().fill('second quote');
    await expect(shell().getByRole('option', { name: /^Alder Cafe second quote/ })).toBeVisible();
    await shell().keyboard.press('Enter');
    await expect(shell().getByRole('textbox', { name: 'Document text' })).toContainText('Twelve brackets.');
  } finally { await servers.close(); }
});

test('a mail account that is no longer let in waits under Needs you while Mobius runs', async () => {
  const servers = await startMailServers('app-pass', []);
  try {
    await start();
    await shell().evaluate(async ({ imap, smtp }) => {
      const done = await window.mobius.mail!.connect({ preset: 'other', email: 'ada@example.com', password: 'app-pass', imapHost: '127.0.0.1', imapPort: imap, smtpHost: '127.0.0.1', smtpPort: smtp });
      if ('ok' in done && done.ok === false) throw new Error(JSON.stringify(done));
    }, { imap: servers.imapPort, smtp: servers.smtpPort });
    await expect.poll(() => servers.commands.includes('IDLE'), { timeout: 20_000 }).toBe(true);
    servers.newPassword('another');
    const needs = desk().getByRole('region', { name: 'Needs you' });
    await expect(needs).toContainText('ada@example.com', { timeout: 20_000 });
    // The account was read, by no work of Mobius's.
    await expect(needs).not.toContainText('Changed by Mobius');
    // It is told once, and the server is not asked over and over with a password it does not take.
    const tried = () => servers.commands.filter((c) => c.startsWith('LOGIN')).length;
    const then = tried();
    await shell().waitForTimeout(12_000);
    expect(tried()).toBe(then);
    // In a small window what scrolls away is out of sight before it reaches the window's buttons.
    await resizeWindow(mobius!.app, 560, 480);
    await desk().locator('.dk-scroll').evaluate((el) => { el.scrollTop = 140; });
    await shot('needs-narrow');
  } finally { await servers.close(); }
});

test('Alt+Home goes to the Desk from every app, wherever the keys are in it', async () => {
  test.setTimeout(240_000);
  put('docs/Documents/Build brief.md', '# Build brief\n\nDeposit due by the 14th.\n');
  put('sheets/Rota/Sheet 1.csv', 'Day,Who\nMonday,Ada\n');
  await start();
  // Rota is a workbook: Sheets by its name shows its shelf until one was opened.
  for (const app of ['Files', 'Settings', 'Mail', 'Calendar', 'Messages', 'Passwords', 'Music', 'Contacts', 'Notes', 'Docs', 'Photo', 'Media', 'Store', 'Code', 'Rooms', 'Tasks', 'Rota']) {
    await test.step(app, async () => {
      await shell().keyboard.press('Control+k');
      await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill(app);
      await shell().getByRole('option', { name: new RegExp(`^${app}`) }).first().click();
      await expect(desk()).toHaveCount(0);
      await shell().waitForTimeout(400);
      // A list takes Home for its first row: it must not take this. In Files the first row has the keys.
      if (app === 'Files') await expect(shell().locator('.files-row').first()).toBeFocused();
      else await shell().locator(':is([role="option"], [role="row"], [role="treeitem"], [role="tab"]):visible').first().focus({ timeout: 500 }).catch(() => undefined);
      await shell().keyboard.press('Alt+Home');
      await expect(desk()).toBeVisible();
    });
  }
  // In a sheet's cells too, where Home alone goes to the first column.
  await test.step('a cell of a sheet', async () => {
    await shell().evaluate(() => window.mobius.sheets!.createWorkbook('Costs'));
    await shell().keyboard.press('Control+k');
    await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Costs');
    await shell().getByRole('option', { name: /^Costs/ }).first().click();
    const cell = shell().getByRole('gridcell', { name: 'C2', exact: true });
    await cell.click({ timeout: 10_000 });
    await shell().keyboard.press('ArrowDown');
    await shell().keyboard.press('Alt+Home');
    await expect(desk()).toBeVisible();
    // Back again, the arrows go on from that cell, also when one was being typed in.
    await shell().keyboard.press('Alt+Home');
    await expect(desk()).toHaveCount(0);
    await expect(shell().getByRole('grid')).toBeFocused();
    await shell().keyboard.press('ArrowDown');
    await shell().keyboard.type('Oak');
    await shell().keyboard.press('Alt+Home');
    await expect(desk()).toBeVisible();
    await shell().keyboard.press('Alt+Home');
    await expect(shell().getByRole('grid')).toBeFocused();
    await expect(shell().getByRole('gridcell', { name: 'C4', exact: true })).toHaveText('Oak');
  });
  // Settings lies over the sheet: the key goes to the Desk and back to Settings, and closing it is back in the sheet.
  await test.step('Settings and back', async () => {
    const sections = shell().getByRole('navigation', { name: 'Settings sections' });
    await shell().keyboard.press('Control+,');
    await sections.getByRole('button', { name: 'What Mobius can do', exact: true }).click({ timeout: 10_000 });
    await shell().keyboard.press('Alt+Home');
    await expect(desk()).toBeVisible();
    await expect(sections).toHaveCount(0);
    await shell().keyboard.press('Alt+Home');
    await expect(sections.getByRole('button', { name: 'What Mobius can do', exact: true })).toHaveAttribute('aria-current', /./);
    await shell().keyboard.press('Escape');
    await expect(sections).toHaveCount(0);
    await expect(shell().getByRole('gridcell', { name: 'C4', exact: true })).toBeVisible();
  });
});

test('every app that keeps files opens on the space’s own thing, and on nothing of another space’s', async () => {
  test.setTimeout(300_000);
  const dot = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
  const json = (at: string, what: unknown) => put(at, JSON.stringify(what));
  for (const name of ['Juniper', 'Maple']) {
    put(`photos/${name}/${name} photo.png`, '');
    fs.writeFileSync(path.join(userData, `workspace/photos/${name}/${name} photo.png`), dot);
    json(`studio/Songs/${name} song.json`, { version: 1, bpm: 96, bars: 4, tracks: [] });
    json(`cad/Parts/${name} part.json`, { version: 1, shapes: [{ id: 's1', name: 'Plate', kind: 'box', size: [60, 40, 4], at: [0, 0, 0] }] });
    json(`scene/Scenes/${name} scene.json`, { version: 1, objects: [] });
    json(`designs/Designs/${name} design.json`, { version: 1, pages: [{ id: 'p1', width: 400, height: 300, items: [] }] });
    json(`boards/Boards/${name} board.json`, { version: 1, items: [] });
    json(`views/Views/${name} view.json`, { version: 1, tiles: [] });
    put(`code/${name} code/readme.md`, `# ${name}\n`);
  }
  await start('about:blank');
  await shell().evaluate(async (picture) => {
    const api = window.mobius.projects!;
    for (const name of ['Juniper Law', 'Maple Homes', 'Alder Cafe']) await api.create(name);
    const listed = await api.list(), all = Array.isArray(listed) ? listed : (listed as { projects: { id: string; name: string }[] }).projects;
    for (const name of ['Juniper', 'Maple']) {
      const id = all.find((p) => p.name.startsWith(name))!.id;
      const add = (app: string, ref: Record<string, string>, label: string) => api.addItem!(id, app, JSON.stringify({ app, ...ref }), label);
      await window.mobius.video!.createProject(`${name} film`);
      await window.mobius.databases!.createList!(`${name} list`);
      await window.mobius.sheets!.createWorkbook(`${name} book`);
      await window.mobius.paint!.save(`${name} picture`, { width: 8, height: 8, merged: picture, thumbnail: picture, layers: [{ name: 'Layer 1', x: 0, y: 0, opacity: 1, visible: true, locked: false, blend: 'source-over', data: picture }] } as never, null);
      await add('photo', { path: `${name}/${name} photo.png` }, `${name} photo`);
      await add('canvas', { path: `${name} picture.ora` }, `${name} picture`);
      await add('video', { project: `${name} film` }, `${name} film`);
      await add('database', { name: `${name} list` }, `${name} list`);
      await add('sheets', { workbook: `${name} book`, sheet: 'Sheet 1' }, `${name} book`);
      await add('code', { project: `${name} code` }, `${name} code`);
      for (const [app, folder, one] of [['studio', 'Songs', 'song'], ['cad', 'Parts', 'part'], ['scene', 'Scenes', 'scene'], ['design', 'Designs', 'design'], ['board', 'Boards', 'board'], ['views', 'Views', 'view']] as const) await add(app, { path: `${folder}/${name} ${one}.json`, title: `${name} ${one}` }, `${name} ${one}`);
    }
  }, dot.toString('base64'));
  await shell().reload();
  await expect(desk()).toBeVisible({ timeout: 15_000 });
  const go = async (space: string) => { await desk().getByRole('button', { name: /^Space: / }).click(); await shell().getByRole('menu', { name: 'Spaces' }).getByText(space).click(); await expect(desk().getByRole('button', { name: `Space: ${space}` })).toBeVisible(); };
  const open = async (app: string) => {
    await shell().keyboard.press('Control+k');
    await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill(app);
    await shell().getByRole('option', { name: new RegExp(`^${app}`) }).first().click();
    await expect(desk()).toHaveCount(0);
  };
  for (const [app, one] of [['Photo', 'photo'], ['Paint', 'picture'], ['Video', 'film'], ['Database', 'list'], ['Sheets', 'book'], ['Code', 'code'], ['Music', 'song'], ['CAD', 'part'], ['3D', 'scene'], ['Design', 'design'], ['Whiteboard', 'board'], ['Dashboards', 'view']] as const) {
    await test.step(app, async () => {
      for (const [space, name] of [['Juniper Law', 'Juniper'], ['Alder Cafe', ''], ['Maple Homes', 'Maple'], ['Juniper Law', 'Juniper']] as const) {
        await go(space);
        if (app === 'Sheets' && !name) {
          // Nothing of the space's to open: the Desk says so, with nothing of the others'.
          await launchApp('Sheets');
          await expect(shelf('Sheets')).toContainText('No workbooks in Alder Cafe yet.');
          await expect(shelf('Sheets')).not.toContainText(/Juniper|Maple/);
          await shell().keyboard.press('Escape');
          await shell().keyboard.press('Escape');
          await expect(shelf('All apps')).toHaveCount(0);
          continue;
        }
        await open(app);
        await shot(`space-${one}-${space.split(' ')[0]}`);
        // The menu says what is showing and lists what else the space has open; the space with nothing in it shows nothing of the others'.
        await shell().getByRole('button', { name: /^(File|Also open)/ }).click();
        const list = shell().getByRole('menu', { name: /^(File|Also open)$/ });
        await expect(list).toBeFocused();
        await expect(list.getByRole('menuitem', { name: `Go to ${space}` })).toBeVisible();
        if (name) await expect(list).toContainText(`${name} ${one}`); else await expect(list.getByText(/Juniper|Maple/)).toHaveCount(0);
        await shell().keyboard.press('Escape');
        await expect(list).toHaveCount(0);
        if (!name && one !== 'photo') await expect(shell().getByText(/Juniper|Maple/).filter({ visible: true })).toHaveCount(0);
        await shell().keyboard.press('Alt+Home');
        await expect(desk().getByRole('button', { name: `Space: ${space}` })).toBeVisible();
      }
    });
  }
});

test('a thing opened from Ctrl+K leaves the space as it is, also where its app last showed another space’s', async () => {
  test.setTimeout(300_000);
  const dot = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
  const json = (at: string, what: unknown) => put(at, JSON.stringify(what));
  for (const name of ['Juniper', 'Maple']) {
    put(`photos/${name}/${name} photo.png`, '');
    fs.writeFileSync(path.join(userData, `workspace/photos/${name}/${name} photo.png`), dot);
    json(`studio/Songs/${name} song.json`, { version: 1, bpm: 96, bars: 4, tracks: [] });
    json(`cad/Parts/${name} part.json`, { version: 1, shapes: [{ id: 's1', name: 'Plate', kind: 'box', size: [60, 40, 4], at: [0, 0, 0] }] });
    json(`scene/Scenes/${name} scene.json`, { version: 1, objects: [] });
    json(`designs/Designs/${name} design.json`, { version: 1, pages: [{ id: 'p1', width: 400, height: 300, items: [] }] });
    json(`boards/Boards/${name} board.json`, { version: 1, items: [] });
    json(`views/Views/${name} view.json`, { version: 1, tiles: [] });
    put(`code/${name} code/readme.md`, `# ${name}\n`);
  }
  await start('about:blank');
  await shell().evaluate(async (picture) => {
    const api = window.mobius.projects!;
    for (const name of ['Juniper Law', 'Maple Homes', 'Alder Cafe']) await api.create(name);
    for (const name of ['Juniper', 'Maple']) {
      await window.mobius.video!.createProject(`${name} film`);
      await window.mobius.databases!.createList!(`${name} list`);
      await window.mobius.sheets!.createWorkbook(`${name} book`);
      await window.mobius.paint!.save(`${name} picture`, { width: 8, height: 8, merged: picture, thumbnail: picture, layers: [{ name: 'Layer 1', x: 0, y: 0, opacity: 1, visible: true, locked: false, blend: 'source-over', data: picture }] } as never, null);
    }
  }, dot.toString('base64'));
  await shell().reload();
  await expect(desk()).toBeVisible({ timeout: 15_000 });
  const go = async (space: string) => { await desk().getByRole('button', { name: /^Space: / }).click(); await shell().getByRole('menu', { name: 'Spaces' }).getByText(space).click(); await expect(desk().getByRole('button', { name: `Space: ${space}` })).toBeVisible(); };
  const open = async (app: string) => {
    await shell().keyboard.press('Control+k');
    await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill(app);
    await shell().getByRole('option', { name: new RegExp(`^${app}`) }).first().click();
    await expect(desk()).toHaveCount(0);
  };
  const openThing = async (what: string) => {
    await shell().keyboard.press('Control+k');
    await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill(what);
    await shell().getByRole('option', { name: new RegExp(`^${what}`) }).first().click();
    await expect(desk()).toHaveCount(0);
  };
  // Each app is used once outside any space first, and opens one of its things by itself.
  for (const app of ['Photo', 'Paint', 'Video', 'Database', 'Code', 'Music']) { await open(app); await shell().waitForTimeout(400); await shell().keyboard.press('Alt+Home'); await expect(desk()).toBeVisible(); }
  const held = () => shell().evaluate(async () => { const l = await window.mobius.projects!.list(), all = Array.isArray(l) ? l : (l as { projects: { name: string; items?: { label: string }[] }[] }).projects; return Object.fromEntries(all.map((p) => [p.name, (p.items ?? []).map((i) => i.label).sort()])); });
  for (const one of ['photo', 'picture', 'film', 'list', 'code', 'song', 'part', 'book', 'design', 'board']) {
    await test.step(one, async () => {
      for (const [space, name] of [['Juniper Law', 'Juniper'], ['Maple Homes', 'Maple'], ['Juniper Law', 'Juniper'], ['Maple Homes', 'Maple']] as const) {
        await go(space);
        await openThing(`${name} ${one}`);
        // The app comes on screen with what it showed last, then goes to the one chosen. The corner has the space's name; the button before it may go back inside the app first.
        await expect.poll(() => shell().evaluate(() => { const w = JSON.parse(localStorage.getItem('mobius.work.tabs')!) as { tabs: { label: string }[]; active: number }; return w.tabs[w.active]?.label ?? ''; })).toContain(`${name} ${one}`);
        await shell().waitForTimeout(500);
        await expect(shell().locator('.dk-back')).toHaveAccessibleName(space);
        await shell().keyboard.press('Alt+Home');
        await expect(desk().getByRole('button', { name: `Space: ${space}` })).toBeVisible();
      }
      const now = await held();
      expect(now['Juniper Law']!.filter((l) => l.startsWith('Maple'))).toEqual([]);
      expect(now['Maple Homes']!.filter((l) => l.startsWith('Juniper'))).toEqual([]);
    });
  }
});

test('a thing opened in a space stays there when answers are slow, and stepping back out leaves one tab', async () => {
  test.setTimeout(420_000);
  const dot = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
  const names = ['Juniper', 'Maple'] as const;
  put('photos/Trip/note.txt', '');
  for (const name of names) {
    fs.writeFileSync(path.join(userData, `workspace/photos/Trip/${name} photo.png`), dot);
    put(`studio/Songs/${name} song.json`, JSON.stringify({ version: 1, bpm: 96, bars: 4, tracks: [] }));
    put(`code/${name} code/readme.md`, `# ${name}\n`);
    put(`notes/Visits/${name} visit.md`, `${name}\n`);
  }
  await start('about:blank');
  await shell().evaluate(async (picture) => {
    for (const name of ['Juniper Law', 'Maple Homes']) await window.mobius.projects!.create(name);
    for (const name of ['Juniper', 'Maple']) {
      await window.mobius.video!.createProject(`${name} film`);
      await window.mobius.paint!.save(`${name} picture`, { width: 8, height: 8, merged: picture, thumbnail: picture, layers: [{ name: 'Layer 1', x: 0, y: 0, opacity: 1, visible: true, locked: false, blend: 'source-over', data: picture }] } as never, null);
    }
  }, dot.toString('base64'));
  await shell().reload();
  await expect(desk()).toBeVisible({ timeout: 15_000 });
  // Every answer takes a moment, as with large files on a busy computer.
  await shell().evaluate(() => {
    const later = <T,>(got: T) => new Promise<T>((r) => setTimeout(() => r(got), 250));
    const ask = window.fetch.bind(window);
    window.fetch = async (to, how) => { const got = await ask(to, how); return String(to).endsWith('/__ipc/bridge') ? later(got) : got; };
  });
  const go = async (space: string) => { await desk().getByRole('button', { name: /^Space: / }).click(); await shell().getByRole('menu', { name: 'Spaces' }).getByText(space).click(); await expect(desk().getByRole('button', { name: `Space: ${space}` })).toBeVisible(); };
  const tabs = () => shell().evaluate(() => (JSON.parse(localStorage.getItem('mobius.work.tabs')!) as { tabs: { app: string; ref: string; label: string; group?: string }[] }).tabs.map((t) => `${t.app}|${t.label}|${t.ref ? 'thing' : 'app'}|${t.group ?? ''}`));
  const openThing = async (what: string) => {
    await shell().keyboard.press('Control+k');
    await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill(what);
    await shell().getByRole('option', { name: new RegExp(`^${what}`) }).first().click();
    await expect(desk()).toHaveCount(0);
    await shell().waitForTimeout(1500);
  };
  // Each space has a note of its own open first.
  for (const [space, name] of [['Juniper Law', 'Juniper'], ['Maple Homes', 'Maple']] as const) { await go(space); await openThing(`${name} visit`); await shell().keyboard.press('Alt+Home'); }
  for (const one of ['photo', 'picture', 'film', 'song', 'code']) {
    await test.step(one, async () => {
      for (const [space, name] of [['Juniper Law', 'Juniper'], ['Maple Homes', 'Maple'], ['Juniper Law', 'Juniper'], ['Maple Homes', 'Maple']] as const) {
        await go(space);
        await openThing(`${name} ${one}`);
        await expect.soft(shell().locator('.dk-back')).toHaveAccessibleName(space);
        // By Esc, which steps out of the thing first where the app has a list of its own.
        for (let n = 0; n < 4 && !(await desk().isVisible()); n++) { await shell().keyboard.press('Escape'); await shell().waitForTimeout(300); }
        if (!(await desk().isVisible())) await shell().keyboard.press('Alt+Home');
      }
      // Each space has one of the app: the thing, or the list it was left on.
      const app = { photo: 'photo', picture: 'canvas', film: 'video', song: 'studio', code: 'code' }[one], mine = (await tabs()).filter((t) => t.startsWith(`${app}|`));
      expect.soft(mine, JSON.stringify(mine)).toHaveLength(2);
      expect.soft(new Set(mine.map((t) => t.split('|')[3])).size, JSON.stringify(mine)).toBe(2);
    });
  }
});

test('a note Mobius writes from the Desk leaves the Desk as it is, a card pressed under an answer brings the thread along', async () => {
  put('docs/Documents/Build brief.md', '# Build brief\n\nDeposit due by the 14th.\n');
  await model.close();
  model = await startModel([callsTool('files-write', { path: 'notes/Notes/Tent list.md', content: '# Tent list\n\nFour pegs.\n' }), says(['The note is made.']), says(['The deposit, by Friday.'])]);
  await start('about:blank');
  const split = shell().getByRole('separator', { name: /split/i });
  const answer = desk().getByRole('region', { name: 'Your answer' });
  // Docs has been used, so its document is under Carry on.
  await launchApp('Docs');
  await expect(shell().getByRole('textbox', { name: 'Document text' })).toContainText('Deposit due');
  await shell().keyboard.press('Alt+Home');
  await field().fill('Write down what the tent needs');
  await shell().keyboard.press('Enter');
  await answer.getByRole('button', { name: 'Allow once' }).click();
  // Put away while it works, it goes on: what it made waits in one row, its thread's, and not in its app's as well.
  await shell().keyboard.press('Escape');
  await expect(answer).toHaveCount(0);
  await expect(desk().getByRole('button', { name: /^Write down what the tent needs: .*1 change to keep/ })).toBeVisible();
  await expect(desk().getByRole('button', { name: /^Notes: Changed by Mobius/ })).toHaveCount(0);
  expect(fs.existsSync(path.join(userData, 'workspace/notes/Notes/Tent list.md'))).toBe(true);
  // The next question is answered on the Desk too.
  await field().fill('What is due first?');
  await shell().keyboard.press('Enter');
  await expect(answer.getByText('The deposit, by Friday.')).toBeVisible();
  await expect(split).toHaveCount(0);
  // The document's card still shows beside the answer: pressed, it opens with the thread along.
  const card = (await desk().locator('[data-thing="docs/Documents/Build brief.md" i]').first().boundingBox())!, over = (await answer.boundingBox())!;
  const x = card.x + card.width / 2 < over.x || card.x + card.width / 2 > over.x + over.width ? card.x + card.width / 2 : card.x + 8;
  await shot('under-an-answer');
  await shell().mouse.click(x, card.y + card.height / 2 > over.y + over.height ? card.y + card.height / 2 : card.y + 12);
  await expect(desk()).toHaveCount(0);
  await expect(shell().getByRole('textbox', { name: 'Document text' })).toContainText('Deposit due');
  await expect(shell().getByRole('complementary', { name: 'Agent' }).getByText('The deposit, by Friday.')).toBeVisible();
  await shot('came-along');
});

test('what is typed and attached in a thread goes with it to an app, back to its page and past the Desk, and into no other thread', async () => {
  await model.close();
  model = await startModel([callsTool('files-write', { path: 'notes/Notes/Tent list.md', content: '# Tent list\n\nFour pegs.\n' }), says(['The note is made.']), says(['The deposit, by Friday.'])]);
  await start('about:blank');
  const answer = desk().getByRole('region', { name: 'Your answer' });
  await field().fill('Write down what the tent needs');
  await shell().keyboard.press('Enter');
  await answer.getByRole('button', { name: 'Allow once' }).click();
  await expect(answer.getByText('The note is made.')).toBeVisible();
  await answer.getByRole('button', { name: 'Open as a page' }).click();
  const page = desk().getByRole('region', { name: 'Thread', exact: true }), beside = shell().getByRole('complementary', { name: 'Agent' });
  const boxIn = (where: typeof page) => where.getByRole('textbox', { name: 'Message Mobius' });
  const picture = { name: 'tent.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64') };
  await expect(boxIn(page)).toBeFocused();
  await shell().keyboard.type('zq');
  await page.getByLabel('Choose pictures').setInputFiles(picture);
  await expect(page.getByRole('button', { name: 'Remove picture 1' })).toBeVisible();
  // From the page to beside the note.
  await desk().getByRole('complementary', { name: 'In this thread' }).getByRole('button', { name: /^Tent list/ }).first().click();
  await expect(desk()).toHaveCount(0);
  await expect(boxIn(beside)).toHaveValue('zq');
  await expect(beside.getByRole('button', { name: 'Remove picture 1' })).toBeVisible();
  await expect(beside.getByRole('button', { name: 'Remove picture 2' })).toHaveCount(0);
  // To its page again.
  await boxIn(beside).fill('zq and pegs');
  await beside.getByRole('button', { name: 'Open as a page' }).click();
  await expect(boxIn(page)).toHaveValue('zq and pegs');
  await expect(page.getByRole('button', { name: 'Remove picture 1' })).toBeVisible();
  // Another thread has a box of its own.
  await desk().getByRole('button', { name: 'New thread' }).click();
  await field().fill('What is due first?');
  await shell().keyboard.press('Enter');
  await expect(answer.getByText('The deposit, by Friday.')).toBeVisible();
  await expect(boxIn(answer)).toHaveValue('');
  await expect(answer.getByRole('button', { name: 'Remove picture 1' })).toHaveCount(0);
  await answer.getByRole('button', { name: 'Open as a page' }).click();
  await desk().getByRole('button', { name: /: all threads$/ }).click();
  await shell().getByRole('menu', { name: 'Threads' }).getByRole('menuitem', { name: /^Write down what/ }).click();
  await expect(boxIn(page)).toHaveValue('zq and pegs');
  // Closed and started again, the thread's page has the words again.
  await mobius!.close({ keepUserData: true });
  mobius = await launch('about:blank', { userData, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
  await resizeWindow(mobius.app, 1440, 900);
  await expect(desk()).toBeVisible({ timeout: 15_000 });
  const again = desk().getByRole('region', { name: 'Thread', exact: true });
  await expect(boxIn(again)).toHaveValue('zq and pegs', { timeout: 15_000 });
  await desk().getByRole('button', { name: 'Back to Desk' }).click();
  // The thread by its name, chosen in the list: it opens, nothing new is asked. (Enter on the same words asks again.)
  const asked = model.requests.length;
  await field().fill('Write down what the tent');
  await shell().getByRole('option', { name: /^Write down what the tent needs/ }).first().click();
  await expect(boxIn(again)).toHaveValue('zq and pegs', { timeout: 15_000 });
  expect(model.requests.length).toBe(asked);
});

test('a card and its app are one thing on the way in: they start and land in the same place', async () => {
  put('docs/Work/Report.md', '# Report\n\nIt works.\n');
  await start('about:blank');
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Report');
  await shell().getByRole('option', { name: /^Report/ }).first().click();
  await expect(desk()).toHaveCount(0);
  await shell().keyboard.press('Alt+Home');
  await expect(desk()).toBeVisible();
  await shell().waitForTimeout(700);
  await shell().evaluate(() => {
    const w = window as unknown as { apart: number[] };
    w.apart = [];
    const look = () => {
      const card = document.querySelector('.dk-grown'), app = document.querySelector('.stage');
      // Set off together: before that, neither has been drawn in its place.
      if (card?.getAnimations().length && app) { const a = card.getBoundingClientRect(), b = app.getBoundingClientRect(); w.apart.push(Math.max(Math.abs(a.left - b.left), Math.abs(a.top - b.top), Math.abs(a.width - b.width))); }
      requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  });
  await desk().locator('.dk-thing', { hasText: 'Report' }).locator('.dk-card').click();
  await expect(desk()).toHaveCount(0);
  await expect(shell().locator('.dk-grown')).toHaveCount(0);
  const apart = await shell().evaluate(() => (window as unknown as { apart: number[] }).apart);
  expect(apart.length).toBeGreaterThan(2);
  expect(Math.max(...apart)).toBeLessThan(2);
});

test('the window’s own buttons answer the first press with a dialog or Ctrl+K open', async () => {
  put('docs/Documents/Build brief.md', '# Build brief\n\nDeposit due by the 14th.\n');
  await start();
  await launchApp('Tasks');
  await expect(shell().locator('.one-bar')).toBeVisible();
  // What is under the middle of each button is the button, whatever is open over the page.
  const free = () => shell().evaluate(() => [...document.querySelectorAll('.one-bar .window-btn')].map((b) => { const r = b.getBoundingClientRect(); return b.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)); }));
  expect(await free()).toEqual([true, true, true]);
  await shell().keyboard.press('Control+k');
  await expect(shell().locator('.launcher-backdrop')).toBeAttached();
  expect(await free()).toEqual([true, true, true]);
  await shot('strip-launcher');
  // A press on the page still puts it away.
  await shell().mouse.click(20, 500);
  await expect(shell().locator('.launcher-backdrop')).toHaveCount(0);
  // The top edge is one to pull while the window is not maximized.
  await expect(shell().locator('html')).toHaveAttribute('data-top-edge', '');
});

test('a task due today is on the Desk of the space that holds its list, as on the whole Desk', async () => {
  const today = new Date(), day = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  put('tasks/Beds.md', `# Beds\n\n- [ ] Order the slats (due ${day})\n`);
  await start();
  await shell().evaluate(async () => {
    const made = await window.mobius.projects!.create('Alder Cafe');
    if ('id' in made) await window.mobius.projects!.addItem!(made.id, 'tasks', JSON.stringify({ app: 'tasks', list: 'Beds' }), 'Beds');
  });
  await shell().reload();
  await expect(desk()).toBeVisible({ timeout: 15_000 });
  await expect(desk().getByRole('region', { name: 'Today' })).toContainText('Order the slats');
  await desk().getByRole('button', { name: /^Space: / }).click();
  await shell().getByRole('menu', { name: 'Spaces' }).getByText('Alder Cafe').click();
  await desk().getByRole('radio', { name: 'Overview' }).click();
  await expect(desk().getByRole('region', { name: 'Coming up' })).toContainText('Order the slats');
  await shot('due-in-space');
  await desk().getByRole('button', { name: 'Complete Order the slats' }).click();
  await expect(desk().getByRole('region', { name: 'Coming up' })).not.toContainText('Order the slats');
});

test('a change waits on its card and in its app after its thread is put away, and once kept it is gone from both', async () => {
  put('tasks/Round 1.md', '# Round 1\n\n- [ ] Track findings\n- [ ] Count them\n');
  put('docs/Documents/Plan files/Frame 1.svg', '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="120"><rect width="320" height="120" fill="#7480ff"/></svg>');
  put('docs/Documents/Sled.md', '# Sled hire\n\nWhat we do.\n\n![Frame 1.svg](Plan%20files/Frame%201.svg)\n');
  await model.close();
  model = await startModel([callsTool('tasks-update', { list: 'Round 1', task: 'Track findings', done: true }), says(['Ticked it off.'])]);
  await start();
  for (const [name, app, words] of [['Sled hire', 'docs', 'What we do.'], ['Round 1', 'tasks', 'Count them']] as const) {
    await field().fill(name);
    await desk().getByRole('option', { name: new RegExp(`^${name}`) }).first().click();
    await expect(shell().locator('.app')).toHaveAttribute('data-app', app);
    await expect(shell().getByText(words).first()).toBeVisible();
    await shell().keyboard.press('Alt+Home');
    await expect(desk()).toBeVisible();
  }
  await desk().getByRole('button', { name: 'Open', exact: true }).or(desk().getByRole('radio', { name: 'Open', exact: true })).first().click();
  const card = (name: string) => desk().getByRole('list', { name: 'Open in Desk' }).getByRole('listitem').filter({ hasText: name });
  // A page's card has its picture, and not the code for it.
  await expect(card('Sled hire').locator('.files-recent-page img')).toBeVisible();
  await expect(card('Sled hire')).not.toContainText('![');
  await expect(card('Round 1')).not.toContainText('Needs you');
  await field().fill('Tick off Track findings in Round 1');
  await field().press('Enter');
  await desk().getByRole('button', { name: 'Allow once' }).click();
  await expect(desk().getByText('Ticked it off.')).toBeVisible({ timeout: 20_000 });
  await desk().getByRole('button', { name: 'Open as a page' }).click();
  await expect(desk().getByRole('complementary', { name: 'In this thread' })).toContainText('Round 1');
  await shot('waits-thread');
  // The thread is put away, its change is not.
  await shell().keyboard.press('Alt+Home');
  await expect(card('Round 1')).toContainText('Needs you');
  await shot('waits');
  // Its name opens it as well.
  await card('Round 1').locator('.dk-name > span').first().click();
  const said = shell().locator('.tasks-page .note-review');
  await expect(said).toContainText('Mobius ticked off “Track findings” in its last turn.');
  await shot('waits-tasks');
  await shell().keyboard.press('Alt+Home');
  await expect(card('Round 1')).toContainText('Needs you');
  // Mobius is started again, as after an update: it waits all the same, on its card and under Needs you.
  await mobius!.close({ keepUserData: true });
  await start();
  const view = (name: string) => desk().getByRole('radio', { name, exact: true }).click();
  const needs = desk().getByRole('region', { name: 'Needs you' }), row = needs.getByRole('button', { name: 'Round 1: 1 change to keep' });
  await view('Overview');
  await expect(row).toBeVisible();
  await shot('waits-restarted');
  await expect(desk().getByRole('button', { name: 'All apps', exact: true }).locator('.dk-dot')).toBeVisible();
  await view('Open');
  await expect(card('Round 1')).toContainText('Needs you');
  // The Desk of the space that holds it lists it as well, and the list of spaces counts it.
  await shell().evaluate(async () => {
    const made = await window.mobius.projects!.create('Alder Cafe');
    if ('id' in made) await window.mobius.projects!.addItem!(made.id, 'tasks', JSON.stringify({ app: 'tasks', list: 'Round 1' }), 'Round 1');
  });
  await shell().reload();
  await expect(desk()).toBeVisible({ timeout: 15_000 });
  await desk().getByRole('button', { name: /^Space: / }).click();
  await expect(shell().getByRole('menu', { name: 'Spaces' })).toContainText(/Alder Cafe\s*1 needs you/);
  await shell().getByRole('menu', { name: 'Spaces' }).getByText('Alder Cafe').click();
  await expect(desk().getByRole('button', { name: 'Space: Alder Cafe' })).toBeVisible();
  await view('Overview');
  await expect(row).toBeVisible();
  await shot('waits-in-space');
  await row.click();
  const still = shell().locator('.tasks-page .note-review');
  await still.getByRole('button', { name: 'Keep', exact: true }).click();
  await expect(still).toHaveCount(0);
  await shell().keyboard.press('Alt+Home');
  await expect(desk()).toBeVisible();
  await expect(needs).not.toContainText('Round 1');
  await expect(desk().locator('.dk-dot')).toHaveCount(0);
  await view('Open');
  const inSpace = desk().getByRole('list', { name: 'Open in Alder Cafe' }).getByRole('listitem').filter({ hasText: 'Round 1' });
  await expect(inSpace).toBeVisible();
  await expect(inSpace).not.toContainText('Needs you');
  await desk().getByRole('button', { name: /^Space: / }).click();
  await shell().getByRole('menu', { name: 'Spaces' }).getByText('Desk', { exact: true }).click();
  await view('Open');
  // Threads that began alike are told apart by when each was last used.
  await desk().getByRole('button', { name: '1 thread', exact: true }).click();
  await expect(shell().getByRole('menuitem')).toHaveCount(1);
  await expect(shell().getByRole('menuitem')).toContainText(/Just now|min ago/);
  await shot('waits-threads');
});
