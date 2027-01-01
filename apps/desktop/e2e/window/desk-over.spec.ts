import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch, LOCAL_URL, removeTestData, resizeWindow, startFixture, toDesk, type Fixture, type Launched } from '../harness';

/**
 * The Desk over other programs (docs/design/desk.md): the main window's half, then the half in its own window. The shell
 * carries one to the other and owns the windows (front.spec.ts, on Windows); here the test stands in for it.
 */
test.skip(process.platform === 'win32', 'the shell opens the window there: front.spec.ts has it on the real screen');

let fixture: Fixture;
let mobius: Launched | undefined;
let userData: string;
const at = (p: string) => path.join(userData, 'workspace', p);
const put = (p: string, text: string) => { fs.mkdirSync(path.dirname(at(p)), { recursive: true }); fs.writeFileSync(at(p), text); };
const today = (() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; })();
test.beforeEach(async () => {
  fixture = await startFixture();
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-desk-over-'));
  put('tasks/Launch.md', `# Launch\n\n- [ ] Film cut (due ${today})\n- [ ] Dock 2 deposit\n`);
  put('views/Views/Widgets.json', JSON.stringify({ version: 1, tiles: [
    { id: 'due', kind: 'tasks', show: 'today', size: 'small' },
    { id: 'card', kind: 'card', size: 'small', card: { title: 'Pack the van', rows: [{ text: 'Charge the camera', done: false }, { text: 'Flour and eggs', done: false }], buttons: [] } },
  ] }));
});
test.afterEach(async () => {
  await mobius?.close();
  mobius = undefined;
  await fixture.close();
  removeTestData(userData);
});

/** Stands in for the shell: what the page asks of it for the Desk over the screen is kept. `cut`: when the cards it is told can be seen. */
async function standIn(cut: () => Promise<void> = () => Promise.resolve()): Promise<{ method: string; args: unknown[] }[]> {
  const asked: { method: string; args: unknown[] }[] = [];
  await mobius!.shell.route(/\/bridge\?t=/, async (route) => {
    const call = route.request().postDataJSON() as { namespace: string; method: string; args: unknown[] };
    if (call.namespace !== 'deskOver') return route.fallback();
    asked.push(call);
    if (call.method === 'cards') await cut();
    return route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ ok: null }) });
  });
  return asked;
}
const emit = (event: string, payload: unknown) => mobius!.shell.evaluate(([e, p]) => (window as unknown as { __mobiusEmit: (event: unknown, payload: unknown) => void }).__mobiusEmit(e, p), [event, payload] as const);

test('what is pressed on the Desk over a program is done in Mobius, and a question goes to the floating Mobius', async () => {
  mobius = await launch(fixture.origin + '/', { userData, desk: true, stored: { 'mobius.home.view': 'Views/Widgets.json' } });
  const { shell } = mobius;
  await resizeWindow(mobius.app, 1440, 900);
  const asked = await standIn();
  type Sent = { due: { key: string; title: string }[]; widgets: { title: string }[]; undo: unknown };
  const sent = () => asked.filter((c) => c.method === 'send').at(-1)?.args[0] as Sent | undefined;

  // The main window sends only while it is open.
  await toDesk(shell);
  await expect(shell.getByRole('region', { name: 'The Desk' })).toContainText('Film cut');
  expect(sent()).toBeUndefined();
  await emit('mobius:desk-over-open', true);
  await expect.poll(() => sent()?.due.map((d) => d.title)).toEqual(['Film cut']);
  await expect.poll(() => sent()?.widgets.length).toBe(2);
  const data = sent()!;

  // Its own window: drawn from that alone.
  await shell.goto(`${LOCAL_URL}?view=desk-over`);
  const over = shell.getByRole('region', { name: 'The Desk' });
  await expect(over.getByRole('combobox', { name: 'Find apps, pages and commands' })).toBeFocused();
  await emit('mobius:desk-over-data', data);
  await expect(over.getByRole('region', { name: 'Today' })).toContainText('Film cut');
  await expect(over.getByRole('region', { name: 'Needs you' })).toBeVisible();
  // The window is cut to its cards, and every one of them is on the screen.
  const cards = () => (asked.filter((c) => c.method === 'cards').at(-1)?.args[0] ?? []) as number[][];
  await expect.poll(() => cards().length).toBe(7);
  for (const [x, y, w, h] of cards()) expect(x! >= 0 && y! >= 0 && x! + w! <= 1440 && y! + h! <= 900, JSON.stringify(cards())).toBe(true);
  if (process.env.MOBIUS_SCREENS) for (const colorScheme of ['light', 'dark'] as const) {
    await shell.emulateMedia({ colorScheme });
    await shell.waitForTimeout(500);
    await shell.screenshot({ path: path.join(process.env.MOBIUS_SCREENS, `desk-over-${colorScheme}.png`), omitBackground: true });
  }
  // Its cards take a press half a second after they can be seen (the test below).
  await shell.waitForTimeout(700);
  await over.getByRole('button', { name: 'Complete Film cut' }).click();
  await over.getByRole('checkbox', { name: 'Charge the camera' }).click();
  await expect.poll(() => asked.filter((c) => c.method === 'press').length).toBe(2);
  const presses = asked.filter((c) => c.method === 'press');
  expect(presses.map((p) => p.args[1]), 'neither leaves the program').toEqual([false, false]);
  await over.getByRole('combobox').fill('How long until my deposit is due?');
  await over.getByRole('button', { name: 'Ask Mobius', exact: true }).click();
  await expect.poll(() => asked.filter((c) => c.method === 'ask').map((c) => c.args[0])).toEqual(['How long until my deposit is due?']);

  // Back in the main window, the presses do what they say, and one for a row that reads differently by now does nothing.
  await shell.goto(LOCAL_URL);
  await toDesk(shell);
  await expect(shell.getByRole('region', { name: 'The Desk' })).toContainText('Film cut');
  asked.length = 0;
  await emit('mobius:desk-over-open', true);
  await expect.poll(() => sent()?.due.length).toBe(1);
  await emit('mobius:desk-over-press', { ...(presses[0]!.args[0] as object), said: 'Allow\nSomething else' });
  await emit('mobius:desk-over-press', presses[1]!.args[0]);
  await expect.poll(() => fs.readFileSync(at('views/Views/Widgets.json'), 'utf8')).toMatch(/"text":\s*"Charge the camera",\s*"done":\s*true/);
  expect(fs.readFileSync(at('tasks/Launch.md'), 'utf8')).toContain('- [ ] Film cut');
  await emit('mobius:desk-over-press', presses[0]!.args[0]);
  await expect.poll(() => fs.readFileSync(at('tasks/Launch.md'), 'utf8')).toContain('- [x] Film cut');
  await expect.poll(() => sent()?.due.length).toBe(0);
  await emit('mobius:desk-over-open', false);
});

test('a hand that was clicking when the cards came up allows nothing, nor when another row takes the place of one', async () => {
  mobius = await launch(fixture.origin + '/', { userData, desk: true });
  const { shell } = mobius;
  await resizeWindow(mobius.app, 1440, 900);
  let show = () => undefined as void, seen = Promise.resolve();
  const unseen = () => { seen = new Promise((go) => { show = go; }); };
  const asked = await standIn(() => seen);
  const presses = () => asked.filter((c) => c.method === 'press').map((c) => (c.args[0] as { key: string }).key);
  const allow = (key: string, title: string) => ({ needs: [{ key, app: 'agent', title, line: 'In Files', verb: 'Allow', here: true }], more: 0, events: [], due: [], widgets: [], tasks: {}, busy: [], undo: null, keys: 'Alt+Home' });
  await shell.goto(`${LOCAL_URL}?view=desk-over`);
  await expect(shell.getByRole('combobox', { name: 'Find apps, pages and commands' })).toBeFocused();
  for (const [key, title] of [['one', 'Save 12 invoices'], ['two', 'Delete 12 invoices']] as const) {
    unseen();
    const given = () => presses().filter((k) => k === key).length;
    await emit('mobius:desk-over-data', allow(key, title));
    const button = shell.getByRole('button', { name: `Allow: ${title}` });
    await expect(button).toBeVisible();
    const { x, y, width, height } = (await button.boundingBox())!;
    const click = () => shell.mouse.click(x + width / 2, y + height / 2);
    await click();
    await shell.waitForTimeout(700);
    await click();
    expect(given(), 'not on the screen yet').toBe(0);
    const from = Date.now();
    show();
    while (given() === 0 && Date.now() - from < 10_000) await click();
    expect(Date.now() - from, 'half a second after it can be seen').toBeGreaterThanOrEqual(500);
    expect(given()).toBeGreaterThan(0);
    // The last clicks may still be on their way here.
    await shell.waitForTimeout(300);
  }
  // Opened again, the same row takes no press until it can be seen again.
  unseen();
  const before = presses().length;
  await emit('mobius:desk-over-shown', null);
  await shell.getByRole('button', { name: 'Allow: Delete 12 invoices' }).click();
  expect(presses().length).toBe(before);
  // The keys mean what they press.
  await shell.getByRole('button', { name: 'Allow: Delete 12 invoices' }).press('Enter');
  await expect.poll(() => presses().length).toBe(before + 1);
  show();
});
