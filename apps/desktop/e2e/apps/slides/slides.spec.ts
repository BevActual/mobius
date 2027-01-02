import { expect, test, type Locator } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { barShare, barTools, launch, resizeWindow, runTool, startFixture, type Fixture, type Launched, removeTestData } from '../../harness';
import { callsTool, says, startModel, type ModelFixture, type ModelReply } from '../../model-fixture';

let fixture: Fixture;
let model: ModelFixture | undefined;
let mobius: Launched | undefined;
let userData: string;
const DECK = '<!-- style: warm -->\n### Offsite 2027\n# Lisbon, together\nNotes: Welcome everyone.\n\n---\n\n### Why\n## Plan next year in one place\n- Three days, eight people\n- No laptops on day two\n';
test.beforeEach(async () => {
  fixture = await startFixture();
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-slides-'));
  fs.mkdirSync(path.join(userData, 'workspace', 'slides', 'Presentations'), { recursive: true });
  fs.writeFileSync(file(), DECK);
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
const page = (): Locator => shell().locator('.slides-page');
const nav = (): Locator => page().getByRole('navigation', { name: 'Slides' });
/** Its slides, without New slide at the end of them. */
const slides = (): Locator => nav().getByRole('button', { name: /^Slide \d/ });
/** A tool in the bar, or beside what is picked on the slide. */
const beside = (): Locator => shell().getByRole('toolbar', { name: /^Chosen box/ });
const tool = (name: string | RegExp): Locator => barTools(shell()).or(beside()).getByRole('button', { name, ...(typeof name === 'string' ? { exact: true } : {}) });
/** What is done to a picked box, behind the three dots beside it. */
const more = async (row: string | RegExp) => { await tool('More').click(); await shell().getByRole('menuitem', { name: row }).click(); };
const pressPlay = (): Locator => shell().locator('.one-bar').getByRole('button', { name: 'Play', exact: true });
const format = (): Locator => shell().getByRole('complementary', { name: 'Format' });
function file() { return path.join(userData, 'workspace', 'slides', 'Presentations', 'Offsite kickoff.md'); }

/** Format, from the deck's own menu. */
const openFormat = async () => { await runTool(shell(), 'Format'); await expect(format()).toBeVisible(); };

async function start(replies: ModelReply[] = [], list = true, env: Record<string, string> = {}): Promise<void> {
  model = await startModel(replies);
  mobius = await launch(fixture.origin + '/', { userData, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model', ...env } });
  await expect(shell().getByRole('textbox', { name: 'Message Mobius' })).toBeEnabled({ timeout: 15_000 });
  // The CI window is small and Mobius is pinned beside in tests: give the slide, its notes and the inspector room.
  await resizeWindow(mobius.app, 1440, 900);
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill(list ? 'Offsite kickoff' : 'Slides');
  if (list) await expect(shell().getByRole('option').first()).toHaveAccessibleName(/^Offsite kickoff/);
  await shell().keyboard.press('Enter');
  if (!list) return;
  await expect(slides()).toHaveCount(2);
}

test('a deck open has its slides at the foot, and every deck by its first slide where Slides opens', async () => {
  await start([], false);
  const wall = shell().getByRole('dialog', { name: 'Slides', exact: true }).getByRole('group', { name: 'Carry on' });
  await expect(wall).toContainText('Lisbon, together');
  await expect(nav()).toHaveCount(0);
  await wall.getByRole('button', { name: /^Offsite kickoff/ }).click();
  await expect(slides()).toHaveCount(2);
  // The deck's own menu goes back to every deck.
  await runTool(shell(), /^All decks/);
  await expect(shell().getByRole('button', { name: /^Offsite kickoff/ }).last()).toBeVisible();
});

test('Ctrl+K on words inside a deck opens it at the slide that has them', async () => {
  await start();
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('laptops');
  await shell().getByRole('option', { name: /Offsite kickoff.*laptops/ }).click();
  await expect(nav().getByRole('button', { name: /^Slide 2: Plan next year/ })).toHaveAttribute('aria-current', 'true');
});

test('a deck is a Markdown file of slides, edited on the slide and played full screen', async () => {
  await start();
  await nav().getByRole('button', { name: /^Slide 2: Plan next year/ }).click();
  const title = page().getByRole('textbox', { name: 'Title' });
  await title.fill('Plan 2027 together');
  await expect.poll(() => fs.readFileSync(file(), 'utf8')).toContain('## Plan 2027 together\n- Three days, eight people');
  await page().getByRole('textbox', { name: 'Presenter notes' }).fill('Keep it short.');
  await runTool(shell(), 'New slide');
  await expect(slides()).toHaveCount(3);
  await page().getByRole('textbox', { name: 'Title' }).fill('Questions?');
  await openFormat();
  await format().getByRole('radiogroup', { name: 'Slide style' }).getByRole('radio', { name: 'Accent' }).click();
  await expect.poll(() => fs.readFileSync(file(), 'utf8')).toContain('---\n\n<!-- style: accent -->\n## Questions?');
  expect(fs.readFileSync(file(), 'utf8')).toContain('Notes:\nKeep it short.');

  await pressPlay().click();
  const play = shell().getByRole('dialog', { name: /^Playing slide 3 of 3/ });
  await expect(play).toContainText('Questions?');
  await shell().keyboard.press('ArrowLeft');
  await expect(shell().getByRole('dialog', { name: /^Playing slide 2 of 3/ })).toContainText('Plan 2027 together');
  // A number and Return jumps; P shows the presenter's view with the next slide and the notes.
  await shell().keyboard.press('1');
  await shell().keyboard.press('Enter');
  await expect(shell().getByRole('dialog', { name: /^Playing slide 1 of 3/ })).toContainText('Lisbon, together');
  await shell().keyboard.press('p');
  await expect(shell().getByRole('dialog', { name: /^Playing slide 1 of 3/ })).toContainText('Welcome everyone.');
  await shell().keyboard.press('Escape');
  await expect(shell().getByRole('dialog', { name: /^Playing/ })).toHaveCount(0);
  // The inspector's Deck pane holds the deck's length and Play from the start.
  await format().getByRole('radiogroup', { name: 'Show' }).getByRole('radio', { name: 'Deck' }).click();
  await expect(format()).toContainText('3 slides');
  await format().getByRole('button', { name: 'Play from the start' }).click();
  await expect(shell().getByRole('dialog', { name: /^Playing slide 1 of 3/ })).toBeVisible();
  await shell().keyboard.press('Escape');
});

test('slides are picked, moved and duplicated from the navigator by key, and Undo takes each step back', async () => {
  await start();
  await nav().getByRole('button', { name: /^Slide 2: Plan next year/ }).click();
  // Alt+Up moves the picked slide up, and it stays picked.
  await shell().keyboard.press('Alt+ArrowUp');
  await expect.poll(() => fs.readFileSync(file(), 'utf8').indexOf('Plan next year')).toBeLessThan(fs.readFileSync(file(), 'utf8').indexOf('Lisbon, together'));
  await expect(nav().getByRole('button', { name: /^Slide 1: Plan next year/ })).toHaveAttribute('aria-current', 'true');
  // Ctrl+D duplicates it after itself.
  await shell().keyboard.press('Control+d');
  await expect(slides()).toHaveCount(3);
  await expect.poll(() => fs.readFileSync(file(), 'utf8').split('## Plan next year').length - 1).toBe(2);
  // Undo takes the duplicate back, then the move.
  await shell().keyboard.press('Control+z');
  await expect(slides()).toHaveCount(2);
  await shell().keyboard.press('Control+z');
  await expect.poll(() => fs.readFileSync(file(), 'utf8')).toBe(DECK);
  // Undo puts the pick back on the slide first picked (slide 2); a new slide from a layout comes in after it.
  await runTool(shell(), 'Section');
  await expect(nav().getByRole('button', { name: /^Slide 3: Untitled/ })).toBeVisible();
  await expect.poll(() => fs.readFileSync(file(), 'utf8')).toMatch(/---\n\n<!-- style: dark -->\n$/);
  // Delete is one click because Undo brings the slide back.
  await nav().getByRole('button', { name: /^Slide 3: / }).click({ button: 'right' });
  await shell().getByRole('menuitem', { name: 'Delete slide' }).click();
  await expect(slides()).toHaveCount(2);
  await shell().keyboard.press('Control+z');
  await expect(nav().getByRole('button', { name: /^Slide 3: Untitled/ })).toBeVisible();
});

test('a new deck says where words go, takes its name from its first slide, and a layout keeps the words', async () => {
  await start();
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('New deck');
  await shell().getByRole('option', { name: /^New deck(?! of)/ }).first().click();
  const made = () => path.join(userData, 'workspace', 'slides', 'Presentations', 'Untitled deck.md');
  await expect.poll(() => fs.existsSync(made())).toBe(true);
  // Nothing made up is in the file, so nothing can be left in and played.
  expect(fs.readFileSync(made(), 'utf8')).toBe('<!-- slide -->\n');
  const title = page().getByRole('textbox', { name: 'Title' });
  await expect(title).toHaveValue('');
  if (process.env.MOBIUS_SCREENS) await shell().screenshot({ path: `${process.env.MOBIUS_SCREENS}/slides-new-deck.png` });
  await title.fill('Q4 results');
  await page().getByRole('textbox', { name: 'Bullets, one a line' }).fill('Up 12%');
  await expect.poll(() => fs.readFileSync(made(), 'utf8')).toBe('## Q4 results\n- Up 12%\n');
  await expect(shell().getByRole('button', { name: /^Q4 results/ }).first()).toBeVisible();
  await openFormat();
  await format().getByRole('button', { name: 'Section', exact: true }).click();
  await expect.poll(() => fs.readFileSync(made(), 'utf8')).toBe('<!-- style: dark -->\n## Q4 results\n- Up 12%\n');
  // Back on the Desk, Slides has the deck under its new name.
  await shell().keyboard.press('Alt+Home');
  await expect(shell().getByRole('region', { name: 'The Desk' }).getByRole('button', { name: /Q4 results/ }).first()).toBeVisible();
});

test('slides Mobius adds are marked in the navigator until kept', async () => {
  await start([
    callsTool('files-edit', { path: 'slides/Presentations/Offsite kickoff.md', old: '- No laptops on day two\n', new: '- No laptops on day two\n\n---\n\n### Agenda\n## Three days\n- 12: arrive\n- 13: plan on the terrace\n- 14: wrap up\n' }),
    says(['I added an agenda slide.']),
  ]);
  const composer = shell().getByRole('textbox', { name: 'Message Mobius' });
  await composer.fill('Add an agenda slide');
  await composer.press('Enter');
  await shell().getByRole('log', { name: 'Conversation' }).getByRole('button', { name: 'Allow once' }).click();
  await expect(shell().getByRole('log', { name: 'Conversation' }).locator('.msg.assistant')).toHaveText('I added an agenda slide.');
  await expect(slides()).toHaveCount(3);
  await expect(nav().getByRole('button', { name: 'Slide 3: Three days (proposed by Mobius)' })).toBeVisible();
  await expect(nav().locator('[data-proposed]')).toHaveCount(1);
  await page().getByRole('status').getByRole('button', { name: 'Keep' }).click();
  await expect(nav().locator('[data-proposed]')).toHaveCount(0);
  expect(fs.readFileSync(file(), 'utf8')).toContain('## Three days');
});

test('the slide in view lays itself out when Mobius rewrites it, only its new parts, and typing moves nothing', async () => {
  await start([
    callsTool('files-edit', { path: 'slides/Presentations/Offsite kickoff.md', old: '- No laptops on day two\n', new: '- No laptops on day two\n- Dinner by the river\n- A walk at dawn\n\n---\n\n## Three days\n- 12: arrive\n' }),
    says(['Two more lines.']),
  ]);
  await nav().getByRole('button', { name: /^Slide 2: Plan next year/ }).click();
  await shell().evaluate(() => {
    const seen: string[] = [];
    (window as unknown as { moved: string[] }).moved = seen;
    const real = Element.prototype.animate;
    Element.prototype.animate = function (frames, timing) {
      const first = (Array.isArray(frames) ? frames[0] : {}) as Record<string, string>;
      if (first.scale && this.closest('.slides-canvas')) seen.push(this.textContent ?? '');
      return real.call(this, frames, timing);
    };
  });
  const moved = () => shell().evaluate(() => (window as unknown as { moved: string[] }).moved.splice(0));
  await page().getByRole('textbox', { name: 'Title' }).fill('Plan two years');
  await expect.poll(() => fs.readFileSync(file(), 'utf8')).toContain('Plan two years');
  expect(await moved()).toEqual([]);
  const composer = shell().getByRole('textbox', { name: 'Message Mobius' });
  await composer.fill('Add two lines');
  await composer.press('Enter');
  await shell().getByRole('log', { name: 'Conversation' }).getByRole('button', { name: 'Allow once' }).click();
  await expect(page().getByRole('textbox', { name: 'Bullets, one a line' })).toHaveValue(/A walk at dawn$/);
  expect(await moved()).toEqual(['Dinner by the river', 'A walk at dawn']);
});

test('Discard takes out only the slides Mobius added, and what was typed since stays', async () => {
  await start([
    callsTool('files-edit', { path: 'slides/Presentations/Offsite kickoff.md', old: '- No laptops on day two\n', new: '- No laptops on day two\n\n---\n\n### Agenda\n## Three days\n- 12: arrive\n' }),
    says(['I added an agenda slide.']),
  ]);
  const composer = shell().getByRole('textbox', { name: 'Message Mobius' });
  await composer.fill('Add an agenda slide');
  await composer.press('Enter');
  await shell().getByRole('log', { name: 'Conversation' }).getByRole('button', { name: 'Allow once' }).click();
  await expect(nav().locator('[data-proposed]')).toHaveCount(1);
  await expect(shell().getByRole('log', { name: 'Conversation' }).locator('.msg.assistant')).toHaveText('I added an agenda slide.');
  await nav().getByRole('button', { name: /^Slide 2: Plan next year/ }).click();
  await page().getByRole('textbox', { name: 'Title' }).fill('Plan two years');
  await expect.poll(() => fs.readFileSync(file(), 'utf8')).toContain('Plan two years');
  await expect(nav().locator('[data-proposed]'), 'an edited slide is not counted as Mobius\'s').toHaveCount(1);
  await page().getByRole('status').getByRole('button', { name: 'Discard' }).click();
  await expect(slides()).toHaveCount(2);
  await expect(nav().getByRole('button', { name: /^Slide 2: Plan two years/ })).toBeVisible();
  await expect.poll(() => fs.readFileSync(file(), 'utf8')).not.toContain('### Agenda');
  expect(fs.readFileSync(file(), 'utf8')).toContain('Plan two years');
});

test('a picture is kept beside the deck, a skipped slide is left out of Play, and a transition is written down', async () => {
  await start();
  await nav().getByRole('button', { name: /^Slide 2: Plan next year/ }).click();
  // A picture added to the slide is saved in "<deck> files/" and written into the slide as an image line.
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
  await page().locator('input[type="file"][accept="image/*"]').setInputFiles({ name: 'site.png', mimeType: 'image/png', buffer: png });
  await expect.poll(() => fs.readFileSync(file(), 'utf8')).toContain('![](Offsite%20kickoff%20files/site.png)');
  expect(fs.existsSync(path.join(userData, 'workspace', 'slides', 'Presentations', 'Offsite kickoff files', 'site.png'))).toBe(true);
  await expect(page().locator('.slides-canvas img.slide-picture')).toBeVisible();
  // A second picture on the same slide goes in a box of its own, picked, to move and size; the first stays.
  await page().locator('input[type="file"][accept="image/*"]').setInputFiles({ name: 'logo.png', mimeType: 'image/png', buffer: png });
  await expect.poll(() => fs.readFileSync(file(), 'utf8')).toContain('<!-- box: {"kind":"picture","x":30,"y":25,"w":40,"h":50,"src":"Offsite%20kickoff%20files/logo.png"} -->');
  expect(fs.readFileSync(file(), 'utf8')).toContain('![](Offsite%20kickoff%20files/site.png)');
  await expect(page().locator('.slides-canvas .slide-box[data-kind="picture"] img.slide-box-picture')).toBeVisible();
  await expect(beside()).toBeVisible();
  // Slide 1 is skipped and moves on with Push.
  await nav().getByRole('button', { name: /^Slide 1: Lisbon/ }).click();
  await openFormat();
  await format().getByRole('switch', { name: 'Skip this slide' }).check();
  await format().getByRole('combobox', { name: 'Transition' }).selectOption('push');
  await expect.poll(() => fs.readFileSync(file(), 'utf8')).toMatch(/^<!-- style: warm -->\n<!-- skip -->\n<!-- transition: push -->\n### Offsite 2027/);
  await expect(nav().getByRole('button', { name: /^Slide 1: Lisbon, together \(skipped\)/ })).toBeVisible();
  // Play from the start begins on the first slide not skipped.
  await format().getByRole('radiogroup', { name: 'Show' }).getByRole('radio', { name: 'Deck' }).click();
  await format().getByRole('button', { name: 'Play from the start' }).click();
  await expect(shell().getByRole('dialog', { name: /^Playing slide 2 of 2/ })).toContainText('Plan next year');
  await shell().keyboard.press('Escape');
});

test('the top bar: a slide of each layout in Add, Format from the deck’s menu, and style, transition and Play from the start by name', async () => {
  await start();
  await expect(tool('Add')).toBeVisible();
  await expect(format()).toHaveCount(0);
  await openFormat();
  await runTool(shell(), 'Format');
  await expect(format()).toHaveCount(0);
  await nav().getByRole('button', { name: /^Slide 2: Plan next year/ }).click();
  await runTool(shell(), 'Dark style');
  await runTool(shell(), 'Push transition');
  await expect.poll(() => fs.readFileSync(file(), 'utf8')).toMatch(/<!-- style: dark -->[\s\S]*<!-- transition: push -->[\s\S]*## Plan next year/);
  await runTool(shell(), 'Dark style on every slide');
  await expect.poll(() => fs.readFileSync(file(), 'utf8')).not.toContain('style: warm');
  await runTool(shell(), 'Section');
  await expect(nav().getByRole('button', { name: /^Slide 3: Untitled/ })).toBeVisible();
  await runTool(shell(), 'Play from the start');
  await expect(shell().getByRole('dialog', { name: /^Playing slide 1 of 3/ })).toBeVisible();
  await shell().keyboard.press('Escape');
});

test('a text box and a shape are put on a slide, typed in, moved, colored and kept in the file', async () => {
  await start();
  const canvas = page().locator('.slides-canvas');
  // Add, Text box: the box is placed and its words are typed at once.
  await runTool(shell(), 'Text box');
  await expect(tool('Text color')).toBeVisible();
  await canvas.getByRole('textbox', { name: 'Text box words' }).fill('Doors at 9');
  await shell().keyboard.press('Escape');
  await expect.poll(() => fs.readFileSync(file(), 'utf8')).toContain('<!-- box: {"kind":"text","x":30,"y":42,"w":40,"h":14,"text":"Doors at 9"} -->');
  // A rectangle, dragged right and down, then coloured from the bar.
  await runTool(shell(), 'Rectangle');
  const rect = canvas.getByRole('button', { name: 'Rectangle', exact: true });
  await expect(rect).toHaveAttribute('aria-pressed', 'true');
  const face = (await canvas.locator('.slide-face').boundingBox())!;
  const box = (await rect.boundingBox())!;
  await shell().mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await shell().mouse.down();
  await shell().mouse.move(box.x + box.width / 2 + face.width * 0.1, box.y + box.height / 2 + face.height * 0.1, { steps: 6 });
  await shell().mouse.up();
  await expect.poll(() => fs.readFileSync(file(), 'utf8')).toMatch(/"kind":"rect","x":4[78](\.\d)?,"y":(39\.\d|40(\.\d)?)/);
  await tool('Fill').click();
  await shell().getByRole('group', { name: 'Fill' }).getByRole('button', { name: 'Yellow' }).click();
  await expect.poll(() => fs.readFileSync(file(), 'utf8')).toContain('"fill":"#ffcc00"');
  if (process.env.MOBIUS_SCREENS) {
    await shell().waitForTimeout(400);
    await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'slides-boxes.png') });
  }
  // Send backward puts it behind the text box; the navigator's picture of the slide shows both.
  await more('Send backward');
  await expect.poll(() => fs.readFileSync(file(), 'utf8')).toMatch(/"kind":"rect"[^\n]*\n<!-- box: \{"kind":"text"/);
  await expect(nav().locator('.slides-thumb[aria-current="true"] .slide-box')).toHaveCount(2);
  // Delete takes the picked box away; Undo puts it back.
  await rect.focus();
  await shell().keyboard.press('Delete');
  await expect.poll(() => fs.readFileSync(file(), 'utf8')).not.toContain('"kind":"rect"');
  await shell().keyboard.press('Control+z');
  await expect.poll(() => fs.readFileSync(file(), 'utf8')).toContain('"kind":"rect"');
});

test('a chart is put on a slide, its numbers typed as a table, and shown as a pie', async () => {
  await start();
  await runTool(shell(), 'Chart');
  await expect(tool('Chart')).toBeVisible();
  await expect(page().locator('.slides-canvas').getByRole('img', { name: 'Column chart of Sales' })).toBeVisible();
  await expect.poll(() => fs.readFileSync(file(), 'utf8')).toContain('"chart":{"type":"column","labels":["Q1","Q2","Q3","Q4"]');
  // Edit data: a table, pasted from Sheets or typed with commas.
  await tool('Chart').click();
  await shell().getByRole('menuitem', { name: 'Edit data…' }).click();
  const sheet = shell().getByRole('dialog', { name: 'Chart data' });
  // Small cells, each in reach of Tab, Enter and the arrows; a block pasted goes over as many as it has.
  const at = (r: number, c: number) => sheet.getByRole('textbox', { name: `Row ${r} column ${c}`, exact: true });
  await expect(at(2, 2)).toBeFocused();
  await expect(at(2, 1)).toHaveValue('Q1');
  await at(1, 2).evaluate((el) => { const d = new DataTransfer(); d.setData('text/plain', 'People\n3\n4\n1\n'); el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })); });
  await at(2, 1).fill('Design');
  await at(2, 1).press('Enter');
  await expect(at(3, 1)).toBeFocused();
  await shell().keyboard.type('Build');
  await at(4, 1).fill('Sales');
  await at(5, 1).fill('');
  await at(5, 2).fill('');
  await sheet.getByRole('button', { name: 'Done' }).click();
  await expect.poll(() => fs.readFileSync(file(), 'utf8')).toContain('"labels":["Design","Build","Sales"],"series":[{"name":"People","values":[3,4,1]}]');
  // A table is typed through with Tab: a click takes the whole cell, and the end of a row goes on to the next. A new column is clicked into.
  await tool('Chart').click();
  await shell().getByRole('menuitem', { name: 'Edit data…' }).click();
  await at(1, 2).click();
  await shell().keyboard.type('Before');
  await at(1, 3).click();
  for (const word of ['After', 'Jan', '5', '6', 'Feb', '7', '8', 'Mar', '9', '10', 'Apr', '11', '12']) {
    await shell().keyboard.type(word);
    await shell().keyboard.press('Tab');
  }
  await expect(at(6, 1)).toBeFocused();
  await expect(at(1, 5)).toHaveCount(0);
  await sheet.getByRole('button', { name: 'Done' }).click();
  await expect.poll(() => fs.readFileSync(file(), 'utf8')).toContain('"labels":["Jan","Feb","Mar","Apr"],"series":[{"name":"Before","values":[5,7,9,11]},{"name":"After","values":[6,8,10,12]}]');
  await tool('Chart').click();
  await shell().getByRole('menuitemcheckbox', { name: 'Pie' }).click();
  await expect.poll(() => fs.readFileSync(file(), 'utf8')).toContain('"type":"pie"');
  await expect(page().locator('.slides-canvas').getByRole('img', { name: 'Pie chart of Before' })).toBeVisible();
  if (process.env.MOBIUS_SCREENS) {
    await shell().waitForTimeout(400);
    await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'slides-chart.png') });
  }
});

test('a deck’s theme sets every slide’s colors and fonts, and a plain deck stays plain', async () => {
  await start();
  await openFormat();
  await format().getByRole('radiogroup', { name: 'Show' }).getByRole('radio', { name: 'Deck' }).click();
  await format().getByRole('radiogroup', { name: 'Palette' }).getByRole('radio', { name: 'Ocean' }).click();
  await format().getByRole('combobox', { name: 'Heading font' }).selectOption('serif');
  await format().getByRole('radiogroup', { name: 'Accent color' }).getByRole('radio', { name: 'Orange' }).click();
  await expect.poll(() => fs.readFileSync(file(), 'utf8').split('\n')[0]).toBe('<!-- theme: {"palette":"ocean","heading":"serif","accent":"#f76b15"} -->');
  // The slides are still the same two, and the canvas draws the theme: Ocean's warm style, a serif title.
  await expect(slides()).toHaveCount(2);
  const face = page().locator('.slides-canvas .slide-face');
  await expect.poll(() => face.evaluate((el) => getComputedStyle(el).backgroundImage)).toContain('rgb(127, 209, 199)');
  await expect.poll(() => face.locator('.slide-title').evaluate((el) => getComputedStyle(el).fontFamily)).toContain('Georgia');
  if (process.env.MOBIUS_SCREENS) {
    await nav().getByRole('button', { name: /^Slide 2: Plan next year/ }).click();
    await shell().waitForTimeout(400);
    await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'slides-theme.png') });
  }
  // The same palettes are found by name (Ctrl+K).
  await runTool(shell(), 'Mono palette');
  await expect.poll(() => fs.readFileSync(file(), 'utf8')).toContain('"palette":"mono"');
  // Back to Classic, Sans and the palette's own accent: the theme line goes, and the deck is as it was.
  await format().getByRole('radiogroup', { name: 'Palette' }).getByRole('radio', { name: 'Classic' }).click();
  await format().getByRole('combobox', { name: 'Heading font' }).selectOption('sans');
  await format().getByRole('radiogroup', { name: 'Accent color' }).getByRole('radio', { name: "The palette's own" }).click();
  await expect.poll(() => fs.readFileSync(file(), 'utf8')).not.toContain('theme:');
});

test('PowerPoint: the deck saves as a .pptx with its notes, chart and build, and a .pptx opens again as a new deck', async () => {
  fs.writeFileSync(file(), '<!-- theme: {"palette":"ocean","heading":"serif"} -->\n\n' + DECK.replace('---\n\n### Why', '---\n\n<!-- style: dark -->\n<!-- transition: push -->\n<!-- build -->\n### Why').replace('- No laptops on day two\n', '- No laptops on day two\n\n<!-- box: {"kind":"chart","x":55,"y":20,"w":40,"h":50,"chart":{"type":"column","labels":["Q1","Q2"],"series":[{"name":"Sales","values":[12,18]}]}} -->\n'));
  await start();
  await barShare(shell()).click();
  await shell().getByRole('menuitem', { name: 'Export as PowerPoint' }).click();
  await expect(shell().getByRole('status').filter({ hasText: 'Saved to Exports/Offsite kickoff.pptx' })).toBeVisible();
  const pptx = fs.readFileSync(path.join(userData, 'workspace', 'Exports', 'Offsite kickoff.pptx'));
  expect(pptx.subarray(0, 2).toString()).toBe('PK');
  // The chart went as a chart with its workbook, and the first slide's notes as its notes page.
  const names = pptx.toString('latin1');
  expect(names).toContain('ppt/charts/chart1.xml');
  expect(names).toContain('ppt/embeddings/Microsoft_Excel_Worksheet1.xlsx');
  expect(names).toContain('ppt/notesSlides/notesSlide1.xml');

  const chooser = shell().waitForEvent('filechooser');
  await runTool(shell(), 'Open a PowerPoint file…');
  await (await chooser).setFiles({ name: 'Kickoff from PowerPoint.pptx', mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', buffer: pptx });
  const opened = path.join(userData, 'workspace', 'slides', 'Presentations', 'Kickoff from PowerPoint.md');
  await expect.poll(() => (fs.existsSync(opened) ? fs.readFileSync(opened, 'utf8') : '')).toContain('Notes:\nWelcome everyone.');
  const md = fs.readFileSync(opened, 'utf8');
  expect(md.split('\n---\n')).toHaveLength(2);
  expect(md).toContain('Plan next year in one place');
  // Bullets one at a time went as a fade on each bullet, and came back as a build.
  expect(md).toContain('<!-- build -->\n### Why');
  // The look came back with it: the deck's palette and heading font, the second slide dark and pushed in.
  expect(md.startsWith('<!-- theme: {"palette":"ocean","heading":"serif"} -->\n\n')).toBe(true);
  expect(md).toContain('<!-- style: dark -->\n<!-- transition: push -->\n<!-- build -->\n### Why');
  // The chart came back as a chart, in its place.
  expect(md).toContain('"chart":{"labels":["Q1","Q2"],"series":[{"name":"Sales","values":[12.0,18.0]}],"type":"column"}');
  await expect(shell().getByRole('status').filter({ hasText: 'Opened Kickoff from PowerPoint.pptx as a deck of 2 slides.' })).toBeVisible();
  await expect(slides()).toHaveCount(2);
  if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(400); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'slides-pptx-opened.png') }); }
});

test('bullets one at a time: Play brings each bullet in before the next slide, and back takes it away; L is a laser pointer', async () => {
  await start();
  await nav().getByRole('button', { name: /^Slide 2: Plan next year/ }).click();
  await openFormat();
  await format().getByRole('switch', { name: 'Bullets one at a time' }).click();
  await expect.poll(() => fs.readFileSync(file(), 'utf8')).toContain('---\n\n<!-- build -->\n### Why');
  await pressPlay().click();
  const play = shell().getByRole('dialog', { name: /^Playing slide 2 of 2/ });
  const bullet = (name: string) => play.getByRole('listitem').filter({ hasText: name });
  await expect(bullet('Three days')).toBeHidden();
  await expect(bullet('No laptops')).toBeHidden();
  await shell().keyboard.press('ArrowRight');
  await expect(bullet('Three days')).toBeVisible();
  await expect(bullet('No laptops')).toBeHidden();
  await shell().keyboard.press('ArrowRight');
  await expect(bullet('No laptops')).toBeVisible();
  if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(700); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'slides-build.png') }); }
  // All in: back takes the last one away; the first slide, come back to and left again, starts the build over.
  await shell().keyboard.press('ArrowLeft');
  await expect(bullet('No laptops')).toBeHidden();
  await shell().keyboard.press('ArrowLeft');
  await shell().keyboard.press('ArrowLeft');
  await expect(shell().getByRole('dialog', { name: /^Playing slide 1 of 2/ })).toBeVisible();
  await shell().keyboard.press('ArrowRight');
  await expect(bullet('Three days')).toBeHidden();
  // Jumping to the slide shows it whole.
  await shell().keyboard.press('2');
  await shell().keyboard.press('Enter');
  await expect(bullet('No laptops')).toBeVisible();
  // L: the pointer becomes a laser dot that follows it; L again puts the pointer back.
  await shell().keyboard.press('l');
  await shell().mouse.move(400, 300);
  await shell().mouse.move(420, 310);
  const laser = shell().getByRole('img', { name: 'Laser pointer' });
  await expect(laser).toBeVisible();
  await expect.poll(async () => { const b = await laser.boundingBox(); return b ? Math.round(b.x + b.width / 2) : null; }).toBe(420);
  await shell().keyboard.press('l');
  await expect(laser).toHaveCount(0);
  await shell().keyboard.press('Escape');
});

test('a box being moved snaps to the slide’s middle and shows the line it meets; Alt holds it free', async () => {
  await start();
  const canvas = page().locator('.slides-canvas');
  await runTool(shell(), 'Rectangle');
  const rect = canvas.getByRole('button', { name: 'Rectangle', exact: true });
  const face = (await canvas.locator('.slide-face').boundingBox())!;
  const drag = async (dx: number, dy: number, alt: boolean) => {
    const box = (await rect.boundingBox())!;
    const from = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    await shell().mouse.move(from.x, from.y);
    if (alt) await shell().keyboard.down('Alt');
    await shell().mouse.down();
    await shell().mouse.move(from.x + face.width * dx, from.y + face.height * dy, { steps: 8 });
  };
  // Its left edge comes to 49.6% and its middle to 50.6% down: it is pulled onto both middles of the slide.
  await drag(0.116, 0.006, false);
  await expect(canvas.locator('.slide-guide')).toHaveCount(2);
  if (process.env.MOBIUS_SCREENS) await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'slides-snap.png') });
  await shell().mouse.up();
  await expect.poll(() => fs.readFileSync(file(), 'utf8')).toContain('"kind":"rect","x":50,"y":30,');
  await expect(canvas.locator('.slide-guide')).toHaveCount(0);
  // With Alt held it goes exactly where it is put.
  await drag(-0.004, 0, true);
  await expect(canvas.locator('.slide-guide')).toHaveCount(0);
  await shell().mouse.up();
  await shell().keyboard.up('Alt');
  await expect.poll(() => fs.readFileSync(file(), 'utf8')).toMatch(/"kind":"rect","x":49\.[5-7],"y":30,/);
});

test('Shift+click picks several boxes: Align lines them up, Distribute spaces them, and a drag moves them together', async () => {
  fs.writeFileSync(file(), DECK + '<!-- box: {"kind":"rect","x":10,"y":20,"w":10,"h":10,"text":"One"} -->\n<!-- box: {"kind":"rect","x":30,"y":50,"w":10,"h":10,"text":"Two"} -->\n<!-- box: {"kind":"rect","x":80,"y":35,"w":10,"h":20,"text":"Three"} -->\n');
  await start();
  await slides().nth(1).click();
  const canvas = page().locator('.slides-canvas');
  const box = (name: string) => canvas.getByRole('button', { name: `Rectangle: ${name}`, exact: true });
  const boxesIn = () => [...fs.readFileSync(file(), 'utf8').matchAll(/<!-- box: (\{.*\}) -->/g)].map((m) => JSON.parse(m[1]!) as { x: number; y: number; text: string });
  await box('One').click();
  await box('Two').click({ modifiers: ['Shift'] });
  await box('Three').click({ modifiers: ['Shift'] });
  for (const n of ['One', 'Two', 'Three']) await expect(box(n)).toHaveAttribute('aria-pressed', 'true');

  // Align › Align top: all three on the highest top.
  await more('Align top');
  await expect.poll(() => boxesIn().map((b) => b.y)).toEqual([20, 20, 20]);
  // Distribute across: the middle one moves so the gaps match (10..90, 30 of boxes: gaps of 25).
  await more(/^Distribute across/);
  await expect.poll(() => boxesIn().map((b) => b.x)).toEqual([10, 45, 80]);
  if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(300); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'slides-align.png') }); }

  // A drag on one of them moves all three by the same amount (Alt: no snapping).
  const face = (await canvas.locator('.slide-face').boundingBox())!;
  const from = (await box('Two').boundingBox())!;
  await shell().mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await shell().keyboard.down('Alt');
  await shell().mouse.down();
  await shell().mouse.move(from.x + from.width / 2, from.y + from.height / 2 + face.height * 0.1, { steps: 6 });
  await shell().mouse.up();
  await shell().keyboard.up('Alt');
  await expect.poll(() => boxesIn().map((b) => Math.round(b.y))).toEqual([30, 30, 30]);
  expect(boxesIn().map((b) => b.x)).toEqual([10, 45, 80]);

  // A plain click picks just one again; Shift+click on a picked box leaves it out.
  await box('One').click();
  await expect(box('Two')).toHaveAttribute('aria-pressed', 'false');
  await box('Two').click({ modifiers: ['Shift'] });
  await box('Two').click({ modifiers: ['Shift'] });
  await expect(box('Two')).toHaveAttribute('aria-pressed', 'false');
  await expect(box('One')).toHaveAttribute('aria-pressed', 'true');
  // One box alone lines up on the slide.
  await more('Align center');
  await expect.poll(() => boxesIn()[0]!.x).toBe(45);
});

test('a table is put on a slide, typed in cell by cell, grown a row and a column, pasted into, and kept in the file', async () => {
  await start();
  const canvas = page().locator('.slides-canvas');
  await runTool(shell(), 'Table');
  const table = async (name: string) => { await tool('Rows and columns').click(); await shell().getByRole('menu').getByText(name, { exact: true }).click(); await expect(shell().getByRole('menu')).toHaveCount(0); };
  await expect.poll(() => fs.readFileSync(file(), 'utf8')).toContain('"table":{"header":true,"rows":[["Item","Owner","When"],["","",""],["","",""]]}');

  // Enter types in the cells: Tab goes across, Enter goes down.
  await canvas.getByRole('button', { name: 'Table' }).focus();
  await shell().keyboard.press('Enter');
  const cells = canvas.getByRole('table', { name: 'Table cells' });
  await expect(cells.getByRole('textbox', { name: 'Row 1 column 1' })).toBeFocused();
  await cells.getByRole('textbox', { name: 'Row 2 column 1' }).fill('Venue');
  await shell().keyboard.press('Tab');
  await shell().keyboard.type('Priya');
  await shell().keyboard.press('Enter');
  await expect(cells.getByRole('textbox', { name: 'Row 3 column 2' })).toBeFocused();
  await shell().keyboard.type('Sam');
  await expect.poll(() => fs.readFileSync(file(), 'utf8')).toContain('["Venue","Priya",""],["","Sam",""]');

  // Row below and Column after go by the cell last typed in (row 3, column 2).
  await table('Row below');
  await table('Column after');
  await expect.poll(() => fs.readFileSync(file(), 'utf8')).toContain('["Item","Owner","","When"],["Venue","Priya","",""],["","Sam","",""],["","","",""]');
  await table('Header row');
  await expect.poll(() => fs.readFileSync(file(), 'utf8')).toContain('"header":false');
  await table('Header row');

  // Paste cells: from Sheets (tabs) or typed with commas, they replace the table's.
  await table('Paste cells…');
  const dialog = shell().getByRole('dialog', { name: 'Table cells' });
  await dialog.getByRole('textbox', { name: 'Table cells as text' }).fill('Day\tWhere\tWho\nMon\tLisbon\tEveryone\nTue\tSintra\tDesign\nWed\tHome\t');
  await dialog.getByRole('button', { name: 'Done' }).click();
  await expect.poll(() => fs.readFileSync(file(), 'utf8')).toContain('"rows":[["Day","Where","Who"],["Mon","Lisbon","Everyone"],["Tue","Sintra","Design"],["Wed","Home",""]]');
  await expect(canvas.getByRole('table', { name: 'Table, 4 rows' }).getByRole('columnheader')).toHaveText(['Day', 'Where', 'Who']);
  if (process.env.MOBIUS_SCREENS) {
    await shell().waitForTimeout(400);
    await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'slides-table.png') });
    await canvas.locator('.slide-face').first().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'slides-table-slide.png') });
  }
});

test('a video is put on a slide from a file, kept beside the deck, set to start on its own, and goes into PowerPoint whole', async () => {
  // A one-second clip (MP4), as a camera or screen recorder would give.
  const clip = fs.readFileSync(path.resolve(import.meta.dirname, '../../fixtures', 'clip.mp4'));
  await start();
  await nav().getByRole('button', { name: /^Slide 2: Plan next year/ }).click();
  const chooser = shell().waitForEvent('filechooser');
  await runTool(shell(), 'Video…');
  await (await chooser).setFiles({ name: 'site walk.mp4', mimeType: 'video/mp4', buffer: clip });
  await expect.poll(() => fs.readFileSync(file(), 'utf8')).toContain('<!-- box: {"kind":"video","x":26,"y":26,"w":48,"h":48,"src":"Offsite%20kickoff%20files/site%20walk.mp4"} -->');
  expect(fs.existsSync(path.join(userData, 'workspace', 'slides', 'Presentations', 'Offsite kickoff files', 'site walk.mp4'))).toBe(true);
  await expect(page().locator('.slides-canvas .slide-box[data-kind="video"]')).toBeVisible();

  // Its Playback tool: it starts on its own in Play, and plays round.
  for (const how of ['Start on its own', 'Loop']) { await tool('Playback').click(); await shell().getByRole('menuitemcheckbox', { name: how }).click(); await expect(shell().getByRole('menu')).toHaveCount(0); }
  await expect.poll(() => fs.readFileSync(file(), 'utf8')).toContain('"src":"Offsite%20kickoff%20files/site%20walk.mp4","autoplay":true,"loop":true}');
  if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(600); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'slides-video.png') }); }

  // Export: the clip goes in whole, with a poster frame, and plays when clicked.
  await barShare(shell()).click();
  await shell().getByRole('menuitem', { name: 'Export as PowerPoint' }).click();
  await expect(shell().getByRole('status').filter({ hasText: 'Saved to Exports/Offsite kickoff.pptx' })).toBeVisible({ timeout: 15_000 });
  const pptx = fs.readFileSync(path.join(userData, 'workspace', 'Exports', 'Offsite kickoff.pptx')).toString('latin1');
  expect(pptx).toMatch(/ppt\/media\/media\d+\.mp4/);
});

test('a PowerPoint slide with a cropped picture and a group opens as it was, and goes back so', async () => {
  await start();
  const chooser = shell().waitForEvent('filechooser');
  await runTool(shell(), 'Open a PowerPoint file…');
  await (await chooser).setFiles(path.resolve(import.meta.dirname, '../../fixtures', 'hall-group.pptx'));
  const box = page().locator('.slides-canvas .slide-box[data-kind="picture"]');
  await expect(box).toBeVisible();
  await expect(page().locator('.slides-canvas .slide-box').filter({ hasText: 'in a group' })).toBeVisible();
  // Its left half is cut off: the picture is drawn twice as wide as its box, and begins outside it.
  await expect.poll(() => box.locator('img').evaluate((img) => { const [i, b] = [img.getBoundingClientRect(), img.closest('.slide-box')!.getBoundingClientRect()]; return [Math.round((i.width / b.width) * 10) / 10, Math.round(((b.left - i.left) / b.width) * 10) / 10]; })).toEqual([2, 1]);
  if (process.env.MOBIUS_SCREENS) await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'slides-crop.png') });
  await barShare(shell()).click();
  await shell().getByRole('menuitem', { name: 'Export as PowerPoint' }).click();
  await expect(shell().getByRole('status').filter({ hasText: /Saved to Exports\/.+\.pptx/ })).toBeVisible({ timeout: 15_000 });
  const out = path.join(userData, 'workspace', 'Exports');
  if (process.env.MOBIUS_SCREENS) fs.copyFileSync(path.join(out, fs.readdirSync(out)[0]!), path.join(process.env.MOBIUS_SCREENS, 'group.pptx'));
});

test('a film this window has no decoder for plays in the computer’s own player from Play', async () => {
  const opened = path.join(userData, 'opened.txt');
  const clip = fs.readFileSync(path.resolve(import.meta.dirname, '../../fixtures', 'clip.mp4'));
  await start([], true, { MOBIUS_TEST_OPENED: opened });
  // As Chromium without the codec build answers: no H.264, no AAC.
  await shell().evaluate(() => {
    const own = HTMLMediaElement.prototype.canPlayType;
    HTMLMediaElement.prototype.canPlayType = function (type: string) { return /avc1|mp4a/.test(type) ? '' : own.call(this, type); };
  });
  await nav().getByRole('button', { name: /^Slide 2: Plan next year/ }).click();
  const chooser = shell().waitForEvent('filechooser');
  await runTool(shell(), 'Video…');
  await (await chooser).setFiles({ name: 'site walk.mp4', mimeType: 'video/mp4', buffer: clip });
  await expect(page().locator('.slides-canvas .slide-box[data-kind="video"] [data-elsewhere]')).toBeVisible();

  await pressPlay().click();
  const play = shell().getByRole('dialog', { name: /^Playing slide 2 of / });
  await play.getByRole('button', { name: 'Open in your player' }).click();
  await expect.poll(() => (fs.existsSync(opened) ? fs.readFileSync(opened, 'utf8') : '')).toContain('site walk.mp4');
  // The slide stays where it was: the button does not turn it.
  await expect(shell().getByRole('dialog', { name: /^Playing slide 2 of / })).toBeVisible();
  if (process.env.MOBIUS_SCREENS) await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'slides-film-elsewhere.png') });
  await shell().keyboard.press('Escape');
});

test('Print or save as PDF: every slide not skipped, one to a landscape page', async () => {
  await start();
  // The print dialog itself is the system's: here print only counts the pages it was handed.
  await shell().evaluate(() => { (window as unknown as { printed: number[] }).printed = []; window.print = () => { (window as unknown as { printed: number[] }).printed.push(document.querySelectorAll('.slides-print-page').length); }; });
  await page().getByRole('navigation', { name: 'Slides' }).getByRole('button').first().click();
  await shell().keyboard.press('Control+p');
  await expect.poll(() => shell().evaluate(() => (window as unknown as { printed: number[] }).printed)).toEqual([2]);
  await expect(shell().locator('.slides-print')).toHaveCount(0);
  if (process.env.MOBIUS_SCREENS) {
    await shell().evaluate(() => { window.print = () => undefined; });
    await shell().keyboard.press('Control+p');
    await shell().emulateMedia({ media: 'print' });
    await shell().locator('.slides-print-page').first().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'slides-print.png') });
    await shell().emulateMedia({ media: 'screen' });
  }
});

test('a picture on a slide is cropped by hand and from the keyboard, and shown whole again', async () => {
  // Twice as wide as it is tall, on a box of the same shape (the slide is 16:9): it fills the box.
  const files = path.join(path.dirname(file()), 'Offsite kickoff files');
  fs.mkdirSync(files, { recursive: true });
  fs.writeFileSync(path.join(files, 'hall.svg'), '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="400"><rect width="400" height="400" fill="#0a84ff"/><rect x="400" width="400" height="400" fill="#ffcc00"/></svg>');
  fs.writeFileSync(file(), DECK.replace('- No laptops on day two\n', '- No laptops on day two\n\n<!-- box: {"kind":"picture","x":20,"y":30,"w":45,"h":40,"src":"Offsite%20kickoff%20files/hall.svg"} -->\n'));
  await start();
  await nav().getByRole('button', { name: /^Slide 2: Plan next year/ }).click();
  const box = () => /<!-- box: (.*"kind":"picture".*) -->/.exec(fs.readFileSync(file(), 'utf8'))![1]!;
  const canvas = page().locator('.slides-canvas');
  await canvas.locator('.slide-box[data-kind="picture"]').dblclick();
  const crop = canvas.getByRole('group', { name: 'Crop picture' });
  const left = crop.getByRole('slider', { name: 'Crop from the left side' });
  // The left side dragged to the middle: only the yellow half stays, where it was.
  const [grip, all] = [(await left.boundingBox())!, (await crop.boundingBox())!];
  await shell().mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
  await shell().mouse.down();
  await shell().mouse.move(grip.x + grip.width / 2 + all.width / 2, grip.y + grip.height / 2, { steps: 5 });
  if (process.env.MOBIUS_SCREENS) await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'slides-cropping.png') });
  await shell().mouse.up();
  await expect.poll(() => Math.round(JSON.parse(box()).crop?.[0])).toBe(50);
  expect(Math.round(JSON.parse(box()).x)).toBe(43);
  expect(Math.round(JSON.parse(box()).w)).toBe(23);
  // From the keyboard, and Enter is done.
  await left.press('Shift+ArrowLeft');
  await expect.poll(() => Math.round(JSON.parse(box()).crop[0])).toBe(45);
  await left.press('Enter');
  await expect(crop).toHaveCount(0);
  await expect(canvas.locator('.slide-box[data-kind="picture"] .slide-box-cropped img')).toBeVisible();
  // Esc puts back the crop there was; Show all of it takes it off, in place.
  await tool('Crop').click();
  await left.press('Shift+ArrowRight');
  await expect.poll(() => Math.round(JSON.parse(box()).crop[0])).toBe(50);
  await left.press('Escape');
  await expect.poll(() => Math.round(JSON.parse(box()).crop[0])).toBe(45);
  await tool('Show all of it').click();
  await expect.poll(() => box()).not.toContain('crop');
  expect([Math.round(JSON.parse(box()).x), Math.round(JSON.parse(box()).w)]).toEqual([20, 45]);
});

test("PowerPoint's charts open as charts whose numbers can be changed", async () => {
  await start();
  const chooser = shell().waitForEvent('filechooser');
  await runTool(shell(), 'Open a PowerPoint file…');
  await (await chooser).setFiles(path.resolve(import.meta.dirname, '../../fixtures', 'visits-charts.pptx'));
  const canvas = page().locator('.slides-canvas');
  await expect(canvas.getByRole('img', { name: 'Column chart of Lisbon, Faro' })).toBeVisible();
  const over = canvas.locator('.slide-box').filter({ hasText: 'Visits by month' });
  await expect(over).toBeVisible();
  if (process.env.MOBIUS_SCREENS) await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'slides-pptx-charts.png') });
  // The slide's title stands clear above both.
  await expect.poll(async () => { const [title, box] = [await canvas.locator('.slide-title').first().boundingBox(), await over.boundingBox()]; return title!.y + title!.height <= box!.y; }).toBe(true);
  await canvas.locator('.slide-box[data-kind="chart"]').click();
  await runTool(shell(), 'Edit data…');
  const cells = shell().getByRole('dialog', { name: 'Chart data' }).getByRole('textbox');
  await expect.poll(() => cells.evaluateAll((all) => all.map((c) => (c as HTMLInputElement).value).filter(Boolean).join(' '))).toBe('Lisbon Faro January 120 40 February 135.5 March 180 75');
  await shell().keyboard.press('Escape');
  await barShare(shell()).click();
  await shell().getByRole('menuitem', { name: 'Export as PowerPoint' }).click();
  await expect(shell().getByRole('status').filter({ hasText: /Saved to Exports\/.+\.pptx/ })).toBeVisible({ timeout: 15_000 });
  const out = path.join(userData, 'workspace', 'Exports');
  if (process.env.MOBIUS_SCREENS) fs.copyFileSync(path.join(out, fs.readdirSync(out)[0]!), path.join(process.env.MOBIUS_SCREENS, 'charts.pptx'));
});

test('Ctrl+B and Ctrl+I mark words bold and italic on the slide, and the marks go to PowerPoint and come back', async () => {
  await start();
  await nav().getByRole('button', { name: /^Slide 2: Plan next year/ }).click();
  const bullets = page().getByRole('textbox', { name: 'Bullets, one a line' });
  await bullets.click();
  // Choose "eight people" and make it bold, then "two" in the next line and make it italic.
  await bullets.evaluate((el: HTMLTextAreaElement) => { const at = el.value.indexOf('eight people'); el.setSelectionRange(at, at + 'eight people'.length); });
  await shell().keyboard.press('Control+b');
  await expect.poll(() => fs.readFileSync(file(), 'utf8')).toContain('- Three days, **eight people**\n');
  await bullets.evaluate((el: HTMLTextAreaElement) => { const at = el.value.indexOf('two'); el.setSelectionRange(at, at + 3); });
  await shell().keyboard.press('Control+i');
  await expect.poll(() => fs.readFileSync(file(), 'utf8')).toContain('- No laptops on day *two*\n');
  // Ctrl+I again takes the mark off; once more puts it back.
  await shell().keyboard.press('Control+i');
  await expect.poll(() => fs.readFileSync(file(), 'utf8')).toContain('- No laptops on day two\n');
  await shell().keyboard.press('Control+i');
  await expect.poll(() => fs.readFileSync(file(), 'utf8')).toContain('- No laptops on day *two*\n');
  // The navigator draws the slide with the words bold and italic and no stars.
  const thumb = nav().getByRole('button', { name: /^Slide 2: Plan next year/ });
  await expect(thumb.locator('.slide-bullets strong')).toHaveText('eight people');
  await expect(thumb.locator('.slide-bullets em')).toHaveText('two');
  await expect(thumb.locator('.slide-bullets')).not.toContainText('*');
  if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(400); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'slides-bold-italic.png') }); }

  await barShare(shell()).click();
  await shell().getByRole('menuitem', { name: 'Export as PowerPoint' }).click();
  await expect(shell().getByRole('status').filter({ hasText: 'Saved to Exports/Offsite kickoff.pptx' })).toBeVisible();
  const pptx = fs.readFileSync(path.join(userData, 'workspace', 'Exports', 'Offsite kickoff.pptx'));
  const chooser = shell().waitForEvent('filechooser');
  await runTool(shell(), 'Open a PowerPoint file…');
  await (await chooser).setFiles({ name: 'Marked.pptx', mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', buffer: pptx });
  const opened = path.join(userData, 'workspace', 'slides', 'Presentations', 'Marked.md');
  await expect.poll(() => (fs.existsSync(opened) ? fs.readFileSync(opened, 'utf8') : '')).toContain('- Three days, **eight people**\n- No laptops on day *two*');
});

test('a picture behind a slide is kept beside the deck, drawn under the words, and goes to PowerPoint and back', async () => {
  await start();
  const chooser = shell().waitForEvent('filechooser');
  await runTool(shell(), 'Background from this computer…');
  await (await chooser).setFiles(path.resolve(import.meta.dirname, '../../fixtures', 'dusk.png'));
  await expect.poll(() => fs.readFileSync(file(), 'utf8')).toMatch(/^<!-- style: warm -->\n<!-- background: Offsite%20kickoff%20files\/dusk\.png -->\n### Offsite 2027/);
  expect(fs.existsSync(path.join(userData, 'workspace', 'slides', 'Presentations', 'Offsite kickoff files', 'dusk.png'))).toBe(true);
  // The slide and its thumbnail draw the picture behind the words; it is not the slide's own picture beside them.
  const face = page().locator('.slides-canvas .slide-face');
  await expect(face).toHaveAttribute('data-backdrop', 'true');
  await expect.poll(() => face.evaluate((el) => getComputedStyle(el).backgroundImage)).toContain('url("data:image/png');
  await expect(page().locator('.slides-canvas img.slide-picture')).toHaveCount(0);
  await expect.poll(() => nav().getByRole('button', { name: /^Slide 1: Lisbon/ }).locator('.slide-face').evaluate((el) => getComputedStyle(el).backgroundImage)).toContain('url("data:image/png');
  if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(400); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'slides-background-picture.png') }); }

  await barShare(shell()).click();
  await shell().getByRole('menuitem', { name: 'Export as PowerPoint' }).click();
  await expect(shell().getByRole('status').filter({ hasText: 'Saved to Exports/Offsite kickoff.pptx' })).toBeVisible();
  const pptx = fs.readFileSync(path.join(userData, 'workspace', 'Exports', 'Offsite kickoff.pptx'));
  expect(pptx.toString('latin1')).toContain('ppt/media/image1.png');
  const opening = shell().waitForEvent('filechooser');
  await runTool(shell(), 'Open a PowerPoint file…');
  await (await opening).setFiles({ name: 'Dusk.pptx', mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', buffer: pptx });
  const opened = path.join(userData, 'workspace', 'slides', 'Presentations', 'Dusk.md');
  await expect.poll(() => (fs.existsSync(opened) ? fs.readFileSync(opened, 'utf8') : '')).toContain('<!-- background: Dusk%20files/slide%20background%201.png -->\n### Offsite 2027');
  expect(fs.existsSync(path.join(userData, 'workspace', 'slides', 'Presentations', 'Dusk files', 'slide background 1.png'))).toBe(true);

  // Remove background takes it off again, in the deck that came back.
  await runTool(shell(), 'Remove the background');
  await expect.poll(() => fs.readFileSync(opened, 'utf8')).not.toContain('<!-- background:');
  await expect(page().locator('.slides-canvas .slide-face')).not.toHaveAttribute('data-backdrop', 'true');
});

test('Ctrl+F finds words across the deck, notes too, and replaces them in one step Undo takes back', async () => {
  await start();
  await shell().keyboard.press('Control+f');
  const find = shell().getByRole('dialog', { name: 'Find and replace' });
  await find.getByLabel('Find', { exact: true }).fill('two');
  await expect(find.getByRole('status')).toHaveText('1 match in 1 slide');
  await find.getByLabel('Find', { exact: true }).fill('welcome');
  await expect(find.getByRole('list', { name: 'Found in' })).toContainText('Slide 1');
  await find.getByLabel('Find', { exact: true }).fill('eight people');
  await find.getByLabel('Replace with').fill('ten people');
  await find.getByRole('button', { name: 'Replace all' }).click();
  await expect(find).toHaveCount(0);
  await expect.poll(() => fs.readFileSync(file(), 'utf8')).toContain('Three days, ten people');
  await shell().getByRole('button', { name: 'Undo', exact: true }).click();
  await expect.poll(() => fs.readFileSync(file(), 'utf8')).toContain('Three days, eight people');
});

test('Undo takes back a whole run of typing in a title, by the bar or the keys, and Redo waits until something is undone', async () => {
  await start();
  const title = page().getByRole('textbox', { name: 'Title', exact: true });
  const notes = page().getByRole('textbox', { name: 'Presenter notes' });
  const undo = shell().getByRole('button', { name: 'Undo', exact: true });
  const redo = shell().getByRole('button', { name: 'Redo', exact: true });
  await title.click();
  await title.press('Home');
  await expect(undo).toBeDisabled();
  await expect(redo).toBeDisabled();
  await title.pressSequentially('Zq S1 ', { delay: 250 });
  await expect(undo).toBeEnabled();
  await expect(redo).toBeDisabled();
  await undo.click();
  await expect(title).toHaveValue('Lisbon, together');
  await expect(undo).toBeDisabled();
  await redo.click();
  await expect(title).toHaveValue('Zq S1 Lisbon, together');
  await expect(redo).toBeDisabled();
  // The keys do the same from inside the field, and the caret stays where the words changed.
  await title.press('Control+z');
  await expect(title).toHaveValue('Lisbon, together');
  await title.press('Control+Shift+z');
  await expect(title).toHaveValue('Zq S1 Lisbon, together');
  await title.pressSequentially('in ');
  await expect(title).toHaveValue('Zq S1 in Lisbon, together');
  // The notes are the deck's words too, and a step on another slide shows that slide.
  await slides().nth(1).click();
  await notes.click();
  await notes.pressSequentially('Slowly.');
  await notes.press('Control+z');
  await expect(notes).toHaveValue('');
  await notes.press('Control+z');
  await expect(title).toHaveValue('Zq S1 Lisbon, together');
  await expect.poll(() => fs.readFileSync(file(), 'utf8')).toContain('# Zq S1 Lisbon, together');
});

test('a new slide takes its title straight away, a chart keeps clear of it, and a right-click has the slide and its words', async () => {
  await start();
  const canvas = page().locator('.slides-canvas');
  const title = page().getByRole('textbox', { name: 'Title', exact: true });
  // On a first slide Tab goes from the title to the line under it, not to a list.
  await title.click();
  await title.press('Tab');
  await expect(page().getByRole('textbox', { name: 'Body text' })).toBeFocused();
  await page().getByRole('button', { name: 'New slide', exact: true }).click();
  await shell().getByRole('menuitem', { name: 'New slide', exact: true }).click();
  await expect(title).toBeFocused();
  await shell().keyboard.type('Every job');
  await expect(title).toHaveValue('Every job');
  await expect.poll(() => fs.readFileSync(file(), 'utf8')).toContain('## Every job');
  const clear = async () => { const [t, c] = [await title.boundingBox(), await canvas.locator('.slide-chart').boundingBox()]; return t!.y + t!.height <= c!.y; };
  await title.fill('');
  await runTool(shell(), 'Chart');
  await expect.poll(clear).toBe(true);
  await title.fill('Every job takes fewer steps');
  await expect.poll(clear).toBe(true);
  expect(await canvas.locator('.slide-chart text').first().evaluate((el) => getComputedStyle(el).stroke)).toBe('none');
  // Right-click: the slide's words, a box, the slide.
  await shell().context().grantPermissions(['clipboard-read', 'clipboard-write']);
  const menu = shell().getByRole('menu');
  await title.selectText();
  await title.click({ button: 'right' });
  await menu.getByRole('menuitem', { name: /^Cut/ }).click();
  await expect(title).toHaveValue('');
  await expect(title).toBeFocused();
  await title.click({ button: 'right' });
  await menu.getByRole('menuitem', { name: /^Paste/ }).click();
  await expect(title).toHaveValue('Every job takes fewer steps');
  await canvas.locator('.slide-box').click({ button: 'right' });
  await expect(menu.getByRole('menuitem', { name: 'Edit data…' })).toBeVisible();
  if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(400); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'slides-box-menu.png') }); }
  await menu.getByRole('menuitem', { name: 'Edit data…' }).click();
  if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(400); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'slides-data.png') }); }
  await shell().getByRole('dialog', { name: 'Chart data' }).getByRole('button', { name: 'Cancel' }).click();
  await canvas.click({ button: 'right', position: { x: 12, y: 12 } });
  await menu.getByRole('menuitem', { name: /^Duplicate/ }).click();
  await expect(nav().getByRole('button', { name: /^Slide \d/ })).toHaveCount(4);
});

test('Ctrl+N makes a new deck', async () => {
  await start();
  await shell().keyboard.press('Control+n');
  await expect(slides()).toHaveCount(1);
  expect(fs.readdirSync(path.dirname(file())).filter((f) => f.endsWith('.md'))).toHaveLength(2);
});

test('a part saved in CAD goes on a slide from Mobius, a second one replaces it, and closing the picker changes nothing', async () => {
  const parts = path.join(userData, 'workspace', 'cad', 'Parts', 'Bracket files');
  fs.mkdirSync(parts, { recursive: true });
  fs.writeFileSync(path.join(parts, '..', 'Bracket.json'), '{}');
  for (const name of ['Bracket.png', 'Bracket back.png']) fs.copyFileSync(path.resolve(import.meta.dirname, '../../fixtures', 'dusk.png'), path.join(parts, name));
  await start();
  await nav().getByRole('button', { name: /^Slide 2: Plan next year/ }).click();
  const picker = shell().getByRole('dialog', { name: 'From Mobius' });
  const from = async (entry: string) => { await expect(shell().locator('.ui-menu:visible')).toHaveCount(0); await tool('Add').click(); await shell().getByRole('menuitem', { name: entry }).click(); };
  await from('Picture from Mobius…');
  await expect(picker.getByRole('option')).toHaveCount(2);
  if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(400); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'slides-from-mobius-picker.png') }); }
  await picker.getByRole('button', { name: 'Cancel' }).click();
  await expect(picker).toHaveCount(0);
  expect(fs.readFileSync(file(), 'utf8')).toBe(DECK);
  await from('Picture from Mobius…');
  await picker.getByRole('option', { name: /^Bracket(?! back)/ }).dblclick();
  await expect.poll(() => fs.readFileSync(file(), 'utf8')).toMatch(/!\[\]\(Offsite%20kickoff%20files\/Bracket\.png\)/);
  await expect(page().locator('.slides-canvas img.slide-picture')).toBeVisible();
  if (process.env.MOBIUS_SCREENS) { await tool('Add').click(); await shell().waitForTimeout(400); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'slides-from-mobius.png') }); await shell().keyboard.press('Escape'); }
  // The slide has its picture now: the same place offers another in its stead.
  await from('Replace picture from Mobius…');
  await picker.getByRole('searchbox').fill('back');
  await picker.getByRole('searchbox').press('Enter');
  await expect.poll(() => fs.readFileSync(file(), 'utf8')).toContain('![](Offsite%20kickoff%20files/Bracket%20back.png)');
  expect(fs.readFileSync(file(), 'utf8').match(/!\[\]/g)).toHaveLength(1);
  // Behind the slide too.
  await runTool(shell(), 'Background from Mobius…');
  await picker.getByRole('option').first().dblclick();
  await expect.poll(() => fs.readFileSync(file(), 'utf8')).toContain('<!-- background: Offsite%20kickoff%20files/');
});

test('a picture pasted after a background was not chosen goes on the slide, not behind it', async () => {
  await start();
  // The file dialog for a background is closed with nothing chosen: the browser then says nothing at all.
  const chooser = shell().waitForEvent('filechooser');
  await runTool(shell(), 'Background from this computer…');
  await chooser;
  // A picture on the clipboard as Photo's Copy puts it there, then a real Ctrl+V.
  await shell().context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await shell().evaluate(async (b64) => {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': new Blob([bytes], { type: 'image/png' }) })]);
  }, fs.readFileSync(path.resolve(import.meta.dirname, '../../fixtures', 'dusk.png')).toString('base64'));
  await nav().getByRole('button', { name: /^Slide 2: Plan next year/ }).click();
  await shell().keyboard.press('Control+v');
  await expect.poll(() => fs.readFileSync(file(), 'utf8')).toContain('![](Offsite%20kickoff%20files/image.png)');
  expect(fs.readFileSync(file(), 'utf8')).not.toContain('<!-- background:');
  await expect(page().locator('.slides-canvas img.slide-picture')).toBeVisible();
});

test('a drawing (SVG) on a slide shows when its deck is opened, and goes to PowerPoint as a picture', async () => {
  const files = path.join(path.dirname(file()), 'Offsite kickoff files');
  fs.mkdirSync(files);
  fs.writeFileSync(path.join(files, 'site.svg'), '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="200"><rect width="400" height="200" fill="#cfe3f5"/><circle cx="120" cy="100" r="60" fill="#f0a13a"/></svg>');
  fs.writeFileSync(file(), `${DECK}\n![](Offsite%20kickoff%20files/site.svg)\n`);
  await start();
  await nav().getByRole('button', { name: /^Slide 2: Plan next year/ }).click();
  await expect.poll(() => page().locator('.slides-canvas img.slide-picture').evaluate((e: HTMLImageElement) => e.naturalWidth)).toBe(400);
  // Twice as wide as tall, as a diagram is: whole beside the words, where the 4:3 place would cut its ends off.
  await expect.poll(() => page().locator('.slides-canvas img.slide-picture').evaluate((e: HTMLImageElement) => Math.round((e.clientWidth / e.clientHeight) * 10))).toBe(20);
  if (process.env.MOBIUS_SCREENS) await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'slides-svg.png') });
  await barShare(shell()).click();
  await shell().getByRole('menuitem', { name: 'Export as PowerPoint' }).click();
  await expect(shell().getByRole('status').filter({ hasText: 'Saved to Exports/Offsite kickoff.pptx' })).toBeVisible();
  expect(fs.readFileSync(path.join(userData, 'workspace', 'Exports', 'Offsite kickoff.pptx')).toString('latin1')).toContain('ppt/media/image1.png');
});
