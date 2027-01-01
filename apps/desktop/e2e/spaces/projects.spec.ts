import { expect, test, type Locator } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch, startFixture, type Fixture, type Launched, removeTestData, resizeWindow, findBy, goTo, toDesk } from '../harness';
import { callsTool, says, startModel, type ModelFixture, type ModelReply } from '../model-fixture';

let fixture: Fixture;
let model: ModelFixture | undefined;
let mobius: Launched | undefined;
let userData: string;
test.beforeEach(async () => {
  fixture = await startFixture();
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-projects-'));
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
const log = () => shell().getByRole('log', { name: 'Conversation' });

async function start(replies: ModelReply[] = []): Promise<void> {
  model = await startModel(replies);
  mobius = await launch(fixture.origin + '/', { userData, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
  await expect(shell().getByRole('textbox', { name: 'Message Mobius' })).toBeEnabled({ timeout: 15_000 });
}
const desk = (): Locator => shell().getByRole('region', { name: 'The Desk' });
const saved = () => { try { return JSON.parse(fs.readFileSync(path.join(userData, 'projects.json'), 'utf8')) as Array<Record<string, any>>; } catch { return []; } };
const space = (name: string): Locator => desk().getByRole('button', { name: `Space: ${name}` });
/** The Desk, in the space the window is in. */
const home = () => toDesk(shell());
/** A new space, found by its name in Ctrl+K before there is any: the window goes to it. */
async function newSpace(name: string): Promise<void> {
  const launcher = await findBy(shell(), 'New space');
  await launcher.getByRole('option', { name: /^New space/ }).first().click();
  const dialog = shell().getByRole('dialog', { name: 'New space' });
  await dialog.getByRole('textbox', { name: 'Space name' }).fill(name);
  await dialog.getByRole('button', { name: 'Create' }).click();
  await expect(dialog).toHaveCount(0);
  await chooseSpace(name);
}
/** Goes to a space from the list under the Desk's name. */
async function chooseSpace(name: string): Promise<void> {
  await home();
  await desk().getByRole('button', { name: /^Space: / }).click();
  await shell().getByRole('menu', { name: 'Spaces' }).getByText(name, { exact: true }).click();
  await expect(space(name)).toBeVisible();
}
/** What a space can do is in the same list: its settings, its folder in Files, its memory page, and pieces kept with it. */
async function more(name: string, entry: string): Promise<void> {
  await home();
  // A thread open on the Desk lies over the rest of it: put away first, as a person does.
  const thread = desk().locator('.dk-under');
  if (await thread.isVisible()) { await shell().keyboard.press('Escape'); await expect(thread).toHaveCount(0); }
  await space(name).click();
  await shell().getByRole('menu', { name: 'Spaces' }).getByText(entry).click();
}
async function settings(name: string): Promise<Locator> {
  await more(name, 'Space settings…');
  return shell().getByRole('dialog', { name: 'Space settings' });
}
async function setRule(name: string, app: string, level: string): Promise<void> {
  const sheet = await settings(name);
  const change = sheet.getByRole('region', { name: 'Rules for this space' }).getByRole('button', { name: 'Change' });
  if (await change.getAttribute('aria-expanded') !== 'true') await change.click();
  await sheet.getByRole('combobox', { name: `${app} in ${name}` }).selectOption(level);
  await sheet.getByRole('button', { name: 'Close', exact: true }).click();
}
/** Opens a thread as a page, by its first words. */
async function chooseThread(words: string): Promise<void> {
  const launcher = await findBy(shell(), words);
  await launcher.getByRole('option', { name: new RegExp(`^${words}`) }).first().click();
}
/** The space's newest thread is the conversation open. */
async function inThread(): Promise<void> {
  await expect.poll(async () => {
    const threads: string[] = saved()[0]?.threads ?? [];
    const open = await shell().evaluate(() => window.localStorage.getItem('mobius.conversation'));
    return threads.length > 0 && threads.at(-1) === open;
  }).toBe(true);
}
/** What is asked on the Desk of a space is a thread of the space's. */
async function askHere(text: string): Promise<void> {
  await home();
  await desk().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill(text);
  await shell().keyboard.press('Enter');
}
async function say(text: string): Promise<void> {
  const composer = shell().getByRole('textbox', { name: 'Message Mobius' });
  await composer.fill(text);
  await composer.press('Enter');
}

test('a space is a place: its rules in Space settings, its memory page in Knowledge, its threads and its files', async () => {
  await start();
  await newSpace('Kestrel');
  const sheet = await settings('Kestrel');
  // The rules sit folded in one line until asked for.
  await expect(sheet.getByRole('region', { name: 'Rules for this space' })).toContainText('Every app as in Settings');
  await sheet.getByRole('region', { name: 'Rules for this space' }).getByRole('button', { name: 'Change' }).click();
  await expect(sheet.getByRole('region', { name: 'Rules for this space' })).toContainText('Paying, sending, deleting and commands keep their own, stricter rules.');
  await sheet.getByRole('combobox', { name: 'Docs in Kestrel' }).selectOption('act');
  await expect.poll(() => saved()[0]?.rules).toEqual({ docs: 'act' });
  await sheet.getByRole('button', { name: 'Close', exact: true }).click();
  expect(fs.existsSync(path.join(userData, 'workspace', 'projects', 'Kestrel'))).toBe(true);
  expect(fs.existsSync(path.join(userData, 'workspace', 'wiki', 'Projects', 'Kestrel.md'))).toBe(true);
  await more('Kestrel', 'Open its memory in Notes');
  await expect(shell().getByRole('textbox', { name: 'Document text' })).toBeVisible();
  await home();
  await more('Kestrel', 'Show the folder in Files');
  await expect(shell().getByRole('region', { name: 'Files' }).getByRole('navigation', { name: 'Folder' })).toHaveText('All files › projects › Kestrel');
  await home();
  await askHere('What is this space for?');
  await expect.poll(() => saved()[0]?.threads.length).toBe(1);
});

test('the core counts a space’s rules in its threads only: Act goes ahead there, Ask first asks every time', { tag: '@shell', annotation: { type: 'needs the shell', description: "the browser's own pages and tabs" } }, async () => {
  const change = callsTool('files-write', { path: 'docs/Documents/Plan.md', content: '# Plan\n' });
  await start([
    change, says(['Not written outside.']),
    change, says(['Wrote it in the project.']),
    callsTool('browser-open', { url: fixture.origin + '/second' }), says(['Opened it in the project.']),
    change, says(['Wrote it again.']),
  ]);
  // Outside any project, the usual settings: the change asks.
  await say('write the plan');
  const outside = log().getByRole('group', { name: 'Approval needed: files.write' });
  await expect(outside.getByRole('button', { name: 'Always allow' })).toBeVisible();
  await outside.getByRole('button', { name: 'Decline' }).click();
  await expect(log().locator('.msg.assistant').last()).toHaveText('Not written outside.');

  await newSpace('Kestrel');
  await setRule('Kestrel', 'Docs', 'act');
  await setRule('Kestrel', 'Browser', 'act');
  await expect.poll(() => saved()[0]?.rules).toEqual({ browser: 'act', docs: 'act' });
  // In the project, Act: the same change, and opening a page, go ahead without asking.
  await askHere('write the plan here');
  await expect(log().locator('.msg.assistant').last()).toHaveText('Wrote it in the project.');
  await say('open the second page');
  await expect(log().locator('.msg.assistant').last()).toHaveText('Opened it in the project.');
  await expect(log().getByRole('group', { name: /Approval needed/ })).toHaveCount(0);
  expect(fixture.hits).toContain('/second');
  expect(fs.readFileSync(path.join(userData, 'workspace', 'docs', 'Documents', 'Plan.md'), 'utf8')).toBe('# Plan\n');

  // Ask first in the project: the person, every time, and only Allow once answers.
  await home();
  await setRule('Kestrel', 'Docs', 'ask');
  await chooseThread('write the plan here');
  await expect(log().locator('.msg.assistant').last()).toHaveText('Opened it in the project.');
  await say('write it again');
  const card = log().getByRole('group', { name: 'Approval needed: files.write' });
  await expect(card).toBeVisible();
  await expect(card.getByRole('button', { name: 'Always allow' })).toHaveCount(0);
  await card.getByRole('button', { name: 'Allow once' }).click();
  await expect(log().locator('.msg.assistant').last()).toHaveText('Wrote it again.');
});

test('what Mobius learns in a space’s thread waits on its Desk, Keep adds it to its memory, Discard drops it', async () => {
  await start([
    callsTool('memory-remember', { text: 'Builds start on Mondays', category: 'work', source: 'a conversation' }), says(['Noted for the project.']),
    callsTool('memory-remember', { text: 'The venue is in Lisbon', category: 'work', source: 'a conversation' }), says(['Noted that too.']),
  ]);
  await newSpace('Kestrel');
  for (const [ask, reply] of [['remember that builds start on Mondays', 'Noted for the project.'], ['and that the venue is in Lisbon', 'Noted that too.']] as const) {
    if (reply === 'Noted for the project.') { await askHere(ask); await inThread(); } else await say(ask);
    const card = log().getByRole('group', { name: 'Approval needed: memory.remember' });
    // In Ask first (as these tests start), remembering is asked about each time.
    await card.getByRole('button', { name: 'Allow once' }).click();
    await expect(log().locator('.msg.assistant').last()).toHaveText(reply);
  }
  // Not personal memory: it is the space's.
  expect(fs.existsSync(path.join(userData, 'memory.md')) ? fs.readFileSync(path.join(userData, 'memory.md'), 'utf8') : '').not.toContain('Mondays');
  await home();
  // Each waits on the space's Desk: Keep puts it on the space's memory page, Discard drops it.
  await desk().getByRole('button', { name: 'Close', exact: true }).last().click();
  await desk().getByRole('radio', { name: 'Overview' }).click({ force: true });
  const needs = desk().getByRole('region', { name: 'Needs you' });
  await needs.getByRole('button', { name: 'Keep: Builds start on Mondays' }).click();
  await expect(needs.getByRole('button', { name: /Mondays/ })).toHaveCount(0);
  const page = () => fs.readFileSync(path.join(userData, 'workspace', 'wiki', 'Projects', 'Kestrel.md'), 'utf8');
  await expect.poll(page).toContain('- Builds start on Mondays');
  await needs.getByRole('button', { name: 'More for The venue is in Lisbon' }).click();
  await shell().getByRole('menuitem', { name: 'Discard' }).click();
  await expect(needs.getByRole('button', { name: /Lisbon/ })).toHaveCount(0);
  expect(page()).not.toContain('Lisbon');
});

test('a conversation started outside can be moved into a space, and from then on the space’s rules count in it', async () => {
  const change = callsTool('files-write', { path: 'docs/Documents/Plan.md', content: '# Plan\n' });
  await start([says(['Hello.']), change, says(['Wrote it in the project.'])]);
  await say('hello');
  await expect(log().locator('.msg.assistant').last()).toHaveText('Hello.');
  await newSpace('Kestrel');
  await setRule('Kestrel', 'Docs', 'act');
  await chooseThread('hello');
  const menu = () => shell().getByRole('button', { name: 'More for this thread' }).click();
  await menu();
  await shell().getByRole('menuitem', { name: 'Put in Kestrel' }).click();
  await expect.poll(() => saved()[0]?.threads.length).toBe(1);
  await expect(log().locator('.msg.assistant').last()).toHaveText('Hello.');
  await say('write the plan');
  await expect(log().locator('.msg.assistant').last()).toHaveText('Wrote it in the project.');
  await expect(log().getByRole('group', { name: /Approval needed/ })).toHaveCount(0);
  // And out again from the same menu, and the thread is kept.
  await menu();
  await shell().getByRole('menuitem', { name: 'Take out of Kestrel' }).click();
  await expect.poll(() => saved()[0]?.threads).toEqual([]);
  await expect(log().locator('.msg.assistant').last()).toHaveText('Wrote it in the project.');
});

test('a space can be renamed in its settings, and its folder and its memory page follow the name', async () => {
  await start();
  await newSpace('Kestrel');
  const workspace = (...p: string[]) => path.join(userData, 'workspace', ...p);
  fs.writeFileSync(workspace('wiki', 'Projects', 'Kestrel.md'), '# Kestrel\n\n- Builds start on Mondays\n');
  fs.writeFileSync(workspace('projects', 'Kestrel', 'brief.md'), 'brief');
  const sheet = await settings('Kestrel');
  await sheet.getByRole('textbox', { name: 'Space name' }).fill('Kestrel P3');
  await sheet.getByRole('textbox', { name: 'Space name' }).press('Enter');
  await expect.poll(() => saved()[0]?.name).toBe('Kestrel P3');
  await sheet.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(space('Kestrel P3')).toBeVisible();
  await expect.poll(() => fs.existsSync(workspace('projects', 'Kestrel P3', 'brief.md'))).toBe(true);
  expect(fs.existsSync(workspace('projects', 'Kestrel'))).toBe(false);
  expect(fs.readFileSync(workspace('wiki', 'Projects', 'Kestrel P3.md'), 'utf8')).toContain('Builds start on Mondays');
});

test('a bot asked from a space’s thread works in a side thread of its own and reports back into the thread', async () => {
  await start([says(['Hi.']), says(['Three venues: Casa A, Quinta B and Palácio C.'])]);
  await shell().evaluate(() => (window as unknown as { mobius: { bots: { create(d: { name: string; instructions: string; model: string }): Promise<unknown> } } }).mobius.bots.create({ name: 'Research', instructions: 'Find things out.', model: '' }));
  await newSpace('Kestrel');
  await askHere('hi');
  await inThread();
  await expect(log().locator('.msg.assistant').last()).toHaveText('Hi.');
  const sides = shell().getByRole('region', { name: 'Side threads' }).first();
  await sides.getByRole('combobox', { name: 'Agent' }).selectOption({ label: 'Research' });
  await sides.getByRole('textbox', { name: 'Ask an agent' }).fill('Find three venues in Lisbon');
  await sides.getByRole('textbox', { name: 'Ask an agent' }).press('Enter');
  const report = sides.getByRole('group', { name: 'From Research' });
  await expect(report).toContainText('From Research · “Find three venues in Lisbon”');
  await expect(report).toContainText('Three venues: Casa A, Quinta B and Palácio C.');
  // The side thread is the space's too, under the thread it was asked from.
  const project = JSON.parse(fs.readFileSync(path.join(userData, 'projects.json'), 'utf8'))[0];
  expect(project.sides).toHaveLength(1);
  expect(project.sides[0].parent).toBe(project.threads[0]);
});

test('deleting a space keeps its threads, its folder and its memory page', async () => {
  await start();
  await newSpace('Kestrel');
  const workspace = (...p: string[]) => path.join(userData, 'workspace', ...p);
  fs.mkdirSync(workspace('wiki', 'Projects'), { recursive: true });
  fs.writeFileSync(workspace('wiki', 'Projects', 'Kestrel.md'), '# Kestrel\n\n- Builds start on Mondays\n');
  fs.writeFileSync(workspace('projects', 'Kestrel', 'brief.md'), 'brief');
  // Space settings asks first, and Cancel keeps it.
  let sheet = await settings('Kestrel');
  await sheet.getByRole('button', { name: 'Delete space…' }).click();
  const check = shell().getByRole('alertdialog', { name: 'Delete Kestrel?' });
  await expect(check).toContainText('stay where they are');
  await check.getByRole('button', { name: 'Cancel' }).click();
  await expect(check).toHaveCount(0);
  await shell().getByRole('dialog', { name: 'Space settings' }).getByRole('button', { name: 'Close', exact: true }).click();
  expect(saved().map((p) => p.name)).toEqual(['Kestrel']);
  sheet = await settings('Kestrel');
  await sheet.getByRole('button', { name: 'Delete space…' }).click();
  await shell().getByRole('alertdialog', { name: 'Delete Kestrel?' }).getByRole('button', { name: 'Delete space' }).click();
  await expect(space('Kestrel')).toHaveCount(0);
  await expect.poll(saved).toEqual([]);
  expect(fs.readFileSync(workspace('projects', 'Kestrel', 'brief.md'), 'utf8')).toBe('brief');
  expect(fs.readFileSync(workspace('wiki', 'Projects', 'Kestrel.md'), 'utf8')).toContain('Builds start on Mondays');
});

test('a space keeps the pieces beside it, and brings them back', async () => {
  await start();
  // A list beside the work.
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Tasks');
  await shell().keyboard.press('Enter');
  await shell().getByRole('button', { name: 'More for Inbox' }).click();
  await shell().getByRole('menuitem', { name: 'Show beside' }).click();
  const piece = shell().getByRole('region', { name: 'Inbox, from Tasks' });
  await expect(piece).toBeVisible();
  await newSpace('Harbour');
  await more('Harbour', 'Keep what’s beside with this space');
  // Put away, it comes back when the space does.
  await goTo(shell(), 'Calendar');
  await piece.getByRole('button', { name: 'Put away Inbox' }).click();
  await expect(piece).toHaveCount(0);
  await newSpace('Quay');
  await goTo(shell(), 'Calendar');
  await expect(piece).toHaveCount(0);
  await chooseSpace('Harbour');
  await goTo(shell(), 'Calendar');
  await expect(piece).toBeVisible();
  // Forgotten, it stays away.
  await piece.getByRole('button', { name: 'Put away Inbox' }).click();
  await more('Harbour', 'Forget its piece');
  await chooseSpace('Quay');
  await chooseSpace('Harbour');
  await goTo(shell(), 'Calendar');
  await expect(piece).toHaveCount(0);
});

test('asked to, Mobius reads the projects and changes one: its status, its target and its milestones', async () => {
  const day = (offset: number) => { const d = new Date(); d.setDate(d.getDate() + offset); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  await start([
    callsTool('projects-list', {}),
    callsTool('projects-update', { project: 'offsite', status: 'in progress', target: day(30), milestones: [{ name: 'venue booked', done: true }, { name: 'Agenda sent', target: day(14) }] }),
    says(['The offsite is in progress: the venue is ticked off and the agenda is due in two weeks.']),
  ]);
  await newSpace('Offsite');
  const id = saved()[0]!.id as string;
  await shell().evaluate((space) => window.mobius.projects!.addMilestone!(space, 'Venue booked'), id);
  await expect.poll(() => saved()[0]?.milestones?.[0]?.name).toBe('Venue booked');

  await askHere('The venue is booked and we have started on the offsite. Agenda goes out in two weeks, done in a month.');
  // Reading and changing projects ask as reading and changing tasks do.
  await expect(shell().getByRole('group', { name: 'Approval needed: projects.list' })).toContainText('Mobius wants to read your projects.');
  await shell().getByRole('button', { name: 'Allow once' }).click();
  await expect(shell().getByRole('group', { name: 'Approval needed: projects.update' })).toContainText('Mobius wants to change the project “offsite”.');
  await shell().getByRole('button', { name: 'Allow once' }).click();
  await expect(log().locator('.msg.assistant').last()).toContainText('The offsite is in progress');
  // What Mobius read was the space as it is saved.
  const read = (model!.requests[1]!.messages as Array<{ role: string; content: string }>).findLast((m) => m.role === 'tool')!.content;
  expect(read).toContain('Offsite');
  expect(read).toContain('Venue booked');
  // The space follows at once.
  await expect.poll(() => saved()[0]?.status).toBe('started');
  expect(saved()[0]?.target).toBe(day(30));
  expect(saved()[0]?.milestones).toMatchObject([{ name: 'Venue booked', done: true }, { name: 'Agenda sent', target: day(14) }]);
});

test('a space’s goal is at the head of its Tasks list: status, day, progress and milestones are set there', async () => {
  fs.mkdirSync(path.join(userData, 'workspace', 'tasks'), { recursive: true });
  fs.writeFileSync(path.join(userData, 'workspace', 'tasks', 'Offsite.md'), '- [x] Book the venue\n- [ ] Send the agenda\n- [ ] Order lunch\n');
  fs.writeFileSync(path.join(userData, 'workspace', 'tasks', 'Errands.md'), '- [ ] Post the parcel\n');
  await start();
  await newSpace('Offsite');
  const sheet = await settings('Offsite');
  await sheet.getByRole('combobox', { name: 'Tasks list' }).selectOption('Offsite');
  await expect.poll(() => saved()[0]?.list).toBe('Offsite');
  if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(300); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'space-settings-tasks-list.png') }); }
  await sheet.getByRole('button', { name: 'Close', exact: true }).click();
  await goTo(shell(), 'Tasks');
  await shell().getByRole('navigation', { name: 'Lists' }).getByRole('button', { name: /^Offsite/ }).click();
  // In Tasks, the list has its space's goal at its head.
  const goal = shell().getByRole('region', { name: 'Goal of Offsite' });
  await expect(goal.getByRole('meter', { name: 'Tasks done' })).toHaveAttribute('aria-valuetext', '1 of 3 done');
  // What the space does not use yet waits under Details, and stays at the head once it is set.
  await expect(goal.getByRole('combobox', { name: 'Status' })).toHaveCount(0);
  await goal.getByRole('button', { name: 'Details' }).click();
  await goal.getByRole('combobox', { name: 'Status' }).selectOption('started');
  await expect.poll(() => saved()[0]?.status).toBe('started');
  await goal.getByLabel(/^Target day/).fill('2030-05-01');
  await expect.poll(() => saved()[0]?.target).toBe('2030-05-01');
  await goal.getByRole('button', { name: 'Add milestone' }).click();
  await goal.getByRole('button', { name: 'Details' }).click();
  await expect(goal.getByRole('combobox', { name: 'Status' })).toBeVisible();
  await goal.getByRole('textbox', { name: 'Milestone name' }).fill('Venue signed');
  await goal.getByRole('textbox', { name: 'Milestone name' }).press('Enter');
  await expect.poll(() => saved()[0]?.milestones?.[0]?.name).toBe('Venue signed');
  await goal.getByRole('checkbox', { name: 'Venue signed reached' }).click();
  await expect.poll(() => saved()[0]?.milestones?.[0]?.done).toBe(true);
  await expect(goal.getByRole('checkbox', { name: 'Venue signed reached' })).toBeChecked();
  if (process.env.MOBIUS_SCREENS) await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'tasks-goal.png') });
  // On the list's timeline, a milestone with a day stands in a row of its own at the top.
  const soon = new Date();
  soon.setDate(soon.getDate() + 5);
  await goal.getByRole('button', { name: 'Add milestone' }).click();
  await goal.getByRole('textbox', { name: 'Milestone name' }).fill('Agenda out');
  await goal.getByLabel('Milestone day').fill(`${soon.getFullYear()}-${String(soon.getMonth() + 1).padStart(2, '0')}-${String(soon.getDate()).padStart(2, '0')}`);
  await goal.getByRole('button', { name: 'Add', exact: true }).click();
  await shell().getByRole('radio', { name: 'Timeline' }).click();
  const timeline = shell().getByRole('region', { name: 'Timeline of Offsite' });
  await expect(timeline.getByRole('heading')).toHaveText(['Milestones', 'No day yet']);
  await expect(timeline.locator('.tl-milestone')).toHaveText(['Agenda out']);
  if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(300); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'tasks-timeline-milestones.png') }); }
  await shell().getByRole('radio', { name: 'List', exact: true }).click();
  // A list that is no space's has no goal.
  await shell().getByRole('button', { name: /^Errands/ }).first().click();
  await expect(shell().getByRole('heading', { level: 1, name: /Errands/ })).toBeVisible();
  await expect(shell().getByRole('region', { name: /^Goal of/ })).toHaveCount(0);
});

test('the rest of a space’s tracking is in Tasks too: priority, start day, an update, and a milestone renamed or deleted', async () => {
  fs.mkdirSync(path.join(userData, 'workspace', 'tasks'), { recursive: true });
  fs.writeFileSync(path.join(userData, 'workspace', 'tasks', 'Offsite.md'), '- [x] Book the venue\n- [ ] Send the agenda\n');
  await start();
  await newSpace('Offsite');
  const sheet = await settings('Offsite');
  await sheet.getByRole('combobox', { name: 'Tasks list' }).selectOption('Offsite');
  await expect.poll(() => saved()[0]?.list).toBe('Offsite');
  await sheet.getByRole('button', { name: 'Close', exact: true }).click();
  await goTo(shell(), 'Tasks');
  await shell().getByRole('navigation', { name: 'Lists' }).getByRole('button', { name: /^Offsite/ }).click();
  const goal = shell().getByRole('region', { name: 'Goal of Offsite' });
  // The head stays one line; the rest opens under Details.
  await expect(goal.getByRole('combobox', { name: 'Priority' })).toHaveCount(0);
  await goal.getByRole('button', { name: 'Details' }).click();
  await goal.getByRole('combobox', { name: 'Priority' }).selectOption('high');
  await expect.poll(() => saved()[0]?.priority).toBe('high');
  await goal.getByLabel('Start day').fill('2030-04-01');
  await expect.poll(() => saved()[0]?.start).toBe('2030-04-01');
  // An update says how it is going, with the tasks done just then.
  await goal.getByRole('button', { name: 'Post update' }).click();
  await goal.getByRole('combobox', { name: 'How it is going' }).selectOption('at_risk');
  await goal.getByRole('textbox', { name: 'Update' }).fill('The venue wants a deposit by Friday.');
  await goal.getByRole('textbox', { name: 'Update' }).press('Enter');
  await expect.poll(() => saved()[0]?.updates?.[0]?.health).toBe('at_risk');
  expect(saved()[0]?.updates[0]).toMatchObject({ text: 'The venue wants a deposit by Friday.', done: 1, total: 2 });
  await expect(goal.locator('.tasks-goal-update')).toContainText('At risk');
  await expect(goal.locator('.tasks-goal-update')).toContainText('deposit by Friday');
  // A second update: the first is listed under it as an earlier one, and its menu deletes it.
  await goal.getByRole('button', { name: 'Post update' }).click();
  await goal.getByRole('textbox', { name: 'Update' }).fill('Deposit paid.');
  await goal.getByRole('textbox', { name: 'Update' }).press('Enter');
  await expect.poll(() => saved()[0]?.updates?.length).toBe(2);
  const earlier = goal.getByRole('list', { name: 'Earlier updates' });
  await expect(earlier).toContainText('deposit by Friday');
  await earlier.getByRole('listitem').first().click({ button: 'right' });
  await shell().getByRole('menu', { name: 'Update' }).getByText('Delete update').click();
  await expect.poll(() => saved()[0]?.updates?.length).toBe(1);
  await expect(earlier).toHaveCount(0);
  // A milestone is renamed and deleted from its own menu.
  await goal.getByRole('button', { name: 'Add milestone' }).click();
  await goal.getByRole('textbox', { name: 'Milestone name' }).fill('Venue signed');
  await goal.getByRole('textbox', { name: 'Milestone name' }).press('Enter');
  await expect.poll(() => saved()[0]?.milestones?.[0]?.name).toBe('Venue signed');
  if (process.env.MOBIUS_SCREENS) await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'tasks-goal-details.png') });
  await goal.getByText('Venue signed').click({ button: 'right' });
  await shell().getByRole('menu', { name: 'Venue signed' }).getByText('Rename').click();
  await goal.getByRole('textbox', { name: 'Milestone name' }).fill('Venue contract signed');
  await goal.getByRole('textbox', { name: 'Milestone name' }).press('Enter');
  await expect.poll(() => saved()[0]?.milestones?.[0]?.name).toBe('Venue contract signed');
  await goal.getByText('Venue contract signed').click({ button: 'right' });
  await shell().getByRole('menu', { name: 'Venue contract signed' }).getByText('Delete milestone').click();
  await expect.poll(() => saved()[0]?.milestones?.length ?? 0).toBe(0);
  // In a window as wide as a laptop's at 175% (1317 px), the head stays one line with the update's health on it, and
  // the goal lines up with the list's title and tasks.
  await goal.getByRole('button', { name: 'Details' }).click();
  await resizeWindow(mobius!.app, 1317, 777);
  const head = goal.locator(':scope > .tasks-goal-line');
  await expect.poll(() => head.evaluate((el) => Math.round(el.getBoundingClientRect().height))).toBeLessThan(40);
  expect(await head.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  // The space's name is not the first thing cut short.
  expect(await goal.locator('.tasks-goal-space').evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  const left = (l: Locator) => l.evaluate((el) => Math.round(el.getBoundingClientRect().left));
  expect(Math.abs((await left(goal)) - (await left(shell().locator('.tasks-title'))))).toBeLessThanOrEqual(1);
  if (process.env.MOBIUS_SCREENS) await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'tasks-goal-narrow.png') });
});
