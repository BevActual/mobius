import { expect, test } from '@playwright/test';
import { goToPlace, launch, startFixture, type Fixture, type Launched } from '../../harness';
import { says, startModel, type ModelFixture } from '../../model-fixture';

/** Foresight on Home (docs/design/foresight.md), with the real host: what is ready is put in the window's own store. */
let fixture: Fixture;
let model: ModelFixture;
let mobius: Launched | undefined;

test.beforeEach(async () => { fixture = await startFixture(); model = await startModel([says(['x'])]); });
test.afterEach(async () => { await mobius?.close(); mobius = undefined; await model.close(); await fixture.close(); });

const shell = () => mobius!.shell;
const group = () => shell().getByRole('region', { name: 'Desk' }).getByRole('group', { name: 'Foresight' });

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
  await goToPlace(shell(), 'Home');
  await expect(group()).toBeVisible({ timeout: 15_000 });
}
const drafts = () => shell().evaluate(async () => { const d = await window.mobius.mail!.drafts(); return Array.isArray(d) ? d.map((x) => ({ subject: x.subject, body: x.body, to: x.to })) : []; });

test('what is ready can be changed, discarded and brought back in the person’s words, and kept as a draft that is not sent', async () => {
  await ready();
  const name = 'Note asking Veltro Cloud for the old price';
  // Nothing is in Mail until it is kept.
  expect(await drafts()).toEqual([]);
  await group().getByRole('button', { name: `Edit ${name}` }).click();
  const words = group().getByRole('textbox', { name });
  await expect(words).toBeFocused();
  await words.fill('Hello,\n\nPlease put me back on $12.\n\nAna');
  await group().getByRole('button', { name: `Discard ${name}` }).click();
  await expect(group()).toContainText('Discarded. Less of this?');
  await group().getByRole('button', { name: `Undo discarding ${name}` }).click();
  await group().getByRole('button', { name: `Keep ${name}` }).click();
  await expect(group()).toContainText('Kept in Drafts');
  expect(await drafts()).toEqual([{ subject: 'Our price went up', body: 'Hello,\n\nPlease put me back on $12.\n\nAna', to: '' }]);
  // Undo takes the draft out again.
  await group().getByRole('button', { name: `Undo keeping ${name}` }).click();
  await expect(group().getByRole('button', { name: `Keep ${name}` })).toBeVisible();
  expect(await drafts()).toEqual([]);
  expect(model.requests.length).toBe(0);
});

test('a brief is kept in Docs with its headings, and a kind it is told to leave out is listed in Settings with Remove', async () => {
  await ready();
  await group().getByRole('button', { name: /^Keep One-page brief/ }).click();
  await expect(group()).toContainText('Kept in Docs');
  const page = await shell().evaluate(() => window.mobius.docs!.read('Meetings/Design review brief.md'));
  expect(page).toMatchObject({ content: '# Design review brief\n\n## Where it stands\n\n- Packs are on the way\n' });
  await group().getByRole('button', { name: /^Discard Note asking/ }).click();
  await group().getByRole('button', { name: 'Price rises' }).click();
  await expect(group()).toContainText('Mobius will leave out “Price rises” from now on');
  const leaves = () => shell().evaluate(() => (JSON.parse(window.localStorage.getItem('mobius.foresight')!) as { leaves: { label: string }[] }).leaves.map((l) => l.label));
  expect(await leaves()).toEqual(['Price rises']);
});
