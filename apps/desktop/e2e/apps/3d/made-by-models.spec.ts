import { expect, test, type Locator } from '@playwright/test';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { barTools, launch, runTool, startFixture, type Fixture, type Launched, removeTestData } from '../../harness';
import { startModel, type ModelFixture } from '../../model-fixture';
import { KEPT_OPEN } from './kept-open';

/** What other models make for a scene: a model from a picture or from words, and a finished film of a shot. */
let fixture: Fixture;
let mobius: Launched | undefined;
let model: ModelFixture | undefined;
let userData: string;
const folder = () => path.join(userData, 'workspace', 'scene', 'Studio');
const file = () => path.join(folder(), 'Still life.json');
const STARTER = {
  version: 1, world: { colour: '#30343c', strength: 1 }, camera: 'camera',
  objects: [
    { id: 'cube', name: 'Cube', kind: 'cube', at: [0, 0, 1], turn: [0, 0, 0], scale: [1, 1, 1], material: { colour: '#c8c8c8', metal: 0, rough: 0.5 } },
    { id: 'light', name: 'Light', kind: 'light', at: [4.1, 1, 5.9], turn: [0, 0, 0], scale: [1, 1, 1], light: { type: 'point', power: 1000, colour: '#ffffff' } },
    { id: 'camera', name: 'Camera', kind: 'camera', at: [7.4, -6.9, 5], turn: [68.4, 0, 47], scale: [1, 1, 1], camera: { lens: 50 } },
  ],
};
test.beforeEach(async () => {
  fixture = await startFixture();
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-scene-'));
  fs.mkdirSync(folder(), { recursive: true });
  fs.writeFileSync(file(), JSON.stringify(STARTER));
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
const view = (): Locator => shell().getByRole('region', { name: '3D: Still life' });
const canvas = (): Locator => view().getByRole('application', { name: '3D view' });
/** One of Scene's ways of working, and a tool of the bar. */
const part = (name: 'Build' | 'Look' | 'Animate' | 'Render') => shell().getByRole('radiogroup', { name: 'Work on' }).getByRole('radio', { name, exact: true }).first().click();
const tool = (name: string) => barTools(shell()).or(shell().locator('.scene-tools')).getByRole('button', { name, exact: true }).first();
const shot = async (name: string) => {
  if (!process.env.MOBIUS_SCREENS) return;
  await shell().waitForTimeout(400);
  await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, name) });
};

async function start(env: Record<string, string>): Promise<void> {
  model = await startModel([]);
  mobius = await launch(fixture.origin + '/', { userData, stored: KEPT_OPEN, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model', ...env } });
  await expect(shell().getByRole('textbox', { name: 'Message Mobius' })).toBeEnabled({ timeout: 15_000 });
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('3D');
  await shell().keyboard.press('Enter');
  // 3D opens on the scene there is, its name at the top.
  await expect(canvas()).toBeVisible();
}

/** A box as a `.glb`, with a picture on it and one that says it is rough. */
function boxGlb(): Buffer {
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
  const corners = [-0.2, 0, -0.2, 0.2, 0, -0.2, 0.2, 0, 0.2, -0.2, 0, 0.2, -0.2, 1, -0.2, 0.2, 1, -0.2, 0.2, 1, 0.2, -0.2, 1, 0.2], tris = [0, 1, 2, 0, 2, 3, 4, 6, 5, 4, 7, 6, 0, 5, 1, 0, 4, 5, 1, 6, 2, 1, 5, 6, 2, 7, 3, 2, 6, 7, 3, 4, 0, 3, 7, 4];
  const parts = [Buffer.from(new Float32Array(corners).buffer), Buffer.from(new Float32Array(16).fill(0.5).buffer), Buffer.from(new Uint16Array(tris).buffer), Buffer.concat([png, Buffer.alloc((4 - (png.length % 4)) % 4)])];
  let at = 0;
  const bufferViews = parts.map((p, i) => { const v = { buffer: 0, byteOffset: at, byteLength: i === 3 ? png.length : p.length }; at += p.length; return v; });
  let json = JSON.stringify({ asset: { version: '2.0' }, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }], meshes: [{ primitives: [{ attributes: { POSITION: 0, TEXCOORD_0: 1 }, indices: 2, material: 0 }] }],
    materials: [{ pbrMetallicRoughness: { baseColorTexture: { index: 0 }, metallicRoughnessTexture: { index: 0 } } }], textures: [{ source: 0 }], images: [{ bufferView: 3, mimeType: 'image/png' }],
    accessors: [{ bufferView: 0, componentType: 5126, count: 8, type: 'VEC3' }, { bufferView: 1, componentType: 5126, count: 8, type: 'VEC2' }, { bufferView: 2, componentType: 5123, count: 36, type: 'SCALAR' }], bufferViews, buffers: [{ byteLength: at }] });
  json += ' '.repeat((4 - (json.length % 4)) % 4);
  const head = Buffer.alloc(20), bin = Buffer.alloc(8);
  head.writeUInt32LE(0x46546c67, 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(28 + json.length + at, 8); head.writeUInt32LE(json.length, 12); head.writeUInt32LE(0x4e4f534a, 16);
  bin.writeUInt32LE(at, 0); bin.writeUInt32LE(0x004e4942, 4);
  return Buffer.concat([head, Buffer.from(json), bin, ...parts]);
}

test('Make a model: a picture goes to what makes models on this computer, what comes back stands in the scene, and is kept or discarded', async () => {
  const doc = () => JSON.parse(fs.readFileSync(file(), 'utf8')) as { objects: { kind: string; name: string; group?: string; material?: { texture?: string } }[]; characters?: { name: string }[] };
  // A stand-in for trellis-server.
  const asked: string[] = [];
  let n = 0, looks = 0;
  const maker = http.createServer((req, res) => {
    const parts: Buffer[] = [];
    req.on('data', (c: Buffer) => parts.push(c));
    req.on('end', () => {
      const json = (status: number, body: unknown) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
      if (req.method === 'POST') { asked.push(Buffer.concat(parts).toString('latin1')); return json(202, { id: `${++n}-ab`, status: 'queued', position: 1 }); }
      if (req.url!.endsWith('/result')) return res.writeHead(200, { 'content-type': 'model/gltf-binary' }).end(boxGlb());
      return json(200, req.method === 'DELETE' ? { ok: true } : { id: 'x', status: ++looks % 3 ? 'running' : 'done', elapsed: 1 });
    });
  });
  await new Promise<void>((r) => maker.listen(0, '127.0.0.1', () => r()));
  try {
    await start({ MOBIUS_MODEL_URL: `http://127.0.0.1:${(maker.address() as AddressInfo).port}` });
    await part('Build');
    await runTool(shell(), 'Model from a picture…');
    const panel = shell().getByRole('region', { name: 'Make a model' });
    await expect(panel.getByRole('button', { name: 'Make it' })).toBeDisabled();
    const picture = path.join(userData, 'desk_lamp.png');
    fs.writeFileSync(picture, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'));
    await panel.getByLabel('Picture to make a model of').setInputFiles(picture);
    await expect(panel.getByText('desk_lamp.png')).toBeVisible();
    await panel.getByRole('radio', { name: 'Quick' }).click();
    await panel.getByRole('button', { name: 'Make it' }).click();
    const before = doc().objects.length;
    const takes = panel.getByRole('region', { name: 'Takes' });
    await expect(takes.getByRole('button', { name: 'Show take 1' })).toHaveAttribute('aria-pressed', 'true', { timeout: 30_000 });
    expect(asked[0]).toContain('name="resolution"\r\n\r\n512');
    expect(asked[0]).toContain('filename="front.jpg"');
    // It is over the scene, and not in its file, until it is kept.
    await expect(view().getByText('New, until you keep it')).toBeVisible();
    await expect(view().getByRole('img', { name: 'What it was made from' })).toBeVisible();
    await expect(takes.locator('li img')).toBeVisible();
    await shot('scene-model.png');
    expect(doc().objects).toHaveLength(before);
    // Another, with bones, is shown as it comes; the first is discarded.
    await panel.getByRole('switch', { name: 'Ready to move, with bones' }).click();
    await panel.getByRole('button', { name: 'Make 1 more' }).click();
    await expect(takes.getByRole('button', { name: 'Show take 2' })).toHaveAttribute('aria-pressed', 'true', { timeout: 30_000 });
    await takes.getByRole('button', { name: 'Show take 1' }).click();
    await takes.getByRole('button', { name: 'Discard' }).click();
    await expect(takes.getByRole('button', { name: /^Show take/ })).toHaveCount(1);
    await expect(view().getByText('New, until you keep it')).toHaveCount(0);
    await takes.getByRole('button', { name: 'Show take 1' }).click();
    await takes.getByRole('button', { name: 'Keep in the scene' }).click();
    await expect.poll(() => doc().objects.length).toBe(before + 1);
    const kept = doc().objects.at(-1)!;
    expect(kept).toMatchObject({ kind: 'mesh', name: 'Desk lamp', group: 'Desk lamp' });
    expect(kept.material!.texture).toMatch(/Desk.*lamp.*\.png$/);
    expect(doc().characters?.map((c) => c.name)).toEqual(['Desk lamp']);
    await expect(view().getByText('New, until you keep it')).toHaveCount(0);
  } finally {
    maker.close();
  }
});

test('Make a model from words: a picture of it is made first, with what makes pictures, and the model is made from that', async () => {
  const pictures: { prompt: string; ref_images: string[] }[] = [];
  let models = 0;
  const RED = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==';
  // One stand-in for both programs: they are asked at different addresses.
  const maker = http.createServer((req, res) => {
    const parts: Buffer[] = [];
    req.on('data', (c: Buffer) => parts.push(c));
    req.on('end', () => {
      const json = (status: number, body: unknown) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
      if (req.url!.startsWith('/sdcpp')) {
        if (req.method === 'POST') { pictures.push(JSON.parse(Buffer.concat(parts).toString('utf8'))); return json(202, { id: 'p1', status: 'queued' }); }
        return json(200, { status: 'completed', result: { images: [{ index: 0, b64_json: RED }] } });
      }
      if (req.method === 'POST') { models++; return json(202, { id: `m${models}`, status: 'queued' }); }
      return json(200, { id: 'm', status: 'error', error: 'failed to allocate buffer' });
    });
  });
  await new Promise<void>((r) => maker.listen(0, '127.0.0.1', () => r()));
  const at = `http://127.0.0.1:${(maker.address() as AddressInfo).port}`;
  try {
    await start({ MOBIUS_MODEL_URL: at, MOBIUS_PICTURE_URL: at });
    await part('Build');
    await runTool(shell(), 'Model from a picture…');
    const panel = shell().getByRole('region', { name: 'Make a model' });
    await panel.getByRole('radio', { name: 'From words' }).click();
    await panel.getByRole('textbox', { name: 'What to make' }).fill('a brass desk lamp');
    // With nothing chosen to make the picture, it asks, and Make it waits.
    await expect(panel.getByRole('button', { name: 'Make it' })).toBeDisabled();
    await panel.getByRole('combobox', { name: 'What makes the picture' }).click();
    await shell().getByRole('option', { name: 'FLUX.2 klein' }).click();
    await expect(panel.getByText('First a picture of it, with FLUX.2 klein')).toBeVisible();
    await panel.getByRole('button', { name: 'Make it' }).click();
    // The picture takes the place of the words, so another take starts from it; what went wrong is said in the take.
    await expect(panel.getByText('A brass desk lamp.png')).toBeVisible({ timeout: 30_000 });
    await expect(panel.getByRole('alert')).toContainText('The graphics card ran out of memory', { timeout: 30_000 });
    expect(pictures).toHaveLength(1);
    expect(pictures[0]!.prompt).toMatch(/^a brass desk lamp\n[^]*plain white background/);
    await panel.getByRole('button', { name: 'Remove', exact: true }).click();
    await expect(panel.getByRole('region', { name: 'Takes' })).toHaveCount(0);
    expect([pictures.length, models]).toEqual([1, 1]);
  } finally {
    maker.close();
  }
});

test('Finish this shot: a film of the scene goes to the model that follows it, what comes back stays with the scene, and is added to a film in Video', async () => {
  // A stand-in for Google Gemini: the finished film is in the answer once it has been asked after twice.
  const asked: { input: { type: string; data?: string; text?: string }[] }[] = [];
  let looks = 0;
  const maker = http.createServer((req, res) => {
    const parts: Buffer[] = [];
    req.on('data', (c: Buffer) => parts.push(c));
    req.on('end', () => {
      const json = (body: unknown) => res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(body));
      if (req.method === 'POST') { asked.push(JSON.parse(Buffer.concat(parts).toString('utf8'))); return json({ id: 'v1_abc', status: 'in_progress' }); }
      return json(++looks < 2 ? { id: 'v1_abc', status: 'in_progress' } : { id: 'v1_abc', status: 'completed', steps: [{ type: 'model_output', content: [{ type: 'video', mime_type: 'video/mp4', data: Buffer.from('\0\0\0\x18ftypmp42 finished').toString('base64') }] }] });
    });
  });
  await new Promise<void>((r) => maker.listen(0, '127.0.0.1', () => r()));
  try {
    fs.writeFileSync(file(), JSON.stringify({ ...STARTER, animation: { fps: 12, start: 1, end: 24 } }));
    fs.mkdirSync(path.join(userData, 'workspace', 'video', 'Trip'), { recursive: true });
    await start({ MOBIUS_TEST_PROVIDER: `gemini=http://127.0.0.1:${(maker.address() as AddressInfo).port}/v1beta/openai` });
    // A stand-in for the system's MP4 encoders.
    await shell().evaluate(() => {
      Object.defineProperty(navigator, 'userAgent', { get: () => 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' });
      const real = MediaRecorder.isTypeSupported.bind(MediaRecorder);
      MediaRecorder.isTypeSupported = (mime: string) => !mime.startsWith('video/mp4') && real(mime);
      const got = { shape: null as unknown, frames: 0 };
      (window as unknown as { got: typeof got }).got = got;
      (window as unknown as { mobius: Record<string, unknown> }).mobius.mp4 = {
        open: async (shape: unknown) => { got.shape = shape; return { ok: true, id: 1 }; }, frame: async () => { got.frames++; }, sound: async () => undefined,
        finish: async () => new TextEncoder().encode('the scene as a film'), cancel: async () => undefined,
      };
    });
    await part('Animate');
    await tool('Finish this shot').click();
    const panel = shell().getByRole('region', { name: 'Finish this shot' });
    await expect(panel.getByRole('button', { name: 'Connect a service…' })).toBeVisible();
    await shell().evaluate(async () => { await window.mobius.providers!.setKey('gemini', 'e2e-gemini-12345678'); });
    await panel.getByRole('textbox', { name: 'How the finished shot looks' }).fill('Low sun, mist off the sea');
    const make = panel.getByRole('button', { name: /^Make it ·/ });
    await expect(make).toHaveText('Make it · about $0.14');
    await make.click();
    const takes = panel.getByRole('region', { name: 'Takes' });
    await expect(takes.getByRole('button', { name: /^Show / })).toHaveAttribute('aria-pressed', 'true', { timeout: 30_000 });
    // Every frame went into the film, at the size the model works in, and the film went with the words.
    expect(await shell().evaluate(() => (window as unknown as { got: { shape: { width: number }; frames: number } }).got)).toMatchObject({ shape: { width: 1280, height: 720, fps: 12 }, frames: 24 });
    expect(Buffer.from(asked[0]!.input[0]!.data!, 'base64').toString()).toBe('the scene as a film');
    expect(asked[0]!.input.at(-1)!.text).toContain('Low sun, mist off the sea.');
    const files = path.join(folder(), 'Still life files');
    const clip = (fs.readdirSync(files)).find((f) => f.endsWith('.mp4'))!;
    expect(fs.readFileSync(path.join(files, clip), 'utf8')).toContain('finished');
    // Beside the scene, through the camera, with a line to move between the two.
    const line = view().getByRole('slider', { name: 'Your scene and the finished shot' });
    await expect(line).toHaveAttribute('aria-valuenow', '50');
    await line.press('ArrowRight');
    await expect(line).toHaveAttribute('aria-valuenow', '55');
    await takes.getByRole('button', { name: 'Send to Video…' }).click();
    await shell().getByRole('dialog', { name: 'Send to Video' }).getByRole('button', { name: 'Add', exact: true }).click();
    const cut = path.join(userData, 'workspace', 'video', 'Trip', 'cut.json');
    await expect.poll(() => (fs.existsSync(cut) ? JSON.parse(fs.readFileSync(cut, 'utf8')).shots.length : 0)).toBe(1);
    expect(JSON.parse(fs.readFileSync(path.join(userData, 'workspace', 'video', 'Trip', 'made.json'), 'utf8')).takes[0]).toMatchObject({ kept: true, from: { scene: 'Studio/Still life.json', camera: 'camera' } });
    await takes.getByRole('button', { name: 'Discard' }).click();
    await expect(line).toHaveCount(0);
    expect(fs.existsSync(path.join(files, 'Discarded', clip))).toBe(true);
  } finally { maker.close(); }
});
