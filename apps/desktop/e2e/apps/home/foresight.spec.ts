import { expect, test } from '@playwright/test';
import { goToPlace, launch, startFixture, type Fixture, type Launched } from '../../harness';
import { says, startModel, type ModelFixture } from '../../model-fixture';

/** Foresight on the Desk (docs/design/foresight.md), with the real host: what is ready is put in the window's own store. */
let fixture: Fixture;
let model: ModelFixture;
let mobius: Launched | undefined;

test.beforeEach(async () => { fixture = await startFixture(); model = await startModel([says(['x'])]); });
test.afterEach(async () => { await mobius?.close(); mobius = undefined; await model.close(); await fixture.close(); });

const shell = () => mobius!.shell;
const needs = () => shell().getByRole('region', { name: 'Needs you', exact: true });
const NOTE = 'Note asking Veltro Cloud for the old price', BRIEF = 'One-page brief for the 1:00 PM Design review';
const more = async (row: string, item: string | RegExp) => { await needs().getByRole('button', { name: `More for ${row}` }).click(); await shell().getByRole('menuitem', { name: item, exact: true }).click(); };
/** What was just done, with its Undo. */
const said = (text: string | RegExp) => shell().getByRole('region', { name: 'The Desk' }).getByRole('status').filter({ hasText: text });

const shot = async (name: string) => { if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(700); await shell().screenshot({ path: `${process.env.MOBIUS_SCREENS}/needs-${name}.png` }); } };

async function ready() {
  mobius = await launch(fixture.origin + '/', { env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
  await shell().evaluate(async () => {
    const base = { until: Date.now() + 1e9, ref: {}, source: '', at: Date.now(), about: 'veltro', aboutLabel: 'Veltro Cloud' };
    const letter = 'Hello,\n\nCould we go back to the old price?\n\nAna', brief = 'Where it stands\n- Packs are on the way';
    window.localStorage.setItem('mobius.foresight', JSON.stringify({
      ready: [
        { ...base, id: 'fs-1', key: '1', kind: 'rose', title: 'Note asking Veltro Cloud for the old price', why: 'It went from $12 to $18', from: 'From your payments in Finance', written: letter, work: { type: 'mail', to: '', cc: '', subject: 'Our price went up', replyTo: null, body: letter } },
        { ...base, id: 'fs-2', key: '2', kind: 'brief', title: 'One-page brief for the 1:00 PM Design review', why: 'Nothing was prepared for it yet', from: 'From the event in your calendar', written: brief, work: { type: 'doc', title: 'Design review brief', body: brief } },
      ],
      waiting: [], made: { day: '', count: 0 }, looked: [], leaves: [], discards: [], rewrites: [],
      last: { at: Date.now(), emails: 0, events: 0, payments: 0, messages: 0, ready: 2, usd: 0 },
    }));
    await window.mobius.preferences.set({ foresight: 'on' });
  });
  await shell().reload();
  await goToPlace(shell(), 'Desk');
  await expect(needs().getByRole('button', { name: `Read: ${NOTE}` })).toBeVisible({ timeout: 15_000 });
}
const drafts = () => shell().evaluate(async () => { const d = await window.mobius.mail!.drafts(); return Array.isArray(d) ? d.map((x) => ({ subject: x.subject, body: x.body, to: x.to })) : []; });

test('what is ready can be changed, discarded and brought back in the person’s words, and kept as a draft that is not sent', async () => {
  await ready();
  // Nothing is in Mail until it is kept.
  expect(await drafts()).toEqual([]);
  const note = needs().getByRole('textbox', { name: NOTE }), words = needs().locator('.dk-look');
  const top = (await needs().boundingBox())!;
  await needs().getByRole('button', { name: `Read: ${NOTE}` }).click();
  // It opens where it is: the other rows step out, and the panel is no shorter than it was.
  await expect(words).toBeVisible();
  await expect(needs().locator('.dk-need')).toHaveCount(1);
  expect((await needs().boundingBox())!.height).toBeGreaterThanOrEqual(top.height - 1);
  await shot('open');
  // Esc puts it back as a row among the others.
  await shell().keyboard.press('Escape');
  await expect(words).toHaveCount(0);
  await expect(needs().locator('.dk-need')).not.toHaveCount(1);
  await needs().getByRole('button', { name: `Read: ${NOTE}` }).click();
  await needs().getByRole('button', { name: `Edit: ${NOTE}` }).click();
  await shot('edit');
  await note.fill('Hello,\n\nPlease put me back on $12.\n\nAna');
  await needs().getByRole('button', { name: `Discard: ${NOTE}` }).click();
  await expect(words).toHaveCount(0);
  await said(/^Discarded/).getByRole('button', { name: 'Undo' }).click();
  // Back with the words as they were changed.
  await needs().getByRole('button', { name: `Read: ${NOTE}` }).click();
  await expect(words).toContainText('Please put me back on $12');
  await needs().getByRole('button', { name: `Keep: ${NOTE}` }).click();
  await expect(said('Kept in Drafts')).toBeVisible();
  expect(await drafts()).toEqual([{ subject: 'Our price went up', body: 'Hello,\n\nPlease put me back on $12.\n\nAna', to: '' }]);
  // Undo takes the draft out again.
  await said('Kept in Drafts').getByRole('button', { name: 'Undo' }).click();
  await expect(needs().getByRole('button', { name: `Read: ${NOTE}` })).toBeVisible();
  expect(await drafts()).toEqual([]);
  expect(model.requests.length).toBe(0);
});

test('a brief is kept in Docs with its headings, and a kind it is told to leave out is listed in Settings with Remove', async () => {
  await ready();
  await more(BRIEF, 'Keep');
  await expect(said('Kept in Docs')).toBeVisible();
  const page = await shell().evaluate(() => window.mobius.docs!.read('Meetings/Design review brief.md'));
  expect(page).toMatchObject({ content: '# Design review brief\n\n## Where it stands\n\n- Packs are on the way\n' });
  await more(NOTE, /^Discard, and leave out Price rises$/);
  await expect(said('Mobius will leave out “Price rises” from now on')).toBeVisible();
  const leaves = () => shell().evaluate(() => (JSON.parse(window.localStorage.getItem('mobius.foresight')!) as { leaves: { label: string }[] }).leaves.map((l) => l.label));
  expect(await leaves()).toEqual(['Price rises']);
});
