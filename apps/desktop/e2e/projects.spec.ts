import { expect, test, type Locator } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch, startFixture, type Fixture, type Launched, removeTestData, resizeWindow } from './harness';
import { callsTool, says, startModel, type ModelFixture, type ModelReply } from './model-fixture';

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
async function openProjects(): Promise<void> {
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Projects');
  // Enter opens the row that is chosen: wait until that is Projects, as a person sees it before pressing.
  await expect(shell().getByRole('option', { name: /^Projects/, selected: true })).toBeVisible();
  await shell().keyboard.press('Enter');
  // Twice on CI (never here) the Projects page was not there after this. Say what the window showed instead, so the
  // cause can be seen rather than a test that times out on a closed page.
  // In a split with the conversation focused, the app chosen opens in the other pane and the conversation stays.
  try {
    await expect(shell().locator('.app[data-app="projects"]').or(shell().getByRole('region', { name: /^(Left|Right) pane: Projects$/ }))).toBeVisible({ timeout: 5_000 });
  } catch {
    const seen = await shell().evaluate(() => ({
      app: document.querySelector('.app')?.getAttribute('data-app'),
      launcherOpen: Boolean(document.querySelector('dialog[open]')),
      query: (document.querySelector('dialog[open] input') as HTMLInputElement | null)?.value,
      focus: document.activeElement?.outerHTML.slice(0, 160),
      regions: [...document.querySelectorAll('section[aria-label], [role="region"][aria-label]')].map((e) => e.getAttribute('aria-label')).slice(0, 20),
    }));
    throw new Error(`Projects did not open: ${JSON.stringify(seen)}`);
  }
}
/** The toolbar's ⋯, where the open project's own commands come first. */
async function openMenu(): Promise<void> {
  await shell().getByRole('menubar', { name: 'App menu' }).getByRole('menuitem', { name: 'Project', exact: true }).click();
}
async function newProject(name: string): Promise<void> {
  await shell().getByRole('button', { name: 'New project' }).first().click();
  await shell().getByRole('textbox', { name: 'Project name' }).fill(name);
  await shell().getByRole('textbox', { name: 'Project name' }).press('Enter');
  await expect(shell().getByRole('region', { name })).toBeVisible();
}
/** The project's newest thread is the conversation open. */
async function inThread(): Promise<void> {
  await expect.poll(async () => {
    const threads: string[] = fs.existsSync(path.join(userData, 'projects.json')) ? JSON.parse(fs.readFileSync(path.join(userData, 'projects.json'), 'utf8'))[0]?.threads ?? [] : [];
    const open = await shell().evaluate(() => window.localStorage.getItem('mobius.conversation'));
    return threads.length > 0 && threads.at(-1) === open;
  }).toBe(true);
}
async function say(text: string): Promise<void> {
  const composer = shell().getByRole('textbox', { name: 'Message Mobius' });
  await composer.fill(text);
  await composer.press('Enter');
}

async function openRules(page: Locator): Promise<void> {
  const change = page.getByRole('region', { name: 'Rules for this project' }).getByRole('button', { name: 'Change' });
  if (await change.getAttribute('aria-expanded') !== 'true') await change.click();
}

test('a project is a place: its rules, its memory page in the Wiki, its threads and its files', async () => {
  await start();
  await openProjects();
  await newProject('Kestrel');
  const page = shell().getByRole('region', { name: 'Kestrel' });
  // The rules sit folded in one line until asked for; the threads and what they made come first.
  await expect(page.getByRole('region', { name: 'Rules for this project' })).toContainText('Every app as in Settings');
  await openRules(page);
  await expect(page.getByRole('region', { name: 'Rules for this project' })).toContainText('Paying, sending, deleting and commands always ask.');
  await page.getByRole('combobox', { name: 'Docs in Kestrel' }).selectOption('act');
  await expect.poll(() => JSON.parse(fs.readFileSync(path.join(userData, 'projects.json'), 'utf8'))[0].rules).toEqual({ docs: 'act' });
  expect(fs.existsSync(path.join(userData, 'workspace', 'projects', 'Kestrel'))).toBe(true);
  expect(fs.existsSync(path.join(userData, 'workspace', 'wiki', 'Projects', 'Kestrel.md'))).toBe(true);
  await page.getByRole('button', { name: 'Open in Knowledge' }).click();
  await expect(shell().getByRole('textbox', { name: 'Document text' })).toBeVisible();
  await openProjects();
  await shell().getByRole('region', { name: 'Kestrel' }).getByRole('button', { name: "Open the project's folder" }).click();
  await expect(shell().getByRole('region', { name: 'Files' }).getByRole('navigation', { name: 'Folder' })).toHaveText('Workspace › projects › Kestrel');
  await openProjects();
  await shell().getByRole('region', { name: 'Kestrel' }).getByRole('button', { name: 'New thread' }).click();
  await expect(shell().getByRole('textbox', { name: 'Message Mobius' })).toBeVisible();
  await expect.poll(() => JSON.parse(fs.readFileSync(path.join(userData, 'projects.json'), 'utf8'))[0].threads.length).toBe(1);
});

test('the core counts a project’s rules in its threads only: Act goes ahead there, Ask first asks every time', { tag: '@shell', annotation: { type: 'needs the shell', description: "the browser's own pages and tabs" } }, async () => {
  const change = callsTool('files-write', { path: 'docs/Plan.md', content: '# Plan\n' });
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

  await openProjects();
  await newProject('Kestrel');
  const page = shell().getByRole('region', { name: 'Kestrel' });
  await openRules(page);
  await page.getByRole('combobox', { name: 'Docs in Kestrel' }).selectOption('act');
  await page.getByRole('combobox', { name: 'Browser in Kestrel' }).selectOption('act');
  await expect.poll(() => JSON.parse(fs.readFileSync(path.join(userData, 'projects.json'), 'utf8'))[0].rules).toEqual({ browser: 'act', docs: 'act' });
  await page.getByRole('button', { name: 'New thread' }).click();
  await expect(log().getByRole('heading', { name: /^Good (morning|afternoon|evening)$/ })).toBeVisible();
  // In the project, Act: the same change, and opening a page, go ahead without asking.
  await say('write the plan here');
  await expect(log().locator('.msg.assistant').last()).toHaveText('Wrote it in the project.');
  await say('open the second page');
  await expect(log().locator('.msg.assistant').last()).toHaveText('Opened it in the project.');
  await expect(log().getByRole('group', { name: /Approval needed/ })).toHaveCount(0);
  expect(fixture.hits).toContain('/second');
  expect(fs.readFileSync(path.join(userData, 'workspace', 'docs', 'Plan.md'), 'utf8')).toBe('# Plan\n');

  // Ask first in the project: the person, every time, and only Allow once answers.
  await openProjects();
  await openRules(shell().getByRole('region', { name: 'Kestrel' }));
  await shell().getByRole('region', { name: 'Kestrel' }).getByRole('combobox', { name: 'Docs in Kestrel' }).selectOption('ask');
  await shell().getByRole('region', { name: 'Kestrel' }).getByRole('navigation', { name: 'Threads' }).or(shell().getByRole('region', { name: 'Kestrel' }).getByRole('list', { name: 'Threads' })).getByRole('button').first().click();
  await expect(log().locator('.msg.assistant').last()).toHaveText('Opened it in the project.');
  await say('write it again');
  const card = log().getByRole('group', { name: 'Approval needed: files.write' });
  await expect(card).toBeVisible();
  await expect(card.getByRole('button', { name: 'Always allow' })).toHaveCount(0);
  await card.getByRole('button', { name: 'Allow once' }).click();
  await expect(log().locator('.msg.assistant').last()).toHaveText('Wrote it again.');
});

test('what Mobius learns in a project thread waits dashed on the project memory, Keep adds it, Discard drops it', async () => {
  await start([
    callsTool('memory-remember', { text: 'Builds start on Mondays', category: 'work', source: 'a conversation' }), says(['Noted for the project.']),
    callsTool('memory-remember', { text: 'The venue is in Lisbon', category: 'work', source: 'a conversation' }), says(['Noted that too.']),
  ]);
  await openProjects();
  await newProject('Kestrel');
  await shell().getByRole('region', { name: 'Kestrel' }).getByRole('button', { name: 'New thread' }).click();
  await inThread();
  for (const [ask, reply] of [['remember that builds start on Mondays', 'Noted for the project.'], ['and that the venue is in Lisbon', 'Noted that too.']] as const) {
    await say(ask);
    const card = log().getByRole('group', { name: 'Approval needed: memory.remember' });
    // In Ask first (as these tests start), remembering is asked about each time.
    await card.getByRole('button', { name: 'Allow once' }).click();
    await expect(log().locator('.msg.assistant').last()).toHaveText(reply);
  }
  // Not personal memory: it is the project's.
  expect(fs.existsSync(path.join(userData, 'memory.md')) ? fs.readFileSync(path.join(userData, 'memory.md'), 'utf8') : '').not.toContain('Mondays');
  await openProjects();
  const memory = shell().getByRole('region', { name: 'Kestrel' }).getByRole('region', { name: 'Project memory' });
  const mondays = memory.getByRole('listitem', { name: 'Builds start on Mondays, proposed by Mobius' });
  await expect(mondays).toHaveAttribute('data-proposed');
  await mondays.getByRole('button', { name: 'Keep' }).click();
  await expect(memory.getByRole('listitem', { name: 'Builds start on Mondays, proposed by Mobius' })).toHaveCount(0);
  await expect(memory.getByRole('list', { name: 'What this project knows' })).toContainText('Builds start on Mondays');
  await expect.poll(() => fs.readFileSync(path.join(userData, 'workspace', 'wiki', 'Projects', 'Kestrel.md'), 'utf8')).toContain('- Builds start on Mondays');
  await memory.getByRole('listitem', { name: 'The venue is in Lisbon, proposed by Mobius' }).getByRole('button', { name: 'Discard' }).click();
  await expect(memory.getByRole('listitem', { name: /Lisbon/ })).toHaveCount(0);
  expect(fs.readFileSync(path.join(userData, 'workspace', 'wiki', 'Projects', 'Kestrel.md'), 'utf8')).not.toContain('Lisbon');
});

test('a conversation started outside can be moved into a project, and from then on the project’s rules count in it', async () => {
  const change = callsTool('files-write', { path: 'docs/Plan.md', content: '# Plan\n' });
  await start([says(['Hello.']), change, says(['Wrote it in the project.'])]);
  await say('hello');
  await expect(log().locator('.msg.assistant').last()).toHaveText('Hello.');
  await openProjects();
  await newProject('Kestrel');
  const page = shell().getByRole('region', { name: 'Kestrel' });
  await openRules(page);
  await page.getByRole('combobox', { name: 'Docs in Kestrel' }).selectOption('act');
  const move = page.getByRole('combobox', { name: 'Move a conversation into Kestrel' });
  await move.selectOption({ label: 'hello' });
  await expect(page.getByRole('list', { name: 'Threads' }).getByRole('button')).toHaveText([/hello/]);
  await expect(move).toHaveCount(0);
  await page.getByRole('list', { name: 'Threads' }).getByRole('button').click();
  await expect(log().locator('.msg.assistant').last()).toHaveText('Hello.');
  await say('write the plan');
  await expect(log().locator('.msg.assistant').last()).toHaveText('Wrote it in the project.');
  await expect(log().getByRole('group', { name: /Approval needed/ })).toHaveCount(0);
  // And out again: the thread's right-click menu takes it out of the project, and the conversation is kept.
  await openProjects();
  const again = shell().getByRole('region', { name: 'Kestrel' });
  await again.getByRole('list', { name: 'Threads' }).getByRole('button', { name: /hello/ }).click({ button: 'right' });
  await shell().getByRole('menuitem', { name: 'Remove from project' }).click();
  await expect(again.getByRole('list', { name: 'Threads' }).getByRole('button')).toHaveCount(0);
  await expect(again.getByRole('combobox', { name: 'Move a conversation into Kestrel' })).toBeVisible();
  expect(JSON.parse(fs.readFileSync(path.join(userData, 'projects.json'), 'utf8'))[0].threads).toEqual([]);
});

test('a project can be renamed, and its folder and its memory page follow the name', async () => {
  await start();
  await openProjects();
  await newProject('Kestrel');
  const workspace = (...p: string[]) => path.join(userData, 'workspace', ...p);
  fs.writeFileSync(workspace('wiki', 'Projects', 'Kestrel.md'), '# Kestrel\n\n- Builds start on Mondays\n');
  fs.writeFileSync(workspace('projects', 'Kestrel', 'brief.md'), 'brief');
  // Rename is in the toolbar's ⋯ (and a sidebar row's right-click menu, F2 and a double-click).
  await openMenu();
  await shell().getByRole('menuitem', { name: 'Rename…' }).click();
  const field = shell().getByRole('region', { name: 'Kestrel' }).getByRole('textbox', { name: 'Project name' });
  await field.fill('Kestrel P3');
  await field.press('Enter');
  const page = shell().getByRole('region', { name: 'Kestrel P3' });
  await expect(page).toBeVisible();
  await expect(shell().getByRole('navigation', { name: 'Projects' }).getByRole('list').getByRole('button')).toHaveText(['Kestrel P3']);
  expect(fs.readFileSync(workspace('projects', 'Kestrel P3', 'brief.md'), 'utf8')).toBe('brief');
  expect(fs.existsSync(workspace('projects', 'Kestrel'))).toBe(false);
  expect(fs.readFileSync(workspace('wiki', 'Projects', 'Kestrel P3.md'), 'utf8')).toContain('Builds start on Mondays');
  await expect(page.getByRole('list', { name: 'What this project knows' })).toContainText('Builds start on Mondays');
  // A double-click on the project in the sidebar renames it too.
  await shell().getByRole('navigation', { name: 'Projects' }).getByRole('button', { name: 'Kestrel P3' }).dblclick();
  await expect(shell().getByRole('region', { name: 'Kestrel P3' }).getByRole('textbox', { name: 'Project name' })).toBeFocused();
  await shell().keyboard.press('Escape');
  await expect(shell().getByRole('region', { name: 'Kestrel P3' }).getByRole('textbox', { name: 'Project name' })).toHaveCount(0);
  // F2 on the focused row, as its menu shows.
  await shell().getByRole('navigation', { name: 'Projects' }).getByRole('button', { name: 'Kestrel P3' }).focus();
  await shell().keyboard.press('F2');
  await expect(shell().getByRole('region', { name: 'Kestrel P3' }).getByRole('textbox', { name: 'Project name' })).toBeFocused();
  await shell().keyboard.press('Escape');
});

test('a bot asked from a project thread works in a side thread of its own and reports back into the thread', async () => {
  await start([says(['Hi.']), says(['Three venues: Casa A, Quinta B and Palácio C.'])]);
  await shell().evaluate(() => (window as unknown as { mobius: { bots: { create(d: { name: string; instructions: string; model: string }): Promise<unknown> } } }).mobius.bots.create({ name: 'Research', instructions: 'Find things out.', model: '' }));
  await openProjects();
  await newProject('Kestrel');
  await shell().getByRole('region', { name: 'Kestrel' }).getByRole('button', { name: 'New thread' }).click();
  await inThread();
  await say('hi');
  await expect(log().locator('.msg.assistant').last()).toHaveText('Hi.');
  const sides = shell().getByRole('region', { name: 'Side threads' }).first();
  await sides.getByRole('combobox', { name: 'Agent' }).selectOption({ label: 'Research' });
  await sides.getByRole('textbox', { name: 'Ask an agent' }).fill('Find three venues in Lisbon');
  await sides.getByRole('textbox', { name: 'Ask an agent' }).press('Enter');
  const report = sides.getByRole('group', { name: 'From Research' });
  await expect(report).toContainText('From Research · “Find three venues in Lisbon”');
  await expect(report).toContainText('Three venues: Casa A, Quinta B and Palácio C.');
  // The side thread is the project's too, under the thread it was asked from.
  const project = JSON.parse(fs.readFileSync(path.join(userData, 'projects.json'), 'utf8'))[0];
  expect(project.sides).toHaveLength(1);
  expect(project.sides[0].parent).toBe(project.threads[0]);
  await openProjects();
  await expect(shell().getByRole('region', { name: 'Kestrel' }).getByRole('list', { name: 'Threads' })).toContainText('ResearchReported back · Find three venues in Lisbon');
});

test('deleting a project keeps its threads, its folder and its memory page', async () => {
  await start();
  await openProjects();
  await newProject('Kestrel');
  const workspace = (...p: string[]) => path.join(userData, 'workspace', ...p);
  fs.mkdirSync(workspace('wiki', 'Projects'), { recursive: true });
  fs.writeFileSync(workspace('wiki', 'Projects', 'Kestrel.md'), '# Kestrel\n\n- Builds start on Mondays\n');
  fs.writeFileSync(workspace('projects', 'Kestrel', 'brief.md'), 'brief');
  // From the sidebar row's menu: the page asks first, and Cancel keeps it.
  await shell().getByRole('navigation', { name: 'Projects' }).getByRole('button', { name: 'Kestrel' }).click({ button: 'right' });
  await shell().getByRole('menuitem', { name: 'Delete project…' }).click();
  const check = shell().getByRole('alertdialog', { name: 'Delete Kestrel?' });
  await expect(check).toContainText('are kept');
  await check.getByRole('button', { name: 'Cancel' }).click();
  await expect(check).toHaveCount(0);
  await expect(shell().getByRole('navigation', { name: 'Projects' }).getByRole('list').getByRole('button')).toHaveText(['Kestrel']);
  // From the toolbar's ⋯, and this time Delete.
  await openMenu();
  await shell().getByRole('menuitem', { name: 'Delete project…' }).click();
  await shell().getByRole('alertdialog', { name: 'Delete Kestrel?' }).getByRole('button', { name: 'Delete' }).click();
  await expect(shell().getByRole('navigation', { name: 'Projects' }).getByRole('list').getByRole('button')).toHaveCount(0);
  await expect(shell().getByText('No projects yet', { exact: true })).toBeVisible();
  expect(fs.readFileSync(workspace('projects', 'Kestrel', 'brief.md'), 'utf8')).toBe('brief');
  expect(fs.readFileSync(workspace('wiki', 'Projects', 'Kestrel.md'), 'utf8')).toContain('Builds start on Mondays');
});

test('a project has a status, a target day and its progress from a Tasks list, as Linear’s projects', async () => {
  fs.mkdirSync(path.join(userData, 'workspace', 'tasks'), { recursive: true });
  fs.writeFileSync(path.join(userData, 'workspace', 'tasks', 'Offsite.md'), '- [x] Book the venue\n- [ ] Send the agenda\n- [ ] Order lunch\n');
  await start();
  await openProjects();
  await newProject('Offsite');
  const page = shell().getByRole('region', { name: 'Offsite' });
  const saved = () => JSON.parse(fs.readFileSync(path.join(userData, 'projects.json'), 'utf8'))[0];
  await page.getByRole('button', { name: 'Status: No status' }).click();
  await shell().getByRole('menuitemcheckbox', { name: 'In progress' }).click();
  await expect(page.getByRole('button', { name: 'Status: In progress' })).toBeVisible();
  await expect.poll(() => saved().status).toBe('started');
  // The panel groups projects by status once one has one, as Linear's list.
  await expect(shell().getByRole('navigation', { name: 'Projects' })).toContainText('In progress');
  await page.getByLabel('Target day').fill('2030-05-01');
  await expect.poll(() => saved().target).toBe('2030-05-01');
  await expect(page.getByRole('group', { name: 'Project details' })).toContainText('May 1, 2030');
  await page.getByRole('button', { name: 'Link a task list' }).click();
  await shell().getByRole('menuitem', { name: 'Offsite' }).click();
  await expect.poll(() => saved().list).toBe('Offsite');
  await expect(page.getByRole('meter', { name: 'Progress' })).toHaveAttribute('aria-valuetext', '1 of 3 tasks done');
  await expect(page.getByRole('group', { name: 'Project details' })).toContainText('1 of 3 done · 33%');
  await page.getByRole('button', { name: 'Clear the target day' }).click();
  await expect.poll(() => saved().target).toBeUndefined();
  // The list opens in Tasks.
  await page.getByRole('button', { name: 'Offsite', exact: true }).click();
  await expect(shell().locator('.app[data-app="tasks"]').or(shell().getByRole('region', { name: /Tasks$/ }))).toBeVisible();
});

test('a project update says its health, Mobius can draft one, and the next says what changed since, as Linear’s', async () => {
  await start([says(['At risk\n', 'Catering is late; the venue is booked.'])]);
  await openProjects();
  await newProject('Offsite');
  const page = shell().getByRole('region', { name: 'Offsite' });
  const updates = page.getByRole('region', { name: 'Project updates' });
  const saved = () => JSON.parse(fs.readFileSync(path.join(userData, 'projects.json'), 'utf8'))[0];
  await page.getByRole('button', { name: 'Status: No status' }).click();
  await shell().getByRole('menuitemcheckbox', { name: 'In progress' }).click();
  // Work in progress with no update is due one.
  await expect(updates.getByRole('status')).toHaveText('No update yet. Say how this is going.');
  await updates.getByRole('button', { name: 'Write an update' }).click();
  // Mobius drafts it, dashed, with its health; Keep and edit puts it in the update to change before posting.
  await updates.getByRole('button', { name: 'Write with Mobius' }).click();
  const draft = updates.getByRole('region', { name: 'Update drafted by Mobius' });
  await expect(draft).toContainText('Catering is late; the venue is booked.');
  await expect(draft).toContainText('At risk');
  await draft.getByRole('button', { name: 'Keep and edit' }).click();
  await expect(updates.getByRole('textbox', { name: 'Update' })).toHaveValue('Catering is late; the venue is booked.');
  await expect(updates.getByRole('radio', { name: 'At risk' })).toHaveAttribute('aria-checked', 'true');
  // The draft was asked in a conversation of its own, gone once it is kept: it is not one of the threads to move here.
  await expect(page.getByRole('option', { name: /Write a short project update/ })).toHaveCount(0);
  await updates.getByRole('button', { name: 'Post update' }).click();
  await expect.poll(() => saved().updates?.map((u: { health: string; text: string; status: string }) => [u.health, u.text, u.status])).toEqual([['at_risk', 'Catering is late; the venue is booked.', 'started']]);
  await expect(page.getByRole('group', { name: 'Project details' })).toContainText('At risk');
  await expect(updates.getByRole('status')).toHaveCount(0);
  // The next update adds what changed since the last by itself.
  await page.getByLabel('Target day').fill('2030-05-01');
  await updates.getByRole('button', { name: 'Write an update' }).click();
  await expect(updates.getByRole('list', { name: /changes since the last update/ })).toHaveText('Target day set to May 1, 2030');
  // Writing starts in the words (focused on the next frame); then the health is chosen.
  await expect(updates.getByRole('textbox', { name: 'Update' })).toBeFocused();
  // The health is one Tab stop, and the arrows choose (At risk was kept from the last update; Left goes to On track).
  await updates.getByRole('radio', { name: 'At risk' }).focus();
  await shell().keyboard.press('ArrowLeft');
  await expect(updates.getByRole('radio', { name: 'On track' })).toHaveAttribute('aria-checked', 'true');
  await expect(updates.getByRole('radio', { name: 'On track' })).toBeFocused();
  await updates.getByRole('textbox', { name: 'Update' }).fill('Catering signed.');
  await updates.getByRole('textbox', { name: 'Update' }).press('Control+Enter');
  await expect.poll(() => saved().updates?.length).toBe(2);
  const newest = updates.getByRole('article').first();
  await expect(newest).toContainText('On track');
  await expect(newest.getByRole('list', { name: 'Changes since the update before' })).toHaveText('Target day set to May 1, 2030');
  // Earlier updates fold under the latest.
  await expect(updates.getByRole('article')).toHaveCount(1);
  await updates.getByRole('button', { name: 'Show 1 earlier update' }).click();
  await expect(updates.getByRole('article')).toHaveCount(2);
  // An update can be changed or deleted.
  await newest.getByRole('button', { name: 'More for this update' }).click();
  await shell().getByRole('menuitem', { name: 'Edit update' }).click();
  await updates.getByRole('textbox', { name: 'Update' }).fill('Catering signed and paid.');
  await updates.getByRole('button', { name: 'Save' }).click();
  await expect.poll(() => saved().updates[1].text).toBe('Catering signed and paid.');
  await expect(updates.getByRole('article').first()).toContainText('edited');
  await updates.getByRole('article').first().getByRole('button', { name: 'More for this update' }).click();
  await shell().getByRole('menuitem', { name: 'Delete update…' }).click();
  await updates.getByRole('alertdialog', { name: 'Delete this update?' }).getByRole('button', { name: 'Delete' }).click();
  await expect.poll(() => saved().updates.length).toBe(1);
});

test('a project keeps the pieces beside it, and opening it brings them back', async () => {
  await start();
  // A list beside the work.
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Tasks');
  await shell().keyboard.press('Enter');
  await shell().getByRole('button', { name: 'More for Inbox' }).click();
  await shell().getByRole('menuitem', { name: 'Show beside' }).click();
  const piece = shell().getByRole('region', { name: 'Inbox, from Tasks' });
  await expect(piece).toBeVisible();
  await openProjects();
  await newProject('Harbour');
  await openMenu();
  await shell().getByRole('menuitem', { name: 'Keep what’s beside with this project' }).click();
  // Put away, it comes back when the project is opened again.
  await piece.getByRole('button', { name: 'Put away Inbox' }).click();
  await expect(piece).toHaveCount(0);
  await newProject('Quay');
  await expect(piece).toHaveCount(0);
  await shell().getByRole('navigation', { name: 'Projects' }).getByRole('button', { name: 'Harbour' }).click();
  await expect(shell().getByRole('region', { name: 'Harbour' })).toBeVisible();
  await expect(piece).toBeVisible();
  // Forgotten, it stays away.
  await piece.getByRole('button', { name: 'Put away Inbox' }).click();
  await openMenu();
  await shell().getByRole('menuitem', { name: 'Forget its piece' }).click();
  await shell().getByRole('navigation', { name: 'Projects' }).getByRole('button', { name: 'Quay' }).click();
  await shell().getByRole('navigation', { name: 'Projects' }).getByRole('button', { name: 'Harbour' }).click();
  await expect(shell().getByRole('region', { name: 'Harbour' })).toBeVisible();
  await expect(piece).toHaveCount(0);
});

test('a project has a start day, a priority, a description, milestones and links, and every project shows on a timeline', async () => {
  await start();
  await openProjects();
  await newProject('Offsite');
  const page = shell().getByRole('region', { name: 'Offsite' });
  const saved = () => JSON.parse(fs.readFileSync(path.join(userData, 'projects.json'), 'utf8'))[0];
  const shot = async (name: string) => {
    if (!process.env.MOBIUS_SCREENS) return;
    await shell().waitForTimeout(400);
    await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, `projects-${name}.png`) });
  };
  const day = (offset: number) => { const d = new Date(); d.setDate(d.getDate() + offset); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

  // Priority and start day sit with the status and target, as Linear's properties.
  await page.getByRole('button', { name: 'Priority: No priority' }).click();
  await shell().getByRole('menuitemcheckbox', { name: 'High' }).click();
  await expect(page.getByRole('button', { name: 'Priority: High' })).toBeVisible();
  await expect.poll(() => saved().priority).toBe('high');
  await page.getByRole('button', { name: 'Status: No status' }).click();
  await shell().getByRole('menuitemcheckbox', { name: 'In progress' }).click();
  await page.getByLabel('Start day').fill(day(-10));
  await page.getByLabel('Target day').fill(day(20));
  await expect.poll(() => [saved().start, saved().target]).toEqual([day(-10), day(20)]);

  // A description, kept when the field is left.
  const about = page.getByRole('textbox', { name: 'Description' });
  await about.fill('Two days in Sintra for the whole team.\nBudget 8k.');
  await about.blur();
  await expect.poll(() => saved().about).toBe('Two days in Sintra for the whole team.\nBudget 8k.');

  // Milestones: added with a day, ticked when reached, deleted from their menu.
  const milestones = page.getByRole('region', { name: 'Milestones' });
  await milestones.getByRole('button', { name: 'Add milestone' }).click();
  await milestones.getByRole('textbox', { name: 'Milestone name' }).fill('Venue booked');
  await milestones.getByLabel('Milestone day').fill(day(-2));
  await milestones.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(milestones.getByRole('list', { name: 'Milestones' })).toContainText('Venue booked');
  await expect(milestones.getByLabel(/^Day for Venue booked, .*, late$/)).toBeAttached();
  await milestones.getByRole('button', { name: 'Add milestone' }).click();
  await milestones.getByRole('textbox', { name: 'Milestone name' }).fill('Agenda sent');
  await milestones.getByLabel('Milestone day').fill(day(12));
  await milestones.getByRole('textbox', { name: 'Milestone name' }).press('Enter');
  await milestones.getByRole('checkbox', { name: 'Venue booked reached' }).click();
  await expect(milestones.getByRole('checkbox', { name: 'Venue booked reached' })).toBeChecked();
  await expect(milestones.getByRole('heading')).toHaveText('Milestones · 1 of 2 reached');
  await expect.poll(() => saved().milestones.map((m: { name: string; done: boolean }) => [m.name, m.done])).toEqual([['Venue booked', true], ['Agenda sent', false]]);

  // Links: a bare address is taken as https and titled by its site.
  const links = page.getByRole('region', { name: 'Links' });
  await links.getByRole('button', { name: 'Add link' }).click();
  await links.getByRole('textbox', { name: 'Address' }).fill('example.com/offsite-plan');
  await links.getByRole('textbox', { name: 'Address' }).press('Enter');
  await expect(links.getByRole('list', { name: 'Links' })).toContainText('example.com');
  await expect.poll(() => saved().links[0].url).toBe('https://example.com/offsite-plan');
  await shot('page');

  // The timeline: each dated project as a bar from its start to its target, its milestones on it; a click opens it.
  await newProject('Website');
  await shell().getByRole('region', { name: 'Website' }).getByLabel('Target day').fill(day(40));
  await newProject('Someday');
  await shell().getByRole('navigation', { name: 'Projects' }).locator('xpath=..').getByRole('button', { name: 'Timeline' }).click();
  const timeline = shell().getByRole('region', { name: 'Timeline' });
  await expect(timeline.getByRole('list', { name: 'Projects by day' }).getByRole('listitem')).toHaveCount(2);
  await expect(timeline.getByRole('listitem', { name: /^Offsite: / })).toBeVisible();
  await expect(timeline.getByRole('img', { name: /^Milestone Agenda sent, / })).toBeAttached();
  await expect(timeline.getByRole('region', { name: 'Without days' })).toContainText('Someday');
  await shot('timeline');
  await timeline.getByRole('listitem', { name: /^Website: / }).getByRole('button').click();
  await expect(shell().getByRole('region', { name: 'Website' })).toBeVisible();
});

test('a milestone counts the tasks under the heading of its name in the project’s list, and the list’s headings can become milestones', async () => {
  fs.mkdirSync(path.join(userData, 'workspace', 'tasks'), { recursive: true });
  fs.writeFileSync(path.join(userData, 'workspace', 'tasks', 'Offsite.md'), '## Venue booked\n- [x] Shortlist three\n- [x] Visit them\n- [ ] Sign the contract\n\n## Agenda\n- [ ] Draft it\n\n## Travel\n- [ ] Book trains\n');
  await start();
  await openProjects();
  await newProject('Offsite');
  const page = shell().getByRole('region', { name: 'Offsite' });
  const saved = () => JSON.parse(fs.readFileSync(path.join(userData, 'projects.json'), 'utf8'))[0];
  await page.getByRole('button', { name: 'Link a task list' }).click();
  await shell().getByRole('menuitem', { name: 'Offsite' }).click();
  await expect.poll(() => saved().list).toBe('Offsite');

  // One milestone by hand, named as a heading: it counts the tasks under it.
  const group = page.getByRole('region', { name: 'Milestones' });
  await group.getByRole('button', { name: 'Add milestone' }).click();
  await group.getByRole('textbox', { name: 'Milestone name' }).fill('Venue booked');
  await group.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(group.getByRole('meter', { name: 'Tasks for Venue booked' })).toHaveAttribute('aria-valuetext', '2 of 3 tasks done under Venue booked in Offsite');
  await expect(group.getByRole('listitem').filter({ hasText: 'Venue booked' })).toContainText('2/3');

  // The other headings, in one go, in the list's order.
  await group.getByRole('button', { name: 'Add 2 headings from Offsite as milestones' }).click();
  await expect.poll(() => saved().milestones.map((m: { name: string }) => m.name)).toEqual(['Venue booked', 'Agenda', 'Travel']);
  await expect(group.getByRole('button', { name: /headings from Offsite/ })).toHaveCount(0);
  await expect(group.getByRole('meter', { name: 'Tasks for Agenda' })).toHaveAttribute('aria-valuetext', '0 of 1 tasks done under Agenda in Offsite');

  // A task ticked in Tasks moves the count.
  await shell().evaluate(async () => {
    const tasks = (window as unknown as { mobius: { tasks: { read(l: string): Promise<{ tasks: { line: number; text: string }[] }>; update(l: string, line: number, expect: string, change: { done: boolean }): Promise<unknown> } } }).mobius.tasks;
    const t = (await tasks.read('Offsite')).tasks.find((x) => x.text === 'Sign the contract')!;
    await tasks.update('Offsite', t.line, t.text, { done: true });
  });
  await expect(group.getByRole('listitem').filter({ hasText: 'Venue booked' })).toContainText('3/3', { timeout: 10_000 });
  if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(400); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'projects-milestone-tasks.png') }); }
});

test('asked to, Mobius reads the projects and changes one: its status, its target and its milestones', async () => {
  const day = (offset: number) => { const d = new Date(); d.setDate(d.getDate() + offset); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  await start([
    callsTool('projects-list', {}),
    callsTool('projects-update', { project: 'offsite', status: 'in progress', target: day(30), milestones: [{ name: 'venue booked', done: true }, { name: 'Agenda sent', target: day(14) }] }),
    says(['The offsite is in progress: the venue is ticked off and the agenda is due in two weeks.']),
  ]);
  await openProjects();
  await newProject('Offsite');
  const page = shell().getByRole('region', { name: 'Offsite' });
  const milestones = page.getByRole('region', { name: 'Milestones' });
  await milestones.getByRole('button', { name: 'Add milestone' }).click();
  await milestones.getByRole('textbox', { name: 'Milestone name' }).fill('Venue booked');
  await milestones.getByRole('textbox', { name: 'Milestone name' }).press('Enter');
  await expect(milestones.getByRole('list', { name: 'Milestones' })).toContainText('Venue booked');

  await say('The venue is booked and we have started on the offsite. Agenda goes out in two weeks, done in a month.');
  // Reading and changing projects ask as reading and changing tasks do.
  await expect(shell().getByRole('group', { name: 'Approval needed: projects.list' })).toContainText('Mobius wants to read your projects.');
  await shell().getByRole('button', { name: 'Allow once' }).click();
  await expect(shell().getByRole('group', { name: 'Approval needed: projects.update' })).toContainText('Mobius wants to change the project “offsite”.');
  await shell().getByRole('button', { name: 'Allow once' }).click();
  await expect(log().locator('.msg.assistant').last()).toContainText('The offsite is in progress');
  // What Mobius read was the project as the page shows it.
  const read = (model!.requests[1]!.messages as Array<{ role: string; content: string }>).findLast((m) => m.role === 'tool')!.content;
  expect(read).toContain('Offsite');
  expect(read).toContain('Venue booked');
  // The page follows at once.
  await expect(page.getByRole('button', { name: 'Status: In progress' })).toBeVisible();
  await expect(page.getByRole('textbox', { name: /^Target day, / })).toHaveValue(day(30));
  await expect(page.getByRole('textbox', { name: /^Day for Agenda sent, / })).toHaveValue(day(14));
  await expect(milestones.getByRole('checkbox', { name: 'Venue booked reached' })).toBeChecked();
  await expect(milestones.getByRole('heading')).toHaveText('Milestones · 1 of 2 reached');
  if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(400); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'projects-mobius-update.png') }); }
});

test('a project’s goal is at the head of its Tasks list: status, day, progress and milestones are set there', async () => {
  fs.mkdirSync(path.join(userData, 'workspace', 'tasks'), { recursive: true });
  fs.writeFileSync(path.join(userData, 'workspace', 'tasks', 'Offsite.md'), '- [x] Book the venue\n- [ ] Send the agenda\n- [ ] Order lunch\n');
  fs.writeFileSync(path.join(userData, 'workspace', 'tasks', 'Errands.md'), '- [ ] Post the parcel\n');
  await start();
  await openProjects();
  await newProject('Offsite');
  const page = shell().getByRole('region', { name: 'Offsite' });
  const saved = () => JSON.parse(fs.readFileSync(path.join(userData, 'projects.json'), 'utf8'))[0];
  await page.getByRole('button', { name: 'Link a task list' }).click();
  await shell().getByRole('menuitem', { name: 'Offsite' }).click();
  await expect.poll(() => saved().list).toBe('Offsite');
  await page.getByRole('button', { name: 'Offsite', exact: true }).click();
  // In Tasks, the list has its project's goal at its head.
  const goal = shell().getByRole('region', { name: 'Goal of Offsite' });
  await expect(goal.getByRole('meter', { name: 'Tasks done' })).toHaveAttribute('aria-valuetext', '1 of 3 done');
  await goal.getByRole('combobox', { name: 'Status' }).selectOption('started');
  await expect.poll(() => saved().status).toBe('started');
  await goal.getByLabel(/^Target day/).fill('2030-05-01');
  await expect.poll(() => saved().target).toBe('2030-05-01');
  await goal.getByRole('button', { name: 'Add milestone' }).click();
  await goal.getByRole('textbox', { name: 'Milestone name' }).fill('Venue signed');
  await goal.getByRole('textbox', { name: 'Milestone name' }).press('Enter');
  await expect.poll(() => saved().milestones?.[0]?.name).toBe('Venue signed');
  await goal.getByRole('checkbox', { name: 'Venue signed reached' }).click();
  await expect.poll(() => saved().milestones?.[0]?.done).toBe(true);
  await expect(goal.getByRole('checkbox', { name: 'Venue signed reached' })).toBeChecked();
  if (process.env.MOBIUS_SCREENS) await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'tasks-goal.png') });
  // A list that is no project's has no goal.
  await shell().getByRole('button', { name: /^Errands/ }).first().click();
  await expect(shell().getByRole('heading', { level: 1, name: /Errands/ })).toBeVisible();
  await expect(shell().getByRole('region', { name: /^Goal of/ })).toHaveCount(0);
});

test('the rest of a project’s tracking is in Tasks too: priority, start day, an update, and a milestone renamed or deleted', async () => {
  fs.mkdirSync(path.join(userData, 'workspace', 'tasks'), { recursive: true });
  fs.writeFileSync(path.join(userData, 'workspace', 'tasks', 'Offsite.md'), '- [x] Book the venue\n- [ ] Send the agenda\n');
  await start();
  await openProjects();
  await newProject('Offsite');
  const page = shell().getByRole('region', { name: 'Offsite' });
  const saved = () => JSON.parse(fs.readFileSync(path.join(userData, 'projects.json'), 'utf8'))[0];
  await page.getByRole('button', { name: 'Link a task list' }).click();
  await shell().getByRole('menuitem', { name: 'Offsite' }).click();
  await expect.poll(() => saved().list).toBe('Offsite');
  await page.getByRole('button', { name: 'Offsite', exact: true }).click();
  const goal = shell().getByRole('region', { name: 'Goal of Offsite' });
  // The head stays one line; the rest opens under Details.
  await expect(goal.getByRole('combobox', { name: 'Priority' })).toHaveCount(0);
  await goal.getByRole('button', { name: 'Details' }).click();
  await goal.getByRole('combobox', { name: 'Priority' }).selectOption('high');
  await expect.poll(() => saved().priority).toBe('high');
  await goal.getByLabel('Start day').fill('2030-04-01');
  await expect.poll(() => saved().start).toBe('2030-04-01');
  // An update says how it is going, with the tasks done just then.
  await goal.getByRole('button', { name: 'Post update' }).click();
  await goal.getByRole('combobox', { name: 'How it is going' }).selectOption('at_risk');
  await goal.getByRole('textbox', { name: 'Update' }).fill('The venue wants a deposit by Friday.');
  await goal.getByRole('textbox', { name: 'Update' }).press('Enter');
  await expect.poll(() => saved().updates?.[0]?.health).toBe('at_risk');
  expect(saved().updates[0]).toMatchObject({ text: 'The venue wants a deposit by Friday.', done: 1, total: 2 });
  await expect(goal.locator('.tasks-goal-update')).toContainText('At risk');
  await expect(goal.locator('.tasks-goal-update')).toContainText('deposit by Friday');
  // In a window as wide as a laptop's at 175% (1317 px), the head stays one line with the update's health on it, and
  // the goal lines up with the list's title and tasks.
  await goal.getByRole('button', { name: 'Details' }).click();
  await resizeWindow(mobius!.app, 1317, 777);
  const head = goal.locator(':scope > .tasks-goal-line');
  await expect.poll(() => head.evaluate((el) => Math.round(el.getBoundingClientRect().height))).toBeLessThan(40);
  expect(await head.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  const left = (l: Locator) => l.evaluate((el) => Math.round(el.getBoundingClientRect().left));
  expect(Math.abs((await left(goal)) - (await left(shell().locator('.tasks-title'))))).toBeLessThanOrEqual(1);
  if (process.env.MOBIUS_SCREENS) await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'tasks-goal-narrow.png') });
  // A milestone is renamed and deleted from its own menu.
  await goal.getByRole('button', { name: 'Add milestone' }).click();
  await goal.getByRole('textbox', { name: 'Milestone name' }).fill('Venue signed');
  await goal.getByRole('textbox', { name: 'Milestone name' }).press('Enter');
  await expect.poll(() => saved().milestones?.[0]?.name).toBe('Venue signed');
  if (process.env.MOBIUS_SCREENS) await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'tasks-goal-details.png') });
  await goal.getByText('Venue signed').click({ button: 'right' });
  await shell().getByRole('menu', { name: 'Venue signed' }).getByText('Rename').click();
  await goal.getByRole('textbox', { name: 'Milestone name' }).fill('Venue contract signed');
  await goal.getByRole('textbox', { name: 'Milestone name' }).press('Enter');
  await expect.poll(() => saved().milestones?.[0]?.name).toBe('Venue contract signed');
  await goal.getByText('Venue contract signed').click({ button: 'right' });
  await shell().getByRole('menu', { name: 'Venue contract signed' }).getByText('Delete milestone').click();
  await expect.poll(() => saved().milestones?.length ?? 0).toBe(0);
});
