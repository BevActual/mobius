import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { deskFrom, goTo, goToPlace, launch, removeTestData, resizeWindow, startFixture, type Fixture, type Launched } from '../harness';
import { callsTool, says, startModel, type ModelFixture } from '../model-fixture';

/** Try it both ways: a space's documents, notes and sheets tried another way, seen beside the real ones, and kept. */
let fixture: Fixture;
let model: ModelFixture | undefined;
let mobius: Launched | undefined;
let userData: string;

const put = (p: string, text: string) => { const f = path.join(userData, 'workspace', p); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); };
const kept = (p: string) => fs.readFileSync(path.join(userData, 'workspace', p), 'utf8');
const shell = () => mobius!.shell;
const theme = (name: string) => shell().evaluate(async (theme) => { await (window as unknown as { mobius: { appearance: { set(change: object): Promise<unknown> } } }).mobius.appearance.set({ theme }); }, name);
const screen = async (name: string) => {
  if (!process.env.MOBIUS_SCREENS) return;
  for (const look of ['light', 'dark']) {
    await shell().emulateMedia({ colorScheme: look as 'light' | 'dark' });
    await theme(look);
    await shell().waitForTimeout(500);
    await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, `both-ways-${name}-${look}.png`) });
  }
  await theme('light');
};
const doc = () => shell().locator('.doc-editor').getByRole('textbox', { name: 'Document text' });
const ways = () => shell().getByRole('radiogroup', { name: 'Which way every app shows' });
/** In an app: which way it shows, said beside the way back and changed there. */
async function show(way: string): Promise<void> {
  await shell().getByRole('button', { name: /^Every app shows / }).click();
  await shell().getByRole('menu').locator('[role^=menuitem]').filter({ hasText: way }).click();
  await expect(shell().getByRole('button', { name: `Every app shows “${way}”` })).toBeVisible();
}
/** The words marked in the page as differing from the real one. */
const marked = () => shell().evaluate(() => {
  const marks = (CSS as unknown as { highlights: Map<string, Iterable<Range>> }).highlights.get('mobius-way');
  return marks ? [...marks].map(String) : [];
});

const BRIEF = '# Build brief\n\nThe build runs the week of January 11 at Northfield.\n\nPacks arrive at Dock 2.\n';

test.beforeEach(async () => {
  fixture = await startFixture();
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-ways-'));
  put('docs/Kestrel/Build brief.md', BRIEF);
  put('notes/Kestrel/Supplier notes.md', '# Supplier notes\n\nDeposit due by the 14th.\n');
  put('sheets/P2 budget/Costs.csv', 'Item,Cost\nSled hire,6500\nPacks,48000\nTotal,=B2+B3\n');
  const ref = (app: string, file: string) => ({ id: `i-${app}`, app, ref: JSON.stringify({ app, path: file }), label: path.basename(file, '.md') });
  fs.writeFileSync(path.join(userData, 'projects.json'), JSON.stringify([{ id: 'p1', name: 'Kestrel P2 build', rules: {}, threads: [], items: [
    ref('docs', 'Kestrel/Build brief.md'), ref('notes', 'Kestrel/Supplier notes.md'), { id: 'i-sheets', app: 'sheets', ref: JSON.stringify({ app: 'sheets', workbook: 'P2 budget', sheet: 'Costs' }), label: 'Costs' }] }]));
  // The mode a new person has: Show me first.
  fs.writeFileSync(path.join(userData, 'preferences.json'), JSON.stringify({ agentPrivateUrls: true, setupDone: true, approvalMode: 'propose', morningBrief: false, foresight: 'off' }));
});
test.afterEach(async () => {
  await mobius?.close();
  mobius = undefined;
  await model?.close();
  model = undefined;
  await fixture.close();
  removeTestData(userData);
});

/** Mobius opened on the space's Home, with what the model will do. */
async function begin(steps: Parameters<typeof startModel>[0]): Promise<void> {
  model = await startModel(steps);
  mobius = await launch(fixture.origin + '/', { userData, openMobius: false, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
  await resizeWindow(mobius.app, 1440, 900);
  await shell().evaluate(() => localStorage.setItem('mobius.work.space', 'p1'));
  await shell().reload();
  await shell().waitForSelector('html[data-keys-ready]', { state: 'attached' });
  await goToPlace(shell(), 'Desk');
}
const MARCH = [
  callsTool('ways-start', { name: 'In March' }),
  callsTool('files-edit', { path: 'docs/Kestrel/Build brief.md', old: 'January 11', new: 'March 8' }),
  callsTool('sheets-write', { workbook: 'P2 budget', sheet: 'Costs', cells: { B2: '5200' } }),
  callsTool('ways-compare', { facts: [{ name: 'Cost', planned: '54,500', this: '53,200' }, { name: 'Build week', planned: 'January 11', this: 'March 8' }] }),
  says(['In March it costs 1,300 less.']),
];

/** Asked from the space's menu, as a person does. */
async function ask(answer = 'In March it costs 1,300 less.', words = 'we move the build to March?'): Promise<void> {
  await shell().getByRole('button', { name: 'Space: Kestrel P2 build' }).click();
  await shell().getByRole('menuitem', { name: 'Try it another way…' }).click();
  const box = shell().getByRole('textbox', { name: /Message/ });
  await expect(box).toBeFocused();
  await shell().keyboard.type(words);
  await expect(box).toHaveText(`What if ${words}`).catch(async () => expect(box).toHaveValue(`What if ${words}`));
  await shell().keyboard.press('Enter');
  await expect(shell().getByRole('log', { name: 'Conversation' }).getByText(answer)).toBeVisible({ timeout: 20_000 });
  await goToPlace(shell(), 'Desk');
  await putAway();
}
/** The answer is put away, so what the ways hold is in full view. */
async function putAway(): Promise<void> {
  const said = shell().getByRole('region', { name: 'Your answer' });
  if (await said.isVisible()) await said.getByRole('button', { name: 'Close', exact: true }).click();
}

test('a space is tried another way, seen side by side and in its apps, then kept and put back', async () => {
  test.setTimeout(120_000);
  await begin(MARCH);
  await ask();
  const both = shell().getByRole('region', { name: 'Two ways' });
  await expect(both).toContainText('Nothing real changes until you keep one.');
  await expect(both.getByRole('region', { name: 'In March' })).toContainText('53,200');
  await expect(both.getByRole('region', { name: 'As planned' })).toContainText('54,500');
  await expect(shell().locator('[aria-label="Two ways"] button', { hasText: 'Build brief' })).toContainText('March 8');
  await expect(both.getByRole('button', { name: /P2 budget/ })).toContainText('Total 53,200, 1 more');
  await screen('home');
  // Nothing real has changed.
  expect(kept('docs/Kestrel/Build brief.md')).toBe(BRIEF);
  expect(kept('sheets/P2 budget/Costs.csv')).toContain('6500');

  // A row opens the thing this way, with the words that differ marked.
  await both.getByRole('button', { name: /Build brief/ }).click();
  await expect(doc()).toContainText('the week of March 8 at Northfield');
  await expect(shell().getByRole('button', { name: 'Every app shows “In March”' })).toBeVisible();
  await expect.poll(marked).toEqual(['March 8']);
  await screen('docs');
  // What is typed here is typed this way; the switch shows the real page, as it was.
  await doc().getByText('Packs arrive at Dock 2.').click();
  await shell().keyboard.press('End');
  await shell().keyboard.type(' They wait in storage.');
  await show('As planned');
  await expect(doc()).toContainText('the week of January 11 at Northfield');
  await expect(doc()).not.toContainText('storage');
  await expect.poll(marked).toEqual([]);
  expect(kept('docs/Kestrel/Build brief.md')).toBe(BRIEF);
  // Undo in the real page never brings in the other way's words.
  await doc().getByText('Packs arrive at Dock 2.').click();
  await shell().keyboard.press('Control+z');
  await expect(doc()).toContainText('January 11');
  await expect(doc()).not.toContainText('storage');
  // A real edit made meanwhile stays when the other way is kept.
  await shell().keyboard.press('Control+Home');
  await shell().keyboard.press('End');
  await shell().keyboard.type(' for Kestrel');
  await expect.poll(() => kept('docs/Kestrel/Build brief.md')).toContain('# Build brief for Kestrel');
  await show('In March');
  await expect(doc()).toContainText('They wait in storage.');
  await goTo(shell(), 'Sheets');
  await expect(shell().getByRole('grid')).toContainText('5,200');
  await screen('sheets');

  await goToPlace(shell(), 'Desk');
  await both.getByRole('button', { name: 'Keep March' }).click();
  const dialog = shell().getByRole('dialog', { name: 'Keep March?' });
  await expect(dialog).toContainText('This is what changes for real.');
  await expect(dialog).toContainText('your own later edit stays');
  // The real edit is not said to be a difference this way makes.
  await expect(shell().locator('[aria-label="Two ways"] button', { hasText: 'Build brief' })).toContainText('March 8');
  await screen('keep');
  await expect(shell().getByRole('textbox', { name: /Message/, includeHidden: true })).toHaveValue('');
  await dialog.getByRole('button', { name: 'Not yet' }).click();
  expect(kept('sheets/P2 budget/Costs.csv')).toContain('6500');
  await both.getByRole('button', { name: 'Keep March' }).click();
  await dialog.getByRole('button', { name: 'Keep March' }).click();
  await expect(both).toHaveCount(0);
  await expect(ways()).toHaveCount(0);
  await expect.poll(() => kept('sheets/P2 budget/Costs.csv')).toContain('5200');
  const now = kept('docs/Kestrel/Build brief.md');
  expect(now).toContain('# Build brief for Kestrel');
  expect(now).toContain('March 8');
  expect(now).toContain('They wait in storage.');
  await screen('kept');

  // And back again.
  await shell().getByRole('button', { name: 'Put “As planned” back' }).click();
  await shell().getByRole('dialog', { name: 'Put “As planned” back?' }).getByRole('button', { name: 'Put “As planned” back' }).click();
  await expect.poll(() => kept('sheets/P2 budget/Costs.csv')).toContain('6500');
  expect(kept('docs/Kestrel/Build brief.md')).toContain('January 11');
});

test('from the menu a model that never starts another way changes the copy, and where both changed the same words yours is kept', async () => {
  await begin([
    callsTool('files-edit', { path: 'docs/Kestrel/Build brief.md', old: 'January 11', new: 'March 8' }),
    says(['The brief says March 8 now.']),
  ]);
  await shell().getByRole('button', { name: 'Space: Kestrel P2 build' }).click();
  await shell().getByRole('menuitem', { name: 'Try it another way…' }).click();
  await expect(shell().getByRole('textbox', { name: /Message/ })).toBeFocused();
  await shell().keyboard.type('we move the build to March?');
  const chip = shell().getByRole('list', { name: 'Attached to this message' }).getByText('Nothing real changes');
  await expect(chip).toBeVisible();
  await screen('asked');
  await shell().keyboard.press('Enter');
  await expect(shell().getByRole('log', { name: 'Conversation' }).getByText('The brief says March 8 now.')).toBeVisible({ timeout: 20_000 });
  await expect(chip).toBeHidden();
  expect(kept('docs/Kestrel/Build brief.md')).toBe(BRIEF);
  await goToPlace(shell(), 'Desk');
  await putAway();
  const both = shell().getByRole('region', { name: 'Two ways' });
  await expect(both.getByRole('button', { name: /Build brief/ })).toContainText('March 8');

  // The same words changed for real meanwhile: a quick Keep leaves the person's own.
  put('docs/Kestrel/Build brief.md', BRIEF.replace('January 11', 'January 18'));
  await both.getByRole('button', { name: 'Keep March' }).click();
  const dialog = shell().getByRole('dialog', { name: 'Keep March?' });
  await expect(dialog.getByRole('radio', { name: 'Yours' })).toBeChecked();
  await screen('yours');
  await dialog.getByRole('button', { name: 'Keep March' }).click();
  await expect(dialog).toBeHidden();
  expect(kept('docs/Kestrel/Build brief.md')).toContain('January 18');
});

test('taken off, the chip leaves an ask for a real change', async () => {
  await begin([says(['It would be tight.'])]);
  await shell().getByRole('button', { name: 'Space: Kestrel P2 build' }).click();
  await shell().getByRole('menuitem', { name: 'Try it another way…' }).click();
  await expect(shell().getByRole('textbox', { name: /Message/ })).toBeFocused();
  await shell().keyboard.type('it rains?');
  await shell().getByRole('button', { name: 'Don’t try it another way' }).click();
  await shell().getByRole('textbox', { name: /Message/ }).press('Enter');
  await expect(shell().getByRole('log', { name: 'Conversation' }).getByText('It would be tight.')).toBeVisible({ timeout: 20_000 });
  await goToPlace(shell(), 'Desk');
  await putAway();
  await expect(shell().getByRole('region', { name: 'Two ways' })).toBeHidden();
});

test('keeping things as planned leaves the real files alone, and the other way can be tried again or deleted', async () => {
  await begin(MARCH);
  await ask();
  const both = shell().getByRole('region', { name: 'Two ways' });
  await both.getByRole('button', { name: 'Keep as planned' }).click();
  await expect(both).toHaveCount(0);
  expect(kept('docs/Kestrel/Build brief.md')).toBe(BRIEF);
  await shell().getByRole('button', { name: 'Try it again' }).click();
  await expect(shell().locator('[aria-label="Two ways"] button', { hasText: 'Build brief' })).toContainText('March 8');
  await both.getByRole('button', { name: 'Keep as planned' }).click();
  await shell().getByRole('button', { name: 'Delete “In March”' }).click();
  await expect(shell().getByText('was left for now')).toHaveCount(0);
  expect(kept('docs/Kestrel/Build brief.md')).toBe(BRIEF);
  expect(fs.readdirSync(path.join(userData, 'ways')).filter((f) => f !== 'ways.json')).toEqual([]);
});

test('with the Desk on, a space is tried another way from its name, seen on its Desk and in its apps, and kept', async () => {
  test.setTimeout(120_000);
  deskFrom(userData, true);
  put('wiki/Projects/Kestrel P2 build.md', '# Kestrel P2 build\n\n- Dock 2 opens at six.\n');
  model = await startModel(MARCH);
  mobius = await launch(fixture.origin + '/', { userData, openMobius: false, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
  await resizeWindow(mobius.app, 1440, 900);
  await shell().evaluate(() => localStorage.setItem('mobius.work.space', 'p1'));
  await shell().reload();
  await shell().waitForSelector('html[data-keys-ready]', { state: 'attached' });
  const name = shell().getByRole('button', { name: 'Space: Kestrel P2 build' });
  await shell().keyboard.press('Alt+Home');
  await name.click();
  await shell().getByRole('menuitem', { name: 'Try it another way…' }).click();
  const box = shell().getByRole('textbox', { name: /Message/ });
  await expect(box).toBeFocused();
  await shell().keyboard.type('we move the build to March?');
  await shell().keyboard.press('Enter');
  await expect(shell().getByRole('log', { name: 'Conversation' }).getByText('In March it costs 1,300 less.')).toBeVisible({ timeout: 20_000 });
  await expect(async () => { if (!(await name.isVisible())) await shell().keyboard.press('Alt+Home'); await expect(name).toBeVisible({ timeout: 1000 }); }).toPass();
  await shell().keyboard.press('Escape');

  const both = shell().getByRole('region', { name: 'Two ways' });
  await expect(both.getByRole('region', { name: 'In March' })).toContainText('53,200');
  await expect(ways().getByRole('radio', { name: 'In March' })).toHaveAttribute('aria-checked', 'true');
  await screen('desk');
  await both.getByRole('button', { name: /Build brief/ }).click();
  await expect(doc()).toContainText('the week of March 8 at Northfield');
  await screen('desk-docs');
  // Which one the app shows is said beside the way back, and changed there.
  await shell().getByRole('button', { name: 'Every app shows “In March”' }).click();
  await shell().getByRole('menuitemcheckbox', { name: 'As planned' }).or(shell().getByRole('menuitem', { name: 'As planned' })).or(shell().getByRole('menuitemradio', { name: 'As planned' })).click();
  await expect(doc()).toContainText('the week of January 11 at Northfield');
  await expect(shell().getByRole('button', { name: 'Every app shows “As planned”' })).toBeVisible();
  expect(kept('docs/Kestrel/Build brief.md')).toBe(BRIEF);

  await shell().keyboard.press('Alt+Home');
  await both.getByRole('button', { name: 'Keep March' }).click();
  await shell().getByRole('dialog', { name: 'Keep March?' }).getByRole('button', { name: 'Keep March' }).click();
  await expect(shell().getByRole('button', { name: 'Put “As planned” back' })).toBeVisible();
  await expect(both).toHaveCount(0);
  expect(kept('docs/Kestrel/Build brief.md')).toContain('March 8');
  // Its thread is the space's, and can be taken out of it.
  const threads = () => (JSON.parse(fs.readFileSync(path.join(userData, 'projects.json'), 'utf8')) as { threads: string[] }[])[0]!.threads.length;
  expect(threads()).toBe(1);
  await shell().getByRole('radio', { name: 'Open', exact: true }).click();
  await shell().getByRole('button', { name: '1 thread' }).click();
  await shell().getByRole('menuitem', { name: /What if we move/ }).click();
  await shell().getByRole('button', { name: 'More for this thread' }).click();
  await screen('desk-thread');
  await shell().getByRole('menuitem', { name: 'Take out of Kestrel P2 build' }).click();
  await expect.poll(threads).toBe(0);
  // What the space remembers is under its name too.
  await shell().keyboard.press('Alt+Home');
  await name.click();
  await shell().getByRole('menuitem', { name: 'Open its memory in Notes' }).click();
  await expect(shell().getByText('Dock 2 opens at six.')).toBeVisible();
});

test('a third way is tried beside the two, and keeping one leaves the other to try again', async () => {
  test.setTimeout(120_000);
  await begin([...MARCH,
    callsTool('ways-start', { name: 'Two people', from: 'In March' }),
    callsTool('files-edit', { path: 'notes/Kestrel/Supplier notes.md', old: '14th', new: '2nd' }),
    callsTool('ways-compare', { facts: [{ name: 'Cost', planned: '54,500', this: '41,000' }, { name: 'Build week', planned: 'January 11', this: 'March 8' }] }),
    says(['With two people it costs 13,500 less.'])]);
  await ask();
  await ask('With two people it costs 13,500 less.', 'only two people came as well?');
  await expect(ways().getByRole('radio')).toHaveText(['As planned', 'March', 'Two people']);
  const three = shell().getByRole('region', { name: 'Three ways' });
  await expect(three.getByRole('region', { name: 'As planned' })).toContainText('54,500');
  await expect(three.getByRole('region', { name: 'In March' })).toContainText('53,200');
  await expect(three.getByRole('region', { name: 'Two people' })).toContainText('41,000');
  await expect(three.getByRole('listitem', { name: /Supplier notes/ })).toContainText('In March: As planned');
  await screen('three');
  // It was built on March, and what each changes is its own.
  await three.getByRole('button', { name: /^Two people: / }).first().click();
  await expect(doc()).toContainText('the week of March 8');
  await show('As planned');
  await expect(doc()).toContainText('the week of January 11');
  // Kept while the third shows: the apps go to the real one.
  await show('Two people');
  await goToPlace(shell(), 'Desk');
  await three.getByRole('button', { name: 'Keep March' }).click();
  const dialog = shell().getByRole('dialog', { name: 'Keep March?' });
  await expect(dialog).toContainText('“Two people” is left for now');
  await screen('three-keep');
  await dialog.getByRole('button', { name: 'Keep March' }).click();
  await expect(three).toHaveCount(0);
  await expect(ways()).toHaveCount(0);
  await expect.poll(() => kept('docs/Kestrel/Build brief.md')).toContain('March 8');
  await expect.poll(() => kept('notes/Kestrel/Supplier notes.md')).toContain('14th');
  await expect(shell().getByRole('button', { name: 'Put “As planned” back' })).toBeVisible();
  await screen('three-kept');
  await shell().getByRole('button', { name: 'Try it again' }).click();
  const both = shell().getByRole('region', { name: 'Two ways' });
  // Beside what was kept, as it is now.
  await expect(both.getByRole('region', { name: 'In March' })).toContainText('53,200');
  await expect(both.getByRole('button', { name: /Supplier notes/ })).toBeVisible();
  await expect(both.getByRole('button', { name: /Build brief/ })).toHaveCount(0);
});

const PITCH = '## Open in January\n\n- Four people\n\n---\n\n## Who comes\n\n- Ada\n';
const DESIGN = JSON.stringify({ version: 1, styles: [], frames: [{ id: 'f1', name: 'Home', x: 0, y: 0, w: 390, h: 500, fill: '#ffffff', children: [{ id: 'n1', type: 'text', name: 'Title', x: 24, y: 40, w: 340, h: 40, text: 'Open in January', size: 28, weight: 700, color: '#111111' }] }] });
const IDEAS = JSON.stringify({ version: 1, items: [{ id: 's1', type: 'sticky', x: 0, y: 0, w: 180, h: 180, color: 'yellow', text: 'Order in January' }, { id: 's2', type: 'sticky', x: 220, y: 0, w: 180, h: 180, color: 'blue', text: 'Crew of four' }] });
const TODO = '# Build\n\n- [ ] Order the packs (due 2027-01-14)\n- [ ] Book the hall\n';

test('a deck, a design, a whiteboard and a task list are tried another way too', async () => {
  test.setTimeout(120_000);
  put('slides/Kestrel/Pitch.md', PITCH);
  put('designs/Kestrel/Poster.json', DESIGN);
  put('boards/Kestrel/Ideas.json', IDEAS);
  put('tasks/Build.md', TODO);
  const item = (app: string, file: string) => ({ id: `i-${app}`, app, ref: JSON.stringify({ app, path: `Kestrel/${file}`, title: file.replace(/\..*/, '') }), label: file.replace(/\..*/, '') });
  fs.writeFileSync(path.join(userData, 'projects.json'), JSON.stringify([{ id: 'p1', name: 'Kestrel P2 build', rules: {}, threads: [], list: 'Build', items: [item('slides', 'Pitch.md'), item('design', 'Poster.json'), item('board', 'Ideas.json')] }]));
  await begin([
    callsTool('ways-start', { name: 'In March' }),
    callsTool('files-edit', { path: 'slides/Kestrel/Pitch.md', old: 'January', new: 'March' }),
    callsTool('design-edit', { design: 'Kestrel/Poster', update: [{ id: 'n1', set: { text: 'Open in March' } }] }),
    callsTool('files-edit', { path: 'boards/Kestrel/Ideas.json', old: 'January', new: 'March' }),
    callsTool('tasks-update', { list: 'Build', task: 'Order the packs', due: '2027-03-11' }),
    callsTool('ways-compare', { facts: [{ name: 'Opens', planned: 'January', this: 'March' }] }),
    says(['All four are ready to look at.']),
  ]);
  await ask('All four are ready to look at.');
  const both = shell().getByRole('region', { name: 'Two ways' });
  await expect(both.getByRole('button', { name: /^Pitch ?, Slides/ })).toContainText('Open in March');
  await expect(both.getByRole('button', { name: /^Poster ?, Design/ })).toContainText('Open in March');
  await expect(both.getByRole('button', { name: /^Ideas ?, Whiteboard/ })).toContainText('Order in March');
  await expect(both.getByRole('button', { name: /^Build ?, Tasks/ })).toContainText('due March 11');
  await screen('four-home');
  for (const [file, text] of [['slides/Kestrel/Pitch.md', PITCH], ['designs/Kestrel/Poster.json', DESIGN], ['boards/Kestrel/Ideas.json', IDEAS], ['tasks/Build.md', TODO]] as const) expect(kept(file)).toBe(text);

  const planned = () => show('As planned');
  const march = () => show('In March');
  // Slides: what is typed this way stays this way, and undo in the real deck does not know of it.
  await both.getByRole('button', { name: /^Pitch ?, Slides/ }).click();
  const title = shell().locator('.slides-page').getByRole('textbox', { name: 'Title' });
  await expect(title).toHaveValue('Open in March');
  await title.fill('Open in spring');
  await planned();
  await expect(title).toHaveValue('Open in January');
  await title.press('Control+z');
  await expect(title).toHaveValue('Open in January');
  await march();
  await expect(title).toHaveValue('Open in spring');
  await screen('slides');
  expect(kept('slides/Kestrel/Pitch.md')).toBe(PITCH);

  await goToPlace(shell(), 'Desk');
  await both.getByRole('button', { name: /^Poster ?, Design/ }).click();
  const canvas = shell().getByRole('application', { name: 'Canvas' });
  await expect(canvas).toContainText('Open in March');
  await screen('design');
  await planned();
  await expect(canvas).toContainText('Open in January');
  await march();

  await goToPlace(shell(), 'Desk');
  await both.getByRole('button', { name: /^Ideas ?, Whiteboard/ }).click();
  const board = shell().getByRole('application', { name: 'Whiteboard' });
  await expect(board).toContainText('Order in March');
  await screen('board');
  await planned();
  await expect(board).toContainText('Order in January');

  await march();
  await goToPlace(shell(), 'Desk');
  await both.getByRole('button', { name: /^Build ?, Tasks/ }).click();
  const packs = shell().locator('.tasks-page .task', { hasText: 'Order the packs' });
  await expect(packs).toContainText(/Mar(ch)? 11|11 Mar/);
  await screen('tasks');
  // Ticked off for real while March is tried: both stay when March is kept.
  await planned();
  await expect(packs).toContainText(/Jan(uary)? 14|14 Jan/);
  await shell().locator('.tasks-page .task', { hasText: 'Book the hall' }).getByRole('checkbox').first().click();
  await expect.poll(() => kept('tasks/Build.md')).toContain('[x] Book the hall');

  await goToPlace(shell(), 'Desk');
  await both.getByRole('button', { name: 'Keep March' }).click();
  const dialog = shell().getByRole('dialog', { name: 'Keep March?' });
  await expect(dialog).toContainText('your own later edit stays');
  await screen('four-keep');
  await dialog.getByRole('button', { name: 'Keep March' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(both).toHaveCount(0);
  await expect.poll(() => kept('slides/Kestrel/Pitch.md')).toContain('Open in spring');
  expect(kept('designs/Kestrel/Poster.json')).toContain('Open in March');
  expect(kept('boards/Kestrel/Ideas.json')).toContain('Order in March');
  expect(kept('tasks/Build.md')).toContain('Order the packs (due 2027-03-11)');
  expect(kept('tasks/Build.md')).toContain('[x] Book the hall');
});

const event = (uid: string, title: string, day: string, more: string[] = []) => ['BEGIN:VEVENT', `UID:${uid}`, 'DTSTAMP:20261201T000000Z', `DTSTART:${day}T090000`, `DTEND:${day}T110000`, `SUMMARY:${title}`, ...more, 'END:VEVENT'];
const CALENDAR = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Mobius//Calendar//EN', ...event('e1', 'Unload packs', '20270111'), ...event('e2', 'Fit packs', '20270112'),
  ...event('e3', 'Crash test', '20270114', ['ATTENDEE;CN=Mei Tanaka:mailto:mei@example.com']), ...event('e4', 'Dentist', '20270310'), 'END:VCALENDAR', ''].join('\r\n');

test('events are moved the other way over the real calendar, and whoever must hear of it gets a draft', async () => {
  test.setTimeout(120_000);
  put('calendar/Calendar.ics', CALENDAR);
  const move = (id: string, start: string) => callsTool('calendar-update', { calendar: 'Calendar', id, start: `${start}T09:00`, end: `${start}T11:00` });
  await begin([
    callsTool('ways-start', { name: 'In March' }),
    move('e1', '2027-03-08'), move('e2', '2027-03-09'), move('e3', '2027-03-11'),
    callsTool('mail-draft', { to: 'hello@northfield.example', subject: 'Could we move the sled to March 11?', body: 'Hi,\n\nCould we move the sled to March 11?' }),
    callsTool('ways-compare', { facts: [{ name: 'Build week', planned: 'January 11 to 15', this: 'March 8 to 12' }] }),
    says(['In March it all fits.']),
  ]);
  await ask('In March it all fits.');
  const both = shell().getByRole('region', { name: 'Two ways' });
  const row = both.getByRole('button', { name: /^Calendar ?, Calendar/ });
  await expect(row).toContainText('3 events in January');
  await expect(row).toContainText('3 events in March');
  await screen('events-home');
  expect(kept('calendar/Calendar.ics')).toBe(CALENDAR);

  // The row opens Calendar at March, with what is really on then beside the events moved there.
  await row.click();
  const on = (title: string) => shell().locator('.calendar-page .cal-event', { hasText: title });
  await expect(on('Crash test')).toHaveAttribute('data-way', 'true');
  await expect(on('Dentist')).toBeVisible();
  await expect(on('Dentist')).not.toHaveAttribute('data-way', 'true');
  await screen('events');
  await show('As planned');
  await expect(on('Crash test')).toHaveCount(0);
  await expect(on('Dentist')).toBeVisible();
  await show('In March');
  // Taken out by the person, this way only.
  await on('Fit packs').click({ button: 'right' });
  await shell().getByRole('menuitem', { name: /^Delete/ }).click();
  await expect(on('Fit packs')).toHaveCount(0);
  expect(kept('calendar/Calendar.ics')).toBe(CALENDAR);
  await show('As planned');
  // What could be undone was done the other way.
  await expect(shell().locator('.ui-undo-btn')).toHaveCount(0);

  await goToPlace(shell(), 'Desk');
  await both.getByRole('button', { name: 'Keep March' }).click();
  const dialog = shell().getByRole('dialog', { name: 'Keep March?' });
  await expect(dialog).toContainText('2 events move, 1 goes');
  await expect(dialog).toContainText('Crash test has guests, so an email to them waits in Drafts');
  await expect(dialog).toContainText('An email to hello@northfield.example goes in Drafts');
  await screen('events-keep');
  await dialog.getByRole('button', { name: 'Keep March' }).click();
  await expect(both).toHaveCount(0);
  await expect.poll(() => kept('calendar/Calendar.ics')).toContain('DTSTART:20270311T090000');
  const now = kept('calendar/Calendar.ics');
  expect(now).toContain('DTSTART:20270311T090000');
  expect(now).toContain('DTSTART:20270310T090000');
  expect(now).not.toContain('Fit packs');
  await goTo(shell(), 'Mail');
  await shell().getByRole('button', { name: /^Drafts/ }).first().click();
  await expect(shell().getByText('Could we move the sled to March 11?').first()).toBeVisible();
  await expect(shell().getByText('Crash test moves to March 11').first()).toBeVisible();

  // And back: every event as it was.
  await goToPlace(shell(), 'Desk');
  await shell().getByRole('button', { name: 'Put “As planned” back' }).click();
  await shell().getByRole('dialog', { name: 'Put “As planned” back?' }).getByRole('button', { name: 'Put “As planned” back' }).click();
  // Events are written one after another.
  await expect.poll(() => kept('calendar/Calendar.ics')).toContain('DTSTART:20270114T090000');
  await expect.poll(() => kept('calendar/Calendar.ics')).toContain('DTSTART:20270111T090000');
  expect(kept('calendar/Calendar.ics')).toContain('Fit packs');
});
