import { webPage, expect, test, type Locator } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { webPage, pathToFileURL } from 'node:url';
import { webPage, launch, startFixture, type Fixture, type Launched, removeTestData } from './harness';
import { startModel, type ModelFixture } from './model-fixture';

type Form = { poll?: boolean; questions: { id: string; kind: string; title: string; choices?: string[] }[] };

let fixture: Fixture;
let mobius: Launched | undefined;
let model: ModelFixture | undefined;
let userData: string;
const folder = () => path.join(userData, 'workspace', 'forms', 'Forms');
const formFile = (name: string) => path.join(folder(), `${name}.json`);
const answersFile = (name: string) => path.join(folder(), `${name} files`, 'answers.csv');
const LUNCH = `{
  "version": 1,
  "poll": true,
  "questions": [
    {"id":"q1","kind":"rank","title":"Team lunch","required":true,"choices":["Pizza","Sushi","Tacos"]}
  ]
}
`;

test.beforeEach(async () => {
  fixture = await startFixture();
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-polls-'));
  fs.mkdirSync(folder(), { recursive: true });
  fs.writeFileSync(formFile('Team lunch'), LUNCH);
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
const form = (name: string) => JSON.parse(fs.readFileSync(formFile(name), 'utf8')) as Form;
const rows = (name: string) => (fs.existsSync(answersFile(name)) ? fs.readFileSync(answersFile(name), 'utf8').trim().split('\n') : []);
const view = (name: string): Locator => shell().getByRole('region', { name: `Forms: ${name}` });
const tool = (name: string) => shell().locator('.strip-btn').getByText(name, { exact: true });
const show = (name: string) => shell().getByRole('radiogroup', { name: 'Show' }).getByRole('radio', { name: new RegExp(`^${name}`) }).click();
const shot = async (name: string) => {
  if (!process.env.MOBIUS_SCREENS) return;
  await shell().waitForTimeout(400);
  await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, name) });
};

async function start(name: string): Promise<void> {
  model = await startModel([]);
  mobius = await launch(fixture.origin + '/', { userData, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
  await expect(shell().getByRole('textbox', { name: 'Message Mobius' })).toBeEnabled({ timeout: 15_000 });
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Forms');
  await shell().keyboard.press('Enter');
  await shell().getByRole('button', { name, exact: true }).click();
  await expect(view(name)).toBeVisible();
}

test('a meeting-times poll is started, answered twice, shows its results, picks the best time for Calendar and is presented', async () => {
  await start('Team lunch');
  await tool('Poll').click();
  await shell().getByRole('menuitem', { name: /^Meeting times/ }).click();
  await expect(view('Meeting times')).toBeVisible();
  await expect.poll(() => fs.existsSync(formFile('Meeting times')) && form('Meeting times').poll).toBe(true);
  const times = form('Meeting times').questions[1]!.choices!;
  expect(times).toHaveLength(3);
  await shot('polls-edit.png');

  await show('Fill in');
  const fill = view('Meeting times');
  const answer = async (name: string, says: [number, string][]) => {
    await fill.getByRole('textbox', { name: 'Your name' }).fill(name);
    const group = fill.getByRole('group', { name: 'When can you meet?' });
    for (const [i, say] of says) await group.getByRole('radiogroup').nth(i).getByRole('radio', { name: say }).check();
    await fill.getByRole('button', { name: 'Submit' }).click();
  };
  await answer('Ann', [[0, 'Yes'], [1, 'If need be']]);
  const results = fill.getByRole('generic', { name: 'Results so far' }).or(fill.locator('.forms-poll-results'));
  await expect(results).toContainText('1 answer');
  await expect(results.getByRole('list', { name: 'Who can make each time' }).getByRole('listitem').first()).toContainText('1 yes');
  await fill.getByRole('button', { name: 'Fill in again' }).click();
  await answer('Ben', [[1, 'Yes']]);
  await expect(results).toContainText('2 answers');
  await expect.poll(() => rows('Meeting times').length).toBe(3);
  expect(rows('Meeting times')[1]).toContain(`${times[0]}; ${times[1]}?`);
  expect(rows('Meeting times')[2]).toContain(`Ben,${times[1]}`);

  await show('Answers');
  const best = view('Meeting times').getByRole('list', { name: 'Who can make each time' }).getByRole('listitem').nth(1);
  await expect(best).toContainText('Best');
  await expect(best).toContainText('1 yes · 1 if need be');
  await shot('polls-answers.png');
  await view('Meeting times').getByRole('button', { name: /to Calendar$/ }).click();
  await expect(view('Meeting times').getByRole('status')).toContainText('Added Meeting times to');
  const calendars = path.join(userData, 'workspace', 'calendar');
  const ics = fs.readdirSync(calendars, { recursive: true }).map(String).filter((f) => f.endsWith('.ics')).map((f) => fs.readFileSync(path.join(calendars, f), 'utf8')).join('\n');
  expect(ics).toContain('SUMMARY:Meeting times');
  expect(ics).toContain(`DTSTART:${times[1]!.replace(/[-:]/g, '')}00`);

  await view('Meeting times').getByRole('button', { name: 'Present' }).click();
  const present = shell().getByRole('dialog', { name: 'Results of Meeting times' });
  await expect(present).toContainText('1 of 2');
  await shell().keyboard.press('ArrowRight');
  await expect(present).toContainText('When can you meet?');
  await shot('polls-present.png');
  await shell().keyboard.press('Escape');
  await expect(present).toBeHidden();
});

test('a ranking is put in order here and on the web page, and summed up by points', async () => {
  await start('Team lunch');
  await show('Fill in');
  const fill = view('Team lunch');
  const list = fill.getByRole('list', { name: 'Team lunch' });
  await list.getByRole('button', { name: 'Move Sushi up' }).click();
  await expect(list.getByRole('listitem').first()).toContainText('Sushi');
  await fill.getByRole('button', { name: 'Submit' }).click();
  await expect(fill.locator('.forms-poll-results')).toContainText('Sushi leads with 2 points');
  await fill.getByRole('button', { name: 'Fill in again' }).click();
  // Left as it came, the order is still an answer.
  await fill.getByRole('button', { name: 'Submit' }).click();
  await expect.poll(() => rows('Team lunch').slice(1).map((r) => r.split(',').slice(1).join(','))).toEqual(['Sushi; Pizza; Tacos', 'Pizza; Sushi; Tacos']);
  await expect(fill.locator('.forms-poll-results')).toContainText('2 answers');

  await tool('Web page').click();
  const page = path.join(userData, 'workspace', 'Exports', 'Team lunch.html');
  await expect.poll(() => fs.existsSync(page)).toBe(true);
  const tab = await webPage(mobius!.app);
  try {
    await tab.goto(pathToFileURL(page).href);
    await tab.evaluate(() => {
      const made = URL.createObjectURL.bind(URL);
      URL.createObjectURL = (blob: Blob | MediaSource) => { void (blob as Blob).text().then((t) => { (window as unknown as { sent: string }).sent = t; }); return made(blob); };
      HTMLAnchorElement.prototype.click = function click() { /* caught above */ };
    });
    await tab.getByRole('button', { name: 'Move Tacos up' }).click();
    await tab.getByRole('button', { name: 'Move Tacos up' }).click();
    await tab.getByRole('button', { name: 'Send' }).click();
    await expect.poll(() => tab.evaluate(() => (window as unknown as { sent?: string }).sent ?? '')).toContain('mobiusForm');
    const sent = JSON.parse(await tab.evaluate(() => (window as unknown as { sent?: string }).sent ?? '')) as { answers: Record<string, string[]> };
    expect(sent.answers.q1).toEqual(['Tacos', 'Pizza', 'Sushi']);
  } finally { await tab.close(); }
});

test('a new form starts from a template, its questions written, and fills in with its checks', async () => {
  await start('Team lunch');
  await tool('Template').click();
  await shell().getByRole('menuitem', { name: /^Feedback/ }).click();
  await expect(view('Feedback')).toBeVisible();
  await expect.poll(() => fs.existsSync(formFile('Feedback')) && form('Feedback').questions.map((q) => q.title)).toEqual(['How likely are you to recommend us to a friend?', 'How was it overall?', 'What went well?', 'What should we change?', 'Email, if we may write back']);
  await shot('forms-template.png');
  // Filled in: the email check stops a wrong address.
  await show('Fill in');
  const fill = shell().getByRole('form', { name: 'Fill in Feedback' });
  await fill.getByRole('textbox', { name: 'Email, if we may write back' }).fill('not an address');
  await fill.getByRole('button', { name: 'Submit' }).click();
  await expect(fill.getByText(/email address/i).first()).toBeVisible();
  expect(rows('Feedback')).toHaveLength(0);
});
