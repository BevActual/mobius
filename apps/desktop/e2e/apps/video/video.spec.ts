import { expect, test, type Locator } from '@playwright/test';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { deskFrom, graphicsCardEncoder, launch, resizeWindow, runTool, startFixture, type Fixture, type Launched, removeTestData } from '../../harness';
import { BARS, ROUGH } from '../../video-fixture';
import { callsTool, says, startModel, type ModelFixture, type ModelReply } from '../../model-fixture';
import { webmSeconds } from '../../../src/common/media/webm-length';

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

async function start(replies: ModelReply[] = [], options: Parameters<typeof startModel>[1] = {}, clips?: Record<string, Buffer>, before?: (() => Promise<void>) | null, env: Record<string, string> = {}): Promise<void> {
  model = await startModel(replies, options);
  mobius = await launch(fixture.origin + '/', { userData, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model', ...env } });
  // Room for the whole toolbar, as on a laptop; a narrow window moves controls into the ⋯ menu.
  await resizeWindow(mobius.app, 1440, 900);
  await expect(shell().getByRole('textbox', { name: 'Message Mobius' })).toBeEnabled({ timeout: 15_000 });
  if (clips) await clipsHere(clips);
  await before?.();
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Video');
  await shell().keyboard.press('Enter');
  await expect(footage()).toBeVisible();
}

test('clips are played through the media address, added to the cut as shots, trimmed and titled', { tag: '@shell', annotation: { type: 'needs the shell', description: "clips play through the shell's media address" } }, async () => {
  await start();
  // The player reads each clip's length from the file.
  await expect(footage().getByRole('listitem').filter({ hasText: 'terrace.webm' })).toContainText('0:05.0');
  await footage().getByRole('button', { name: 'Add terrace.webm to the cut' }).click();
  await footage().getByRole('button', { name: 'Add sunset.webm to the cut' }).click();
  await expect.poll(() => fs.existsSync(cutFile()) && saved().shots.map((s) => [s.clip, s.in, s.out])).toEqual([['terrace.webm', 0, 5], ['sunset.webm', 0, 5]]);

  await timeline().getByRole('option', { name: /^Shot 2: sunset\.webm/ }).click();
  const shot = shell().getByRole('region', { name: 'Shot' });
  // In and Out are on the card's Cut page. They read as timecode, and take it or plain seconds.
  await videoPart('Cut');
  await expect(shot.getByRole('textbox', { name: 'Out' })).toHaveValue('0:05.0');
  await shot.getByRole('textbox', { name: 'Out' }).fill('2.5');
  await shot.getByRole('textbox', { name: 'Out' }).press('Enter');
  await expect(shot.getByRole('textbox', { name: 'Out' })).toHaveValue('0:02.5');
  await videoPart('Titles');
  await shot.getByRole('textbox', { name: 'Title' }).fill('Sunset');
  await videoPart('Cut');
  await shot.getByRole('button', { name: 'Earlier' }).click();
  await expect.poll(() => saved().shots.map((s) => [s.clip, s.out, (s as { title?: string }).title ?? ''])).toEqual([['sunset.webm', 2.5, 'Sunset'], ['terrace.webm', 5, '']]);
  await expect(shell().getByLabel('Length', { exact: true })).toHaveText('0:07.5');

  const before = await shell().getByLabel('Time', { exact: true }).textContent();
  await shell().getByRole('toolbar', { name: 'Transport' }).getByRole('button', { name: 'Play', exact: true }).click();
  await expect(shell().getByLabel('Time', { exact: true })).not.toHaveText(before ?? '', { timeout: 5000 });
  await expect(shell().getByRole('status').filter({ hasText: 'cannot be played' })).toHaveCount(0);

  // A shot's right-click menu duplicates it, the copy right after it.
  await timeline().getByRole('option', { name: /^Shot 1: sunset\.webm/ }).click({ button: 'right' });
  await shell().getByRole('menu', { name: 'Shot 1' }).getByRole('menuitem', { name: 'Duplicate' }).click();
  await expect.poll(() => saved().shots.map((s) => [s.clip, s.out, (s as { title?: string }).title ?? ''])).toEqual([['sunset.webm', 2.5, 'Sunset'], ['sunset.webm', 2.5, 'Sunset'], ['terrace.webm', 5, '']]);
});

test('a project made while Video is open shows there', async () => {
  // Video opens with no project: the window went blank when one came.
  fs.rmSync(project(), { recursive: true, force: true });
  mobius = await launch(fixture.origin + '/', { userData });
  await resizeWindow(mobius.app, 1440, 900);
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Video');
  await shell().keyboard.press('Enter');
  const page = shell().getByRole('region', { name: 'Video', exact: true });
  await expect(page).toContainText('No projects yet');
  await page.getByRole('button', { name: 'New project' }).click();
  await expect(footage()).toBeVisible();
  await expect(page).not.toContainText('No project');
});

test('a change made while the film is read again stays in it', async () => {
  // A planned film's parts are written down as they come, and Video reads the film again at each: what was changed
  // here meanwhile went back to what the file had.
  await start();
  await footage().getByRole('button', { name: 'Add terrace.webm to the cut' }).click();
  await expect.poll(() => fs.existsSync(cutFile()) && saved().shots.length).toBe(1);
  await expect(shell().getByText('Saving…')).toHaveCount(0);
  await shell().evaluate(async () => {
    const page = window as unknown as { film?: string }, video = window.mobius.video!, read = video.readCut;
    // The disk answers late.
    video.readCut = async (project) => { const got = await read(project); await new Promise<void>((go) => { page.film = 'read'; window.addEventListener('film-answer', () => go(), { once: true }); }); page.film = 'answered'; return got; };
    await video.savePlan!('Offsite recap', { version: 1, state: 'left', parts: [] } as never);
  });
  const film = () => shell().evaluate(() => (window as unknown as { film?: string }).film);
  await expect.poll(film).toBe('read');
  await footage().getByRole('button', { name: 'Add sunset.webm to the cut' }).click();
  await shell().evaluate(() => window.dispatchEvent(new Event('film-answer')));
  await expect.poll(film).toBe('answered');
  await expect.poll(() => saved().shots.map((s) => s.clip)).toEqual(['terrace.webm', 'sunset.webm']);
  await expect(timeline().getByRole('option')).toHaveCount(2);
});

test('a rough cut from Mobius is shown dashed, and kept', async () => {
  await start([
    callsTool('files-write', { path: 'video/Offsite recap/cut.json', content: JSON.stringify(ROUGH) }),
    says(['A 4-second rough cut: the sunset with a title, then the terrace.']),
  ]);
  // Video's Shot panel is in the inspector; Mobius is its own panel beside it, never a tab.
  await shell().getByRole('button', { name: 'Make a rough cut' }).click();
  const log = shell().getByRole('log', { name: 'Conversation' });
  await log.getByRole('group', { name: 'Approval needed: files.write' }).getByRole('button', { name: 'Allow once' }).click();
  await expect(log.locator('.msg.assistant')).toContainText('rough cut');
  const change = shell().getByRole('group', { name: "Mobius's change" });
  await expect(change).toContainText('Mobius made the cut');
  await expect(timeline().getByRole('option')).toHaveCount(2);
  await expect(timeline().getByRole('option', { name: /^Shot 1: sunset\.webm, 0:02\.0, titled Lisbon/ })).toHaveAttribute('data-proposed', 'true');
  await change.getByRole('button', { name: 'Keep' }).click();
  await expect(change).toBeHidden();
  expect(saved().shots).toHaveLength(2);
});

test('the cut is exported as a film in the project’s Exports folder, never listed as footage', { tag: '@shell', annotation: { type: 'needs the shell', description: "clips play through the shell's media address" } }, async () => {
  // A title card between the shots is drawn by the clock while the next clip is read; a sound plays over the first two.
  fs.writeFileSync(cutFile(), JSON.stringify({ version: 1, shots: [{ id: 's1', clip: 'sunset.webm', in: 0, out: 1, title: 'Lisbon' }, { id: 'c1', card: '#1d2b53', in: 0, out: 0.5, title: 'Day two' }, { id: 's2', clip: 'terrace.webm', in: 1, out: 2 }], sounds: [{ id: 'a1', clip: 'terrace.webm', at: 0.5, in: 0, out: 1, volume: 0.5 }], overlays: [{ id: 'v1', clip: 'terrace.webm', at: 0.2, in: 0, out: 1, place: 'br', volume: 0 }] }));
  await start();
  await expect(timeline().getByRole('option')).toHaveCount(3);
  await shell().getByRole('button', { name: 'Export', exact: true }).click();
  // It plays through once (two and a half seconds) while it is made.
  const done = shell().getByRole('status').filter({ hasText: 'Saved the film as Exports/Offsite recap.' });
  await expect(done).toBeVisible({ timeout: 30_000 });
  const exports = path.join(project(), 'Exports');
  const films = fs.readdirSync(exports);
  expect(films).toHaveLength(1);
  expect(films[0]).toMatch(/^Offsite recap\.(mp4|webm)$/);
  expect(fs.statSync(path.join(exports, films[0]!)).size).toBeGreaterThan(1000);
  await expect(footage().getByRole('listitem')).toHaveCount(2);
});

test('on Windows, where the window cannot make MP4, the film is made by the system’s own MP4 encoders: each frame and the sound go to them, and the MP4 they give back is saved', async () => {
  // Two title cards: drawn by the clock, so no clip has to play (that needs the shell).
  fs.writeFileSync(cutFile(), JSON.stringify({ version: 1, shots: [{ id: 'c1', card: '#1d2b53', in: 0, out: 0.6, title: 'Lisbon' }, { id: 'c2', card: '#f4efe6', in: 0, out: 0.6, title: 'Day two' }] }));
  await start();
  await expect(timeline().getByRole('option')).toHaveCount(2);
  // A stand-in for the shell's encoders (Media Foundation is Windows' own), keeping what it is given.
  await shell().evaluate(() => {
    Object.defineProperty(navigator, 'userAgent', { get: () => 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' });
    // A window whose own recorder cannot make MP4 (the system's encoders are only for that).
    const real = MediaRecorder.isTypeSupported.bind(MediaRecorder);
    MediaRecorder.isTypeSupported = (mime: string) => !mime.startsWith('video/mp4') && real(mime);
    const got = { shape: null as unknown, frames: [] as number[], size: [] as number[], first: [] as number[], sound: 0 };
    (window as unknown as { got: typeof got }).got = got;
    // Only the first and last pictures are read, at the end: reading each one here would hold back the next, which the shell never does.
    let first: Uint8Array | null = null, last: Uint8Array | null = null;
    (window as unknown as { mobius: Record<string, unknown> }).mobius.mp4 = {
      // Slow to begin, as Windows' encoder can be: the film must not have started without it.
      open: async (shape: unknown) => { got.shape = shape; await new Promise((r) => setTimeout(r, 2000)); return { ok: true, id: 1 }; },
      frame: async (_id: number, at: number, jpeg: Uint8Array) => { got.frames.push(at); first ??= jpeg; last = jpeg; },
      sound: async (_id: number, _at: number, pcm: Uint8Array) => { got.sound += pcm.length; },
      finish: async () => {
        const picture = await createImageBitmap(new Blob([last as unknown as BlobPart]));
        got.size = [picture.width, picture.height];
        const g = new OffscreenCanvas(picture.width, picture.height).getContext('2d')!;
        g.drawImage(await createImageBitmap(new Blob([first as unknown as BlobPart])), 0, 0);
        got.first = [...g.getImageData(20, 20, 1, 1).data.slice(0, 3)];
        return new TextEncoder().encode('MP4 from the system'.padEnd(2000, '.'));
      },
      cancel: async () => undefined,
    };
  });
  await shell().getByRole('button', { name: 'Export', exact: true }).click();
  await expect(shell().getByRole('status').filter({ hasText: 'Saved the film as Exports/Offsite recap.mp4' })).toBeVisible({ timeout: 30_000 });
  const film = fs.readFileSync(path.join(project(), 'Exports', 'Offsite recap.mp4'), 'utf8');
  expect(film.startsWith('MP4 from the system')).toBe(true);
  const got = await shell().evaluate(() => (window as unknown as { got: { shape: { width: number; height: number; fps: number; channels: number }; frames: number[]; size: number[]; first: number[]; sound: number } }).got);
  expect(got.shape).toMatchObject({ fps: 30, channels: 2 });
  expect(got.size).toEqual([got.shape.width, got.shape.height]);
  // About 1.2 s of film at 30 frames a second (some left out while the encoder is behind), in time order.
  expect(got.frames.length).toBeGreaterThan(10);
  expect(got.frames).toEqual([...got.frames].sort((a, b) => a - b));
  expect(got.frames.at(-1)!).toBeLessThan(1_600_000);
  // All of it, from the first card's first picture (#1d2b53) to the end.
  expect(got.frames[0]!).toBeLessThan(50_000);
  expect(got.frames.at(-1)!).toBeGreaterThan(1_100_000);
  [0x1d, 0x2b, 0x53].forEach((v, i) => expect(Math.abs(got.first[i]! - v), `the first picture is ${got.first}`).toBeLessThan(8));
  expect(got.sound).toBeGreaterThan(0);
});

test('where the window encodes H.264 on the graphics card, the system’s MP4 writer gets encoded frames (a key frame first) and the sound, and no picture whole', async () => {
  fs.writeFileSync(cutFile(), JSON.stringify({ version: 1, shots: [{ id: 'c1', card: '#1d2b53', in: 0, out: 0.6, title: 'Lisbon' }, { id: 'c2', card: '#f4efe6', in: 0, out: 0.6, title: 'Day two' }] }));
  await start();
  await expect(timeline().getByRole('option')).toHaveCount(2);
  await shell().evaluate(graphicsCardEncoder);
  await shell().evaluate(() => {
    Object.defineProperty(navigator, 'userAgent', { get: () => 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' });
    // A window whose own recorder cannot make MP4 (the system's writer is only for that), but whose WebCodecs can.
    const real = MediaRecorder.isTypeSupported.bind(MediaRecorder);
    MediaRecorder.isTypeSupported = (mime: string) => !mime.startsWith('video/mp4') && real(mime);
    const got = { shape: null as unknown, whole: 0, coded: [] as { at: number; key: boolean }[], sound: 0 };
    (window as unknown as { got: typeof got }).got = got;
    (window as unknown as { mobius: Record<string, unknown> }).mobius.mp4 = {
      open: async (shape: unknown) => { got.shape = shape; return { ok: true, id: 1 }; },
      frame: async () => { got.whole++; },
      coded: async (_id: number, at: number, key: boolean) => { got.coded.push({ at, key }); },
      sound: async (_id: number, _at: number, pcm: Uint8Array) => { got.sound += pcm.length; },
      finish: async () => new TextEncoder().encode('MP4 from the system'.padEnd(2000, '.')),
      cancel: async () => undefined,
    };
  });
  await shell().getByRole('button', { name: 'Export', exact: true }).click();
  await expect(shell().getByRole('status').filter({ hasText: 'Saved the film as Exports/Offsite recap.mp4' })).toBeVisible({ timeout: 30_000 });
  const got = await shell().evaluate(() => (window as unknown as { got: { shape: { video?: string; channels: number }; whole: number; coded: { at: number; key: boolean }[]; sound: number } }).got);
  expect(got.shape).toMatchObject({ video: 'h264', channels: 2 });
  expect(got.whole).toBe(0);
  expect(got.coded.length).toBeGreaterThan(10);
  expect(got.coded[0]!.key).toBe(true);
  expect(got.coded.map((c) => c.at)).toEqual([...got.coded.map((c) => c.at)].sort((a, b) => a - b));
  // The picture that waited for the card to begin is not among them.
  expect(new Set(got.coded.map((c) => c.at)).size).toBe(got.coded.length);
  expect(got.coded[0]!.at).toBeLessThan(50_000);
  expect(got.sound).toBeGreaterThan(0);
});

for (const late of [false, true]) {
  test(`a film of title cards alone, with no sound, is made whole where only WebM can be made${late ? ', also when the recorder begins late' : ''}`, async () => {
    fs.writeFileSync(cutFile(), JSON.stringify({ version: 1, shots: [{ id: 'c1', card: '#1d2b53', in: 0, out: 1, title: 'Lisbon' }, { id: 'c2', card: '#f4efe6', in: 0, out: 1, title: 'Day two' }] }));
    await start();
    await expect(timeline().getByRole('option')).toHaveCount(2);
    await shell().evaluate((late) => {
      (window as unknown as { mobius: Record<string, unknown> }).mobius.mp4 = undefined;
      const Real = window.MediaRecorder;
      let films = 0;
      window.MediaRecorder = class extends Real {
        private readonly nth = ++films;
        static override isTypeSupported(mime: string): boolean { return mime.startsWith('video/webm') && Real.isTypeSupported(mime); }
        override start(slice?: number): void {
          document.documentElement.dataset.filmsMade = String(this.nth);
          super.start(slice);
          // Nothing is kept of the first film until most of its first card has played.
          if (late && this.nth === 1) { super.pause(); window.setTimeout(() => super.resume(), 900); }
        }
      };
    }, late);
    await shell().getByRole('button', { name: 'Export', exact: true }).click();
    await expect(shell().getByRole('status').filter({ hasText: 'Saved the film as Exports/Offsite recap.webm' })).toBeVisible({ timeout: 30_000 });
    expect(await shell().evaluate(() => document.documentElement.dataset.filmsMade)).toBe(late ? '2' : '1');
    expect(webmSeconds(fs.readFileSync(path.join(project(), 'Exports', 'Offsite recap.webm')))).toBeGreaterThan(1.5);
  });
}

test('when the window’s MP4 recorder fails part way (as on some graphics drivers), the film is made again as WebM', { tag: '@shell', annotation: { type: 'needs the shell', description: "clips play through the shell's media address" } }, async () => {
  fs.writeFileSync(cutFile(), JSON.stringify({ version: 1, shots: [{ id: 's1', clip: 'sunset.webm', in: 0, out: 0.6 }, { id: 's2', clip: 'terrace.webm', in: 1, out: 1.6 }] }));
  await start();
  await expect(timeline().getByRole('option')).toHaveCount(2);
  // A recorder that says it makes H.264 MP4, then gives up with an encoding error and stops, so pausing between
  // shots throws, as WebView2 did on an RTX 4080. The system's own encoders are taken away, so the window's recorder
  // makes the film (as off Windows).
  await shell().evaluate(() => {
    (window as unknown as { mobius: Record<string, unknown> }).mobius.mp4 = undefined;
    const Real = window.MediaRecorder;
    class Failing extends Real {
      constructor(stream: MediaStream, options?: MediaRecorderOptions) {
        const mp4 = options?.mimeType?.startsWith('video/mp4') ?? false;
        super(stream, mp4 ? { ...options, mimeType: 'video/webm' } : options);
        if (mp4) this.addEventListener('start', () => window.setTimeout(() => { this.stop(); this.dispatchEvent(Object.assign(new Event('error'), { error: new DOMException('Encoder failed', 'EncodingError') })); }, 100));
      }
      static override isTypeSupported(mime: string): boolean { return mime.startsWith('video/mp4;codecs=avc1') || Real.isTypeSupported(mime); }
    }
    window.MediaRecorder = Failing;
  });
  await shell().getByRole('button', { name: 'Export', exact: true }).click();
  await expect(shell().getByRole('status').filter({ hasText: 'Saved the film as Exports/Offsite recap.webm' })).toBeVisible({ timeout: 30_000 });
  const exports = path.join(project(), 'Exports');
  expect(fs.readdirSync(exports)).toEqual(['Offsite recap.webm']);
  expect(fs.statSync(path.join(exports, 'Offsite recap.webm')).size).toBeGreaterThan(1000);
  // Remembered: the next film goes straight to WebM.
  expect(await shell().evaluate(() => localStorage.getItem('mobius.video.mp4Failed'))).toBe('1');
});

test('what is done to the chosen shot stays chosen: moved earlier, muted, and Edit title goes to its title', async () => {
  fs.writeFileSync(cutFile(), JSON.stringify(ROUGH));
  await start();
  const panel = shell().getByRole('region', { name: 'Shot' });
  await timeline().getByRole('option', { name: /^Shot 2: terrace\.webm/ }).click();
  await runTool(shell(), 'Mute shot');
  await expect.poll(() => (saved().shots[1] as { volume?: number }).volume).toBe(0);
  await runTool(shell(), 'Move earlier');
  await expect.poll(() => saved().shots.map((s) => s.clip)).toEqual(['terrace.webm', 'sunset.webm']);
  await runTool(shell(), 'Edit title');
  await expect(panel.getByRole('textbox', { name: 'Title' })).toBeFocused();
  await expect(shell().getByRole('button', { name: 'Export', exact: true })).toBeVisible();
});

/** Opens the film with the Desk on: Video has no side bar then, and its tools stand over the timeline. */
async function onTheDesk(cut: unknown, options: Parameters<typeof startModel>[1] = {}): Promise<void> {
  fs.writeFileSync(cutFile(), JSON.stringify(cut));
  deskFrom(userData);
  model = await startModel([], options);
  mobius = await launch(fixture.origin + '/', { userData, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
  await resizeWindow(mobius.app, 1440, 900);
  await expect(shell().getByRole('textbox', { name: 'Message Mobius' })).toBeEnabled({ timeout: 15_000 });
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Video');
  await shell().getByRole('option', { name: 'Video', exact: true }).first().click();
  await expect(timeline()).toBeVisible();
}
const card = () => shell().getByRole('complementary', { name: 'Inspector' });
const filmTools = () => shell().getByRole('toolbar', { name: 'Edit the film' });

test('with the Desk on, the chosen shot has its settings beside the film, a page for each part, and the tools stand over the timeline', async () => {
  await onTheDesk(ROUGH);
  // Nothing chosen: only the film, play and the tools.
  await expect(card()).toBeHidden();
  await expect(shell().getByRole('radiogroup', { name: 'Edit' })).toHaveCount(0);
  await timeline().getByRole('option', { name: /^Shot 1: sunset\.webm/ }).click();
  await expect(card().getByRole('heading', { name: 'Shot 1' })).toBeVisible();
  await expect(card().getByText('2 seconds, sunset')).toBeVisible();
  const slide = async (name: string, value: string) => { await card().getByRole('slider', { name, exact: true }).fill(value); };
  await slide('Speed', '3'); await slide('Volume', '20'); await slide('Warmth', '10');
  await card().getByRole('radiogroup', { name: 'Into the next shot' }).getByRole('radio', { name: 'Wipe', exact: true }).click();
  await expect.poll(() => saved().shots).toMatchObject([{ speed: 1.5, volume: 0.2, grade: { temp: 10 } }, { dissolve: 1, between: 'wipe' }]);
  await card().getByRole('radiogroup', { name: 'Into the next shot' }).getByRole('radio', { name: 'Cut', exact: true }).click();
  await expect.poll(() => 'dissolve' in saved().shots[1]!).toBe(false);
  if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(400); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'video-card.png') }); }
  // Everything else a shot has is a page of the same card.
  const panel = shell().getByRole('region', { name: 'Shot' });
  for (const [part, holds] of [['Cut', panel.getByRole('region', { name: 'Trim' })], ['Look', panel.getByRole('radiogroup', { name: 'Look' })], ['Titles', panel.getByRole('textbox', { name: 'Title' })], ['Sound', panel.getByRole('combobox', { name: 'Music' })]] as const) {
    await card().getByRole('group', { name: 'More for this shot' }).getByRole('button', { name: part }).click();
    await expect(holds).toBeVisible();
    await card().getByRole('button', { name: 'Back to the shot' }).click();
  }
  // It goes with the choice; the film's own settings are under its name.
  await shell().keyboard.press('Escape');
  await expect(card()).toBeHidden();
  await runTool(shell(), 'Film settings');
  await expect(card().getByRole('radiogroup', { name: 'Shape' })).toBeVisible();
  await expect(card().getByRole('radiogroup', { name: 'Export size' })).toBeVisible();
  await card().getByRole('button', { name: 'Hide the inspector' }).click();
  // Words: a title card, ready to type.
  await filmTools().getByRole('button', { name: 'Words' }).click();
  await shell().getByRole('menuitem', { name: 'Title card' }).click();
  await expect(panel.getByRole('textbox', { name: 'Title' })).toBeFocused();
  await expect(timeline().getByRole('option')).toHaveCount(3);
  // Add: the project's own clips.
  await filmTools().getByRole('button', { name: 'Add to the film' }).click();
  await shell().getByRole('menuitem', { name: 'terrace.webm', exact: true }).click();
  await expect(timeline().getByRole('option')).toHaveCount(4);
});

test('with the Desk on, a voice is spoken over the film from the playhead and kept as a sound under it', async () => {
  await onTheDesk({ version: 1, shots: [{ id: 's1', clip: '', in: 0, out: 6, title: 'Lisbon', card: '#1d2b53' }] });
  await filmTools().getByRole('button', { name: 'Speak over the film' }).click();
  await expect(shell().getByRole('status', { name: 'Recording your voice' })).toBeVisible();
  // The film plays meanwhile, to speak along with.
  await expect(shell().getByRole('button', { name: 'Pause' })).toBeVisible();
  await expect(shell().getByRole('status', { name: 'Recording your voice' })).toHaveText(/^[1-9]\.\d s$/);
  await filmTools().getByRole('button', { name: 'Stop recording' }).click();
  await expect(shell().getByRole('listbox', { name: 'Sounds' }).getByRole('option')).toHaveCount(1);
  await expect(card().getByRole('heading', { name: 'Sound', exact: true })).toBeVisible();
  await expect.poll(() => (saved() as { sounds?: { clip: string; at: number; out: number }[] }).sounds?.[0]).toMatchObject({ clip: 'Voice.wav', at: 0 });
  expect((saved() as unknown as { sounds: { out: number }[] }).sounds[0]!.out).toBeGreaterThan(0.8);
  expect(fs.statSync(path.join(project(), 'Voice.wav')).size).toBeGreaterThan(50_000);
  await shell().keyboard.press('Control+z');
  await expect(shell().getByRole('listbox', { name: 'Sounds' })).toHaveCount(0);
});

test('with the Desk on, Words is beside the film once what was said is known', async () => {
  fs.writeFileSync(path.join(project(), 'voice.wav'), wav(4));
  const cut = { version: 1, shots: [{ id: 's1', clip: 'voice.wav', in: 0, out: 4, title: 'Ana' }] };
  await onTheDesk(cut, { transcript: ['We opened in the spring.'] });
  await timeline().getByRole('option').click();
  await expect(card().getByRole('tab')).toHaveCount(0);
  await filmTools().getByRole('button', { name: 'Words' }).click();
  await shell().getByRole('menuitem', { name: 'Cut by its words' }).click();
  const words = card().getByRole('region', { name: 'Words', exact: true });
  await words.getByRole('button', { name: 'Write down what is said' }).click();
  await expect(words.getByRole('option', { name: 'We opened in the spring.' })).toBeVisible({ timeout: 15_000 });
  await expect(words.getByText('Cross out words to cut them')).toBeVisible();
  // Put away and back: it stays one of the card's two pages.
  await card().getByRole('button', { name: 'Hide the inspector' }).click();
  await shell().keyboard.press('Escape');
  await timeline().getByRole('option').click();
  await expect(card().getByRole('tab')).toHaveText(['Shot', 'Words']);
});

test('a shot gets a speed, a volume, a look, fades and a placed title; the film gets music and a shape', async () => {
  fs.writeFileSync(cutFile(), JSON.stringify(ROUGH));
  fs.writeFileSync(path.join(project(), 'song.wav'), Buffer.alloc(64));
  await start();
  const shot = async (name: string) => {
    if (!process.env.MOBIUS_SCREENS) return;
    await shell().waitForTimeout(400);
    await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, `video-${name}.png`) });
  };
  type Saved = { shots: Record<string, unknown>[]; music?: unknown; shape?: string };
  const file = () => JSON.parse(fs.readFileSync(cutFile(), 'utf8')) as Saved;
  await timeline().getByRole('option', { name: /^Shot 1: sunset\.webm/ }).click();
  const panel = shell().getByRole('region', { name: 'Shot' });

  // Speed: twice as fast, so the 2-second shot lasts 1 second and the film 3.
  await videoPart('Cut');
  await panel.getByRole('combobox', { name: 'Speed' }).selectOption('2');
  await expect.poll(() => file().shots[0]!.speed).toBe(2);
  await expect(shell().getByLabel('Length', { exact: true })).toHaveText('0:03.0');
  await videoPart('Sound');
  await panel.getByRole('slider', { name: 'Volume' }).fill('0');
  await expect(panel.getByRole('region', { name: 'Shot volume' })).toContainText('Muted');
  await expect.poll(() => file().shots[0]!.volume).toBe(0);

  // Look: a preset and a slider, one filter on the viewer.
  await videoPart('Look');
  await panel.getByRole('radiogroup', { name: 'Look' }).getByRole('radio', { name: 'Warm' }).click();
  await panel.getByRole('slider', { name: 'Saturation' }).fill('140');
  await expect.poll(() => [file().shots[0]!.look, (file().shots[0]!.adjust as { saturation: number } | undefined)?.saturation]).toEqual(['warm', 140]);
  await expect(shell().getByLabel('Viewer')).toHaveCSS('filter', /sepia/);

  // Fades and the title's place and size.
  await panel.getByRole('combobox', { name: 'Fade in' }).selectOption('1');
  await videoPart('Titles');
  await panel.getByRole('combobox', { name: 'Title place' }).selectOption('top');
  await panel.getByRole('combobox', { name: 'Title size' }).selectOption('l');
  await expect.poll(() => [file().shots[0]!.fadeIn, file().shots[0]!.titleAt, file().shots[0]!.titleSize]).toEqual([1, 'top', 'l']);
  await shot('shot-look');

  // With no shot chosen, the panel is the film's: music under it, and its shape.
  await shell().evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await shell().keyboard.press('Escape');
  await filmSettings();
  await expect(card().getByRole('heading', { name: /^Film/ }).first()).toBeVisible();
  await videoPart('Sound');
  await panel.getByRole('combobox', { name: 'Music' }).selectOption('song.wav');
  await panel.getByRole('slider', { name: 'Music volume' }).fill('40');
  await videoPart('Cut');
  await panel.getByRole('radiogroup', { name: 'Shape' }).getByRole('radio', { name: 'Tall 9:16' }).click();
  await expect.poll(() => [file().music, file().shape]).toEqual([{ clip: 'song.wav', volume: 0.4, fadeOut: 2 }, '9:16']);
  await expect(shell().locator('.video-frame')).toHaveAttribute('data-shape', '9:16');
  await shot('film');

  // Undo takes back the shape, and the file follows.
  await shell().keyboard.press('Control+z');
  await expect.poll(() => file().shape).toBeUndefined();
});

test('captions read in from an .srt, shown at their time, written and saved out again; a shot pushes in; the film is made at 4K', async () => {
  fs.writeFileSync(cutFile(), JSON.stringify(ROUGH));
  await start();
  type Saved = { shots: Record<string, unknown>[]; captions?: { id: string; at: number; end: number; text: string }[]; size?: number };
  const file = () => JSON.parse(fs.readFileSync(cutFile(), 'utf8')) as Saved;
  const panel = shell().getByRole('region', { name: 'Shot' });
  await filmSettings();
  await expect(card().getByRole('heading', { name: /^Film/ }).first()).toBeVisible();
  const captions = panel.getByRole('region', { name: 'Captions' });
  await videoPart('Titles');
  await shell().getByLabel('Caption file').setInputFiles({ name: 'recap.srt', mimeType: 'application/x-subrip', buffer: Buffer.from('1\r\n00:00:00,200 --> 00:00:01,500\r\nWelcome to <b>Lisbon</b>.\r\n\r\n2\r\n00:00:02,000 --> 00:00:03,500\r\nThe terrace, day one.\r\n') });
  await expect.poll(() => file().captions).toEqual([{ id: 'c1', at: 0.2, end: 1.5, text: 'Welcome to Lisbon.' }, { id: 'c2', at: 2, end: 3.5, text: 'The terrace, day one.' }]);
  const list = captions.getByRole('list', { name: 'Caption list' });
  await expect(list.getByRole('listitem')).toHaveCount(2);
  // Each in the lane under the shots; chosen there, the film goes to it and the viewer shows its words.
  await shell().getByRole('listbox', { name: 'Captions' }).getByRole('option', { name: /^Caption at 0:02\.0/ }).click();
  await expect(shell().getByLabel('Time', { exact: true })).toHaveText('0:02.0');
  await expect(shell().locator('.video-frame .video-caption')).toHaveText('The terrace, day one.');
  // One more at the playhead, written here; then saved out as an .srt beside the film.
  await captions.getByRole('button', { name: 'Add at 0:02.0' }).click();
  await shell().keyboard.type('Hello from the terrace');
  await expect.poll(() => file().captions?.map((c) => c.text)).toEqual(['Welcome to Lisbon.', 'The terrace, day one.', 'Hello from the terrace']);
  await captions.getByRole('button', { name: 'Remove the caption at 0:02.0' }).first().click();
  await expect.poll(() => file().captions?.length).toBe(2);
  await captions.getByRole('button', { name: 'Save .srt' }).click();
  await expect(shell().getByRole('status').filter({ hasText: 'Saved the captions as' })).toContainText('Offsite recap.srt');
  const srt = fs.readFileSync(path.join(project(), 'Exports', 'Offsite recap.srt'), 'utf8');
  expect(srt).toContain('00:00:00,200 --> 00:00:01,500\nWelcome to Lisbon.');
  // Export at 4K.
  await videoPart('Cut');
  await panel.getByRole('radiogroup', { name: 'Export size' }).getByRole('radio', { name: '4K' }).click();
  await expect.poll(() => file().size).toBe(2160);
  if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(400); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'video-captions.png') }); }
  // A slow push in on the first shot: kept in the file, and the viewer draws it.
  await timeline().getByRole('option', { name: /^Shot 1: sunset\.webm/ }).click();
  await videoPart('Look');
  await panel.getByRole('radiogroup', { name: 'Move' }).getByRole('radio', { name: 'Push in' }).click();
  await expect.poll(() => file().shots[0]!.move).toBe('in');
  await expect(shell().getByLabel('Viewer')).toHaveCSS('transform', /matrix/);
});

test('a title card: a color and a title in place of a clip, put in after a shot, colored and lengthened', async () => {
  fs.writeFileSync(cutFile(), JSON.stringify(ROUGH));
  await start();
  const inspector = shell().getByRole('region', { name: 'Shot' });
  await timeline().getByRole('option', { name: /^Shot 1: sunset\.webm/ }).click();
  await runTool(shell(), 'Title card');
  await expect(timeline().getByRole('option', { name: /^Shot 2: title card, 0:03\.0, titled Title/ })).toHaveAttribute('aria-selected', 'true');
  const title = inspector.getByRole('textbox', { name: 'Title' });
  await expect(title).toBeFocused();
  await title.fill('Day two');
  await inspector.getByRole('radiogroup', { name: 'Card color' }).getByRole('radio', { name: 'Navy' }).click();
  const length = inspector.getByRole('textbox', { name: 'Length' });
  await length.fill('4');
  await length.press('Enter');
  await expect.poll(() => saved().shots.map((s) => s.id)).toEqual(['s1', 's3', 's2']);
  await expect.poll(() => (saved().shots[1] as Record<string, unknown>)).toEqual({ id: 's3', card: '#1d2b53', in: 0, out: 4, title: 'Day two', titleAt: 'middle', titleSize: 'l' });
  // The viewer shows the card's colour with its title over it.
  await expect(shell().locator('.video-frame .video-card')).toHaveCSS('background-color', 'rgb(29, 43, 83)');
  await expect(shell().locator('.video-frame .video-title')).toHaveText('Day two');
  if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(400); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'video-title-card.png') }); }
});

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
  await start([], {}, { 'terrace.png': terrace });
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
  await shell().getByRole('button', { name: 'Export', exact: true }).click();
  const done = shell().getByRole('status').filter({ hasText: 'Saved the film as' });
  await expect(done).toBeVisible({ timeout: 40_000 });
  const made = fs.readdirSync(path.join(project(), 'Exports'))[0]!;
  const seen = await shell().evaluate(async (bytes) => {
    const v = document.createElement('video'), c = document.createElement('canvas');
    v.muted = true;
    v.src = URL.createObjectURL(new Blob([Uint8Array.from(atob(bytes), (x) => x.charCodeAt(0))]));
    await new Promise((ok) => { v.onloadeddata = ok; });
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
  await start([], {}, { 'stripes.png': picture(242, true), 'plain.png': picture(242) });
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

test('a film of title cards alone plays by the clock, from start to end', async () => {
  fs.writeFileSync(cutFile(), JSON.stringify({ version: 1, shots: [{ id: 'c1', card: '#0b0b0f', in: 0, out: 0.6, title: 'One' }, { id: 'c2', card: '#ffffff', in: 0, out: 0.6, title: 'Two' }] }));
  await start();
  await expect(timeline().getByRole('option')).toHaveCount(2);
  await expect(shell().locator('.video-frame .video-title')).toHaveText('One');
  await shell().getByRole('toolbar', { name: 'Transport' }).getByRole('button', { name: 'Play', exact: true }).click();
  await expect(shell().locator('.video-frame .video-title')).toHaveText('Two', { timeout: 3000 });
  await expect(shell().getByRole('toolbar', { name: 'Transport' }).getByRole('button', { name: 'Play', exact: true })).toBeVisible({ timeout: 3000 });
  await expect(shell().getByLabel('Time', { exact: true })).toHaveText('0:01.2');
});

test('a cross dissolve: set on a shot after the first, saved, and played as the shot before fading out over it', async () => {
  fs.writeFileSync(cutFile(), JSON.stringify({ version: 1, shots: [{ id: 'c1', card: '#0b0b0f', in: 0, out: 0.8, title: 'One' }, { id: 'c2', card: '#ffffff', in: 0, out: 1.2, title: 'Two' }] }));
  await start();
  const inspector = shell().getByRole('region', { name: 'Shot' });
  await timeline().getByRole('option', { name: /^Shot 1: title card/ }).click();
  await videoPart('Look');
  await expect(inspector.getByRole('combobox', { name: 'Fade in' })).toBeVisible();
  // The first shot has nothing before it to dissolve from.
  await expect(inspector.getByRole('radiogroup', { name: 'Transition' })).toHaveCount(0);
  await timeline().getByRole('option', { name: /^Shot 2: title card/ }).click();
  await inspector.getByRole('radiogroup', { name: 'Transition' }).getByRole('radio', { name: 'Dissolve' }).click();
  await expect.poll(() => (saved().shots[1] as Record<string, unknown>).dissolve).toBe(1);
  if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(400); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'video-dissolve.png') }); }

  // Played from the start, the last frame of shot 1 lies over shot 2 and fades away.
  const layer = shell().locator('.video-frame [data-between]');
  const transport = shell().getByRole('toolbar', { name: 'Transport' });
  await transport.getByRole('button', { name: 'Previous edit' }).click();
  await transport.getByRole('button', { name: 'Previous edit' }).click();
  await expect(shell().getByLabel('Time', { exact: true })).toHaveText('0:00.0');
  await expect(shell().locator('.video-frame .video-title')).toHaveText('One');
  await transport.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(shell().locator('.video-frame .video-title')).toHaveText('Two', { timeout: 3000 });
  await expect(layer).toHaveCSS('opacity', '1');
  if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(250); await shell().locator('.video-frame').screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'video-dissolve-playing.png') }); }
  await expect.poll(() => layer.evaluate((el) => getComputedStyle(el).opacity), { timeout: 3000 }).toBe('0');

  // Undo takes the dissolve back out of the file.
  await shell().keyboard.press('Control+z');
  await expect.poll(() => (saved().shots[1] as Record<string, unknown>).dissolve).toBeUndefined();
});

test('a sound is placed at the playhead in a lane under the shots, moved, made softer and removed', async () => {
  fs.writeFileSync(cutFile(), JSON.stringify(ROUGH));
  fs.writeFileSync(path.join(project(), 'voice.wav'), Buffer.alloc(64));
  await start();
  type Saved = { sounds?: { id: string; clip: string; at: number; in: number; out: number; volume: number }[] };
  const file = () => JSON.parse(fs.readFileSync(cutFile(), 'utf8')) as Saved;
  const panel = shell().getByRole('region', { name: 'Shot' });
  await filmSettings();
  await expect(card().getByRole('heading', { name: /^Film/ }).first()).toBeVisible();
  await videoPart('Sound');
  await panel.getByRole('combobox', { name: 'Add a sound at the playhead' }).selectOption('voice.wav');
  await expect.poll(() => file().sounds?.map((a) => [a.id, a.clip, a.at, a.in, a.volume])).toEqual([['a1', 'voice.wav', 0, 0, 1]]);
  const lane = shell().getByRole('listbox', { name: 'Sounds' });
  await expect(lane.getByRole('option', { name: 'voice.wav at 0:00.0' })).toHaveAttribute('aria-selected', 'true');
  await expect(card().getByRole('heading', { name: 'Sound' }).first()).toBeVisible();

  // Its start typed in, and its volume.
  await panel.getByRole('spinbutton', { name: 'Starts at (seconds)' }).fill('1.5');
  await panel.getByRole('slider', { name: 'Sound volume' }).fill('50');
  await expect.poll(() => file().sounds?.map((a) => [a.at, a.volume])).toEqual([[1.5, 0.5]]);
  if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(400); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'video-sounds.png') }); }

  // Dragged along the lane, it starts later.
  const bar = lane.getByRole('option', { name: /^voice\.wav at/ });
  const box = (await bar.boundingBox())!;
  await shell().mouse.move(box.x + 20, box.y + box.height / 2);
  await shell().mouse.down();
  await shell().mouse.move(box.x + 60, box.y + box.height / 2, { steps: 4 });
  await shell().mouse.up();
  await expect.poll(() => file().sounds?.[0]?.at ?? 0).toBeGreaterThan(1.5);

  // Delete takes it away; undo brings it back.
  await bar.focus();
  await shell().keyboard.press('Delete');
  await expect.poll(() => file().sounds).toBeUndefined();
  await expect(lane).toHaveCount(0);
  await shell().keyboard.press('Control+z');
  await expect.poll(() => file().sounds?.length).toBe(1);
});

test('a clip goes over the shots in a lane above them: a cutaway or a corner picture, moved and removed', async () => {
  fs.writeFileSync(cutFile(), JSON.stringify(ROUGH));
  await start();
  type Saved = { overlays?: { id: string; clip: string; at: number; in: number; out: number; place: string; volume: number }[] };
  const file = () => JSON.parse(fs.readFileSync(cutFile(), 'utf8')) as Saved;
  const panel = shell().getByRole('region', { name: 'Shot' });
  await filmSettings();
  await expect(card().getByRole('heading', { name: /^Film/ }).first()).toBeVisible();
  await panel.getByRole('combobox', { name: 'Put a clip over the shots at the playhead' }).selectOption('terrace.webm');
  await expect.poll(() => file().overlays?.map((v) => [v.id, v.clip, v.at, v.in, v.place, v.volume])).toEqual([['v1', 'terrace.webm', 0, 0, 'full', 0]]);
  const lane = shell().getByRole('listbox', { name: 'Over the shots' });
  await expect(lane.getByRole('option', { name: 'terrace.webm at 0:00.0' })).toHaveAttribute('aria-selected', 'true');
  await expect(card().getByRole('heading', { name: 'Over the shots' }).first()).toBeVisible();
  // It shows over the picture at the playhead, covering it.
  const over = shell().locator('video[data-overlay="v1"]');
  await expect(over).toBeVisible();
  await expect(over).toHaveAttribute('data-place', 'full');

  // In a corner, a picture in picture, shorter and with its own sound up.
  await panel.getByRole('radiogroup', { name: 'Place' }).getByRole('radio', { name: 'Top right' }).click();
  await panel.getByRole('spinbutton', { name: 'Shows for (seconds)' }).fill('1.5');
  await panel.getByRole('slider', { name: 'Overlay volume' }).fill('40');
  await expect.poll(() => file().overlays?.map((v) => [v.place, v.out, v.volume])).toEqual([['tr', 1.5, 0.4]]);
  await expect(over).toHaveAttribute('data-place', 'tr');
  const frame = (await shell().locator('.video-frame').boundingBox())!;
  const corner = (await over.boundingBox())!;
  expect(corner.width).toBeLessThan(frame.width * 0.4);
  expect(corner.x + corner.width).toBeGreaterThan(frame.x + frame.width * 0.9);
  expect(corner.y).toBeLessThan(frame.y + frame.height * 0.2);
  if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(400); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'video-overlay.png') }); }

  // Dragged along its lane, it starts later, and is hidden at the playhead until it starts.
  const bar = lane.getByRole('option', { name: /^terrace\.webm at/ });
  const box = (await bar.boundingBox())!;
  await shell().mouse.move(box.x + 10, box.y + box.height / 2);
  await shell().mouse.down();
  await shell().mouse.move(box.x + 60, box.y + box.height / 2, { steps: 4 });
  await shell().mouse.up();
  await expect.poll(() => file().overlays?.[0]?.at ?? 0).toBeGreaterThan(0.1);
  await expect(over).toBeHidden();

  // Delete takes it away; undo brings it back.
  await bar.focus();
  await shell().keyboard.press('Delete');
  await expect.poll(() => file().overlays).toBeUndefined();
  await expect(lane).toHaveCount(0);
  await shell().keyboard.press('Control+z');
  await expect.poll(() => file().overlays?.length).toBe(1);
});

/** A see-through picture 320 × 180 with a red square at its left, then a blue one at its right, over green paper. */
const drawLeap = (sound?: string) => shell().evaluate(async (data) => {
  const at = (color: string, x: number, y: number, w: number, h: number) => {
    const c = document.createElement('canvas');
    c.width = 320; c.height = 180;
    const g = c.getContext('2d')!;
    g.fillStyle = color; g.fillRect(x, y, w, h);
    return c.toDataURL('image/png').split(',')[1]!;
  };
  const base = { x: 0, y: 0, opacity: 1, visible: true, blend: 'src-over' }, group = { id: 'g1', name: 'Fox', visible: true, opacity: 1 };
  await (window as unknown as { mobius: { paint: { save: (...a: unknown[]) => Promise<unknown> } } }).mobius.paint.save('The leap', {
    width: 320, height: 180, ...(data ? { sounds: [{ id: 'a1', name: 'Loop', file: 'loop.wav', at: 1, from: 0, volume: 1, data }] } : {}), animation: JSON.stringify({ fps: 12, before: 0, after: 0, hold: 2, loop: true, length: 12 }),
    layers: [{ ...base, name: 'Drawing 2', data: at('#0000ff', 240, 60, 60, 60), group, cel: { at: 7, hold: 6 } }, { ...base, name: 'Drawing 1', data: at('#ff0000', 20, 60, 60, 60), group, cel: { at: 1, hold: 6 } }, { ...base, name: 'Paper', data: at('#00ff00', 0, 0, 320, 180) }],
  }, null);
}, sound);

test('an animation from Paint goes over the shots, see-through and still the one in Paint, in the viewer and in the film', async () => {
  fs.writeFileSync(cutFile(), JSON.stringify({ version: 1, shots: [{ id: 's1', clip: 'terrace.webm', in: 0, out: 2, title: '' }] }));
  await start([], {}, { 'terrace.webm': BARS, 'sunset.webm': BARS }, () => drawLeap());
  const list = shell().getByRole('region', { name: 'Drawn in Paint' });
  await expect(list.getByRole('listitem')).toContainText('0:01.0');
  await list.getByRole('button', { name: 'Put The leap over the shots' }).click();
  type Saved = { overlays?: { clip: string; out: number; shadow?: boolean; loop?: boolean; whole?: boolean; scale?: number; x?: number; y?: number }[] };
  const file = () => (JSON.parse(fs.readFileSync(cutFile(), 'utf8')) as Saved).overlays?.[0];
  await expect.poll(file).toMatchObject({ clip: '@paint/The leap', out: 1, shadow: true });
  const panel = shell().getByRole('region', { name: 'Shot' });
  await expect(card().getByRole('heading', { name: 'The leap' }).first()).toBeVisible();

  // The box is round the red square: a corner pulled makes it larger, and it is dragged across.
  const frame = shell().locator('.video-frame'), box = shell().getByRole('group', { name: 'Place of The leap' });
  const seen = (x: number, y: number) => frame.locator('canvas.video-over').first().evaluate((c: HTMLCanvasElement, [px, py]) => [...c.getContext('2d')!.getImageData(Math.round(c.width * px!), Math.round(c.height * py!), 1, 1).data], [x, y]);
  await expect.poll(() => seen(50 / 320, 0.5)).toEqual([255, 0, 0, 255]);
  expect((await seen(0.5, 0.1))[3], 'nothing where nothing is painted').toBe(0);
  const whole = (await frame.boundingBox())!, was = (await box.boundingBox())!;
  expect(was.x).toBeCloseTo(whole.x + whole.width * (20 / 320), 0);
  expect(was.width).toBeCloseTo(whole.width * (60 / 320), 0);
  const pull = async (from: { x: number; y: number }, dx: number, dy: number) => { await shell().mouse.move(from.x, from.y); await shell().mouse.down(); await shell().mouse.move(from.x + dx / 2, from.y + dy / 2, { steps: 3 }); await shell().mouse.move(from.x + dx, from.y + dy); await shell().mouse.up(); };
  await pull({ x: was.x + was.width, y: was.y + was.height }, was.width / 2, was.height / 2);
  await expect.poll(() => file()?.scale ?? 1).toBeCloseTo(1.5, 1);
  const large = (await box.boundingBox())!;
  expect(large.x).toBeCloseTo(was.x, 0);
  expect(large.y).toBeCloseTo(was.y, 0);
  await panel.getByRole('button', { name: 'Back to the middle, full size' }).click();
  await expect.poll(() => file()?.scale).toBeUndefined();
  await pull({ x: was.x + was.width / 2, y: was.y + was.height / 2 }, 0, whole.height * 0.25);
  await expect.poll(() => file()?.y ?? 0).toBeCloseTo(0.25, 2);
  await box.press('ArrowRight');
  await expect.poll(() => file()?.x).toBeGreaterThan(0);
  await panel.getByRole('button', { name: 'Back to the middle, full size' }).click();
  await panel.getByRole('switch', { name: 'Shadow on the shot' }).click();
  await expect.poll(file).toEqual({ id: 'v1', clip: '@paint/The leap', at: 0, in: 0, out: 1, place: 'full', volume: 0 });
  // Everything in it, paper too, covers the shot; its drawings alone do not.
  await panel.getByRole('radio', { name: 'Everything' }).click();
  await expect.poll(() => seen(0.5, 0.1)).toEqual([0, 255, 0, 255]);
  await panel.getByRole('radio', { name: 'Drawings' }).click();
  await expect.poll(() => seen(0.5, 0.1)).toEqual([0, 0, 0, 0]);
  // Looped, it can show for as long as the film.
  await panel.getByRole('radio', { name: 'Loop' }).click();
  await panel.getByRole('spinbutton', { name: 'Shows for (seconds)' }).fill('2');
  await expect.poll(file).toMatchObject({ out: 2, loop: true });

  // A line painted on its first drawing in Paint is in the film too.
  await panel.getByRole('button', { name: 'Open in Paint' }).click();
  const page = shell().getByRole('img', { name: 'The leap, 320 × 180' });
  await expect(page).toBeVisible();
  await expect(shell().getByRole('group', { name: 'Timeline' })).toBeVisible();
  // The page comes to rest once the timeline under it has opened.
  await expect.poll(async () => { const a = JSON.stringify(await page.boundingBox()); await shell().waitForTimeout(900); return JSON.stringify(await page.boundingBox()) === a; }, { timeout: 10_000 }).toBe(true);
  // The page stands 20 px below the middle of its area, clear of the bar.
  const sheet = (await page.boundingBox())!, y = sheet.y + sheet.height / 2 + 20;
  await shell().mouse.move(sheet.x + sheet.width * 0.4, y);
  await shell().mouse.down();
  await shell().mouse.move(sheet.x + sheet.width * 0.6, y, { steps: 12 });
  await shell().mouse.up();
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Video');
  await shell().keyboard.press('Enter');
  await expect(timeline()).toBeVisible();
  await expect.poll(async () => { const [, , , a] = await seen(0.5, 0.5); return a; }, { timeout: 15_000 }).toBeGreaterThan(200);

  // And the film made has it: the shot shows round it, and each drawing in its time, starting again.
  await shell().evaluate(() => {
    const real = MediaRecorder.isTypeSupported.bind(MediaRecorder);
    MediaRecorder.isTypeSupported = (mime: string) => !mime.startsWith('video/mp4') && real(mime);
    (window as unknown as { mobius: Record<string, unknown> }).mobius.mp4 = undefined;
  });
  await shell().getByRole('button', { name: 'Export', exact: true }).click();
  await expect(shell().getByRole('status').filter({ hasText: 'Saved the film as Exports/Offsite recap.' })).toBeVisible({ timeout: 60_000 });
  const film = fs.readFileSync(path.join(project(), 'Exports', 'Offsite recap.webm')).toString('base64');
  const drawn = await shell().evaluate(async (data) => {
    const v = document.createElement('video');
    v.muted = true; v.src = URL.createObjectURL(new Blob([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], { type: 'video/webm' }));
    await new Promise((ok, no) => { v.onloadeddata = ok; v.onerror = no; });
    const c = document.createElement('canvas'), g = c.getContext('2d', { willReadFrequently: true })!, out: number[][] = [];
    c.width = 320; c.height = 180;
    for (const t of [0.25, 0.75, 1.25, 1.75]) {
      await new Promise((ok) => { v.onseeked = ok; v.currentTime = t; });
      g.drawImage(v, 0, 0, 320, 180);
      const read = (x: number) => [...g.getImageData(x, 90, 1, 1).data];
      const left = read(50), right = read(270);
      out.push([left[0]! > 180 && left[2]! < 80 && left[1]! < 80 ? 1 : 0, right[2]! > 180 && right[0]! < 80 && right[1]! < 80 ? 1 : 0]);
    }
    return out;
  }, film);
  expect(drawn).toEqual([[1, 0], [0, 1], [1, 0], [0, 1]]);
});

test('Paint sends an animation to Video, over the shots or as a film, and a picture given a new name stays in the film', async () => {
  test.setTimeout(120_000);
  fs.writeFileSync(cutFile(), JSON.stringify({ version: 1, shots: [] }));
  await start([], {}, undefined, () => drawLeap());
  await shell().evaluate(() => {
    const real = MediaRecorder.isTypeSupported.bind(MediaRecorder);
    MediaRecorder.isTypeSupported = (mime: string) => !mime.startsWith('video/mp4') && real(mime);
    (window as unknown as { mobius: Record<string, unknown> }).mobius.mp4 = undefined;
  });
  const paint = async () => {
    await shell().keyboard.press('Control+k');
    await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Paint');
    await shell().keyboard.press('Enter');
    await expect(shell().getByRole('img', { name: /, 320 × 180$/ })).toBeVisible();
  };
  await paint();
  await runTool(shell(), 'Send to Video…');
  const dialog = shell().getByRole('dialog', { name: 'Send to Video' });
  // Nothing to go over yet: it says so, and offers the other way.
  await dialog.getByRole('button', { name: 'Put over the shots' }).click();
  await expect(dialog.getByRole('alert')).toContainText('has no shots to go over yet');
  await dialog.getByRole('radio', { name: 'As a film' }).click();
  await dialog.getByRole('button', { name: 'Record and add' }).click();
  await expect(shell().getByRole('status').filter({ hasText: "Added to the end of Offsite recap's cut in Video, as The leap.webm." })).toBeVisible({ timeout: 30_000 });
  await expect.poll(() => saved().shots.map((s) => [s.clip, s.in, s.out])).toEqual([['The leap.webm', 0, 1]]);
  expect(fs.statSync(path.join(project(), 'The leap.webm')).size).toBeGreaterThan(500);

  // Now over that shot: Video shows it there.
  await runTool(shell(), 'Send to Video…');
  await dialog.getByRole('button', { name: 'Put over the shots' }).click();
  await expect(shell().getByRole('listbox', { name: 'Over the shots' }).getByRole('option', { name: 'The leap at 0:00.0' })).toBeVisible();
  const over = () => (saved() as unknown as { overlays?: { clip: string }[] }).overlays?.map((v) => v.clip);
  expect(over()).toEqual(['@paint/The leap']);

  await paint();
  await shell().getByRole('listitem').filter({ hasText: 'The leap' }).first().click({ button: 'right' });
  await shell().getByRole('menuitem', { name: 'Rename' }).click();
  await shell().getByRole('textbox', { name: 'Picture name' }).fill('Night fox');
  await shell().keyboard.press('Enter');
  await expect.poll(over).toEqual(['@paint/Night fox']);
});

test('a drawing that is gone from Paint is marked over the shots, and the film says it was made without it', async () => {
  fs.writeFileSync(cutFile(), JSON.stringify({ version: 1, shots: [{ id: 's1', clip: 'sunset.webm', in: 0, out: 1, title: '' }], overlays: [{ id: 'v1', clip: '@paint/Gone', at: 0, in: 0, out: 1, place: 'full', volume: 0 }] }));
  await start([], {}, { 'sunset.webm': BARS });
  const block = shell().getByRole('listbox', { name: 'Over the shots' }).getByRole('option', { name: "Gone at 0:00.0, can't be read" });
  await expect(block).toContainText('missing');
  await block.click();
  await expect(shell().getByRole('region', { name: 'Drawing' }).getByRole('alert')).toContainText('the film is without it');
  await shell().evaluate(() => {
    const real = MediaRecorder.isTypeSupported.bind(MediaRecorder);
    MediaRecorder.isTypeSupported = (mime: string) => !mime.startsWith('video/mp4') && real(mime);
    (window as unknown as { mobius: Record<string, unknown> }).mobius.mp4 = undefined;
  });
  await shell().getByRole('button', { name: 'Export', exact: true }).click();
  await expect(shell().getByRole('status').filter({ hasText: 'Saved the film as' })).toContainText("without Gone, which can't be read", { timeout: 30_000 });
});

test('an animation with a sound is heard in the film over the shots, and sent as a film brings its sound along', async () => {
  test.setTimeout(120_000);
  fs.writeFileSync(cutFile(), JSON.stringify({ version: 1, shots: [{ id: 'c1', card: '#1d2b53', in: 0, out: 2, title: '' }] }));
  await start([], {}, undefined, () => drawLeap(wav(1).toString('base64')));
  await shell().evaluate(() => {
    const real = MediaRecorder.isTypeSupported.bind(MediaRecorder);
    MediaRecorder.isTypeSupported = (mime: string) => !mime.startsWith('video/mp4') && real(mime);
    (window as unknown as { mobius: Record<string, unknown> }).mobius.mp4 = undefined;
  });
  await shell().getByRole('button', { name: 'Put The leap over the shots' }).click();
  const panel = shell().getByRole('region', { name: 'Shot' });
  // It has a sound, so it is heard, and can be made softer.
  await expect(panel.getByRole('slider', { name: 'Overlay volume' })).toHaveValue('100');
  await shell().getByRole('button', { name: 'Export', exact: true }).click();
  await expect(shell().getByRole('status').filter({ hasText: 'Saved the film as Exports/Offsite recap.' })).toBeVisible({ timeout: 60_000 });
  const film = fs.readFileSync(path.join(project(), 'Exports', 'Offsite recap.webm')).toString('base64');
  const loud = await shell().evaluate(async (data) => {
    const b = await new OfflineAudioContext(1, 1, 48_000).decodeAudioData(Uint8Array.from(atob(data), (c) => c.charCodeAt(0)).buffer), x = b.getChannelData(0);
    const most = (from: number, to: number) => { let m = 0; for (let i = Math.floor(from * b.sampleRate); i < Math.min(x.length, to * b.sampleRate); i++) m = Math.max(m, Math.abs(x[i]!)); return m; };
    return [most(0.55, 0.95), most(1.3, 1.9)];
  }, film);
  // Loud in the second half of its one second, silent after the drawing has ended.
  expect(loud[0], JSON.stringify(loud)).toBeGreaterThan(0.2);
  expect(loud[1], JSON.stringify(loud)).toBeLessThan(0.02);

  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Paint');
  await shell().keyboard.press('Enter');
  await expect(shell().getByRole('img', { name: /, 320 × 180$/ })).toBeVisible();
  await runTool(shell(), 'Send to Video…');
  const dialog = shell().getByRole('dialog', { name: 'Send to Video' });
  await dialog.getByRole('radio', { name: 'As a film' }).click();
  await dialog.getByRole('button', { name: 'Record and add' }).click();
  await expect(shell().getByRole('status').filter({ hasText: "Added to the end of Offsite recap's cut" })).toBeVisible({ timeout: 30_000 });
  await expect.poll(() => (saved() as unknown as { sounds?: object[] }).sounds).toEqual([{ id: 'a1', clip: 'The leap loop.wav', at: 2, in: 0, out: 1, volume: 1 }]);
});

/** A mono 16-bit WAV of `seconds`, quiet in its first half and loud in its second. */
function wav(seconds: number, rate = 8000): Buffer {
  const n = Math.round(seconds * rate);
  const b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVE', 8); b.write('fmt ', 12);
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34);
  b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(Math.sin((i / rate) * 2 * Math.PI * 220) * (i < n / 2 ? 3000 : 30000)), 44 + i * 2);
  return b;
}

test('a sound in the lane shows its waveform: quiet where it is quiet, loud where it is loud', async () => {
  fs.writeFileSync(cutFile(), JSON.stringify(ROUGH));
  fs.writeFileSync(path.join(project(), 'voice.wav'), wav(2));
  await start();
  const panel = shell().getByRole('region', { name: 'Shot' });
  await videoPart('Sound');
  await panel.getByRole('combobox', { name: 'Add a sound at the playhead' }).selectOption('voice.wav');
  const block = shell().getByRole('listbox', { name: 'Sounds' }).getByRole('option', { name: /^voice\.wav at/ });
  const bars = block.locator('svg.video-sound-wave rect');
  await expect.poll(() => bars.count(), { timeout: 10_000 }).toBeGreaterThan(4);
  const heights = await bars.evaluateAll((rs) => rs.map((r) => Number(r.getAttribute('height'))));
  // Quiet for the first second, loud for the next, then nothing where the block runs on past the file's end.
  expect((await block.locator('svg.video-sound-wave').boundingBox())!.width).toBeGreaterThan(100);
  const firstLoud = heights.findIndex((h) => h > 80);
  expect(firstLoud).toBeGreaterThan(3);
  expect(Math.max(...heights.slice(0, firstLoud))).toBeLessThan(20);
  expect(Math.min(...heights.slice(0, firstLoud))).toBeGreaterThan(4);
  if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(300); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'video-sound-wave.png') }); }
});

test('captions are written from what is said, at the time it is said, and Undo brings back what was there', async () => {
  // Someone speaks from 1 s to 2 s of the voice-over; the shots themselves have no sound.
  const talk = wav(2);
  for (let i = 0; i < 8000; i++) talk.writeInt16LE(0, 44 + i * 2);
  fs.writeFileSync(path.join(project(), 'voice.wav'), talk);
  type Saved = { captions?: { id: string; at: number; end: number; text: string }[] };
  const file = () => saved() as unknown as Saved;
  fs.writeFileSync(cutFile(), JSON.stringify({ ...ROUGH, sounds: [{ id: 'a1', clip: 'voice.wav', at: 1, in: 0, out: 2, volume: 1 }], captions: [{ id: 'c1', at: 0, end: 1, text: 'Mine' }] }));
  await start([], { transcript: 'We reached the terrace.' });
  await videoPart('Titles');
  const captions = shell().getByRole('region', { name: 'Shot' }).getByRole('region', { name: 'Captions' });
  // The chat model's server listens unless another is chosen, and that is said before anything is sent.
  await expect(captions).toContainText('sends the film’s sound to your chat model’s server');
  await captions.getByRole('button', { name: 'Write them again' }).click();
  await expect(captions).toContainText('Wrote 1 caption.', { timeout: 15_000 });
  await expect.poll(() => file().captions?.map((c) => c.text)).toEqual(['We reached the terrace.']);
  const [first] = file().captions!;
  expect(first!.at).toBeGreaterThan(1.8);
  expect(first!.at).toBeLessThan(2.05);
  expect(first!.end).toBeCloseTo(3, 1);
  expect(model!.audio).toHaveLength(1);
  if (process.env.MOBIUS_SCREENS) { await captions.scrollIntoViewIfNeeded(); await shell().waitForTimeout(300); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'video-captions-written.png') }); }
  await timeline().getByRole('option').first().focus();
  await shell().keyboard.press('Control+z');
  await expect.poll(() => file().captions?.map((c) => c.text)).toEqual(['Mine']);
});

test('cutting the pauses takes the quiet out of what is said, closes the film up with its captions, and is one Undo', async () => {
  // Six seconds: someone speaks from 1 s to 2 s and from 4 s to 5 s.
  const talk = wav(6);
  const quiet = (from: number, to: number) => { for (let i = from * 8000; i < to * 8000; i++) talk.writeInt16LE(0, 44 + i * 2); };
  quiet(0, 1); quiet(2, 4); quiet(5, 6);
  fs.writeFileSync(path.join(project(), 'voice.wav'), talk);
  fs.writeFileSync(cutFile(), JSON.stringify({ version: 1, shots: [{ id: 's1', clip: 'voice.wav', in: 0, out: 6, title: 'Ana' }, { id: 's2', clip: 'terrace.webm', in: 0, out: 2, volume: 0 }], captions: [{ id: 'c1', at: 4, end: 5, text: 'The second thing' }] }));
  await start();
  await expect(timeline().getByRole('option')).toHaveCount(2);
  await videoPart('Cut');
  await runTool(shell(), 'Cut the pauses');
  await expect(shell().getByRole('status').filter({ hasText: 'Cut 3 pauses' })).toContainText('seconds shorter');
  await expect(timeline().getByRole('option')).toHaveCount(3);
  await expect.poll(() => saved().shots.map((s) => s.clip)).toEqual(['voice.wav', 'voice.wav', 'terrace.webm']);
  const [a, b, c] = saved().shots as [typeof ROUGH.shots[0], typeof ROUGH.shots[0], typeof ROUGH.shots[0]];
  // A breath is left at each side of the words.
  expect(a.in).toBeGreaterThan(0.75); expect(a.in).toBeLessThan(1);
  expect(a.out).toBeGreaterThan(2); expect(a.out).toBeLessThan(2.25);
  expect(b.in).toBeGreaterThan(3.75); expect(b.in).toBeLessThan(4);
  expect(b.out).toBeGreaterThan(5); expect(b.out).toBeLessThan(5.25);
  // The silent picture after it is left as it was.
  expect([c.in, c.out]).toEqual([0, 2]);
  const [said] = (saved() as unknown as { captions: { at: number }[] }).captions;
  expect(said!.at).toBeCloseTo(a.out - a.in + (4 - b.in), 1);
  await shell().getByRole('status').filter({ hasText: 'Cut 3 pauses' }).getByRole('button', { name: 'Undo' }).click();
  await expect(timeline().getByRole('option')).toHaveCount(2);
  await expect(shell().getByRole('status').filter({ hasText: 'Cut 3 pauses' })).toHaveCount(0);
  // The picture alone, whose sound is off, has nothing to cut.
  await timeline().getByRole('option').nth(1).click();
  await runTool(shell(), 'Cut the pauses');
  await expect(shell().getByRole('status').filter({ hasText: 'plays without its sound' })).toBeVisible();
});

test('Words: what is said is written down a phrase at a time; one taken out leaves the film, and can be put back', async () => {
  // Nine seconds: someone speaks from 1 to 2.5 s, from 4 to 5.5 s and from 7 to 8.5 s.
  const talk = wav(9);
  const quiet = (from: number, to: number) => { for (let i = from * 8000; i < to * 8000; i++) talk.writeInt16LE(0, 44 + i * 2); };
  quiet(0, 1); quiet(2.5, 4); quiet(5.5, 7); quiet(8.5, 9);
  fs.writeFileSync(path.join(project(), 'voice.wav'), talk);
  fs.writeFileSync(cutFile(), JSON.stringify({ version: 1, shots: [{ id: 's1', clip: 'voice.wav', in: 0, out: 9, title: 'Ana' }] }));
  await start([], { transcript: ['We opened in the spring.', 'Um, let me start over.', 'We opened in May.'] });
  await expect(timeline().getByRole('option')).toHaveCount(1);
  await videoPart('Cut');
  await runTool(shell(), 'Cut by its words');
  const words = shell().getByRole('region', { name: 'Words', exact: true });
  await expect(words).toContainText('sends the film’s sound to your chat model’s server');
  await words.getByRole('button', { name: 'Write down what is said' }).click();
  const said = words.getByRole('listbox', { name: 'What is said' }).getByRole('option');
  await expect(said).toHaveText(['We opened in the spring.', 'Um, let me start over.', 'We opened in May.'], { timeout: 15_000 });
  await said.nth(1).click();
  await words.getByRole('button', { name: 'Take out' }).click();
  await expect(timeline().getByRole('option')).toHaveCount(2);
  await expect(said.nth(1)).toHaveAccessibleName('Um, let me start over. (taken out)');
  await expect.poll(() => saved().shots.length).toBe(2);
  const [a, b] = saved().shots as [typeof ROUGH.shots[0], typeof ROUGH.shots[0]];
  expect(a.out).toBeGreaterThan(3.5); expect(a.out).toBeLessThan(4);
  // The pause after it goes with it, so the next words follow as they were said.
  expect(b.in).toBeGreaterThan(6.5); expect(b.in).toBeLessThan(7);
  if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(300); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'video-words.png') }); }
  // The keyboard does the same: Enter puts it back, and the two pieces are one shot again.
  await shell().keyboard.press('Enter');
  await expect(timeline().getByRole('option')).toHaveCount(1);
  await expect.poll(() => saved().shots).toEqual([{ id: 's1', clip: 'voice.wav', in: 0, out: 9, title: 'Ana' }]);
  // The words are kept beside the cut, so nothing is listened to twice.
  expect(model!.audio).toHaveLength(3);
  const kept = JSON.parse(fs.readFileSync(path.join(project(), 'words.json'), 'utf8')) as { clips: Record<string, { phrases: [number, number, string][] }> };
  expect(kept.clips['voice.wav']!.phrases.map((p) => p[2])).toEqual(['We opened in the spring.', 'Um, let me start over.', 'We opened in May.']);
});

test('with nobody listening, writing captions leads to the setting for it', async () => {
  fs.writeFileSync(path.join(userData, 'preferences.json'), JSON.stringify({ listenWith: 'off', listenFallback: 'off' }));
  fs.writeFileSync(path.join(project(), 'voice.wav'), wav(2));
  fs.writeFileSync(cutFile(), JSON.stringify({ ...ROUGH, sounds: [{ id: 'a1', clip: 'voice.wav', at: 0, in: 0, out: 2, volume: 1 }] }));
  await start();
  await videoPart('Titles');
  const captions = shell().getByRole('region', { name: 'Shot' }).getByRole('region', { name: 'Captions' });
  await captions.getByRole('button', { name: 'Write captions' }).click();
  await expect(captions).toContainText('Listening is off.');
  await captions.getByRole('button', { name: 'Voice settings' }).click();
  await expect(shell().getByRole('combobox', { name: /Listen/ }).or(shell().getByRole('button', { name: /Listen (runs on|with)/ })).first()).toBeVisible();
});

test('a shot moves by points of its own: zoomed and placed at the playhead, by hand in the viewer, each a diamond on the shot', async () => {
  fs.writeFileSync(cutFile(), JSON.stringify(ROUGH));
  await start();
  type Point = { at: number; zoom: number; x: number; y: number };
  const points = () => (JSON.parse(fs.readFileSync(cutFile(), 'utf8')) as { shots: { move?: string; points?: Point[] }[] }).shots[0]!.points ?? [];
  const panel = shell().getByRole('region', { name: 'Shot' });
  const block = timeline().getByRole('option', { name: /^Shot 1: sunset\.webm/ });
  await block.click();
  const move = panel.getByRole('radiogroup', { name: 'Move' });
  // From a push in: its two ends become the first two points.
  await videoPart('Look');
  await move.getByRole('radio', { name: 'Push in' }).click();
  await move.getByRole('radio', { name: 'Your own' }).click();
  await expect.poll(() => points().map((p) => p.zoom)).toEqual([1, 1.12]);
  await expect(block.locator('.video-shot-point')).toHaveCount(2);
  // The end, closer: the slider changes the point there. The whole picture has nowhere to go; closer, it has.
  const list = panel.getByRole('group', { name: 'Points' });
  await expect(panel.getByRole('slider', { name: 'Left to right' })).toBeDisabled();
  await list.getByRole('button').last().click();
  await panel.getByRole('slider', { name: 'Picture zoom' }).fill('2');
  await expect.poll(() => points().map((p) => p.zoom)).toEqual([1, 2]);
  await panel.getByRole('slider', { name: 'Left to right' }).fill('1');
  await expect.poll(() => points()[1]!.x).toBe(0.75);
  await expect(shell().getByLabel('Viewer')).toHaveCSS('transform', /^matrix\((2|1\.99\d*), 0, 0, (2|1\.99\d*), -/);
  // By hand, near the top (a window that can't play the clip says so in the middle): dragged right, the picture shows
  // more of its left, and letting go does not play it.
  const box = (await shell().locator('.video-frame').boundingBox())!;
  await shell().mouse.move(box.x + box.width / 2, box.y + box.height * 0.08);
  await shell().mouse.down();
  await shell().mouse.move(box.x + box.width * 0.7, box.y + box.height * 0.08, { steps: 5 });
  await shell().mouse.up();
  await expect.poll(() => points()[1]!.x).toBeCloseTo(0.65, 1);
  await expect(shell().getByRole('button', { name: 'Play', exact: true })).toBeVisible();
  await shell().mouse.wheel(0, -200);
  await expect.poll(() => points()[1]!.zoom).toBeGreaterThan(2.5);
  // Stepped back a second, a third point goes in where the glide has got to; taken out again, and undone.
  await shell().keyboard.press('Shift+ArrowLeft');
  await panel.getByRole('button', { name: 'Add a point here' }).click();
  await expect.poll(() => points().length).toBe(3);
  if (process.env.MOBIUS_SCREENS) { await move.scrollIntoViewIfNeeded(); await shell().waitForTimeout(300); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'video-points.png') }); }
  await panel.getByRole('button', { name: 'Remove this point' }).click();
  await expect.poll(() => points().length).toBe(2);
  await shell().keyboard.press('Control+z');
  await expect.poll(() => points().length).toBe(3);
  // A ready-made move takes its place.
  await move.getByRole('radio', { name: 'None' }).click();
  await expect.poll(() => points().length).toBe(0);
  await expect(block.locator('.video-shot-point')).toHaveCount(0);
});

/** Clips played outside the shell: what the shell's media address would give, given to the page's own fetch. */
async function clipsHere(files: Record<string, Buffer>): Promise<void> {
  await shell().evaluate((all) => {
    const real = window.fetch.bind(window);
    window.fetch = (input, init) => {
      const address = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url, name = decodeURIComponent(address.split('/').pop() ?? '');
      if (!address.startsWith('media:') || !all[name]) return real(input, init);
      return Promise.resolve(new Response(Uint8Array.from(atob(all[name]!), (c) => c.charCodeAt(0)), { headers: { 'content-type': 'video/webm' } }));
    };
  }, Object.fromEntries(Object.entries(files).map(([k, v]) => [k, v.toString('base64')])));
}

test('color: a film look, a wheel, another shot matched, and the exported picture has it', async () => {
  fs.writeFileSync(cutFile(), JSON.stringify(ROUGH));
  await start([], {}, { 'terrace.webm': BARS, 'sunset.webm': BARS });
  const panel = shell().getByRole('region', { name: 'Shot' }), viewer = shell().getByLabel('Viewer');
  type Colored = { shots: { grade?: Record<string, unknown>; adjust?: Record<string, number>; look?: string }[] };
  const file = () => JSON.parse(fs.readFileSync(cutFile(), 'utf8')) as Colored;
  await timeline().getByRole('option', { name: /^Shot 1: sunset\.webm/ }).click();
  await videoPart('Look');
  await panel.getByRole('radiogroup', { name: 'Look' }).getByRole('radio', { name: 'Blue night' }).click();
  await expect.poll(() => file().shots[0]!.grade?.temp).toBe(-40);
  await expect(viewer).toHaveCSS('filter', /url\(.*#video-grade-/);
  await expect(panel.getByRole('radio', { name: 'Blue night' })).toHaveAttribute('aria-checked', 'true');

  // A wheel turned by the keyboard: the shadows a little towards red, over the look's blue.
  const shadows = panel.getByRole('slider', { name: 'Shadows color' });
  await shadows.press('ArrowUp');
  await expect.poll(() => (file().shots[0]!.grade?.shadows as { s: number }).s).toBe(47);
  await panel.getByRole('slider', { name: 'Shadows brightness' }).fill('10');
  await expect.poll(() => (file().shots[0]!.grade?.shadows as { l: number }).l).toBe(10);

  // The other shot takes on this one's light and color.
  await timeline().getByRole('option', { name: /^Shot 2: terrace\.webm/ }).click();
  const match = panel.getByRole('button', { name: 'Match Shot 1' });
  await expect(match).toBeEnabled({ timeout: 15_000 });
  await match.click();
  await expect.poll(() => Object.keys(file().shots[1]!.grade ?? {}).length).toBeGreaterThan(1);
  if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(400); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'video-color.png') }); }

  // The still frame saved is what the viewer shows: drawn by the canvas with the same filter, not as it was shot.
  const picture = async () => {
    fs.rmSync(path.join(project(), 'Exports'), { recursive: true, force: true });
    await runTool(shell(), 'Save still frame');
    const dir = path.join(project(), 'Exports');
    await expect.poll(() => (fs.existsSync(dir) ? fs.readdirSync(dir).length : 0)).toBe(1);
    const png = fs.readFileSync(path.join(dir, fs.readdirSync(dir)[0]!)).toString('base64');
    return shell().evaluate(async (data) => {
      const img = new Image(); img.src = `data:image/png;base64,${data}`; await img.decode();
      const c = document.createElement('canvas'); c.width = c.height = 1; const g = c.getContext('2d')!; g.drawImage(img, 0, 0, 1, 1);
      return [...g.getImageData(0, 0, 1, 1).data].slice(0, 3);
    }, png);
  };
  await timeline().getByRole('option', { name: /^Shot 1: sunset\.webm/ }).click();
  await timeline().getByRole('option', { name: /^Shot 1: sunset\.webm/ }).dblclick();
  const blue = await picture();
  await panel.getByRole('button', { name: 'Reset look' }).click();
  await expect.poll(() => file().shots[0]!.grade).toBeUndefined();
  const plain = await picture();
  expect(blue[2]! - blue[0]!).toBeGreaterThan(plain[2]! - plain[0]! + 15);
});

test('a title set in a style, coming in word by word, a second line, a wipe and the cinema\u2019s bars', async () => {
  fs.writeFileSync(cutFile(), JSON.stringify({ version: 1, shots: [{ id: 'c1', card: '#1d2b53', in: 0, out: 2, title: 'One' }, { id: 'c2', card: '#c2410c', in: 0, out: 3, title: 'Two' }] }));
  await start();
  const panel = shell().getByRole('region', { name: 'Shot' });
  await timeline().getByRole('option', { name: /^Shot 2: title card/ }).click();
  await videoPart('Titles');
  await panel.getByRole('textbox', { name: 'Title', exact: true }).fill('The long way home');
  await panel.getByRole('textbox', { name: 'Second line' }).fill('A film by nobody');
  await panel.getByRole('radiogroup', { name: 'Title style' }).getByRole('radio', { name: 'Poster' }).click();
  await panel.getByRole('radiogroup', { name: 'Title color' }).getByRole('radio', { name: 'Amber' }).click();
  await panel.getByRole('combobox', { name: 'How the title comes in' }).selectOption('rise');
  await videoPart('Look');
  await panel.getByRole('radiogroup', { name: 'Transition' }).getByRole('radio', { name: 'Wipe' }).click();
  await panel.getByRole('slider', { name: 'Transition length' }).fill('0.8');
  await expect.poll(() => saved().shots[1] as unknown).toEqual({ id: 'c2', card: '#c2410c', in: 0, out: 3, title: 'The long way home', dissolve: 0.8, between: 'wipe', titleUnder: 'A film by nobody', titleStyle: 'poster', titleIn: 'rise', titleColor: '#ffb000' });
  if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(300); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'video-transitions.png') }); }
  await videoPart('Titles');
  if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(300); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'video-titles.png') }); }
  await shell().keyboard.press('Escape');
  await filmSettings();
  await shell().getByRole('checkbox', { name: 'Cinema bars' }).check();
  await expect.poll(() => (saved() as unknown as { bars?: boolean }).bars).toBe(true);
  await expect(shell().locator('.video-frame .video-title')).toContainText('A film by nobody');
});

test('a film on a background keeps it through a transition, under the bars and a caption, with a round clip over it, in the viewer and in the film made', async () => {
  const film = {
    version: 1, background: 'ocean', bars: true,
    shots: [{ id: 's1', clip: 'terrace.webm', in: 0, out: 1.5, grade: { vignette: 100 } }, { id: 's2', clip: 'sunset.webm', in: 1, out: 3, title: 'Harbour', dissolve: 1, between: 'wipe' }],
    overlays: [{ id: 'v1', clip: 'sunset.webm', at: 0, in: 0, out: 3.5, place: 'br', volume: 0, round: true }],
    captions: [{ id: 'c1', at: 0, end: 3.5, text: 'Down by the water' }],
  };
  fs.writeFileSync(cutFile(), JSON.stringify(film));
  await start([], {}, { 'terrace.webm': BARS, 'sunset.webm': BARS });
  await expect(timeline().getByRole('option')).toHaveCount(2);
  const frame = shell().locator('.video-frame');
  await expect(frame.locator('.video-stand')).toHaveAttribute('data-on', 'true');
  await expect(frame.locator('.video-stand .video-over'), 'the vignette stays on the picture').toHaveCount(1);
  await expect(frame.locator('.video-overlay')).toHaveAttribute('data-round', 'true');
  await expect(frame.locator('.video-caption')).toHaveText('Down by the water');

  // Made as WebM: a computer without a graphics card, as Windows CI is, can't play an MP4 back in the window.
  await shell().evaluate(() => {
    const real = MediaRecorder.isTypeSupported.bind(MediaRecorder);
    MediaRecorder.isTypeSupported = (mime: string) => !mime.startsWith('video/mp4') && real(mime);
    (window as unknown as { mobius: Record<string, unknown> }).mobius.mp4 = undefined;
  });
  await shell().getByRole('button', { name: 'Export', exact: true }).click();
  await expect(shell().getByRole('status').filter({ hasText: 'Saved the film as Exports/Offsite recap.' })).toBeVisible({ timeout: 60_000 });
  const dir = path.join(project(), 'Exports'), name = fs.readdirSync(dir)[0]!;
  expect(name).toBe('Offsite recap.webm');
  const seen = await shell().evaluate(async ({ data, type }) => {
    const v = document.createElement('video');
    // Not fetched as a data address: the window's own rules (connect-src in interface_files.rs) don't allow one.
    v.muted = true; v.src = URL.createObjectURL(new Blob([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], { type }));
    await new Promise((ok, no) => { v.onloadeddata = ok; v.onerror = no; });
    const c = document.createElement('canvas'), g = c.getContext('2d', { willReadFrequently: true })!, out: Record<string, number[]>[] = [];
    c.width = 640; c.height = 360;
    const read = (x: number, y: number) => [...g.getImageData(Math.round(640 * x), Math.round(360 * y), 1, 1).data].slice(0, 3);
    // Before the transition, half way through it, and after.
    for (const t of [0.7, 2, 3]) {
      await new Promise((ok) => { v.onseeked = ok; v.currentTime = t; });
      g.drawImage(v, 0, 0, 640, 360);
      out.push({ beside: read(0.012, 0.5), bar: read(0.5, 0.03), picture: read(0.3, 0.5) });
    }
    return out;
  }, { data: fs.readFileSync(path.join(dir, name)).toString('base64'), type: 'video/webm' });
  for (const { beside, bar, picture } of seen) {
    // The ocean's blue beside the picture, black bars over both.
    expect(beside![2]! - beside![0]!, JSON.stringify(seen)).toBeGreaterThan(40);
    expect(Math.max(...bar!), JSON.stringify(seen)).toBeLessThan(30);
    expect(Math.abs(picture![2]! - beside![2]!) + Math.abs(picture![0]! - beside![0]!), JSON.stringify(seen)).toBeGreaterThan(40);
  }
  if (process.env.MOBIUS_SCREENS) fs.copyFileSync(path.join(dir, name), path.join(process.env.MOBIUS_SCREENS, `film-on-background${path.extname(name)}`));
});

/** Make a shot, from Nothing connected to one kept, with a stand-in service; `join` starts and ends it on the shots beside it. */
async function makeShots(join: boolean): Promise<void> {
  // A stand-in for OpenRouter's videos: each is asked after once before it is done, and the film is five seconds of bars.
  const asked: { model: string; prompt: string; duration: number; aspect_ratio: string; generate_audio: boolean; frame_images?: { frame_type: string; image_url: { url: string } }[] }[] = [];
  const looks = new Map<string, number>();
  const maker = http.createServer((req, res) => {
    const parts: Buffer[] = [];
    req.on('data', (c: Buffer) => parts.push(c));
    req.on('end', () => {
      const json = (status: number, body: unknown) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
      const job = /\/videos\/(job-\d+)/.exec(req.url ?? '')?.[1] ?? '';
      if (req.method === 'POST') { asked.push(JSON.parse(Buffer.concat(parts).toString('utf8'))); return json(202, { id: `job-${asked.length}`, status: 'pending' }); }
      if (req.url?.includes('/content')) return res.writeHead(200, { 'content-type': 'video/webm' }).end(BARS);
      looks.set(job, (looks.get(job) ?? 0) + 1);
      return json(200, looks.get(job)! > 1 ? { id: job, status: 'completed', usage: { cost: 0.4 } } : { id: job, status: 'in_progress' });
    });
  });
  await new Promise<void>((r) => maker.listen(0, '127.0.0.1', () => r()));
  try {
    fs.writeFileSync(cutFile(), JSON.stringify(ROUGH));
    await start([], {}, undefined, null, { MOBIUS_TEST_PROVIDER: `openrouter=http://127.0.0.1:${(maker.address() as AddressInfo).port}/v1` });
    await timeline().getByRole('option').first().click({ button: 'right' });
    await shell().getByRole('menuitem', { name: join ? 'Make a shot to the next…' : 'Make a shot after this…' }).click();
    const panel = shell().getByRole('region', { name: 'Make a shot' });
    // Nothing connected: it says so, with the way to Settings.
    await expect(panel.getByRole('button', { name: 'Connect a service…' })).toBeVisible();
    await shell().evaluate(async () => { await window.mobius.providers!.setKey('openrouter', 'sk-or-e2e-12345678'); });
    await panel.getByRole('combobox', { name: 'Made with' }).click();
    await shell().getByRole('option', { name: 'Veo 3.1 Fast' }).click();
    await expect(panel.getByRole('radio', { name: join ? 'Join two shots' : 'Words' })).toBeChecked();
    if (join) await expect(panel).toContainText('Starts on the last picture of sunset and ends on the first of terrace.');
    await panel.getByRole('combobox', { name: 'Length' }).click();
    await shell().getByRole('option', { name: '4 seconds' }).click();
    await panel.getByRole('textbox', { name: 'What happens in the shot' }).fill('The camera glides over the water');
    const make = panel.getByRole('button', { name: /^Make/ });
    await expect(make).toHaveText('Make 2 shots · about $0.80');
    await make.click();
    // Both arrive, and the first is tried between the two, dashed and not kept yet.
    const takes = panel.getByRole('region', { name: 'Takes' });
    await expect(takes.getByRole('button', { name: /^Try / })).toHaveCount(2);
    expect(asked).toHaveLength(2);
    expect(asked[0]).toMatchObject({ model: 'google/veo-3.1-fast', prompt: 'The camera glides over the water', duration: 4, aspect_ratio: '16:9', generate_audio: true });
    if (!join) expect(asked[0]!.frame_images).toBeUndefined();
    else expect(asked[0]!.frame_images!.map((f) => [f.frame_type, f.image_url.url.startsWith('data:image/jpeg;base64,')])).toEqual([['first_frame', true], ['last_frame', true]]);
    await expect(timeline().getByRole('option')).toHaveCount(3);
    await expect(shell().locator('.video-shot[data-draft]')).toHaveCount(1);
    const draft = () => (saved().shots as { id: string; clip: string; draft?: boolean }[]).findIndex((s) => s.draft);
    await expect.poll(draft).toBe(1);
    const first = saved().shots[1]!.clip;
    // The other take goes in its place.
    await takes.locator('button[aria-pressed="false"]').click();
    await expect.poll(() => saved().shots[1]!.clip).not.toBe(first);
    expect(saved().shots).toHaveLength(3);
    const second = saved().shots[1]!.clip;
    // Discarded: out of the film and the footage, kept aside. The first is then tried again and kept.
    await takes.getByRole('button', { name: 'Discard' }).click();
    await expect.poll(() => fs.existsSync(path.join(project(), 'Discarded', second))).toBe(true);
    await expect(timeline().getByRole('option')).toHaveCount(2);
    await timeline().getByRole('option').first().click({ button: 'right' });
    await shell().getByRole('menuitem', { name: join ? 'Make a shot to the next…' : 'Make a shot after this…' }).click();
    await shell().getByRole('button', { name: `Try ${first} in the film` }).click();
    await expect(takes).toContainText('Cost $0.40, with Veo 3.1 Fast.');
    await takes.getByRole('button', { name: 'Keep in the film' }).click();
    await expect(shell().locator('.video-shot[data-draft]')).toHaveCount(0);
    await expect.poll(() => [saved().shots[1]!.clip, draft()]).toEqual([first, -1]);
    expect(JSON.parse(fs.readFileSync(path.join(project(), 'made.json'), 'utf8')).takes).toMatchObject([{ clip: first, words: 'The camera glides over the water', cost: 0.4, kept: true }]);
  } finally { maker.close(); }
}
test('Make a shot: two from words, tried in the film after the chosen shot, one kept and one discarded', () => makeShots(false));
test('Make a shot: two that join two shots start and end on their pictures', { tag: '@shell', annotation: { type: 'needs the shell', description: "clips play through the shell's media address" } }, () => makeShots(true));
test('Make a shot on this computer: from words, for nothing and without sound; one it could not make says why', async () => {
  // A stand-in for the program that makes them: the second one runs out of memory.
  const asked: { prompt: string; video_frames: number; width: number }[] = [], looks = new Map<string, number>();
  const maker = http.createServer((req, res) => {
    const parts: Buffer[] = [];
    req.on('data', (c: Buffer) => parts.push(c));
    req.on('end', () => {
      const json = (status: number, body: unknown) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
      if (req.method === 'POST') { asked.push(JSON.parse(Buffer.concat(parts).toString('utf8'))); return json(202, { id: `job-${asked.length}`, status: 'queued' }); }
      const job = /job-\d+/.exec(req.url ?? '')?.[0] ?? '';
      looks.set(job, (looks.get(job) ?? 0) + 1);
      if (looks.get(job)! < 2) return json(200, { status: 'generating' });
      return json(200, job === 'job-2' ? { status: 'failed', error: { code: 'x', message: 'ggml: failed to allocate buffer' } } : { status: 'completed', result: { b64_json: BARS.toString('base64'), mime_type: 'video/webm' } });
    });
  });
  await new Promise<void>((r) => maker.listen(0, '127.0.0.1', () => r()));
  try {
    fs.writeFileSync(cutFile(), JSON.stringify(ROUGH));
    const shot = async (name: string) => {
      if (!process.env.MOBIUS_SCREENS) return;
      for (const colorScheme of ['light', 'dark'] as const) {
        await shell().emulateMedia({ colorScheme });
        await shell().waitForTimeout(400);
        await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, `${name}-${colorScheme}.png`) });
      }
      await shell().emulateMedia({ colorScheme: 'light' });
    };
    await start([], {}, undefined, null, { MOBIUS_CLIP_URL: `http://127.0.0.1:${(maker.address() as AddressInfo).port}` });
    await timeline().getByRole('option').first().click({ button: 'right' });
    await shell().getByRole('menuitem', { name: 'Make a shot after this…' }).click();
    const panel = shell().getByRole('region', { name: 'Make a shot' });
    await expect(panel.getByRole('combobox', { name: 'Made with' })).toHaveText(/FastWan 2\.2/);
    await expect(panel).toContainText('Free, and nothing is sent anywhere. These shots have no sound.');
    await expect(panel.getByRole('switch', { name: 'With its own sound' })).toHaveCount(0);
    await panel.getByRole('textbox', { name: 'What happens in the shot' }).fill('Fog rolls over the harbor');
    const make = panel.getByRole('button', { name: /^Make/ });
    await expect(make).toHaveText('Make 2 shots');
    await make.click();
    const takes = panel.getByRole('region', { name: 'Takes' });
    await expect(takes.getByRole('button', { name: /^Try / })).toHaveCount(1);
    await expect(takes.getByRole('alert')).toContainText('the graphics card ran out of memory');
    await expect(takes).toContainText('Free, with FastWan 2.2.');
    expect(asked[0]).toMatchObject({ prompt: 'Fog rolls over the harbor', video_frames: 81, width: 832 });
    await shot('video-here');
    await takes.getByRole('button', { name: 'Keep in the film' }).click();
    await expect.poll(() => (saved().shots as { clip: string }[]).map((s) => s.clip)[1]).toMatch(/\.webm$/);
  } finally { maker.close(); }
});

/** Every service a film's parts are made by, standing in: shots (OpenRouter), songs (ace-server), sounds and a voice. `refuse` says no to the first of the shots. */
async function studioOfStandIns(refuse = false) {
  const shots: { prompt: string; duration: number; aspect_ratio: string; generate_audio: boolean; frame_images?: unknown[] }[] = [], songs: Record<string, unknown>[] = [], sounds: { prompt: string }[] = [], read: string[] = [];
  let no = refuse;
  const server = http.createServer((req, res) => {
    const parts: Buffer[] = [];
    req.on('data', (c: Buffer) => parts.push(c));
    req.on('end', () => {
      const url = req.url ?? '', body = () => JSON.parse(Buffer.concat(parts).toString('utf8'));
      const json = (status: number, v: unknown) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(v));
      const sound = (s: number) => res.writeHead(200, { 'content-type': 'audio/wav' }).end(wav(s));
      if (req.method === 'POST' && url.endsWith('/videos')) {
        if (no) { no = false; return json(402, { error: { message: 'Your account is out of credit.' } }); }
        shots.push(body());
        return json(202, { id: `job-${shots.length}`, status: 'pending' });
      }
      if (url.includes('/content')) return res.writeHead(200, { 'content-type': 'video/webm' }).end(BARS);
      if (url.includes('/videos/job-')) return json(200, { id: 'job', status: 'completed', usage: { cost: 0.4 } });
      if (url === '/lm') { songs.push(body()); return json(200, { id: 'l1' }); }
      if (url === '/job?id=l1&result=1') return json(200, [{ bpm: 90, keyscale: 'G major', timesignature: '4', duration: 45, ...songs.at(-1), audio_codes: '1' }]);
      if (url === '/synth') return json(200, { id: 's1' });
      if (url === '/job?id=s1&result=1') return sound(45);
      if (url.startsWith('/job?id=')) return json(200, { status: 'done' });
      if (url === '/sfx') { sounds.push(body()); return sound(3); }
      if (url === '/v1/audio/speech') { read.push(body().input); return sound(2); }
      return res.writeHead(404).end('no');
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return { url, shots, songs, sounds, read, close: () => server.close() };
}
const PLAN = {
  project: 'Offsite recap', says: 'Two shots come from your footage. For the rest I would use what suits each one.', shape: '16:9',
  shots: [
    { kind: 'title', name: 'Title', title: 'The Last Cape', seconds: 2, color: '#16323a' },
    { kind: 'footage', name: 'Sunset', clip: 'sunset.webm', in: 1, seconds: 2 },
    { kind: 'new', name: 'Bay to headland', joins: true, words: 'The camera glides along the coast', seconds: 4 },
    { kind: 'footage', name: 'Terrace', clip: 'terrace.webm', seconds: 2 },
    { kind: 'animation', name: 'The route', file: 'motion/Trip/Route.json' },
  ],
  music: { words: 'Slow, warm guitar' },
  lines: [{ at: 1, text: 'We drove south until the road ran out.' }],
  sounds: [{ at: 0, seconds: 3, words: 'waves on a beach' }],
};
type FilmCut = { shots: { clip?: string; card?: string; title?: string; in: number; out: number; making?: string }[]; sounds?: { clip: string; at: number }[]; music?: { clip: string; volume: number } };
const filmCut = () => saved() as unknown as FilmCut;
const plan = () => JSON.parse(fs.readFileSync(path.join(project(), '.film-plan.json'), 'utf8')) as { state: string; before?: string | null; parts: { name: string; kind: string; state?: string; out?: boolean; message?: string; take?: string }[] };

async function planFilm(services: { url: string }, more: object[] = []): Promise<Locator> {
  fs.mkdirSync(path.join(userData, 'workspace', 'motion', 'Trip'), { recursive: true });
  fs.writeFileSync(path.join(userData, 'workspace', 'motion', 'Trip', 'Route.json'), JSON.stringify({ version: 1, stage: { w: 320, h: 180, fps: 15, duration: 1, background: '#efe6cf' }, layers: [] }));
  fs.writeFileSync(cutFile(), JSON.stringify(ROUGH));
  fs.writeFileSync(path.join(userData, 'preferences.json'), JSON.stringify({ agentPrivateUrls: true, soundUrl: services.url, speakWith: 'local', speakUrl: `${services.url}/v1` }));
  await start([callsTool('video-plan_film', { ...PLAN, shots: [...PLAN.shots, ...more] }), says(['The new shot is the only one that costs money.'])], {}, { 'terrace.webm': BARS, 'sunset.webm': BARS },
    null, { MOBIUS_TEST_PROVIDER: `openrouter=${services.url}/v1`, MOBIUS_LOOP_URL: services.url });
  await shell().evaluate(async () => { await window.mobius.providers!.setKey('openrouter', 'sk-or-e2e-12345678'); await window.mobius.providers!.useVideo!('openrouter', 'google/veo-3.1-fast'); });
  const say = shell().getByRole('textbox', { name: 'Message Mobius' });
  await say.fill('Make a short film of the Cape trip, with music and a few words');
  await say.press('Enter');
  const card = shell().getByRole('region', { name: 'The film planned for Offsite recap' });
  await expect(card).toBeVisible({ timeout: 15_000 });
  return card;
}

test('a whole film from one ask: the plan with its prices, nothing made before Make it, then every part in the film', async () => {
  test.setTimeout(120_000);
  const services = await studioOfStandIns();
  try {
    const card = await planFilm(services), row = (name: string | RegExp) => card.getByRole('listitem').filter({ hasText: name });
    await expect(card).toContainText('Two shots come from your footage.');
    await expect(row('2 shots')).toContainText('Cut from your footage');
    await expect(row('2 shots')).toContainText('Free');
    await expect(row('Bay to headland, 4 s')).toContainText('$0.32');
    await expect(row('A song')).toContainText('Slow, warm guitar. Opens in Music');
    await expect(row('Your words, read')).toContainText('1 line');
    await expect(card.locator('.film-total')).toHaveText('About$0.32');
    // In Video the plan stands over the film there is, which has not changed; nothing was asked of any service.
    await expect(shell().getByRole('list', { name: 'Planned shots' }).getByRole('listitem')).toHaveText(['Title', 'Sunset', 'Bay to headland', 'Terrace', 'The route']);
    await expect(shell().getByRole('status', { name: 'A planned film' })).toContainText('Nothing has been made or spent yet.');
    expect([services.shots.length, services.songs.length, services.sounds.length, services.read.length, JSON.stringify(saved())]).toEqual([0, 0, 0, 0, JSON.stringify(ROUGH)]);
    for (const scheme of process.env.MOBIUS_SCREENS ? ['light', 'dark'] as const : []) { await shell().emulateMedia({ colorScheme: scheme }); await shell().waitForTimeout(1200); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS!, `film-plan-${scheme}.png`) }); }
    // The new shot left out, and put back. On a busy computer a plan read in between arrives after the second choice.
    await shell().evaluate(() => {
      const video = window.mobius.video!, read = video.plan!, save = video.savePlan!;
      video.savePlan = async (project, next) => { await new Promise((done) => { setTimeout(done, 250); }); return save(project, next); };
      video.plan = async (project) => { const got = await read(project); if (JSON.stringify(got).includes('"out":true')) await new Promise((done) => { setTimeout(done, 700); }); return got; };
    });
    await card.getByRole('button', { name: 'Skip the new shot' }).click();
    await expect(card.locator('.film-total')).toHaveText('AboutFree');
    await expect(row('Bay to headland')).toContainText('Left out');
    await card.getByRole('button', { name: 'Put the paid ones back' }).click();
    await expect(card.locator('.film-total')).toHaveText('About$0.32');
    await shell().waitForTimeout(1000);
    await expect(card.locator('.film-total')).toHaveText('About$0.32');
    // A row opens to what is in it.
    await row('Your words, read').getByRole('button').first().click();
    await expect(card).toContainText('“We drove south until the road ran out.”');

    // Put back and made in one go, before the window has drawn the choice: what is made is what was chosen.
    await card.getByRole('button', { name: 'Skip the new shot' }).click();
    await expect(card.locator('.film-total')).toHaveText('AboutFree');
    await card.evaluate((el) => {
      const press = (name: string) => [...el.querySelectorAll('button')].find((b) => b.textContent === name)!.click();
      press('Put the paid ones back');
      press('Make it');
    });
    await expect(card).toContainText('The film is made. It cost $0.40.', { timeout: 90_000 });
    // The shot started on the last picture before it and ended on the first after.
    expect(services.shots).toHaveLength(1);
    expect(services.shots[0]).toMatchObject({ prompt: 'The camera glides along the coast', duration: 4, aspect_ratio: '16:9', generate_audio: false });
    expect(services.shots[0]!.frame_images).toHaveLength(2);
    expect(services.songs[0]).toMatchObject({ caption: 'Slow, warm guitar', lyrics: '[Instrumental]' });
    expect([services.sounds.map((s) => s.prompt), services.read]).toEqual([['waves on a beach'], ['We drove south until the road ran out.']]);
    await expect.poll(() => filmCut().shots.map((s) => s.making ?? '')).toEqual(['', '', '', '', '']);
    await expect.poll(() => filmCut().music?.clip).toBeTruthy();
    const film = filmCut();
    expect(film.shots[0]).toMatchObject({ card: '#16323a', title: 'The Last Cape' });
    expect(film.shots.slice(1).map((s) => s.clip!.replace(/\.\w+$/, ''))).toEqual(['sunset', expect.stringContaining('The camera glides'), 'terrace', 'The route']);
    expect(film.sounds!.map((s) => s.at).sort()).toEqual([0, 1]);
    expect(film.music!.volume).toBe(0.3);
    for (const clip of [...film.shots.slice(1).map((s) => s.clip!), ...film.sounds!.map((s) => s.clip), film.music!.clip]) expect(fs.existsSync(path.join(project(), clip)), clip).toBe(true);
    // The song is one of its own in Music.
    expect(JSON.parse(fs.readFileSync(path.join(userData, 'workspace', 'studio', 'Songs', 'Offsite recap.json'), 'utf8')).sung.prompt).toBe('Slow, warm guitar');
    expect(plan().state).toBe('made');
    if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(800); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'film-made.png') }); }
    // And the film there was before comes back.
    await card.getByRole('button', { name: 'Put the old film back' }).click();
    await expect.poll(() => filmCut().shots.map((s) => s.clip)).toEqual(['sunset.webm', 'terrace.webm']);
  } finally { services.close(); }
});

test('a film whose new shot is refused keeps its place, says why, and makes only that one again', async () => {
  test.setTimeout(120_000);
  const services = await studioOfStandIns(true);
  try {
    // A 3D scene and a photo are in this one as well.
    const work = path.join(userData, 'workspace');
    fs.mkdirSync(path.join(work, 'scene', 'Trip'), { recursive: true });
    fs.writeFileSync(path.join(work, 'scene', 'Trip', 'Camera.json'), JSON.stringify({ version: 1, world: { colour: '#c0562f', strength: 1 }, camera: 'camera', animation: { fps: 12, start: 1, end: 12 }, objects: [
      { id: 'cube', name: 'Cube', kind: 'cube', at: [0, 0, 0], turn: [0, 0, 0], scale: [1, 1, 1] },
      { id: 'camera', name: 'Camera', kind: 'camera', at: [7.4, -6.9, 5], turn: [68.4, 0, 47], scale: [1, 1, 1], camera: { lens: 50 } }] }));
    fs.mkdirSync(path.join(work, 'photos', 'Cape'), { recursive: true });
    fs.writeFileSync(path.join(work, 'photos', 'Cape', 'Dot.png'), Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'));
    const card = await planFilm(services, [{ kind: 'scene', name: 'The camera', file: 'scene/Trip/Camera.json' }, { kind: 'picture', name: 'The dot', file: 'photos/Cape/Dot.png', seconds: 1 }]);
    // Made from Video this time.
    await shell().getByRole('status', { name: 'A planned film' }).getByRole('button', { name: 'Make it, about $0.32' }).click();
    await expect(card).toContainText('One part is not made. The rest is in the film.', { timeout: 90_000 });
    const row = card.getByRole('listitem').filter({ hasText: 'Bay to headland' });
    await expect(row).toContainText('Not made');
    await expect(row).toContainText('out of credit');
    await expect.poll(() => filmCut().shots.slice(-2).map((s) => [s.clip?.replace(/\.\w+$/, ''), s.out])).toEqual([['The camera', 1], ['The dot', 1]]);
    await expect.poll(() => filmCut().shots.filter((s) => s.making).length).toBe(1);
    await expect(timeline().getByRole('option', { name: /^Shot 3: to make/ })).toBeVisible();
    await card.getByRole('button', { name: 'Try again', exact: true }).click();
    await expect(card).toContainText('The film is made.', { timeout: 60_000 });
    await expect.poll(() => filmCut().shots.filter((s) => s.making).length).toBe(0);
    expect([services.shots.length, services.songs.length, services.sounds.length, services.read.length]).toEqual([1, 1, 1, 1]);
  } finally { services.close(); }
});
