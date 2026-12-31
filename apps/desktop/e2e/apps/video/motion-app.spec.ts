import { expect, test, type Locator } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { deskFrom, launch, resizeWindow, startFixture, type Fixture, type Launched, removeTestData, graphicsCardEncoder } from '../../harness';
import { callsTool, says, startModel, type ModelFixture, type ModelReply } from '../../model-fixture';

type Key = { t: number; v: number | string; ease?: string };
type Layer = { id: string; kind: string; name: string; in: number; out: number; text?: string; props: Record<string, number | string | Key[]> };
type Comp = { version: 1; stage: { w: number; h: number; fps: number; duration: number; background: string }; layers: Layer[] };

const EMPTY: Comp = { version: 1, stage: { w: 1920, h: 1080, fps: 30, duration: 4, background: '#101418' }, layers: [] };

let fixture: Fixture;
let mobius: Launched | undefined;
let model: ModelFixture | undefined;
let userData: string;
test.beforeEach(async () => {
  fixture = await startFixture();
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-motion-'));
  fs.mkdirSync(path.join(userData, 'workspace', 'motion', 'Club'), { recursive: true });
  fs.writeFileSync(file(), JSON.stringify(EMPTY));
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
function file() { return path.join(userData, 'workspace', 'motion', 'Club', 'Intro.json'); }
const saved = () => JSON.parse(fs.readFileSync(file(), 'utf8')) as Comp;
const view = (): Locator => shell().getByRole('region', { name: 'Animation: Intro' });
const stage = (): Locator => view().getByRole('application', { name: 'Stage' });
const panel = (): Locator => shell().locator('.mo-panel');
const timeline = (): Locator => view().getByRole('group', { name: 'Timeline' });
const shot = async (name: string) => {
  if (!process.env.MOBIUS_SCREENS) return;
  await shell().waitForTimeout(300);
  await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, name) });
};

async function start(replies: ModelReply[] = []): Promise<void> {
  model = await startModel(replies);
  mobius = await launch(fixture.origin + '/', { userData, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
  await expect(shell().getByRole('textbox', { name: 'Message Mobius' })).toBeEnabled({ timeout: 15_000 });
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Motion');
  await shell().keyboard.press('Enter');
  await shell().getByRole('button', { name: 'Intro', exact: true }).click();
  await expect(stage()).toBeVisible();
}

/** Drags across the stage from one fraction of it to another. */
async function dragOnStage(from: [number, number], to: [number, number]): Promise<void> {
  const box = (await stage().boundingBox())!;
  await shell().mouse.move(box.x + box.width * from[0], box.y + box.height * from[1]);
  await shell().mouse.down();
  await shell().mouse.move(box.x + box.width * ((from[0] + to[0]) / 2), box.y + box.height * ((from[1] + to[1]) / 2), { steps: 4 });
  await shell().mouse.move(box.x + box.width * to[0], box.y + box.height * to[1], { steps: 4 });
  await shell().mouse.up();
}

/** Puts the playhead at `t` seconds by clicking the ruler. */
async function scrubTo(t: number, duration = 4): Promise<void> {
  const ruler = timeline().getByRole('slider', { name: 'Playhead' });
  const box = (await ruler.boundingBox())!;
  await ruler.click({ position: { x: (box.width * t) / duration, y: box.height / 2 } });
}

/** One of the bar's Share rows. */
const share = async (row: string) => {
  await shell().getByRole('button', { name: 'Share', exact: true }).click();
  await shell().getByRole('menuitem', { name: row }).click();
};

test('an animation is layers on a stage: draw a shape, key its place over time with an ease, add a ready-made move and words, play it, and it keeps as JSON', async () => {
  await start();
  await expect(shell().getByLabel('This animation', { exact: true })).toContainText('1920 × 1080');
  await shot('motion-empty.png');

  // Draw a rectangle with the R key.
  await stage().click({ position: { x: 4, y: 4 } });
  await shell().keyboard.press('r');
  await expect(shell().getByRole('button', { name: 'Rectangle', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await dragOnStage([0.15, 0.35], [0.4, 0.65]);
  await expect.poll(() => saved().layers.length).toBe(1);
  const rect = saved().layers[0]!;
  expect(rect.kind).toBe('rect');
  expect(rect.name).toBe('Rectangle 1');
  await expect(timeline().getByRole('button', { name: 'Rectangle 1', exact: true })).toHaveAttribute('aria-pressed', 'true');

  // All settings: make its place move, a first point at the start. At one second, a new place makes a second point.
  await panel().getByRole('button', { name: 'All settings' }).click();
  await panel().getByRole('button', { name: 'Move Left to right' }).click();
  await expect.poll(() => Array.isArray(saved().layers[0]?.props.x)).toBe(true);
  await scrubTo(1);
  await expect(shell().getByLabel('Time', { exact: true })).toHaveText('1 of 4 s');
  const place = panel().getByRole('spinbutton', { name: 'Left to right' });
  await place.fill('1400');
  await expect.poll(() => (saved().layers[0]?.props.x as Key[] | undefined)?.length).toBe(2);
  expect(saved().layers[0]!.props.x).toEqual([{ t: 0, v: (rect.props.x as number) }, { t: 1, v: 1400 }]);

  // Halfway there the shape is halfway along.
  await scrubTo(0.5);
  const half = Number(await place.inputValue());
  expect(Math.abs(half - ((rect.props.x as number) + 1400) / 2)).toBeLessThan(40);

  // Its line and points are under the layer in the timeline; choosing the first sets how it leaves.
  await timeline().getByRole('button', { name: 'Left to right at 0 seconds' }).click();
  const point = panel().getByRole('group', { name: 'This point' });
  await expect(point).toContainText('Left to right, at 0 seconds');
  await point.getByRole('radio', { name: 'Settles' }).click();
  await expect.poll(() => (saved().layers[0]?.props.x as Key[] | undefined)?.[0]?.ease).toBe('out');
  await shot('motion-keys.png');
  await panel().getByRole('button', { name: 'Back' }).click();

  // A ready-made move: fade in from the playhead.
  await scrubTo(0);
  await shell().getByRole('button', { name: 'Animate', exact: true }).click();
  await shell().getByRole('menuitem', { name: 'Fade in' }).click();
  await expect.poll(() => { const o = saved().layers[0]?.props.opacity; return Array.isArray(o) ? o.map((k) => k.v) : o; }).toEqual([0, 1]);

  // Words: the T tool and a click on the stage, then type in the Inspector.
  await stage().click({ position: { x: 4, y: 4 } });
  await shell().keyboard.press('t');
  const box = (await stage().boundingBox())!;
  await shell().mouse.click(box.x + box.width * 0.7, box.y + box.height * 0.3);
  await expect.poll(() => saved().layers.length).toBe(2);
  await panel().getByRole('button', { name: 'Look' }).click();
  await shell().getByRole('textbox', { name: 'Words' }).fill('Spring fair');
  await expect.poll(() => saved().layers[1]?.text).toBe('Spring fair');
  await expect(stage().locator('text').filter({ hasText: 'Spring fair' })).toHaveCount(1);

  // Play: the clock runs; Stop holds it.
  await shell().getByRole('button', { name: 'Play', exact: true }).click();
  await expect.poll(async () => (await shell().getByLabel('Time', { exact: true }).textContent()) ?? '').not.toMatch(/^0(\.0)? /);
  await shell().getByRole('button', { name: 'Stop', exact: true }).click();
  await scrubTo(0.8);
  await shot('motion-stage.png');

  // Delete the text layer with the Delete key; undo brings it back.
  await timeline().getByRole('button', { name: 'Text 1', exact: true }).click();
  await view().locator('.mo-stage-wrap').focus();
  await shell().keyboard.press('Delete');
  await expect.poll(() => saved().layers.length).toBe(1);
  await shell().keyboard.press('Control+z');
  await expect.poll(() => saved().layers.length).toBe(2);
});

test('a layer comes in, moves and goes out by choosing pictures, and the time is a slider that keeps one undo', async () => {
  const props = { x: 960, y: 500, w: 400, h: 200, scale: 1, rotation: 0, opacity: 1, fill: '#ffffff' };
  fs.writeFileSync(file(), JSON.stringify({ ...EMPTY, layers: [{ id: 'l1', kind: 'text', name: 'Title', in: 0, out: 4, text: 'Kestrel', props }] }));
  await start();
  await timeline().getByRole('button', { name: 'Title', exact: true }).click();
  await panel().getByRole('button', { name: 'Slide', exact: true }).click();
  await expect.poll(() => saved().layers[0]!.props.y).toEqual([{ t: 0, v: 770, ease: 'out' }, { t: 0.7, v: 500 }]);
  await expect(timeline()).toContainText('Slides up');
  await panel().getByRole('button', { name: 'Going left' }).click();
  await expect.poll(() => saved().layers[0]!.props.x).toEqual([{ t: 0, v: 1230, ease: 'out' }, { t: 0.7, v: 960 }]);
  expect(saved().layers[0]!.props.y).toBe(500);
  // Later: the whole move goes, as it was.
  await panel().getByRole('slider', { name: 'Starts at' }).focus();
  for (let i = 0; i < 3; i += 1) await shell().keyboard.press('Shift+ArrowRight');
  await expect.poll(() => (saved().layers[0]!.props.x as Key[]).map((k) => k.t)).toEqual([1, 1.7]);
  // Going out is its own; taking coming in away leaves it, and the layer where it was.
  await panel().getByRole('radio', { name: 'Goes out' }).click();
  await panel().getByRole('button', { name: 'Fade', exact: true }).click();
  await expect(timeline()).toContainText('Fades out');
  await shot('motion-moves.png');
  await panel().getByRole('radio', { name: 'Comes in' }).click();
  await panel().getByRole('button', { name: 'No move' }).click();
  await expect.poll(() => saved().layers[0]!.props).toEqual({ ...props, opacity: [{ t: 3.5, v: 1, ease: 'in' }, { t: 4, v: 0 }] });
});

test('animation settings change the stage size, frame rate and length', async () => {
  await start();
  await shell().getByRole('button', { name: 'Settings…' }).first().click();
  const dialog = shell().getByRole('dialog', { name: 'Animation settings' });
  await dialog.getByRole('radio', { name: /^Square/ }).click();
  await dialog.getByRole('radio', { name: '60', exact: true }).click();
  await dialog.getByRole('spinbutton', { name: 'Length (s)' }).fill('6');
  await expect.poll(() => saved().stage).toMatchObject({ w: 1080, h: 1080, fps: 60, duration: 6 });
  await shot('motion-settings.png');
  await dialog.getByRole('button', { name: 'Done' }).click();
  await expect(shell().getByLabel('Time', { exact: true })).toContainText('of 6 s');
});

test('an animation goes out as a Lottie file, and a Lottie file comes in as layers', async () => {
  const comp: Comp = { ...EMPTY, layers: [
    { id: 'l1', kind: 'rect', name: 'Band', in: 0, out: 4, props: { x: [{ t: 0, v: 400, ease: 'out' }, { t: 1, v: 960 }], y: 540, w: 800, h: 200, scale: 1, rotation: 0, opacity: 1, fill: '#7c5cff' } },
  ] };
  fs.writeFileSync(file(), JSON.stringify(comp));
  await start();
  await share('Export as Lottie…');
  const out = path.join(userData, 'workspace', 'motion', 'Club', 'Intro files', 'Intro Lottie.json');
  await expect.poll(() => fs.existsSync(out)).toBe(true);
  await expect(view().getByRole('status')).toContainText('Saved as Lottie');
  const lottie = JSON.parse(fs.readFileSync(out, 'utf8')) as { fr: number; op: number; w: number; layers: { nm: string; ty: number; ks: { p: { x: { a: number; k: { t: number; s: number[] }[] } } } }[] };
  expect([lottie.fr, lottie.op, lottie.w]).toEqual([30, 120, 1920]);
  expect(lottie.layers.map((l) => l.nm)).toEqual(['Band', 'Background']);
  expect(lottie.layers[0]!.ks.p.x.k.map((k) => [k.t, k.s[0]])).toEqual([[0, 400], [30, 960]]);

  // Bring in a Lottie made elsewhere: a ball that falls, eased as After Effects writes it.
  const ball = { v: '5.5.2', fr: 30, ip: 0, op: 90, w: 1920, h: 1080, layers: [
    { ty: 4, nm: 'Ball', ip: 0, op: 90, ks: { p: { a: 1, k: [{ t: 0, s: [1500, 200, 0], o: { x: 0.333, y: 0 }, i: { x: 0.667, y: 1 } }, { t: 30, s: [1500, 800, 0] }] }, a: { a: 0, k: [0, 0, 0] }, s: { a: 0, k: [100, 100, 100] }, o: { a: 0, k: 100 }, r: { a: 0, k: 0 } },
      shapes: [{ ty: 'gr', it: [{ ty: 'el', p: { a: 0, k: [0, 0] }, s: { a: 0, k: [160, 160] } }, { ty: 'fl', c: { a: 0, k: [1, 0.6, 0, 1] } }, { ty: 'tr', p: { a: 0, k: [0, 0] } }] }] },
    { ty: 4, nm: 'Squiggle', ip: 0, op: 90, ks: {}, shapes: [{ ty: 'sh', ks: {} }] },
  ] };
  await view().locator('input[aria-label="Lottie file to bring in"]').setInputFiles({ name: 'ball.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(ball)) });
  await expect(view().getByRole('status')).toContainText('Brought in a layer from ball.json; 1 left out (paths or precomps).');
  await expect.poll(() => saved().layers.map((l) => l.name)).toEqual(['Band', 'Ball']);
  const got = saved().layers[1]!;
  expect(got.kind).toBe('ellipse');
  expect(got.props.y).toEqual([{ t: 0, v: 200, ease: 'inout' }, { t: 1, v: 800 }]);
  expect(got.props.fill).toBe('#ff9900');
  await expect(timeline().getByRole('button', { name: 'Ball', exact: true })).toBeVisible();
  await scrubTo(0.5);
  await shot('motion-lottie.png');
});

test('Animate with Mobius asks Mobius to set the keys, and a slide becomes layers that come in one after another', async () => {
  const deck = path.join(userData, 'workspace', 'slides', 'Club');
  fs.mkdirSync(deck, { recursive: true });
  fs.writeFileSync(path.join(deck, 'Fair.md'), [
    '<!-- theme: {"palette":"ocean","heading":"serif","body":"sans"} -->',
    '## Welcome', '---',
    '<!-- style: dark -->', '### This Saturday', '## Spring fair on the green', '- Stalls and music', '- Food from ten', '- Raffle at three',
    '<!-- box: {"kind":"rect","x":70,"y":70,"w":20,"h":20,"fill":"#ffcc00","text":"Free"} -->',
  ].join('\n'));
  await start([says(['I set the keys.'])]);

  // From a slide: choose the deck, its second slide, and animate it.
  await shell().getByLabel('This animation', { exact: true }).getByRole('button', { name: 'Start from a slide…' }).click();
  const dialog = shell().getByRole('dialog', { name: 'Start from a slide' });
  await dialog.getByRole('listbox', { name: 'Decks' }).getByRole('option', { name: /Fair/ }).click();
  await dialog.getByRole('listbox', { name: 'Slides' }).getByRole('option', { name: /Spring fair on the green/ }).click();
  await shot('motion-from-slide-pick.png');
  await dialog.getByRole('button', { name: 'Animate it' }).click();
  await expect.poll(() => saved().layers.map((l) => l.name)).toEqual(['Shape', 'Free', 'Kicker', 'Title', 'Stalls and music', 'Food from ten', 'Raffle at three']);
  const made = saved();
  expect(made.stage.background).not.toBe('#101418');
  const title = made.layers.find((l) => l.name === 'Title')!;
  expect(title.text).toBe('Spring fair on the green');
  const opacityStart = (l: Layer) => (l.props.opacity as Key[])[0]!.t;
  const lines = made.layers.filter((l) => /^(Stalls|Food|Raffle)/.test(l.name));
  expect(lines.map(opacityStart)).toEqual([...lines.map(opacityStart)].sort((a, b) => a - b));
  expect(opacityStart(lines[0]!)).toBeGreaterThan(opacityStart(title));
  await shell().getByRole('button', { name: 'Stop', exact: true }).click();
  await scrubTo(2);
  await shot('motion-from-slide.png');

  // In words: Mobius is asked, with the layers and the playhead.
  await timeline().getByRole('button', { name: 'Title', exact: true }).click();
  await shell().getByRole('button', { name: 'Animate', exact: true }).click();
  await shell().getByRole('menuitem', { name: 'Animate with Mobius…' }).click();
  const ask = shell().getByRole('dialog', { name: 'Animate with Mobius' });
  await expect(ask).toContainText('Mobius starts from Title');
  await ask.getByRole('button', { name: 'Fade it all out over the last half second' }).click();
  await shot('motion-ask.png');
  await ask.getByRole('button', { name: 'Ask Mobius' }).click();
  await expect(shell().getByRole('log', { name: 'Conversation' }).locator('.msg.assistant').last()).toContainText('I set the keys.');
  const asked = JSON.stringify(model!.requests[0]!.messages);
  expect(asked).toContain('Animate this: \\"Fade it all out over the last half second\\"');
  expect(asked).toContain('The chosen layer is Title');
  expect(asked).toContain('skills.read app:motion');
});

test('an animation goes to Video: recorded as a film and added to the end of a project’s cut', async () => {
  // A small stage: on Windows the film goes through the system's encoder, which has no GPU on the CI runners.
  const comp: Comp = { ...EMPTY, stage: { ...EMPTY.stage, w: 640, h: 360, duration: 1.5 }, layers: [
    { id: 'l1', kind: 'rect', name: 'Band', in: 0, out: 1.5, props: { x: [{ t: 0, v: 400, ease: 'out' }, { t: 1, v: 960 }], y: 540, w: 800, h: 200, scale: 1, rotation: 0, opacity: 1, fill: '#7c5cff' } },
  ] };
  fs.writeFileSync(file(), JSON.stringify(comp));
  const project = path.join(userData, 'workspace', 'video', 'Recap');
  fs.mkdirSync(project, { recursive: true });
  await start();
  await share('Send to Video…');
  const dialog = shell().getByRole('dialog', { name: 'Send to Video' });
  await expect(dialog.getByRole('option', { name: 'Recap' })).toHaveAttribute('aria-selected', 'true');
  await shot('motion-to-video.png');
  await dialog.getByRole('button', { name: 'Record and add' }).click();
  await expect(view().getByRole('status', { name: 'Recording for Video' })).toBeVisible();
  await expect(view().getByRole('status').filter({ hasText: 'Added to the end of Recap' })).toBeVisible({ timeout: 20_000 });
  const cut = JSON.parse(fs.readFileSync(path.join(project, 'cut.json'), 'utf8')) as { shots: { clip: string; in: number; out: number }[] };
  expect(cut.shots).toHaveLength(1);
  expect(cut.shots[0]).toMatchObject({ in: 0, out: 1.5 });
  expect(cut.shots[0]!.clip).toMatch(/^Intro\.(webm|mp4)$/);
  const films = fs.readdirSync(project, { recursive: true }).map(String).filter((f) => /Intro\.(webm|mp4)$/.test(f));
  expect(films).toHaveLength(1);
  expect(fs.statSync(path.join(project, films[0]!)).size).toBeGreaterThan(1000);
});

test('on Windows, where the window cannot make MP4, the animation goes to Video as an MP4 from the system’s own encoders, every frame drawn exactly', async () => {
  const comp: Comp = { ...EMPTY, stage: { ...EMPTY.stage, duration: 1 }, layers: [
    { id: 'l1', kind: 'rect', name: 'Band', in: 0, out: 1, props: { x: [{ t: 0, v: 400, ease: 'out' }, { t: 1, v: 960 }], y: 540, w: 800, h: 200, scale: 1, rotation: 0, opacity: 1, fill: '#7c5cff' } },
  ] };
  fs.writeFileSync(file(), JSON.stringify(comp));
  const project = path.join(userData, 'workspace', 'video', 'Recap');
  fs.mkdirSync(project, { recursive: true });
  await start();
  // A stand-in for the shell's encoders (Media Foundation is Windows' own), keeping what it is given.
  await shell().evaluate(() => {
    Object.defineProperty(navigator, 'userAgent', { get: () => 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' });
    // A window whose own recorder cannot make MP4 (the system's encoders are only for that).
    const real = MediaRecorder.isTypeSupported.bind(MediaRecorder);
    MediaRecorder.isTypeSupported = (mime: string) => !mime.startsWith('video/mp4') && real(mime);
    const got = { shape: null as unknown, frames: [] as number[] };
    (window as unknown as { got: typeof got }).got = got;
    (window as unknown as { mobius: Record<string, unknown> }).mobius.mp4 = {
      open: async (shape: unknown) => { got.shape = shape; return { ok: true, id: 1 }; },
      frame: async (_id: number, at: number) => { got.frames.push(at); },
      sound: async () => undefined,
      finish: async () => new TextEncoder().encode('MP4 from the system'.padEnd(2000, '.')),
      cancel: async () => undefined,
    };
  });
  await share('Send to Video…');
  await shell().getByRole('dialog', { name: 'Send to Video' }).getByRole('button', { name: 'Record and add' }).click();
  await expect(view().getByRole('status').filter({ hasText: 'Added to the end of Recap' })).toBeVisible({ timeout: 20_000 });
  const cut = JSON.parse(fs.readFileSync(path.join(project, 'cut.json'), 'utf8')) as { shots: { clip: string }[] };
  expect(cut.shots[0]!.clip).toBe('Intro.mp4');
  const films = fs.readdirSync(project, { recursive: true }).map(String).filter((f) => f.endsWith('Intro.mp4'));
  expect(fs.readFileSync(path.join(project, films[0]!), 'utf8').startsWith('MP4 from the system')).toBe(true);
  const got = await shell().evaluate(() => (window as unknown as { got: { shape: { fps: number; channels: number }; frames: number[] } }).got);
  expect(got.shape).toMatchObject({ channels: 0 });
  // One second at the stage's rate: every frame, the last on the end, none left out.
  const fps = got.shape.fps;
  expect(got.frames).toHaveLength(fps + 1);
  expect(got.frames.at(-1)).toBe(1_000_000);
});

test('Mobius checks an animation it wrote: a layer that never comes on stage and keys out of order', async () => {
  fs.writeFileSync(file(), JSON.stringify({ ...EMPTY, layers: [
    { id: 'l1', kind: 'text', name: 'Title', in: 0, out: 4, text: 'Spring fair', size: 120, props: { x: 960, y: [{ t: 1, v: 540 }, { t: 0.5, v: 640 }], opacity: 1 } },
    { id: 'l2', kind: 'ellipse', name: 'Ball', in: 0, out: 4, props: { x: [{ t: 0, v: -600 }, { t: 4, v: -300 }], y: 540, w: 100, h: 100 } },
  ] }));
  await start([
    callsTool('motion-check', { path: 'motion/Club/Intro.json' }),
    says(['The ball never reaches the stage and the title keys are backwards.']),
  ]);
  await shell().getByRole('textbox', { name: 'Message Mobius' }).fill('Check the intro.');
  await shell().keyboard.press('Enter');
  await expect(shell().getByRole('group', { name: 'Approval needed: motion.check' })).toContainText('Mobius wants to check the animation “Intro”.');
  await shell().getByRole('button', { name: 'Allow once' }).click();
  await expect(shell().getByRole('log', { name: 'Conversation' }).locator('.msg.assistant').last()).toContainText('title keys are backwards');
  const tools = (model!.requests[1]!.messages as Array<{ role: string; content: string }>).filter((m) => m.role === 'tool');
  const text = tools.at(-1)!.content;
  const check = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1)) as { notes: string[] };
  const notes = check.notes.join(' ');
  expect(notes).toContain('Ball never comes onto the 1920 × 1080 stage');
  expect(notes).toContain('Title: the keys of y are not in time order');
});

test('where the window encodes H.264 on the graphics card, the animation goes to the system as encoded frames, a key frame first, even with the window’s own MP4 recorder there', async () => {
  const comp: Comp = { ...EMPTY, stage: { ...EMPTY.stage, duration: 1 }, layers: [
    { id: 'l1', kind: 'rect', name: 'Band', in: 0, out: 1, props: { x: [{ t: 0, v: 400, ease: 'out' }, { t: 1, v: 960 }], y: 540, w: 800, h: 200, scale: 1, rotation: 0, opacity: 1, fill: '#7c5cff' } },
  ] };
  fs.writeFileSync(file(), JSON.stringify(comp));
  const project = path.join(userData, 'workspace', 'video', 'Recap');
  fs.mkdirSync(project, { recursive: true });
  await start();
  // A stand-in for the shell's MP4 writer that takes encoded frames, keeping them; the window's encoder makes them.
  await shell().evaluate(graphicsCardEncoder);
  await shell().evaluate(() => {
    Object.defineProperty(navigator, 'userAgent', { get: () => 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' });
    const real = MediaRecorder.isTypeSupported.bind(MediaRecorder);
    MediaRecorder.isTypeSupported = (mime: string) => mime.startsWith('video/mp4;codecs=avc1') || real(mime);
    const got = { shape: null as unknown, whole: 0, coded: [] as { at: number; key: boolean }[], parts: [] as Uint8Array[] };
    (window as unknown as { got: typeof got }).got = got;
    (window as unknown as { mobius: Record<string, unknown> }).mobius.mp4 = {
      open: async (shape: unknown) => { got.shape = shape; return { ok: true, id: 1 }; },
      frame: async () => { got.whole++; },
      coded: async (_id: number, at: number, key: boolean, h264: Uint8Array) => { got.coded.push({ at, key }); got.parts.push(h264); },
      sound: async () => undefined,
      finish: async () => { const all = new Uint8Array(got.parts.reduce((n, p) => n + p.length, 0)); let at = 0; for (const p of got.parts) { all.set(p, at); at += p.length; } return all; },
      cancel: async () => undefined,
    };
  });
  await share('Send to Video…');
  await shell().getByRole('dialog', { name: 'Send to Video' }).getByRole('button', { name: 'Record and add' }).click();
  await expect(view().getByRole('status').filter({ hasText: 'Added to the end of Recap' })).toBeVisible({ timeout: 30_000 });
  const cut = JSON.parse(fs.readFileSync(path.join(project, 'cut.json'), 'utf8')) as { shots: { clip: string }[] };
  expect(cut.shots[0]!.clip).toBe('Intro.mp4');
  const got = await shell().evaluate(() => { const g = (window as unknown as { got: { shape: { fps: number; video?: string }; whole: number; coded: { at: number; key: boolean }[] } }).got; return { shape: g.shape, whole: g.whole, coded: g.coded }; });
  expect(got.shape).toMatchObject({ video: 'h264', channels: 0 });
  expect(got.whole).toBe(0);
  // Every frame of the second, in order, the first a key frame, asked for in Annex B (as the shell takes them).
  expect(got.coded).toHaveLength(got.shape.fps + 1);
  expect(got.coded.map((c) => c.at)).toEqual([...got.coded.map((c) => c.at)].sort((a, b) => a - b));
  expect(got.coded[0]!.key).toBe(true);
  expect(await shell().evaluate(() => (window as unknown as { cardAsked?: VideoEncoderConfig }).cardAsked?.avc?.format)).toBe('annexb');
  const films = fs.readdirSync(project, { recursive: true }).map(String).filter((f) => f.endsWith('Intro.mp4'));
  expect(fs.statSync(path.join(project, films[0]!)).size).toBeGreaterThan(500);
});

test('animations are listed in Video under its projects: one opens in place, a project brings Video back, and New makes one', async () => {
  fs.mkdirSync(path.join(userData, 'workspace', 'video', 'Recap'), { recursive: true });
  await start();
  const side = shell().getByRole('complementary', { name: 'Videos' });
  await expect(side.getByRole('button', { name: 'Intro', exact: true })).toHaveAttribute('aria-current', 'page');
  await side.getByRole('button', { name: 'Recap', exact: true }).click();
  await expect(stage()).toHaveCount(0);
  await expect(side.getByRole('button', { name: 'Recap', exact: true })).toBeVisible();
  await side.getByRole('button', { name: 'Intro', exact: true }).click();
  await expect(stage()).toBeVisible();
  await side.getByRole('button', { name: 'New, something else' }).click();
  await shell().getByRole('menuitem', { name: 'New animation' }).click();
  await expect.poll(() => fs.readdirSync(path.join(userData, 'workspace', 'motion', 'Club')).filter((f) => f.endsWith('.json')).length).toBe(2);
});

test('with the Desk on, the stage has its tools under it and the chosen move a card beside it: its bounce, its length and its kind', async () => {
  const dot = { id: 'dot', kind: 'ellipse', name: 'Dot', in: 0, out: 4, props: { x: 960, y: 540, w: 200, h: 200, scale: [{ t: 0, v: 0, ease: 'out' }, { t: 0.6, v: 1.15, ease: 'inout' }, { t: 0.9, v: 1 }] } };
  fs.writeFileSync(file(), JSON.stringify({ ...EMPTY, layers: [dot] }));
  deskFrom(userData);
  mobius = await launch(fixture.origin + '/', { userData });
  await resizeWindow(mobius.app, 1440, 900);
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Intro');
  await shell().getByRole('option', { name: /^Intro/ }).first().click();
  await expect(stage()).toBeVisible();
  const card = shell().locator('.dock.inspector[data-beside]'), tools = view().getByRole('toolbar', { name: 'Draw and add' });
  // Nothing chosen: only the stage, play and the tools.
  await expect(card).toBeHidden();
  await timeline().getByRole('button', { name: 'Dot pops in' }).click();
  await expect(card.getByText('Dot, pops in')).toBeVisible();
  await expect(card.getByRole('img', { name: 'How the move goes over its time' })).toBeVisible();
  await card.getByRole('slider', { name: 'Bounce' }).focus();
  await shell().keyboard.press('Shift+ArrowRight');
  await expect.poll(() => (saved().layers[0]!.props.scale as Key[])[1]!.v).toBe(1.25);
  await card.getByRole('slider', { name: 'Takes' }).focus();
  for (let i = 0; i < 2; i += 1) await shell().keyboard.press('Shift+ArrowRight');
  await expect.poll(() => (saved().layers[0]!.props.scale as Key[]).at(-1)!.t).toBeGreaterThan(1.2);
  // Dragged along the timeline, the move starts later and takes as long.
  const bar = (await timeline().getByRole('button', { name: 'Dot pops in' }).boundingBox())!;
  await shell().mouse.move(bar.x + 60, bar.y + 10); await shell().mouse.down(); await shell().mouse.move(bar.x + 160, bar.y + 10, { steps: 5 }); await shell().mouse.up();
  await expect.poll(() => (saved().layers[0]!.props.scale as Key[])[0]!.t).toBeGreaterThan(0.2);
  // Another kind, from its button.
  await card.getByRole('button', { name: 'Slide', exact: true }).click();
  await expect(timeline().getByRole('button', { name: 'Dot slides up' })).toBeVisible();
  await expect(card.getByRole('slider', { name: 'Bounce' })).toHaveCount(0);
  await card.getByRole('button', { name: 'All settings' }).click();
  await expect(card.getByRole('heading', { name: 'All settings' })).toBeVisible();
  // Put away, the card comes back with the next choice.
  await card.getByRole('button', { name: 'Back', exact: true }).click();
  await card.getByRole('button', { name: /^(Close|Hide)/ }).click();
  await expect(card).toBeHidden();
  await timeline().getByRole('button', { name: 'Dot slides up' }).click();
  await expect(card).toBeVisible();
  // Drawn with a tool from under the stage; the menu beside it has the ready-made moves.
  await tools.getByRole('button', { name: 'Rectangle' }).click();
  const box = (await stage().boundingBox())!;
  await shell().mouse.move(box.x + 60, box.y + 60); await shell().mouse.down(); await shell().mouse.move(box.x + 200, box.y + 140, { steps: 4 }); await shell().mouse.up();
  await expect.poll(() => saved().layers.length).toBe(2);
  await tools.getByRole('button', { name: 'Add to the animation' }).click();
  await shell().getByRole('menuitem', { name: 'Pop', exact: true }).click();
  await expect.poll(() => Array.isArray(saved().layers.find((l) => l.kind === 'rect')!.props.scale)).toBe(true);
});
