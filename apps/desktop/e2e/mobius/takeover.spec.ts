import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { goTo, goToPlace, launch, startFixture, type Fixture, type Launched, removeTestData } from '../harness';
import { callsTool, says, startModel, type ModelFixture } from '../model-fixture';

let fixture: Fixture;
let model: ModelFixture | undefined;
let mobius: Launched | undefined;
let userData: string;
test.beforeEach(async () => {
  fixture = await startFixture();
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-takeover-'));
  fs.mkdirSync(path.join(userData, 'workspace', 'notes', 'Work'), { recursive: true });
  fs.writeFileSync(path.join(userData, 'workspace', 'notes', 'Work', 'Plan.md'), '# Plan\n');
});
test.afterEach(async () => {
  await mobius?.close();
  mobius = undefined;
  await model?.close();
  model = undefined;
  await fixture.close();
  removeTestData(userData);
});

test('Take over pauses Mobius at the next safe point; Hand back makes it read again and go on', async () => {
  model = await startModel([callsTool('files-read', { path: 'notes/Work/Plan.md' }), says(['Carried on.'])]);
  mobius = await launch(fixture.origin + '/', { userData, tabsAt: 'top', env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
  const shell = mobius.shell;
  const composer = shell.getByRole('textbox', { name: 'Message Mobius' });
  await expect(composer).toBeEnabled({ timeout: 15_000 });
  await composer.fill('Tidy my plan');
  await composer.press('Enter');
  const log = shell.getByRole('log', { name: 'Conversation' });
  const card = log.getByRole('group', { name: 'Approval needed: files.read' });
  await expect(card).toBeVisible();

  await shell.getByRole('button', { name: 'Take over' }).click();
  const bar = shell.getByRole('status', { name: 'You have control' });
  await expect(bar).toContainText('You have control · Mobius paused at step 1');
  await expect(shell.getByRole('button', { name: 'Take over' })).toHaveCount(0);
  // The read goes ahead when allowed, but Mobius does not take its next step while the apps are yours.
  await card.getByRole('button', { name: 'Allow once' }).click();
  await expect(log.locator('.tool .tool-name')).toHaveAttribute('title', 'files.read');
  await shell.waitForTimeout(800);
  expect(model.requests).toHaveLength(1);

  // What they write as they hand back reaches Mobius as their words.
  await bar.getByRole('textbox', { name: 'Tell Mobius as you hand back' }).fill('I fixed the dates myself; only tidy the headings');
  await bar.getByRole('button', { name: 'Hand back' }).click();
  await expect(bar).toBeHidden();
  await expect(log.locator('.msg.assistant')).toContainText('Carried on.');
  const system = (model.requests[1]!.messages as Array<{ role: string; content: string }>)[0]!.content;
  expect(system).toContain('The person took over for a while');
  expect(system).toContain('I fixed the dates myself; only tidy the headings');
});

test('Stop on the control bar ends the task', async () => {
  model = await startModel([callsTool('files-read', { path: 'notes/Work/Plan.md' }), says(['never'])]);
  mobius = await launch(fixture.origin + '/', { userData, tabsAt: 'top', env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
  const shell = mobius.shell;
  const composer = shell.getByRole('textbox', { name: 'Message Mobius' });
  await expect(composer).toBeEnabled({ timeout: 15_000 });
  await composer.fill('Tidy my plan');
  await composer.press('Enter');
  await expect(shell.getByRole('group', { name: 'Approval needed: files.read' })).toBeVisible();
  await shell.getByRole('button', { name: 'Take over' }).click();
  const bar = shell.getByRole('status', { name: 'You have control' });
  await bar.getByRole('button', { name: 'Stop' }).click();
  await expect(bar).toBeHidden();
  await expect(shell.getByRole('button', { name: 'Send', includeHidden: true })).toBeAttached();
});

test('a tab Mobius drives says so, becomes Yours on Take over, and is Mobius’s again on Hand back', { tag: '@shell', annotation: { type: 'needs the shell', description: "the browser's own pages and tabs" } }, async () => {
  model = await startModel([
    callsTool('browser-open', { url: fixture.origin + '/second' }),
    callsTool('files-read', { path: 'notes/Work/Plan.md' }),
    says(['Done with the page.']),
  ]);
  mobius = await launch(fixture.origin + '/', { userData, tabsAt: 'top', env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
  const shell = mobius.shell;
  const composer = shell.getByRole('textbox', { name: 'Message Mobius' });
  await expect(composer).toBeEnabled({ timeout: 15_000 });
  await composer.fill('Look at the second page');
  await composer.press('Enter');
  const log = shell.getByRole('log', { name: 'Conversation' });
  await log.getByRole('group', { name: 'Approval needed: browser.open' }).getByRole('button', { name: 'Allow once' }).click();
  const tab = shell.locator('.tab', { hasText: 'Second page' });
  await expect(tab.locator('.tab-driver')).toHaveText('Mobius');
  await expect(log.getByRole('group', { name: 'Approval needed: files.read' })).toBeVisible();

  await shell.getByRole('button', { name: 'Take over' }).click();
  await expect(tab.locator('.tab-driver')).toHaveText('Yours');
  await shell.getByRole('status', { name: 'You have control' }).getByRole('button', { name: 'Hand back' }).click();
  await expect(tab.locator('.tab-driver')).toHaveText('Mobius');

  await log.getByRole('group', { name: 'Approval needed: files.read' }).getByRole('button', { name: 'Allow once' }).click();
  await expect(log.locator('.msg.assistant')).toContainText('Done with the page.');
  await expect(tab.locator('.tab-driver')).toHaveCount(0);
});

test('typing in the note Mobius is working in pauses it; Resume in the Ask box carries on', async () => {
  test.setTimeout(90_000);
  // It writes a note beside the plan, then takes its time over the next one: meanwhile the person types in the plan.
  const slowStep = { chunks: [
    { data: { choices: [{ index: 0, delta: { tool_calls: [{ index: 0, id: 'call_2', function: { name: 'files-write', arguments: JSON.stringify({ path: 'notes/Work/Step3.md', content: '# Step3\n' }) } }] } }] }, pauseMs: 2500 },
    { data: { choices: [{ index: 0, delta: {}, finish_reason: 'tool_calls' }] }, pauseMs: 0 },
  ] };
  model = await startModel([
    callsTool('files-write', { path: 'notes/Work/Alpha.md', content: '# Alpha\n' }), slowStep,
    // Handed back, it reads what is there again and writes the next note after all.
    callsTool('files-write', { path: 'notes/Work/Step3.md', content: '# Step3\n' }), says(['Carried on.']),
  ]);
  mobius = await launch(fixture.origin + '/', { userData, tabsAt: 'top', env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
  const shell = mobius.shell;
  await shell.keyboard.press('Control+k');
  await shell.getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Notes');
  await shell.keyboard.press('Enter');
  await shell.getByRole('complementary', { name: 'Notebooks' }).getByRole('button', { name: 'Plan', exact: true }).click();
  const composer = shell.getByRole('textbox', { name: 'Message Mobius' });
  if (!(await composer.isVisible())) await shell.keyboard.press('Control+Shift+M');
  await expect(composer).toBeEnabled({ timeout: 15_000 });
  // Its steps run without asking, so the one in hand while the person types is running, not waiting on them.
  await shell.evaluate(() => window.mobius.preferences.set({ approvalMode: 'off' }));
  await composer.fill('Tidy my plan');
  await composer.press('Enter');
  const log = shell.getByRole('log', { name: 'Conversation' });
  await expect.poll(() => model!.requests.length).toBe(2);

  // Typing in the message box does not pause it; typing in the note it is working in does, at once.
  await composer.click();
  await shell.keyboard.type('a');
  await shell.waitForTimeout(300);
  await expect(shell.getByRole('status', { name: 'You have control' })).toHaveCount(0);
  await composer.fill('');
  const text = shell.getByRole('textbox', { name: 'Note text' });
  // Once the note has taken in the step that read it.
  await shell.waitForTimeout(800);
  await text.click();
  await shell.keyboard.type('x');
  await expect(shell.getByRole('status').filter({ hasText: 'Paused Mobius while you type' })).toBeVisible();
  await expect(shell.getByRole('status', { name: 'You have control' })).toBeVisible();

  // The step it was taking waits as Paused, not Running, and nothing claims Mobius is working.
  await expect(log.locator('.tool-status', { hasText: 'Paused' })).toHaveCount(1, { timeout: 8000 });
  await expect(log.locator('.tool-status', { hasText: 'Running' })).toHaveCount(0);

  // With the panel closed, Ask says Paused in the bar, and its box offers Resume.
  await shell.getByRole('button', { name: 'Paused. Close Mobius' }).click();
  const ask = shell.locator('.one-ask');
  await expect(ask).toHaveAccessibleName(/^Mobius: Paused at step \d/);
  await expect(ask).toContainText('Paused');
  await shell.waitForTimeout(3000);
  expect(model.requests).toHaveLength(2);
  // While paused, the note is theirs to write in; resumed straight after, before the note would save on its own.
  await text.click();
  await shell.keyboard.type('Booked the venue myself');
  // From the keyboard, Resume leaves the focus on Stop in the same box rather than on nothing.
  await ask.focus();
  await shell.keyboard.press('Enter');
  const box = shell.getByRole('dialog', { name: 'Ask Mobius' });
  await box.getByRole('button', { name: 'Resume' }).focus();
  await shell.keyboard.press('Enter');
  await expect(ask).not.toContainText('Paused');
  await expect(box.getByRole('button', { name: 'Resume' })).toHaveCount(0);
  await expect.poll(() => shell.evaluate(() => document.activeElement?.closest('.ask-box, .one-ask') != null)).toBe(true);
  // Mobius's turn ends with two other notes changed: the note they typed in stays open, and the keyboard where it was.
  await expect(ask).toHaveAccessibleName('Ask Mobius');
  await shell.waitForTimeout(1000);
  await expect(text).toContainText('Booked the venue myself');
  expect(await shell.evaluate(() => document.activeElement?.closest('.ask-box, .one-ask') != null)).toBe(true);
  if (!(await box.isVisible())) await ask.click();
  await box.getByRole('button', { name: /^(Keep talking|Open the thread|Open the side panel)$/ }).click();
  await expect(log.locator('.msg.assistant')).toContainText('Carried on.');
  const system = (model.requests[2]!.messages as Array<{ role: string; content: string }>)[0]!.content;
  expect(system).toContain('The person took over for a while');
  // The step Mobius did not run says so, and what the person typed meanwhile is theirs, not the turn's to review:
  // only Mobius's two notes are listed, and the turn's Undo leaves the plan as they wrote it.
  await expect(log.locator('.tool-status', { hasText: 'Not run: you took over' })).toHaveCount(1);
  expect(fs.readFileSync(path.join(userData, 'workspace', 'notes', 'Work', 'Plan.md'), 'utf8')).toContain('Booked the venue myself');
  const summary = shell.getByRole('region', { name: 'Changes from the last turn' });
  await expect(summary.locator('.turn-summary-count')).toHaveText('2 changes');
});

test('in the panel beside the work, nothing in the message box overlaps while Mobius works', async () => {
  model = await startModel([callsTool('files-read', { path: 'notes/Work/Plan.md' }), says(['Read it.'])]);
  mobius = await launch(fixture.origin + '/', { userData, tabsAt: 'top', env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
  const shell = mobius.shell;
  const composer = shell.getByRole('textbox', { name: 'Message Mobius' });
  await expect(composer).toBeEnabled({ timeout: 15_000 });
  await composer.fill('Read my plan');
  await composer.press('Enter');
  await expect(shell.getByRole('button', { name: 'Take over' })).toBeVisible();
  const box = shell.locator('.composer');
  expect((await box.boundingBox())!.width).toBeLessThan(440);
  // Every button on screen has its own place, inside the box.
  const clashes = await box.evaluate((el) => {
    const edge = el.getBoundingClientRect();
    const all = [...el.querySelectorAll('button')].filter((b) => b.checkVisibility()).map((b) => ({ name: b.getAttribute('aria-label') ?? b.textContent ?? '', r: b.getBoundingClientRect() })).filter(({ r }) => r.width > 0);
    const over = (a: DOMRect, b: DOMRect) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1;
    return [...all.filter(({ r }) => r.left < edge.left - 1 || r.right > edge.right + 1).map((b) => `${b.name} sticks out`),
      ...all.flatMap((a, i) => all.slice(i + 1).filter((b) => over(a.r, b.r)).map((b) => `${a.name} over ${b.name}`))];
  });
  expect(clashes).toEqual([]);
});

test('a thread begun on the Desk is not listed as about the note that was open before; one begun in the note is', async () => {
  model = await startModel([says(['A quiet day.']), says(['Looks fine.'])]);
  mobius = await launch(fixture.origin + '/', { userData, tabsAt: 'top', env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
  const shell = mobius.shell;
  const composer = shell.getByRole('textbox', { name: 'Message Mobius' });
  await expect(composer).toBeEnabled({ timeout: 15_000 });
  const about = () => shell.evaluate(() => Object.values((JSON.parse(localStorage.getItem('mobius.item-chats') ?? '{}') as { items?: Record<string, { label: string }> }).items ?? {}).map((c) => c.label));
  const openPlan = async () => {
    await goTo(shell, 'Notes');
    await shell.getByRole('complementary', { name: 'Notebooks' }).getByRole('button', { name: 'Plan', exact: true }).click();
    await expect.poll(about).toEqual(['Plan']);
  };
  await openPlan();
  await goToPlace(shell, 'Desk');
  await shell.getByRole('region', { name: 'The Desk' }).getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('How is my day?');
  await shell.keyboard.press('Enter');
  await expect(shell.getByRole('log', { name: 'Conversation' })).toContainText('A quiet day.');
  await expect.poll(about).toEqual([]);

  // The thread comes along to the note; a new one begun there is the note's.
  await goTo(shell, 'Notes');
  if (!(await composer.isVisible())) await shell.keyboard.press('Control+Shift+M');
  await shell.getByRole('button', { name: /all threads$/ }).click();
  await shell.getByRole('menu', { name: 'Threads' }).getByRole('menuitem', { name: 'New thread' }).click();
  await composer.fill('Is this right?');
  await composer.press('Enter');
  await expect(shell.getByRole('log', { name: 'Conversation' })).toContainText('Looks fine.');
  await goToPlace(shell, 'Desk');
  await shell.waitForTimeout(500);
  expect(await about()).toEqual(['Plan']);
});
