import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch, resizeWindow, startFixture, windowBeside, type Fixture, type Launched, removeTestData } from '../harness';

/**
 * A file open in Mobius is changed by another program, with nobody telling Mobius (the workspace is not watched): what
 * the other program did and what the person does here both stay (docs/developers/saving.md).
 */
let fixture: Fixture;
let mobius: Launched | undefined;
let userData: string;
const deck = (...names: string[]) => `${names.map((n) => `## ${n}`).join('\n\n---\n\n')}\n`;
const file = () => path.join(userData, 'workspace', 'slides', 'Presentations', 'Numbers.md');
const noteFile = () => path.join(userData, 'workspace', 'notes', 'Work', 'Plan.md');
const saved = () => fs.readFileSync(file(), 'utf8');
const shell = () => mobius!.shell;
const slides = () => shell().getByRole('navigation', { name: 'Slides' }).getByRole('button', { name: /^Slide \d/ });
const names = async () => (await slides().evaluateAll((all) => all.map((b) => b.getAttribute('aria-label')!.replace(/^Slide \d+: /, '')))).join(' ');

test.beforeEach(async () => {
  fixture = await startFixture();
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-outside-'));
  fs.mkdirSync(path.dirname(file()), { recursive: true });
  fs.writeFileSync(file(), deck('one', 'two', 'three', 'four'));
  fs.mkdirSync(path.dirname(noteFile()), { recursive: true });
  fs.writeFileSync(noteFile(), '# Plan\n\nFirst line.\n\nLast line.\n');
  mobius = await launch(fixture.origin + '/', { userData });
  await resizeWindow(mobius.app, 1440, 900);
  await expect(shell().locator('.one-bar').first()).toBeVisible({ timeout: 15_000 });
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Slides');
  await shell().keyboard.press('Enter');
  await expect(slides()).toHaveCount(4);
  await shell().waitForTimeout(500);
});
test.afterEach(async () => {
  await mobius?.close();
  mobius = undefined;
  await fixture.close();
  removeTestData(userData);
});
/** No save gets through: what is typed is in the live copy alone. */
const noSaves = () => shell().evaluate(() => { const real = window.setTimeout; window.setTimeout = ((f: TimerHandler, ms?: number, ...rest: unknown[]) => real(f, ms === 500 ? 60_000 : ms, ...rest)) as typeof window.setTimeout; });
/** What the decks in the folder hold. */
const decks = () => fs.readdirSync(path.dirname(file())).filter((f) => f.endsWith('.md')).map((f) => fs.readFileSync(path.join(path.dirname(file()), f), 'utf8')).sort();
const deleteFour = async () => { await slides().filter({ has: shell().locator('.slide-title', { hasText: 'four' }) }).click(); await shell().keyboard.press('Delete'); };

test('a slide taken out by another program stays out when another is deleted here', async () => {
  fs.writeFileSync(file(), deck('one', 'two', 'four'));
  await deleteFour();
  await expect.poll(saved).toBe(deck('one', 'two'));
  await expect.poll(names).toBe('one two');
});

const boxed = (words: string, first = 'one') => `## ${first}\n\n<!-- box: {"kind":"text","x":10,"y":60,"w":60,"h":20,"text":${JSON.stringify(words)}} -->\n\n---\n\n## two\n`;
const lookAgain = () => shell().evaluate(() => window.dispatchEvent(new Event('focus')));

test('words another program adds to the very box being typed in are shown, and stay when typing goes on', async () => {
  fs.writeFileSync(file(), boxed('Three days'));
  await lookAgain();
  await expect(slides()).toHaveCount(2);
  await shell().locator('.slides-canvas .slide-box').dblclick();
  const words = shell().getByRole('textbox', { name: 'Text box words' });
  await words.press('Control+End');
  await words.pressSequentially(' by');
  await expect.poll(saved).toBe(boxed('Three days by'));
  // Typed, saved, then changed by them: it shows at once, with the caret still where it was.
  fs.writeFileSync(file(), boxed('Theirs. Three days by the sea'));
  await lookAgain();
  await expect(words).toHaveValue('Theirs. Three days by the sea');
  await words.pressSequentially(' day');
  await expect.poll(saved).toBe(boxed('Theirs. Three days by day the sea'));
  // Changed by them, and Mobius not looking before the next key and its save.
  for (const n of [1, 2, 3]) {
    fs.writeFileSync(file(), saved().replace('Theirs', `Theirs ${n}`));
    await words.pressSequentially(` m${n}`);
    await expect(words).toHaveValue(new RegExp(`^Theirs ${n}.* m${n} the sea$`));
    await expect.poll(saved).toBe(boxed(await words.inputValue()));
  }
  // Theirs is a new slide before this one: what is typed still goes in the same box.
  fs.writeFileSync(file(), `## zero\n\n---\n\n${saved()}`);
  await lookAgain();
  await expect(slides()).toHaveCount(3);
  await expect(words).toBeFocused();
  await words.pressSequentially('!');
  await expect.poll(saved).toContain(' m3! the sea');
  expect(saved()).toContain('## zero\n\n---');
});

test('the same words of a box changed here and by another program: asked about, and both are kept', async () => {
  fs.writeFileSync(file(), boxed('Three days'));
  await lookAgain();
  await expect(slides()).toHaveCount(2);
  await shell().locator('.slides-canvas .slide-box').dblclick();
  const words = shell().getByRole('textbox', { name: 'Text box words' });
  await words.press('Control+a');
  fs.writeFileSync(file(), boxed('Five nights'));
  await words.pressSequentially('Four weeks');
  await expect(shell().getByRole('button', { name: 'Keep mine' }).first()).toBeVisible({ timeout: 25_000 });
  expect(saved()).toBe(boxed('Five nights'));
  await expect.poll(() => decks().join('\0')).toContain('Four weeks');
});

test('coming back to Mobius shows what another program did meanwhile', async () => {
  fs.writeFileSync(file(), deck('one', 'four', 'five'));
  await shell().evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect.poll(names).toBe('one four five');
  expect(saved()).toBe(deck('one', 'four', 'five'));
});

test('typing not saved yet is still there after a reload, with what another program did', async () => {
  // No save gets through before the page goes: what is typed is in the live copy alone.
  await noSaves();
  await deleteFour();
  await expect.poll(names).toBe('one two three');
  await shell().waitForTimeout(300);
  expect(saved()).toBe(deck('one', 'two', 'three', 'four'));
  fs.writeFileSync(file(), deck('zero', 'one', 'two', 'three', 'four'));
  await shell().reload();
  await expect.poll(saved, { timeout: 25_000 }).toBe(deck('zero', 'one', 'two', 'three'));
  await expect.poll(names).toBe('zero one two three');
});

test('the same slide changed here and by another program is asked about, and neither is lost', async () => {
  await noSaves();
  await deleteFour();
  await shell().waitForTimeout(300);
  // Its first slide has a big heading, which is not the deck's name.
  const theirs = deck('one', 'two', 'three', 'four, by them').replace('## one', '# one');
  fs.writeFileSync(file(), theirs);
  await shell().reload();
  await expect(shell().getByRole('button', { name: 'Keep mine' }).first()).toBeVisible({ timeout: 25_000 });
  expect(saved()).toBe(theirs);
  // Mine is written down while the question stands; once it is in the file, its copy goes and theirs is beside it.
  await expect.poll(() => decks().join('\0')).toContain(deck('one', 'two', 'three'));
  await shell().getByRole('button', { name: 'Keep mine' }).first().click();
  await expect.poll(saved).toBe(deck('one', 'two', 'three'));
  await expect.poll(decks).toEqual([theirs, deck('one', 'two', 'three')].sort());
  expect(fs.readdirSync(path.dirname(file())).filter((f) => f.endsWith('.md')).sort()).toEqual(['Numbers (other version).md', 'Numbers.md']);
});

test('Mobius ends while the question is on screen: what was typed is still there', async () => {
  // A deck keeps it as a copy beside it, a note among its versions.
  await noSaves();
  await deleteFour();
  await shell().waitForTimeout(300);
  fs.writeFileSync(file(), deck('one', 'two', 'three', 'four, by them'));
  await shell().reload();
  await expect(shell().getByRole('button', { name: 'Keep mine' }).first()).toBeVisible({ timeout: 25_000 });
  await expect.poll(() => decks().length).toBe(2);
  await mobius!.endNow();
  expect(decks()).toEqual([deck('one', 'two', 'three', 'four, by them'), deck('one', 'two', 'three')].sort());
  await mobius!.close({ keepUserData: true });
  mobius = await launch(fixture.origin + '/', { userData });
  await openIn('Notes');
  const note = shell().locator('.ProseMirror').first();
  await expect(note).toContainText('Last line.');
  await shell().waitForTimeout(500);
  await note.getByText('Last line.').click();
  await shell().keyboard.press('Home');
  await shell().keyboard.press('Shift+End');
  await shell().keyboard.type('All of it mine.');
  fs.writeFileSync(noteFile(), '# Plan\n\nFirst line.\n\nLast words, by them.\n');
  await expect(shell().getByRole('button', { name: 'Keep mine' }).first()).toBeVisible({ timeout: 25_000 });
  const versions = () => { const all = fs.readdirSync(path.join(userData, 'workspace'), { recursive: true, encoding: 'utf8' }); return all.filter((f) => f.includes('.versions') && f.endsWith('.md')).map((f) => fs.readFileSync(path.join(userData, 'workspace', f), 'utf8')); };
  await expect.poll(() => versions().filter((v) => v.includes('All of it mine.')).length).toBe(1);
  await mobius!.endNow();
  await mobius!.close({ keepUserData: true });
  mobius = await launch(fixture.origin + '/', { userData });
  const back = await shell().evaluate(() => (window as unknown as { mobius: { notes: { versions(p: string): Promise<{ whenMs?: number; when?: number }[]> } } }).mobius.notes.versions('Work/Plan.md'));
  expect(back.length).toBeGreaterThan(0);
  expect(versions().join('\0')).toContain('All of it mine.');
});

test('a second window takes the deck over when the first closes, and writes nothing of its own', async () => {
  const home = shell().url();
  const second = await windowBeside(mobius!.app, { app: 'slides', label: 'Slides' });
  try {
    const there = second.getByRole('navigation', { name: 'Slides' }).getByRole('button', { name: /^Slide \d/ });
    if (!await there.first().isVisible({ timeout: 5_000 }).catch(() => false)) {
      await second.waitForSelector('html[data-keys-ready]', { state: 'attached', timeout: 20_000 });
      await second.keyboard.press('Control+k');
      await second.getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Slides');
      await second.keyboard.press('Enter');
    }
    await expect(there).toHaveCount(4);
    await second.waitForTimeout(500);
    await deleteFour();
    await expect.poll(saved).toBe(deck('one', 'two', 'three'));
    await expect(there).toHaveCount(3);
    const at = fs.statSync(file()).mtimeMs;
    await shell().goto('about:blank');
    await second.waitForTimeout(18_000);
    expect(fs.statSync(file()).mtimeMs).toBe(at);
    // It is this window's to save now.
    await there.nth(2).click();
    await second.keyboard.press('Delete');
    await expect.poll(saved).toBe(deck('one', 'two'));
  } finally {
    await second.close();
    // The window has its page again, so Mobius can be asked to quit.
    if (shell().url() !== home) await shell().goto(home);
  }
});

test('a deck opens on the slide it was left on, after a restart too', async () => {
  await slides().nth(2).click();
  await shell().waitForTimeout(500);
  await mobius!.close({ keepUserData: true });
  mobius = await launch(fixture.origin + '/', { userData });
  await expect(shell().locator('.one-bar').first()).toBeVisible({ timeout: 15_000 });
  if (!await slides().first().isVisible().catch(() => false)) {
    await shell().keyboard.press('Control+k');
    await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Slides');
    await shell().keyboard.press('Enter');
  }
  await expect(slides()).toHaveCount(4);
  await expect(slides().nth(2)).toHaveAttribute('aria-current', 'true');
});

test('after the page is loaded again too, at once and once the old copy is let go', async () => {
  fs.writeFileSync(file(), deck('one', 'two', 'four'));
  await shell().reload();
  await expect.poll(names, { timeout: 15_000 }).toBe('one two four');
  await deleteFour();
  await expect.poll(saved).toBe(deck('one', 'two'));
  await shell().waitForTimeout(18_000);
  expect(saved()).toBe(deck('one', 'two'));
  expect(await names()).toBe('one two');
});

async function openIn(app: string, name?: string) {
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill(app);
  await shell().keyboard.press('Enter');
  if (name) await shell().getByRole('button', { name, exact: true }).first().click();
}

test('a board: what another program took off stays off after a reload, with a change made here', async () => {
  const sticky = (id: string, text: string, x: number) => ({ id, type: 'sticky', x, y: 0, w: 180, h: 180, color: 'yellow', text });
  const all = [sticky('s1', 'One', 0), sticky('s2', 'Two', 220), sticky('s3', 'Three', 440)];
  const at = path.join(userData, 'workspace', 'boards', 'Offsite', 'Ideas.json');
  const ids = () => (JSON.parse(fs.readFileSync(at, 'utf8')) as { items: { id: string }[] }).items.map((i) => i.id).join(' ');
  fs.mkdirSync(path.dirname(at), { recursive: true });
  fs.writeFileSync(at, JSON.stringify({ version: 1, items: all }));
  await openIn('Whiteboard', 'Ideas');
  const board = shell().getByRole('application', { name: 'Whiteboard' });
  await expect(board.getByLabel('Sticky: Three')).toBeVisible();
  await shell().waitForTimeout(500);
  fs.writeFileSync(at, JSON.stringify({ version: 1, items: [all[0], all[2]] }));
  await shell().reload();
  await expect(board.getByLabel('Sticky: Three')).toBeVisible({ timeout: 20_000 });
  await expect(board.getByLabel('Sticky: Two')).toHaveCount(0);
  await board.getByLabel('Sticky: Three').click();
  await shell().keyboard.press('Delete');
  await expect.poll(ids).toBe('s1');
  await shell().waitForTimeout(16_000);
  expect(ids()).toBe('s1');
});

test('a note: what another program wrote is there after a reload, and stays with what is typed here', async () => {
  const at = noteFile();
  // It opens on the newest note.
  await openIn('Notes');
  const note = shell().locator('.ProseMirror').first();
  await expect(note).toContainText('Last line.');
  await shell().waitForTimeout(500);
  fs.writeFileSync(at, '# Plan\n\nFirst line, by them.\n\nLast line.\n');
  await shell().reload();
  await expect(note).toContainText('by them', { timeout: 20_000 });
  await note.getByText('Last line.').click();
  await shell().keyboard.press('End');
  await shell().keyboard.type(' Mine.');
  await expect.poll(() => fs.readFileSync(at, 'utf8')).toBe('# Plan\n\nFirst line, by them.\n\nLast line. Mine.\n');
  await shell().waitForTimeout(16_000);
  expect(fs.readFileSync(at, 'utf8')).toBe('# Plan\n\nFirst line, by them.\n\nLast line. Mine.\n');
});

test('words typed between two writes of another program are always kept somewhere, whatever the timing', async () => {
  test.setTimeout(240_000);
  const texts = () => [noteFile(), ...fs.readdirSync(path.join(userData, 'workspace', 'notes'), { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.md')).map((f) => path.join(userData, 'workspace', 'notes', f))].map((f) => fs.readFileSync(f, 'utf8')).join('\0');
  const back = () => shell().evaluate(() => window.dispatchEvent(new Event('focus')));
  await openIn('Notes');
  const note = shell().locator('.ProseMirror').first();
  await expect(note).toContainText('Last line.');
  const keep = shell().getByRole('button', { name: 'Keep mine' }).first();
  for (const gap of [0, 200, 400, 450, 500, 550, 600, 700, 900, 1500, 3000]) {
    fs.writeFileSync(noteFile(), `# Plan ${gap}\n\nTheirs first ${gap}.\n`);
    await back();
    await expect(note).toContainText(`Theirs first ${gap}.`);
    await note.click();
    await shell().keyboard.press('Control+a');
    await shell().keyboard.insertText(`typed at ${gap}`);
    await shell().waitForTimeout(gap);
    fs.writeFileSync(noteFile(), `# Plan ${gap}\n\nTheirs second ${gap}.\n`);
    await back();
    await expect(async () => {
      expect(await keep.isVisible() || (await note.innerText()).includes(`Theirs second ${gap}.`)).toBe(true);
    }).toPass({ timeout: 10_000 });
    await expect.poll(texts, { message: `typed ${gap} ms before the second write` }).toContain(`typed at ${gap}`);
    if (await keep.isVisible()) { await keep.click(); await expect(keep).toHaveCount(0); await expect.poll(() => fs.readFileSync(noteFile(), 'utf8')).toContain(`typed at ${gap}`); }
  }
});

test('a deck: slides changed here and written over by another program are kept as a copy, and nothing is copied when they are in there', async () => {
  const back = () => shell().evaluate(() => window.dispatchEvent(new Event('focus')));
  await deleteFour();
  await expect.poll(saved).toBe(deck('one', 'two', 'three'));
  // Made from the deck as it is now: nothing of what was done here is missing.
  fs.writeFileSync(file(), deck('one', 'three'));
  await back();
  await expect.poll(names).toBe('one three');
  expect(decks()).toHaveLength(1);
  await slides().filter({ has: shell().locator('.slide-title', { hasText: 'three' }) }).click();
  await shell().keyboard.press('Delete');
  await expect.poll(saved).toBe(deck('one'));
  // Made from what it had read before.
  fs.writeFileSync(file(), deck('one', 'three', 'five'));
  await back();
  await expect.poll(names).toBe('one three five');
  await expect.poll(decks).toEqual([deck('one'), deck('one', 'three', 'five')].sort());
  // It says so, and shows the copy.
  const line = shell().locator('.ui-undo', { hasText: 'Another program changed “Numbers”. Your version is kept.' });
  await expect(line).toBeVisible();
  await line.getByRole('button', { name: 'Show' }).click();
  await expect(line).toHaveCount(0);
  await expect.poll(names).toBe('one');
});

test('words put aside are said in one line, which opens the version that has them', async () => {
  const back = () => shell().evaluate(() => window.dispatchEvent(new Event('focus')));
  await openIn('Notes');
  const note = shell().locator('.ProseMirror').first();
  await expect(note).toContainText('Last line.');
  await note.click();
  await shell().keyboard.press('Control+a');
  await shell().keyboard.insertText('All of it mine.');
  await expect.poll(() => fs.readFileSync(noteFile(), 'utf8')).toContain('All of it mine.');
  // Read by the other program first: nothing is missing, and nothing is said.
  const line = shell().locator('.ui-undo', { hasText: 'Another program changed “Plan”. Your words are kept.' });
  fs.writeFileSync(noteFile(), `${fs.readFileSync(noteFile(), 'utf8').trimEnd()}\n\nAnd theirs.\n`);
  await back();
  await expect(note).toContainText('And theirs.');
  await expect(line).toHaveCount(0);
  await note.getByText('And theirs.').click();
  await shell().keyboard.press('End');
  await shell().keyboard.insertText(' Mine again.');
  await expect.poll(() => fs.readFileSync(noteFile(), 'utf8')).toContain('Mine again.');
  fs.writeFileSync(noteFile(), '# Plan\n\nOnly theirs.\n');
  await back();
  await expect(note).toContainText('Only theirs.');
  await expect(line).toBeVisible();
  if (process.env.SHOTS) await shell().screenshot({ path: `${process.env.SHOTS}/kept-line.png` });
  await line.getByRole('button', { name: 'Show' }).click();
  await expect(shell().getByLabel('The note as it was')).toContainText('And theirs. Mine again.');
  if (process.env.SHOTS) await shell().screenshot({ path: `${process.env.SHOTS}/kept-version.png` });
});

test('a board changed at one spot here and by another program asks which to keep', async () => {
  const at = path.join(userData, 'workspace', 'boards', 'Offsite', 'Ideas.json');
  const board = (text: string) => ({ version: 1, items: [{ id: 's1', type: 'sticky', x: 0, y: 0, w: 180, h: 180, color: 'yellow', text }] });
  const text = () => (JSON.parse(fs.readFileSync(at, 'utf8')) as { items: { text: string }[] }).items[0]!.text;
  fs.mkdirSync(path.dirname(at), { recursive: true });
  fs.writeFileSync(at, JSON.stringify(board('Book the hall')));
  await openIn('Whiteboard', 'Ideas');
  const sticky = shell().getByRole('application', { name: 'Whiteboard' }).getByLabel(/^Sticky: /);
  await expect(sticky).toBeVisible();
  fs.writeFileSync(at, JSON.stringify(board('Book their hall')));
  await sticky.dblclick();
  await shell().keyboard.press('Control+a');
  await shell().keyboard.type('Book my hall');
  await shell().keyboard.press('Escape');
  const asks = shell().locator('.ui-undo', { hasText: '“Ideas” was changed somewhere else too.' });
  await expect(asks).toBeVisible({ timeout: 10_000 });
  if (process.env.SHOTS) await shell().screenshot({ path: `${process.env.SHOTS}/which-version.png` });
  expect(text()).toBe('Book their hall');
  await asks.getByRole('button', { name: 'Keep mine' }).click();
  await expect.poll(text).toBe('Book my hall');
  await expect(asks).toHaveCount(0);
});
