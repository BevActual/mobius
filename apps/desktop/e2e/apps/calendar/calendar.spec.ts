import { expect, test, type Locator } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { deskFrom, findBy, launch, openSettings, resizeWindow, runTool, startFixture, type Fixture, type Launched, removeTestData, goToSection } from '../../harness';
import { callsTool, says, startModel, type ModelFixture, type ModelReply } from '../../model-fixture';

let fixture: Fixture;
let model: ModelFixture | undefined;
let mobius: Launched | undefined;
let userData: string;
test.beforeEach(async () => {
  fixture = await startFixture();
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-calendar-'));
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
const page = (): Locator => shell().locator('.calendar-page');
/** The field at the foot, and what it understood, over it. */
const footField = () => shell().getByRole('textbox', { name: 'Add an event', exact: true });
const saidOver = () => shell().locator('.cal-foot-said');
/** What stands over the calendar: where to go, the view, and quick add when it is open. */
const tools = (): Locator => shell().getByRole('group', { name: 'Calendar view' });
const file = (name: string) => path.join(userData, 'workspace', 'calendar', `${name}.ics`);
const pad = (n: number) => String(n).padStart(2, '0');
const day = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const ics = (d: string) => d.replace(/-/g, '');
const today = () => day(new Date());
async function openApp(name: string): Promise<void> {
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill(name);
  await shell().keyboard.press('Enter');
}
/** The event sheet's shared day field: open its month, type the day and press Enter. */
async function pickDay(sheet: Locator, label: string, iso: string): Promise<void> {
  await sheet.getByRole('button', { name: label, exact: true }).click();
  const typed = shell().getByRole('textbox', { name: 'Type a date' });
  await typed.fill(iso);
  await typed.press('Enter');
  await expect(typed).toHaveCount(0);
}
/** The event sheet's shared pop-ups (Repeat, Calendar): open one and pick a choice by its words. */
/** An event opens to be read; Edit opens its fields. */
async function edit(): Promise<void> {
  await shell().getByRole('dialog', { name: 'Event', exact: true }).getByRole('button', { name: 'Edit', exact: true }).click();
}

async function choose(sheet: Locator, label: string, choice: string): Promise<void> {
  await sheet.getByRole('combobox', { name: label, exact: true }).click();
  await shell().getByRole('option', { name: choice, exact: true }).click();
}
/** A time as the app writes it, following the computer's clock: "13:00", or "1:00 PM" on the 12-hour clock. */
const at = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number) as [number, number];
  return `(?:0?${h}:${pad(m)}|${((h + 11) % 12) + 1}:${pad(m)}\\s?${h < 12 ? 'AM' : 'PM'})`;
};
/** An hour's height on the grid, which follows the density. */
const hourPx = async () => (await page().locator('.cal-grid').evaluate((g) => g.getBoundingClientRect().height)) / 24;
/** From one time to another, as an event's name says it. */
const span = (from: string, to: string) => `${at(from)}–${at(to)}`;

async function start(replies: ModelReply[] = []): Promise<void> {
  model = await startModel(replies);
  mobius = await launch(fixture.origin + '/', { userData, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
  await expect(shell().getByRole('textbox', { name: 'Message Mobius' })).toBeEnabled({ timeout: 15_000 });
  // A known size, so the toolbar has room for Calendar's controls beside Mobius whatever the runner's screen is.
  await resizeWindow(mobius.app, 1440, 900);
  await openCalendar();
}

/** Goes to Calendar, as a person does from anywhere: Ctrl+K and its name. */
async function openCalendar(): Promise<void> {
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Calendar');
  await shell().keyboard.press('Enter');
  await expect(page()).toBeVisible();
}

test('a calendar file from another app shows in the week, and events are added, changed and removed in it', async () => {
  fs.mkdirSync(path.dirname(file('Work')), { recursive: true });
  fs.writeFileSync(file('Work'), `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Other//EN\r\nBEGIN:VEVENT\r\nUID:standup\r\nDTSTART:${ics(today())}T090000\r\nDURATION:PT30M\r\nRRULE:FREQ=DAILY;COUNT=3\r\nSUMMARY:Standup\r\nBEGIN:VALARM\r\nTRIGGER:-PT5M\r\nEND:VALARM\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n`);
  await start();
  await tools().getByRole('radio', { name: 'Week' }).click();
  await expect(page().getByRole('button', { name: new RegExp(`^Standup, ${span('9:00', '9:30')}, Work`) }).first()).toBeVisible();
  await expect(shell().getByRole('region', { name: 'My calendars' }).getByText('Work')).toBeVisible();
  // The Mobius panel's Glance sums up the rest of today. What it leads with depends on the hour the test runs: once
  // the day's last event is over it says Next (Nothing else) instead of counting what is still to come.
  await expect(shell().getByRole('region', { name: 'Rest of today' }).locator('.glance-label').first()).toHaveText(/^(Still to come|Next)$/);

  // New event: the editor opens at the next hour today.
  // N, from the page (New event's + in the tool row opens the one-line entry instead).
  await shell().evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await shell().keyboard.press('n');
  const editor = shell().getByRole('dialog', { name: 'New event' });
  await editor.getByRole('textbox', { name: 'Title' }).fill('Water the plants');
  await editor.getByRole('switch', { name: 'All day' }).click();
  await expect(editor.getByRole('switch', { name: 'All day' })).toBeChecked();
  await pickDay(editor, 'Start day', today());
  await pickDay(editor, 'End day', today());
  await choose(editor, 'Calendar', 'Calendar');
  await editor.getByRole('button', { name: 'Add' }).click();
  await expect(editor).toHaveCount(0);
  const plants = page().getByRole('button', { name: /^Water the plants, All day/ });
  await expect(plants).toBeVisible();
  await expect.poll(() => fs.readFileSync(file('Calendar'), 'utf8')).toContain(`DTSTART;VALUE=DATE:${ics(today())}`);

  // Changing the title of a repeating event keeps its times, and what Mobius does not use stays in the file.
  await page().getByRole('button', { name: /^Standup/ }).first().click();
  await edit();
  const change = shell().getByRole('dialog', { name: 'Edit event' });
  await change.getByRole('textbox', { name: 'Title' }).fill('Team standup');
  // The popover has no Save: Enter keeps the change.
  await change.getByRole('textbox', { name: 'Title' }).press('Enter');
  // Which times it is for, as calendars ask: all of them.
  const which = shell().getByRole('dialog', { name: 'Change repeating event' });
  await expect(which.getByRole('radio', { name: 'This event' })).toBeChecked();
  await which.getByRole('radio', { name: 'All events' }).check();
  await which.getByRole('button', { name: 'Save' }).click();
  await expect(page().getByRole('button', { name: new RegExp(`^Team standup, ${span('9:00', '9:30')}`) }).first()).toBeVisible();
  const work = fs.readFileSync(file('Work'), 'utf8');
  expect(work).toContain('RRULE:FREQ=DAILY;COUNT=3');
  expect(work).toContain('TRIGGER:-PT5M');
  expect(work).toContain(`DTSTART:${ics(today())}T090000`);

  await plants.click();
  await shell().getByRole('dialog', { name: 'Event', exact: true }).getByRole('button', { name: 'Delete event' }).click();
  await expect(plants).toHaveCount(0);
  await expect.poll(() => fs.readFileSync(file('Calendar'), 'utf8')).not.toContain('Water the plants');

  // Pressing a calendar's row hides its events, and pressing it again shows them; the month shows them too.
  const workRow = shell().getByRole('region', { name: 'My calendars' }).getByRole('button', { name: 'Work', exact: true });
  await workRow.click();
  await expect(workRow).toHaveAttribute('aria-pressed', 'false');
  await expect(page().getByRole('button', { name: /^Team standup/ })).toHaveCount(0);
  await workRow.click();
  await expect(workRow).toHaveAttribute('aria-pressed', 'true');
  await tools().getByRole('radio', { name: 'Month' }).click();
  await expect(page().locator('.cal-month-cell[data-today]').getByRole('button', { name: /^Team standup/ })).toBeVisible();

  // Year view shows the twelve months; today says what it holds, and pressing it opens the day.
  await tools().getByRole('radio', { name: 'Year' }).click();
  await expect(page().locator('.cal-year').getByRole('listitem')).toHaveCount(12);
  const todayInYear = page().locator('.cal-year-day[data-today]');
  await expect(todayInYear).toHaveAttribute('aria-label', /\d+ events?/);
  await todayInYear.click();
  await expect(tools().getByRole('radio', { name: 'Day' })).toHaveAttribute('aria-checked', 'true');
  await expect(page().getByRole('button', { name: /^Team standup/ })).toBeVisible();
});

test('a task due at a time sits at its hour in Day view, and a task due only on the day waits in the all-day row', async () => {
  const tasks = path.join(userData, 'workspace', 'tasks');
  fs.mkdirSync(tasks, { recursive: true });
  fs.writeFileSync(path.join(tasks, 'Work.md'), `# Work\n\n- [ ] Call the yard (due ${today()} 15:30) (every weekday)\n- [ ] Order the straps (due ${today()})\n`);
  await start();
  await tools().getByRole('radio', { name: 'Day' }).click();
  const timed = page().locator('.cal-grid').getByRole('checkbox', { name: new RegExp(`^Call the yard, ${at('15:30')}, task in Work, repeats$`) });
  await expect(timed).toBeVisible();
  // Placed by the hour's own height, which the column carries (the grid's box also holds its border).
  const [top, hour] = await timed.evaluate((box) => {
    const chip = box.closest('.cal-task') as HTMLElement;
    return [chip.offsetTop, parseFloat(getComputedStyle(chip.closest('.cal-column')!).getPropertyValue('--hour'))];
  });
  expect(Math.abs(top - 15.5 * hour)).toBeLessThan(3);
  await expect(page().locator('.cal-all-day').getByRole('checkbox', { name: 'Order the straps, task in Work' })).toBeVisible();
  // Ticking it at its hour ticks it in Tasks: a repeating task moves on to its next day. A click, not check(): the
  // box leaves the day as the task moves on, so it is never seen ticked; the file says what happened.
  await timed.click();
  await expect.poll(() => fs.readFileSync(path.join(tasks, 'Work.md'), 'utf8')).not.toContain(`Call the yard (due ${today()} 15:30)`);
});

test('an event is said in the field at the foot, and Details… carries what was said into the whole form', async () => {
  await start();
  const quick = footField();
  await quick.click();
  await quick.fill('Site walk tomorrow 10am for 30m');
  await saidOver().getByRole('button', { name: 'Details…' }).click();
  await expect(quick).toHaveValue('');
  const editor = shell().getByRole('dialog', { name: 'New event' });
  await expect(editor.getByRole('textbox', { name: 'Title' })).toHaveValue('Site walk tomorrow 10am for 30m');
  await editor.getByRole('textbox', { name: 'Title' }).press('Enter');
  const tomorrow = day(new Date(Date.now() + 86_400_000));
  await expect.poll(() => { try { return fs.readFileSync(file('Calendar'), 'utf8'); } catch { return ''; } }).toContain(`DTSTART:${ics(tomorrow)}T100000`);
  expect(fs.readFileSync(file('Calendar'), 'utf8')).toContain('SUMMARY:Site walk\r\n');
});

test('an event typed in words is set to repeat, then dragged an hour later, and every time it happens moves', async () => {
  await start();
  await tools().getByRole('radio', { name: 'Day' }).click();
  const tomorrow = day(new Date(Date.now() + 86_400_000));
  // Q goes to the field at the foot, to say the event in words (from the page, not from inside the view switch).
  await shell().evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await shell().keyboard.press('q');
  const quick = footField();
  await quick.fill('Site walk tomorrow 10am for 30m');
  await expect(saidOver().getByRole('status').filter({ hasText: 'Site walk' })).toContainText(new RegExp(span('10:00', '10:30')));
  await quick.press('Enter');
  // The day it is on opens.
  const walk = (time: string) => page().getByRole('button', { name: new RegExp(`^Site walk, ${time}`) });
  await expect(walk(span('10:00', '10:30'))).toBeVisible();
  await expect.poll(() => fs.readFileSync(file('Calendar'), 'utf8')).toContain(`DTSTART:${ics(tomorrow)}T100000`);

  await walk(span('10:00', '10:30')).click();
  await edit();
  const editor = shell().getByRole('dialog', { name: 'Edit event' });
  await choose(editor, 'Repeat', 'Every day');
  await editor.getByRole('textbox', { name: 'Title' }).press('Enter');
  await expect(editor).toHaveCount(0);
  await expect.poll(() => fs.readFileSync(file('Calendar'), 'utf8')).toContain('RRULE:FREQ=DAILY');

  // Dragged down an hour, the whole series moves, and Undo is offered.
  const hour = await hourPx();
  const box = (await walk(span('10:00', '10:30')).boundingBox())!;
  await shell().mouse.move(box.x + box.width / 2, box.y + 8);
  await shell().mouse.down();
  await shell().mouse.move(box.x + box.width / 2, box.y + 8 + hour / 2, { steps: 4 });
  await shell().mouse.move(box.x + box.width / 2, box.y + 8 + hour, { steps: 4 });
  await shell().mouse.up();
  const which = shell().getByRole('dialog', { name: 'Change repeating event' });
  await which.getByRole('radio', { name: 'All events' }).check();
  await which.getByRole('button', { name: 'Save' }).click();
  await expect(walk(span('11:00', '11:30'))).toBeVisible();
  await expect(page().getByRole('status').filter({ hasText: 'Moved “Site walk”' })).toBeVisible();
  await expect.poll(() => fs.readFileSync(file('Calendar'), 'utf8')).toContain(`DTSTART:${ics(tomorrow)}T110000`);
  expect(fs.readFileSync(file('Calendar'), 'utf8')).toContain('RRULE:FREQ=DAILY');

  // The next day has it at the new time too; the arrow key goes there.
  await shell().locator('body').press('ArrowRight');
  await expect(walk(span('11:00', '11:30'))).toBeVisible();

  // That day's one deleted on its own (This event, the first answer): the series skips it and goes on the day after.
  await walk(span('11:00', '11:30')).click();
  await shell().getByRole('dialog', { name: 'Event', exact: true }).getByRole('button', { name: 'Delete event' }).click();
  const gone = shell().getByRole('dialog', { name: 'Delete repeating event' });
  await gone.getByRole('button', { name: 'Delete' }).click();
  await expect(walk(span('11:00', '11:30'))).toHaveCount(0);
  await expect.poll(() => fs.readFileSync(file('Calendar'), 'utf8')).toContain('EXDATE:');
  const kept = fs.readFileSync(file('Calendar'), 'utf8');
  expect(kept).toContain('RRULE:FREQ=DAILY');
  expect(kept).not.toMatch(/UNTIL=|COUNT=/);
  // The day after (the toolbar's Next, so where the keyboard's focus was left does not matter here).
  await tools().getByRole('button', { name: 'Next day' }).click();
  await expect(walk(span('11:00', '11:30'))).toBeVisible();
  await shell().locator('body').press('m');
  await expect(tools().getByRole('radio', { name: 'Month' })).toHaveAttribute('aria-checked', 'true');
});

test('the agent adds an event from the panel beside the calendar, after asking, and it shows at once', async () => {
  await start([callsTool('calendar-add', { calendar: 'Calendar', title: 'Dentist', start: `${today()}T15:00`, location: 'Main St' }), says(['It is in your calendar.'])]);
  await tools().getByRole('radio', { name: 'Day' }).click();
  const composer = shell().getByRole('textbox', { name: 'Message Mobius' });
  await composer.fill('Put the dentist in for 3pm today');
  await composer.press('Enter');
  const card = shell().getByRole('log', { name: 'Conversation' }).getByRole('group', { name: 'Approval needed: calendar.add' });
  await expect(card).toContainText('add “Dentist” to your calendar');
  await card.getByRole('button', { name: 'Allow once' }).click();
  await expect(shell().getByRole('log', { name: 'Conversation' }).locator('.msg.assistant')).toHaveText('It is in your calendar.');
  await expect(page().getByRole('button', { name: new RegExp(`^Dentist, ${span('15:00', '16:00')}, Main St, Calendar`) })).toBeVisible();
  const written = fs.readFileSync(file('Calendar'), 'utf8');
  expect(written).toContain(`DTSTART:${ics(today())}T150000`);
  expect(written).toContain('LOCATION:Main St');
});

test('the sidebar search finds an event weeks away, and picking it goes to its day', async () => {
  const later = new Date();
  later.setDate(later.getDate() + 20);
  fs.mkdirSync(path.dirname(file('Work')), { recursive: true });
  fs.writeFileSync(file('Work'), `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Other//EN\r\nBEGIN:VEVENT\r\nUID:audit\r\nDTSTART:${ics(day(later))}T140000\r\nDURATION:PT1H\r\nSUMMARY:Supplier audit\r\nLOCATION:Veltro plant\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n`);
  await start();
  await tools().getByRole('radio', { name: 'Week' }).click();
  await expect(page().getByRole('button', { name: /^Supplier audit/ })).toHaveCount(0);
  await shell().getByRole('searchbox', { name: 'Search events' }).fill('veltro');
  const hits = shell().getByRole('region', { name: 'Events' });
  await hits.getByRole('button', { name: /Supplier audit/ }).click();
  await expect(page().getByRole('button', { name: new RegExp(`^Supplier audit, ${span('14:00', '15:00')}, Veltro plant, Work`) })).toBeVisible();
  await shell().getByRole('searchbox', { name: 'Search events' }).fill('nothing like this');
  await expect(shell().getByText('No events match “nothing like this”.')).toBeVisible();
});

test('an event the agent adds next week opens Calendar on that week, dashed, with Keep and Discard', async () => {
  const ahead = new Date();
  ahead.setDate(ahead.getDate() + 8);
  await start([callsTool('calendar-add', { calendar: 'Calendar', title: 'Kickoff', start: `${day(ahead)}T10:00` }), says(['Kickoff is in for next week.'])]);
  await tools().getByRole('radio', { name: 'Week' }).click();
  const composer = shell().getByRole('textbox', { name: 'Message Mobius' });
  await composer.fill('Put the kickoff in for next week');
  await composer.press('Enter');
  const card = shell().getByRole('log', { name: 'Conversation' }).getByRole('group', { name: 'Approval needed: calendar.add' });
  await card.getByRole('button', { name: 'Allow once' }).click();
  await expect(shell().getByRole('log', { name: 'Conversation' }).locator('.msg.assistant')).toHaveText('Kickoff is in for next week.');

  // The week moves to the new event, drawn dashed, and a bar floating under it says what changed.
  const kickoff = page().getByRole('button', { name: /^Added by Mobius: Kickoff/ });
  await expect(kickoff).toBeVisible();
  await expect(kickoff).toHaveAttribute('data-proposed', 'true');
  const bar = page().locator('.cal-change-float');
  await expect(page().locator('.cal-review')).toHaveCount(0);
  await expect(bar).toContainText('“Kickoff”');
  await bar.getByRole('button', { name: 'Keep' }).click();
  await expect(bar).toHaveCount(0);
  await expect(page().getByRole('button', { name: /^Kickoff/ })).toBeVisible();
  expect(fs.readFileSync(file('Calendar'), 'utf8')).toContain('SUMMARY:Kickoff');
});

test('a subscribed calendar link shows beside the person\'s own, and its events can be read but not changed', async () => {
  await start();
  await tools().getByRole('radio', { name: 'Week' }).click();
  // Accounts are added on Calendar's own page in Settings (Apps › Calendar), so the sidebar holds only calendars.
  await openSettings(shell());
  await goToSection(shell(), 'Apps');
  await shell().getByRole('list', { name: 'Apps' }).getByRole('button', { name: /^Calendar/ }).click();
  await shell().getByRole('button', { name: 'Add a calendar account…' }).click();
  const dialog = shell().getByRole('dialog', { name: 'Add a calendar account' });
  await dialog.getByRole('textbox', { name: 'Calendar link' }).fill(`${fixture.origin}/page-that-is-not-a-calendar`);
  await dialog.getByRole('textbox', { name: 'Name' }).fill('Holidays');
  await dialog.getByRole('button', { name: 'Subscribe' }).click();
  await expect(dialog.getByRole('alert')).toBeVisible();
  await dialog.getByRole('textbox', { name: 'Calendar link' }).fill(`${fixture.origin}/holidays.ics`);
  await dialog.getByRole('button', { name: 'Subscribe' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(shell().getByRole('list', { name: 'Calendar accounts' })).toContainText('Holidays');
  await openCalendar();

  const group = shell().getByRole('region', { name: 'Holidays' });
  // The row's name includes its lock ("Holidays Read only"), so match from the start.
  await expect(group.getByRole('button', { name: /^Holidays/ })).toHaveAttribute('aria-pressed', 'true');
  await expect(group.getByRole('img', { name: 'Read only' })).toBeVisible();
  const event = page().getByRole('button', { name: /^Founders Day, All day, Holidays/ });
  await expect(event).toBeVisible();
  await event.click();
  const view = shell().getByRole('dialog', { name: 'Event' });
  await expect(view.getByText('a subscribed calendar')).toBeVisible();
  await expect(view.getByRole('button', { name: 'Delete' })).toHaveCount(0);
  await expect(view.getByRole('button', { name: 'Edit' })).toHaveCount(0);
  await shell().keyboard.press('Escape');
  await expect(view).toHaveCount(0);

  // New events go only to calendars that can take them.
  // N, from the page (New event's + in the tool row opens the one-line entry instead).
  await shell().evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await shell().keyboard.press('n');
  await expect(shell().getByRole('dialog', { name: 'New event' }).getByRole('combobox', { name: 'Calendar' })).toHaveCount(0);
  await shell().getByRole('dialog', { name: 'New event' }).getByRole('button', { name: 'Cancel' }).click();

  // Removed in Settings, after asking once more.
  await openSettings(shell());
  await goToSection(shell(), 'Apps');
  await shell().getByRole('list', { name: 'Apps' }).getByRole('button', { name: /^Calendar/ }).click();
  await shell().getByRole('button', { name: 'Remove Holidays' }).click();
  await shell().getByRole('list', { name: 'Calendar accounts' }).getByRole('button', { name: 'Remove', exact: true }).click();
  await expect(shell().getByRole('list', { name: 'Calendar accounts' })).toHaveCount(0);
  await openCalendar();
  await expect(event).toHaveCount(0);
});

test('the agent suggests an event without asking, and it is added only when the person chooses Add', async () => {
  await start([
    callsTool('calendar-suggest', { title: 'Prep slides', start: `${today()}T10:00`, why: 'Your first free hour before the kickoff.' }),
    callsTool('calendar-suggest', { title: 'Gym', start: `${today()}T18:00`, why: 'You said twice a week.' }),
    says(['I suggested two things.']),
  ]);
  await tools().getByRole('radio', { name: 'Day' }).click();
  const composer = shell().getByRole('textbox', { name: 'Message Mobius' });
  await composer.fill('Find me time to prep the slides');
  await composer.press('Enter');
  await expect(shell().getByRole('log', { name: 'Conversation' }).locator('.msg.assistant')).toHaveText('I suggested two things.');
  await expect(shell().getByRole('log', { name: 'Conversation' }).getByRole('group', { name: /Approval needed/ })).toHaveCount(0);

  // Each suggestion is a dashed event; it opens beside itself with why, and Keep, Try another and Discard.
  const ghost = page().getByRole('button', { name: new RegExp(`^Suggested: Prep slides, ${span('10:00', '11:00')}`) });
  await expect(ghost).toBeVisible();
  expect(fs.existsSync(file('Calendar')) ? fs.readFileSync(file('Calendar'), 'utf8') : '').not.toContain('Prep slides');
  await ghost.click();
  const prep = shell().getByRole('dialog', { name: 'Suggested: Prep slides' });
  await expect(prep).toContainText('Your first free hour before the kickoff.');
  await shell().keyboard.press('Escape');
  await expect(prep).toHaveCount(0);

  // Like every proposal: Discard declines it, Keep adds it.
  await page().getByRole('button', { name: /^Suggested: Gym/ }).click();
  await shell().getByRole('dialog', { name: 'Suggested: Gym' }).getByRole('button', { name: 'Discard' }).click();
  // Edit opens its fields where it is shown; closing it loses nothing, and Keep adds your version.
  await ghost.click();
  await prep.getByRole('button', { name: 'Edit' }).click();
  await expect(prep.getByRole('textbox', { name: 'Title' })).toBeFocused();
  await prep.getByRole('textbox', { name: 'Title' }).fill('Prep the slides');
  await prep.getByRole('textbox', { name: 'Place' }).fill('Room 2');
  await shell().keyboard.press('Escape');
  await expect(prep).toHaveCount(0);
  await ghost.click();
  await expect(prep.getByRole('textbox', { name: 'Title' })).toHaveValue('Prep the slides');
  await prep.getByRole('button', { name: 'Keep' }).click();
  await expect(page().getByRole('button', { name: /^Suggested:/ })).toHaveCount(0);
  await expect(page().getByRole('button', { name: new RegExp(`^Prep the slides, ${span('10:00', '11:00')}`) })).toBeVisible();
  await expect(page().getByRole('button', { name: /Gym/ })).toHaveCount(0);
  expect(fs.readFileSync(file('Calendar'), 'utf8')).toMatch(/SUMMARY:Prep the slides[\s\S]*LOCATION:Room 2|LOCATION:Room 2[\s\S]*SUMMARY:Prep the slides/);
});

test('an event opens in a popover beside it, and the event picked out is duplicated, deleted and moved from the keys and its menu', async () => {
  fs.mkdirSync(path.dirname(file('Work')), { recursive: true });
  fs.writeFileSync(file('Work'), `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Other//EN\r\nBEGIN:VEVENT\r\nUID:budget\r\nDTSTART:${ics(today())}T110000\r\nDTEND:${ics(today())}T120000\r\nSUMMARY:Budget review\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n`);
  fs.writeFileSync(file('Home'), 'BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Other//EN\r\nEND:VCALENDAR\r\n');
  await start();
  await tools().getByRole('radio', { name: 'Week' }).click();
  const review = (title = 'Budget review') => page().getByRole('button', { name: new RegExp(`^${title}, ${span('11:00', '12:00')}`) });
  // In a week beside the Mobius panel, an hour-long block still says when it starts.
  await expect(review().locator('.cal-event-when')).toBeVisible();

  // A popover, not a sheet over a dimmed window; a press elsewhere keeps what was typed.
  await review().click();
  await edit();
  const pop = shell().getByRole('dialog', { name: 'Edit event' });
  await expect(pop).toHaveAttribute('data-pop', 'true');
  await expect(shell().locator('.cal-editor-backdrop')).toHaveCount(0);
  await expect(pop.getByRole('textbox', { name: 'Title' })).toBeFocused();
  await pop.getByRole('textbox', { name: 'Title' }).fill('Budget review Q4');
  await page().locator('.cal-hours').click({ position: { x: 10, y: 10 } });
  await expect(pop).toHaveCount(0);
  await expect(review('Budget review Q4')).toBeVisible();
  await expect.poll(() => fs.readFileSync(file('Work'), 'utf8')).toContain('SUMMARY:Budget review Q4');

  // More options moves the edit to the Event panel on the right, keeping what was typed. There it keeps each change as
  // it is made, with no Save: it says Saved, and Done closes it.
  await review('Budget review Q4').click();
  // It opens to be read, its parts pressed to change them.
  await expect(shell().getByRole('dialog', { name: 'Event', exact: true }).getByRole('heading', { name: 'Budget review Q4' })).toBeVisible();
  await edit();
  await shell().getByRole('dialog', { name: 'Edit event' }).getByRole('textbox', { name: 'Notes' }).fill('Bring last year’s numbers.');
  await shell().getByRole('dialog', { name: 'Edit event' }).getByRole('button', { name: 'More options' }).click();
  const docked = shell().getByRole('complementary', { name: 'Inspector' }).getByRole('form', { name: 'Edit event' });
  await expect(docked.getByRole('textbox', { name: 'Notes' })).toHaveValue('Bring last year’s numbers.');
  await expect(docked.getByRole('button', { name: 'Save' })).toHaveCount(0);
  await expect.poll(() => fs.readFileSync(file('Work'), 'utf8')).toContain('Bring last year');
  await expect(docked.getByRole('status')).toHaveText('Saved');
  await docked.getByRole('textbox', { name: 'Place' }).fill('Room 4');
  await expect.poll(() => fs.readFileSync(file('Work'), 'utf8')).toContain('LOCATION:Room 4');
  // A change typed just before Done is kept too.
  await docked.getByRole('textbox', { name: 'Place' }).fill('Room 5');
  await docked.getByRole('button', { name: 'Done' }).click();
  await expect(docked).toHaveCount(0);
  await expect.poll(() => fs.readFileSync(file('Work'), 'utf8')).toContain('LOCATION:Room 5');

  // Opened, it stays picked out once closed: Ctrl+D copies it and Delete takes the copy away again, each with Undo.
  await review('Budget review Q4').click();
  await shell().keyboard.press('Escape');
  await expect(pop).toHaveCount(0);
  await expect(review('Budget review Q4')).toHaveAttribute('data-selected', 'true');
  await shell().keyboard.press('Control+d');
  await expect(review('Budget review Q4')).toHaveCount(2);
  await expect(page().getByRole('status').filter({ hasText: 'Duplicated “Budget review Q4”' })).toBeVisible();
  await shell().keyboard.press('Delete');
  await expect(review('Budget review Q4')).toHaveCount(1);
  await expect(page().getByRole('status').filter({ hasText: 'Deleted “Budget review Q4”' })).toBeVisible();
  await expect.poll(() => fs.readFileSync(file('Work'), 'utf8').match(/SUMMARY:Budget review Q4/g)?.length).toBe(1);

  // Its menu moves it to another calendar.
  await review('Budget review Q4').click({ button: 'right' });
  await shell().getByRole('menu', { name: 'Budget review Q4' }).getByRole('menuitem', { name: 'Move to Home' }).click();
  await expect(page().getByRole('button', { name: new RegExp(`^Budget review Q4, ${span('11:00', '12:00')}, Room 5, Home`) })).toBeVisible();
  await expect.poll(() => fs.readFileSync(file('Home'), 'utf8')).toContain('SUMMARY:Budget review Q4');
  expect(fs.readFileSync(file('Work'), 'utf8')).not.toContain('Budget review Q4');

  // Empty time has a menu too: a new event there, edited beside it.
  await page().locator('.cal-column').first().click({ button: 'right', position: { x: 20, y: 14 * (await hourPx()) + 10 } });
  await shell().getByRole('menu').getByRole('menuitem', { name: new RegExp(`^New event at ${at('14:00')}$`) }).click();
  const made = shell().getByRole('dialog', { name: 'New event' });
  await expect(made).toHaveAttribute('data-pop', 'true');
  await expect(made.getByRole('combobox', { name: 'Start time' })).toHaveValue(/2(:00)?\s?PM|14:00/);
  await expect(made.getByRole('button', { name: /Cancel|Save|Add/ })).toHaveCount(0);
  await shell().keyboard.press('Escape');
  await expect(made).toHaveCount(0);
});

test('an event says who is invited and how they answered, and Invite adds someone, keeping the answers already in', async () => {
  fs.mkdirSync(path.dirname(file('Work')), { recursive: true });
  fs.writeFileSync(file('Work'), `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Other//EN\r\nBEGIN:VEVENT\r\nUID:budget\r\nDTSTART:${ics(today())}T110000\r\nDTEND:${ics(today())}T120000\r\nSUMMARY:Budget review\r\nORGANIZER;CN=Mia Ko:mailto:mia@example.com\r\nATTENDEE;CN=Ana Silva;PARTSTAT=ACCEPTED:mailto:ana@example.com\r\nATTENDEE;PARTSTAT=DECLINED:mailto:rui@example.com\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n`);
  await start();
  await tools().getByRole('radio', { name: 'Week' }).click();
  await page().getByRole('button', { name: /^Budget review/ }).first().click();
  await edit();
  const change = shell().getByRole('dialog', { name: 'Edit event' });
  await expect(change.getByRole('list', { name: 'Answers' })).toHaveText(/Ana Silva · going.*rui@example\.com · not going/);
  const invite = change.getByRole('combobox', { name: 'Invite' });
  await expect(invite).toHaveValue('Ana Silva <ana@example.com>, rui@example.com');
  await invite.fill('Ana Silva <ana@example.com>, rui@example.com, Lee Park <lee@example.com>');
  await invite.press('Enter');
  await expect(change).toHaveCount(0);
  await expect.poll(() => fs.readFileSync(file('Work'), 'utf8')).toContain('lee@example.com');
  const kept = fs.readFileSync(file('Work'), 'utf8').replace(/\r\n /g, '');
  expect(kept).toMatch(/ATTENDEE[^\r\n]*PARTSTAT=ACCEPTED[^\r\n]*ana@example\.com/);
  expect(kept).toMatch(/ATTENDEE[^\r\n]*PARTSTAT=DECLINED[^\r\n]*rui@example\.com/);
  expect(kept).toMatch(/ATTENDEE[^\r\n]*CN=Lee Park[^\r\n]*lee@example\.com/);
});

test('someone invited opens in the Person panel, with their coming meetings', async () => {
  fs.mkdirSync(path.dirname(file('Work')), { recursive: true });
  // A meeting still to come at any time of day the test runs: it lasts all of today, to midnight. It used to end at 23:30
  // and then 23:59, after which the card rightly showed no coming meetings and the test failed late in the day (UTC on CI).
  fs.writeFileSync(file('Work'), `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Other//EN\r\nBEGIN:VEVENT\r\nUID:budget\r\nDTSTART:${ics(today())}T000000\r\nDTEND:${ics(day(new Date(Date.now() + 86_400_000)))}T000000\r\nSUMMARY:Budget review\r\nATTENDEE;CN=Ana Silva;PARTSTAT=ACCEPTED:mailto:ana@example.com\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n`);
  await start();
  await tools().getByRole('radio', { name: 'Week' }).click();
  await page().getByRole('button', { name: /^Budget review/ }).first().click();
  await shell().getByRole('dialog', { name: 'Event', exact: true }).getByRole('list', { name: 'Answers' }).getByRole('button', { name: 'Ana Silva' }).click();
  const card = shell().getByLabel('Contact', { exact: true });
  await expect(card).toContainText('Ana Silva');
  await expect(card.getByRole('region', { name: 'Meetings with Ana Silva' })).toContainText('Budget review');
});

test('the launcher finds an event weeks away by where it is, and opens Calendar at its day', async () => {
  const later = new Date();
  later.setDate(later.getDate() + 20);
  fs.mkdirSync(path.dirname(file('Work')), { recursive: true });
  fs.writeFileSync(file('Work'), `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Other//EN\r\nBEGIN:VEVENT\r\nUID:audit\r\nDTSTART:${ics(day(later))}T140000\r\nDURATION:PT1H\r\nSUMMARY:Supplier audit\r\nLOCATION:Veltro plant\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n`);
  await start();
  await tools().getByRole('radio', { name: 'Week' }).click();
  await expect(page().getByRole('button', { name: /^Supplier audit/ })).toHaveCount(0);
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('veltro');
  await shell().getByRole('option', { name: /Supplier audit/ }).click();
  await expect(page().getByRole('button', { name: new RegExp(`^Supplier audit, ${span('14:00', '15:00')}, Veltro plant, Work`) })).toBeVisible();
});

test('the small month in the Calendars panel goes to the day picked, and marks the week on screen', async () => {
  await start();
  await tools().getByRole('radio', { name: 'Week' }).click();
  const month = shell().getByRole('group', { name: 'Month' });
  await month.getByRole('button', { name: 'Next month' }).click();
  const day = month.locator('.cal-mini-day:not([data-other])', { hasText: /^15$/ });
  await day.click();
  await expect(day).toHaveAttribute('aria-pressed', 'true');
  await expect(day).toHaveAttribute('data-shown', 'true');
});

test('an event’s alert is kept as a VALARM, changed in its details, and when it comes the pill says so with Open', async () => {
  // A review ten minutes from now, with a ten-minute alert written by another app: it comes as Mobius opens.
  const soon = new Date(Date.now() + 10 * 60_000 - 20_000);
  const end = new Date(soon.getTime() + 3600_000);
  const stamp = (d: Date) => `${ics(day(d))}T${pad(d.getHours())}${pad(d.getMinutes())}00`;
  fs.mkdirSync(path.dirname(file('Work')), { recursive: true });
  fs.writeFileSync(file('Work'), `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Other//EN\r\nBEGIN:VEVENT\r\nUID:alert\r\nDTSTART:${stamp(soon)}\r\nDTEND:${stamp(end)}\r\nSUMMARY:Budget review\r\nBEGIN:VALARM\r\nACTION:DISPLAY\r\nTRIGGER:-PT10M\r\nEND:VALARM\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n`);
  await start();
  const pill = shell().getByRole('status').filter({ hasText: /^Budget review in (9|10) minutes/ });
  await expect(pill).toBeVisible();
  await pill.getByRole('button', { name: 'Open' }).click();
  await expect(pill).toHaveCount(0);
  // Its details show the alert, and a new one is kept in the file in its place.
  await tools().getByRole('radio', { name: 'Day' }).click();
  await page().getByRole('button', { name: /^Budget review/ }).click();
  await edit();
  const pop = shell().getByRole('dialog', { name: 'Edit event' });
  await expect(pop.getByRole('combobox', { name: 'Alert', exact: true })).toHaveText(/10 minutes before/);
  await choose(pop, 'Alert', '1 hour before');
  await pop.getByRole('textbox', { name: 'Title' }).press('Enter');
  await expect(pop).toHaveCount(0);
  await expect.poll(() => fs.readFileSync(file('Work'), 'utf8')).toContain('TRIGGER:-PT60M');
  expect(fs.readFileSync(file('Work'), 'utf8')).not.toContain('TRIGGER:-PT10M');
  // None takes it off.
  await page().getByRole('button', { name: /^Budget review/ }).click();
  await edit();
  await choose(pop, 'Alert', 'None');
  await pop.getByRole('textbox', { name: 'Title' }).press('Enter');
  await expect.poll(() => fs.readFileSync(file('Work'), 'utf8')).not.toContain('VALARM');
});

test('a calendar of one’s own is renamed in place from its menu, and deleted with Undo; the default one only has colors', async () => {
  fs.mkdirSync(path.dirname(file('Work')), { recursive: true });
  fs.writeFileSync(file('Work'), `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Other//EN\r\nX-WR-CALNAME:Work\r\nBEGIN:VEVENT\r\nUID:budget\r\nDTSTART:${ics(today())}T110000\r\nDTEND:${ics(today())}T120000\r\nSUMMARY:Budget review\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n`);
  await start();
  const side = () => shell().getByRole('complementary', { name: 'Calendars' });
  // The default calendar's menu has its colour, and no Rename or Delete.
  await side().getByRole('button', { name: 'Calendar options for Calendar' }).click();
  await expect(shell().getByRole('menu', { name: 'Calendar' }).getByRole('menuitemcheckbox', { name: 'Blue' })).toHaveAttribute('aria-checked', 'true');
  await expect(shell().getByRole('menu', { name: 'Calendar' }).getByRole('menuitem', { name: 'Rename' })).toHaveCount(0);
  await shell().keyboard.press('Escape');
  await expect(shell().getByRole('menu', { name: 'Calendar' })).toHaveCount(0);
  // Rename, from the row's right-click menu: typed in place; the file and the name inside it follow.
  await side().getByRole('button', { name: 'Work', exact: true }).click({ button: 'right' });
  await shell().getByRole('menu', { name: 'Work' }).getByRole('menuitem', { name: 'Rename' }).click();
  await side().getByRole('textbox', { name: 'New name for Work' }).fill('Office');
  await side().getByRole('textbox', { name: 'New name for Work' }).press('Enter');
  await expect(side().getByRole('button', { name: 'Office', exact: true })).toBeVisible();
  await expect.poll(() => fs.existsSync(file('Office'))).toBe(true);
  expect(fs.existsSync(file('Work'))).toBe(false);
  expect(fs.readFileSync(file('Office'), 'utf8')).toContain('X-WR-CALNAME:Office');
  await expect(page().getByRole('button', { name: /^Budget review/ }).first()).toBeAttached();
  // Delete, from its ⋯: no question, and Undo puts it back with its events.
  await side().getByRole('button', { name: 'Calendar options for Office' }).click();
  await shell().getByRole('menu', { name: 'Office' }).getByRole('menuitem', { name: 'Delete calendar' }).click();
  await expect(side().getByRole('button', { name: 'Office', exact: true })).toHaveCount(0);
  expect(fs.existsSync(file('Office'))).toBe(false);
  await shell().getByRole('status').filter({ hasText: 'Deleted “Office” and 1 event' }).getByRole('button', { name: 'Undo' }).click();
  await expect(side().getByRole('button', { name: 'Office', exact: true })).toBeVisible();
  await expect.poll(() => fs.existsSync(file('Office')) && fs.readFileSync(file('Office'), 'utf8').includes('SUMMARY:Budget review')).toBe(true);
});

test('today beside the work is a piece in other apps: its events, the next day, and an event opened in Calendar', async () => {
  fs.mkdirSync(path.dirname(file('Work')), { recursive: true });
  fs.writeFileSync(file('Work'), `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Other//EN\r\nBEGIN:VEVENT\r\nUID:budget\r\nDTSTART:${ics(today())}T110000\r\nDTEND:${ics(today())}T120000\r\nSUMMARY:Budget review\r\nLOCATION:Room 4\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n`);
  await start();
  // More › Today beside the work; then another app.
  await runTool(shell(), 'Today beside the work');
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Notes');
  await shell().keyboard.press('Enter');
  // One day piece, whatever day it shows; its header names the day.
  const piece = shell().locator('section[data-panel="piece:calendar.day"]');
  await expect(piece).toHaveAttribute('aria-label', 'Today, from Calendar');
  const budget = piece.getByRole('button', { name: /^Budget review/ });
  await expect(budget).toContainText('Room 4');
  await expect(budget).toContainText(new RegExp(at('11:00')));
  // The next day has nothing; Today comes back to it.
  await piece.getByRole('button', { name: 'Day after' }).click();
  await expect(piece.getByText('Nothing planned.')).toBeVisible();
  await expect(piece).not.toHaveAttribute('aria-label', 'Today, from Calendar');
  await piece.getByRole('button', { name: 'Today', exact: true }).click();
  await expect(budget).toBeVisible();
  // A row opens the event in Calendar.
  await budget.click();
  await expect(page()).toBeVisible();
  await expect(shell().getByRole('dialog', { name: 'Event', exact: true }).getByRole('heading', { name: 'Budget review' })).toBeVisible();
  await shell().keyboard.press('Escape');
  // The menu item puts it away again.
  await runTool(shell(), 'Today beside the work');
  await expect(piece).toHaveCount(0);
});

test('an event\'s menu shows its day beside the work', async () => {
  fs.mkdirSync(path.dirname(file('Work')), { recursive: true });
  fs.writeFileSync(file('Work'), `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Other//EN\r\nBEGIN:VEVENT\r\nUID:budget\r\nDTSTART:${ics(today())}T110000\r\nDTEND:${ics(today())}T120000\r\nSUMMARY:Budget review\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n`);
  await start();
  await page().getByRole('button', { name: /^Budget review/ }).first().click({ button: 'right' });
  await shell().getByRole('menu', { name: 'Budget review' }).getByRole('menuitem', { name: 'Show day beside' }).click();
  const piece = shell().locator('section[data-panel="piece:calendar.day"]');
  await expect(piece).toHaveAttribute('aria-label', 'Today, from Calendar');
  await expect(piece.getByRole('button', { name: /^Budget review/ })).toBeVisible();
});

test('an event\'s menu emails its guests and makes a task to prepare, which can be taken back', async () => {
  const tomorrow = day(new Date(Date.now() + 86_400_000));
  await start();
  await shell().evaluate((d) => window.mobius.calendar!.add('Calendar', { title: 'Site visit', start: `${d}T11:00`, end: `${d}T12:00`, attendees: [{ name: 'Jonas Weber', email: 'jonas@example.com' }, { name: 'Mia Hart', email: 'mia@example.com' }] }), tomorrow);
  await tools().getByRole('radio', { name: 'Month' }).click();
  const event = page().getByRole('button', { name: /^Site visit/ }).first();
  const menu = shell().getByRole('menu', { name: 'Site visit' });
  const tasks = () => shell().evaluate(async () => { const got = await window.mobius.tasks!.read('Inbox'); return 'tasks' in got ? got.tasks.map((t) => [t.text, t.due]) : []; });
  await event.click({ button: 'right' });
  await menu.getByRole('menuitem', { name: 'Make a task to prepare' }).click();
  await expect.poll(tasks).toContainEqual(['Prepare for Site visit', tomorrow]);
  await event.click({ button: 'right' });
  await expect(menu.getByRole('menuitem', { name: 'Make a task to prepare' })).toHaveCount(0);
  await shell().keyboard.press('Escape');
  await shell().getByRole('button', { name: 'Undo', exact: true }).last().click();
  await expect.poll(tasks).not.toContainEqual(['Prepare for Site visit', tomorrow]);
  await event.click({ button: 'right' });
  await expect(menu.getByRole('menuitem', { name: 'Make a task to prepare' })).toBeVisible();
  await expect(menu.getByRole('menuitem', { name: 'Email all 2 guests' })).toBeVisible();
});

test('a task is on the day it is planned for and on its deadline, and one lights the other', async () => {
  await start();
  await tools().getByRole('radio', { name: 'Month' }).click();
  const now = new Date();
  const on = (d: number) => day(new Date(now.getFullYear(), now.getMonth(), d));
  await shell().evaluate(async ([plan, due]) => {
    await window.mobius.tasks!.add('Inbox', 'Hold 8 packs', due!, { when: plan!, time: '15:00' });
    await window.mobius.tasks!.add('Inbox', 'Call the workshop', null, { when: plan! });
    await window.mobius.tasks!.add('Inbox', 'Some other time', null, { when: 'someday' });
  }, [on(10), on(12)] as const);
  const chips = page().locator('.cal-task');
  await expect(chips).toHaveText(['Hold 8 packs', 'Call the workshop', 'Due Hold 8 packs']);
  await chips.first().hover();
  await expect(chips.nth(2)).toHaveAttribute('data-lit', 'true');
  await expect(chips.nth(1)).not.toHaveAttribute('data-lit', 'true');
  // On its deadline it is at its hour; on the planned day it has none.
  await chips.nth(2).locator('xpath=..').getByRole('button', { name: '12', exact: true }).click();
  await expect(page().locator('.cal-task[data-timed]')).toHaveText(['Due Hold 8 packs']);
  // Time set aside on the planned day stands for the task there; its deadline stays.
  await tools().getByRole('radio', { name: 'Month' }).click();
  await shell().evaluate((d) => window.mobius.calendar!.add('Calendar', { title: 'Hold 8 packs', start: `${d}T09:00`, end: `${d}T10:00` }), on(10));
  await expect(chips).toHaveText(['Call the workshop', 'Due Hold 8 packs']);
  // Ticked on one of its days, it is done.
  await chips.nth(1).getByRole('checkbox').check();
  await expect.poll(() => shell().evaluate(async () => { const got = await window.mobius.tasks!.read('Inbox'); return 'tasks' in got ? got.tasks.find((t) => t.text === 'Hold 8 packs')?.done : null; })).toBe(true);
});

test('a picked event keeps what can be done with it a name away, and Duplicate copies it', async () => {
  fs.mkdirSync(path.dirname(file('Work')), { recursive: true });
  fs.writeFileSync(file('Work'), `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Other//EN\r\nBEGIN:VEVENT\r\nUID:review\r\nDTSTART:${ics(today())}T150000\r\nDURATION:PT1H\r\nSUMMARY:Budget review\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n`);
  await start();
  await tools().getByRole('radio', { name: 'Week' }).click();
  const finds = async (does: string): Promise<Locator> => (await findBy(shell(), does)).getByRole('option', { name: new RegExp(`^${does}`) });
  await expect(await finds('Duplicate')).toHaveCount(0);
  await shell().keyboard.press('Escape');
  // A click opens the event; once it is closed, the event stays picked and Ctrl+K has what can be done with it.
  await page().getByRole('button', { name: /^Budget review/ }).first().click();
  await shell().keyboard.press('Escape');
  await expect(shell().getByRole('dialog', { name: 'Event', exact: true })).toHaveCount(0);
  for (const does of ['Edit', 'Record meeting', 'Delete the event']) { await expect((await finds(does)).first()).toBeVisible(); await shell().keyboard.press('Escape'); }
  await expect(tools().getByRole('button', { name: 'Today', exact: true })).toBeVisible();
  if (process.env.MOBIUS_SCREENS) {
    await shell().waitForTimeout(400);
    await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'calendar-event.png') });
  }
  await (await finds('Duplicate')).first().click();
  await expect.poll(() => (fs.readFileSync(file('Work'), 'utf8').match(/SUMMARY:Budget review/g) ?? []).length).toBe(2);
});

test('a new event is named and timed by its title, repeats when said, and its box does not come back by itself', async () => {
  await start();
  await shell().evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await shell().keyboard.press('Control+n');
  const editor = shell().getByRole('dialog', { name: 'New event' });
  const title = editor.getByRole('textbox', { name: 'Title' });
  // The block on the grid stands where the words say.
  await title.fill('Lunch today 12:15-1pm');
  await expect(page().locator('.cal-sweep[data-pending]')).toHaveText(new RegExp(at('12:15')));
  await title.fill('Coffee with Ana tomorrow 10-10:30');
  await expect(editor.getByText('Named “Coffee with Ana”')).toBeVisible();
  await expect(editor.getByRole('combobox', { name: 'Start time' })).toHaveValue(new RegExp(at('10:00')));
  await expect(editor.getByRole('combobox', { name: 'End time' })).toHaveValue(new RegExp(at('10:30')));
  if (process.env.MOBIUS_SCREENS) await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'calendar-title-says-when.png') });
  await editor.getByRole('button', { name: 'Add' }).click();
  await expect(editor).toHaveCount(0);
  const tomorrow = ics(day(new Date(Date.now() + 86_400_000)));
  await expect.poll(() => fs.readFileSync(file('Calendar'), 'utf8')).toMatch(new RegExp(`DTSTART[^:]*:${tomorrow}T100000`));
  expect(fs.readFileSync(file('Calendar'), 'utf8')).toMatch(/SUMMARY:Coffee with Ana\r?\n/);

  // One on a day that is not on screen: the calendar goes there, so it is seen.
  const far = new Date(Date.now() + 40 * 86_400_000);
  await shell().keyboard.press('Control+n');
  await title.fill(`Reunion ${far.getMonth() + 1}/${far.getDate()} 2pm`);
  await editor.getByRole('button', { name: 'Add' }).click();
  await expect(page().getByRole('button', { name: /Reunion/ }).first()).toBeVisible();
  await page().getByRole('button', { name: 'Today' }).or(shell().getByRole('button', { name: 'Today' })).first().click();

  // The words can stay in the title: the box goes back to its own time.
  await shell().evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await shell().keyboard.press('Control+n');
  await title.fill('Class of 1999 reunion friday');
  await editor.getByRole('button', { name: 'Keep all the words' }).click();
  await editor.getByRole('button', { name: 'Add' }).click();
  await expect.poll(() => fs.readFileSync(file('Calendar'), 'utf8')).toMatch(/SUMMARY:Class of 1999 reunion friday\r?\n/);

  // Another app and back: no empty box is waiting.
  await openApp('Tasks');
  await openApp('Calendar');
  await expect(page()).toBeVisible();
  await expect(editor).toHaveCount(0);

  // Quick add keeps a repeat.
  await shell().keyboard.press('q');
  const quick = footField();
  await quick.fill('Book club every Tuesday 7pm');
  await expect(saidOver().getByText('Every week')).toBeVisible();
  await quick.press('Enter');
  await expect.poll(() => fs.readFileSync(file('Calendar'), 'utf8')).toMatch(/RRULE:FREQ=WEEKLY\r?\n[\s\S]*SUMMARY:Book club\r?\n|SUMMARY:Book club\r?\n[\s\S]*RRULE:FREQ=WEEKLY\r?\n/);
});

test('a custom repeat: every 2 weeks on chosen days, ending after a number of times, kept as the rule and shown in words', async () => {
  await start();
  await shell().evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await shell().keyboard.press('q');
  const quick = footField();
  // The rule's days include tomorrow's, so the event (which starts tomorrow) is one of its own times and still shows once
  // saved, whatever day the test runs on. Monday and Wednesday alone left it with no time in the week shown, Wed to Sat.
  const NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
  const tomorrow = (new Date(Date.now() + 86_400_000).getDay() + 6) % 7;
  const days = [tomorrow, (tomorrow + 2) % 7].sort((a, b) => a - b);
  const said = `Every 2 weeks on ${days.map((d) => NAMES[d]!.slice(0, 3)).join(', ')}, 6 times`;
  const byDay = days.map((d) => NAMES[d]!.slice(0, 2).toUpperCase()).join(',');
  await quick.fill('Standup tomorrow 9am for 15m');
  await quick.press('Enter');
  const standup = page().getByRole('button', { name: /^Standup, / }).first();
  await expect(standup).toBeVisible();
  await standup.click();
  await edit();
  const editor = shell().getByRole('dialog', { name: 'Edit event' });
  await choose(editor, 'Repeat', 'Custom…');
  const sheet = shell().getByRole('dialog', { name: 'Custom repeat' });
  await sheet.getByRole('textbox', { name: 'How many' }).fill('2');
  for (const [i, d] of NAMES.entries()) {
    const chip = sheet.getByRole('button', { name: d, exact: true });
    const want = days.includes(i);
    if (((await chip.getAttribute('aria-pressed')) === 'true') !== want) await chip.click();
  }
  await sheet.getByRole('radio', { name: 'After' }).click();
  await sheet.getByRole('textbox', { name: 'Times' }).fill('6');
  await expect(sheet).toContainText(`${said}.`);
  if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(300); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'calendar-custom-repeat.png') }); }
  await sheet.getByRole('button', { name: 'Set repeat' }).click();
  await expect(editor.getByRole('combobox', { name: 'Repeat', exact: true })).toContainText(said);
  await editor.getByRole('textbox', { name: 'Title' }).press('Enter');
  await expect(editor).toHaveCount(0);
  await expect.poll(() => fs.readFileSync(file('Calendar'), 'utf8')).toContain(`RRULE:FREQ=WEEKLY;INTERVAL=2;COUNT=6;BYDAY=${byDay}`);

  // Opened again, it says the same, and Every week puts it back to a plain repeat.
  await page().getByRole('button', { name: /^Standup, / }).first().click();
  await edit();
  await expect(editor.getByRole('combobox', { name: 'Repeat', exact: true })).toContainText(said);
  await choose(editor, 'Repeat', 'Every week');
  await editor.getByRole('textbox', { name: 'Title' }).press('Enter');
  const which = shell().getByRole('dialog', { name: 'Change repeating event' });
  if (await which.isVisible().catch(() => false)) { await which.getByRole('radio', { name: 'All events' }).check(); await which.getByRole('button', { name: 'Save' }).click(); }
  await expect.poll(() => fs.readFileSync(file('Calendar'), 'utf8')).toMatch(/RRULE:FREQ=WEEKLY\r?\n/);
});

test('a calendar’s color is chosen from its menu, and its events and its row take it', async () => {
  fs.mkdirSync(path.dirname(file('Calendar')), { recursive: true });
  fs.writeFileSync(file('Calendar'), `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Other//EN\r\nBEGIN:VEVENT\r\nUID:lunch\r\nDTSTART:${ics(today())}T120000\r\nDTEND:${ics(today())}T130000\r\nSUMMARY:Lunch\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n`);
  await start();
  const side = () => shell().getByRole('complementary', { name: 'Calendars' });
  const lunch = () => page().getByRole('button', { name: /^Lunch, / }).first();
  const colour = () => lunch().evaluate((el) => getComputedStyle(el).getPropertyValue('--event').trim().toLowerCase());
  await expect.poll(colour).toBe('#0a84ff');
  await side().getByRole('button', { name: 'Calendar', exact: true }).click({ button: 'right' });
  if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(300); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'calendar-colour.png') }); }
  await shell().getByRole('menu', { name: 'Calendar' }).getByRole('menuitemcheckbox', { name: 'Green' }).click();
  await expect.poll(colour).toBe('#34c759');
  // The row's own mark takes it too, and the menu says which is chosen.
  await expect.poll(() => side().locator('.cal-dot').first().evaluate((el) => getComputedStyle(el).getPropertyValue('--swatch').trim().toLowerCase())).toBe('#34c759');
  await side().getByRole('button', { name: 'Calendar options for Calendar' }).click();
  await expect(shell().getByRole('menu', { name: 'Calendar' }).getByRole('menuitemcheckbox', { name: 'Green' })).toHaveAttribute('aria-checked', 'true');
});

test('Agenda lists the coming weeks day by day, and pressing an event opens it', async () => {
  const later = new Date(); later.setDate(later.getDate() + 3);
  fs.mkdirSync(path.dirname(file('Calendar')), { recursive: true });
  fs.writeFileSync(file('Calendar'), `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Other//EN\r\nBEGIN:VEVENT\r\nUID:lunch\r\nDTSTART:${ics(today())}T120000\r\nDTEND:${ics(today())}T130000\r\nSUMMARY:Lunch\r\nLOCATION:Cafe\r\nEND:VEVENT\r\nBEGIN:VEVENT\r\nUID:trip\r\nDTSTART;VALUE=DATE:${ics(day(later))}\r\nDTEND;VALUE=DATE:${ics(day(new Date(later.getTime() + 86_400_000)))}\r\nSUMMARY:Trip\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n`);
  await start();
  await shell().evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await shell().keyboard.press('a');
  await expect(tools().getByRole('radio', { name: 'Agenda' })).toHaveAttribute('aria-checked', 'true');
  const agenda = page().getByRole('list', { name: 'Agenda' });
  // Only days with something on them, in order; today is marked.
  await expect(agenda.locator('.cal-agenda-day')).toHaveCount(2);
  await expect(agenda.locator('.cal-agenda-day').first()).toHaveAttribute('data-today', 'true');
  await expect(agenda.getByRole('button', { name: new RegExp(`^Lunch, ${at('12:00')} – ${at('13:00')}$`) })).toContainText('Cafe');
  await expect(agenda.locator('.cal-agenda-day').nth(1).getByRole('button', { name: 'Trip, All day' })).toBeVisible();
  if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(400); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'calendar-agenda.png') }); }
  await agenda.getByRole('button', { name: /^Lunch, / }).click();
  await expect(shell().getByRole('dialog', { name: 'Event', exact: true }).getByRole('heading', { name: 'Lunch' })).toBeVisible();
  await shell().keyboard.press('Escape');
  // The day's date opens that day.
  await agenda.locator('.cal-agenda-day').nth(1).getByTitle('Open this day').click();
  await expect(tools().getByRole('radio', { name: 'Day' })).toHaveAttribute('aria-checked', 'true');
});

test('working hours shade the rest of the day, Day opens at the start of work, and new events last as long as set', async () => {
  await start();
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Week and time zone');
  await shell().keyboard.press('Enter');
  const sheet = shell().getByRole('dialog', { name: 'Week and time zone' });
  await sheet.getByRole('combobox', { name: 'Work starts' }).click();
  await shell().getByRole('option', { name: /^8:00/ }).click();
  await sheet.getByRole('combobox', { name: 'Work ends' }).click();
  await shell().getByRole('option', { name: /^(4:00|16:00)/ }).click();
  await sheet.getByRole('combobox', { name: 'Working days' }).click();
  await shell().getByRole('option', { name: 'Monday to Saturday' }).click();
  await sheet.getByRole('combobox', { name: 'New events last' }).click();
  await shell().getByRole('option', { name: '30 minutes' }).click();
  await sheet.getByRole('button', { name: 'Done' }).click();
  await tools().getByRole('radio', { name: 'Week' }).click();
  const hourPx = await page().locator('.cal-grid').evaluate((g) => g.getBoundingClientRect().height / 24);
  // A working day: shaded before 8 and after 4; Sunday shaded all day.
  const monday = page().locator('.cal-column[aria-label^="Monday"]');
  await expect(monday.locator('.cal-offhours')).toHaveCount(2);
  expect(await monday.locator('.cal-offhours').first().evaluate((b) => b.getBoundingClientRect().height)).toBeCloseTo(8 * hourPx, 0);
  const sunday = page().locator('.cal-column[aria-label^="Sunday"]');
  await expect(sunday.locator('.cal-offhours')).toHaveCount(1);
  expect(await sunday.locator('.cal-offhours').evaluate((b) => b.getBoundingClientRect().height)).toBeCloseTo(24 * hourPx, 0);
  // A new event from the slot menu lasts half an hour.
  await monday.click({ button: 'right', position: { x: 20, y: Math.round(10 * hourPx + 4) } });
  await shell().getByRole('menuitem', { name: /^New event at/ }).click();
  const editor = shell().getByRole('dialog', { name: 'New event' });
  await expect(editor).toBeVisible();
  await expect(editor.getByRole('combobox', { name: 'End time' })).toHaveValue(/10:30|10\.30/);
  if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(400); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'calendar-working-hours.png') }); }
});

test('week and time zone settings: the week starts on the chosen day, weekends hide, weeks are numbered, and a second zone runs down the hours', async () => {
  await start();
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Week and time zone');
  await shell().keyboard.press('Enter');
  const sheet = shell().getByRole('dialog', { name: 'Week and time zone' });
  await expect(sheet).toBeVisible();
  await sheet.getByRole('combobox', { name: 'Week starts on' }).click();
  await shell().getByRole('option', { name: 'Sunday', exact: true }).click();
  await sheet.getByRole('switch', { name: 'Show week numbers' }).click();
  await sheet.getByRole('combobox', { name: 'Second time zone' }).click();
  await shell().getByRole('option', { name: /^(Kolkata|Calcutta) · Asia/ }).click();
  await sheet.getByRole('button', { name: 'Done' }).click();
  await expect(sheet).toHaveCount(0);
  await tools().getByRole('radio', { name: 'Week' }).click();
  // Sunday first, the week's number in the corner, and Kolkata's half-hour-off times beside this computer's.
  await expect(page().locator('.cal-column').first()).toHaveAttribute('aria-label', /^Sunday/);
  await expect(page().locator('.cal-days .cal-week-no')).toHaveText(/^W\d+$/);
  await expect(page().locator('.cal-hour-zone')).toHaveCount(24);
  await expect(page().locator('.cal-hour-zone').nth(9)).toHaveText(/:30/);
  if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(400); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'calendar-week-settings.png') }); }

  // Weekends off: Week and Month show Monday to Friday.
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Week and time zone');
  await shell().keyboard.press('Enter');
  await sheet.getByRole('switch', { name: 'Show weekends' }).click();
  await sheet.getByRole('button', { name: 'Done' }).click();
  await expect(sheet).toHaveCount(0);
  await expect(page().locator('.cal-column')).toHaveCount(5);
  await expect(page().locator('.cal-column').first()).toHaveAttribute('aria-label', /^Monday/);
  await tools().getByRole('radio', { name: 'Month' }).click();
  await expect(page().locator('.cal-month-head span')).toHaveCount(5);
  await expect(page().locator('.cal-month-cell > .cal-week-no').first()).toHaveText(/^W\d+$/);
  if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(400); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'calendar-no-weekends.png') }); }
});

test('an .ics file is imported into a calendar from its menu, once, and a calendar is exported whole into Files', async () => {
  await start();
  const side = () => shell().getByRole('complementary', { name: 'Calendars' });
  const trip = (title: string) => `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Other//EN\r\nBEGIN:VEVENT\r\nUID:flight-1\r\nDTSTART:${ics(today())}T150000\r\nDTEND:${ics(today())}T170000\r\nSUMMARY:${title}\r\nEND:VEVENT\r\nBEGIN:VEVENT\r\nUID:hotel-1\r\nDTSTART;VALUE=DATE:${ics(today())}\r\nDTEND;VALUE=DATE:${ics(day(new Date(Date.now() + 86_400_000)))}\r\nSUMMARY:Hotel\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n`;
  const importFile = async (text: string) => {
    await side().getByRole('button', { name: 'Calendar', exact: true }).click({ button: 'right' });
    const chooser = shell().waitForEvent('filechooser');
    await shell().getByRole('menu', { name: 'Calendar' }).getByRole('menuitem', { name: 'Import .ics file…' }).click();
    await (await chooser).setFiles({ name: 'trip.ics', mimeType: 'text/calendar', buffer: Buffer.from(text) });
  };
  await importFile(trip('Flight'));
  await expect(shell().locator('.ui-undo-text')).toHaveText('Imported 2 events into “Calendar”');
  await tools().getByRole('radio', { name: 'Day' }).click();
  await expect(page().getByRole('button', { name: /^Flight, / })).toBeVisible();
  await expect(page().getByRole('button', { name: /^Hotel, All day/ })).toBeVisible();
  if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(300); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'calendar-import.png') }); }
  // The same file again, changed: nothing is added twice, the events it already had are brought up to date.
  await importFile(trip('Flight BA117'));
  await expect(shell().locator('.ui-undo-text')).toHaveText('Imported 0 events into “Calendar”, and updated 2 events it already had');
  await expect(page().getByRole('button', { name: /^Flight BA117, / })).toBeVisible();
  await expect.poll(() => (fs.readFileSync(file('Calendar'), 'utf8').match(/UID:flight-1/g) ?? []).length).toBe(1);

  // Export: the whole calendar, saved into Exports in the workspace, where Files shows it.
  await side().getByRole('button', { name: 'Calendar', exact: true }).click({ button: 'right' });
  await shell().getByRole('menu', { name: 'Calendar' }).getByRole('menuitem', { name: 'Export as .ics file' }).click();
  await expect(shell().locator('.ui-undo-text')).toHaveText('Saved “Calendar” to Files, Exports › Calendar.ics');
  const saved = fs.readFileSync(path.join(userData, 'workspace', 'Exports', 'Calendar.ics'), 'utf8');
  expect(saved).toContain('SUMMARY:Flight BA117');
  expect(saved).toContain('UID:hotel-1');
});

test('birthdays from Contacts show in Calendar as their own calendar, hidden with a press, with a reminder to choose', async () => {
  const now = new Date();
  const book = path.join(userData, 'workspace', 'contacts', 'Contacts');
  fs.mkdirSync(book, { recursive: true });
  fs.writeFileSync(path.join(book, 'ana.vcf'), `BEGIN:VCARD\r\nVERSION:3.0\r\nUID:ana\r\nFN:Ana Ribeiro\r\nN:Ribeiro;Ana;;;\r\nBDAY:1990-${pad(now.getMonth() + 1)}-${pad(now.getDate())}\r\nEND:VCARD\r\n`);
  await start();
  await tools().getByRole('radio', { name: 'Week' }).click();
  const ana = page().getByRole('button', { name: new RegExp(`^Ana Ribeiro's birthday \\(${now.getFullYear() - 1990}\\)`) });
  await expect(ana.first()).toBeVisible({ timeout: 10_000 });
  if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(800); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'calendar-birthdays.png') }); }

  // Its menu: the reminder, on the day by default.
  const mine = shell().getByRole('region', { name: 'My calendars' });
  await mine.getByRole('button', { name: 'Calendar options for Birthdays' }).click();
  await expect(shell().getByRole('menuitemcheckbox', { name: 'Remind me on the day (9:00)' })).toHaveAttribute('aria-checked', 'true');
  await shell().getByRole('menuitemcheckbox', { name: 'Remind me the day before (9:00)' }).click();
  await mine.getByRole('button', { name: 'Calendar options for Birthdays' }).click();
  await expect(shell().getByRole('menuitemcheckbox', { name: 'Remind me the day before (9:00)' })).toHaveAttribute('aria-checked', 'true');
  await shell().keyboard.press('Escape');

  // Pressed, Birthdays hides.
  await mine.getByRole('button', { name: 'Birthdays', exact: true }).click();
  await expect(ana).toHaveCount(0);
});

test('team calendars have their own section: made from its +, shared from their menu, and one shared with you can be left', async () => {
  for (const name of ['Team', 'Holidays']) {
    const f = path.join(userData, 'workspace', 'calendar', name, `${name}.ics`);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Mobius//EN\r\nBEGIN:VEVENT\r\nUID:${name}-1\r\nDTSTART:${ics(today())}T${name === 'Team' ? '10' : '14'}0000\r\nDURATION:PT1H\r\nSUMMARY:${name === 'Team' ? 'Planning' : 'Office closed'}\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n`);
  }
  model = await startModel([]);
  mobius = await launch(fixture.origin + '/', { userData, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
  await expect(shell().getByRole('textbox', { name: 'Message Mobius' })).toBeEnabled({ timeout: 15_000 });
  await resizeWindow(mobius.app, 1440, 900);
  // The team's server, stood in for: Team is this person's, Holidays was shared with them by Ann to view.
  await shell().evaluate(() => {
    const w = window as unknown as { asked: unknown[][] };
    w.asked = [];
    const calendars = [
      { id: 's1', name: 'Team', role: 'owner' as const, from: '', error: null },
      { id: 's2', name: 'Holidays', role: 'read' as const, from: 'Ann Lee', error: null, color: '#AF52DE' },
    ];
    Object.assign(window.mobius.serverSync!, {
      status: async () => ({ on: true, folders: ['calendar', 'docs'] }),
      team: async () => ({ team: { name: 'Northway', link: 'https://sync.example/team', you: { id: 'a', name: 'Ben Okafor', email: 'ben@example.com', role: 'admin' } } }),
      shares: async () => ({ shares: [
        { id: 's1', folder: 'calendar/Team', name: 'Team', role: 'owner', from: '', server: 'https://sync.example' },
        { id: 's2', folder: 'calendar/Holidays', name: 'Holidays', role: 'read', from: 'Ann Lee', server: 'https://sync.example' },
      ] }),
      activity: async () => ({ activity: [] }),
      leave: async (id: string) => { w.asked.push(['leave', id]); calendars.splice(calendars.findIndex((c) => c.id === id), 1); return { ok: true }; },
    });
    Object.assign(window.mobius.calendar!, {
      teamCalendars: async () => ({ calendars: calendars.map((c) => ({ ...c })) }),
      makeTeamCalendar: async (name: string, color?: string) => { w.asked.push(['makeTeamCalendar', name, color]); calendars.push({ id: 's3', name, role: 'owner', from: '', error: null }); return { name, id: 's3' }; },
    });
  });
  await openCalendar();
  await tools().getByRole('radio', { name: 'Day' }).click();
  const teamSide = shell().getByRole('region', { name: 'Team calendars' });
  await expect(teamSide.getByRole('button', { name: /^Team/ })).toBeVisible();
  await expect(teamSide.getByRole('button', { name: /^Holidays/ })).toBeVisible();
  await expect(teamSide.getByRole('img', { name: 'Shared with your team' })).toHaveCount(2);
  await expect(teamSide.getByRole('button', { name: /^Holidays/ })).toHaveAttribute('title', /^Shared by Ann Lee\. You can view it\./);
  await expect(shell().getByRole('region', { name: 'My calendars' }).getByText('Team', { exact: true })).toHaveCount(0);
  await expect(page().getByRole('button', { name: /^Planning,/ }).first()).toBeVisible();
  // Holidays comes in the colour its team keeps in its file.
  await expect(teamSide.getByRole('button', { name: /^Holidays/ }).locator('.cal-dot')).toHaveCSS('background-color', 'rgb(175, 82, 222)');

  // The person's own team calendar: who has it from its menu, as a shared folder; it is never renamed or deleted here.
  await teamSide.getByRole('button', { name: 'Calendar options for Team' }).click();
  await expect(shell().getByRole('menuitem', { name: 'Invite people…' })).toBeVisible();
  await expect(shell().getByRole('menuitem', { name: 'People…', exact: true })).toBeVisible();
  await expect(shell().getByRole('menuitem', { name: 'Activity…' })).toBeVisible();
  await expect(shell().getByRole('menuitem', { name: 'Rename' })).toHaveCount(0);
  await expect(shell().getByRole('menuitem', { name: 'Delete calendar' })).toHaveCount(0);
  await shell().keyboard.press('Escape');

  // A new one from the section's +: a name and a colour.
  await teamSide.getByRole('button', { name: 'New team calendar' }).click();
  const sheet = shell().getByRole('dialog', { name: 'New team calendar' });
  await sheet.getByRole('textbox', { name: 'Name' }).fill('team');
  await expect(sheet).toContainText('There is a calendar with that name already.');
  await sheet.getByRole('textbox', { name: 'Name' }).fill('On call');
  await sheet.getByRole('radio', { name: 'Green' }).click();
  if (process.env.MOBIUS_SCREENS) await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'calendar-team-new.png') });
  await sheet.getByRole('button', { name: 'Make Calendar' }).click();
  await expect(sheet).toHaveCount(0);
  await expect(teamSide.getByRole('button', { name: /^On call/ })).toBeVisible();

  // One shared with the person: Leave asks first, then it goes.
  await teamSide.getByRole('button', { name: 'Calendar options for Holidays' }).click();
  await expect(shell().getByRole('menuitem', { name: 'Invite people…' })).toHaveCount(0);
  if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(400); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'calendar-team.png') }); }
  await shell().getByRole('menuitem', { name: 'Leave calendar…' }).click();
  await shell().getByRole('alertdialog', { name: 'Leave “Holidays”?' }).getByRole('button', { name: 'Leave calendar' }).click();
  await expect(teamSide.getByRole('button', { name: /^Holidays/ })).toHaveCount(0);
  expect(await shell().evaluate(() => (window as unknown as { asked: unknown[][] }).asked)).toEqual([['makeTeamCalendar', 'On call', '#34c759'], ['leave', 's2']]);
});

test('a new event says who in the team is busy then, and Find a time picks a time everyone invited is free', async () => {
  model = await startModel([]);
  mobius = await launch(fixture.origin + '/', { userData, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
  await expect(shell().getByRole('textbox', { name: 'Message Mobius' })).toBeEnabled({ timeout: 15_000 });
  await resizeWindow(mobius.app, 1440, 900);
  // The team, stood in for: each day Ben is busy 1:30–3 PM and 4–5 PM, the person 9–10 AM. Only times come back.
  await shell().evaluate(() => {
    const w = window as unknown as { asked: unknown[][] };
    w.asked = [];
    Object.assign(window.mobius.serverSync!, {
      team: async () => ({ team: { name: 'Northway', link: 'https://sync.example/team', you: { id: 'a', name: 'Ann Lee', email: 'ann@example.com', role: 'admin' } } }),
      teamPeople: async () => ({ people: [
        { id: 'a', name: 'Ann Lee', email: 'ann@example.com', role: 'admin' },
        { id: 'b', name: 'Ben Okafor', email: 'ben@example.com', role: 'member' },
      ] }),
    });
    Object.assign(window.mobius.calendar!, {
      freeBusy: async (accounts: string[], from: number, to: number) => {
        w.asked.push([accounts, from, to]);
        const at = (h: number) => { const d = new Date(from); d.setHours(Math.floor(h), (h % 1) * 60, 0, 0); return d.getTime(); };
        const busy: Record<string, { start: number; end: number }[]> = { a: [{ start: at(9), end: at(10) }], b: [{ start: at(13.5), end: at(15) }, { start: at(16), end: at(17) }] };
        return accounts.map((account) => ({ account, busy: (busy[account] ?? []).filter((b) => b.end > from && b.start < to) }));
      },
    });
  });
  await openCalendar();
  await tools().getByRole('radio', { name: 'Day' }).click();
  await page().locator('.cal-column').first().click({ button: 'right', position: { x: 20, y: 14 * (await hourPx()) + 10 } });
  await shell().getByRole('menu').getByRole('menuitem', { name: new RegExp(`^New event at ${at('14:00')}$`) }).click();
  const made = shell().getByRole('dialog', { name: 'New event' });
  await made.getByRole('textbox', { name: 'Title' }).fill('Plan the launch');
  await made.getByRole('combobox', { name: 'Invite' }).fill('Ben Okafor <ben@example.com>');
  await expect(made.getByRole('status')).toHaveText('Busy then: Ben Okafor');

  await made.getByRole('button', { name: 'Find a time…' }).click();
  const find = shell().getByRole('dialog', { name: 'Find a time' });
  // Tomorrow, so no time of it has gone by whenever this runs.
  await find.getByRole('button', { name: 'Day after' }).click();
  await expect(find.getByRole('group', { name: /^You: busy / })).toBeVisible();
  await expect(find.getByRole('group', { name: new RegExp(`^Ben Okafor: busy ${at('13:30')}–${at('15:00')}, ${at('16:00')}–${at('17:00')}$`) })).toBeVisible();
  const free = find.getByRole('group', { name: 'Free for everyone' });
  await expect(free.getByRole('button', { name: new RegExp(`^${at('13:00')}`) })).toHaveCount(0);
  await expect(free.getByRole('button', { name: new RegExp(`^${at('9:30')}`) })).toHaveCount(0);
  if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(300); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'calendar-find-time.png') }); }
  await free.getByRole('button', { name: new RegExp(`^${at('15:00')}–${at('16:00')}$`) }).click();
  await expect(find).toHaveCount(0);
  await expect(made.getByRole('combobox', { name: 'Start time' })).toHaveValue(/3(:00)?\s?PM|15:00/);
  await expect(made.getByRole('status')).toHaveText('Everyone invited is free then');
  // Only the people in the team the event is for were asked about, and only for a day.
  const asked = await shell().evaluate(() => (window as unknown as { asked: [string[], number, number][] }).asked);
  expect(new Set(asked.map((a) => a[0].join(',')))).toEqual(new Set(['b', 'a,b']));
  expect(asked.every((a) => a[2] - a[1] <= 25 * 3600_000)).toBe(true);
});

test('a room the team books: marked Room, a time already booked is refused, and the later of two bookings made at once says so', async () => {
  const f = path.join(userData, 'workspace', 'calendar', 'Board Room', 'Board Room.ics');
  fs.mkdirSync(path.dirname(f), { recursive: true });
  const t = ics(today());
  // Budget was booked first; Interview landed from another computer a moment later, for the same half hour.
  fs.writeFileSync(f, `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Mobius//EN\r\nX-MOBIUS-ROOM:TRUE\r\nBEGIN:VEVENT\r\nUID:budget\r\nDTSTAMP:20261201T090000Z\r\nDTSTART:${t}T100000\r\nDTEND:${t}T110000\r\nSUMMARY:Budget\r\nEND:VEVENT\r\nBEGIN:VEVENT\r\nUID:interview\r\nDTSTAMP:20261201T090500Z\r\nDTSTART:${t}T103000\r\nDTEND:${t}T110000\r\nSUMMARY:Interview\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n`);
  model = await startModel([]);
  mobius = await launch(fixture.origin + '/', { userData, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
  await expect(shell().getByRole('textbox', { name: 'Message Mobius' })).toBeEnabled({ timeout: 15_000 });
  await resizeWindow(mobius.app, 1440, 900);
  await shell().evaluate(() => {
    const w = window as unknown as { asked: unknown[][] };
    w.asked = [];
    const calendars: { id: string; name: string; role: 'owner'; from: string; error: null; room?: boolean }[] = [{ id: 's1', name: 'Board Room', role: 'owner', from: '', error: null, room: true }];
    Object.assign(window.mobius.serverSync!, {
      status: async () => ({ on: true, folders: ['calendar'] }),
      team: async () => ({ team: { name: 'Northway', link: 'https://sync.example/team', you: { id: 'a', name: 'Ben Okafor', email: 'ben@example.com', role: 'admin' } } }),
      shares: async () => ({ shares: [{ id: 's1', folder: 'calendar/Board Room', name: 'Board Room', role: 'owner', from: '', server: 'https://sync.example' }] }),
      activity: async () => ({ activity: [] }),
    });
    Object.assign(window.mobius.calendar!, {
      teamCalendars: async () => ({ calendars: calendars.map((c) => ({ ...c })) }),
      makeTeamCalendar: async (name: string, color?: string, room?: boolean) => { w.asked.push(['makeTeamCalendar', name, color, room]); calendars.push({ id: 's2', name, role: 'owner', from: '', error: null, room: room === true }); return { name, id: 's2' }; },
    });
  });
  await openCalendar();
  await tools().getByRole('radio', { name: 'Day' }).click();
  const teamSide = shell().getByRole('region', { name: 'Team calendars' });
  const row = teamSide.getByRole('button', { name: /^Board Room/ });
  await expect(row).toContainText('Room');
  await expect(row).toHaveAttribute('title', /^A room your team books\./);

  // The later booking is marked, and its details say which one had the room first.
  await expect(page().getByRole('button', { name: /^Budget,/ })).toBeVisible();
  const late = page().getByRole('button', { name: /^Double-booked: Interview,/ });
  await expect(late).toBeVisible();
  if (process.env.MOBIUS_SCREENS) await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'calendar-room.png') });
  await late.click();
  const pop = shell().getByRole('dialog', { name: 'Event', exact: true });
  await expect(pop.getByRole('alert')).toHaveText('Double-booked: Board Room was booked first for “Budget”. Move this booking to another time.');
  if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(400); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'calendar-room-clash.png') }); }
  await shell().keyboard.press('Escape');

  // A new booking at a time already taken is refused by the host, naming the booking in the way.
  const refused = await shell().evaluate((day) => window.mobius.calendar!.add('Board Room', { title: 'Hiring', start: `${day}T10:15`, end: `${day}T10:45` }), today());
  expect(refused).toMatchObject({ ok: false });
  expect((refused as { message: string }).message).toContain('Board Room is already booked then, for “Budget”');

  // A new room from the + .
  await teamSide.getByRole('button', { name: 'New team calendar' }).click();
  const sheet = shell().getByRole('dialog', { name: 'New team calendar' });
  await sheet.getByRole('textbox', { name: 'Name' }).fill('Van');
  await sheet.getByRole('switch', { name: 'A room people book' }).click();
  await sheet.getByRole('button', { name: 'Make Calendar' }).click();
  await expect(teamSide.getByRole('button', { name: /^Van/ })).toContainText('Room');
  expect(await shell().evaluate(() => (window as unknown as { asked: unknown[][] }).asked)).toEqual([['makeTeamCalendar', 'Van', '#0a84ff', true]]);
});

test('an event meets in a team conversation’s call, kept in its file, and Join call opens Messages there and joins', async () => {
  const d = new Date();
  fs.mkdirSync(path.dirname(file('Work')), { recursive: true });
  fs.writeFileSync(file('Work'), `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Other//EN\r\nBEGIN:VEVENT\r\nUID:standup\r\nDTSTART:${ics(day(d))}T100000\r\nDTEND:${ics(day(d))}T103000\r\nSUMMARY:Standup\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n`);
  model = await startModel([]);
  mobius = await launch(fixture.origin + '/', { userData, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
  await expect(shell().getByRole('textbox', { name: 'Message Mobius' })).toBeEnabled({ timeout: 15_000 });
  await resizeWindow(mobius.app, 1440, 900);
  // The team's chat and its calls are the host's and LiveKit's; these stand in for them.
  await shell().evaluate(() => {
    const asked: unknown[][] = [];
    const w = window as unknown as { callAsked: unknown[][]; __mobiusCallMedia: () => unknown };
    w.callAsked = asked;
    window.mobius.messages = {
      accounts: async () => [{ id: 'm', service: 'matrix', name: 'Northway', status: 'ready' }],
      channels: async () => [
        { id: '!general:team.example', account: 'm', name: 'general', kind: 'channel' as const, unread: 0, mentions: 0 },
        { id: '!plans:team.example', account: 'm', name: 'plans', kind: 'channel' as const, unread: 0, mentions: 0 },
      ],
      history: async () => [],
      send: async () => ({ ok: false, message: 'not here' }),
      markRead: async () => undefined,
      onChanged: () => () => undefined,
      teamPeople: async () => ({ me: '@pa:team.example', people: [{ account: 'a', user: '@pa:team.example', name: 'Ann Lee' }] }),
      callPeople: async () => ({ people: [] }),
      callJoin: async (account, room) => { asked.push(['callJoin', account, room]); return { url: 'wss://calls.team.example', token: 'pass', call: 'c1' }; },
      callKey: async () => ({ ok: true as const }),
      callKeys: async () => ({ keys: [] }),
      callLeave: async () => ({ ok: true as const }),
    };
    w.__mobiusCallMedia = () => ({
      connect: async () => 'a', setKey: async () => undefined, setMic: async () => undefined, setCamera: async () => undefined,
      people: () => [{ identity: 'a', me: true, mic: true, camera: false, speaking: false }],
      onChange: () => () => undefined, onEnd: () => undefined, attachVideo: () => () => undefined, disconnect: async () => undefined,
    });
  });
  await openCalendar();
  await tools().getByRole('radio', { name: 'Day' }).click();
  await page().getByRole('button', { name: /^Standup/ }).click();
  await edit();
  const pop = shell().getByRole('dialog', { name: 'Edit event' });
  await choose(pop, 'Team call', '#general');
  await pop.getByRole('textbox', { name: 'Title' }).press('Enter');
  await expect(pop).toHaveCount(0);
  await expect.poll(() => fs.readFileSync(file('Work'), 'utf8')).toContain('X-MOBIUS-MEETING:m !general:team.example');

  await page().getByRole('button', { name: /^Standup/ }).click();
  await edit();
  await expect(pop.getByRole('combobox', { name: 'Team call', exact: true })).toHaveText(/#general/);
  if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(400); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'calendar-team-call.png') }); }
  await pop.getByRole('button', { name: 'Join call' }).click();
  await expect(shell().getByRole('region', { name: 'Call in #general' })).toBeVisible();
  expect(await shell().evaluate(() => (window as unknown as { callAsked: unknown[][] }).callAsked)).toEqual([['callJoin', 'm', '!general:team.example']]);
});

test('Print lays the month out as a grid of days with their events, and a week as a list of its days', async () => {
  const d = new Date();
  fs.mkdirSync(path.dirname(file('Work')), { recursive: true });
  fs.writeFileSync(file('Work'), `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Other//EN\r\nBEGIN:VEVENT\r\nUID:review\r\nDTSTART:${ics(today())}T140000\r\nDURATION:PT1H\r\nSUMMARY:Budget review\r\nLOCATION:Room 4\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n`);
  await start();
  // The print dialog is stood in for: what would be on paper is kept when it opens.
  await shell().evaluate(() => { const w = window as unknown as { printed: string[] }; w.printed = []; window.print = () => { const p = document.querySelector('.calendar-print'); w.printed.push(`${p?.getAttribute('data-mode')}|${p?.textContent ?? ''}`); }; });
  const printed = () => shell().evaluate(() => (window as unknown as { printed: string[] }).printed);
  const print = async (onPaper = false) => {
    await shell().keyboard.press('Control+k');
    await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Print');
    // One of the open app's own tools, so it stands under "Tools here" and needs no app beside its name.
    const option = shell().getByRole('group', { name: 'Tools here' }).getByRole('option', { name: /^Print/ });
    if (!onPaper) { await option.click(); return; }
    // Styled as paper only from here: the launcher itself is not on paper, so it is pressed from the page.
    const button = (await option.elementHandle())!;
    await shell().emulateMedia({ media: 'print' });
    await button.evaluate((el) => (el as HTMLElement).click());
  };
  await tools().getByRole('radio', { name: 'Month' }).click();
  // As paper has it, in the dark theme too: the words can be seen, on white, and nothing else of Mobius is there.
  await shell().emulateMedia({ colorScheme: 'dark' });
  await shell().evaluate(() => {
    const w = window as unknown as { paper: unknown }, keep = window.print;
    window.print = () => {
      const seen = (el: Element | null) => el !== null && el.checkVisibility({ visibilityProperty: true }) && el.getBoundingClientRect().height > 0;
      w.paper = { words: seen(document.querySelector('.calendar-print-event')), app: seen(document.querySelector('.calendar-page')), page: [document.documentElement, document.body].map((el) => getComputedStyle(el).backgroundColor) };
      keep();
    };
  });
  await print(true);
  await expect.poll(printed).toHaveLength(1);
  const white = 'rgb(255, 255, 255)';
  expect(await shell().evaluate(() => (window as unknown as { paper: unknown }).paper)).toEqual({ words: true, app: false, page: [white, white] });
  await shell().emulateMedia({ media: null, colorScheme: null });
  const month = (await printed())[0]!;
  expect(month).toMatch(/^month\|/);
  expect(month).toContain(d.toLocaleDateString(undefined, { month: 'long' }));
  expect(month).toMatch(new RegExp(`${at('14:00')} Budget review`));
  await expect(shell().locator('.calendar-print')).toHaveCount(0);

  await tools().getByRole('radio', { name: 'Week' }).click();
  await print();
  await expect.poll(printed).toHaveLength(2);
  const week = (await printed())[1]!;
  expect(week).toMatch(/^list\|/);
  expect(week).toContain('Budget review · Room 4');
  expect(week).toContain('Nothing on');
});

/** Calendar on the Desk (docs/design/calendar.md, With the Desk on), with one event an hour from midnight today. */
async function onDesk(): Promise<void> {
  deskFrom(userData);
  mobius = await launch(`${fixture.origin}/`, { userData });
  await resizeWindow(mobius.app, 1440, 900);
  await expect(shell().getByRole('button', { name: 'Back to Desk' }).or(shell().getByRole('region', { name: 'The Desk' })).first()).toBeVisible();
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Calendar');
  await shell().getByRole('option', { name: /^Calendar/ }).first().click();
  await expect(page()).toBeVisible();
}
const foot = (): Locator => page().getByRole('textbox', { name: 'Add an event' });
const columns = () => page().locator('.cal-column').evaluateAll((all) => all.map((c) => ({ today: c.hasAttribute('data-today'), width: c.getBoundingClientRect().width })));

test('with the Desk on, today is the widest day and a sentence at the foot adds an event', async () => {
  await onDesk();
  await page().press('w');
  const all = await columns();
  const now = all.find((c) => c.today)!;
  expect(all).toHaveLength(7);
  expect(all.every((c) => c.today || c.width < now.width * 0.6)).toBe(true);
  await expect(page().locator('.cal-day-head[data-today]')).toContainText('Nothing planned');
  await expect(page().locator('.cal-over')).toHaveCount(0);

  // What was understood stands over the field, and on the hours, before anything is added.
  await shell().keyboard.press('q');
  await expect(foot()).toBeFocused();
  await foot().fill('Lunch with Sam');
  await expect(page().getByRole('status')).toContainText('Add a day or a time');
  await foot().fill('Lunch with Sam today at 1 at Canteen');
  const said = page().locator('#cal-foot-hint');
  await expect(said.locator('b')).toHaveText('Lunch with Sam');
  await expect(said.locator('[data-kind="when"]')).toContainText('1:00');
  await expect(said.locator('[data-kind="when"]')).toContainText('PM');
  await expect(said.locator('[data-kind="place"]')).toHaveText('Canteen');
  await expect(page().locator('.cal-sweep[data-pending]')).toContainText('Lunch with Sam');
  expect(fs.existsSync(file('Calendar'))).toBe(false);

  await foot().press('Enter');
  const block = page().getByRole('button', { name: /^Lunch with Sam, 1:00/ });
  await expect(block).toBeVisible();
  await expect(foot()).toHaveValue('');
  expect(fs.readFileSync(file('Calendar'), 'utf8')).toContain(`DTSTART:${ics(today())}T130000`);
  if (process.env.MOBIUS_SCREENS) await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'calendar-desk.png') });
  // The field still has the keyboard: Ctrl+Z there takes the event back.
  await foot().press('Control+z');
  await expect(block).toHaveCount(0);

  // The whole form too: Ctrl+N and Enter, then Undo in the bar, also once its line has gone; and Ctrl+Z.
  const undo = shell().locator('.one-bar').getByRole('button', { name: 'Undo', exact: true });
  const tea = page().getByRole('button', { name: /^Tea with Ana/ });
  const viaForm = async () => {
    await foot().blur();
    await shell().keyboard.press('n');
    const title = shell().getByRole('dialog', { name: 'New event' }).getByRole('textbox', { name: 'Title' });
    await title.fill('Tea with Ana today 3pm');
    await title.press('Enter');
    await expect(tea).toBeVisible();
  };
  await viaForm();
  await page().locator('.ui-undo').getByRole('button', { name: 'Dismiss' }).click();
  await expect(page().locator('.ui-undo')).toHaveCount(0);
  await undo.click();
  await expect(tea).toHaveCount(0);
  await expect(undo).toBeDisabled();
  await viaForm();
  await shell().keyboard.press('Control+z');
  await expect(tea).toHaveCount(0);
});

test('with the Desk on, an event opens beside itself with everything it can do, and a small window shows the day and the next', async () => {
  const dir = path.join(userData, 'workspace', 'calendar');
  fs.mkdirSync(dir, { recursive: true });
  const next = new Date(); next.setDate(next.getDate() + 1);
  const event = (id: string, d: string, name: string) => `BEGIN:VEVENT\r\nUID:${id}\r\nDTSTAMP:20260101T000000Z\r\nDTSTART:${ics(d)}T130000\r\nDTEND:${ics(d)}T143000\r\nSUMMARY:${name}\r\nEND:VEVENT\r\n`;
  fs.writeFileSync(file('Work'), `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//t//t//EN\r\n${event('a', today(), 'Design review')}${event('b', day(next), 'Motor call')}END:VCALENDAR\r\n`);
  await onDesk();
  await page().press('d');
  await expect(page().locator('.cal-column')).toHaveCount(1);
  await page().getByRole('button', { name: /^Design review/ }).click();
  const card = shell().getByRole('dialog', { name: 'Event', exact: true });
  await card.getByRole('button', { name: 'More for this event' }).click();
  await expect(shell().getByRole('menuitem', { name: /Duplicate/ })).toBeVisible();
  await expect(shell().getByRole('menuitem', { name: /Use in/ })).toBeVisible();
  await shell().keyboard.press('Escape');

  await resizeWindow(mobius!.app, 760, 760);
  await expect(page().locator('.cal-column')).toHaveCount(2);
  await expect(page().locator('.cal-column').nth(0).getByRole('button', { name: /^Design review/ })).toBeVisible();
  await expect(page().locator('.cal-column').nth(1).getByRole('button', { name: /^Motor call/ })).toBeVisible();
  // The view is a name in the bar there; a press lists all five.
  await shell().getByRole('button', { name: 'View: Day' }).click();
  await shell().getByRole('menu').getByText('Agenda', { exact: true }).click();
  await expect(page().locator('.cal-agenda')).toBeVisible();
});

test('an event added from another week says its day, and one made shorter says when it ends', async () => {
  await onDesk();
  await page().press('w');
  await shell().getByRole('button', { name: 'Next week' }).click();
  await expect(page().locator('.cal-column[data-today]')).toHaveCount(0);
  await foot().fill('Lunch with Sam today from 1 to 2');
  await foot().press('Enter');
  // The calendar goes to the day, and the line says which.
  const told = page().locator('.ui-undo');
  await expect(told).toContainText(`Added to ${new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}: “Lunch with Sam”`);
  await expect(page().locator('.cal-column[data-today]')).toHaveCount(1);
  const block = page().getByRole('button', { name: /^Lunch with Sam, 1:00/ });
  await expect(block).toBeVisible();

  await block.hover();
  const edge = (await block.locator('.cal-resize').boundingBox())!;
  await shell().mouse.move(edge.x + edge.width / 2, edge.y + edge.height / 2);
  await shell().mouse.down();
  await shell().mouse.move(edge.x + edge.width / 2, edge.y + edge.height / 2 - (await hourPx()) / 2, { steps: 5 });
  await shell().mouse.up();
  await expect(told).toContainText(/“Lunch with Sam” now ends at 1:30/);
});
