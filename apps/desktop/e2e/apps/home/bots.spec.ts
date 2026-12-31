import { expect, test, type Locator } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { goToPlace, launch, startFixture, type Fixture, type Launched, removeTestData } from '../../harness';
import { says, startModel, type ModelFixture, type ModelReply } from '../../model-fixture';

let fixture: Fixture;
let model: ModelFixture | undefined;
let mobius: Launched | undefined;
let userData: string;
test.beforeEach(async () => {
  fixture = await startFixture();
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-bots-'));
});
test.afterEach(async () => {
  await mobius?.close();
  mobius = undefined;
  await model?.close();
  model = undefined;
  await fixture.close();
  removeTestData(userData);
});

async function start(replies: ModelReply[] = [], system = ''): Promise<void> {
  model = await startModel(replies);
  mobius = await launch(fixture.origin + '/', { userData, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'chat-model', ...(system ? { MOBIUS_AGENT_SYSTEM: system } : {}) } });
  await goToPlace(shell(), 'Desk');
}
const shell = () => mobius!.shell;
const composer = (): Locator => shell().getByRole('textbox', { name: 'Message Mobius' });
const list = (): Locator => shell().getByRole('complementary', { name: 'Threads' });
const log = (): Locator => shell().getByRole('log', { name: 'Conversation' });
const say = async (text: string) => {
  await expect(shell().getByRole('button', { name: 'Stop' })).toHaveCount(0);
  // A bot's new session can open just after the text is typed and start with an empty box: type it again then.
  await expect(async () => {
    if ((await log().locator('.msg.user').filter({ hasText: text }).count()) > 0) return;
    await composer().fill(text);
    await composer().press('Enter');
    await expect(log().locator('.msg.user').filter({ hasText: text })).toHaveCount(1, { timeout: 2000 });
  }).toPass({ timeout: 15_000 });
};
/** The thread in hand on the Desk, with the agent's name over it when it is with one. */
const inHand = (): Locator => shell().getByRole('region', { name: 'Your answer' });
/** Agents is found by its name: your agents at the left, the chosen one's page beside them. */
const openAgents = async () => {
  await goToPlace(shell(), 'Agents');
  await expect(list().getByRole('region', { name: 'Agents' })).toBeVisible();
};
/** Asked on the Desk's own field, with nothing in hand. */
const askDesk = async (text: string) => {
  await goToPlace(shell(), 'Desk');
  if (await inHand().isVisible()) await inHand().getByRole('button', { name: 'Close', exact: true }).click();
  const field = shell().getByRole('region', { name: 'The Desk' }).getByRole('combobox', { name: 'Find apps, pages and commands' });
  await field.fill(text);
  await shell().getByRole('option', { name: /Ask/ }).first().waitFor();
  await field.press('Enter');
  await expect(log().locator('.msg.user')).toContainText([text]);
};
/** An agent's action, from its row's More menu. */
const fromMenu = async (agent: string, item: string) => {
  // A menu still closing would make the More button close it again rather than open it: wait until none is open.
  await expect(shell().getByRole('menu')).toHaveCount(0);
  await list().getByRole('button', { name: `More for ${agent}` }).click();
  await shell().getByRole('menu', { name: agent }).getByRole('menuitem', { name: item }).click();
  // A menu item runs once the menu has closed: wait for that, and for a new session to open empty.
  await expect(shell().getByRole('menu')).toHaveCount(0);
  if (item === 'New session' && agent !== 'Mobius') {
    await expect(inHand()).toContainText(agent);
    await expect(log().locator('.msg')).toHaveCount(0);
  }
};
async function newBot(name: string, instructions = '', modelName = ''): Promise<void> {
  await openAgents();
  await list().getByRole('button', { name: 'New agent' }).click();
  const form = shell().getByRole('form', { name: 'New agent' });
  await form.getByLabel('Name').fill(name);
  await form.getByLabel('Instructions').fill(instructions);
  await form.getByLabel('Model').fill(modelName);
  await form.getByRole('button', { name: 'Create' }).click();
  // The bot's first session opens a moment later, empty: wait for it, so what is said next goes to the bot.
  await expect(form).toHaveCount(0);
  await expect(inHand()).toContainText(name);
  await expect(log().locator('.msg')).toHaveCount(0);
}

test('your agents start with Mobius alone', async () => {
  await start();
  await openAgents();
  const rows = list().getByRole('region', { name: 'Agents' }).getByRole('listitem');
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText('Mobius');
  // Mobius is built in: its menu only starts a session.
  await list().getByRole('button', { name: 'More for Mobius' }).click();
  await expect(shell().getByRole('menu', { name: 'Mobius' }).getByRole('menuitem')).toHaveText(['New session']);
  await shell().keyboard.press('Escape');
  await expect(shell().getByRole('menu')).toHaveCount(0);
});

test('a bot is made, its sessions use its instructions and model, and other sessions do not', async () => {
  await start([says(['bot answer']), says(['plain answer'])], 'Be brief.');
  await newBot('Researcher', 'Always cite sources.', 'research-model');
  // Creating the bot puts you in a new thread with it.
  await say('hello bot');
  await expect(log().locator('.msg.assistant')).toHaveText('bot answer');
  const first = model!.requests.at(-1)!;
  expect(first.model).toBe('research-model');
  expect(JSON.stringify(first.messages)).toContain('Be brief.');
  expect(JSON.stringify(first.messages)).toContain('Always cite sources.');
  // A plain session keeps the usual setup.
  await askDesk('hello plain');
  await expect(log().locator('.msg.assistant')).toHaveText('plain answer');
  const second = model!.requests.at(-1)!;
  expect(second.model).toBe('chat-model');
  expect(JSON.stringify(second.messages)).not.toContain('Always cite sources.');
});

test('an agent’s page has its own runs, and choosing one opens it', async () => {
  await start([says(['one']), says(['two'])]);
  await askDesk('plain question');
  await expect(log().locator('.msg.assistant')).toHaveText('one');
  await newBot('Writer', 'Write well.');
  await say('writer question');
  await expect(log().locator('.msg.assistant')).toHaveText('two');
  await openAgents();
  // An agent's row opens its page, whose Recent runs are its threads; choosing one opens it.
  await list().getByRole('button', { name: /^Mobius/ }).first().click();
  const runs = shell().getByRole('list', { name: 'Sessions with Mobius' });
  await expect(runs).toContainText('plain question');
  await expect(runs).not.toContainText('writer question');
  await runs.getByRole('button', { name: /plain question/ }).click();
  await expect(log().locator('.msg.user')).toHaveText('plain question');
});

test('a bot can be renamed and its instructions changed, and the next message uses them', async () => {
  await start([says(['ok'])]);
  await newBot('Helper', 'Old rules.');
  await openAgents();
  await fromMenu('Helper', 'Edit…');
  const form = shell().getByRole('form', { name: 'Edit agent' });
  await form.getByLabel('Name').fill('Coach');
  await form.getByLabel('Instructions').fill('New rules.');
  await form.getByRole('button', { name: 'Save' }).click();
  await expect(list().getByRole('region', { name: 'Agents' })).toContainText('Coach');
  await fromMenu('Coach', 'New session');
  await say('go');
  await expect(log().locator('.msg.assistant')).toHaveText('ok');
  const sent = JSON.stringify(model!.requests.at(-1)!.messages);
  expect(sent).toContain('New rules.');
  expect(sent).not.toContain('Old rules.');
});

test('a name already in use or an empty one is refused with a reason', async () => {
  await start();
  await newBot('Twin');
  await openAgents();
  await list().getByRole('button', { name: 'New agent' }).click();
  const form = shell().getByRole('form', { name: 'New agent' });
  await expect(form.getByRole('button', { name: 'Create' })).toBeDisabled();
  await form.getByLabel('Name').fill('twin');
  await form.getByRole('button', { name: 'Create' }).click();
  await expect(form.getByRole('alert')).toContainText('already an agent called');
  await form.getByRole('button', { name: 'Cancel' }).click();
  await expect(shell().getByRole('form', { name: 'New agent' })).toHaveCount(0);
});

test('removing a bot asks first, takes its sessions with it, and leaves the others', async () => {
  await start([says(['bot said']), says(['plain said'])]);
  await newBot('Temp');
  await say('to the bot');
  await expect(log().locator('.msg.assistant')).toHaveText('bot said');
  await askDesk('to mobius');
  await expect(log().locator('.msg.assistant')).toHaveText('plain said');
  await openAgents();
  await fromMenu('Temp', 'Remove…');
  await expect(list()).toContainText('Remove Temp and its session?');
  await list().getByRole('button', { name: 'Keep' }).click();
  await expect(list().getByRole('region', { name: 'Agents' })).toContainText('Temp');
  await fromMenu('Temp', 'Remove…');
  await list().getByRole('button', { name: 'Remove', exact: true }).click();
  await expect(list().getByRole('region', { name: 'Agents' })).not.toContainText('Temp');
  await list().getByRole('button', { name: /^Mobius/ }).first().click();
  await shell().getByRole('list', { name: 'Sessions with Mobius' }).getByRole('button', { name: /to mobius/ }).click();
  await shell().getByRole('button', { name: /: all threads$/ }).click();
  await expect(shell().getByRole('menu', { name: 'Threads' })).toContainText('to mobius');
  await expect(shell().getByRole('menu', { name: 'Threads' })).not.toContainText('to the bot');
});

test('bots and their sessions are still there after a restart', async () => {
  await start([says(['kept'])]);
  await newBot('Keeper', 'Remember me.', 'keeper-model');
  await say('persist this');
  await expect(log().locator('.msg.assistant')).toHaveText('kept');
  await mobius!.close({ keepUserData: true });
  mobius = await launch(fixture.origin + '/', { userData, env: { MOBIUS_AGENT_URL: model!.url, MOBIUS_AGENT_MODEL: 'chat-model' } });
  await goToPlace(shell(), 'Desk');
  await openAgents();
  await expect(list().getByRole('region', { name: 'Agents' })).toContainText('Keeper');
  // Its model is on its page.
  await list().getByRole('button', { name: 'Keeper', exact: true }).click();
  await expect(shell().getByRole('region', { name: 'Keeper' }).filter({ hasText: 'What it does' })).toContainText('keeper-model');
  await expect(shell().getByRole('list', { name: 'Sessions with Keeper' })).toContainText('persist this');
});

test('bots can be moved up and down, Mobius stays first, and the order is kept', async () => {
  await start();
  for (const name of ['Alpha', 'Beta', 'Gamma']) await newBot(name);
  await openAgents();
  const names = async () => (await list().getByRole('region', { name: 'Agents' }).locator('.ui-side-name').allTextContents());
  await expect.poll(names).toEqual(['Mobius', 'Alpha', 'Beta', 'Gamma']);
  const menuItem = async (agent: string, item: string) => {
    await list().getByRole('button', { name: `More for ${agent}` }).click();
    const found = shell().getByRole('menu', { name: agent }).getByRole('menuitem', { name: item });
    await expect(found).toBeVisible();
    return found;
  };
  await expect(await menuItem('Alpha', 'Move up')).toBeDisabled();
  await shell().keyboard.press('Escape');
  await expect(shell().getByRole('menu')).toHaveCount(0);
  await expect(await menuItem('Gamma', 'Move down')).toBeDisabled();
  await shell().keyboard.press('Escape');
  await expect(shell().getByRole('menu')).toHaveCount(0);
  await fromMenu('Gamma', 'Move up');
  await expect.poll(names).toEqual(['Mobius', 'Alpha', 'Gamma', 'Beta']);
  await fromMenu('Alpha', 'Move down');
  await expect.poll(names).toEqual(['Mobius', 'Gamma', 'Alpha', 'Beta']);
  await list().getByRole('button', { name: 'More for Mobius' }).click();
  await expect(shell().getByRole('menuitem', { name: /Move/ })).toHaveCount(0);
  await shell().keyboard.press('Escape');
  await expect(shell().getByRole('menu')).toHaveCount(0);
  await mobius!.close({ keepUserData: true });
  mobius = await launch(fixture.origin + '/', { userData, env: { MOBIUS_AGENT_URL: model!.url, MOBIUS_AGENT_MODEL: 'chat-model' } });
  await goToPlace(shell(), 'Desk');
  await openAgents();
  await expect.poll(names).toEqual(['Mobius', 'Gamma', 'Alpha', 'Beta']);
});

test('a conversation can be made a bot: its form is filled in from it, says what it may touch, and it can start on a schedule', async () => {
  await start([says(['Here is your week.'])]);
  await askDesk('Look at my tasks and calendar and plan the week');
  await expect(log().locator('.msg.assistant').last()).toHaveText('Here is your week.');
  // What the thread's page can do has Make into an agent.
  await shell().getByRole('button', { name: 'Open as a page' }).click();
  await shell().getByRole('button', { name: 'More for this thread' }).click();
  await shell().getByRole('menuitem', { name: 'Make into an agent' }).click();
  const form = shell().getByRole('form', { name: 'New agent' });
  await expect(form.getByRole('textbox').nth(1)).toHaveValue(/Look at my tasks and calendar and plan the week/);
  await expect(form).toContainText('What it may touch');
  await form.getByRole('textbox').first().fill('Week planner');
  await form.getByRole('radio', { name: 'On a schedule' }).click();
  // At is the shared time field: type a time, and leaving the field keeps it.
  await form.getByRole('combobox', { name: 'At', exact: true }).fill('07:30');
  await form.getByRole('combobox', { name: 'At', exact: true }).press('Tab');
  await form.getByRole('button', { name: 'Create' }).click();
  await expect.poll(async () => (await shell().evaluate(() => window.mobius.schedules?.list() ?? Promise.resolve([]))).map((s) => `${s.title} ${s.time}`)).toContain('Week planner 07:30');
  // The schedule runs as the new agent, not as Mobius.
  const schedules = await shell().evaluate(() => window.mobius.schedules?.list() ?? Promise.resolve([]));
  expect(schedules.find((s) => s.title === 'Week planner')?.bot).toMatch(/^[a-z0-9]{6}$/);
});

test('a job sent to the server shows under Mobius in Agents and comes back to the Desk to keep', async () => {
  await start([says(['Good morning.'])]);
  await askDesk('Good morning');
  await expect(log().locator('.msg.assistant')).toHaveText('Good morning.');
  await shell().evaluate(() => {
    type Job = { id: string; ask: string; app: string | null; from: string; at: number; state: string; result?: string; changed?: string[]; updated: number; here: boolean };
    const w = window as unknown as { jobs: Job[]; kept: string[] };
    w.jobs = [{ id: 'j1', ask: 'Tidy the meeting notes', app: 'notes', from: 'laptop', at: 1000, state: 'done', result: 'Merged two pages.', changed: ['notes/Work/Meeting.md'], updated: 2000, here: false }];
    w.kept = [];
    Object.assign(window.mobius.serverSync!, {
      jobs: async () => ({ jobs: w.jobs, runsHere: false }),
      addJob: async (ask: string, app?: string | null) => { w.jobs.push({ id: `j${w.jobs.length + 1}`, ask, app: app ?? null, from: 'Desk PC', at: Date.now(), state: 'waiting', updated: Date.now(), here: false }); return { ok: true, id: 'j2' }; },
      keepJob: async (id: string) => { w.kept.push(id); w.jobs = w.jobs.map((j) => (j.id === id ? { ...j, state: 'kept' } : j)); return { ok: true }; },
      discardJob: async () => ({ ok: true }),
    });
  });
  await composer().fill('Summarize this week’s mail');
  await shell().getByRole('button', { name: 'Add context' }).click();
  if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(300); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'jobs-menu.png') }); }
  await shell().getByRole('menu', { name: 'Add context' }).getByRole('menuitem', { name: 'Run on my server' }).click();
  await expect(shell().getByRole('status').filter({ hasText: 'Sent to your server' })).toBeVisible();
  await expect(composer()).toHaveValue('');
  expect(await shell().evaluate(() => (window as unknown as { jobs: { ask: string }[] }).jobs.map((j) => j.ask))).toEqual(['Tidy the meeting notes', 'Summarize this week’s mail']);

  await openAgents();
  await list().getByRole('region', { name: 'Agents' }).getByRole('button', { name: /Mobius/ }).first().click();
  const onServer = shell().getByRole('list', { name: 'Jobs on your server' });
  await expect(onServer.getByRole('listitem')).toHaveCount(2);
  await expect(onServer.getByRole('listitem').first()).toContainText('Waiting for your server');
  await expect(onServer.getByRole('listitem').first()).toContainText('Sent from Desk PC');
  await expect(onServer.getByRole('listitem').nth(1)).toContainText('Merged two pages.');
  await expect(onServer.getByRole('button', { name: 'Keep Summarize this week’s mail' })).toHaveCount(0);
  if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(300); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'jobs-agents.png') }); }

  await goToPlace(shell(), 'Desk');
  const inbox = shell().getByRole('region', { name: 'Needs you', exact: true });
  await expect(inbox).toContainText('Tidy the meeting notes');
  await expect(inbox).not.toContainText('Summarize this week’s mail');
  if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(300); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'jobs-inbox.png') }); }
  await inbox.getByRole('button', { name: 'Keep: Tidy the meeting notes' }).click();
  await expect(inbox.getByText('Tidy the meeting notes')).toHaveCount(0);
  expect(await shell().evaluate(() => (window as unknown as { kept: string[] }).kept)).toEqual(['j1']);
});
