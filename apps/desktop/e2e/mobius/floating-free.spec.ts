import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch, LOCAL_URL, removeTestData, type Launched } from '../harness';

/** Words selected in another program that ask for a time: the card under the floating field (FloatFree.tsx). */
test.skip(process.platform === 'win32', 'the shell opens the window there, and says itself what is selected');

let mobius: Launched | undefined;
let userData: string;
test.beforeEach(() => { userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-floating-')); });
test.afterEach(async () => { await mobius?.close(); mobius = undefined; removeTestData(userData); });

const shell = () => mobius!.shell;
const card = () => shell().getByRole('region', { name: 'Are you free?' });
const field = () => shell().getByRole('combobox', { name: 'Find apps, pages and commands' });
const shot = async (name: string) => { if (process.env.MOBIUS_SCREENS) await shell().locator('.float').screenshot({ path: path.join(process.env.MOBIUS_SCREENS, name) }); };
/** The next Thursday, as "20270107". */
const thursday = (() => { const d = new Date(); d.setDate(d.getDate() + (((4 - d.getDay() + 7) % 7) || 7)); return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`; })();
const file = () => path.join(userData, 'workspace', 'calendar', 'Work.ics');

/** Opens the field over a program with `selected` in it; what is put in that program is kept in `__put`. */
async function over(selected: string, writes: boolean, events: readonly [from: string, to: string, title: string][]) {
  fs.mkdirSync(path.dirname(file()), { recursive: true });
  if (events.length) fs.writeFileSync(file(), `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Other//EN\r\n${events.map(([from, to, title], i) => `BEGIN:VEVENT\r\nUID:e${i}\r\nDTSTART:${thursday}T${from}00\r\nDTEND:${thursday}T${to}00\r\nSUMMARY:${title}\r\nEND:VEVENT\r\n`).join('')}END:VCALENDAR\r\n`);
  mobius = await launch('about:blank', { userData });
  await shell().addInitScript(([selected, writes]) => {
    let mobius: typeof window.mobius;
    Object.defineProperty(window, 'mobius', { configurable: true, get: () => mobius, set: (m: typeof window.mobius) => {
      mobius = m;
      Object.assign(m.float!, {
        shows: () => Promise.resolve({ shows: 'field', keys: true, here: { app: 'Team chat', title: 'Dana Whitfield', selected, writes } }),
        run: (chosen: unknown) => { sessionStorage.setItem('chosen', JSON.stringify(chosen)); return Promise.resolve(); },
        insert: (text: string) => { (window as unknown as { __put: string }).__put = text; return Promise.resolve({ ok: true }); },
      });
    } });
  }, [selected, writes] as const);
  await shell().goto(`${LOCAL_URL}?view=float`);
}

test('selected words that ask for a time show the day, hold it, and put the reply in', async () => {
  await over('Dana Whitfield 9:52 AM\nCould we do Thursday at 2 instead of Wednesday? 45 minutes should be plenty.', true, [['1300', '1400', 'Lunch with Ana'], ['1530', '1600', 'Supplier call']]);
  await expect(card().getByRole('status')).toContainText('You’re free at 2:00 PM');
  await expect(card()).toContainText('after Lunch with Ana');
  await expect(field()).toBeFocused();
  // All of it is in the window, which is cut to what is drawn.
  await expect(card().getByRole('button', { name: 'Hold it' })).toBeInViewport({ ratio: 1 });
  await shot('free-yes.png');
  // What is typed takes its place, and it is there again after.
  await field().fill('invoices');
  await expect(card()).toBeHidden();
  await field().fill('');
  await card().getByRole('button', { name: 'Hold it' }).click();
  await expect(card().getByRole('button', { name: 'Undo' })).toBeVisible();
  // It goes in the first of the calendars that can be written, which need not be the one read above.
  const all = () => fs.readdirSync(path.dirname(file()), { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.ics')).map((f) => fs.readFileSync(path.join(path.dirname(file()), f), 'utf8')).join('');
  const saved = all();
  expect(saved).toContain('SUMMARY:Time with Dana');
  expect(saved).toMatch(new RegExp(`DTEND[^:]*:${thursday}T144500`));
  await shot('free-held.png');
  await card().getByRole('button', { name: 'Undo' }).click();
  await expect.poll(all).not.toContain('Time with Dana');
  await card().getByRole('button', { name: /^Put in/ }).click();
  await expect.poll(() => shell().evaluate(() => (window as unknown as { __put?: string }).__put)).toBe('2:00 PM works for me.');
});

test('a time that is taken says what is on and offers the next; with no box in use the reply is copied', async () => {
  await over('Thursday at 2pm, or Thursday at 4pm?', false, [['1400', '1500', 'Design review']]);
  await shell().context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await expect(card().getByRole('status').first()).toContainText('Free at 3:00 PM instead');
  await expect(card()).toContainText('Design review is on at 2:00 PM');
  await shot('free-taken.png');
  // The ground under the chosen one slides inside its row, wherever the row stands.
  await shell().evaluate(() => { const w = window as unknown as { __off: number }; w.__off = -1; new MutationObserver((seen) => { for (const m of seen) for (const n of m.addedNodes) if (n instanceof HTMLElement && n.matches('.ui-choice-ground')) w.__off = Math.abs(n.getBoundingClientRect().top - n.parentElement!.querySelector('[role="radio"]')!.getBoundingClientRect().top); }).observe(document.body, { childList: true, subtree: true }); });
  await card().getByRole('radio', { name: /4:00 PM/ }).click();
  await expect.poll(() => shell().evaluate(() => (window as unknown as { __off: number }).__off)).toBe(0);
  await expect(card().getByRole('status').first()).toContainText('You’re free at 4:00 PM');
  await card().getByRole('button', { name: /^Copy/ }).click();
  await expect(card().getByText('Copied. Paste it where you answer.')).toBeVisible();
  expect(await shell().evaluate(() => navigator.clipboard.readText())).toMatch(/at 4:00 PM works for me\.$/);
  await shot('free-copied.png');
});

test('the time held opens in Calendar, in the main window', async () => {
  await over('Thursday at 2pm?', true, [['1000', '1100', 'Design review']]);
  await card().getByRole('button', { name: 'Hold it' }).click();
  await card().getByRole('button', { name: 'Show in Calendar' }).click();
  const chosen = await shell().evaluate(() => JSON.parse(sessionStorage.getItem('chosen')!) as unknown);
  // The shell hands it to the main window, which opens it.
  await shell().goto(LOCAL_URL);
  await expect(shell().getByRole('button', { name: 'Back to Desk' })).toBeVisible({ timeout: 15_000 });
  await shell().evaluate((chosen) => (window as unknown as { __mobiusEmit: (event: string, payload: unknown) => void }).__mobiusEmit('mobius:launch', chosen), chosen);
  await expect(shell().getByRole('dialog', { name: 'Event', exact: true })).toContainText('Meeting', { timeout: 15_000 });
  if (process.env.MOBIUS_SCREENS) await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'free-in-calendar.png') });
});

test('words that ask for no time show no card, and an empty calendar doesn’t say you are free', async () => {
  await over('The new menu boards came, they look great.', true, []);
  await expect(field()).toBeFocused();
  await expect(shell().getByRole('list', { name: 'Goes with your question' })).toContainText('menu boards');
  await expect(card()).toHaveCount(0);
  await mobius!.close();
  await over('Thursday at 2?', true, []);
  await expect(card().getByRole('status')).toContainText('Your calendar is empty');
});
