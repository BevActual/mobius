import { expect, test } from '@playwright/test';
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { deskFrom, goToSection, launch, openSettings, removeTestData, startFixture, type Fixture, type Launched } from '../../harness';
import { says, startModel, type ModelFixture } from '../../model-fixture';

test.skip(process.env.MOBIUS_SHELL !== 'tauri', 'Messages is built in the Tauri shell');

/** Whole calls over a pretend phone service (crates/mobius-line): connected in Settings, answered, asked about, and shown. */
interface Service { at: string; call: (number: string, name: string, turns: number) => Promise<string[]>; close: () => void }
async function startService(): Promise<Service> {
  const exe = path.resolve(import.meta.dirname, '../../../../../target/debug', process.platform === 'win32' ? 'fake-phone-service.exe' : 'fake-phone-service');
  const child: ChildProcessWithoutNullStreams = spawn(exe, ['100', 'secret']);
  const lines = readline.createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  const next = async () => String((await lines.next()).value);
  const at = (await next()).replace('at ', '');
  return {
    at,
    call: async (number, name, turns) => {
      child.stdin.write(`call ${number} ${name.replaceAll(' ', '_') || '_'} ${Array(turns).fill('900').join(' ')}\n`);
      const said: string[] = [];
      for (;;) { const line = await next(); said.push(line); if (line === 'over' || line.startsWith('refused')) return said; }
    },
    close: () => { child.kill(); },
  };
}

/** A tone, as a WAV: a voice as far as the caller's end can tell. */
const TONE = (() => {
  const samples = 6400, b = Buffer.alloc(44 + samples * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + samples * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(16000, 24); b.writeUInt32LE(32000, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(samples * 2, 40);
  for (let i = 0; i < samples; i += 1) b.writeInt16LE(Math.round(Math.sin(i * 0.25) * 9000), 44 + i * 2);
  return b;
})();

/** Hears each turn as the next of `turns`, and says everything as a tone. */
async function startSpeech() {
  const turns: string[] = [], said: string[] = [];
  const server = http.createServer((req, res) => {
    const parts: Buffer[] = [];
    req.on('data', (c: Buffer) => parts.push(c));
    req.on('end', () => {
      if (req.url === '/v1/audio/transcriptions') { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ text: turns.shift() ?? 'hello' })); return; }
      if (req.url === '/v1/audio/speech') { said.push((JSON.parse(Buffer.concat(parts).toString()) as { input: string }).input); res.writeHead(200, { 'content-type': 'audio/wav' }); res.end(TONE); return; }
      res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ data: [] }));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`, turns, said, close: () => new Promise((resolve) => server.close(resolve)) };
}

let fixture: Fixture;
let model: ModelFixture;
let speech: Awaited<ReturnType<typeof startSpeech>>;
let service: Service;
let mobius: Launched | undefined;
let userData: string;
/** What the model says next on the phone, and how it sums up. */
let thoughts: object[];
test.beforeEach(async () => {
  thoughts = [];
  fixture = await startFixture();
  model = await startModel([], { answers: () => { const t = thoughts.shift(); return t ? says([JSON.stringify(t)]) : says(['no']); } });
  [speech, service] = await Promise.all([startSpeech(), startService()]);
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-phone-calls-'));
  fs.writeFileSync(path.join(userData, 'preferences.json'), JSON.stringify({ agentPrivateUrls: true, installedApps: ['notes', 'tasks', 'calendar', 'mail', 'docs', 'browser', 'messages'], listenWith: 'local', listenUrl: speech.url, speakWith: 'local', speakUrl: speech.url }));
  deskFrom(userData);
  mobius = await launch('about:blank', { userData, openMobius: false, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
});
test.afterEach(async () => {
  await mobius?.close();
  mobius = undefined;
  service.close();
  await Promise.all([model.close(), speech.close(), fixture.close()]);
  removeTestData(userData);
});

const shell = () => mobius!.shell;
const connect = async (password = 'secret') => {
  await openSettings(shell());
  await goToSection(shell(), 'Messages');
  await shell().getByRole('button', { name: 'Connect a phone line…' }).click();
  const form = shell().getByRole('form', { name: 'Connect a phone line' });
  await form.getByLabel('What Mobius calls you').fill('Ana');
  await form.getByLabel('Phone service’s server').fill(service.at);
  await form.getByLabel('Phone user name').fill('100');
  await form.getByLabel('Phone password').fill(password);
  await form.getByRole('button', { name: 'Connect' }).click();
  return form;
};
const openMessages = async () => {
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Messages');
  await shell().keyboard.press('Enter');
};

test('a call is answered, asked about, and waits with its event and its task', async () => {
  await connect();
  await expect(shell().getByRole('list', { name: 'Message accounts' })).toContainText(`100@${service.at} · Phone`);
  // Ready once its greeting is made and heard back.
  await expect.poll(() => speech.said.length).toBeGreaterThan(0);
  expect(speech.said[0]).toBe("Hi, this is Mobius, Ana's assistant. I write down what you say for Ana. Who's calling?");
  await shell().waitForTimeout(500);
  await shell().keyboard.press('Escape');

  speech.turns.push('It’s Marta at Hollis. We can bring the sled tomorrow at six, but not Monday.', 'By five tomorrow.');
  thoughts.push({ say: 'Tomorrow at six. When do you need an answer?', end: false, spam: false }, { say: 'Thank you Marta, I will pass it on. Goodbye.', end: true, spam: false },
    { title: 'The sled can come tomorrow at 6, not Monday.', line: 'Marta needs a yes by 5 tomorrow.', who: 'Marta at Hollis' });
  const went = await service.call('+14155550117', '', 2);
  expect(went.at(-1)).toBe('over');

  // Needs you on the Desk, then the conversation.
  await shell().keyboard.press('Alt+Home');
  const need = shell().getByText('The sled can come tomorrow at 6, not Monday.').first();
  await expect(need).toBeVisible({ timeout: 15_000 });
  await expect(shell().getByText('Marta at Hollis called. Marta needs a yes by 5 tomorrow.')).toBeVisible();
  await need.click();
  const call = shell().getByRole('region', { name: 'Call from Marta at Hollis' });
  await expect(call).toContainText('Answered for you');
  await expect(call).toContainText('Tomorrow at six. When do you need an answer?');
  // The model was told nothing but the person's name, and nobody can write to a phone line yet.
  expect(JSON.stringify(model.requests[0])).toContain('You answer the phone for Ana');
  await expect(shell().getByRole('textbox', { name: /^Message / })).toHaveCount(0);

  await call.getByRole('button', { name: 'Add tomorrow 6 PM' }).click();
  await expect(shell().getByText(/^Added to /)).toBeVisible();
  await expect(call.getByRole('button', { name: 'Add tomorrow 6 PM' })).toHaveCount(0);
  await call.getByRole('button', { name: 'Remind me tomorrow at 5 PM' }).click();
  await expect.poll(() => fs.readdirSync(path.join(userData, 'workspace', 'tasks')).map((f) => fs.readFileSync(path.join(userData, 'workspace', 'tasks', f), 'utf8')).join('\n')).toContain('Answer Marta at Hollis: The sled can come tomorrow at 6, not Monday');
  const calendars = path.join(userData, 'workspace', 'calendar');
  expect(fs.readdirSync(calendars).map((f) => fs.readFileSync(path.join(calendars, f), 'utf8')).join('\n')).toContain('SUMMARY:Marta at Hollis');
  // Only words are kept, and the password is not among them.
  const kept = fs.readFileSync(path.join(userData, 'messages-calls.json'), 'utf8');
  expect(kept).toContain('By five tomorrow.');
  expect(kept + fs.readFileSync(path.join(userData, 'messages-accounts.json'), 'utf8')).not.toContain('secret');
});

test('spam is one quiet row, a call without a model is still taken, and a call can be deleted', async () => {
  await connect();
  await expect.poll(() => speech.said.length).toBeGreaterThan(0);
  await shell().waitForTimeout(500);
  await shell().keyboard.press('Escape');
  speech.turns.push('Your car’s warranty is about to expire.');
  thoughts.push({ say: 'x', end: true, spam: true });
  await service.call('+19995550001', '', 1);
  // The model answers nothing that can be used from here on.
  speech.turns.push('It’s Dana from the clinic.', 'Please ring us back about the form.', 'No, that’s all.');
  await service.call('+14155550199', 'Bright Dental', 3);
  expect(speech.said.slice(-3)).toEqual(['Thanks. What is it about?', 'Got it. Is there anything else Ana should know?', "Thank you. I'll pass it on to Ana. Goodbye."]);

  await openMessages();
  const side = shell().getByRole('complementary', { name: 'Conversations' });
  await expect(side.getByRole('button', { name: '1 spam call', exact: true })).toContainText('Mobius hung up on them');
  await side.getByRole('button', { name: 'Bright Dental', exact: true }).click();
  const call = shell().getByRole('region', { name: 'Call from Bright Dental' });
  await expect(call.getByRole('heading')).toHaveText('Please ring us back about the form.');
  await expect(shell().getByText('(415) 555-0199')).toBeVisible();
  await call.click({ button: 'right' });
  await shell().getByRole('menuitem', { name: 'Delete call…' }).click();
  await shell().getByRole('button', { name: 'Delete call', exact: true }).click();
  await expect(call).toHaveCount(0);
  expect(fs.readFileSync(path.join(userData, 'messages-calls.json'), 'utf8')).not.toContain('Dana');
});

test('a wrong password is said, and nothing is kept', async () => {
  const form = await connect('guess');
  await expect(form.getByRole('alert')).toContainText('did not accept the user name or password');
  expect(await shell().evaluate(() => window.mobius.messages!.accounts())).toEqual([]);
});
