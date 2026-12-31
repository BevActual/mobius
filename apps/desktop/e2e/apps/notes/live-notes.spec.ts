import { expect, test, type Page } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch, removeTestData, type Launched } from '../../harness';

// Docs and Notes on the live copy of a page (docs/design/live-documents.md). The other window is played here by a
// second client of the host's live copy (window.mobius.live), as a second window's editor would use it: it pushes
// steps, hears this window's, and owns the page or not.

let mobius: Launched | undefined;
let userData: string;
const GARDEN = '# Garden\n\nPlant the tulips before the frost.\n';
const file = () => fs.readFileSync(path.join(userData, 'workspace', 'notes', 'Home', 'Garden.md'), 'utf8');

test.beforeEach(() => {
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-live-'));
  fs.mkdirSync(path.join(userData, 'workspace', 'notes', 'Home'), { recursive: true });
  fs.writeFileSync(path.join(userData, 'workspace', 'notes', 'Home', 'Garden.md'), GARDEN);
});
test.afterEach(async () => {
  await mobius?.close();
  mobius = undefined;
  removeTestData(userData);
});

const shell = (): Page => mobius!.shell;
const note = () => shell().locator('.note-scroll .ProseMirror');
async function openGarden(): Promise<void> {
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Notes');
  await shell().keyboard.press('Enter');
  await shell().locator('.notes-side').getByRole('button', { name: 'Garden', exact: true }).first().click();
  await expect(note()).toContainText('Plant the tulips');
}
/** The other window: joins the page's copy and keeps itself known to the host. */
async function otherWindow(seed: boolean): Promise<void> {
  await shell().evaluate(async ([seedIt, held]) => {
    const live = (window as unknown as { mobius: { live: any } }).mobius.live;
    const w = window as unknown as { other: { client: string; version: number; heard: unknown[]; off: () => void; beat: number } };
    const heard: unknown[] = [];
    const off = live.onSteps((s: { path: string; steps: unknown[]; clients: string[] }) => { if (s.path === 'notes/Home/Garden.md') heard.push(...s.clients); });
    await new Promise((r) => setTimeout(r, 300));
    const joined = await live.join('notes/Home/Garden.md');
    let version = joined.version + (joined.steps?.length ?? 0);
    if (seedIt) {
      const doc = { type: 'doc', content: [
        { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'Garden' }] },
        { type: 'paragraph', content: [{ type: 'text', text: 'Plant the tulips before the frost.' }] },
      ] };
      await live.seed('notes/Home/Garden.md', joined.client, 0, doc);
      // The window that saves the file says what is in it (useNotes.ts, fileHolds).
      await live.fileIs('notes/Home/Garden.md', held);
      version = 0;
    }
    const beat = window.setInterval(() => void live.alive([joined.client]), 3000);
    w.other = { client: joined.client, version, heard, off, beat };
  }, [seed, GARDEN] as const);
}

test('a note open in another window: what is typed there shows here, and this window, which opened it first, saves it', async () => {
  mobius = await launch('about:blank', { userData, tabsAt: 'top', lists: 'shown' });
  await expect(shell().locator('.core-status')).toHaveText('Core ready');
  await openGarden();
  await otherWindow(false);
  // The other window types " Water them." at the end of the first line (after "frost.", position 43).
  const pushed = await shell().evaluate(async () => {
    const live = (window as unknown as { mobius: { live: any } }).mobius.live;
    const o = (window as unknown as { other: { client: string; version: number } }).other;
    const step = { stepType: 'replace', from: 43, to: 43, slice: { content: [{ type: 'text', text: ' Water them.' }] } };
    return live.push('notes/Home/Garden.md', o.client, o.version, [step]);
  });
  expect(pushed.ok).toBe(true);
  await expect(note()).toContainText('before the frost. Water them.');
  // This window owns the page: it saves what came from the other one.
  await expect.poll(file, { timeout: 10_000 }).toContain('before the frost. Water them.');
  // Ctrl+Z here takes back only what was typed here: the other window's words stay.
  await note().click();
  await shell().keyboard.press('Control+End');
  await shell().keyboard.type(' Mine.');
  await expect(note()).toContainText('Mine.');
  await shell().keyboard.press('Control+z');
  await expect(note()).not.toContainText('Mine.');
  await expect(note()).toContainText('Water them.');
});

test('a note another window opened first: typed here, it reaches that window, which saves it; when it closes, this one does', async () => {
  mobius = await launch('about:blank', { userData, tabsAt: 'top', lists: 'shown' });
  await expect(shell().locator('.core-status')).toHaveText('Core ready');
  // The other window has the note open first: it owns it.
  await otherWindow(true);
  await openGarden();
  await note().click();
  await shell().keyboard.press('Control+End');
  await shell().keyboard.type(' Typed here.');
  await expect(note()).toContainText('Typed here.');
  // The words go to the other window; this one does not save the file meanwhile.
  await expect.poll(() => shell().evaluate(() => (window as unknown as { other: { client: string; heard: string[] } }).other.heard.length), { timeout: 10_000 }).toBeGreaterThan(0);
  await shell().waitForTimeout(2500);
  expect(file()).toBe(GARDEN);
  // The other window closes: this one owns the note now, and saves what the file does not have yet.
  await shell().evaluate(async () => {
    const live = (window as unknown as { mobius: { live: any } }).mobius.live;
    const o = (window as unknown as { other: { client: string; off: () => void; beat: number } }).other;
    window.clearInterval(o.beat);
    o.off();
    await live.leave('notes/Home/Garden.md', o.client);
  });
  await expect.poll(file, { timeout: 10_000 }).toContain('Typed here.');
});
