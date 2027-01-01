import { expect, test, type Locator } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { deskFrom, launch, LOCAL_URL, otherWindows, removeTestData, startFixture, type Fixture, type Launched } from '../../harness';
import { standInForScreen } from '../../recorder-stand-in';

let fixture: Fixture;
let mobius: Launched | undefined;
let userData: string;
test.beforeEach(async () => { fixture = await startFixture(); userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-recorder-')); });
test.afterEach(async () => { await mobius?.close(); mobius = undefined; await fixture.close(); removeTestData(userData); });

const shell = () => mobius!.shell;
const view = (): Locator => shell().getByRole('region', { name: 'Recorder', exact: true });
const bar = (name: string): Locator => shell().getByRole('button', { name, exact: true });
const choose = (): Locator => shell().getByRole('dialog');
/** What is recorded and Record itself, in one row on Recorder's page. */
const row = (): Locator => view().getByRole('toolbar', { name: 'What is recorded' });
const pick = async (what: 'Screen' | 'Window' | 'Part' | 'Camera' | 'Voice') => {
  await row().getByRole('button', { name: /^What to record/ }).click();
  await shell().getByRole('radio', { name: what, exact: true }).click();
  await shell().keyboard.press('Escape');
};
const kept = () => fs.readdirSync(path.join(userData, 'workspace', 'recordings')).filter((n) => !n.startsWith('.'));
const aboutOf = (name: string) => JSON.parse(fs.readFileSync(path.join(userData, 'workspace', 'recordings', name, 'about.json'), 'utf8')) as Record<string, unknown>;
const shot = async (name: string) => {
  if (!process.env.MOBIUS_SCREENS) return;
  await shell().waitForTimeout(500);
  await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, name) });
};

/** The colour in the middle of what is drawn: black when nothing was recorded. */
const middle = (film: Locator) => film.evaluate((c: HTMLCanvasElement) => { const d = c.getContext('2d')!.getImageData(Math.round(c.width * 0.4), Math.round(c.height * 0.4), 1, 1).data; return d[0]! + d[1]! + d[2]!; });

async function start(real = false, desk = false): Promise<void> {
  if (desk) deskFrom(userData);
  mobius = await launch(fixture.origin + '/', { userData, openMobius: false });
  if (!real) await standInForScreen(shell(), userData);
  // How often the cameras and microphones are looked for, from before Recorder is opened.
  await shell().evaluate(() => {
    const media = navigator.mediaDevices, list = media.enumerateDevices.bind(media), seen = window as unknown as { listed: number };
    seen.listed = 0;
    media.enumerateDevices = () => { seen.listed += 1; return list(); };
  });
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Recorder');
  await shell().keyboard.press('Enter');
  await expect(view()).toBeVisible({ timeout: 15_000 });
}

test('the screen is recorded with the camera, finished with switches, and goes on to a note', async () => {
  await start();
  await expect(row().getByRole('button', { name: 'What to record: Screen 1' })).toBeVisible();
  await shot('01-empty.png');
  for (const name of ['Camera', 'Voice']) if (await row().getByRole('button', { name }).getAttribute('aria-pressed') !== 'true') await row().getByRole('button', { name }).click();
  await shot('02-choose.png');
  await row().getByRole('button', { name: 'Record', exact: true }).click();
  await expect(view().getByRole('timer')).toContainText('0:0', { timeout: 10_000 });
  await shell().waitForTimeout(6500);
  await shot('03-recording.png');
  await view().getByRole('button', { name: 'Stop' }).click();
  await expect(shell().getByRole('complementary', { name: 'The finished film' })).toBeVisible({ timeout: 20_000 });
  const [name] = kept();
  await expect.poll(() => aboutOf(name!).clicks).toHaveLength(1);
  expect(aboutOf(name!)).toMatchObject({ kind: 'screen', camera: true, sound: true });
  // The film is drawn: its middle is not empty.
  const film = view().getByRole('img', { name: 'The finished film' });
  await expect.poll(() => film.evaluate((c: HTMLCanvasElement) => c.width)).toBeGreaterThan(600);
  await expect.poll(() => middle(film)).toBeGreaterThan(300);
  await expect(view().getByText('Zoom', { exact: true })).toBeAttached();
  await shot('04-finished.png');
  await shell().emulateMedia({ colorScheme: 'dark' });
  await shot('04-finished-dark.png');
  await shell().emulateMedia({ colorScheme: 'light' });
  await view().getByRole('button', { name: 'Play', exact: true }).click();
  await expect.poll(async () => Number(await view().getByRole('slider', { name: 'Where the film is' }).getAttribute('aria-valuenow'))).toBeGreaterThan(1.5);
  await shot('05-zoomed.png');
  await view().getByRole('button', { name: 'Pause', exact: true }).click();
  // Each switch changes the film and is kept.
  const captions = view().getByRole('switch', { name: 'Camera in the corner' });
  await captions.click();
  await expect.poll(() => (aboutOf(name!).film as { camera?: string } | undefined)?.camera).toBe('off');
  await captions.click();
  await view().getByRole('button', { name: 'A note' }).click();
  await expect.poll(() => fs.existsSync(path.join(userData, 'workspace', 'notes')) && fs.readdirSync(path.join(userData, 'workspace', 'notes'), { recursive: true }).some((f) => /\.webm$/.test(String(f))), { timeout: 60_000 }).toBe(true);
  // It plays in the note, so it is a kind this window plays (Windows makes MP4 but Chromium there cannot show it).
  const inNote = shell().getByRole('region', { name: /./ }).locator('.note-figure video').first();
  await expect.poll(() => inNote.evaluate((el: HTMLVideoElement) => el.videoWidth), { timeout: 15_000 }).toBeGreaterThan(600);
  // It says how long it is, so it can be moved along.
  const length = await inNote.evaluate((el: HTMLVideoElement) => el.duration);
  expect(length).toBeGreaterThan(5);
  expect(length).toBeLessThan(20);
  await inNote.evaluate((el: HTMLVideoElement) => { el.currentTime = 2; });
  await shell().waitForTimeout(500);
  await shot('06-note.png');
});

test('a part of the screen is recorded, its pauses are cut, and Video opens it as a project', async () => {
  await start();
  await pick('Part');
  await row().getByRole('button', { name: 'Record', exact: true }).click();
  const whole = shell().getByRole('group', { name: /Drag over the part you want/ });
  await expect(whole).toBeVisible({ timeout: 15_000 });
  const b = (await whole.boundingBox())!;
  await shell().mouse.move(b.x + b.width * 0.5, b.y + b.height * 0.5);
  await shell().mouse.down();
  await shell().mouse.move(b.x + b.width * 0.8, b.y + b.height * 0.8);
  await shell().mouse.move(b.x + b.width, b.y + b.height);
  await shell().mouse.up();
  await shell().getByRole('button', { name: 'Record this part' }).click();
  await expect(view().getByText('Recording your screen')).toBeVisible({ timeout: 10_000 });
  await shell().waitForTimeout(3000);
  await view().getByRole('button', { name: 'Pause', exact: true }).click();
  await expect(view().getByText('Paused')).toBeVisible();
  await shell().waitForTimeout(1500);
  await view().getByRole('button', { name: 'Go on' }).click();
  await shell().waitForTimeout(2500);
  await view().getByRole('button', { name: 'Stop' }).click();
  await expect(shell().getByRole('complementary', { name: 'The finished film' })).toBeVisible({ timeout: 20_000 });
  const [name] = kept();
  // The time it was paused is not in it.
  expect(Number(aboutOf(name!).seconds)).toBeGreaterThan(4.5);
  expect(Number(aboutOf(name!).seconds)).toBeLessThan(7);
  const film = view().getByRole('img', { name: 'The finished film' });
  await expect.poll(() => film.evaluate((c: HTMLCanvasElement) => c.width)).toBeGreaterThan(500);
  await view().getByRole('slider', { name: 'Where the film is' }).click();
  await expect.poll(() => middle(film)).toBeGreaterThan(300);
  await shot('29-part.png');
  await view().getByRole('switch', { name: 'Pauses cut' }).click();
  await shot('30-pauses.png');
  await view().getByRole('button', { name: 'Video', exact: true }).click();
  await expect(shell().getByRole('region', { name: /Video/ }).first()).toBeVisible({ timeout: 15_000 });
  await expect.poll(() => fs.existsSync(path.join(userData, 'workspace', 'video')) ? fs.readdirSync(path.join(userData, 'workspace', 'video')).filter((n) => !n.startsWith('.')) : []).toHaveLength(1);
  await shot('31-video.png');
});

test('the bar over other programs says how long it has run and stops it', async () => {
  test.skip(process.platform === 'win32', 'the shell opens the bar there: the real screen\'s test presses it');
  await start();
  await shell().goto(`${LOCAL_URL}?view=recorder-bar`);
  await shell().setViewportSize({ width: 330, height: 64 });
  await expect(shell().getByRole('button', { name: 'Stop' })).toBeVisible({ timeout: 15_000 });
  await shot('40-bar.png');
});

test('a screenshot is marked up, a word is hidden, and the picture kept has the marks in it', async () => {
  await start();
  await bar('Screenshot').first().click();
  await shot('10-choose-shot.png');
  await choose().getByRole('button', { name: 'Take it' }).click();
  const canvas = view().locator('.rec-shot canvas');
  await expect(canvas).toBeVisible({ timeout: 15_000 });
  const [name] = kept();
  const drag = async (x: number, y: number, x2: number, y2: number) => {
    const b = (await canvas.boundingBox())!;
    await shell().mouse.move(b.x + x * b.width, b.y + y * b.height);
    await shell().mouse.down();
    await shell().mouse.move(b.x + ((x + x2) / 2) * b.width, b.y + ((y + y2) / 2) * b.height);
    await shell().mouse.move(b.x + x2 * b.width, b.y + y2 * b.height);
    await shell().mouse.up();
  };
  await bar('Arrow').click();
  await drag(0.62, 0.6, 0.79, 0.8);
  await bar('Hide').click();
  await drag(0.29, 0.25, 0.42, 0.29);
  await shot('11-marked.png');
  await expect.poll(() => fs.existsSync(path.join(userData, 'workspace', 'recordings', name!, 'Marked up.png')), { timeout: 10_000 }).toBe(true);
  await view().getByRole('radio', { name: 'Sunset' }).click();
  await shot('12-background.png');
  await view().getByRole('button', { name: 'A slide' }).click();
  await expect.poll(() => fs.existsSync(path.join(userData, 'workspace', 'slides')) && fs.readdirSync(path.join(userData, 'workspace', 'slides'), { recursive: true }).some((f) => /\.png$/.test(String(f))), { timeout: 20_000 }).toBe(true);
  await shot('13-slide.png');
});

const seen = <T>(what: 'calls' | 'bar') => shell().evaluate((k) => (window as unknown as { recorderSeen: Record<string, unknown> }).recorderSeen[k], what) as Promise<T>;
const scrollTo = async (to: number, step = 60) => {
  await shell().evaluate(async ([end, by]) => {
    const s = (window as unknown as { recorderSeen: { scroll: number } }).recorderSeen;
    while (s.scroll < end!) { s.scroll = Math.min(end!, s.scroll + by!); await new Promise((r) => { setTimeout(r, 70); }); }
  }, [to, step]);
};
const useIn = (name: string) => view().locator('.rec-use').getByRole('button', { name, exact: true });
const madeIn = (app: string, what: RegExp) => { const at = path.join(userData, 'workspace', app); return fs.existsSync(at) && fs.readdirSync(at, { recursive: true }).some((f) => what.test(String(f))); };
const back = async () => { await shell().keyboard.press('Control+k'); await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Recorder'); await shell().keyboard.press('Enter'); await expect(view()).toBeVisible({ timeout: 15_000 }); };

test('a long page is scrolled by the person and becomes one picture, which goes into a document and Photo', async () => {
  await start();
  await bar('Screenshot').first().click();
  await choose().getByRole('radio', { name: 'Long page' }).click();
  await choose().getByRole('button', { name: /Spring orders/ }).click();
  await shot('60-long-choose.png');
  await choose().getByRole('button', { name: 'Start' }).click();
  await expect(view().getByText('Scroll down slowly')).toBeVisible({ timeout: 10_000 });
  // The bar with Done is up, and the mouse is not listened to.
  expect(await seen<string[]>('calls')).toContain('begin window:42:0 without presses');
  await scrollTo(1240);
  await expect(view().getByText(/screens long/)).toHaveText('3.0 screens long', { timeout: 10_000 });
  expect(await seen('bar')).toMatchObject({ page: { screens: 3, lost: false } });
  await shot('61-long-running.png');
  // Too far at once: said, and left out until it is scrolled back.
  await shell().evaluate(() => { (window as unknown as { recorderSeen: { scroll: number } }).recorderSeen.scroll = 2100; });
  await expect(view().getByText('Too fast. Scroll back a little')).toBeVisible({ timeout: 10_000 });
  await shell().evaluate(() => { (window as unknown as { recorderSeen: { scroll: number } }).recorderSeen.scroll = 1400; });
  await expect(view().getByText('3.3 screens long')).toBeVisible({ timeout: 10_000 });
  await view().getByRole('button', { name: 'Done' }).click();
  const canvas = view().locator('.rec-shot canvas');
  await expect(canvas).toBeVisible({ timeout: 15_000 });
  expect(await canvas.evaluate((c: HTMLCanvasElement) => [c.width, c.height])).toEqual([1100, 620 + 1400]);
  expect(await seen<string[]>('calls')).toEqual(expect.arrayContaining(['end', 'forward']));
  // It is shown wide enough to read, and scrolls.
  expect((await canvas.boundingBox())!.width).toBeGreaterThan(500);
  await shot('62-long.png');
  await canvas.evaluate((c) => { c.closest('.rec-stage')!.scrollTop = 1e6; });
  await shot('63-long-end.png');
  const [name] = kept();
  expect(name).toMatch(/^Long page/);
  await useIn('A document').click();
  await expect.poll(() => madeIn('documents', /\.png$/) || madeIn('docs', /\.png$/), { timeout: 20_000 }).toBe(true);
  await expect(shell().locator('.note-figure img').first()).toBeVisible({ timeout: 15_000 });
  await shot('64-long-document.png');
  await back();
  await useIn('Photo').click();
  await expect.poll(() => madeIn('photos', /Screenshots.+\.png$/), { timeout: 20_000 }).toBe(true);
  await shot('65-long-photo.png');
});

test('two screenshots are compared, what changed is outlined, and one is pinned', async () => {
  await start();
  const take = async () => { await bar('Screenshot').first().click(); await choose().getByRole('radio', { name: 'Screen' }).click(); await choose().getByRole('button', { name: 'Take it' }).click(); await expect(view().locator('.rec-shot canvas')).toBeVisible({ timeout: 15_000 }); };
  await take();
  const first = kept()[0]!;
  // The second one has a mark on it, so the two differ there.
  await take();
  await expect.poll(() => kept().length).toBe(2);
  const canvas = view().locator('.rec-shot canvas'), b = (await canvas.boundingBox())!;
  await bar('Hide').click();
  await shell().mouse.move(b.x + b.width * 0.29, b.y + b.height * 0.23); await shell().mouse.down();
  await shell().mouse.move(b.x + b.width * 0.4, b.y + b.height * 0.27); await shell().mouse.move(b.x + b.width * 0.45, b.y + b.height * 0.3); await shell().mouse.up();
  await bar('Pin on top').click();
  await expect.poll(async () => (await seen<string[]>('calls')).filter((c) => c.startsWith('pin ')).length).toBe(1);
  // What was drawn a moment before is in what is pinned.
  const second = kept().find((n) => n !== first)!;
  expect(fs.existsSync(path.join(userData, 'workspace', 'recordings', second, 'Marked up.png'))).toBe(true);
  // The magnifier shows while a crop is chosen.
  await bar('Crop').click();
  await shell().mouse.move(b.x + b.width * 0.8, b.y + b.height * 0.8);
  await expect(view().locator('.rec-loupe')).toBeVisible();
  await shot('70-magnifier.png');
  await shell().keyboard.press('Escape');
  await shell().getByRole('complementary', { name: 'Recorder' }).getByRole('button', { name: /^Everything/ }).click();
  await view().getByRole('listitem').first().getByRole('button').click({ button: 'right' });
  await shell().getByRole('menuitem', { name: 'Compare with…' }).click();
  await shot('71-compare-choose.png');
  await choose().getByRole('listitem').first().getByRole('button').click();
  await expect(view().getByText('1 place differs')).toBeVisible({ timeout: 15_000 });
  await shot('72-compare.png');
  await shell().emulateMedia({ colorScheme: 'dark' });
  await shot('72-compare-dark.png');
  await shell().emulateMedia({ colorScheme: 'light' });
  const edge = view().getByRole('slider');
  await edge.focus();
  await shell().keyboard.press('Shift+ArrowLeft');
  await expect(edge).toHaveAttribute('aria-valuenow', '40');
  await view().getByRole('radio', { name: 'Side by side' }).click();
  await shot('73-beside.png');
  await view().getByRole('button', { name: 'Keep side by side' }).click();
  await expect.poll(() => kept().length, { timeout: 15_000 }).toBe(3);
  await expect.poll(() => view().locator('.rec-shot canvas').evaluate((c: HTMLCanvasElement) => c.width)).toBeGreaterThan(2560);
  await shot('74-kept.png');
});

test('a pinned screenshot shows its picture and its own three buttons', async () => {
  test.skip(process.platform === 'win32', 'the shell opens the window there');
  await start();
  // The window's own half answers with a picture, as the shell does.
  await shell().addInitScript(() => {
    let mobius: typeof window.mobius;
    Object.defineProperty(window, 'mobius', { configurable: true, get: () => mobius, set: (m: typeof window.mobius) => {
      const c = document.createElement('canvas'), g = c.getContext('2d')!;
      c.width = 640; c.height = 360;
      g.fillStyle = '#e8ebf4'; g.fillRect(0, 0, 640, 360);
      g.fillStyle = '#2f3341'; g.font = '600 32px Inter, sans-serif'; g.fillText('Spring orders', 60, 90);
      mobius = m;
      Object.assign(m.recording!, { pinned: () => Promise.resolve({ name: 'Spring orders', picture: c.toDataURL() }) });
    } });
  });
  await shell().goto(`${LOCAL_URL}?view=recorder-pin`);
  for (const name of ['Smaller', 'Bigger', 'Close']) await expect(shell().getByRole('button', { name })).toBeAttached({ timeout: 15_000 });
  await expect(shell().getByRole('img', { name: 'Spring orders' })).toBeVisible();
  await shell().setViewportSize({ width: 640, height: 360 });
  await shell().mouse.move(300, 200);
  await shot('80-pin.png');
});

test('only a part of the screen, a voice, and everything in the library by day', async () => {
  await start();
  await bar('Screenshot').first().click();
  await choose().getByRole('radio', { name: 'Part' }).click();
  await choose().getByRole('button', { name: 'Choose the part' }).click();
  const whole = shell().getByRole('group', { name: /Drag over the part you want/ });
  await expect(whole).toBeVisible({ timeout: 15_000 });
  const b = (await whole.boundingBox())!;
  await shell().mouse.move(b.x + b.width * 0.28, b.y + b.height * 0.1);
  await shell().mouse.down();
  await shell().mouse.move(b.x + b.width * 0.6, b.y + b.height * 0.5);
  await shell().mouse.move(b.x + b.width * 0.78, b.y + b.height * 0.7);
  await shell().mouse.up();
  await expect(shell().locator('.rec-loupe')).toBeVisible();
  // The arrows move the corner by a point of the picture.
  const wide = Number((await shell().locator('.rec-part-box span').innerText()).split(' ')[0]);
  await shell().keyboard.press('ArrowRight');
  await expect(shell().locator('.rec-part-box span')).toHaveText(new RegExp(`^${wide + 1} `));
  await shot('20-part.png');
  await shell().getByRole('button', { name: 'Keep this part' }).click();
  await expect(view().locator('.rec-shot canvas')).toBeVisible({ timeout: 15_000 });
  await bar('Back to Recorder').click();
  await pick('Voice');
  await row().getByRole('button', { name: 'Record', exact: true }).click();
  await expect(view().getByText('Recording your voice')).toBeVisible({ timeout: 10_000 });
  await shell().waitForTimeout(5000);
  await shot('21-voice-running.png');
  await view().getByRole('button', { name: 'Stop' }).click();
  await expect(view().getByRole('button', { name: 'Write down the words' })).toBeVisible({ timeout: 20_000 });
  await shot('22-voice.png');
  // Without its pauses it is shorter, in what is sent on too.
  await view().getByRole('switch', { name: 'Pauses cut' }).click();
  await expect(view().getByText(/pauses?, \d/)).toBeVisible({ timeout: 20_000 });
  await bar('Save the film as a file').click();
  await expect.poll(() => { const at = path.join(userData, 'workspace', 'recordings', kept().find((n) => n.startsWith('Voice'))!, 'Exports'); return fs.existsSync(at) ? fs.readdirSync(at).length : 0; }, { timeout: 30_000 }).toBe(1);
  expect(kept()).toHaveLength(2);
  await shell().getByRole('complementary', { name: 'Recorder' }).getByRole('button', { name: /^Everything/ }).click();
  await expect(view().getByRole('region', { name: 'Today' }).getByRole('listitem')).toHaveCount(2);
  await shot('23-library.png');
  // Moved to the Trash from its menu, also while the folder of the saved film is open, as Explorer has it after saving.
  const open = fs.watch(path.join(userData, 'workspace', 'recordings', kept().find((n) => n.startsWith('Voice'))!, 'Exports')).on('error', () => undefined);
  await view().getByRole('listitem').first().getByRole('button').click({ button: 'right' });
  await shell().getByRole('menuitem', { name: 'Move to Trash' }).click();
  await expect(view().locator('.rec-toast')).toHaveText(/is in the Trash/, { timeout: 10_000 });
  await expect.poll(() => kept().map((n) => [n, fs.readdirSync(path.join(userData, 'workspace', 'recordings', n))])).toHaveLength(1);
  open.close();
});

test('with the Desk on: what is recorded is shown and chosen in one row, and nothing opens before it is pressed', async () => {
  await start(false, true);
  // What is opened is noted: a camera, a microphone, or a close look at the screen.
  await shell().evaluate(() => {
    const media = navigator.mediaDevices, plain = media.getUserMedia.bind(media), opened: string[] = [];
    (window as unknown as { opened: string[] }).opened = opened;
    media.getUserMedia = (ask) => { opened.push(typeof ask?.video === 'object' && 'mandatory' in ask.video ? 'screen' : ask?.video ? 'camera' : 'mic'); return plain(ask); };
  });
  const opened = () => shell().evaluate(() => (window as unknown as { opened: string[] }).opened);
  const row = view().getByRole('toolbar', { name: 'What is recorded' });
  await expect(view().getByRole('button', { name: /Screen 1, as it is now/ })).toBeVisible();
  await expect(view().getByText('What you record is kept here, on this computer.')).toBeVisible();
  await expect(row.getByRole('button', { name: 'Voice' })).toHaveAttribute('aria-pressed', 'true');
  await shot('d1-first.png');
  expect(await opened()).toEqual([]);
  // Nor are they looked for: that alone starts the window's video and sound services.
  const listed = () => shell().evaluate(() => (window as unknown as { listed: number }).listed);
  expect(await listed()).toBe(0);
  await row.getByRole('button', { name: 'Camera' }).click();
  await expect.poll(listed).toBeGreaterThan(0);
  await expect.poll(opened).toEqual(['camera']);
  await expect(view().getByLabel('What the camera sees')).toBeVisible();
  // The microphone was on already: off and on again opens it, to show how loud it is.
  await row.getByRole('button', { name: 'Voice' }).click();
  await row.getByRole('button', { name: 'Voice' }).click();
  await expect.poll(opened).toEqual(['camera', 'mic']);
  await row.getByRole('button', { name: /^What to record/ }).click();
  await shell().getByRole('radio', { name: 'Window' }).click();
  await shell().waitForTimeout(300);
  await shot('d2-choose.png');
  await expect(shell().getByRole('combobox', { name: 'Which microphone' })).toBeVisible();
  await shell().getByRole('button', { name: /Spring orders/ }).click();
  await expect.poll(opened).toEqual(['camera', 'mic', 'screen']);
  await expect(row.getByRole('button', { name: /What to record: .*Spring orders/ })).toBeVisible();
  await shell().waitForTimeout(400);
  await shot('d3-ready.png');
  await row.getByRole('button', { name: 'Record', exact: true }).click();
  const pill = view().getByRole('group', { name: 'Recording' });
  await expect(pill.getByRole('timer')).toContainText('0:0', { timeout: 10_000 });
  await shell().waitForTimeout(3500);
  await shot('d4-recording.png');
  // Begun again: the first goes to the Trash, and the clock starts from nothing.
  await pill.getByRole('button', { name: 'Start again' }).click();
  await expect(pill.getByRole('timer')).toHaveText('0:01', { timeout: 20_000 });
  expect(kept()).toHaveLength(1);
  await shell().waitForTimeout(2500);
  await shell().emulateMedia({ colorScheme: 'dark' });
  await shot('d4-recording-dark.png');
  await shell().emulateMedia({ colorScheme: 'light' });
  await pill.getByRole('button', { name: 'Stop' }).click();
  await expect(shell().getByRole('complementary', { name: 'The finished film' })).toBeVisible({ timeout: 20_000 });
  await shot('d5-film.png');
  expect(aboutOf(kept()[0]!)).toMatchObject({ kind: 'screen', camera: true, sound: true });
  // Back is Recorder's own page first, where neither is open again until it is pressed.
  const before = (await opened()).length;
  await bar('Back to Recorder').click();
  await expect(view().getByRole('list', { name: 'Your recordings' }).getByRole('listitem')).toHaveCount(1);
  await expect(view().getByRole('button', { name: 'See your camera' })).toBeVisible();
  expect(await opened()).toHaveLength(before);
  // One plugged in now is not looked for either: nobody is choosing.
  const looked = await listed();
  await shell().evaluate(() => { navigator.mediaDevices.dispatchEvent(new Event('devicechange')); });
  await shell().waitForTimeout(300);
  expect(await listed()).toBe(looked);
  // A voice, then a screenshot from the bar.
  await row.getByRole('button', { name: /^What to record/ }).click();
  await shell().getByRole('radio', { name: 'Voice' }).click();
  await shell().keyboard.press('Escape');
  await view().getByRole('button', { name: 'Hear your microphone' }).click();
  await shell().waitForTimeout(700);
  await shot('d6-voice.png');
  await row.getByRole('button', { name: 'Record', exact: true }).click();
  await expect(view().getByText('Recording your voice')).toBeVisible({ timeout: 10_000 });
  await shell().waitForTimeout(3000);
  await pill.getByRole('button', { name: 'Stop' }).click();
  await expect(view().getByRole('button', { name: 'Write down the words' })).toBeVisible({ timeout: 20_000 });
  await bar('Screenshot').click();
  await choose().getByRole('button', { name: 'Take it' }).click();
  await expect(view().locator('.rec-shot canvas')).toBeVisible({ timeout: 15_000 });
  // What draws the marks is at the foot.
  await expect(view().getByRole('toolbar', { name: 'Mark it up' }).getByRole('button', { name: 'Arrow' })).toBeVisible();
  await shot('d7-screenshot.png');
  await bar('Back to Recorder').click();
  await expect(view().getByRole('list', { name: 'Your recordings' }).getByRole('listitem')).toHaveCount(3);
  await row.getByRole('button', { name: /^What to record/ }).click();
  await shell().getByRole('radio', { name: 'Screen' }).click();
  await shell().getByRole('button', { name: /Screen 1 1280/ }).click();
  await shell().waitForTimeout(600);
  await shot('d8-home.png');
  await shell().emulateMedia({ colorScheme: 'dark' });
  await shot('d8-home-dark.png');
  await shell().emulateMedia({ colorScheme: 'light' });
  const size = shell().viewportSize();
  for (const width of [1000, 720]) { await shell().setViewportSize({ width, height: 720 }); await shot(`d9-${width}.png`); }
  if (size) await shell().setViewportSize(size);
  // Everything by day is under the name, with a step back of its own.
  await shell().getByRole('button', { name: 'File: Recorder' }).click();
  await shot('d10-name.png');
  await shell().getByRole('menuitem', { name: 'Recordings by day' }).click();
  await expect(view().getByRole('region', { name: 'Today' }).getByRole('listitem')).toHaveCount(3);
  await shot('d11-all.png');
  await bar('Back to Recorder').click();
  await expect(row).toBeVisible();
});

test('with the Desk on, a Windows computer’s real screen is recorded from the page', async () => {
  test.skip(process.platform !== 'win32', 'recording a screen needs Windows');
  await start(true, true);
  const row = view().getByRole('toolbar', { name: 'What is recorded' });
  await expect(view().getByRole('button', { name: /as it is now. Look again/ })).toBeVisible({ timeout: 20_000 });
  for (const name of ['Camera', 'Voice', 'Computer sound']) if (await row.getByRole('button', { name }).getAttribute('aria-pressed') === 'true') await row.getByRole('button', { name }).click();
  // A close look, by the person's press: a picture taken by the window itself.
  await view().getByRole('button', { name: /Look again/ }).click();
  await expect.poll(() => view().locator('.rec-look-at img').evaluate((i: HTMLImageElement) => i.naturalWidth), { timeout: 20_000 }).toBeGreaterThan(600);
  await shot('d50-real.png');
  await row.getByRole('button', { name: 'Record', exact: true }).click();
  const pill = view().getByRole('group', { name: 'Recording' });
  await expect(pill.getByRole('timer')).toHaveText(/0:0[4-9]/, { timeout: 30_000 });
  await pill.getByRole('button', { name: 'Stop' }).evaluate((b: HTMLElement) => b.click());
  await expect.poll(() => kept().map((n) => Number(aboutOf(n).seconds ?? 0) > 3), { timeout: 30_000 }).toEqual([true]);
});

test('the real screen of a Windows computer is recorded, and only when it is asked for', async () => {
  test.skip(process.platform !== 'win32', 'recording a screen needs Windows');
  await start(true);
  // Without the person's press the window may not see the screen.
  const refused = await shell().evaluate(() => navigator.mediaDevices.getUserMedia({ video: { mandatory: { chromeMediaSource: 'desktop', chromeMediaSourceId: 'screen:0:0' } } } as unknown as MediaStreamConstraints).then((s) => { s.getTracks().forEach((t) => t.stop()); return 'seen'; }, () => 'refused'));
  expect(refused).toBe('refused');
  await expect(view().getByRole('button', { name: /as it is now. Look again/ })).toBeVisible({ timeout: 20_000 });
  await shot('50-real-choose.png');
  for (const name of ['Camera', 'Voice', 'Computer sound']) if (await row().getByRole('button', { name }).getAttribute('aria-pressed') === 'true') await row().getByRole('button', { name }).click();
  await row().getByRole('button', { name: 'Record', exact: true }).click();
  // The bar opens over other programs and its clock runs. When it does not come, what Recorder says is in the failure.
  const bars = async () => { for (const page of await otherWindows(mobius!.app)) if (await page.locator('.rec-bar').count()) return page; return null; };
  await expect.poll(async () => ((await bars()) ? 'the bar' : `no bar: ${await view().innerText()}`), { timeout: 20_000 }).toBe('the bar');
  const over = (await bars())!;
  await expect(over.getByRole('timer', { name: 'Recording' })).toHaveText(/0:0[4-9]/, { timeout: 20_000 });
  await over.evaluate(() => document.querySelector<HTMLButtonElement>('.rec-bar [data-stop]')!.click());
  await expect.poll(() => kept().map((n) => Number(aboutOf(n).seconds ?? 0)), { timeout: 30_000 }).toHaveLength(1);
  await expect.poll(() => Number(aboutOf(kept()[0]!).seconds ?? 0), { timeout: 30_000 }).toBeGreaterThan(3);
  const film = view().getByRole('img', { name: 'The finished film' });
  await expect.poll(() => film.evaluate((c: HTMLCanvasElement) => c.width), { timeout: 20_000 }).toBeGreaterThan(600);
  await shot('51-real-film.png');
  // The bar went with the recording.
  await expect.poll(bars).toBeNull();
});
