import { expect, test, type Locator } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch, runTool, startFixture, type Fixture, type Launched, removeTestData } from '../../harness';
import { startModel, type ModelFixture } from '../../model-fixture';

let fixture: Fixture;
let mobius: Launched | undefined;
let model: ModelFixture | undefined;
let userData: string;
const book = (name = 'Contacts') => path.join(userData, 'workspace', 'contacts', name);
const cardFile = (id: string, name = 'Contacts') => path.join(book(name), `${id}.vcf`);
const read = (id: string, name = 'Contacts') => fs.readFileSync(cardFile(id, name), 'utf8');
const files = (name = 'Contacts') => (fs.existsSync(book(name)) ? fs.readdirSync(book(name)).filter((f) => f.endsWith('.vcf')).sort() : []);

/** A small real JPEG (a face-like shape), so the card shows it and its photo line is kept whole. */
const PHOTO = '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAoHBwgHBgoICAgLCgoLDhgQDg0NDh0VFhEYIx8lJCIfIiEmKzcvJik0KSEiMEExNDk7Pj4+JS5ESUM8SDc9Pjv/2wBDAQoLCw4NDhwQEBw7KCIoOzs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozv/wAARCABgAGADASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDqqKKK809MKKKKACiiqVxrGn2r7JbpA2SCFyxBHXOM4/GmBdoqhDrmmTOVS8QEDPzgoPzOKv0AFFFFIAooooAKKKKACiiqWsXDWuk3EqZ3BdoIOCCTjOfbOaYGFr2vefus7N/3XSSQfx+w9v5/Trz9FFWIK2ND1xtPcW9wS1sx+pjPqPb1H+Tj0UAekKyugdGDKwyCDkEU6snw1cNPpCq2cwsY8k5yOo/nj8K1qgYUUUUgCiiigAqhrkLTaNcopAIXdz6KQT/Kr9FMDzWitjXNDbT3NxbgtbMfqYz6H29D/k49WIKKK0dI0iXU5snKW6H53/oPf+X8wDoPC8LR6RvJGJZGYY9OB/Q1s0yKNIYkijGERQqj0Ap9QMKKKKQBRRRQAUUVhaz4iW0d7W0AeYDDSZ4jP9T/AC9+RWlOlKpLliiKlSNNXkbM7QpCxnZFixhjIQFweOc1z19beGzKM3PlMcsfIJYHP4ED6DFc/cXdxdvuuJnlOSRuOQM9cDtUNenDL0vil9xwSxr+yjorW18NGbabt5dwwBKSqj3zgfzro7VrZocWjRGJTjERG0Hr2+tedVJDPNbuXhleJiMEoxBx+FOeXxfwyFHGy+0j0eiub0nxMXdbfUCMknE/AHtkdvr9PrXSV5lWjOk7SO+nVjUV4hRRRWRoFFFMlkSGJ5ZDhEUsxx0ApgYviLWWtEFpauBM4+dgeYx/if0/EGuRqW5uJLq5knlOXkbJ9vb6VFX0VCiqULLfqeHWqupK4UUUVuYhRRRQAV0nhvWW3rYXLjbjELMec/3f8Py9K5ulVmRw6MVZTkEHBBrKtSjVhys0pVHTlzI9KoqtYXQvbCG4BGXUFsAgBu45981Zr5xpxdme6mmroKztekeLRLlkOCVC9OxIB/Q1o1n65C0+jXKKQCF3c+ikE/yq6NvaRv3RNW/JK3Y4SiiivpTwAooooAKKKKACiiigDsfCsjvpJVjkRysq8dBgH+ZNbVY3haFo9I3sRiWRmXHpwP6GtmvnMRb20rdz3KF/ZRuf/9k=';
const card = (lines: string[]) => ['BEGIN:VCARD', 'VERSION:3.0', ...lines, 'END:VCARD', ''].join('\r\n');
/** Three days from now as `--MM-DD`: a birthday that shows under Birthdays soon. */
const soon = () => { const d = new Date(Date.now() + 3 * 86_400_000); return `--${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`; };

test.beforeEach(async () => {
  fixture = await startFixture();
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-contacts-'));
  fs.mkdirSync(book(), { recursive: true });
  fs.writeFileSync(cardFile('priya'), card(['UID:priya', 'N:Raman;Priya;;;', 'FN:Priya Raman', 'ORG:Northway Motors', 'TITLE:Buyer', 'EMAIL;TYPE=work:priya@northway.example', 'TEL;TYPE=cell:+44 7700 900123', 'ADR;TYPE=work:;;1 Dock Road;Leeds;;LS1 1AA;UK', `PHOTO;ENCODING=b;TYPE=JPEG:${PHOTO}`, 'X-SOCIALPROFILE;type=linkedin:https://example.com/priya']));
  fs.writeFileSync(cardFile('sam'), card(['UID:sam', 'FN:Sam Okafor', 'EMAIL:sam@okafor.example', 'TEL;TYPE=cell:+44 7700 900456']));
  fs.writeFileSync(cardFile('sam2'), card(['UID:sam2', 'FN:Samuel Okafor', 'EMAIL:SAM@okafor.example', 'TEL;TYPE=work:+44 113 496 0000', 'NOTE:Met at the trade fair.']));
  fs.writeFileSync(cardFile('ana'), card(['UID:ana', 'FN:Ana Lima', `BDAY:${soon()}`, 'CATEGORIES:Family']));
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
const app = (): Locator => shell().locator('.ct-view');
const bar = (): Locator => shell().getByRole('toolbar', { name: 'Tools' });
const people = (): Locator => app().getByRole('listbox', { name: 'People' });
const side = (): Locator => shell().getByRole('complementary', { name: 'Contacts' }).or(shell().locator('.ct-side'));
const undo = () => shell().getByRole('button', { name: 'Undo', exact: true }).first().click();
const shot = async (name: string) => {
  if (!process.env.MOBIUS_SCREENS) return;
  await shell().waitForTimeout(400);
  await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, name) });
};

async function start(env: Record<string, string> = {}): Promise<void> {
  model = await startModel([]);
  mobius = await launch(fixture.origin + '/', { userData, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model', ...env } });
  await expect(shell().getByRole('textbox', { name: 'Message Mobius' })).toBeEnabled({ timeout: 15_000 });
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Contacts');
  await shell().keyboard.press('Enter');
  await expect(people().getByRole('option')).toHaveCount(4, { timeout: 15_000 });
}

test('a card shows its address and photo, and an edit changes only its own lines and is undone', async () => {
  await start();
  await people().getByRole('option', { name: /Priya Raman/ }).click();
  const cardView = app().getByRole('article', { name: 'Priya Raman' });
  await expect(cardView).toContainText('1 Dock Road');
  await expect(cardView).toContainText('Leeds LS1 1AA');
  await expect.poll(() => cardView.locator('img.ct-avatar').evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(96);
  await shot('contacts-card.png');

  await shell().locator('.one-bar').getByRole('button', { name: 'Edit' }).click();
  const form = app().getByRole('form', { name: 'Edit Priya Raman' });
  await form.getByRole('textbox', { name: 'Job title' }).fill('Head of parts');
  await form.getByRole('button', { name: 'Add phone' }).click();
  await form.getByRole('textbox', { name: 'Phone 2' }).fill('+44 113 496 0001');
  await form.getByRole('combobox', { name: 'Phone 2 kind' }).selectOption('work');
  await form.getByRole('combobox', { name: 'Groups' }).fill('Work, Family');
  await shot('contacts-edit.png');
  await form.getByRole('button', { name: 'Save' }).click();

  await expect(cardView).toContainText('Head of parts');
  const saved = read('priya');
  expect(saved).toContain('TITLE:Head of parts');
  expect(saved).toContain('TEL;TYPE=work:+44 113 496 0001');
  expect(saved).toContain('CATEGORIES:Work,Family');
  for (const kept of ['ADR;TYPE=work:;;1 Dock Road;Leeds;;LS1 1AA;UK', 'X-SOCIALPROFILE;type=linkedin:https://example.com/priya', 'EMAIL;TYPE=work:priya@northway.example']) expect(saved).toContain(kept);
  expect(saved.replace(/\r\n /g, '')).toContain(PHOTO);
  await expect(side().getByText('Work', { exact: true })).toBeVisible();

  await undo();
  await expect.poll(() => read('priya')).toContain('TITLE:Buyer');
  expect(read('priya')).not.toContain('CATEGORIES');
});

test('a new person is added, birthdays coming up are listed, and duplicates merge and split again with Undo', async () => {
  await start();
  await bar().getByRole('button', { name: 'Add a person' }).click();
  const form = app().getByRole('form', { name: 'New contact' });
  await form.getByRole('textbox', { name: 'Name', exact: true }).fill('Lena Fischer');
  await form.getByRole('button', { name: 'Add email' }).click();
  await form.getByRole('textbox', { name: 'Email 1' }).fill('lena@fischer.example');
  await form.getByRole('combobox', { name: 'Birthday month' }).selectOption('6');
  await form.getByRole('combobox', { name: 'Birthday day' }).selectOption('1');
  await form.getByRole('textbox', { name: 'Birthday year' }).fill('1991');
  await form.getByRole('button', { name: 'Add contact' }).click();
  await expect(app().getByRole('article', { name: 'Lena Fischer' })).toBeVisible();
  await expect.poll(() => files().length).toBe(5);
  const lena = files().map((f) => fs.readFileSync(path.join(book(), f), 'utf8')).find((t) => t.includes('Lena'));
  expect(lena).toContain('BDAY:19910601');
  expect(lena).toContain('EMAIL:lena@fischer.example');

  await side().getByText('Birthdays soon').click();
  await expect(people().getByRole('option')).toHaveCount(1);
  await expect(people()).toContainText('In 3 days');

  await side().getByText('Duplicates').click();
  const set = app().getByRole('generic', { name: 'Duplicates of Samuel Okafor' }).or(app().locator('.ct-dupe'));
  await expect(set).toHaveCount(1);
  await shot('contacts-duplicates.png');
  await set.getByRole('button', { name: 'Merge' }).click();
  await expect.poll(() => files()).not.toContain('sam.vcf');
  const merged = read('sam2');
  expect(merged).toContain('+44 7700 900456');
  expect(merged).toContain('+44 113 496 0000');
  expect(merged).toContain('Met at the trade fair.');
  await undo();
  await expect.poll(() => files()).toContain('sam.vcf');
  expect(read('sam2')).not.toContain('900456');
});

test('a .vcf file is brought in once, people are exported, deleted and put back', async () => {
  await start();
  const vcf = path.join(userData, 'phone.vcf');
  fs.writeFileSync(vcf, card(['FN:Tom Berg', 'EMAIL:tom@berg.example']) + card(['FN:Sam Okafor again', 'EMAIL:sam@okafor.example']) + card(['FN:Ida Holm', 'TEL:+46 8 123 456']));
  for (const round of [1, 2]) {
    const chooser = shell().waitForEvent('filechooser');
    await runTool(shell(), 'Bring in contacts…');
    await (await chooser).setFiles(vcf);
    await expect(app().getByRole('status')).toContainText(round === 1 ? 'Brought in 2 contacts to Contacts (1 was already here)' : 'Brought in 0 contacts to Contacts (3 were already here)');
  }
  await expect(people().getByRole('option')).toHaveCount(6);

  await people().getByRole('option', { name: /Ana Lima/ }).click();
  await people().getByRole('option', { name: /Ida Holm/ }).click({ modifiers: ['Control'] });
  await expect(app().getByLabel('Chosen people')).toContainText('2 people chosen');
  await runTool(shell(), 'Export 2 people');
  const exported = path.join(userData, 'workspace', 'Exports', 'Contacts.vcf');
  await expect.poll(() => fs.existsSync(exported)).toBe(true);
  const text = fs.readFileSync(exported, 'utf8');
  expect(text.match(/BEGIN:VCARD/g)).toHaveLength(2);
  expect(text).toContain('FN:Ana Lima');

  await people().focus();
  await shell().keyboard.press('Delete');
  await shell().getByRole('alertdialog').getByRole('button', { name: 'Delete 2 contacts' }).click();
  await expect(people().getByRole('option')).toHaveCount(4);
  expect(files()).not.toContain('ana.vcf');
  await undo();
  await expect(people().getByRole('option')).toHaveCount(6);
  expect(files()).toContain('ana.vcf');
});

test('a nickname, an anniversary and related people are kept, and people you write to are offered from Mail', async () => {
  model = await startModel([]);
  mobius = await launch(fixture.origin + '/', { userData, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
  await expect(shell().getByRole('textbox', { name: 'Message Mobius' })).toBeEnabled({ timeout: 15_000 });
  // Mail's people you write to (worked out from Sent in the host; its own test covers that), as Mail would answer.
  await shell().evaluate(() => {
    const mail = window.mobius.mail!;
    mail.correspondents = async () => [
      { email: 'dev.raman@mail.example', name: 'Dev Raman', count: 6, lastMs: Date.now() - 86_400_000 },
      { email: 'priya@northway.example', name: 'Priya', count: 9, lastMs: Date.now() },
      { email: 'lena.ortiz@studio.example', name: '', count: 3, lastMs: Date.now() - 3 * 86_400_000 },
      { email: 'once@x.example', name: 'Once', count: 1, lastMs: Date.now() },
    ];
    mail.onChanged = (listener) => { (window as unknown as { mailChanged: () => void }).mailChanged = () => listener({ by: 'you' }); return () => undefined; };
  });
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Contacts');
  await shell().keyboard.press('Enter');
  await expect(people().getByRole('option')).toHaveCount(4, { timeout: 15_000 });

  // Nickname, anniversary and a related person, written as a phone's vCard reads them.
  await people().getByRole('option', { name: /Priya Raman/ }).click();
  await shell().locator('.one-bar').getByRole('button', { name: 'Edit' }).click();
  const form = app().getByRole('form', { name: 'Edit Priya Raman' });
  await form.getByRole('textbox', { name: 'Nickname' }).fill('Pri');
  await form.getByRole('combobox', { name: 'Anniversary month' }).selectOption({ label: new Date(2000, 5, 1).toLocaleDateString(undefined, { month: 'long' }) });
  await form.getByRole('combobox', { name: 'Anniversary day' }).selectOption('9');
  await form.getByRole('textbox', { name: 'Anniversary year' }).fill('2012');
  await form.getByRole('button', { name: 'Add related person' }).click();
  await form.getByRole('textbox', { name: 'Related person 1' }).fill('Dev Raman');
  await form.getByRole('combobox', { name: 'Related person 1 kind' }).selectOption('spouse');
  await form.getByRole('button', { name: 'Save' }).click();
  const cardView = app().getByRole('article', { name: 'Priya Raman' });
  await expect(cardView).toContainText('“Pri”');
  await expect(cardView).toContainText('Spouse');
  await expect(cardView).toContainText('Dev Raman');
  await expect.poll(() => read('priya')).toContain('NICKNAME:Pri');
  expect(read('priya')).toContain('X-ANNIVERSARY:2012-06-09');
  expect(read('priya')).toContain('RELATED;TYPE=spouse;VALUE=text:Dev Raman');
  expect(read('priya')).toContain('X-SOCIALPROFILE;type=linkedin:https://example.com/priya');

  // From Mail: people written to who are on no card (even once, in a book this small); Priya's address is already known.
  const fromMail = side().getByRole('button', { name: /^From Mail/ });
  await expect(fromMail).toContainText('3');
  await fromMail.click();
  const list = app().getByRole('list', { name: 'Suggested people' });
  await expect(list.getByRole('listitem')).toHaveCount(3);
  await expect(list).toContainText('dev.raman@mail.example · written to 6 times');
  await expect(list).toContainText('once@x.example · written to once');
  // Someone written to while Contacts is open is offered too, once Mail says it changed.
  await shell().evaluate(() => {
    const mail = window.mobius.mail!, before = mail.correspondents!;
    mail.correspondents = async () => [...((await before()) as { email: string; name: string; count: number; lastMs: number }[]), { email: 'new@y.example', name: 'Newly Met', count: 1, lastMs: Date.now() }];
    (window as unknown as { mailChanged: () => void }).mailChanged();
  });
  await list.getByRole('button', { name: 'Not now: Newly Met' }).click({ timeout: 10_000 });
  await list.getByRole('button', { name: 'Not now: Once' }).click();
  await shot('contacts-from-mail.png');
  await list.getByRole('button', { name: 'Not now: Lena Ortiz' }).click();
  await expect(list.getByRole('listitem')).toHaveCount(1);
  await list.getByRole('button', { name: 'Add Dev Raman' }).click();
  await expect(app().getByRole('region', { name: 'People you write to' })).toContainText('Everyone you write to is in your contacts.');
  await expect.poll(() => files().length).toBe(5);
  // The related person is now a card of their own, and Priya's card links to it.
  await side().getByRole('button', { name: /^Everyone/ }).click();
  await people().getByRole('option', { name: /Priya Raman/ }).click();
  await app().getByRole('article', { name: 'Priya Raman' }).getByRole('button', { name: 'Dev Raman' }).click();
  await expect(app().getByRole('article', { name: 'Dev Raman' })).toContainText('dev.raman@mail.example');

  // Meet starts an event with them already invited.
  await app().getByRole('button', { name: 'Meet with Dev Raman' }).click();
  await expect(shell().getByRole('combobox', { name: 'Invite' })).toHaveValue(/dev\.raman@mail\.example/);
});

for (let n = 0; n < 8; n++) test(`why a held name shows nothing ${n}`, async () => {
  await start();
  const row = people().getByRole('option', { name: /Priya Raman/ });
  const name = row.getByText('Priya Raman', { exact: true });
  await shell().evaluate(() => {
    const w = window as unknown as { seen: string[] }; w.seen = [];
    const say = (t: EventTarget | null) => (t === window ? 'window' : t === document ? 'document' : t instanceof Element ? `${t.tagName}.${t.className}` : String(t));
    for (const k of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'scroll', 'blur', 'focus', 'dragstart', 'selectstart']) window.addEventListener(k, (e) => { const p = e as PointerEvent; w.seen.push(`${Math.round(performance.now())} ${k} ${say(e.target)} ${p.clientX ?? ''},${p.clientY ?? ''} b${p.button ?? ''} primary=${p.isPrimary ?? ''}`); }, true);
  });
  const box = (await name.boundingBox())!;
  await shell().mouse.move(box.x + 12, box.y + box.height / 2);
  await shell().mouse.down();
  await shell().waitForTimeout(1500);
  const shows = await shell().getByRole('dialog', { name: 'Priya Raman' }).count();
  const told = await shell().evaluate(async ({ x, y }) => {
    const spot = document.caretPositionFromPoint?.(x, y);
    return { seen: (window as unknown as { seen: string[] }).seen, node: spot?.offsetNode.nodeName, text: spot?.offsetNode instanceof Text ? spot.offsetNode.data : '', at: spot?.offset, under: document.elementsFromPoint(x, y).slice(0, 4).map((e) => `${e.tagName}.${e.className}`), people: (await window.mobius.contacts?.list() as { name: string }[]).map((p) => p.name), dpr: devicePixelRatio, size: [innerWidth, innerHeight], focus: document.hasFocus() };
  }, { x: box.x + 12, y: box.y + box.height / 2 });
  console.log('HELD', n, 'shows', shows, JSON.stringify(box), JSON.stringify(await name.boundingBox()), JSON.stringify(told));
  await shell().mouse.up();
});

test('pressing and holding a name shows who it is, gone on letting go, and sliding onto Meet starts an event with them', async () => {
  await start();
  const row = people().getByRole('option', { name: /Priya Raman/ });
  const name = row.getByText('Priya Raman', { exact: true });
  const hold = async () => {
    const box = (await name.boundingBox())!;
    await shell().mouse.move(box.x + 12, box.y + box.height / 2);
    await shell().mouse.down();
  };
  const card = shell().getByRole('dialog', { name: 'Priya Raman' });
  await hold();
  await expect(card).toContainText('Buyer, Northway Motors');
  await shot('peek-name.png');
  await shell().waitForTimeout(700);
  await shell().mouse.up();
  await expect(card).toHaveCount(0);
  // Held to look, not pressed: nobody was chosen.
  await expect(app().getByRole('article', { name: 'Priya Raman' })).toHaveCount(0);

  await hold();
  await expect(card).toBeVisible();
  // Its place settles as it comes in.
  await shell().waitForTimeout(500);
  const there = (await card.locator('[data-act="meet"]').boundingBox())!;
  await shell().mouse.move(there.x + there.width / 2, there.y + 20, { steps: 6 });
  await expect(card.locator('[data-act="meet"]')).toHaveAttribute('data-on', 'true');
  await shell().mouse.up();
  await expect(shell().getByRole('combobox', { name: 'Invite' })).toHaveValue('Priya Raman <priya@northway.example>');
});

test('Call hands the number to the computer’s own app for calls, from a card and from a held name', async () => {
  const opened = path.join(userData, 'opened.txt');
  const called = () => { try { return fs.readFileSync(opened, 'utf8'); } catch { return ''; } };
  await start({ MOBIUS_TEST_OPENED: opened });
  await people().getByRole('option', { name: /Sam Okafor/ }).click();
  await app().getByRole('button', { name: 'Call Sam Okafor' }).click();
  await expect.poll(called).toBe('tel:+447700900456');

  const box = (await people().getByRole('option', { name: /Priya Raman/ }).getByText('Priya Raman', { exact: true }).boundingBox())!;
  await shell().mouse.move(box.x + 12, box.y + box.height / 2);
  await shell().mouse.down();
  const act = shell().getByRole('dialog', { name: 'Priya Raman' }).locator('[data-act="call"]');
  await expect(act).toBeVisible();
  // Its place settles as it comes in.
  await shell().waitForTimeout(500);
  const there = (await act.boundingBox())!;
  await shell().mouse.move(there.x + there.width / 2, there.y + 20, { steps: 6 });
  await expect(act).toHaveAttribute('data-on', 'true');
  await shell().mouse.up();
  await expect.poll(called).toBe('tel:+447700900123');
});

test('Mobius can be asked about the person whose card is open, and is told of the card but not the phone number', async () => {
  await start();
  await people().getByRole('option', { name: /Priya Raman/ }).click();
  // The panel is open at first: Ask closes it, then opens its own box.
  await shell().locator('.one-ask').click();
  await expect(shell().locator('.one-ask')).toHaveAccessibleName('Ask Mobius');
  await shell().locator('.one-ask').click();
  await expect(shell().getByRole('button', { name: 'Catch me up on Priya Raman' }).first()).toBeVisible();
  await shot('contacts-ask.png');
  await shell().getByRole('button', { name: 'Catch me up on Priya Raman' }).first().click();
  await expect.poll(() => JSON.stringify(model!.requests)).toContain('priya@northway.example (work)');
  expect(JSON.stringify(model!.requests)).not.toContain('7700 900123');
});
