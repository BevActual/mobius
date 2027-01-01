import { expect, test, type Locator } from '@playwright/test';
import { launch, runInPage, startFixture, views, type Fixture, type Launched } from '../../harness';
import { callsTool, type ModelFixture } from '../../model-fixture';
import { look, say, startWorker, type Told } from './website-jobs';

let fixture: Fixture;
let model: ModelFixture | undefined;
let mobius: Launched | undefined;
test.beforeEach(async () => {
  fixture = await startFixture();
});
test.afterEach(async () => {
  await mobius?.close();
  mobius = undefined;
  await model?.close();
  model = undefined;
  await fixture.close();
});

async function start(steps: Parameters<typeof startWorker>[0]): Promise<Launched> {
  model = await startWorker(steps);
  mobius = await launch(fixture.origin + '/form', { env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
  await expect(composer()).toBeEnabled({ timeout: 15_000 });
  await shell().evaluate(() => window.mobius.preferences.set({ approvalMode: 'off' }));
  return mobius;
}
const shell = () => mobius!.shell;
const composer = (): Locator => shell().getByRole('textbox', { name: 'Message Mobius' });
const log = (): Locator => shell().getByRole('log', { name: 'Conversation' });
const ask = async (text: string) => {
  await expect(shell().getByRole('button', { name: 'Stop' })).toHaveCount(0);
  await composer().fill(text);
  await composer().press('Enter');
};
const card = (tool: string) => shell().getByRole('group', { name: `Approval needed: ${tool}` });
const inPage = async (code: string) => runInPage(mobius!.app, (await views(mobius!.app))[0]!.id, code);
const outText = () => inPage('document.getElementById("out").textContent');
const act = (steps: (t: Told) => object[]) => (t: Told) => callsTool('browser-act', { site: fixture.origin, steps: steps(t) });
const commit = (words: string, control: string) => (t: Told) => callsTool('browser-commit', { site: fixture.origin, n: t.n(words), control, ask: `Press ${control}?` });
const ends = (text: string) => expect(log().locator('.msg.assistant').last()).toHaveText(text, { timeout: 20_000 });

// The same tools on made-up sites, whole jobs: websites.spec.ts. Here they work in the app's own browser.
test('filling in a page asks once for the site, and it is done there', { tag: '@shell', annotation: { type: 'needs the shell', description: "the browser's own pages and tabs" } }, async () => {
  await start([look(), act((t) => [{ do: 'fill', n: t.n('"Search"'), text: 'blue shoes' }]), act((t) => [{ do: 'press', n: t.n('More details') }]), say('Done.')]);
  await ask('search for shoes');
  const approval = card('browser.act');
  await expect(approval).toContainText('blue shoes');
  await expect(approval.getByRole('button', { name: 'Always allow' })).toHaveCount(0);
  expect(await inPage('document.getElementById("q").value')).toBe('');
  await approval.getByRole('button', { name: 'Allow for this job' }).click();
  await ends('Done.');
  expect(await inPage('document.getElementById("q").value')).toBe('blue shoes');
  expect(await outText()).toBe('clicked-more');
});

test('a step that may not be taken back is asked about every time', { tag: '@shell', annotation: { type: 'needs the shell', description: "the browser's own pages and tabs" } }, async () => {
  await start([look(), commit('Press me', 'Press me'), say('Pressed.')]);
  await ask('press it');
  await expect(card('browser.commit')).toContainText('Press Press me?');
  expect(await outText()).toBe('idle');
  await card('browser.commit').getByRole('button', { name: 'Press me' }).click();
  await ends('Pressed.');
  expect(await outText()).toBe('pressed');
});

test('a password field is never typed into', { tag: '@shell', annotation: { type: 'needs the shell', description: "the browser's own pages and tabs" } }, async () => {
  await start([look(), act((t) => [{ do: 'fill', n: t.n('"Password"'), text: 'hunter2' }]), (t) => say(t.last.includes('never types passwords') ? 'It is yours to type.' : t.last)()]);
  await ask('log me in');
  await card('browser.act').getByRole('button', { name: 'Allow for this job' }).click();
  await ends('It is yours to type.');
  expect(await inPage('document.getElementById("pw").value')).toBe('');
});

test('Not now leaves the page alone', { tag: '@shell', annotation: { type: 'needs the shell', description: "the browser's own pages and tabs" } }, async () => {
  await start([look(), act((t) => [{ do: 'fill', n: t.n('"Search"'), text: 'nope' }]), say('Understood.')]);
  await ask('type');
  await card('browser.act').getByRole('button', { name: 'Not now' }).click();
  await ends('Understood.');
  expect(await inPage('document.getElementById("q").value')).toBe('');
});
