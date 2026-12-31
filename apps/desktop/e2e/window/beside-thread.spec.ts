import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { deskFrom, launch, resizeWindow, startFixture, type Fixture, type Launched, removeTestData } from '../harness';

// In a window too small for both, the open thread slides over the page (docs/design/apps-and-the-desk.md). Where the work
// fills its page, the page is that much narrower: its small controls stay in sight and none lies over another.
let fixture: Fixture;
let mobius: Launched | undefined;
let userData: string;
const shell = () => mobius!.shell;
const put = (rel: string, text: string) => { const at = path.join(userData, 'workspace', rel); fs.mkdirSync(path.dirname(at), { recursive: true }); fs.writeFileSync(at, text); };

test.beforeEach(async () => {
  fixture = await startFixture();
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-beside-'));
  deskFrom(userData);
});
test.afterEach(async () => {
  await mobius?.close();
  mobius = undefined;
  await fixture.close();
  removeTestData(userData);
});

const WORK: { app: string; page: string; seed: () => void }[] = [
  { app: 'Whiteboard', page: '.canvas-page', seed: () => put('boards/Offsite/Beside.json', JSON.stringify({ version: 1, items: [{ id: 's1', type: 'sticky', x: 0, y: 0, w: 200, h: 170, color: 'yellow', text: 'Walkable' }] })) },
  { app: 'Slides', page: '.slides-page', seed: () => put('slides/Presentations/Beside.md', '---\ntitle: Beside\n---\n\n# Ready to roll\n\n---\n\n## Two chassis by Friday\n') },
  { app: 'Page layout', page: '.pub-view', seed: () => put('publish/Club/Beside.json', JSON.stringify({ version: 1, page: { w: 210, h: 297, facing: false, margins: { top: 15, bottom: 15, inside: 15, outside: 15 }, bleed: 3 }, pages: [{ items: [{ id: 't1', kind: 'text', story: 's1', x: 15, y: 15, w: 180, h: 60 }] }], stories: { s1: 'Spring fair' } })) },
  { app: 'Circuits', page: '.circ-view', seed: () => put('circuits/Circuits/Beside.json', JSON.stringify({ version: 1, parts: [{ id: 'J1', kind: 'supply', at: [0, 0], value: 5 }, { id: 'GND1', kind: 'ground', at: [0, 6] }], joints: [], wires: [] })) },
];

for (const { app, page, seed } of WORK) test(`${app}: nothing lies under the open thread in a small window`, async () => {
  seed();
  mobius = await launch(`${fixture.origin}/`, { userData });
  await resizeWindow(mobius.app, 1440, 900);
  await shell().keyboard.press('Control+k');
  const find = shell().getByRole('combobox', { name: 'Find apps, pages and commands' });
  await find.fill('Beside');
  await shell().getByRole('option', { name: /^Beside/ }).first().click();
  await expect(shell().locator(page)).toBeVisible();
  const thread = shell().locator('.dock.right');
  if (!(await thread.isVisible())) await shell().keyboard.press('Control+Shift+m');
  await expect(thread).toBeVisible();
  for (const width of [1087, 787]) {
    await resizeWindow(mobius.app, width, 760);
    // What can be pressed in the page, and is not only shown on pointing, ends before the thread starts, and nothing else is on top of it.
    const wrong = () => shell().evaluate((root) => {
      const edge = document.querySelector('.dock.right')!.getBoundingClientRect().left;
      const all = [...document.querySelectorAll<HTMLElement>(`${root} :is(button, input, [role="slider"]), .dock.inspector button`)].filter((el) => {
        if (!el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) || (el as HTMLButtonElement).disabled) return false;
        const r = el.getBoundingClientRect();
        return r.width > 4 && r.height > 4;
      });
      return all.flatMap((el) => {
        const r = el.getBoundingClientRect(), name = el.getAttribute('aria-label') ?? el.textContent ?? '';
        if (r.right > edge + 1) return [`${name} is under the thread`];
        const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return !top || el.contains(top) || top.contains(el) ? [] : [`${name} is under ${top.closest('button, section, [aria-label]')?.getAttribute('aria-label') ?? top.className}`];
      });
    }, page);
    await expect.poll(wrong, { message: `${app} at ${width} px` }).toEqual([]);
    if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(400); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, `beside-${app.replace(' ', '-').toLowerCase()}-${width}.png`) }); }
  }
});
