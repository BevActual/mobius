import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch, removeTestData, startFixture, type Fixture, type Launched } from '../harness';
import { callsTool, says, startModel, type ModelFixture } from '../model-fixture';

/** What Mobius has just made is seen arriving (src/common/basics/arrive.ts), in the page it is writing. */

let fixture: Fixture;
let model: ModelFixture;
let mobius: Launched | undefined;
let userData: string;
const trip = () => path.join(userData, 'workspace', 'docs', 'Work', 'Trip.md');
const shell = () => mobius!.shell;
const page = () => shell().locator('.doc-editor').getByRole('textbox', { name: 'Document text' });

test.beforeEach(async () => {
  fixture = await startFixture();
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-arrive-'));
  fs.mkdirSync(path.dirname(trip()), { recursive: true });
  fs.writeFileSync(trip(), '# Trip\n\nThree days by the sea.\n');
  // The answer after the change comes slowly, so the change lands while Mobius is still at work.
  model = await startModel([
    callsTool('files-edit', { path: 'docs/Work/Trip.md', old: 'Three days by the sea.', new: '## Bring\n\nA warm coat.\n\nThe tickets.\n\nThree days by the sea.' }),
    says(['Added ', 'it.'], 3000),
  ]);
  mobius = await launch(fixture.origin + '/', { userData, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
  await expect(shell().getByRole('textbox', { name: 'Message Mobius' })).toBeEnabled({ timeout: 15_000 });
  // The test window is hidden, where nothing animates; this one is watched. Every animation in the page is written down.
  await shell().evaluate(() => {
    document.documentElement.setAttribute('data-motion-always', '');
    const played: unknown[] = [];
    Object.assign(window, { played });
    const animate = Element.prototype.animate;
    Element.prototype.animate = function (this: Element, frames, options) {
      const timing = options as KeyframeAnimationOptions;
      if (this.parentElement?.classList.contains('doc-page')) played.push({ words: this.textContent, moves: Object.keys((frames as Keyframe[])[0]!).sort().join(' '), delay: timing.delay ?? 0 });
      return animate.call(this, frames, options);
    };
    window.mobius.preferences.set({ approvalMode: 'off' });
  });
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Docs');
  await shell().keyboard.press('Enter');
  await shell().getByRole('complementary', { name: 'Documents' }).getByRole('button', { name: 'Trip', exact: true }).click();
  await expect(page()).toContainText('Three days by the sea.');
});
test.afterEach(async () => {
  await mobius?.close();
  mobius = undefined;
  await model.close();
  await fixture.close();
  removeTestData(userData);
});

const played = () => shell().evaluate(() => (window as unknown as { played: Array<{ words: string; moves: string; delay: number }> }).played);
const ask = async () => {
  await shell().getByRole('textbox', { name: 'Message Mobius' }).fill('what should I bring');
  await shell().getByRole('textbox', { name: 'Message Mobius' }).press('Enter');
  await expect(page()).toContainText('The tickets.');
};

test('what Mobius adds to the open page comes in one block after another; opening it and typing play nothing', async () => {
  await page().getByText('Three days by the sea.').click();
  await shell().keyboard.press('End');
  await shell().keyboard.type(' Two of us.');
  // Saved first: a page with typing still to save asks which version to use, instead of taking Mobius's in.
  await expect.poll(() => fs.readFileSync(trip(), 'utf8')).toContain('Two of us.');
  await shell().waitForTimeout(500);
  expect(await played()).toEqual([]);
  await ask();
  expect((await played()).filter((p) => p.moves.includes('translate')).map((p) => [p.words, p.delay])).toEqual([['Bring', 0], ['A warm coat.', 60], ['The tickets.', 120]]);
  // It ends as the plain page: nothing left on the blocks, and nothing played twice when its answers come.
  await expect(page().locator('.doc-change').getByRole('button', { name: 'Keep this change' })).toBeVisible({ timeout: 15_000 });
  expect((await played()).filter((p) => p.moves.includes('translate'))).toHaveLength(3);
  await expect.poll(() => page().getByText('The tickets.').evaluate((el) => el.getAnimations().length)).toBe(0);
});

test('with Reduce Motion it only fades', async () => {
  await shell().emulateMedia({ reducedMotion: 'reduce' });
  await ask();
  expect(await played()).toEqual(['Bring', 'A warm coat.', 'The tickets.'].map((words) => ({ words, moves: 'opacity', delay: 0 })));
});
