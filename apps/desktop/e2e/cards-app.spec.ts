import { expect, test, type Locator } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { goToPlace, launch, startFixture, type Fixture, type Launched, removeTestData } from './harness';
import { startModel, type ModelFixture } from './model-fixture';

type Deck = { cards: { id: string; front: string; back?: string; picture?: string }[] };

let fixture: Fixture;
let mobius: Launched | undefined;
let model: ModelFixture | undefined;
let userData: string;
let files: string;
const folder = () => path.join(userData, 'workspace', 'cards', 'Study');
const deckFile = () => path.join(folder(), 'Capitals.json');
const reviewsFile = () => path.join(folder(), 'Capitals files', 'reviews.csv');
const DECK = `{
  "version": 1,
  "cards": [
    {"id":"c1","front":"Capital of Peru?","back":"Lima"},
    {"id":"c2","front":"{{c1::Canberra}} is the capital of {{c2::Australia::a country}}."}
  ]
}
`;
// A one-pixel PNG.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

test.beforeEach(async () => {
  fixture = await startFixture();
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-cards-'));
  files = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-cards-files-'));
  fs.mkdirSync(folder(), { recursive: true });
  fs.writeFileSync(deckFile(), DECK);
  fs.writeFileSync(path.join(files, 'flag.png'), PNG);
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
const deck = () => JSON.parse(fs.readFileSync(deckFile(), 'utf8')) as Deck;
const reviews = () => (fs.existsSync(reviewsFile()) ? fs.readFileSync(reviewsFile(), 'utf8').trim().split('\n').slice(1) : []);
const view = (): Locator => shell().getByRole('region', { name: 'Cards: Capitals' });
const shot = async (name: string) => {
  if (!process.env.MOBIUS_SCREENS) return;
  await shell().waitForTimeout(400);
  await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, name) });
};

async function start(): Promise<void> {
  model = await startModel([]);
  mobius = await launch(fixture.origin + '/', { userData, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
  await expect(shell().getByRole('textbox', { name: 'Message Mobius' })).toBeEnabled({ timeout: 15_000 });
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Cards');
  await shell().keyboard.press('Enter');
  await shell().getByRole('button', { name: 'Capitals', exact: true }).click();
  await expect(view()).toBeVisible();
}

test('cards are studied with the keyboard, each rating kept, and a forgotten card comes back', async () => {
  await start();
  const study = view().getByRole('region', { name: 'Study' });
  await expect(study.getByRole('group', { name: 'To study now' })).toHaveText(/3 new.*0 learning.*0 to review/);
  const card = study.getByRole('article', { name: 'Card' });
  await expect(card).toHaveText('Capital of Peru?');
  await shot('01-study-front.png');

  // Space shows the answer; the buttons say when each rating brings the card back.
  await study.focus();
  await shell().keyboard.press('Space');
  await expect(card).toContainText('Lima');
  const rates = study.getByRole('group', { name: 'How well did you know it?' });
  await expect(rates.getByRole('button', { name: /Good/ })).toContainText('3 days');
  await expect(rates.getByRole('button', { name: /Again/ })).toContainText('10 min');
  await shot('02-study-answer.png');
  await shell().keyboard.press('3');
  await expect.poll(() => reviews().length).toBe(1);
  expect(reviews()[0]).toMatch(/^c1,\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ,3,3\.1730,/);

  // A cloze: one blank asked at a time, with its hint; the other shown.
  await expect(card).toHaveText('[…] is the capital of Australia.');
  await shell().getByRole('button', { name: 'Show answer' }).click();
  await expect(card.locator('mark')).toHaveText('Canberra');
  await rates.getByRole('button', { name: /Again/ }).click();
  await expect(card).toHaveText('Canberra is the capital of [a country].');

  // Undo takes the last rating back: the forgotten blank is asked again.
  await shell().getByRole('button', { name: 'Undo' }).first().click();
  await expect.poll(() => reviews().length).toBe(1);
  await expect(card).toHaveText('[…] is the capital of Australia.');
  await shell().getByRole('button', { name: 'Show answer' }).click();
  await rates.getByRole('button', { name: /Again/ }).click();
  await shell().getByRole('button', { name: 'Show answer' }).click();
  await rates.getByRole('button', { name: /Easy/ }).click();
  // Nothing new is left; the forgotten blank comes back early when nothing else is left.
  await expect(card).toHaveText('[…] is the capital of Australia.');
  await expect.poll(() => reviews().map((r) => r.split(',').slice(0, 3).join(','))).toEqual([expect.stringMatching(/^c1,.*,3$/), expect.stringMatching(/^c2\.c1,.*,1$/), expect.stringMatching(/^c2\.c2,.*,4$/)]);

  await shell().getByRole('radio', { name: 'Progress', exact: true }).click();
  await expect(view().getByRole('group', { name: 'This deck' })).toContainText('Not seen yet0');
  // The forgotten blank is due in 10 minutes: today, or tomorrow when the run is within 10 minutes of midnight.
  const dueSoon = async () => Number(await view().getByRole('meter', { name: 'Today' }).getAttribute('aria-valuenow')) + Number(await view().getByRole('meter', { name: 'Tomorrow' }).getAttribute('aria-valuenow'));
  await expect.poll(dueSoon).toBe(1);
  await shot('03-progress.png');
});

test('deck options set new cards a day and desired retention, kept in the deck and undoable', async () => {
  await start();
  const study = view().getByRole('region', { name: 'Study' });
  await expect(study.getByRole('group', { name: 'To study now' })).toHaveText(/3 new/);
  await shell().getByRole('button', { name: 'Deck options' }).click();
  const dialog = shell().getByRole('dialog', { name: 'Deck options' });
  const perDay = dialog.getByRole('spinbutton', { name: 'New cards a day' });
  await perDay.focus();
  await shell().keyboard.type('1');
  await shell().keyboard.press('Enter');
  await expect(perDay).toHaveAttribute('aria-valuenow', '1');
  await dialog.getByRole('combobox', { name: 'Desired retention' }).click();
  await shell().getByRole('option', { name: /95%/ }).click();
  await shot('06-deck-options.png');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog).toBeHidden();
  await expect.poll(() => deck()).toMatchObject({ newPerDay: 1, retention: 0.95 });
  await expect(study.getByRole('group', { name: 'To study now' })).toHaveText(/1 new/);
  // A higher retention brings a good answer back sooner than the usual 3 days.
  await study.focus();
  await shell().keyboard.press('Space');
  const rates = study.getByRole('group', { name: 'How well did you know it?' });
  await expect(rates.getByRole('button', { name: /Good/ })).not.toContainText('3 days');
  await shell().getByRole('button', { name: 'Undo' }).first().click();
  await expect.poll(() => deck()).not.toHaveProperty('retention');
  await expect(study.getByRole('group', { name: 'To study now' })).toHaveText(/3 new/);
});

test('a card is written with a blank and a picture, and Home says what waits', async () => {
  await start();
  await shell().getByRole('radio', { name: /^Cards/ }).click();
  await shell().locator('.strip-btn').getByText('Card', { exact: true }).click();
  const front = view().getByRole('textbox', { name: 'Front' });
  await expect(front).toBeFocused();
  await front.pressSequentially('The Nile flows into the Mediterranean');
  // Choose "Mediterranean" and make it a blank.
  await front.evaluate((el: HTMLTextAreaElement) => { const at = el.value.indexOf('Mediterranean'); el.setSelectionRange(at, at + 'Mediterranean'.length); });
  await view().getByRole('button', { name: 'Make a blank' }).click();
  await expect(front).toHaveValue('The Nile flows into the {{c1::Mediterranean}}');
  const [chooser] = await Promise.all([shell().waitForEvent('filechooser'), view().getByRole('button', { name: 'Add picture…' }).click()]);
  await chooser.setFiles(path.join(files, 'flag.png'));
  await expect.poll(() => deck().cards[2]).toEqual({ id: 'c3', front: 'The Nile flows into the {{c1::Mediterranean}}', picture: 'flag.png' });
  expect(fs.existsSync(path.join(folder(), 'Capitals files', 'flag.png'))).toBe(true);
  await expect(view().getByRole('list', { name: 'Cards in this deck' })).toContainText('1 blank');
  await shot('04-cards-edit.png');

  // Study shows the picture with the blank.
  await shell().getByRole('radio', { name: 'Study', exact: true }).click();
  await expect(view().getByRole('group', { name: 'To study now' })).toContainText('4 new');

  // Home: In your apps names the deck and how many wait.
  await goToPlace(shell(), 'Home');
  await expect(shell().getByText('4 cards to study')).toBeVisible();
  await shot('05-home.png');
});

test('an Anki package is brought in as decks, cloze and pictures kept, and Progress shows the streak', async () => {
  await start();
  await shell().getByRole('menuitem', { name: 'Cards', exact: true }).click();
  const [chooser] = await Promise.all([shell().waitForEvent('filechooser'), shell().getByRole('menuitem', { name: /^Bring in Anki decks/ }).click()]);
  await chooser.setFiles(path.join(import.meta.dirname, 'fixtures', 'french.apkg'));
  const french = shell().getByRole('region', { name: 'Cards: French' });
  await expect(french).toBeVisible({ timeout: 15_000 });
  await expect(shell().getByRole('status').filter({ hasText: 'Brought in 1 deck, 3 cards and 1 picture' })).toBeVisible();
  const file = path.join(userData, 'workspace', 'cards', 'Anki', 'French.json');
  const brought = JSON.parse(fs.readFileSync(file, 'utf8')) as Deck;
  expect(brought.cards.map((c) => c.front)).toEqual(['le chat', '{{c1::Bonjour}} veut dire {{c2::hello}}', '(picture)']);
  expect(brought.cards[0]!.back).toBe('the cat');
  expect(fs.existsSync(path.join(userData, 'workspace', 'cards', 'Anki', 'French files', brought.cards[2]!.picture!))).toBe(true);

  // Study one card, then Progress: a day in a row, a bar for today.
  await french.getByRole('button', { name: 'Show answer' }).click();
  await french.getByRole('button', { name: /Good/ }).click();
  await shell().getByRole('radio', { name: 'Progress' }).click();
  await expect(french.getByRole('group', { name: 'This deck' })).toContainText('Days in a row1');
  await expect(french.getByRole('region', { name: 'Reviews a day' })).toBeVisible();
  await shot('anki-progress.png');
});
