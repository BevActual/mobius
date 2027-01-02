// What a document takes from a workbook and gives to Tasks, with the Desk on.
import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch, removeTestData, resizeWindow, startFixture, toDesk, type Fixture, type Launched } from '../../harness';
import { callsTool, says, startModel, type ModelFixture } from '../../model-fixture';

let fixture: Fixture;
let mobius: Launched | undefined;
let model: ModelFixture | undefined;
let userData: string;
const at = (...p: string[]) => path.join(userData, 'workspace', ...p);
const put = (to: string, what: string) => { fs.mkdirSync(path.dirname(at(to)), { recursive: true }); fs.writeFileSync(at(to), what); };
const read = (file: string) => { try { return fs.readFileSync(at(file), 'utf8'); } catch { return ''; } };
const costs = (sled: number) => `Item,Cost\nBattery packs,48000\nTraction motor,9400\nSled hire,${sled}\nMotor test rig,1800\n`;
test.beforeEach(async () => {
  fixture = await startFixture();
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-docs-goes-on-'));
  put('sheets/P2 budget/Costs.csv', costs(6500));
  put('sheets/P2 budget/Timeline.csv', 'Month,Spent\nOct,4000\nNov,12500\nDec,31000\n');
  put('sheets/P2 budget/.order', '["Costs","Timeline"]');
  put('sheets/P2 budget/.charts.json', JSON.stringify([{ sheet: 'Costs', kind: 'bar', range: 'A1:B5', at: 'D2' }, { sheet: 'Timeline', kind: 'line', range: 'A1:B4', at: 'D1', title: 'Spending so far' }]));
  put('docs/Work/Test plan.md', '# Test plan\n\nWhat the sled costs.\n\n## Before we go\n\n- [ ] Call Ruth by January 7\n- [x] Book the track\n- [ ] Pack the sled\n\nThat is all.\n');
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
const doc = () => shell().getByRole('textbox', { name: 'Document text' });
const shot = async (name: string) => { if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(500); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, `${name}.png`) }); } };
const plan = () => read('docs/Work/Test plan.md');
const open = async (what: string) => { await shell().keyboard.press('Control+k'); await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill(what); await shell().getByRole('option', { name: new RegExp(`^${what}`) }).first().click(); };
async function start(): Promise<void> {
  mobius = await launch(fixture.origin + '/', { userData, desk: true, ...(model ? { env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } } : {}) });
  await resizeWindow(mobius.app, 1440, 900);
  await toDesk(shell());
  await open('Test plan');
  await expect(doc()).toContainText('What the sled costs.');
}

test('a chart of a workbook goes where the cursor is, and the document offers the new one when its numbers change', async () => {
  await start();
  await doc().getByText('What the sled costs.').click();
  await shell().keyboard.press('End');
  await shell().getByRole('button', { name: 'Add', exact: true }).click();
  await shot('docs-add-chart');
  await shell().getByRole('menuitem', { name: 'Chart from a workbook…' }).click();
  const pick = shell().getByRole('dialog', { name: 'Chart from a workbook' });
  await expect(pick.getByRole('group', { name: 'Charts' }).getByRole('button')).toHaveCount(2);
  await shot('docs-pick-chart');
  await pick.getByRole('searchbox').fill('so far');
  await expect(pick.getByRole('group', { name: 'Charts' }).getByRole('button')).toHaveText(/Spending so far/);
  await pick.getByRole('searchbox').fill('');
  await pick.getByRole('button', { name: /Cost by Item/ }).click();
  await expect(pick).toHaveCount(0);
  await expect(doc().locator('img')).toHaveAttribute('alt', /Cost by Item/);
  await expect.poll(() => plan()).toMatch(/What the sled costs\.\n\n<!-- picture: from sheets\/P2%20budget\/Costs\.csv \S+ 0 \w+ -->\n!\[Cost by Item\.png\]/);
  await shot('docs-with-chart');
  const was = plan();
  // Nothing is offered while it says the same.
  const offer = shell().getByRole('dialog', { name: 'What changed since' });
  await shell().waitForTimeout(800);
  await expect(offer).toHaveCount(0);
  await shell().evaluate(async () => { const s = await window.mobius.sheets!.read('P2 budget', 'Costs'); if ('version' in s) await window.mobius.sheets!.set('P2 budget', 'Costs', [{ row: 3, col: 1, text: '26500' }], s.version); });
  await expect(offer).toContainText('A chart changed');
  await expect(offer).toContainText('P2 budget, Costs');
  expect(plan()).toBe(was);
  await shot('docs-chart-changed');
  await offer.getByRole('button', { name: 'Keep' }).click();
  await expect(offer).toHaveCount(0);
  await expect.poll(() => plan()).not.toBe(was);
  await expect(doc().locator('img')).toHaveCount(1);
  // One step of undo has the old one back.
  await doc().getByText('That is all.').click();
  await shell().keyboard.press('Control+z');
  await expect.poll(() => plan()).toBe(was);
});

test('a chart copied in Mobius is pasted with where it is from, and any other picture is only a picture', async () => {
  await start();
  const paste = (size: [number, number]) => doc().evaluate(async (el, [w, h]) => {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    c.getContext('2d')!.fillRect(0, 0, 9, 9);
    const file = await new Promise<File>((done) => { c.toBlob((b) => done(new File([b!], 'image.png', { type: 'image/png' }))); });
    const data = new DataTransfer();
    data.items.add(file);
    el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  }, size);
  await shell().evaluate(() => localStorage.setItem('mobius.copied-chart', JSON.stringify({ figure: 'sheets/P2%20budget/Costs.csv D2%7Ccolumn%7CA1%3AB5%7C 0 x1', title: 'Cost by Item', width: 40, height: 20, at: Date.now() })));
  await doc().getByText('That is all.').click();
  await shell().keyboard.press('End');
  await paste([30, 20]);
  await expect.poll(() => plan()).toMatch(/!\[image\.png\]/);
  expect(plan()).not.toContain('from sheets/');
  await paste([40, 20]);
  await expect.poll(() => plan()).toMatch(/<!-- picture: from sheets\/P2%20budget\/Costs\.csv \S+ 0 x1 -->\n!\[Cost by Item\.png\]/);
});

test('a checklist becomes tasks with their days from the bar over its lines, the right-click menu and the document’s name', async () => {
  await start();
  const lists = () => shell().evaluate(async () => { const got = await window.mobius.tasks!.read('Inbox'); return 'tasks' in got ? got.tasks.map((t) => ({ text: t.text, due: t.due?.slice(5) ?? null, from: t.from?.id ?? null })) : []; });
  const two = [{ text: 'Call Ruth', due: '01-07', from: 'Work/Test plan.md' }, { text: 'Pack the sled', due: null, from: 'Work/Test plan.md' }];
  const undo = async () => { await shell().getByRole('button', { name: 'Undo', exact: true }).last().click(); await expect.poll(lists).toEqual([]); };
  // Right-clicked with nothing chosen: the whole list, without what is ticked.
  await doc().getByText('That is all.').click();
  await doc().getByText('Pack the sled', { exact: true }).click({ button: 'right' });
  await shot('docs-checklist-menu');
  await expect(shell().getByRole('menuitem', { name: 'Use in…' })).toBeVisible();
  await shell().getByRole('menuitem', { name: 'Make 2 tasks' }).click();
  await expect.poll(lists).toEqual(two);
  await expect(shell().getByText('2 tasks added to Inbox')).toBeVisible();
  await shot('docs-tasks-made');
  await undo();
  // Chosen lines: the bar over them. Words in a sentence get neither.
  await doc().getByText('That is all.').click();
  await shell().keyboard.press('Home');
  await shell().keyboard.press('Shift+End');
  const bar = shell().getByRole('toolbar', { name: 'Chosen words' });
  await expect(bar).toBeVisible();
  await expect(bar.getByRole('button', { name: /task|Use in/ })).toHaveCount(0);
  await doc().getByText('Call Ruth by January 7', { exact: true }).click();
  await shell().keyboard.press('Home');
  await shell().keyboard.press('Shift+ArrowDown');
  await shell().keyboard.press('Shift+ArrowDown');
  await shell().keyboard.press('Shift+End');
  await shot('docs-checklist-bar');
  await expect(bar.getByRole('button', { name: 'Use in…' })).toBeVisible();
  await bar.getByRole('button', { name: 'Make 2 tasks' }).click();
  await expect.poll(lists).toEqual(two);
  await undo();
  // All of its checklists, from its name.
  await open('Make tasks of its checklist');
  await expect.poll(lists).toEqual(two);
  // The document says what it said.
  expect(plan()).toContain('- [ ] Call Ruth by January 7\n- [x] Book the track\n- [ ] Pack the sled\n');
});

test('a document opens with no picture chosen, at the change that waits for an answer, and after that where it was left', async () => {
  const was = `# Test plan\n\nWhat the sled costs.\n\n${Array.from({ length: 40 }, (_, i) => `Line ${i + 1} of the plan.`).join('\n\n')}\n\nThat is all.\n`;
  put('docs/Work/Test plan.md', was);
  put('docs/Work/Other words.md', '# Other words\n\nNothing waits here.\n');
  model = await startModel([callsTool('files-edit', { path: 'docs/Work/Test plan.md', old: 'That is all.', new: 'That is all.\n\n## Summary\n\nThree things are left.' }), says(['Added it.'])]);
  await start();
  // Left with a picture chosen: opened again, its bar is not over the page.
  await doc().getByText('What the sled costs.').click();
  await shell().keyboard.press('End');
  await shell().getByRole('button', { name: 'Add', exact: true }).click();
  await shell().getByRole('menuitem', { name: 'Chart from a workbook…' }).click();
  await shell().getByRole('dialog', { name: 'Chart from a workbook' }).getByRole('button', { name: /Cost by Item/ }).click();
  const bar = shell().getByRole('button', { name: 'Describe', exact: true });
  await expect(bar).toBeVisible();
  await expect.poll(() => plan()).toContain('![Cost by Item');
  await shell().waitForTimeout(600);
  await toDesk(shell());
  await open('Test plan');
  await expect(doc().locator('img')).toBeInViewport();
  await shell().waitForTimeout(500);
  await expect(bar).toHaveCount(0);
  await toDesk(shell());
  const field = shell().getByRole('combobox', { name: 'Find apps, pages and commands' });
  await field.fill('Please add a short summary at the end of my plan');
  await shell().waitForTimeout(400);
  await shell().keyboard.press('Enter');
  await shell().getByRole('button', { name: 'Allow once' }).first().click();
  await expect.poll(() => plan()).toContain('## Summary');
  await expect(shell().getByText('Added it.').first()).toBeVisible();
  await toDesk(shell());
  await open('Test plan');
  const change = doc().locator('.doc-change-new').first();
  await expect(change).toContainText('Summary');
  await expect(change).toBeInViewport();
  await shell().waitForTimeout(600);
  await expect(change).toBeInViewport();
  await expect(bar).toHaveCount(0);
  await shot('docs-opens-at-change');
  // Seen once, it is the person's to go back to: read from the top, the document opens there.
  await doc().hover();
  await shell().mouse.wheel(0, -20_000);
  await expect(doc().getByText('What the sled costs.')).toBeInViewport();
  await shell().waitForTimeout(600);
  await open('Other words');
  await expect(doc()).toContainText('Nothing waits here.');
  await open('Test plan');
  // Only what Mobius added is its own, also when another document was shown in between.
  await expect(doc().locator('.doc-change-new')).toHaveText(['Summary', 'Three things are left.']);
  await shell().waitForTimeout(600);
  await expect(doc().getByText('What the sled costs.')).toBeInViewport();
  // Look on the Desk goes to the change every time; read from the top after it, the page is left there again.
  for (let i = 0; i < 2; i++) {
    await shell().keyboard.press('Alt+Home');
    const desk = shell().getByRole('region', { name: 'The Desk' });
    await desk.getByRole('radio', { name: 'Overview', exact: true }).click();
    await desk.getByRole('region', { name: 'Needs you' }).getByRole('button', { name: /^Test plan: / }).first().click();
    await expect(change).toBeInViewport();
    await shell().waitForTimeout(600);
    await doc().hover();
    await shell().mouse.wheel(0, -20_000);
    await expect(doc().getByText('What the sled costs.')).toBeInViewport();
  }
  await doc().getByRole('button', { name: 'Discard this change' }).click();
  await expect.poll(() => plan()).not.toContain('Summary');
  expect(plan()).toContain('Line 40 of the plan.\n\nThat is all.');
});
