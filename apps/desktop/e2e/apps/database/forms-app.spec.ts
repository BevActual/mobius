import { expect, test, type Locator } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { barShare, barTools, launch, removeTestData, runTool, startFixture, webPage, type Fixture, type Launched } from '../../harness';
import { startModel, type ModelFixture } from '../../model-fixture';

type Form = { quiz?: boolean; send?: unknown; questions: { id: string; kind: string; title: string; choices?: string[]; go?: Record<string, string> }[] };

let fixture: Fixture;
let mobius: Launched | undefined;
let model: ModelFixture | undefined;
let userData: string;
let files: string;
const folder = () => path.join(userData, 'workspace', 'forms', 'Forms');
const formFile = (name: string) => path.join(folder(), `${name}.json`);
const answersFile = (name: string) => path.join(folder(), `${name} files`, 'answers.csv');
const SIGNUP = `{
  "version": 1,
  "description": "Saturday morning at the north beach.",
  "questions": [
    {"id":"q1","kind":"text","title":"Your name","required":true},
    {"id":"q2","kind":"yesno","title":"Can you drive others?","go":{"No":"q4"}},
    {"id":"q3","kind":"number","title":"How many seats?","required":true},
    {"id":"q4","kind":"many","title":"Which days?","choices":["Saturday","Sunday"]},
    {"id":"q5","kind":"scale","title":"How keen are you?","min":1,"max":5,"low":"A bit","high":"Very"}
  ]
}
`;
const QUIZ = `{
  "version": 1,
  "quiz": true,
  "send": {"sheet":{"workbook":"Quiz results","sheet":"Answers"}},
  "questions": [
    {"id":"q1","kind":"text","title":"Name"},
    {"id":"q2","kind":"one","title":"Capital of France","choices":["Lyon","Paris"],"answer":"Paris"},
    {"id":"q3","kind":"number","title":"Six times seven","answer":"42"}
  ]
}
`;

test.beforeEach(async () => {
  fixture = await startFixture();
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-forms-'));
  files = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-forms-files-'));
  fs.mkdirSync(folder(), { recursive: true });
  fs.writeFileSync(formFile('Beach clean-up'), SIGNUP);
  fs.writeFileSync(formFile('Pub quiz'), QUIZ);
});
test.afterEach(async () => {
  await mobius?.close();
  mobius = undefined;
  await model?.close();
  model = undefined;
  await fixture.close();
  removeTestData(userData);
  fs.rmSync(files, { recursive: true, force: true });
});

const shell = () => mobius!.shell;
const form = (name: string) => JSON.parse(fs.readFileSync(formFile(name), 'utf8')) as Form;
const rows = (name: string) => (fs.existsSync(answersFile(name)) ? fs.readFileSync(answersFile(name), 'utf8').trim().split('\n') : []);
const view = (name: string): Locator => shell().getByRole('region', { name: `Forms: ${name}` });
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

test('a form is built, filled in with its branch, and its answers kept and summed up', async () => {
  await start('Beach clean-up');
  const questions = view('Beach clean-up').getByRole('list', { name: 'Questions' });
  await expect(questions.getByRole('listitem')).toHaveCount(5);

  // A one-choice question added from Add opens to edit; typing its words is one step of Undo.
  await shell().getByRole('toolbar', { name: 'Add to the form' }).getByRole('button', { name: 'Add a question' }).click();
  await shell().getByRole('menuitem', { name: 'One choice' }).click();
  const title = view('Beach clean-up').getByRole('textbox', { name: 'Question', exact: true });
  await expect(title).toBeFocused();
  await title.pressSequentially('T-shirt size');
  await view('Beach clean-up').getByRole('textbox', { name: 'Choice 1' }).fill('Small');
  await view('Beach clean-up').getByRole('textbox', { name: 'Choice 2' }).fill('Large');
  await expect.poll(() => form('Beach clean-up').questions.map((q) => q.title)).toEqual(['Your name', 'Can you drive others?', 'How many seats?', 'Which days?', 'How keen are you?', 'T-shirt size']);
  await expect.poll(() => form('Beach clean-up').questions[5]?.choices).toEqual(['Small', 'Large']);
  await shot('01-edit.png');
  await shell().getByRole('button', { name: 'Undo' }).first().click();
  await expect.poll(() => form('Beach clean-up').questions[5]?.choices).toEqual(['Small', 'Option 2']);
  // From the keys too, once out of the field (in one, they are the field's own).
  await shell().evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await shell().keyboard.press('Control+Shift+z');
  await expect.poll(() => form('Beach clean-up').questions[5]?.choices).toEqual(['Small', 'Large']);

  // Fill in: Submit with nothing asks for the name; No to driving skips the seats.
  await runTool(shell(), 'Fill it in yourself');
  const fill = shell().getByRole('form', { name: 'Fill in Beach clean-up' });
  await fill.getByRole('button', { name: 'Submit' }).click();
  await expect(fill.getByRole('alert').first()).toHaveText('This question needs an answer.');
  await fill.getByRole('textbox', { name: 'Your name' }).fill('Ann');
  await expect(fill.getByRole('spinbutton', { name: 'How many seats?' })).toBeVisible();
  await fill.getByRole('radiogroup', { name: 'Can you drive others?' }).getByRole('radio', { name: 'No' }).check();
  await expect(fill.getByRole('spinbutton', { name: 'How many seats?' })).toHaveCount(0);
  await fill.getByRole('group', { name: 'Which days?' }).getByRole('checkbox', { name: 'Sunday' }).check();
  await fill.getByRole('radiogroup', { name: 'How keen are you?' }).getByRole('radio', { name: '4' }).check();
  await fill.getByRole('radiogroup', { name: 'T-shirt size' }).getByRole('radio', { name: 'Large' }).check();
  await shot('02-fill.png');
  await fill.getByRole('button', { name: 'Submit' }).click();
  await expect(shell().getByRole('region', { name: 'Sent' })).toContainText('Thank you');
  await expect.poll(() => rows('Beach clean-up').length).toBe(2);
  expect(rows('Beach clean-up')[0]).toBe('Submitted,Your name,Can you drive others?,How many seats?,Which days?,How keen are you?,T-shirt size');
  expect(rows('Beach clean-up')[1]).toMatch(/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d,Ann,No,,Sunday,4,Large$/);

  // The web page: saved to Exports, filled in an ordinary browser, its answer file brought back in once.
  await barShare(shell()).click();
  await shell().getByRole('menuitem', { name: 'Save as a web page' }).click();
  await expect(view('Beach clean-up').getByRole('status')).toContainText('Exports/Beach clean-up.html');
  const page = path.join(userData, 'workspace', 'Exports', 'Beach clean-up.html');
  expect(fs.existsSync(page)).toBe(true);
  // Opened in a page of the same browser, as anyone's browser would; the file its Send saves is caught as it is made
  // (no save dialog in a test).
  const tab = await webPage(mobius!.app);
  try {
    await tab.goto(pathToFileURL(page).href);
    await tab.evaluate(() => {
      const made = URL.createObjectURL.bind(URL);
      URL.createObjectURL = (blob: Blob | MediaSource) => { void (blob as Blob).text().then((t) => { (window as unknown as { sent: string }).sent = t; }); return made(blob); };
      HTMLAnchorElement.prototype.click = function click() { (window as unknown as { savedAs: string }).savedAs = this.download; };
    });
    await tab.getByRole('button', { name: 'Send' }).click();
    await expect(tab.getByRole('alert').first()).toHaveText('This question needs an answer.');
    await tab.locator('input[name="a-q1"]').fill('Bo');
    await tab.getByRole('radio', { name: 'Yes' }).check();
    await tab.locator('input[name="a-q3"]').fill('3');
    if (process.env.MOBIUS_SCREENS) await tab.screenshot({ path: path.join(process.env.MOBIUS_SCREENS, '06-web-page.png') });
    await tab.getByRole('button', { name: 'Send' }).click();
    await expect(tab.getByText('Thank you')).toBeVisible();
    expect(await tab.evaluate(() => (window as unknown as { savedAs: string }).savedAs)).toMatch(/^Beach clean-up answer \d{4}-\d\d-\d\d-\d\d-\d\d-\d\d\.json$/);
    await expect.poll(() => tab.evaluate(() => (window as unknown as { sent?: string }).sent ?? '')).toContain('mobiusForm');
    const sent = await tab.evaluate(() => (window as unknown as { sent?: string }).sent ?? '');
    fs.writeFileSync(path.join(files, 'bo.json'), sent);
  } finally { await tab.close(); }
  const answer = JSON.parse(fs.readFileSync(path.join(files, 'bo.json'), 'utf8')) as { mobiusForm: number; answers: Record<string, string> };
  expect(answer.mobiusForm).toBe(1);
  expect(answer.answers).toEqual({ q1: 'Bo', q2: 'Yes', q3: '3' });

  for (const again of [false, true]) {
    const [chooser] = await Promise.all([shell().waitForEvent('filechooser'), runTool(shell(), 'Bring in answers…')]);
    await chooser.setFiles(path.join(files, 'bo.json'));
    await expect(view('Beach clean-up').getByRole('status')).toHaveText(again ? 'Brought in 0 answers (1 already here).' : 'Brought in 1 answer.');
  }
  await expect.poll(() => rows('Beach clean-up').length).toBe(3);
  expect(rows('Beach clean-up')[2]).toMatch(/,Bo,Yes,3,,,$/);

  // Answers: summed up by question, or each one in a table.
  await runTool(shell(), 'All answers as a table');
  await view('Beach clean-up').getByRole('radio', { name: 'Summary' }).click();
  const drive = view('Beach clean-up').getByRole('region', { name: 'Can you drive others?' });
  await expect(drive.getByRole('meter', { name: 'Yes' })).toHaveAttribute('aria-valuenow', '1');
  await expect(drive.getByRole('meter', { name: 'No' })).toHaveAttribute('aria-valuenow', '1');
  await expect(view('Beach clean-up').getByRole('region', { name: 'How keen are you?' })).toContainText('average 4');
  await shot('03-answers.png');
  await view('Beach clean-up').getByRole('radio', { name: 'Table' }).click();
  await expect(view('Beach clean-up').getByRole('table', { name: 'Answers' })).toContainText('Bo');
});

test('a quiz is marked, and each answer goes on to the sheet it names', async () => {
  await start('Pub quiz');
  await expect(view('Pub quiz').getByText('A quiz: each answer gets a score.')).toBeVisible();
  await view('Pub quiz').getByRole('listitem', { name: 'Capital of France' }).click();
  await expect(view('Pub quiz').getByRole('combobox', { name: 'Right answer' })).toHaveValue('Paris');
  await shot('04-quiz-edit.png');

  await runTool(shell(), 'Fill it in yourself');
  const fill = shell().getByRole('form', { name: 'Fill in Pub quiz' });
  await fill.getByRole('textbox', { name: 'Name' }).fill('Cy');
  await fill.getByRole('radio', { name: 'Paris' }).check();
  await fill.getByRole('spinbutton', { name: 'Six times seven' }).fill('41');
  await fill.getByRole('button', { name: 'Submit' }).click();
  const sent = shell().getByRole('region', { name: 'Sent' });
  await expect(sent.getByRole('status')).toHaveText('Score: 1 of 2');
  await expect(sent.getByRole('list', { name: 'Marked' })).toContainText('Answer: 42');
  await shot('05-quiz-score.png');

  await expect.poll(() => rows('Pub quiz')[1] ?? '').toMatch(/,1\/2,Cy,Paris,41$/);
  // Sent on: the workbook is made, its sheet mirrors the answers file.
  const sheet = path.join(userData, 'workspace', 'sheets', 'Quiz results', 'Answers.csv');
  await expect.poll(() => (fs.existsSync(sheet) ? fs.readFileSync(sheet, 'utf8') : '')).toContain('Cy');
  expect(fs.readFileSync(sheet, 'utf8').split('\n')[0]).toContain('Submitted,Score,Name,Capital of France,Six times seven');
});

test('answers are checked, narrowed by a choice, read one by one, and a test answer deleted', async () => {
  fs.writeFileSync(formFile('Workshop'), `{
  "version": 1,
  "questions": [
    {"id":"q1","kind":"text","title":"Email","required":true,"check":{"kind":"email"}},
    {"id":"q2","kind":"one","title":"Role","choices":["Student","Teacher","Other"],"shuffle":true},
    {"id":"q3","kind":"text","title":"Code","check":{"kind":"pattern","pattern":"[A-Z]{2}\\\\d{2}","message":"Like AB12"}}
  ]
}
`);
  fs.mkdirSync(path.dirname(answersFile('Workshop')), { recursive: true });
  fs.writeFileSync(answersFile('Workshop'), 'Submitted,Email,Role,Code\n2026-12-01 09:00:00,ann@x.org,Student,AB12\n2026-12-01 10:00:00,test@test.test,Teacher,\n2026-12-02 11:00:00,bo@x.org,Student,\n');
  await start('Workshop');

  // The check is set in the editor.
  await view('Workshop').getByRole('listitem', { name: 'Email' }).click();
  await expect(view('Workshop').getByRole('combobox', { name: 'Answers must be' })).toHaveValue('email');
  await shot('07-check-edit.png');

  // Filling in: a bad email and a code not in the form asked are refused, with the form's own message.
  await runTool(shell(), 'Fill it in yourself');
  const fill = shell().getByRole('form', { name: 'Fill in Workshop' });
  await fill.getByRole('textbox', { name: 'Email' }).fill('cy at home');
  await fill.getByRole('radio', { name: 'Other' }).check();
  await fill.getByRole('textbox', { name: 'Code' }).fill('ab1');
  await fill.getByRole('button', { name: 'Submit' }).click();
  await expect(fill.getByRole('alert')).toHaveText(['This needs an email address.', 'Like AB12']);
  await fill.getByRole('textbox', { name: 'Email' }).fill('cy@x.org');
  await fill.getByRole('textbox', { name: 'Code' }).fill('CY34');
  await fill.getByRole('button', { name: 'Submit' }).click();
  await expect.poll(() => rows('Workshop').length).toBe(5);

  // Answers narrowed to students, then read one by one, newest first.
  await runTool(shell(), 'All answers as a table');
  await view('Workshop').getByRole('radio', { name: 'Summary' }).click();
  const answersPage = view('Workshop');
  await answersPage.getByRole('combobox', { name: 'Only answers where' }).selectOption({ label: 'Role: Student' });
  await expect(answersPage.getByRole('heading', { name: '2 of 4 answers' })).toBeVisible();
  await expect(answersPage.getByRole('region', { name: 'Role' }).getByRole('meter', { name: 'Teacher' })).toHaveAttribute('aria-valuenow', '0');
  await answersPage.getByRole('combobox', { name: 'Only answers where' }).selectOption({ label: 'All answers' });
  await answersPage.getByRole('radio', { name: 'One by one' }).click();
  const one = answersPage.locator('.forms-one');
  await expect(one.getByRole('status')).toContainText('Answer 1 of 4');
  await expect(one.getByRole('definition').first()).toHaveText('cy@x.org');
  await one.getByRole('button', { name: 'Older ›' }).click();
  await one.getByRole('button', { name: 'Older ›' }).click();
  await expect(one.getByRole('definition').first()).toHaveText('test@test.test');
  await shot('08-one-by-one.png');

  // The test answer is deleted; Undo puts it back; deleted again, it stays gone.
  await one.getByRole('button', { name: 'Delete answer' }).click();
  const note = answersPage.locator('.forms-note');
  await expect(note).toContainText('Deleted one answer.');
  await expect.poll(() => rows('Workshop').join('\n')).not.toContain('test@test.test');
  await note.getByRole('button', { name: 'Undo' }).click();
  await expect.poll(() => rows('Workshop').join('\n')).toContain('test@test.test');
  await expect(one.getByRole('status')).toContainText('of 4');
  await one.getByRole('button', { name: 'Delete answer' }).click();
  await expect.poll(() => rows('Workshop').length).toBe(4);
  expect(rows('Workshop').join('\n')).not.toContain('test@test.test');

  // The web page checks the same way.
  await barShare(shell()).click();
  await shell().getByRole('menuitem', { name: 'Save as a web page' }).click();
  const page = path.join(userData, 'workspace', 'Exports', 'Workshop.html');
  await expect.poll(() => fs.existsSync(page)).toBe(true);
  const tab = await webPage(mobius!.app);
  try {
    await tab.goto(pathToFileURL(page).href);
    await tab.evaluate(() => { HTMLAnchorElement.prototype.click = function click() { (window as unknown as { savedAs: string }).savedAs = this.download; }; });
    await tab.locator('input[name="a-q1"]').fill('dee');
    await tab.locator('input[name="a-q3"]').fill('d1');
    await tab.getByRole('button', { name: 'Send' }).click();
    await expect(tab.locator('.problem:not(:empty)')).toHaveText(['This needs an email address.', 'Like AB12']);
    // Its choices are all there, in whatever order this person got.
    expect((await tab.locator('input[name="a-q2"]').evaluateAll((els) => els.map((e) => (e as HTMLInputElement).value))).sort()).toEqual(['Other', 'Student', 'Teacher']);
    await tab.locator('input[name="a-q1"]').fill('dee@x.org');
    await tab.locator('input[name="a-q3"]').fill('DE56');
    await tab.getByRole('button', { name: 'Send' }).click();
    await expect(tab.getByText('Thank you')).toBeVisible();
  } finally { await tab.close(); }
});
