import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { goTo, launch, startFixture, toDesk, type Fixture, type Launched, removeTestData } from '../harness';
import { callsTool, says, startModel, type ModelFixture } from '../model-fixture';

/** Mobius Live's bar opens into the job in hand, and a question is answered on it (docs/design/mobius-live.md, The working card). */
let fixture: Fixture;
let model: ModelFixture | undefined;
let mobius: Launched | undefined;
let userData: string;
test.beforeEach(async () => {
  fixture = await startFixture();
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-live-card-'));
  fs.mkdirSync(path.join(userData, 'workspace', 'notes', 'Work'), { recursive: true });
  fs.writeFileSync(path.join(userData, 'workspace', 'notes', 'Work', 'Plan.md'), '# Plan\n');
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
const bar = () => shell().getByRole('region', { name: 'Mobius Live' });

/** Live on, with a microphone that is silent until `speak`. */
async function start(replies: Parameters<typeof startModel>[0]): Promise<void> {
  model = await startModel(replies);
  mobius = await launch(fixture.origin + '/', { userData, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
  await shell().evaluate(() => {
    localStorage.setItem('mobius.live.met', 'yes');
    const room = new AudioContext();
    const tone = room.createOscillator();
    const volume = room.createGain();
    volume.gain.value = 0;
    const microphone = room.createMediaStreamDestination();
    tone.connect(volume).connect(microphone);
    tone.start();
    navigator.mediaDevices.getUserMedia = async () => microphone.stream;
    (window as unknown as { speak: () => void }).speak = () => { void room.resume(); volume.gain.value = 0.9; setTimeout(() => { volume.gain.value = 0; }, 900); };
  });
  await expect(shell().getByRole('textbox', { name: 'Message Mobius' })).toBeEnabled({ timeout: 15_000 });
  await shell().getByRole('button', { name: 'Talk', exact: true }).click();
}
async function say(text: string): Promise<void> {
  const composer = shell().getByRole('textbox', { name: 'Message Mobius' });
  await composer.fill(text);
  await composer.press('Enter');
}
const PLAN = (at: number) => callsTool('todo-write', { items: ['Read the plan', 'Write the summary', 'Send it to Priya'].map((text, i) => ({ text, status: i < at ? 'done' : i === at ? 'in_progress' : 'pending' })) });

const hidePanel = () => shell().getByRole('complementary', { name: 'Agent' }).getByRole('button', { name: 'Hide', exact: true }).click();

test('a press on a choice answers Mobius’s question, and the bar opens to the job’s steps', async () => {
  await start([PLAN(1), callsTool('ask-person', { question: 'How long should it be?', choices: ['Short: three lines', 'A page'] }), callsTool('files-read', { path: 'notes/Work/Plan.md' }), says(['Here ', 'it ', 'is.'], 5_000)]);
  await say('Sum up my plan for Priya');
  await hidePanel();
  const question = bar().getByRole('group', { name: 'How long should it be?' });
  await expect(question.getByText('Three lines')).toBeVisible({ timeout: 20_000 });
  await question.getByRole('button', { name: 'A page' }).click();
  // The next step waits for an OK, which keeps the card it had.
  await bar().getByRole('button', { name: 'Allow once' }).click();
  expect(JSON.stringify(model!.requests.at(-1)!.messages)).toContain('The person answered: A page');

  await bar().getByRole('button', { name: 'Steps' }).click();
  const steps = bar().getByRole('list', { name: 'Steps' }).getByRole('listitem');
  await expect(steps).toHaveCount(3);
  await expect(steps.nth(0).getByRole('img', { name: 'Done' })).toBeVisible();
  await expect(steps.nth(2)).toContainText('Asks you first');
  await expect(bar()).toContainText('Sum up my plan for Priya');
  // What the step has in hand opens from it.
  await expect(steps.nth(1)).toHaveAttribute('aria-current', 'step');
  await steps.nth(1).getByRole('button', { name: 'Plan' }).click();
  await expect(shell().getByRole('textbox', { name: 'Note title' }).or(shell().getByRole('heading', { name: 'Plan' })).first()).toBeVisible();
  await bar().getByRole('button', { name: 'Steps' }).press('Escape');
  await expect(steps).toHaveCount(0);

  // Calendar takes words at its foot: Live's bar stands above that too.
  const clears = async (foot: string) => {
    await expect(shell().locator(foot)).toBeVisible();
    await expect.poll(async () => { const live = (await bar().boundingBox())!; return live.y + live.height - (await shell().locator(foot).boundingBox())!.y; }).toBeLessThanOrEqual(0);
  };
  await goTo(shell(), 'Calendar');
  await clears('.ui-foot-field');

  // On the Desk, which has a bar of its own at the foot, Live's stands above it.
  await toDesk(shell());
  await clears('.dk-bar');
});

test('what is said while Mobius asks is the answer', async () => {
  await start([callsTool('ask-person', { question: 'Which file should I tidy?', choices: ['notes.md', 'todo.md'] }), says(['Tidied.'])]);
  await shell().evaluate(() => { window.mobius.agent.transcribe = async () => ({ ok: true, text: 'The second one' }) as never; });
  await say('Tidy a file');
  await hidePanel();
  await expect(bar().getByRole('button', { name: 'todo.md' })).toBeVisible({ timeout: 20_000 });
  await shell().evaluate(() => (window as unknown as { speak: () => void }).speak());
  await expect.poll(() => model!.requests.length, { timeout: 15_000 }).toBe(2);
  expect(JSON.stringify(model!.requests[1]!.messages)).toContain('The person answered: The second one');
});
