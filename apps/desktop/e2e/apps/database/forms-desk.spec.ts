import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { deskFrom, launch, removeTestData, resizeWindow, runTool, startFixture, type Fixture, type Launched } from '../../harness';
import { says, startModel, type ModelFixture } from '../../model-fixture';

/** Forms with the Desk on: the form in the middle as people see it, and each question's answers beside it. */
let fixture: Fixture;
let model: ModelFixture;
let mobius: Launched | undefined;
let userData: string;
const folder = () => path.join(userData, 'workspace', 'forms', 'Forms');
const read = () => JSON.parse(fs.readFileSync(path.join(folder(), 'Offsite feedback.json'), 'utf8')) as { questions: { title: string; choices?: string[]; required?: boolean }[] };
const pad = (n: number) => String(n).padStart(2, '0');
const day = (back: number) => { const d = new Date(); d.setDate(d.getDate() - back); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const ROWS = [
  ['Hack afternoon', 5, 'More free time.', 'Yes'], ['Hack afternoon', 4, '', 'Yes'], ['Customer stories', 5, 'Loved the walks.', 'Yes'], ['Hack afternoon', 3, '', 'No'],
  ['Design review', 5, 'Start later in the morning.', 'Yes'], ['Customer stories', 4, '', 'Yes'], ['Hack afternoon', 5, 'The Friday train was packed, leave Thursday.', ''], ['Roadmap planning', 4, 'Fewer slides, more walks.', 'Yes'],
] as const;

test.beforeEach(async () => {
  fixture = await startFixture();
  model = await startModel([says(['Most of them want more free time.'])]);
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-forms-desk-'));
  deskFrom(userData);
  fs.mkdirSync(path.join(folder(), 'Offsite feedback files'), { recursive: true });
  fs.writeFileSync(path.join(folder(), 'Offsite feedback.json'), JSON.stringify({
    version: 1, description: 'Two minutes on the Lisbon offsite, so the next one is better.',
    questions: [
      { id: 'q1', kind: 'one', title: 'Which session was most useful?', choices: ['Roadmap planning', 'Customer stories', 'Design review', 'Hack afternoon'] },
      { id: 'q2', kind: 'scale', title: 'How was the venue?', min: 1, max: 5 },
      { id: 'q3', kind: 'long', title: 'Anything else we should know?' },
      { id: 'q4', kind: 'yesno', title: 'Would you come to the next one?' },
    ],
  }, null, 2));
  fs.writeFileSync(path.join(folder(), 'Offsite feedback files', 'answers.csv'), `Submitted,Which session was most useful?,How was the venue?,Anything else we should know?,Would you come to the next one?\n${ROWS.map(([a, b, c, d], i) => `${day(9 - i)} 09:00:00,${a},${b},"${c}",${d}`).join('\n')}\n`);
});
test.afterEach(async () => {
  await mobius?.close();
  mobius = undefined;
  await model.close();
  await fixture.close();
  removeTestData(userData);
});

async function open(width = 1440, height = 900) {
  mobius = await launch(fixture.origin + '/', { userData, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
  await resizeWindow(mobius.app, width, height);
  const shell = mobius.shell;
  await expect(shell.getByRole('textbox', { name: 'Message Mobius' }).first()).toBeEnabled({ timeout: 15_000 });
  await shell.keyboard.press('Control+k');
  await shell.getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Offsite feedback');
  await shell.getByRole('option', { name: /^Offsite feedback/ }).first().click();
  const page = shell.getByRole('region', { name: 'Forms: Offsite feedback' });
  await expect(page).toBeVisible();
  const shut = shell.getByRole('button', { name: 'Close Mobius' });
  if (await shut.isVisible()) await shut.click();
  const shot = async (name: string) => {
    if (!process.env.MOBIUS_SCREENS) return;
    await shell.waitForTimeout(500);
    await shell.screenshot({ path: path.join(process.env.MOBIUS_SCREENS, `${name}.png`) });
  };
  return { shell, page, shot };
}

test('the form stands as people see it, with each question’s answers beside it, and is changed in place', async () => {
  const { shell, page, shot } = await open();
  await expect(page.getByText('8 answers', { exact: true }).last()).toBeVisible();
  await expect(page).toContainText('The last came ');
  // Counts are the answers' own, the most picked first; the average says nothing that isn't so.
  const session = page.getByRole('region', { name: 'Answers to Which session was most useful?' });
  await expect(session.getByRole('meter').first()).toHaveAccessibleName('Hack afternoon');
  await expect(session.getByRole('meter', { name: 'Hack afternoon' })).toHaveAttribute('aria-valuenow', '4');
  await expect(session.getByRole('meter', { name: 'Design review' })).toHaveAttribute('aria-valuenow', '1');
  await expect(page.getByRole('region', { name: 'Answers to How was the venue?' })).toHaveText('4.4out of 5.Nobody gave less than 3.');
  await expect(page.getByRole('region', { name: 'Answers to Anything else we should know?' }).getByRole('listitem').first()).toHaveText('“Fewer slides, more walks.”');
  await expect(page.getByRole('region', { name: 'Answers to Would you come to the next one?' })).toContainText('7 of 8 answered this.');
  await shot('forms');

  // The question pressed opens where it stands; Esc puts it back.
  const asks = page.getByRole('list', { name: 'Questions' });
  await asks.getByRole('group', { name: 'Change Which session was most useful?' }).click();
  await page.getByRole('textbox', { name: 'Choice 3' }).fill('Design crit');
  await expect.poll(() => read().questions[0]!.choices![2]).toBe('Design crit');
  await shot('forms-chosen');
  const venue = asks.getByRole('group', { name: 'Change How was the venue?' });
  await venue.click();
  await page.getByRole('checkbox', { name: 'Required' }).check();
  await expect.poll(() => read().questions[1]!.required).toBe(true);
  await page.getByRole('textbox', { name: 'Question', exact: true }).press('Escape');
  await expect(venue).toBeFocused();
  await expect(page.getByRole('textbox', { name: 'Question', exact: true })).toHaveCount(0);
  // Enter opens it too, and the next question goes in after it.
  await venue.press('Enter');
  await page.getByRole('toolbar', { name: 'Add to the form' }).getByRole('button', { name: 'Add a question' }).click();
  await shell.getByRole('menuitem', { name: 'Short answer' }).click();
  await expect(page.getByRole('textbox', { name: 'Question', exact: true })).toBeFocused();
  await page.getByRole('textbox', { name: 'Question', exact: true }).fill('Your team');
  await expect.poll(() => read().questions.map((q) => q.title)[2]).toBe('Your team');
  await expect(page.getByRole('region', { name: 'Answers to Your team' })).toHaveText('Nobody answered this yet.');
});

test('filling it in, all the answers and new forms are under its name and the plus; Share is the one filled button', async () => {
  const { shell, page, shot } = await open();
  await shell.getByRole('button', { name: /^File: Offsite feedback/ }).click();
  await expect(shell.getByRole('menuitem', { name: 'All answers as a table' })).toBeVisible();
  await shell.emulateMedia({ colorScheme: 'dark' });
  await shot('forms-name-dark');
  await shell.keyboard.press('Escape');
  await shot('forms-dark');
  await shell.emulateMedia({ colorScheme: 'light' });
  await shell.getByRole('button', { name: 'Share', exact: true }).click();
  await expect(shell.getByRole('menuitem', { name: 'Send answers to…' })).toBeVisible();
  await shell.getByRole('menuitem', { name: 'Save as a web page' }).click();
  await expect(page.locator('.forms-note')).toContainText('Exports/Offsite feedback.html');

  await runTool(shell, 'Fill it in yourself');
  const fill = shell.getByRole('form', { name: 'Fill in Offsite feedback' });
  await fill.getByRole('radio', { name: 'Hack afternoon' }).check();
  await shot('forms-fill');
  await fill.getByRole('button', { name: 'Submit' }).click();
  await expect(shell.getByRole('region', { name: 'Sent' })).toBeVisible();
  await shell.getByRole('button', { name: 'Back to Offsite feedback' }).click();
  await expect(page).toContainText('The last came today');
  await expect(page.getByRole('region', { name: 'Answers to Which session was most useful?' }).getByRole('meter', { name: 'Hack afternoon' })).toHaveAttribute('aria-valuenow', '5');

  await runTool(shell, 'All answers as a table');
  await expect(page.getByRole('table', { name: 'Answers' }).getByRole('row')).toHaveCount(10);
  await shot('forms-answers');
  await page.getByRole('radio', { name: 'One by one' }).click();
  await expect(page.getByRole('button', { name: 'Delete answer' })).toBeVisible();
  await shell.getByRole('button', { name: 'Back to Offsite feedback' }).click();

  // What the written answers say is asked for, never worked out by itself.
  expect(model.requests.length).toBe(0);
  await page.getByRole('button', { name: 'Ask what they say' }).click();
  await expect.poll(() => model.requests.length).toBeGreaterThan(0);
  await expect(shell.getByText('Most of them want more free time.')).toBeVisible();

  await runTool(shell, 'New form');
  await expect(shell.getByRole('region', { name: 'Forms: Untitled' })).toBeVisible();
  await expect(shell.getByText('No answers yet')).toBeVisible();
  await shot('forms-new');
});

test('a small window has the form alone, its answers one press away', async () => {
  const { shell, page, shot } = await open(1000, 760);
  await expect(page.getByRole('region', { name: 'Answers to How was the venue?' })).toBeVisible();
  await shot('forms-1000');
  await resizeWindow(mobius!.app, 720, 760);
  await expect.poll(() => shell.evaluate(() => innerWidth)).toBeLessThan(760);
  await expect(page.getByRole('region', { name: 'Answers to How was the venue?' })).toBeHidden();
  await shot('forms-720');
  await page.getByRole('button', { name: '8 answers' }).click();
  await expect(page.getByRole('table', { name: 'Answers' })).toBeVisible();
});
