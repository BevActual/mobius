import { expect, test, type Locator } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { launch, resizeWindow, runTool, startFixture, type Fixture, type Launched, removeTestData } from '../../harness';
import { BARS, ROUGH } from '../../video-fixture';
import { startModel, type ModelFixture } from '../../model-fixture';

/* Pictures in a film: dropped on the timeline, shown as shots, and what their titles look like over them. */

let fixture: Fixture;
let model: ModelFixture | undefined;
let mobius: Launched | undefined;
let userData: string;
test.beforeEach(async () => {
  fixture = await startFixture();
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-video-'));
  fs.mkdirSync(project(), { recursive: true });
  fs.writeFileSync(path.join(project(), 'terrace.webm'), BARS);
  fs.writeFileSync(path.join(project(), 'sunset.webm'), BARS);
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
function project() { return path.join(userData, 'workspace', 'video', 'Offsite recap'); }
const cutFile = () => path.join(project(), 'cut.json');
const saved = () => JSON.parse(fs.readFileSync(cutFile(), 'utf8')) as typeof ROUGH;
const footage = (): Locator => shell().getByRole('region', { name: 'Footage' });
const timeline = (): Locator => shell().getByRole('listbox', { name: 'Timeline' });

/** The film's own settings, all in one card, found under the film's name. */
const filmSettings = () => runTool(shell(), 'Film settings');
/** One page of the chosen shot's card, Cut, Look, Titles or Sound; with no shot chosen, the film's own settings, which has them all. */
async function videoPart(name: string): Promise<void> {
  const parts = card().getByRole('group', { name: 'More for this shot' }), back = card().getByRole('button', { name: 'Back to the shot' });
  if (!(await parts.or(back).first().isVisible())) { await filmSettings(); return; }
  if (await back.isVisible()) await back.click();
  await parts.getByRole('button', { name, exact: true }).click();
}

const card = () => shell().getByRole('complementary', { name: 'Inspector' });

async function clipsHere(files: Record<string, Buffer>): Promise<void> {
  await shell().evaluate((all) => {
    const real = window.fetch.bind(window);
    window.fetch = (input, init) => {
      const address = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url, name = decodeURIComponent(address.split('/').pop() ?? '');
      if (!address.startsWith('media:') || !all[name]) return real(input, init);
      return Promise.resolve(new Response(Uint8Array.from(atob(all[name]!), (c) => c.charCodeAt(0)), { headers: { 'content-type': name.endsWith('.png') ? 'image/png' : 'video/webm' } }));
    };
  }, Object.fromEntries(Object.entries(files).map(([k, v]) => [k, v.toString('base64')])));
}
async function start(clips?: Record<string, Buffer>): Promise<void> {
  model = await startModel([]);
  mobius = await launch(fixture.origin + '/', { userData, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
  // Room for the whole toolbar, as on a laptop; a narrow window moves controls into the ⋯ menu.
  await resizeWindow(mobius.app, 1440, 900);
  await expect(shell().getByRole('textbox', { name: 'Message Mobius' })).toBeEnabled({ timeout: 15_000 });
  if (clips) await clipsHere(clips);
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Video');
  await shell().keyboard.press('Enter');
  await expect(footage()).toBeVisible();
}

/** A picture of one grey, 1600 × 900, or with black stripes down it. */
function picture(grey: number, striped = false): Buffer {
  const part = (kind: string, body: Buffer) => { const head = Buffer.alloc(4), crc = Buffer.alloc(4), named = Buffer.concat([Buffer.from(kind), body]); head.writeUInt32BE(body.length); crc.writeUInt32BE(zlib.crc32(named)); return Buffer.concat([head, named, crc]); };
  const size = Buffer.alloc(13);
  size.writeUInt32BE(1600, 0); size.writeUInt32BE(900, 4); size[8] = 8;
  const rows = Buffer.alloc(900 * 1601, grey);
  for (let y = 0; y < 900; y++) { rows[y * 1601] = 0; if (striped) for (let x = 0; x < 1600; x += 200) rows.fill(0, y * 1601 + 1 + x, y * 1601 + 41 + x); }
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), part('IHDR', size), part('IDAT', zlib.deflateSync(rows)), part('IEND', Buffer.alloc(0))]);
}
/** Files let go over `onto`, `at` of the way across it. */
const drop = (onto: Locator, files: Record<string, Buffer>, at: number) => onto.evaluate((el, { files, at }) => {
  const data = new DataTransfer();
  for (const [name, bytes] of Object.entries(files)) data.items.add(new File([Uint8Array.from(atob(bytes), (c) => c.charCodeAt(0))], name));
  const box = el.getBoundingClientRect(), where = { dataTransfer: data, bubbles: true, cancelable: true, clientX: box.left + box.width * at, clientY: box.top + box.height / 2 };
  for (const type of ['dragover', 'drop']) el.dispatchEvent(new DragEvent(type, where));
}, { files: Object.fromEntries(Object.entries(files).map(([k, v]) => [k, v.toString('base64')])), at });

test('a picture dropped on the timeline is a shot where it was dropped, its title dark on a light picture, in the viewer and in the film made, which can be used elsewhere at once', async () => {
  fs.writeFileSync(cutFile(), JSON.stringify({ version: 1, shots: [{ id: 'c1', card: '#1d2b53', in: 0, out: 0.6, title: 'One' }, { id: 'c2', card: '#1d2b53', in: 0, out: 0.6, title: 'Two' }] }));
  const terrace = picture(242);
  await start({ 'terrace.png': terrace });
  const shots = () => saved().shots as unknown as Record<string, unknown>[];
  await expect(timeline().getByRole('option')).toHaveCount(2);
  // Between the two; a file a film can't have is named.
  await drop(timeline().getByRole('option').nth(1), { 'terrace.png': terrace, 'plan.docx': Buffer.from('x') }, 0.1);
  await expect.poll(() => shots().map((s) => s.clip ?? s.card)).toEqual(['#1d2b53', 'terrace.png', '#1d2b53']);
  expect(shots()[1]).toEqual({ id: 's3', clip: 'terrace.png', in: 0, out: 5 });
  await expect(shell().getByRole('alert').filter({ hasText: 'plan.docx can’t go in a film' })).toBeVisible();
  // Chosen, it has a length and looks, and nothing to hear.
  await timeline().getByRole('option', { name: 'Shot 2: terrace.png, 0:05.0' }).click();
  await expect(shell().getByRole('img', { name: 'terrace.png' })).toBeVisible();
  await expect(shell().getByLabel('Viewer')).toBeHidden();
  await expect(card().getByRole('slider', { name: 'Volume' })).toHaveCount(0);
  const length = card().getByRole('textbox', { name: 'Shows for' });
  await length.fill('1');
  await length.press('Enter');
  await videoPart('Titles');
  await card().getByRole('textbox', { name: 'Title', exact: true }).fill('The terrace');
  await expect.poll(() => shots()[1]).toEqual({ id: 's3', clip: 'terrace.png', in: 0, out: 1, title: 'The terrace' });
  /** How light and how dark what is drawn for the title is: its words, and nothing behind them. */
  await expect.poll(() => shell().locator('.video-frame canvas.video-over').first().evaluate((el) => {
    const c = el as HTMLCanvasElement, { data } = c.getContext('2d')!.getImageData(0, 0, c.width, c.height);
    let dark = 0;
    for (let i = 0; i < data.length; i += 4) if (data[i + 3]! > 250 && data[i]! < 40) dark++;
    return dark > 100;
  })).toBe(true);
  if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(400); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'video-picture.png') }); }
  // A new title card with nothing chosen goes where the playhead is: at the front, at 0:00.
  await shell().keyboard.press('Escape');
  await shell().keyboard.press('Escape');
  await timeline().getByRole('option').first().click();
  await shell().keyboard.press('Escape');
  await shell().keyboard.press('t');
  await expect.poll(() => shots().map((s) => s.title)).toEqual(['Title', 'One', 'The terrace', 'Two']);
  // The film has the picture, as light as it is, with dark words on it.
  // Made as WebM: a computer without a graphics card, as Windows CI is, can't play an MP4 back in the window.
  await shell().evaluate(() => {
    const real = MediaRecorder.isTypeSupported.bind(MediaRecorder);
    MediaRecorder.isTypeSupported = (mime: string) => !mime.startsWith('video/mp4') && real(mime);
    (window as unknown as { mobius: Record<string, unknown> }).mobius.mp4 = undefined;
  });
  await shell().getByRole('button', { name: 'Export', exact: true }).click();
  const done = shell().getByRole('status').filter({ hasText: 'Saved the film as' });
  await expect(done).toBeVisible({ timeout: 40_000 });
  const made = fs.readdirSync(path.join(project(), 'Exports'))[0]!;
  const seen = await shell().evaluate(async (bytes) => {
    const v = document.createElement('video'), c = document.createElement('canvas');
    v.muted = true;
    v.src = URL.createObjectURL(new Blob([Uint8Array.from(atob(bytes), (x) => x.charCodeAt(0))]));
    await new Promise((ok, no) => { v.onloadeddata = ok; v.onerror = no; });
    v.currentTime = 4.1;
    await new Promise((ok) => { v.onseeked = ok; });
    c.width = v.videoWidth; c.height = v.videoHeight;
    const g = c.getContext('2d')!;
    g.drawImage(v, 0, 0);
    const { data } = g.getImageData(0, 0, c.width, c.height);
    let dark = 0;
    for (let i = 0; i < data.length; i += 4) if (data[i]! < 60) dark++;
    return { corner: data[0]!, dark: dark / (data.length / 4) };
  }, fs.readFileSync(path.join(project(), 'Exports', made)).toString('base64'));
  expect(seen.corner).toBeGreaterThan(225);
  expect(seen.dark).toBeGreaterThan(0.002);
  expect(seen.dark).toBeLessThan(0.1);
  if (process.env.MOBIUS_SCREENS) await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'video-saved.png') });
  // And it goes on from here.
  await expect(done.getByRole('button', { name: 'Email…' })).toBeVisible();
  await done.getByRole('button', { name: 'Use in…' }).click();
  const into = shell().getByRole('dialog', { name: 'Use “Offsite recap” in' });
  // Never into itself.
  await expect(into.getByRole('button', { name: 'A new note' })).toBeVisible();
  await expect(into.getByText('Nothing it can go in yet')).toBeVisible();
  await into.getByRole('button', { name: 'A new note' }).click();
  await expect(into).toHaveCount(0, { timeout: 15_000 });
  await expect(shell().getByRole('region', { name: 'Notes' }).or(shell().locator('.note-page, .notes-page')).first()).toBeVisible();
});

test('a title over a picture with dark and light in it stands on a soft plate', async () => {
  fs.writeFileSync(path.join(project(), 'stripes.png'), picture(242, true));
  fs.writeFileSync(path.join(project(), 'plain.png'), picture(242));
  fs.writeFileSync(cutFile(), JSON.stringify({ version: 1, shots: [{ id: 's1', clip: 'stripes.png', in: 0, out: 2, title: 'After: written and kept' }, { id: 's2', clip: 'plain.png', in: 0, out: 2, title: 'Plain' }] }));
  await start({ 'stripes.png': picture(242, true), 'plain.png': picture(242) });
  const plated = () => shell().locator('.video-frame canvas.video-over').first().evaluate((el) => {
    const c = el as HTMLCanvasElement, { data } = c.getContext('2d')!.getImageData(0, 0, c.width, c.height);
    let light = 0;
    for (let i = 0; i < data.length; i += 4) if (data[i + 3]! > 195 && data[i]! > 240) light++;
    return light / (data.length / 4) > 0.03;
  });
  await expect.poll(plated).toBe(true);
  if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(400); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'video-plate.png') }); }
  await timeline().getByRole('option', { name: /^Shot 2/ }).click();
  await expect(shell().getByRole('img', { name: 'plain.png' })).toBeVisible();
  await expect.poll(plated).toBe(false);
});

test('an empty film starts with a title card, a file from this computer or work kept in Mobius', async () => {
  await start();
  const first = shell().locator('.video-start');
  await expect(first.getByRole('button')).toHaveText(['Title card', 'From this computer…', 'From Mobius…']);
  if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(400); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'video-start.png') }); }
  // Dropped on the picture, or chosen, a file is in the film and not only with the footage.
  await shell().getByLabel('Clips to add').setInputFiles({ name: 'voice.wav', mimeType: 'audio/wav', buffer: Buffer.alloc(64) });
  await expect.poll(() => fs.existsSync(cutFile()) && (JSON.parse(fs.readFileSync(cutFile(), 'utf8')) as { sounds?: { clip: string; at: number }[] }).sounds?.map((a) => [a.clip, a.at])).toEqual([['voice.wav', 0]]);
  await drop(shell().locator('.video-screen'), { 'logo.png': picture(40) }, 0.5);
  await expect(timeline().getByRole('option', { name: 'Shot 1: logo.png, 0:05.0' })).toBeVisible();
  await expect(first).toHaveCount(0);
});
