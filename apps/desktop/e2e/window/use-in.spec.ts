import { expect, test, type Locator } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { barShare, goTo, launch, resizeWindow, startFixture, toDesk, type Fixture, type Launched, removeTestData } from '../harness';
import { startMailServers } from '../mail-fixture';
import { says, startModel, type ModelFixture } from '../model-fixture';

/** "Use in…" (docs/design/handing-over.md): work goes from one app into another through one menu, whichever two they are. */
let fixture: Fixture;
let mobius: Launched | undefined;
let model: ModelFixture;
let userData: string;
const DOT = 'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAEElEQVR4nGP4z8AARAwQCgAf7gP9i18U1AAAAABJRU5ErkJggg==';
const at = (...p: string[]) => path.join(userData, 'workspace', ...p);
const put = (to: string, what: string | Buffer) => { fs.mkdirSync(path.dirname(at(to)), { recursive: true }); fs.writeFileSync(at(to), what); };
const read = (file: string) => { try { return fs.readFileSync(at(file), 'utf8'); } catch { return ''; } };
test.beforeEach(async () => {
  fixture = await startFixture();
  model = await startModel([]);
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-use-in-'));
  put('circuits/Bench/Lamp.json', JSON.stringify({ version: 1, parts: [{ id: 'V1', kind: 'supply', at: [4, 8] }, { id: 'R1', kind: 'resistor', at: [10, 4] }], joints: [], wires: [] }));
  put('docs/Work/Report.md', 'It works.\n');
  put('slides/Work/Review.md', '# Review\n');
  put('notes/Work/Bench log.md', '# Bench log\n\nTried it today.\n');
  put('boards/Work/Ideas.json', JSON.stringify({ version: 1, items: [] }));
  put('photos/Trip/Red.png', Buffer.from(DOT, 'base64'));
});
test.afterEach(async () => {
  await mobius?.close();
  mobius = undefined;
  await model.close();
  await fixture.close();
  removeTestData(userData);
});
const shell = () => mobius!.shell;
const where = (): Locator => shell().getByRole('dialog', { name: /^Use / });
async function start(onDesk = false): Promise<void> {
  mobius = await launch(fixture.origin + '/', { userData, desk: onDesk, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
  await resizeWindow(mobius.app, 1440, 900);
  await expect(shell().getByRole('textbox', { name: 'Message Mobius' }).first()).toBeVisible({ timeout: 15_000 });
}
async function openFound(name: string, app: string): Promise<void> {
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill(name);
  await shell().getByRole('option', { name: new RegExp(`^${name}.*${app}`) }).first().click();
}
const useLamp = async () => {
  await openFound('Lamp', 'Circuits');
  await barShare(shell()).click();
  await shell().getByRole('menuitem', { name: /^Use in…/ }).click();
  await expect(where()).toBeVisible();
};
const shot = async (name: string) => { if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(500); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, `use-in-${name}.png`) }); } };

test('a circuit’s picture goes at the end of a document, which opens, and Ctrl+Z takes it out', async () => {
  await start();
  await useLamp();
  await shot('where');
  await where().getByRole('button', { name: /^Report/ }).click();
  const page = shell().getByRole('textbox', { name: 'Document text' });
  await expect(page.locator('img')).toHaveCount(1);
  await expect.poll(() => read('docs/Work/Report.md')).toMatch(/^It works\.\n\n!\[[^\]]*\]\(.*Lamp\.png\)/);
  await shot('document');
  await page.press('Control+z');
  await expect(page.locator('img')).toHaveCount(0);
  await expect(page).toContainText('It works.');
});

test('it goes on a slide of its own after the one shown, and on a whiteboard, and at the end of a note', async () => {
  await start();
  await useLamp();
  await where().getByRole('searchbox', { name: 'Search for where' }).fill('revi');
  await shell().keyboard.press('Enter');
  await expect.poll(() => read('slides/Work/Review.md')).toMatch(/^##? Review\n[\s\S]*---[\s\S]*Lamp\.png/);
  await shot('slide');
  await useLamp();
  await where().getByRole('button', { name: /^Ideas/ }).click();
  await expect.poll(() => (JSON.parse(read('boards/Work/Ideas.json') || '{}') as { items?: { type: string }[] }).items?.map((i) => i.type)).toEqual(['image']);
  await useLamp();
  await where().getByRole('button', { name: /^Bench log/ }).click();
  await expect.poll(() => read('notes/Work/Bench log.md')).toMatch(/Tried it today\.\n\n!\[[^\]]*\]\(.*Lamp\.png\)/);
});

test('something new is made for it, named after it', async () => {
  await start();
  await useLamp();
  await where().getByRole('button', { name: 'A new deck' }).click();
  await expect.poll(() => read('slides/Work/Lamp.md')).toContain('Lamp.png');
  await useLamp();
  await where().getByRole('button', { name: 'A new document' }).click();
  await expect.poll(() => read('docs/Work/Lamp.md')).toContain('Lamp.png');
  await expect(shell().getByRole('textbox', { name: 'Document text' }).locator('img')).toHaveCount(1);
});

test('a photo goes from its card on the Desk', async () => {
  await start(true);
  await openFound('Red', 'Photo');
  await toDesk(shell());
  const desk = shell().getByRole('region', { name: 'The Desk' });
  await desk.getByRole('radio', { name: 'Open' }).click();
  await desk.getByRole('button', { name: /^More for Red/ }).click();
  await shell().getByRole('menuitem', { name: 'Use in…' }).click();
  await where().getByRole('button', { name: /^Report/ }).click();
  await expect.poll(() => read('docs/Work/Report.md')).toMatch(/Red\.(png|jpg)\)/);
});

test('lines picked in a note become a list, bullets on a slide and notes on a board, each with one step of undo', async () => {
  put('notes/Work/Trip.md', '# Trip\n\n- [ ] Call Ruth\n- [x] Buy 2 * 3 pegs\n- Pack the tent\n');
  await start();
  const pick = async () => {
    await openFound('Trip', 'Notes');
    const page = shell().getByRole('textbox', { name: 'Note text' });
    await expect(page).toContainText('Pack the tent');
    await page.getByText('Call Ruth', { exact: true }).click();
    await shell().keyboard.press('Home');
    const end = (await page.getByText('Pack the tent', { exact: true }).boundingBox())!;
    await shell().keyboard.down('Shift');
    await shell().mouse.click(end.x + end.width - 1, end.y + end.height / 2);
    await shell().keyboard.up('Shift');
    await shell().getByRole('toolbar', { name: 'Selected text' }).getByRole('button', { name: 'Use in…' }).click();
    await expect(shell().getByRole('dialog', { name: 'Use 3 lines in' })).toBeVisible();
  };
  await pick();
  await shot('lines-where');
  await where().getByRole('button', { name: /^Report/ }).click();
  const doc = shell().getByRole('textbox', { name: 'Document text' });
  await expect(doc.locator('li')).toHaveText(['Call Ruth', 'Buy 2 * 3 pegs', 'Pack the tent']);
  await expect.poll(() => read('docs/Work/Report.md')).toMatch(/^It works\.\n\n- Call Ruth\n/);
  await doc.press('Control+z');
  await expect(doc.locator('li')).toHaveCount(0);
  await expect(doc).toContainText('It works.');
  await pick();
  await where().getByRole('button', { name: /^Review/ }).click();
  await expect.poll(() => read('slides/Work/Review.md')).toMatch(/Review\n[\s\S]*---[\s\S]*Trip\n[\s\S]*- Call Ruth\n- Buy 2 \* 3 pegs\n- Pack the tent/);
  await shot('lines-slide');
  await pick();
  await where().getByRole('button', { name: /^Ideas/ }).click();
  const texts = () => (JSON.parse(read('boards/Work/Ideas.json') || '{}') as { items?: { type: string; text?: string }[] }).items?.map((i) => `${i.type} ${i.text}`);
  await expect.poll(texts).toEqual(['sticky Call Ruth', 'sticky Buy 2 * 3 pegs', 'sticky Pack the tent']);
  await shot('lines-board');
  // They are chosen on the board: from there into a new note, named after the board.
  await shell().getByRole('group', { name: /Call Ruth/ }).or(shell().getByText('Call Ruth')).first().click({ button: 'right' });
  await shell().getByRole('menuitem', { name: 'Use the words in…' }).click();
  await where().getByRole('button', { name: 'A new note' }).click();
  await expect.poll(() => read('notes/Work/Ideas.md')).toContain('- Call Ruth');
});

test('a slide of a note’s lines is called what the note is called now, and has no title while the note has no name', async () => {
  put('notes/Work/Untitled.md', '# Cafe wall\n\n- Measure the wall\n- Check the sockets\n');
  put('notes/Work/Untitled 2.md', '# Untitled\n\n- Agree on the green\n- Order the paint\n');
  await start();
  const send = async (first: string, last: string) => {
    const page = shell().getByRole('textbox', { name: 'Note text' });
    await expect(page).toContainText(last);
    await page.getByText(first, { exact: true }).click();
    await shell().keyboard.press('Home');
    const end = (await page.getByText(last, { exact: true }).boundingBox())!;
    await shell().keyboard.down('Shift');
    await shell().mouse.click(end.x + end.width - 1, end.y + end.height / 2);
    await shell().keyboard.up('Shift');
    await shell().getByRole('toolbar', { name: 'Selected text' }).getByRole('button', { name: 'Use in…' }).click();
    await where().getByRole('button', { name: /^Review/ }).click();
  };
  const open = async (words: string) => {
    await shell().keyboard.press('Control+k');
    await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill(words);
    await shell().getByRole('option', { name: /Untitled|Cafe wall/ }).first().click();
  };
  await open('Measure the wall');
  await send('Measure the wall', 'Check the sockets');
  await expect.poll(() => read('slides/Work/Review.md')).toMatch(/Cafe wall\n[\s\S]*- Measure the wall\n- Check the sockets/);
  await shot('named-slide');
  await open('Agree on the green');
  await send('Agree on the green', 'Order the paint');
  await expect.poll(() => read('slides/Work/Review.md')).toContain('- Agree on the green\n- Order the paint');
  expect(read('slides/Work/Review.md')).not.toContain('Untitled');
});

test('an answer goes into the document that is open with its headings, list and table, in one step of undo, or where the person picks', async () => {
  await start();
  await openFound('Report', 'Docs');
  const doc = shell().getByRole('textbox', { name: 'Document text' });
  await expect(doc).toContainText('It works.');
  // As the button under an answer asks.
  const words = '## Next steps\n\nWe **should**:\n\n1. Test it\n2. Ship it\n\n| Part | Price |\n| --- | --- |\n| Lamp | 4 |\n';
  const use = (into?: string) => shell().evaluate(([w, i]) => { window.dispatchEvent(new CustomEvent('mobius:use-in', { detail: { parcels: [{ from: { title: 'Lamp plan' }, words: w }], ...(i ? { into: i } : {}) } })); }, [words, into]);
  await use('docs/Work/Report.md');
  await expect(doc.locator('h2')).toHaveText('Next steps');
  await expect(where()).toHaveCount(0);
  await expect(doc.locator('ol li')).toHaveText(['Test it', 'Ship it']);
  await expect(doc.locator('table')).toContainText('Lamp');
  await expect.poll(() => read('docs/Work/Report.md')).toMatch(/^It works\.\n\n## Next steps\n\nWe \*\*should\*\*:\n\n1\. Test it\n2\. Ship it\n\n\| Part/);
  await shot('answer-in-doc');
  await doc.press('Control+z');
  await expect(doc.locator('h2, ol, table')).toHaveCount(0);
  await expect(doc).toContainText('It works.');
  // A whiteboard takes no formatted words: it is asked where, and only what takes them is offered.
  await use('boards/Work/Ideas.json');
  await expect(where().getByRole('button', { name: /^A new/ })).toHaveText(['A new document', 'A new note']);
  await expect(where().getByRole('button', { name: /^Ideas/ })).toHaveCount(0);
  await where().getByRole('button', { name: 'A new note' }).click();
  await expect.poll(() => read('notes/Work/Lamp plan.md')).toMatch(/## Next steps[\s\S]*\| Lamp/);
});

test('the button under an answer names the document open beside it and puts it there; with nothing open it asks where', async () => {
  await model.close();
  model = await startModel([says(['## Next steps\n\n1. Test it\n2. Ship it\n']), says(['## Next steps\n\n1. Test it\n'])]);
  await start();
  await openFound('Report', 'Docs');
  const doc = shell().getByRole('textbox', { name: 'Document text' });
  await expect(doc).toContainText('It works.');
  await shell().keyboard.press('Control+j');
  const field = shell().getByRole('textbox', { name: 'Message Mobius' }).last();
  await field.fill('What next?');
  await field.press('Enter');
  const answer = shell().locator('.msg.assistant').last();
  await expect(answer).toContainText('Ship it');
  await answer.hover();
  await shot('answer-button');
  await shell().getByRole('button', { name: 'Add to Report' }).click();
  await expect(doc.locator('h2')).toHaveText('Next steps');
  await expect(doc.locator('ol li')).toHaveText(['Test it', 'Ship it']);
  await expect(where()).toHaveCount(0);
  await shot('answer-added');
  await expect.poll(() => read('docs/Work/Report.md')).toContain('## Next steps');
  // In a circuit, which takes no words, it asks.
  await openFound('Lamp', 'Circuits');
  await field.fill('And here?');
  await field.press('Enter');
  await expect(answer).not.toContainText('Ship it');
  await expect(answer).toContainText('Test it');
  await answer.hover();
  await shell().getByRole('button', { name: 'Use in…' }).last().click();
  await where().getByRole('button', { name: 'A new note' }).click();
  await expect.poll(() => read('notes/Work/Next steps.md')).toContain('1. Test it');
});

test('a picture and lines go into a new email, a draft that nobody has sent, and with no account Mail asks for one', async () => {
  const servers = await startMailServers('app-pass', []);
  try {
    await start();
    await useLamp();
    await where().getByRole('button', { name: 'A new email' }).click();
    await expect(shell().getByText('Add a mail account here, then choose “Use in…” again.')).toBeVisible();
    await shell().evaluate(async ({ imap, smtp }) => {
      const done = await window.mobius.mail!.connect({ preset: 'other', email: 'ana@example.com', password: 'app-pass', imapHost: '127.0.0.1', imapPort: imap, smtpHost: '127.0.0.1', smtpPort: smtp });
      if ('ok' in done && done.ok === false) throw new Error(JSON.stringify(done));
    }, { imap: servers.imapPort, smtp: servers.smtpPort });
    await expect.poll(() => shell().evaluate(async () => { const a = await window.mobius.mail!.accounts(); return Array.isArray(a) ? a.length : 0; })).toBe(1);
    await shell().reload();
    await expect(shell().getByRole('region', { name: 'Mail', exact: true })).toBeVisible({ timeout: 15_000 });
    await useLamp();
    await where().getByRole('button', { name: 'A new email' }).click();
    const subject = shell().getByRole('textbox', { name: 'Subject' });
    await expect(subject).toHaveValue('Lamp');
    await expect(shell().getByText('Lamp.png').first()).toBeVisible();
    await shot('email');
    await shell().evaluate(() => { window.dispatchEvent(new CustomEvent('mobius:use-in', { detail: { parcels: [{ from: { title: 'To buy' }, lines: ['Two *red* lamps', 'Wire'] }] } })); });
    await where().getByRole('button', { name: 'A new email' }).click();
    await expect(subject).toHaveValue('To buy');
    await expect(shell().getByRole('textbox', { name: 'Message', exact: true }).locator('li')).toHaveText(['Two *red* lamps', 'Wire']);
    expect(await shell().evaluate(async () => { const d = await window.mobius.mail!.drafts(); return Array.isArray(d) ? d.length : -1; })).toBe(2);
    expect(servers.sent).toHaveLength(0);
  } finally {
    await servers.close();
  }
});

test('cells picked in a sheet become a table in a document, on a slide and on a new sheet; a database’s table goes too', async () => {
  test.setTimeout(120_000);
  put('sheets/Costs/Sheet 1.csv', 'Part,Price,Note\nLamp,1200,\nWire,4500,red | blue\nSwitch,30,\n');
  put('sheets/Other/Sheet 1.csv', 'Mine,1\n');
  await start();
  await openFound('Costs', 'Sheets');
  const cell = (name: string) => shell().getByRole('grid').getByRole('gridcell', { name, exact: true });
  const useCells = async () => {
    await openFound('Costs', 'Sheets');
    await cell('A1').click();
    await cell('B3').click({ modifiers: ['Shift'] });
    await cell('B2').click({ button: 'right' });
    await shell().getByRole('menu', { name: 'Cells' }).getByRole('menuitem', { name: 'Use in…' }).click();
    await expect(where()).toBeVisible();
  };
  await useCells();
  await shot('table-where');
  await where().getByRole('button', { name: /^Report/ }).click();
  const doc = shell().getByRole('textbox', { name: 'Document text' });
  await expect(doc.locator('th')).toHaveText(['Part', 'Price']);
  await expect(doc.locator('td')).toHaveText(['Lamp', '1,200', 'Wire', '4,500']);
  await expect(doc.locator('td').nth(1)).toHaveCSS('text-align', 'right');
  await expect.poll(() => read('docs/Work/Report.md')).toMatch(/\| Lamp +\| +1,200 \|/);
  await shot('table-doc');
  await doc.press('Control+z');
  await expect(doc.locator('table')).toHaveCount(0);
  await expect(doc).toContainText('It works.');
  // A slide of its own, and Ctrl+Z takes it back.
  await useCells();
  await where().getByRole('button', { name: /^Review/ }).click();
  await expect.poll(() => read('slides/Work/Review.md')).toContain('[["Part","Price"],["Lamp","1,200"],["Wire","4,500"]]');
  await shot('table-slide');
  // A sheet of its own in another workbook, as numbers it can count with; what was there stays.
  await useCells();
  await expect(where().getByRole('button', { name: /^Costs/ })).toHaveCount(0);
  await where().getByRole('button', { name: /^Other/ }).click();
  await expect.poll(() => read('sheets/Other/Costs.csv')).toBe('Part,Price\nLamp,1200\nWire,4500\n');
  expect(read('sheets/Other/Sheet 1.csv')).toBe('Mine,1\n');
  await expect(cell('A3')).toHaveText('Wire');
  // One undo takes the sheet out again; what was there opens in its place.
  await cell('A3').click();
  await shell().keyboard.press('Control+z');
  await expect.poll(() => fs.existsSync(at('sheets/Other/Costs.csv'))).toBe(false);
  await expect(cell('A1')).toHaveText('Mine');
  // The whole sheet, from Share.
  await openFound('Costs', 'Sheets');
  await cell('A4').click();
  await barShare(shell()).click();
  await shell().getByRole('menuitem', { name: /^Use in…/ }).click();
  await where().getByRole('button', { name: 'A new note' }).click();
  await expect.poll(() => read('notes/Work/Costs.md')).toMatch(/red \\\| blue[\s\S]*Switch/);
  // A database's table, into a new workbook.
  await shell().evaluate(async () => { const d = window.mobius.databases!; await d.create('Shop'); await d.importCsv('Shop', 'orders', 'Item,Sum\nLamp,12.5\n=A1,3\n'); });
  await openFound('Shop', 'Database');
  await shell().getByRole('list', { name: 'Tables in Shop' }).getByRole('button', { name: /^orders/ }).click({ button: 'right' });
  await shell().getByRole('menuitem', { name: 'Use in…' }).click();
  await where().getByRole('button', { name: 'A new workbook' }).click();
  await expect.poll(() => read('sheets/orders/Sheet 1.csv')).toContain('Lamp,12.5');
  // Typed in since: undo takes back the typing first, then the whole workbook, to the Trash.
  await expect(cell('A2')).toHaveText('Lamp');
  await cell('D1').click();
  await shell().keyboard.type('Mine');
  await shell().keyboard.press('Enter');
  await expect.poll(() => read('sheets/orders/Sheet 1.csv')).toContain('Mine');
  await shell().keyboard.press('Control+z');
  await expect.poll(() => read('sheets/orders/Sheet 1.csv')).not.toContain('Mine');
  await shell().keyboard.press('Control+z');
  await expect.poll(() => fs.existsSync(at('sheets/orders'))).toBe(false);
  await expect(shell().getByText('Moved “orders” to the Trash')).toBeVisible();
});

test('a table and lines picked in a document, and what a slide says, go on into the other apps', async () => {
  test.setTimeout(120_000);
  put('docs/Work/Prices.md', '# Prices\n\nThe first line.\n\nThe second line.\n\n| Part | Price |\n| --- | --- |\n| Lamp | 1,200 |\n| Wire | 45 |\n');
  put('slides/Work/Launch.md', '# Launch\n\n- Tell **everyone**\n- Rest\n');
  put('notes/Work/Sizes.md', '# Sizes\n\n| Size | Fits |\n| --- | --- |\n| Small | 4 |\n');
  await start();
  await openFound('Prices', 'Docs');
  const doc = shell().getByRole('textbox', { name: 'Document text' });
  const useFrom = async (place: Locator) => {
    await place.click({ button: 'right' });
    await shell().getByRole('menu', { name: 'Edit' }).getByRole('menuitem', { name: 'Use in…' }).click();
    await expect(where()).toBeVisible();
  };
  await useFrom(doc.locator('td', { hasText: 'Lamp' }));
  await shot('from-doc-where');
  await where().getByRole('button', { name: 'A new workbook' }).click();
  await expect.poll(() => read('sheets/Prices/Sheet 1.csv')).toBe('Part,Price\nLamp,"1,200"\nWire,45\n');
  // Two lines of it, on a slide.
  await openFound('Prices', 'Docs');
  await doc.getByText('The first line.').click();
  await doc.press('Home');
  await doc.press('Shift+ArrowDown');
  await doc.press('Shift+End');
  await useFrom(doc.getByText('The second line.'));
  await where().getByRole('button', { name: /^Review/ }).click();
  await expect.poll(() => read('slides/Work/Review.md')).toContain('- The first line.\n- The second line.');
  // A slide's words, in a document.
  await openFound('Launch', 'Slides');
  await shell().getByRole('button', { name: /^Slide 1: Launch/ }).click({ button: 'right' });
  await shell().getByRole('menuitem', { name: 'Use in…' }).click();
  await where().getByRole('button', { name: /^Report/ }).click();
  await expect.poll(() => read('docs/Work/Report.md')).toMatch(/- Tell everyone\n- Rest/);
  // A note's table, on a slide.
  await openFound('Sizes', 'Notes');
  await shell().locator('.note-paper td', { hasText: 'Small' }).click();
  await shell().getByRole('button', { name: 'Table', exact: true }).click();
  await shell().getByRole('menuitem', { name: 'Use in…' }).click();
  await where().getByRole('button', { name: /^Launch/ }).click();
  await expect.poll(() => read('slides/Work/Launch.md')).toContain('[["Size","Fits"],["Small","4"]]');
  await shot('from-note-slide');
});

test('words from an email become an event that waits for the person to add it, and an event and an email go into a document', async () => {
  test.setTimeout(120_000);
  const day = new Date(Date.now() + 3 * 86_400_000), month = day.toLocaleDateString('en-US', { month: 'long' });
  const iso = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
  const servers = await startMailServers('app-pass', [{ uid: 1, flags: '', raw: `From: Ruth <ruth@example.com>\r\nTo: ana@example.com\r\nSubject: Lamps\r\nDate: ${new Date(Date.now() - 3_600_000).toUTCString()}\r\nMessage-ID: <lamps@example.com>\r\nContent-Type: text/plain; charset=utf-8\r\n\r\nLunch with Priya ${month} ${day.getDate()} 1pm at Dock 2\r\nBring the samples\r\n` }]);
  try {
    await start();
    await shell().evaluate(async ({ imap, smtp }) => {
      const done = await window.mobius.mail!.connect({ preset: 'other', email: 'ana@example.com', password: 'app-pass', imapHost: '127.0.0.1', imapPort: imap, smtpHost: '127.0.0.1', smtpPort: smtp });
      if ('ok' in done && done.ok === false) throw new Error(JSON.stringify(done));
    }, { imap: servers.imapPort, smtp: servers.smtpPort });
    await openFound('Mail', '');
    await shell().getByRole('option', { name: /Lamps/ }).click();
    const text = shell().locator('.mail-text');
    await expect(text).toContainText('Bring the samples');
    await text.evaluate((e) => { const r = document.createRange(); r.selectNodeContents(e); const s = getSelection()!; s.removeAllRanges(); s.addRange(r); });
    await text.dispatchEvent('contextmenu', { clientX: 500, clientY: 300, bubbles: true, cancelable: true });
    await shell().getByRole('menuitem', { name: 'Use in…' }).click();
    await shot('event-where');
    await where().getByRole('button', { name: 'A new event' }).click();
    const editor = shell().getByRole('dialog', { name: 'New event' });
    await expect(editor.getByRole('textbox', { name: 'Title' })).toHaveValue('Lunch with Priya');
    await expect(editor.getByLabel('Place')).toHaveValue('Dock 2');
    await shot('event-new');
    const events = () => shell().evaluate(async (on) => { const e = await window.mobius.calendar!.events(on, on); return Array.isArray(e) ? e : []; }, iso);
    // Nothing is in the calendar before the person adds it.
    expect(await events()).toHaveLength(0);
    await editor.getByRole('button', { name: /^(Add|Save)/ }).click();
    await expect.poll(events).toMatchObject([{ title: 'Lunch with Priya', start: `${iso}T13:00`, location: 'Dock 2', notes: 'Bring the samples', with: [{ kind: 'mail', title: 'Lamps' }] }]);
    // The event, from its menu, into a document with its facts.
    await shell().locator('.calendar-page').getByRole('button', { name: /^Lunch with Priya/ }).first().click({ button: 'right' });
    await shell().getByRole('menuitem', { name: 'Use in…' }).click();
    await where().getByRole('button', { name: /^Report/ }).click();
    await expect.poll(() => read('docs/Work/Report.md')).toMatch(/## Lunch with Priya\n\n- \*\*When:\*\* .*1:00.*\n- \*\*Where:\*\* Dock 2\n\nBring the samples/);
    await shot('event-doc');
    // The whole email, from its menu, into a note.
    await openFound('Mail', '');
    await shell().getByRole('button', { name: 'More for this email' }).click();
    await shell().getByRole('menuitem', { name: 'Use in…' }).click();
    await where().getByRole('button', { name: /^Bench log/ }).click();
    await expect.poll(() => read('notes/Work/Bench log.md')).toMatch(/## Lamps\n\n\*From Ruth, .*\*\n\nLunch with Priya/);
    expect(servers.sent).toHaveLength(0);
  } finally {
    await servers.close();
  }
});

test('words of a web page go into a new document and then into the same one while the page stays, also with it open and typed in', async () => {
  await start();
  const pass = (words: string) => shell().evaluate((said) => { window.dispatchEvent(new CustomEvent('mobius:use-in', { detail: { stay: true, parcels: [{ from: { title: 'Usability', fresh: 'Notes on Usability' }, words: `> ${said}\n\nFrom [Usability](https://web.example/usability)`, lines: [said] }] } })); }, words);
  await openFound('Report', 'Docs');
  const page = shell().getByRole('textbox', { name: 'Document text' });
  await expect(page).toContainText('It works.');
  await goTo(shell(), 'Browser');
  const said = shell().getByRole('status').filter({ hasText: 'Added to' });
  await pass('First words');
  await where().getByRole('button', { name: 'A new document' }).click();
  await expect(said).toHaveText('Added to Notes on Usability');
  await pass('Second words');
  await where().getByRole('button', { name: /^Notes on Usability/ }).click();
  await expect(where()).toHaveCount(0);
  await pass('Third words');
  await where().getByRole('button', { name: /^Report/ }).click();
  await expect(said).toHaveText('Added to Report');
  // The Browser is still on screen, and the document that was open has the words when it is gone back to.
  await shot('stayed');
  await expect(page).toHaveCount(0);
  await expect.poll(() => read('docs/Work/Report.md')).toBe('It works.\n\n> Third words\n\nFrom [Usability](https://web.example/usability)\n');
  const made = fs.readdirSync(at('docs/Work')).find((f) => f.startsWith('Notes on'))!;
  expect(read(`docs/Work/${made}`)).toMatch(/^# Notes on Usability\n\n> First words\n\nFrom \[Usability\]\(\S+\)\n\n> Second words\n\nFrom \[Usability\]\(\S+\)\n$/);
  await shell().getByRole('button', { name: 'Open', exact: true }).click();
  await expect(page.locator('blockquote')).toHaveText('Third words');
  // Typed after the link, words are not part of it.
  await page.press('Control+End');
  await page.pressSequentially(' and mine');
  await expect(page.getByRole('link')).toHaveText('Usability');
  await expect.poll(() => read('docs/Work/Report.md')).toMatch(/\[Usability\]\(https:\/\/web\.example\/usability\) and mine\n$/);
});
