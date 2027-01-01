import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fakeLlama, patterned, startHub } from '../../hub-fixture';
import { deskFrom, goToSection, launch, openSettings, removeTestData, resizeWindow, startFixture, type Fixture, type Launched } from '../../harness';

/** Lab in a window, over a small made-up model with the layers and heads of the real one: what it says is nonsense, and how it is worked out is not. */
let fixture: Fixture, mobius: Launched | undefined, userData: string, model: string;
const WORDS = ['The', 'capital', 'of', 'France', 'is', 'Paris', 'Rome', 'Italy', 'opposite', 'hot', 'cold', 'big'];
const WIDE = 64, HEADS = 16, PAIRS = 8, HEAD = 40, MID = 32, LAYERS = 28;

function makeModel(folder: string): void {
  const shapes: [string, number[], number][] = [['model.embed_tokens.weight', [WORDS.length, WIDE], 0], ['model.norm.weight', [WIDE], 1]];
  for (let i = 0; i < LAYERS; i += 1) for (const [part, shape, around] of [
    ['self_attn.q_proj', [HEADS * HEAD, WIDE], 0], ['self_attn.k_proj', [PAIRS * HEAD, WIDE], 0], ['self_attn.v_proj', [PAIRS * HEAD, WIDE], 0], ['self_attn.o_proj', [WIDE, HEADS * HEAD], 0],
    ['self_attn.q_norm', [HEAD], 1], ['self_attn.k_norm', [HEAD], 1], ['input_layernorm', [WIDE], 1], ['post_attention_layernorm', [WIDE], 1],
    ['mlp.gate_proj', [MID, WIDE], 0], ['mlp.up_proj', [MID, WIDE], 0], ['mlp.down_proj', [WIDE, MID], 0],
  ] as [string, number[], number][]) shapes.push([`model.layers.${i}.${part}.weight`, shape, around]);
  const header: Record<string, unknown> = {}, parts: Buffer[] = [];
  let at = 0, seed = 11;
  for (const [name, shape, around] of shapes) {
    const numbers = new Float32Array(shape.reduce((a, b) => a * b, 1)).map(() => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return around + (((seed >>> 8) % 10000) / 10000 - 0.5) * 0.2; });
    const bytes = Buffer.from(numbers.buffer);
    header[name] = { dtype: 'F32', shape, data_offsets: [at, at + bytes.length] };
    at += bytes.length; parts.push(bytes);
  }
  const head = Buffer.from(JSON.stringify(header)), size = Buffer.alloc(8);
  size.writeBigUInt64LE(BigInt(head.length));
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(path.join(folder, 'model.safetensors'), Buffer.concat([size, head, ...parts]));
  fs.writeFileSync(path.join(folder, 'config.json'), JSON.stringify({ model_type: 'qwen3', num_hidden_layers: LAYERS, num_attention_heads: HEADS, num_key_value_heads: PAIRS, hidden_size: WIDE, intermediate_size: MID, vocab_size: WORDS.length, head_dim: HEAD, rms_norm_eps: 1e-6, rope_theta: 1e6, tie_word_embeddings: true }));
  const spaced = { type: 'ByteLevel', add_prefix_space: true, trim_offsets: false, use_regex: true };
  fs.writeFileSync(path.join(folder, 'tokenizer.json'), JSON.stringify({ version: '1.0', truncation: null, padding: null, added_tokens: [], normalizer: null, pre_tokenizer: spaced, post_processor: null, decoder: spaced, model: { type: 'WordLevel', vocab: Object.fromEntries(WORDS.map((w, i) => [`Ġ${w}`, i])), unk_token: 'ĠThe' } }));
}

test.beforeEach(async () => { fixture = await startFixture(); userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-lab-')); model = path.join(userData, 'made-up-model'); });
test.afterEach(async () => { await mobius?.close(); mobius = undefined; await fixture.close(); removeTestData(userData); });

const shell = () => mobius!.shell;
const lab = () => shell().getByRole('region', { name: /^Lab/ });
const card = () => shell().locator('.dock.inspector[data-beside]');
const zoom = (name: string) => shell().getByRole('radiogroup', { name: 'Zoom' }).getByRole('radio', { name }).click();
const files = () => { const dir = path.join(userData, 'workspace', 'lab', 'Lab'); return fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith('.json')) : []; };
const page = (name: string) => JSON.parse(fs.readFileSync(path.join(userData, 'workspace', 'lab', 'Lab', name), 'utf8')) as { text: string; changes: Record<string, unknown>[] };
/** Pictures for the docs, of the real model where `MOBIUS_LAB_REAL` says where it is. */
const shot = async (name: string) => { if (process.env.MOBIUS_SCREENS) { await shell().mouse.move(720, 6); for (const scheme of ['light', 'dark'] as const) { await shell().emulateMedia({ colorScheme: scheme }); await shell().waitForTimeout(400); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, `lab-${name}${scheme === 'dark' ? '-dark' : ''}.png`) }); } await shell().emulateMedia({ colorScheme: 'light' }); } };

async function start(env: Record<string, string>): Promise<void> {
  deskFrom(userData);
  mobius = await launch(fixture.origin + '/', { userData, openMobius: false, env });
  await resizeWindow(mobius.app, 1440, 900);
  await shell().keyboard.press('Alt+Home');
  const desk = shell().getByRole('region', { name: 'The Desk' });
  await expect(desk).toBeVisible({ timeout: 15_000 });
  await desk.getByRole('button', { name: 'All apps' }).click();
  await desk.getByRole('dialog', { name: 'All apps' }).getByRole('button', { name: 'Lab', exact: true }).click();
}

test('a sentence is looked into, its answer nudged, kept as a copy, and the model left as it came', async () => {
  const real = process.env.MOBIUS_LAB_REAL;
  if (!real) makeModel(model);
  const before = real ? null : fs.readFileSync(path.join(model, 'model.safetensors'));
  await start({ MOBIUS_LAB_MODEL: real ?? model });
  await lab().getByRole('button', { name: 'Start' }).click();
  await expect(card().getByRole('list', { name: 'Likeliest next words' }).getByRole('listitem')).toHaveCount(5, { timeout: 60_000 });
  await expect(lab().locator('.lab-cell')).toHaveCount(28 * 5);
  if (real) await expect(card()).toContainText('Paris');
  await expect(lab().locator('.lab-cell[title*="Layer 1, after “The”"]')).toHaveCount(1, { timeout: 30_000 });
  await shot('sentence');

  // France toward Italy, by the keyboard: one step, kept in the page's file.
  await expect(card().getByRole('textbox', { name: 'Toward' })).toHaveValue('Italy');
  await card().getByRole('slider', { name: 'From France to Italy' }).focus();
  await shell().keyboard.press('End');
  await expect.poll(() => page(files()[0]!).changes).toEqual([{ kind: 'nudge', layer: 11, word: 3, toward: 'Italy', by: 1 }]);
  await expect(lab().locator('.lab-cell[data-nudged]')).toHaveCount(1);
  if (real) await expect(card().locator('.lab-words li').first()).toContainText('Rome');
  await shot('nudged');

  await card().getByRole('button', { name: 'Keep as a copy' }).click();
  await expect.poll(() => files().length).toBe(2);
  const copy = files().find((f) => f.includes('toward Italy'))!, first = files().find((f) => f !== copy)!;
  await expect.poll(() => [page(copy).changes.length, page(first).changes.length]).toEqual([1, 0]);

  // Another sentence lets go of the nudge, and Undo brings both back.
  const field = lab().getByRole('textbox', { name: 'A sentence to finish' });
  await field.fill('The opposite of hot is');
  await field.press('Enter');
  await expect.poll(() => page(copy)).toMatchObject({ text: 'The opposite of hot is', changes: [] });
  await expect(lab().getByRole('button', { name: 'opposite', exact: true })).toBeVisible();
  await lab().getByRole('button', { name: 'opposite', exact: true }).focus();
  await shell().keyboard.press('Control+z');
  await expect.poll(() => page(copy)).toMatchObject({ text: 'The capital of France is', changes: [{ kind: 'nudge' }] });
  if (before) expect(fs.readFileSync(path.join(model, 'model.safetensors')).equals(before)).toBe(true);
});

test('from the whole model to one layer, one head and one number', async () => {
  const real = process.env.MOBIUS_LAB_REAL;
  if (!real) makeModel(model);
  await start({ MOBIUS_LAB_MODEL: real ?? model });
  await lab().getByRole('button', { name: 'Start' }).click();
  await expect(card().getByRole('list', { name: 'Likeliest next words' })).toBeVisible({ timeout: 60_000 });
  await zoom('Model');
  await expect(lab().getByRole('heading', { name: /^28 layers/ })).toBeVisible();
  await expect(lab()).toContainText('Bluer layers matter more', { timeout: 60_000 });
  await expect(card()).toContainText('Apache 2.0');
  await shot('model');
  await lab().getByRole('button', { name: /^Layer 21/ }).click();
  await expect(lab().getByRole('heading', { name: 'Layer 21, head 14' })).toBeVisible();
  await expect(lab()).toContainText(/this head looks/);
  await shot('layer');
  await card().getByRole('radio', { name: 'Head 3', exact: true }).click();
  await card().getByRole('button', { name: 'Turn head 3 off' }).click();
  await expect(lab()).toContainText('This head is turned off');
  await expect.poll(() => page(files()[0]!).changes).toEqual([{ kind: 'headOff', layer: 21, head: 3 }]);
  await card().getByRole('button', { name: 'Turn head 3 on' }).click();
  await expect.poll(() => page(files()[0]!).changes).toEqual([]);

  await lab().getByRole('button', { name: 'See its numbers' }).click();
  const table = lab().getByRole('application');
  await expect(table).toHaveAccessibleName(/Row 18, column 25/);
  await table.focus();
  await shell().keyboard.press('ArrowRight');
  await expect(table).toHaveAccessibleName(/Row 18, column 26/);
  await expect(card()).toContainText('One number on its own');
  // The table is a picture of its own size, not an icon's.
  expect((await table.boundingBox())!.width).toBeGreaterThan(600);
  await shot('numbers');
  await card().getByRole('slider', { name: 'Change it' }).focus();
  await shell().keyboard.press('End');
  await expect.poll(() => page(files()[0]!).changes).toEqual([{ kind: 'number', layer: 21, head: 3, row: 18, column: 26, to: 1 }]);
  await expect(card()).toContainText('Was');
  await card().getByRole('button', { name: 'Put back' }).click();
  await expect.poll(() => page(files()[0]!).changes).toEqual([]);
});

test('the model is fetched only when asked, and why it did not come is said', async () => {
  let asked = 0;
  const hub = http.createServer((_, res) => { asked += 1; res.statusCode = 503; res.end(); });
  await new Promise<void>((done) => hub.listen(0, '127.0.0.1', done));
  try {
    await start({ MOBIUS_LAB_HUB: `http://127.0.0.1:${(hub.address() as { port: number }).port}` });
    await expect(lab()).toContainText('1.5 GB from Hugging Face');
    await shot('start');
    expect(asked).toBe(0);
    await lab().getByRole('button', { name: 'Get Qwen3 0.6B' }).click();
    await expect(lab()).toContainText('Hugging Face could not be reached', { timeout: 20_000 });
    await expect(lab().getByRole('button', { name: 'Try again' })).toBeVisible();
    expect(asked).toBeGreaterThan(0);
  } finally { hub.close(); }
});

test('two copies of a model do the mail test, side by side, and the results stay in the page', async () => {
  const snapshot = path.join(userData, 'models', 'models--acme--Little-9B-GGUF', 'snapshots', 'a1');
  fs.mkdirSync(snapshot, { recursive: true });
  fs.writeFileSync(path.join(snapshot, 'Little-9B-Q8_0.gguf'), patterned(900_000));
  fs.writeFileSync(path.join(snapshot, 'Little-9B-Q4_K_M.gguf'), patterned(500_000));
  await start({ MOBIUS_TEST_LLAMA: fakeLlama(), FAKE_LLAMA_SORT_MS: '40' });
  // Look's own model isn't needed for a test.
  await shell().getByRole('button', { name: 'Add' }).first().click();
  await shell().getByRole('menuitem', { name: 'Test models on a job' }).click();
  await expect(lab().getByRole('heading', { name: 'Which model is best at sorting mail?' })).toBeVisible();
  await expect(lab().locator('.lab-table tbody tr')).toHaveCount(76);
  const go = card().getByRole('button', { name: 'Start the test' });
  await expect(go).toBeDisabled();
  await card().getByRole('checkbox', { name: '8-bit copy' }).click();
  await card().getByRole('checkbox', { name: '4-bit copy' }).click();
  await shot('test-choose');
  await go.click();
  await expect(card()).toContainText(/Little 9B, 8-bit: \d+ of 76 mails/, { timeout: 20_000 });
  await expect(lab().locator('.lab-run[data-now] i[data-mark]').nth(20)).toBeVisible();
  await shot('test-running');

  const rows = lab().locator('button.lab-run');
  await expect(rows).toHaveCount(2, { timeout: 60_000 });
  await expect(lab().getByRole('heading', { name: 'Where they disagree' })).toBeVisible();
  await expect(rows.first().locator('.lab-squares i')).toHaveCount(76);
  const kept = JSON.parse(fs.readFileSync(path.join(userData, 'workspace', 'lab', 'Lab', files()[0]!), 'utf8')) as { kind: string; results: { id: string; right: number; said: string[] }[] };
  expect(kept.kind).toBe('test');
  expect(files()).toHaveLength(1);
  expect(kept.results.map((r) => r.id)).toEqual(['acme/Little-9B-GGUF/Little-9B-Q8_0.gguf', 'acme/Little-9B-GGUF/Little-9B-Q4_K_M.gguf']);
  expect(kept.results.every((r) => r.said.length === 76 && r.right > 0 && r.right < 76)).toBe(true);
  await rows.nth(1).click();
  await expect(card()).toContainText(`${kept.results[1]!.right} of 76`);
  await shot('test-result');
  await card().getByRole('button', { name: 'Use for sorting mail' }).click();
  await expect(card()).toContainText('It sorts your mail now.');
  const sorter = () => shell().evaluate(async () => (await window.mobius.preferences.get()).mailModel);
  expect(await sorter()).toBe('local|acme/Little-9B-GGUF/Little-9B-Q4_K_M.gguf');
  await shot('test-in-use');
  // Settings says the same, with how it did.
  await openSettings(shell());
  await goToSection(shell(), 'AI model');
  const row = shell().locator('[data-setting="model.jobs.mail-model"]');
  await row.scrollIntoViewIfNeeded();
  await expect(row).toContainText(`It got ${kept.results[1]!.right} of 76 right in Lab’s test.`);
  await shot('test-settings');
  await row.getByRole('button', { name: 'Open Lab' }).click();
  await card().getByRole('button', { name: /^Go back to/ }).click();
  await expect(card().getByRole('button', { name: 'Use for sorting mail' })).toBeVisible();
  expect(await sorter()).toBe('');

  // Again with one of them, and stopped: what was there before stays.
  await card().getByRole('button', { name: 'Test again' }).click();
  await card().getByRole('button', { name: 'Start the test' }).click();
  await card().getByRole('button', { name: 'Stop' }).click();
  await expect(rows).toHaveCount(2, { timeout: 20_000 });
});

test('a smaller copy is made here from a full model, or fetched for one that is small already, each when asked', async () => {
  const end = process.platform === 'win32' ? '.exe' : '', programs = path.join(userData, 'programs'), models = path.join(userData, 'models'), snapshot = path.join(models, 'models--acme--Small-4B-GGUF', 'snapshots', 'a1');
  for (const folder of [programs, snapshot]) fs.mkdirSync(folder, { recursive: true });
  for (const name of ['llama-server', 'llama-quantize']) fs.copyFileSync(fakeLlama(), path.join(programs, name + end));
  fs.writeFileSync(path.join(models, 'Full-9B-BF16.gguf'), patterned(900_000));
  fs.writeFileSync(path.join(snapshot, 'Small-4B-Q8_0.gguf'), patterned(400_000));
  const hub = await startHub([{ id: 'acme/Small-4B-GGUF', files: [{ path: 'Small-4B-Q8_0.gguf', bytes: patterned(400_000) }, { path: 'Small-4B-Q4_K_M.gguf', bytes: patterned(200_000) }] }]);
  try {
    await start({ MOBIUS_TEST_LLAMA: path.join(programs, 'llama-server' + end), MOBIUS_TEST_HUB: hub.url });
    await shell().getByRole('button', { name: 'Add' }).first().click();
    await shell().getByRole('menuitem', { name: 'Test models on a job' }).click();
    await card().getByRole('button', { name: 'Add a smaller copy of Full 9B' }).click();
    await expect(card().getByRole('list', { name: 'Smaller copies of Full 9B' }).getByRole('listitem')).toHaveCount(5);
    expect(hub.requests).toEqual([]);
    await shot('test-copies');
    await card().getByRole('button', { name: 'Make the 4-bit copy' }).click();
    await expect(card()).toContainText('Making the 4-bit copy');
    const full = card().getByRole('region', { name: 'Full 9B' });
    await expect(full.getByRole('checkbox', { name: '4-bit copy' })).toBeVisible({ timeout: 15_000 });
    expect(fs.readdirSync(path.join(models, 'Made in Lab'))).toEqual(['Full-9B-Q4_K_M.gguf']);

    await card().getByRole('button', { name: 'Add a smaller copy of Small 4B' }).click();
    await card().getByRole('button', { name: 'Get the 4-bit copy' }).click();
    await expect(card().getByRole('region', { name: 'Small 4B' }).getByRole('checkbox', { name: '4-bit copy' })).toBeVisible({ timeout: 15_000 });
    expect(hub.requests.filter((r) => r.includes('/resolve/'))).toHaveLength(1);
  } finally { await hub.close(); }
});

/** With a real llama-server and real model files, by hand: MOBIUS_LAB_LLAMA is the program, MOBIUS_LAB_GGUF a folder of models. */
test('real models do the mail test', async () => {
  test.skip(!process.env.MOBIUS_LAB_GGUF, 'needs real models');
  test.setTimeout(3_600_000);
  fs.symlinkSync(process.env.MOBIUS_LAB_GGUF!, path.join(userData, 'models'));
  await start({ MOBIUS_TEST_LLAMA: process.env.MOBIUS_LAB_LLAMA! });
  await shell().getByRole('button', { name: 'Add' }).first().click();
  await shell().getByRole('menuitem', { name: 'Test models on a job' }).click();
  const boxes = card().getByRole('checkbox');
  await expect(boxes.first()).toBeVisible();
  for (const box of await boxes.all()) await box.click();
  const many = await boxes.count();
  await card().getByRole('button', { name: 'Start the test' }).click();
  await expect(lab().locator('button.lab-run')).toHaveCount(many, { timeout: 3_500_000 });
  await expect(card().getByRole('button', { name: 'Test again' })).toBeVisible();
  await shot('test-real');
  fs.copyFileSync(path.join(userData, 'workspace', 'lab', 'Lab', files()[0]!), path.join(os.tmpdir(), 'lab-test-real.json'));
});
